const { bank } = require('./bank')
const topics = require('./topics')
const byName = new Map(topics.map(t => [t.name, t]))
const domains = ['全部领域', ...new Set(topics.map(t => t.domain)), '未分类']
function topic(q) {
  return byName.get(q.k) || { domain: '未分类', order: 9999, frequency: 0 }
}
const modes = [
  { id:'smart', title:'智能推荐', desc:'到期优先，兼顾新题与薄弱考点' },
  { id:'sequence', title:'顺序刷题', desc:'未做优先，按考点顺序练习' },
  { id:'wrong', title:'错题攻坚', desc:'重做上次答错的题' },
  { id:'random', title:'随机刷题', desc:'在选定范围内随机抽题' },
]
function dashboard(rows, stats) {
  const latest = new Map(rows.map(r => [r.q, r]))
  const counts = new Map()
  for (const r of rows) counts.set(r.q, (counts.get(r.q) || 0) + 1)
  const progress = domains.map((name, index) => {
    const pool = bank.filter(q => !index || topic(q).domain === name)
    const tried = pool.map(q => latest.get(q.id)).filter(Boolean)
    const correct = tried.filter(r => r.pick === r.key).length
    return { name, index, total:pool.length, n:tried.length,
      percent:pool.length ? Math.round(100 * tried.length / pool.length) : 0,
      accuracy:tried.length ? Math.round(100 * correct / tried.length)+'%' : '—' }
  })
  const due = new Set(stats.due.map(q => q.id))
  const ranked = topics.map(t => {
    const pool = bank.filter(q => q.k === t.name)
    const tried = pool.map(q => latest.get(q.id)).filter(Boolean)
    const errors = tried.filter(r => r.pick !== r.key).length
    const waiting = pool.filter(q => due.has(q.id)).length
    return {name:t.name, domain:t.domain, label:t.label, errors, waiting, n:tried.length,
      rate:tried.length ? errors / tried.length : 0, frequency:t.frequency, total:pool.length}
  }).filter(t => t.total).sort((a,b) => b.waiting-a.waiting || b.errors-a.errors || b.frequency-a.frequency)
  return { counts, due, progress, ranked, rates:new Map(ranked.map(t => [t.name,t.rate])) }
}
function select(mode, index, stats, board, name) {
  const pool = (mode === 'wrong' ? stats.wrong : bank)
    .filter(q => (!index || topic(q).domain === domains[index]) && (!name || q.k === name))
  const {counts, due, rates} = board
  const n = q => counts.get(q.id) || 0
  if (mode === 'sequence') {
    pool.sort((a,b) => Number(!!n(a))-Number(!!n(b)) ||
      topic(a).order-topic(b).order || n(a)-n(b))
  } else {
    for (let i=pool.length-1;i>0;i--) {
      const j = Math.floor(Math.random()*(i+1))
      const tmp = pool[i]
      pool[i] = pool[j]
      pool[j] = tmp
    }
    if (mode === 'smart') pool.sort((a,b) =>
      Number(due.has(b.id))-Number(due.has(a.id)) || n(a)-n(b) ||
      (rates.get(b.k)||0)-(rates.get(a.k)||0) || topic(b).frequency-topic(a).frequency)
  }
  return pool.slice(0,10)
}
module.exports = {dashboard,select,topics,domains,modes}
