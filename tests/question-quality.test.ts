// ArchLab Copyright (c) 2026 lutao. All rights reserved.
import { describe, expect, it } from 'vitest';
import { loadContentPacks } from '../src/content/seed.js';
describe('题库质量检查', () => {
  it('确定性错误阻止通过', () => {
    const packs = loadContentPacks();
    const all = [...packs.questions.questions, ...packs.pastExam.questions];
    const kp = new Set(packs.knowledge.points.map((p:any)=>p.slug));
    const seen = new Set<string>();
    for (const q of all as any[]) {
      expect(seen.has(q.contentKey), q.contentKey).toBe(false); seen.add(q.contentKey);
      expect(q.stem.trim().length, q.contentKey).toBeGreaterThan(0);
      expect(q.explanation.trim().length, q.contentKey).toBeGreaterThan(0);
      expect(q.options.length, q.contentKey).toBe(4);
      expect(new Set(q.options).size, q.contentKey).toBe(4);
      for (const o of q.options) { expect(o.trim().length).toBeGreaterThan(0); expect(o).not.toContain('特定前提下可能成立'); }
      expect(q.answer.length, q.contentKey).toBe(1);
      expect(/^[A-D]$/.test(q.answer[0])).toBe(true);
      if (q.kpSlug) expect(kp.has(q.kpSlug), q.contentKey+' '+q.kpSlug).toBe(true);
    }
    // 统计警告(不阻断):答案分布/最长选项
    const pend = (packs.questions.questions as any[]).filter(q=>q.reviewStatus==='pending');
    console.warn('pending', pend.length, 'answers', pend.reduce((m:any,q:any)=>(m[q.answer[0]]=(m[q.answer[0]]||0)+1,m),{}));
  });
});

export function validate(q:any,kp:Set<string>){const e:string[]=[];if(!/^[A-D]$/.test(q.answer?.[0]||'')||q.answer.length!==1)e.push('answer');if(new Set(q.options.map((o:string)=>o.trim())).size!==q.options.length)e.push('dup');if(q.kpSlug&&!kp.has(q.kpSlug))e.push('kp');if(q.options.some((o:string)=>o.includes('特定前提下可能成立')))e.push('filler');if(!/(不正确|错误|不属于)/.test(q.stem||'')&&new RegExp(q.answer?.[0]+'错误').test(q.explanation||''))e.push('expl');return e;}
describe('故意错误样本',()=>{it('E4',()=>{const kp=new Set(['kp-1']);const base={options:['a','b','c','d'],answer:['B'],kpSlug:'kp-1',explanation:'B正确'};
for(const bad of [{...base,answer:['E']},{...base,answer:['']},{...base,answer:['AB']},{...base,answer:['A','B']},{...base,options:['a','a','c','d']},{...base,options:['a','a ','c','d']},{...base,kpSlug:'no'},{...base,answer:['D'],explanation:'D错误'},{...base,options:['特定前提下可能成立','b','c','d']}])expect(validate(bad,kp).length).toBeGreaterThan(0);
expect(validate(base,kp)).toEqual([]);
const seq=Array(6).fill('B');expect(seq.length>=5&&new Set(seq).size===1).toBe(true);});});

describe('全量题库质量',()=>{it('validate接入+统计警告',()=>{const packs=loadContentPacks();const kp=new Set(packs.knowledge.points.map((p:any)=>p.slug));const all=[...packs.questions.questions,...packs.pastExam.questions] as any[];const errs=all.flatMap(q=>validate(q,kp).map(e=>q.contentKey+':'+e));console.warn('quality errors',errs.length,errs.slice(0,20));expect(errs).toEqual([]);
let run=1,maxRun=1;for(let i=1;i<all.length;i++){run=all[i].answer[0]===all[i-1].answer[0]?run+1:1;maxRun=Math.max(maxRun,run);}
const longest=all.filter(q=>{const l=q.options.map((o:string)=>o.length);return l['ABCD'.indexOf(q.answer[0])]===Math.max(...l)&&l.filter((x:number)=>x===Math.max(...l)).length===1;}).length;
console.warn('maxRun',maxRun,'longestRatio',(longest/all.length).toFixed(3));});});
