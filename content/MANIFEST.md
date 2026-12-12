# 内容清单

作者：lutao

本目录存放 ArchLab 内容包。除下表标注的开源真题包外，其余内容为
lutao 原创撰写，不含任何第三方范文、手册、种子题或提示词。
开源真题包（past-exam.json）不属于 lutao 原创，软著申请材料应排除。

| 内容 | 数量 | 文件 | 状态 |
| --- | --- | --- | --- |
| 知识域 | 10 个 | knowledge.json | 已入仓 |
| 知识点（叶子节点） | 45 个 | knowledge.json | 已入仓 |
| 前置依赖边 | 49 条 | knowledge.json | 已入仓 |
| 精讲卡 | 45 张 | knowledge.json | 已入仓 |
| 变式题（自编，含解析） | 150 道 | questions.json | 已入仓 |
| 原创配图（SVG） | 15 张 | diagrams/ | 已入仓 |
| 案例材料（自写，含参考要点） | 6 道 | cases.json | 已入仓（M3） |
| 历年真题（开源导入，CC BY-SA 4.0） | 526 道 | past-exam.json | 已入仓（见下） |

创作说明：知识点体系按软考系统架构设计师大纲事实重新组织；
精讲卡按「定义—原理—考试怎么考—易混对比—口诀」结构撰写；
变式题换问法考原理，解析讲清易混点。种子导入幂等，
按 slug / content_key upsert（见 src/content/seed.ts）。

## 开源真题包 past-exam.json

- 来源：`Zhang-986/ruankao-architect-practice`（commit `e92c265`），其
  NOTICE 声明题库 derived from `wujiaming88/awesome-ruankao`
  （commit `16093de`），上游按 CC BY-SA 4.0 发布
  （https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans）。
- 真题版权归原出题方所有，仅供个人学习交流。本内容包不属于 lutao
  原创，软著申请材料应排除本文件；再分发时须保留署名并以相同方式共享。
- 范围：只导入源数据中 `sourceType=real` 且 `sourceFile` 以「真题/」
  开头的 553 道（2020 年下半年—2025 年下半年）。许可未声明的补充源
  2009—2018 年题（744 道）与来源不明的模拟题（525 道）未导入。
- 导入处理（脚本 `scripts/import-past-exam.mjs` 可复现）：完整性校验
  （题干/4 选项/单字母答案/解析）剔除 1 道；题干或选项残缺、选项错位、
  依赖未收录表图、第三方重构题剔除 19 道；跨年份同题干重复去重 7 道
  （保留较新年份，同年多空配对题全部保留）；最终导入 526 道，其中
  512 道 `approved`、14 道抽样审计发现明显错答标 `disputed` 不进组卷。
- 答案与解析未经官方答案核验；其中 61 道解析为原题库占位符
  「（解析待补充）」。使用中发现存疑请走审核区标记，seed 不会回滚
  审核状态。知识点为按 module 粗映射（映射表见导入脚本），
  无对应知识点的题 kpSlug 为空。
