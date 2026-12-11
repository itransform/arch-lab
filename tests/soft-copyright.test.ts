// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
/**
 * 软著鉴别材料脚本测试：分页规则（每页 50 行、前 30 + 后 30 页、
 * 不足 60 页全量）与 --check 只统计不写文件。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = join(process.cwd(), 'scripts/soft-copyright-materials.mjs');
const tempDirs: string[] = [];

function run(args: string[]): string {
  return execFileSync('node', [SCRIPT, ...args], { encoding: 'utf8' });
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('soft-copyright-materials', () => {
  it('--check 只统计：报告源程序与文档页数，不写文件', () => {
    const out = run(['--check']);
    expect(out).toContain('源程序:');
    expect(out).toContain('文档(手册):');
    expect(out).toContain('--check 模式');
  });

  it('生成材料：源程序 60 页（前30+后30）、每页至多 50 行、含省略标记', () => {
    const dir = mkdtempSync(join(tmpdir(), 'archlab-soft-'));
    tempDirs.push(dir);
    run(['--out', dir]);
    const summary = JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'));
    expect(summary.source.totalPages).toBeGreaterThan(60);
    expect(summary.source.submittedPages).toBe(60);
    expect(summary.document.submittedPages).toBe(summary.document.totalPages);

    const text = readFileSync(join(dir, 'source-program.txt'), 'utf8');
    const pageMarkers = text.match(/^----- 第 \d+ 页 -----$/gm) ?? [];
    expect(pageMarkers).toHaveLength(60);
    expect(pageMarkers[0]).toBe('----- 第 1 页 -----');
    expect(pageMarkers[29]).toBe('----- 第 30 页 -----');
    expect(pageMarkers[30]).toBe(`----- 第 ${summary.source.totalPages - 29} 页 -----`);
    expect(text).toContain('中间省略');

    // 逐页核对行数：除最后一页外每页恰好 50 行
    const chunks = text.split(/^----- 第 \d+ 页 -----\n/m).slice(1);
    chunks.forEach((chunk, i) => {
      const body = chunk.replace(/^----- 中间省略.*-----\n/m, '');
      const lines = body.endsWith('\n') ? body.slice(0, -1).split('\n') : body.split('\n');
      if (i < chunks.length - 1) expect(lines).toHaveLength(50);
      else expect(lines.length).toBeLessThanOrEqual(50);
    });
    expect(existsSync(join(dir, 'document.txt'))).toBe(true);
  });

  it('小页数参数：总页数不足 2*pages 时全量提交无省略', () => {
    const dir = mkdtempSync(join(tmpdir(), 'archlab-soft-'));
    tempDirs.push(dir);
    // 手册 4 页量级：--pages 5 时文档应全量；源程序仍走前5+后5
    run(['--out', dir, '--pages', '5']);
    const summary = JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8'));
    expect(summary.source.submittedPages).toBe(10);
    const doc = readFileSync(join(dir, 'document.txt'), 'utf8');
    expect(doc).not.toContain('中间省略');
  });
});
