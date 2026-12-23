// Copyright (c) 2026 lutao
import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-ignore Standalone Node CLI
import { similarityReview, report, markdown } from '../scripts/quality-report.mjs';

const question=(id:string,stem:string,change:Record<string,unknown>={})=>({
  contentKey:id,kpSlug:'kp-1',stem,options:['层次组装','顺序组装','叠加组装','独立连接'],
  explanation:'根据材料中的调用关系分别确定组装类型。',answer:['A'],reviewStatus:'approved',...change
});
const only=(rows:object[])=>{
  const result=similarityReview(rows);
  assert.equal(result.total,1);
  return result.candidates[0];
};
const stem='某构件直接调用另一构件提供的服务，这属于哪种组装方式？';
it('全半角、空白及标点不同，选项换序后按正确文本判断',()=>{
  const a=question('old','某构件直接调用另一构件提供的服务，这属于哪种组装方式？');
  const b=question('new','某构件直接调用另一构件提供的服务, 这属于哪种组装方式?',{
    options:['顺序组装','叠加组装','层次组装','独立连接'],answer:['C']});
  const c=only([a,b]);
  assert.equal(c.reason,'SAME_ANSWER');
  assert.equal(c.similarity,1);
  assert.deepEqual(c.ids,['new','old']);
  assert(!JSON.stringify(c).includes(stem));
});
it('近重复且同选项集合中实质标答不同，仅列人工复核候选',()=>{
  const a=question('old',stem);
  const b=question('new','某构件直接调用另一构件提供的服务时，这属于哪种组装方式？',{answer:['B']});
  const c=only([a,b]);
  assert.equal(c.reason,'ANSWER_CONFLICT');
  assert(c.similarity>=0.8 && c.similarity<1);
  assert(c.suggestion.includes('不据相似度自动改标答'));
});
it('同一题干但不同选项集合，不能断言标答冲突',()=>{
  const c=only([question('a',stem),question('b',stem,{
    options:['层次组装','顺序组装','叠加组装','自适应组装'],answer:['D']})]);
  assert.equal(c.reason,'OPTIONS_CHANGED');
});
it('明确不同空位或题目序号不报标答冲突',()=>{
  const shared='系统含有（1）和（2），架构师需评估两处的组装模式';
  const c=only([question('a',shared+'（本题作答第（1）空）'),
    question('b',shared+'（本题按第二空作答）',{answer:['B']})]);
  assert.equal(c.reason,'SHARED_MATERIAL');
  assert.equal(c.similarity,1);
  const differentQuestion=only([question('a',shared+'（本题按问题 1 作答）'),
    question('b',shared+'（本题按问题 2 作答）',{answer:['B']})]);
  assert.equal(differentQuestion.reason,'SHARED_MATERIAL');
  const unclear=only([question('a',shared),question('b',shared+'（第1空）',{answer:['B']})]);
  assert.equal(unclear.reason,'TARGET_UNCLEAR');
});
it('同一多空材料没有选择标记，仅提请核实空位',()=>{
  const material='系统采用（ ）并且依赖于（ ）来实现功能';
  assert.equal(only([question('a',material),question('b',material,{answer:['B']})]).reason,
    'TARGET_UNCLEAR');
});
it('数字、否定和计算符号变化不是直接标答冲突',()=>{
  const check=(a:string,b:string)=>{
    const c=only([question('a',a),question('b',b,{answer:['B']})]);
    assert.equal(c.reason,'CONSTRAINTS_CHANGED');
  };
  check('某系统每天处理1000笔交易，峰值需要满足哪种一致性策略？',
    '某系统每天处理1001笔交易，峰值需要满足哪种一致性策略？');
  check('以下对分布式系统架构一致性与可用性的描述正确的是？',
    '以下对分布式系统架构一致性与可用性的描述不正确的是？');
  check('在给定网络资源容量下，根据公式x+y计算系统处理能力，应选择哪个方案？',
    '在给定网络资源容量下，根据公式x-y计算系统处理能力，应选择哪个方案？');
  check('若面积公式给出x²，那么计算该系统单位资源面积时应选择哪个方案？',
    '若面积公式给出x2，那么计算该系统单位资源面积时应选择哪个方案？');
});
it('同一考试场次的近似公用材料不制造跨年冲突',()=>{
  const material='某构件直接调用另一构件提供的服务时，这属于哪种组装方式？';
  const meta={provenance:'past_exam',examYear:2024,examSession:'spring'};
  const a=question('a',stem,meta);
  const b=question('b',material,{...meta,answer:['B']});
  assert.equal(similarityReview([a,b]).total,0);
  assert.equal(only([a,{...b,examYear:2025}]).reason,'ANSWER_CONFLICT');
});
it('待审、存疑、停用、缺失/非法字段全部排除；空数据稳定',()=>{
  const a=question('a',stem);
  const rows=[a,question('b',stem,{reviewStatus:'pending'}),
    question('c',stem,{reviewStatus:'disputed'}),question('d',stem,{retired:true}),
    question('e',stem,{answer:['E']}),question('f',stem,{options:['a','a','b','c']}),
    question('g',stem,{options:['a',null,'b','c']}),{},null];
  const result=similarityReview(rows);
  assert.equal(result.scanned,1);
  assert.equal(result.total,0);
  assert.equal(similarityReview(null).scanned,0);
});
it('严格上限、候选总数和分类可复算，排序不依赖输入顺序',()=>{
  const rows=Array.from({length:16},(_,i)=>question('q'+String(i).padStart(2,'0'),stem));
  const result=similarityReview(rows);
  assert.equal(result.total,120);
  assert.equal(result.counts.SAME_ANSWER,120);
  assert.equal(result.shown,100);
  assert.equal(result.omitted,20);
  assert.deepEqual(result,similarityReview([...rows].reverse()));
});
it('独立报告与正文列只读索引，既有质量计数保持完整',()=>{
  const rows=[question('a',stem), question('b',stem,{answer:['B']})];
  const before=JSON.stringify(rows), r=report(rows);
  const noSimilarity={...r}; delete noSimilarity.similarity;
  assert.equal(r.similarity.counts.ANSWER_CONFLICT,1);
  assert.equal(r.issues.filter((i:{rule:string})=>i.rule==='DUP_STEM').length,1);
  assert.equal(r.counts.WARNING,r.issues.filter((i:{severity:string})=>i.severity==='WARNING').length);
  assert.equal(JSON.stringify(rows),before);
  const text=markdown(r);
  assert(text.startsWith(markdown(noSimilarity).trimEnd()));
  assert(text.includes('a / b')&&!text.includes(stem));
});
it('真实题库候选可复算，所有行仅含可练key，不改变内容与既有质量口径',()=>{
  const read=(name:string)=>JSON.parse(readFileSync('content/'+name+'.json','utf8'));
  const rows=[...read('questions').questions,...read('past-exam').questions], k=read('knowledge');
  const before=JSON.stringify(rows), r=report(rows,k.points,null,k.domains);
  const eligible=new Set(rows.filter(q=>q.reviewStatus==='approved'&&!q.retired).map(q=>q.contentKey));
  assert.equal(r.total,rows.length);
  assert.equal(r.eligible,eligible.size);
  assert.equal(r.similarity.scanned,eligible.size);
  assert.equal(r.counts.ERROR,0);
  assert.equal(r.supply.reduce((n:number,d:{quota:number})=>n+d.quota,0),75);
  assert.equal(r.similarity.total,Object.values(r.similarity.counts).reduce((n:number,v)=>n+Number(v),0));
  assert(r.similarity.candidates.every((c:{ids:string[]})=>c.ids.every(id=>eligible.has(id))));
  assert.equal(JSON.stringify(rows),before);
});
