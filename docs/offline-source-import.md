# 题源离线适配（#100）

将历史采集/导入脚本的结构适配为 ArchLab 离线流程：解析与网络拆开，
默认只预览，显式导入只进待审区。真实题源授权与真实联网验证另行
确认，不阻塞离线交付。

## 来源、许可与修改说明

- 结构参考：`Tian-Zhen-Yin/ruankao-buddy` 历史版本
  `46cd590f5af28ec602ba4563bc3919315d21d099` 的
  `scripts/past-exam/crawl-cheko.js`（blob `c13fe69b720c93abf73e94358cbbe80006069b5b`）
  与 `scripts/past-exam/import-past-exam.js`
  （blob `59934fcd765c42f28dc16b5eb232141892a7b438`）。
  该仓库按 Apache-2.0 发布；本适配为 clean-room 重写，只借鉴
  「页面内嵌 JSON 解析 / 三科结构 / 子问数组」的结构概念，
  未复制其代码、题库、图片、凭据、用户数据或旧环境连接配置。
- 第三方依赖：无新增。历史脚本仅用 Node 内置 `fs/path/crypto/
  child_process` 并经外部 MySQL 导入；本适配改用现有 SQLite
  （better-sqlite3，MIT）与现有审核流程，不引入抓取库。
- 主要修改：
  1. 联网默认关闭，未确认授权请求数为 0；模块不内置任何站点
     地址、凭据或抓取策略，开启时也只调用调用方注入的 fetcher。
  2. 原 MySQL 导入（`questions/exam_papers/kp_nodes` 等表）适配为
     现有 SQLite `questions` / `case_materials`，一律 `pending`。
  3. 修复历史脚本只读 `subQuestionsMd[0]`：逐子问展开保留，
     无法隔离的题型（论文题面）只预览。
  4. 资格隔离：非系统架构设计师跳过、资格缺失待确认，单列计数；
     同号异题、同 key 不同答案、选项换序一律冲突只预览，
     不按题号、相似度或答案字母自动回填，不覆盖已有题及解析。
     资格原文只是材料自述、来源未核实：新增项一律明示「资格来源
     未核实，待审核确认，不视为已完整」，只进 pending 待审。
  5. 默认预览新增/重复/冲突/残缺；重复导入新增为 0；单事务
     失败回滚；待审不参与组卷和预测；不做自动发布。
  6. 案例适配现有规范：子问存 `{prompt, reference, points}`，
     与案例列表/模拟/自评同构。`prompt` 取 stem/prompt，
     `reference` 取 reference/analysis/explanation（或 answer
     整段文字），`points` 只接受真实数值或「10分」式分值。
     缺材料、缺参考要点、缺/非法分值、子问含选项结构，
     整组 `incomplete` 只预览，不编造分值或要点。
  7. 缺图不能入库：`imageRequired` 或外部图引用而所需图未随
     合规材料落库时，综合题该子问、案例整组标 `incomplete`
     只预览，诊断保留来源图引用，不复制未授权图片、不静默
     丢图入库。仅已落库的站内图引用（`/api/diagrams/*.svg`）
     可随综合题保存；案例规范无图字段，带图案例一律只预览。
     文本字段内嵌图同口径：题干/共享材料/选项/解析、案例
     材料（scenario）/子问 prompt/reference 里以 markdown
     `![图](…)`（含引用式）或 `<img …>` 内嵌外部 http(s)
     （含协议相对）图片，即使未标 `imageRequired`、无
     `imageRef`，也标 `incomplete` 只预览（综合共享材料
     内嵌约束每个子问、单子问内嵌只拦该子问，案例整组）。
     站内 `/api/diagrams/*.svg` 内嵌文本同样只预览：文本
     字段前端纯文本渲染、内嵌标记不显示为图片，综合题须
     改走 `imageRef` 字段随题保存，案例无图字段整组只
     预览；相对路径/`data:` 等非站内引用同理。纯文字
     「如图所示」、普通链接/裸 URL 文本非内嵌图标记，不拦。
  8. 答案只接受明确表示：单字母数组、字母串（空格或
     `,，、/` 分隔）、带标签字母串（`答案：B`/`Answer: B`）。
     任意文本（如 `Answer is B`、`选B项`）不按字符过滤猜
     字母，标残缺只预览；显式答案与选项布尔标记
     （`isCorrect`）冲突标待确认。
  9. 解析纳入重复判定：同题同选项同答案但解析不同（批内或
     跨批、同 key 或同题干）单列解析冲突供审核、不覆盖；
     解析也相同才算精确重复。案例同理，参考要点/分值不同
     即冲突。
  10. 综合题共享材料保留：`material`（含 `scenario/promptMd/
      prompt/stem/title` 别名入口）非空且与子问不同时，按
      `【共享材料】\n<材料原文>\n\n【问题】\n<子问>` 的明确
      分隔拼入每个子问的 pending 题干，材料不丢失；`material`
      与子问同文（单题形态）不重复拼接，为空只留子问。拼接后
      的有效题干同时用于校验、重复/冲突判定与落库：材料变更
      同 key 判冲突不覆盖，同子问不同材料不误判重复，重复导入
      新增 0。共享材料含图（内嵌图/缺图）仍整组子问只预览，
      不因拼入题干而落库。案例材料走 `scenario_md`、论文只
      预览，不在此拼接。

## 使用

```bash
# 默认预览（不写库、联网关）
archlab offline-import <本地文件.json|jsonl|html> --username <管理员>

# 显式导入待审区
archlab offline-import <本地文件> --username <管理员> --apply
```

`--network` 不被接受：未确认授权不得发请求。输入为本地结构化
材料（数组或 `{ records: [] }` / JSONL / 含内嵌 JSON 的 HTML
快照），每条含 `qualification`（资格原文）、`subject`
（comprehensive/case/essay 或 select）、`examYear`、`examSession`、
`questionNo`、`material/stem`、`expectedSubQuestions`（与实际
子问数不符整组只预览；案例未提供时子问总数不明，整组待确认
只预览；综合多子问未提供时新增项明示子问总数未核实）、
`subQuestionsMd[]`（综合：stem/options/answer/analysis；
案例：stem|prompt、reference|analysis、points 真实分值）。
仓库内不放第三方题文；测试样本均为合成材料。

## 计数口径（分开报）

来源链接数（带 sourceUrl 的材料数）、解析材料数、子问数
（含综合/论文的单子问）、待审新增（案例按材料计 1，其余
分类按子问计）、
可练新增（本流程恒为 0）、重复、冲突、残缺、跳过资格、
待确认、只预览、解析失败。登录页/无题目页记解析失败，写入为 0。

已知限制：双进程并发导入同一包时，后到者整批回滚并报唯一键冲突，
需重试（无重复、无部分写入）。案例完整样本（材料+每小问
prompt/reference/points+expectedSubQuestions）可进 pending，
审核通过后案例列表/模拟/自评可回读（隔离库测试覆盖）；
缺分值/要点/材料或带图的案例只预览，未交付为可练内容。
资格来源与子问总数（综合多子问）未核实之处在预览诊断中
明示待审核确认，不宣称已完整。

## 回退

合并前关闭 PR 即回退。合并后 revert 本批提交即可；已导入的
待审题按 `content_key LIKE 'offline-%'` 与导入批次
`filename='offline-source'` 可定位，审核区拒绝/删除不影响
已有可练题与历史记录。
