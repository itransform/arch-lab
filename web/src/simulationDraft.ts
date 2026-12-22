// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
export interface DraftAnswer {
  selected: string[];
  answerText: string;
  selfScore: string;
}
export type DraftAnswers = Record<number, DraftAnswer>;
export type DraftChanges = Record<number, { base: DraftAnswer; value: DraftAnswer }>;

function valid(value: unknown): value is DraftAnswer {
  if (!value || typeof value !== 'object') return false;
  const a = value as DraftAnswer;
  return Array.isArray(a.selected) && a.selected.every(x => typeof x === 'string') &&
    typeof a.answerText === 'string' && typeof a.selfScore === 'string';
}
function same(a: DraftAnswer, b: DraftAnswer): boolean {
  return a.answerText === b.answerText && a.selfScore === b.selfScore &&
    a.selected.length === b.selected.length && a.selected.every((v, i) => v === b.selected[i]);
}
export function draftChanges(base: DraftAnswers, current: DraftAnswers): DraftChanges {
  const out: DraftChanges = {};
  for (const [id, value] of Object.entries(current)) {
    const key = Number(id);
    if (base[key] && !same(base[key], value)) out[key] = { base: base[key], value };
  }
  return out;
}
export function recoverDraft(server: DraftAnswers, cache: unknown): {
  answers: DraftAnswers; conflicts: DraftAnswers;
} {
  const answers = { ...server };
  const conflicts: DraftAnswers = {};
  if (!cache || typeof cache !== 'object' || Array.isArray(cache)) return { answers, conflicts };
  const raw = cache as Record<string, unknown>;
  // 旧版整卷缓存没有同步标记：内容不同的项目保留供用户选择，不自动覆盖服务端。
  if (raw.version !== 2) {
    for (const [id, value] of Object.entries(raw)) {
      const key = Number(id);
      if (server[key] && valid(value) && !same(server[key], value)) conflicts[key] = value;
    }
    return { answers, conflicts };
  }
  const pending = raw.pending && typeof raw.pending === 'object' ? raw.pending as Record<string, unknown> : {};
  for (const [id, entry] of Object.entries(pending)) {
    const key = Number(id);
    if (!server[key] || !entry || typeof entry !== 'object') continue;
    const { base, value } = entry as { base?: unknown; value?: unknown };
    if (!valid(value) || !valid(base) || same(server[key], value)) continue;
    if (same(server[key], base)) answers[key] = value;
    else conflicts[key] = value;
  }
  const unresolved = raw.conflicts && typeof raw.conflicts === 'object' ? raw.conflicts as Record<string, unknown> : {};
  for (const [id, value] of Object.entries(unresolved)) {
    const key = Number(id);
    if (server[key] && valid(value) && !same(server[key], value)) conflicts[key] = value;
  }
  return { answers, conflicts };
}
export function encodeDraft(base: DraftAnswers, current: DraftAnswers, conflicts: DraftAnswers): string | null {
  const pending = draftChanges(base, current);
  if (!Object.keys(pending).length && !Object.keys(conflicts).length) return null;
  return JSON.stringify({ version: 2, pending, conflicts });
}
export function draftPayload(base: DraftAnswers, current: DraftAnswers) {
  return Object.entries(draftChanges(base, current)).map(([itemId, { value }]) => ({
    itemId: Number(itemId), selected: value.selected, answerText: value.answerText,
    ...(value.selfScore !== '' ? { selfScore: Number(value.selfScore) } : {}),
  }));
}
