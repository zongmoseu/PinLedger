#!/usr/bin/env node
// SPDX-License-Identifier: MIT
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const ledger = require('./src/engine')
function parse(argv) {
  const values = {}
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]
    if (
      !['--net', '--xdc', '--board', '--top', '--json', '--csv', '--draft', '--strict'].includes(
        key,
      )
    )
      throw Error('Unknown argument ' + key)
    const name = key.slice(2)
    if (Object.hasOwn(values, name)) throw Error('Repeated argument ' + key)
    if (name === 'strict') {
      values.strict = true
      continue
    }
    const value = argv[++i]
    if (!value || value.startsWith('--')) throw Error('Missing value for ' + key)
    values[name] = value
  }
  if (!values.net || !values.xdc) throw Error('Pass --net and --xdc. See --help.')
  return values
}
function main(args) {
  if (args.includes('--help')) {
    console.log(
      'node cli.js --net ports.json --xdc design.xdc [--top NAME] [--board reference.json] [--json report.json] [--csv pins.csv] [--draft checked.xdc] [--strict]',
    )
    console.log(
      '0 clean, 1 errors or strict warnings, 2 incomplete/invalid input. Outputs must be new files.',
    )
    return 0
  }
  try {
    const opt = parse(args)
    const read = (name) => {
      if (fs.statSync(name).size > 64000000) throw Error('Input too large')
      return fs.readFileSync(name, 'utf8')
    }
    const net = ledger.fromText(read(opt.net)),
      board = opt.board ? ledger.fromText(read(opt.board)) : null
    const r = ledger.analyze({ net, board, top: opt.top, xdc: read(opt.xdc) })
    const destinations = new Map()
    for (const [k, build] of [
      ['json', () => JSON.stringify(r, null, 2) + '\n'],
      ['csv', () => ledger.csv(r)],
      ['draft', () => ledger.draft(r)],
    ]) {
      if (!opt[k]) continue
      const target = path.resolve(opt[k])
      if (fs.existsSync(target) || destinations.has(target))
        throw Error('Choose distinct new output files: ' + target)
      destinations.set(target, build())
    }
    for (const [target, content] of destinations)
      fs.writeFileSync(target, content, { encoding: 'utf8', flag: 'wx' })
    console.log(
      r.status,
      r.top,
      r.summary.bound + '/' + r.summary.ports,
      'ports bound,',
      r.summary.parsed + '/' + r.summary.statements,
      'commands checked,',
      r.summary.ignored,
      'out of scope',
    )
    for (const d of r.issues)
      console.log([d.line ? 'L' + d.line : '-', d.code, d.port, d.message].join(' '))
    if (!r.reference) console.log('No board reference. Only structural checks were performed.')
    if (r.summary.unsupported || (opt.strict && r.summary.ignored)) return 2
    return r.summary.errors || (opt.strict && r.summary.warnings) ? 1 : 0
  } catch (error) {
    console.error('PinLedger:', error.message)
    return 2
  }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2))
module.exports = { main, parse }
