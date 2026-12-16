// 作者：lutao
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { quizOverview } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';

describe('AL-07 错题分组可追溯', () => {
  it('无考点错题进待归类且分组求和等于错题数', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const u = createUser(db, { username: 'al07', password: 'password-1', role: 'member' });
    const qs = db.prepare('SELECT id FROM questions WHERE kp_id IS NULL LIMIT 2').all() as any[];
    const q2 = db.prepare('SELECT id FROM questions WHERE kp_id IS NOT NULL LIMIT 1').get() as any;
    for (const q of [...qs, q2]) {
      db.prepare("INSERT INTO attempts (user_id, question_id, selected_json, correct, source) VALUES (?,?, '[]', 0, 'quiz')").run(u.id, q.id);
    }
    const ov: any = quizOverview(db, u.id);
    const sum = ov.wrongGroups.reduce((n: number, g: any) => n + g.wrongCount, 0);
    expect(sum).toBe(qs.length + 1);
    if (qs.length) expect(ov.wrongGroups.some((g: any) => g.slug === 'unclassified')).toBe(true);
  });
});

describe('AL-11 回归断言', () => {
  it('learning 保留北京时间日界与 examDateConfigured', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/domain/learning.ts', 'utf8');
    expect(src).toContain('examDateConfigured');
    expect(src).toMatch(/\+8 hours|Asia\/Shanghai/);
  });
});
