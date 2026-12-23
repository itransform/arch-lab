// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.

/**
 * #142 论文主题级训练 rubric（自编练习辅助，非官方评分标准）。
 *
 * - 与 ESSAY_TOPICS 一一对应、同序（由专属测试锁定）；历史 topic 字符串不变。
 * - 第一批仅三个样板深改：高可用（kp-309）、分布式一致性（kp-303）、
 *   RAG（kp-322，热点拓展，非官方必考）；其余 9 主题如实标 pending「待补充」。
 * - 75 分锚为本站自编练习自评口径，不代表官方评分；不因选择了与示例不同的
 *   合理架构而扣分——只看论证是否闭环、约束与权衡是否说清。
 * - 提纲一律要求填本人真实经历；本站不提供、不暗示任何虚构项目/规模/效果。
 */

export interface EssayRubricOutlineSection {
  title: string;
  guide: string;
}

export interface EssayRubricAnchor {
  key: string;
  title: string;
  points: number;
  high: string;
  medium: string;
  low: string;
}

export interface EssayRubricSource {
  /** 该来源支撑的结论（逐结论可核）。 */
  claim: string;
  citation: string;
  locator: string;
  /** 原始文档链接；未实查到稳定链接时为 null，只给引用与章节定位。 */
  url: string | null;
}

export interface EssayTopicRubric {
  topic: string;
  kpSlug: string | null;
  status: 'ready' | 'pending';
  /** 热点拓展等口径标注；无则 null。 */
  scopeNote: string | null;
  trainingPrompt: string | null;
  outline: EssayRubricOutlineSection[];
  scoringAnchors: EssayRubricAnchor[];
  /** 合理替代组织方式（选任一不扣分）。 */
  alternatives: string[];
  fatalMisconceptions: string[];
  sources: EssayRubricSource[];
}

export const ESSAY_RUBRIC_DISCLAIMER =
  '本站自编练习自评锚（满分 75），非官方评分标准；请用本人真实经历写作，' +
  '不得把示例口径当作个人项目、规模或效果。选择与示例不同的合理架构不扣分，' +
  '只看问题—约束—选择—权衡—验证是否闭环。';

const OUTLINE_TITLES = [
  '摘要', '背景', '本人职责', '问题约束', '架构选择与权衡', '实施验证', '反思',
] as const;

function outline(guides: string[]): EssayRubricOutlineSection[] {
  return OUTLINE_TITLES.map((title, i) => ({ title, guide: guides[i] }));
}

function pending(topic: string): EssayTopicRubric {
  return {
    topic,
    kpSlug: null,
    status: 'pending',
    scopeNote: '待补充：本主题评分锚与提纲尚未深改，不冒充已验。',
    trainingPrompt: null,
    outline: [],
    scoringAnchors: [],
    alternatives: [],
    fatalMisconceptions: [],
    sources: [],
  };
}

