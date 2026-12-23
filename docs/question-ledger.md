# 题库跟踪台账（PR #73 二次修正版为底，2026-12-21 批1放行18道+批2放行23道+批2需修订7道改写换key+批3候选2道放行+批4候选13道放行+批3需修订10道改写换key+批4需修订11道改写换key+映射一期1道归kp-301+复验放行26道+保持2道修订换-v3 key+剩余2道放行+映射二期P1四细目10道归类同步）

## 基线与计数验算
- 全库基线(全新库):total 880 = approved 846 + pending 0 + disputed 34(846+0+34=880,验算一致);内容包变式 354 = approved 354 + pending 0。批1共18道、批2候选23道、批3候选2道与批4候选13道由 pending 转 approved(见下节);批2需修订7道按#86 verified方案改写换-v2 key、批3需修订10道改写换-v2 key、批4需修订11道改写换key,旧key均不在内容包;28道修订题经复验(#94 Codex verified定版)放行26道approved、保持2道按#79安排修订换-v3 key(variant-hotspot-hallucination-2-v3、variant-602-6-v3,依据docs/pending2-revision.md),经#98 Codex verified后单提放行PR、迁移v30仅放行未人工编辑且未停用的pending。升级库另有旧7+旧10+旧11+旧2道行保留历史:v23/v26/v27/v29将其非人工approved/pending转disputed并一律retired=1,故累计升级库total 910 = approved 846 + pending 0 + disputed 64(846+0+64=910;构造口径仅插旧2行时882=846+0+36),与全新库口径不同、不得混报。
- #114 停出批更新(见 docs/issue114-stopout5.md):variant-304-1/306-1/310-1/307-1/205-2 五个旧 key 停出(迁移 v32 转 disputed+retired、历史保留),新 key -v2 五道 pending 待独立盲审与 Codex 验收、不放行。更新后全新库 total 880 = approved 841 + pending 5 + disputed 34(34 为原有真题争议,本批旧 key 全新库不存在);内容包变式 354 = approved 349 + pending 5。升级库构造口径仅插本批旧 5 行时 885 = 841 + 5 + 39。上行 846/0 为停出前基线,不得与更新后口径混报。
- #114 下一批更新(见 docs/issue114-next-batch.md):variant-205-4/207-6/101-3 三个旧 key 停出(迁移 v34 转 disputed+retired、历史保留),新 key -v2 三道 pending,与 #125 五道合计 8 道 pending 待独立盲审与 Codex 验收、不放行;306/310 解析小修、307 选项小修、205-2 实质修订仍 pending,206-5/205-5/datalake-3-v2/101-1/2/4/5 原 key 仅改解析。更新后全新库 total 880 = approved 838 + pending 8 + disputed 34;内容包变式 354 = approved 346 + pending 8。升级库构造口径仅插本批旧 3 行时 883 = 838 + 8 + 37。上行 841/5 为本批前基线,不得与更新后口径混报。
- #114 今日优先批更新(见 docs/issue114-stopout3.md):variant-318-3/102-3/102-1 三个旧 key 停出(迁移 v35 转 disputed+retired、历史保留,v34 登记改 merged),新 key -v2 三道 pending,与既有 8 道合计 11 道 pending 待独立盲审与 Codex 验收、不放行;318-5/317-5/103-1/504-2-v2 原 key 仅改解析。更新后全新库 total 880 = approved 835 + pending 11 + disputed 34;内容包变式 354 = approved 343 + pending 11。升级库构造口径仅插本批旧 3 行时 883 = 835 + 11 + 37。上行 838/8 为本批前基线,不得与更新后口径混报。
- #140 首批确证隔离更新(见 docs/issue140-confirmed11.md):2025秋35/43、2025春16/30/42/58/60/75/72、2024春5/64 共 11 道争议真题改标 disputed+retired(迁移 v36、历史保留、原标答不改,v35 登记改 merged 并登记 v36;2025秋66 待证不并入)。更新后全新库 total 880 = 可练 824 + pending 11 + disputed 45;真题包 526 = approved 481 + disputed 45,变式包 354 = approved 343 + pending 11 不变。升级库 11 项转 disputed+retired 后可练同为 824(人工编辑行状态不覆盖时 disputed 相应减少),退役与存疑不重复计数。上行 835/34 为本批前基线,不得与更新后口径混报。
- 未归类 17 = approved 5 + disputed 12;其中 12 道 disputed 与隔离组 34 中同 ID 条目重合(见未归类组逐条标注),故待审/未归类/隔离三组条目合计 51 条、去重后 39 道(0+17+34-12=39),另已放行 84 道(批1共18+批2共23+批3候选2+批4候选13+复验放行26+剩余2道放行)、映射一期已归类 1 道(past-2021-autumn-71 归 kp-301)与映射二期 P1 已归类 10 道单列,跟踪合计仍 134 道(39+84+1+10=134)。考点/精讲 61->65(新建 kp-412/607/507/413 四细目各 1 篇精讲,frequencyLabel/examFrequency 为占位、非考频统计,diagramRef 待补图)。
- 批2候选23道、批3候选2道、批4候选13道与复验放行26道只改 reviewStatus(pending->approved,复验放行迁移v28带人工保护守卫);批2需修订7道改写按#86方案实质改题换-v2 key、批3需修订10道改写换key、批4需修订11道改写换key,旧key retired保留历史;保持pending的2道已改题换-v3 key,经#98复验后由迁移v30放行(仅未人工编辑、未停用、当前pending)。映射二期 P1 按 Codex 定版新建 kp-412/607/507/413 四细目+4 篇精讲,10 道 approved 仅 kpSlug null->新 slug(状态不变,seed 同步不新增迁移,manually_edited=1 行不覆盖),未归类 approved 15->5;余 5 道(past-2021-autumn-75、past-2024-autumn-58、past-2025-autumn-65、past-2025-spring-39、past-2025-spring-68)另验不挂、保持可练只待分类;past-2024-autumn-36 迁入 kp-413 建议未定版,本批不动、仍挂 kp-106。past-2021-autumn-71 按 #79 评论 7907811663 定版方向归 kp-301(仅 kpSlug 变更,状态不变,seed 同步不新增迁移),隔离 34 保持 disputed(升级库另加旧7+旧10+旧11+旧2道retired行)。
- 测试证据见本批 PR 正文(本地全量/类型检查/构建与 CI 口径分开标注),台账不复述数字以免过期;新 HEAD 的 CI 以推送后结果为准(见文末未验证项)。
- 连退两次根因与本版方法:上一版隔离理由只根据本台账截短的 stem 摘录推断,未逐条读完整题包(content/past-exam.json)的 stem/options/answer/explanation/sourceNote,故把题包已有表格误写成缺表、把已记录的判分冲突误写成待复算。本版逐条以 contentKey 回查完整题包,隔离理由按 sourceNote 已记录类别归类,并分清三件事:台账摘录截短(仅本文件展示问题)、题包现有材料(题干/选项/答案/解析/sourceNote 实际有什么)、原卷核实情况(本轮未核官方原卷)。sourceNote 中的审计备注是存疑记录、不是标准答案(个别审计备注本身亦有误,见 past-2025-spring-11),恢复前须核原卷或教材原文。
- 隔离 34 按 sourceNote 类别验算:12+2+2+14+4=34。其中 #58 缺必要材料 12 道(past-2020-autumn-1、past-2021-autumn-1/6/8/52、past-2022-autumn-2、past-2024-spring-69/70/71/72/74/75);另 2 道题干引用图示缺失(past-2022-autumn-1、past-2025-autumn-6);#57 判分与题面复算冲突 2 道(past-2021-autumn-7/70);审计存疑 14 道;补写解析时发现口径冲突 4 道(past-2024-spring-24/26/38/62)。逐题类别与依据见隔离组各条。

