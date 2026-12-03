// Runs explicitly attached PowerShell tasks and streams their output into the
// TaskStore. The task lifecycle is owned by this process: closing a viewer only
// removes an event subscriber; it never signals the child.

import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import path from 'node:path'
import { DEFAULT_PWSH, createStreamDecoder } from './encoding.mjs'

export function createRunner({ store, pwshPath = DEFAULT_PWSH, cwd = process.cwd() }) {
  const children = new Map()
  const completed = new Set()

  function start({ scriptPath, args = [], label = null, encoding = store.encoding?.label ?? 'utf-8' }) {
    const absoluteScript = path.resolve(cwd, scriptPath)
    const stats = statSync(absoluteScript) // throws ENOENT for a bad path; CLI catches it
    if (!stats.isFile()) throw new Error(`不是文件：${absoluteScript}`)

    const task = store.createTask({
      label,
      scriptName: path.basename(absoluteScript),
      scriptPath: absoluteScript,
      args,
      encoding,
    })

    const child = spawn(
      pwshPath,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', absoluteScript, ...args],
      {
        cwd,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: process.env,
      },
    )

    const decoders = {
      stdout: createStreamDecoder(encoding),
      stderr: createStreamDecoder(encoding),
    }

    if (child.pid) store.setPid(task.id, child.pid)

    child.stdout.on('data', (buffer) => {
      const text = decoders.stdout.decode(buffer)
      if (text) store.append(task.id, 'stdout', text)
    })
    child.stderr.on('data', (buffer) => {
      const text = decoders.stderr.decode(buffer)
      if (text) store.append(task.id, 'stderr', text)
    })

    const finishExit = (code) => {
      // Drain any decoder tail before recording the exit so the final partial
      // line is not lost.
      const stdoutTail = decoders.stdout.end()
      if (stdoutTail) store.append(task.id, 'stdout', stdoutTail)
      const stderrTail = decoders.stderr.end()
      if (stderrTail) store.append(task.id, 'stderr', stderrTail)
      store.setExit(task.id, code)
      children.delete(task.id)
      completed.add(task.id)
    }

    child.on('exit', (code, signal) => {
      if (signal) {
        // On Windows the exit code is usually still numeric; a signal means we
        // cannot claim the task's own exit status.
        store.setError(task.id, `子进程被信号终止（${signal}），退出状态未知`)
      } else {
        finishExit(code)
      }
    })
    child.on('error', (error) => {
      store.setError(task.id, `无法启动 pwsh：${error.message}`)
      children.delete(task.id)
      completed.add(task.id)
    })
    child.on('close', () => {
      // Nothing to do: exit/error handlers above own the terminal state.
    })

    children.set(task.id, child)
    return { taskId: task.id, child }
  }

  return {
    start,
    runningCount() {
      return children.size
    },
    async waitForAll() {
      while (children.size > 0) {
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      return [...completed]
    },
    completedTasks() {
      return [...completed]
    },
  }
}