const highAvailability: EssayTopicRubric = {
  topic: '论系统架构设计中的高可用保障',
  kpSlug: 'kp-309',
  status: 'ready',
  scopeNote: null,
  trainingPrompt:
    '训练问法：结合你本人参与的一个真实系统，论述如何保障其高可用。要求先给出' +
    '可用性目标与度量口径（SLI/SLO 与错误预算），再说明故障模型（单点、过载、' +
    '级联、分区/脑裂分别如何发生），然后写清冗余与切换、限流降级、数据保护' +
    '（RTO/RPO）的选择与权衡，最后给出演练与验证证据；没有真实数据的指标' +
    '须明说为目标或估算，不得编造达成效果。',
  outline: outline([
    '300 字内一段写完：系统与业务、本人角色、可用性目标口径、核心保障手段与验证方式；效果只写本人真实可核的事实。',
    '业务背景与失效代价：谁在用、停机或降级影响什么；用本人真实规模与约束，不借用示例数字。',
    '明确本人负责的边界：主导/参与了哪部分决策与落地，哪些是他人或平台能力，避免把团队成果全写成个人成果。',
    '问题与约束：可用性目标（SLI 定义、SLO、统计窗口、错误预算）、故障模型、成本/人力/合规约束；区分「服务可用」与「数据不丢」两类目标。',
    '架构选择与权衡：冗余拓扑（主备/多活/单元化任选其一并说明为何）、健康检查与切换、脑裂防护（租约/ fencing /多数派）、限流熔断降级、重试退避；每项写清放弃了什么。',
    '实施与验证：灰度与回滚、故障注入/切换演练、过载压测、监控告警与错误预算消耗的观测；RTO/RPO 如何实测而非宣称。',
    '反思：仍存在的单点与未知故障、目标与成本的再平衡、下一步改进；承认未验证项。',
  ]),
  scoringAnchors: [
    {
      key: 'abstract-background-role', title: '摘要、背景与本人职责', points: 10,
      high: '摘要自含背景/角色/目标/手段/验证；职责边界可信、与正文一致。',
      medium: '有背景与角色，但目标或验证缺一项，或职责边界含糊。',
      low: '摘要与正文脱节、职责夸大或看不出本人做了什么。',
    },
    {
      key: 'availability-target', title: '可用性目标与故障模型', points: 12,
      high: 'SLI/SLO/窗口/错误预算口径完整；故障模型覆盖单点、过载级联与分区，并对应业务代价。',
      medium: '给了百分比目标但口径不全，或故障模型只列名词未对应场景。',
      low: '只喊「高可用/几个 9」无度量口径，或把可用性等同于不宕机。',
    },
    {
      key: 'architecture-tradeoff', title: '冗余、切换与降级权衡', points: 20,
      high: '拓扑选择有理由与代价；切换条件、防脑裂、限流/熔断/降级、重试退避形成闭环；替代拓扑论证同样成立不扣分。',
      medium: '手段齐全但多为罗列，切换条件或脑裂防护含糊，权衡一笔带过。',
      low: '只有「集群+负载均衡」口号，无切换语义，或重试无退避可能放大故障而不自知。',
    },
    {
      key: 'data-protection', title: '数据保护与恢复目标', points: 13,
      high: 'RTO 与 RPO 分开定义并落到备份/复制方式与实测；切换时数据一致性与回切路径说清。',
      medium: '提到备份或主备，但 RTO/RPO 混为一谈或无验证方式。',
      low: '宣称「数据零丢失/秒级恢复」无机制支撑，或完全不谈数据侧。',
    },
    {
      key: 'validation', title: '实施、演练与观测验证', points: 12,
      high: '有切换/故障注入/过载演练与回滚路径，监控能观测错误预算消耗；结果为真实记录或明说未演练。',
      medium: '有监控与灰度，但无故障演练，或演练只写结论无观测口径。',
      low: '以「上线后稳定运行」代替验证，或编造演练效果。',
    },
    {
      key: 'reflection-expression', title: '反思与表达', points: 8,
      high: '指出残余单点、未知故障与成本边界，改进方向可执行；行文条理清晰。',
      medium: '有总结但反思泛泛，或结构松散需读者自行拼凑。',
      low: '无反思，或通篇概念堆砌、与本人系统无关。',
    },
  ],
  alternatives: [
    '按故障域组织：接入层→应用层→数据层→跨机房，逐层写故障模型与对策；适合拓扑清晰的系统。',
    '按事故时间线组织：以一次本人真实故障/演练为主线，写发现—切换—降级—恢复—复盘；适合有真实事件素材时。',
    '按目标倒推组织：先定 SLO/错误预算，再逐项推导冗余、容量与演练投入；适合强调成本权衡时。',
  ],
  fatalMisconceptions: [
    '把「多副本/集群」等同于高可用：无健康检查、切换语义与容量余量时，副本只会一起过载级联。',
    '重试不设退避与上限：故障时重试放大流量，是级联故障的典型正反馈。',
    '双主/多活不谈脑裂与冲突处理：分区时两边并发写若无一致性协议、冲突处理与不变量保护，可能产生冲突，部分冲突无法无损恢复；例如 DynamoDB Global Tables 可用 last-writer-wins（LWW）使副本在技术上收敛，但技术收敛不等于业务语义成立——被覆盖的写仍可能违反业务不变量，须区分技术收敛与业务语义。',
    'RTO 与 RPO 混为一谈，或用备份存在代替恢复可达：没演练过的恢复不算能力。',
    '可用性只报百分比不报口径：无 SLI 定义与统计窗口的「99.99%」不可核。',
  ],
  sources: [
    {
      claim: 'SLI/SLO 与错误预算的定义与用法',
      citation: 'Beyer et al. (eds.), Site Reliability Engineering: How Google Runs Production Systems, O\'Reilly, 2016（在线版 CC BY-NC-ND 4.0）',
      locator: '第 4 章 Service Level Objectives；错误预算另见第 3 章 Embracing Risk',
      url: 'https://sre.google/sre-book/service-level-objectives/',
    },
    {
      claim: '过载与重试放大导致级联故障、需退避与限流',
      citation: '同上 SRE Book',
      locator: '第 22 章 Addressing Cascading Failures',
      url: 'https://sre.google/sre-book/addressing-cascading-failures/',
    },
    {
      claim: 'RTO/RPO 的定义（恢复时长 vs 数据恢复点）',
      citation: 'NIST SP 800-34 Rev. 1, Contingency Planning Guide for Federal Information Systems, 2010',
      locator: '业务影响分析（BIA）中 RTO/RPO 定义（PDF p.31）',
      url: 'https://nvlpubs.nist.gov/nistpubs/legacy/sp/nistspecialpublication800-34r1.pdf#page=31',
    },
    {
      claim: '多活并发写可用 LWW 使副本技术收敛，但不能保证业务不变量（被覆盖写可能违反业务语义）',
      citation: 'AWS Documentation, DynamoDB Global Tables: How It Works',
      locator: 'Conflict resolution / last-writer-wins 相关段落',
      url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/globaltables_HowItWorks.html',
    },
  ],
};

