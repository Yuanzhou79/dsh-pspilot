// End-to-end acceptance tests against real pwsh child processes.
// Each test maps to one of the five observable acceptance criteria.

import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { detectChildEncoding } from '../src/encoding.mjs'
import { TaskStore } from '../src/store.mjs'
import { createRunner } from '../src/runner.mjs'
import { createViewerServer } from '../src/server.mjs'
import { openEventStream, sleep, waitUntil } from '../test-support/helpers.mjs'

const TOKEN = 'acceptance-token-0123456789abcdef'
const CJK_LABELS = new Set(['gbk', 'gb18030', 'big5', 'shift_jis', 'euc-kr', 'utf-8'])
const encodingInfo = await detectChildEncoding()
// These scenarios assert Chinese markers. A Windows console code page such as
// 437 or 1252 replaces the characters before the child writes them, so the
// suite is skipped there rather than reported as a viewer failure.
const cjkSkip = CJK_LABELS.has(encodingInfo.label)
  ? false
  : `host code page ${encodingInfo.codePage} (${encodingInfo.webName}) cannot represent Chinese; run this suite on a CJK or UTF-8 host`

async function createSession({ maxBytesPerStream = 128 * 1024 } = {}) {
  const store = new TaskStore({ maxBytesPerStream })
  store.encoding = encodingInfo
  const runner = createRunner({ store })
  const server = await createViewerServer({ store, token: TOKEN })
  const sseUrl = `http://${server.host}:${server.port}/api/events?token=${TOKEN}`
  const stream = await openEventStream(sseUrl)
  return {
    store,
    runner,
    server,
    stream,
    start: (scriptPath, options = {}) =>
      runner.start({ scriptPath: path.join('scripts', scriptPath), encoding: encodingInfo.label, ...options }),
    async close() {
      await stream.close()
      await server.close()
    },
  }
}

test('验收1 真实时性：第一段在进程仍运行时到达，第二段在约 2 秒后', { skip: cjkSkip }, async () => {
  const session = await createSession()
  try {
    const startedAt = Date.now()
    let firstChunkStatus = null
    let firstChunkAt = 0
    const unsubscribe = session.store.subscribe((event) => {
      if (event.type === 'chunk' && event.text.includes('第一段') && !firstChunkAt) {
        firstChunkAt = Date.now()
        const task = session.store.get(event.taskId)
        firstChunkStatus = task.status
      }
    })

    const { taskId } = session.start('demo-realtime.ps1', { label: '真实时性演示' })
    const firstChunk = await session.stream.waitFor(
      (event) => event.type === 'chunk' && event.taskId === taskId && event.text.includes('第一段'),
      10000,
      '第一段',
    )
    const exit = await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === taskId,
      15000,
      '退出事件',
    )
    unsubscribe()

    assert.ok(firstChunk, '应收到第一段')
    assert.equal(firstChunkStatus, 'running', '第一段到达时任务必须仍在运行')
    assert.equal(exit.exitKnown, true)
    assert.equal(exit.exitCode, 0)
    const gapMs = exit.at - firstChunk.at
    assert.ok(gapMs >= 1800, `第一段与退出至少相隔约 2 秒，实际 ${gapMs}ms`)
    assert.ok(firstChunkAt - startedAt < 1500, '第一段应在启动后很快到达')
    console.log(`    真实时性观察: 第一段到达状态=${firstChunkStatus} 第一段→退出=${gapMs}ms`)
  } finally {
    await session.close()
  }
})

test('验收2 编码与转义：中文/空行/形似 HTML/引号按原文到达', { skip: cjkSkip }, async () => {
  const session = await createSession()
  try {
    const { taskId } = session.start('demo-encoding.ps1', { label: '编码演示' })
    await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === taskId,
      15000,
      '退出事件',
    )
    const task = session.store.get(taskId)
    assert.equal(task.exitCode, 0)
    const stdout = task.streams.stdout.text()
    assert.ok(stdout.includes('中文：实时输出正常'), '中文必须可读')
    assert.ok(stdout.includes('中文：实时输出正常\r\n\r\n<b>'), '空行必须保留')
    assert.ok(stdout.includes('<b>这不是 HTML，是纯文本</b>'))
    assert.ok(stdout.includes('单引号 \'x\' 双引号 "y" 方括号 [abc] 反斜杠 C:\\temp\\new'))
    assert.ok(stdout.includes('特殊符号 < > & | ; % # @ !'))
    assert.ok(stdout.includes("<script>alert('x')</script>"))
    assert.ok(!stdout.includes('\uFFFD'), '解码不应产生替换字符')
    assert.equal(task.streams.stderr.text(), '')
    console.log(`    编码观察: 解码=${task.encoding} stdoutBytes=${task.streams.stdout.totalBytes}`)
  } finally {
    await session.close()
  }
})

