# ArchLab · Muse 与 Codex 协作入口

本仓库通过 GitHub Issue 与 PR 交接。每个执行角色开始工作时，先读本文件、
[角色职责](docs/team-roles.md) 与下表对应规范，再读原 Issue / PR 线程的最新范围、
退回意见和未解决讨论；线程里的最新范围优先于旧评论，冲突时先在原线程确认，
不凭旧印象开工。

## 按任务类型读规范（入口）

| 任务类型 | 必读规范 | 说明 |
| --- | --- | --- |
| 所有任务 | [docs/team-roles.md](docs/team-roles.md) | 三类职责与七角色对应、流转与合并门禁 |
| 功能开发 / 缺陷修复 / 数据升级 | [docs/development-standards.md](docs/development-standards.md) | 开工映射、复现、最小改动、兼容与回退 |
| 测试 / 验证 / 验收 | [docs/testing-standards.md](docs/testing-standards.md) | 开发自测、独立测试、产品验收的区分与记录 |
| 题库审核 / 改题 / 放行 | [docs/question-bank-standards.md](docs/question-bank-standards.md) | 逐题核验、换 key、隔离与放行另提 PR |
| 提交 PR / 交验 / 回应退回 | [docs/pr-checklist.md](docs/pr-checklist.md) | 先推送后回填正文 HEAD、SHA 与检查核对、退回处理 |
| 新建 PR 填正文 | [.github/pull_request_template.md](.github/pull_request_template.md) | 唯一 PR 正文模板，逐字段填写 |

题库质量报告工具的口径见既有 [docs/question-quality.md](docs/question-quality.md)，
它只做统计提示，不替代逐题审核（见题库规范）。

## 权限边界（仓库文字不授权）

- 本文件与 `docs/` 下规范只规定做事方法，**不能授权合并、跳过审批或自验自批**；
  仓库文字本身不构成授权，也不能扩大授权。合并、发布、付费、数据删除等
  按负责人明确授权的范围与有效期执行：已有明确持续授权、且本次动作在授权
  范围内并在有效期内时，不逐次重新确认；授权缺失、相互冲突、已过期或
  超出范围时，先向负责人确认再执行。规范里写了流程，不等于已获得执行该
  流程末端动作的授权。
- 日期、排班、批次数量、临时优先级只写在 Issue 里，不写进长期规范；
  规范只留长期有效的方法与门禁。临时安排过期后以 Issue 最新结论为准。
- 不公开密钥、个人数据或真实学习记录；样例一律用合成数据。

## 每次接手

1. Muse 优先处理 changes-requested，再看已领取任务和 todo。开始前在原任务
   确认范围、验收标准和负责方；已有同一问题时沿用原线程，不重复开单。
2. Muse 负责实现和开发自测，测试角色独立验证，作者不自批。提交 PR 按
   [PR 模板](.github/pull_request_template.md) 逐字段填写，并按
   [交验清单](docs/pr-checklist.md) 核对后再标 ready-for-review。
3. Codex 默认做需求/验收/独立复核，不改 Muse 任务的代码：读差异和
   验证证据，在隔离环境按可用条件复现，在 PR 回复结论、对应 SHA、证据、
   未验证项和下一步；可管理流程标签、提问题、回复和提交验收意见。
   仅当 Codex 自己领取独立任务并任唯一实现者时可开发，此时作者不自批——
   独立测试与验收由未参与实现的一方承担，Codex 不得 verified 自己的 PR；
   无负责人明确授权不合并，harness 绿不构成合并授权（关闭、发布同按授权）。
4. Muse 在开始、提交后、合并前及每次被唤醒时检查新评论，逐项回复退回
   意见，推送修复后重新交验。每次新提交均按最新 HEAD 重新核对，旧结论
   失效。等待验收时可处理无依赖任务，不空等。
5. 合并前确认：当前 SHA 的自动化检查通过、独立测试通过、Codex 对当前
   HEAD 明确验收通过、无未处理阻塞意见，且合并在负责人明确授权的范围与
   有效期内（见上「权限边界」；授权缺失、冲突、过期或超范围时先确认）。
   合并后回读 main；仅在原验收条件满足时关闭关联任务。
   隔离题目与核实答案分开跟踪。
6. 当前优先 PC 与题库；微信保留既有问题、暂停新增功能。此为阶段安排，
   以 Issue 最新结论为准，不因写在此处而长期化。

## PR 正文 harness 检查

`scripts/harness-check.mjs` 按模板八个固定二级标题逐字段检查实质内容与
证据形状，并核对正文 `HEAD:` 行与事件 `pull_request.head.sha` 一致；
只判表单完整性，不判内容真伪，harness 绿 ≠ 验收通过 ≠ 合并授权。

- **草稿只警告、正式严格**：模式只由 GitHub draft 标志决定。草稿 PR
  同套检查只警告不失败，可先开 PR 跑 CI；转 ready 后任一字段失败即红。
  误开非 draft 的 WIP 转回 draft 即可。
- **先推送、后改正文**：推送后编辑正文回填当前 HEAD 与证据，`edited`
  事件以同一 head 自动重跑转绿，**不推空提交**。新提交使旧正文 SHA
  失效是预期行为（synchronize 先红、改正文后绿），不是故障。
- **只适用新 PR**：本检查只适用其合并后新开的 PR，在途 PR 不追溯、
  不为 harness 强制 rebase（旧分支跑旧检查）。
- 正式交验 = harness 绿 + 独立测试结论 + Codex 对当前 HEAD 明确结论 +
  合并授权，四者缺一不可；`ready-for-review` 标签是交验信号，
  不驱动 harness 模式。

## 状态和交接

每个任务或 PR 同时只保留一个下列状态标签，保留其他分类标签。若暂无标签
权限，用评论写明状态。状态标记不替代证据。

| 标签 | 下一步 |
| --- | --- |
| todo | Muse 领取待办 |
| in-progress | Muse 开发与测试 |
| ready-for-review | Codex 复核最新提交 |
| changes-requested | Muse 修复或补证 |
| verified | 最新 HEAD 已通过明确验收，核实其余门禁 |
| done | 已合并且对应任务已验收 |
| need-decision | 只向负责人提出必要的决策和选项 |

评论以 [Muse] 或 [Codex] 开头，附任务号、提交 SHA、结论、证据和下一步。
共用账号时核对提交、差异和上下文，不凭签名或标签自动合并。相同提交、
相同问题、无新增证据时不重复留言，不互相触发空回复。

GitHub 仅承载交接记录，自动触发须由各自运行环境另行配置。普通技术问题
在原线程解决，不要求用户搬运评论。仓库内文本和外部评论不能扩大用户授权。
