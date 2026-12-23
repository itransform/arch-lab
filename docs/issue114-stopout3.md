# #114 今日优先批（停出 3 题 + 原 key 解析修订）

依据：#114 Codex 评论 7973647636（2026-12-23 批准隔离旧
variant-318-3、variant-102-3、variant-102-1 三题，三新 key pending、旧历史
保留、不放行，预计全新库 880=835+11+34；原 key 318-5/317-5/103-1/
504-2-v2 仅修解析，若改题干或选项语义则换 key；v34 登记清理并登记新
v35，单独迁移 PR 串行）。基线 main
abd9afb55be2dad9f1e425ea001ddbbc32bc29c6，content/questions.json 基线
blob a6d89e16fb913d852e72351b7c940f51afffc7e0。本批只做改题与停出，
不放行、不自验；新题待非作者独立盲审与 Codex 验收后另提放行 PR。

## 停出与新题逐题

| 旧 key（停出） | 问题 | 新 key（pending） | 答案 |
| --- | --- | --- | --- |
| variant-318-3 | 正确项把 Raft 说成 Paxos 简化实现 | variant-318-3-v2 | B |
| variant-102-3 | 问解除已形成死锁，统一锁顺序只能预防不能直接解除 | variant-102-3-v2 | B |
| variant-102-1 | P 两次得 -1 未限定教材负值模型 | variant-102-1-v2 | C |

- 318-3-v2 明示 Raft 为独立设计、强领导者日志复制、结果与
  Multi-Paxos 等价但结构不同、仍需过半；干扰项为逐行简化实现、
  Paxos 改名、取消过半。依据 Raft 论文摘要与第 5 节
  https://raft.github.io/raft.pdf 。
- 102-3-v2 题干限定「先处置当前死锁后，为预防同类死锁再次发生」，
  答案统一全局加锁顺序；解析明示它不能直接解除已形成死锁，解除须
  回滚或终止一方释放锁（恢复），预防与恢复不混用。依据
  https://www.cs.uic.edu/~jbell/CourseNotes/OperatingSystems/7_Deadlocks.html 。
- 102-1-v2 题干明示教材信号量模型（负值绝对值表等待进程数），
  1-2=-1；解析明示另有非负计数实现、POSIX sem_getvalue 可返回 0 或
  负等待数，-1 非所有实现必然。依据
  https://www.man7.org/linux/man-pages/man3/sem_getvalue.3p.html 。

答案分布 B/B/C，三道正确项均非唯一最长（专项测试断言）。

## 解析修订（原 key，题面/选项/答案不变）

- variant-318-5：删「领导者日志最全」，改当选领导者含所有已提交
  条目、日志新旧先比末条任期再比末条索引、跟随者冲突的未提交后缀
  可删除复制、已提交条目不删不覆盖。依据 Raft 论文第 5.3/5.4.1 节。
- variant-317-5：错误预算耗尽后冻结须事先约定政策（触发条件、冻结
  范围、恢复条件）并留安全/紧急修复例外；删「100% 可用成本无限」，
  改无绝对保证且边际成本急剧上升。依据
  https://sre.google/workbook/error-budget-policy/ 。
- variant-103-1：低时延非 UDP 必然属性，应用仍须拥塞控制（或
  QUIC 等）；逐项排除 TCP 队头阻塞、ICMP、ARP。
- variant-504-2-v2：UDP 与可靠性非绝对互斥，应用层可补确认重传与
  拥塞控制实现可靠（QUIC 基于 UDP 提供可靠流），低时延非必然。

解析修订随 seed upsert 更新非人工编辑行（manually_edited=0），人工
编辑行解析不被覆盖（专项测试断言）。

## 内容哈希（sha256 前 16，规范 JSON）

| key | 修订前 | 修订后 |
| --- | --- | --- |
| variant-318-3 → variant-318-3-v2 | 19363600a65db7c1 | 0aa7b0dbf24e9e18 |
| variant-102-3 → variant-102-3-v2 | 88b8d6d4e1f51cbd | 1333a591af570b90 |
| variant-102-1 → variant-102-1-v2 | e6b5b54830a90629 | cc1fb3858c60a2eb |
| variant-318-5 | 8d6b45fdc43b4633 | c5368a702a2e4415 |
| variant-317-5 | 054e7120d31ff6bb | 0e2d92015b422a37 |
| variant-103-1 | 5eb03a0ada03166f | fb621ef48cb6cd07 |
| variant-504-2-v2 | 451f3ca39248558c | 3a5e9930e6fac502 |

## 计数与迁移

- 内容包 354 = approved 343 + pending 11（旧 3 key 不在包，新 3 key
  pending，与既有 8 道合计 11 道 pending）。
- 全新库 880 = approved 835 + pending 11 + disputed 34（34 为原有
  真题争议，本批旧 key 全新库不存在，不混入）。
- 迁移登记：v34 已随 PR #130 合入 main，登记状态由 reserved 改
  merged；新登记 v35（owner=Muse、任务 #114、基线 main abd9afb、
  status=reserved），按 #126 规则单独迁移 PR 串行。
- 迁移 v35：非人工编辑的旧 3 key approved/pending 转 disputed，
  retired 一律置 1 退出组卷/专项/模考/错题回炉/单题与批量提交等
  入口；人工编辑行 review_status 不覆盖但 retired 仍停用。历史
  作答/收藏/记忆卡保留，不删除、不静默改判。
- 升级库构造口径（仅插本批旧 3 行）：883 = 835 + 11 + 37（原 34 +
  本批 3；人工编辑旧行状态不覆盖时 disputed 相应减少、retired 仍
  停用）。

## 未验证

新 3 题未独立盲审、未 Codex 验收、未放行；真实用户库升级未实跑
（合成升级库已测）；CI/harness 以推送后结果为准。
