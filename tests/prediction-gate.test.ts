// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { predictFromComponents } from '../src/domain/prediction.js';

describe('三科预测小样本门槛', () => {
  it('门槛与差额文案、取整', () => {
    const src = readFileSync('src/domain/prediction.ts', 'utf8');
    expect(src).toContain('distinct.n >= 30 && distinct.domains >= 5');
    expect(src).toContain('drills.length >= 3');
    expect(src).toContain('reviews.length >= 1');
    expect(src).toContain('样本不足，暂不预测');
    const p = predictFromComponents('comprehensive', '综合知识',
      [{ key: 'a', label: 'x', score: 45.4, weight: 1, sampleSize: 30 }], []);
    expect(Number.isInteger(p.score)).toBe(true);
    expect(Number.isInteger(p.low)).toBe(true);
  });
});

describe('置信分级行为', () => {
  it('30低75中150高', () => {
    const mk = (n: number) => predictFromComponents('comprehensive', '综合知识',
      [{ key: 'a', label: 'x', score: 50, weight: 1, sampleSize: n }], []);
    expect(mk(30).confidence).toBe('low');
    expect(mk(75).confidence).toBe('medium');
    expect(mk(200).confidence).toBe('high');
  });
});

import { openDatabase } from '../src/db/database.js';
import { seedContent } from '../src/content/seed.js';
import { createUser } from '../src/domain/users.js';
import { predictScores } from '../src/domain/prediction.js';
import { quizOverview } from '../src/domain/learning.js';

describe('预测门槛集成行为', () => {
  it('29题不预测、30题覆盖5域解锁', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const user = createUser(db, { username: 'gate', password: 'password-1', role: 'member' });
    const rows = db.prepare(
      `SELECT q.id, kp.domain_id FROM questions q JOIN knowledge_points kp ON kp.id = q.kp_id
       WHERE q.review_status = 'approved' ORDER BY kp.domain_id, q.id`,
    ).all() as { id: number; domain_id: number }[];
    const byDomain = new Map<number, number[]>();
    for (const r of rows) {
      const list = byDomain.get(r.domain_id) ?? [];
      list.push(r.id); byDomain.set(r.domain_id, list);
    }
    const domains = [...byDomain.values()].slice(0, 5);
    const picked: number[] = [];
    for (let i = 0; picked.length < 30; i += 1) {
      for (const list of domains) {
        if (picked.length < 30 && list[i] !== undefined) picked.push(list[i]);
      }
    }
    const insert = db.prepare(
      "INSERT INTO attempts (user_id, question_id, selected_json, correct) VALUES (?, ?, '[]', 1)",
    );
    for (const id of picked.slice(0, 29)) insert.run(user.id, id);
    expect(predictScores(db, user.id).subjects[0].score).toBeNull();
    insert.run(user.id, picked[29]);
    const after = predictScores(db, user.id).subjects[0];
    expect(after.score).not.toBeNull();
    expect(after.confidence).toBe('low');
  });

  it('薄弱排名样本门槛：作答不足5次不上榜', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const user = createUser(db, { username: 'weak', password: 'password-1', role: 'member' });
    expect(quizOverview(db, user.id).weakTop5).toEqual([]);
  });
});

describe('覆盖域不足与模拟解锁', () => {
  it('30题但覆盖域<5不解锁；1次模拟解锁', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const user = createUser(db, { username: 'gate2', password: 'password-1', role: 'member' });
    const rows = db.prepare(
      `SELECT q.id FROM questions q JOIN knowledge_points kp ON kp.id = q.kp_id
       WHERE q.review_status = 'approved' AND kp.domain_id = (
         SELECT domain_id FROM knowledge_points GROUP BY domain_id
         ORDER BY COUNT(*) DESC LIMIT 1)
       LIMIT 30`,
    ).all() as { id: number }[];
    const insert = db.prepare(
      "INSERT INTO attempts (user_id, question_id, selected_json, correct) VALUES (?, ?, '[]', 1)",
    );
    for (const r of rows) insert.run(user.id, r.id);
    const before = predictScores(db, user.id).subjects[0];
    expect(rows.length).toBe(30);
    expect(before.score).toBeNull();
    db.prepare(
      "INSERT INTO simulations (user_id, subject, status, score, max_score) VALUES (?, 'comprehensive', 'submitted', 50, 75)",
    ).run(user.id);
    const after = predictScores(db, user.id).subjects[0];
    expect(after.score).not.toBeNull();
  });
});
