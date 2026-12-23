// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.

/**
 * #142 论文主题级训练 rubric（自编练习辅助，非官方评分标准）。
 *
 * - 与 ESSAY_TOPICS 一一对应、同序（由专属测试锁定）；历史 topic 字符串不变。
 * - 第一批三个样板：高可用（kp-309）、分布式一致性（kp-303）、
 *   RAG（kp-322，热点拓展，非官方必考）；第二批（#154）新增微服务拆分与治理
 *   （kp-317）、性能优化（kp-310）、安全架构（kp-311）；第三批（#162）新增
 *   数据架构与数据治理（kp-206）、云原生落地（kp-308）、架构演进与遗留改造
 *   （kp-314）；其余 3 主题如实标 pending「待补充」。
 * - 75 分锚为本站自编练习自评口径，不代表官方评分；不因选择了与示例不同的
 *   合理架构而扣分——只看论证是否闭环、约束与权衡是否说清。
 * - 提纲一律要求填本人真实经历；无本人项目须明说为设计练习；本站不提供、
 *   不暗示任何虚构项目/规模/效果。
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

const microservices: EssayTopicRubric = {
  topic: '论微服务架构的拆分与治理',
  kpSlug: 'kp-317',
  status: 'ready',
  scopeNote: '主关联 kp-317；论述跨服务一致性与治理时可引用 kp-303、kp-605，不改变本主题主关联。',
  trainingPrompt:
    '训练问法：结合你本人参与的一个真实系统，论述微服务架构的拆分与治理；没有本人项目时须明说为设计练习，' +
    '不得虚构经历、规模或效果数字。要求先论证为何拆（或为何不拆）：以 DDD 限界上下文与业务能力划边界，' +
    '结合粒度与团队所有权；再写清数据所有权与事务边界、同步/异步通信取舍、服务发现与契约演进、' +
    '超时/退避/熔断/幂等与可观测性治理，最后给出迁移与验证证据。本锚为本站自编自评、非官方评分；' +
    '模块化单体等合理替代组织论证成立不扣分，不得靠术语罗列得分。',
  outline: outline([
    '300 字内一段写完：系统与业务、本人角色、拆分动因与边界结论、治理要点与验证方式；无本人项目明说为设计练习，效果只写真实可核事实。',
    '背景：业务变化频率、团队规模与协作痛点、现架构（单体/模块化单体/已有服务）的真实问题；拆分要解决什么、不解决什么。',
    '明确本人负责的边界：主导/参与了哪几个限界上下文的划分、契约或治理落地，哪些是平台或他人能力。',
    '问题与约束：一致性与事务边界、延迟与可用性、数据所有权、团队认知负荷与运维能力、合规约束；小规模强一致场景为何可能不拆。',
    '架构选择与权衡：限界上下文与聚合边界、粒度（过细的分布式单体 vs 过粗的耦合）、每服务独占数据与跨服务事务（Saga/可靠消息/本地事务收敛）、同步查询 vs 异步事件、服务发现、API/事件契约版本演进与兼容策略；每项写清放弃了什么。',
    '实施与验证：绞杀式迁移或增量拆分、契约测试与兼容性检查、超时预算/退避/熔断/幂等键的故障注入、链路追踪/指标/日志如何定位跨服务问题、回滚路径。',
    '反思：边界划错的信号（频繁跨服务联表、同步链过长、共同变更）、合并或再拆的判据、治理成本；承认未验证项。',
  ]),
  scoringAnchors: [
    {
      key: 'abstract-background-role', title: '摘要、背景与本人职责', points: 10,
      high: '摘要自含背景/角色/拆分结论/治理/验证；职责边界可信，无本人项目时明说为设计练习。',
      medium: '有背景与角色，但拆分动因或验证缺一项，或职责边界含糊。',
      low: '摘要与正文脱节、把设想写成本人已落地，或看不出本人做了什么。',
    },
    {
      key: 'boundary-granularity', title: '限界上下文、粒度与团队所有权', points: 12,
      high: '以业务能力与限界上下文（统一语言、上下文映射）划界，粒度与团队所有权/认知负荷匹配，并论证为何不更细或更粗；论证成立的模块化单体同样可得高档。',
      medium: '按业务模块划界但限界上下文只提名词，粒度与团队关系含糊。',
      low: '按技术分层或数据表机械拆分（一表一服务），或断言微服务必选、越细越好。',
    },
    {
      key: 'data-transaction-communication', title: '数据所有权、事务边界与通信取舍', points: 20,
      high: '每服务独占其数据（共用物理实例但隔离 schema/表与独占访问可以成立，共用同一套表则耦合）、跨服务事务边界与一致性分级说清；同步/异步按耦合与时效取舍，at-least-once 投递配幂等/去重而非宣称业务恰好一次；替代组织论证成立不扣分。',
      medium: '提到独立数据库与异步消息，但事务边界、重复投递或同步链耦合含糊。',
      low: '多服务共用同一套表直接读写，或跨服务重试无幂等导致重复扣款而不自知，或宣称消息中间件保证业务恰好一次。',
    },
    {
      key: 'discovery-contract-governance', title: '服务发现、契约演进与运行治理', points: 13,
      high: '服务发现/注册与健康语义、API 与事件契约的版本兼容与弃用路径、超时预算、退避、熔断、限流与幂等形成闭环。',
      medium: '有注册中心与网关名词，但契约演进或超时/熔断参数依据缺失。',
      low: '只有组件清单（注册中心+网关+配置中心），无契约兼容与故障治理语义。',
    },
    {
      key: 'migration-observability-validation', title: '迁移、可观测性与验证', points: 12,
      high: '增量迁移与回滚路径、契约测试、故障注入（超时/重复/乱序）与链路追踪/指标/日志定位证据齐全；结果真实或明说未验证。',
      medium: '有监控与灰度，但无契约测试或故障注入，或只写结论无观测口径。',
      low: '以「拆完上线稳定」代替验证，或编造拆分收益数字。',
    },
    {
      key: 'reflection-expression', title: '反思与表达', points: 8,
      high: '指出边界误判信号、分布式复杂度成本与再合并/再拆分判据；行文条理清晰。',
      medium: '有总结但反思泛泛，或结构松散。',
      low: '无反思，或通篇术语堆砌、与本人系统无关。',
    },
  ],
  alternatives: [
    '按限界上下文组织：核心域→支撑域→通用域逐个写边界、数据所有权与契约；适合领域复杂、团队多时，前提是已做领域分析而非照组织架构图拆。',
    '按演进路径组织：模块化单体→抽取首个服务→治理补齐→再评估拆分；适合小规模或强一致场景，前提是模块边界与数据访问已隔离、拆分有明确触发条件，结论可以是不拆。',
    '按治理问题组织：契约演进、故障治理、可观测性、数据一致性逐项写；适合已有服务群、痛点在治理而非拆分时。',
  ],
  fatalMisconceptions: [
    '微服务必选、拆得越细越先进：小规模、强一致、团队小的系统，模块化单体往往更合适；过细拆分得到的是分布式单体，同步链与运维成本全付、独立演进收益没有。',
    '多服务共用同一套表还称独立演进：共享表/schema 使变更须跨服务协调、无法独立部署演进；但共用同一物理数据库实例、各自隔离 schema/表且独占访问，不等于共享表耦合，须区分。',
    '跨服务重试不设幂等：超时后重试扣款类操作、无幂等键与去重，会重复扣款；重试必须与幂等、退避和上限一起设计。',
    '把 at-least-once 投递等同于业务恰好一次：投递语义只保证至少到达，重复与乱序仍会发生，业务恰好一次靠幂等键、去重与状态机收敛实现，不能靠中间件口号。',
    '只拆代码不拆数据与所有权：服务边界与团队所有权、数据所有权不一致时，联表查询与共同变更会把耦合原样保留。',
    '契约只加不兼容：字段删除、语义变更不做版本与兼容期管理，消费者被迫同步升级，独立部署失效。',
  ],
  sources: [
    {
      claim: '以 DDD 限界上下文与业务能力划服务边界、团队所有权与边界对齐（Conway 定律的主动运用）',
      citation: 'Microsoft Azure Architecture Center, Use Domain Analysis to Model Microservices',
      locator: 'Introduction（业务能力/松耦合高内聚）；Analyze the domain（团队所有权对齐）；Define bounded contexts（限界上下文与上下文映射）',
      url: 'https://learn.microsoft.com/en-us/azure/architecture/microservices/model/domain-analysis',
    },
    {
      claim: '每服务独占数据、共享表/schema 造成耦合；共用物理数据库服务器本身可以安全，问题在共享 schema 与同一套表',
      citation: 'Microsoft Azure Architecture Center, Data Considerations for Microservices',
      locator: '开篇数据所有权规则与 Note（可共用物理服务器、不可共享 schema/表）；Approaches to managing data（一致性分级与事务模式）',
      url: 'https://learn.microsoft.com/en-us/azure/architecture/microservices/design/data-considerations',
    },
    {
      claim: '熔断与重试分工：持续失败时快速失败、半开探活，避免重试放大与资源耗尽，并须可观测',
      citation: 'Microsoft Azure Architecture Center, Circuit Breaker Pattern',
      locator: 'Context and problem；Solution（Closed/Open/Half-Open 状态机）；Problems and considerations 的 Monitoring 一项',
      url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker',
    },
  ],
};

const performance: EssayTopicRubric = {
  topic: '论系统性能优化的方法与实践',
  kpSlug: 'kp-310',
  status: 'ready',
  scopeNote: null,
  trainingPrompt:
    '训练问法：结合你本人参与的一个真实系统，论述系统性能优化的方法与实践；没有本人项目时须明说为设计练习，' +
    '不得虚构经历、规模或效果数字。要求先建立负载模型与 SLI（p95/p99 尾延迟、吞吐、错误率、资源利用与预算），' +
    '再以测量定位瓶颈（而非猜测），然后写清优化手段的取舍、与基线的对照验证、容量与峰值压测及回滚；' +
    '本锚为本站自编自评、非官方评分，合理替代组织论证成立不扣分，不得靠术语罗列得分。',
  outline: outline([
    '300 字内一段写完：系统与业务、本人角色、性能问题与目标口径、定位与优化结论、验证方式；无本人项目明说为设计练习，数字只写真实可核或明标目标/估算。',
    '背景：用户感知到的慢或容量不足发生在哪条关键路径、业务代价（超时、排队、峰值不可用）与发生条件。',
    '明确本人负责的边界：主导/参与了哪段测量、定位或优化，哪些依赖平台、DBA 或他人。',
    '问题与约束：负载模型（请求构成、读写比、热点分布、峰值形态）、SLI/SLO（p95/p99、吞吐、错误率、资源与成本预算）、一致性与正确性不可牺牲项。',
    '架构选择与权衡：先测量定位（链路追踪、剖面、排队点与热点）再选手段——算法/索引/查询、缓存及其一致性代价、异步化改变响应路径后的积压与失败处理、扩容与限流降级；每项写清放弃了什么。',
    '实施与验证：对照基线同负载复测、峰值与过载压测、灰度与回滚触发条件、线上 SLI 与资源观测；容量结论注明负载模型前提。',
    '反思：尾延迟与热点残余、优化的边际收益与成本、容量模型失效信号；承认未验证项。',
  ]),
  scoringAnchors: [
    {
      key: 'abstract-background-role', title: '摘要、背景与本人职责', points: 10,
      high: '摘要自含背景/角色/问题口径/结论/验证；职责边界可信，无本人项目时明说为设计练习。',
      medium: '有背景与角色，但目标口径或验证缺一项，或职责边界含糊。',
      low: '摘要与正文脱节、把设想写成本人已达成效果，或看不出本人做了什么。',
    },
    {
      key: 'load-model-sli', title: '负载模型与 SLI/SLO 口径', points: 12,
      high: '负载模型含请求构成/读写比/热点/峰值形态；SLI 含 p95/p99、吞吐、错误率、资源与预算且口径可核，平均值不冒充尾延迟。',
      medium: '给了 QPS 或平均响应时间，但构成、尾延迟或预算不全。',
      low: '只报平均延迟或单机 QPS 就推导总容量，或目标无度量口径。',
    },
    {
      key: 'measure-locate-optimize', title: '测量定位与优化取舍', points: 20,
      high: '先测量定位瓶颈（排队、热点、锁、IO/CPU）再优化，手段与证据对应；缓存写清一致性与失效代价，异步写清积压/失败/背压；替代组织论证成立不扣分。',
      medium: '手段齐全但定位证据弱，或缓存/异步只写收益不写代价。',
      low: '无测量先上缓存/扩容/改参数的猜测式优化，或宣称加缓存保证一致、异步消除失败。',
    },
    {
      key: 'baseline-capacity', title: '基线对照、容量与峰值验证', points: 13,
      high: '同负载对照基线复测，峰值与过载行为（限流/降级/排队）实测，容量结论绑定负载模型与资源口径；吞吐上升但 p99 超 SLO 判为未达标。',
      medium: '有压测但负载模型与线上不一致，或只看吞吐不看尾延迟与错误率。',
      low: '以单机 QPS 线性外推总容量，忽视热点 SKU 锁竞争与读写差异使 TPS 预测失真。',
    },
    {
      key: 'rollout-rollback-observability', title: '上线、回滚与观测', points: 12,
      high: '灰度、回滚触发条件与线上 SLI/资源/积压观测齐全，优化可逆；结果真实或明说未验证。',
      medium: '有监控但无回滚判据，或观测只看机器指标不看用户 SLI。',
      low: '全量上线无回滚，或以「上线后变快了」代替对照验证。',
    },
    {
      key: 'reflection-expression', title: '反思与表达', points: 8,
      high: '指出尾延迟/热点残余、成本边界与容量模型失效信号，改进可执行；行文条理清晰。',
      medium: '有总结但反思泛泛，或结构松散。',
      low: '无反思，或通篇术语堆砌、与本人系统无关。',
    },
  ],
  alternatives: [
    '按瓶颈类型组织：CPU/IO/锁与排队/网络与依赖逐类写测量证据与对策；适合定位证据充分时，前提是每类都有观测数据而非猜测。',
    '按关键路径组织：沿一条用户请求链路逐段写延迟构成与优化；适合尾延迟问题，前提是能给出分段耗时口径。',
    '按容量规划组织：负载模型→资源口径→峰值压测→限流降级与扩容判据；适合大促/峰值场景，前提是负载构成可估计且注明失效条件。',
  ],
  fatalMisconceptions: [
    '只看平均延迟与吞吐：平均掩盖长尾，吞吐上升但 p99 超 SLO 仍是未达标，用户感知由尾延迟与错误率决定。',
    '单机 QPS 线性外推总容量：请求成本随构成变化，热点 SKU 的锁竞争、读写比例与数据倾斜都会使 TPS 预测失真，容量须按资源与负载模型实测。',
    '加缓存就保证一致：缓存引入失效窗口与击穿/雪崩风险，一致性靠失效策略、回源与兜底设计，不靠缓存本身。',
    '异步化消除性能问题：异步只改变响应路径，总工作量不减，积压、失败重试与背压不分析，问题只是从超时变成队列爆炸。',
    '无测量先优化：不定位排队点与热点就扩容/加缓存/调参数，可能优化的不是瓶颈，还掩盖真实问题。',
    '压测负载与线上构成无关：用均匀无热点流量压出的容量，遇到真实热点与读写混合即失效。',
  ],
  sources: [
    {
      claim: 'SLI 须用分布与百分位而非平均，平均掩盖尾延迟；吞吐/延迟/错误率等 SLI 口径',
      citation: 'Beyer et al. (eds.), Site Reliability Engineering, O\'Reilly, 2016（在线版 CC BY-NC-ND 4.0）',
      locator: '第 4 章 Service Level Objectives：Service Level Terminology 与 Indicators in Practice（图 4-1 百分位）',
      url: 'https://sre.google/sre-book/service-level-objectives/',
    },
    {
      claim: '以 QPS 建模容量是坏指标，请求成本随构成变化，容量应按资源实测；过载须降级/限流',
      citation: '同上 SRE Book',
      locator: '第 21 章 Handling Overload：The Pitfalls of "Queries per Second" 与 Handling Overload 开篇',
      url: 'https://sre.google/sre-book/handling-overload/',
    },
    {
      claim: '容量规划用负载测试确立资源—容量比、按峰值与故障余量配置，渐进发布与先回滚',
      citation: '同上 SRE Book',
      locator: '附录 B A Collection of Best Practices for Production Services：Capacity Planning、Progressive Rollouts、Overloads and Failure',
      url: 'https://sre.google/sre-book/service-best-practices/',
    },
  ],
};

const security: EssayTopicRubric = {
  topic: '论系统安全架构设计',
  kpSlug: 'kp-311',
  status: 'ready',
  scopeNote: null,
  trainingPrompt:
    '训练问法：结合你本人参与的一个真实系统，论述系统安全架构设计；没有本人项目时须明说为设计练习，' +
    '不得虚构经历、规模或效果数字。要求先清点资产并做威胁模型、划信任边界与权限矩阵，再区分认证与授权' +
    '（对象级最小权限、持续评估），写清传输与存储加密、密钥生命周期与审计，最后权衡隔离、延迟、误拒与' +
    '恢复并给出验证证据；本锚为本站自编自评、非官方评分，合理替代组织论证成立不扣分，不得靠术语罗列得分。',
  outline: outline([
    '300 字内一段写完：系统与业务、本人角色、保护对象与主要威胁、核心控制与验证方式；无本人项目明说为设计练习，效果只写真实可核事实。',
    '背景：资产（数据、账号、资金、可用性）与失效代价、攻击面（外部、内部、供应链）与合规约束。',
    '明确本人负责的边界：主导/参与了哪部分威胁建模、权限或密钥设计，哪些依赖平台/安全团队。',
    '问题与约束：威胁模型（主体、入口、信任边界、滥用路径）、权限矩阵（主体×资源×操作）、可用性与误拒容忍、延迟与运维成本预算。',
    '架构选择与权衡：认证（身份与设备）与授权（对象级、最小权限、默认拒绝、持续评估）分开设计；TLS 与存储加密的覆盖范围、密钥生成/分发/轮换/撤销/销毁与审计；隔离粒度与延迟/误拒/恢复的权衡；每项写清放弃了什么。',
    '实施与验证：越权与滥用用例测试、权限变更与回收演练、密钥轮换与泄露处置演练、审计日志可追溯性、灰度与回滚（不回滚到不安全状态）。',
    '反思：残余风险与接受理由、误拒与可用性代价、威胁模型更新机制；承认未验证项。',
  ]),
  scoringAnchors: [
    {
      key: 'abstract-background-role', title: '摘要、背景与本人职责', points: 10,
      high: '摘要自含背景/角色/资产威胁/控制/验证；职责边界可信，无本人项目时明说为设计练习。',
      medium: '有背景与角色，但资产/威胁或验证缺一项，或职责边界含糊。',
      low: '摘要与正文脱节、把设想写成本人已落地，或看不出本人做了什么。',
    },
    {
      key: 'assets-threat-boundary', title: '资产、威胁模型与信任边界', points: 12,
      high: '资产分级、威胁模型覆盖外部与内部滥用路径，信任边界与数据流对应，控制与威胁逐项映射。',
      medium: '列了威胁名词但与本系统资产/边界对应弱。',
      low: '无资产与威胁模型，直接罗列安全产品与算法名词。',
    },
    {
      key: 'authn-authz-least-privilege', title: '认证、授权与最小权限', points: 20,
      high: '认证≠授权分开论证；授权到对象级（本人资源/关系/属性）、默认拒绝、最小权限并持续评估与回收；内网已认证用户访问他人资源仍须对象级授权；替代组织论证成立不扣分。',
      medium: '有 RBAC 与登录校验，但对象级授权、默认拒绝或权限回收含糊。',
      low: '登录即放行、只验角色不验对象归属，或以内网可信代替授权。',
    },
    {
      key: 'crypto-key-audit', title: '加密、密钥生命周期与审计', points: 13,
      high: 'TLS/存储加密覆盖范围与终止点说清（TLS 终止后服务间仍须认证授权）；密钥生成/存储/轮换/撤销/销毁与审计日志（谁、何时、对何资源、结果）闭环。',
      medium: '提到 HTTPS 与加密存储，但密钥轮换/撤销或审计口径缺失。',
      low: '宣称上了 TLS/加密即安全，或密钥硬编码/永不轮换而不自知。',
    },
    {
      key: 'tradeoff-validation', title: '权衡、验证与恢复', points: 12,
      high: '隔离粒度与延迟、误拒、恢复路径权衡有判据；越权测试、权限回收与密钥泄露演练证据齐全，结果真实或明说未验证。',
      medium: '有渗透/扫描结论但无越权用例或恢复演练，或权衡只写一面。',
      low: '以「通过等保/扫描无高危」代替架构验证，或编造安全效果。',
    },
    {
      key: 'reflection-expression', title: '反思与表达', points: 8,
      high: '指出残余风险、接受理由与威胁模型更新机制，改进可执行；行文条理清晰。',
      medium: '有总结但反思泛泛，或结构松散。',
      low: '无反思，或通篇术语堆砌、与本人系统无关。',
    },
  ],
  alternatives: [
    '按信任边界组织：外部接入→应用服务→数据层逐边界写认证、授权与审计；适合边界清晰的系统，前提是数据流已摸清。',
    '按威胁路径组织：账号盗用、越权访问、数据泄漏、滥用与拒绝服务逐条写控制与验证；适合威胁素材真实时，前提是每条路径落到本系统入口。',
    '按身份与权限生命周期组织：入职/授权→持续评估→变更回收→审计追溯；适合内部系统与权限治理为主时，前提是主体与资源清单完整。',
  ],
  fatalMisconceptions: [
    '认证等于授权：登录成功只证明身份，访问他人资源仍须对象级授权；内网已认证用户越权读他人数据是典型水平越权，不因在内网而合规。',
    '上了 TLS/加密就是安全：TLS 只保护传输段，TLS 终止后服务间未认证未授权仍不合规；加密不解决越权、注入与密钥管理问题。',
    '零信任等于每包重新登录或买一套产品：零信任是无隐式信任、按会话与上下文持续认证授权的原则与架构，不是逐包登录仪式，也不是单一产品采购。',
    '权限只授不收：角色与权限不持续评估、不回收，权限蔓延使最小权限失效，离职/转岗后残留权限是真实入口。',
    '密钥永不轮换、硬编码进代码：密钥生命周期（生成、存储、轮换、撤销、销毁）缺失时，一次泄漏即长期有效且无法止损。',
    '审计日志可有可无：无完整审计则越权与滥用不可追溯、不可归因，事后无法判定影响范围。',
  ],
  sources: [
    {
      claim: '零信任无隐式信任（不因网络位置或资产归属而信任），认证与授权是会话建立前的离散功能，持续评估风险',
      citation: 'Rose et al., NIST SP 800-207, Zero Trust Architecture, 2020',
      locator: '摘要与 §1 Introduction（无隐式信任、持续分析评估）；§2.1 Tenets of Zero Trust（逐会话授权等信条）；§7.3 迁移步骤（识别主体/资产/风险）',
      url: 'https://csrc.nist.gov/pubs/sp/800/207/final',
    },
    {
      claim: '授权与认证的区别、最小权限、默认拒绝、每请求校验与对象级（水平）越权风险',
      citation: 'OWASP Cheat Sheet Series, Authorization Cheat Sheet',
      locator: 'Introduction（认证≠授权、水平越权）；Recommendations 的 Enforce Least Privileges、Deny by Default、Validate the Permissions on Every Request',
      url: 'https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html',
    },
    {
      claim: '威胁建模须建模数据流与信任边界、识别威胁并验证缓解，且持续维护而非一次性',
      citation: 'OWASP Cheat Sheet Series, Threat Modeling Cheat Sheet',
      locator: 'Overview（四问）；Addressing Each Question 的 System Modeling、Threat Identification、Response and Mitigations、Review and Validation',
      url: 'https://cheatsheetseries.owasp.org/cheatsheets/Threat_Modeling_Cheat_Sheet.html',
    },
  ],
};


const dataGovernance: EssayTopicRubric = {
  topic: '论数据架构设计与数据治理',
  kpSlug: 'kp-206',
  status: 'ready',
  scopeNote: '主关联 kp-206；论述建模与存储选型时可引用 kp-201、kp-204、kp-205，不改变本主题主关联。',
  trainingPrompt:
    '训练问法：结合你本人参与的一个真实系统，论述数据架构设计与数据治理；没有本人项目时须明说为设计练习，' +
    '不得虚构经历、规模或效果数字。要求先划业务数据域并明确治理 owner，再区分事务与分析两类负载及建模取舍，' +
    '然后写清数据质量规则、血缘、分类分级与权限、数据生命周期、跨系统一致性与对账，最后给出验证证据；' +
    '本锚为本站自编自评、非官方评分，集中式或联邦式治理、湖仓或数仓等合理替代论证成立不扣分，不得靠工具与术语罗列得分。',
  outline: outline([
    '300 字内一段写完：系统与业务、本人角色、数据域与治理结论、核心控制与验证方式；无本人项目明说为设计练习，效果只写真实可核事实。',
    '背景：数据从哪些业务系统来、被谁消费（报表、风控、运营、模型），当前痛点是口径不一、质量不可信、权限失控还是时效不足；用本人真实约束，不借用示例数字。',
    '明确本人负责的边界：主导/参与了哪个数据域的建模、质量规则、权限或生命周期落地，哪些是平台或业务方能力，治理 owner 与数据 steward 分别是谁。',
    '问题与约束：业务数据域划分与责任边界、事务（OLTP）与分析（OLAP）负载差异、时效与一致性要求、敏感数据分类与合规、保留与删除义务、成本预算。',
    '架构选择与权衡：建模（业务库规范化、分析维度建模或湖仓分层任选并说明为何）、集成方式（批处理/CDC/流式）与模式演进、质量规则与血缘、权限（行列级、最小权限）与脱敏分工、生命周期（归档、保留、删除及派生数据）；每项写清放弃了什么。',
    '实施与验证：质量检查如何进流水线并拦截或告警、血缘影响分析、对账与回补重放、权限审计与越权用例、删除在备份与派生层是否生效；结果真实或明说未验证。',
    '反思：口径与责任仍不清的数据域、质量与时效的再平衡、治理成本与业务自助的边界；承认未验证项。',
  ]),
  scoringAnchors: [
    {
      key: 'abstract-background-role', title: '摘要、背景与本人职责', points: 10,
      high: '摘要自含背景/角色/数据域与治理结论/验证；职责与治理 owner 边界可信，无本人项目时明说为设计练习。',
      medium: '有背景与角色，但数据域、owner 或验证缺一项，或职责边界含糊。',
      low: '摘要与正文脱节、把设想写成本人已落地，或看不出本人做了什么。',
    },
    {
      key: 'data-domain-modeling', title: '业务数据域、事务/分析区分与建模', points: 12,
      high: '按业务责任划数据域并指定 owner（域不按存储技术划分）；事务与分析负载分开论证（访问模式、隔离与时效），建模选择与消费方式对应；满足约束的集中式或联邦治理、数仓或湖仓均可得高档，湖仓不是唯一方案。',
      medium: '有分层与建模名词，但数据域责任、事务/分析差异或模型与消费的对应含糊。',
      low: '只采购数据湖/目录工具就宣称完成治理，或断言湖仓为唯一方案，或不区分负载把分析扫描直接压到交易库且无隔离论证。',
    },
    {
      key: 'quality-lineage-access-lifecycle', title: '质量、血缘、权限与生命周期治理', points: 20,
      high: '质量规则落到完整性/唯一性/一致性/时效等可执行检查并有责任人；血缘覆盖来源—加工—消费可做影响分析；分类分级后以行列级最小权限与审计控访问，脱敏只是降低暴露的补充手段、不能替代权限；生命周期含保留、归档、删除及备份与派生数据的处置；替代组织论证成立不扣分。',
      medium: '提到质量、血缘与权限，但规则不可执行、责任人缺失，或生命周期只写保留不写删除。',
      low: '只有数据湖/目录工具清单却无质量规则及责任人，或以脱敏代替权限（脱敏后仍人人可查、用途不受控），或删除只删主表不管派生与备份。',
    },
    {
      key: 'cross-system-consistency', title: '跨系统一致性与集成', points: 13,
      high: '集成方式与时效/一致性分级对应，迟到、重复、乱序与模式演进有幂等、版本与回补处理，跨系统以对账（总量/抽样/校验和）发现并修复差异，源头事务边界说清。',
      medium: '有 ETL/CDC 管道，但重复、迟到或模式变更处理含糊，无对账口径。',
      low: '宣称实时 ETL 天然保证端到端数据一致，或管道成功即数据正确、无对账与修复路径。',
    },
    {
      key: 'validation-audit', title: '实施验证与审计', points: 12,
      high: '质量检查在流水线中拦截或告警并可追溯到责任人，血缘影响分析、权限审计与越权用例、对账报告、回补重放与删除生效验证齐全；结果真实或明说未验证。',
      medium: '有监控与报表，但质量拦截、权限审计或对账证据缺一项。',
      low: '以「上了平台数据就可信」代替验证，或编造质量提升数字。',
    },
    {
      key: 'reflection-expression', title: '反思与表达', points: 8,
      high: '指出责任未清的数据域、治理成本与业务自助边界、口径演进机制，改进可执行；行文条理清晰。',
      medium: '有总结但反思泛泛，或结构松散。',
      low: '无反思，或通篇工具与术语堆砌、与本人系统无关。',
    },
  ],
  alternatives: [
    '按业务数据域组织（联邦治理）：逐域写 owner、数据产品、质量与权限，中央只定政策与共享平台护栏；适合多业务线、域自治强时，前提是每域有能拍板的 owner 而非只挂名。',
    '按数据流组织：源系统→集成加工→数据服务/消费逐段写建模、一致性、血缘与对账；适合痛点在管道与口径时，前提是来源与消费清单完整、血缘可追。',
    '按治理控制组织（集中式）：质量、权限、生命周期、审计逐项写规则与责任人；适合规模较小、合规要求统一时，前提是中央团队有足够人力持续运营，结论可以是不建湖仓。',
  ],
  fatalMisconceptions: [
    '只采购数据湖/目录工具却无质量规则及责任人不成立：工具只提供登记与发现能力，没有可执行的质量规则、口径定义与负责修复的 owner，入湖的仍是不可信数据。',
    '脱敏能替代权限：脱敏降低字段暴露，但谁能查、查哪些行、用于什么目的仍须行列级权限、最小权限与审计控制；脱敏数据仍可能被关联重识别，不能人人可查。',
    '实时 ETL 天然保证端到端数据一致：实时只缩短时延，迟到、重复、乱序、模式漂移与源头事务边界仍会造成差异，一致性靠幂等、版本、对账与回补收敛。',
    '湖仓是唯一方案、全部入湖即治理：满足约束的集中式数仓、联邦治理或保留业务库只读副本都可成立；无分层、无口径地全量入湖只是把数据沼泽搬了家。',
    '事务与分析一套模型通吃：OLTP 的点查小事务与 OLAP 的大扫描聚合访问模式不同，不做隔离与建模区分会互相拖垮；小规模共存须给出隔离与容量论证。',
    '质量靠报表端事后清洗：源头无约束、加工无检查，错误已扩散到全部下游；质量规则须尽量前移到生产与入仓环节并明确责任人。',
  ],
  sources: [
    {
      claim: '联邦运营模型：组织级政策与数据域问责结合，数据域按业务责任而非存储技术划分，每域指定一名 senior owner，中央负责跨域一致的政策与共享能力',
      citation: 'Microsoft Cloud Adoption Framework, Planning for a unified data platform',
      locator: '§1 Operating model；§1.1 Data domains（Data domain formation 与 Data ownership）；§1.2 Central responsibility',
      url: 'https://learn.microsoft.com/en-us/azure/cloud-adoption-framework/data/planning-unified-data-platform?tabs=conceptual',
    },
    {
      claim: '质量检查、表/列级血缘与数据 steward 维护元数据是治理能力；访问控制（IAM、行列级）与数据脱敏是并列的不同能力，脱敏不等于授权',
      citation: 'Google Cloud Documentation, Introduction to data governance in BigQuery',
      locator: 'Curation and data stewardship（Data quality、Data lineage）；Security and access control（IAM、Column-level/Row-level access controls、Data masking 分列）',
      url: 'https://docs.cloud.google.com/bigquery/docs/data-governance',
    },
    {
      claim: '事务处理与分析是不同访问模式（OLTP 点查小更新 vs OLAP 大扫描聚合），分析侧用数仓与维度建模（星型/雪花）承接，ETL 把交易数据转成分析友好模式',
      citation: 'Kleppmann, Designing Data-Intensive Applications, O’Reilly, 2017',
      locator: '第 3 章 Storage and Retrieval：Transaction Processing or Analytics?、Data Warehousing、Stars and Snowflakes: Schemas for Analytics',
      url: 'https://dataintensive.net/',
    },
  ],
};

const cloudNative: EssayTopicRubric = {
  topic: '论云原生架构的落地实践',
  kpSlug: 'kp-308',
  status: 'ready',
  scopeNote: null,
  trainingPrompt:
    '训练问法：结合你本人参与的一个真实系统，论述云原生架构的落地实践；没有本人项目时须明说为设计练习，' +
    '不得虚构经历、规模或效果数字。要求先论证为何采用（或不采用）容器与编排，再写清声明式部署、资源请求/限制、' +
    '健康探针、滚动发布与回滚、状态服务与持久化、可观测性及弹性成本边界，最后给出验证证据；本锚为本站自编自评、' +
    '非官方评分，合理 VM、模块化单体等不盲目上微服务的替代论证成立不扣分，不得靠组件罗列得分。',
  outline: outline([
    '300 字内一段写完：系统与业务、本人角色、云原生落地结论（采用什么、不采用什么及为何）、核心运行治理与验证方式；无本人项目明说为设计练习。',
    '背景：原部署方式的真实痛点（发布慢、扩容靠人工、环境不一致、故障恢复慢）与业务代价；团队运维能力与规模约束。',
    '明确本人负责的边界：主导/参与了镜像与编排、发布流水线、探针与资源配置、状态服务改造中的哪部分，哪些是平台团队或云厂商托管能力。',
    '问题与约束：可用性与发布频率目标、状态与数据持久化要求、资源与成本预算、合规与网络约束；哪些工作负载不适合容器化或编排。',
    '架构选择与权衡：容器镜像不可变与声明式期望状态、编排调度、资源 requests/limits 的语义与取值依据、startup/liveness/readiness 探针分工、滚动发布与回滚、状态服务（StatefulSet/PV/托管数据库）与备份恢复、配置与密钥管理；每项写清放弃了什么。',
    '实施与验证：灰度与回滚演练、节点故障与 Pod 驱逐演练、扩缩容与过载压测、备份恢复实测、可观测性（指标/日志/链路）定位证据与成本观测。',
    '反思：编排复杂度与收益是否匹配、仍存在的状态与成本风险、哪些部分应退回更简单形态；承认未验证项。',
  ]),
  scoringAnchors: [
    {
      key: 'abstract-background-role', title: '摘要、背景与本人职责', points: 10,
      high: '摘要自含背景/角色/落地结论/验证；职责边界可信，无本人项目时明说为设计练习。',
      medium: '有背景与角色，但采用理由或验证缺一项，或职责边界含糊。',
      low: '摘要与正文脱节、把设想写成本人已落地，或看不出本人做了什么。',
    },
    {
      key: 'adoption-boundary', title: '容器编排采用边界与声明式部署', points: 12,
      high: '以发布、扩缩、恢复等具体问题论证采用容器与编排的范围，镜像不可变、声明式期望状态与版本化配置说清；论证成立的 VM 部署、模块化单体上云或只容器化不编排同样可得高档，不盲目上微服务。',
      medium: '上了容器与编排但采用理由泛泛，或声明式只提 YAML 不提期望状态与漂移处理。',
      low: '断言云原生等于上 Kubernetes 等于拆微服务，或把单体原样塞进容器就宣称完成云原生改造。',
    },
    {
      key: 'resources-probes-rollout', title: '资源、探针与发布回滚治理', points: 20,
      high: 'requests 供调度与预留、limits 为上限（CPU 超限节流、内存超限可能 OOM 终止）语义与取值依据说清；readiness 失败只是摘除流量不重启容器、liveness 失败才重启且不探强依赖以免级联重启、startup 保护慢启动；滚动发布参数、连接排空、模式兼容与回滚判据闭环；替代组织论证成立不扣分。',
      medium: '有 requests/limits 与探针配置，但语义、取值依据或发布回滚判据含糊。',
      low: '宣称 readiness 失败等同于容器必须重启，或无 requests 靠感觉扩缩容，或滚动发布即保证无停机、无回滚路径。',
    },
    {
      key: 'state-persistence-dr', title: '状态服务、持久化与灾备', points: 13,
      high: '状态服务身份与存储生命周期说清（PV 独立于 Pod、回收策略 Delete 会删底层存储须慎选），备份与恢复实测、RTO/RPO 有口径；明确副本增多与 Pod 重启不能代替持久数据恢复或灾备。',
      medium: '用了 PV/托管数据库，但回收策略、备份恢复验证或灾备口径缺失。',
      low: '以多副本、Pod 自动重启代替备份与灾备，或状态数据放容器可写层/emptyDir 而不自知。',
    },
    {
      key: 'observability-elasticity-cost', title: '可观测性、弹性与成本验证', points: 12,
      high: '指标/日志/链路能定位发布与故障问题，扩缩容指标与 requests 前提、过载行为实测，弹性上限与成本边界（节点、存储、流量）有预算与告警；结果真实或明说未验证。',
      medium: '有监控与 HPA，但扩缩前提、过载行为或成本边界含糊。',
      low: '宣称弹性无限且免费，或以「上云后稳定」代替演练与观测证据。',
    },
    {
      key: 'reflection-expression', title: '反思与表达', points: 8,
      high: '指出编排复杂度成本、状态与成本残余风险、退回更简单形态的判据；行文条理清晰。',
      medium: '有总结但反思泛泛，或结构松散。',
      low: '无反思，或通篇组件堆砌、与本人系统无关。',
    },
  ],
  alternatives: [
    '按工作负载组织：无状态服务、状态服务、批处理任务逐类写编排、资源、探针与持久化；适合工作负载形态多样时，前提是已盘点各负载的状态与扩缩特征。',
    '按发布与运行组织：镜像构建→声明式部署→滚动发布/回滚→可观测与故障演练逐段写；适合痛点在发布与恢复时，前提是流水线与回滚路径真实存在。',
    '按渐进迁移组织：VM/模块化单体→容器化→编排→按需拆分逐阶段写触发条件；适合小团队或存量系统，前提是每阶段有明确收益判据，结论可以是停在 VM 或单体形态。',
  ],
  fatalMisconceptions: [
    'readiness 失败等同于容器必须重启：readiness 失败只是把 Pod 从 Service 端点摘除、停止接流量，容器继续运行；重启是 liveness/startup 探针失败的动作，混用会把临时过载变成重启风暴。',
    '副本增多与 Pod 重启能代替持久数据恢复或灾备：副本与重启解决进程与节点故障，数据误删、逻辑损坏、卷回收删除与区域故障靠备份、恢复演练与灾备，副本会把错误数据一并复制。',
    '云原生等于上 Kubernetes 等于拆微服务：云原生是声明式、不可变、可观测等实践组合，小规模系统用 VM 或模块化单体容器化部署同样可以成立，盲目拆分只增加分布式复杂度。',
    'requests 与 limits 混为一谈或可有可无：requests 决定调度与预留、limits 是上限（CPU 节流、内存 OOM），无 requests 则调度与扩缩容失去依据，limits 拍脑袋会节流或频繁 OOM。',
    'liveness 探针探强依赖更保险：依赖短暂故障时全部副本 liveness 失败被同时重启，级联放大故障；依赖可用性应进 readiness，liveness 只探进程自身不可恢复状态。',
    '滚动发布天然无停机：readiness 未就绪就接流量、连接不排空、新旧版本模式不兼容时滚动发布照样丢请求或写坏数据，须与探针、排空与兼容设计一起论证。',
  ],
  sources: [
    {
      claim: 'Deployment 以声明式期望状态管理 Pod/ReplicaSet，更新 Pod 模板触发受控滚动替换，可回滚到先前版本，状态指示 rollout 是否卡住',
      citation: 'Kubernetes Documentation, Deployments',
      locator: '开篇（declarative updates 与 desired state）；Use Case（rollout、rollback、scale）；Updating a Deployment（maxUnavailable/maxSurge）',
      url: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/',
    },
    {
      claim: 'readiness 失败由 EndpointSlice 控制器摘除 Pod IP、停止接流量而不重启；liveness 失败才由 kubelet 重启容器，配置不当可致级联故障；startup 保护慢启动',
      citation: 'Kubernetes Documentation, Liveness, Readiness, and Startup Probes',
      locator: 'Types of probe（Startup/Liveness/Readiness）；Probe results；Configuration fields 的 failureThreshold',
      url: 'https://kubernetes.io/docs/concepts/workloads/pods/probes/',
    },
    {
      claim: 'requests 供调度决策并被预留，limits 为上限：CPU 超限节流、内存超限可能被 OOM 终止且为反应式执行',
      citation: 'Kubernetes Documentation, Resource Management for Pods and Containers',
      locator: '开篇（request/limit 分工）；Requests and limits',
      url: 'https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/',
    },
    {
      claim: 'PV 生命周期独立于使用它的 Pod；回收策略决定 PVC 删除后卷的处置，Delete 会同时删除底层存储资产，动态供给默认继承 StorageClass 的 Delete',
      citation: 'Kubernetes Documentation, Persistent Volumes',
      locator: 'Introduction（PV/PVC 与独立生命周期）；Lifecycle of a volume and claim 的 Reclaiming（Retain/Delete）',
      url: 'https://kubernetes.io/docs/concepts/storage/persistent-volumes',
    },
  ],
};

const legacyEvolution: EssayTopicRubric = {
  topic: '论架构演进与遗留系统改造',
  kpSlug: 'kp-314',
  status: 'ready',
  scopeNote: null,
  trainingPrompt:
    '训练问法：结合你本人参与的一个真实系统，论述架构演进与遗留系统改造；没有本人项目时须明说为设计练习，' +
    '不得虚构经历、规模或效果数字。要求先做依赖盘点并论证演进策略（增量绞杀、一次性替换或保留维护的取舍），' +
    '再区分绞杀门面与防腐层、写清迁移切片、数据对账与状态所有权、双写异常与补偿、回滚与前滚条件，' +
    '最后给出验证证据；本锚为本站自编自评、非官方评分，合理替代组织论证成立不扣分，不得靠模式名词罗列得分。',
  outline: outline([
    '300 字内一段写完：系统与业务、本人角色、演进策略结论与切片顺序、数据与回滚要点、验证方式；无本人项目明说为设计练习。',
    '背景：遗留系统的业务地位、改不动的具体原因（依赖、数据、人员、合规），改造要解决什么、不解决什么，停机窗口与风险容忍。',
    '明确本人负责的边界：主导/参与了依赖盘点、哪个迁移切片、防腐层或数据迁移，哪些依赖遗留系统维护方与业务方配合。',
    '问题与约束：依赖盘点结果（调用方、数据表、批处理、外部接口）、状态所有权现状、一致性与对账要求、不可拦截的入口与不可改代码的边界。',
    '架构选择与权衡：增量绞杀（门面路由逐片替换）与防腐层（语义翻译隔离）的分工、切片粒度与顺序、数据迁移与双写/CDC/对账、状态所有权转移时点、双写异常的补偿与幂等；每项写清放弃了什么。',
    '实施与验证：影子流量/双跑比对、契约测试、数据对账报告、灰度切流判据、回滚与前滚的触发条件与不可逆点（point of no return）演练。',
    '反思：门面与防腐层的退役计划、残余依赖与技术债、若重来切片顺序如何调整；承认未验证项。',
  ]),
  scoringAnchors: [
    {
      key: 'abstract-background-role', title: '摘要、背景与本人职责', points: 10,
      high: '摘要自含背景/角色/演进策略/验证；职责边界可信，无本人项目时明说为设计练习。',
      medium: '有背景与角色，但策略结论或验证缺一项，或职责边界含糊。',
      low: '摘要与正文脱节、把设想写成本人已落地，或看不出本人做了什么。',
    },
    {
      key: 'inventory-strategy', title: '依赖盘点与演进策略选择', points: 12,
      high: '依赖盘点覆盖调用方、数据、批处理与外部接口并据此选策略：增量绞杀、一次性替换、保留维护各有适用条件；明确不是所有系统都适合逐步迁移（小系统、须快速下线、无可拦截入口时另有结论），替代结论论证成立可得高档。',
      medium: '列了遗留问题但盘点不全，或策略选择只有结论无判据。',
      low: '无盘点直接重写，或断言所有系统都应绞杀式逐步迁移、重写必然失败。',
    },
    {
      key: 'strangler-acl-slicing', title: '绞杀门面、防腐层与迁移切片', points: 20,
      high: '绞杀门面负责拦截与路由、逐片把流量切到新系统，防腐层负责在新旧语义不同处做模型与协议翻译、保护新系统设计，两者职责分开论证（可同体实现但不可混为一谈）；切片按业务能力与风险排序，门面不成为单点与瓶颈，退役时点有计划；替代组织论证成立不扣分。',
      medium: '用了门面逐片迁移，但防腐层翻译职责、切片判据或退役计划含糊。',
      low: '宣称绞杀门面就等于防腐层，或防腐层塞满业务规则与编排变成新的遗留单体，或切片只按技术分层切。',
    },
    {
      key: 'data-ownership-reconciliation', title: '数据迁移、状态所有权与双写对账', points: 13,
      high: '每片数据有明确状态所有权与转移时点（同一时刻单一写入方或有冲突规则），双写/CDC 的异常（部分成功、重复、乱序）以幂等、补偿与对账收敛，对账口径与修复路径可执行。',
      medium: '有数据同步方案，但所有权转移、双写异常或对账口径含糊。',
      low: '宣称双写天然一致，或新旧系统长期双写同一数据无所有权与冲突规则、无对账。',
    },
    {
      key: 'rollback-rollforward-validation', title: '回滚、前滚与验证', points: 12,
      high: '回滚与前滚条件分开定义：路由切回只能恢复流量路径，不能撤销新系统已经产生且未同步的写入，须靠反向同步、补偿或对账修复；不可逆点（删旧表、停同步、外部副作用）有明确门禁，影子比对、契约测试与切流判据齐全；结果真实或明说未验证。',
      medium: '有灰度与回滚说法，但数据回滚、不可逆点或切流判据含糊。',
      low: '宣称出问题把路由切回即可恢复原状，无视新系统已产生未同步写入，或无验证直接全量切流。',
    },
    {
      key: 'reflection-expression', title: '反思与表达', points: 8,
      high: '指出残余依赖、门面/防腐层退役与技术债处置、切片顺序的复盘，改进可执行；行文条理清晰。',
      medium: '有总结但反思泛泛，或结构松散。',
      low: '无反思，或通篇模式名词堆砌、与本人系统无关。',
    },
  ],
  alternatives: [
    '按业务能力切片组织：逐个能力写盘点、门面路由、防腐翻译、数据所有权转移与对账；适合功能可独立替换时，前提是入口可拦截、能力边界可划清。',
    '按数据域迁移组织：逐个数据域写表与存储过程抽取、CDC 同步、校验后切换为记录系统；适合数据库为中心、逻辑沉在存储过程的遗留系统，前提是同步与对账可验证。',
    '按风险与价值排序组织：先低风险高价值切片验证路径、再处理核心域，并写明一次性替换或保留维护的触发条件；适合不确定性高时，前提是每片都有可观测的成败判据，结论可以是不逐步迁移。',
  ],
  fatalMisconceptions: [
    '路由切回能撤销一切：把门面路由切回遗留系统只恢复流量路径，不能撤销新系统已经产生且未同步的写入；这部分数据须靠反向同步、补偿事务或对账修复，否则新旧数据永久分叉。',
    '绞杀门面等于防腐层：门面解决请求拦截与逐片路由，防腐层解决新旧语义、模型与协议翻译并保护新系统设计；只有路由没有翻译，新系统会被遗留语义污染。',
    '所有系统都适合逐步迁移：小系统整体替换更简单、须快速下线、请求不可拦截或遗留代码不可改且无集成点时，绞杀不适用，须按盘点结论选策略。',
    '双写天然一致：双写是两个独立写入，部分成功、重复与乱序必然发生，无幂等、补偿与对账的双写只是把不一致藏起来。',
    '只迁代码不迁数据与状态所有权：功能切到新系统但数据仍以遗留库为记录系统、所有权不清，跨系统联表与双写冲突会把耦合原样保留，旧系统永远下不了线。',
    '防腐层可以无决策地永久化并塞业务规则：防腐层应以翻译为主、业务规则与编排放进去会长成新单体；保留为长期适配层须是明确决策并有维护与监控安排，而非迁移半途的默认结局。',
  ],
  sources: [
    {
      claim: '绞杀以门面（代理）拦截请求并逐片把功能切到新系统、旧系统最终下线；请求不可拦截、遗留不可改且无集成点、小系统整体替换简单或须快速下线时不适合；跨系统依赖用防腐层翻译',
      citation: 'Microsoft Azure Architecture Center, Strangler Fig Pattern',
      locator: 'Solution（门面路由四步）；Problems and considerations（共享数据、门面单点、跨系统依赖与防腐层）；When to use this pattern（适用与不适合）；Example（数据库绞杀与回滚条件）',
      url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/strangler-fig',
    },
    {
      claim: '防腐层在语义不同的子系统间做请求与模型翻译，保护新系统设计不受遗留语义污染；须维护事务与数据一致性，迁移策略中要决定其临时或永久',
      citation: 'Microsoft Azure Architecture Center, Anti-Corruption Layer Pattern',
      locator: 'Context and problem；Solution（翻译逻辑集中于防腐层）；Problems and considerations（一致性、退役决定）；When to use this pattern',
      url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/anti-corruption-layer',
    },
    {
      claim: '补偿事务撤销已完成步骤的业务效果而非简单恢复原状态，须考虑并发修改、设计为幂等命令并记录进度可恢复；不可逆步骤与 point of no return 须事先定义',
      citation: 'Microsoft Azure Architecture Center, Compensating Transaction Pattern',
      locator: 'Context and problem；Solution（幂等与进度记录）；Problems and considerations（不必然回到初始状态、points of no return）',
      url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/compensating-transaction',
    },
  ],
};

/**
 * 与 ESSAY_TOPICS 同序的 12 条：9 条 ready + 3 条 pending。
 * topic 字符串与 exam.ts 的 ESSAY_TOPICS 逐字一致，由专属测试锁定防漂移。
 */
export const ESSAY_TOPIC_RUBRICS: EssayTopicRubric[] = [
  highAvailability,
  consistency,
  microservices,
  performance,
  dataGovernance,
  cloudNative,
  security,
  legacyEvolution,
  pending('论大模型应用中的幻觉治理'),
  rag,
  pending('论数据湖与湖仓一体架构设计'),
  pending('论智能运维（AIOps）体系的构建'),
];

/** 按 topic 精确匹配；历史/未知 topic 返回 null，调用方保留原文不强制变更。 */
export function essayRubricForTopic(topic: string): EssayTopicRubric | null {
  return ESSAY_TOPIC_RUBRICS.find((r) => r.topic === topic) ?? null;
}