const consistency: EssayTopicRubric = {
  topic: '论分布式系统的一致性设计',
  kpSlug: 'kp-303',
  status: 'ready',
  scopeNote: null,
  trainingPrompt:
    '训练问法：结合你本人参与的一个真实系统，论述其分布式一致性设计。要求先' +
    '列出业务不变量（哪些绝不能错、哪些可暂时不一致），再区分原子性、隔离性' +
    '与可见性（读到多新）三件事，说明分区发生时的取舍（CAP 只在分区条件下' +
    '成立），然后比较所选方案（2PC/Saga/TCC/可靠消息/本地事务+对账等）的边界' +
    '与失败处理，最后给出对账与验证证据；不得把「最终一致」当作无条件保证。',
  outline: outline([
    '300 字内一段写完：系统与业务、本人角色、核心不变量、所选一致性方案与验证方式；效果只写本人真实可核的事实。',
    '业务背景：哪些跨服务/跨库操作必须一起成立，错一次的业务代价是什么（资金、库存、状态机等用本人真实场景）。',
    '明确本人负责的边界：主导/参与了哪部分一致性设计与落地，哪些依赖中间件或他人实现。',
    '问题与约束：逐条业务不变量及其容忍窗口；原子性/隔离性/可见性分别要求到什么程度；延迟、吞吐、可用性与团队运维能力约束。',
    '架构选择与权衡：在 2PC、Saga、TCC、可靠消息（本地消息表/事务消息）、单库本地事务收敛等中说明为何选此弃彼；分区时保一致还是保可用、中间状态对谁可见、补偿/回滚语义。',
    '实施与验证：幂等与去重、重试与超时、补偿失败兜底、对账（全量/增量、差错处理）、故障注入验证中间状态可收敛。',
    '反思：仍可能不一致的窗口与人工兜底、方案边界与演进方向；承认未验证项。',
  ]),
  scoringAnchors: [
    {
      key: 'abstract-background-role', title: '摘要、背景与本人职责', points: 10,
      high: '摘要自含背景/角色/不变量/方案/验证；职责边界可信、与正文一致。',
      medium: '有背景与角色，但不变量或验证缺一项，或职责边界含糊。',
      low: '摘要与正文脱节、职责夸大或看不出本人做了什么。',
    },
    {
      key: 'invariants', title: '业务不变量与一致性分级', points: 12,
      high: '不变量逐条列明并分级（强一致/可容忍窗口），原子性、隔离性、可见性三者分开讨论。',
      medium: '提到不变量但未分级，或三者概念混用但大意可辨。',
      low: '只说「保证数据一致」无不变量，或把 ACID 的 C 与 CAP 的 C 混为一谈。',
    },
    {
      key: 'scheme-tradeoff', title: '方案选择与分区取舍', points: 20,
      high: '所选方案（2PC/Saga/TCC/消息/本地事务任一）边界、失败模式与放弃项说清；CAP 只在分区条件下讨论；替代方案论证成立不扣分。',
      medium: '方案描述完整但边界/失败模式含糊，或 CAP 表述为「三选二」口号。',
      low: '方案名罗列无取舍，或宣称同时强一致、高可用且分区无损。',
    },
    {
      key: 'intermediate-state', title: '中间状态、补偿与幂等', points: 13,
      high: '中间状态对读者的可见性、补偿语义（语义撤销非物理回滚）、幂等键与重试收敛路径完整。',
      medium: '有补偿或幂等，但中间状态可见性或补偿失败处理缺失。',
      low: '以为 Saga/TCC 等于分布式原子回滚，或重试无幂等可能重复执行而不自知。',
    },
    {
      key: 'reconciliation', title: '对账与验证', points: 12,
      high: '对账口径（对象、频率、差错分级与修复）与故障注入验证齐全；结果真实或明说未验证。',
      medium: '提到对账但口径含糊，或只有正常路径测试。',
      low: '以「消息不丢所以一致」代替对账，或编造对账效果。',
    },
    {
      key: 'reflection-expression', title: '反思与表达', points: 8,
      high: '指出残余不一致窗口、人工兜底与演进边界；行文条理清晰。',
      medium: '有总结但反思泛泛，或结构松散。',
      low: '无反思，或通篇概念堆砌、与本人系统无关。',
    },
  ],
  alternatives: [
    '按不变量分级组织：强一致域→最终一致域→可丢弃域，逐级写方案；适合业务规则复杂的系统。',
    '按事务边界组织：先收敛到本地事务，再写跨边界的异步收敛与对账；适合能改数据模型的系统。',
    '按失败场景组织：超时、重复、乱序、分区、补偿失败逐个写对策；适合强调可靠性论证时。',
  ],
  fatalMisconceptions: [
    'CAP 是「平时三选二」：CAP 的取舍只在网络分区发生时被迫成立，无分区时应同时追求一致与可用。',
    '把 ACID 的一致性（不变量）与 CAP 的一致性（线性一致读）混为一谈。',
    '以为 Saga 提供隔离性：Saga 中间状态对其他事务可见，补偿是语义撤销而非物理回滚。',
    '以为可靠消息等于一致：消息不丢只解决投递，重复、乱序与业务幂等仍需处理，且仍需对账兜底。',
    '以为 2PC 无代价：经典单协调者故障时参与者可能阻塞等待（协调者单点），长事务锁占用亦是其边界；协调者状态持久化/复制会改变失效边界，不能把经典单协调者的阻塞结论无条件套到复制协调者实现。',
  ],
  sources: [
    {
      claim: 'CAP 的形式化定义与不可能结果（异步模型、分区时一致与可用不可兼得）',
      citation: 'Gilbert & Lynch, Brewer\'s Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services, ACM SIGACT News 33(2), 2002',
      locator: '§2 Formal Model（定义）、§3.1 Theorem 1（不可能结果）',
      url: 'https://doi.org/10.1145/564585.564601',
    },
    {
      claim: 'Saga 的定义、补偿语义与中间状态可见性',
      citation: 'Garcia-Molina & Salem, Sagas, ACM SIGMOD 1987',
      locator: '摘要与 §1 Introduction（定义与保证）',
      url: 'https://dl.acm.org/doi/10.1145/38714.38742',
    },
    {
      claim: '经典单协调者 2PC 的故障阻塞边界；协调者持久化/复制改变失效边界',
      citation: 'Gray & Lamport, Consensus on Transaction Commit, arXiv:cs/0408036',
      locator: '事务提交与共识、协调者故障相关段落',
      url: 'https://arxiv.org/abs/cs/0408036',
    },
  ],
};

