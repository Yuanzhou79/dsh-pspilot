// Agent activity recorder for the PSPilot Harness plugin.
//
// Sources are DSH session events (`session/event`): `user/message` is input the
// Agent receives, `tool/call` is the input the Agent sends to a tool (for the
// native pwsh/bash tools that is the command), and `tool/result` is the output
// the tool returned. Native foreground shell tools buffer their output and
// return it once, so an entry becomes "running" at call time and its output
// appears when the tool result is committed — that limitation is stated in the UI.
//
// Everything is bounded and in-memory only; nothing is written to disk.

import { keepTailBytes } from './encoding.js'

export const DEFAULT_MAX_ACTIVITY_ENTRIES = 200
const MAX_INPUT_CHARS = 8000
const MAX_OUTPUT_CHARS = 16000

function bounded(text, limit) {
  const value = String(text ?? '')
  if (value.length <= limit) return value
  return `…（前 ${value.length - limit} 字符已省略）\n${value.slice(-limit)}`
}

function contentText(content) {
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (!block) continue
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    else if (block.type === 'image') parts.push('[image]')
    else if (block.type === 'file') parts.push('[file]')
  }
  return parts.join('')
}

/** Tool-call arguments are JSON text; show a shell command directly when present. */
export function formatToolInput(name, rawArguments) {
  const raw = typeof rawArguments === 'string' ? rawArguments : JSON.stringify(rawArguments ?? null)
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    return bounded(raw, MAX_INPUT_CHARS)
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const rendered = {}
    for (const [key, value] of Object.entries(parsed)) {
      rendered[key] = typeof value === 'string' && value.length > MAX_INPUT_CHARS
        ? `${value.slice(0, MAX_INPUT_CHARS)}…（已截断）`
        : value
    }
    if (typeof parsed.command === 'string') {
      const rest = { ...rendered }
      delete rest.command
      const extra = Object.keys(rest).length
        ? '\n' + JSON.stringify(rest, null, 2).replace(/^/gm, '  ')
        : ''
      return bounded(parsed.command, MAX_INPUT_CHARS) + extra
    }
    return bounded(JSON.stringify(rendered, null, 2), MAX_INPUT_CHARS)
  }
  return bounded(raw, MAX_INPUT_CHARS)
}

export class ActivityStore {
  constructor({ maxEntries = DEFAULT_MAX_ACTIVITY_ENTRIES } = {}) {
    this.maxEntries = maxEntries
    this.entries = []
    this.byCallId = new Map()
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
        // A broken viewer must not affect the Agent.
      }
    }
  }

  nextSeq() {
    this.seq += 1
    return this.seq
  }

  trim() {
    while (this.entries.length > this.maxEntries) {
      const removed = this.entries.shift()
      if (removed && removed.callId && this.byCallId.get(removed.callId) === removed) {
        this.byCallId.delete(removed.callId)
      }
    }
  }

  push(entry, phase) {
    this.entries.push(entry)
    this.trim()
    this.emit({ type: 'agent-entry', phase, entry })
    return entry
  }

  addUserInput({ sessionId, text, at }) {
    const entry = {
      id: `u_${this.nextSeq()}`,
      kind: 'user-input',
      sessionId,
      toolName: null,
      status: 'done',
      input: bounded(text, MAX_INPUT_CHARS),
      output: '',
      exitCode: null,
      isError: false,
      startedAt: at,
      endedAt: at,
      seq: this.seq,
    }
    return this.push(entry, 'start')
  }

  toolStart({ sessionId, callId, toolName, input, at }) {
    const id = callId ? `c_${callId}` : `c_${this.nextSeq()}`
    const existing = this.byCallId.get(id)
    if (existing && existing.status === 'running') return existing
    const entry = {
      id,
      kind: 'tool-call',
      callId: id,
      sessionId,
      toolName,
      status: 'running',
      input,
      output: '',
      exitCode: null,
      isError: false,
      startedAt: at,
      endedAt: null,
      seq: this.nextSeq(),
    }
    if (callId) this.byCallId.set(id, entry)
    return this.push(entry, 'start')
  }

  toolEnd({ callId, output, isError, exitCode, at }) {
    const id = callId ? `c_${callId}` : null
    let entry = id ? this.byCallId.get(id) : null
    if (!entry) {
      // A missing call (plugin loaded mid-execution) still gets a result entry.
      entry = {
        id: `r_${this.nextSeq()}`,
        kind: 'tool-result',
        callId: id,
        sessionId: null,
        toolName: null,
        status: 'done',
        input: '',
        output: '',
        exitCode: null,
        isError: false,
        startedAt: at,
        endedAt: at,
        seq: this.seq,
      }
      this.push(entry, 'start')
      entry = this.entries[this.entries.length - 1]
    }
    entry.status = isError ? 'error' : 'done'
    entry.isError = Boolean(isError)
    entry.output = bounded(output, MAX_OUTPUT_CHARS)
    entry.exitCode = Number.isInteger(exitCode) ? exitCode : null
    entry.endedAt = at
    this.emit({ type: 'agent-entry', phase: 'end', entry })
    return entry
  }

  clear() {
    this.entries = []
    this.byCallId.clear()
    this.emit({ type: 'agent-cleared' })
  }

  snapshot() {
    return {
      maxEntries: this.maxEntries,
      entries: this.entries.map((entry) => ({
        id: entry.id,
        kind: entry.kind,
        sessionId: entry.sessionId,
        toolName: entry.toolName,
        status: entry.status,
        input: entry.input,
        output: entry.output,
        exitCode: entry.exitCode,
        isError: entry.isError,
        startedAt: entry.startedAt,
        endedAt: entry.endedAt,
        seq: entry.seq,
      })),
    }
  }
}

/** Extract plain text from a SessionEvent tool result. */
export function toolResultText(eventData) {
  return contentText(eventData?.message?.content)
}

/** Extract plain text from a user or assistant session message event. */
export function messageText(message) {
  return contentText(message?.content)
}
