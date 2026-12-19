// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { it } from 'vitest';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { runMigrations } from '../src/db/database.js';
import { MIGRATIONS } from '../src/db/migrations.js';
import { saveSimulationAnswers, submitSimulation } from '../src/domain/exam.js';
import { dashboard } from '../src/domain/learning.js';

for (const pick of ['B', 'A']) {
  it('v15 已存答案 ' + pick + ' 升级后只计卷面分，混合卷有效题仍更新学习数据', () => {
    const db = new Database(':memory:');
    try {
      db.pragma('foreign_keys = ON');
      db.exec('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL)');
      for (const m of MIGRATIONS.filter(m => m.version <= 15)) {
        db.exec(m.sql);
        db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(m.version, m.name);
      }
      db.exec(`
        INSERT INTO users(username,password_hash) VALUES('learner','x');
        INSERT INTO knowledge_domains(slug,name) VALUES('domain','领域');
        INSERT INTO knowledge_points(domain_id,slug,name) VALUES(1,'old','旧'),(1,'live','有效');
        INSERT INTO questions(stem,kp_id,content_key,review_status,manually_edited,options_json,answer_json)
          VALUES ('人工编辑',1,'variant-502-3','approved',1,'["甲","乙"]','["B"]'),
                 ('有效',2,'active','approved',0,'["甲","乙"]','["B"]');
        INSERT INTO attempts(user_id,question_id,selected_json,correct) VALUES(1,1,'["B"]',1);
        INSERT INTO simulations(user_id,subject,title) VALUES(1,'comprehensive','升级前');
        INSERT INTO simulation_items(simulation_id,position,kind,question_id,prompt_snapshot,options_json,answer_json)
          SELECT 1,id,'choice',id,stem,options_json,answer_json FROM questions ORDER BY id;
      `);
      assert.ok('ok' in saveSimulationAnswers(db, 1, 1, [{ itemId: 1, selected: [pick] }]));
      runMigrations(db);
      const rows = (sql: string) => db.prepare(sql).all().map(row => ({ ...row as object }));
      assert.deepEqual(rows('SELECT retired, review_status FROM questions WHERE id=1'),
        [{ retired: 1, review_status: 'approved' }]);
      const result = submitSimulation(db, 1, 1, [{ itemId: 2, selected: ['A'] }]);
      assert.ok('ok' in result);
      assert.deepEqual(rows('SELECT question_id,correct FROM attempts ORDER BY id'),
        [{ question_id: 1, correct: 1 }, { question_id: 2, correct: 0 }]);
      assert.deepEqual(rows('SELECT kp_id,attempts FROM kp_mastery'), [{ kp_id: 2, attempts: 1 }]);
      assert.deepEqual(rows('SELECT question_id FROM review_cards'), [{ question_id: 2 }]);
      assert.deepEqual(rows('SELECT prompt_snapshot,selected_json,score FROM simulation_items WHERE id=1'),
        [{ prompt_snapshot: '人工编辑', selected_json: JSON.stringify([pick]), score: Number(pick === 'B') }]);
      assert.equal(dashboard(db, 1).approvedQuestions, 1);
      assert.ok('error' in submitSimulation(db, 1, 1));
      assert.equal(rows('SELECT id FROM attempts').length, 2);
    } finally {
      db.close();
    }
  });
}
