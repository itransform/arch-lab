// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { Db } from '../db/database.js';
import { knowledgePoints } from './learning.js';

/**
 * M5 三科分数预测：只做区间估计，不伪造精确分。
 * - 综合：近期加权正确率（越新权重越高）+ 知识点掌握度 + 综合模拟考；
 * - 案例：案例演练自评得分率 + 案例模拟考 + 掌握度（自评打折防虚高）；
 * - 论文：AI 批改/自评（自评打折）+ 论文模拟考。
 * 样本越少区间越宽、置信度越低；完全无数据时 score=null 明确标注样本不足。
 * 及格线 45 分（满分 75）。全部按 user_id 隔离。
 */

export const PASS_SCORE = 45;
export const FULL_SCORE = 75;

export interface PredictionComponent {
  key: string;
  label: string;
  /** 折算到 75 分制的分值。 */
  score: number;
  weight: number;
  sampleSize: number;
}

export interface SubjectPrediction {
  subject: 'comprehensive' | 'case' | 'essay';
  label: string;
  /** 点估计；无任何数据为 null。 */
  score: number | null;
  low: number;
  high: number;
  confidence: 'high' | 'medium' | 'low' | 'insufficient';
  confidenceLabel: string;
  sampleSize: number;
  passOutlook: string;
  components: PredictionComponent[];
  suggestions: string[];
}

const clampScore = (v: number) => Math.max(0, Math.min(FULL_SCORE, v));
const round1 = (v: number) => Math.round(v);

/**
 * 纯函数：由加权分量合成区间预测。
 * 区间半宽随有效样本增大而收窄（样本 0 → ±22，样本 ≥150 → ±4），
 * 分量之间分歧大时额外放宽。
 */
export function predictFromComponents(
  subject: SubjectPrediction['subject'],
  label: string,
  components: PredictionComponent[],
  suggestions: string[],
): SubjectPrediction {
  const usable = components.filter((c) => c.weight > 0 && c.sampleSize > 0);
  const sampleSize = usable.reduce((s, c) => s + c.sampleSize, 0);
  if (usable.length === 0) {
    return {
      subject, label, score: null, low: 0, high: FULL_SCORE,
      confidence: 'insufficient', confidenceLabel: '样本不足',
      sampleSize: 0,
      passOutlook: '暂无数据，无法判断；先完成一些练习再看预测。',
      components: [], suggestions,
    };
  }
  const weightSum = usable.reduce((s, c) => s + c.weight, 0);
  const estimate = clampScore(
    usable.reduce((s, c) => s + clampScore(c.score) * c.weight, 0) / weightSum,
  );
  const spread = Math.max(...usable.map((c) => c.score)) - Math.min(...usable.map((c) => c.score));
  const baseHalf = 22 - 18 * (1 - Math.exp(-sampleSize / 60));
  const half = Math.min(24, baseHalf + Math.min(6, spread / 4));
  const low = round1(clampScore(estimate - half));
  const high = round1(clampScore(estimate + half));
  const confidence: SubjectPrediction['confidence'] =
    sampleSize >= 150 && half <= 8 ? 'high' : sampleSize >= 75 ? 'medium' : 'low';
  const confidenceLabel =
    confidence === 'high' ? '置信度高' : confidence === 'medium' ? '置信度中' : '置信度低（样本少，区间已放宽）';
  const passOutlook =
    low >= PASS_SCORE
      ? '区间下限已过及格线，保持节奏并查漏补缺。'
      : high < PASS_SCORE
        ? '区间上限仍低于及格线，需要集中补强。'
        : estimate >= PASS_SCORE
          ? '当前样本下及格与否尚不确定。'
          : '当前样本下及格与否尚不确定。';
  return {
    subject, label, score: round1(estimate), low, high,
    confidence, confidenceLabel, sampleSize, passOutlook,
    components: usable.map((c) => ({ ...c, score: round1(clampScore(c.score)) })),
    suggestions,
  };
}

function insufficient(subject: SubjectPrediction['subject'], label: string, sampleSize: number, message: string): SubjectPrediction {
  return { subject, label, score: null, low: 0, high: FULL_SCORE, confidence: 'insufficient',
    confidenceLabel: '样本不足，暂不预测', sampleSize, passOutlook: message, components: [], suggestions: [message] };
}

/** 近期加权正确率：半衰期 14 天，返回折算分与有效样本。 */
export function weightedAccuracy(
  attempts: { correct: number; ageDays: number }[],
): { score: number; sampleSize: number } | null {
  if (attempts.length === 0) return null;
  let weightedCorrect = 0;
  let weightedTotal = 0;
  for (const a of attempts) {
    const w = Math.pow(0.5, Math.max(0, a.ageDays) / 14);
    weightedTotal += w;
    if (a.correct) weightedCorrect += w;
  }
  if (weightedTotal === 0) return null;
  return {
    score: (weightedCorrect / weightedTotal) * FULL_SCORE,
    sampleSize: attempts.length,
  };
}

