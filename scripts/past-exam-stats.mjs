// Copyright (c) 2026 lutao
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const active = q => !q.retired && q.reviewStatus === 'approved';
const id = q => q.contentKey;
const number = q => {
  const m = /^past-\d{4}-(?:spring|autumn)-(\d+)(?:-v\d+)?$/.exec(q.contentKey);
  const n = Number(q.questionNumber ?? m?.[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

function material(q) {
  const stem = q.stem || '';
  const reasons = [];
  if (/缺.*(?:图|材料|原文)|依赖前题|材料待查/.test(q.sourceNote)) reasons.push('来源标记待查');
  if (!q.imageRef && !q.material && !q.materialRef &&
      /如(?:下)?[图表]|[图表]\s*\d*.{0,3}所示|见[下上]?[图表]|根据[上下]图/.test(stem))
    reasons.push('图表引用待核');
  if (!q.material && !q.materialRef && /前[一题]|上[一题]|根据上述|承接|共用题干|^\s*[_（(]*7[0-5][）)_]*\s*$/.test(stem))
    reasons.push('前文或共用材料待核');
  return reasons;
}

function counts(rows) {
  const ids = predicate => rows.filter(predicate).map(id);
  const unclassified = ids(q => !q.kpSlug);
  const sourceMissing = ids(q => !q.sourceNote?.trim() || !q.provenance);
  const risks = rows.map(q => ({ id: id(q), reasons: material(q) })).filter(r => r.reasons.length);
  const statuses = Object.fromEntries(['approved','pending','disputed','rejected'].map(status =>
    [status, ids(q => q.reviewStatus === status)]));
  return {
    total: rows.length, eligible: rows.filter(active).length, statuses,
    retired: ids(q => q.retired), unclassified,
    eligibleUnclassified: ids(q => active(q) && !q.kpSlug),
    sourceMissing, risks, missingNumber: ids(q => !number(q)),
    unknownStatus: ids(q => !Object.hasOwn(statuses, q.reviewStatus)),
  };
}

// expectedNumbers 必须来自已核验的单卷题号清单，不能由题量或最大题号反推。
export function stats(input = [], papers = []) {
  const rows = input.map((q, i) => ({ ...q, contentKey: q?.contentKey || '缺ID#' + (i + 1) }));
  const groups = new Map();
  for (const q of rows) {
    const key = [q.examYear || null, q.examSession || null, q.subject || null,
      q.paperId || null, q.sitting || null];
    const k = JSON.stringify(key);
    if (!groups.has(k)) groups.set(k, { key, rows: [] });
    groups.get(k).rows.push(q);
  }
  const sessions = [];
  for (const { key, rows: qs } of groups.values()) {
    const [year, session, subject, paperId, sitting] = key;
    const spec = paperId && year && session && subject && papers.find(p =>
      p.paperId === paperId && p.year === year && p.session === session &&
      p.subject === subject && (p.sitting || null) === sitting && p.source?.trim());
    const numbered = new Map();
    for (const q of qs) {
      const n = number(q);
      if (!n) continue;
      if (!numbered.has(n)) numbered.set(n, []);
      numbered.get(n).push(q);
    }
    const positions = [...numbered].sort(([a],[b]) => a-b).map(([n, items]) => ({
      n, ids: items.map(id), eligible: items.some(active),
      materialRefs: [...new Set(items.map(q => q.materialRef || q.groupId).filter(Boolean))],
    }));
    const duplicates = positions.filter(p => p.ids.length > 1);
    const expected = spec?.expectedNumbers;
    const verified = Array.isArray(expected) && expected.length &&
      expected.every(n => Number.isSafeInteger(n) && n > 0) && new Set(expected).size === expected.length;
    const missing = verified ? expected.filter(n => !numbered.has(n)) : null;
    const unavailable = verified ? expected.filter(n => !numbered.get(n)?.some(active)) : null;
    const summary = counts(qs);
    sessions.push({ year, session, subject, paperId, sitting, ...summary,
      positions, distinctNumbers: positions.length, eligibleNumbers: positions.filter(p => p.eligible).length,
      duplicates, missing, unavailable, source: spec?.source || null,
      readiness: !verified ? '题号范围待核实' : unavailable.length ? '可练题号不足' :
        duplicates.length || summary.risks.length || summary.missingNumber.length ? '需复核材料或题号' : '可练题号齐全',
    });
  }
  return { ...counts(rows), sessions };
}

export function markdown(r) {
  const list = a => a?.join('、') || '无';
  const lines = ['# 历年真题收录报告', '', r.generatedAt + ' · 内容包 ' + r.version,
    '', '仅统计真题包。场次或卷号未知时按期汇总，无法确认整卷。无图不等于缺图。审核状态与停用标记可重叠。',
    '', '共 ' + r.total + ' 条，可练 ' + r.eligible + ' 条，未归类 ' + r.unclassified.length +
      ' 条，其中可练 ' + r.eligibleUnclassified.length + ' 条。材料候选 ' + r.risks.length + ' 条。',
    '', '| 年份 / 考期 / 科目 / 卷 / 场 | 收录 | 可练 | 题号数 | 可练题号 | 待审 | 存疑 | 驳回 | 停用 | 未归类 | 缺来源 | 材料候选 | 结论 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|'];
  const label = s => [s.year,s.session,s.subject,s.paperId,s.sitting].map(x => x || '未知').join(' / ');
  for (const s of r.sessions) lines.push('| ' + [label(s),s.total,s.eligible,s.distinctNumbers,s.eligibleNumbers,
    s.statuses.pending.length,s.statuses.disputed.length,s.statuses.rejected.length,s.retired.length,
    s.unclassified.length,s.sourceMissing.length,s.risks.length,s.readiness].join(' | ') + ' |');
  for (const s of r.sessions) lines.push('', '## ' + label(s), '',
    '- 缺号　' + (s.missing === null ? '待核实' : list(s.missing)),
    '- 不可练或未收录　' + (s.unavailable === null ? '待核实' : list(s.unavailable)),
    '- 题号不明　' + list(s.missingNumber), '- 重号候选　' + list(s.duplicates.map(p => p.n + ' (' + list(p.ids) + ')')),
    '- 存疑　' + list(s.statuses.disputed), '- 未归类　' + list(s.unclassified),
    '- 可练未归类　' + list(s.eligibleUnclassified), '- 来源字段不全　' + list(s.sourceMissing),
    '- 材料待核　' + list(s.risks.map(x => x.id + ' (' + list(x.reasons) + ')')));
  return lines.join('\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pack = JSON.parse(readFileSync('content/past-exam.json','utf8'));
  const papers = process.argv[2] ? JSON.parse(readFileSync(process.argv[2],'utf8')) : [];
  const result = { generatedAt: new Date().toISOString(), version: pack.version, ...stats(pack.questions, papers) };
  mkdirSync('reports', { recursive: true });
  writeFileSync('reports/exam-coverage.json', JSON.stringify(result,null,2) + '\n');
  writeFileSync('reports/exam-coverage.md', markdown(result));
  console.log('reports/exam-coverage.{md,json}', { records: result.total, eligible: result.eligible, risks: result.risks.length });
}
