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
module.exports = { merge }
