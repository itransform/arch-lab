// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

/**
 * 数据库迁移清单。只追加、不修改已发布的迁移；
 * 每条迁移在事务中执行并记录到 schema_migrations，重复运行安全（幂等）。
 */
export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'core-multiuser-schema',
    sql: `
CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

CREATE TABLE invites (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code_hash  TEXT NOT NULL UNIQUE,
  role       TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  created_by INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  used_by    INTEGER REFERENCES users(id),
  used_at    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT,
  ip          TEXT,
  user_agent  TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE login_attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT NOT NULL,
  ip         TEXT NOT NULL DEFAULT '',
  success    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_login_attempts_lookup ON login_attempts(username, ip, created_at);

CREATE TABLE settings (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key        TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, key)
);

CREATE TABLE system_settings (
  key        TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE knowledge_domains (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE knowledge_points (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  domain_id      INTEGER NOT NULL REFERENCES knowledge_domains(id),
  slug           TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  abbreviation   TEXT NOT NULL DEFAULT '',
  stage          INTEGER NOT NULL DEFAULT 1,
  exam_frequency INTEGER NOT NULL DEFAULT 0,
  sort_order     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_kp_domain ON knowledge_points(domain_id, sort_order);

CREATE TABLE kp_prerequisites (
  kp_id          INTEGER NOT NULL REFERENCES knowledge_points(id) ON DELETE CASCADE,
  prerequisite_id INTEGER NOT NULL REFERENCES knowledge_points(id) ON DELETE CASCADE,
  PRIMARY KEY (kp_id, prerequisite_id)
);

CREATE TABLE lessons (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kp_id       INTEGER NOT NULL UNIQUE REFERENCES knowledge_points(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  body_md     TEXT NOT NULL DEFAULT '',
  pitfalls_md TEXT NOT NULL DEFAULT '',
  diagram_ref TEXT,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE questions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  subject       TEXT NOT NULL DEFAULT 'comprehensive'
                CHECK (subject IN ('comprehensive', 'case', 'essay')),
  qtype         TEXT NOT NULL DEFAULT 'single'
                CHECK (qtype IN ('single', 'multiple', 'case', 'essay')),
  stem          TEXT NOT NULL,
  options_json  TEXT NOT NULL DEFAULT '[]',
  answer_json   TEXT NOT NULL DEFAULT '[]',
  explanation   TEXT NOT NULL DEFAULT '',
  kp_id         INTEGER REFERENCES knowledge_points(id),
  provenance    TEXT NOT NULL DEFAULT 'manual',
  review_status TEXT NOT NULL DEFAULT 'pending'
                CHECK (review_status IN ('pending', 'approved', 'rejected', 'disputed')),
  exam_year     INTEGER,
  exam_session  TEXT CHECK (exam_session IN ('spring', 'autumn')),
  image_ref     TEXT,
  source_note   TEXT NOT NULL DEFAULT '',
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_questions_kp ON questions(kp_id, review_status);
CREATE INDEX idx_questions_review ON questions(review_status, provenance);

CREATE TABLE attempts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id   INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  selected_json TEXT NOT NULL DEFAULT '[]',
  correct       INTEGER NOT NULL DEFAULT 0,
  duration_ms   INTEGER,
  source        TEXT NOT NULL DEFAULT 'practice',
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_attempts_user_time ON attempts(user_id, created_at);
CREATE INDEX idx_attempts_user_question ON attempts(user_id, question_id);

CREATE TABLE bookmarks (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, question_id)
);

CREATE TABLE flags (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  reason      TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_flags_question ON flags(question_id, status);

CREATE TABLE review_cards (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id    INTEGER REFERENCES questions(id) ON DELETE CASCADE,
  kp_id          INTEGER REFERENCES knowledge_points(id),
  front          TEXT NOT NULL DEFAULT '',
  back           TEXT NOT NULL DEFAULT '',
  ease           REAL NOT NULL DEFAULT 2.5,
  interval_days  REAL NOT NULL DEFAULT 0,
  repetitions    INTEGER NOT NULL DEFAULT 0,
  lapses         INTEGER NOT NULL DEFAULT 0,
  next_review_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_reviewed_at TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, question_id)
);
CREATE INDEX idx_cards_due ON review_cards(user_id, next_review_at);

CREATE TABLE kp_mastery (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kp_id      INTEGER NOT NULL REFERENCES knowledge_points(id) ON DELETE CASCADE,
  mastery    REAL NOT NULL DEFAULT 0,
  attempts   INTEGER NOT NULL DEFAULT 0,
  correct    INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, kp_id)
);

CREATE TABLE simulations (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject      TEXT NOT NULL CHECK (subject IN ('comprehensive', 'case', 'essay')),
  status       TEXT NOT NULL DEFAULT 'in_progress'
               CHECK (status IN ('in_progress', 'submitted')),
  score        REAL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  started_at   TEXT NOT NULL DEFAULT (datetime('now')),
  submitted_at TEXT
);
CREATE INDEX idx_simulations_user ON simulations(user_id, started_at);

CREATE TABLE essays (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL DEFAULT '',
  body       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE plans (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL DEFAULT '',
  body_json  TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE llm_providers (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_user_id   INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  base_url        TEXT NOT NULL,
  model           TEXT NOT NULL,
  api_key_cipher  TEXT,
  is_active       INTEGER NOT NULL DEFAULT 0,
  daily_quota     INTEGER,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
`,
  },
  {
    version: 2,
    name: 'learning-loop-m2',
    sql: `
ALTER TABLE knowledge_points ADD COLUMN essence TEXT NOT NULL DEFAULT '';
ALTER TABLE knowledge_points ADD COLUMN frequency_label TEXT NOT NULL DEFAULT '';
ALTER TABLE lessons ADD COLUMN definition TEXT NOT NULL DEFAULT '';
ALTER TABLE lessons ADD COLUMN why_md TEXT NOT NULL DEFAULT '';
ALTER TABLE lessons ADD COLUMN exam_focus_md TEXT NOT NULL DEFAULT '';
ALTER TABLE lessons ADD COLUMN mnemonic TEXT NOT NULL DEFAULT '';
ALTER TABLE lessons ADD COLUMN diagram_caption TEXT NOT NULL DEFAULT '';
ALTER TABLE questions ADD COLUMN content_key TEXT;
CREATE UNIQUE INDEX idx_questions_content_key ON questions(content_key) WHERE content_key IS NOT NULL;
ALTER TABLE review_cards ADD COLUMN card_key TEXT;
ALTER TABLE review_cards ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
CREATE UNIQUE INDEX idx_cards_user_key ON review_cards(user_id, card_key) WHERE card_key IS NOT NULL;
CREATE UNIQUE INDEX idx_flags_open_unique ON flags(user_id, question_id) WHERE status = 'open';
CREATE TABLE lesson_progress (
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kp_id          INTEGER NOT NULL REFERENCES knowledge_points(id) ON DELETE CASCADE,
  study_count    INTEGER NOT NULL DEFAULT 0,
  last_studied_at TEXT,
  PRIMARY KEY (user_id, kp_id)
);
`,
  },
  {
    version: 3,
    name: 'exam-loop-m3',
    sql: `
-- 全真模拟：开考即绑定试卷题目快照，交卷服务端判分（防刷分）。
ALTER TABLE simulations ADD COLUMN title TEXT NOT NULL DEFAULT '';
ALTER TABLE simulations ADD COLUMN max_score REAL NOT NULL DEFAULT 75;
ALTER TABLE simulations ADD COLUMN correct_count INTEGER;
ALTER TABLE simulations ADD COLUMN question_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE simulations ADD COLUMN degraded_reason TEXT;

CREATE TABLE simulation_items (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  simulation_id  INTEGER NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
  position       INTEGER NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('choice', 'case', 'essay')),
  question_id    INTEGER REFERENCES questions(id),
  case_id        INTEGER,
  prompt_snapshot TEXT NOT NULL DEFAULT '',
  options_json   TEXT NOT NULL DEFAULT '[]',
  answer_json    TEXT NOT NULL DEFAULT '[]',
  explanation    TEXT NOT NULL DEFAULT '',
  selected_json  TEXT NOT NULL DEFAULT '[]',
  answer_text    TEXT NOT NULL DEFAULT '',
  self_score     REAL,
  score          REAL,
  max_score      REAL NOT NULL DEFAULT 1,
  correct        INTEGER,
  UNIQUE (simulation_id, position),
  UNIQUE (simulation_id, question_id)
);
CREATE INDEX idx_sim_items_sim ON simulation_items(simulation_id, position);

-- 案例材料（共享内容，管理员管理；种子为自写案例）。
CREATE TABLE case_materials (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  content_key   TEXT UNIQUE,
  title         TEXT NOT NULL,
  scenario_md   TEXT NOT NULL DEFAULT '',
  questions_json TEXT NOT NULL DEFAULT '[]',
  kp_id         INTEGER REFERENCES knowledge_points(id),
  provenance    TEXT NOT NULL DEFAULT 'manual',
  review_status TEXT NOT NULL DEFAULT 'pending'
                CHECK (review_status IN ('pending', 'approved', 'rejected', 'disputed')),
  source_note   TEXT NOT NULL DEFAULT '',
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE case_drills (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_id       INTEGER NOT NULL REFERENCES case_materials(id) ON DELETE CASCADE,
  answers_json  TEXT NOT NULL DEFAULT '[]',
  self_score    REAL NOT NULL DEFAULT 0,
  max_score     REAL NOT NULL DEFAULT 25,
  error_tags_json TEXT NOT NULL DEFAULT '[]',
  note          TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_case_drills_user ON case_drills(user_id, created_at);

-- 论文：项目卡、论文扩展字段、自评记录。
CREATE TABLE project_cards (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL DEFAULT '',
  industry    TEXT NOT NULL DEFAULT '',
  scale       TEXT NOT NULL DEFAULT '',
  role        TEXT NOT NULL DEFAULT '',
  tech_stack  TEXT NOT NULL DEFAULT '',
  highlights  TEXT NOT NULL DEFAULT '',
  challenges  TEXT NOT NULL DEFAULT '',
  metrics     TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_project_cards_user ON project_cards(user_id, updated_at);

ALTER TABLE essays ADD COLUMN abstract TEXT NOT NULL DEFAULT '';
ALTER TABLE essays ADD COLUMN topic TEXT NOT NULL DEFAULT '';
ALTER TABLE essays ADD COLUMN project_card_id INTEGER REFERENCES project_cards(id);
ALTER TABLE essays ADD COLUMN status TEXT NOT NULL DEFAULT 'draft'
  CHECK (status IN ('draft', 'finished'));
CREATE INDEX idx_essays_user ON essays(user_id, updated_at);

CREATE TABLE essay_reviews (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  essay_id   INTEGER NOT NULL REFERENCES essays(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL DEFAULT 'self' CHECK (kind IN ('self', 'ai')),
  score      REAL,
  comment    TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_essay_reviews_essay ON essay_reviews(essay_id, created_at);

-- 真题卷（导入通道属 M4；本阶段先模型，已有真题可按年份组卷）。
CREATE TABLE papers (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT NOT NULL,
  subject      TEXT NOT NULL DEFAULT 'comprehensive'
               CHECK (subject IN ('comprehensive', 'case', 'essay')),
  exam_year    INTEGER,
  exam_session TEXT CHECK (exam_session IN ('spring', 'autumn')),
  source_note  TEXT NOT NULL DEFAULT '',
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE paper_questions (
  paper_id    INTEGER NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (paper_id, question_id)
);
CREATE INDEX idx_paper_questions_paper ON paper_questions(paper_id, position);
`,
  },
  {
    version: 4,
    name: 'bank-review-m4',
    sql: `
-- 题库导入批次与审核闭环：导入题先入待审核，审核通过才进组卷。
CREATE TABLE import_batches (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  created_by  INTEGER NOT NULL REFERENCES users(id),
  channel     TEXT NOT NULL CHECK (channel IN ('markdown', 'json', 'batch', 'pdf', 'manual')),
  filename    TEXT NOT NULL DEFAULT '',
  provenance  TEXT NOT NULL DEFAULT 'import',
  total       INTEGER NOT NULL DEFAULT 0,
  accepted    INTEGER NOT NULL DEFAULT 0,
  rejected    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

ALTER TABLE questions ADD COLUMN import_batch_id INTEGER REFERENCES import_batches(id);

-- 存疑复核：记录处理人、处理结论与时间，闭环后恢复组卷资格。
ALTER TABLE flags ADD COLUMN resolved_by INTEGER REFERENCES users(id);
ALTER TABLE flags ADD COLUMN resolved_at TEXT;
ALTER TABLE flags ADD COLUMN resolution TEXT NOT NULL DEFAULT '';

-- 进度导入前自动备份当前用户进度，可回滚、防误清空。
CREATE TABLE progress_backups (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason       TEXT NOT NULL DEFAULT 'pre-import',
  payload_json TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_progress_backups_user ON progress_backups(user_id, created_at);
`,
  },
  {
    version: 5,
    name: 'ai-gamification-m5',
    sql: `
-- M5：LLM 多 provider（admin 统一配置）、用量限额、AI 产物、激励。
ALTER TABLE llm_providers ADD COLUMN updated_at TEXT NOT NULL DEFAULT (datetime('now'));
ALTER TABLE llm_providers ADD COLUMN last_test_at TEXT;
ALTER TABLE llm_providers ADD COLUMN last_test_ok INTEGER;
ALTER TABLE llm_providers ADD COLUMN last_test_message TEXT NOT NULL DEFAULT '';

CREATE TABLE ai_usage (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id       INTEGER REFERENCES llm_providers(id) ON DELETE SET NULL,
  feature           TEXT NOT NULL,
  model             TEXT NOT NULL DEFAULT '',
  prompt_tokens     INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens      INTEGER NOT NULL DEFAULT 0,
  success           INTEGER NOT NULL DEFAULT 0,
  error             TEXT NOT NULL DEFAULT '',
  created_at        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_ai_usage_user_day ON ai_usage(user_id, created_at);
CREATE INDEX idx_ai_usage_feature ON ai_usage(feature, created_at);

-- AI 产物（诊断/计划/讲义）：仅真实模型结果落库，Mock 演示不落库。
CREATE TABLE ai_artifacts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('diagnosis', 'plan', 'lecture')),
  title       TEXT NOT NULL DEFAULT '',
  body_md     TEXT NOT NULL DEFAULT '',
  meta_json   TEXT NOT NULL DEFAULT '{}',
  provider_id INTEGER REFERENCES llm_providers(id) ON DELETE SET NULL,
  model       TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_ai_artifacts_user ON ai_artifacts(user_id, kind, created_at);

-- 案例 AI 要点对照反馈（仅真实结果落库）。
CREATE TABLE case_ai_feedback (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_id     INTEGER NOT NULL REFERENCES case_materials(id) ON DELETE CASCADE,
  drill_id    INTEGER REFERENCES case_drills(id) ON DELETE SET NULL,
  score       REAL,
  feedback_md TEXT NOT NULL DEFAULT '',
  model       TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_case_ai_feedback_user ON case_ai_feedback(user_id, case_id, created_at);

-- 答题错因标签（AI 分类真实结果写入；Mock 不写）。
ALTER TABLE attempts ADD COLUMN error_tags_json TEXT NOT NULL DEFAULT '[]';

-- 激励：挑战奖励经验（幂等事件）、成就解锁、挑战领取。
CREATE TABLE xp_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_key  TEXT NOT NULL,
  points     INTEGER NOT NULL,
  reason     TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, event_key)
);
CREATE TABLE achievement_unlocks (
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_key TEXT NOT NULL,
  unlocked_at     TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, achievement_key)
);
CREATE TABLE challenge_claims (
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge_key TEXT NOT NULL,
  claimed_at    TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, challenge_key)
);
`,
  },
  {
    version: 6,
    name: 'mcp-cli-legacy-m6',
    sql: `
-- M6：个人 API 令牌（MCP/CLI 鉴权，明文只出现一次，库里只存摘要）。
CREATE TABLE api_tokens (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT NOT NULL DEFAULT '',
  token_hash   TEXT NOT NULL UNIQUE,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT,
  revoked_at   TEXT
);
CREATE INDEX idx_api_tokens_user ON api_tokens(user_id, revoked_at);

-- legacy 数据迁移幂等台账：同一来源记录只迁移一次，可重复运行对账。
CREATE TABLE migration_records (
  source_key   TEXT PRIMARY KEY,
  target_table TEXT NOT NULL,
  target_id    INTEGER,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
`,
  },
  {
    version: 7,
    name: 'lesson-source-essay-outline',
    sql: `
-- 热点精讲扩展：精讲卡来源标注与论文提纲素材（增量列，旧数据默认空串）。
ALTER TABLE lessons ADD COLUMN source_note TEXT NOT NULL DEFAULT '';
ALTER TABLE lessons ADD COLUMN essay_outline_md TEXT NOT NULL DEFAULT '';
`,
  },
  {
    version: 8,
    name: 'android-mobile-mvp',
    sql: `
-- 安卓端移动令牌：按设备签发、30 天过期、可单独吊销；库里只存摘要。
CREATE TABLE mobile_tokens (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_name  TEXT NOT NULL DEFAULT '',
  token_hash   TEXT NOT NULL UNIQUE,
  expires_at   TEXT NOT NULL,
  revoked_at   TEXT,
  last_used_at TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_mobile_tokens_user ON mobile_tokens(user_id, revoked_at, expires_at);

-- 弱网幂等台账：同一用户同一类操作同一客户端 ID 只执行一次，
-- 重复请求返回首次结果，避免答题/记忆卡评分重复计数。
CREATE TABLE idempotency_records (
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL,
  client_id     TEXT NOT NULL,
  response_json TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, kind, client_id)
);
`,
  },
  {
    version: 9,
    name: 'p0-feedback-batch',
    sql: `
ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
ALTER TABLE kp_mastery ADD COLUMN last_verified_at TEXT;
UPDATE kp_mastery SET last_verified_at = updated_at WHERE last_verified_at IS NULL;
CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id INTEGER,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_audit_created ON audit_logs(created_at);
-- simulations 状态增加 abandoned（放弃不计分）：重建表放宽 CHECK。
CREATE TABLE simulations_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL CHECK (subject IN ('comprehensive', 'case', 'essay')),
  status TEXT NOT NULL DEFAULT 'in_progress'
               CHECK (status IN ('in_progress', 'submitted', 'abandoned')),
  score REAL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  submitted_at TEXT,
  title TEXT NOT NULL DEFAULT '',
  max_score REAL NOT NULL DEFAULT 75,
  correct_count INTEGER,
  question_count INTEGER NOT NULL DEFAULT 0,
  degraded_reason TEXT
);
INSERT INTO simulations_new (id,user_id,subject,status,score,payload_json,started_at,submitted_at,title,max_score,correct_count,question_count,degraded_reason)
  SELECT id,user_id,subject,status,score,payload_json,started_at,submitted_at,title,max_score,correct_count,question_count,degraded_reason FROM simulations;
DROP TABLE simulations;
ALTER TABLE simulations_new RENAME TO simulations;
CREATE INDEX idx_simulations_user ON simulations(user_id, started_at);
UPDATE simulations SET status = 'abandoned'
 WHERE status = 'in_progress'
   AND id NOT IN (SELECT MAX(id) FROM simulations WHERE status = 'in_progress' GROUP BY user_id);
CREATE UNIQUE INDEX idx_simulations_one_active ON simulations(user_id) WHERE status = 'in_progress';
`,
  },
  {
    version: 10,
    name: 'wrong-card-front-principle-first',
    sql: `
UPDATE review_cards
SET back = substr(front, instr(front, char(10) || 'A. ') + 1) || char(10) || char(10) || back,
    front = substr(front, 1, instr(front, char(10) || 'A. ') - 1)
      || char(10) || char(10) || '先回忆原理，再展开看选项与答案。'
WHERE source = 'wrong' AND instr(front, char(10) || 'A. ') > 0;
`,
  },
  {
    version: 11,
    name: 'content-batch1-disputed-and-explanation-notes',
    sql: `
-- 内容批次第一批定向同步：4 道答案存疑题转 disputed（不进组卷），
-- 61 道补写解析补 source_note 标注。只动这批题，不回滚用户其他审核变更。
UPDATE questions
SET review_status = 'disputed',
    source_note = CASE WHEN source_note LIKE '%答案存疑%' THEN source_note
      ELSE source_note || '；答案存疑（解析补写时发现口径冲突），待审核确认' END
WHERE content_key IN ('past-2024-spring-24','past-2024-spring-26','past-2024-spring-38','past-2024-spring-62');
UPDATE questions
SET source_note = source_note || '；解析为自编补写（AI 辅助待审核）'
WHERE content_key IN ('past-2024-spring-1','past-2024-spring-10','past-2024-spring-11','past-2024-spring-12','past-2024-spring-14','past-2024-spring-15','past-2024-spring-16','past-2024-spring-17','past-2024-spring-18','past-2024-spring-19','past-2024-spring-2','past-2024-spring-20','past-2024-spring-21','past-2024-spring-22','past-2024-spring-23','past-2024-spring-24','past-2024-spring-25','past-2024-spring-26','past-2024-spring-27','past-2024-spring-28','past-2024-spring-29','past-2024-spring-3','past-2024-spring-30','past-2024-spring-31','past-2024-spring-32','past-2024-spring-33','past-2024-spring-34','past-2024-spring-35','past-2024-spring-36','past-2024-spring-37','past-2024-spring-38','past-2024-spring-39','past-2024-spring-4','past-2024-spring-40','past-2024-spring-41','past-2024-spring-42','past-2024-spring-43','past-2024-spring-44','past-2024-spring-45','past-2024-spring-46','past-2024-spring-47','past-2024-spring-48','past-2024-spring-49','past-2024-spring-5','past-2024-spring-50','past-2024-spring-51','past-2024-spring-52','past-2024-spring-53','past-2024-spring-54','past-2024-spring-55','past-2024-spring-56','past-2024-spring-57','past-2024-spring-58','past-2024-spring-59','past-2024-spring-6','past-2024-spring-60','past-2024-spring-61','past-2024-spring-62','past-2024-spring-7','past-2024-spring-8','past-2024-spring-9')
  AND source_note NOT LIKE '%AI 辅助待审核%';
`,
  },
  {
    version: 12,
    name: 'attempt-error-category',
    sql: `
ALTER TABLE attempts ADD COLUMN error_category TEXT;
`,
  },
  {
    version: 13,
    name: 'content-manual-edit-and-tombstone',
    sql: `
ALTER TABLE questions ADD COLUMN manually_edited INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS content_tombstones (
  content_key TEXT PRIMARY KEY,
  deleted_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`,
  },
  {
    version: 14,
    name: 'dispute-material-and-conflict-questions',
    sql: `
UPDATE questions SET review_status = 'disputed'
WHERE manually_edited = 0 AND review_status = 'approved' AND content_key IN ('past-2021-autumn-7','past-2021-autumn-70','past-2020-autumn-1','past-2021-autumn-1','past-2022-autumn-2','past-2021-autumn-6','past-2021-autumn-8','past-2021-autumn-52','past-2024-spring-69','past-2024-spring-70','past-2024-spring-71','past-2024-spring-72','past-2024-spring-74','past-2024-spring-75');
`,
  },
  {
    version: 15,
    name: 'retire-variant-503-2-v1',
    sql: `UPDATE questions SET review_status = 'disputed' WHERE manually_edited = 0 AND review_status = 'approved' AND content_key = 'variant-503-2';`,
  },
  {
    version: 16,
    name: 'retire-variant-v1-30',
    sql: `ALTER TABLE questions ADD COLUMN retired INTEGER NOT NULL DEFAULT 0; UPDATE questions SET review_status = 'disputed' WHERE manually_edited = 0 AND review_status = 'approved' AND content_key IN ('variant-502-1','variant-502-2','variant-502-3','variant-502-4','variant-502-5','variant-502-6','variant-503-1','variant-503-2-v2','variant-503-3','variant-503-4','variant-503-5','variant-503-6','variant-504-1','variant-504-2','variant-504-3','variant-504-4','variant-504-5','variant-504-6','variant-603-1','variant-603-2','variant-603-3','variant-603-4','variant-603-5','variant-603-6','variant-605-1','variant-605-2','variant-605-3','variant-605-4','variant-605-5','variant-605-6');`,
  },
  {version:17,name:'retired-separate',sql:`UPDATE questions SET review_status='disputed' WHERE manually_edited=0 AND review_status='approved' AND content_key IN ('variant-502-1','variant-502-2','variant-502-3','variant-502-4','variant-502-5','variant-502-6','variant-503-1','variant-503-2-v2','variant-503-3','variant-503-4','variant-503-5','variant-503-6','variant-504-1','variant-504-2','variant-504-3','variant-504-4','variant-504-5','variant-504-6','variant-603-1','variant-603-2','variant-603-3','variant-603-4','variant-603-5','variant-603-6','variant-605-1','variant-605-2','variant-605-3','variant-605-4','variant-605-5','variant-605-6'); UPDATE questions SET retired=1 WHERE content_key IN ('variant-502-1','variant-502-2','variant-502-3','variant-502-4','variant-502-5','variant-502-6','variant-503-1','variant-503-2-v2','variant-503-3','variant-503-4','variant-503-5','variant-503-6','variant-504-1','variant-504-2','variant-504-3','variant-504-4','variant-504-5','variant-504-6','variant-603-1','variant-603-2','variant-603-3','variant-603-4','variant-603-5','variant-603-6','variant-605-1','variant-605-2','variant-605-3','variant-605-4','variant-605-5','variant-605-6');`},
  {
    version: 18,
    name: 'retire-batch1-fix5-old-keys',
    sql: `UPDATE questions SET review_status = 'disputed' WHERE manually_edited = 0 AND review_status = 'approved' AND content_key IN ('variant-502-5-v2','variant-504-6-v2','variant-606-1','variant-606-3','variant-606-6'); UPDATE questions SET retired = 1 WHERE content_key IN ('variant-502-5-v2','variant-504-6-v2','variant-606-1','variant-606-3','variant-606-6');`,
  },
  {
    version: 19,
    name: 'retire-batch1-fix2-old-keys',
    sql: `UPDATE questions SET review_status = 'disputed' WHERE manually_edited = 0 AND review_status = 'approved' AND content_key IN ('variant-606-1-v2','variant-606-3-v2'); UPDATE questions SET retired = 1 WHERE content_key IN ('variant-606-1-v2','variant-606-3-v2');`,
  },
  {
    version: 20,
    name: 'approve-batch1-release13',
    sql: `UPDATE questions SET review_status = 'approved' WHERE manually_edited = 0 AND review_status = 'pending' AND retired = 0 AND content_key IN ('variant-502-1-v2','variant-502-2-v2','variant-502-3-v2','variant-502-4-v2','variant-502-6-v2','variant-504-1-v2','variant-504-2-v2','variant-504-3-v2','variant-504-4-v2','variant-504-5-v2','variant-606-2','variant-606-4','variant-606-5');`,
  },
  {
    version: 21,
    name: 'approve-batch1-release5',
    sql: `UPDATE questions SET review_status = 'approved' WHERE manually_edited = 0 AND review_status = 'pending' AND retired = 0 AND content_key IN ('variant-502-5-v3','variant-504-6-v3','variant-606-1-v3','variant-606-3-v3','variant-606-6-v2');`,
  },
  {
    version: 22,
    name: 'approve-batch2-release23',
    sql: `UPDATE questions SET review_status = 'approved' WHERE manually_edited = 0 AND review_status = 'pending' AND retired = 0 AND content_key IN ('variant-503-1-v2','variant-503-2-v2-v3','variant-503-3-v2','variant-503-4-v2','variant-503-5-v2','variant-503-6-v2','variant-505-1','variant-505-3','variant-505-4','variant-505-5','variant-601-1','variant-601-2','variant-601-4','variant-601-5','variant-602-2','variant-602-3','variant-602-4','variant-605-1-v2','variant-605-2-v2','variant-605-3-v2','variant-605-4-v2','variant-605-5-v2','variant-605-6-v2');`,
  },
  {
    version: 23,
    name: 'retire-batch2-revision7-old-keys',
    sql: `UPDATE questions SET review_status = 'disputed' WHERE manually_edited = 0 AND review_status IN ('approved', 'pending') AND content_key IN ('variant-505-2','variant-505-6','variant-601-3','variant-601-6','variant-602-1','variant-602-5','variant-602-6'); UPDATE questions SET retired = 1 WHERE content_key IN ('variant-505-2','variant-505-6','variant-601-3','variant-601-6','variant-602-1','variant-602-5','variant-602-6');`,
  },
  {
    version: 24,
    name: 'approve-batch3-release2',
    sql: `UPDATE questions SET review_status = 'approved' WHERE manually_edited = 0 AND review_status = 'pending' AND retired = 0 AND content_key IN ('variant-hotspot-hallucination-3','variant-hotspot-datalake-1');`,
  },
  {
    version: 25,
    name: 'approve-batch4-release13',
    sql: `UPDATE questions SET review_status = 'approved' WHERE manually_edited = 0 AND review_status = 'pending' AND retired = 0 AND content_key IN ('variant-501-3','variant-501-5','variant-501-6','variant-506-1','variant-506-2','variant-603-1-v2','variant-603-3-v2','variant-603-4-v2','variant-603-5-v2','variant-603-6-v2','variant-604-1','variant-604-4','variant-604-6');`,
  },
  {
    version: 26,
    name: 'retire-batch3-revision10-old-keys',
    sql: `UPDATE questions SET review_status = 'disputed' WHERE manually_edited = 0 AND review_status IN ('approved', 'pending') AND content_key IN ('variant-hotspot-hallucination-1','variant-hotspot-hallucination-2','variant-hotspot-rag-1','variant-hotspot-rag-2','variant-hotspot-rag-3','variant-hotspot-datalake-2','variant-hotspot-datalake-3','variant-hotspot-aiops-1','variant-hotspot-aiops-2','variant-hotspot-aiops-3'); UPDATE questions SET retired = 1 WHERE content_key IN ('variant-hotspot-hallucination-1','variant-hotspot-hallucination-2','variant-hotspot-rag-1','variant-hotspot-rag-2','variant-hotspot-rag-3','variant-hotspot-datalake-2','variant-hotspot-datalake-3','variant-hotspot-aiops-1','variant-hotspot-aiops-2','variant-hotspot-aiops-3');`,
  },
  {
    version: 27,
    name: 'retire-batch4-revision11-old-keys',
    sql: `UPDATE questions SET review_status = 'disputed' WHERE manually_edited = 0 AND review_status IN ('approved', 'pending') AND content_key IN ('variant-501-1','variant-501-2','variant-501-4','variant-603-2-v2','variant-506-3','variant-506-4','variant-506-5','variant-506-6','variant-604-2','variant-604-3','variant-604-5'); UPDATE questions SET retired = 1 WHERE content_key IN ('variant-501-1','variant-501-2','variant-501-4','variant-603-2-v2','variant-506-3','variant-506-4','variant-506-5','variant-506-6','variant-604-2','variant-604-3','variant-604-5');`,
  },
  {
    version: 28,
    name: 'approve-release28-review26',
    sql: `UPDATE questions SET review_status = 'approved' WHERE manually_edited = 0 AND review_status = 'pending' AND retired = 0 AND content_key IN ('variant-hotspot-hallucination-1-v2','variant-hotspot-rag-1-v2','variant-hotspot-rag-2-v2','variant-hotspot-rag-3-v2','variant-hotspot-datalake-2-v2','variant-hotspot-datalake-3-v2','variant-hotspot-aiops-1-v2','variant-hotspot-aiops-2-v2','variant-hotspot-aiops-3-v2','variant-501-1-v2','variant-501-2-v2','variant-501-4-v2','variant-505-2-v2','variant-505-6-v2','variant-506-3-v2','variant-506-4-v2','variant-506-5-v2','variant-506-6-v2','variant-601-3-v2','variant-601-6-v2','variant-602-1-v2','variant-602-5-v2','variant-603-2-v3','variant-604-2-v2','variant-604-3-v2','variant-604-5-v2');`,
  },
  {
    version: 29,
    name: 'retire-pending2-old-keys',
    sql: `UPDATE questions SET review_status = 'disputed' WHERE manually_edited = 0 AND review_status IN ('approved', 'pending') AND content_key IN ('variant-hotspot-hallucination-2-v2','variant-602-6-v2'); UPDATE questions SET retired = 1 WHERE content_key IN ('variant-hotspot-hallucination-2-v2','variant-602-6-v2');`,
  },
  {
    version: 30,
    name: 'approve-pending2-v3',
    sql: `UPDATE questions SET review_status = 'approved' WHERE manually_edited = 0 AND review_status = 'pending' AND retired = 0 AND content_key IN ('variant-hotspot-hallucination-2-v3','variant-602-6-v3');`,
  },
  {
    version: 31,
    name: 'simulation-duration-snapshot',
    // 旧卷原始时长不可确认，保留 NULL，不以当前配置或默认值回填。
    sql: `ALTER TABLE simulations ADD COLUMN duration_minutes INTEGER
      CHECK (duration_minutes IS NULL OR (duration_minutes BETWEEN 1 AND 600 AND typeof(duration_minutes) = 'integer'));`,
  },
  {
    version: 32,
    name: 'retire-issue114-stopout5-old-keys',
    // #114 停出批：304-1 泄题、306-1/310-1 多解、307-1 绝对保证、205-2 缺判别条件。
    // 非人工编辑的 approved/pending 转 disputed（与原有 34 道真题争议分开计数）；
    // retired 一律停用以退出全部出题/提交入口，历史作答/收藏/记忆卡保留不改判。
    // 新 key（-v2 五道）由内容包以 pending 入库，不在本迁移放行。
    sql: `UPDATE questions SET review_status = 'disputed' WHERE manually_edited = 0 AND review_status IN ('approved', 'pending') AND content_key IN ('variant-304-1','variant-306-1','variant-310-1','variant-307-1','variant-205-2'); UPDATE questions SET retired = 1 WHERE content_key IN ('variant-304-1','variant-306-1','variant-310-1','variant-307-1','variant-205-2');`,
  },
  {
    version: 33,
    name: 'subject-entry-outline-and-case-self-review',
    // v33（#125 停出批占 v32 后顺延）：#112 兼容字段，论文短提纲（旧稿件为空）；
    // 案例两阶段自评标记（存量演练均为已自评，默认 1 属实）。只增列，不改历史数据。
    sql: `ALTER TABLE essays ADD COLUMN outline TEXT NOT NULL DEFAULT '';
      ALTER TABLE case_drills ADD COLUMN self_reviewed INTEGER NOT NULL DEFAULT 1
        CHECK (self_reviewed IN (0, 1));`,
  },
  {
    version: 34,
    name: 'retire-issue114-next-batch-old-keys',
    // #114 下一批停出：205-4 缺查询判别条件、207-6 无条件保证、101-3 未限定流水线模型。
    // 非人工编辑的 approved/pending 转 disputed（与原有 34 道真题争议分开计数）；
    // retired 一律停用以退出全部出题/提交入口，历史作答/收藏/记忆卡保留不改判。
    // 新 key 三道由内容包以 pending 入库，不在本迁移放行。
    sql: `UPDATE questions SET review_status = 'disputed' WHERE manually_edited = 0 AND review_status IN ('approved', 'pending') AND content_key IN ('variant-205-4','variant-207-6','variant-101-3'); UPDATE questions SET retired = 1 WHERE content_key IN ('variant-205-4','variant-207-6','variant-101-3');`,
  },
  {
    version: 35,
    name: 'retire-issue114-stopout3-old-keys',
    // #114 今日优先批停出：318-3 把 Raft 说成 Paxos 简化实现、102-3 以预防
    // 措施答已形成死锁的解除、102-1 未限定信号量模型。非人工编辑的
    // approved/pending 转 disputed（与原有 34 道真题争议分开计数）；
    // retired 一律停用以退出全部出题/提交入口，历史作答/收藏/记忆卡保留不改判。
    // 新 key 三道由内容包以 pending 入库，不在本迁移放行。
    sql: `UPDATE questions SET review_status = 'disputed' WHERE manually_edited = 0 AND review_status IN ('approved', 'pending') AND content_key IN ('variant-318-3','variant-102-3','variant-102-1'); UPDATE questions SET retired = 1 WHERE content_key IN ('variant-318-3','variant-102-3','variant-102-1');`,
  },
  {
    version: 36,
    name: 'retire-issue140-confirmed11-past-exam',
    // #140 首批确证隔离 11 道争议真题（Codex 门禁 7981980722 批准实施；
    // 2025秋66 待证不并入）。非人工编辑的 approved/pending 转 disputed，
    // retired 一律置 1 退出组卷/专题/真题卷/模拟抽取与单题/批量提交；
    // source_note 追加隔离原因供题库管理识别（已含标记则不重复追加，
    // 题干/选项/原标答/解析不改）。历史作答/收藏/记忆卡/已交卷快照
    // 保留不删不改判；人工编辑行 review_status 不覆盖但 retired 仍停用。
    // 内容包同步改标 disputed，新库与升级库可练口径一致（835→824）。
    sql: `UPDATE questions SET review_status = 'disputed' WHERE manually_edited = 0 AND review_status IN ('approved', 'pending') AND content_key IN ('past-2025-autumn-35','past-2025-autumn-43','past-2025-spring-16','past-2025-spring-30','past-2025-spring-42','past-2025-spring-58','past-2025-spring-60','past-2025-spring-75','past-2024-spring-5','past-2024-spring-64','past-2025-spring-72'); UPDATE questions SET retired = 1 WHERE content_key IN ('past-2025-autumn-35','past-2025-autumn-43','past-2025-spring-16','past-2025-spring-30','past-2025-spring-42','past-2025-spring-58','past-2025-spring-60','past-2025-spring-75','past-2024-spring-5','past-2024-spring-64','past-2025-spring-72'); UPDATE questions SET source_note = COALESCE(source_note, '') || CASE content_key WHEN 'past-2025-autumn-35' THEN '；#140确证隔离（明确错答（层次组装误标顺序组装））：停出组卷与提交，旧key与历史保留，原标答不改' WHEN 'past-2025-autumn-43' THEN '；#140确证隔离（无唯一阈值（未给型号/精度/时间））：停出组卷与提交，旧key与历史保留，原标答不改' WHEN 'past-2025-spring-16' THEN '；#140确证隔离（双解（VxWorks与WinCE均为实时））：停出组卷与提交，旧key与历史保留，原标答不改' WHEN 'past-2025-spring-30' THEN '；#140确证隔离（符号双解（字形与名称冲突））：停出组卷与提交，旧key与历史保留，原标答不改' WHEN 'past-2025-spring-42' THEN '；#140确证隔离（双解且选项污染（EDF与LLF均可满足））：停出组卷与提交，旧key与历史保留，原标答不改' WHEN 'past-2025-spring-58' THEN '；#140确证隔离（双解（两项均非可测试性指标））：停出组卷与提交，旧key与历史保留，原标答不改' WHEN 'past-2025-spring-60' THEN '；#140确证隔离（译名双解（鉴别/认证））：停出组卷与提交，旧key与历史保留，原标答不改' WHEN 'past-2025-spring-75' THEN '；#140确证隔离（层级双解（安全性/机密性））：停出组卷与提交，旧key与历史保留，原标答不改' WHEN 'past-2024-spring-5' THEN '；#140确证隔离（题干残缺（无问句无空位））：停出组卷与提交，旧key与历史保留，原标答不改' WHEN 'past-2024-spring-64' THEN '；#140确证隔离（双空单选（未标注作答空））：停出组卷与提交，旧key与历史保留，原标答不改' WHEN 'past-2025-spring-72' THEN '；#140确证隔离（选项污染（D混入编辑解析））：停出组卷与提交，旧key与历史保留，原标答不改' ELSE '' END WHERE content_key IN ('past-2025-autumn-35','past-2025-autumn-43','past-2025-spring-16','past-2025-spring-30','past-2025-spring-42','past-2025-spring-58','past-2025-spring-60','past-2025-spring-75','past-2024-spring-5','past-2024-spring-64','past-2025-spring-72') AND COALESCE(source_note, '') NOT LIKE '%#140确证隔离%';`,
  },
];
