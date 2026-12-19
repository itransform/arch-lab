// Copyright (c) 2026 lutao
import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-ignore Standalone Node CLI
import { stats, markdown } from '../scripts/past-exam-stats.mjs';

const q = {contentKey:'past-2024-spring-1', examYear:2024, examSession:'spring', subject:'comprehensive',
  reviewStatus:'approved', paperId:'p', stem:'计算平均等待时间', provenance:'past_exam', sourceNote:'test'};
const spec = {year:2024, session:'spring', subject:q.subject, paperId:'p', expectedNumbers:[1,2,3], source:'fixture'};
it('无图文字题不报缺图，未核定范围不推断缺题',()=>{
  const r = stats([q]);
  assert.equal(r.risks.length,0);
  assert.equal(r.sessions[0].missing,null);
  assert.match(markdown(r),/待核实/);
});
it('同卷多版本只占一个位置，保留共用材料',()=>{
  const s = stats([q,{...q,contentKey:q.contentKey+'-v2',materialRef:'m',retired:true},
    {...q,questionNumber:3,contentKey:'x',reviewStatus:'pending'}],[spec]).sessions[0];
  assert.equal(s.distinctNumbers,2);
  assert.equal(s.eligibleNumbers,1);
  assert.deepEqual(s.duplicates[0].materialRefs,['m']);
  assert.deepEqual(s.missing,[2]);
  assert.deepEqual(s.unavailable,[2,3]);
});
it('场次、卷号和科目不混算',()=>{
  assert.equal(stats([q,{...q,sitting:2},{...q,paperId:'other'},{...q,subject:'case'}]).sessions.length,4);
});
it('未归类全量与可练分列，图表和前文只标候选',()=>{
  const r=stats([q,{...q,stem:'如图所示',reviewStatus:'disputed'},{...q,stem:'根据上述材料',retired:1}]);
  assert.equal(r.unclassified.length,3);
  assert.equal(r.eligibleUnclassified.length,1);
  assert.equal(r.risks.length,2);
});
it('未知字段、未知年份和空输入',()=>{
  assert.equal(stats([]).sessions.length,0);
  assert.equal(stats([{}]).sessions[0].year,null);
  assert.equal(stats([{}]).eligible,0);
});
it('真实内容包分组守恒且可重复',()=>{
  const rows=JSON.parse(readFileSync('content/past-exam.json','utf8')).questions;
  const r=stats(rows);
  assert.equal(r.total,rows.length);
  assert.equal(r.sessions.reduce((sum:number,s:{total:number})=>sum+s.total,0),rows.length);
  assert.deepEqual(stats(rows),r);
});
