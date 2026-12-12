// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { listBankQuestions } from '../src/domain/bank.js';
import { answerQuestion, quizSession } from '../src/domain/learning.js';
import { createUser } from '../src/domain/users.js';

describe('自有下拉与 sourceNote 展示', () => {
  it('全站无原生 select/datalist，自有组件含键盘与外部关闭', () => {
    for (const dir of ['web/src', 'mobile/src']) {
      for (const file of readdirSync(dir)) {
        if (!/\.tsx?$/.test(file)) continue;
        const text = readFileSync(join(dir, file), 'utf8');
        expect(text, `${dir}/${file}`).not.toMatch(/<select[\s>]/);
        expect(text, `${dir}/${file}`).not.toMatch(/<datalist[\s>]/);
      }
    }
    const sel = readFileSync('web/src/Select.tsx', 'utf8');
    for (const marker of ['ArrowDown', 'ArrowUp', 'Escape', 'listbox', 'mousedown']) {
      expect(sel).toContain(marker);
    }
  });

  it('答题结果与题库列表带 sourceNote', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const user = createUser(db, { username: 'learner', password: 'password-123', role: 'member' });
    const qs = quizSession(db, user.id, { mode: 'mixed', count: 5 });
    const res = answerQuestion(db, user.id, { questionId: qs[0].id, selected: ['A'] })!;
    expect(typeof res.sourceNote).toBe('string');
    const bank = listBankQuestions(db, { status: 'disputed' });
    expect(bank.questions.length).toBeGreaterThan(0);
    expect(bank.questions.every((q) => typeof q.sourceNote === 'string')).toBe(true);
    expect(bank.questions.some((q) => q.sourceNote.includes('答案存疑'))).toBe(true);
  });
});
