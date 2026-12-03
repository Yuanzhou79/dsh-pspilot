import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { detectChildEncoding, keepTailBytes } from '../engine/encoding.js'
import { RunStore, createRunner } from '../engine/runs.js'
import { ActivityStore, formatToolInput } from '../engine/activity.js'
import { PtyStore } from '../engine/pty.js'

test('keepTailBytes keeps a valid bounded tail', () => {
  assert.equal(keepTailBytes('abcdef', 3), 'def')
  const text = 'a😀b中文'
  for (let max = 1; max <= 16; max += 1) {
    const tail = keepTailBytes(text, max)
    assert.ok(Buffer.byteLength(tail, 'utf8') <= max)
    const first = tail.charCodeAt(0)
    assert.ok(!(first >= 0xdc00 && first <= 0xdfff))
    assert.ok(text.endsWith(tail))
  }
})

test('RunStore bounds each stream and accounts dropped output', () => {
  const store = new RunStore({ maxBytesPerStream: 32, maxTasks: 2 })
  const task = store.createTask({ label: 'bounded', scriptName: 'bounded.ps1', encoding: 'utf-8' })
  for (let index = 0; index < 10; index += 1) store.append(task.id, 'stdout', `line-${index}\n`)
  const snapshot = store.snapshot()
  const stream = snapshot.tasks[0].stdout
  assert.equal(stream.truncated, true)
  assert.ok(stream.retainedBytes <= 32)
  assert.ok(stream.droppedBytes > 0)
  assert.ok(stream.droppedChunks > 0)
  assert.ok(stream.text.endsWith('line-9\n'))
  assert.equal(snapshot.tasks[0].stdout.maxBytes, 32)
})

test('ActivityStore: running call shows input before its result arrives', () => {
  const activity = new ActivityStore()
  const events = []
  activity.subscribe((event) => events.push(event))
  activity.toolStart({
    sessionId: 'session-test',
    callId: 'call-1',
    toolName: 'pwsh',
    input: 'Start-Sleep -Seconds 3; "x"',
    at: 1000,
  })
  let snapshot = activity.snapshot()
  assert.equal(snapshot.entries.length, 1)
  assert.equal(snapshot.entries[0].status, 'running')
  assert.equal(snapshot.entries[0].input, 'Start-Sleep -Seconds 3; "x"')
  assert.equal(snapshot.entries[0].output, '')
  assert.equal(events[0].phase, 'start')

  activity.toolEnd({ callId: 'call-1', output: 'x\n', isError: false, exitCode: 0, at: 4000 })
  snapshot = activity.snapshot()
  assert.equal(snapshot.entries.length, 1)
  assert.equal(snapshot.entries[0].status, 'done')
  assert.equal(snapshot.entries[0].output, 'x\n')
  assert.equal(events[events.length - 1].phase, 'end')
})

test('ActivityStore: user input and orphan tool results are recorded', () => {
  const activity = new ActivityStore()
  activity.addUserInput({ sessionId: 'session-test', text: 'hello', at: 1000 })
  activity.toolEnd({ callId: 'missing-call', output: 'orphan output', isError: true, exitCode: 1, at: 2000 })
  const entries = activity.snapshot().entries
  assert.equal(entries.length, 2)
  assert.equal(entries[0].kind, 'user-input')
  assert.equal(entries[1].status, 'error')
  assert.equal(entries[1].output, 'orphan output')
})

test('formatToolInput renders a shell command directly and bounds it', () => {
  assert.equal(
    formatToolInput('pwsh', JSON.stringify({ command: 'Get-ChildItem', description: 'list files' })),
    'Get-ChildItem\n' + JSON.stringify({ description: 'list files' }, null, 2).replace(/^/gm, '  '),
  )
  const huge = formatToolInput('pwsh', JSON.stringify({ command: 'x'.repeat(9000) }))
  assert.ok(huge.length < 9000)
  assert.match(huge, /已省略/)
})

