// Run store + PowerShell runner for the PSPilot Harness plugin.
//
// The store is in-memory only and bounded per stream; nothing is written to
// disk. The runner owns the child lifecycle and never signals it from a viewer
// disconnect. Output text is treated as untrusted plain text by the client.

import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { statSync } from 'node:fs'
import path from 'node:path'
import { createStreamDecoder, keepTailBytes, pwshExecutable } from './encoding.js'

export const DEFAULT_MAX_BYTES_PER_STREAM = 128 * 1024
export const DEFAULT_MAX_TASKS = 20

class BoundedStream {
  constructor(maxBytes) {
    this.maxBytes = maxBytes
    this.parts = []
    this.totalBytes = 0
    this.droppedBytes = 0
    this.droppedChunks = 0
  }

  append(text) {
    if (!text) return null
    let stored = text
    let bytes = Buffer.byteLength(stored, 'utf8')
    if (bytes > this.maxBytes) {
      stored = keepTailBytes(stored, this.maxBytes)
      this.droppedBytes += bytes - Buffer.byteLength(stored, 'utf8')
      this.droppedChunks += 1
      bytes = Buffer.byteLength(stored, 'utf8')
    }
    this.parts.push({ text: stored, bytes })
    this.totalBytes += bytes
    let droppedNow = false
    while (this.totalBytes > this.maxBytes && this.parts.length > 1) {
      const first = this.parts.shift()
      this.totalBytes -= first.bytes
      this.droppedBytes += first.bytes
      this.droppedChunks += 1
      droppedNow = true
    }
    return {
      part: { text: stored },
      droppedNow,
      droppedBytes: this.droppedBytes,
      droppedChunks: this.droppedChunks,
    }
  }

  text() {
    return this.parts.map((part) => part.text).join('')
  }

  snapshot() {
    return {
      text: this.text(),
      retainedBytes: this.totalBytes,
      maxBytes: this.maxBytes,
      droppedBytes: this.droppedBytes,
      droppedChunks: this.droppedChunks,
      truncated: this.droppedBytes > 0,
    }
  }
}

export class RunStore {
  constructor({ maxBytesPerStream = DEFAULT_MAX_BYTES_PER_STREAM, maxTasks = DEFAULT_MAX_TASKS } = {}) {
    this.maxBytesPerStream = maxBytesPerStream
    this.maxTasks = maxTasks
    this.tasks = new Map()
    this.seq = 0
    this.subscribers = new Set()
    this.startedAtMs = Date.now()
    this.encoding = { status: 'detecting' }
  }

  setEncoding(encoding) {
    this.encoding = { status: 'ready', ...encoding }
    this.emit({ type: 'encoding', encoding: this.encoding })
  }

