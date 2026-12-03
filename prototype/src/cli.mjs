#!/usr/bin/env node
// PSPilot viewer CLI: attach one or more PowerShell scripts and serve a local
// real-time viewer. Only explicitly attached tasks are observed.

import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, openSync, writeSync } from 'node:fs'
import path from 'node:path'
import { DEFAULT_MAX_BYTES_PER_STREAM, TaskStore } from './store.mjs'
import { detectChildEncoding, normalizeEncoding } from './encoding.mjs'
import { createRunner } from './runner.mjs'
import { createViewerServer } from './server.mjs'

const USAGE = `PSPilot · PowerShell 实时运行查看器（主动接入模式）

用法:
  node src/cli.mjs run <脚本.ps1> [更多脚本.ps1 ...] [选项]

选项:
  --label <文本>          任务显示名（仅单个脚本时可用）
  --open                  启动后自动打开默认浏览器
  --port <端口>           监听端口，默认 0（随机可用端口）
  --max-bytes <字节数>    每条输出流的有界缓存上限，默认 ${DEFAULT_MAX_BYTES_PER_STREAM}
  --child-encoding <值>   auto | utf-8 | gbk | gb18030 | windows-1252 | 代码页数字
                          默认 auto：用一次隐藏 pwsh 探针检测子进程重定向输出编码
  --keep-alive <毫秒>     所有任务结束后保留查看器的时间，默认 30000，0 表示立即退出
  --print-events          在终端同步打印实时事件（不依赖浏览器）
  --transcript <文件>     可选：把事件追加写入 JSONL（默认不落盘）
  --cwd <目录>            任务工作目录，默认当前目录
  --token <令牌>          指定查看器访问令牌（测试用；默认随机生成）
  -h, --help              显示本帮助

示例:
  node src/cli.mjs run scripts/demo-realtime.ps1 --open
  node src/cli.mjs run scripts/demo-concurrent-a.ps1 scripts/demo-concurrent-b.ps1 --print-events
`

function fail(message) {
  process.stderr.write(`[pspilot] 错误: ${message}\n`)
  process.exit(2)
}

function parseArgs(argv) {
  const options = {
    command: argv[0],
    scripts: [],
    label: null,
    open: false,
    port: 0,
    maxBytesPerStream: DEFAULT_MAX_BYTES_PER_STREAM,
    childEncoding: 'auto',
    keepAliveMs: 30000,
    printEvents: false,
    transcript: null,
    cwd: process.cwd(),
    token: null,
  }
  let index = 1
  if (options.command === '-h' || options.command === '--help') {
    options.help = true
  }
  const takeValue = (name) => {
    index += 1
    if (index >= argv.length) fail(`${name} 需要一个值`)
    return argv[index]
  }
  for (; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '-h' || arg === '--help') {
      options.help = true
    } else if (arg === '--open') {
      options.open = true
    } else if (arg === '--no-open') {
      options.open = false
    } else if (arg === '--print-events') {
      options.printEvents = true
    } else if (arg === '--label') {
      options.label = takeValue('--label')
    } else if (arg === '--port') {
      const value = Number(takeValue('--port'))
      if (!Number.isInteger(value) || value < 0 || value > 65535) fail('--port 必须是 0-65535 的整数')
      options.port = value
    } else if (arg === '--max-bytes') {
      const value = Number(takeValue('--max-bytes'))
      if (!Number.isInteger(value) || value < 256) fail('--max-bytes 必须是不小于 256 的整数')
      options.maxBytesPerStream = value
    } else if (arg === '--child-encoding') {
      options.childEncoding = takeValue('--child-encoding')
    } else if (arg === '--keep-alive') {
      const value = Number(takeValue('--keep-alive'))
      if (!Number.isInteger(value) || value < 0) fail('--keep-alive 必须是不小于 0 的整数')
      options.keepAliveMs = value
    } else if (arg === '--transcript') {
      options.transcript = takeValue('--transcript')
    } else if (arg === '--cwd') {
      options.cwd = path.resolve(takeValue('--cwd'))
    } else if (arg === '--token') {
      options.token = takeValue('--token')
    } else if (arg.startsWith('-')) {
      fail(`未知选项 ${arg}（--help 查看用法）`)
    } else {
      options.scripts.push(arg)
    }
  }
  return options
}

const startedAt = Date.now()
function elapsed() {
  return `+${((Date.now() - startedAt) / 1000).toFixed(3)}s`
}

function line(text = '') {
  process.stdout.write(`${text}\n`)
}

