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
