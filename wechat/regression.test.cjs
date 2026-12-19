// ArchLab Copyright (c) 2026 lutao. All rights reserved.
const assert = require('node:assert/strict')
const { bank } = require('./app/bank')
const store = new Map()
let def, warning, backup, failKey
global.Page = p => { def = p }
global.wx = {
  getStorageSync: k => store.get(k),
  setStorageSync(k, v) {
    if (k === failKey) throw Error('quota')
    store.set(k, v)
  },
  showToast({title}) { warning = title },
  pageScrollTo() {},
  env: { USER_DATA_PATH: '/mock' },
  getFileSystemManager: () => ({
    writeFileSync(_, data) { backup = data },
    readFileSync() { return backup },
  }),
  shareFileMessage() {},
  chooseMessageFile({success}) { success({tempFiles:[{path:'backup'}]}) },
  showModal({success}) { success({confirm:true}) },
}
require('./app/pages/home/index')
function boot() {
  const p = { ...def, data: { ...def.data }, setData(d) { Object.assign(this.data, d) } }
  p.onLoad()
  p.onShow()
  return p
}
const event = dataset => ({ currentTarget: { dataset } })
let page = boot()
const start = () => page.start(event({mode:'fresh'}))
const answer = () => page.answer(event({pick:page.data.q.a}))
start()
page.next()
assert.equal(page.data.position, 1)
for (let i=2; i<=10; i++) {
  answer()
  page.next()
  const id = page.data.q.id
  page.next()
  assert.equal(page.data.q.id, id)
  assert.equal(page.data.position, i)
  assert.equal(page.rows.length, i-1)
}
assert.equal(page.data.hasNext, false)
answer()
page.next()
page.next()
assert.equal(page.data.q, null)
console.log('duplicate next, unanswered and final item OK')

store.clear()
const key = 'archlab_log_v1'
const row = i => ({ id:'attempt_'+i, q:bank[0].id, t:i, pick:'A', key:'B' })
const rows = []
let size = 2
for (let i=1;; i++) {
  const r = row(i)
  const extra = Buffer.byteLength(JSON.stringify(r)) + Number(i>1)
  if (size + extra > 950000) break
  rows.push(r)
  size += extra
}
const original = JSON.stringify(rows)
assert.equal(Buffer.byteLength(original), size)
store.set(key, original)
page = boot()
assert.match(warning, /导出/)
start()
for (const suffix of ['_part_1','_index']) {
  failKey = key + suffix
  answer()
  assert.equal(page.data.pick, '')
  page.next()
  assert.equal(page.data.position, 1)
  assert.deepEqual(boot().rows, rows)
}
failKey = ''
answer()
page = boot()
assert.equal(page.rows.length, rows.length+1)
assert.equal(page.data.summary.wrong, 1)
assert.equal(page.data.summary.accuracy, '50%')
start()
failKey = key + '_index'
answer()
assert.equal(boot().rows.length, rows.length+1)
failKey = ''
answer()
page = boot()
page.exportLog()
assert.deepEqual(JSON.parse(backup).rows, page.rows)
assert.deepEqual(page.rows.slice(0, rows.length), rows)
assert.equal(store.get(key), original)
const expected = page.rows
store.clear()
page = boot()
page.importLog()
page.importLog()
assert.deepEqual(boot().rows, expected)
for (const value of store.values()) assert(Buffer.byteLength(value) <= 950000)
store.delete(key + '_part_1')
assert.equal(boot().rows, undefined)
console.log('legacy bytes', size, 'retry, restart, full export, duplicate import, missing part OK')
