const { dashboard, select, topics, domains, modes } = require('../../practice')
const { merge, report, questions } = require('../../core')
const { credit } = require('../../bank')
const { env } = require('../../settings')
const batchKey = 'archlab_fresh_batch_v1'
const key = 'archlab_log_v1'
function save(rows) {
  const str = JSON.stringify(rows)
  if (encodeURIComponent(str).replace(/%../g, 'x').length > 950000)
    throw Error('请导出记录')
  wx.setStorageSync(key, str)
}
function toast(title) {
  wx.showToast({ title, icon: 'none' })
}
Page({
  data: {
    summary: { weak: [], total: 1, n: 0 },
    online: false,
    tabs: ['刷题','知识精讲','领域进度','学习报告'],
    tab:0, domains, modes, choice:0, scope:0, lesson:null,
    lessons:topics.map(t => ({name:t.name,domain:t.domain,label:t.label})),
    marks:[], combo:0, correct:0, priority:[], progress:[],
    remaining: 0,
    batchSize: 0,
    sessionSize: 0,
    position: 0,
    hasNext: false,
    q: null,
    letters: ['A', 'B', 'C', 'D'],
    status: '仅本机保存 · 请定期导出',
    credit,
    providers: ['DeepSeek', '通义千问', 'GPT'],
    provider: 0,
    mode: 'fresh',
    pick: '',
    ai: '',
  },
  onLoad() {
    try {
      this.rows = merge(JSON.parse(wx.getStorageSync(key) || '[]'))
    } catch {
      this.setData({ status: '记录读取失败，已停止写入，请保留本地数据' })
      return
    }
    try {
      const ids = wx.getStorageSync(batchKey)
      if (Array.isArray(ids) && ids.length <= 10 && ids.every(id => questions.has(id)))
        this.batch = [...new Set(ids)]
    } catch { /* The answer log is independent of the practice queue. */ }
    this.update()
    if (env && wx.cloud) {
      try {
        wx.cloud.init({ env })
        this.cloud = true
        this.setData({ online: true })
        wx.onNetworkStatusChange((s) => {
          if (s.isConnected) this.sync()
        })
      } catch {
        this.setData({ status: '云初始化失败 · 仅本机保存' })
      }
    }
  },
  onShow() {
    if (this.rows) this.update()
    if (this.cloud) this.sync()
  },
  update() {
    this.stats = report(this.rows)
    const fresh = new Set(this.stats.fresh.map(q => q.id))
    const remaining = (this.batch || []).filter(id => fresh.has(id)).length
    this.board = dashboard(this.rows,this.stats)
    const data = { progress:this.board.progress.slice(1), priority:this.board.ranked.slice(0,5), summary: this.stats.summary, remaining,
      batchSize: Math.min(10, fresh.size) }
    if (this.data.q) data.hasNext = this.pending().length > 0
    this.setData(data)
  },
  switchTab(e) {
    this.setData({tab:Number(e.currentTarget.dataset.i),lesson:null})
    wx.pageScrollTo({scrollTop:0,duration:0})
  },
  choose(e) { this.setData({choice:Number(e.currentTarget.dataset.i)}) },
  scopeChange(e) { this.setData({scope:Number(e.detail.value)}) },
  focusDomain(e) {
    this.setData({scope:Number(e.currentTarget.dataset.i),tab:0})
    wx.pageScrollTo({scrollTop:0,duration:0})
  },
  read(e) {
    const name = e.currentTarget.dataset.name
    this.setData({tab:1,lesson:topics.find(t=>t.name===name)||null})
    wx.pageScrollTo({scrollTop:0,duration:0})
  },
  practice(e) {
    if (!this.board) return
    const name = e.currentTarget.dataset.name
    const mode = name ? 'smart' : modes[this.data.choice].id
    const list = select(mode,name ? 0 : this.data.scope,this.stats,this.board,name)
    if (!list.length) return toast(mode==='wrong'?'该范围暂无错题':'该范围暂无可练单选题')
    this.begin(mode,list.map(q=>q.id))
  },
  begin(mode,ids) {
    this.queue = ids.slice()
    this.setData({mode, sessionSize:ids.length, correct:0,combo:0,
      marks:ids.map((id,i)=>({id,no:i+1,state:''}))})
    this.next()
  },
  pending() {
    if (!['fresh','wrong','due'].includes(this.data.mode)) return this.queue.slice()
    const available = new Set(this.stats[this.data.mode].map(q => q.id))
    return this.queue.filter(id => available.has(id))
  },
  start(e) {
    if (!this.rows) return
    const mode = e.currentTarget.dataset.mode
    const list = this.stats[mode]
    if (!list.length) {
      toast('当前没有此类题目')
      return
    }
    if (mode === 'fresh') {
      if (!this.data.remaining) {
        const pool = list.slice()
        this.batch = []
        while (pool.length && this.batch.length < 10) {
          const index = Math.floor(Math.random() * pool.length)
          this.batch.push(pool.splice(index, 1)[0].id)
        }
        try { wx.setStorageSync(batchKey, this.batch) }
        catch { toast('本组进度暂时无法保存') }
      }
      this.queue = this.batch.slice()
    } else {
      // Snapshot the review list so a miss cannot reappear in this round.
      this.queue = list.map(q => q.id)
    }
    this.begin(mode,this.queue)
  },
  next() {
    const pending = this.pending()
    if (!pending.length) return this.close()
    const q = questions.get(pending.shift())
    this.queue = pending
    const previous = new Map(this.rows.map(r=>[r.q,r]))
    const marks = this.data.marks.map(m=>{
      const r = previous.get(m.id)
      return this.data.mode==='fresh' && r ? {...m,state:r.pick===r.key?'right':'bad'} : m
    })
    this.setData({ q,marks,correct:marks.filter(m=>m.state==='right').length, position: this.data.sessionSize - pending.length,
      hasNext: pending.length > 0, pick: '', ai: '', busy: false })
    wx.pageScrollTo({ scrollTop: 0, duration: 0 })
  },
  close() {
    this.setData({ q: null })
    this.update()
    wx.pageScrollTo({ scrollTop: 0, duration: 0 })
  },
  answer(e) {
    const { q, pick } = this.data
    if (!q || pick) return
    const last = this.rows[this.rows.length - 1]
    // Keep rapid local attempts in order even when the clock has coarse resolution.
    const now = Date.now()
    const t = last && last.t >= now && last.t < now + 1000 ? last.t + 1 : now,
      choice = e.currentTarget.dataset.pick
    try {
      const next = merge(this.rows, [
        {
          id: t.toString(36) + '_' + Math.random().toString(36).slice(2),
          q: q.id,
          t,
          pick: choice,
          key: q.a,
        },
      ])
      save(next)
      this.rows = next
    } catch {
      toast('未能保存，请先导出备份并检查空间')
      return
    }
    const ok = choice === q.a
    const marks = this.data.marks.map(m=>m.id===q.id ? {...m,state:ok?'right':'bad'} : m)
    this.setData({pick:choice,marks,combo:ok?this.data.combo+1:0,correct:this.data.correct+Number(ok)})
    this.update()
    this.sync(true)
  },
  call(action, args = {}) {
    return wx.cloud
      .callFunction({ name: 'study', data: { action, ...args } })
      .then((r) => {
        if (!r.result || !r.result.ok) throw Error('云服务未就绪')
        return r.result
      })
  },
  async sync(pushOnly) {
    if (!this.cloud) return pushOnly === true ? undefined : toast('本地版暂未连接云开发')
    if (this.syncing) {
      this.again = true
      if (pushOnly !== true) this.refresh = true
      return
    }
    this.syncing = true
    this.setData({ status: '同步中 · 本机已保存' })
    try {
      let cursor = '',
        remote = []
      if (pushOnly !== true || !this.known) {
        do {
          const page = await this.call('read', { cursor })
          remote.push(...page.rows)
          cursor = page.cursor
        } while (cursor)
        const ids = new Set(remote.map((e) => e.id))
        const merged = merge(this.rows, remote)
        save(merged)
        this.rows = merged
        this.update()
        this.known = ids
      }
      const merged = this.rows
      const pending = merged.filter((e) => !this.known.has(e.id))
      for (let i = 0; i < pending.length; i += 20) {
        const rows = pending.slice(i, i + 20)
        await this.call('append', { rows })
        rows.forEach((row) => this.known.add(row.id))
      }
      this.setData({ status: '已同步 ' + merged.length + ' 条 · 点击刷新' })
    } catch {
      this.known = null
      this.setData({ status: '同步未完成 · 记录保留在本机，点此重试' })
    } finally {
      this.syncing = false
      if (this.again) {
        this.again = false
        const full = this.refresh
        this.refresh = false
        this.sync(!full)
      }
    }
  },
  exportLog() {
    if (!this.rows) return
    const name = 'ArchLab-' + Date.now() + '.json'
    const filePath = wx.env.USER_DATA_PATH + '/' + name
    try {
      wx.getFileSystemManager().writeFileSync(
        filePath,
        JSON.stringify({ version: 1, rows: this.rows }),
        'utf8',
      )
      wx.shareFileMessage({
        filePath,
        fileName: name,
        fail: () => toast('未发送，请重试'),
      })
    } catch {
      toast('导出失败，请检查空间或微信版本')
    }
  },
  importLog() {
    if (!this.rows) return
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['json'],
      success: (r) => {
        try {
          const data = JSON.parse(
            wx.getFileSystemManager().readFileSync(r.tempFiles[0].path, 'utf8'),
          )
          if (
            data.version !== 1 ||
            !Array.isArray(data.rows) ||
            data.rows.some((e) => !questions.has(e.q))
          )
            throw Error()
          const n = merge(this.rows, data.rows).length - this.rows.length
          wx.showModal({
            title: '合并备份',
            content: '将新增 ' + n + ' 条，不删除原记录。',
            success: (v) => {
              if (!v.confirm) return
              try {
                const next = merge(this.rows, data.rows)
                save(next)
                this.rows = next
                this.update()
                this.sync(true)
              } catch {
                toast('合并未完成，请保留原备份')
              }
            },
          })
        } catch {
          toast('文件无效、题库不匹配或记录冲突')
        }
      },
    })
  },
  select(e) {
    this.setData({ provider: Number(e.detail.value), ai: '' })
  },
  explain() {
    if (!this.cloud) return toast('需先配置云开发与模型')
    const { q, pick, provider, providers, busy } = this.data
    if (!pick || busy) return
    wx.showModal({
      title: '使用 ' + providers[provider],
      content: '将向模型发送本题、选项、参考答案及你的选择，可能产生费用。',
      success: async (r) => {
        if (!r.confirm || this.data.busy) return
        this.setData({ busy: true })
        let ai
        try {
          ai = (
            await this.call('explain', {
              provider,
              pick,
              question: JSON.stringify([q.s, q.o, q.a]),
            })
          ).text
        } catch {
          ai = '暂时无法获取讲解，请检查云函数、模型配置和额度。'
        }
        if (this.data.q && this.data.q.id === q.id)
          this.setData({ ai, busy: false })
      },
    })
  },
})
