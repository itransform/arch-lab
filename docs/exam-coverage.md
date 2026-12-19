# AL-105 历年真题盘点

在仓库根目录运行 `pnpm report:exam` 或 `node scripts/past-exam-stats.mjs`。结果会覆盖 reports/exam-coverage.md 和 reports/exam-coverage.json。只读真题包，未包含在该包的案例和论文不进入统计。来源字段齐全不表示官方核验通过。

记录数按题库行统计。可练要求 approved 且未停用。按年、考期、科目、paperId、sitting 分组。题号优先取 questionNumber，否则解析规范真题 ID。题号去重，重号保留全部 ID 和材料关联，未知卷号时不能将分组视作完整试卷。材料提示是题干和来源说明的规则匹配，需人工核实。

可选参数为本地已核验范围 JSON 文件路径，例如 `node scripts/past-exam-stats.mjs ranges.json`。格式示例仅用于测试：

```json
[{"year":2024,"session":"spring","subject":"comprehensive","paperId":"demo","expectedNumbers":[1,2,3],"source":"fixture"}]
```

如有分场，补充 sitting。仅在分组完全匹配、卷号及来源明确时报告缺号。缺号是从未收录的位置，不可练还包含仅有待审或停用版本的位置。原包缺少已核验范围时显示待核实。
