// Minimal Chrome DevTools Protocol driver used only to observe the viewer page
// as a human would (DOM text, screenshot). No page JavaScript is injected; the
// viewer page runs on its own.

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const CANDIDATES = [
  process.env.PSPILOT_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
].filter(Boolean)

export function findBrowser() {
  for (const candidate of CANDIDATES) {
    if (candidate && existsSync(candidate)) return candidate
  }
  return null
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

async function waitFor(check, { timeoutMs = 20000, intervalMs = 100, description = '条件' } = {}) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (await check()) return
    if (Date.now() > deadline) throw new Error(`等待${description}超时（${timeoutMs}ms）`)
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
}

export async function captureViewer({
  url,
  delayMs = 2500,
  afterActionDelayMs = 600,
  preCaptureExpression = null,
  screenshotPath = null,
  width = 1280,
  height = 900,
}) {
  const executable = findBrowser()
  if (!executable) {
    throw new Error('未找到 Edge/Chrome，无法进行浏览器截图（可设置 PSPILOT_BROWSER 环境变量）')
  }
  const port = await freePort()
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'pspilot-browser-'))
  const browser = spawn(
    executable,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--hide-scrollbars',
      `--window-size=${width},${height}`,
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true },
  )

  try {
    await waitFor(
      async () => {
        try {
          const response = await fetch(`http://127.0.0.1:${port}/json/version`)
          return response.ok
        } catch {
          return false
        }
      },
      { description: '浏览器调试端口' },
    )

    const targetResponse = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
      method: 'PUT',
    })
    const target = await targetResponse.json()
    const socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      socket.onopen = resolve
      socket.onerror = () => reject(new Error('无法连接浏览器调试通道'))
    })

    let nextId = 1
    const pending = new Map()
    socket.onmessage = (message) => {
      let data
      try {
        data = JSON.parse(message.data)
      } catch {
        return
      }
      if (data.id && pending.has(data.id)) {
        const { resolve, reject } = pending.get(data.id)
        pending.delete(data.id)
        if (data.error) reject(new Error(`CDP 错误: ${JSON.stringify(data.error)}`))
        else resolve(data.result)
      }
    }
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = nextId
        nextId += 1
        pending.set(id, { resolve, reject })
        socket.send(JSON.stringify({ id, method, params }))
      })

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', { url })
    await new Promise((resolve) => setTimeout(resolve, delayMs))

    if (preCaptureExpression) {
      await send('Runtime.evaluate', {
        expression: preCaptureExpression,
        returnByValue: true,
      })
      await new Promise((resolve) => setTimeout(resolve, afterActionDelayMs))
    }

    const evaluated = await send('Runtime.evaluate', {
      expression: `(() => {
        const text = document.body ? document.body.innerText : '';
        return {
          text,
          cards: document.querySelectorAll('#tasks .card').length,
          injectedElements: document.querySelectorAll('img,iframe,object,embed').length,
          badges: [...document.querySelectorAll('.badge')].map((el) => el.textContent),
          connection: (document.querySelector('#conn') || {}).textContent || '',
          logs: [...document.querySelectorAll('pre.log')].map((pre) => pre.innerText),
          banners: [...document.querySelectorAll('.banner')].map((el) => el.textContent),
        };
      })()`,
      returnByValue: true,
    })

    const screenshot = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    })
    if (screenshotPath) {
      writeFileSync(screenshotPath, Buffer.from(screenshot.data, 'base64'))
    }
    socket.close()
    return {
      ...(evaluated.result?.value ?? {}),
      screenshotPath,
      browser: executable,
    }
  } finally {
    if (process.platform === 'win32') {
      try {
        spawn('taskkill.exe', ['/pid', String(browser.pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        })
      } catch {
        // ignore cleanup failures
      }
    } else {
      browser.kill('SIGKILL')
    }
    try {
      rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    } catch {
      // temp dir cleanup is best-effort
    }
  }
}
