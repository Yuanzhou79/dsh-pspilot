#!/usr/bin/env node
// Acceptance run for the observable criteria. Produces evidence artifacts under
// evidence/: timestamped JSONL event log, summary JSON and browser screenshots.
//
// Run: node scripts/run-acceptance.mjs

import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { detectChildEncoding } from '../src/encoding.mjs'
import { TaskStore } from '../src/store.mjs'
import { createRunner } from '../src/runner.mjs'
import { createViewerServer } from '../src/server.mjs'
import { openEventStream, sleep, waitUntil } from '../test-support/helpers.mjs'
import { captureViewer, findBrowser } from './lib/cdp-browser.mjs'

const TOKEN = 'acceptance-token-0123456789abcdef'
const t0 = Date.now()
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const here = path.dirname(fileURLToPath(import.meta.url))
const evidenceDir = path.resolve(here, '..', '..', 'docs', 'evidence')
const shotDir = path.join(evidenceDir, 'screenshots', stamp)
mkdirSync(shotDir, { recursive: true })
const jsonlPath = path.join(evidenceDir, `acceptance-${stamp}.jsonl`)
const summaryPath = path.join(evidenceDir, `acceptance-${stamp}-summary.json`)

const results = []
const browser = findBrowser()

function record(scenario, kind, data = {}) {
  appendFileSync(jsonlPath, `${JSON.stringify({ t: Date.now() - t0, scenario, kind, ...data })}\n`)
}

function check(condition, message) {
  if (!condition) throw new Error(`断言失败: ${message}`)
}

function log(message) {
  process.stdout.write(`${message}\n`)
}

async function withSession(fn, { maxBytesPerStream = 128 * 1024 } = {}) {
  const store = new TaskStore({ maxBytesPerStream })
  store.encoding = encodingInfo
  const runner = createRunner({ store })
  const server = await createViewerServer({ store, token: TOKEN })
  const stream = await openEventStream(
    `http://${server.host}:${server.port}/api/events?token=${TOKEN}`,
  )
  let chunkEvents = 0
  const unsubscribe = store.subscribe((event) => {
    if (event.type === 'chunk') {
      chunkEvents += 1
      if (chunkEvents <= 200) record('store-event', event.type, event)
      return
    }
    record('store-event', event.type, event)
  })
  const session = {
    store,
    runner,
    server,
    stream,
    viewerUrl: server.url,
    start(scriptPath, options = {}) {
      return runner.start({
        scriptPath: path.join('scripts', scriptPath),
        encoding: encodingInfo.label,
        ...options,
      })
    },
    async close() {
      unsubscribe()
      await stream.close()
      await server.close()
    },
    chunkCount() {
      return chunkEvents
    },
  }
  try {
    return await fn(session)
  } finally {
    await session.close()
  }
}

async function shot(session, name, delayMs, options = {}) {
  if (!browser) return null
  const screenshotPath = path.join(shotDir, `${name}.png`)
  const result = await captureViewer({
    url: session.viewerUrl,
    delayMs,
    screenshotPath,
    ...options,
  })
  record('browser', 'capture', {
    name,
    screenshotPath,
    cards: result.cards,
    injectedElements: result.injectedElements,
    connection: result.connection,
    badges: result.badges,
    banners: result.banners,
    textSnippet: (result.text || '').slice(0, 2000),
  })
  return { ...result, screenshotPath }
}

async function runScenario(name, fn) {
  const started = Date.now()
  try {
    const observations = await fn()
    const durationMs = Date.now() - started
    results.push({ name, status: 'pass', observations, durationMs })
    record(name, 'pass', { observations, durationMs })
    log(`✔ ${name}（${durationMs}ms）`)
    return observations
  } catch (error) {
    const durationMs = Date.now() - started
    results.push({ name, status: 'fail', error: error.message, durationMs })
    record(name, 'fail', { error: error.message, stack: error.stack })
    log(`✖ ${name}（${durationMs}ms）: ${error.message}`)
    return null
  }
}

