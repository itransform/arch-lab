# #140 首批确证隔离 11 道争议真题

依据：#140 非作者只读独立复审回执（issuecomment-7981893327，确证隔离
11 项、待证 1 项、保留 0 项）与 Codex 复核及实施门禁
（issuecomment-7981980722，批准先实施 11 个确证隔离项）。基线 main
69e18fac7d9e452d3093fe304d1d8953ed95f6a3，content/past-exam.json 基线
blob 385d4c6602f3f8b34f5f5f6e405c7455f17864f1。官方原卷不可得，确证均
由题面自证或权威定义确证，不依赖原卷。

## 隔离清单（exact key / 原标答 / 原因 / core hash 前 16）

core hash 口径：sha256(canonical JSON of
{contentKey,stem,options,answer}，sort_keys，ensure_ascii=False)。
题干/选项/原标答/解析未改，故 core hash 与复审基线一致。

| exact key | 原标答 | 隔离原因 | core hash 前16 |
| --- | --- | --- | --- |
| past-2025-autumn-35 | C | 明确错答（层次组装误标顺序组装） | 33a7b2c2404c1103 |
| past-2025-autumn-43 | C | 无唯一阈值（未给型号/精度/时间） | c422db86bfdf2153 |
| past-2025-spring-16 | B | 双解（VxWorks 与 WinCE 均为实时） | 7a4eaac160a2ce56 |
| past-2025-spring-30 | D | 符号双解（字形与名称冲突） | f5adba33e3110e5f |
| past-2025-spring-42 | C | 双解且选项污染（EDF 与 LLF 均可满足） | 4e0d80ecceff7a8e |
| past-2025-spring-58 | B | 双解（两项均非可测试性指标） | f7dfbcf0425059c5 |
| past-2025-spring-60 | A | 译名双解（鉴别/认证） | 0ebc05d14ae177cc |
| past-2025-spring-75 | A | 层级双解（安全性/机密性） | 3ad86a6eb2699409 |
| past-2024-spring-5 | D | 题干残缺（无问句无空位） | 21a812b3b9f5eddd |
| past-2024-spring-64 | D | 双空单选（未标注作答空） | d9dae8800adfdda8 |
| past-2025-spring-72 | B | 选项污染（D 混入编辑解析） | 911c4d0ab5a8d340 |

past-2025-autumn-66 待证（倾向 C 但题干未提松弛度/剩余时间，待合法
原卷/教材措辞），不并入本批，保持 approved 可练、原标答不改。

## 实施方式

- 内容包：11 项 reviewStatus 改 disputed、加 retired 标记，sourceNote
  追加「#140确证隔离（原因）：停出组卷与提交，旧key与历史保留，
  原标答不改」；attribution counts 同步为 approved 481 / disputed 45。
  seed 新库插入即 retired=1，审核 approve 不复活隔离题。
- 迁移 v36（retire-issue140-confirmed11-past-exam）：存量行非人工编辑
  approved/pending 转 disputed，retired 一律置 1，source_note 追加同
  一隔离原因（已含标记不重复追加）；人工编辑行 review_status 不覆盖
  但 retired 仍停用。题干/选项/原标答/解析不改。
- 迁移号串行：v35 已随 PR #131 合入 main 而登记仍 reserved，本批更正
  为 merged 并登记 v36（owner=Muse、任务 #140、基线 main 69e18fac、
  status=reserved）。#114 的 7 道 pending 放行此前拟用唯一 v36
  （Codex 评论 7978062103），按 #140 门禁「隔离风险优先于新增放行」
  协调顺序：本批先行 v36，7 道放行顺延下一唯一号（v37 起以届时登记
  为准），不抢号、不并写。
- 计数（仅此变更、其他内容不变时）：全新库 total 880 =
  可练 824（approved 且 retired=0）+ pending 11 + disputed 45；
  其中真题包 526 = approved 481 + disputed 45，变式包 354 =
  approved 343 + pending 11 不变。升级库按实际题源动态对账：11 项
  转 disputed+retired 后可练同为 824（人工编辑行状态不覆盖时
  disputed 相应减少、retired 停用不变），退役与存疑为同一批记录
  不重复计数，总数不因本批增减。
- 历史保留：旧 key、历史作答、已交卷分数与快照、错题/收藏/记忆卡
  不删不改判；已交卷仍可看旧答案；进行中模拟卷含隔离题时按快照
  计分但不再写入学习数据（既有 retired 规则）。
- 11 道变式 pending 与本批无关，保持未放行。

## 未验证

独立测试一/二与产品回执、Codex 终验、线上 CI/harness、真实用户库
升级、真浏览器观感均未验证；作者不自验、不转 ready、不合并。
