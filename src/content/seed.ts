// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from '../db/database.js';

/**
 * 内容包种子导入：自有知识点体系、精讲卡、变式题（作者 lutao），
 * 以及 CC BY-SA 4.0 开源真题包 content/past-exam.json（署名与许可见
 * 该文件 attribution 字段、content/MANIFEST.md 与 THIRD_PARTY_NOTICES.md；
 * 真题包不属于 lutao 原创）。
 * 导入幂等：按 slug / content_key upsert，重复启动不产生重复数据；
 * 题目 upsert 不更新 review_status / provenance / exam_year / source_note / retired
 * （retired 仅新库插入时按内容包标记落 1，存量行由迁移停用），
 * 因此用户在审核区对题目的状态变更（存疑、放行等）不会被 seed 回滚，
 * 答题记录、记忆卡等个人数据完全不受影响。
 */

// #152 这12道原key仅深化解析。既有审批状态/停用是用户决定，
// 对这批旧行只刷新仍可练且未人工编辑的内容；其他批次沿用原 upsert。
const approvedExplanationRefreshKeys = [
  'past-2024-autumn-8',
  'past-2024-autumn-33',
  'past-2024-autumn-35',
  'past-2024-autumn-44',
  'past-2024-autumn-46',
  'past-2024-autumn-57',
  'past-2024-autumn-70',
  'past-2025-autumn-21',
  'past-2025-autumn-40',
  'past-2025-autumn-63',
  'past-2025-spring-4',
  'past-2025-spring-44',
] as const;

export interface KnowledgePack {
  version: number;
  domains: { slug: string; name: string; sortOrder: number }[];
  points: {
    slug: string;
    name: string;
    domainSlug: string;
    abbreviation: string;
    stage: number;
    frequencyLabel: string;
    examFrequency: number;
    essence: string;
    sortOrder: number;
  }[];
  prerequisites: { fromSlug: string; toSlug: string; note: string }[];
  lessons: {
    kpSlug: string;
    title: string;
    definition: string;
    why: string;
    examFocus: string;
    pitfalls: string;
    mnemonic: string;
    diagramRef: string | null;
    diagramCaption: string;
    /** 来源标注（可选）：如自编方向材料、待审核；旧内容包可缺省。 */
    sourceNote?: string;
    /** 论文提纲素材（可选）：自编提纲，非真题范文；旧内容包可缺省。 */
    essayOutline?: string;
  }[];
}

export interface QuestionPack {
  version: number;
  questions: {
    contentKey: string;
    kpSlug: string | null;
    subject: string;
    qtype: string;
    stem: string;
    options: string[];
    answer: string[];
    explanation: string;
    provenance: string;
    sourceNote: string;
    reviewStatus: string;
    examYear: number | null;
    examSession: string | null;
    imageRef: string | null;
    /** 确证隔离停用标记（可选）：新库插入即 retired=1，审核 approve 不复活。 */
    retired?: boolean;
  }[];
}

export interface PastExamPack extends QuestionPack {
  attribution: {
    title: string;
    sourceRepository: string;
    sourceCommit: string;
    upstreamRepository: string;
    upstreamCommit: string;
    license: string;
    licenseUrl: string;
    copyrightNote: string;
    importedAt: string;
    verificationNote: string;
    changes: string;
    counts: Record<string, number>;
  };
}

export interface CasePack {
  version: number;
  cases: {
    contentKey: string;
    title: string;
    kpSlug: string;
    scenario: string;
    questions: { prompt: string; reference: string; points: number }[];
  }[];
}

export interface SeedReport {
  domains: number;
  points: number;
  lessons: number;
  prerequisites: number;
  questions: number;
  pastExamQuestions: number;
  cases: number;
}

/** 定位 content/ 目录：优先工作目录，其次相对本文件向上查找。 */
export function contentDir(): string {
  const candidates = [
    join(process.cwd(), 'content'),
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'content'),
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'content'),
  ];
  for (const dir of candidates) {
    if (existsSync(join(dir, 'knowledge.json'))) return dir;
  }
  return candidates[0];
}

