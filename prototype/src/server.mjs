// Local HTTP + SSE viewer server.
//
// Coverage: this serves tasks that were explicitly attached by starting them
// through the runner (active attach mode). It does not attach to PowerShell
// processes started elsewhere in the host terminal; see README capability notes.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HTML_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'viewer.html')
const SLOW_CLIENT_LIMIT_BYTES = 2 * 1024 * 1024
const HEARTBEAT_MS = 15000

function digest(value) {
  return createHash('sha256').update(String(value)).digest()
}

function tokenMatches(expected, received) {
  if (!received) return false
  // Hashing first keeps the comparison constant-time regardless of length.
  return digest(expected).equals(digest(received))
}

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = Buffer.from(JSON.stringify(body), 'utf8')
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders,
  })
  res.end(payload)
}

export function viewerUrl({ host = '127.0.0.1', port, token }) {
  return `http://${host}:${port}/?token=${encodeURIComponent(token)}`
}

export async function createViewerServer({
  store,
  token,
  host = '127.0.0.1',
  port = 0,
  htmlPath = HTML_PATH,
}) {
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error('查看器只允许绑定 127.0.0.1（本地访问）')
  }
  if (!token || String(token).length < 8) {
    throw new Error('查看器访问令牌缺失或过短')
  }
  const htmlSource = readFileSync(htmlPath, 'utf8')
  const expectedHostHeader = (reqHost) => reqHost && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(reqHost)

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://${host}`)

    if (!expectedHostHeader(req.headers.host)) {
      sendJson(res, 403, { error: 'forbidden-host' })
      return
    }

    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'read-only-viewer' }, { Allow: 'GET' })
      return
    }

    if (url.pathname === '/favicon.ico') {
      res.writeHead(204, { 'Cache-Control': 'no-store' })
      res.end()
      return
    }

    const authorized = tokenMatches(token, url.searchParams.get('token'))
    if (!authorized) {
      sendJson(res, 403, {
        error: 'invalid-token',
        hint: '请使用终端里打印的、带 token 的查看器链接打开页面。',
      })
      return
    }

    if (url.pathname === '/') {
      const nonce = digest(`${Date.now()}:${Math.random()}:${token}`).toString('base64url')
      const html = htmlSource.replaceAll('__CSP_NONCE__', nonce)
      const payload = Buffer.from(html, 'utf8')
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': payload.length,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': [
          "default-src 'none'",
          `style-src 'nonce-${nonce}'`,
          `script-src 'nonce-${nonce}'`,
          "connect-src 'self'",
          "img-src 'none'",
          "base-uri 'none'",
          "form-action 'none'",
          "frame-ancestors 'none'",
        ].join('; '),
      })
      res.end(payload)
      return
    }

    if (url.pathname === '/api/tasks') {
      sendJson(res, 200, store.snapshot())
      return
    }

    if (url.pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        'X-Content-Type-Options': 'nosniff',
      })
      res.write('retry: 1000\n\n')

      let closed = false
      const send = (event) => {
        if (closed) return
        if (res.writableLength > SLOW_CLIENT_LIMIT_BYTES) {
          // The viewer is too far behind; drop it and let it reconnect into a
          // bounded snapshot instead of growing memory without limit.
          closed = true
          cleanup()
          res.end()
          return
        }
        try {
          res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
        } catch {
          closed = true
          cleanup()
        }
      }

      let unsubscribe = () => {}
      const heartbeat = setInterval(() => {
        if (closed) return
        try {
          res.write(': ping\n\n')
        } catch {
          closed = true
          cleanup()
        }
      }, HEARTBEAT_MS)

      const cleanup = () => {
        clearInterval(heartbeat)
        unsubscribe()
      }

      // Snapshot first: in Node's single-threaded loop no child chunk can be
      // emitted between snapshot construction and subscribe, so the snapshot
      // plus subsequent live chunk events are gap-free.
      send(store.snapshot())
      unsubscribe = store.subscribe(send)
      req.on('close', () => {
        closed = true
        cleanup()
      })
      return
    }

    sendJson(res, 404, { error: 'not-found' })
  })

  const actualPort = await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve(server.address().port)
    })
  })

  return {
    server,
    port: actualPort,
    host,
    url: viewerUrl({ host, port: actualPort, token }),
    async close() {
      server.closeAllConnections?.()
      await new Promise((resolve) => server.close(resolve))
    },
  }
}
