// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import type { Db } from '../db/database.js';

/** Single read-only projection of authored lessons; deliberately excludes questions and learner records. */
export function knowledgeLibrary(db: Db) {
  return db.prepare(`
    SELECT kp.slug, COALESCE(l.title, '') AS title, COALESCE(l.definition, '') AS definition,
      COALESCE(l.why_md, '') AS why, COALESCE(l.exam_focus_md, '') AS examFocus,
      COALESCE(l.pitfalls_md, '') AS pitfalls, COALESCE(l.mnemonic, '') AS mnemonic,
      COALESCE(l.essay_outline_md, '') AS essayOutline
    FROM knowledge_points kp LEFT JOIN lessons l ON l.kp_id = kp.id
    ORDER BY kp.sort_order, kp.slug
  `).all();
}
