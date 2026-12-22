# ArchLab PR 交验清单

入口：[../AGENTS.md](../AGENTS.md)；正文模板见
[../.github/pull_request_template.md](../.github/pull_request_template.md)，
职责见 [team-roles.md](team-roles.md)，开发/测试/题库细则见
[development-standards.md](development-standards.md)、
[testing-standards.md](testing-standards.md)、
[question-bank-standards.md](question-bank-standards.md)。
本文只规定方法，不授权合并、跳过审批或自验。

## 1. 交验顺序（草稿先行，回执齐备再转 ready）

harness v2 要求独立测试/产品回执在转 ready 之前就存在于本 PR 评论中，
且任务归属三方一致。顺序固定为：

1. **声明先行**：开工前任务 Issue 正文须有且仅有一行声明行
   `任务:#<任务号>|唯一实现者:<开发一|开发二|Muse|Codex>`；同任务已有
   在途 PR 时先关闭/合并其一或拆分新任务号（声明不豁免重复）。
2. **草稿开 PR**：harness 只警告不失败，先跑 CI；推送后编辑正文回填
   当前 HEAD（`HEAD: <40位小写hex>`）与字段 1 owner 行
   `任务:#<任务号>|唯一实现者:<实现者>|现有在途PR:<无|#号列表>`，
   与 Issue 声明完全一致。保存后回读确认正文已落地。
3. **草稿上发表回执**：独立测试（高风险判分/题库放行/恢复/迁移/计时/
   认证/草稿状态/并发/异步交互须测试一+测试二双回执；低风险测试一+
   产品，测试二写不适用行；纯文档测试一槽位可用独立审阅回执且变更
   须全为 .md/.txt）与产品验收按 [testing-standards.md](testing-standards.md)
   固定结构在本 PR 评论发表回执，结论只接受明确「通过」、阻塞为 0。
4. **回填 permalink**：作者把回执 permalink 回填字段 6 固定行，编辑
   正文触发 `edited` 重跑，草稿下先看警告清零；**不推空提交**凑触发。
   新提交使旧正文 SHA 与旧回执失效是预期行为，须重新回执。
5. **转 ready 交验**：转 ready 触发严格检查；核实**当前 SHA** 的 CI 与
   harness 结果，绿后标 ready-for-review 交 Codex 对当前 HEAD 验收。
   回读 PR：正文、标签、HEAD、回执评论四样都落地才算交验完成。

本检查只适用其合并后新开的 PR：在途 PR 不追溯、不为 harness 强制
rebase（`pull_request` 工作流取 PR 分支版本，旧分支天然跑旧检查）；
无 owner 行的在途旧 PR 不计入同任务查重、不猜其归属。

### 1.1 提交前预检与迁移号分配（#126）

转 ready 前主控必须跑一次提交前预检且通过，预检复用线上同一校验逻辑
（`scripts/harness-check.mjs` 的 `check`），按正式严格口径判定，打印
三份真实回执格式（当前 HEAD/任务/角色）、风险识别与逐项失败的责任人
及修复说明；线上 harness 仍严格，预检通过不替代独立回执与验收，
作者/主控不得替独立角色补签：

```bash
node scripts/harness-precheck.mjs --body pr-body.md --head <当前HEAD> \
  --task <任务号> --pr <PR号> --repo itransform/arch-lab \
  --changed-files <逗号分隔变更路径> --issue-body issue.md
# 只看三份回执格式：--templates-only --task <任务号> --head <当前HEAD>
# 在线回读判定：与 workflow 相同 env 加 --online
```

数据库迁移号由主控统一分配：分派涉及迁移的任务时，先在
[migration-reservations.json](migration-reservations.json) 登记唯一
版本号与 owner/任务/当前 main SHA（`status: reserved`，合并后改
`merged` 或删除），共享迁移文件（`src/db/migrations.ts`）的分支串行
合入，禁止擅自改已发布版本或并发抢号。提交前与最新 main 比较：

