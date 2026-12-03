// Architecture probe: can a separate process observe a child PowerShell run
// in real time, stdout/stderr separated, with start/exit events?
import { spawn } from 'node:child_process'
import { performance } from 'node:perf_hooks'

const script = process.argv[2]
const t0 = performance.now()
const ts = () => `+${((performance.now() - t0) / 1000).toFixed(3)}s`

const child = spawn(
  'pwsh',
  ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', script],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
)

console.log(`${ts()} EV start pid=${child.pid}`)

child.stdout.on('data', (buf) => {
  console.log(`${ts()} EV stdout ${JSON.stringify(buf.toString('utf8'))} rawLen=${buf.length}`)
})
child.stderr.on('data', (buf) => {
  console.log(`${ts()} EV stderr ${JSON.stringify(buf.toString('utf8'))} rawLen=${buf.length}`)
})
child.on('exit', (code, signal) => {
  console.log(`${ts()} EV exit code=${code} signal=${signal ?? 'none'}`)
})
child.on('close', () => {
  console.log(`${ts()} EV close`)
})
child.on('error', (err) => {
  console.log(`${ts()} EV error ${err.message}`)
})
