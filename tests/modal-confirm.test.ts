// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { seedContent } from '../src/content/seed.js';
import { openDatabase } from '../src/db/database.js';
import { activeSimulation, saveSimulationAnswers, startSimulation } from '../src/domain/exam.js';
import { createUser } from '../src/domain/users.js';

describe('自有模态确认与继续作答', () => {
  it('全站无原生 confirm/alert/prompt', () => {
    for (const dir of ['web/src', 'mobile/src']) {
      for (const file of readdirSync(dir)) {
        if (!/\.(tsx?|css)$/.test(file)) continue;
        const text = readFileSync(join(dir, file), 'utf8');
        expect(text, `${dir}/${file}`).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);
      }
    }
    const dialog = readFileSync('web/src/ConfirmDialog.tsx', 'utf8');
    expect(dialog).toContain('Escape');
    expect(dialog).toContain('alertdialog');
  });

  it('进行中试卷可恢复题目与已答进度（继续作答数据源）', () => {
    const db = openDatabase(':memory:');
    seedContent(db);
    const user = createUser(db, { username: 'learner', password: 'password-123', role: 'member' });
    const sim = startSimulation(db, user.id, 'comprehensive');
    expect(sim.items.length).toBeGreaterThan(0);
    saveSimulationAnswers(db, user.id, sim.id, [
      { itemId: sim.items[0].id, selected: ['A'], answerText: '' },
    ]);
    const active = activeSimulation(db, user.id)!;
    expect(active.id).toBe(sim.id);
    expect(active.status).toBe('in_progress');
    expect(active.items.length).toBe(sim.items.length);
    expect(active.items[0].selected).toEqual(['A']);
    expect(active.startedAt).toBeTruthy();
  });
});

describe('模态焦点与深色变量（PR #13 复测修复）', () => {
  it('默认聚焦取消、Tab 焦点陷阱、移动端弹窗用 --surface/--ink', () => {
    const dialog = readFileSync('web/src/ConfirmDialog.tsx', 'utf8');
    expect(dialog).toContain('cancelRef.current?.focus()');
    expect(dialog).not.toContain('confirmRef.current?.focus()');
    expect(dialog).toContain("e.key === 'Tab'");
    expect(dialog).toContain('shiftKey');
    const css = readFileSync('mobile/src/mobile.css', 'utf8');
    expect(css).toContain('.m-modal-card { background: var(--surface); color: var(--ink);');
    expect(css).not.toContain('--m-surface');
  });
});