test('验收2b stdout/stderr 分离归属', { skip: cjkSkip }, async () => {
  const session = await createSession()
  try {
    const { taskId } = session.start('demo-stderr.ps1', { label: '流分离演示' })
    await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === taskId,
      15000,
      '退出事件',
    )
    const task = session.store.get(taskId)
    const stdout = task.streams.stdout.text()
    const stderr = task.streams.stderr.text()
    assert.ok(stdout.includes('stdout：第 1 行'))
    assert.ok(stdout.includes('stdout：第 3 行'))
    assert.ok(!stdout.includes('stderr：'), 'stdout 不得混入 stderr 文本')
    assert.ok(stderr.includes('stderr：只应出现在 stderr 面板'))
    assert.ok(stderr.includes('stderr：第 2 行'))
    assert.ok(!stderr.includes('stdout：'), 'stderr 不得混入 stdout 文本')
  } finally {
    await session.close()
  }
})

test('验收3a 退出码：脚本 exit 23，查看器记录 23', { skip: cjkSkip }, async () => {
  const session = await createSession()
  try {
    const { taskId } = session.start('demo-exit.ps1', { label: '退出码演示' })
    const exit = await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === taskId,
      15000,
      '退出事件',
    )
    assert.equal(exit.exitCode, 23)
    assert.equal(exit.exitKnown, true)
    assert.equal(session.store.get(taskId).streams.stdout.text().includes('即将以退出码 23 退出'), true)
    console.log(`    退出码观察: exitCode=${exit.exitCode} exitKnown=${exit.exitKnown}`)
  } finally {
    await session.close()
  }
})

test('验收3b 断开安全：关闭查看器不断开任务，任务自行完成', { skip: cjkSkip }, async () => {
  const session = await createSession()
  const startedAt = Date.now()
  try {
    const { taskId, child } = session.start('demo-detach.ps1', { label: '断开安全演示' })
    await session.stream.waitFor(
      (event) => event.type === 'chunk' && event.taskId === taskId && event.text.includes('任务开始运行'),
      10000,
      '首个 chunk',
    )
    const childKilledEvents = []
    child.once('kill', () => childKilledEvents.push('kill'))

    await session.stream.close()
    await sleep(600)
    assert.equal(session.store.get(taskId).status, 'running', '断开查看后任务必须仍在运行')
    assert.equal(child.exitCode, null, '查看器断开不得导致子进程退出')

    const task = await waitUntil(
      () => {
        const current = session.store.get(taskId)
        return current.status === 'exited' ? current : null
      },
      { timeoutMs: 15000 },
    )
    assert.equal(task.exitCode, 0)
    assert.ok(task.streams.stdout.text().includes('任务自行完成：查看器断开不影响本进程'))
    const lifetimeMs = Date.now() - startedAt
    assert.ok(lifetimeMs >= 2800, `任务应自然运行约 3 秒，实际 ${lifetimeMs}ms`)
    assert.equal(childKilledEvents.length, 0)
    console.log(`    断开观察: 断开 600ms 后仍运行，自然结束退出码=${task.exitCode} 生命周期=${lifetimeMs}ms`)
  } finally {
    await session.close()
  }
})

test('验收4 并发隔离：两个任务输出与退出码互不混淆', { skip: cjkSkip }, async () => {
  const session = await createSession()
  try {
    const a = session.start('demo-concurrent-a.ps1', { label: '并发A' })
    const b = session.start('demo-concurrent-b.ps1', { label: '并发B' })
    await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === a.taskId,
      20000,
      'A 退出',
    )
    await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === b.taskId,
      20000,
      'B 退出',
    )
    const taskA = session.store.get(a.taskId)
    const taskB = session.store.get(b.taskId)
    const textA = taskA.streams.stdout.text()
    const textB = taskB.streams.stdout.text()
    assert.ok(textA.includes('任务A：第 1 步'))
    assert.ok(!textA.includes('任务B：'))
    assert.ok(textB.includes('任务B：第 1 步'))
    assert.ok(!textB.includes('任务A：'))
    assert.equal(taskA.exitCode, 3)
    assert.equal(taskB.exitCode, 0)
    console.log(`    并发观察: A(exit=${taskA.exitCode}) B(exit=${taskB.exitCode}) 输出归属正确`)
  } finally {
    await session.close()
  }
})

test('验收5 长输出：有界缓存生效并给出截断提示数据', { skip: cjkSkip }, async () => {
  const session = await createSession({ maxBytesPerStream: 4096 })
  try {
    const { taskId } = session.start('demo-long.ps1', { label: '长输出演示' })
    await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === taskId,
      30000,
      '退出事件',
    )
    const task = session.store.get(taskId)
    const snapshot = session.store.snapshot().tasks.find((item) => item.id === taskId)
    assert.equal(snapshot.stdout.truncated, true)
    assert.ok(snapshot.stdout.droppedChunks > 0)
    assert.ok(snapshot.stdout.droppedBytes > 0)
    assert.ok(snapshot.stdout.retainedBytes <= 4096)
    assert.ok(snapshot.stdout.text.trimEnd().endsWith('END-OF-LONG-OUTPUT'))
    console.log(
      `    长输出观察: 保留=${snapshot.stdout.retainedBytes}B 丢弃=${snapshot.stdout.droppedChunks}段/${snapshot.stdout.droppedBytes}B`,
    )
  } finally {
    await session.close()
  }
})
