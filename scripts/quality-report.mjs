// Copyright (c) 2026 lutao
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const letters = 'ABCD';
const live = q => q.reviewStatus === 'approved' && !q.retired;
const clean = s => typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '';
const ratio = (n, total) => total ? n / total : null;
const percent = x => x == null ? '—' : (x * 100).toFixed(1) + '%';

function summarise(rows) {
  const dist = { A:0, B:0, C:0, D:0 };
  const longest = [], shortest = [], runs = [];
  let valid = 0, run = [], last;
  for (const q of rows) {
    if (!q.letter || q.letter !== last) run = [];
    last = q.letter;
    if (!q.letter) continue;
    dist[q.letter]++;
    run.push(q.id);
    if (run.length === 5) runs.push({ answer:q.letter, ids:run });
    if (q.opts.length !== 4 || !q.opts.every(Boolean)) continue;
    valid++;
    const lengths = q.opts.map(o => [...o].length);
    const [correct] = lengths.splice(letters.indexOf(q.letter), 1);
    if (correct > Math.max(...lengths)) longest.push(q.id);
    if (correct < Math.min(...lengths)) shortest.push(q.id);
  }
  return { total:rows.length, eligible:rows.filter(live).length, dist, valid, longest, shortest,
    longestRatio:ratio(longest.length,valid), shortestRatio:ratio(shortest.length,valid), runs };
}

// Mirrors the PC exam's domain allocation. No per-point quotas are assumed.
export function domainSupply(rows, points, domains) {
  const weights = {architecture:22,databases:10,'computer-systems':9,'software-engineering':9,
    'operating-systems':6,networks:6,security:6,'emerging-tech':8,'design-patterns':6,'project-management':7};
  const domain = new Map(points.map(p=>[p.slug,p.domainSlug]));
  const pools = domains.map(d=>({slug:d.slug,name:d.name,weight:weights[d.slug] ?? 5,
    ids:rows.filter(q=>live(q) && q.subject==='comprehensive' && domain.get(q.kpSlug)===d.slug).map(q=>q.id)}));
  const sum = pools.reduce((n,d)=>n+d.weight,0) || 1;
  let left = 75;
  for (const d of pools) {
    d.quota = Math.min(d.ids.length, Math.floor(75*d.weight/sum));
    left -= d.quota;
  }
  const order = [...pools].sort((a,b)=>b.weight-a.weight);
  while (left && order.some(d=>d.quota<d.ids.length)) {
    for (const d of order) if (left && d.quota<d.ids.length) {
      d.quota++;
      left--;
    }
  }
  return pools;
}

