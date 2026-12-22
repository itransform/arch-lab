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
  5. 默认预览新增/重复/冲突/残缺；重复导入新增为 0；单事务
     失败回滚；待审不参与组卷和预测；不做自动发布。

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
`questionNo`、`material/stem`、可选 `expectedSubQuestions`
（与实际子问数不符整组只预览）、`subQuestionsMd[]`
（stem/options/answer/analysis）。仓库内不放第三方题文；
测试样本均为合成材料。

## 计数口径（分开报）

来源链接数（带 sourceUrl 的材料数）、解析材料数、子问数
（含综合/论文的单子问）、待审新增（案例按材料计 1，其余
分类按子问计）、
可练新增（本流程恒为 0）、重复、冲突、残缺、跳过资格、
待确认、只预览、解析失败。登录页/无题目页记解析失败，写入为 0。

已知限制：双进程并发导入同一包时，后到者整批回滚并报唯一键冲突，
需重试（无重复、无部分写入）；`expectedSubQuestions` 未提供时
不校验子问总数，只查空问，是否强制由验收口径定。

## 回退

合并前关闭 PR 即回退。合并后 revert 本批提交即可；已导入的
待审题按 `content_key LIKE 'offline-%'` 与导入批次
`filename='offline-source'` 可定位，审核区拒绝/删除不影响
已有可练题与历史记录。
