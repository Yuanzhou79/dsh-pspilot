// Probe encoding-control mechanisms and exit-code propagation.
import { spawn } from 'node:child_process'

function run(label, args, decode = 'utf8') {
  return new Promise((resolve) => {
    const chunks = []
    const errs = []
    const t0 = Date.now()
    const child = spawn('pwsh', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.on('data', (b) => chunks.push(Buffer.from(b)))
    child.stderr.on('data', (b) => errs.push(Buffer.from(b)))
    child.on('close', (code) => {
      const buf = Buffer.concat(chunks)
      let text
      try {
        text = new TextDecoder(decode).decode(buf)
      } catch (e) {
        text = `DECODE ERROR: ${e.message}`
      }
      console.log(`--- ${label} exit=${code} ms=${Date.now() - t0}`)
      console.log(`  bytes=${buf.length} utf8=${JSON.stringify(buf.toString('utf8'))}`)
      console.log(`  ${decode}=${JSON.stringify(text)}`)
      if (errs.length) console.log(`  stderr=${JSON.stringify(Buffer.concat(errs).toString('utf8'))}`)
      resolve()
    })
  })
}

const base = ['-NoLogo', '-NoProfile', '-NonInteractive']
await run('A plain -File', [...base, '-File', 'probe/enc-default.ps1'])
await run('A-gbk decode', [...base, '-File', 'probe/enc-default.ps1'], 'gbk')
await run('B -Command set utf8', [
  ...base,
  '-Command',
  `& { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & 'probe/enc-default.ps1' }`,
])
await run('C wrapper file', [...base, '-File', 'probe/wrapper.ps1', '-Target', 'probe/enc-default.ps1'])
await run('D info plain', [...base, '-File', 'probe/info.ps1'])
