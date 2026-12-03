// PTY-backed persistent terminal support for the PSPilot Harness plugin.
//
// Uses the host's `terminalController.openForAgent` channel, which is the same
// sanctioned path the shipped terminal panel uses: it resolves the session
// sandbox policy, launches an Agent-owned persistent PTY under that policy,
// and returns a live AgentTerminal handle. This plugin pins the shell to
// Windows PowerShell 5.1 (`preferredShells: ['powershell']`) by default; the
// shell actually used is reported back so the panel never has to guess.
//
// Output is read from the terminal screen mark and appended to a bounded store
// that the Web panel subscribes to. Nothing is written to disk.

import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const DEFAULT_PTY_TIMEOUT_MS = 120000
export const MAX_SCREEN_CHARS = 200000
export const MAX_EXEC_RECORDS = 30
const MAX_EXEC_OUTPUT_CHARS = 64000
const MAX_COMMAND_CHARS = 4000
const POLL_INTERVAL_MS = 120
const PROMPT = 'PSPILOT> '

/**
 * PS 5.1 inherits PSModulePath from the DSH host, which is configured for
 * PowerShell 7. That makes PS 5.1 autoload PS 7 modules (for example
 * Microsoft.PowerShell.Security 7.0.0.0), which fail to load in 5.1 and break
 * Set-ExecutionPolicy/Get-ExecutionPolicy. Pin the 5.1 shell to the native
 * Windows PowerShell module paths.
 */
