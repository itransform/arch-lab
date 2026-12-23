// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.

/** 自编练习骨架：不是官方段落要求或评分标准；具体题面优先。 */
export const ESSAY_SECTIONS = [
  { title: '【一、背景与约束】', min: 300, max: 350,
    prompt: '交代真实项目的业务目标、系统范围、本人职责和约束，选与本题相关的事实。明确说明未掌握的指标，不虚构经历。' },
  { title: '【二、主题与论述路线】', min: 150, max: 200,
    prompt: '拆解题面要求，把每个问题转为自己的论点；解释随后如何用项目证据支撑论述。' },
  { title: '【三、关键决策与取舍】', min: 1050, max: 1300,
    prompt: '围绕关键架构决策写清问题、备选方案、选择依据、落地方式及代价。对照题目逐项回应，而不是堆砌技术名称。' },
  { title: '【四、实施与验证】', min: 300, max: 350,
    prompt: '说明如何实施、如何用测试或实际观察验证方案；区分目标指标、实测结果和个人负责的部分。' },
  { title: '【五、效果与改进】', min: 200, max: 250,
    prompt: '回扣题目，说明真实效果、仍存在的局限与后续改进，避免无条件保证或未验证的成绩。' },
] as const;

export type EssaySections = readonly [string, string, string, string, string];
export const emptyEssaySections = (): EssaySections => ['', '', '', '', ''];

/** 与已有论文计数口径一致：Unicode 码点、非空白字符。 */
export const essayCharacterCount = (text: string): number => [...text.replace(/\s+/g, '')].length;

/** 标题、段落和空行都保存在已有正文，无新字段、隐形标记或外部状态。 */
export function composeEssayBody(sections: EssaySections): string {
  return ESSAY_SECTIONS.map((section, i) => section.title + '\n' + sections[i]).join('\n\n');
}

const headings = new Set<string>(ESSAY_SECTIONS.map((section) => section.title));

/**
 * 只接受向导完整标题序列与精确分隔符，且必须逐字往返相等。
 * 原稿中标题重复、缺少标题或非精确布局均保持自由正文，不猜测拆分。
 */
export function parseGuidedEssayBody(body: string): EssaySections | null {
  const lines = body.split('\n');
  const positions = lines.flatMap((line, index) => headings.has(line) ? [index] : []);
  if (positions.length !== ESSAY_SECTIONS.length || positions[0] !== 0) return null;
  const values: string[] = [];
  for (let i = 0; i < positions.length; i++) {
    const index = positions[i]!;
    const end = positions[i + 1];
    if (lines[index] !== ESSAY_SECTIONS[i]!.title || index + 1 >= lines.length) return null;
    if (end !== undefined && (end <= index + 1 || lines[end - 1] !== '')) return null;
    values.push(lines.slice(index + 1, end === undefined ? lines.length : end - 1).join('\n'));
  }
  const sections = values as unknown as EssaySections;
  return composeEssayBody(sections) === body ? sections : null;
}

/** 仅空字符串可显式初始化，连纯空白旧稿也不悄悄覆盖。 */
export function beginGuidedEssayBody(body: string): string | null {
  if (body === '') return composeEssayBody(emptyEssaySections());
  return parseGuidedEssayBody(body) ? body : null;
}

/** 每次编辑从当前正文解析后替换一段。冲突仍返回完整正文，由界面降级。 */
export function replaceEssaySection(body: string, index: number, value: string): string {
  const sections = parseGuidedEssayBody(body);
  if (!sections || !Number.isInteger(index) || index < 0 || index >= ESSAY_SECTIONS.length) return body;
  const next = sections.map((text, i) => i === index ? value : text) as unknown as EssaySections;
  return composeEssayBody(next);
}
