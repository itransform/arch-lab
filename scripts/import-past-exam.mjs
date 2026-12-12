// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
//
// 开源真题导入脚本（一次性生成 content/past-exam.json，可复现）。
//
// 许可核验结论（2026-12-12 实查，勿重新爬商业站）：
// - Zhang-986/ruankao-architect-practice 代码 MIT；其 NOTICE.md 声明题库
//   derived from wujiaming88/awesome-ruankao（commit 16093de），上游 LICENSE
//   为 CC BY-SA 4.0，且注明真题版权归原出题方、仅供学习交流。
// - 源数据 bank.json（1822 道选择题）中：744 道 2009-2018 题来自补充源
//   xiaomabenten/system_architect（sourceFile 以「03、历年真题」开头，许可
//   未声明）——禁止导入；525 道 mock 模拟题来源不明——禁止导入。
// - 只导入 sourceType=real 且 sourceFile 以「真题/」开头的 553 道
//   （2020 下—2025 下，CC BY-SA 上游），再经完整性校验、去重与抽样审计
//   剔除/标记后生成内容包。源仓库 commit：e92c265。
//
// 用法：node scripts/import-past-exam.mjs <bank.json 路径> [输出路径]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const bankPath = process.argv[2];
if (!bankPath) {
  console.error('用法：node scripts/import-past-exam.mjs <bank.json 路径> [输出路径]');
  process.exit(1);
}
const outPath =
  process.argv[3] ??
  join(dirname(fileURLToPath(import.meta.url)), '..', 'content', 'past-exam.json');

const IMPORT_DATE = '2026-12-12';
const SOURCE_COMMIT = 'e92c265';
const UPSTREAM_COMMIT = '16093de';

// module → 现有 45 知识点粗映射。映射只是粗分类（徽标/按域刷题用），
// 不代表逐题考点标注；无对应知识点的模块留空 null（seed 支持 kpId 为空）。
const MODULE_TO_KP = {
  architecture: 'kp-301', // 架构风格
  software_engineering: 'kp-401', // 软件过程模型
  database: 'kp-201', // 关系数据库与范式
  security: 'kp-403', // 密码学与信息安全基础
  network: 'kp-103', // 计算机网络分层与协议
  computer_foundation: 'kp-106', // 计算机体系结构与并行处理
  project_management: 'kp-404', // 项目管理与关键路径
  legal_ip: 'kp-411', // 知识产权与法规标准
  new_technology: 'kp-315', // 新兴技术架构（边缘/物联网/区块链）
  embedded: null,
  english: null,
  other: null,
};

// 完整性/审计剔除：题干或选项残缺、选项与题干错位、依赖未收录的表/图、
// 或为第三方站点方向提示重构题（非真题原文）。键为「年份-上下-题号」。
const EXCLUDED = {
  '2022-autumn-4': '磁盘调度请求序列表未收录，题干不完整',
  '2022-autumn-8': '四选项均为「（略，含图）」，选项缺失',
  '2022-autumn-13': '题干问 HTTPS/HTTP，选项为可靠性指标，选项错位',
  '2022-autumn-32': '题干问微服务与 SOA，选项为 UML 消息类型，选项错位',
  '2022-autumn-53': '题干问 DSSA 阶段，选项为质量属性，选项错位',
  '2022-autumn-60': '题干问 MTTF/MTBF 关系，选项为安全属性，选项错位',
  '2022-autumn-70': '工序费用表未收录且选项为英文单词，题干与选项均残缺',
  '2024-spring-13': '活动网络图未收录，题干不完整',
  '2024-autumn-21': '工序费用表未收录，且原解析自认答案仅为最接近选项',
  '2024-autumn-65': '社区回忆版未收录完整题目，为第三方站点方向提示重构题',
  '2024-autumn-66': '社区回忆版未收录完整题目，为第三方站点方向提示重构题',
  '2024-autumn-67': '社区回忆版未收录完整题目，为第三方站点方向提示重构题',
  '2024-autumn-68': '社区回忆版未收录完整题目，为第三方站点方向提示重构题',
  '2024-autumn-69': '社区回忆版未收录完整题目，为第三方站点方向提示重构题',
  '2025-spring-7': '四个关系代数表达式图片被省略，题干不完整',
  '2025-spring-18': '题干问 ERP 三流，选项为 4+1 视图，选项错位',
  '2025-spring-26': '题干问逆向工程层级，选项为数据库模式，选项错位',
  '2025-spring-38': '作业时间与费用表未收录，题干不完整',
  '2025-autumn-18': '磁盘调度请求序列未收录，题干不完整',
  '2025-autumn-39': '段表未收录，题干不完整',
};

