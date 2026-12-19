# AL-106 题库质量报告

在仓库根目录执行 `pnpm report:quality` 或 `node scripts/quality-report.mjs`。指定批次可用 `node scripts/quality-report.mjs ids.json`，文件内容为题号数组，例如 `["variant-301-1"]`。输出覆盖 reports/question-quality.md 与 reports/question-quality.json。仅扫描内置综合知识单选题内容包，不读取用户库，不自动改题或放行。结构错误写出报告后退出码为 1。

## 口径

- 按变式包、真题包文件顺序，分别对各范围筛选后计算。连续 5 题及以上记录整段 ID。重复题干、解析矛盾、题干泄题等提示需人工复核，共用材料和否定题尤其需要留意。
- 长度按去除首尾空白并合并内部空白后的 Unicode 码点计。仅统计四个非空选项且正确项明确的记录，并列不算唯一。无样本时比例为 null。
- 有效样本至少 20 道才提示答案占比超过 45% 或唯一最长、最短超过 50%。解析少于 20 字符提示补充。报告记录规则命中次数，同一题可命中多项。
- 可练要求 approved 且未停用。模拟配额参照 src/domain/exam.ts 的 75 题领域权重与余量轮转按内置题池估算，若权重或算法变更需同步。领域无题或可练不足两倍配额时提示。单点没有固定配额，单列空点。
- 范例字段包括 scope（范围或考点）、ids（涉及题号）、rule、severity、description、suggestion。pointIssues 按受影响考点汇总。统计结果不证明答案正确。