function simComponent(
  db: Db,
  userId: number,
  subject: string,
  weight: number,
): PredictionComponent | null {
  const rows = db
    .prepare(
      `SELECT score, max_score FROM simulations
       WHERE user_id = ? AND subject = ? AND status = 'submitted' AND score IS NOT NULL
       ORDER BY id DESC LIMIT 5`,
    )
    .all(userId, subject) as { score: number; max_score: number }[];
  if (rows.length === 0) return null;
  // 最近一次权重最高。
  let weighted = 0;
  let weights = 0;
  rows.forEach((r, i) => {
    const w = Math.pow(0.7, i);
    weighted += (r.score / Math.max(1, r.max_score)) * FULL_SCORE * w;
    weights += w;
  });
  return {
    key: `sim-${subject}`, label: '模拟考', score: weighted / weights,
    weight, sampleSize: rows.length,
  };
}

export function predictScores(db: Db, userId: number) {
  const points = knowledgePoints(db, userId);
  const masteryValues = points.filter((p) => p.mastery !== null);
  const avgMastery = masteryValues.length
    ? masteryValues.reduce((s, p) => s + (p.mastery ?? 0), 0) / masteryValues.length
    : null;
  const coverage = points.length
    ? points.filter((p) => p.studied).length / points.length
    : 0;
  const weak = points
    .filter((p) => p.attempts > 0)
    .sort((a, b) => (a.mastery ?? 0) - (b.mastery ?? 0))
    .slice(0, 3);

  // ---- 综合知识
  // AL-06：预测优先未见真题首答，练习/重复作答不混入首答正确率。
  const attemptRows = db
    .prepare(
      `SELECT a.correct, (julianday('now') - julianday(a.created_at)) AS age_days
       FROM attempts a JOIN questions q ON q.id = a.question_id
       WHERE a.user_id = ? AND q.provenance = 'past_exam'
         AND q.review_status = 'approved' AND q.retired = 0
         AND a.id = (SELECT MIN(a2.id) FROM attempts a2
                     WHERE a2.user_id = a.user_id AND a2.question_id = a.question_id)
       ORDER BY a.id DESC LIMIT 300`,
    )
    .all(userId) as { correct: number; age_days: number }[];
  const practiceRows = attemptRows.length ? [] : (db.prepare(
      `SELECT a.correct, (julianday('now') - julianday(a.created_at)) AS age_days
       FROM attempts a JOIN questions q ON q.id = a.question_id
       WHERE a.user_id = ? AND q.review_status = 'approved' AND q.retired = 0
         AND a.id = (SELECT MIN(a2.id) FROM attempts a2
                     WHERE a2.user_id = a.user_id AND a2.question_id = a.question_id)
       ORDER BY a.id DESC LIMIT 300`).all(userId) as { correct: number; age_days: number }[]);
  const firstRows = attemptRows.length ? attemptRows : practiceRows;
  const weighted = weightedAccuracy(
    firstRows.map((r) => ({ correct: r.correct, ageDays: r.age_days ?? 0 })),
  );
  const comprehensiveComponents: PredictionComponent[] = [];
  if (weighted) {
    comprehensiveComponents.push({
      key: 'accuracy', label: attemptRows.length ? '真题首答正确率（练习分不混入）' : '练习首答正确率（暂无真题首答，单独标注）', score: weighted.score,
      weight: 0.5, sampleSize: weighted.sampleSize,
    });
  }
  if (avgMastery !== null) {
    // 掌握度按覆盖率打折：只学一小部分时不能代表全卷。
    comprehensiveComponents.push({
      key: 'mastery', label: '知识点掌握度',
      score: avgMastery * (0.5 + 0.5 * coverage) * FULL_SCORE,
      weight: 0.2, sampleSize: 1,
    });
  }
  const compSim = simComponent(db, userId, 'comprehensive', 0.3);
  if (compSim) comprehensiveComponents.push(compSim);
  const distinct = db.prepare(
    `SELECT COUNT(DISTINCT a.question_id) AS n, COUNT(DISTINCT kp.domain_id) AS domains
     FROM attempts a JOIN questions q ON q.id = a.question_id
     LEFT JOIN knowledge_points kp ON kp.id = q.kp_id
     WHERE a.user_id = ? AND q.review_status = 'approved' AND q.retired = 0`,
  ).get(userId) as { n: number; domains: number };
  const compUnlocked = (distinct.n >= 30 && distinct.domains >= 5) || !!compSim;
  const comprehensive = !compUnlocked
    ? insufficient('comprehensive', '综合知识', distinct.n,
        `样本不足，暂不预测。已答 ${distinct.n}/30 题，还差 ${Math.max(0, 30 - distinct.n)} 题，需覆盖至少 5 个知识域，当前 ${distinct.domains} 个，或完成 1 次综合模拟后解锁。`)
    : predictFromComponents(
    'comprehensive', '综合知识', comprehensiveComponents,
    [
      ...(weak.length
        ? [`优先补薄弱知识点：${weak.map((p) => p.name).join('、')}。`]
        : ['先刷一组混合题并学几张精讲卡，预测会随样本增加收窄。']),
      ...(compSim ? [] : ['尚未做综合模拟考，做一次 75 题全真模拟能显著提高预测可信度。']),
    ],
  );

  // ---- 案例分析
  const drills = db
    .prepare(
      `SELECT self_score, max_score FROM case_drills
       WHERE user_id = ? AND self_reviewed = 1 ORDER BY id DESC LIMIT 10`,
    )
    .all(userId) as { self_score: number; max_score: number }[];
  const caseComponents: PredictionComponent[] = [];
  if (drills.length) {
    const rate =
      drills.reduce((s, d) => s + d.self_score, 0) /
      Math.max(1, drills.reduce((s, d) => s + d.max_score, 0));
    caseComponents.push({
      key: 'case-drills', label: '案例演练自评（打折）',
      score: rate * 0.9 * FULL_SCORE, weight: 0.45, sampleSize: drills.length,
    });
  }
  const caseSim = simComponent(db, userId, 'case', 0.4);
  if (caseSim) caseComponents.push(caseSim);
  // 掌握度仅作补充：没有案例演练/模拟时不凭掌握度单独出预测。
  if (avgMastery !== null && caseComponents.length > 0) {
    caseComponents.push({
      key: 'mastery', label: '知识点掌握度',
      score: avgMastery * FULL_SCORE, weight: 0.15, sampleSize: 1,
    });
  }
  const casePrediction = !(drills.length >= 3 || caseSim)
    ? insufficient('case', '案例分析', drills.length,
        `样本不足，暂不预测。已完成 ${drills.length}/3 道案例题，还差 ${Math.max(0, 3 - drills.length)} 道，或完成 1 次案例模拟后解锁。`)
    : predictFromComponents(
    'case', '案例分析', caseComponents,
    drills.length
      ? ['对照参考要点复盘遗漏子问题，案例分主要丢在要点不全与缺少量化。']
      : ['尚未做案例演练，先完成 2-3 道案例自评再看预测。'],
  );

  // ---- 论文
  const reviews = db
    .prepare(
      `SELECT kind, score FROM essay_reviews
       WHERE user_id = ? AND score IS NOT NULL ORDER BY id DESC LIMIT 10`,
    )
    .all(userId) as { kind: string; score: number }[];
  const essayComponents: PredictionComponent[] = [];
  if (reviews.length) {
    let weightedSum = 0;
    let weights = 0;
    reviews.forEach((r, i) => {
      const w = Math.pow(0.8, i) * (r.kind === 'ai' ? 1 : 0.8);
      // 自评分打九折，防虚高。
      weightedSum += (r.kind === 'ai' ? r.score : r.score * 0.9) * w;
      weights += w;
    });
    essayComponents.push({
      key: 'essay-reviews', label: '论文批改/自评（自评打折）',
      score: weightedSum / weights, weight: 0.6, sampleSize: reviews.length,
    });
  }
  const essaySim = simComponent(db, userId, 'essay', 0.4);
  if (essaySim) essayComponents.push(essaySim);
  const essay = !(reviews.length >= 1 || essaySim)
    ? insufficient('essay', '论文', reviews.length,
        '样本不足，暂不预测。完成至少 1 篇完整论文并评分后解锁。')
    : predictFromComponents(
    'essay', '论文', essayComponents,
    reviews.length
      ? ['准备 2-3 个可复用的项目素材，摘要与量化效果提前打磨成模板。']
      : ['尚未写论文并评分，先完成一篇并自评（或 AI 批改）再看预测。'],
  );

  const subjects = [comprehensive, casePrediction, essay];
  const weakest = subjects
    .filter((s) => s.score !== null)
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0] ?? null;
  return {
    passScore: PASS_SCORE,
    fullScore: FULL_SCORE,
    subjects,
    weakestSubject: weakest?.subject ?? null,
    basis: {
      updatedAt: new Date().toISOString().slice(0, 10),
      distinctAnswered: distinct.n,
      domainsCovered: distinct.domains,
      recentAccuracy: weighted ? Math.round((weighted.score / FULL_SCORE) * 100) : null,
      latestSimScore: compSim ? Math.round(compSim.score) : null,
    },
    note: '预测为区间估计，样本越少区间越宽；不构成考试结果保证。',
  };
}
