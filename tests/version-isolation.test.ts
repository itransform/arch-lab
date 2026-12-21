// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '../src/db/database.js';
import { seedContent } from '../src/content/seed.js';
describe('版本隔离真实DB',()=>{
 it('B01-B18核心',()=>{
  const db=openDatabase(':memory:');seedContent(db);
  const neu=db.prepare(`SELECT * FROM questions WHERE content_key='variant-502-3-v2'`).get() as any;
  expect(neu.review_status).toBe('approved'); // 批1首批13道已放行
  expect(JSON.parse(neu.answer_json)).toEqual(['D']);
  db.prepare(`INSERT INTO questions(stem,options_json,answer_json,content_key,review_status,manually_edited) VALUES('old',?,'["B"]','variant-502-3','approved',0)`).run(JSON.stringify(['死锁预防','死锁避免','死锁检测','死锁解除']));
  db.prepare(`INSERT INTO users(username,password_hash) VALUES('u1','x'),('u2','x')`).run();
  const old=db.prepare(`SELECT * FROM questions WHERE content_key='variant-502-3'`).get() as any;
  db.prepare(`INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,?,'["B"]',1),(1,?,'["A"]',0)`).run(old.id,old.id);
  db.prepare(`INSERT INTO bookmarks(user_id,question_id) VALUES(1,?)`).run(old.id);
  db.prepare(`INSERT INTO review_cards(user_id,question_id,front,back,next_review_at) VALUES(1,?,'f','b','2030-01-01')`).run(old.id);
  db.prepare(`DELETE FROM schema_migrations WHERE version=17`).run();expect(runMigrations(db)).toEqual([17]);expect(runMigrations(db)).toEqual([]);
  seedContent(db);seedContent(db);
  const o2=db.prepare(`SELECT * FROM questions WHERE content_key='variant-502-3'`).get() as any;
  expect(o2.review_status).toBe('disputed');expect(JSON.parse(o2.options_json)[1]).toBe('死锁避免');
  expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=1`).get() as any).c).toBe(2);
  expect((db.prepare(`SELECT COUNT(*) c FROM attempts WHERE user_id=2`).get() as any).c).toBe(0);
  expect((db.prepare(`SELECT COUNT(*) c FROM bookmarks`).get() as any).c).toBe(1);
  expect((db.prepare(`SELECT next_review_at FROM review_cards`).get() as any).next_review_at).toContain('2030');
  expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE content_key LIKE 'variant-%-v2' OR content_key LIKE 'variant-%-v3'`).get() as any).c).toBeGreaterThanOrEqual(30);
  expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND content_key IN ('variant-502-3','variant-502-3-v2')`).get() as any).c).toBe(1); // 仅新版 v2 放行，旧版仍 disputed
  // 状态保留
  for(const st of ['pending','rejected','disputed']){db.prepare(`UPDATE questions SET review_status=? WHERE content_key='variant-502-3'`).run(st);db.prepare(`DELETE FROM schema_migrations WHERE version=17`).run();runMigrations(db);expect((db.prepare(`SELECT review_status FROM questions WHERE content_key='variant-502-3'`).get() as any).review_status).toBe(st);}
  db.prepare(`UPDATE questions SET review_status='approved',manually_edited=1 WHERE content_key='variant-502-3'`).run();db.prepare(`DELETE FROM schema_migrations WHERE version=17`).run();runMigrations(db);
  expect((db.prepare(`SELECT review_status FROM questions WHERE content_key='variant-502-3'`).get() as any).review_status).toBe('approved');
  db.prepare(`DELETE FROM schema_migrations WHERE version=17`).run();try{runMigrations(db)}catch{}
  expect((db.prepare(`SELECT retired FROM questions WHERE content_key='variant-502-3'`).get() as any).retired).toBe(1);
  expect((db.prepare(`SELECT COUNT(*) c FROM questions WHERE review_status='approved' AND retired=0 AND content_key='variant-502-3'`).get() as any).c).toBe(0);
  // 新版审核后seed保留
  db.prepare(`UPDATE questions SET review_status='approved' WHERE content_key='variant-502-3-v2'`).run();seedContent(db);
  expect((db.prepare(`SELECT review_status FROM questions WHERE content_key='variant-502-3-v2'`).get() as any).review_status).toBe('approved');
 });
});
import { answerQuestion, submitQuizBatch } from '../src/domain/learning.js';
describe('停用题拒提交+v16兼容',()=>{it('单题/批量/旧v16',()=>{
 const db=openDatabase(':memory:');seedContent(db);db.prepare(`INSERT INTO users(username,password_hash) VALUES('u','x')`).run();
 db.prepare(`INSERT INTO questions(stem,options_json,answer_json,content_key,review_status,manually_edited,retired) VALUES('old','["a","b","c","d"]','["B"]','variant-502-3','approved',1,1)`).run();
 const id=(db.prepare(`SELECT id FROM questions WHERE content_key='variant-502-3'`).get() as any).id;
 expect(answerQuestion(db,1,{questionId:id,selected:['B']})).toBeNull();
 expect(submitQuizBatch(db,1,{clientId:'c1',answers:[{questionId:id,selected:['B']}]}).total).toBe(0);
 expect((db.prepare(`SELECT COUNT(*) c FROM attempts`).get() as any).c).toBe(0);
 // 模拟旧v16:删列不可行,新建库手工构造
 const db2=openDatabase(':memory:');db2.exec(`ALTER TABLE questions DROP COLUMN retired`);db2.prepare(`DELETE FROM schema_migrations WHERE version=17`).run();
 expect(()=>runMigrations(db2)).not.toThrow();expect(runMigrations(db2)).toEqual([]);
});});
