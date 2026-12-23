// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { ESSAY_TOPICS } from '../src/domain/exam.js';
import {
  ESSAY_TOPIC_RUBRICS,
  essayRubricForTopic,
} from '../src/domain/essay-rubrics.js';

const NEW_TOPICS: Record<string, string> = {
  '论数据架构设计与数据治理': 'kp-206',
  '论云原生架构的落地实践': 'kp-308',
  '论架构演进与遗留系统改造': 'kp-314',
};

describe('#162 论文第三批三主题 rubric', () => {
  it('9 ready + 3 pending，topics 12 原字符串同序，新三主题 kp 主关联正确', () => {
    expect(ESSAY_TOPIC_RUBRICS.map((r) => r.topic)).toEqual([...ESSAY_TOPICS]);
    expect(ESSAY_TOPIC_RUBRICS.filter((r) => r.status === 'ready')).toHaveLength(9);
    expect(ESSAY_TOPIC_RUBRICS.filter((r) => r.status === 'pending')).toHaveLength(3);
    for (const [topic, kp] of Object.entries(NEW_TOPICS)) {
      const r = essayRubricForTopic(topic)!;
      expect(r.status).toBe('ready');
      expect(r.kpSlug).toBe(kp);
    }
    const scope = essayRubricForTopic('论数据架构设计与数据治理')!.scopeNote!;
    for (const kp of ['kp-201', 'kp-204', 'kp-205']) expect(scope).toContain(kp);
    // 剩余 pending 如实待补充
    for (const r of ESSAY_TOPIC_RUBRICS.filter((x) => x.status === 'pending')) {
      expect(r.scopeNote).toContain('待补充');
      expect(r.trainingPrompt).toBeNull();
      expect(r.scoringAnchors).toEqual([]);
    }
  });

  it('每主题：问法、七段提纲、6 锚 10+12+20+13+12+8=75 高/中/低非空、替代≥2、误解≥4、来源 2–4', () => {
    for (const topic of Object.keys(NEW_TOPICS)) {
      const r = essayRubricForTopic(topic)!;
      expect(r.trainingPrompt).toContain('设计练习');
      expect(r.trainingPrompt).toContain('不得虚构');
      expect(r.trainingPrompt).toContain('非官方');
      expect(r.trainingPrompt).toContain('不扣分');
      expect(r.outline.map((s) => s.title)).toEqual([
        '摘要', '背景', '本人职责', '问题约束', '架构选择与权衡', '实施验证', '反思',
      ]);
      for (const sec of r.outline) expect(sec.guide.length).toBeGreaterThan(10);
      expect(r.scoringAnchors.map((a) => a.points)).toEqual([10, 12, 20, 13, 12, 8]);
      expect(r.scoringAnchors.reduce((sum, a) => sum + a.points, 0)).toBe(75);
      for (const a of r.scoringAnchors) {
        expect(a.high.length).toBeGreaterThan(10);
        expect(a.medium.length).toBeGreaterThan(10);
        expect(a.low.length).toBeGreaterThan(10);
      }
      expect(r.alternatives.length).toBeGreaterThanOrEqual(2);
      expect(r.fatalMisconceptions.length).toBeGreaterThanOrEqual(4);
      expect(r.sources.length).toBeGreaterThanOrEqual(2);
      expect(r.sources.length).toBeLessThanOrEqual(4);
      for (const src of r.sources) {
        expect(src.claim.length).toBeGreaterThan(5);
        expect(src.citation.length).toBeGreaterThan(10);
        expect(src.locator.length).toBeGreaterThan(5);
        expect(src.url).toMatch(/^https:\/\//);
      }
    }
  });

  it('数据治理：数据域/事务分析/质量血缘权限生命周期/一致性要点与三反例不误判，集中或联邦不误扣', () => {
    const r = essayRubricForTopic('论数据架构设计与数据治理')!;
    const all = JSON.stringify(r);
    for (const kw of ['业务数据域', '治理 owner', '事务', '分析', 'OLTP', 'OLAP', '建模',
      '质量规则', '血缘', '权限', '数据生命周期', '跨系统一致性', '对账', '数据湖',
      '目录工具', '责任人', '脱敏', '实时 ETL', '端到端', '集中式', '联邦', '湖仓',
      '不是唯一方案', 'steward']) {
      expect(all).toContain(kw);
    }
    // 反例落在低档/致命误解，合理替代落在高档
    expect(r.scoringAnchors[1].low).toContain('只采购数据湖/目录工具');
    expect(r.scoringAnchors[1].high).toContain('集中式或联邦治理');
    expect(r.scoringAnchors[1].high).toContain('湖仓不是唯一方案');
    expect(r.scoringAnchors[2].high).toContain('脱敏只是降低暴露的补充手段、不能替代权限');
    expect(r.scoringAnchors[2].low).toContain('以脱敏代替权限');
    expect(r.scoringAnchors[3].low).toContain('实时 ETL 天然保证端到端数据一致');
    expect(r.sources.map((s) => s.url)).toContain(
      'https://docs.cloud.google.com/bigquery/docs/data-governance');
    const ddia = r.sources.find((s) => s.citation.includes('Kleppmann'))!;
    expect(ddia.locator).toContain('第 3 章');
    expect(ddia.locator).toContain('Transaction Processing or Analytics?');
  });

  it('云原生：编排/声明式/资源/探针/发布回滚/持久化/可观测成本要点与两反例不误判，VM/单体不误扣', () => {
    const r = essayRubricForTopic('论云原生架构的落地实践')!;
    const all = JSON.stringify(r);
    for (const kw of ['容器', '编排', '声明式', 'requests', 'limits', 'readiness', 'liveness',
      'startup', '滚动发布', '回滚', '状态服务', '持久化', '可观测', '弹性', '成本',
      'VM', '模块化单体', '微服务', '副本', 'Pod 重启', '灾备', 'OOM', '节流']) {
      expect(all).toContain(kw);
    }
    expect(r.scoringAnchors[2].high).toContain('readiness 失败只是摘除流量不重启容器');
    expect(r.scoringAnchors[2].low).toContain('readiness 失败等同于容器必须重启');
    expect(r.scoringAnchors[3].high).toContain('副本增多与 Pod 重启不能代替持久数据恢复或灾备');
    expect(r.scoringAnchors[1].high).toContain('模块化单体');
    expect(r.sources.map((s) => s.url)).toContain(
      'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/');
    expect(r.sources.map((s) => s.url)).toContain(
      'https://kubernetes.io/docs/concepts/workloads/pods/probes/');
    expect(r.sources.map((s) => s.url)).toContain(
      'https://kubernetes.io/docs/concepts/storage/persistent-volumes');
  });

  it('遗留演进：盘点/绞杀与防腐层区别/切片/对账所有权/双写补偿/回滚前滚要点与三反例不误判', () => {
    const r = essayRubricForTopic('论架构演进与遗留系统改造')!;
    const all = JSON.stringify(r);
    for (const kw of ['依赖盘点', '绞杀', '防腐层', '迁移切片', '数据对账', '状态所有权',
      '双写', '补偿', '回滚', '前滚', '路由切回', '未同步的写入', '逐步迁移',
      '门面', '翻译', '不可逆点', '幂等']) {
      expect(all).toContain(kw);
    }
    expect(r.scoringAnchors[4].high).toContain('不能撤销新系统已经产生且未同步的写入');
    expect(r.scoringAnchors[4].low).toContain('把路由切回即可恢复原状');
    expect(r.scoringAnchors[2].high).toContain('两者职责分开论证');
    expect(r.scoringAnchors[2].low).toContain('绞杀门面就等于防腐层');
    expect(r.scoringAnchors[1].high).toContain('不是所有系统都适合逐步迁移');
    expect(r.sources.map((s) => s.url)).toContain(
      'https://learn.microsoft.com/en-us/azure/architecture/patterns/strangler-fig');
    expect(r.sources.map((s) => s.url)).toContain(
      'https://learn.microsoft.com/en-us/azure/architecture/patterns/anti-corruption-layer');
  });
});
