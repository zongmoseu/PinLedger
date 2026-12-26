// Rebuild the all-local app. Node only, no npm packages.
const fs = require('node:fs'),
  path = require('node:path')
const root = path.join(__dirname, '..')
const read = (filename) =>
  fs.readFileSync(path.join(root, filename), 'utf8').replaceAll('\r\n', '\n')
const payload = JSON.stringify({
  net: JSON.parse(read('examples/ports.json')),
  board: JSON.parse(read('examples/hx75.json')),
  known: read('examples/known.xdc'),
  broken: read('examples/broken.xdc'),
}).replaceAll('<', '\\u003c')
const page = read('app/template.html')
  .replace('/*@license*/', () => read('LICENSE').trim())
  .replace('/*@css*/', () => read('app/style.css'))
  .replace('/*@engine*/', () => read('src/engine.js'))
  .replace('/*@js*/', () => read('app/ui.js'))
  .replace('/*@data*/', () => payload)
fs.writeFileSync(path.join(root, 'PinLedger.html'), page)
