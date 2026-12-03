// Child PowerShell output encoding.
//
// Why this module exists (verified on Windows 11 / PowerShell 7.7.0):
// A `pwsh -File script.ps1` child whose stdout/stderr are pipes writes text using
// [Console]::OutputEncoding. With `windowsHide: true` the child has no console and
// .NET falls back to the system ANSI code page (936 / gb2312 on this zh-CN host),
// NOT UTF-8. Decoding those bytes as UTF-8 produces mojibake. The effective code
// page is inherited from the console / system locale, so it must be detected, not
// hard-coded. A target script that sets [Console]::OutputEncoding itself can change
// this; callers can override with --child-encoding.

import { spawn } from 'node:child_process'

export const DEFAULT_PWSH = 'pwsh'

const CODE_PAGE_LABELS = new Map([
  [65001, 'utf-8'],
  [936, 'gbk'],
  [54936, 'gb18030'],
  [950, 'big5'],
  [932, 'shift_jis'],
  [949, 'euc-kr'],
  [1250, 'windows-1250'],
  [1251, 'windows-1251'],
  [1252, 'windows-1252'],
  [1253, 'windows-1253'],
  [1254, 'windows-1254'],
  [1255, 'windows-1255'],
  [1256, 'windows-1256'],
  [1257, 'windows-1257'],
  [1258, 'windows-1258'],
  [874, 'windows-874'],
])

const PROBE_COMMAND =
  '$PSVersionTable.PSVersion.ToString(); ' +
  '[Console]::OutputEncoding.WebName; ' +
  '[Console]::OutputEncoding.CodePage; ' +
  '(Get-Culture).Name'

/**
 * Normalize a user-provided --child-encoding value.
 * Accepts auto, TextDecoder labels and common code page numbers.
 * Returns null for "auto".
 */
export function normalizeEncoding(value) {
  if (value == null || value === '' || value === 'auto') return null
  const raw = String(value).trim().toLowerCase()
  if (raw === 'auto') return null
  if (/^\d+$/.test(raw)) {
    const label = CODE_PAGE_LABELS.get(Number(raw))
    if (label) return label
    throw new Error(
      `不认识的代码页 ${raw}；可用 --child-encoding auto|utf-8|gbk|gb18030|big5|shift_jis|windows-1252|...`,
    )
  }
  try {
    // TextDecoder validates labels and aliases (e.g. gb2312 -> gbk, utf8 -> utf-8).
    return new TextDecoder(raw).encoding
  } catch {
    throw new Error(
      `不认识的编码标签 ${raw}；可用 --child-encoding auto|utf-8|gbk|gb18030|big5|shift_jis|windows-1252|...`,
    )
  }
}

/**
 * Detect the encoding a pwsh child will use for redirected output.
 * Runs one hidden `pwsh -Command` probe with the same spawn flags as real tasks.
 * Returns { label, webName, codePage, culture, psVersion, source, warning }.
 */
export async function detectChildEncoding({ pwshPath = DEFAULT_PWSH, timeoutMs = 15000 } = {}) {
  const started = Date.now()
  let stdout = ''
  let stderr = ''

  await new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(
        pwshPath,
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', PROBE_COMMAND],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      )
    } catch (error) {
      reject(error)
      return
    }
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`检测子进程输出编码超时（${timeoutMs}ms）`))
    }, timeoutMs)
    child.stdout.on('data', (b) => {
      stdout += b.toString('utf8')
    })
    child.stderr.on('data', (b) => {
      stderr += b.toString('utf8')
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

/** Build a streaming decoder for one output stream. */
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

/** Keep a bounded tail of a decoded string without splitting surrogate pairs. */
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
