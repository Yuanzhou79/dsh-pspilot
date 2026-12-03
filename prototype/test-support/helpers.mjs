// Minimal SSE client used by tests and the acceptance run (no dependencies).

export async function openEventStream(url, { signal } = {}) {
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })

  const response = await fetch(url, {
    headers: { Accept: 'text/event-stream' },
    signal: controller.signal,
  })
  if (!response.ok) {
    throw new Error(`SSE HTTP ${response.status}`)
  }

  const events = []
  const listeners = new Set()
  let buffer = ''
  let ended = false
  let endedResolve
  const endedPromise = new Promise((resolve) => {
    endedResolve = resolve
  })
  let streamError = null

  const emit = (event) => {
    events.push(event)
    for (const listener of [...listeners]) {
      try {
        listener(event)
      } catch {
        // ignore listener errors
      }
    }
  }

  const parseFrame = (frame) => {
    let name = 'message'
    const dataLines = []
    for (const rawLine of frame.split(/\r?\n/)) {
      if (!rawLine || rawLine.startsWith(':')) continue
      if (rawLine.startsWith('event:')) name = rawLine.slice(6).trim()
      else if (rawLine.startsWith('data:')) dataLines.push(rawLine.slice(5).trim())
    }
    if (dataLines.length === 0) return null
    try {
      return { ...JSON.parse(dataLines.join('\n')), __event: name }
    } catch {
      return null
    }
  }

  const pump = (async () => {
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let index
        while ((index = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, index)
          buffer = buffer.slice(index + 2)
          const event = parseFrame(frame)
          if (event) emit(event)
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) streamError = error
    } finally {
      ended = true
      endedResolve()
    }
  })()

  return {
    events,
    get error() {
      return streamError
    },
    get ended() {
      return ended
    },
    waitFor(predicate, timeoutMs = 20000, description = 'event') {
      const existing = events.find(predicate)
      if (existing) return Promise.resolve(existing)
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          listeners.delete(listener)
          reject(new Error(`等待 ${description} 超时（${timeoutMs}ms）`))
        }, timeoutMs)
        const listener = (event) => {
          if (!predicate(event)) return
          clearTimeout(timer)
          listeners.delete(listener)
          resolve(event)
        }
        listeners.add(listener)
      })
    },
    waitForEnd(timeoutMs = 20000) {
      if (ended) return Promise.resolve()
      return Promise.race([
        endedPromise,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`等待 SSE 结束超时（${timeoutMs}ms）`)), timeoutMs),
        ),
      ])
    },
    async close() {
      controller.abort()
      signal?.removeEventListener('abort', onAbort)
      await Promise.race([pump.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 500))])
    },
  }
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function waitUntil(predicate, { timeoutMs = 20000, intervalMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = predicate()
    if (value) return value
    if (Date.now() > deadline) throw new Error(`waitUntil 超时（${timeoutMs}ms）`)
    await sleep(intervalMs)
  }
}
