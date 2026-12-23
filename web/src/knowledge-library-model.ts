// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.

/** Navigation hints, independently arranged against the publisher's public 2nd-edition TOC.
 * Not a syllabus-coverage assertion or official frequency classification.
 */
export const CHAPTER_SOURCE = 'https://www.tup.tsinghua.edu.cn/bookscenter/bookcatalog?id=09190101';
export const CHAPTERS = [
  '绪论', '计算机系统基础', '信息系统基础', '信息安全技术基础', '软件工程基础',
  '数据库设计基础', '系统架构设计基础', '质量属性与架构评估', '软件可靠性基础', '架构演化与维护',
  '未来信息技术', '信息系统架构设计实践', '层次式架构设计实践', '云原生架构设计实践',
  '面向服务架构设计实践', '嵌入式系统架构设计实践', '通信系统架构设计实践',
  '安全架构设计实践', '大数据架构设计实践', '论文写作',
].map((name, i) => ({ id: i + 1, name }));

const chapterHints: Readonly<Record<string, readonly number[]>> = {
  'kp-101':[2], 'kp-102':[2], 'kp-103':[2,17], 'kp-104':[2], 'kp-105':[9], 'kp-106':[2], 'kp-107':[2],
  'kp-201':[6], 'kp-202':[6], 'kp-203':[2,6], 'kp-204':[6,19], 'kp-205':[6,19], 'kp-206':[6,19], 'kp-207':[6,19],
  'kp-301':[1,7], 'kp-302':[8], 'kp-303':[7,15], 'kp-304':[8], 'kp-305':[8], 'kp-306':[7,13],
  'kp-307':[7,15], 'kp-308':[14], 'kp-309':[8,9], 'kp-310':[2,8], 'kp-311':[4,18],
  'kp-312':[15], 'kp-313':[7,15], 'kp-314':[10], 'kp-315':[11], 'kp-316':[8,14], 'kp-317':[14,15],
  'kp-318':[6,9], 'kp-319':[19], 'kp-320':[11], 'kp-401':[5], 'kp-402':[5,7], 'kp-403':[4],
  'kp-404':[5], 'kp-405':[5], 'kp-406':[5], 'kp-407':[1,7], 'kp-408':[5], 'kp-409':[5,14],
  'kp-410':[2,5,7], 'kp-411':[4,5], 'kp-412':[5], 'kp-413':[5,7],
  'kp-321':[11], 'kp-322':[11], 'kp-323':[19], 'kp-324':[11,14],
  'kp-501':[2], 'kp-502':[2], 'kp-503':[2], 'kp-504':[2,17], 'kp-505':[2,17], 'kp-506':[3,12],
  'kp-507':[3,5,12], 'kp-601':[2,16], 'kp-602':[2], 'kp-603':[7], 'kp-604':[7], 'kp-605':[15],
  'kp-606':[1,12], 'kp-607':[2,15],
};
const extension = new Set(['kp-315','kp-320','kp-321','kp-322','kp-323','kp-324']);

export interface LibraryPoint {
  slug: string; name: string; abbreviation: string; domainName: string; essence: string;
  studied: boolean; questionCount: number; frequencyTier?: string; frequencyLabel: string;
  needsRetest?: boolean;
}
export interface LibraryEntry {
  slug: string; title: string; definition: string; why: string; examFocus: string;
  pitfalls: string; mnemonic: string; essayOutline: string;
}
export interface LibraryFilters {
  query: string; chapter: string; progress: 'all' | 'studied' | 'unlearned' | 'retest'; frequency: string;
}
export const defaultLibraryFilters = (): LibraryFilters => ({ query: '', chapter: 'all', progress: 'all', frequency: 'all' });
export const relatedChapters = (slug: string): readonly number[] => chapterHints[slug] ?? [];
export const isExtension = (point: LibraryPoint) => extension.has(point.slug) || point.frequencyTier === 'hotspot';
export const queryTerms = (query: string) => query.trim().slice(0, 120).split(/\s+/).filter(Boolean).map(v => v.toLowerCase());

export function libraryFields(point: LibraryPoint, entry?: LibraryEntry): {label:string;text:string}[] {
  return [
    {label:'知识名称', text:[point.name, point.abbreviation, entry?.title].filter(Boolean).join(' · ')},
    {label:'定义',text:entry?.definition || point.essence || ''},
    {label:'原理',text:entry?.why ?? ''},{label:'考试怎么考',text:entry?.examFocus ?? ''},
    {label:'易混对比',text:entry?.pitfalls ?? ''},{label:'口诀',text:entry?.mnemonic ?? ''},
    {label:'论文素材',text:entry?.essayOutline ?? ''},
  ];
}
export function filterLibrary(points: LibraryPoint[], entries: ReadonlyMap<string, LibraryEntry>, filters: LibraryFilters) {
  const terms = queryTerms(filters.query);
  return points.filter(p => {
    const chapters = relatedChapters(p.slug);
    if (filters.chapter === 'other' && (chapters.length > 0 && !isExtension(p))) return false;
    if (filters.chapter !== 'all' && filters.chapter !== 'other' && !chapters.includes(Number(filters.chapter))) return false;
    if (filters.progress === 'studied' && !p.studied) return false;
    if (filters.progress === 'unlearned' && p.studied) return false;
    if (filters.progress === 'retest' && !p.needsRetest) return false;
    if (filters.frequency !== 'all' && p.frequencyTier !== filters.frequency) return false;
    const fields = libraryFields(p, entries.get(p.slug)).map(f => f.text.toLowerCase());
    return terms.every(term => fields.some(field => field.includes(term)));
  });
}
export function matchingExcerpt(point: LibraryPoint, entry: LibraryEntry | undefined, query: string) {
  const terms = queryTerms(query);
  if (!terms.length) return null;
  const fields = libraryFields(point, entry);
  // Prefer a body match rather than repeating title; then show an escaped text excerpt.
  for (const {label,text} of [...fields.slice(1),fields[0]]) {
    const indices = terms.map(term => text.toLowerCase().indexOf(term)).filter(i => i >= 0);
    if (!indices.length) continue;
    const i = Math.min(...indices), start = Math.max(0,i-24), end = Math.min(text.length,i+Math.max(...terms.map(t=>t.length))+56);
    return { label, text: (start ? '…' : '') + text.slice(start,end) + (end < text.length ? '…' : '') };
  }
  return null;
}
export function highlightParts(text: string, query: string): {text:string;match:boolean}[] {
  const terms = [...new Set(queryTerms(query))].sort((a,b) => b.length-a.length);
  if (!terms.length) return [{text,match:false}];
  const lower = text.toLowerCase();
  const parts: {text:string;match:boolean}[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const found = terms.map(term => ({term, at: lower.indexOf(term,cursor)})).filter(hit => hit.at >= 0)
      .sort((a,b) => a.at-b.at || b.term.length-a.term.length)[0];
    if (!found) {parts.push({text:text.slice(cursor),match:false}); break;}
    if (found.at>cursor) parts.push({text:text.slice(cursor,found.at),match:false});
    const end=found.at+found.term.length;
    parts.push({text:text.slice(found.at,end),match:true}); cursor=end;
  }
  return parts;
}
export function splitPitfalls(text: string) {
  return text.split(/[；\n]+/).map(s => s.trim()).filter(Boolean).map(s => s.replace('|','：'));
}
