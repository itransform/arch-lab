import {useEffect,useRef,useState} from 'react';
import {contrastGroups,type ContrastGroup} from './contrast-data.js';
import {initial,transition,score,type State,type Action} from './contrast-state.js';
import './contrast.css';
type Props={openLesson:(slug:string)=>void;onVariant:(slug:string)=>void;groups?:readonly ContrastGroup[]};
const letter=(i:number)=>String.fromCharCode(65+i);
function Resources({group,openLesson,onVariant}:Omit<Props,'groups'>&{group:ContrastGroup}){
 return <>
  <h3>概念对照表</h3>
  <div className="ct-table-wrap" tabIndex={0} role="region" aria-label="概念对照表">
   <table className="ct-table"><thead><tr>{['概念','定义','判定条件','常见错解','反例'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{group.rows.map(([term,...cells])=><tr key={term}><th scope="row">{term}</th>{cells.map((cell,i)=><td key={i}>{cell}</td>)}</tr>)}</tbody></table>
  </div>
  <p className="hint"><strong>适用边界：</strong>{group.boundary}</p>
  <h3>技术依据与延伸学习</h3>
  <ul className="ct-sources">{group.sources.map(([title,url,scope])=><li key={url}><a href={url} target="_blank" rel="noreferrer">{title}</a>：{scope}</li>)}</ul>
  <p className="muted">技术资料用于概念依据，练习及情境均自编，不代表官方考试频率或真题。</p>
  <div className="ct-links">{group.points.map(([slug,name])=><div key={slug}><strong>{name}</strong><button className="ghost small" onClick={()=>openLesson(slug)}>看知识精讲</button><button className="ghost small" onClick={()=>onVariant(slug)}>做知识点专项题（正式练习）</button></div>)}</div>
 </>;
}
export function ContrastDrill({group,state,dispatch,openLesson,onVariant}:Omit<Props,'groups'>&{group:ContrastGroup;state:State;dispatch:(action:Action)=>void}){
 const question=group.questions[state.index];
 if(state.phase==='study'||state.phase==='complete')return <>
  {state.phase==='complete'&&<p role="status" className="ct-score">本组结果：答对 {score(group,state)} / {group.questions.length} 题（仅本次）</p>}
  <button onClick={()=>dispatch({type:'retry'})}>{state.phase==='study'?'开始练习（不看解析）':'重新练习本组'}</button>
  <Resources group={group} openLesson={openLesson} onVariant={onVariant}/>
 </>;
 return <>
  <p className="muted">第 {state.index+1} / {group.questions.length} 题 · {state.phase==='answer'?'请选择一项再提交':'核对解析后继续'}</p>
  <fieldset className="ct-fieldset" disabled={state.phase==='feedback'}>
   <legend>{question.prompt}</legend>
   {question.options.map((option,i)=><label className="ct-option" key={i}><input type="radio" name={group.id+'-'+state.index} checked={state.selection===i} onChange={()=>dispatch({type:'choose',value:i})}/><span>{letter(i)}. {option.label}</span></label>)}
  </fieldset>
  {state.phase==='answer'?<div className="toolbar"><button disabled={state.selection===null} onClick={()=>dispatch({type:'submit'})}>提交答案</button>{state.index===0&&<button className="ghost" onClick={()=>dispatch({type:'study'})}>先学习对照表（退出本次作答）</button>}</div>:<div className="ct-feedback">
   <p className="ct-score" role="status">{state.selection===question.answer?'回答正确':'回答有误'} · 正确答案：{letter(question.answer)}</p>
   <ul>{question.options.map((option,i)=><li key={i}><strong>{letter(i)}（{i===question.answer?'正确项':'错项'}）</strong>：{option.reason}</li>)}</ul>
   <button onClick={()=>dispatch({type:'next'})}>{state.index+1===group.questions.length?'查看本组结果与对照表':'下一题'}</button>
  </div>}
 </>;
}
export function ContrastTraining({openLesson,onVariant,groups=contrastGroups}:Props){
 const [id,setId]=useState<string|null>(null);
 const [state,setState]=useState(initial);
 const heading=useRef<HTMLHeadingElement>(null);
 const listHeading=useRef<HTMLHeadingElement>(null);
 const group=groups.find(g=>g.id===id);
 useEffect(()=>{if(id)heading.current?.focus();else listHeading.current?.focus();},[id,state.index,state.phase]);
 function choose(next:string|null){setId(next);setState(initial());}
 return <div className="ct-root">
  <section className="panel ct-intro"><h2 ref={listHeading} tabIndex={-1}>易混辨析</h2><p>先做短情境单选，再核对逐项解析和对照表；选择一个专题，随时重做。</p><p className="muted">首批 {groups.length} 组原创训练 · 仅统计本组即时表现，不进入正式题库、模考、审核题数或学习记录；离开后不保存作答。</p></section>
  {!group?<div className="ct-grid">{groups.length===0?<p role="status">暂无辨析专题。</p>:groups.map(g=><button className="kp-card ct-card" key={g.id} onClick={()=>choose(g.id)}><strong>{g.title}</strong><span>{g.objective}</span><span className="muted">{g.questions.length} 道原创情境题 · {g.rows.length} 个概念</span><span>开始辨析 →</span></button>)}</div>:<section className="panel ct-drill"><button className="ghost small" onClick={()=>choose(null)}>← 返回专题（清除本次记录）</button><h2 ref={heading} tabIndex={-1}>{group.title}</h2><ContrastDrill group={group} state={state} dispatch={a=>setState(old=>transition(old,a,group.questions.length))} openLesson={openLesson} onVariant={onVariant}/></section>}
 </div>;
}