## 剩余2道已放行(修订换-v3 key,pending->approved)
构成:28道修订题复验后放行26道,以下2道按#79 Codex安排修订换key、经#98 Codex verified后单提放行PR,迁移v30仅放行未人工编辑且未停用的pending,内容与key未改。
- variant-hotspot-hallucination-2-v3 kp=kp-321 status=approved stem=某医院拟用大模型根据病历自动生成出院摘要初稿，医生担心模型虚构用药剂量。院方要求剂量等关键字段在每例摘要生效前必须逐例核对，不得以抽检代替。最能满足该要求的治理设计是（）。 后续:旧-v2第二可辩护项已修订(题干逐例约束+B明示抽检全量生效,答案轮换C),#98复验通过后v30放行,依据docs/pending2-revision.md
- variant-602-6-v3 kp=kp-602 status=approved stem=MP3 压缩主要利用的是（）。 后续:旧-v2正确项独长8对4/4/4已修订(四项等长6字,答案轮换B),#98复验通过后v30放行,依据docs/pending2-revision.md

## 批1首批13道已放行(pending->approved,2026-12-21)
依据 docs/batch1-review.md 逐题结论与 Codex 定版,内容与 key 未改;升级库由迁移 v20 仅放行非人工编辑且仍 pending 的同 key 记录,人工 rejected/编辑/存疑不覆盖。
- variant-502-1-v2 kp=kp-502 status=approved stem=所有作业同时到达、不可抢占且运行时间已知时，平均等待时间最短的调度算法是？ 依据:交换论证证短作业优先平均等待最优,三干扰项均为真实调度算法,正确项非最长
- variant-502-2-v2 kp=kp-502 status=approved stem=死锁四个必要条件不包括？ 依据:死锁四条件默写,C 为不可剥夺的反义项,其余三项为条件原文
- variant-502-3-v2 kp=kp-502 status=approved stem=银行家算法属于哪类死锁处理策略？ 依据:银行家算法分配前安全性检查属避免,四策略括注等长 14 字
- variant-502-4-v2 kp=kp-502 status=approved stem=资源分配图出现环时，下列说法正确的是？ 依据:单实例环即死锁、多实例看可用量,A 漏限定为真陷阱,正确项非最长
- variant-502-6-v2 kp=kp-502 status=approved stem=时间片轮转中时间片过小的主要问题是？ 依据:时间片过小使上下文切换开销占比放大,三误记分属饥饿/响应/吞吐
- variant-504-1-v2 kp=kp-504 status=approved stem=TCP 流量控制与拥塞控制的区别是？ 依据:流量控制护接收方、拥塞控制护网络,B/D 对调陷阱,正确项并列最长
- variant-504-2-v2 kp=kp-504 status=approved stem=在可容忍少量丢包、强调低时延且应用层可自行处理可靠性的场景下，适合用 UDP 的是？ 依据:容忍丢包+低时延+应用层自理可靠性对应 UDP 实时音视频,其余须可靠交付
- variant-504-3-v2 kp=kp-504 status=approved stem=HTTPS 默认端口与 HTTP 默认端口分别是？ 依据:HTTPS 443/HTTP 80 顺序与 8080 备用端口之辨,正确项非最长
- variant-504-4-v2 kp=kp-504 status=approved stem=DNS 中把一个域名指向另一个域名作为别名的记录类型是？ 依据:CNAME 别名对 A/AAAA 地址与 MX 邮件交换;唯一最长源于记录名本身(CNAME 5 字),非人为加长,长度提示不实质泄答
- variant-504-5-v2 kp=kp-504 status=approved stem=TCP 实际发送窗口由什么决定？ 依据:发送窗口取接收窗口与拥塞窗口较小者,三误记为漏一侧与取和
- variant-606-2 kp=kp-606 status=approved stem=TOGAF 四类架构不包括？ 依据:TOGAF 业务/数据/应用/技术四类,代码架构为贴邻自造类,四项等长
- variant-606-4 kp=kp-606 status=approved stem=ADM 第一阶段（初步后）是？ 依据:ADM 初步后阶段 A 架构愿景,三干扰项为真阶段考顺序,四项等长
- variant-606-5 kp=kp-606 status=approved stem=技术架构描述的是？ 依据:技术架构管基础设施与平台,其余三项为业务/数据/应用层错层对照;正确项 7 字唯一最长源于复合定义、干扰项成体系非凑数,长度提示不实质泄答,登记观察

## 批1剩余5道已放行(pending->approved,2026-12-21)
依据逐题独立复核(遮答案推导/唯一性/长度/解析一致)与 Codex 定版,内容与 key 未改;升级库由迁移 v21 仅放行非人工编辑、仍 pending 且未停用的同 key 记录,人工 rejected/编辑/存疑/停用不覆盖。
- variant-502-5-v3 kp=kp-502 status=approved stem=系统必须保留优先级调度，且高优先级进程仍应优先获得 CPU。为避免低优先级进程无限期等待，应采用哪种机制？ 依据:题干保留优先级约束排除先来先服务双解,老化机制唯一同时满足防饥饿与保留优先级,正确项非唯一最长
- variant-504-6-v3 kp=kp-504 status=approved stem=下列关于 HTTP 协议无状态特性的描述，正确的是？ 依据:无状态指请求自带上下文,服务器存储/连接复用/应用层会话三类误读可区分,正确项并列最长非唯一最长
- variant-606-1-v3 kp=kp-606 status=approved stem=下列哪一项是 TOGAF 组织企业架构开发的核心方法？ 依据:四项均为 TOGAF 官方术语,ADM 组织开发过程与其余三组件职责可区分,正确项非唯一最长
- variant-606-3-v3 kp=kp-606 status=approved stem=ADM 各阶段均可回流、贯穿始终的中心活动是？ 依据:需求管理居 ADM 中心覆盖识别/记录/跟踪/变更,三干扰项为环上单阶段,四项等长
- variant-606-6-v2 kp=kp-606 status=approved stem=企业连续体在 TOGAF 中的主要作用是？ 依据:连续体分类沉淀可复用资产,与治理合规/变更影响/迁移规划职责可区分,四项等长;与 606-1 同卷提示风险登记供组卷统筹

