import {describe,it,expect} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {contrastGroups} from '../web/src/contrast-data.js';
import {initial,transition,score} from '../web/src/contrast-state.js';
import {ContrastTraining,ContrastDrill} from '../web/src/ContrastTraining.js';
const noop=()=>{};
describe('原创易混辨析 #159',()=>{
 it('6 groups, 12 unique prompts, existing slugs, four substantive explanations, sources and bounds',()=>{
  expect(contrastGroups).toHaveLength(6);
  const prompts=contrastGroups.flatMap(g=>g.questions.map(q=>q.prompt));
  expect(prompts).toHaveLength(12);expect(new Set(prompts).size).toBe(12);
  const bank=JSON.parse(readFileSync('content/knowledge.json','utf8'));
  const slugs=new Set(bank.points.map((p:{slug:string})=>p.slug));
  for(const g of contrastGroups){
   expect(g.questions).toHaveLength(2);expect(g.rows.length).toBeGreaterThanOrEqual(3);
   expect(g.boundary.length).toBeGreaterThan(12);
   for(const [slug] of g.points)expect(slugs.has(slug)).toBe(true);
   for(const row of g.rows){expect(row).toHaveLength(5);expect(row.every(Boolean)).toBe(true);}
   for(const [,url,scope] of g.sources){expect(url).toMatch(/^https:\/\//);expect(scope.length).toBeGreaterThan(6);}
   for(const q of g.questions){
    expect(q.options).toHaveLength(4);
    expect(q.answer).toBeGreaterThanOrEqual(0);expect(q.answer).toBeLessThan(4);
    expect(new Set(q.options.map(o=>o.label)).size).toBe(4);
    expect(new Set(q.options.map(o=>o.reason)).size).toBe(4);
    expect(q.options.every(o=>o.reason.length>12)).toBe(true);
   }
  }
 });
 it('requires valid selection, freezes submissions, advances, scores, retries and clears independent groups',()=>{
  for(const g of contrastGroups){
   const count=g.questions.length;const first=initial();
   expect(transition(first,{type:'submit'},count)).toEqual(first);
   expect(transition(first,{type:'choose',value:-1},count)).toEqual(first);
   expect(transition(first,{type:'choose',value:4},count)).toEqual(first);
   const submitted=transition(transition(first,{type:'choose',value:g.questions[0].answer},count),{type:'submit'},count);
   expect(submitted.phase).toBe('feedback');expect(score(g,submitted)).toBe(1);
   expect(transition(submitted,{type:'submit'},count)).toEqual(submitted);
   expect(transition(submitted,{type:'choose',value:2},count)).toEqual(submitted);
   const next=transition(submitted,{type:'next'},count);
   expect(next.phase).toBe('answer');expect(next.index).toBe(1);expect(next.selection).toBeNull();
   const final=transition(transition(transition(next,{type:'choose',value:(g.questions[1].answer+1)%4},count),{type:'submit'},count),{type:'next'},count);
   expect(final.phase).toBe('complete');expect(score(g,final)).toBe(1);
   expect(transition(final,{type:'retry'},count)).toEqual(first);
   expect(transition(submitted,{type:'study'},count).answers).toEqual([]);
   expect(initial()).toEqual(first);
  }
 });
 it('render hides answers/table until submission, renders all option explanations and final score / sources, handles empty groups',()=>{
  const page=renderToStaticMarkup(createElement(ContrastTraining,{openLesson:noop,onVariant:noop}));
  for(const group of contrastGroups){
   expect(page).toContain(group.title);
   const q=group.questions[0];
   const render=(state:ReturnType<typeof initial>)=>renderToStaticMarkup(createElement(ContrastDrill,{group,state,dispatch:noop,openLesson:noop,onVariant:noop}));
   const first=initial();const answer=render(first);
   expect(answer).toContain(q.prompt);expect(answer).toContain('提交答案');expect(answer).toContain('disabled=""');
   expect(answer).not.toContain('正确答案');expect(answer).not.toContain('概念对照表');
   for(const option of q.options)expect(answer).not.toContain(option.reason);
   const feedback=render(transition(transition(first,{type:'choose',value:q.answer},2),{type:'submit'},2));
   expect(feedback).toContain('正确答案');
   for(const option of q.options)expect(feedback).toContain(option.reason);
   const study=render(transition(first,{type:'study'},2));
   expect(study).toContain('概念对照表');expect(study).not.toContain(q.prompt);
   for(const [,url] of group.sources)expect(study).toContain(url);
   expect(study).toContain('做知识点专项题（正式练习）');
   const complete=render({...first,index:1,answers:group.questions.map(item=>item.answer),phase:'complete'});
   expect(complete).toContain('本组结果：答对 2 / 2 题（仅本次）');
   expect(complete).toContain('重新练习本组');expect(complete).not.toContain('提交答案');
  }
  expect(page).toContain('不进入正式题库');
  expect(renderToStaticMarkup(createElement(ContrastTraining,{groups:[],openLesson:noop,onVariant:noop}))).toContain('暂无辨析专题');
 });
});
