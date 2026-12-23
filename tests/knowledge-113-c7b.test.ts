// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
// #113 C 精讲深化第五批+K04（PR #144）退回修复的逐点断言：
// FIFO 逐步表、并联公式偏差方向、传统 DNS 限定（DoQ 另一路）、双写/CDC 边界。
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const knowledge = JSON.parse(readFileSync(join(root, 'content/knowledge.json'), 'utf8'));
const lesson = (slug: string) => knowledge.lessons.find((l: { kpSlug: string }) => l.kpSlug === slug);

/** FIFO 逐步模拟：队列按装入先后，命中不改变队列，缺页淘汰队首。 */
function fifoTrace(refs: number[], frames: number): string[] {
  const queue: number[] = [];
  return refs.map((page) => {
    if (queue.includes(page)) return `${page} hit[${queue.join(',')}]`;
    if (queue.length >= frames) queue.shift();
    queue.push(page);
    return `${page} miss[${queue.join(',')}]`;
  });
}

describe('#113 C7b 精讲退回修复', () => {
  it('kp-503 FIFO 逐步表与模拟逐项一致，3 框 9 次、4 框 10 次（Belady）', () => {
    const refs = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5];
    const why: string = lesson('kp-503').why;
    for (const frames of [3, 4]) {
      const trace = fifoTrace(refs, frames);
      expect(trace).toHaveLength(12);
      for (const step of trace) expect(why).toContain(step);
      expect(trace.filter((s) => s.includes('miss'))).toHaveLength(frames === 3 ? 9 : 10);
    }
    // 4 框关键段：前 4 次装满、1/2 命中队列不变、后 6 次均缺页
    expect(why).toContain('4 miss[1,2,3,4]（前 4 次缺页装满）');
    expect(why).toContain('1 hit[1,2,3,4]；2 hit[1,2,3,4]');
    expect(why).toContain('5 miss[2,3,4,5]；1 miss[3,4,5,1]；2 miss[4,5,1,2]；3 miss[5,1,2,3]；4 miss[1,2,3,4]；5 miss[2,3,4,5]');
  });

  it('kp-105 并联前提：不满足前提不可套公式，互斥反例为低估、共因通常高估', () => {
    const pitfalls: string = lesson('kp-105').pitfalls;
    expect(pitfalls).not.toContain('缺一公式高估');
    expect(pitfalls).toContain('不满足前提不可直接套公式');
    expect(pitfalls).toContain('偏差方向取决于失效依赖及策略');
    expect(pitfalls).toContain('故障互斥时实际并联 R=1');
    expect(pitfalls).toContain('独立公式 0.99 反而低估');
    expect(pitfalls).toContain('共因失效通常高估');
    expect(pitfalls).toContain('0.95 上界');
    // 反例算术：两部件各 R=0.9、故障互斥时至少一部件工作概率为 1 > 独立公式 0.99
    expect(1 - (1 - 0.9) * (1 - 0.9)).toBeCloseTo(0.99);
    expect(lesson('kp-105').sourceNote).toContain(
      'https://www.itl.nist.gov/div898/handbook/apr/section1/apr183.htm',
    );
  });

  it('transport-protocols.svg：传统DNS→UDP/TCP（RFC7766），DoQ 为另一路 RFC9250 本图未展示，HTTP/3→QUIC→UDP，TLS 在 HTTPS 情境', () => {
    const svg = readFileSync(join(root, 'content/diagrams/transport-protocols.svg'), 'utf8');
    const caption: string = lesson('kp-504').diagramCaption;
    // 删除无条件断言：不得再称 DNS（无限定）不经 QUIC / 独立走 UDP/TCP
    expect(svg).not.toContain('不经 QUIC');
    expect(svg).not.toContain('DNS 独立');
    expect(caption).not.toContain('不经 QUIC');
    expect(caption).not.toContain('DNS 独立');
    // 图与图注同口径限定：传统 DNS 走 UDP/TCP，DoQ 是另一路协议且本图未展示
    expect(svg).toContain('传统DNS→UDP/TCP（RFC7766）；DNS over QUIC是另一路协议RFC9250，本图未展示DoQ');
    expect(caption).toContain('传统DNS→UDP/TCP（RFC7766）；DNS over QUIC是另一路协议RFC9250，本图未展示DoQ');
    expect(svg).toContain('传统 DNS 分支（UDP/TCP · RFC 7766）');
    expect(svg).toContain('>传统 DNS</text>');
    expect(svg).toContain('>UDP 或 TCP</text>');
    expect(svg).toContain('>HTTP/3</text>');
    expect(svg).toContain('QUIC 集成 TLS 1.3');
    expect(svg).toContain('TCP 路径（HTTPS 情境）');
    expect(svg).toContain('HTTPS 加密与服务器认证');
    // 传统 DNS 行在 HTTP/3/QUIC 行之后独立成行，不与 HTTP/3 共用应用层框
    expect(svg.indexOf('传统 DNS 分支')).toBeGreaterThan(svg.indexOf('QUIC 集成 TLS 1.3'));
  });

  it('kp-314 双写/CDC 仅辅助过渡同步，不能单凭同步保证一致', () => {
    const why: string = lesson('kp-314').why;
    expect(why).not.toContain('同步解决过渡期数据一致');
    expect(why).toContain('双写/CDC 仅是辅助过渡同步手段');
    expect(why).toContain('不能单凭同步保证一致');
    for (const term of ['乱序', '重复', '滞后', '部分失败', '对账']) expect(why).toContain(term);
  });

  it('总量不变：65 点、examFrequency 总分 223', () => {
    expect(knowledge.points).toHaveLength(65);
    expect(knowledge.lessons).toHaveLength(65);
    expect(knowledge.points.reduce((s: number, p: { examFrequency: number }) => s + p.examFrequency, 0)).toBe(223);
  });
});
