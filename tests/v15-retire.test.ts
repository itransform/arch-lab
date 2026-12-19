// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { seedContent } from '../src/content/seed.js';
describe('v15 真实迁移', () => {
  it('各状态/人工编辑/重复导入', () => {
    const db = openDatabase(':memory:'); seedContent(db);
    db.prepare(`INSERT INTO questions(stem,content_key,review_status,manually_edited) VALUES('old','variant-503-2','approved',0)`).run();
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('t','x')`).run();const qid=(db.prepare(`SELECT id FROM questions WHERE content_key='variant-503-2'`).get() as any).id;db.prepare(`INSERT INTO attempts(user_id,question_id,correct) VALUES(1,?,0)`).run(qid);
    const run=(st:string,me:number)=>{db.prepare(`UPDATE questions SET review_status=?,manually_edited=? WHERE content_key='variant-503-2'`).run(st,me);db.prepare(`DELETE FROM schema_migrations WHERE version=15`).run();expect(runMigrations(db)).toEqual([15]);return (db.prepare(`SELECT review_status FROM questions WHERE content_key='variant-503-2'`).get() as any).review_status;};
    expect(run('approved',0)).toBe('disputed');
    expect(run('rejected',0)).toBe('rejected');
    expect(run('pending',0)).toBe('pending');
    expect(run('disputed',0)).toBe('disputed');
    expect(run('approved',1)).toBe('approved');
    seedContent(db); seedContent(db);
    expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key='variant-503-2'`).get() as any).c).toBe(1);
    expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE question_id=?`).get(qid) as any).c).toBe(1);
    expect(runMigrations(db)).toEqual([]);
  });
});