  setEncodingError(error) {
    this.encoding = { status: 'error', label: 'utf-8', error: String(error?.message ?? error) }
    this.emit({ type: 'encoding', encoding: this.encoding })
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
        // A broken viewer must never break a run or another viewer.
      }
    }
  }

  createTask({ label, scriptName, encoding, cwd = null }) {
    if (this.tasks.size >= this.maxTasks) {
      const error = new Error(`任务数已达上限 ${this.maxTasks}；请清除已结束的任务或重启 Harness。`)
      error.code = 'task-limit'
      throw error
    }
    const task = {
      id: `t_${randomBytes(6).toString('hex')}`,
      label: label || scriptName || 'pspilot-run',
      scriptName: scriptName || null,
      cwd: cwd || null,
      pid: null,
      encoding,
      status: 'running',
      exitCode: null,
      exitKnown: false,
      error: null,
      startedAtMs: Date.now(),
      exitedAtMs: null,
      streams: {
        stdout: new BoundedStream(this.maxBytesPerStream),
        stderr: new BoundedStream(this.maxBytesPerStream),
      },
    }
    this.tasks.set(task.id, task)
    this.emit({ type: 'task', task: this.meta(task) })
    return task
  }

  get(taskId) {
    return this.tasks.get(taskId)
  }

  list() {
    return [...this.tasks.values()]
  }

  setPid(taskId, pid) {
    const task = this.tasks.get(taskId)
    if (!task) return
    task.pid = pid
    this.emit({ type: 'task', task: this.meta(task) })
  }

  append(taskId, streamName, text) {
    const task = this.tasks.get(taskId)
    if (!task) return
    const stream = task.streams[streamName]
    if (!stream) return
    const result = stream.append(text)
    if (!result) return
    this.seq += 1
    this.emit({
      type: 'chunk',
      taskId,
      stream: streamName,
      seq: this.seq,
      text: result.part.text,
      at: Date.now(),
    })
    if (result.droppedNow) {
      this.emit({
        type: 'truncated',
        taskId,
        stream: streamName,
        maxBytes: this.maxBytesPerStream,
        droppedBytes: result.droppedBytes,
        droppedChunks: result.droppedChunks,
      })
    }
  }

  setExit(taskId, code, signal = null) {
    const task = this.tasks.get(taskId)
    if (!task || task.status !== 'running') return
    task.status = 'exited'
    task.exitKnown = Number.isInteger(code)
    task.exitCode = Number.isInteger(code) ? code : null
    task.signal = signal
    task.exitedAtMs = Date.now()
    this.emit({
      type: 'exit',
      taskId,
      exitCode: task.exitCode,
      exitKnown: task.exitKnown,
      signal,
      at: task.exitedAtMs,
    })
  }

  setError(taskId, message) {
    const task = this.tasks.get(taskId)
    if (!task) return
    task.status = 'unknown'
    task.error = String(message)
    task.exitedAtMs = task.exitedAtMs ?? Date.now()
    this.emit({ type: 'status', taskId, status: 'unknown', error: task.error, at: Date.now() })
  }

  clearFinished() {
    let removed = 0
    for (const [id, task] of this.tasks) {
      if (task.status === 'running') continue
      this.tasks.delete(id)
      removed += 1
    }
    if (removed > 0) this.emit({ type: 'cleared', removed })
    return removed
  }

  meta(task) {
    return {
      id: task.id,
      label: task.label,
      scriptName: task.scriptName,
      cwd: task.cwd,
      pid: task.pid,
      encoding: task.encoding,
      status: task.status,
      exitCode: task.exitCode,
      exitKnown: task.exitKnown,
      error: task.error,
      startedAtMs: task.startedAtMs,
      exitedAtMs: task.exitedAtMs,
    }
  }

  snapshot() {
    return {
      type: 'snapshot',
      seq: this.seq,
      startedAtMs: this.startedAtMs,
      encoding: this.encoding,
      limits: {
        maxBytesPerStream: this.maxBytesPerStream,
        maxTasks: this.maxTasks,
      },
      tasks: this.list()
        .sort((a, b) => b.startedAtMs - a.startedAtMs)
        .map((task) => ({
          ...this.meta(task),
          stdout: task.streams.stdout.snapshot(),
          stderr: task.streams.stderr.snapshot(),
        })),
    }
  }
}

export function createRunner({ store, defaultCwd = process.env.USERPROFILE || process.cwd() }) {
  const children = new Map()

  function start({ scriptPath, label, cwd, encoding }) {
    if (typeof scriptPath !== 'string' || !scriptPath.trim()) {
      throw new Error('缺少脚本路径')
    }
    const workingDirectory = cwd && String(cwd).trim() ? path.resolve(String(cwd)) : defaultCwd
    const absoluteScript = path.resolve(workingDirectory, scriptPath)
    let stats
    try {
      stats = statSync(absoluteScript)
    } catch (error) {
      throw new Error(`无法读取脚本 ${absoluteScript}（${error?.code ?? error?.message ?? error}）`)
    }
    if (!stats.isFile()) throw new Error(`不是文件：${absoluteScript}`)

    const task = store.createTask({
      label: label && String(label).trim() ? String(label).trim() : null,
      scriptName: path.basename(absoluteScript),
      cwd: workingDirectory,
      encoding,
    })
    const child = spawn(
      pwshExecutable(),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', absoluteScript],
      {
        cwd: workingDirectory,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: process.env,
      },
    )
    if (child.pid) store.setPid(task.id, child.pid)

    const decoders = {
      stdout: createStreamDecoder(encoding),
      stderr: createStreamDecoder(encoding),
    }
    child.stdout.on('data', (buffer) => {
      const text = decoders.stdout.decode(buffer)
      if (text) store.append(task.id, 'stdout', text)
    })
    child.stderr.on('data', (buffer) => {
      const text = decoders.stderr.decode(buffer)
      if (text) store.append(task.id, 'stderr', text)
    })

    const finishExit = (code) => {
      const stdoutTail = decoders.stdout.end()
      if (stdoutTail) store.append(task.id, 'stdout', stdoutTail)
      const stderrTail = decoders.stderr.end()
      if (stderrTail) store.append(task.id, 'stderr', stderrTail)
      store.setExit(task.id, code)
      children.delete(task.id)
    }

    child.on('exit', (code, signal) => {
      if (signal) store.setError(task.id, `子进程被信号终止（${signal}），退出状态未知`)
      else finishExit(code)
    })
    child.on('error', (error) => {
      store.setError(task.id, `无法启动 pwsh：${error.message}`)
      children.delete(task.id)
    })

    children.set(task.id, child)
    return task
  }

  return {
    start,
    runningCount() {
      return children.size
    },
  }
}