test('PtyStore bounds the live screen and tracks an exec lifecycle', () => {
  const store = new PtyStore({ maxScreenChars: 32, maxExecs: 2 })
  store.appendScreen('x'.repeat(80))
  assert.ok(store.screen.length < 80)
  assert.ok(store.screen.endsWith('x'))
  const exec = store.startExec({ id: 'x_1', command: 'Get-Date', label: 'date', startedAt: 10 })
  assert.equal(exec.status, 'running')
  assert.equal(store.snapshot().execs[0].id, 'x_1')
  store.updateExec('x_1', { status: 'completed', success: true, output: 'now', endedAt: 20 })
  assert.equal(store.snapshot().execs[0].status, 'completed')
  store.startExec({ id: 'x_2', command: 'a', label: '', startedAt: 30 })
  store.startExec({ id: 'x_3', command: 'b', label: '', startedAt: 40 })
  assert.equal(store.snapshot().execs.length, 2)
  assert.equal(store.snapshot().execs[0].id, 'x_3')
})

test('PtyStore resetScreen clears only the live screen', () => {
  const store = new PtyStore()
  store.appendScreen('startup\n')
  store.startExec({ id: 'x_1', command: 'cmd', label: '', startedAt: 1 })
  store.resetScreen()
  assert.equal(store.screen, '')
  assert.equal(store.snapshot().execs.length, 1)
})

test('RunStore meta carries the working directory', () => {
  const store = new RunStore()
  store.createTask({ label: 'cwd', scriptName: 'a.ps1', encoding: 'utf-8', cwd: 'C:\\work' })
  const task = store.snapshot().tasks[0]
  assert.equal(task.cwd, 'C:\\work')
  assert.equal(store.createTask({ label: 'b', scriptName: 'b.ps1', encoding: 'utf-8' }).cwd, null)
})

test('RunStore reports the task limit with a stable code', () => {
  const store = new RunStore({ maxTasks: 1 })
  store.createTask({ label: 'a', scriptName: 'a.ps1', encoding: 'utf-8' })
  assert.throws(
    () => store.createTask({ label: 'b', scriptName: 'b.ps1', encoding: 'utf-8' }),
    (error) => error.code === 'task-limit',
  )
})

test('runner reports the real exit code and decodes host-supported text', async (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'pspilot-plugin-test-'))
  try {
    const script = path.join(directory, 'demo.ps1')
    writeFileSync(
      script,
      'Write-Output "ascii-probe"\nWrite-Output "中文输出正常"\nWrite-Output ""\nWrite-Output "<b>纯文本</b>"\nexit 23\n',
      'utf8',
    )
    const encoding = await detectChildEncoding()
    // A Windows console code page that cannot represent Chinese replaces the
    // characters before the plugin ever sees bytes, so the assertion is only
    // meaningful on a CJK or UTF-8 host. On such a host a missing Chinese line
    // is a real decoding failure and still fails the test.
    const hostCjk = [65001, 936, 54936, 950, 932, 949].includes(encoding.codePage)
    const store = new RunStore()
    store.setEncoding(encoding)
    const runner = createRunner({ store })
    const task = runner.start({
      scriptPath: script,
      encoding: encoding.label,
      label: 'integration',
    })
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('等待任务退出超时')), 20000)
      const unsubscribe = store.subscribe((event) => {
        if (event.type === 'exit' && event.taskId === task.id) {
          clearTimeout(timer)
          unsubscribe()
          resolve()
        }
      })
    })
    const finished = store.get(task.id)
    assert.equal(finished.exitCode, 23)
    assert.equal(finished.exitKnown, true)
    const stdout = finished.streams.stdout.text()
    assert.ok(stdout.includes('ascii-probe'), `unexpected stdout: ${JSON.stringify(stdout)}`)
    assert.ok(stdout.includes('\r\n\r\n'), '空行应保留')
    // The HTML-looking line is kept as plain text; only its Chinese payload
    // depends on the host code page.
    assert.ok(stdout.includes('<b>') && stdout.includes('</b>'), `unexpected stdout: ${JSON.stringify(stdout)}`)
    assert.equal(finished.streams.stderr.text(), '')
    if (hostCjk) {
      assert.ok(stdout.includes('<b>纯文本</b>'), `unexpected stdout: ${JSON.stringify(stdout)}`)
    }
    if (!stdout.includes('中文输出正常')) {
      if (hostCjk) {
        assert.fail(`host code page ${encoding.codePage} can represent Chinese but the output was ${JSON.stringify(stdout)}`)
      } else {
        t.diagnostic(
          `host code page ${encoding.codePage} (${encoding.webName}) cannot represent Chinese; ` +
          'checked the ASCII and exit-code paths only',
        )
      }
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
