// Compare child pwsh encoding under different spawn flags.
import { spawn } from 'node:child_process'

const script = process.argv[2]
const variants = [
  { name: 'default', opts: {} },
  { name: 'windowsHide', opts: { windowsHide: true } },
  { name: 'detached', opts: { detached: true, windowsHide: true } },
]

function hexDump(buf, max = 64) {
  return [...buf.subarray(0, max)].map((b) => b.toString(16).padStart(2, '0')).join(' ')
}

for (const v of variants) {
  await new Promise((resolve) => {
    const child = spawn(
      'pwsh',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', script],
      { stdio: ['ignore', 'pipe', 'pipe'], ...v.opts },
    )
    const out = []
    const err = []
    child.stdout.on('data', (b) => out.push(Buffer.from(b)))
    child.stderr.on('data', (b) => err.push(Buffer.from(b)))
    child.on('close', (code) => {
      const o = Buffer.concat(out)
      const e = Buffer.concat(err)
      const dec = (buf, label) => {
        try {
          return new TextDecoder(label).decode(buf)
        } catch (x) {
          return `ERR ${x.message}`
        }
      }
      console.log(`--- ${v.name} exit=${code} outBytes=${o.length} errBytes=${e.length}`)
      console.log(`  out hex: ${hexDump(o)}`)
      console.log(`  out utf8: ${JSON.stringify(dec(o, 'utf-8'))}`)
      console.log(`  out gbk : ${JSON.stringify(dec(o, 'gbk'))}`)
      console.log(`  err hex: ${hexDump(e)}`)
      console.log(`  err utf8: ${JSON.stringify(dec(e, 'utf-8'))}`)
      console.log(`  err gbk : ${JSON.stringify(dec(e, 'gbk'))}`)
      resolve()
    })
  })
}
