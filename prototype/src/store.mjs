// Bounded in-memory task output store.
//
// Privacy: nothing here is written to disk. The store keeps at most
// `maxBytesPerStream` decoded bytes per stream per task, dropping the oldest
// chunks and accounting exactly what was dropped so the viewer can say which
// early content is no longer available.

import { randomBytes } from 'node:crypto'
import { keepTailBytes } from './encoding.mjs'

export const DEFAULT_MAX_BYTES_PER_STREAM = 128 * 1024
export const DEFAULT_MAX_TASKS = 20

export class BoundedStream {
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
    const part = { text: stored, bytes }
    this.parts.push(part)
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
      part,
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

export class TaskStore {
  constructor({ maxBytesPerStream = DEFAULT_MAX_BYTES_PER_STREAM, maxTasks = DEFAULT_MAX_TASKS } = {}) {
    this.maxBytesPerStream = maxBytesPerStream
    this.maxTasks = maxTasks
    this.tasks = new Map()
    this.seq = 0
    this.subscribers = new Set()
    this.createdAtMs = Date.now()
    this.encoding = null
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
        // A broken viewer must never break the run or the other viewers.
      }
    }
  }

  createTask({ label, scriptName, scriptPath, args = [], pid = null, encoding = null }) {
    if (this.tasks.size >= this.maxTasks) {
      throw new Error(`任务数已达上限 ${this.maxTasks}，请重启查看器`)
    }
    const task = {
      id: `t_${randomBytes(6).toString('hex')}`,
      label: label || scriptName || '未命名任务',
      scriptName: scriptName || null,
      scriptPath: scriptPath || null,
      args,
      pid,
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
    this.emit({ type: 'task-meta', task: this.meta(task) })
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

  meta(task) {
    return {
      id: task.id,
      label: task.label,
      scriptName: task.scriptName,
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
      createdAtMs: this.createdAtMs,
      encoding: this.encoding,
      tasks: this.list().map((task) => ({
        ...this.meta(task),
        stdout: task.streams.stdout.snapshot(),
        stderr: task.streams.stderr.snapshot(),
      })),
    }
  }
}
