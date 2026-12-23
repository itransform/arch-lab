// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
import { useMemo } from 'react';
import { Select } from './Select.js';
import { CHAPTERS, CHAPTER_SOURCE, defaultLibraryFilters, filterLibrary, highlightParts, isExtension,
  matchingExcerpt, relatedChapters, type LibraryEntry, type LibraryFilters, type LibraryPoint } from './knowledge-library-model.js';
import './knowledge-library.css';

export function Highlight({ text, query }: { text:string; query:string }) {
  return <>{highlightParts(text,query).map((part,i) => part.match ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>)}</>;
}
interface Props {
  points: LibraryPoint[]; index: LibraryEntry[]; filters: LibraryFilters;
  setFilters: (state: LibraryFilters) => void; openLesson: (slug: string) => void;
  status: 'loading' | 'ready' | 'error'; retry: () => void;
}
export function KnowledgeLibrary({ points,index,filters,setFilters,openLesson,status,retry }: Props) {
  const entries=useMemo(()=>new Map(index.map(item=>[item.slug,item])),[index]);
  const visible=useMemo(()=>filterLibrary(points,entries,filters),[points,entries,filters]);
  const chapterCounts=useMemo(()=>new Map(CHAPTERS.map(ch=>[ch.id,points.filter(p=>relatedChapters(p.slug).includes(ch.id)).length])),[points]);
  const missing=CHAPTERS.filter(ch=>!chapterCounts.get(ch.id));
  const update = <K extends keyof LibraryFilters>(key:K,value:LibraryFilters[K])=>setFilters({...filters,[key]:value});
  const studied=points.filter(p=>p.studied).length;
  return <div className="knowledge-library">
    <section className="panel kl-intro">
      <div><h2>按教材找知识，学完马上练</h2><p className="muted">查关键词、按章节复习，或筛选未学与待复测知识。进入条目阅读原理和易混点，再做变式题检验。</p></div>
      <div className="kl-stats">
        <span><strong>{status==='ready'?points.length:'…'}</strong>知识点</span>
        <span><strong>{status==='ready'?studied:'…'}</strong>已学</span>
        <span><strong>{status==='ready'?points.length-studied:'…'}</strong>待学</span>
        <span><strong>{status==='ready'?missing.length:'…'}</strong>章节待补</span>
      </div>
    </section>
    <section className="panel kl-filters" aria-label="知识库检索筛选">
      <label className="kl-search"><span>全文检索</span><input type="search" aria-label="知识库全文检索" placeholder="查定义、考试考法、易混点，例如 CAP、隔离级别" maxLength={120} value={filters.query} onChange={e=>update('query',e.target.value)} /></label>
      <div className="kl-row">
        <div className="kl-control"><span>教材章节</span><Select ariaLabel="教材章节" value={filters.chapter} onChange={value=>update('chapter',value)}
          options={[{value:'all',label:'全部章节'}, ...CHAPTERS.map(ch=>({value:String(ch.id),label:`第${ch.id}章 ${ch.name}（${chapterCounts.get(ch.id)} 点${!chapterCounts.get(ch.id)?' · 待补':''}）`})),{value:'other',label:'拓展 / 待定位'}]} /></div>
        <div className="kl-control"><span>学习进度</span><Select ariaLabel="学习进度" value={filters.progress} onChange={value=>update('progress',value as LibraryFilters['progress'])}
          options={[{value:'all',label:'全部进度'},{value:'studied',label:'已学'},{value:'unlearned',label:'未学'},{value:'retest',label:'待复测'}]} /></div>
        <button className="ghost" onClick={()=>setFilters(defaultLibraryFilters())}>清空筛选</button>
      </div>
      <p className="muted kl-note">章节是依据<a href={CHAPTER_SOURCE} target="_blank" rel="noreferrer">教程第 2 版公开目录</a>整理的相关导航（可多章对应），不代表官方大纲覆盖或考频。实际对照与核验仍在进行。</p>
    </section>
    {status==='loading' ? <p role="status" className="panel">正在加载知识库索引…</p> : status==='error' ? <div role="alert" className="panel">知识库加载失败，请重试。 <button className="ghost small" onClick={retry}>重新加载</button></div> :
    <>
      <p className="kl-result muted" aria-live="polite">匹配 {visible.length} / {points.length} 个知识点{filters.query.trim() && ' · 高亮显示命中片段'}</p>
      {visible.length===0 ? <div className="panel"><h3>没有匹配内容</h3><p className="muted">{filters.chapter!=='all' && filters.chapter!=='other' && !chapterCounts.get(Number(filters.chapter)) ? '本章待补，暂没有关联知识点。' : '换个关键词或清空筛选，再试一次。'}</p><button onClick={()=>setFilters(defaultLibraryFilters())}>查看全部知识</button></div> :
      <div className="kl-grid">{visible.map(p=>{
        const entry=entries.get(p.slug);
        const excerpt=matchingExcerpt(p,entry,filters.query);
        const tags=relatedChapters(p.slug);
        const definition=entry?.definition || p.essence;
        return <button key={p.slug} className="kp-card kl-card" onClick={()=>openLesson(p.slug)}>
          <span className="kl-card-title"><Highlight text={p.name} query={filters.query}/><span className={'kl-status '+(p.studied?'kl-studied':'')}>{p.studied?'已学':'待学'}</span></span>
          <span className="kl-summary"><Highlight text={definition} query={filters.query}/></span>
          {excerpt && <span className="kl-hit"><b>{excerpt.label} · 命中</b><Highlight text={excerpt.text} query={filters.query}/></span>}
          <span className="kl-chapters">{tags.map(id=><span key={id}>第{id}章</span>)}{(!tags.length||isExtension(p))&&<span>拓展 / 待定位</span>}</span>
          <span className="kl-meta muted">{p.domainName} · {p.frequencyLabel} · {p.questionCount} 道可练题{p.needsRetest?' · 待复测':''}</span>
        </button>;
      })}</div>}
    </>}
  </div>;
}
