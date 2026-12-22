# #114 停出批 5 题（旧 key 隔离 + 新 key pending）

依据：#114 Codex 评论 7947741993（批准先执行停出批，停出不等新题定稿；
4 条新题继续 pending；205-2 与原 4 题并入隔离，共 5 个旧 key 待停出，
不删除历史、不改历史正确性，区分原有 34 争议）。本批只做改题与停出，
不放行、不自验；新题待非作者独立盲审与 Codex 验收后另提放行 PR。

## 抽核统计复算（纠正 106 → 104）

固定基线 content/questions.json blob df827ca9776cf32bb7dc099df135fa7d0f3837e4。
B2 首批与第二批重复含 variant-205-1/205-2，逐 key 去重后不同可练 key
104 = Codex 26 + B1/B2 首批 40 + 第二批 40 − 重复 2。205-1 两轮均需修订
只计一次；205-2 首轮需修订、第二轮争议，按最新结论争议只计一次。
四类互斥：初审合格 6（B1 首批 4 + B2 首批 2，仅初审、非新标准通过）、
需修订 95、争议 3（variant-306-1/310-1/205-2）、抽核内未核验 0；
6+95+3=104。已核验通过新标准 0，尚未抽核 846−104=742（停出前口径）。
104 是抽核量不是通过量，外部逐题证据账本待补，不能最终放行。

## 停出与新题逐题

| 旧 key（停出） | 问题 | 新 key（pending） | 答案 |
| --- | --- | --- | --- |
| variant-304-1 | 题干括号泄刺激源答案 | variant-304-1-v2 | A |
| variant-306-1 | B/D 均可辩护、双向绑定写成必要条件 | variant-306-1-v2 | C |
| variant-310-1 | 令牌桶与固定窗口均可辩护突发 | variant-310-1-v2 | D |
| variant-307-1 | 「保证不丢」绝对化 | variant-307-1-v2 | B |
| variant-205-2 | 缺分布式/查询/一致性判别条件 | variant-205-2-v2 | D |

- 304-1-v2 按 Codex 修稿：交易网关、促销峰值每秒 500 次、2 秒内返回，
  刺激/制品/环境/响应/响应度量已给，唯缺触发请求主体（刺激源）。
  依据 SEI 质量属性场景六要素（#114 首批已引）。
- 306-1-v2 方向不变：ViewModel 暴露状态与命令并绑定同步，绑定可单向
  可双向；逐项排除 View/Model/Controller 职责。
  依据 https://learn.microsoft.com/en-us/dotnet/architecture/maui/mvvm 与
  https://learn.microsoft.com/en-us/dotnet/maui/fundamentals/data-binding/binding-mode
- 310-1-v2 题干限定「按固定速率累积额度、最大桶容量内受控突发」，
  唯一令牌桶；固定窗口边界放大、滑动窗口不累积、漏桶恒定整形逐项排除。
  依据 https://redis.io/tutorials/howtos/ratelimiting/
- 307-1-v2 按 Codex 修稿：持久队列/消息、发布确认、处理成功后确认、
  失败有界重试/死信监控及补偿、业务唯一键原子幂等；明示重投仍可能、
  死信不保证最终交付、不承诺绝对不丢或恰好一次。
  依据 https://www.rabbitmq.com/docs/reliability 与
  https://www.rabbitmq.com/docs/dlx
- 205-2-v2 为 C 新稿（未经 Codex 修稿）：题干补分布式海量追加写、按设备
  与时间前缀范围扫描、最终一致可接受、单机关系库分区无法承载，唯一列族；
  解析明示关系库时间分区在单机可承载时亦可做范围扫描，故原题不唯一。
  依据 https://www.postgresql.org/docs/15/ddl-partitioning.html 与
  https://hbase.apache.org/docs/single-page/

答案分布 A1/B1/C1/D2。304-1-v2 四项为六要素术语本身，正确项长度差为
术语长度；其余四道正确项非唯一最长（专项测试断言）。

## 计数与迁移

- 内容包 354 = approved 349 + pending 5（旧 5 key 不在包，新 5 key pending）。
- 全新库 880 = approved 841 + pending 5 + disputed 34（34 为原有真题争议，
  本批旧 key 全新库不存在，不混入）。
- 迁移 v32：非人工编辑的旧 5 key approved/pending 转 disputed，
  retired 一律置 1 退出组卷/专项/模考/错题回炉/提交等入口；
  人工编辑行 review_status 不覆盖但 retired 仍停用（与 v17 以来语义一致）。
  历史作答/收藏/记忆卡保留，不删除、不静默改判。
- 升级库构造口径（仅插本批旧 5 行）：885 = 841 + 5 + 39（原 34 + 本批 5）。

## 未验证

新 5 题未独立盲审、未 Codex 验收、未放行；真实用户库升级未实跑
（合成升级库已测）；CI 以推送后结果为准。