```bash
node scripts/migration-check.mjs --base-ref origin/main --head-ref HEAD \
  --owner <实现者> --task <任务号> --main-sha <最新main SHA>
```

已发布迁移须保持原样、版本唯一且自 1 连续；同号不同 SQL、缺号或
登记基线过期（过期冲突基线）即停止交验，先并入最新 main、顺延新号
并重新登记。非迁移 PR 迁移清单与 main 一致时无须登记。参数口径
fail-closed：离线预检 `--changed-files` 必填且非空，漏传即失败、不按
低风险放行；`migration-check` 的 `--owner/--task/--main-sha` 必填，
预检带迁移检查时三者同样必填且 `--migration-base/--migration-head`
成对，缺一即失败、不误报通过。迁移文件用既有 `typescript`
devDependency 的 AST 严格白名单解析（须先装依赖，未装直接失败不放行），
只接受 Migration interface + 唯一 `MIGRATIONS` 数组、条目为规范写法
`{version:<正整数>,name:'<名>',sql:\`<SQL>\`}` 且真实顺序严格
`[1,2,...]`（新号只许尾部追加）；`version:0/-1`、`version : 99`、
`"version":99`、三简写 `{version,name,sql}`、展开 `{...extra}`、
变量条目、getter、注释内条目（注释不得含 `version:<数字>` 条目样
文本）、相邻条目缺逗号、`MIGRATIONS.push`/下标/属性赋值及一切额外
声明等非规范/不可见形态一律拒绝，行注释以 CR/U+2028/U+2029 终止后
的真实代码不藏进注释。本任务已登记的版本号必须真实出现在本分支
新迁移中：登记了却缺席（条目被注释——含分行注释/拆成多个注释——、
被删除、或登记号已被最新 main 占用）报
`migration-reservation-unfulfilled` 停止交验，不按非迁移变更假绿；
其他任务的登记不阻塞本任务的非迁移变更。

## 2. 正文与证据要求

- 按模板八个固定二级标题逐字段填写，不删、不改名；不适用写明理由，
  不用「应该没问题」代替，不拼关键词凑检查（占位词与必填关键词不计
  字数）。字段 1 owner 行、字段 6 风险/实现者/回执/阻塞/未验证固定行
  按模板定式填写：无回执时未验理由/影响/补验不能替代回执；非阻塞
  未验证在回执齐全后以四要素明细另段声明，回执与阻塞不可降级延期。
- 验收条件逐项映射：条件 → 操作 → 预期 → 实际 → 证据；没有「整体
  完成」式汇报。数字逐个验算（总数/分类求和、通过数/总数、改前改后）。
- 开发自测与独立测试分别记录（见测试规范）；独立测试与产品验收以
  本 PR 固定结构回执评论为准，无回执不得转 ready。
- 全量测试写环境、命令、文件数、通过数/总数，本地与 CI 分开记录，
  附 CI 与 harness 运行链接；读不到检查结果时明说未核对并请验收方
  核对，不宣称已通过。
- 原退回意见逐项回应：每条退回点 → 本轮处理 → 证据；未处理的写明
  原因与下一步。
- 「可流转至」写下一环节与具名负责方；未满足写阻塞原因与解除条件。

## 3. 自动检查与人工复核的边界

`scripts/harness-check.mjs`（v2）按模板八个固定标题逐字段检查：字段齐全、
占位词剥除后有效字符达下限、逐字段证据形状，并核对正文 `HEAD:` 行等于
事件 `pull_request.head.sha`。字段 1 验 owner 行与任务 Issue 声明行一致
并经 API 查重同任务在途 PR；字段 6 只接受固定回执行，permalink 须指向
本仓本 PR 评论，API 回读原评论校验角色/任务/HEAD/结论/阻塞与固定结构，
风险等级有关键词与真实变更路径下限防降级（题源/ops/ExamViews/App/
harness 门禁本身保守高风险，避开关键词措辞不能降级）。草稿只警告、ready 严格（第 1 节）；
API 回读失败 ready 必红、不静默放行。