// 抽样审计发现明显错答/答案与解析矛盾：导入但标 disputed，
// 不进组卷，待人工在审核区核对后再放行（不擅自改答案）。
const DISPUTED = {
  '2021-autumn-4': '银行家算法复算：剩余资源 2 小于各进程尚需资源，分配给 P1 或 P3 均不安全，与所给答案矛盾',
  '2021-autumn-34': '题干注含 4 个判断节点、解析按 3 个计算，环形复杂度自相矛盾',
  '2021-autumn-69': '线性规划复算最大值在 (4,2) 处为 14，所给答案 13 错误（原解析亦自认）',
  '2022-autumn-19': 'DCMM 八大能力域中缺失两域在选项中无正确组合',
  '2022-autumn-43': '高技术含量低业务价值遗留系统应采用改造策略，选项为复用策略分类，无对应项',
  '2024-spring-51': '侧重最终体系结构评价的是 SAAM，所给答案 ATAM 疑误',
  '2024-autumn-1': '两空应为机密性/完整性，所给答案不可否认性两空均不符',
  '2024-autumn-11': '第二空应为数据延迟时间（D），所给答案 A 与解析矛盾',
  '2024-autumn-19': '效用树结构应为树根—质量属性—属性分类—场景（A），所给答案 B 与解析矛盾',
  '2024-autumn-34': '数据集成三模式应为数据联邦、数据复制、基于接口的数据集成（A），所给答案 C 与解析矛盾',
  '2024-autumn-54': '按香农公式增大带宽且升高信噪比（A）必然提升容量，所给答案 C 降低信噪比效果不确定',
  '2025-spring-11': '约束下 y/x 最大值为 1（x=y=2），所给答案 3 错误',
  '2025-spring-66': '黑板架构的数据处理单元是知识源，所给答案中央数据结构错误',
  '2025-autumn-1': '约束枚举复算 A22=6 百万，所给答案 4 百万错误',
};

// 多空题只收录一空时在题干末尾标注作答空位，避免与选项对应关系不明。
const BLANK_NOTE = {
  '2024-spring-16': '（本题作答第（1）空）',
  '2024-spring-17': '（本题作答第（2）空）',
  '2024-spring-18': '（本题作答第（1）空）',
  '2024-spring-19': '（本题作答第（2）空）',
  '2024-spring-20': '（本题作答第（1）空）',
  '2024-spring-21': '（本题作答第（2）空）',
  '2024-spring-45': '（本题作答第（45）空）',
  '2024-spring-46': '（本题作答第（46）空）',
  '2024-spring-50': '（本题作答第（50）空）',
  '2024-spring-51': '（本题作答第（51）空）',
  '2024-spring-52': '（本题作答第（52）空）',
  '2024-spring-53': '（本题作答第（53）空）',
  '2024-spring-54': '（本题作答第（54）空）',
  '2024-spring-55': '（本题作答第（55）空）',
  '2024-spring-56': '（本题作答第（56）空）',
  '2024-spring-59': '（本题作答第（59）空）',
  '2024-spring-60': '（本题作答第（60）空）',
  '2024-autumn-3': '（本题按第二空作答）',
  '2024-autumn-64': '（本题按第二空作答）',
  '2025-autumn-9': '（本题按问题 2 作答）',
  '2025-autumn-17': '（本题按第一空作答）',
  '2025-autumn-20': '（本题按第一空作答）',
  '2025-autumn-25': '（本题按第一空作答）',
  '2025-autumn-46': '（本题按第一空作答）',
  '2025-autumn-55': '（本题按问题 1 作答）',
  '2025-autumn-56': '（本题按第一空作答）',
  '2025-autumn-69': '（本题按第一空作答）',
};

function parseTerm(term) {
  const m = /^(\d{4})年(上|下)半年$/.exec(term ?? '');
  if (!m) return null;
  return { year: Number(m[1]), session: m[2] === '上' ? 'spring' : 'autumn' };
}

function cleanStem(stem) {
  return stem
    .trim()
    .replace(/^题目[:：]\s*/, '')
    .replace(/\s*选项（第一空）[:：]\s*$/, '')
    .replace(/\s*第一空[:：]\s*$/, '')
    .replace(/\(题干由 OCR 丢失,根据解析还原\)\s*$/, '')
    .trim();
}

const bank = JSON.parse(readFileSync(bankPath, 'utf8'));
const pool = bank.choices.filter(
  (c) => c.sourceType === 'real' && c.sourceFile.startsWith('真题/'),
);

