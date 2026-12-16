const assert = require('node:assert/strict')
const { bank } = require('./app/bank')
const store = new Map()
let def
global.Page = p => { def = p }
global.wx = {
  getStorageSync: k => store.get(k),
  setStorageSync: (k, v) => store.set(k, v),
  showToast() {},
  pageScrollTo() {},
}
require('./app/pages/home/index')
function boot() {
  const p = { ...def, data: { ...def.data }, setData(patch) { Object.assign(this.data, patch) } }
  p.onLoad()
  p.onShow()
  return p
}
const event = dataset => ({ currentTarget: { dataset } })
const fixedTime = Date.now()
Date.now = () => fixedTime
let page = boot()
const start = mode => page.start(event({ mode }))
function answer(correct) {
  const a = page.data.q.a
  const pick = correct ? a : (a === 'A' ? 'B' : 'A')
  page.answer(event({ pick }))
  page.answer(event({ pick }))
}
start('fresh')
const ids = new Set()
for(let i = 1; i <= 10; i++) {
  if (i === 4) {
    const id = page.data.q.id
    page = boot()
    assert.equal(page.data.remaining, 7)
    start('fresh')
    assert.equal(page.data.q.id, id)
  }
  ids.add(page.data.q.id)
  assert.equal(page.data.position, i)
  answer(i > 2)
  assert.equal(page.rows.length, i)
  assert.equal(page.data.hasNext, i < 10)
  if (i < 10) page.next()
}
assert.equal(ids.size, 10)
page.close()
assert.equal(page.data.remaining, 0)
start('wrong')
const first = page.data.q.id
answer(false)
page.next()
assert.notEqual(page.data.q.id, first)
answer(false)
assert.equal(page.data.hasNext, false)
assert.equal(page.data.summary.wrong, 2)
page.close()
start('wrong')
answer(true)
page.next()
answer(true)
assert.equal(page.data.summary.wrong, 0)
store.clear()
store.set('archlab_log_v1', JSON.stringify(bank.slice(0,-2).map((q,i) =>
  ({ id: 'record__'+i, q:q.id, t:Date.now(), pick:q.a, key:q.a }))))
page = boot()
assert.equal(page.data.batchSize, 2)
start('fresh')
answer(true)
page.next()
answer(true)
page.close()
assert.equal(boot().data.batchSize, 0)
console.log('resume, duplicate taps, review rotation and final partial batch OK')

const {domains,topics} = require('./app/practice')
assert.equal(topics.length, 61)
assert(topics.every(t=>t.lesson && t.lesson.definition))
assert.equal(page.data.progress.reduce((n,p)=>n+p.total,0),bank.length)
store.clear()
page=boot()
const scope=domains.indexOf('架构设计')
page.scopeChange({detail:{value:scope}})
for (const i of [0,1,3]) {
  page.choose(event({i}))
  page.practice(event({}))
  const list = page.data.marks
  assert.equal(list.length,10)
  assert.equal(new Set(list.map(m=>m.id)).size,10)
  for (const mark of list) {
    const q=bank.find(q=>q.id===mark.id)
    assert(topics.some(t=>t.name===q.k && t.domain==='架构设计'))
  }
  if(i===1){
    answer(false)
    assert.equal(page.data.marks[0].state,'bad')
    page.next()
    answer(true)
    assert.equal(page.data.combo,1)
    assert.equal(page.data.correct,1)
  }
  page.close()
}
page.choose(event({i:2}))
page.practice(event({}))
assert.equal(page.data.sessionSize,1)
answer(true)
assert.equal(page.data.summary.wrong,0)
page.close()
page.read(event({name:topics[0].name}))
assert.equal(page.data.lesson.name,topics[0].name)
page.practice(event({name:topics[0].name}))
assert.equal(page.data.q.k,topics[0].name)
console.log('four modes, scoped practice, answer card, lesson drill and progress OK')