它仍只是**表单与回执一致性检查**：共享账号下不能证明不同模型/真实执行，
不验评论作者身份、测试是否真跑、数字对错、差异范围与实际 diff 是否
一致——这些由独立测试/产品/Codex 核。正式交验 = harness 绿 + 独立测试
回执 + 产品验收回执 + Codex 对当前 HEAD 明确结论 + 合并授权，缺一不可。
不得把 harness 通过当作验收证据或合并授权。Codex 默认做需求/验收/独立
复核，不改 Muse 任务的代码；仅当 Codex 自己领取独立任务并任唯一实现者
时可开发，此时作者不自批——独立测试与验收由未参与实现的一方承担，
Codex 不得 verified 自己的 PR；无负责人明确授权不合并，harness 绿
不构成合并授权。

## 4. 退回处理

- **先看逐字段失败原因**：检查失败时，先看失败运行日志逐字段列出的
  原因码与期望补法；SHA 不一致时日志同时打印正文 HEAD 与事件 HEAD，
  先确认是旧 SHA 未回填还是正文缺字段，再动手。
- **改正文触发，不推提交凑触发**：补齐字段或回填 HEAD 后保存正文，
  `edited` 事件自动重跑；不推空提交、不发重复评论凑触发。
- **同类失败先验证一例**：批量同类失败先修一例并验证根因假设成立，
  再推广到其余，避免整批同错。
- **连退两次分析根因**：同一缺陷/同类问题连续退回两次，暂停继续打
  补丁，先补复现与影响分析、写明根因，再决定修法或交验收方对齐；
  被退回的问题类型补进本清单或对应规范的回归案例（第 6 节）。
- **新 SHA 重验**：每次新提交使旧 verified 与旧回执失效，撤旧结论、
  按新 HEAD 重新独立测试/产品回执并回填 permalink 后重新交验；
  禁止拿旧验收合并新代码。回执结论「带问题通过」不算通过：阻塞清零，
  或遗留转非阻塞未验证明细并由产品回执背书后改判明确通过。

## 5. 状态三分

「已提交」「已验收」「已合并」是三个不同状态，汇报时分开写：

- 已提交：代码/文档已推送，HEAD 为某 SHA，检查结果如何。
- 已验收：验收方对**当前 HEAD** 给出明确通过结论（附链接）。
- 已合并：已合入 main 并回读确认，关联 Issue 已回复证据并关闭、
  回读确认真关闭。

未到哪一步就不说哪一步的话；合并 ≠ 完成，Issue 还开着不报完成。

## 6. 规范变更与回归案例

- 规范变化在同一 PR 内同步更新入口（[../AGENTS.md](../AGENTS.md)）与
  PR 模板，并标明适用范围（自哪个 PR/何时起适用、是否追溯在途 PR）；
  入口、模板与规范正文三处口径一致，不留冲突版本。
- 重复出现的缺陷补为回归案例：写入对应规范或测试，并注明来源 PR；
  只登记「后续注意」不算补案例。

## 7. 案例（可查证，作回归教材）

### #77 绝对数断言在已有数据下失败

停用题统计修复的测试首例按空库假设写死全局计数期望为 1，但 CI 的
完整种子库基线已有 762 道 approved，实测 763，报 `expected 763 to be 1`
（CI 196/197）。教训：统计类测试在带种子数据的隔离库中先采基线、
断言增量（762→763，只 +1），不把期望改成 763 掩盖问题；空库隔离
用例另行覆盖。规则见 [testing-standards.md](testing-standards.md) 第 4 节。

### #81 部件独立性缺失拦截放行