const encodingInfo = await detectChildEncoding()
log(
  `环境: ${os.platform()} ${os.release()} · Node ${process.version} · ` +
    `pwsh ${encodingInfo.psVersion} · 子进程输出编码 ${encodingInfo.webName}（cp${encodingInfo.codePage}）· ` +
    `浏览器 ${browser ?? '未找到（跳过截图场景）'}`,
)
record('environment', 'detected', {
  platform: os.platform(),
  release: os.release(),
  node: process.version,
  encoding: encodingInfo,
  browser,
})

// ---------------------------------------------------------------- 验收 1
await runScenario('验收1-真实时性', async () => {
  return withSession(async (session) => {
    let firstChunkStatus = null
    let firstChunkLocal = 0
    const unsubscribe = session.store.subscribe((event) => {
      if (event.type === 'chunk' && event.text.includes('第一段') && !firstChunkLocal) {
        firstChunkLocal = Date.now()
        firstChunkStatus = session.store.get(event.taskId).status
      }
    })
    const { taskId } = session.start('demo-realtime.ps1', { label: '真实时性演示' })
    const firstChunk = await session.stream.waitFor(
      (event) => event.type === 'chunk' && event.taskId === taskId && event.text.includes('第一段'),
      15000,
      '第一段',
    )
    const exit = await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === taskId,
      20000,
      '退出事件',
    )
    unsubscribe()
    const gapMs = exit.at - firstChunk.at
    check(firstChunkStatus === 'running', '第一段到达时任务应为运行中')
    check(exit.exitKnown && exit.exitCode === 0, '任务应以退出码 0 结束')
    check(gapMs >= 1800, `第一段到退出应约为 2 秒，实际 ${gapMs}ms`)
    log(
      `    观察: 第一段到达时状态=${firstChunkStatus}，第一段→退出=${gapMs}ms，` +
        `第一段到达相对启动=${firstChunkLocal - session.store.get(taskId).startedAtMs}ms`,
    )
    return {
      firstChunkWhileRunning: true,
      firstChunkStatus,
      firstSegmentToExitMs: gapMs,
      exitCode: exit.exitCode,
      verificationMethod:
        '服务器收到第一段 chunk 时立即记录 store 中任务状态，并与 exit 事件时间比较；不是凭最终画面判断。',
    }
  })
})

await runScenario('验收1-实时画面（浏览器）', async () => {
  if (!browser) {
    log('    跳过: 未找到 Edge/Chrome')
    return { skipped: true, reason: '未找到浏览器' }
  }
  const observation = await withSession(async (session) => {
    const { taskId } = session.start('demo-realtime-slow.ps1', { label: '实时画面演示' })
    await session.stream.waitFor(
      (event) => event.type === 'chunk' && event.taskId === taskId && event.text.includes('第一段'),
      10000,
      '第一段',
    )
    const live = await shot(session, 'realtime-running', 2000)
    check(live.text.includes('第一段（此时进程仍在运行）'), '运行中的页面应显示第一段')
    check(live.badges.some((badge) => badge.includes('运行中')), '运行中的页面应显示“运行中”')
    check(live.injectedElements === 0, '页面不应注入任何 img/iframe 元素')
    check(live.connection.includes('已连接'), '页面应显示实时连接状态')

    const exit = await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === taskId,
      25000,
      '退出事件',
    )
    check(exit.exitCode === 0, '任务应以退出码 0 结束')
    const finished = await shot(session, 'realtime-exited', 800)
    check(finished.text.includes('第二段（进程即将退出）'), '结束后页面应显示第二段')
    check(finished.badges.some((badge) => badge.includes('退出码 0')), '结束后应显示退出码 0')
    return {
      liveBadge: live.badges,
      liveConnection: live.connection,
      injectedElements: live.injectedElements,
      screenshots: [live.screenshotPath, finished.screenshotPath],
      exitCode: exit.exitCode,
    }
  })
  return observation
})