export function loadContentPacks(dir: string = contentDir()): {
  knowledge: KnowledgePack;
  questions: QuestionPack;
  pastExam: PastExamPack;
  cases: CasePack;
} {
  const knowledge = JSON.parse(
    readFileSync(join(dir, 'knowledge.json'), 'utf8'),
  ) as KnowledgePack;
  const questions = JSON.parse(
    readFileSync(join(dir, 'questions.json'), 'utf8'),
  ) as QuestionPack;
  const pastExamPath = join(dir, 'past-exam.json');
  const pastExam = existsSync(pastExamPath)
    ? (JSON.parse(readFileSync(pastExamPath, 'utf8')) as PastExamPack)
    : ({ version: 1, questions: [] } as unknown as PastExamPack);
  const casesPath = join(dir, 'cases.json');
  const cases = existsSync(casesPath)
    ? (JSON.parse(readFileSync(casesPath, 'utf8')) as CasePack)
    : { version: 1, cases: [] };
  return { knowledge, questions, pastExam, cases };
}

/** 幂等导入内容包，返回各表当前内容包规模。 */
export function seedContent(
  db: Db,
  packs: {
    knowledge: KnowledgePack;
    questions: QuestionPack;
    pastExam?: PastExamPack;
    cases?: CasePack;
  } = loadContentPacks(),
): SeedReport {
  const { knowledge, questions } = packs;
  const pastExam = packs.pastExam ?? ({ version: 1, questions: [] } as unknown as PastExamPack);
    const casePack = packs.cases ?? { version: 1, cases: [] };
  const run = db.transaction((): SeedReport => {
    const upsertDomain = db.prepare(
      `INSERT INTO knowledge_domains (slug, name, sort_order) VALUES (?, ?, ?)
       ON CONFLICT(slug) DO UPDATE SET name = excluded.name, sort_order = excluded.sort_order`,
    );
    for (const d of knowledge.domains) upsertDomain.run(d.slug, d.name, d.sortOrder);
    const domainId = new Map(
      (db.prepare('SELECT id, slug FROM knowledge_domains').all() as { id: number; slug: string }[]).map(
        (r) => [r.slug, r.id],
      ),
    );

    const upsertPoint = db.prepare(
      `INSERT INTO knowledge_points
         (domain_id, slug, name, abbreviation, stage, exam_frequency, sort_order, essence, frequency_label)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(slug) DO UPDATE SET
         domain_id = excluded.domain_id, name = excluded.name,
         abbreviation = excluded.abbreviation, stage = excluded.stage,
         exam_frequency = excluded.exam_frequency, sort_order = excluded.sort_order,
         essence = excluded.essence, frequency_label = excluded.frequency_label`,
    );
    for (const p of knowledge.points) {
      upsertPoint.run(
        domainId.get(p.domainSlug),
        p.slug,
        p.name,
        p.abbreviation,
        p.stage,
        p.examFrequency,
        p.sortOrder,
        p.essence,
        p.frequencyLabel,
      );
    }
    const kpId = new Map(
      (db.prepare('SELECT id, slug FROM knowledge_points').all() as { id: number; slug: string }[]).map(
        (r) => [r.slug, r.id],
      ),
    );

    db.prepare('DELETE FROM kp_prerequisites').run();
    const insertPrereq = db.prepare(
      'INSERT OR IGNORE INTO kp_prerequisites (kp_id, prerequisite_id) VALUES (?, ?)',
    );
    for (const edge of knowledge.prerequisites) {
      const to = kpId.get(edge.toSlug);
      const from = kpId.get(edge.fromSlug);
      if (to && from) insertPrereq.run(to, from);
    }

    const upsertLesson = db.prepare(
      `INSERT INTO lessons
         (kp_id, title, body_md, pitfalls_md, diagram_ref, definition, why_md, exam_focus_md, mnemonic, diagram_caption, source_note, essay_outline_md)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(kp_id) DO UPDATE SET
         title = excluded.title, body_md = excluded.body_md,
         pitfalls_md = excluded.pitfalls_md, diagram_ref = excluded.diagram_ref,
         definition = excluded.definition, why_md = excluded.why_md,
         exam_focus_md = excluded.exam_focus_md, mnemonic = excluded.mnemonic,
         diagram_caption = excluded.diagram_caption,
         source_note = excluded.source_note, essay_outline_md = excluded.essay_outline_md,
         updated_at = datetime('now')`,
    );
    for (const l of knowledge.lessons) {
      const id = kpId.get(l.kpSlug);
      if (!id) continue;
      upsertLesson.run(
        id,
        l.title,
        l.why,
        l.pitfalls,
        l.diagramRef,
        l.definition,
        l.why,
        l.examFocus,
        l.mnemonic,
        l.diagramCaption,
        l.sourceNote ?? '',
        l.essayOutline ?? '',
      );
    }

    const upsertQuestion = db.prepare(
      `INSERT INTO questions
         (content_key, subject, qtype, stem, options_json, answer_json, explanation,
          kp_id, provenance, review_status, exam_year, exam_session, image_ref, source_note, retired)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(content_key) WHERE content_key IS NOT NULL DO UPDATE SET
         stem = excluded.stem, options_json = excluded.options_json,
         answer_json = excluded.answer_json, explanation = excluded.explanation,
         kp_id = excluded.kp_id, image_ref = excluded.image_ref,
         updated_at = datetime('now')
       WHERE questions.manually_edited = 0
         AND (questions.content_key NOT IN (${approvedExplanationRefreshKeys.map(key => "'"+key+"'").join(',')})
              OR (questions.review_status = 'approved' AND questions.retired = 0))`,
    );
    const tombstoned = new Set(
      (db.prepare('SELECT content_key FROM content_tombstones').all() as { content_key: string }[])
        .map((r) => r.content_key),
    );
    for (const q of [...questions.questions, ...pastExam.questions]) {
      if (tombstoned.has(q.contentKey)) continue;
      upsertQuestion.run(
        q.contentKey,
        q.subject,
        q.qtype,
        q.stem,
        JSON.stringify(q.options),
        JSON.stringify(q.answer),
        q.explanation,
        (q.kpSlug ? kpId.get(q.kpSlug) : undefined) ?? null,
        q.provenance,
        q.reviewStatus,
        q.examYear,
        q.examSession,
        q.imageRef,
        q.sourceNote,
        q.retired ? 1 : 0,
      );
    }

    const upsertCase = db.prepare(
      `INSERT INTO case_materials
         (content_key, title, scenario_md, questions_json, kp_id, provenance, review_status, source_note)
       VALUES (?, ?, ?, ?, ?, 'manual', 'approved', '自写案例')
       ON CONFLICT(content_key) WHERE content_key IS NOT NULL DO UPDATE SET
         title = excluded.title, scenario_md = excluded.scenario_md,
         questions_json = excluded.questions_json, kp_id = excluded.kp_id,
         updated_at = datetime('now')`,
    );
    for (const cs of casePack.cases) {
      upsertCase.run(
        cs.contentKey,
        cs.title,
        cs.scenario,
        JSON.stringify(cs.questions),
        kpId.get(cs.kpSlug) ?? null,
      );
    }

    // 归类变更后同步历史:记忆卡kp跟随题目(排期不变),掌握度按attempts重算(幂等)
    db.prepare(`UPDATE review_cards SET kp_id=(SELECT kp_id FROM questions WHERE questions.id=review_cards.question_id) WHERE question_id IS NOT NULL`).run();
    db.prepare(`DELETE FROM kp_mastery`).run();
    db.prepare(`INSERT INTO kp_mastery(user_id,kp_id,mastery,attempts,correct,last_verified_at)
      SELECT a.user_id,q.kp_id,(SUM(a.correct)+1.0)/(COUNT(*)+2.0),COUNT(*),SUM(a.correct),MAX(a.created_at)
      FROM attempts a JOIN questions q ON q.id=a.question_id WHERE q.kp_id IS NOT NULL GROUP BY a.user_id,q.kp_id`).run();
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    return {
      domains: count('SELECT COUNT(*) AS n FROM knowledge_domains'),
      points: count('SELECT COUNT(*) AS n FROM knowledge_points'),
      lessons: count('SELECT COUNT(*) AS n FROM lessons'),
      prerequisites: count(
        'SELECT COUNT(*) AS n FROM kp_prerequisites',
      ),
      questions: count(
        "SELECT COUNT(*) AS n FROM questions WHERE content_key IS NOT NULL",
      ),
      pastExamQuestions: count(
        "SELECT COUNT(*) AS n FROM questions WHERE content_key LIKE 'past-%'",
      ),
      cases: count(
        "SELECT COUNT(*) AS n FROM case_materials WHERE content_key IS NOT NULL",
      ),
    };
  });
  return run();
}
