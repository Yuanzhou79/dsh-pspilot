import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TaskStore } from '../src/store.mjs'
import { createViewerServer } from '../src/server.mjs'
import { openEventStream, waitUntil } from '../test-support/helpers.mjs'

const ROOT = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)))
const VIEWER_HTML = readFileSync(path.join(ROOT, 'src', 'viewer.html'), 'utf8')
const TOKEN = 'unit-test-token-0123456789abcdef'

async function makeServer({ maxBytesPerStream = 1024 } = {}) {
  const store = new TaskStore({ maxBytesPerStream })
  store.encoding = { label: 'utf-8', webName: 'utf-8', codePage: 65001 }
  const server = await createViewerServer({ store, token: TOKEN })
  return {
    store,
    server,
    apiUrl: (route) => `http://${server.host}:${server.port}${route}?token=${TOKEN}`,
  }
}

test('viewer HTML is safe-by-construction and self-contained', () => {
  assert.match(VIEWER_HTML, /textContent/)
  assert.doesNotMatch(VIEWER_HTML, /innerHTML/)
  assert.doesNotMatch(VIEWER_HTML, /document\.write/)
  assert.doesNotMatch(VIEWER_HTML, /https?:\/\//)
  assert.match(VIEWER_HTML, /__CSP_NONCE__/)
  // Output is rendered as untrusted text nodes, not HTML templates.
  assert.match(VIEWER_HTML, /createTextNode|textContent/)
})

test('server: rejects missing/incorrect token and non-GET requests', async () => {
  const { server } = await makeServer()
  try {
    const noToken = await fetch(`http://${server.host}:${server.port}/`)
    assert.equal(noToken.status, 403)
    const wrongToken = await fetch(`http://${server.host}:${server.port}/?token=wrong-token-000000`)
    assert.equal(wrongToken.status, 403)

    const root = await fetch(`http://${server.host}:${server.port}/?token=${TOKEN}`)
    assert.equal(root.status, 200)
    const html = await root.text()
    assert.match(html, /PSPilot/)
    const csp = root.headers.get('content-security-policy')
    assert.match(csp, /default-src 'none'/)
    assert.match(csp, /script-src 'nonce-[A-Za-z0-9_-]+'/)
    assert.equal(root.headers.get('x-content-type-options'), 'nosniff')
    assert.doesNotMatch(html, /__CSP_NONCE__/)

    const post = await fetch(`http://${server.host}:${server.port}/api/events?token=${TOKEN}`, {
      method: 'POST',
    })
    assert.equal(post.status, 405)
  } finally {
    await server.close()
  }
})

test('server: snapshot API exposes task state and bounded output', async () => {
  const { store, server, apiUrl } = await makeServer({ maxBytesPerStream: 8 })
  try {
    const task = store.createTask({ label: '快照任务', scriptName: 'snapshot.ps1' })
    store.append(task.id, 'stdout', '1234567890')
    const response = await fetch(apiUrl('/api/tasks'))
    assert.equal(response.status, 200)
    const snapshot = await response.json()
    assert.equal(snapshot.tasks.length, 1)
    assert.equal(snapshot.tasks[0].label, '快照任务')
    assert.equal(snapshot.tasks[0].stdout.truncated, true)
    assert.ok(snapshot.tasks[0].stdout.retainedBytes <= 8)
    assert.equal(snapshot.tasks[0].stdout.text, '34567890')
  } finally {
    await server.close()
  }
})

test('server: SSE sends a snapshot, live chunks and the exit event', async () => {
  const { store, server, apiUrl } = await makeServer()
  const stream = await openEventStream(apiUrl('/api/events'))
  try {
    const snapshot = await stream.waitFor((event) => event.type === 'snapshot', 5000, 'snapshot')
    assert.deepEqual(snapshot.tasks, [])

    const task = store.createTask({ label: '实时任务', scriptName: 'live.ps1' })
    assert.ok(await stream.waitFor((event) => event.type === 'task' && event.task.id === task.id))
    store.append(task.id, 'stdout', '第一段\n')
    const chunk = await stream.waitFor((event) => event.type === 'chunk' && event.text === '第一段\n')
    assert.equal(chunk.stream, 'stdout')
    store.setExit(task.id, 0)
    const exit = await stream.waitFor((event) => event.type === 'exit' && event.taskId === task.id)
    assert.equal(exit.exitCode, 0)
    assert.equal(exit.exitKnown, true)
  } finally {
    await stream.close()
    await server.close()
  }
})

test('server: reconnecting viewer receives retained output and final status', async () => {
  const { store, server, apiUrl } = await makeServer()
  let task
  try {
    task = store.createTask({ label: '回看任务', scriptName: 'replay.ps1' })
    store.append(task.id, 'stdout', '保留的输出\n')
    store.append(task.id, 'stderr', '保留的错误\n')
    store.setExit(task.id, 23)

    const stream = await openEventStream(apiUrl('/api/events'))
    try {
      const snapshot = await stream.waitFor((event) => event.type === 'snapshot', 5000)
      const entry = snapshot.tasks.find((item) => item.id === task.id)
      assert.equal(entry.status, 'exited')
      assert.equal(entry.exitCode, 23)
      assert.equal(entry.stdout.text, '保留的输出\n')
      assert.equal(entry.stderr.text, '保留的错误\n')
    } finally {
      await stream.close()
    }
  } finally {
    await server.close()
    assert.ok(task)
    await waitUntil(() => true)
  }
})
