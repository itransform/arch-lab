<!-- ArchLab — 系统架构设计师备考工作台 -->
<!-- Copyright (c) 2026 lutao. All rights reserved. -->

# legacy 数据迁移指南（旧版 → ArchLab 新版）

把旧版（ruankao-buddy / 旧 arch-lab）SQLite 里的**你自己的数据**迁入新版：
导入题、已审核 AI 题（待审核保持待审核）、答题、收藏、存疑、SM-2 记忆卡、
模拟考、案例演练、论文与项目卡、学习计划、诊断、设置、LLM provider 的
名称/baseURL/模型。

不迁移：原作者种子题与变式题明细（只把答题聚合统计存为快照）、
**任何 API Key / 密码 / 令牌明文**（provider 迁完是未启用状态，需在新版
AI 设置里重新录入 Key 后启用）、Mock 演示数据、已解决的存疑。

迁移只读打开旧库、单事务写入新库，可重复运行：第二次运行应全部显示
「已存在」，新增为 0。先 `--dry-run` 看对账报告，确认无误再正式迁移。

> 本指南的流程已用合成旧库完整演练（14 张表 45 行，含重复、坏题、
> 种子题、嵌套密钥、空表等边界：dry-run 零写入、正式迁移对账吻合、
> 重跑零新增）。真实数据只在你本机，迁移必须在你本机执行。

## 给本地 agent 的完整提示词（整段复制）

把下面代码块整段复制给能访问你本机文件的 agent 执行：

```text
你是执行 agent，请在本机完成 ArchLab 旧版数据迁移到新版。严格按以下步骤执行，不要跳步，不要自行发挥。

[背景]
- 新版项目：ArchLab（clean-room 重写版），仓库 itransform/arch-lab，本地目录由用户告知；若不知道，先问用户，不要猜路径。
- 旧版数据在旧 SQLite 库里，迁移命令只读打开旧库、写入新库，可重复运行（幂等）。种子题/变式题明细不迁（只存聚合快照），API Key/密码/令牌明文一律不迁，LLM provider 迁完未启用，需用户在新版 AI 设置里重新录入 Key。
- 新版数据库默认路径 ~/.archlab/archlab.db（环境变量 ARCHLAB_DB_PATH 可覆盖）。迁移目标用户必须是新版里已存在的用户名；不知道用户名就先问用户，不要猜、不要新建用户冒充。

[禁止事项]
- 不删除、不移动、不改名旧库及旧版任何文件；不覆盖旧库备份。
- 不把任何密码、API Key、令牌打印到对话、日志或回报里；查库时不 SELECT 密钥列。
- dry-run 报告未确认前不做正式迁移；任何一步报错先停下回报，不要反复重试或改代码绕过。
- 不在新版服务运行中迁移：先确认新版服务已停止（或请用户停止），迁移完再启动验证。

[步骤 1：找旧库]
依次检查以下两个候选路径，哪个存在用哪个；两个都存在时停下问用户用哪个，不要合并：
A. ~/.ruankao-buddy/ruankao-buddy.db
B. ~/.arch-lab/arch-lab.db
Windows 下 ~ 指 %USERPROFILE%（如 C:\Users\<用户名>）。用 ls -lh（PowerShell: Get-Item）确认文件存在并记录大小与修改时间。两个都不存在就停下回报，请用户确认旧库位置，不要全盘乱搜后擅自选用。

[步骤 2：备份（旧库 + 新库）]
在旧库同目录或用户指定目录做带时间戳的副本，命令示例（bash/Git Bash/WSL）：
cp -a "<旧库路径>" "<旧库路径>.bak-$(date +%Y%m%d%H%M%S)"
cp -a ~/.archlab/archlab.db ~/.archlab/archlab.db.bak-$(date +%Y%m%d%H%M%S) # 新库存在时才执行
PowerShell 等价命令：Copy-Item "<旧库路径>" "<旧库路径>.bak-<时间戳>"。
备份后 ls 确认副本存在且大小与原文件一致，再继续。也可以在新版项目目录用 pnpm cli backup --out <备份路径> 备份新库。

[步骤 3：确认新版环境]
进入新版项目目录，确认依赖已安装（无 node_modules 先 pnpm install），确认目标用户存在：
pnpm cli users list
列表里没有目标用户名就停下问用户，不要自行创建。

[步骤 4：dry-run 演练]
pnpm migrate-legacy "<旧库路径>" --username <新版用户名> --dry-run
保存完整输出（演练对账报告：每类 迁移/已存在/跳过 + 聚合快照 + 提醒）。检查：数字是否大体符合预期（题目数、答题数与旧版使用量匹配）、有无异常警告。把报告发给用户确认；用户未确认前不要正式迁移。若用户已在本任务中明确授权可连续执行，则记录报告后继续。

[步骤 5：正式迁移]
pnpm migrate-legacy "<旧库路径>" --username <新版用户名>
保存完整输出（迁移对账报告），与 dry-run 报告逐类核对，数字应一致。

[步骤 6：幂等复跑验证]
再原样运行一次正式迁移命令。预期：每一类「迁移」为 0、变为「已存在」，聚合快照不变。若仍有新增，停下回报，不要继续操作。

[步骤 7：功能验证]
启动新版服务（pnpm start，默认 http://127.0.0.1:8080），请用户登录后抽查：题库里能看到迁移的导入题（待审核的在审核区）、答题/错题记录、记忆卡到期数、模拟考记录、论文与项目卡、学习计划；AI 设置里 provider 已存在但未启用、Key 为空属正常，需用户重新录入后启用。不要替用户输入或索要 Key。

[回报格式]
按以下格式回报，不要省略数字：
1. 旧库路径、大小、修改时间；备份文件路径（旧库/新库各一）。
2. dry-run 对账报告全文。
3. 正式迁移对账报告全文，并说明与 dry-run 是否一致。
4. 幂等复跑结果：是否全部「迁移 0」。
5. 功能验证结果：逐项写看到/没看到（题库、答题、记忆卡、模拟考、论文、计划、provider 状态）。
6. 异常与未决事项：报错原文、跳过量异常的类别、需要用户处理的事（如重新录入 Key）。
回报中不得出现任何密码、API Key、令牌明文。
```

