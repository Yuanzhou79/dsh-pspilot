// Child PowerShell output encoding for the PSPilot Harness plugin.
//
// Verified on Windows 11 / PowerShell 7.7.0: a `pwsh -File` child whose
// stdout/stderr are pipes writes bytes using [Console]::OutputEncoding. With
// windowsHide the child has no console and .NET falls back to the system ANSI
// code page (936 / gb2312 on this zh-CN host), not UTF-8. The code page comes
// from the target environment, so it is detected once instead of hard-coded.

import { spawn } from 'node:child_process'

const PROBE_COMMAND =
  '$PSVersionTable.PSVersion.ToString(); ' +
  '[Console]::OutputEncoding.WebName; ' +
  '[Console]::OutputEncoding.CodePage; ' +
  '(Get-Culture).Name'

const CODE_PAGE_LABELS = new Map([
  [65001, 'utf-8'],
  [936, 'gbk'],
  [54936, 'gb18030'],
  [950, 'big5'],
  [932, 'shift_jis'],
  [949, 'euc-kr'],
  [1252, 'windows-1252'],
  [1251, 'windows-1251'],
  [1250, 'windows-1250'],
  [874, 'windows-874'],
])

export function pwshExecutable() {
  const fromEnv = process.env.PSPILOT_PWSH
  return typeof fromEnv === 'string' && fromEnv.trim() ? fromEnv.trim() : 'pwsh'
}

/**
 * Detect the encoding a hidden `pwsh` child will use for redirected output.
 * Returns { label, webName, codePage, culture, psVersion, source, warning, detectMs }.
 */
export async function detectChildEncoding({ timeoutMs = 15000 } = {}) {
  const started = Date.now()
  let stdout = ''
  let stderr = ''
  await new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(pwshExecutable(), [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        PROBE_COMMAND,
      ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      reject(error)
      return
    }
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`检测子进程输出编码超时（${timeoutMs}ms）`))
    }, timeoutMs)
    child.stdout.on('data', (buffer) => {
      stdout += buffer.toString('utf8')
    })
    child.stderr.on('data', (buffer) => {
      stderr += buffer.toString('utf8')
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0 && !stdout.trim()) {
        reject(new Error(`检测子进程输出编码失败：pwsh 退出码 ${String(code)} ${stderr.trim()}`))
        return
      }
      resolve()
    })
  })

  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const [psVersion = '未知', webName = '未知', codePage = '0', culture = '未知'] = lines
  const cp = Number.parseInt(codePage, 10) || 0
  let label = null
  let warning = null
  try {
    label = new TextDecoder(webName).encoding
  } catch {
    label = CODE_PAGE_LABELS.get(cp) ?? null
    warning = `TextDecoder 不支持 "${webName}"，回退为 ${label ?? 'utf-8'}`
  }
  if (!label) {
    label = 'utf-8'
    warning = warning ?? `无法识别代码页 ${cp}，回退为 utf-8`
  }
  return {
    label,
    webName,
    codePage: cp,
    culture,
    psVersion,
    source: 'detected',
    warning,
    detectMs: Date.now() - started,
  }
}

export function createStreamDecoder(label = 'utf-8') {
  const decoder = new TextDecoder(label)
  return {
    label: decoder.encoding,
    decode(buffer) {
      return decoder.decode(buffer, { stream: true })
    },
    end() {
      return decoder.decode()
    },
  }
}

/** Keep a bounded tail without splitting UTF-16 surrogate pairs. */
export function keepTailBytes(text, maxBytes) {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text
  let bytes = 0
  let index = text.length
  while (index > 0) {
    let step = 1
    const code = text.charCodeAt(index - 1)
    if (code >= 0xdc00 && code <= 0xdfff && index >= 2) step = 2
    const start = index - step
    const size = Buffer.byteLength(text.slice(start, index), 'utf8')
    if (bytes + size > maxBytes) break
    bytes += size
    index = start
  }
  return text.slice(index)
}
