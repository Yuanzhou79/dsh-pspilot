// Final encoding decision probe: hidden child -> ANSI code page; use WebName as TextDecoder label.
import { spawn } from 'node:child_process'

function capture(args) {
  return new Promise((resolve) => {
    const child = spawn('pwsh', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const out = []
    const err = []
    child.stdout.on('data', (b) => out.push(Buffer.from(b)))
    child.stderr.on('data', (b) => err.push(Buffer.from(b)))
    child.on('close', (code) => resolve({ code, out: Buffer.concat(out), err: Buffer.concat(err) }))
  })
}

const probe = await capture([
  '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
  '[Console]::OutputEncoding.WebName + "|" + [Console]::OutputEncoding.CodePage',
])
const probeText = probe.out.toString('utf8').trim()
console.log('probe raw:', JSON.stringify(probeText))
const [webName] = probeText.split('|')
let decoderLabel = 'utf-8'
try {
  new TextDecoder(webName)
  decoderLabel = webName
} catch (e) {
  console.log('TextDecoder rejects label', webName, e.message)
}
console.log('decoder label:', decoderLabel)

// Child with windowsHide:true prints Chinese -> expect ANSI bytes decodable by webName.
const demo = await capture(['-NoLogo', '-NoProfile', '-NonInteractive', '-File', 'probe/enc-simple.ps1'])
console.log('demo exit:', demo.code)
console.log('demo utf8:', JSON.stringify(demo.out.toString('utf8')))
console.log('demo decoded:', JSON.stringify(new TextDecoder(decoderLabel).decode(demo.out)))
console.log('demo stderr decoded:', JSON.stringify(new TextDecoder(decoderLabel).decode(demo.err)))

// Child that opts into UTF-8 itself.
const utf8Script = ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
  '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Write-Output "中文 UTF8"; exit 9']
const utf8Run = await capture(utf8Script)
console.log('utf8-run exit:', utf8Run.code, 'utf8:', JSON.stringify(utf8Run.out.toString('utf8')))