const report = { pool: pool.length, invalid: [], excluded: [], disputed: [], deduped: [] };
const candidates = [];
for (const c of pool) {
  const term = parseTerm(c.term);
  const key = term ? `${term.year}-${term.session}-${c.questionNo}` : null;
  const options = ['A', 'B', 'C', 'D'].map((k) => String(c.options?.[k] ?? '').trim());
  const stem = cleanStem(String(c.stem ?? ''));
  const explanation = String(c.analysis ?? '').trim();
  const answer = String(c.answer ?? '').trim();
  // 完整性校验：题干非空 / 4 选项非空且互不相同 / 答案单字母 A-D / 解析非空。
  if (
    !term ||
    !stem ||
    options.some((o) => !o) ||
    new Set(options).size !== 4 ||
    !/^[A-D]$/.test(answer) ||
    !explanation
  ) {
    report.invalid.push(key ?? c.id);
    continue;
  }
  if (EXCLUDED[key]) {
    report.excluded.push(`${key}：${EXCLUDED[key]}`);
    continue;
  }
  candidates.push({ c, term, key, stem, options, explanation, answer });
}

// 同题干去重：仅跨年份的整题重复才去重（保留年份较新者，解析更长者优先
// 于同年）；同年同题干多空配对题（选项/空位不同）是不同小题，全部保留。
const byStem = new Map();
for (const item of candidates) {
  const norm = item.stem.replace(/\s+/g, '');
  if (!byStem.has(norm)) byStem.set(norm, []);
  byStem.get(norm).push(item);
}
const dropped = new Set();
for (const group of byStem.values()) {
  if (group.length < 2) continue;
  const years = new Set(group.map((g) => `${g.term.year}-${g.term.session}`));
  if (years.size < 2) continue; // 同期多空配对题不去重
  const sorted = [...group].sort(
    (a, b) =>
      b.term.year - a.term.year ||
      b.explanation.length - a.explanation.length,
  );
  for (const loser of sorted.slice(1)) {
    dropped.add(loser.key);
    report.deduped.push(`${loser.key}（保留 ${sorted[0].key}）`);
  }
}

const questions = candidates
  .filter((item) => !dropped.has(item.key))
  .sort(
    (a, b) =>
      a.term.year - b.term.year ||
      a.term.session.localeCompare(b.term.session) ||
      a.c.questionNo - b.c.questionNo,
  )
  .map(({ c, term, key, stem, options, explanation, answer }) => {
    const disputed = DISPUTED[key];
    if (disputed) report.disputed.push(`${key}：${disputed}`);
    const sessionLabel = term.session === 'spring' ? '上半年' : '下半年';
    return {
      contentKey: `past-${key}`,
      kpSlug: MODULE_TO_KP[c.module] ?? null,
      subject: 'comprehensive',
      qtype: 'single',
      stem: BLANK_NOTE[key] ? `${stem}${BLANK_NOTE[key]}` : stem,
      options,
      answer: [answer],
      explanation,
      provenance: 'past_exam',
      sourceNote:
        `${term.year}年${sessionLabel}第${c.questionNo}题 · 来源：` +
        'Zhang-986/ruankao-architect-practice（上游 wujiaming88/awesome-ruankao，' +
        'CC BY-SA 4.0）；真题版权归原出题方，仅供个人学习；未经官方答案核验' +
        (disputed ? `；审计存疑：${disputed}` : ''),
      reviewStatus: disputed ? 'disputed' : 'approved',
      examYear: term.year,
      examSession: term.session,
      imageRef: null,
    };
  });

const pack = {
  version: 1,
  attribution: {
    title: '软考系统架构设计师综合知识历年真题（2020 下—2025 下）',
    sourceRepository: 'Zhang-986/ruankao-architect-practice',
    sourceCommit: SOURCE_COMMIT,
    upstreamRepository: 'wujiaming88/awesome-ruankao',
    upstreamCommit: UPSTREAM_COMMIT,
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans',
    copyrightNote:
      '真题版权归原出题方所有，仅供个人学习交流；本内容包不属于 lutao 原创，' +
      '软著申请材料应排除本文件。',
    importedAt: IMPORT_DATE,
    verificationNote:
      '答案与解析来自开源题库，未经官方答案核验；抽样审计发现的明显错答已标 ' +
      'disputed 不进组卷，使用中发现存疑请走审核区标记。',
    changes:
      '导入时做的修改：去除题干「题目:」前缀；多空题只收录一空时在题干末尾标注' +
      '作答空位；跨年份同题干重复只保留较新年份；题干/选项残缺或选项错位、' +
      '依赖未收录表图、第三方重构题已剔除；按 module 粗映射知识点。',
    counts: {
      sourcePool: report.pool,
      imported: questions.length,
      approved: questions.filter((q) => q.reviewStatus === 'approved').length,
      disputed: questions.filter((q) => q.reviewStatus === 'disputed').length,
      excluded: report.excluded.length,
      deduped: report.deduped.length,
      invalid: report.invalid.length,
    },
  },
  questions,
};

writeFileSync(outPath, `${JSON.stringify(pack, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ ...pack.attribution.counts, report }, null, 2));
console.log(`已写入 ${outPath}`);