function windowsPowerShellModulePath() {
  const userDocuments = join(homedir(), 'Documents', 'WindowsPowerShell', 'Modules')
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files'
  const systemRoot = process.env.SystemRoot || 'C:\\Windows'
  return [
    userDocuments,
    join(programFiles, 'WindowsPowerShell', 'Modules'),
    join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules'),
  ].join(';')
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function boundedTail(text, limit) {
  const value = String(text ?? '')
  if (value.length <= limit) return value
  return `…（前 ${value.length - limit} 字符已省略）\n${value.slice(-limit)}`
}

function safeInt(value, fallback, min, max) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

function cleanOutput(raw, command) {
  const marker = raw.indexOf(`\n__PSPILOT_DONE__`) >= 0
    ? raw.indexOf('\n__PSPILOT_DONE__') + 1
    : raw.startsWith('__PSPILOT_DONE__') ? 0 : -1
  let text = marker === -1 ? raw : raw.slice(0, marker)
  let lines = text.split('\n')
  if (lines.length > 0) {
    const first = lines[0]
    if (first.startsWith(PROMPT) || (command && first.includes(command.slice(0, 60)))) lines.shift()
  }
  lines = lines
    .filter((line) => !line.includes('__PSPILOT_DONE__'))
    .filter((line) => !line.startsWith('Write-Output "__PSPILOT_DONE__'))
    .map((line) => (line.startsWith(PROMPT) ? line.slice(PROMPT.length) : line))
  while (lines.length > 0 && lines[0].trim() === '') lines.shift()
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop()
  return lines.join('\n')
}

/** Bounded in-memory terminal view shared by the panel and tool results. */
export class PtyStore {
  constructor({ maxScreenChars = MAX_SCREEN_CHARS, maxExecs = MAX_EXEC_RECORDS } = {}) {
    this.maxScreenChars = maxScreenChars
    this.maxExecs = maxExecs
    this.terminal = null
    this.screen = ''
    this.execs = []
    this.seq = 0
    this.subscribers = new Set()
  }

  subscribe(fn) {
    this.subscribers.add(fn)
    return () => this.subscribers.delete(fn)
  }

  emit(event) {
    for (const fn of this.subscribers) {
      try {
        fn(event)
      } catch {
        // A broken panel subscriber must not affect the terminal.
      }
    }
  }

  nextId() {
    this.seq += 1
    return this.seq
  }

  appendScreen(text) {
    const value = String(text ?? '')
    if (!value) return
    this.screen = boundedTail(this.screen + value, this.maxScreenChars)
    this.emit({ type: 'pty-output', text: value })
  }

  resetScreen() {
    this.screen = ''
    this.emit({ type: 'pty-screen-reset' })
  }

  setTerminal(terminal) {
    this.terminal = terminal
    this.emit({ type: 'pty-terminal', terminal })
  }

  startExec({ id, command, label, startedAt }) {
    const exec = {
      id,
      command: boundedTail(String(command ?? ''), MAX_COMMAND_CHARS),
      label: label || '',
      status: 'running',
      success: null,
      lastExitCode: null,
      waitReason: '',
      output: '',
      startedAt,
      endedAt: null,
      truncated: false,
    }
    this.execs.unshift(exec)
    if (this.execs.length > this.maxExecs) this.execs.length = this.maxExecs
    this.emit({ type: 'pty-exec', exec })
    return exec
  }

  updateExec(id, patch) {
    const exec = this.execs.find((item) => item.id === id)
    if (!exec) return null
    Object.assign(exec, patch)
    this.emit({ type: 'pty-exec', exec: { ...exec } })
    return exec
  }

  snapshot() {
    return {
      terminal: this.terminal,
      screen: this.screen,
      execs: this.execs.map((exec) => ({ ...exec })),
      maxScreenChars: this.maxScreenChars,
      maxExecs: this.maxExecs,
    }
  }
}

/**
 * Owns one persistent PTY per Agent and runs commands on it.
 *
 * The terminal is opened through `terminalController.openForAgent`, so it is
 * subject to the session's sandbox policy; the plugin never spawns a shell
 * itself and never bypasses the host's approval/sandbox path.
 */
export class PtyManager {
  constructor({ controller, sandboxPolicy, store, preferredShells = ['powershell'], cols = 160, rows = 40 }) {
    this.controller = controller
    this.sandboxPolicy = sandboxPolicy
    this.store = store
    this.preferredShells = preferredShells
    this.cols = cols
    this.rows = rows
    this.sessions = new Map()
    this.closed = false
  }

  terminalInfo(record) {
    const info = record.handle.info
    return {
      id: String(info.id),
      title: info.title,
      shell: info.shell,
      cwd: info.cwd,
      cols: info.cols,
      rows: info.rows,
      state: info.state,
      exitCode: info.exitCode ?? null,
      error: info.error ?? null,
      origin: info.origin,
      control: info.control,
      sandboxMode: info.sandboxMode ?? record.policyMode,
      pid: record.handle.pid ?? null,
      policyMode: record.policyMode,
      openedAt: record.openedAt,
    }
  }

  publishTerminal(record) {
    this.store.setTerminal(record ? this.terminalInfo(record) : null)
  }

  async bootstrap(record) {
    const handle = record.handle
    // A deterministic prompt makes the rendered screen parseable. Do not change
    // the process execution policy here: autoloading the Security module can fail
    // in a fresh interactive shell, and interactive commands do not need it.
    await handle.write('function global:prompt { "PSPILOT> " }\r')
    await handle.write('Set-ExecutionPolicy -Scope Process Bypass -ErrorAction SilentlyContinue\r')
    await handle.write('$OutputEncoding = New-Object System.Text.UTF8Encoding $false; [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false\r')
    // Wait until the custom prompt is rendered and the screen is quiet, so the
    // first command's screen mark starts after all startup output.
    const deadline = Date.now() + 8000
    let previous = ''
    let settled = false
    for (;;) {
      await sleep(150)
      await handle.drain()
      let text = ''
      try {
        text = handle.read({ offset: 0, count: 400, maxBytes: 262144 }).text
      } catch {
        break
      }
      if (text.includes(PROMPT)) {
        if (text === previous) {
          settled = true
          previous = text
          break
        }
        previous = text
      }
      if (Date.now() >= deadline) break
    }
    if (previous) {
      try {
        this.store.appendScreen(previous.endsWith('\n') ? previous : `${previous}\n`)
      } catch {
        // The terminal can exit during startup; the next exec reports the state.
      }
    }
    record.ready = settled
  }

  async ensure(agent, { cwd, label } = {}) {
    if (!agent) throw new Error('PTY 终端必须由 Agent 工具调用发起（缺少 initiating agent）')
    if (this.closed) throw new Error('插件正在卸载，新的 PTY 终端已禁用')
    const existing = this.sessions.get(agent.id)
    if (existing && existing.handle.info.state === 'running') return existing
    if (existing) {
      this.sessions.delete(agent.id)
      this.publishTerminal(null)
    }
    this.store.resetScreen()
    const policy = this.sandboxPolicy.resolve({ session: agent.session })
    const title = `PSPILOT PS5${label ? ` · ${String(label).slice(0, 80)}` : ''}`.slice(0, 120)
    const handle = await this.controller.openForAgent(agent, {
      title,
      ...(cwd ? { cwd } : {}),
      cols: this.cols,
      rows: this.rows,
      policy,
      preferredShells: this.preferredShells,
      env: {
        PSPILOT: '1',
        PAGER: 'cat',
        PSModulePath: windowsPowerShellModulePath(),
      },
    }, AbortSignal.timeout(20000))
    const record = {
      agent,
      handle,
      policyMode: policy.mode,
      openedAt: Date.now(),
      busy: null,
    }
    this.sessions.set(agent.id, record)
    this.publishTerminal(record)
    await this.bootstrap(record)
    this.publishTerminal(record)
    return record
  }

  async open(agent, args = {}) {
    const record = await this.ensure(agent, { cwd: args.cwd, label: args.label })
    this.publishTerminal(record)
    return {
      ...this.terminalInfo(record),
      reused: true,
    }
  }

  async run(agent, args = {}) {
    const record = await this.ensure(agent, { cwd: args.cwd, label: args.label })
    if (record.busy) throw new Error(`PTY 终端正在执行命令 ${record.busy}，请等待它结束`)
    const command = String(args.command ?? '').trim()
    if (!command) throw new Error('command 不能为空')
    const timeoutMs = safeInt(args.timeoutMs, DEFAULT_PTY_TIMEOUT_MS, 1000, 600000)
    const token = `PSPILOT${Date.now().toString(36)}${randomBytes(3).toString('hex')}`
    const id = `x_${this.store.nextId()}`
    const startedAt = Date.now()
    const handle = record.handle
    record.busy = id
    this.store.startExec({ id, command, label: args.label || 'PS ' + command.slice(0, 40), startedAt })
    let mark
    try {
      await handle.drain()
      // Clear a stale $LASTEXITCODE on its own line before the screen mark, so
      // the marker reports this command's native exit code and the command echo
      // never exposes plugin bookkeeping.
      await handle.write('$global:LASTEXITCODE = $null\r')
      await sleep(60)
      await handle.drain()
      mark = handle.mark()
      await handle.write(`${command}\r`)
      await handle.write(`Write-Output "__PSPILOT_DONE__${token}:$($?):$($LASTEXITCODE)__"\r`)
      let consumed = 0
      let raw = ''
      let waitReason = 'completed'
      let timedOut = false
      let success = null
      let lastExitCode = null
      const deadline = startedAt + timeoutMs
      for (;;) {
        await handle.drain()
        const rendered = mark.lines()
        const complete = rendered.lines.slice(0, -1)
        if (complete.length > consumed) {
          const newLines = complete.slice(consumed)
          consumed = complete.length
          raw += newLines.join('\n') + '\n'
          this.store.appendScreen(newLines.join('\n') + '\n')
          // Match only the real marker line, not the echoed `Write-Output "__PSPILOT_DONE__..."`
          const hit = raw.match(new RegExp(`^__PSPILOT_DONE__${token}:([^:]*):([^:]*)__$`, 'm'))
          if (hit) {
            success = hit[1] === 'True'
            lastExitCode = /^-?\d+$/.test(hit[2]) ? Number(hit[2]) : null
            break
          }
        }
        if (handle.info.state !== 'running') {
          waitReason = 'session_exit'
          break
        }
        if (Date.now() >= deadline) {
          timedOut = true
          waitReason = 'timeout'
          try {
            await handle.signal('SIGINT')
          } catch {
            // The process may already be gone.
          }
          break
        }
        await sleep(POLL_INTERVAL_MS)
      }
      await handle.drain()
      const output = cleanOutput(raw, command)
      const endedAt = Date.now()
      const result = {
        terminalId: String(handle.id),
        command,
        label: args.label || '',
        output: boundedTail(output, MAX_EXEC_OUTPUT_CHARS),
        success: Boolean(success),
        lastExitCode,
        waitReason,
        timedOut,
        durationMs: endedAt - startedAt,
        exitCode: handle.info.state === 'exited' ? handle.info.exitCode ?? null : null,
      }
      this.store.updateExec(id, {
        status: timedOut ? 'timeout' : waitReason === 'session_exit' ? 'exited' : 'completed',
        success: result.success,
        lastExitCode,
        waitReason,
        output: result.output,
        endedAt,
      })
      this.publishTerminal(record)
      return result
    } catch (error) {
      const message = error?.message ?? String(error)
      this.store.updateExec(id, {
        status: 'error',
        success: false,
        waitReason: 'error',
        output: message,
        endedAt: Date.now(),
      })
      this.publishTerminal(record)
      throw error
    } finally {
      try {
        mark?.dispose()
      } catch {
        // The screen may already be released.
      }
      record.busy = null
    }
  }

  async read(agent, args = {}) {
    const record = this.sessions.get(agent?.id)
    if (!record) throw new Error('当前会话还没有 PSPilot PTY 终端；先调用 pspilot_pty_exec 或 pspilot_pty_open')
    const count = safeInt(args.lines, 200, 1, 2000)
    try {
      await record.handle.drain()
    } catch {
      // Reading below reports the terminal state.
    }
    const page = record.handle.read({ offset: 0, count, maxBytes: 262144 })
    return {
      terminalId: String(record.handle.id),
      text: page.text,
      totalLines: page.totalLines,
      lineBegin: page.lineBegin,
      lineEnd: page.lineEnd,
      truncated: page.truncated,
      state: record.handle.info.state,
    }
  }

  async send(agent, args = {}) {
    const record = this.sessions.get(agent?.id)
    if (!record) throw new Error('当前会话还没有 PSPilot PTY 终端；先调用 pspilot_pty_exec 或 pspilot_pty_open')
    const text = String(args.text ?? '')
    if (!text) throw new Error('text 不能为空')
    await record.handle.write(`${text}${args.submit === false ? '' : '\r'}`)
    await record.handle.drain()
    return {
      terminalId: String(record.handle.id),
      bytes: Buffer.byteLength(text, 'utf8'),
      state: record.handle.info.state,
    }
  }

  async close(agent) {
    const record = this.sessions.get(agent?.id)
    if (!record) return { closed: false, reason: 'no-terminal' }
    this.sessions.delete(agent.id)
    try {
      await record.handle.close()
    } catch (error) {
      // A user-taken terminal remains open for the person; report it.
      if (error?.code === 'user-control') {
        this.publishTerminal(null)
        return { closed: false, reason: 'user-control' }
      }
      throw error
    }
    this.publishTerminal(null)
    return { closed: true }
  }

  async closeAll() {
    this.closed = true
    const records = [...this.sessions.values()]
    this.sessions.clear()
    await Promise.allSettled(records.map(async (record) => {
      try {
        await record.handle.close()
      } catch {
        // Best effort during plugin disposal.
      }
    }))
    this.publishTerminal(null)
  }
}
