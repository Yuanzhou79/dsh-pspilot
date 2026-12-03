# Architecture

dsh-pspilot is a standard DSH bundle with two halves and no runtime dependencies.

## Package layout

| Path | Role |
| --- | --- |
| `index.js` | Host entry: injects `webServer`, `tools`, `terminalController`, `sandboxPolicy`; registers `/pspilot` routes and the agent tools. |
| `client.js` | Browser entry: one dependency-free module that renders the panel and the sidebar icon through the Harness slots. |
| `engine/runs.js` | Run store (bounded per stream) and the `pwsh` child runner. |
| `engine/encoding.js` | One-time child encoding probe, incremental decoder, UTF-8 tail helpers. |
| `engine/activity.js` | `session/event` recorder: user inputs, tool calls and tool results. |
| `engine/pty.js` | Persistent PTY through `terminalController.openForAgent`, with a bounded screen and exec records. |
| `locale/{en,zh}.json` | Plugin Manager metadata (`meta.title`, `meta.description`, `meta.detail`). |
| `docs/DETAIL.md` | Plugin detail page document: exactly one image line. |
| `docs/preview.svg` | Text-free 640×300 feature illustration. |
| `docs/USAGE.md` | Long-form behavior, traceability fields and limits. |
| `docs/evidence/` | Historical prototype acceptance evidence. |
| `prototype/` | The standalone viewer this engine came from, plus PS 5.1/7 case studies. Not published to npm. |

## Data flow

```
                       ┌─────────────────────────── Host ───────────────────────────┐
browser EventSource ──▶│ GET  /pspilot/events   SSE snapshot + events              │
browser fetch       ──▶│ GET  /pspilot/state    full snapshot                      │
browser form POST   ──▶│ POST /pspilot/runs     attach a script                    │
agent tool          ──▶│ pspilot_run / pspilot_read / pspilot_agent_activity        │
agent tool          ──▶│ pspilot_pty_open|exec|read|send|close                     │
                       └───────┬───────────────┬──────────────────┬─────────────────┘
                               │               │                  │
                        engine/runs.js   engine/activity.js   engine/pty.js
                        pwsh -File …     session/event        terminalController
```

The Host keeps three independent in-memory stores and forwards each event to every connected view. The client merges the initial snapshot with later events.

## HTTP surface

All routes live under `/pspilot` and are registered as a prefix route.

| Method | Route | Body / meaning |
| --- | --- | --- |
| GET | `/pspilot/state` | Full snapshot: tasks, limits, encoding, agent activity, PTY. |
| GET | `/pspilot/events` | SSE stream: `snapshot` first, then events; 15 s heartbeat comments. |
| POST | `/pspilot/runs` | `{ script, label?, cwd? }` → `{ task, encoding }`. Same-origin required. |
| POST | `/pspilot/clear-finished` | Drops finished tasks. Same-origin required. |
| POST | `/pspilot/agent/clear` | Clears the activity feed. Same-origin required. |

Admission: a loopback `Host` header is accepted; any other authority needs the Harness `connection.admit` check. Unauthenticated requests get 401, and the SSE writer closes slow clients above 2 MiB of buffered output instead of growing memory.

## SSE events

| `event:` | Payload |
| --- | --- |
| `snapshot` | The same shape as `/pspilot/state`. |
| `task` | Task metadata after create or PID resolution. |
| `chunk` | `{ taskId, stream: 'stdout'\|'stderr', seq, text, at }`. |
| `exit` | `{ taskId, exitCode, exitKnown, signal, at }`. |
| `status` | `{ taskId, status: 'unknown', error }` for spawn errors and signals. |
| `truncated` | `{ taskId, stream, maxBytes, droppedBytes, droppedChunks }`. |
| `cleared` | `{ removed }`. |
| `encoding` | The resolved output encoding label. |
| `agent-entry` | One user input or tool call/result record (`phase: start\|end`). |
| `agent-cleared` | The activity feed was cleared. |
| `pty-terminal` | Terminal metadata (or `null` after close). |
| `pty-output` | Rendered screen text chunk. |
| `pty-screen-reset` | Clears the screen before a new terminal. |
| `pty-exec` | One command record (start, then updates). |

## Bounded state

| Store | Bound |
| --- | --- |
| Run stream | 128 KiB per stream (oldest dropped, dropped chunks/bytes counted), 20 tasks. |
| Client output | ~60 000 characters and 400 arrival records per stream. |
| Activity | 200 entries; input ≤ 8 000 and output ≤ 16 000 characters. |
| PTY screen | 200 000 characters; 30 command records; command ≤ 4 000 characters; output ≤ 64 000 characters. |
| SSE | 2 MiB write buffer per subscriber before the stream is closed. |

Nothing is persisted. A Host restart loses runs, activity and PTY state.

## Encoding

At plugin start one hidden `pwsh` probe measures the child's redirected output encoding (for example `gbk`/CP936 on a zh-CN host) and caches the label. The runner creates one incremental decoder per stream so multi-byte characters split across chunks still decode. The panel shows the label. If a script changes `[Console]::OutputEncoding` mid-run, later output may decode incorrectly; there is no per-task override yet.

## PTY bootstrap

The terminal is opened through `terminalController.openForAgent` under the resolved sandbox policy, then:

1. a fixed prompt (`PSPILOT> `) so screens are parseable;
2. process-scoped `Set-ExecutionPolicy Bypass` (best effort);
3. UTF-8 output encoding for the child;
4. native Windows PowerShell module paths injected into `PSModulePath`, because PS 5.1 otherwise autoloads PS 7's Security module and `Set-ExecutionPolicy` fails.

Each command is written with a unique completion token that also reports `$?` and `$LASTEXITCODE`; the screen is polled every 120 ms and complete lines are forwarded.

## Client constraints

- One `window.__ModuleLoader__.load` factory whose id equals the package name (`dsh-pspilot`).
- React comes from the host module table; no other import and no build step.
- Styles are a single injected `<style>` using only `--dsw-alias-*` theme tokens, so light and dark themes work without overrides.
- Output is rendered as escaped React text children, never as HTML.
- Visible text goes through the locale service (`ctx.locale.register` + `bind`), with English and Chinese dictionaries kept at identical key sets.

## Extension points

- **Add an agent tool**: register it with `ctx.tools.register` inside `ctx.effect`; keep the schema and `render` user-facing text in the same style as existing tools.
- **Add a stream or event**: extend the store's `snapshot()` and emit a new SSE type; add the listener in `client.js` and the reducer to the client state.
- **Add UI**: register another slot occupant or extend an existing tab; keep the token-only style rule and locale keys in both languages.