## 手动执行速查

```bash
# 1. 备份旧库与新库
cp -a ~/.ruankao-buddy/ruankao-buddy.db ~/.ruankao-buddy/ruankao-buddy.db.bak-$(date +%Y%m%d%H%M%S)
cp -a ~/.archlab/archlab.db ~/.archlab/archlab.db.bak-$(date +%Y%m%d%H%M%S)

# 2. 演练（不写入，只出对账报告）
pnpm migrate-legacy ~/.ruankao-buddy/ruankao-buddy.db --username <新版用户名> --dry-run

# 3. 正式迁移（旧库若在另一路径，换成 ~/.arch-lab/arch-lab.db）
pnpm migrate-legacy ~/.ruankao-buddy/ruankao-buddy.db --username <新版用户名>

# 4. 再跑一次验证幂等：每类「迁移」应为 0
pnpm migrate-legacy ~/.ruankao-buddy/ruankao-buddy.db --username <新版用户名>
```

注意事项：

- 迁移前停掉新版服务，避免写库冲突；旧库全程只读，不会被修改，
迁移后也不要删旧库与备份，确认新版数据无误并用一段时间后再处理。
- 对账报告中「跳过」包含种子/变式题、坏题（选项不足、答案越界）、
已解决存疑、密钥类设置等，属预期行为；跳过量明显异常时先核对旧库。
- provider 迁移后未启用且无 Key，在新版 AI 设置中重新录入 Key 后启用。
- 迁移到错误用户时不要删库重来：先备份新库，再联系维护者按
`migration_records` 台账处理。
