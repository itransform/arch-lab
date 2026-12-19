// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { seedContent } from '../src/content/seed.js';
describe('归类后掌握度一致性', () => {
  it('attempts重算,重复seed不重复累计', () => {
    const db = openDatabase(':memory:'); seedContent(db);
    db.prepare(`INSERT INTO users(username,password_hash) VALUES('t','x')`).run();
    const q = db.prepare(`SELECT id FROM questions WHERE content_key='past-2021-autumn-44'`).get() as any;
    for (let i=0;i<5;i++) db.prepare(`INSERT INTO attempts(user_id,question_id,correct) VALUES(1,?,0)`).run(q.id);
    seedContent(db); seedContent(db);
    const rows = db.prepare(`SELECT kp.slug,m.attempts FROM kp_mastery m JOIN knowledge_points kp ON kp.id=m.kp_id`).all() as any[];
    expect(rows).toEqual([{slug:'kp-603',attempts:5}]);
  });
});
