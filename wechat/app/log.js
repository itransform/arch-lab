// ArchLab Copyright (c) 2026 lutao. All rights reserved.
const { merge } = require('./core')
const key = 'archlab_log_v1'
const indexKey = key + '_index'
const part = i => key + '_part_' + i
const bytes = s => encodeURIComponent(s).replace(/%../g, 'x').length
const limit = 950000

// A committed prefix survives an interrupted append. Never rewrite sealed parts.
function read() {
  const base = wx.getStorageSync(key)
  const raw = wx.getStorageSync(indexKey)
  const first = JSON.parse(base || '[]')
  if (!Array.isArray(first)) throw Error('记录损坏')
  if (!raw) return { rows: merge(first), count: 0, tail: [], warn: bytes(base || '[]') >= 850000 }
  const { count, length } = JSON.parse(raw)
  if (!base || !Number.isSafeInteger(count) || count < 1 ||
      !Number.isSafeInteger(length) || length < 1) throw Error('索引损坏')
  const parts = [first]
  for (let i = 1; i <= count; i++) {
    const rows = JSON.parse(wx.getStorageSync(part(i)))
    if (!Array.isArray(rows) || !rows.length || (i === count && rows.length < length))
      throw Error('分段损坏')
    parts.push(i === count ? rows.slice(0, length) : rows)
  }
  return { rows: merge(...parts), count, tail: parts[count], warn: true }
}

function save(rows) {
  const current = read()
  const all = merge(current.rows, rows)
  if (all.length !== rows.length) throw Error('记录已变更，请重新载入')
  if (all.length === current.rows.length) return current.warn
  if (!current.count) {
    const str = JSON.stringify(all)
    const size = bytes(str)
    if (size <= limit) {
      wx.setStorageSync(key, str)
      return size >= 850000
    }
    if (!wx.getStorageSync(key)) wx.setStorageSync(key, '[]')
  }
  const known = new Set(current.rows.map(row => row.id))
  let count = current.count || 1
  let tail = current.tail
  let size = bytes(JSON.stringify(tail))
  for (const row of all) {
    if (known.has(row.id)) continue
    const n = bytes(JSON.stringify(row))
    if (n + 2 > limit) throw Error('单条记录过大')
    if (size + n + Number(tail.length > 0) > limit) {
      wx.setStorageSync(part(count++), JSON.stringify(tail))
      tail = []
      size = 2
    }
    size += n + Number(tail.length > 0)
    tail.push(row)
  }
  wx.setStorageSync(part(count), JSON.stringify(tail))
  // Commit last. Until then the old index hides any uncommitted suffix.
  wx.setStorageSync(indexKey, JSON.stringify({ count, length: tail.length }))
  return true
}
module.exports = { read, save }