## 映射一期已归类1(2026-12-21)
依据 #79 评论 7907811663(Codex 定版方向:2021秋71 按 C/S 归 kp-301 可用,另 15 题先保留缺细目清单,不强挂、不立即扩建 9 项);仅改 content/past-exam.json 该题 kpSlug null->kp-301,题干/选项/答案/解析/sourceNote 与审核状态不变,不新增迁移(seed 按 content_key upsert 同步 kp_id,manually_edited=1 行不覆盖)。
- past-2021-autumn-71 kp=kp-301 status=approved stem=（英语阅读理解）The prevailing distributed computing model of the cu 说明:按 C/S(客户机/服务器)分布式计算模型归 kp-301,移出未归类组;kp-301 真题 approved 145->146,未归类 28->27(approved 16->15)


## 映射二期P1已归类10(2026-12-22,Codex 定版新建四细目)
依据 Codex 定版:新建 kp-412 软件设计活动、kp-607 中间件、kp-507 系统分析与设计、kp-413 模块独立性·耦合与内聚,各配 1 篇精讲(逐卡绑定下题原理);仅改 content/past-exam.json 10 题 kpSlug null->新 slug,题干/选项/答案/解析/sourceNote 与审核状态不变,不新增迁移(seed 建点/建精讲并按 content_key upsert 同步 kp_id,manually_edited=1 行不覆盖,记忆卡 kp 跟随、掌握度重算)。frequencyLabel/examFrequency 为占位、非考频统计;diagramRef=null 登记待补图。余 5 道 approved 未归类另验不挂;past-2024-autumn-36 迁入建议未定版不动(仍 kp-106)。
- past-2020-autumn-31 kp=kp-412 status=approved stem=软件设计包括四个既独立又相互联系的活动：（ ）、软件结构设计、人机界面设计和过程设计。 说明:四活动连题第1空数据设计,与-32整组归软件设计活动;移出未归类组
- past-2020-autumn-32 kp=kp-412 status=approved stem=软件设计包括四个既独立又相互联系的活动：数据设计、软件结构设计、人机界面设计和（ ）。 说明:四活动连题第2空过程设计,非开发过程模型,与-31整组同归;移出未归类组
- past-2020-autumn-36 kp=kp-607 status=approved stem=中间件的基本功能包括：为客户端和服务器之间提供（ ）。 说明:中间件功能三连第1空连接和通信,整组归中间件本体;移出未归类组
- past-2020-autumn-37 kp=kp-607 status=approved stem=中间件的基本功能包括：提供（ ）保证交易的一致性。 说明:三连第2空交易管理机制保一致性,非 Saga/TCC 方案;移出未归类组
- past-2020-autumn-38 kp=kp-607 status=approved stem=中间件的基本功能包括：提供应用的（ ）。 说明:三连第3空负载均衡和高可用性,按中间件功能本体不拆挂 kp-316;移出未归类组
- past-2020-autumn-74 kp=kp-507 status=approved stem=To complete systems design, the analyst may involve a number 说明:系统设计参与者 system users,与-75同篇整组按内容归系统分析与设计;移出未归类组
- past-2020-autumn-75 kp=kp-507 status=approved stem=The key inputs to systems design are the facts, recommendati 说明:系统设计关键输入 approved system proposal,非设计产出 system architecture;移出未归类组
- past-2021-autumn-31 kp=kp-413 status=approved stem=软件设计过程中，可以用耦合和内聚两个定性标准来衡量模块的独立程度。耦合衡量不同模块彼此间互相依赖的紧密程度，应采用以下设 说明:耦合分级与低耦合原则(数据耦合尽量用、内容耦合完全不用);移出未归类组
- past-2021-autumn-32 kp=kp-413 status=approved stem=内聚衡量一个模块内部各个元素彼此结合的紧密程度，以下属于高内聚的是（）。 说明:高内聚类型,功能内聚最高,与-31同组;移出未归类组
- past-2025-spring-5 kp=kp-413 status=approved stem=下列选项中,内聚类型排序从高到低的是 () 说明:内聚排序功能>顺序>通信>过程>时间>逻辑>偶然,与2021秋31/32同口径;移出未归类组

