// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ESSAY_TEMPLATES, ESSAY_TOPICS } from '../src/domain/exam.js';
import {
  ESSAY_RUBRIC_DISCLAIMER,
  ESSAY_TOPIC_RUBRICS,
  essayRubricForTopic,
} from '../src/domain/essay-rubrics.js';
import { openDatabase } from '../src/db/database.js';
import { createApp } from '../src/server/app.js';
import type { AppConfig } from '../src/server/config.js';

const READY_KP: Record<string, string> = {
  '论系统架构设计中的高可用保障': 'kp-309',
  '论分布式系统的一致性设计': 'kp-303',
  '论检索增强生成（RAG）系统的架构设计': 'kp-322',
};

describe('#142 论文主题 rubric 数据', () => {
  it('与 ESSAY_TOPICS 12 字符串同序对应，3 ready + 9 pending', () => {
    expect(ESSAY_TOPICS).toHaveLength(12);
    expect(ESSAY_TOPIC_RUBRICS.map((r) => r.topic)).toEqual([...ESSAY_TOPICS]);
    const ready = ESSAY_TOPIC_RUBRICS.filter((r) => r.status === 'ready');
    const pending = ESSAY_TOPIC_RUBRICS.filter((r) => r.status === 'pending');
    expect(ready).toHaveLength(3);
    expect(pending).toHaveLength(9);
    for (const r of ready) expect(r.kpSlug).toBe(READY_KP[r.topic]);
    for (const r of pending) {
      expect(r.scopeNote).toContain('待补充');
      expect(r.trainingPrompt).toBeNull();
      expect(r.scoringAnchors).toEqual([]);
    }
  });

  it('三样板：问法、七段提纲、75 分锚高/中/低、替代组织、致命误解、来源齐全', () => {
    for (const r of ESSAY_TOPIC_RUBRICS.filter((x) => x.status === 'ready')) {
      expect(r.trainingPrompt!.length).toBeGreaterThan(50);
      expect(r.outline.map((s) => s.title)).toEqual([
        '摘要', '背景', '本人职责', '问题约束', '架构选择与权衡', '实施验证', '反思',
      ]);
      for (const sec of r.outline) expect(sec.guide.length).toBeGreaterThan(10);
      expect(r.scoringAnchors.reduce((sum, a) => sum + a.points, 0)).toBe(75);
      for (const a of r.scoringAnchors) {
        expect(a.points).toBeGreaterThan(0);
        expect(a.high.length).toBeGreaterThan(10);
        expect(a.medium.length).toBeGreaterThan(10);
        expect(a.low.length).toBeGreaterThan(10);
      }
      expect(r.alternatives.length).toBeGreaterThanOrEqual(2);
      expect(r.fatalMisconceptions.length).toBeGreaterThanOrEqual(3);
      expect(r.sources.length).toBeGreaterThanOrEqual(1);
      for (const src of r.sources) {
        expect(src.claim.length).toBeGreaterThan(5);
        expect(src.citation.length).toBeGreaterThan(10);
        expect(src.locator.length).toBeGreaterThan(5);
        if (src.url !== null) expect(src.url).toMatch(/^https:\/\//);
      }
    }
  });

  it('口径：RAG 标热点拓展非官方必考；自评锚非官方、不因合理替代架构扣分、须本人真实经历', () => {
    const rag = essayRubricForTopic('论检索增强生成（RAG）系统的架构设计')!;
    expect(rag.scopeNote).toContain('热点拓展');
    expect(rag.scopeNote).toContain('非官方必考');
    expect(rag.trainingPrompt).toContain('不得承诺消除幻觉');
    expect(ESSAY_RUBRIC_DISCLAIMER).toContain('非官方评分标准');
    expect(ESSAY_RUBRIC_DISCLAIMER).toContain('本人真实经历');
    expect(ESSAY_RUBRIC_DISCLAIMER).toContain('不同的合理架构不扣分');
    // 不得出现虚构个人经历式表述
    const all = JSON.stringify(ESSAY_TOPIC_RUBRICS);
    expect(all).not.toMatch(/我曾主导|本人曾|我们系统达到了|已实现 99\.99/);
  });

  it('三样板考点覆盖 issue 指定要点', () => {
    const ha = JSON.stringify(essayRubricForTopic('论系统架构设计中的高可用保障'));
    for (const kw of ['错误预算', '故障模型', '脑裂', 'RTO', 'RPO', '演练']) {
      expect(ha).toContain(kw);
    }
    const cons = JSON.stringify(essayRubricForTopic('论分布式系统的一致性设计'));
    for (const kw of ['不变量', '隔离', '原子', '可见性', 'CAP', '2PC', 'Saga', 'TCC', '对账']) {
      expect(cons).toContain(kw);
    }
    const rag = JSON.stringify(essayRubricForTopic('论检索增强生成（RAG）系统的架构设计'));
    for (const kw of ['分块', '索引', '权限', '召回', '忠实度', '引用准确率', '拒答', '延迟', '成本']) {
      expect(rag).toContain(kw);
    }
  });

  it('历史/未知 topic 返回 null，不强制变更', () => {
    expect(essayRubricForTopic('论某个历史旧主题')).toBeNull();
    expect(essayRubricForTopic('')).toBeNull();
  });
});

describe('#142 /api/essays/meta 兼容', () => {
  it('旧字段 topics/templates 原样，新增 topicRubrics 同序 + disclaimer', async () => {
    const config: AppConfig = {
      mode: 'local', host: '127.0.0.1', port: 8080,
      dbPath: ':memory:', cookieSecure: false,
    };
    const db = openDatabase(':memory:');
    const app = createApp({ db, config });
    const call = (method: string, path: string, body?: unknown, cookie?: string) =>
      app.request(path, {
        method,
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const bootstrap = await call('POST', '/api/auth/bootstrap', {
      username: 'lutao', password: 'password-1',
    });
    const cookie = (bootstrap.headers.get('set-cookie') ?? '').match(/archlab_session=[^;]+/)![0];

    const meta = await call('GET', '/api/essays/meta', undefined, cookie);
    expect(meta.status).toBe(200);
    const data = (await meta.json()) as {
      topics: string[];
      templates: unknown;
      topicRubrics: { topic: string; status: string }[];
      rubricDisclaimer: string;
    };
    expect(data.topics).toEqual([...ESSAY_TOPICS]);
    expect(data.templates).toEqual(JSON.parse(JSON.stringify(ESSAY_TEMPLATES)));
    expect(data.topicRubrics.map((r) => r.topic)).toEqual(data.topics);
    expect(data.topicRubrics.filter((r) => r.status === 'ready')).toHaveLength(3);
    expect(data.rubricDisclaimer).toContain('非官方');

    // 历史 topic 建稿/恢复保持：旧主题字符串原样落库读回
    const created = await call('POST', '/api/essays', {
      title: '历史稿', topic: '论某个历史旧主题', outline: '提纲', abstract: '', body: '',
    }, cookie);
    expect(created.status).toBe(201);
    const list = await call('GET', '/api/essays', undefined, cookie);
    const essays = ((await list.json()) as { essays: { topic: string }[] }).essays;
    expect(essays[0].topic).toBe('论某个历史旧主题');
    db.close();
  });
});

describe('#142 论文页接入（静态核对，真实浏览器留独立测试）', () => {
  const view = readFileSync(new URL('../web/src/ExamViews.tsx', import.meta.url), 'utf8');

  it('按当前 topic 精确匹配 rubric、pending 标待补充、旧 API 无字段时降级为空', () => {
    expect(view).toContain('topicRubrics.find((r) => r.topic === essayForm.topic)');
    expect(view).toContain('meta.topicRubrics ?? []');
    expect(view).toContain('待补充（尚未深改，不冒充已验）');
    expect(view).toContain('75 分自评锚');
    expect(view).toContain('合理替代组织方式（选任一不扣分）');
  });
});
