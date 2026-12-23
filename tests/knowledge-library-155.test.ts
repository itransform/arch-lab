import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { createApp } from '../src/server/app.js';
import { CHAPTERS, defaultLibraryFilters, filterLibrary, highlightParts, matchingExcerpt, relatedChapters, splitPitfalls, type LibraryEntry, type LibraryPoint } from '../web/src/knowledge-library-model.js';

async function fixture() {
  const db = openDatabase(':memory:');
  const app = createApp({ db, config: {mode:'local',host:'127.0.0.1',port:8080,dbPath:':memory:',cookieSecure:false} });
  const auth=await app.request('/api/auth/bootstrap',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'qa155',password:'qa155-pass'})});
  expect(auth.status).toBe(201);
  const cookie = auth.headers.get('set-cookie')!.match(/archlab_session=[^;]+/)![0];
  const get=(path:string)=>app.request(path,{headers:{cookie}});
  const points=(await (await get('/api/knowledge/map')).json() as {points:LibraryPoint[]}).points;
  return {db,app,get,points};
}

describe('知识库 #155',()=>{
  it('索引需要鉴权、全部动态知识点、只读且不公开答题/个人数据',async()=>{
    const {db,app,get,points}=await fixture();
    const snap=()=>['attempts','lesson_progress','review_cards','kp_mastery'].map(table=>db.prepare(`SELECT * FROM ${table}`).all());
    const before=snap();
    expect((await app.request('/api/knowledge/library')).status).toBe(401);
    const result=await get('/api/knowledge/library');
    expect(result.status).toBe(200);
    const {entries}=await result.json() as {entries:LibraryEntry[]};
    expect(new Set(entries.map(e=>e.slug))).toEqual(new Set(points.map(p=>p.slug)));
    expect(entries.length).toBeGreaterThan(0);
    expect(Object.keys(entries[0]).sort()).toEqual(['slug','title','definition','why','examFocus','pitfalls','mnemonic','essayOutline'].sort());
    expect((await get('/api/knowledge/library?userId=123')).status).toBe(400);
    expect((await get('/api/lessons/kp-302')).status).toBe(200);
    expect(snap()).toEqual(before);
    db.close();
  });
  it('全文搜到正文、大小写不敏感，章节/进度/频率交集，新增未映射不丢失',async()=>{
    const {db,get,points}=await fixture();
    const {entries}=await (await get('/api/knowledge/library')).json() as {entries:LibraryEntry[]};
    const index=new Map(entries.map(e=>[e.slug,e]));
    const query=(query:string)=>filterLibrary(points,index,{...defaultLibraryFilters(),query});
    for(const [term,slug] of [['aMaT','kp-104'],['bElAdY','kp-503'],['脏读','kp-202']]){
      const point=query(term).find(p=>p.slug===slug)!;
      expect(point).toBeDefined();
      expect(point.name.toLowerCase()).not.toContain(term.toLowerCase());
      expect(matchingExcerpt(point,index.get(slug),term)?.text.toLowerCase()).toContain(term.toLowerCase());
    }
    const target=points.find(p=>p.slug==='kp-104')!;
    const testPoints=[{...target,studied:true,frequencyTier:'high'}, {...target,slug:'new-slug',studied:false,frequencyTier:'low'}];
    expect(filterLibrary(testPoints,index,{...defaultLibraryFilters(),query:'AMAT',chapter:'2',progress:'studied',frequency:'high'}).map(p=>p.slug)).toEqual(['kp-104']);
    expect(filterLibrary(testPoints,index,{...defaultLibraryFilters(),chapter:'other'}).map(p=>p.slug)).toEqual(['new-slug']);
    expect(filterLibrary(points,index,{...defaultLibraryFilters(),chapter:'20'})).toEqual([]);
    expect(query('  ').length).toBe(points.length);
    expect(query('<img onerror=1>').length).toBe(0);
    expect(CHAPTERS).toHaveLength(20);
    expect(relatedChapters('new-slug')).toEqual([]);
    db.close();
  });
  it('高亮仅分割字面量且原文完全保留，易混点兼容旧格式',()=>{
    const original='<script> C++ .* AMAT </script>';
    const parts=highlightParts(original,'C++ .* amat');
    expect(parts.map(p=>p.text).join('')).toBe(original);
    expect(parts.filter(p=>p.match).map(p=>p.text)).toEqual(['C++','.*','AMAT']);
    expect(splitPitfalls('概念|说明；\n第二项|说明')).toEqual(['概念：说明','第二项：说明']);
  });
});
