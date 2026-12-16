const fs = require('node:fs')
const ts = require('typescript')
process.chdir(__dirname)
const names = Object.fromEntries(
  require('../content/knowledge.json').points.map((p) => [p.slug, p.name]),
)
const past = require('../content/past-exam.json')
const seen = new Set()
const bank = [
  ...past.questions,
  ...require('../content/questions.json').questions,
]
  .filter(
    (q) =>
      q.reviewStatus === 'approved' &&
      q.subject === 'comprehensive' &&
      !q.imageRef &&
      q.qtype === 'single' &&
      q.options.length === 4 &&
      q.answer.length === 1 &&
      /^[ABCD]$/.test(q.answer[0]),
  )
  .filter((q) => {
    const key = q.stem.replace(/\s/g, '') + q.options.join('')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  .map((q) => ({
    id: q.contentKey,
    k: names[q.kpSlug] || q.kpSlug,
    s: q.stem,
    o: q.options,
    a: q.answer[0],
    x: q.explanation,
    source: q.sourceNote,
    past: !!q.examYear,
  }))
if (new Set(bank.map((q) => q.id)).size !== bank.length) throw Error('重复题号')
fs.writeFileSync(
  'app/bank.js',
  'module.exports=' + JSON.stringify({ bank, credit: past.attribution }),
)
fs.writeFileSync(
  'app/sm2.js',
  ts.transpileModule(fs.readFileSync('../src/domain/sm2.ts', 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2018,
    },
  }).outputText,
)
if (!fs.existsSync('app/settings.js'))
  fs.writeFileSync('app/settings.js', "module.exports={env:''}")
console.log(
  bank.length,
  bank.filter((q) => q.past).length,
  fs.statSync('app/bank.js').size,
)

const knowledge = require('../content/knowledge.json')
const domains = Object.fromEntries(knowledge.domains.map(d => [d.slug, d.name]))
const topics = knowledge.points.map(p => ({
  name: p.name, domain: domains[p.domainSlug], order: p.sortOrder,
  frequency: p.examFrequency, label: p.frequencyLabel,
  lesson: knowledge.lessons.find(l => l.kpSlug === p.slug),
}))
fs.writeFileSync('app/topics.js', 'module.exports=' + JSON.stringify(topics))