export function report(input = [], points = null, batch = null, domains = []) {
  const issues = [], seen = new Set(), stems = new Map();
  const known = new Map((points || []).map(p => [p.slug,p.name]));
  const add = (severity,rule,scope,ids,description,suggestion) =>
    issues.push({ severity,rule,scope,ids,description,suggestion });
  const rows = input.map((q,i) => {
    const id = clean(q?.contentKey) || '#' + (i+1);
    const scope = clean(q?.kpSlug) || '未归类';
    const issue = (code,desc,fix,level='ERROR') => add(level,code,scope,[id],desc,fix);
    const opts = Array.isArray(q?.options) ? q.options.map(clean) : [];
    const stem = clean(q?.stem), explanation = clean(q?.explanation);
    const letter = Array.isArray(q?.answer) && q.answer.length === 1 &&
      typeof q.answer[0] === 'string' && /^[A-D]$/.test(q.answer[0]) ? q.answer[0] : null;
    if (!clean(q?.contentKey)) issue('ID','缺少题号','补充唯一 ID');
    if (seen.has(id)) issue('DUP_ID','重复题号','核对版本与来源');
    seen.add(id);
    if (!stem) issue('STEM','题干为空','补全题干');
    else {
      if (!stems.has(stem)) stems.set(stem,[]);
      stems.get(stem).push(id);
    }
    if (opts.length !== 4 || !opts.every(Boolean)) issue('OPTIONS','单选题需要四个非空选项','检查选项');
    if (new Set(opts).size !== opts.length) issue('DUP_OPTION','选项规范化后重复','重写干扰项');
    if (!letter || !opts[letters.indexOf(letter)]) issue('ANSWER','答案缺失、多选或越界','核实唯一正确项');
    if (!explanation) issue('EXPLANATION','解析为空','补充推导');
    else if ([...explanation.replace(/\s/g,'')].length < 20)
      issue('SHORT','解析少于 20 字符','补充推导与错误项分析','WARNING');
    if (!q?.kpSlug) issue('UNCLASSIFIED','未关联知识点','核对考查目标','WARNING');
    else if (points && !known.has(q.kpSlug)) issue('KP','知识点不存在','核对知识点 ID');
    if (!['approved','pending','disputed','rejected'].includes(q?.reviewStatus))
      issue('STATUS','未知审核状态','核对审核记录');
    if (opts.some(o=>o.includes('特定前提下可能成立'))) issue('FILLER','存在机械填充','用真实误区替换');
    if (letter) {
      const correct = opts[letters.indexOf(letter)];
      const negative = /不正确|错误|不属于|不包括|不符合|不恰当|不适合|不可能|除外|有误|不能/.test(stem);
      const wrong = new RegExp('(?:^|[^A-Za-z])'+letter+'(?:项|选项)?[ ：:、]*(?:错误|不正确)');
      const explicit = explanation.match(/(?:正确答案|故选|应选)[为是 ：:]*([A-D])(?:[^A-Za-z]|$)/);
      if ((!negative && wrong.test(explanation)) || (explicit && explicit[1] !== letter))
        issue('CONTRADICTION','答案与解析引用可能冲突','人工复算并核对字母','WARNING');
      if (correct && correct.length >= 3 && stem.includes(correct))
        issue('LEAK','题干包含正确选项全文','核查是否提前提示','WARNING');
    }
    return {...q,id,opts,letter};
  });
  for (const ids of stems.values()) if (ids.length > 1)
    add('WARNING','DUP_STEM','全部',ids,'相同题干','排除共用材料和多空题后再判断');
  const groups = [];
  function group(scope, subset, name='') {
    const s = summarise(subset);
    groups.push({scope,name,...s});
    const warn = (code,ids,msg) => add('WARNING',code,scope,ids,msg,'复核题目，勿自动调整答案');
    for (const r of s.runs) warn('RUN',r.ids,'连续 '+r.ids.length+' 道选 '+r.answer);
    const n = Object.values(s.dist).reduce((a,b)=>a+b,0);
    for (const [a,count] of Object.entries(s.dist)) if (n>=20 && count/n>0.45)
      warn('BIAS',subset.filter(q=>q.letter===a).map(q=>q.id),a+' 占比 '+percent(count/n));
    if (s.valid>=20 && s.longestRatio>0.5) warn('LONGEST',s.longest,'正确项唯一最长超过一半');
    if (s.valid>=20 && s.shortestRatio>0.5) warn('SHORTEST',s.shortest,'正确项唯一最短超过一半');
    return s;
  }
  const total = group('全部',rows);
  group('真题',rows.filter(q=>q.provenance==='past_exam'));
  group('变式',rows.filter(q=>q.provenance==='variant'));
  group('可练',rows.filter(live));
  const statuses = {};
  for (const status of ['pending','disputed','rejected','approved'])
    statuses[status] = group(status,rows.filter(q=>q.reviewStatus===status)).total;
  if (batch) {
    const keys = new Set(batch);
    group('指定批次',rows.filter(q=>keys.has(q.id)));
    for (const id of keys) if (!seen.has(id)) add('WARNING','BATCH','指定批次',[id],'未找到题号','核对批次清单');
  }
  const byPoint = new Map([...known.keys()].map(k=>[k,[]]));
  for (const q of rows) {
    const k = q.kpSlug || '未归类';
    if (!byPoint.has(k)) byPoint.set(k,[]);
    byPoint.get(k).push(q);
  }
  const emptyPoints = [];
  for (const [k,subset] of byPoint) {
    const s = group(k,subset,known.get(k));
    if (known.has(k) && !s.eligible) {
      emptyPoints.push(k);
      add('INFO','EMPTY',k,subset.map(q=>q.id),'暂无可练题','检查待审题或安排补题');
    }
  }
  const supply = domainSupply(rows,points || [],domains);
  for (const d of supply) if (!d.ids.length || d.ids.length < 2*d.quota)
    add('WARNING','SUPPLY',d.name,d.ids,'可练 '+d.ids.length+' 道，配额 '+d.quota+' 道','补充该领域的可练题');
  const pointIssues = [...byPoint].map(([key,subset])=>{
    const ids = new Set(subset.map(q=>q.id));
    const hits = issues.filter(i=>i.scope===key || i.ids.some(id=>ids.has(id)));
    return {key, count:hits.length, rules:[...new Set(hits.map(i=>i.rule))]};
  });
  const counts = Object.fromEntries(['ERROR','WARNING','INFO'].map(level =>
    [level,issues.filter(i=>i.severity===level).length]));
  const rank = Object.keys(counts);
  issues.sort((a,b)=>rank.indexOf(a.severity)-rank.indexOf(b.severity));
  return { total:total.total, eligible:total.eligible, dist:total.dist, longestRatio:total.longestRatio,
    shortestRatio:total.shortestRatio, ...statuses, retired:rows.filter(q=>q.retired).length,
    unclassified:rows.filter(q=>!q.kpSlug).length, points:known.size, emptyPoints, counts, groups, supply, pointIssues, issues };
}

