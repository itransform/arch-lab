// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import type { Db } from '../db/database.js';

/**
 * legacy 数据迁移：只读打开旧版 SQLite，把用户自己的数据迁入新库。
 *
 * 迁移：用户导入题、已审核 AI 题（待审核保持 pending）、答题、收藏、存疑、
 * SM-2 记忆卡、模拟考、案例演练、论文与项目卡、学习计划、设置、
 * LLM provider 的名称/baseURL/模型（API Key 明文不迁，需在新系统重新录入）。
 * 不迁移：旧版自带种子题与变式题（变式由内容包重新种子），其答题明细
 * 转为聚合统计快照存入 system_settings；Mock 演示数据跳过。
 *
 * 幂等：题目按内容指纹（content_key）去重，其余记录登记 migration_records
 * 台账，重复运行只对账不重复写入。旧库表结构用内省容错匹配常见列名。
 */

export interface CategoryReport {
  migrated: number;
  already: number;
  skipped: number;
}

export interface LegacyMigrationReport {
  dryRun: boolean;
  categories: Record<string, CategoryReport>;
  /** 不迁移明细的聚合快照（种子题/变式题答题统计）。 */
  snapshot: { questions: number; attempts: number; correct: number };
  warnings: string[];
}

type Row = Record<string, unknown>;

const SKIP_PROVENANCE = new Set(['seed', 'original', 'builtin', 'variant', 'mock', 'demo']);

function asText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function asNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseJsonArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return value.split(/[,，、\s]+/).filter(Boolean);
  }
}

function pick(row: Row, names: string[]): unknown {
  for (const name of names) {
    if (row[name] !== undefined && row[name] !== null) return row[name];
  }
  return undefined;
}

class LegacyDb {
  private tables: Set<string>;

  constructor(private db: Database.Database) {
    this.tables = new Set(
      (
        db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
          name: string;
        }[]
      ).map((r) => r.name),
    );
  }

  rows(candidates: string[]): Row[] {
    for (const table of candidates) {
      if (this.tables.has(table)) {
        return this.db.prepare(`SELECT * FROM "${table}"`).all() as Row[];
      }
    }
    return [];
  }

  has(candidates: string[]): boolean {
    return candidates.some((t) => this.tables.has(t));
  }
}

