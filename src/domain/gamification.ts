// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { Db } from '../db/database.js';
import { knowledgePoints, reviewCardActiveSql, STAGES } from './learning.js';

/**
 * M5 激励体系：经验/等级/连击、成就、每日与阶段挑战、知识版图、五维画像。
 * 经验由学习行为确定性折算（不单独记流水，避免重复发放），挑战奖励经
 * xp_events 幂等入账；成就解锁落库记录时间。全部按 user_id 隔离，
 * 专注模式下前端隐藏整套激励元素。
 */

export interface GamificationStats {
  attempts: number;
  correct: number;
  lessonsStudied: number;
  cardReviews: number;
  simulations: number;
  caseDrills: number;
  essaysFinished: number;
  bookmarks: number;
  streakDays: number;
  todayAttempts: number;
  todayLessons: number;
  todayCardReviews: number;
}

function gatherStats(db: Db, userId: number): GamificationStats {
  const one = (sql: string) =>
    (db.prepare(sql).get(userId) as { n: number }).n;
  const attempts = db
    .prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(correct), 0) AS correct,
              SUM(CASE WHEN date(created_at) = date('now') THEN 1 ELSE 0 END) AS today
       FROM attempts WHERE user_id = ?`,
    )
    .get(userId) as { total: number; correct: number; today: number };
  const activeDays = db
    .prepare(
      `SELECT DISTINCT day FROM (
         SELECT date(created_at) AS day FROM attempts WHERE user_id = @userId
         UNION SELECT date(last_studied_at) FROM lesson_progress
           WHERE user_id = @userId AND last_studied_at IS NOT NULL
         UNION SELECT date(created_at) FROM case_drills WHERE user_id = @userId
         UNION SELECT date(submitted_at) FROM simulations
           WHERE user_id = @userId AND submitted_at IS NOT NULL
       ) WHERE day IS NOT NULL ORDER BY day DESC`,
    )
    .all({ userId }) as { day: string }[];
  // 连击：从今天（或昨天，允许当天未学不断连）往前数连续活跃天数。
  let streakDays = 0;
  const daySet = new Set(activeDays.map((r) => r.day));
  const cursor = new Date();
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  if (!daySet.has(fmt(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (daySet.has(fmt(cursor))) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return {
    attempts: attempts.total,
    correct: attempts.correct,
    lessonsStudied: one(
      'SELECT COUNT(*) AS n FROM lesson_progress WHERE user_id = ? AND study_count > 0',
    ),
    cardReviews: one(
      'SELECT COALESCE(SUM(repetitions), 0) AS n FROM review_cards WHERE user_id = ?',
    ),
    simulations: one(
      "SELECT COUNT(*) AS n FROM simulations WHERE user_id = ? AND status = 'submitted'",
    ),
    caseDrills: one('SELECT COUNT(*) AS n FROM case_drills WHERE user_id = ?'),
    essaysFinished: one(
      "SELECT COUNT(*) AS n FROM essays WHERE user_id = ? AND status = 'finished'",
    ),
    bookmarks: one('SELECT COUNT(*) AS n FROM bookmarks WHERE user_id = ?'),
    streakDays,
    todayAttempts: attempts.today ?? 0,
    todayLessons: one(
      `SELECT COUNT(*) AS n FROM lesson_progress
       WHERE user_id = ? AND date(last_studied_at) = date('now')`,
    ),
    todayCardReviews: one(
      `SELECT COUNT(*) AS n FROM review_cards
       WHERE user_id = ? AND date(last_reviewed_at) = date('now')`,
    ),
  };
}

/** 经验折算纯函数：答对权重最高，鼓励理解而非刷量。 */
export function xpFromStats(stats: GamificationStats): number {
  return (
    stats.correct * 10 +
    (stats.attempts - stats.correct) * 2 +
    stats.lessonsStudied * 30 +
    stats.cardReviews * 5 +
    stats.simulations * 50 +
    stats.caseDrills * 40 +
    stats.essaysFinished * 60 +
    stats.streakDays * 5
  );
}

/** 等级纯函数：升级所需经验递增（100, 300, 600, 1000, …）。 */
export function levelFromXp(xp: number): {
  level: number;
  title: string;
  currentLevelXp: number;
  nextLevelXp: number;
  progress: number;
} {
  const titles = ['入门学徒', '架构学徒', '方案设计者', '系统架构师', '首席架构师', '架构宗师'];
  let level = 1;
  let threshold = 0;
  let next = 100;
  while (xp >= next) {
    level += 1;
    threshold = next;
    next = threshold + level * 100;
  }
  return {
    level,
    title: titles[Math.min(titles.length - 1, Math.floor((level - 1) / 2))],
    currentLevelXp: xp - threshold,
    nextLevelXp: next - threshold,
    progress: next === threshold ? 1 : (xp - threshold) / (next - threshold),
  };
}

interface AchievementDef {
  key: string;
  name: string;
  description: string;
  target: number;
  value: (s: GamificationStats) => number;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { key: 'first-quiz', name: '初试锋芒', description: '完成第一次答题', target: 1, value: (s) => s.attempts },
  { key: 'quiz-100', name: '百题斩', description: '累计答题 100 道', target: 100, value: (s) => s.attempts },
  { key: 'quiz-500', name: '五百题场', description: '累计答题 500 道', target: 500, value: (s) => s.attempts },
  { key: 'correct-100', name: '精准打击', description: '累计答对 100 道', target: 100, value: (s) => s.correct },
  { key: 'lesson-10', name: '精讲入门', description: '学完 10 张精讲卡', target: 10, value: (s) => s.lessonsStudied },
  { key: 'lesson-45', name: '全图点亮', description: '学完 45 张精讲卡', target: 45, value: (s) => s.lessonsStudied },
  { key: 'cards-50', name: '记忆大师', description: '记忆卡复习 50 次', target: 50, value: (s) => s.cardReviews },
  { key: 'sim-1', name: '全真首考', description: '完成第一次模拟考交卷', target: 1, value: (s) => s.simulations },
  { key: 'sim-6', name: '考场老手', description: '完成 6 次模拟考交卷', target: 6, value: (s) => s.simulations },
  { key: 'case-5', name: '案例攻坚', description: '完成 5 次案例演练', target: 5, value: (s) => s.caseDrills },
  { key: 'essay-1', name: '论文开篇', description: '完成第一篇论文', target: 1, value: (s) => s.essaysFinished },
  { key: 'essay-3', name: '妙笔生花', description: '完成 3 篇论文', target: 3, value: (s) => s.essaysFinished },
  { key: 'streak-7', name: '七日连击', description: '连续学习 7 天', target: 7, value: (s) => s.streakDays },
  { key: 'streak-21', name: '习惯成自然', description: '连续学习 21 天', target: 21, value: (s) => s.streakDays },
];

export interface Challenge {
  key: string;
  kind: 'daily' | 'stage';
  name: string;
  description: string;
  target: number;
  progress: number;
  done: boolean;
  claimed: boolean;
  rewardXp: number;
}

function buildChallenges(
  db: Db,
  userId: number,
  stats: GamificationStats,
): Challenge[] {
  const today = new Date().toISOString().slice(0, 10);
  const claimed = new Set(
    (db
      .prepare('SELECT challenge_key FROM challenge_claims WHERE user_id = ?')
      .all(userId) as { challenge_key: string }[]).map((r) => r.challenge_key),
  );
  const due = (db
    .prepare(
      `SELECT COUNT(*) AS n FROM review_cards c
       WHERE c.user_id = ? AND c.next_review_at <= datetime('now')
         AND ${reviewCardActiveSql('c')}`,
    )
    .get(userId) as { n: number }).n;
  const daily: Challenge[] = [
    {
      key: `daily-${today}-quiz`, kind: 'daily', name: '今日刷题 10 道',
      description: '完成 10 道练习题', target: 10,
      progress: Math.min(10, stats.todayAttempts),
      done: stats.todayAttempts >= 10, claimed: false, rewardXp: 20,
    },
    {
      key: `daily-${today}-lesson`, kind: 'daily', name: '今日精讲 1 张',
      description: '学完 1 张精讲卡', target: 1,
      progress: Math.min(1, stats.todayLessons),
      done: stats.todayLessons >= 1, claimed: false, rewardXp: 15,
    },
    {
      key: `daily-${today}-review`, kind: 'daily', name: '清空到期复习',
      description: '复习全部到期记忆卡', target: 1,
      progress: due === 0 && stats.cardReviews > 0 ? 1 : 0,
      done: due === 0 && stats.cardReviews > 0, claimed: false, rewardXp: 15,
    },
  ];
  const points = knowledgePoints(db, userId);
  const stageChallenges: Challenge[] = STAGES.filter((s) => s.stage < 5).map(({ stage, name }) => {
    const inStage = points.filter((p) => p.stage === stage);
    const studied = inStage.filter((p) => p.studied).length;
    return {
      key: `stage-${stage}-complete`, kind: 'stage' as const,
      name: `阶段挑战：${name}`,
      description: `学完第 ${stage} 阶段全部 ${inStage.length} 个知识点精讲`,
      target: inStage.length, progress: studied,
      done: inStage.length > 0 && studied >= inStage.length,
      claimed: false, rewardXp: 100,
    };
  });
  return [...daily, ...stageChallenges].map((c) => ({
    ...c,
    claimed: claimed.has(c.key),
  }));
}

/** 领取挑战奖励：未完成/已领取拒绝，经验幂等入账。 */
export function claimChallenge(db: Db, userId: number, key: string) {
  const stats = gatherStats(db, userId);
  const challenge = buildChallenges(db, userId, stats).find((c) => c.key === key);
  if (!challenge) return { ok: false as const, error: 'not_found', status: 404 };
  if (!challenge.done) return { ok: false as const, error: 'not_done', status: 409 };
  if (challenge.claimed) return { ok: false as const, error: 'already_claimed', status: 409 };
  db.transaction(() => {
    db.prepare('INSERT INTO challenge_claims (user_id, challenge_key) VALUES (?, ?)')
      .run(userId, key);
    db.prepare(
      `INSERT OR IGNORE INTO xp_events (user_id, event_key, points, reason)
       VALUES (?, ?, ?, ?)`,
    ).run(userId, `challenge:${key}`, challenge.rewardXp, challenge.name);
  })();
  return { ok: true as const, rewardXp: challenge.rewardXp };
}

/** 知识版图：按知识域的覆盖与掌握状态。 */
function territory(db: Db, userId: number) {
  const points = knowledgePoints(db, userId);
  const domains = db
    .prepare('SELECT slug, name FROM knowledge_domains ORDER BY sort_order')
    .all() as { slug: string; name: string }[];
  return domains.map((d) => {
    const inDomain = points.filter((p) => p.domainSlug === d.slug);
    const studied = inDomain.filter((p) => p.studied).length;
    const masteryValues = inDomain.filter((p) => p.mastery !== null);
    const avgMastery = masteryValues.length
      ? masteryValues.reduce((s, p) => s + (p.mastery ?? 0), 0) / masteryValues.length
      : null;
    const coverage = inDomain.length ? studied / inDomain.length : 0;
    const status =
      coverage >= 1 && (avgMastery ?? 0) >= 0.7
        ? '已占领'
        : studied > 0 || masteryValues.length > 0
          ? '已点亮'
          : '未探索';
    return {
      domainSlug: d.slug, domainName: d.name,
      totalPoints: inDomain.length, studiedPoints: studied,
      coverage, averageMastery: avgMastery, status,
    };
  });
}

const PROFILE_DIMENSIONS: { key: string; name: string; domains: string[] }[] = [
  { key: 'foundation', name: '基础知识', domains: ['computer-systems', 'operating-systems', 'networks'] },
  { key: 'architecture', name: '架构设计', domains: ['architecture', 'design-patterns', 'security'] },
  { key: 'data-distributed', name: '数据与分布式', domains: ['databases', 'emerging-tech'] },
  { key: 'engineering', name: '工程实践', domains: ['software-engineering', 'project-management'] },
];

/** 五维能力画像：四维来自知识域掌握度，第五维来自案例/论文表现。 */
function profile(db: Db, userId: number) {
  const points = knowledgePoints(db, userId);
  const dims = PROFILE_DIMENSIONS.map((dim) => {
    const inDim = points.filter((p) => dim.domains.includes(p.domainSlug));
    const withMastery = inDim.filter((p) => p.mastery !== null);
    const studiedRate = inDim.length
      ? inDim.filter((p) => p.studied).length / inDim.length
      : 0;
    const avgMastery = withMastery.length
      ? withMastery.reduce((s, p) => s + (p.mastery ?? 0), 0) / withMastery.length
      : null;
    const score = avgMastery === null
      ? Math.round(studiedRate * 40)
      : Math.round((avgMastery * 0.75 + studiedRate * 0.25) * 100);
    return {
      key: dim.key, name: dim.name, score,
      sampleSize: withMastery.reduce((s, p) => s + p.attempts, 0),
    };
  });
  const caseRate = db
    .prepare(
      `SELECT COALESCE(SUM(self_score), 0) AS score, COALESCE(SUM(max_score), 0) AS max_score,
              COUNT(*) AS n FROM case_drills WHERE user_id = ? AND self_reviewed = 1`,
    )
    .get(userId) as { score: number; max_score: number; n: number };
  const essayReviews = db
    .prepare(
      `SELECT AVG(score) AS avg_score, COUNT(*) AS n FROM essay_reviews
       WHERE user_id = ? AND score IS NOT NULL`,
    )
    .get(userId) as { avg_score: number | null; n: number };
  const parts: number[] = [];
  if (caseRate.max_score > 0) parts.push((caseRate.score / caseRate.max_score) * 100);
  if (essayReviews.avg_score !== null) parts.push((essayReviews.avg_score / 75) * 100);
  dims.push({
    key: 'case-essay',
    name: '案例论文',
    score: parts.length ? Math.round(parts.reduce((s, v) => s + v, 0) / parts.length) : 0,
    sampleSize: caseRate.n + essayReviews.n,
  });
  return dims;
}

export function gamification(db: Db, userId: number) {
  const stats = gatherStats(db, userId);
  const bonusXp = (db
    .prepare('SELECT COALESCE(SUM(points), 0) AS n FROM xp_events WHERE user_id = ?')
    .get(userId) as { n: number }).n;
  const xp = xpFromStats(stats) + bonusXp;
  const level = levelFromXp(xp);

  // 成就解锁同步落库（记录首次解锁时间）。
  const unlockedRows = db
    .prepare(
      'SELECT achievement_key, unlocked_at FROM achievement_unlocks WHERE user_id = ?',
    )
    .all(userId) as { achievement_key: string; unlocked_at: string }[];
  const unlockedMap = new Map(unlockedRows.map((r) => [r.achievement_key, r.unlocked_at]));
  const insertUnlock = db.prepare(
    'INSERT OR IGNORE INTO achievement_unlocks (user_id, achievement_key) VALUES (?, ?)',
  );
  const achievements = ACHIEVEMENTS.map((def) => {
    const value = def.value(stats);
    const unlocked = value >= def.target;
    if (unlocked && !unlockedMap.has(def.key)) {
      insertUnlock.run(userId, def.key);
      unlockedMap.set(def.key, new Date().toISOString());
    }
    return {
      key: def.key, name: def.name, description: def.description,
      target: def.target, progress: Math.min(value, def.target),
      unlocked, unlockedAt: unlocked ? (unlockedMap.get(def.key) ?? null) : null,
    };
  });

  return {
    xp,
    bonusXp,
    level,
    streakDays: stats.streakDays,
    stats,
    achievements,
    challenges: buildChallenges(db, userId, stats),
    territory: territory(db, userId),
    profile: profile(db, userId),
  };
}
