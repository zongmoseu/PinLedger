// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const P = require('../src/engine')
const root = path.join(__dirname, '..')
const text = (file) => fs.readFileSync(path.join(root, 'examples', file), 'utf8')
const net = JSON.parse(text('ports.json')),
  board = JSON.parse(text('hx75.json'))
const known = text('known.xdc'),
  bad = text('broken.xdc'),
  csv = text('vivado.csv')
function run(xdc = known, opts = {}) {
  return P.analyze({ net, board, xdc, ...opts })
}
const codes = (result) => result.issues.map((r) => r.code)
const status = (s) => run(s).status
test('real 15-port Yosys net, Vivado CSV and board profile agree', () => {
  for (const source of [net, csv, text('top-only.csv')])
    for (const reference of [board, csv]) {
      const r = run(known, { net: source, board: reference })
      assert.equal(r.status, 'PASS')
      assert.equal(r.summary.bound, 15)
      assert.equal(r.rows.find((x) => x.name === 'key_n[1]').bank, 35)
      assert.equal(r.rows.find((x) => x.name === 'clk').period_ns, 20)
      assert.deepEqual(r.issues, [])
    }
})
test('reference-only regeneration round-trips all ports independently of a broken input', () => {
  const r = run(bad)
  assert.equal(r.status, 'FAIL')
  assert.equal(r.summary.errors, 9)
  assert.deepEqual(
    codes(r).sort(),
    [
      'SWAPPED',
      'SWAPPED',
      'CLOCK_PERIOD',
      'IO_MISMATCH',
      'COLLISION',
      'UNKNOWN_PORT',
      'NO_PIN',
      'NO_IO',
      'WRONG_PIN',
    ].sort(),
  )
  assert.equal(run(P.draft(r)).status, 'PASS')
  assert.equal(P.draft(run()), P.draft(r))
})
test('swapping distinct UART pins is not a duplicate', () => {
  const swapped = known.replace('W20', 'WXX').replace('W19', 'W20').replace('WXX', 'W19')
  assert.deepEqual(codes(run(swapped)), ['SWAPPED', 'SWAPPED'])
  assert.equal(run(swapped, { board: null }).status, 'PASS')
  assert.throws(() => P.draft(run(swapped, { board: null })))
})
test('simple properties, explicit list, bus wildcard, comments and continuation', () => {
  const example = [
    '# note',
    'set_property PACKAGE_PIN A1 [get_ports {bus[2]}] ; # pin',
    'set_property PACKAGE_PIN B1 [get_ports {bus[3]}]',
    'set_property IOSTANDARD \\',
    '  LVCMOS18 [get_ports {bus[*]}]',
  ].join('\r\n')
  const bus = {
    modules: { top: { ports: { bus: { direction: 'output', upto: 1, offset: 2, bits: [2, 3] } } } },
  }
  for (const expr of ['bus[*]', 'bus[3] bus[2]']) {
    const r = run(example.replace('bus[*]', expr), { board: null, net: bus })
    assert.equal(r.status, 'PASS')
    assert.deepEqual(
      r.rows.map((x) => x.name),
      ['bus[3]', 'bus[2]'],
    )
    assert.equal(r.rows[0].lines.io, 4)
  }
})
test('handles signed offsets and direction, rejects ambiguous module selection', () => {
  const multi = structuredClone(net)
  delete multi.modules.pin_demo.attributes.top
  multi.modules.other = { ports: { signed: { direction: 'inout', offset: -1, bits: [4, 5, 6] } } }
  assert.throws(() => P.parseNet(multi))
  assert.deepEqual(
    P.parseNet(multi, 'other').rows.map((x) => x.name),
    ['signed[-1]', 'signed[0]', 'signed[1]'],
  )
  const mapped = structuredClone(board)
  mapped.ports[1].dir = 'output'
  assert.deepEqual(codes(run(known, { board: mapped })), ['DIRECTION'])
  assert.equal(run(known, { board: mapped }).canDraft, false)
})
test('unknown clock fields, duplicate clock names, missing and conflicting periods', () => {
  assert.equal(status(known.replace('-period', '-waveform {0 10} -period')), 'INCOMPLETE')
  assert.deepEqual(codes(run(known.replace(/^create_clock.*$/m, ''))), ['NO_CLOCK'])
  assert(
    codes(run(known + 'create_clock -name clk -period 20 [get_ports tx]\n')).includes(
      'CLOCK_DUPLICATE',
    ),
  )
  assert(codes(run(known + 'create_clock -period 10 [get_ports clk]\n')).includes('OVERRIDE'))
  assert.deepEqual(codes(run(known.replace('-period 20.000', '-period 2.5'))), ['CLOCK_PERIOD'])
})
test('recognized project settings and exceptions stay outside the pin verdict', () => {
  const r = run(
    known +
      text('board-settings.xdc') +
      '\nset_false_path -to [get_ports {led[*]}]\ncreate_generated_clock -source [get_ports clk] -divide_by 64 [get_pins fabric_clock/O]\n',
  )
  assert.equal(r.status, 'PASS')
  assert.equal(r.ignored.length, 4)
  assert.equal(r.summary.parsed + r.summary.ignored, r.summary.statements)
})
test('missing board mappings forbid the fragment and conflicting references are rejected', () => {
  const b = structuredClone(board)
  b.ports.pop()
  assert.equal(run(known, { board: b }).canDraft, false)
  b.ports[1].pin = b.ports[0].pin
  assert.throws(() => P.parseBoard(b))
  assert.throws(() => P.parseBoard('port,dir\nclk,IN'))
  assert.throws(() => P.parseBoard(csv.replace('20.000', '-1')))
  assert.throws(() => P.parseNet('port,dir\nclk,IN\nclk,OUT'))
})
test('repeated and contradictory assignments cannot silently overwrite', () => {
  assert.equal(status(known + 'set_property PACKAGE_PIN Y18 [get_ports clk]\n'), 'REVIEW')
  const xs = codes(run(known + 'set_property PACKAGE_PIN AA7 [get_ports clk]\n'))
  assert(xs.includes('OVERRIDE') && xs.includes('WRONG_PIN'))
  assert(codes(run('set_property PACKAGE_PIN AA8 [get_ports {sw[*]}]')).includes('MULTI_PIN'))
})
test('rejects dynamic Tcl, unsupported syntax and malformed multi-command lines', () => {
  for (const x of [
    'source design.tcl',
    'set_property PACKAGE_PIN $foo [get_ports clk]',
    'set_property PACKAGE_PIN A1 [get_ports *]',
    'set_property LOC A1 [get_ports clk]',
    'set_property -dict {PACKAGE_PIN A1 DRIVE 4} [get_ports clk]',
    'set_property PACKAGE_PIN A1 [get_ports clk]; set_property PACKAGE_PIN B1 [get_ports tx]',
    'set_property IOSTANDARD DEFAULT [get_ports clk]',
    'create_clock -period -1 [get_ports clk]',
    'set_false_path -to [custom_selection]',
    'create_clock -period 10 [get_ports {sw[*]}]',
  ]) {
    const r = run(known + x + '\n')
    assert.equal(r.status, 'INCOMPLETE', x)
    assert.equal(r.summary.unsupported, 1)
  }
})
test('truncated assignments and wrong direction never count as complete coverage', () => {
  for (let i = 0; i < 15; i++) {
    const lines = known.trim().split('\n')
    lines.splice(i + 1, 1)
    assert.equal(run(lines.join('\n')).summary.bound, 14)
  }
})
test('105 possible pair exchanges are localized', () => {
  const pins = board.ports.map((p) => p.pin)
  for (let i = 0; i < pins.length; i++)
    for (let j = i + 1; j < pins.length; j++) {
      const content = known
        .replace('PIN ' + pins[i] + ' ', 'PIN TEMP ')
        .replace('PIN ' + pins[j] + ' ', 'PIN ' + pins[i] + ' ')
        .replace('PIN TEMP ', 'PIN ' + pins[j] + ' ')
      assert.deepEqual(codes(run(content)), ['SWAPPED', 'SWAPPED'])
    }
})
test('CSV labels are escaped and spreadsheet formulas neutralized', () => {
  const reference = structuredClone(board)
  reference.ports[0].label = '=x,"t"'
  assert(P.csv(run(known, { board: reference })).includes('"\'=x,""t"""'))
})
test('CLI returns separate error classes and never replaces outputs', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'port-test-'))
  const output = path.join(tmp, 'pins.csv'),
    x = path.join(tmp, 'unknown.xdc')
  const call = (name, ...extra) =>
    spawnSync(
      process.execPath,
      [
        'cli.js',
        '--net',
        'examples/ports.json',
        '--board',
        'examples/hx75.json',
        '--xdc',
        name,
        ...extra,
      ],
      { cwd: root, encoding: 'utf8' },
    )
  try {
    assert.equal(call('examples/known.xdc', '--csv', output).status, 0)
    const b = fs.readFileSync(output)
    assert.equal(call('examples/broken.xdc').status, 1)
    assert.equal(call('examples/broken.xdc', '--csv', output).status, 2)
    assert.deepEqual(fs.readFileSync(output), b)
    fs.writeFileSync(x, known + 'source sibling.tcl\n')
    assert.equal(call(x).status, 2)
    fs.writeFileSync(x, known + text('board-settings.xdc'))
    assert.equal(call(x, '--strict').status, 2)
    fs.writeFileSync(x, known + 'set_property PACKAGE_PIN Y18 [get_ports clk]\n')
    assert.equal(call(x, '--strict').status, 1)
  } finally {
    for (const file of [output, x]) fs.rmSync(file, { force: true })
    fs.rmdirSync(tmp)
  }
})
