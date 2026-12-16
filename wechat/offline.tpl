<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ArchLab · 综合知识自测</title>
<style>
*{box-sizing:border-box}body{background:#f4f5ef;color:#153d35;font:16px/1.65 system-ui;margin:0}
main{max-width:720px;margin:auto;padding:24px 18px 60px}header,.row{display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap}
header{font-weight:750;font-size:22px;margin-bottom:24px}small,footer{font-size:13px;color:#526c65}section,article,button{border-radius:16px;padding:20px;background:white;margin:12px 0;border:0}
section{background:#123f37;color:white;padding:28px}strong{display:block;color:#cff694;font-size:54px}
button{font:inherit;cursor:pointer;font-weight:600;background:#e0ebe4;color:inherit;padding:13px;flex:1}button:hover{box-shadow:inset 0 0 0 2px #64a88d}button:disabled{cursor:default}
.primary{background:#116854;color:white}.opt{display:block;background:white;text-align:left;width:100%;font-weight:400;white-space:pre-wrap}
.good{background:#ccf1d6}.bad{background:#ffdfd7}h2{font-size:20px;white-space:pre-wrap;margin:8px 0}article div{padding:7px 0}
pre{font:inherit;white-space:pre-wrap}footer,article,button,h2{overflow-wrap:anywhere}button:disabled:not(.opt){opacity:.55}
</style>
<main><header>ArchLab <small>个人离线版　/　综合知识</small></header><div id="root"></div>
<footer>仅保存在当前浏览器。更换设备、移动文件或清理数据前，请导出 JSON 备份。<p id="source"></p></footer></main>
<input type="file" hidden id="file" accept=".json">
<script>
const mods={},require=k=>mods[k];
/*MODULES*/
const {report,merge,questions}=require('./core'),root=document.getElementById('root'),file=document.getElementById('file')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const credit=require('./bank').credit
document.getElementById('source').textContent=credit.sourceRepository+' · 上游 '+credit.upstreamRepository+' · '+credit.license+' '+credit.licenseUrl+'。已筛选整理，仅供个人学习，答案未经官方核验。'
const key='archlab_log_v1'
let rows=[],q,mode,answered
function line(a,b){return '<div class="row">'+esc(a)+'<b>'+esc(b)+'</b></div>'}
function home(){
 const s=report(rows).summary
 root.innerHTML='<section>新题首次正确率<strong>'+s.accuracy+'</strong>已练 '+s.n+' / '+s.total+' 题　累计作答 '+s.attempts+' 次</section>'+
 '<div class="row"><button class="primary" onclick="start(0)">练习新题</button><button onclick="start(1)">到期复习 '+s.due+'</button><button onclick="start(2)">错题重做 '+s.wrong+'</button></div>'+
 '<article><h2>我的水平</h2>'+line('最近 '+s.recentN+' 道新题',s.recent)+line('历年首次 · '+s.pastN+' 题',s.past)+line('重复练习 · '+s.retries+' 次',s.retry)+line('错后至少 24 小时再测 · '+s.delayed+' 次',s.later)+'<small>仅反映综合知识练习表现，样本少时波动较大。</small></article>'+
 (s.weak.length?'<article><h2>优先复习</h2>'+s.weak.map(x=>line(x.name,'首次错 '+x.errors+' / '+x.n)).join('')+'</article>':'')+
 '<div class="row"><button onclick="backup()">导出备份</button><button onclick="file.click()">合并备份</button></div>'
 scrollTo(0,0)
}
function save(batch){
 const all=merge(rows,JSON.parse(localStorage.getItem(key)||'[]'),batch)
 localStorage.setItem(key,JSON.stringify(all));rows=all
}
function start(i){
 const list=report(rows)[['fresh','due','wrong'][i]]
 if(!list.length){home();alert('当前没有此类题目');return}
 mode=i;answered=false;q=list[i?0:Math.floor(Math.random()*list.length)]
 render()
}
function render(pick){
 root.innerHTML='<button onclick="home()">‹ 返回概览</button>　'+(q.past?'历年题':'变式题')+' · 单选<h2>'+esc(q.s)+'</h2>'+
 q.o.map((o,i)=>{const c='ABCD'[i];return '<button class="opt '+(pick?(q.a===c?'good':pick===c?'bad':''):'')+'" '+(pick?'disabled':'')+' onclick="answer('+i+')">'+c+'　'+esc(o)+'</button>'}).join('')+
 (pick?'<article><h2>'+(pick===q.a?'回答正确':'本次选了 '+pick)+' · 参考答案 '+q.a+'</h2><pre>'+esc(q.x||'暂无解析')+'</pre><small>'+esc(q.k+' · '+q.source)+'</small></article><button class="primary" onclick="start(mode)">下一题</button>':'')
 if(!pick)scrollTo(0,0)
}
function answer(i){
 if(answered)return
 const t=Date.now(),pick='ABCD'[i]
 try{save([{id:t.toString(36)+'_'+Math.random().toString(36).slice(2),q:q.id,t,pick,key:q.a}])}
 catch{return alert('未能保存，请先导出备份，检查浏览器存储权限或空间。')}
 answered=true;render(pick)
}
function backup(){
 const a=document.createElement('a');a.download='ArchLab-'+Date.now()+'.json'
 a.href=URL.createObjectURL(new Blob([JSON.stringify({version:1,rows})],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
file.onchange=async()=>{
 try{
  const b=JSON.parse(await file.files[0].text())
  if(b.version!==1||!Array.isArray(b.rows)||b.rows.some(e=>!questions.has(e.q)))throw Error()
  if(confirm('合并后新增 '+(merge(rows,b.rows).length-rows.length)+' 条，原记录保留。')){save(b.rows);home()}
 }catch{alert('导入失败，请检查备份和浏览器存储空间。')}
 file.value=''
}
try{rows=merge(JSON.parse(localStorage.getItem(key)||'[]'));home()}catch{root.textContent='浏览器存储不可用或记录损坏。请勿清空数据，请使用正常模式打开。'}
</script></html>
