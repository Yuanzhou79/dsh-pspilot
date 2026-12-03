// Release guard for the dsh-pspilot package.
//
// Verifies the invariants that silently break an install: the manifest fields,
// the bundle patch row, the client module id (it must equal the package name),
// the locale files, the single-image detail document, and the file-size limits
// the Host enforces on icons and detail images.
//
// No dependencies; run with `npm run verify`.

import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const notes = []

function fail(message) {
  failures.push(message)
}

function note(message) {
  notes.push(message)
}

function readJson(relative) {
  const absolute = path.join(root, relative)
  if (!existsSync(absolute)) {
    fail(`missing ${relative}`)
    return null
  }
  try {
    return JSON.parse(readFileSync(absolute, 'utf8'))
  } catch (error) {
    fail(`${relative} is not valid JSON: ${error.message}`)
    return null
  }
}

const pkg = readJson('package.json')
if (pkg) {
  if (pkg.name !== 'dsh-pspilot') fail(`package name is ${pkg.name}, expected dsh-pspilot`)
  if (pkg.private === true) fail('package.json must not be private for a published bundle')
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(String(pkg.version))) fail(`version ${pkg.version} is not SemVer`)
  if (pkg.license !== 'MIT') fail(`license is ${pkg.license}, expected MIT`)
  if (!existsSync(path.join(root, 'LICENSE'))) fail('LICENSE file is missing')
  if (!pkg.engines?.dsh) fail('engines.dsh is missing; the Host would accept any version')
  if (!pkg.engines?.node) fail('engines.node is missing')
  if (pkg.dsh?.bundle?.patch !== './cordis.patch.yml') fail('dsh.bundle.patch must point at ./cordis.patch.yml')
  if (pkg.dsh?.client?.platform !== 'web') fail('dsh.client.platform must be web')
  if (!Array.isArray(pkg.dsh?.client?.inject) || pkg.dsh.client.inject.length === 0) fail('dsh.client.inject is empty')
  if (pkg.exports?.['.'] !== './index.js') fail('exports["."] must be ./index.js')
  if (pkg.exports?.['./client'] !== './client.js') fail('exports["./client"] must be ./client.js')
  for (const required of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'locale/*.json', 'docs/DETAIL.md', 'docs/preview.svg', 'README.md', 'LICENSE']) {
    if (!Array.isArray(pkg.files) || !pkg.files.includes(required)) fail(`files[] is missing ${required}`)
  }
}

const patchPath = path.join(root, 'cordis.patch.yml')
if (!existsSync(patchPath)) {
  fail('cordis.patch.yml is missing')
} else {
  const patch = readFileSync(patchPath, 'utf8')
  const name = pkg?.name ?? 'dsh-pspilot'
  if (!patch.includes(`name: '${name}'`)) fail(`cordis.patch.yml does not insert a row named '${name}'`)
  if (!patch.includes('id: pspilot')) fail("cordis.patch.yml is missing the pspilot row id")
}

const clientPath = path.join(root, 'client.js')
if (!existsSync(clientPath)) {
  fail('client.js is missing')
} else {
  const head = readFileSync(clientPath, 'utf8').slice(0, 2000)
  const id = head.match(/id:\s*'([^']+)'/)
  if (!id) fail('client.js does not declare a module id')
  else if (pkg && id[1] !== pkg.name) fail(`client.js module id is ${id[1]}, expected ${pkg.name}`)
}

for (const locale of ['locale/en.json', 'locale/zh.json']) {
  const data = readJson(locale)
  if (!data) continue
  if (!data.meta?.title) fail(`${locale} is missing meta.title`)
  if (!data.meta?.description) fail(`${locale} is missing meta.description`)
  if (data.meta?.detail) {
    const detail = path.join(root, data.meta.detail)
    if (!existsSync(detail)) {
      fail(`${locale} meta.detail points at a missing file: ${data.meta.detail}`)
      continue
    }
    const lines = readFileSync(detail, 'utf8').trim().split(/\r?\n/)
    if (lines.length !== 1) fail(`${data.meta.detail} must be exactly one image line, found ${lines.length} lines`)
    const match = lines[0].match(/^!\[[^\]]*\]\(([^)]+)\)$/)
    if (!match) fail(`${data.meta.detail} is not a single Markdown image line`)
    else if (!existsSync(path.join(path.dirname(detail), match[1]))) fail(`${data.meta.detail} references a missing image: ${match[1]}`)
  }
}

for (const [relative, limit] of [['icon.svg', 256 * 1024], ['docs/preview.svg', 5 * 1024 * 1024]]) {
  const absolute = path.join(root, relative)
  if (!existsSync(absolute)) {
    fail(`missing ${relative}`)
    continue
  }
  const size = statSync(absolute).size
  if (size > limit) fail(`${relative} is ${size} bytes, above the ${limit}-byte limit`)
  if (!readFileSync(absolute, 'utf8').trimStart().startsWith('<svg')) fail(`${relative} is not an SVG document`)
}

const engineDir = path.join(root, 'engine')
if (!existsSync(engineDir)) fail('engine/ is missing')
else if (readdirSync(engineDir).filter((name) => name.endsWith('.js')).length === 0) fail('engine/ has no JavaScript modules')

if (failures.length > 0) {
  console.error('verify-manifest: FAILED')
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(`verify-manifest: OK (${pkg.name}@${pkg.version}, ${notes.length ? notes.join('; ') : 'all invariants hold'})`)
