// Constructed cross-version comparison: same UTF-8 (no BOM) .ps1 script under
// Windows PowerShell 5.1 (Desktop) vs PowerShell 7 (Core), with hidden spawn.
import { spawn } from 'node:child_process'

function capture(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const out = []
    const err = []
    child.stdout.on('data', (b) => out.push(Buffer.from(b)))
    child.stderr.on('data', (b) => err.push(Buffer.from(b)))
    child.on('error', (error) => resolve({ error: error.message }))
    child.on('close', (code) => {
      const stdout = Buffer.concat(out)
      const stderr = Buffer.concat(err)
      resolve({
        code,
        stdoutGbk: new TextDecoder('gbk').decode(stdout),
        stdoutHex: [...stdout.subarray(0, 120)].map((b) => b.toString(16).padStart(2, '0')).join(' '),
        stderrGbk: new TextDecoder('gbk').decode(stderr),
        stderrHex: [...stderr.subarray(0, 120)].map((b) => b.toString(16).padStart(2, '0')).join(' '),
      })
    })
  })
}

const script = 'scripts/demo-encoding.ps1'
const ps7 = await capture('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', script])
const ps51 = await capture('powershell.exe', [
  '-NoProfile',
  '-NonInteractive',
  '-ExecutionPolicy',
  'Bypass',
  '-File',
  script,
])
const ps51Info = await capture('powershell.exe', [
  '-NoProfile',
  '-NonInteractive',
  '-Command',
  '"edition=" + $PSVersionTable.PSEdition; "version=" + $PSVersionTable.PSVersion.ToString(); "encoding=" + [Console]::OutputEncoding.WebName',
])

const result = {
  script,
  ps7: {
    exitCode: ps7.code,
    stdoutDecodedGbk: ps7.stdoutGbk,
    stderrDecodedGbk: ps7.stderrGbk,
  },
  ps51: {
    exitCode: ps51.code,
    stdoutDecodedGbk: ps51.stdoutGbk,
    stderrDecodedGbk: ps51.stderrGbk,
    info: ps51Info.stdoutGbk,
  },
}
console.log(JSON.stringify(result, null, 2))
