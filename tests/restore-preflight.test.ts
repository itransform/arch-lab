import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { MIGRATIONS } from '../src/db/migrations.js';
import { backupDatabase, restoreDatabase, validateBackupFile } from '../src/domain/ops.js';
import { seedContent } from '../src/content/seed.js';

const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
let dir: string;
let target: string;
let candidate: string;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'archlab-restore-preflight-'));
  target = join(dir, 'current.db');
  candidate = join(dir, 'candidate.db');
  const db = openDatabase(target);
  seedContent(db);
  db.prepare("INSERT INTO users(username,password_hash) VALUES ('learner','synthetic')").run();
  db.prepare("INSERT INTO attempts(user_id,question_id,selected_json,correct) SELECT 1,id,'[\"A\"]',0 FROM questions LIMIT 1").run();
  db.close();
  await backupDatabase(target, candidate);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function corrupt(sql: string) {
  const db = new Database(candidate);
  db.pragma('foreign_keys = OFF');
  db.exec(sql);
  expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
  db.close();
}
function assertRejected(reason: RegExp) {
  const before = digest(target);
  const source = digest(candidate);
  const files = readdirSync(dir).sort();
  expect(validateBackupFile(candidate)).toMatchObject({ ok: false, reason: expect.stringMatching(reason) });
  expect(() => restoreDatabase(candidate, target)).toThrow(/拒绝恢复/);
  expect(digest(target)).toBe(before);
  expect(digest(candidate)).toBe(source);
  expect(readdirSync(dir).sort()).toEqual(files);
  const db = openDatabase(target);
  seedContent(db);
  expect(db.prepare('SELECT count(*) AS n FROM attempts').get()).toEqual({ n: 1 });
  db.close();
}

