// SPDX-License-Identifier: MIT
// Conservative, static XDC subset. Unrecognized statements are never executed.
'use strict'
const PinLedger = (() => {
  const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
  const PORT = /^[A-Za-z_][A-Za-z0-9_]*(?:\[-?\d+\])?$/
  const PIN = /^[A-Z]{1,4}[1-9][0-9]{0,3}$/
  const IO = /^[A-Z][A-Z0-9_]{0,47}$/
  const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
  const positive = (x) =>
    typeof x === 'number' && Number.isFinite(x) && x >= 0.000001 && x <= 1000000000
  const check = (ok, message) => {
    if (!ok) throw Error(message)
  }
  const allowedDir = ['input', 'output', 'inout']

  function fromText(text) {
    const input = text.replace(/^\uFEFF/, '').trim()
    return input.startsWith('{') ? JSON.parse(input) : input
  }
  function readCSV(text, full = false) {
    const [header, ...raw] = text
      .trim()
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
    const detailed = header === 'port,dir,pin,io,period_ns,bank'
    check(
      detailed || (!full && header === 'port,dir'),
      '使用 tools/export.tcl 导出的端口表，或传入 JSON。',
    )
    check(raw.length > 0 && raw.length <= 4096, 'CSV 需要 1–4096 个端口。')
    const seen = new Set()
    return raw.map((line, i) => {
      const a = line.split(',')
      const [name, d, pin, io, period, bank] = a
      const dir = { IN: 'input', OUT: 'output', INOUT: 'inout' }[d]
      check(
        a.length === (detailed ? 6 : 2) &&
          PORT.test(name) &&
          allowedDir.includes(dir) &&
          !seen.has(name),
        'CSV 第 ' + (i + 2) + ' 行端口或方向无效。',
      )
      seen.add(name)
      if (full) {
        const entry = { name, dir, pin, io }
        if (period !== '') {
          check(/^\d+(?:\.\d+)?$/.test(period), '周期必须为正十进制数。')
          entry.period_ns = Number(period)
        }
        if (bank !== '') {
          check(/^\d+$/.test(bank), '无效的 Bank 编号。')
          entry.bank = Number(bank)
        }
        return entry
      }
      const index = name.match(/\[(-?\d+)\]$/)
      return { name, dir, base: name.split('[')[0], index: index ? Number(index[1]) : null }
    })
  }
  function parseNet(json, top = '') {
    if (typeof json === 'string') return { top: top || 'Vivado CSV', rows: readCSV(json) }

    const modules = json?.modules
    check(object(modules), '需要 Yosys write_json 输出，缺少 modules。')
    const names = Object.keys(modules)
    if (!top) {
      const flagged = names.filter((n) => /^(?:0*1)$/.test(String(modules[n]?.attributes?.top)))
      top = flagged.length === 1 ? flagged[0] : names.length === 1 ? names[0] : ''
    }
    check(NAME.test(top) && Object.hasOwn(modules, top), '无法唯一识别顶层。请填写顶层名。')
    const ports = modules[top]?.ports
    check(object(ports), '找不到顶层端口。')
    const rows = []
    for (const [base, p] of Object.entries(ports)) {
      check(NAME.test(base) && base.length <= 100, '不支持复杂端口名 ' + base)
      check(
        object(p) && Array.isArray(p.bits) && p.bits.length && allowedDir.includes(p.direction),
        '端口格式错误 ' + base,
      )
      const offset = p.offset ?? 0,
        upto = p.upto ?? 0
      check(
        Number.isSafeInteger(offset) && Math.abs(offset) < 1000000 && (upto === 0 || upto === 1),
        '位序无效 ' + base,
      )
      const n = p.bits.length
      check(rows.length + n <= 4096, '最多支持 4096 个顶层端口位。')
      for (let i = 0; i < n; i++) {
        const vector = n > 1 || offset !== 0 || upto === 1
        const index = offset + (upto ? n - 1 - i : i)
        const name = base + (vector ? '[' + index + ']' : '')
        rows.push({ name, dir: p.direction, base, index: vector ? index : null })
      }
    }
    check(rows.length > 0, '顶层端口为空。')
    return { top, rows }
  }

  function parseBoard(data) {
    if (data == null) return null
    if (typeof data === 'string')
      data = {
        name: 'Vivado CSV',
        part: 'unspecified',
        format: 'pinledger/1',
        ports: readCSV(data, true),
      }
    check(
      object(data) &&
        data.format === 'pinledger/1' &&
        Array.isArray(data.ports) &&
        data.ports.length > 0 &&
        data.ports.length <= 4096,
      '需要 pinledger/1 格式的板卡参考表。',
    )
    check(
      typeof data.name === 'string' &&
        data.name.trim() &&
        typeof data.part === 'string' &&
        /^[A-Za-z0-9_-]+$/.test(data.part),
      '参考表缺少名称或芯片型号。',
    )
    const byPort = new Map(),
      byPin = new Map()
    for (const p of data.ports) {
      check(
        object(p) && typeof p.name === 'string' && PORT.test(p.name) && allowedDir.includes(p.dir),
        '参考表端口或方向无效。',
      )
      const where = '参考表中的 ' + p.name
      check(
        typeof p.pin === 'string' &&
          PIN.test(p.pin) &&
          typeof p.io === 'string' &&
          IO.test(p.io) &&
          p.io !== 'DEFAULT',
        where + ' 的管脚或电平标准无效。',
      )
      check(!byPort.has(p.name), where + ' 重复出现。')
      check(!byPin.has(p.pin), '参考表重复使用封装管脚 ' + p.pin)
      check(p.label === undefined || typeof p.label === 'string', where + ' 的标签无效。')
      check(
        p.bank === undefined || (Number.isInteger(p.bank) && p.bank >= 0 && p.bank < 10000),
        where + ' 的 Bank 无效。',
      )
      check(
        p.period_ns === undefined || (positive(p.period_ns) && p.dir === 'input'),
        where + ' 的时钟周期或方向不正确。',
      )
      check(
        Object.keys(p).every((k) =>
          ['name', 'dir', 'pin', 'io', 'label', 'period_ns', 'bank'].includes(k),
        ),
        where + ' 含未支持的属性。',
      )
      byPort.set(p.name, p)
      byPin.set(p.pin, p)
    }
    return { name: data.name, part: data.part, byPort, byPin }
  }

  function statements(text) {
    check(typeof text === 'string' && text.length <= 2000000, 'XDC 超过 2 MB 或不是文本。')
    const lines = text
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .split('\n')
    check(lines.length <= 40000, 'XDC 行数过多。')
    const statements = []
    for (let i = 0; i < lines.length; i++) {
      const line = i + 1
      let s = lines[i]
      while (/\\$/.test(s) && i + 1 < lines.length) {
        s = s.slice(0, -1) + ' ' + lines[++i].trimStart()
        check(s.length <= 20000, '第 ' + line + ' 行的续行过长。')
      }
      s = s.trim()
      if (!s || s.startsWith('#')) continue
      s = s.replace(/;\s*(?:#.*)?$/, '').trim()
      check(s.length <= 20000, '第 ' + line + ' 行过长。')
      statements.push({ line, end: i + 1, text: s })
    }
    return statements
  }

  function literalTarget(text) {
    const m = text.match(/^(.*?)\s+\[get_ports\s+(?:\{([^{}]+)\}|([A-Za-z_]\w*))\s*\]$/)
    if (!m) return null
    const ports = (m[2] || m[3]).trim().split(/\s+/)
    if (!ports.every((x) => PORT.test(x) || /^[A-Za-z_][A-Za-z0-9_]*\[\*\]$/.test(x))) return null
    return { command: m[1].trim(), ports }
  }

  function parseCommand(s) {
    if (/[;$"\\]/.test(s)) return null
    // List out-of-scope statements explicitly. Do not interpret timing exceptions.
    if (
      /^set_property\s+(CFGBVS|CONFIG_VOLTAGE|BITSTREAM\.GENERAL\.COMPRESS)\s+[\w.]+\s+\[current_design\]$/.test(
        s,
      )
    )
      return { outside: '工程级属性' }
    if (
      /^(set_false_path|set_clock_groups|create_generated_clock)\s+/.test(s) &&
      !/set_property|exec\b|create_clock\b/.test(s) &&
      !/\[(?!get_(?:ports|pins|clocks)\b|\*\]|-?\d+\])/.test(s)
    )
      return { outside: '时序例外或衍生时钟' }
    if (/^create_clock\s+[^[]+\[get_pins\s+[\w/.-]+\]$/.test(s)) return { outside: '内部时钟' }
    const target = literalTarget(s)
    if (!target) return null
    const { command, ports } = target
    let properties = []
    const dict = command.match(/^set_property\s+-dict\s+\{([\w\s.]+)\}$/)
    const simple = command.match(/^set_property\s+(\w+)\s+([\w.]+)$/)
    if (dict || simple) {
      const words = dict ? dict[1].trim().split(/\s+/) : simple.slice(1)
      if (words.length % 2 || !words.length) return null
      for (let j = 0; j < words.length; j += 2) {
        const prop = words[j],
          value = words[j + 1].toUpperCase()
        if (prop === 'PACKAGE_PIN' && PIN.test(value)) properties.push(['pin', value])
        else if (prop === 'IOSTANDARD' && IO.test(value) && value !== 'DEFAULT')
          properties.push(['io', value])
        else return null
      }
    } else if (command.startsWith('create_clock ') || command.startsWith('create_clock\t')) {
      const a = command.split(/\s+/).slice(1)
      if (a.length % 2 || ports.length !== 1 || ports[0].includes('*')) return null
      let period = null,
        name = null
      for (let i = 0; i < a.length; i += 2) {
        if (
          a[i] === '-period' &&
          period === null &&
          /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(a[i + 1]) &&
          positive(Number(a[i + 1]))
        )
          period = Number(a[i + 1])
        else if (a[i] === '-name' && name === null && NAME.test(a[i + 1])) name = a[i + 1]
        else return null
      }
      if (period == null) return null
      properties = [
        ['period_ns', period],
        ['clock', name || ports[0]],
      ]
    } else return null
    return { properties, ports }
  }

  function analyze({ net, xdc, board = null, top = '' }) {
    const design = parseNet(net, top),
      profile = parseBoard(board),
      commands = statements(xdc)
    const issues = [],
      ignored = [],
      byName = new Map(),
      byBus = new Map(),
      byPin = new Map(),
      clockNames = new Map()
    let expanded = 0,
      parsed = 0
    const add = (severity, code, line, port, message, related = []) => {
      check(issues.length < 20000, '诊断数量超过上限，请拆分输入。')
      issues.push({ severity, code, line, port, message, related })
    }
    for (const d of design.rows) {
      const ref = profile?.byPort.get(d.name)
      const row = {
        ...d,
        pin: null,
        io: null,
        period_ns: null,
        clock: null,
        lines: {},
        expected: ref || null,
      }
      byName.set(d.name, row)
      if (d.index !== null) {
        if (!byBus.has(d.base)) byBus.set(d.base, [])
        byBus.get(d.base).push(d.name)
      }
    }
    for (const { line, text, end } of commands) {
      const cmd = parseCommand(text)
      if (!cmd) {
        add('unsupported', 'UNSUPPORTED', line, '', '无法静态解析本行，需人工复核。')
        continue
      }
      if (cmd.outside) {
        ignored.push({ line, end, reason: cmd.outside })
        continue
      }
      parsed++
      const matched = new Set()
      for (const expr of cmd.ports) {
        const many = expr.endsWith('[*]')
        const names = many ? byBus.get(expr.slice(0, -3)) || [] : byName.has(expr) ? [expr] : []
        expanded += Math.max(1, names.length) * cmd.properties.length
        check(expanded <= 150000, '展开后的属性过多。')
        if (!names.length) {
          const candidates = byBus.get(expr.split('[')[0])
          const hint = candidates
            ? '。可用 ' + candidates.slice(0, 8).join('、') + (candidates.length > 8 ? ' 等' : '')
            : ''
          add('error', 'UNKNOWN_PORT', line, expr, '顶层没有此端口' + hint)
        }
        for (const name of names) {
          if (matched.has(name))
            add('warning', 'REPEATED_TARGET', line, name, '同一命令中重复选择。')
          matched.add(name)
        }
      }
      if (matched.size > 1 && cmd.properties.some(([k]) => k === 'pin'))
        add(
          'error',
          'MULTI_PIN',
          line,
          '',
          '一个封装管脚被分配给多个端口。',
          [...matched].slice(0, 10),
        )
      for (const name of matched) {
        const row = byName.get(name)
        for (const [prop, value] of cmd.properties) {
          const last = row[prop]
          if (last !== null) {
            const same = last === value
            if (prop !== 'clock')
              add(
                same ? 'warning' : 'error',
                same ? 'DUPLICATE' : 'OVERRIDE',
                line,
                name,
                prop +
                  ' 在第 ' +
                  row.lines[prop] +
                  ' 行已指定为 ' +
                  last +
                  (same ? '。' : '，此处改为 ' + value + '。'),
              )
            if (prop === 'clock' && !same)
              add('error', 'CLOCK_RENAME', line, name, '同一端口定义了多个主时钟名称。')
          }
          row[prop] = value
          row.lines[prop] = line
        }
      }
    }
    let coverage = 0,
      compatible = Boolean(profile)
    const rows = [...byName.values()]
    for (const row of rows) {
      const { name, pin, io, expected, dir, period_ns: period, lines, clock } = row
      const error = (code, prop, message, related = []) =>
        add('error', code, lines[prop] || lines.pin || lines.io || 0, name, message, related)
      if (!pin) error('NO_PIN', 'pin', '没有 PACKAGE_PIN。')
      if (!io) error('NO_IO', 'io', '没有 IOSTANDARD。')
      if (pin && io) coverage++
      if (pin) {
        if (!byPin.has(pin)) byPin.set(pin, [])
        byPin.get(pin).push(name)
      }
      if (clock) {
        if (dir !== 'input') error('CLOCK_DIRECTION', 'period_ns', '主时钟目标不是输入端口。')
        if (clockNames.has(clock))
          error(
            'CLOCK_DUPLICATE',
            'period_ns',
            '主时钟名称已用于 ' + clockNames.get(clock) + '。',
            [clockNames.get(clock)],
          )
        clockNames.set(clock, name)
      }
      if (profile && !expected) {
        error('UNMAPPED', 'pin', '参考表中没有对应端口。')
        compatible = false
      }
      if (expected) {
        if (dir !== expected.dir) {
          error('DIRECTION', 'pin', '参考方向为 ' + expected.dir + '，当前为 ' + dir + '。')
          compatible = false
        }
        if (pin && pin !== expected.pin) {
          const occupied = profile.byPin.get(pin)
          const peer = occupied && byName.get(occupied.name)
          if (peer && peer.pin === expected.pin)
            error(
              'SWAPPED',
              'pin',
              '与 ' + peer.name + ' 互换，参考管脚为 ' + expected.pin + '。',
              [peer.name],
            )
          else
            error(
              'WRONG_PIN',
              'pin',
              '参考管脚为 ' +
                expected.pin +
                '，当前为 ' +
                pin +
                '。' +
                (occupied ? '该位置属于 ' + occupied.name + '。' : ''),
              occupied ? [occupied.name] : [],
            )
        }
        if (io && io !== expected.io)
          error('IO_MISMATCH', 'io', '参考值为 ' + expected.io + '，当前为 ' + io + '。')
        if (expected.period_ns != null) {
          if (period === null)
            error('NO_CLOCK', 'period_ns', '缺少主时钟，参考周期 ' + expected.period_ns + ' ns。')
          else if (expected.period_ns !== period)
            error(
              'CLOCK_PERIOD',
              'period_ns',
              '参考周期为 ' + expected.period_ns + ' ns，当前为 ' + period + ' ns。',
            )
        } else if (period !== null)
          error('UNEXPECTED_CLOCK', 'period_ns', '参考表未将该端口定义为时钟。')
      }
    }
    for (const [pin, names] of byPin) {
      if (names.length > 1)
        add(
          'error',
          'COLLISION',
          byName.get(names[1]).lines.pin,
          names[1],
          pin + ' 被 ' + names.slice(0, 8).join('、') + ' 共用。',
          names.slice(0, 100),
        )
    }
    const summary = {
      ports: rows.length,
      bound: coverage,
      statements: commands.length,
      parsed,
      ignored: ignored.length,
      errors: 0,
      warnings: 0,
      unsupported: 0,
    }
    for (const issue of issues)
      summary[
        { error: 'errors', warning: 'warnings', unsupported: 'unsupported' }[issue.severity]
      ]++
    const severity = { error: 0, unsupported: 1, warning: 2 }
    issues.sort(
      (a, b) =>
        severity[a.severity] - severity[b.severity] || (a.line || Infinity) - (b.line || Infinity),
    )
    const status = summary.unsupported
      ? 'INCOMPLETE'
      : summary.errors
        ? 'FAIL'
        : summary.warnings
          ? 'REVIEW'
          : 'PASS'
    const pinTable = rows.map((row) => ({
      ...row,
      bank: profile?.byPin.get(row.pin)?.bank ?? null,
    }))
    return {
      format: 'pinledger-report/1',
      top: design.top,
      reference: profile ? { name: profile.name, part: profile.part } : null,
      status,
      summary,
      issues,
      ignored,
      rows: pinTable,
      canDraft: compatible,
    }
  }
  function draft(report) {
    check(report.canDraft, '需要已核对所有端口和方向的参考表。')
    const lines = [
      '# Reference fragment only. Check against the schematic and merge manually.',
      '# No project configuration or timing exceptions are generated.',
    ]
    for (const { expected: r } of report.rows)
      lines.push(
        'set_property -dict {PACKAGE_PIN ' +
          r.pin +
          ' IOSTANDARD ' +
          r.io +
          '} [get_ports {' +
          r.name +
          '}]',
      )
    for (const { expected: r } of report.rows)
      if (r.period_ns != null)
        lines.push('create_clock -period ' + String(r.period_ns) + ' [get_ports {' + r.name + '}]')
    return lines.join('\n') + '\n'
  }
  function csv(report) {
    const escape = (value) => {
      let s = String(value ?? '')
      if (/^\s*[-+=@]/.test(s)) s = "'" + s
      return '"' + s.replaceAll('"', '""') + '"'
    }
    const data = report.rows.map((r) => [
      r.name,
      r.dir,
      r.pin,
      r.io,
      r.period_ns,
      r.lines.pin,
      r.lines.io,
      r.bank,
      r.expected?.pin,
      r.expected?.io,
      r.expected?.period_ns,
      r.expected?.label,
    ])
    return [
      'port,direction,pin,io,period_ns,pin_line,io_line,bank,ref_pin,ref_io,ref_period_ns,label',
      ...data.map((row) => row.map(escape).join(',')),
      '',
    ].join('\n')
  }
  return { fromText, parseNet, parseBoard, statements, parseCommand, analyze, csv, draft }
})()
if (typeof module !== 'undefined' && module.exports) module.exports = PinLedger
