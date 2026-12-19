// Copyright (c) 2026 lutao
import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-ignore Standalone Node CLI
import { report, markdown } from '../scripts/quality-report.mjs';

const q = {contentKey:'1',kpSlug:'a',stem:'选择最合适的方案',options:['甲','乙','丙','丁'],
  explanation:'本题需先识别场景的关键约束，再排除其余三个选项。',answer:['B'],reviewStatus:'approved'};
const points=[{slug:'a',name:'a'},{slug:'b',name:'b'}];
const has=(r:ReturnType<typeof report>,rule:string)=>r.issues.some((i:{rule:string})=>i.rule===rule);
const fixtures:[object,string][]=[
  [{answer:['E']},'ANSWER'],[{answer:['']},'ANSWER'],[{answer:['AB']},'ANSWER'],[{answer:['A','B']},'ANSWER'],
  [{options:['a','a','b','d']},'DUP_OPTION'],[{options:[' a','a ','b','d']},'DUP_OPTION'],
  [{kpSlug:'none'},'KP'],[{explanation:''},'EXPLANATION'],[{explanation:'B错误'},'CONTRADICTION'],
  [{options:['特定前提下可能成立','b','c','d']},'FILLER'],[{stem:''},'STEM'],[{options:[]},'OPTIONS'],
  [{options:['x','选择最合适的方案','y','z']},'LEAK'],
];
for (const [change,rule] of fixtures) it(rule+' '+JSON.stringify(change),()=>{
  assert(has(report([{...q,...change}],points),rule));
});
it('规范题及否定题不误报，单题长度并列',()=>{
  const r=report([q],points);
  assert.equal(r.counts.ERROR+r.counts.WARNING,0);
  assert.equal(r.longestRatio,0);
  assert.equal(r.shortestRatio,0);
  assert(!has(report([{...q,stem:'下列哪项不正确？',explanation:'B错误'}]),'CONTRADICTION'));
});
it('空题库、缺字段和重复题号',()=>{
  assert.equal(report([]).longestRatio,null);
  assert(!markdown(report([])).includes('NaN'));
  assert(has(report([{}]),'ANSWER'));
  assert(has(report([q,q]),'DUP_ID'));
});
it('跨考点只计全局连续，批次精确筛选',()=>{
  const six=Array.from({length:6},(_,i)=>({...q,contentKey:String(i),kpSlug:i<3?'a':'b'}));
  const r=report(six,points,['2','3']);
  assert.equal(r.groups[0].runs[0].ids.length,6);
  assert.equal(r.groups.find((g:{scope:string})=>g.scope==='a').runs.length,0);
  assert.equal(r.groups.find((g:{scope:string})=>g.scope==='指定批次').total,2);
});
it('唯一最长、最短和偏差阈值',()=>{
  const rows=Array.from({length:20},(_,i)=>({...q,contentKey:String(i)}));
  assert(has(report(rows),'BIAS'));
  assert(has(report(rows.map(r=>({...r,options:['a','bb','c','d']}))),'LONGEST'));
  assert(has(report(rows.map(r=>({...r,options:['aa','b','cc','dd']}))),'SHORTEST'));
});
it('真实题库独立复算唯一最长，输入保持不变',()=>{
  const read=(name:string)=>JSON.parse(readFileSync('content/'+name+'.json','utf8'));
  const all=[...read('questions').questions,...read('past-exam').questions];
  const before=JSON.stringify(all);
  const k=read('knowledge');
  const r=report(all,k.points,null,k.domains);
  const expected=all.filter(t=>t.options.filter((o:string)=>o.length>=t.options['ABCD'.indexOf(t.answer[0])].length).length===1);
  assert.equal(r.groups[0].longest.length,expected.length);
  assert.equal(r.supply.reduce((n:number,d:{quota:number})=>n+d.quota,0),75);
  assert.equal(JSON.stringify(all),before);
  assert.equal(r.counts.ERROR,0);
});