const rag: EssayTopicRubric = {
  topic: '论检索增强生成（RAG）系统的架构设计',
  kpSlug: 'kp-322',
  status: 'ready',
  scopeNote: '热点拓展：非官方必考，不声称官方考纲或考频已证；按拓展训练使用。',
  trainingPrompt:
    '训练问法（热点拓展）：结合你本人参与或可核的真实场景，论述一个检索增强' +
    '生成（RAG）系统的架构设计。要求写清检索链路（文档接入、分块、索引、' +
    '召回、重排、上下文组装、生成、引用呈现）、权限过滤的位置、评测口径' +
    '（召回质量、回答忠实度、引用准确率、拒答策略）与延迟/成本权衡；' +
    '不得承诺消除幻觉，只能写如何降低与度量。',
  outline: outline([
    '300 字内一段写完：场景与用户、本人角色、检索链路要点、评测口径；效果只写本人真实可核的事实，无真实项目须明说为设计练习。',
    '背景：知识来源与更新频率、用户问题类型、答错的代价；为什么不用纯参数记忆或纯检索。',
    '明确本人负责的边界：主导/参与了链路中哪几段，模型与向量库等平台能力与自研部分的界线。',
    '问题与约束：文档规模与权限模型、时效要求、延迟与成本预算、合规（敏感内容、引用可追溯）；分块粒度与召回质量的矛盾。',
    '架构选择与权衡：分块策略、向量/关键词混合召回、重排、上下文预算分配、权限过滤位置（检索前过滤，或在可信边界内做检索后授权过滤——两者均为合法做法，选任一不误扣分）、拒答阈值；每项写清放弃了什么。',
    '实施与验证：离线评测集构造、召回/忠实度/引用准确率口径、线上反馈与坏例回收、索引更新与回滚；延迟与成本实测口径。',
    '反思：仍存在的幻觉与引用错误模式、数据治理短板、演进方向；承认未验证项。',
  ]),
  scoringAnchors: [
    {
      key: 'abstract-background-role', title: '摘要、背景与本人职责', points: 10,
      high: '摘要自含场景/角色/链路/评测；职责边界可信，无真实项目时明说为设计练习。',
      medium: '有场景与角色，但评测或边界缺一项。',
      low: '摘要与正文脱节，或把设想写成本人已落地效果。',
    },
    {
      key: 'retrieval-pipeline', title: '检索链路完整性', points: 12,
      high: '接入→分块→索引→召回→重排→组装→生成→引用全链路闭环，更新与删除路径齐全。',
      medium: '主链路齐全但更新/删除或引用呈现缺失。',
      low: '只有「向量库+大模型」口号，无分块与索引设计。',
    },
    {
      key: 'architecture-tradeoff', title: '分块、召回与权限权衡', points: 20,
      high: '分块粒度、混合召回、重排、上下文预算、权限过滤位置（检索前，或可信边界内检索后授权过滤）均有理由与代价；两种合法过滤位置与替代组织论证成立均不扣分。',
      medium: '手段齐全但多为罗列，权限或上下文预算含糊。',
      low: '权限无可信边界：生成后才过滤，或未经授权内容已出信任边界、进入重排/上下文/日志；或召回策略无取舍。',
    },
    {
      key: 'evaluation', title: '评测口径与拒答', points: 13,
      high: '召回质量、忠实度、引用准确率分开度量，评测集来源可信，拒答条件与阈值有依据。',
      medium: '有评测但口径混杂（如只看回答流畅度），或拒答只写结论。',
      low: '以演示样例代替评测，或宣称「无幻觉」。',
    },
    {
      key: 'latency-cost', title: '延迟、成本与实施验证', points: 12,
      high: '延迟构成（召回/重排/生成）与成本口径（索引、调用量）有预算与实测/估算标注，灰度与回滚路径齐全。',
      medium: '提到延迟或成本但无构成拆分。',
      low: '完全不谈延迟/成本，或编造性能数字。',
    },
    {
      key: 'reflection-expression', title: '反思与表达', points: 8,
      high: '指出残余幻觉/引用错误模式与数据治理短板，改进可执行；行文条理清晰。',
      medium: '有总结但反思泛泛，或结构松散。',
      low: '无反思，或通篇概念堆砌、与场景无关。',
    },
  ],
  alternatives: [
    '按链路组织：接入→索引→召回→生成→评测逐段写；适合链路完整的系统。',
    '按评测闭环组织：先定义召回/忠实度/引用口径，再倒推每段设计；适合强调可度量时。',
    '按权限与治理组织：以数据分级、权限过滤与审计为主线串联链路；适合企业知识库场景。',
  ],
  fatalMisconceptions: [
    '承诺 RAG 能消除幻觉：检索只能降低无依据生成的概率，引用与忠实度仍需度量与拒答兜底。',
    '权限过滤无可信边界：生成后才过滤，或未经授权内容已出信任边界、进入重排/上下文/日志，即已泄漏，过滤失败亦不得泄漏。合法做法有两种——检索前过滤，或在可信边界内做检索后授权过滤（未授权内容不出信任边界、不进入重排/上下文/日志）；两种均不误扣分。',
    '分块越小越好/越大越好：粒度同时影响召回精度、上下文完整性与成本，须按文档结构取舍。',
    '只评回答流畅度：不测召回与引用准确率，无法定位错误来自检索还是生成。',
    '索引只建不管更新：文档变更/删除不回滚索引，答案会引用已失效内容。',
  ],
  sources: [
    {
      claim: 'RAG 的原始定义：参数记忆+非参数记忆（稠密向量索引）与检索器/生成器两组件',
      citation: 'Lewis et al., Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks, NeurIPS 2020（arXiv:2005.11401）',
      locator: '§2.1 Models（RAG-Sequence 与 RAG-Token 均在此节；§2.2 为 DPR 检索器、§2.3 为 BART 生成器）',
      url: 'https://proceedings.neurips.cc/paper_files/paper/2020/file/6b493230205f780e1bc26945df7481e5-Paper.pdf#page=3',
    },
    {
      claim: '向量检索可结合过滤做授权范围限定；检索后授权过滤须在可信边界内、未授权内容不外泄',
      citation: 'Microsoft Azure AI Search Documentation, Vector Search Filters',
      locator: '过滤与向量检索结合的相关段落',
      url: 'https://learn.microsoft.com/en-us/azure/search/vector-search-filters',
    },
  ],
};

/**
 * 与 ESSAY_TOPICS 同序的 12 条：3 条 ready + 9 条 pending。
 * topic 字符串与 exam.ts 的 ESSAY_TOPICS 逐字一致，由专属测试锁定防漂移。
 */
export const ESSAY_TOPIC_RUBRICS: EssayTopicRubric[] = [
  highAvailability,
  consistency,
  pending('论微服务架构的拆分与治理'),
  pending('论系统性能优化的方法与实践'),
  pending('论数据架构设计与数据治理'),
  pending('论云原生架构的落地实践'),
  pending('论系统安全架构设计'),
  pending('论架构演进与遗留系统改造'),
  pending('论大模型应用中的幻觉治理'),
  rag,
  pending('论数据湖与湖仓一体架构设计'),
  pending('论智能运维（AIOps）体系的构建'),
];

/** 按 topic 精确匹配；历史/未知 topic 返回 null，调用方保留原文不强制变更。 */
export function essayRubricForTopic(topic: string): EssayTopicRubric | null {
  return ESSAY_TOPIC_RUBRICS.find((r) => r.topic === topic) ?? null;
}