// ---------------------------------------------------------------- 验收 2
await runScenario('验收2-编码与转义（浏览器）', async () => {
  const observation = await withSession(async (session) => {
    const { taskId } = session.start('demo-encoding.ps1', { label: '编码与转义演示' })
    await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === taskId,
      20000,
      '退出事件',
    )
    check(session.store.get(taskId).exitCode === 0, '退出码应为 0')
    if (!browser) {
      const text = session.store.get(taskId).streams.stdout.text()
      return {
        skipped: true,
        reason: '未找到浏览器',
        stdoutText: text,
      }
    }
    const page = await shot(session, 'encoding', 800)
    const logs = page.logs.join('\n')
    check(logs.includes('中文：实时输出正常'), '中文应可读')
    check(logs.includes('中文：实时输出正常\n\n<b>') || logs.includes('中文：实时输出正常\r\n\r\n<b>'), '空行应保留')
    check(logs.includes('<b>这不是 HTML，是纯文本</b>'), '形似 HTML 的字符串应按原文显示')
    check(logs.includes("<script>alert('x')</script>"), 'script 字符串应按原文显示')
    check(logs.includes("单引号 'x' 双引号 \"y\" 方括号 [abc] 反斜杠 C:\\temp\\new"), '引号/方括号/反斜杠应按原文显示')
    check(page.injectedElements === 0, '页面不应注入 img/iframe 元素')
    return {
      visibleText: logs,
      injectedElements: page.injectedElements,
      screenshot: page.screenshotPath,
    }
  })
  return observation
})

await runScenario('验收2b-stdout-stderr 分离（浏览器）', async () => {
  return withSession(async (session) => {
    const { taskId } = session.start('demo-stderr.ps1', { label: '流分离演示' })
    await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === taskId,
      20000,
      '退出事件',
    )
    const task = session.store.get(taskId)
    check(task.streams.stdout.text().includes('stdout：第 1 行'), 'stdout 应包含标准输出')
    check(!task.streams.stdout.text().includes('stderr：'), 'stdout 不得混入标准错误')
    check(task.streams.stderr.text().includes('stderr：只应出现在 stderr 面板'), 'stderr 应包含标准错误')
    check(!task.streams.stderr.text().includes('stdout：'), 'stderr 不得混入标准输出')
    if (!browser) return { skipped: true, reason: '未找到浏览器' }
    const page = await shot(session, 'stdout-stderr', 800)
    check(page.logs.length === 2, '页面应有两个独立输出面板')
    return {
      panels: page.logs.length,
      stdout: task.streams.stdout.text(),
      stderr: task.streams.stderr.text(),
      screenshot: page.screenshotPath,
    }
  })
})

// ---------------------------------------------------------------- 验收 3
await runScenario('验收3-退出码 23（浏览器）', async () => {
  return withSession(async (session) => {
    const { taskId } = session.start('demo-exit.ps1', { label: '退出码演示' })
    const exit = await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === taskId,
      20000,
      '退出事件',
    )
    check(exit.exitCode === 23, `退出码应为 23，实际 ${exit.exitCode}`)
    check(exit.exitKnown === true, '退出码应已知')
    if (!browser) return { skipped: true, reason: '未找到浏览器', exitCode: exit.exitCode }
    const page = await shot(session, 'exit23', 800)
    check(page.text.includes('退出码 23'), '页面应显示退出码 23')
    return {
      exitCode: exit.exitCode,
      badge: page.badges,
      screenshot: page.screenshotPath,
    }
  })
})