export function migrateLegacy(
  db: Db,
  legacyPath: string,
  userId: number,
  options: { dryRun?: boolean } = {},
): LegacyMigrationReport {
  const legacy = new Database(legacyPath, { readonly: true, fileMustExist: true });
  try {
    const source = new LegacyDb(legacy);
    const report: LegacyMigrationReport = {
      dryRun: options.dryRun ?? false,
      categories: {},
      snapshot: { questions: 0, attempts: 0, correct: 0 },
      warnings: [],
    };
    const cat = (name: string): CategoryReport => {
      report.categories[name] ??= { migrated: 0, already: 0, skipped: 0 };
      return report.categories[name];
    };
    const recorded = (key: string): boolean =>
      Boolean(db.prepare('SELECT 1 FROM migration_records WHERE source_key = ?').get(key));
    const record = (key: string, table: string, id: number | null) => {
      db.prepare(
        'INSERT OR IGNORE INTO migration_records (source_key, target_table, target_id) VALUES (?, ?, ?)',
      ).run(key, table, id);
    };
    const kpIdBySlugOrName = (value: unknown): number | null => {
      const text = asText(value).trim();
      if (!text) return null;
      const row = db
        .prepare('SELECT id FROM knowledge_points WHERE slug = ? OR name = ?')
        .get(text, text) as { id: number } | undefined;
      return row?.id ?? null;
    };

    const run = db.transaction(() => {
      // ---- 题目 ----
      const questionMap = new Map<string, number>();
      const skippedQuestionIds = new Set<string>();
      if (!source.has(['questions', 'question_bank'])) {
        report.warnings.push('旧库未找到题目表（questions），跳过题目及关联记录迁移');
      }
      for (const row of source.rows(['questions', 'question_bank'])) {
        const legacyId = asText(pick(row, ['id']));
        const provenanceRaw = asText(pick(row, ['provenance', 'source', 'origin'])).toLowerCase();
        if (SKIP_PROVENANCE.has(provenanceRaw)) {
          skippedQuestionIds.add(legacyId);
          report.snapshot.questions += 1;
          cat('questions').skipped += 1;
          continue;
        }
        const stem = asText(pick(row, ['stem', 'title', 'content', 'question'])).trim();
        const options = parseJsonArray(pick(row, ['options_json', 'options'])).map(asText);
        const answer = parseJsonArray(
          pick(row, ['answer_json', 'answer', 'correct_answer', 'answers']),
        ).map((a) => asText(a).trim().toUpperCase());
        if (!stem || options.length < 2 || answer.length === 0) {
          cat('questions').skipped += 1;
          continue;
        }
        const fingerprint = createHash('sha256')
          .update(`${stem}\n${options.join('\n')}`)
          .digest('hex');
        const contentKey = `legacy:${fingerprint}`;
        const existing = db
          .prepare('SELECT id FROM questions WHERE content_key = ?')
          .get(contentKey) as { id: number } | undefined;
        if (existing) {
          questionMap.set(legacyId, existing.id);
          cat('questions').already += 1;
          continue;
        }
        const statusRaw = asText(pick(row, ['review_status', 'status'])).toLowerCase();
        const provenance = ['past_exam', 'import', 'ai', 'manual'].includes(provenanceRaw)
          ? provenanceRaw
          : provenanceRaw.includes('exam') || provenanceRaw.includes('真题')
            ? 'past_exam'
            : provenanceRaw.includes('ai')
              ? 'ai'
              : 'import';
        // AI 题只有旧库已审核才保持 approved，其余一律 pending 进审核区。
        const reviewStatus =
          statusRaw === 'approved' || statusRaw === 'verified' ? 'approved' : 'pending';
        const subjectRaw = asText(pick(row, ['subject'])).toLowerCase();
        const subject = ['case', 'essay'].includes(subjectRaw) ? subjectRaw : 'comprehensive';
        const info = db
          .prepare(
            `INSERT INTO questions
               (subject, qtype, stem, options_json, answer_json, explanation, kp_id,
                provenance, review_status, exam_year, exam_session, image_ref,
                source_note, created_by, content_key)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            subject,
            answer.length > 1 ? 'multiple' : 'single',
            stem,
            JSON.stringify(options),
            JSON.stringify(answer),
            asText(pick(row, ['explanation', 'analysis', 'solution'])),
            kpIdBySlugOrName(pick(row, ['kp_slug', 'kp_name', 'knowledge_point', 'kp_id'])),
            provenance,
            reviewStatus,
            pick(row, ['exam_year', 'year']) ? asNumber(pick(row, ['exam_year', 'year'])) : null,
            ['spring', 'autumn'].includes(asText(pick(row, ['exam_session', 'session'])))
              ? asText(pick(row, ['exam_session', 'session']))
              : null,
            asText(pick(row, ['image_ref', 'image_url', 'image'])) || null,
            'legacy 数据迁移',
            userId,
            contentKey,
          );
        questionMap.set(legacyId, Number(info.lastInsertRowid));
        cat('questions').migrated += 1;
      }

      // ---- 答题 / 收藏 / 存疑 ----
      for (const row of source.rows(['attempts', 'answer_records', 'quiz_attempts'])) {
        const legacyQid = asText(pick(row, ['question_id', 'qid']));
        if (skippedQuestionIds.has(legacyQid)) {
          report.snapshot.attempts += 1;
          if (asNumber(pick(row, ['correct', 'is_correct'])) === 1) report.snapshot.correct += 1;
          cat('attempts').skipped += 1;
          continue;
        }
        const questionId = questionMap.get(legacyQid);
        const key = `legacy:attempt:${asText(pick(row, ['id']))}:user:${userId}`;
        if (!questionId) {
          cat('attempts').skipped += 1;
          continue;
        }
        if (recorded(key)) {
          cat('attempts').already += 1;
          continue;
        }
        const selected = parseJsonArray(
          pick(row, ['selected_json', 'selected', 'answer', 'choice']),
        ).map((s) => asText(s).trim().toUpperCase());
        const info = db
          .prepare(
            `INSERT INTO attempts (user_id, question_id, selected_json, correct, duration_ms, source, created_at)
             VALUES (?, ?, ?, ?, ?, 'legacy', COALESCE(?, datetime('now')))`,
          )
          .run(
            userId,
            questionId,
            JSON.stringify(selected),
            asNumber(pick(row, ['correct', 'is_correct'])) === 1 ? 1 : 0,
            pick(row, ['duration_ms']) ? asNumber(pick(row, ['duration_ms'])) : null,
            asText(pick(row, ['created_at', 'answered_at'])) || null,
          );
        record(key, 'attempts', Number(info.lastInsertRowid));
        cat('attempts').migrated += 1;
      }
      for (const row of source.rows(['bookmarks', 'favorites'])) {
        const questionId = questionMap.get(asText(pick(row, ['question_id', 'qid'])));
        if (!questionId) {
          cat('bookmarks').skipped += 1;
          continue;
        }
        const info = db
          .prepare('INSERT OR IGNORE INTO bookmarks (user_id, question_id) VALUES (?, ?)')
          .run(userId, questionId);
        cat('bookmarks')[info.changes > 0 ? 'migrated' : 'already'] += 1;
      }
      for (const row of source.rows(['flags', 'disputes', 'question_flags'])) {
        const questionId = questionMap.get(asText(pick(row, ['question_id', 'qid'])));
        if (!questionId) {
          cat('flags').skipped += 1;
          continue;
        }
        const info = db
          .prepare(
            `INSERT INTO flags (user_id, question_id, reason) VALUES (?, ?, ?)
             ON CONFLICT(user_id, question_id) WHERE status = 'open' DO NOTHING`,
          )
          .run(userId, questionId, asText(pick(row, ['reason', 'note'])).slice(0, 500));
        cat('flags')[info.changes > 0 ? 'migrated' : 'already'] += 1;
      }

      // ---- SM-2 记忆卡 ----
      for (const row of source.rows(['review_cards', 'memory_cards', 'cards'])) {
        const legacyQid = asText(pick(row, ['question_id', 'qid']));
        const questionId = legacyQid ? (questionMap.get(legacyQid) ?? null) : null;
        const front = asText(pick(row, ['front', 'question', 'prompt']));
        const back = asText(pick(row, ['back', 'answer', 'solution']));
        if (!front && !questionId) {
          cat('reviewCards').skipped += 1;
          continue;
        }
        const cardKey = `legacy:card:${asText(pick(row, ['id']))}`;
        const existing = db
          .prepare('SELECT id FROM review_cards WHERE user_id = ? AND card_key = ?')
          .get(userId, cardKey);
        if (existing) {
          cat('reviewCards').already += 1;
          continue;
        }
        db.prepare(
          `INSERT INTO review_cards
             (user_id, question_id, kp_id, front, back, ease, interval_days, repetitions,
              lapses, next_review_at, last_reviewed_at, card_key, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), ?, ?, 'legacy')`,
        ).run(
          userId,
          questionId,
          kpIdBySlugOrName(pick(row, ['kp_slug', 'kp_name'])),
          front,
          back,
          asNumber(pick(row, ['ease', 'ease_factor']), 2.5),
          asNumber(pick(row, ['interval_days', 'interval'])),
          asNumber(pick(row, ['repetitions', 'reps'])),
          asNumber(pick(row, ['lapses'])),
          asText(pick(row, ['next_review_at', 'due_at', 'next_due'])) || null,
          asText(pick(row, ['last_reviewed_at', 'reviewed_at'])) || null,
          cardKey,
        );
        cat('reviewCards').migrated += 1;
      }

      // ---- 模拟考 ----
      for (const row of source.rows(['simulations', 'mock_exams', 'exam_records'])) {
        const key = `legacy:simulation:${asText(pick(row, ['id']))}:user:${userId}`;
        if (recorded(key)) {
          cat('simulations').already += 1;
          continue;
        }
        const subjectRaw = asText(pick(row, ['subject'])).toLowerCase();
        const info = db
          .prepare(
            `INSERT INTO simulations
               (user_id, subject, status, score, payload_json, title, started_at, submitted_at)
             VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), ?)`,
          )
          .run(
            userId,
            ['case', 'essay'].includes(subjectRaw) ? subjectRaw : 'comprehensive',
            pick(row, ['score']) === undefined ? 'in_progress' : 'submitted',
            pick(row, ['score']) === undefined ? null : asNumber(pick(row, ['score'])),
            asText(pick(row, ['payload_json', 'payload', 'detail_json'])) || '{}',
            asText(pick(row, ['title'])) || 'legacy 模拟考',
            asText(pick(row, ['started_at', 'created_at'])) || null,
            asText(pick(row, ['submitted_at', 'finished_at'])) || null,
          );
        record(key, 'simulations', Number(info.lastInsertRowid));
        cat('simulations').migrated += 1;
      }

      // ---- 项目卡 / 论文 / 案例演练 ----
      const projectMap = new Map<string, number>();
      for (const row of source.rows(['project_cards', 'projects'])) {
        const key = `legacy:project:${asText(pick(row, ['id']))}:user:${userId}`;
        const existing = db
          .prepare('SELECT target_id FROM migration_records WHERE source_key = ?')
          .get(key) as { target_id: number } | undefined;
        if (existing) {
          projectMap.set(asText(pick(row, ['id'])), existing.target_id);
          cat('projectCards').already += 1;
          continue;
        }
        const info = db
          .prepare(
            `INSERT INTO project_cards
               (user_id, title, industry, scale, role, tech_stack, highlights, challenges, metrics)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            userId,
            asText(pick(row, ['title', 'name'])),
            asText(pick(row, ['industry'])),
            asText(pick(row, ['scale'])),
            asText(pick(row, ['role'])),
            asText(pick(row, ['tech_stack', 'stack'])),
            asText(pick(row, ['highlights'])),
            asText(pick(row, ['challenges'])),
            asText(pick(row, ['metrics'])),
          );
        projectMap.set(asText(pick(row, ['id'])), Number(info.lastInsertRowid));
        record(key, 'project_cards', Number(info.lastInsertRowid));
        cat('projectCards').migrated += 1;
      }
      for (const row of source.rows(['essays', 'papers_written'])) {
        const key = `legacy:essay:${asText(pick(row, ['id']))}:user:${userId}`;
        if (recorded(key)) {
          cat('essays').already += 1;
          continue;
        }
        const info = db
          .prepare(
            `INSERT INTO essays (user_id, title, body, abstract, topic, project_card_id, status)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            userId,
            asText(pick(row, ['title', 'topic'])),
            asText(pick(row, ['body', 'content'])),
            asText(pick(row, ['abstract', 'summary'])),
            asText(pick(row, ['topic'])),
            projectMap.get(asText(pick(row, ['project_card_id', 'project_id']))) ?? null,
            asText(pick(row, ['status'])) === 'finished' ? 'finished' : 'draft',
          );
        record(key, 'essays', Number(info.lastInsertRowid));
        cat('essays').migrated += 1;
      }
      for (const row of source.rows(['case_drills', 'case_attempts'])) {
        const key = `legacy:case-drill:${asText(pick(row, ['id']))}:user:${userId}`;
        if (recorded(key)) {
          cat('caseDrills').already += 1;
          continue;
        }
        // 旧案例材料不整体搬运：建一条待审核占位材料承接演练记录。
        const caseKey = `legacy:case:${asText(pick(row, ['case_id', 'material_id', 'id']))}`;
        let material = db
          .prepare('SELECT id FROM case_materials WHERE content_key = ?')
          .get(caseKey) as { id: number } | undefined;
        if (!material) {
          const info = db
            .prepare(
              `INSERT INTO case_materials
                 (content_key, title, scenario_md, provenance, review_status, source_note, created_by)
               VALUES (?, ?, ?, 'import', 'pending', 'legacy 数据迁移（材料待补录）', ?)`,
            )
            .run(
              caseKey,
              asText(pick(row, ['case_title', 'title'])) || 'legacy 案例',
              asText(pick(row, ['scenario', 'scenario_md'])),
              userId,
            );
          material = { id: Number(info.lastInsertRowid) };
        }
        const info = db
          .prepare(
            `INSERT INTO case_drills
               (user_id, case_id, answers_json, self_score, max_score, error_tags_json, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`,
          )
          .run(
            userId,
            material.id,
            JSON.stringify(parseJsonArray(pick(row, ['answers_json', 'answers']))),
            asNumber(pick(row, ['self_score', 'score'])),
            asNumber(pick(row, ['max_score']), 25),
            JSON.stringify(parseJsonArray(pick(row, ['error_tags_json', 'error_tags']))),
            asText(pick(row, ['note'])),
            asText(pick(row, ['created_at'])) || null,
          );
        record(key, 'case_drills', Number(info.lastInsertRowid));
        cat('caseDrills').migrated += 1;
      }

      // ---- 计划 / 诊断 / 设置 / 游戏状态 ----
      for (const row of source.rows(['plans', 'study_plans'])) {
        const key = `legacy:plan:${asText(pick(row, ['id']))}:user:${userId}`;
        if (recorded(key)) {
          cat('plans').already += 1;
          continue;
        }
        const info = db
          .prepare('INSERT INTO plans (user_id, title, body_json) VALUES (?, ?, ?)')
          .run(
            userId,
            asText(pick(row, ['title', 'name'])),
            asText(pick(row, ['body_json', 'body', 'content'])) || '{}',
          );
        record(key, 'plans', Number(info.lastInsertRowid));
        cat('plans').migrated += 1;
      }
      for (const row of source.rows(['diagnoses', 'diagnosis_reports'])) {
        const key = `legacy:diagnosis:${asText(pick(row, ['id']))}:user:${userId}`;
        if (recorded(key)) {
          cat('diagnoses').already += 1;
          continue;
        }
        const info = db
          .prepare(
            `INSERT INTO ai_artifacts (user_id, kind, title, body_md, model)
             VALUES (?, 'diagnosis', ?, ?, 'legacy')`,
          )
          .run(
            userId,
            asText(pick(row, ['title'])) || 'legacy 诊断报告',
            asText(pick(row, ['body_md', 'body', 'content', 'report'])),
          );
        record(key, 'ai_artifacts', Number(info.lastInsertRowid));
        cat('diagnoses').migrated += 1;
      }
      for (const row of source.rows(['settings', 'user_settings', 'preferences'])) {
        const settingKey = asText(pick(row, ['key', 'name'])).trim();
        if (!settingKey || /key|secret|password|token/i.test(settingKey)) {
          cat('settings').skipped += 1;
          continue;
        }
        const rawValue = pick(row, ['value_json', 'value']);
        let valueJson: string;
        try {
          valueJson = JSON.stringify(JSON.parse(asText(rawValue)) as unknown);
        } catch {
          valueJson = JSON.stringify(asText(rawValue));
        }
        db.prepare(
          `INSERT INTO settings (user_id, key, value_json) VALUES (?, ?, ?)
           ON CONFLICT(user_id, key) DO NOTHING`,
        ).run(userId, settingKey, valueJson);
        cat('settings').migrated += 1;
      }
      const gameRows = source.rows(['game_state', 'gamification', 'user_game']);
      if (gameRows.length > 0) {
        db.prepare(
          `INSERT INTO settings (user_id, key, value_json) VALUES (?, 'legacyGameState', ?)
           ON CONFLICT(user_id, key) DO NOTHING`,
        ).run(userId, JSON.stringify(gameRows[0]));
        cat('gameState').migrated += 1;
      }

      // ---- LLM provider（不迁 Key 明文）----
      for (const row of source.rows(['llm_providers', 'ai_providers', 'llm_configs'])) {
        const name = asText(pick(row, ['name', 'provider'])).trim();
        const baseUrl = asText(pick(row, ['base_url', 'baseUrl', 'endpoint'])).trim();
        const model = asText(pick(row, ['model'])).trim();
        if (!name || !baseUrl || !model) {
          cat('llmProviders').skipped += 1;
          continue;
        }
        const existing = db
          .prepare('SELECT id FROM llm_providers WHERE name = ? AND base_url = ? AND model = ?')
          .get(name, baseUrl, model);
        if (existing) {
          cat('llmProviders').already += 1;
          continue;
        }
        db.prepare(
          `INSERT INTO llm_providers (owner_user_id, name, base_url, model, api_key_cipher, is_active)
           VALUES (NULL, ?, ?, ?, NULL, 0)`,
        ).run(name, baseUrl, model);
        cat('llmProviders').migrated += 1;
        report.warnings.push(
          `LLM provider「${name}」已迁移配置但未迁移 API Key，请在 AI 设置中重新录入后启用`,
        );
      }

      // ---- 聚合快照落库 ----
      db.prepare(
        `INSERT INTO system_settings (key, value_json) VALUES ('legacySnapshot', ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json,
           updated_at = datetime('now')`,
      ).run(JSON.stringify({ ...report.snapshot, migratedForUser: userId }));
    });

    if (options.dryRun) {
      // 演练模式：在事务内完整执行后回滚，只产出对账报告。
      const rollback = new Error('__dry_run_rollback__');
      try {
        db.transaction(() => {
          run();
          throw rollback;
        })();
      } catch (err) {
        if (err !== rollback) throw err;
      }
    } else {
      run();
    }
    return report;
  } finally {
    legacy.close();
  }
}
