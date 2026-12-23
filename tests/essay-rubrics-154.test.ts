// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { ESSAY_TOPICS } from '../src/domain/exam.js';
import {
  ESSAY_TOPIC_RUBRICS,
  essayRubricForTopic,
} from '../src/domain/essay-rubrics.js';

const NEW_TOPICS: Record<string, string> = {
  '论微服务架构的拆分与治理': 'kp-317',
  '论系统性能优化的方法与实践': 'kp-310',
  '论系统安全架构设计': 'kp-311',
};

describe('#154 论文第二批三主题 rubric', () => {
  it('9 ready + 3 pending（#162 后），topics 12 原字符串同序，新三主题 kp 主关联正确', () => {
    expect(ESSAY_TOPIC_RUBRICS.map((r) => r.topic)).toEqual([...ESSAY_TOPICS]);
    expect(ESSAY_TOPIC_RUBRICS.filter((r) => r.status === 'ready')).toHaveLength(9);
    expect(ESSAY_TOPIC_RUBRICS.filter((r) => r.status === 'pending')).toHaveLength(3);
    for (const [topic, kp] of Object.entries(NEW_TOPICS)) {
      const r = essayRubricForTopic(topic)!;
      expect(r.status).toBe('ready');
      expect(r.kpSlug).toBe(kp);
    }
    expect(essayRubricForTopic('论微服务架构的拆分与治理')!.scopeNote).toContain('kp-303');
    expect(essayRubricForTopic('论微服务架构的拆分与治理')!.scopeNote).toContain('kp-605');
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

  it('微服务：边界/数据/事务/治理要点与两反例不误判，模块化单体不误扣', () => {
    const r = essayRubricForTopic('论微服务架构的拆分与治理')!;
    const all = JSON.stringify(r);
    for (const kw of ['限界上下文', '团队所有权', '数据所有权', '事务边界', '同步', '异步',
      '服务发现', '契约', '超时', '退避', '熔断', '幂等', '可观测', '模块化单体',
      '共用物理实例', '共享表', 'at-least-once', '业务恰好一次', '重复扣款', '无法独立']) {
      expect(all).toContain(kw);
    }
    // 反例落在低档/致命误解，合理替代落在高档/替代组织
    expect(r.scoringAnchors[2].low).toContain('重复扣款');
    expect(r.scoringAnchors[2].high).toContain('共用物理实例');
    expect(r.scoringAnchors[1].high).toContain('模块化单体');
    expect(r.sources.map((s) => s.url)).toContain(
      'https://learn.microsoft.com/en-us/azure/architecture/microservices/model/domain-analysis');
    expect(r.sources.map((s) => s.url)).toContain(
      'https://learn.microsoft.com/en-us/azure/architecture/microservices/design/data-considerations');
  });

  it('性能：负载模型/SLI/基线/峰值/回滚要点与两反例不误判', () => {
    const r = essayRubricForTopic('论系统性能优化的方法与实践')!;
    const all = JSON.stringify(r);
    for (const kw of ['负载模型', 'p95', 'p99', '吞吐', '错误率', '预算', '测量定位',
      '基线', '峰值', '压测', '回滚', '尾延迟', '热点', '排队', '单机 QPS', '缓存',
      '一致', '异步', '积压', '热点 SKU', '锁', '读写']) {
      expect(all).toContain(kw);
    }
    expect(r.scoringAnchors[3].high).toContain('p99 超 SLO');
    expect(r.scoringAnchors[3].low).toContain('热点 SKU');
    expect(r.sources.map((s) => s.url)).toContain('https://sre.google/sre-book/handling-overload/');
    expect(r.sources.map((s) => s.url)).toContain('https://sre.google/sre-book/service-best-practices/');
  });

  it('安全：资产/威胁/边界/权限矩阵/密钥审计要点与两反例不误判', () => {
    const r = essayRubricForTopic('论系统安全架构设计')!;
    const all = JSON.stringify(r);
    for (const kw of ['资产', '威胁模型', '信任边界', '权限矩阵', '认证≠授权', '对象级',
      '最小权限', '持续评估', 'TLS', '密钥', '轮换', '撤销', '审计', '零信任',
      '每包重新登录', '误拒', '恢复', '他人资源', 'TLS 终止后']) {
      expect(all).toContain(kw);
    }
    expect(r.scoringAnchors[2].high).toContain('他人资源');
    expect(r.scoringAnchors[3].high).toContain('TLS 终止后');
    expect(r.sources.map((s) => s.url)).toContain('https://csrc.nist.gov/pubs/sp/800/207/final');
    const nist = r.sources.find((s) => s.citation.includes('800-207'))!;
    expect(nist.locator).toContain('§2.1');
  });
});