await runScenario('验收3b-断开安全', async () => {
  return withSession(async (session) => {
    const startedAt = Date.now()
    const { taskId, child } = session.start('demo-detach.ps1', { label: '断开安全演示' })
    await session.stream.waitFor(
      (event) => event.type === 'chunk' && event.taskId === taskId && event.text.includes('任务开始运行'),
      10000,
      '首个输出',
    )
    const pid = child.pid
    await session.stream.close()
    await sleep(600)
    const afterDisconnect = session.store.get(taskId)
    check(afterDisconnect.status === 'running', '断开查看后任务应仍在运行')
    let pidAlive = null
    try {
      process.kill(pid, 0)
      pidAlive = true
    } catch {
      pidAlive = false
    }
    check(pidAlive === true, '断开查看后子进程应仍存活')
    const finished = await waitUntil(
      () => {
        const task = session.store.get(taskId)
        return task.status === 'exited' ? task : null
      },
      { timeoutMs: 20000 },
    )
    const lifetimeMs = Date.now() - startedAt
    check(finished.exitCode === 0, `任务应自行以 0 退出，实际 ${finished.exitCode}`)
    check(
      finished.streams.stdout.text().includes('任务自行完成：查看器断开不影响本进程'),
      '任务应完成最后一段输出',
    )
    check(lifetimeMs >= 2800, `任务应自然运行约 3 秒，实际 ${lifetimeMs}ms`)
    return {
      disconnectedAfterMs: 600,
      stillRunningAfterDisconnect: true,
      pidAliveAfterDisconnect: pidAlive,
      exitCode: finished.exitCode,
      lifetimeMs,
      finalMarkerPresent: true,
      verificationMethod: '关闭 SSE 连接后检查子进程 PID 存活与任务自然结束，而不是凭界面判断。',
    }
  })
})

// ---------------------------------------------------------------- 验收 4
await runScenario('验收3c-断开观看界面（浏览器）', async () => {
  if (!browser) {
    log('    跳过: 未找到 Edge/Chrome')
    return { skipped: true, reason: '未找到浏览器' }
  }
  return withSession(async (session) => {
    const { taskId } = session.start('demo-realtime-slow.ps1', { label: '断开界面演示' })
    await session.stream.waitFor(
      (event) => event.type === 'chunk' && event.taskId === taskId && event.text.includes('第一段'),
      15000,
      '第一段',
    )
    const page = await shot(session, 'viewer-disconnected', 1500, {
      preCaptureExpression: "document.getElementById('disconnect').click()",
      afterActionDelayMs: 600,
    })
    check(page.connection.includes('已手动断开'), `顶栏应显示已断开，实际: ${page.connection}`)
    check(
      page.badges.some((badge) => badge.includes('任务状态未知')),
      `运行中任务应显示连接已断开/状态未知，实际: ${JSON.stringify(page.badges)}`,
    )
    check(page.text.includes('任务不会被终止'), '页面应提示任务不会被终止')
    check(page.text.includes('退出状态未知'), '页面应提示退出状态未知')
    check(page.injectedElements === 0, '页面不应注入 img/iframe 元素')

    const exit = await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === taskId,
      30000,
      '退出事件',
    )
    check(exit.exitCode === 0, '断开观看后任务仍应自行以 0 退出')
    check(
      session.store.get(taskId).streams.stdout.text().includes('第二段（进程即将退出）'),
      '断开后任务仍应输出第二段',
    )
    log(`    观察: 点击断开后顶栏=${page.connection}，徽章=${JSON.stringify(page.badges)}，任务随后自行退出 0`)
    return {
      connectionAfterDisconnect: page.connection,
      badgesAfterDisconnect: page.badges,
      taskExitCode: exit.exitCode,
      secondSegmentPresent: true,
      screenshot: page.screenshotPath,
    }
  })
})