## 未归类17(5 approved 只待分类 + 12 disputed 与隔离组重合)
- past-2021-autumn-6 kp=无 status=disputed stem=针对第5题中的冲突，解决方法是（）。 说明:与隔离组重合:同 ID 条目见隔离组「past-2021-autumn-6」,隔离原因与恢复条件以隔离组该条为准;本条仅登记其同时未归类,恢复并归类前保持 disputed,不单独放行
- past-2021-autumn-7 kp=无 status=disputed stem=设有关系R与关系S如下图所示，R与S进行自然连接运算后的属性列数和元组个数分别为（）。  关系R: | A  | B   说明:与隔离组重合:同 ID 条目见隔离组「past-2021-autumn-7」,隔离原因与恢复条件以隔离组该条为准;本条仅登记其同时未归类,恢复并归类前保持 disputed,不单独放行
- past-2021-autumn-8 kp=无 status=disputed stem=（承接第7题）关系代数表达式π1,4(σ2=5(R×S))与（）等价。 说明:与隔离组重合:同 ID 条目见隔离组「past-2021-autumn-8」,隔离原因与恢复条件以隔离组该条为准;本条仅登记其同时未归类,恢复并归类前保持 disputed,不单独放行
- past-2021-autumn-69 kp=无 status=disputed stem=非负变量x和y，在x≤4，y≤3和x+2y≤8的约束条件下，目标函数2x+3y的最大值为（）。 说明:与隔离组重合:同 ID 条目见隔离组「past-2021-autumn-69」,隔离原因与恢复条件以隔离组该条为准;本条仅登记其同时未归类,恢复并归类前保持 disputed,不单独放行
- past-2021-autumn-75 kp=无 status=approved stem=A(n) (75) hosts Internet or intranet web sites, it communica 说明:候选方向:英语词汇填空/Web服务器主机(hosts Internet or intranet web sites);待归类原因:英语填空无对应考点细目;已approved可练,只待分类
- past-2022-autumn-43 kp=无 status=disputed stem=在对遗留系统进行评估时，对于技术含量较高、业务价值较低且仅能完成某个部门的业务管理的遗留系统，一般采用的遗留系统演化策略 说明:与隔离组重合:同 ID 条目见隔离组「past-2022-autumn-43」,隔离原因与恢复条件以隔离组该条为准;本条仅登记其同时未归类,恢复并归类前保持 disputed,不单独放行
- past-2024-autumn-54 kp=无 status=disputed stem=信道容量是信道的最大传输速率，可以通过（ ）提升信道容量。 说明:与隔离组重合:同 ID 条目见隔离组「past-2024-autumn-54」,隔离原因与恢复条件以隔离组该条为准;本条仅登记其同时未归类,恢复并归类前保持 disputed,不单独放行
- past-2024-autumn-58 kp=无 status=approved stem=基于内容的推荐是信息过滤技术的延续与发展，不属于该方式优点的是（ ）。 说明:候选方向:信息过滤/基于内容推荐的优缺点;待归类原因:推荐系统主题无对应考点细目,须定归入信息系统/数据类或新建细目;已approved可练,只待分类
- past-2024-spring-24 kp=无 status=disputed stem=软件复用的基本过程可划分为三个阶段，其中()阶段主要是构建合适的、可复用的资产。 说明:与隔离组重合:同 ID 条目见隔离组「past-2024-spring-24」,隔离原因与恢复条件以隔离组该条为准;本条仅登记其同时未归类,恢复并归类前保持 disputed,不单独放行
- past-2024-spring-62 kp=无 status=disputed stem=基于任务的访问控制(TBAC)模型由()组成。 说明:与隔离组重合:同 ID 条目见隔离组「past-2024-spring-62」,隔离原因与恢复条件以隔离组该条为准;本条仅登记其同时未归类,恢复并归类前保持 disputed,不单独放行
- past-2024-spring-70 kp=无 status=disputed stem=（70）处应填入（  ）。 说明:与隔离组重合:同 ID 条目见隔离组「past-2024-spring-70」,隔离原因与恢复条件以隔离组该条为准;本条仅登记其同时未归类,恢复并归类前保持 disputed,不单独放行
- past-2024-spring-71 kp=无 status=disputed stem=（71）处应填入（  ）。 说明:与隔离组重合:同 ID 条目见隔离组「past-2024-spring-71」,隔离原因与恢复条件以隔离组该条为准;本条仅登记其同时未归类,恢复并归类前保持 disputed,不单独放行
- past-2025-autumn-6 kp=无 status=disputed stem=对于遗留系统的评价框架如下图所示，那么处于"高水平、低价值"区的遗留系统适合于采用的演化策略为（）。 说明:与隔离组重合:同 ID 条目见隔离组「past-2025-autumn-6」,隔离原因与恢复条件以隔离组该条为准;本条仅登记其同时未归类,恢复并归类前保持 disputed,不单独放行
- past-2025-autumn-65 kp=无 status=approved stem=下列关于用户界面设计的叙述中，错误的是（）。 说明:候选方向:人机界面/用户界面设计原则;待归类原因:界面设计无对应考点细目(与2020年-31人机界面设计同主题,可一并定方向);已approved可练,只待分类
- past-2025-spring-11 kp=无 status=disputed stem=现有三个不等式约束,分别是 (1) x-1>=0 (2) x-y<=0 (3) x+y-4>=0,在同时满足这三个不等式 说明:与隔离组重合:同 ID 条目见隔离组「past-2025-spring-11」,隔离原因与恢复条件以隔离组该条为准;本条仅登记其同时未归类,恢复并归类前保持 disputed,不单独放行
- past-2025-spring-39 kp=无 status=approved stem=在面向对象开发中,() 是指一个对象在将另一个对象的能力与特点进行完全的继承之后,又继承了其他对象所包含的相应内容,结果 说明:候选方向:面向对象/包含继承(题包完整题干与选项 A「包含继承」、解析按继承内容四分类同此口径);待归类原因:面向对象继承细目归属待Codex定;已approved可练,只待分类,不改审核状态
- past-2025-spring-68 kp=无 status=approved stem=在机器学习领域中,将本身没有类别的样本聚集成不同的组,并且对每个这样的组进行描述的过程是 () 说明:候选方向:机器学习/聚类(无类别样本分组并描述);待归类原因:机器学习主题无对应考点细目,须定归入数据/AI类或新建细目;已approved可练,只待分类

