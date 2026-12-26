'use strict'
const $ = (id) => document.getElementById(id)
const el = (tag, text = '', cls = '') => {
  const n = document.createElement(tag)
  n.textContent = text
  n.className = cls
  return n
}
const set = (id, t) => ($(id).textContent = t)
const demo = JSON.parse($('fixtures').textContent)
let source,
  board,
  report,
  dirty = false,
  timer,
  generation = 0
const descriptions = {
  PASS: '已核对全部端口',
  INCOMPLETE: '存在未解析的约束',
  FAIL: '发现管脚或时钟问题',
  REVIEW: '存在需要复核的约束',
}
function showError(message) {
  $('banner').hidden = !message
  set('banner', message || '')
}
function download(name, content) {
  const a = el('a')
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
function numbers() {
  const lines = $('code').value.split('\n').length
  const marks = new Map()
  for (const issue of report?.issues || []) {
    if (issue.line && !marks.has(issue.line))
      marks.set(issue.line, issue.severity === 'error' ? 'mark' : 'warn')
  }
  const fragment = document.createDocumentFragment()
  for (let i = 1; i <= Math.min(lines, 40000); i++)
    fragment.append(el('div', i, marks.get(i) || ''))
  $('gutter').replaceChildren(fragment)
  $('gutter').scrollTop = $('code').scrollTop
}
function locate(line) {
  if (!line) return
  const area = $('code'),
    lines = area.value.split('\n')
  if (line > lines.length) return
  const start = lines.slice(0, line - 1).reduce((n, s) => n + s.length + 1, 0)
  area.focus({ preventScroll: true })
  area.setSelectionRange(start, start + lines[line - 1].length)
  area.scrollTop = Math.max(0, 23 * (line - 1) - area.clientHeight / 2 + 24)
  area.scrollLeft = 0
  set('position', 'L' + line)
  if (area.getBoundingClientRect().top < 0 || area.getBoundingClientRect().bottom > innerHeight)
    area.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
function issues() {
  const pane = $('issues')
  pane.replaceChildren()
  if (!report) return
  const shown = report.issues.filter(
    (d) => $('kind').value === 'all' || d.severity === $('kind').value,
  )
  if (!shown.length) {
    const msg = report.issues.length
      ? '当前筛选没有结果。'
      : report.reference
        ? '已提取的属性与板卡参考一致。请继续核对原理图和 DRC。'
        : '结构检查完成。未对照板卡，无法判断管脚互换或电平标准是否正确。'
    pane.append(el('p', msg, 'empty good'))
  }
  for (const d of shown.slice(0, 500)) {
    const b = el('button', '', 'issue')
    const head = el('div', '', 'issue-top')
    head.append(
      el('span', d.code, 'flag ' + d.severity),
      el('b', d.port),
      el('small', d.line ? 'L' + d.line : '缺少约束'),
    )
    b.append(head, el('p', d.message))
    b.onclick = () => {
      pane.querySelector('.current')?.classList.remove('current')
      b.classList.add('current')
      if (d.line) locate(d.line)
      else {
        $('search').value = d.port
        table()
        $('rows').closest('section').scrollIntoView({ block: 'nearest' })
      }
    }
    pane.append(b)
  }
  if (shown.length > 500)
    pane.append(el('p', '当前仅显示前 500 条，完整结果可用命令行导出。', 'empty'))
}
function table() {
  const table = $('rows')
  table.replaceChildren()
  const q = $('search').value.trim().toLowerCase()
  if (!report) {
    set('showing', '')
    return
  }
  const problem = new Set(report.issues.flatMap((d) => [d.port, ...d.related]))
  const selected = report.rows.filter((r) => {
    if ($('problems').checked && !problem.has(r.name)) return false
    return [r.name, r.expected?.label, r.expected?.pin, r.pin, r.io, r.bank].some(
      (x) => x != null && String(x).toLowerCase().includes(q),
    )
  })
  const frag = document.createDocumentFragment()
  for (const r of selected) {
    const tr = el('tr'),
      p = r.expected
    const td = (str, bad = false) => el('td', str ?? '—', bad ? 'mismatch' : '')
    tr.append(
      el('td', r.name, problem.has(r.name) ? 'issue-name' : ''),
      td(p?.label),
      td(r.dir, !!p && r.dir !== p.dir),
      td(r.pin, !r.pin || (p && p.pin !== r.pin)),
      td(p?.pin),
      td(r.bank),
      td(r.io, !r.io || (p && p.io !== r.io)),
      td(p?.io),
      td(
        r.period_ns == null ? '—' : r.period_ns + ' ns',
        p && (p.period_ns ?? null) !== r.period_ns,
      ),
    )
    const location = td(null)
    const line = r.lines.pin || r.lines.io
    if (line) {
      const b = el('button', 'L' + line, 'textbtn')
      b.onclick = () => locate(line)
      location.replaceChildren(b)
    }
    tr.append(location)
    frag.append(tr)
  }
  table.append(frag)
  set('showing', selected.length + ' / ' + report.rows.length)
}
function analyze() {
  clearTimeout(timer)
  const counters = $('counter')
  counters.replaceChildren()
  showError('')
  try {
    report = PinLedger.analyze({
      net: source,
      board: $('useBoard').checked ? board : null,
      xdc: $('code').value,
      top: $('top').value.trim(),
    })
    const s = report.summary
    set('title', descriptions[report.status])
    set('part', report.top + '   /   ' + (report.reference?.part || '仅结构检查'))
    set('coverage', '解析 ' + s.parsed + ' / ' + s.statements + ' 条 · 范围外 ' + s.ignored + ' 条')
    for (const [n, t] of [
      [s.bound + '/' + s.ports, '已绑定'],
      [s.errors, '错误'],
      [s.warnings, '提醒'],
      [s.unsupported, '未解析'],
    ]) {
      const box = el('div', t, t !== '已绑定' && n > 0 ? 'bad' : '')
      box.prepend(el('b', n))
      counters.append(box)
    }
    if (!report.reference) showError('仅做结构检查。未核对具体管脚、方向、电平标准及板卡时钟。')
  } catch (err) {
    report = null
    set('title', '请检查输入文件')
    set('part', 'PINLEDGER')
    set('coverage', '分析中止')
    showError(err.message)
  }
  $('export').disabled = !report
  $('draft').disabled = !report?.canDraft
  $('outside').disabled = !report
  set('draftHint', report?.canDraft ? '仅从参考表生成' : '参考表需覆盖全部端口及方向')
  issues()
  table()
  numbers()
}
function reset(name) {
  generation++
  source = demo.net
  board = demo.board
  set('netName', 'ports.json')
  set('boardName', 'hx75.json')
  set('xdcName', name + '.xdc')
  $('useBoard').checked = true
  $('code').value = demo[name]
  $('top').value = ''
  $('search').value = ''
  $('problems').checked = false
  $('kind').value = 'all'
  $('code').scrollTop = 0
  $('code').scrollLeft = 0
  set('position', 'XDC')
  dirty = false
  analyze()
}
function defer() {
  clearTimeout(timer)
  $('draft').disabled = $('export').disabled = $('outside').disabled = true
  report = null
  issues()
  table()
  timer = setTimeout(analyze, 125)
}
$('code').oninput = () => {
  dirty = true
  set('position', '已改动')
  defer()
}
$('top').oninput = defer
$('code').onscroll = () => {
  $('gutter').scrollTop = $('code').scrollTop
}
$('kind').onchange = issues
$('search').oninput = table
$('problems').onchange = table
$('useBoard').onchange = analyze
$('save').onclick = () => {
  download('reviewed.xdc', $('code').value)
  dirty = false
}
$('export').onclick = () => {
  if (report) download('pins.csv', '\ufeff' + PinLedger.csv(report))
}
$('draft').onclick = () => {
  if (report?.canDraft) {
    set('draftText', PinLedger.draft(report))
    $('preview').showModal()
  }
}
$('getDraft').onclick = () => download('reference-only.xdc', $('draftText').textContent)
$('how').onclick = () => $('help').showModal()
$('outside').onclick = () => {
  if (!report) return
  const area = $('scopeList')
  area.replaceChildren()
  area.append(
    el('p', '范围外语句和不支持的语法均未验证。此页不检查引脚可布线性、Bank 供电或时序收敛。'),
  )
  const excluded = [...report.ignored, ...report.issues.filter((d) => d.severity === 'unsupported')]
  if (!excluded.length) area.append(el('p', '所有语句均在当前解析范围内。'))
  for (const d of excluded.slice(0, 500)) {
    const b = el('button', 'L' + d.line + ' · ' + (d.reason || d.message), 'textbtn')
    b.onclick = () => {
      $('scope').close()
      locate(d.line)
    }
    const p = el('p')
    p.append(b)
    area.append(p)
  }
  $('scope').showModal()
}
function discard() {
  return !dirty || confirm('放弃尚未保存的 XDC 编辑？')
}
$('demo').onchange = (e) => {
  const v = e.target.value
  e.target.value = ''
  if (v && discard()) reset(v)
}
async function load(key, file) {
  if (!file) return
  const run = generation
  try {
    if (file.size > (key === 'xdc' ? 2000000 : 64000000))
      throw Error('文件太大。超过 64 MB 的网表请改用端口 CSV。')
    const raw = await file.text()
    if (run !== generation) return
    if (key === 'xdc') {
      if (!discard()) return
      $('code').value = raw
      dirty = false
      set('position', 'XDC')
    } else {
      const data = PinLedger.fromText(raw)
      if (key === 'board') {
        PinLedger.parseBoard(data)
        board = data
        $('useBoard').checked = true
      } else {
        source = data
        $('top').value = ''
      }
    }
    set(key + 'Name', file.name)
    $('kind').value = 'all'
    $('search').value = ''
    $('problems').checked = false
    analyze()
  } catch (err) {
    showError('未能载入 ' + file.name + '，仍保留上次成功载入的文件。' + err.message)
  }
}
for (const key of ['xdc', 'net', 'board']) {
  const input = $(key)
  $(key + 'File').onclick = () => input.click()
  input.onchange = () => {
    load(key, input.files[0])
    input.value = ''
  }
}
$('drop').ondragover = (e) => {
  e.preventDefault()
  $('drop').classList.add('over')
}
$('drop').ondragleave = () => $('drop').classList.remove('over')
$('drop').ondrop = (e) => {
  e.preventDefault()
  $('drop').classList.remove('over')
  load('xdc', e.dataTransfer.files[0])
}
window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault()
    e.returnValue = ''
  }
})
reset('broken')