// ---------------------------------------------------------------- 验收 4
await runScenario('验收4-并发隔离', async () => {
  return withSession(async (session) => {
    const a = session.start('demo-concurrent-a.ps1', { label: '并发A' })
    const b = session.start('demo-concurrent-b.ps1', { label: '并发B' })
    const exitA = await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === a.taskId,
      25000,
      'A 退出',
    )
    const exitB = await session.stream.waitFor(
      (event) => event.type === 'exit' && event.taskId === b.taskId,
      25000,
      'B 退出',
    )
    const taskA = session.store.get(a.taskId)
    const taskB = session.store.get(b.taskId)
    check(taskA.streams.stdout.text().includes('任务A：第 1 步'), 'A 应有自己的输出')
    check(!taskA.streams.stdout.text().includes('任务B：'), 'A 不得混入 B 的输出')
    check(taskB.streams.stdout.text().includes('任务B：第 1 步'), 'B 应有自己的输出')
    check(!taskB.streams.stdout.text().includes('任务A：'), 'B 不得混入 A 的输出')
    check(exitA.exitCode === 3, 'A 退出码应为 3')
    check(exitB.exitCode === 0, 'B 退出码应为 0')
    log(`    观察: A(exit=${exitA.exitCode}) 与 B(exit=${exitB.exitCode}) 输出与退出码归属正确`)
    const page = browser ? await shot(session, 'concurrent', 800) : null
    return {
      aExitCode: exitA.exitCode,
      bExitCode: exitB.exitCode,
      cardCount: page ? page.cards : 2,
      screenshot: page ? page.screenshotPath : null,
    }
  })
})

// ---------------------------------------------------------------- 验收 5
await runScenario('验收5-长输出保护（浏览器）', async () => {
  return withSession(
    async (session) => {
      const { taskId } = session.start('demo-long.ps1', { label: '长输出演示' })
      await session.stream.waitFor(
        (event) => event.type === 'exit' && event.taskId === taskId,
        40000,
        '退出事件',
      )
      const snapshot = session.store.snapshot().tasks.find((task) => task.id === taskId)
      check(snapshot.stdout.truncated === true, '长输出应触发有界缓存截断')
      check(snapshot.stdout.droppedBytes > 0, '应记录被丢弃的字节数')
      check(snapshot.stdout.retainedBytes <= 4096, '保留字节数不得超过缓存上限')
      check(
        snapshot.stdout.text.trimEnd().endsWith('END-OF-LONG-OUTPUT'),
        '保留的尾部应包含最后一行',
      )
      log(
        `    观察: 上限 4096B，保留 ${snapshot.stdout.retainedBytes}B，` +
          `丢弃 ${snapshot.stdout.droppedChunks} 段 / ${snapshot.stdout.droppedBytes}B，` +
          `总事件数 ${session.chunkCount()}`,
      )
      if (!browser) {
        return {
          skipped: true,
          reason: '未找到浏览器',
          retainedBytes: snapshot.stdout.retainedBytes,
          droppedBytes: snapshot.stdout.droppedBytes,
          droppedChunks: snapshot.stdout.droppedChunks,
        }
      }
      const page = await shot(session, 'long-output', 800)
      const bannerText = page.banners.join('\n')
      check(bannerText.includes('早期输出已截断'), '页面应显示截断提示')
      check(page.text.includes('END-OF-LONG-OUTPUT'), '页面应显示最后一行')
      return {
        retainedBytes: snapshot.stdout.retainedBytes,
        droppedBytes: snapshot.stdout.droppedBytes,
        droppedChunks: snapshot.stdout.droppedChunks,
        bannerVisible: true,
        bannerText,
        screenshot: page.screenshotPath,
      }
    },
    { maxBytesPerStream: 4096 },
  )
})

// ---------------------------------------------------------------- summary
const passed = results.filter((result) => result.status === 'pass').length
const failed = results.filter((result) => result.status === 'fail').length
const summary = {
  stamp,
  environment: {
    platform: os.platform(),
    release: os.release(),
    node: process.version,
    encoding: encodingInfo,
    browser,
  },
  durationMs: Date.now() - t0,
  passed,
  failed,
  results,
  evidence: { jsonl: jsonlPath, screenshots: shotDir },
}
writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n')
record('summary', 'written', { passed, failed, summaryPath })
log('')
log(`结果: ${passed} 项通过，${failed} 项失败，用时 ${summary.durationMs}ms`)
log(`证据: ${jsonlPath}`)
log(`摘要: ${summaryPath}`)
log(`截图: ${shotDir}`)
process.exitCode = failed > 0 ? 1 : 0