function formatEvent(event) {
  const prefix = `[${elapsed()}]`
  if (event.type === 'chunk') {
    const stream = event.stream === 'stdout' ? 'stdout' : 'stderr'
    const text = event.text.replace(/\r\n/g, '\n').replace(/\n$/, '')
    return text
      .split('\n')
      .map((piece) => `${prefix} [${stream}] ${piece}`)
      .join('\n')
  }
  if (event.type === 'exit') {
    const code = event.exitKnown ? String(event.exitCode) : '未知'
    return `${prefix} [exit] task=${event.taskId} 退出码=${code}`
  }
  if (event.type === 'truncated') {
    return `${prefix} [truncated] task=${event.taskId} stream=${event.stream} 丢弃 ${event.droppedChunks} 段 / ${event.droppedBytes} 字节`
  }
  if (event.type === 'status') {
    return `${prefix} [status] task=${event.taskId} ${event.status} ${event.error ?? ''}`.trim()
  }
  if (event.type === 'task') {
    return `${prefix} [task] ${event.task.id} ${event.task.label}`
  }
  return null
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      const child = spawn('cmd.exe', ['/c', 'start', '', url], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      })
      child.unref()
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref()
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref()
    }
  } catch (error) {
    process.stderr.write(`[pspilot] 无法自动打开浏览器: ${error.message}\n`)
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))

  if (options.help || options.command !== 'run' || options.scripts.length === 0) {
    line(USAGE)
    process.exit(options.help ? 0 : 2)
  }
  if (options.label && options.scripts.length > 1) {
    fail('--label 只能用于单个脚本；多个脚本时请用文件名区分')
  }

  let encodingInfo
  const override = normalizeEncoding(options.childEncoding)
  if (override) {
    encodingInfo = {
      label: override,
      webName: override,
      codePage: null,
      culture: '未知',
      psVersion: '未知',
      source: 'override',
    }
    line(`[pspilot] 子进程输出编码: ${override}（用户指定）`)
  } else {
    try {
      encodingInfo = await detectChildEncoding()
      const warning = encodingInfo.warning ? ` 警告: ${encodingInfo.warning}` : ''
      line(
        `[pspilot] 目标终端探测: 子进程输出编码 ${encodingInfo.webName}（cp${encodingInfo.codePage}）` +
          ` · ${encodingInfo.psVersion} · ${encodingInfo.culture}${warning}`,
      )
    } catch (error) {
      fail(
        `无法探测 pwsh 输出编码：${error.message}\n` +
          `请确认当前环境能运行 pwsh，或显式指定 --child-encoding utf-8。`,
      )
    }
  }
  encodingInfo.detectMs = encodingInfo.detectMs ?? 0

  const store = new TaskStore({ maxBytesPerStream: options.maxBytesPerStream })
  store.encoding = encodingInfo

  let transcriptFd = null
  if (options.transcript) {
    transcriptFd = openSync(options.transcript, 'a')
    line(`[pspilot] 事件记录: ${path.resolve(options.transcript)}（显式开启）`)
  }

  const runner = createRunner({ store, cwd: options.cwd })
  const token = options.token || randomBytes(24).toString('base64url')
  const server = await createViewerServer({
    store,
    token,
    port: options.port,
  })

  const cleanup = async (code) => {
    if (transcriptFd !== null) {
      try {
        closeSync(transcriptFd)
      } catch {
        // ignore
      }
    }
    await server.close()
    process.exit(code)
  }

  store.subscribe((event) => {
    if (options.printEvents) {
      const formatted = formatEvent(event)
      if (formatted) line(formatted)
    }
    if (transcriptFd !== null) {
      writeSync(transcriptFd, JSON.stringify({ ...event, recordedAtMs: Date.now() }) + '\n')
    }
  })

  line(`[pspilot] 查看器已启动: ${server.url}`)
  line('[pspilot] 主动接入模式：只观察通过本命令接入的任务；关闭页面不会终止任务。')

  const taskIds = []
  for (const scriptPath of options.scripts) {
    let result
    try {
      result = runner.start({
        scriptPath,
        label: options.label,
        encoding: encodingInfo.label,
      })
    } catch (error) {
      line(`[pspilot] 无法接入 ${scriptPath}: ${error.message}`)
      continue
    }
    taskIds.push(result.taskId)
    const task = store.get(result.taskId)
    line(`[pspilot] 已接入任务 ${result.taskId} ← ${task.scriptName}${task.pid ? ` (pid ${task.pid})` : ''}`)
  }

  if (taskIds.length === 0) {
    line('[pspilot] 没有成功接入任何任务。')
    await cleanup(1)
    return
  }

  if (options.open) openBrowser(server.url)

  let interrupted = 0
  const onSignal = (signal) => {
    interrupted += 1
    if (runner.runningCount() === 0) {
      line(`[pspilot] 收到 ${signal}，退出查看器（任务已结束）。`)
      void cleanup(0)
      return
    }
    if (interrupted === 1) {
      line(
        '[pspilot] 任务仍在运行。关闭查看器不会终止任务；再次 Ctrl+C 会退出查看器进程' +
          '（不再捕获输出，任务本身不被显式终止）。',
      )
    } else {
      line('[pspilot] 退出查看器进程；未显式终止任何任务。')
      void cleanup(130)
    }
  }
  process.on('SIGINT', () => onSignal('SIGINT'))
  process.on('SIGTERM', () => onSignal('SIGTERM'))

  await runner.waitForAll()

  line('')
  for (const taskId of taskIds) {
    const task = store.get(taskId)
    const code = task.exitKnown ? String(task.exitCode) : '未知'
    const durationMs = (task.exitedAtMs ?? Date.now()) - task.startedAtMs
    line(
      `[pspilot] 任务结束 ${taskId} ${task.scriptName} 退出码=${code} ` +
        `用时=${durationMs}ms 状态=${task.status}`,
    )
  }

  if (options.keepAliveMs > 0) {
    line(
      `[pspilot] 查看器保留 ${Math.round(options.keepAliveMs / 1000)} 秒供查看退出状态与回看输出；` +
        'Ctrl+C 立即退出。',
    )
    await sleep(options.keepAliveMs)
  }
  await cleanup(0)
}

main().catch((error) => {
  process.stderr.write(`[pspilot] 未处理错误: ${error?.stack ?? error}\n`)
  process.exit(1)
})