批4审核中两道可靠度题只给每个部件可靠度 0.9，审核直接相乘判唯一
答案；但题干未明示部件独立失效：若两部件同失效，串联与并联可靠度
均为 0.90，与独立假设下的 0.81/0.99 不同，两种场景都符合原题，
答案不唯一。教训：逐题审核必须写明前提并构造反例，前提缺失即列
需修订、不得放行；后续改题明示独立性、实质修改换 key 保留待审。
规则见 [question-bank-standards.md](question-bank-standards.md) 第 2 节。

### #78 / #80 旧事件正文定位（历史案例）

两批审核 PR 补齐正文「全量」证据后 harness 仍报 `missing:全量`：
当时工作流只监听默认事件、编辑正文不重跑，检查读的是事件发生时的
旧正文快照，处置只能靠推有实际内容的提交凑触发。**此处置已作废**：
工作流现监听 `edited`，改正文即自动重跑（第 1、4 节），该失效形态
不再发生；本案例保留作回归教材，说明为何 `edited` 事件不可删。

## 8. 示范交验单（已填，取 #77 可查证记录）

以下按模板八个固定标题示范填写；数字与链接均可查证。字段 2 的示范 SHA
是 #77 当时的提交、非当前 HEAD；字段 6 回执 permalink 为**示范占位**
（正式交验须为本 PR 真实回执评论，禁止冒充），示范守卫由
tests/harness-check.test.ts 以 fixture ctx 注入对应评论送检必须通过。
本示范字段 4 命中「题库放行」（disputed），故风险声明高风险、双测试。

## 1. 关联任务与范围

任务:#77|唯一实现者:开发一|现有在途PR:无
#77 停用题统计口径修复，六处查询加 approved+retired=0、历史保留；
非目标：不改数据、不开发小程序；依赖：无。

## 2. HEAD

HEAD: 13f4181833c82f5a55d03bcab4c68ca379c0a31b

## 3. 差异范围

6 文件（5 个业务文件 + tests/retired-stats.test.ts），只改停用题
统计查询与测试夹具，不动数据与页面。

## 4. 验收项证据

种子库基线后插 1 live + 4 retired/pending/disputed → 预期
approvedQuestions 只 +1，实际 762→763，证据
tests/retired-stats.test.ts 首例；预测门槛 29 live + 1 retired
独占第 5 域 → 预期不解锁，实际 distinct=29、domains=4，证据同
文件预测例。原退回意见处理：测试夹具空库假设 → 改种子库基线
差量，未改期望为 763。

## 5. 开发自测

本地 npm test 44 文件 197/197，typecheck、build 通过；CI 运行
https://github.com/itransform/arch-lab/actions/runs/50729154664
（45 文件 202/202，含合并基线口径），harness 运行
https://github.com/itransform/arch-lab/actions/runs/50729154826
输出 ok。开发自测含首例复现（修复前 1 失败、修复后 5/5）。

## 6. 独立测试与未验证

风险等级:高风险|类别:题库放行
实现者:开发一
测试一:结论通过|HEAD=13f4181833c82f5a55d03bcab4c68ca379c0a31b|回执=https://github.com/itransform/arch-lab/pull/999#issuecomment-1111111111
测试二:结论通过|HEAD=13f4181833c82f5a55d03bcab4c68ca379c0a31b|回执=https://github.com/itransform/arch-lab/pull/999#issuecomment-2222222222
产品验收:结论通过|HEAD=13f4181833c82f5a55d03bcab4c68ca379c0a31b|回执=https://github.com/itransform/arch-lab/pull/999#issuecomment-3333333333
阻塞问题:0
未验证:
- 非阻塞:真实用户库存量数字变化|理由:只用合成与种子基线数据核对|影响:真实分布下统计观感未确认|补验:合并后由产品回读真实统计口径确认

## 7. 回退

无 schema/数据变更，纯查询过滤+测试夹具；revert 本分支提交即
恢复旧口径，历史数据未动。

## 8. 可流转至（下一负责方）

验收方（Codex）对当前 HEAD 验收定版，并核对未验证项影响。
