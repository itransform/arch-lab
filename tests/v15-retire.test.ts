// Author: lutao
import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
describe('v15 retire variant-503-2 behavior', () => {
  it('approved->disputed, rejected/manual preserved, idempotent', () => {
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE questions(content_key TEXT, review_status TEXT, manually_edited INTEGER);
      INSERT INTO questions VALUES ('variant-503-2','approved',0),('x','rejected',0),('variant-503-2','approved',1);`);
    const sql = `UPDATE questions SET review_status='disputed' WHERE manually_edited=0 AND review_status='approved' AND content_key='variant-503-2'`;
    db.exec(sql); db.exec(sql);
    const rows = db.prepare('SELECT review_status FROM questions').all() as any[];
    expect(rows.map(r=>r.review_status)).toEqual(['disputed','rejected','approved']);
  });
});
