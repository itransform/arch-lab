const assert = require('node:assert/strict')
const { report, merge, questions } = require('./app/core')
const q = questions.values().next().value
const t = Date.now() - 86400001
const e = {
  id: 'abcdefg1',
  q: q.id,
  t,
  pick: q.a === 'A' ? 'B' : 'A',
  key: q.a,
}
const redo = { ...e, id: 'abcdefg2', t: t + 10, pick: q.a }
const later = { ...redo, id: 'abcdefg3', t: t + 86400000 }
assert.equal(merge([e], [e]).length, 1)
assert.throws(() => merge([e], [{ ...redo, id: e.id }]))
assert.equal(report([e]).due.length, 1)
const s = report([e, redo, later]).summary
assert.equal(s.accuracy, '0%')
assert.equal(s.retry, '100%')
assert.equal(s.delayed, 1)
assert.equal(s.later, '100%')
assert.equal(s.wrong, 0)
console.log(questions.size, 'questions, scoring & review OK')
const Module = require('module')
const orig = Module._load
let owner = 'owner',
  storage = '',
  fail = false,
  files = {},
  logs = [],
  snap = []
process.env.OWNER_OPENID = owner
const db = {
  command: { gt: (x) => x, lt: (x) => x },
  collection: (name) => {
    const list = name === 'study_attempts' ? logs : snap
    return {
      doc: (id) => ({
        set: async ({ data }) => list.push({ _id: id, ...data }),
        remove: async () =>
          list.splice(
            list.findIndex((x) => x._id === id),
            1,
          ),
      }),
      where: (f) => ({
        orderBy() {
          return this
        },
        limit(n) {
          return {
            get: async () => ({
              data: list
                .filter((x) =>
                  f.day ? x.day < f.day : !f._id || x._id === f._id,
                )
                .slice(0, n),
            }),
          }
        },
      }),
    }
  },
}
const mock = {
  init() {},
  getWXContext: () => ({ OPENID: owner }),
  database: () => db,
  uploadFile: async (f) => {
    files[f.cloudPath] = JSON.parse(f.fileContent)
    return { fileID: f.cloudPath }
  },
  deleteFile: async () => ({ fileList: [{ status: 0 }] }),
}
Module._load = function (id, ...rest) {
  if (id === 'wx-server-sdk') return mock
  return orig.call(this, id, ...rest)
}
const { main } = require('./functions/study')
Module._load = orig
let page
global.Page = (p) => (page = p)
const otherStorage = new Map()
global.wx = {
  getStorageSync: k => k === 'archlab_log_v1' ? storage : otherStorage.get(k),
  setStorageSync: (k, v) => {
    if (k !== 'archlab_log_v1') return otherStorage.set(k, v)
    storage = v
  },
  showToast() {},
  pageScrollTo() {},
  cloud: {
    callFunction: async ({ data }) => {
      if (fail) throw Error()
      return { result: await main(data) }
    },
  },
}
require('./app/pages/home/index')
page.setData = (patch) => Object.assign(page.data, patch)
async function run() {
  page.onLoad()
  page.start({ currentTarget: { dataset: { mode: 'fresh' } } })
  const submit = () =>
    page.answer({ currentTarget: { dataset: { pick: 'B' } } })
  submit()
  submit()
  assert.equal(JSON.parse(storage).length, 1)
  page.cloud = true
  fail = true
  await page.sync()
  assert.equal(logs.length, 0)
  fail = false
  await page.sync()
  await page.sync()
  assert.equal(logs.length, 1)
  assert.equal(
    (await main({ action: 'append', rows: JSON.parse(storage) })).ok,
    true,
  )
  assert.equal(logs.length, 1)
  storage = ''
  page.onLoad()
  await page.sync()
  assert.equal(JSON.parse(storage).length, 1)
  owner = 'stranger'
  assert.equal((await main({ action: 'read' })).ok, false)
  owner = undefined
  snap.push({ _id: 'old', day: '2000-01-01' })
  await main({ Type: 'Timer', TriggerName: 'daily' })
  assert.deepEqual(Object.values(files)[0].rows, JSON.parse(storage))
  assert.equal(snap.length, 1)
  console.log(
    'offline, replay, restore, access control and snapshot rotation OK (mock)',
  )
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
for (const pagePath of require('./app/app.json').pages) {
  require('./app/' + pagePath + '.json')
  for (const ext of ['js','wxml','wxss']) assert(require('fs').existsSync(__dirname+'/app/'+pagePath+'.'+ext))
}
