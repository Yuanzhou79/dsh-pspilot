import test from 'node:test'
import assert from 'node:assert/strict'
import { BoundedStream, TaskStore } from '../src/store.mjs'

test('BoundedStream: retains text, reports no truncation below the limit', () => {
  const stream = new BoundedStream(64)
  stream.append('第一段\n')
  stream.append('第二段\n')
  const snapshot = stream.snapshot()
  assert.equal(snapshot.text, '第一段\n第二段\n')
  assert.equal(snapshot.truncated, false)
  assert.equal(snapshot.droppedBytes, 0)
  assert.equal(snapshot.droppedChunks, 0)
  assert.equal(snapshot.retainedBytes, Buffer.byteLength('第一段\n第二段\n', 'utf8'))
})

test('BoundedStream: drops oldest chunks and accounts for dropped bytes', () => {
  const stream = new BoundedStream(20)
  for (let i = 0; i < 10; i += 1) stream.append(`块${i}\n`)
  const snapshot = stream.snapshot()
  assert.equal(snapshot.truncated, true)
  assert.ok(snapshot.droppedChunks > 0)
  assert.ok(snapshot.droppedBytes > 0)
  assert.ok(snapshot.retainedBytes <= 20)
  assert.ok(snapshot.text.endsWith('块9\n'))
})

test('BoundedStream: a single oversized chunk keeps only its bounded tail', () => {
  const stream = new BoundedStream(11)
  stream.append('x'.repeat(100))
  const snapshot = stream.snapshot()
  assert.equal(snapshot.text, 'x'.repeat(11))
  assert.equal(snapshot.droppedBytes, 89)
  assert.equal(snapshot.droppedChunks, 1)
})

test('TaskStore: task lifecycle, event order and snapshot', () => {
  const store = new TaskStore({ maxBytesPerStream: 1024 })
  const events = []
  store.subscribe((event) => events.push(event))
  const task = store.createTask({ label: '演示任务', scriptName: 'demo.ps1' })
  store.setPid(task.id, 4321)
  store.append(task.id, 'stdout', '中文输出\n')
  store.append(task.id, 'stderr', '错误输出\n')
  store.setExit(task.id, 23)

  assert.deepEqual(
    events.map((event) => event.type),
    ['task', 'task-meta', 'chunk', 'chunk', 'exit'],
  )
  const snapshot = store.snapshot()
  assert.equal(snapshot.tasks.length, 1)
  assert.equal(snapshot.tasks[0].id, task.id)
  assert.equal(snapshot.tasks[0].pid, 4321)
  assert.equal(snapshot.tasks[0].status, 'exited')
  assert.equal(snapshot.tasks[0].exitCode, 23)
  assert.equal(snapshot.tasks[0].exitKnown, true)
  assert.equal(snapshot.tasks[0].stdout.text, '中文输出\n')
  assert.equal(snapshot.tasks[0].stderr.text, '错误输出\n')
  assert.equal(snapshot.tasks[0].stdout.truncated, false)

  // Meta events never carry output text.
  const taskEvent = events[0]
  assert.equal('stdout' in taskEvent.task, false)
})

test('TaskStore: exit reported once, unknown status after spawn error', () => {
  const store = new TaskStore()
  const task = store.createTask({ label: 'x', scriptName: 'x.ps1' })
  store.setExit(task.id, 0)
  store.setExit(task.id, 9)
  assert.equal(store.get(task.id).exitCode, 0)

  const other = store.createTask({ label: 'y', scriptName: 'y.ps1' })
  store.setError(other.id, '无法启动 pwsh：spawn ENOENT')
  assert.equal(store.get(other.id).status, 'unknown')
  assert.equal(store.get(other.id).exitKnown, false)
})

test('TaskStore: enforces the task cap', () => {
  const store = new TaskStore({ maxTasks: 1 })
  store.createTask({ label: 'a', scriptName: 'a.ps1' })
  assert.throws(() => store.createTask({ label: 'b', scriptName: 'b.ps1' }), /任务数已达上限/)
})
