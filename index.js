// PSPilot Harness plugin — Host half.
//
// Adds a first-class Harness panel plus agent tools that attach an explicitly
// chosen PowerShell script and stream its output live. Coverage is active-attach
// only: tasks started in the Harness native terminal are not observed.
//
// The HTTP surface is local-only: loopback Host requests are accepted, requests
// through any other authority need a valid DSH credential (connection.admit).

import { detectChildEncoding } from './engine/encoding.js'
import { ActivityStore, formatToolInput, messageText, toolResultText } from './engine/activity.js'
import { DEFAULT_MAX_BYTES_PER_STREAM, RunStore, createRunner } from './engine/runs.js'
import { PtyManager, PtyStore } from './engine/pty.js'

export const inject = ['webServer', 'tools', 'terminalController', 'sandboxPolicy']

const ROUTE_PREFIX = '/pspilot'
const MAX_BODY_BYTES = 64 * 1024
const SLOW_CLIENT_LIMIT_BYTES = 2 * 1024 * 1024
const HEARTBEAT_MS = 15000

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = Buffer.from(JSON.stringify(body), 'utf8')
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  })
  res.end(payload)
}

function isLoopbackHost(hostHeader) {
  return /^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(String(hostHeader || ''))
}

/** Admit a local viewer request; never expose the routes through a proxy. */
function rejectionOf(ctx, req) {
  if (isLoopbackHost(req.headers.host)) return undefined
  const connection = ctx.get('connection')
  if (connection && typeof connection.admit === 'function') {
    try {
      const admission = connection.admit({
        headers: req.headers,
        method: req.method,
        url: req.url,
      })
      if (admission && admission.rejection) return admission.rejection
      return undefined
    } catch {
      return 403
    }
  }
  return 403
}

