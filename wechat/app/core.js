const { bank } = require('./bank')
const { scheduleSm2, SM2_INITIAL } = require('./sm2')
const questions = new Map(bank.map((q) => [q.id, q]))
const DAY = 86400000
function merge(...lists) {
  const all = new Map()
  for (const list of lists)
    for (const e of list) {
      if (
        !e ||
        !/^[a-z0-9_-]{8,60}$/.test(String(e.id)) ||
        typeof e.id !== 'string' ||
        typeof e.q !== 'string' ||
        !e.q ||
        e.q.length > 150 ||
        !Number.isSafeInteger(e.t) ||
        e.t < 1 ||
        e.t > Date.now() + DAY ||
        !['A', 'B', 'C', 'D'].includes(e.pick) ||
        !['A', 'B', 'C', 'D'].includes(e.key)
      )
        throw Error('无效记录')
      const row = { id: e.id, q: e.q, t: e.t, pick: e.pick, key: e.key }
      if (
        all.has(e.id) &&
        JSON.stringify(all.get(e.id)) !== JSON.stringify(row)
      )
        throw Error('记录冲突')
      all.set(e.id, row)
    }
  return [...all.values()].sort((a, b) => a.t - b.t || a.id.localeCompare(b.id))
}
function rate(rows) {
  return rows.length
    ? Math.round(
        (100 * rows.filter((e) => e.pick === e.key).length) / rows.length,
      ) + '%'
    : '—'
}
function report(rows, now = Date.now()) {
  const states = new Map(),
    first = [],
    repeat = [],
    later = [],
    groups = new Map()
  for (const e of rows) {
    const q = questions.get(e.q)
    if (!q) continue
    const prev = states.get(e.q),
      ok = e.pick === e.key
    if (!prev) {
      first.push(e)
      if (!groups.has(q.k)) groups.set(q.k, [])
      groups.get(q.k).push(e)
    } else {
      repeat.push(e)
      if (prev.miss && e.t - prev.miss >= DAY) later.push(e)
    }
    const sm = scheduleSm2(prev ? prev.sm : SM2_INITIAL, ok ? 4 : 1)
    states.set(e.q, {
      sm,
      due: e.t + sm.intervalDays * DAY,
      wrong: !ok,
      miss: !ok
        ? e.t
        : prev && prev.miss && e.t - prev.miss < DAY
          ? prev.miss
          : 0,
    })
  }
  const due = bank
    .filter((q) => states.has(q.id) && states.get(q.id).due <= now)
    .sort((a, b) => states.get(a.id).due - states.get(b.id).due)
  const wrong = bank.filter((q) => states.has(q.id) && states.get(q.id).wrong)
  const fresh = bank.filter((q) => !states.has(q.id))
  const weak = [...groups]
    .map(([name, g]) => ({
      name,
      n: g.length,
      rate: rate(g),
      errors: g.filter((e) => e.pick !== e.key).length,
    }))
    .filter((x) => x.errors)
    .sort((a, b) => b.errors - a.errors)
    .slice(0, 5)
  const past = first.filter((e) => questions.get(e.q).past)
  const summary = {
    n: first.length,
    total: bank.length,
    attempts: rows.length,
    accuracy: rate(first),
    retry: rate(repeat),
    retries: repeat.length,
    later: rate(later),
    delayed: later.length,
    past: rate(past),
    pastN: past.length,
    due: due.length,
    wrong: wrong.length,
    weak,
    recent: rate(first.slice(-50)),
    recentN: Math.min(first.length, 50),
  }
  return { fresh, due, wrong, summary }
}
module.exports = { merge, report, questions }
