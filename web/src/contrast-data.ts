export type Question = { prompt:string; answer:0|1|2|3; options:readonly { label:string; reason:string }[] };
type Row = readonly [string,string,string,string,string];
type Source = readonly [string,string,string];
export type ContrastGroup = { id:string;title:string;objective:string;boundary:string;points:readonly (readonly [string,string])[];rows:readonly Row[];sources:readonly Source[];questions:readonly [Question,Question] };
function q(prompt:string,answer:Question['answer'],...options:[readonly [string,string],readonly [string,string],readonly [string,string],readonly [string,string]]):Question{
 return {prompt,answer,options:options.map(([label,reason])=>({label,reason}))};
}
export const contrastGroups:readonly ContrastGroup[]=[
{id:'evaluation',title:'SAAM / ATAM / CBAM',objective:'区别变更影响分析、质量属性权衡与经济决策。',boundary:'三种方法可以衔接。SAAM 不限于可修改性；分析结果依赖实际场景、质量目标和估计条件，不是绝对分数。',
points:[['kp-302','ATAM 架构评估'],['kp-305','架构评估方法对比']],
rows:[
['SAAM','用场景考察架构对变化的支持','区分直接支持与需修改的场景，分析修改和场景交互','认为只是画模块图','增加优惠规则涉及多个组件，需要分析修改范围'],
['ATAM','分析质量属性目标与架构决策的关系','用质量场景识别风险、敏感点及权衡点','认为只考察性能','加密提高保护程度但增加延迟'],
['CBAM','将策略成本与质量收益纳入经济决策','结合效用、成本、预算约束比较策略','只挑收益最高的方案','收益最高的方案可能超出预算']],
sources:[
['SEI：SAAM（2007 在线归档）','https://www.sei.cmu.edu/library/saam-a-method-for-analyzing-the-properties-of-software-architectures/','摘要及五步评价方法：场景与修改影响。'],
['SEI：ATAM 方法报告（2000）','https://sei.cmu.edu/library/atam-method-for-architecture-evaluation/','质量属性目标、风险与权衡分析。'],
['SEI：ATAM 与 CBAM 集成报告（2003）','https://www.sei.cmu.edu/library/integrating-the-architecture-tradeoff-analysis-method-atam-with-the-cost-benefit-analysis-method-cbam/','摘要：技术权衡与经济收益决策的衔接。']],
questions:[
q('票务系统需要分析新增多级优惠规则后哪些组件须修改，以及多个变更场景会不会集中修改同一个组件。暂不做跨质量属性取舍或投资估算。最直接对应的方法是？',0,
['SAAM','用直接和间接场景、修改影响以及场景交互分析架构对变化的支持。'],['ATAM','也能分析可修改性，但侧重质量场景中的架构风险及权衡，题设无需该取舍。'],['CBAM','需要将策略的质量效用和经济成本结合，题设没有投资决策。'],['吞吐量压测','测量运行性能，不能直接说明规则变更对组件的影响。']),
q('团队已通过 ATAM 识别冗余部署与一致性机制的风险和权衡，现在要结合预算，从三种备选策略中选择投入并估计质量效用收益。下一步最合适？',2,
['只重复 SAAM','变更场景分析不能直接处理投资与收益选择。'],['只重复 ATAM','质量属性分析是输入，但此时还需经济成本和质量效用权衡。'],['使用 CBAM','在技术评价基础上估计策略成本、效用收益，在预算约束下支持选择。'],['按购置价格最低选择','只看价格忽略质量收益、估计不确定性和业务目标。'])]},
{id:'resilience',title:'可靠性 / 可用性 / RTO / RPO',objective:'区别持续无故障、服务可用、恢复时限与允许数据回退量。',boundary:'可靠性须说明功能、条件和时间；可用性统计须说明观测窗口及服务判据。RTO/RPO 是目标，实际演练值需要单独测量。',
points:[['kp-105','系统可靠性与容错'],['kp-309','高可用与容灾架构']],
rows:[
['可靠性','规定条件和时间内正常执行规定功能的概率','同一时间窗口中的故障情况','修复快等于不故障','每小时短暂崩溃仍频繁违反连续无故障要求'],
['可用性','服务在要求时间内正常可访问和使用的程度','服务是否满足可用判据、停机时间','机器开机就等于可用','进程在线但无法处理请求仍不可用'],
['RTO','恢复时间目标','中断到恢复约定能力所耗时间','把备份时间当 RTO','十分钟恢复不说明此前数据是否丢失'],
['RPO','数据恢复点目标','可恢复点距故障时刻的回退量','把启动速度当 RPO','快速重启却回退一小时前的数据仍可能超标']],
sources:[
['NIST CSRC Reliability','https://csrc.nist.gov/glossary/term/reliability','术语定义中的规定条件、时间和功能。'],
['NIST CSRC Availability','https://csrc.nist.gov/glossary/term/availability','术语定义中及时访问与服务可用。'],
['NIST SP 800-34 Rev.1（2010）§3.2','https://nvlpubs.nist.gov/nistpubs/legacy/sp/nistspecialpublication800-34r1.pdf','业务影响分析中的恢复点、恢复时间目标。']],
questions:[
q('10:00 服务中断，要求 RTO ≤ 30 分钟、RPO ≤ 20 分钟。10:25 实际恢复到约定服务能力，最新一致可恢复数据点是 09:37。哪项成立？',1,
['两者均满足','恢复25分钟达标，但恢复点回退23分钟，超过20分钟。'],['RTO 满足，RPO 不满足','恢复用时25分钟，数据恢复点距中断23分钟。'],['RTO 不满足，RPO 满足','把服务恢复与数据回退的实际时间和判据颠倒了。'],['两者均不满足','实际恢复用时25分钟，小于规定的30分钟上限。']),
q('两套系统在相同条件、相同观测窗口内提供同一功能。甲十次故障每次一秒恢复，乙一次故障停机一分钟。仅依据本周期观测，哪项成立？',3,
['甲可靠性概率一定更高','一个观测周期不足以精确推定未来无故障概率，甲观测故障次数反而更多。'],['乙本周期可用性更高','同一观测窗口中乙停机60秒，而甲停机10秒。'],['可以确定两者 RPO','故障时长和次数不包含最后一致可恢复数据点，无法推定 RPO。'],['甲观测可用时长更多，不能据此断定无故障可靠性更高','停机时长与故障频度是不同维度，甲停机10秒，乙60秒。'])]},
{id:'transactions',title:'脏读 / 不可重复读 / 幻读',objective:'按提交状态、重复读同一行或同一谓词区分读异常。',boundary:'隔离级别的标准语义是最低保障，具体数据库实现可能更强。PostgreSQL 18 Repeatable Read 防止幻读但仍可能有序列化异常；可串行化可能要求重试。',
points:[['kp-202','事务隔离与索引']],
rows:[
['脏读','读取另一事务未提交修改','在写事务提交前读取','读旧值就是脏读','此前已提交的旧版本并非脏读'],
['不可重复读','再次读同一行，另一事务已提交修改导致读值变化','同一行，两次读取，期间有提交','查询多一行一定是此异常','同一条件新增一行是谓词集合变化'],
['幻读','重复谓词读取，匹配集合因另一提交而变化','同一条件，行集合成员变化','同一字段值改变一定是幻读','指定主键的余额由100变120但行仍存在'],
['隔离实现','通过快照或锁等提供相应隔离保证','对照标准最低保证和数据库版本','标准允许幻读等于产品必然出现','PG 18 Repeatable Read 防幻读，仍可能有序列化异常']],
sources:[['PostgreSQL 18 §13.2 / 表13.1','https://www.postgresql.org/docs/18/transaction-iso.html','异常定义、标准允许现象及 PG 实现：Read Uncommitted 实际采用 Read Committed；Repeatable Read 快照。']],
questions:[
q('A 两次读取同一主键的库存记录，第一次是60，B 提交更新成55，A 第二次读到55；记录始终存在且没有新增行。观测最直接对应？',2,
['脏读','B 已经提交，不符合读取未提交数据的条件。'],['幻读','这里比较的是同一行的值，而非谓词匹配集合的变化。'],['不可重复读','同一事务重读同一行，期间另一事务提交修改，读值发生变化。'],['写入丢失','没有描述两方覆盖写入，不能判定丢失更新。']),
q('PG 18 中事务 A 使用 Repeatable Read 并已建立快照，读取订单集合；B 新增匹配订单并提交。A 未修改订单，又以相同条件执行普通 SELECT。哪项符合该版本？',0,
['A 看不到新行，这比标准该级别最低保证更强','PG Repeatable Read 保持事务快照，防止幻读但不代表消除所有序列化异常。'],['A 必看到新行，因为标准允许幻读','标准允许异常并不等于每个实现必须暴露该异常。'],['A 必读到 B 未提交内容','B 已经提交，且 PG 该隔离级别不允许脏读。'],['A 必须禁用快照才能重复读一致','事务快照恰是普通重复读取稳定视图的基础。'])]},
{id:'cache',title:'缓存穿透 / 击穿 / 雪崩',objective:'根据记录是否存在、受影响范围及并发回源模式定位问题。',boundary:'这些是常见中文工程分类，不是 Redis 官方统一术语，现象可共存。空值缓存、布隆过滤器须考虑更新一致性和误判。',
points:[['kp-203','缓存与消息队列']],
rows:[
['穿透','反复查询后端不存在的数据，持续 miss 和回源','后端也没有记录','每次 miss 都是穿透','存在记录的冷启动首次 miss 是正常回源'],
['击穿','单个或少量热点有效缓存失效，大量并发回源','热点键瞬时失效','后端慢就是击穿','随机无效 ID 回源更符合穿透'],
['雪崩','大量缓存失效或缓存层大范围不可用，后端负载突增','多键或缓存层大范围受影响','只有同时过期才是雪崩','缓存集群不可用也可能引发大范围回源']],
sources:[
['Redis Cache-aside（在线文档）','https://redis.io/docs/latest/develop/use-cases/cache-aside/','热点未命中和 stampede；回源合并的并发约束。'],
['Redis Bloom filter（在线文档）','https://redis.io/docs/latest/develop/data-types/probabilistic/bloom-filter/','否定查询可减少昂贵操作；可能假阳性，需保持集合完整。'],
['Redis Cache layer architecture guide','https://redis.io/blog/cache-layer-architecture-guide/','缓存层失效导致数据库负载风险。']],
questions:[
q('商品详情服务收到大量随机不存在的商品 ID，缓存和数据库均无记录，每次 miss 都查数据库；缓存与数据库本身正常。最匹配的诊断和治理？',1,
['击穿：延长热门有效商品 TTL','后端没有这些记录，延长有效商品 TTL 无法阻止无效查询。'],['穿透：校验和限流，用短期空值缓存或维护完整集合的布隆过滤器','后端无记录且持续回源；注意短 TTL、更新失效和布隆假阳性。'],['雪崩：仅让已有键 TTL 随机抖动','不存在大量既有键过期，抖动不能直接判断无效 ID。'],['正常缓存命中：无需监控','题设明确反复未命中并增加数据库负载。']),
q('直播活动只一个热门房间的有效缓存键到期，其余键和缓存节点健康，数千请求同时重查该房间详情。哪项优先？',3,
['布隆过滤器拒绝该房间 ID','有效房间应允许查询，过滤器并不能合并该热点回源。'],['判为广泛雪崩且只做 TTL 抖动','题设仅热点键失效，抖动不消除该键自身的并发回源。'],['每次 miss 永久缓存为空','后端记录存在，永久空值会导致错误响应。'],['判为热点击穿，按键请求合并并考虑超时和失败保护','共享一次受控回源，仍需考虑等待、锁超时与缓存更新。'])]},
{id:'styles',title:'分层 / 管道过滤 / 事件驱动 / 微内核',objective:'从组件连接和职责组织方式判断主导架构风格。',boundary:'真实系统可以混合风格。分层不保证独立部署；此处微内核指应用插件结构而非操作系统内核。',
points:[['kp-301','架构风格']],
rows:[
['分层','按职责组织逻辑层与依赖','上层调用下层，闭合分层限制相邻层','每层必独立部署','同一进程也可含表示、业务和数据访问层'],
['管道过滤','过滤组件通过管道接力转换数据','上一步输出进入下一步','只要组件通信就叫管道','订单事件并发通知库存和财务不一定是流水线'],
['事件驱动','生产者发布事件，消费者订阅或处理','事件触发，发布者无需逐一调用消费者','天然全局有序且恰好一次','重投递可能重复，需要幂等'],
['微内核','稳定核心通过扩展契约承载插件功能','核心、扩展注册或加载','有模块就等于插件体系','固化编译的工具函数库不构成插件机制']],
sources:[
['Microsoft Azure N-tier（在线版）','https://learn.microsoft.com/en-us/azure/architecture/guide/architecture-styles/n-tier','逻辑层、物理部署层与开放/闭合分层。'],
['Microsoft Azure Pipes and Filters（在线版）','https://learn.microsoft.com/en-us/azure/architecture/patterns/pipes-and-filters','独立步骤通过数据通道组合。'],
['Microsoft Azure Event-driven（在线版）','https://learn.microsoft.com/en-us/azure/architecture/guide/architecture-styles/event-driven','生产者、消费者、事件通道与实现风险。'],
['Eclipse Platform Runtime（在线版）','https://help.eclipse.org/latest/topic/org.eclipse.platform.doc.isv/guide/runtime.htm','具体核心、插件注册与扩展示例，并非所有微内核规范。']],
questions:[
q('图片批处理将数据依次送过尺寸校验、降噪、压缩和格式转换。各组件接收输入产生下一步数据，兼容步骤可重新排列。主导结构是？',2,
['分层','题设强调逐步数据转换，而非按职责组织调用层。'],['微内核','没有稳定核心与扩展注册等插件契约的描述。'],['管道过滤','独立过滤步骤经数据通道组合，上一阶段输出成为下一阶段输入。'],['事件驱动','未强调事件生产者向独立订阅者广播，主导结构为转换流水线。']),
q('桌面建模工具核心仅处理生命周期、扩展注册和工作区，各行业独立安装插件增加图元与校验器。不要求插件分别部署网络服务。主导风格？',0,
['微内核（插件式）','稳定核心提供扩展契约，行业功能由可安装插件贡献。'],['管道过滤','未要求插件按数据转换顺序连接执行。'],['分层','可与插件共存，但分层不能直接描述扩展注册机制。'],['事件驱动','可以使用事件，但题设强调功能扩展而非事件生产消费。'])]},
{id:'security',title:'认证 / 授权 / 加密 / 签名 / 哈希',objective:'分清验证身份、许可操作、保护机密性、验证来源与完整性。',boundary:'签名身份关联依赖可信公钥，不自动保密；哈希本身不证明来源；加密是否同时保证完整性取决于机制，例如认证加密。',
points:[['kp-311','安全架构与零信任'],['kp-403','密码学与信息安全基础']],
rows:[
['认证','验证所声称身份或认证凭据','确认你是谁','登录后所有资源可访问','普通账户登录仍无权审批退款'],
['授权','根据策略允许或拒绝操作','确认你可以做什么','有 token 就能访问所有 API','普通角色应被拒绝管理员操作'],
['加密','使内容无相应密钥时不可直接理解','机密性','加密必然认证来源','未认证加密不必然检测篡改'],
['数字签名','私钥生成签名，以可信公钥验证来源和完整性','签名与消息一致','签名后原文必不可读','公开签名公告仍可阅读'],
['哈希','将输入映射为固定长度摘要，密码学哈希要求相应安全性质','与可信参考摘要检查一致性','单独发布摘要就能认定来源','攻击者能同时替换文件与未保护摘要']],
sources:[
['NIST CSRC Authentication','https://csrc.nist.gov/glossary/term/authentication','身份验证定义。'],
['NIST CSRC Authorization','https://csrc.nist.gov/glossary/term/authorization','许可和访问权定义。'],
['NIST CSRC Encryption','https://csrc.nist.gov/glossary/term/encryption','明文到密文变换；具体保障取决于机制。'],
['NIST CSRC Digital signature / FIPS 186-5','https://csrc.nist.gov/glossary/term/digital_signature','来源认证与完整性及条件。'],
['NIST CSRC Hash function','https://csrc.nist.gov/glossary/term/hash_function','摘要映射和密码学属性。']],
questions:[
q('员工已通过身份系统登录，访问退款审批接口时后端检查角色不是审批员而拒绝。后端这一判定属于？',1,
['认证','身份已经验证，此处检查已确认身份的操作许可。'],['授权','依据角色和策略判定是否允许操作，符合授权定义。'],['加密','未涉及明文到密文转换或保护内容机密性。'],['哈希','未涉及计算摘要来检查数据一致性。']),
q('厂商公开发布更新说明，任何人可读，用户须确认说明由持有厂商私钥的一方签发且正文未修改。用户已安全取得可信公钥。最适合？',3,
['只公开普通哈希','未认证摘要也可能随文件被替换，不能证明签发来源。'],['仅对称加密隐藏内容','不符合公开阅读要求，普通加密也不直接提供公众可验证签发来源。'],['仅验证 HTTP 请求者身份','验证下载请求方不等于认证签发者及文件完整性。'],['厂商以私钥签名，用户用可信公钥验证','签名验证将正文绑定签发密钥，不要求保密，仍须保障公钥可信。'])]}
];