## 隔离34(全部 disputed,逐题隔离原因与可核查恢复条件)
类别验算:#58 缺必要材料12 + 题干引用图示缺失2 + #57 判分冲突2 + 审计存疑14 + 补写解析口径冲突4 = 34。每条先标类别,依据为完整题包 stem/options/answer/explanation/sourceNote;台账 stem 摘录截短不等于题包缺材料,题包已有表格的条目已按判分冲突/审计存疑表述。
- past-2020-autumn-1 kp=kp-106 status=disputed stem=前趋图(Precedence Graph)是一个有向无环图，记为：→= {(Pi, Pj)|Pi must comple 隔离类别:#58 缺必要材料。题包完整 stem 明示「进程的前趋图如图所示」(P1–P7),但题包无图、imageRef 为空,选项为四组前趋关系集合,无图无法核对哪组与原图边集一致;台账摘录截短只是展示问题,真正缺的是题包内的前趋图。恢复条件:对照原卷把前趋图补入题包(或以可核查的边集形式记录),逐边核对选项与判分 B,Codex 核验后恢复
- past-2021-autumn-1 kp=kp-106 status=disputed stem=前趋图(Precedence Graph)是一个有向无环图，记为：→={(Pi,Pj)|Pi must complete 隔离类别:#58 缺必要材料。题包完整 stem 明示「进程的前驱图如下图所示」(P1–P8),题包无图、imageRef 为空,解析按图逐边叙述但图不在题包内,无法独立核对判分 C。恢复条件:对照原卷补入前趋图,逐边复核选项边集与解析叙述,Codex 核验后恢复
- past-2021-autumn-4 kp=kp-401 status=disputed stem=假设系统中有一类互斥资源R，可用资源数为25。T0时刻资源及进程状态如下表所示。若进程P1和P3分别申请1个和2个资源R 隔离类别:审计存疑(非缺表)。题包完整 stem 已含 T0 资源表(P1 最大16/已分配6、P2 15/4、P3 13/7、P4 18/6,可用资源25),剩余资源=25-23=2,各进程尚需 P1=10、P2=11、P3=6、P4=12,均大于剩余2,按银行家算法先给 P1(申请1)或 P3(申请2)都找不到安全序列,与库内答案 B「只能先给P3分配」矛盾,sourceNote 已记录此冲突、解析亦自认勉强。恢复条件:核原卷表格数字与选项转录是否与题包一致;若题包无误,则另开内容修订改判分/解析并经 Codex 审核,本台账不改答案,核实前保持 disputed
- past-2021-autumn-6 kp=无 status=disputed stem=针对第5题中的冲突，解决方法是（）。 隔离类别:#58 缺必要材料。题包 stem 仅「针对第5题中的冲突,解决方法是()」,第5题的实体/冲突场景不在题包内,解析自行假设培训师为具培训资质的员工,无前题材料可核对判分 C。恢复条件:对照原卷把第5题完整题干与冲突描述补入题包,确认选项与冲突解法对应,Codex 核验后恢复
- past-2021-autumn-7 kp=无 status=disputed stem=设有关系R与关系S如下图所示，R与S进行自然连接运算后的属性列数和元组个数分别为（）。  关系R: | A  | B   隔离类别:#57 判分与题面复算冲突(非缺表)。题包完整 stem 已含关系 R(A,B,C: a1b1c1/a2b2c2/a3b3c3)与 S(B,C,D: b1c1d1/b2c3d2/b3c3d3)两表;自然连接须 B、C 同时相等,仅 b1/c1 与 b3/c3 两组匹配,结果 4 列 2 行(选项 D),库内答案 C 为 4 列 3 行,解析逐组核对后仍误称 3 个元组。恢复条件:核原卷 R/S 表是否与题包转录一致;若一致,另开内容修订改判分/解析并经 Codex 审核;若原卷表不同,先修正题包转录再复算。核实前保持 disputed,本台账不改答案
- past-2021-autumn-8 kp=无 status=disputed stem=（承接第7题）关系代数表达式π1,4(σ2=5(R×S))与（）等价。 隔离类别:#58 缺必要材料。题包 stem 为「(承接第7题)关系代数表达式 π1,4(σ2=5(R×S)) 与()等价」,依赖第7题 R/S 的列序与结构,本题题包内未附该表;且解析对 σ2=5 的列对应推导与所选 C 的对应关系自相含糊,须一并复核。恢复条件:随第7题核原卷补全 R/S 表与列序,逐步推导该表达式与各选项的等价性,Codex 核验后与第7题同步恢复
- past-2021-autumn-34 kp=kp-106 status=disputed stem=使用McCabe方法可以计算程序流程图的环形复杂度，下图的环形复杂度为（）。  （程序流程图：含4个判断节点） 隔离类别:审计存疑。题包 stem 只有文字注「(程序流程图:含4个判断节点)」、无原图;按判断节点数 V(G)=P+1=5(选项 C),解析却按 3 个判断节点算得 4,与库内答案 B 一致但与题干注冲突,sourceNote 已记录此自相矛盾。恢复条件:核原卷流程图的判断节点数(及边/节点数两法互校);若注为转录错误先修正题包,若图确含4个判断节点则另开内容修订改判分/解析,Codex 核验后恢复
- past-2021-autumn-52 kp=kp-301 status=disputed stem=该架构风格的主要特点是（）。 隔离类别:#58 缺必要材料。题包 stem 仅「该架构风格的主要特点是()」,所指风格的前文描述/图不在题包内,解析径称基于规则系统,无材料可核对判分 A。恢复条件:对照原卷补入前文风格描述或图,确认风格名称与特点选项对应,Codex 核验后恢复
- past-2021-autumn-69 kp=无 status=disputed stem=非负变量x和y，在x≤4，y≤3和x+2y≤8的约束条件下，目标函数2x+3y的最大值为（）。 隔离类别:审计存疑。题包题干完整(非缺图缺表):约束 x≤4、y≤3、x+2y≤8 下 2x+3y 在顶点 (4,2) 处为14(选项 B),库内答案 A 为13,解析复算得14后仍称「按标准答案选A」,sourceNote 已记录。恢复条件:核原卷约束与选项转录;若题包无误,另开内容修订改判分/解析并经 Codex 审核,核实前保持 disputed
- past-2021-autumn-70 kp=kp-404 status=disputed stem=某项目包括A~G七个作业，各作业之间的衔接关系和所需时间如下表所示。其中，作业C所需的时间，乐观估计为5天，最可能为14 隔离类别:#57 判分与题面复算冲突(非缺表)。题包完整 stem 已含 A~G 作业衔接/时间表,C 期望时间=(5+4×14+17)/6=13 天,路径 A-C-E-G=3+13+4+4=24 天为关键路径,C 在关键路径上总时差为0,延长2天总工期变26天;库内答案 D「比期望时间最多可拖延2天」与按24天计划如期完成的要求冲突,解析亦自相矛盾,sourceNote 已记录。恢复条件:核原卷作业表、计划总工期口径与选项转录;若题包无误,另开内容修订改判分/解析并经 Codex 审核,核实前保持 disputed
- past-2022-autumn-1 kp=kp-315 status=disputed stem=云计算服务体系结构如下图所示，图中①、②、③分别与 SaaS PaaS IaaS 相对应，图中①、②、③应为( ) 隔离类别:题干引用图示缺失(另2道之一,sourceNote 未标 #58)。题包 stem 明示「云计算服务体系结构如下图所示,图中①②③分别与 SaaS/PaaS/IaaS 相对应」,题包无图、imageRef 为空,解析按自上而下应用/平台/基础设施层叙述,但图中①②③的实际位置无从核对判分 B。恢复条件:对照原卷补入体系结构图,按图中位置核对①②③对应,Codex 核验后恢复
- past-2022-autumn-2 kp=kp-106 status=disputed stem=前趋图(Precedence Graph)是一个有向无环图，记为:→={(Pi，Pj)|Pi must complete 隔离类别:#58 缺必要材料。题包完整 stem 明示「进程的前趋图如下图所示」(P1–P8),题包无图、imageRef 为空,四组选项边集相近,无图无法核对判分 B。恢复条件:对照原卷补入前趋图,逐边核对选项边集,Codex 核验后恢复
- past-2022-autumn-19 kp=kp-301 status=disputed stem=数据管理能力成熟度评估模型(DCMM)是我国首个数据管理领域的国家标准，DCMM提出了符合我国企业的数据管理框架，该框架 隔离类别:审计存疑。题包完整 stem 列 DCMM 已给六域(数据战略/治理/架构/标准/质量/安全)问缺失两域,解析列八大能力域,缺失应为数据应用与数据生存周期,但四个选项均为数据备份/迁移/测试/灾难恢复的组合,无正确组合,库内答案 A 亦不符,sourceNote 已记录。恢复条件:核原卷选项转录是否漏录正确组合;若选项确如此,本题无正确项,须另行决定停用或内容修订,Codex 核验前保持 disputed
- past-2022-autumn-43 kp=无 status=disputed stem=在对遗留系统进行评估时，对于技术含量较高、业务价值较低且仅能完成某个部门的业务管理的遗留系统，一般采用的遗留系统演化策略 隔离类别:审计存疑。题包完整 stem 问技术含量较高、业务价值较低且仅完成部门业务管理的遗留系统演化策略,选项却是预期/计划/资产/系统复用四类复用策略,库内答案 C「资产复用」;解析称应为集成策略、sourceNote 审计备注称应为改造策略,三者互不一致,且集成/改造均不在选项中。恢复条件:核原卷题干与选项转录(是否与另一题选项串位),并按遗留系统评价框架核定该象限策略口径;不得把审计备注或解析任一方直接当标准答案,Codex 核验前保持 disputed。与 past-2025-autumn-6 为不同题,不可互相替代核实
- past-2024-autumn-1 kp=kp-403 status=disputed stem=安全性可划分为多种特性。其中，（ ）保证信息不泄露给未授权的用户、实体或过程；（ ）保证信息的完整和准确，防止信息被非法 隔离类别:审计存疑。题包完整 stem 为两空(不泄露给未授权者;保证完整准确防非法修改),应为机密性/完整性,选项为可控性/不可否认性/机密性/完整性单选式四项,库内答案仅 B「不可否认性」一空,两空均不符,解析正文亦写机密性/完整性,sourceNote 已记录。恢复条件:核原卷本题空数与判分形式(两空连题如何计分、题包是否把连题压成单题),再决定拆分或内容修订,Codex 核验前保持 disputed
- past-2024-autumn-11 kp=kp-301 status=disputed stem=质量属性场景是一种面向特定质量属性的需求。它由6部分组成，其中，（ ）用于描述在激励到达后所采取的行动；（ ）不属于可用 隔离类别:审计存疑。题包完整 stem 为两空(激励到达后采取的行动;不属于可用性场景响应度量方式),选项四项均为响应度量(系统可用时间/故障间隔时间/系统可用时间间隔/数据延迟时间),只对应第二空,第二空应为 D「数据延迟时间」,库内答案 A 与解析结论(选D)矛盾,sourceNote 已记录;第一空(响应)在选项中无对应项。恢复条件:核原卷空数、选项与判分形式,再决定拆分或内容修订,Codex 核验前保持 disputed
- past-2024-autumn-19 kp=kp-301 status=disputed stem=在软件架构评估中，（ ）方法采用效用树这一工具来对质量属性进行分类和优先级排序。效用树的结构包括：（ ）。 隔离类别:审计存疑。题包完整 stem 两空(采用效用树的方法;效用树结构),选项只对应第二空结构,应为 A「树根—质量属性—属性分类—质量属性场景」,库内答案 B 与解析正文矛盾,sourceNote 已记录;第一空方法名(ATAM)在选项中无对应项。恢复条件:核原卷空数、选项与判分形式,再决定拆分或内容修订,Codex 核验前保持 disputed
- past-2024-autumn-34 kp=kp-301 status=disputed stem=在企业集成技术架构层次中，自下而上依次为（ ）。其中，数据集成主要有三种模式，分别为（ ）。 隔离类别:审计存疑。题包完整 stem 两空(企业集成层次自下而上顺序;数据集成三种模式),选项只对应第二空,应为 A「数据联邦、数据复制和基于接口的数据集成」,库内答案 C 作「基于接口的材料集成」与解析矛盾,sourceNote 已记录;第一空层次顺序在选项中无对应项。恢复条件:核原卷空数、选项转录(「材料集成」是否为转录误)与判分形式,Codex 核验前保持 disputed
- past-2024-autumn-54 kp=无 status=disputed stem=信道容量是信道的最大传输速率，可以通过（ ）提升信道容量。 隔离类别:审计存疑。题包题干与选项完整:按香农公式,选项 A「较大带宽、升高信噪比」必然提升信道容量,库内答案 C「较大带宽、降低信噪比」的效果取决于两者幅度、并不必然提升,解析为 C 的辩护不成立,sourceNote 已记录。恢复条件:核原卷选项与判分转录;若题包无误,另开内容修订改判分/解析并经 Codex 审核,核实前保持 disputed
- past-2024-spring-24 kp=无 status=disputed stem=软件复用的基本过程可划分为三个阶段，其中()阶段主要是构建合适的、可复用的资产。 隔离类别:补写解析时发现口径冲突(4道之一)。题包题干/选项完整,库内答案 C「管理可复用资产」,自编补写解析(待审核)指出题干「构建合适的、可复用的资产」按获取—管理—使用三阶段语义更贴合 A「获取可复用资产」,sourceNote 已记录答案存疑。恢复条件:核原卷出处与教材三阶段划分原文,确认判分与解析口径,Codex 审核补写解析后恢复;核实前保持 disputed
- past-2024-spring-26 kp=kp-301 status=disputed stem=在ATAM评估方法设计之初，其主要关注的4种质量属性，分别为()。 隔离类别:补写解析时发现口径冲突。题包题干/选项完整,库内答案 B「性能、可测试性、安全性和可修改性」,自编补写解析(待审核)指出不少教材将 ATAM 早期四属性表述为性能/可用性/安全性/可修改性,该组合在四选项中均未出现,疑选项转录或答案标注有误,sourceNote 已记录。恢复条件:核原卷选项转录与教材原文,Codex 审核后恢复;核实前保持 disputed
- past-2024-spring-38 kp=kp-103 status=disputed stem=OSI定义了7层协议，其中除()外，每一层均能提供相应的安全服务。 隔离类别:补写解析时发现口径冲突。题包题干/选项完整,库内答案 D「物理层」,自编补写解析(待审核)按 OSI 安全体系结构(X.800)指出物理层可提供连接/流量保密性、会话层不提供安全服务,例外层应为 C「会话层」,sourceNote 已记录。恢复条件:核原卷与教材/X.800 原文口径,Codex 审核后恢复;核实前保持 disputed
- past-2024-spring-51 kp=kp-301 status=disputed stem=(50)评价方法的特点为：(51)侧重于对最终体系结构而不是详细设计的评价；(52)用于分析多种质量属性之间的权衡。（本 隔离类别:审计存疑(解析为自编补写待审核)。题包完整 stem 为 (50)(51)(52) 三空连题、本题作答第(51)空「侧重于对最终体系结构而不是详细设计的评价」,库内答案 B「ATAM」,补写解析亦论证 ATAM;sourceNote 审计备注称侧重最终体系结构评价的是 SAAM、所给答案疑误。两方口径冲突,不得直接以审计备注或补写解析为标准答案。恢复条件:核原卷三空整组题干/选项与教材对 SAAM/ATAM 评价对象的表述,整组核定判分,Codex 审核后恢复
- past-2024-spring-62 kp=无 status=disputed stem=基于任务的访问控制(TBAC)模型由()组成。 隔离类别:补写解析时发现口径冲突。题包题干/选项完整,库内答案 B「任务列表、授权结构体、受托人集、许可集」,自编补写解析(待审核)指出部分教材表述为「工作流、授权结构体、受托人集、许可集」与选项 A 一致,口径冲突,sourceNote 已记录。恢复条件:核原卷与教材 TBAC 组成原文,Codex 审核后恢复;核实前保持 disputed
- past-2024-spring-69 kp=kp-401 status=disputed stem=（69）处应填入（  ）。 隔离类别:#58 缺必要材料。题包 stem 仅「(69)处应填入()」,英文短文不在题包内,解析引用的上下文(problem space/solution space 对应)无材料可核对判分 B。恢复条件:对照原卷把同篇英文短文补入题包,结合上下文逐空核对 69–75 各空,Codex 核验后整组恢复
- past-2024-spring-70 kp=无 status=disputed stem=（70）处应填入（  ）。 隔离类别:#58 缺必要材料。题包 stem 仅「(70)处应填入()」,英文短文不在题包内,解析引用的 planning/monitoring/controlling 上下文无材料可核对判分 B。恢复条件:随同篇短文补入后结合上下文核对本空,Codex 核验后整组恢复
- past-2024-spring-71 kp=无 status=disputed stem=（71）处应填入（  ）。 隔离类别:#58 缺必要材料。题包 stem 仅「(71)处应填入()」,英文短文不在题包内,解析所述上下文无材料可核对判分 B。恢复条件:随同篇短文补入后结合上下文核对本空,Codex 核验后整组恢复
- past-2024-spring-72 kp=kp-401 status=disputed stem=（72）处应填入（  ）。 隔离类别:#58 缺必要材料。题包 stem 仅「(72)处应填入()」,英文短文不在题包内,解析所述上下文无材料可核对判分 C。恢复条件:随同篇短文补入后结合上下文核对本空,Codex 核验后整组恢复
- past-2024-spring-74 kp=kp-301 status=disputed stem=（74）处应填入（  ）。 隔离类别:#58 缺必要材料。题包 stem 仅「(74)处应填入()」,英文短文不在题包内,解析引用的下文(general, reusable solutions...)无材料可核对判分 B。恢复条件:随同篇短文补入后结合上下文核对本空,Codex 核验后整组恢复
- past-2024-spring-75 kp=kp-301 status=disputed stem=（75）处应填入（  ）。 隔离类别:#58 缺必要材料。题包 stem 仅「(75)处应填入()」,英文短文不在题包内,解析所述上下文无材料可核对判分 A。恢复条件:随同篇短文补入后结合上下文核对本空,Codex 核验后整组恢复
- past-2025-autumn-1 kp=kp-404 status=disputed stem=九个项目A11, A12, A13, A21, A22, A23, A31, A32, A33的成本从1百万，2百万，… 隔离类别:审计存疑(非指派问题)。题包完整 stem:九个项目成本为1–9百万各不相同,A11与A21、A12与A22各有一倍关系,A11与A12、A21与A31、A22与A23、A23与A33各相差1百万,求 A22 成本;按约束枚举共4个可行排列,A22 均为6百万(选项 A),库内答案 D 为4百万,解析称枚举得唯一解4亦不成立,sourceNote 已记录。恢复条件:核原卷约束转录(倍数/差1的配对是否与题包一致);若题包无误,另开内容修订改判分/解析并经 Codex 审核,核实前保持 disputed
- past-2025-autumn-6 kp=无 status=disputed stem=对于遗留系统的评价框架如下图所示，那么处于"高水平、低价值"区的遗留系统适合于采用的演化策略为（）。 隔离类别:题干引用图示缺失(另2道之一,sourceNote 未标 #58)。题包 stem 明示「遗留系统的评价框架如下图所示」,题包无图、imageRef 为空;解析称高水平低价值区对应改造(库内答案 C),但图中水平/价值轴向与象限位置无从核对。恢复条件:对照原卷补入评价框架图,按图中象限核对该区策略,Codex 核验后恢复。与 past-2022-autumn-43 为不同题(选项体系不同),不可互相替代核实
- past-2025-spring-11 kp=无 status=disputed stem=现有三个不等式约束,分别是 (1) x-1>=0 (2) x-y<=0 (3) x+y-4>=0,在同时满足这三个不等式 隔离类别:审计存疑,且审计备注本身有误。题包完整 stem:约束 (1)x-1>=0、(2)x-y<=0、(3)x+y-4>=0,求 y/x 最大值;按现存不等式取 x=1、y>=3 均可行,y/x 无上界,库内答案 C=3 不成立,sourceNote 审计备注称最大值1(x=y=2)同样不成立,解析只查交点亦漏掉无界性。恢复条件:核原卷不等号方向与是否有缺失条件(如 x+y 上界),先修正题包转录再复算判分,Codex 核验前保持 disputed;不得把审计备注的1当标准答案
- past-2025-spring-66 kp=kp-301 status=disputed stem=在黑板架构风格中,数据处理单元是 () 隔离类别:审计存疑。题包题干/选项完整:黑板架构风格的数据处理单元应为 B「知识源」,库内答案 A「中央数据结构」,解析把仓库风格的中央数据结构混入黑板风格,sourceNote 已记录。恢复条件:核原卷选项转录;若题包无误,另开内容修订改判分/解析并经 Codex 审核,核实前保持 disputed

## 未验证项
- 本批新 HEAD 的 CI 以推送后 GitHub Actions 结果为准;真实用户库升级未验(映射一期以构造旧库 seed 同步验证:全新/升级/人工保护,见 PR 正文),人工编辑过的 past-2021-autumn-71 实际分布未实证。
- 未核官方原卷:隔离 34 的恢复条件中核原卷/教材、补图补材料、改判分均尚未执行,34 道继续 disputed;审计备注与补写解析均未当作标准答案。映射二期 P1 10 道已按 Codex 定版归 kp-412/607/507/413(见上节),未归类 approved 余 5 道另验不挂;past-2024-autumn-36 迁入 kp-413 未定版、仍挂 kp-106;四新细目 frequency 为占位非考频、精讲 diagramRef 待补图,真实用户库升级与人工编辑过的 10 道实际分布未实证(构造旧库验证见 PR 正文)。
- 原保持 pending 的 2 道已修订换-v3 key(hallucination-2-v3 逐例约束、602-6-v3 等长选项)经#98复验、v30放行;批1共18道、批2候选23道、批3候选2道、批4候选13道、复验26道与剩余2道已放行(逐题依据见 docs/batch2-release23.md、docs/batch3-release2.md、docs/batch4-release13.md、docs/release28-review.md),606-1 与 606-6 同卷提示的组卷策略未定版。

台账状态：批1共18道、批2候选23道、批3候选2道、批4候选13道、复验26道与剩余2道已放行 approved、待审 0、隔离 34 保持 disputed、未归类 17(approved 5+disputed 12)、映射一期 past-2021-autumn-71 已归 kp-301、映射二期 P1 10 道已归 kp-412/607/507/413(考点/精讲 65);本批待独立测试与 Codex 验收。

## 批2放行23道(2026-12-21,逐题依据见 docs/batch2-release23.md)
- variant-503-1-v2 分页与分段的根本区别: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-503-2-v2-v3 FIFO 缺页次数（Belady 异常）: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-503-3-v2 TLB 的作用: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-503-4-v2 页号与页内偏移计算: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-503-5-v2 文件分配方式: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-503-6-v2 LRU 置换: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-505-1 /26 子网可用主机数: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-505-3 VLAN 的主要作用: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-505-4 发送时延公式: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-505-5 网络地址计算: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-601-1 硬实时与软实时: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-601-2 交叉开发编译位置: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-601-4 嵌入式系统特点: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-601-5 低功耗手段（不包括）: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-602-2 哈夫曼编码: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-602-3 流媒体抗抖动: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-602-4 QoS 指标（不包括）: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-605-1-v2 ESB 的作用: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-605-2-v2 微服务与传统 SOA 区别: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-605-3-v2 微服务拆分策略（场景题）: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-605-4-v2 分布式事务最终一致: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-605-5-v2 服务熔断: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md
- variant-605-6-v2 分布式单体: pending->approved,依据见 batch2-review.md 逐题结论与 batch2-release23.md

## 批3候选2道放行(2026-12-21,逐题依据见 docs/batch3-release2.md)
- variant-hotspot-hallucination-3 kp=kp-321 status=approved stem=某代码助手常虚构不存在的第三方库 API，生成的代码看似合理却无法编译。团队已接入官方文档检索。下列措施中，对治理此类幻 依据:遮答推导最有限只能是语气项C,A/B/D均为有效治理手段,最长为错项A无泄答,见 batch3-release2.md
- variant-hotspot-datalake-1 kp=kp-323 status=approved stem=某零售企业每天产生交易表、App埋点日志、客服录音转写文本与门店图片，未来可能用于报表、质检与模型训练，但用途尚未完全确 依据:用途未定须原始入湖分层加工按需读取B,A丢原始/C塞交易库/D无治理沼泽,正确项仅+2字非实质泄答,见 batch3-release2.md

## 批4候选13道放行(2026-12-21,逐题依据见 docs/batch4-release13.md)
- variant-501-3 M/M/1响应时间: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md
- variant-501-5 关键路径: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md
- variant-501-6 线性规划顶点: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md
- variant-506-1 ERP/CRM/SCM管理对象: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md
- variant-506-2 BSP的U/C矩阵: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md
- variant-603-1-v2 ABSD核心驱动: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md
- variant-603-3-v2 ADD战术作用: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md
- variant-603-4-v2 ABSD过程不包括: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md
- variant-603-5-v2 可用性战术: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md
- variant-603-6-v2 可修改性战术: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md
- variant-604-1 DSSA第一阶段: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md
- variant-604-4 变化性隔离不包括: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md
- variant-604-6 领域设计产出: pending->approved,依据见 batch4-review.md 附记三逐题结论与 batch4-release13.md

## 复验放行26道(2026-12-21,#94 Codex verified定版,逐题依据见 docs/release28-review.md)
- variant-hotspot-hallucination-1-v2 kp=kp-321 status=approved stem=某政务问答系统上线后，用户反映它经常编造不存在的法规条文编号并给出貌似合理的条文内容。法规原文已存入可检索的知识库。下列 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-hotspot-rag-1-v2 kp=kp-322 status=approved stem=某企业制度问答系统已接入最新版考勤制度，但员工问“出差返程当天如何打卡”时，系统常引用年假、加班等语义相近却不相关的条款 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-hotspot-rag-2-v2 kp=kp-322 status=approved stem=某公司知识库同时存放公开产品手册与仅限财务部门查看的薪酬核算细则。普通员工提问时，系统偶尔在回答中泄露薪酬细则片段。架构 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-hotspot-rag-3-v2 kp=kp-322 status=approved stem=某售后知识库上周发布了新版退换货政策并上传了新文档，但客服问答仍频繁引用旧版时限。检查发现新文档已成功向量化入库，旧版文 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-hotspot-datalake-2-v2 kp=kp-323 status=approved stem=某公司已把数据搬入湖中，但财务、运营与风控对同一指标算出三个结果，追查发现各团队直接读原始文件、各自过滤异常订单且无人维 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-hotspot-datalake-3-v2 kp=kp-323 status=approved stem=湖上订单表由两个任务并发更新，偶发读到写了一半的数据，误写后也无法回到昨日版本。引入表格式后，其核心原理是？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-hotspot-aiops-1-v2 kp=kp-324 status=approved stem=某电商大促期间，支付服务数据库连接池耗尽，短时间内订单、库存、网关等上百个服务相继报超时告警，值班群被刷屏。此时最优先引入的 AIOps 机制是（ ）。 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-hotspot-aiops-2-v2 kp=kp-324 status=approved stem=某系统夜间流量低、白天有明显高峰，固定 CPU 阈值导致白天频繁误报、夜间异常又难以及时发现。更合适的改进是（ ）。 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-hotspot-aiops-3-v2 kp=kp-324 status=approved stem=团队拟让 AIOps 在预测到流量上涨时自动扩容，但曾因短时抖动误触发造成资源浪费。下列护栏设计最合理的是（ ）。 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-501-1-v2 kp=kp-501 status=approved stem=某系统由两个部件串联，部件可靠度均为 0.9，且两部件独立失效。系统可靠度为？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-501-2-v2 kp=kp-501 status=approved stem=两部件并联冗余，各自可靠度均为 0.9，且两部件独立失效。系统可靠度为？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-501-4-v2 kp=kp-501 status=approved stem=稳定的 M/M/1 队列中服务率 μ 固定，当到达率 λ 从下方逼近 μ 时，稳态平均响应时间表现为？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-505-2-v2 kp=kp-505 status=approved stem=RIP 与 OSPF 的区别是？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-505-6-v2 kp=kp-505 status=approved stem=报文长度固定，链路带宽增大、传播距离与介质不变时，下列说法正确的是？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-506-3-v2 kp=kp-506 status=approved stem=从需求信息传递角度看，牛鞭效应产生的根本原因是？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-506-4-v2 kp=kp-506 status=approved stem=BPR 与流程优化的区别是？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-506-5-v2 kp=kp-506 status=approved stem=MRP→MRP II→ERP 的演进体现了？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-506-6-v2 kp=kp-506 status=approved stem=关键成功因素法（CSF）的核心是？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-601-3-v2 kp=kp-601 status=approved stem=单核抢占式调度中，低优先级任务持有互斥锁、高优先级任务等待该锁、中优先级任务可抢占低优先级任务。要求保留抢占、不永久改变各任务基础优先级，并考查互斥锁协议，典型对策是？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-601-6-v2 kp=kp-601 status=approved stem=系统处于正常运行而非休眠状态，看门狗超时动作配置为复位。下列哪种情况会触发看门狗复位？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-602-1-v2 kp=kp-602 status=approved stem=JPEG 基线 DCT 量化压缩属于？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-602-5-v2 kp=kp-602 status=approved stem=MPEG 视频编码部分与 H.264 主要用于？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-603-2-v3 kp=kp-302 status=approved stem=ATAM 中权衡点指？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-604-2-v2 kp=kp-604 status=approved stem=DSSA 领域分析阶段的核心产出是？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-604-3-v2 kp=kp-604 status=approved stem=领域工程与应用工程的区别是？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
- variant-604-5-v2 kp=kp-604 status=approved stem=DSSA 最适用于下列哪种场景？ 依据:#94 Codex verified定版复验放行,逐题核验见docs/release28-review.md