function legacy(version: number) {
  rmSync(candidate);
  const old = new Database(candidate);
  old.pragma('foreign_keys = ON');
  old.exec("CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
  for (const m of MIGRATIONS.filter(m => m.version <= version)) {
    old.transaction(() => {
      old.exec(m.sql);
      old.prepare('INSERT INTO schema_migrations(version,name) VALUES (?,?)').run(m.version,m.name);
    })();
  }
  old.prepare("INSERT INTO users(username,password_hash) VALUES ('old-learner','synthetic')").run();
  return old;
}

describe('备份恢复前置校验', () => {
  it('迁移齐全却缺 attempts：拒绝且保留目标、源及历史', () => {
    corrupt('DROP TABLE attempts');
    assertRejected(/attempts/);
  });
  it('迁移齐全却缺新版模考字段：拒绝替换', () => {
    corrupt('ALTER TABLE simulations DROP COLUMN duration_minutes');
    assertRejected(/simulations.*duration_minutes/);
  });
  it('迁移齐全却有孤儿学习记录：拒绝替换', () => {
    corrupt('UPDATE attempts SET user_id=999999');
    assertRejected(/外键/);
  });
  it('缺少必需外键定义时即使无孤儿记录也拒绝', () => {
    const db = new Database(candidate);
    db.pragma('foreign_keys = OFF');
    const {sql} = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='attempts'").get() as {sql:string};
    db.exec('ALTER TABLE attempts RENAME TO attempts_old');
    db.exec(sql.replace('REFERENCES users(id) ON DELETE CASCADE', ''));
    db.exec('INSERT INTO attempts SELECT * FROM attempts_old; DROP TABLE attempts_old');
    expect(db.pragma('foreign_key_check')).toEqual([]);
    db.close();
    assertRejected(/外键关系.*attempts/);
  });
  it('缺少 content_key 唯一索引：拒绝防止恢复后种子 UPSERT 失败', () => {
    corrupt('DROP INDEX idx_questions_content_key');
    // 独立控制：应用实际 UPSERT 依赖这个唯一性的部分索引。
    const db = new Database(candidate, {readonly:true});
    expect(() => db.prepare("INSERT INTO questions(stem,content_key) VALUES ('synthetic','probe') ON CONFLICT(content_key) WHERE content_key IS NOT NULL DO UPDATE SET stem=excluded.stem")).toThrow(/ON CONFLICT/);
    db.close();
    assertRejected(/索引.*idx_questions_content_key/);
  });
  it('同名索引的唯一性或部分索引条件被削弱时拒绝', () => {
    corrupt("DROP INDEX idx_questions_content_key; CREATE INDEX idx_questions_content_key ON questions(content_key) WHERE content_key IS NOT NULL");
    assertRejected(/索引.*idx_questions_content_key/);
  });
  it('同名唯一索引但部分谓词不同也拒绝', () => {
    corrupt("DROP INDEX idx_questions_content_key; CREATE UNIQUE INDEX idx_questions_content_key ON questions(content_key) WHERE content_key <> ''");
    assertRejected(/索引.*idx_questions_content_key/);
  });
  it('查询所需普通索引被移除时拒绝', () => {
    corrupt('DROP INDEX idx_attempts_user_time');
    assertRejected(/索引.*idx_attempts_user_time/);
  });
  it('必需字段的默认值缺失，避免后续正常写入失败', () => {
    const db = new Database(candidate);
    db.pragma('foreign_keys = OFF');
    const {sql} = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='attempts'").get() as {sql:string};
    const changed = sql.replace(/(correct\s+INTEGER\s+NOT NULL)\s+DEFAULT 0/, '$1');
    expect(changed).not.toBe(sql);
    db.exec('ALTER TABLE attempts RENAME TO attempts_old');
    db.exec(changed);
    db.exec('INSERT INTO attempts SELECT * FROM attempts_old; DROP TABLE attempts_old');
    db.close();
    assertRejected(/字段默认值.*attempts.correct/);
  });
  it('合法额外表和列不误拒，恢复保留来源', () => {
    corrupt("CREATE TABLE extra_metadata (note TEXT); ALTER TABLE attempts ADD COLUMN extra_note TEXT");
    const source = digest(candidate);
    expect(validateBackupFile(candidate)).toEqual({ok:true});
    restoreDatabase(candidate,target);
    expect(digest(candidate)).toBe(source);
    const db = openDatabase(target);
    expect(db.pragma('table_info(attempts)')).toEqual(expect.arrayContaining([expect.objectContaining({name:'extra_note'})]));
    db.close();
  });
  it('拒绝未知未来版本，不降级也不改源', () => {
    corrupt("INSERT INTO schema_migrations(version,name) VALUES (99999,'future')");
    assertRejected(/迁移版本/);
  });
  it('合法旧版 v30 经真实迁移恢复，原备份字节与记录保留', () => {
    legacy(30).close();
    const source = digest(candidate);
    expect(validateBackupFile(candidate)).toEqual({ok:true});
    const first = restoreDatabase(candidate, target);
    expect(first.previousBackup).toBeTruthy();
    expect(digest(candidate)).toBe(source);
    const db = openDatabase(target);
    expect(db.prepare('SELECT username FROM users').all()).toEqual([{username:'old-learner'}]);
    expect(db.pragma('table_info(simulations)')).toEqual(expect.arrayContaining([expect.objectContaining({name:'duration_minutes'})]));
    expect(db.prepare('SELECT max(version) AS v FROM schema_migrations').get()).toEqual({v:MIGRATIONS.at(-1)!.version});
    db.close();
    const second = restoreDatabase(candidate, target);
    expect(second.previousBackup).not.toBe(first.previousBackup);
    expect(digest(candidate)).toBe(source);
  });
  it.each([1, 16])('真实旧版 v%i（v16 特殊形态）保留记录并恢复', (version) => {
    const old = legacy(version);
    old.prepare("INSERT INTO questions(stem) VALUES ('synthetic legacy question')").run();
    old.prepare("INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES (1,1,'[]',0)").run();
    if (version === 16) old.exec('ALTER TABLE questions DROP COLUMN retired');
    old.close();
    const source = digest(candidate);
    expect(validateBackupFile(candidate)).toEqual({ok:true});
    restoreDatabase(candidate,target);
    expect(digest(candidate)).toBe(source);
    const db = openDatabase(target);
    expect(db.prepare('SELECT count(*) AS n FROM attempts').get()).toEqual({n:1});
    expect(db.prepare('SELECT max(version) AS v FROM schema_migrations').get()).toEqual({v:MIGRATIONS.at(-1)!.version});
    db.close();
  });
  it('合法 v8 模考父子历史经过 v9 重建仍可恢复且原备份不修改', () => {
    const old = legacy(8);
    old.prepare("INSERT INTO simulations(user_id,subject) VALUES (1,'comprehensive')").run();
    old.prepare("INSERT INTO simulation_items(simulation_id,position,kind) VALUES (1,0,'choice')").run();
    const items = old.prepare('SELECT * FROM simulation_items ORDER BY id').all();
    old.close();
    const source = digest(candidate);
    expect(validateBackupFile(candidate)).toEqual({ok:true});
    restoreDatabase(candidate,target);
    expect(digest(candidate)).toBe(source);
    const db = openDatabase(target);
    try {
      expect(db.prepare('SELECT * FROM simulation_items ORDER BY id').all()).toEqual(items);
      expect(db.pragma('foreign_key_check')).toEqual([]);
    } finally { db.close(); }
  });
  it('v8 含孤儿模考子项时仍在隔离迁移阶段拒绝恢复', () => {
    const old = legacy(8);
    old.prepare("INSERT INTO simulations(user_id,subject) VALUES (1,'comprehensive')").run();
    old.prepare("INSERT INTO simulation_items(simulation_id,position,kind) VALUES (1,0,'choice')").run();
    old.pragma('foreign_keys = OFF');
    old.exec("UPDATE simulation_items SET question_id=999999");
    old.close();
    assertRejected(/外键/);
  });
  it('当前有效库恢复后保留历史与恢复前副本，源不修改', () => {
    const source = digest(candidate);
    const db = openDatabase(target);
    db.prepare("INSERT INTO users(username,password_hash) VALUES ('extra','synthetic')").run();
    db.close();
    const before = digest(target);
    const result = restoreDatabase(candidate, target);
    expect(digest(result.previousBackup!)).toBe(before);
    expect(digest(candidate)).toBe(source);
    const restored = openDatabase(target);
    expect(restored.prepare('SELECT username FROM users').all()).toEqual([{username:'learner'}]);
    expect(restored.prepare('SELECT count(*) AS n FROM attempts').get()).toEqual({n:1});
    restored.close();
  });
  it('拒绝目标非空 WAL，保留目标和 sidecar', () => {
    const db = openDatabase(target);
    try {
      db.pragma('wal_autocheckpoint=0');
      db.prepare("INSERT INTO users(username,password_hash) VALUES ('wal-learner','synthetic')").run();
      const before = digest(target), wal = digest(target+'-wal'), source = digest(candidate);
      expect(() => restoreDatabase(candidate,target)).toThrow(/WAL/);
      expect(digest(target)).toBe(before);
      expect(digest(target+'-wal')).toBe(wal);
      expect(digest(candidate)).toBe(source);
      expect(db.prepare("SELECT username FROM users WHERE username='wal-learner'").get()).toBeTruthy();
    } finally { db.close(); }
  });
  it('拒绝源非空 WAL，避免漏掉未合并页', () => {
    // 不打开或修改候选源，仅检查存在的非空 sidecar 边界。
    writeFileSync(candidate+'-wal','synthetic sidecar');
    assertRejected(/WAL/);
  });
});