function isSameOrigin(req) {
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

function tailOf(text, maxChars) {
  const value = String(text || '')
  return value.length <= maxChars ? value : `…（前 ${value.length - maxChars} 字符已省略）\n${value.slice(-maxChars)}`
}

export function apply(ctx) {
  const store = new RunStore({
    maxBytesPerStream: DEFAULT_MAX_BYTES_PER_STREAM,
  })
  const runner = createRunner({ store })
  const activity = new ActivityStore()
  const ptyStore = new PtyStore()
  const pty = new PtyManager({
    controller: ctx.terminalController,
    sandboxPolicy: ctx.sandboxPolicy,
    store: ptyStore,
  })

  const fullSnapshot = () => ({
    ...store.snapshot(),
    agent: activity.snapshot(),
    pty: ptyStore.snapshot(),
  })

  /** Injected system reminders are Agent input, but not terminal activity; keep them out of the feed. */
  function isSystemReminderText(text) {
    const value = String(text || '')
    return (
      value.includes('<system-reminder>') ||
      /^Time sampled while preparing turn/m.test(value) ||
      /^Browser time zone for this request:/m.test(value) ||
      /^Current DeepSeek Harness /m.test(value) ||
      /^Background subagent .* finished/m.test(value)
    )
  }

  function handleSessionEvent(session, event) {
    if (!event || typeof event.type !== 'string') return
    const sessionId = String(session?.id ?? '')
    const at = Number.isFinite(event.time) ? event.time : Date.now()
    const data = event.data ?? {}
    if (event.type === 'tool/call') {
      const callId = data.callId == null ? '' : String(data.callId)
      const toolName = String(data.name ?? 'tool')
      activity.toolStart({
        sessionId,
        callId,
        toolName,
        input: formatToolInput(toolName, data.arguments),
        at,
      })
      return
    }
    if (event.type === 'tool/result') {
      const message = data.message ?? {}
      const callId = String(message?.source?.callId ?? message?.toolCallId ?? '')
      const output = toolResultText(data)
      const isError = message.isError === true || Boolean(data.error)
      const exitCode = data.meta && Number.isInteger(data.meta.exitCode) ? data.meta.exitCode : null
      activity.toolEnd({ callId, output, isError, exitCode, at })
      return
    }
    if (event.type === 'user/message') {
      const text = messageText(data)
      if (text && !isSystemReminderText(text)) activity.addUserInput({ sessionId, text, at })
    }
  }

  ctx.effect(
    () => ctx.on('session/event', (session, event) => {
      try {
        handleSessionEvent(session, event)
      } catch {
        // Agent activity is observational: never disturb the Session.
      }
    }),
    'pspilot: agent activity feed',
  )

  let encodingInfo = { label: 'utf-8', source: 'pending' }
  const encodingReady = detectChildEncoding()
    .then((info) => {
      encodingInfo = info
      store.setEncoding(info)
      return info
    })
    .catch((error) => {
      store.setEncodingError(error)
      encodingInfo = { label: 'utf-8', source: 'fallback', error: String(error?.message ?? error) }
      return encodingInfo
    })

  const waitEncoding = () => encodingReady

  async function startRun(input = {}) {
    await waitEncoding()
    const scriptPath = typeof input.script === 'string' ? input.script : ''
    const label = typeof input.label === 'string' ? input.label.slice(0, 120) : null
    const cwd = typeof input.cwd === 'string' && input.cwd.trim() ? input.cwd.trim() : null
    try {
      const task = runner.start({
        scriptPath,
        label,
        cwd,
        encoding: encodingInfo.label || 'utf-8',
      })
      return task
    } catch (error) {
      throw Object.assign(new Error(error?.message ?? String(error)), {
        status: 400,
        ...(error?.code ? { code: error.code } : {}),
      })
    }
  }

  function openEventStream(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    })
    res.write('retry: 1000\n\n')

    let closed = false
    let unsubscribe = () => {}
    const unsubscribeAgent = activity.subscribe((event) => send(event))
    const unsubscribePty = ptyStore.subscribe((event) => send(event))
    const cleanup = () => {
      clearInterval(heartbeat)
      unsubscribe()
      unsubscribeAgent()
      unsubscribePty()
    }
    const send = (event) => {
      if (closed) return
      if (res.writableLength > SLOW_CLIENT_LIMIT_BYTES) {
        closed = true
        cleanup()
        res.end()
        return
      }
      try {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
      } catch {
        closed = true
        cleanup()
      }
    }
    const heartbeat = setInterval(() => {
      if (closed) return
      try {
        res.write(': ping\n\n')
      } catch {
        closed = true
        cleanup()
      }
    }, HEARTBEAT_MS)

    send(fullSnapshot())
    unsubscribe = store.subscribe(send)
    req.on('close', () => {
      closed = true
      cleanup()
    })
  }

  const routeHandler = async (req, res) => {
    try {
      const rejection = rejectionOf(ctx, req)
      if (rejection) {
        sendJson(res, rejection, {
          error: rejection === 401 ? '需要有效的 Harness 会话' : '请求来源不被信任',
        })
        return
      }

      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const pathname = url.pathname

      if (req.method === 'GET' && pathname === `${ROUTE_PREFIX}/state`) {
        sendJson(res, 200, fullSnapshot())
        return
      }
      if (req.method === 'GET' && pathname === `${ROUTE_PREFIX}/events`) {
        openEventStream(req, res)
        return
      }
      if (req.method === 'POST' && pathname === `${ROUTE_PREFIX}/runs`) {
        if (!isSameOrigin(req)) {
          sendJson(res, 403, { error: '请求来源不被信任' })
          return
        }
        const body = await readJsonBody(req)
        await waitEncoding()
        const task = await startRun(body)
        sendJson(res, 200, {
          task: {
            id: task.id,
            label: task.label,
            scriptName: task.scriptName,
            cwd: task.cwd,
            pid: task.pid,
            encoding: task.encoding,
            status: task.status,
            startedAtMs: task.startedAtMs,
          },
          encoding: encodingInfo,
        })
        return
      }
      if (req.method === 'POST' && pathname === `${ROUTE_PREFIX}/clear-finished`) {
        if (!isSameOrigin(req)) {
          sendJson(res, 403, { error: '请求来源不被信任' })
          return
        }
        const removed = store.clearFinished()
        sendJson(res, 200, { removed })
        return
      }

      if (req.method === 'POST' && pathname === `${ROUTE_PREFIX}/agent/clear`) {
        if (!isSameOrigin(req)) {
          sendJson(res, 403, { error: '请求来源不被信任' })
          return
        }
        activity.clear()
        sendJson(res, 200, { cleared: true })
        return
      }

      sendJson(res, 404, { error: 'not-found' })
    } catch (error) {
      if (res.headersSent) {
        res.end()
        return
      }
      sendJson(res, Number(error?.status) || 500, {
        error: String(error?.message ?? error),
        ...(error?.code ? { code: String(error.code) } : {}),
      })
    }
  }

  ctx.effect(
    () => ctx.webServer.register({
      kind: 'prefix',
      path: ROUTE_PREFIX,
      handler: routeHandler,
    }),
    'pspilot: /pspilot routes',
  )

  const runTool = {
    name: 'pspilot_run',
    description:
      'Start a PowerShell script as a live run the user can watch in the PSPilot panel ' +
      '(sidebar icon "PowerShell 实时运行" / "PowerShell live runs"). Returns the task id ' +
      'immediately; output streams while the script runs. Use pspilot_read to inspect its status and output.',
    parameters: {
      type: 'object',
      properties: {
        script: {
          type: 'string',
          description: 'Path to a .ps1 file. Absolute, or relative to cwd when cwd is supplied.',
        },
        label: {
          type: 'string',
          description: 'Short task name shown in the viewer panel. Defaults to the script file name.',
        },
        cwd: {
          type: 'string',
          description: 'Working directory for the script. Defaults to the current user profile directory.',
        },
      },
      required: ['script'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          label: { type: 'string' },
          scriptName: { type: 'string' },
          pid: { type: 'integer' },
          encoding: { type: 'string' },
          status: { type: 'string' },
        },
        required: ['taskId', 'label', 'scriptName', 'encoding', 'status'],
      },
      render(args, value) {
        return [{
          type: 'text',
          text:
            `已接入 PowerShell 任务 ${value.taskId}（${value.label}，脚本 ${value.scriptName}，` +
            `输出编码 ${value.encoding}）。\n` +
            '实时输出显示在 Harness 左侧栏的 “PowerShell 实时运行” 面板；' +
            `也可以用 pspilot_read 读取任务 ${value.taskId} 的当前输出与退出状态。`,
        }]
      },
    },
    async execute(args) {
      const task = await startRun(args ?? {})
      return {
        taskId: task.id,
        label: task.label,
        scriptName: task.scriptName,
        pid: task.pid ?? 0,
        encoding: task.encoding,
        status: task.status,
      }
    },
  }

  const readTool = {
    name: 'pspilot_read',
    description:
      'Read the current status and bounded stdout/stderr of PSPilot runs. Omit taskId to list every ' +
      'attached run; pass taskId for one run. Output tails are bounded and truncation is marked.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Exact task id returned by pspilot_run.' },
        maxChars: {
          type: 'integer',
          description: 'Maximum characters of each stream tail to return (500-16000, default 4000).',
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          encoding: { type: 'object' },
          tasks: { type: 'array' },
        },
        required: ['encoding', 'tasks'],
      },
      render(args, value) {
        if (!Array.isArray(value.tasks) || value.tasks.length === 0) {
          return [{ type: 'text', text: '当前没有由 PSPilot 接入的任务。' }]
        }
        const lines = []
        for (const task of value.tasks) {
          const exit = task.status === 'exited'
            ? (task.exitKnown ? `退出码 ` + task.exitCode : '退出码未知')
            : task.status === 'running' ? '运行中' : '状态未知'
          const duration = Number.isFinite(task.durationMs) ? ` · 耗时 ${(task.durationMs / 1000).toFixed(2)} s` : ''
          lines.push(`## ${task.label} (${task.id})`)
          lines.push(`脚本 ${task.scriptName}${task.cwd ? ` · 目录 ${task.cwd}` : ''} · ${exit}${duration}${task.error ? ` · ${task.error}` : ''}`)
          if (task.stdoutTruncated) {
            lines.push(`stdout 有界缓存已截断：丢弃 ${task.stdoutDroppedChunks} 段 / ${task.stdoutDroppedBytes} 字节`)
          }
          if (task.stderrTruncated) {
            lines.push(`stderr 有界缓存已截断：丢弃 ${task.stderrDroppedChunks} 段 / ${task.stderrDroppedBytes} 字节`)
          }
          if (task.stdout) {
            lines.push('stdout:')
            lines.push(task.stdout)
          }
          if (task.stderr) {
            lines.push('stderr:')
            lines.push(task.stderr)
          }
          lines.push('')
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args) {
      const wanted = typeof args?.taskId === 'string' && args.taskId.trim() ? args.taskId.trim() : null
      const maxCharsRaw = Number(args?.maxChars)
      const maxChars = Number.isFinite(maxCharsRaw)
        ? Math.min(16000, Math.max(500, Math.round(maxCharsRaw)))
        : 4000
      const tasks = store.list().sort((a, b) => b.startedAtMs - a.startedAtMs)
      const selected = wanted ? tasks.filter((task) => task.id === wanted) : tasks
      if (wanted && selected.length === 0) {
        throw new Error(`没有任务 ${wanted}`)
      }
      return {
        encoding: encodingInfo,
        tasks: selected.map((task) => ({
          id: task.id,
          label: task.label,
          scriptName: task.scriptName,
          cwd: task.cwd ?? null,
          status: task.status,
          exitCode: task.exitCode,
          exitKnown: task.exitKnown,
          error: task.error,
          startedAtMs: task.startedAtMs,
          exitedAtMs: task.exitedAtMs,
          durationMs: task.exitedAtMs ? task.exitedAtMs - task.startedAtMs : null,
          stdout: tailOf(task.streams.stdout.text(), maxChars),
          stderr: tailOf(task.streams.stderr.text(), maxChars),
          stdoutTruncated: task.streams.stdout.droppedBytes > 0,
          stdoutDroppedChunks: task.streams.stdout.droppedChunks,
          stdoutDroppedBytes: task.streams.stdout.droppedBytes,
          stderrTruncated: task.streams.stderr.droppedBytes > 0,
          stderrDroppedChunks: task.streams.stderr.droppedChunks,
          stderrDroppedBytes: task.streams.stderr.droppedBytes,
        })),
      }
    },
  }

  ctx.effect(() => ctx.tools.register(runTool), 'pspilot: tool pspilot_run')
  const agentActivityTool = {
    name: 'pspilot_agent_activity',
    description:
      'Read recent Agent activity observed by PSPilot: user inputs, tool calls (including their arguments, ' +
      'such as the shell command) and the output each tool returned. Native foreground shell tools return ' +
      'their output when the command finishes, so a running call has no output yet; that is not a monitor failure.',
    parameters: {
      type: 'object',
      properties: {
        limit: {
          type: 'integer',
          description: 'Maximum entries to return (1-100, default 30, newest first).',
        },
        sessionId: {
          type: 'string',
          description: 'Optional exact session id to filter.',
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          total: { type: 'integer' },
          entries: { type: 'array' },
        },
        required: ['total', 'entries'],
      },
      render(args, value) {
        if (!value.entries || value.entries.length === 0) {
          return [{ type: 'text', text: 'PSPilot 还没有捕获到 Agent 活动；新的用户消息、工具调用与工具输出会实时记录。' }]
        }
        const lines = []
        const tail = (text, limit) => (text.length > limit ? `…（前 ${text.length - limit} 字符已省略）\n${text.slice(-limit)}` : text)
        for (const entry of value.entries) {
          const status = entry.status === 'running' ? '运行中' : entry.isError ? '失败' : '完成'
          const title = entry.kind === 'user-input'
            ? '用户输入'
            : entry.toolName
              ? `${entry.toolName}（工具调用）`
              : '工具输出（调用信息缺失）'
          const elapsed = Number.isFinite(entry.startedAt) && Number.isFinite(entry.endedAt) && entry.endedAt >= entry.startedAt
            ? ` · ${((entry.endedAt - entry.startedAt) / 1000).toFixed(2)} s`
            : ''
          const exit = Number.isInteger(entry.exitCode) ? ` · exit ${entry.exitCode}` : ''
          lines.push(`#${entry.seq} ${title} · ${status}${elapsed}${exit}`)
          if (entry.sessionId) lines.push(`session ${entry.sessionId}`)
          if (entry.input) {
            lines.push('输入:')
            lines.push(tail(entry.input, 1200))
          }
          if (entry.output) {
            lines.push('输出:')
            lines.push(tail(entry.output, 1600))
          } else if (entry.status === 'running') {
            lines.push('输出: 尚未返回（命令结束后一次性返回）')
          }
          lines.push('')
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args) {
      const limitRaw = Number(args?.limit)
      const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.round(limitRaw))) : 30
      const sessionId = typeof args?.sessionId === 'string' && args.sessionId.trim()
        ? args.sessionId.trim()
        : null
      const all = activity.snapshot().entries
      const selected = (sessionId ? all.filter((entry) => entry.sessionId === sessionId) : all).slice(-limit)
      return {
        total: selected.length,
        entries: selected.map((entry) => ({
          id: entry.id,
          kind: entry.kind,
          sessionId: entry.sessionId,
          toolName: entry.toolName,
          status: entry.status,
          isError: entry.isError,
          exitCode: entry.exitCode,
          startedAt: entry.startedAt,
          endedAt: entry.endedAt,
          input: entry.input.slice(-4000),
          output: entry.output.slice(-8000),
        })),
      }
    },
  }

  const ptyExecTool = {
    name: 'pspilot_pty_exec',
    description:
      'Run one command in the persistent PSPilot PTY terminal owned by this Agent. The shell is Windows PowerShell 5.1, ' +
      'opened through the host terminal controller under the Session sandbox policy. Output streams live to the PSPilot ' +
      'panel PTY tab and the returned value carries the final bounded output plus a completion marker derived from `$?` ' +
      'and `$LASTEXITCODE`. The terminal is reused by later calls; use pspilot_pty_send for interactive input, ' +
      'pspilot_pty_read to read the screen, and pspilot_pty_close to end it.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Command line to write into the persistent PowerShell 5.1 terminal.' },
        label: { type: 'string', description: 'Optional short label for the exec record.' },
        timeoutMs: { type: 'integer', description: 'Maximum wait in milliseconds (1000-600000, default 120000).' },
        cwd: { type: 'string', description: 'Optional initial working directory when the terminal is first opened.' },
      },
      additionalProperties: false,
      required: ['command'],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          terminalId: { type: 'string' },
          command: { type: 'string' },
          output: { type: 'string' },
          success: { type: 'boolean' },
          timedOut: { type: 'boolean' },
          durationMs: { type: 'number' },
          waitReason: { type: 'string' },
          lastExitCode: { type: 'integer' },
          exitCode: { type: 'integer' },
        },
        required: ['terminalId', 'command', 'output', 'success', 'timedOut', 'durationMs', 'waitReason'],
      },
      render(args, value) {
        const status = value.timedOut
          ? `超时（${value.durationMs} ms）`
          : value.success ? '成功' : '失败'
        const lines = [
          `PTY ${value.terminalId} · ${status}`,
          value.lastExitCode == null ? '$LASTEXITCODE 无值' : `$LASTEXITCODE=${value.lastExitCode}`,
          value.output || '(无输出)',
        ]
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      if (!exec?.agent) throw new Error('pspilot_pty_exec 需要 Agent 会话上下文')
      const result = await pty.run(exec.agent, {
        command: args?.command,
        label: args?.label,
        timeoutMs: args?.timeoutMs,
        cwd: args?.cwd,
      })
      const output = { ...result }
      if (result.lastExitCode == null) delete output.lastExitCode
      else output.lastExitCode = result.lastExitCode
      if (result.exitCode == null) delete output.exitCode
      else output.exitCode = result.exitCode
      return output
    },
  }

  const ptyOpenTool = {
    name: 'pspilot_pty_open',
    description:
      'Open (or reuse) the persistent PSPilot terminal for this Agent without running a command. The shell is Windows ' +
      'PowerShell 5.1 under the Session sandbox policy; the panel PTY tab shows the terminal metadata.',
    parameters: {
      type: 'object',
      properties: {
        label: { type: 'string', description: 'Optional short label appended to the terminal title.' },
        cwd: { type: 'string', description: 'Optional initial working directory.' },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          shell: { type: 'object' },
          cwd: { type: 'string' },
          state: { type: 'string' },
          sandboxMode: { type: 'string' },
          pid: { type: 'integer' },
        },
        required: ['id', 'cwd', 'state'],
      },
      render(args, value) {
        return [{
          type: 'text',
          text: [
            `PTY ${value.id} · ${value.state}`,
            `shell ${value.shell?.path || '?'} · sandbox ${value.sandboxMode || '?'}`,
            `cwd ${value.cwd}`,
          ].join('\n'),
        }]
      },
    },
    async execute(args, exec) {
      if (!exec?.agent) throw new Error('pspilot_pty_open 需要 Agent 会话上下文')
      const info = await pty.open(exec.agent, { label: args?.label, cwd: args?.cwd })
      const output = { ...info }
      if (info.pid == null) delete output.pid
      return output
    },
  }

  const ptyReadTool = {
    name: 'pspilot_pty_read',
    description:
      'Read the rendered screen of the persistent PSPilot PTY terminal (newest lines first). Runs nothing. ' +
      'Use after a timeout or an interactive command to inspect the current screen.',
    parameters: {
      type: 'object',
      properties: {
        lines: { type: 'integer', description: 'Newest lines to read (1-2000, default 200).' },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          terminalId: { type: 'string' },
          text: { type: 'string' },
          totalLines: { type: 'integer' },
          lineBegin: { type: 'integer' },
          lineEnd: { type: 'integer' },
          truncated: { type: 'boolean' },
          state: { type: 'string' },
        },
        required: ['terminalId', 'text', 'state'],
      },
      render(args, value) {
        return [{
          type: 'text',
          text: `${value.terminalId} · ${value.state} · lines ${value.lineBegin}-${value.lineEnd}/${value.totalLines}\n${value.text || '(空屏幕)'}`,
        }]
      },
    },
    async execute(args, exec) {
      if (!exec?.agent) throw new Error('pspilot_pty_read 需要 Agent 会话上下文')
      return pty.read(exec.agent, { lines: args?.lines })
    },
  }

  const ptySendTool = {
    name: 'pspilot_pty_send',
    description:
      'Write raw input to the persistent PSPilot PTY terminal, for example to answer an interactive prompt or send a ' +
      'control sequence. It does not wait for command completion; use pspilot_pty_read to inspect the screen.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Text to write; no newline is added unless submit is true.' },
        submit: { type: 'boolean', description: 'Append Enter (CR) after the text (default true).' },
      },
      additionalProperties: false,
      required: ['text'],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          terminalId: { type: 'string' },
          bytes: { type: 'integer' },
          state: { type: 'string' },
        },
        required: ['terminalId', 'bytes', 'state'],
      },
      render(args, value) {
        return [{ type: 'text', text: `已写入 ${value.bytes} 字节到 PTY ${value.terminalId}（${value.state}）` }]
      },
    },
    async execute(args, exec) {
      if (!exec?.agent) throw new Error('pspilot_pty_send 需要 Agent 会话上下文')
      return pty.send(exec.agent, { text: args?.text, submit: args?.submit })
    },
  }

  const ptyCloseTool = {
    name: 'pspilot_pty_close',
    description: 'Close the persistent PSPilot PTY terminal for this Agent. A terminal the user took over stays open for the user.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: {
        type: 'object',
        properties: {
          closed: { type: 'boolean' },
          reason: { type: 'string' },
        },
        required: ['closed'],
      },
      render(args, value) {
        return [{ type: 'text', text: value.closed ? 'PTY 终端已关闭。' : `PTY 终端未关闭（${value.reason || '未知原因'}）。` }]
      },
    },
    async execute(args, exec) {
      if (!exec?.agent) throw new Error('pspilot_pty_close 需要 Agent 会话上下文')
      return pty.close(exec.agent)
    },
  }

  ctx.effect(() => async () => {
    await pty.closeAll()
  }, 'pspilot: pty teardown')

  ctx.effect(() => ctx.tools.register(readTool), 'pspilot: tool pspilot_read')
  ctx.effect(() => ctx.tools.register(agentActivityTool), 'pspilot: tool pspilot_agent_activity')
  ctx.effect(() => ctx.tools.register(ptyExecTool), 'pspilot: tool pspilot_pty_exec')
  ctx.effect(() => ctx.tools.register(ptyOpenTool), 'pspilot: tool pspilot_pty_open')
  ctx.effect(() => ctx.tools.register(ptyReadTool), 'pspilot: tool pspilot_pty_read')
  ctx.effect(() => ctx.tools.register(ptySendTool), 'pspilot: tool pspilot_pty_send')
  ctx.effect(() => ctx.tools.register(ptyCloseTool), 'pspilot: tool pspilot_pty_close')
}