export function markdown(r) {
  const lines = ['# 题库质量报告','',r.generatedAt+' · 内容包 '+JSON.stringify(r.versions),'',
    '共 '+r.total+' 条，可练 '+r.eligible+' 条，待审 '+r.pending+' 条，存疑 '+r.disputed+' 条，未归类 '+r.unclassified+' 条。',
    '知识点 '+r.points+' 个，暂无可练题 '+r.emptyPoints.length+' 个。错误 '+r.counts.ERROR+' 项，预警 '+r.counts.WARNING+' 项。',
    '', '按变式包、真题包原顺序分组统计，不预测随机组卷。长度不计并列。语义提示须人工核实，未核验官方答案。','',
    '| 范围 | 总量 | 可练 | A/B/C/D | 唯一最长 | 唯一最短 | 连续 ≥5 次的段数 |',
    '|---|---:|---:|---|---:|---:|---:|'];
  for (const g of r.groups) lines.push('| '+[g.scope+' '+g.name,g.total,g.eligible,Object.values(g.dist).join('/'),
    percent(g.longestRatio),percent(g.shortestRatio),g.runs.length].join(' | ')+' |');
  lines.push('','## 分知识点风险索引','');
  for (const p of r.pointIssues) if (p.count) lines.push('- '+p.key+'　'+p.count+' 项　'+p.rules.join('、'));
  lines.push('','## 复核清单','','同一题可触发多项规则，按级别和范围列出。','');
  for (const i of r.issues) lines.push('- **'+i.severity+' · '+i.rule+' · '+i.scope+'**　'+i.description+
    '。'+i.suggestion+'。 '+i.ids.join('、'));
  return lines.join('\n')+'\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = name => JSON.parse(readFileSync('content/'+name+'.json','utf8'));
  const a=read('questions'), b=read('past-exam'), k=read('knowledge');
  const batch=process.argv[2] ? JSON.parse(readFileSync(process.argv[2],'utf8')) : null;
  if (batch !== null && (!Array.isArray(batch) || batch.some(id=>typeof id !== 'string')))
    throw new Error('批次文件需要题号字符串数组');
  const result={generatedAt:new Date().toISOString(),versions:{variants:a.version,past:b.version,knowledge:k.version},
    ...report([...a.questions,...b.questions],k.points,batch,k.domains)};
  mkdirSync('reports',{recursive:true});
  writeFileSync('reports/question-quality.json',JSON.stringify(result,null,2)+'\n');
  writeFileSync('reports/question-quality.md',markdown(result));
  console.log('reports/question-quality.{md,json}',result.counts);
  if (result.counts.ERROR) process.exitCode=1;
}
