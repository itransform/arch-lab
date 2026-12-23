import type { ContrastGroup } from './contrast-data.js';
export type State={index:number;selection:number|null;answers:readonly number[];phase:'answer'|'feedback'|'complete'|'study'};
export type Action={type:'choose';value:number}|{type:'submit'|'next'|'retry'|'study'};
export const initial=():State=>({index:0,selection:null,answers:[],phase:'answer'});
export function transition(state:State,action:Action,count:number):State{
 if(action.type==='retry')return initial();
 if(action.type==='study')return {...initial(),phase:'study'};
 if(action.type==='choose'&&state.phase==='answer'&&Number.isInteger(action.value)&&action.value>=0&&action.value<4)return {...state,selection:action.value};
 if(action.type==='submit'&&state.phase==='answer'&&state.selection!==null)return {...state,answers:[...state.answers,state.selection],phase:'feedback'};
 if(action.type==='next'&&state.phase==='feedback')return state.index+1<count?{...state,index:state.index+1,selection:null,phase:'answer'}:{...state,phase:'complete'};
 return state;
}
export const score=(group:ContrastGroup,state:State)=>state.answers.filter((a,i)=>group.questions[i]?.answer===a).length;
