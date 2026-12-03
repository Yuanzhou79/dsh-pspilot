# Usage, behavior and limits

This document is the long form of what the panel does and where its boundaries are. For installation and the short version, start at [`README.md`](../README.md) or [`README.zh.md`](../README.zh.md).

## Entry points

- **Sidebar icon**: a `>_` icon labeled **PowerShell live runs** (Chinese: **PowerShell 实时运行**). Clicking it opens the panel in the main area.
- **Tabs** (terminal-tab styling, numbered, with counts):
  - **Runs** (default): the attach form, output encoding, run cards and live output.
  - **Agent activity**: user inputs, tool calls and arguments (for example the `pwsh` command text) and the output each tool returned. A running call shows its input and "Running"; output appears when the tool finishes.
  - **PTY terminal**: the persistent PowerShell 5.1 session's live screen, terminal metadata (shell, directory, sandbox, PID, size) and command history.
- **Agent tools**:
  - `pspilot_run`: attach a `.ps1` script and return a task id immediately; output streams into the panel.
  - `pspilot_read`: read one run's status and bounded output, including directory, elapsed time and exit code.
  - `pspilot_agent_activity`: read the Agent activity captured by PSPilot.
  - `pspilot_pty_open` / `pspilot_pty_exec` / `pspilot_pty_read` / `pspilot_pty_send` / `pspilot_pty_close`: open or reuse, run in, read, type into and close the persistent PTY.

## The console-style panel

- **Window bar**: three dots, a `PS` mark, the panel title and the host shell name; on the right, the connection state (Live / Connecting / Disconnected) and the output encoding. Live state is encoded with both a dot and text, never color alone.
- **Info row**: a one-line purpose statement, then three monospace counters: monitoring uptime, events received by this page, and runs.
- **Terminal tabs**: `01 Runs`, `02 Agent activity`, `03 PTY terminal`, with counts; a tab that is producing output shows a pulsing dot.
- **Comment lines**: each tab starts with a `#`-prefixed note about scope and limits, using the visual language of console comments.
- **Run card**: a `PS>` prompt, task name, script name, task id (copyable) and a status pill (Running / Exit code N / Exit status unknown / Disconnected). A facts row shows start time, directory, PID, encoding and elapsed time.
- **Timeline**: start → first output → last output → exit (a "now" node is added while running), each with a relative offset and an absolute timestamp on hover. It answers when output started and stopped.
- **Two views per stream** (stdout / stderr): **Text** is monospace, preserves whitespace and follows new output, with **Jump to latest** after scrolling up. **Arrivals** is a per-chunk table of sequence, offset, time, bytes and a content preview — the raw evidence of streaming. A reconnect snapshot carries the whole text without per-chunk timing, and the panel says so.
- **Stream header**: bytes retained / cap, event sequence range (`#12–#48`, prefixed with `~` when the range starts after a reconnect), chunk count, and a copy-output button.
- **Agent transcript**: a left gutter with `#seq`, time and session short id, a vertical rail, then tool name, kind tag, elapsed time and status. Long input and output are height-limited, expandable and copyable; a filter switches between All / User / Tools.
- **PTY console**: window bar (`Windows PowerShell 5.1` in practice, actual shell reported), fact chips (shell, working directory, sandbox, PID, size, opened time), a live screen with a cursor while running and **Jump to latest**, plus command history rendered as console records: `PS>` + command line + duration / `$LASTEXITCODE` / status, with output below.
- **Empty states**: a `PS>` prompt and cursor suggest the next action instead of a generic placeholder.

## Traceability fields

| Object | Fields | Source |
| --- | --- | --- |
| Run | `t_…` id, script name, directory, PID, encoding, start/end time, elapsed, real exit code | Host run store; directory and elapsed were added in 0.3.0 |
| Output chunk | global event `seq`, arrival time, bytes, text | SSE `chunk` events; recorded only while this page is connected |
| Stream stats | retained bytes / cap, dropped chunks and bytes, client trim marker | Bounded buffer snapshot and `truncated` events |
| Agent entry | sequence, start/end time, elapsed, session id, tool name, tool exit code | `session/event` subscription |
| PTY | terminal id, exec id (`x_…`), duration, `$?`, `$LASTEXITCODE`, stop reason | Host terminal controller and plugin records |

## PTY persistent terminal

- **Channel**: the Host's `terminalController.openForAgent` — the same sanctioned path the shipped terminal panel uses — launched under the current session's `sandboxPolicy`. The plugin never spawns a shell outside that path.
- **Shell**: `preferredShells: ['powershell']`, i.e. Windows PowerShell 5.1. One persistent session per Agent, closed on a best-effort basis when the plugin unloads.
- **Streaming**: the runner reads the terminal screen mark every 120 ms and pushes complete lines to the panel over SSE. Command completion is detected by a unique token line, which also reports `$?` / `$LASTEXITCODE` after resetting `$LASTEXITCODE` to avoid a stale value.
- **Environment fix**: PowerShell 5.1 inherits the Host's PowerShell 7 `PSModulePath`, which makes it autoload Security 7.0.0.0 and fail to load, breaking `Set-ExecutionPolicy`. The plugin injects the native Windows PowerShell module paths and then sets process-scoped Bypass, UTF-8 output and a fixed prompt.
- **Limits**: the panel is read-only; users cannot type into this PTY from the plugin panel. The session does not appear in the shipped terminal sidebar unless that panel is enabled, in which case the user can take it over and the Agent's writes and closes are refused. PTY output is rendered as screen text, not raw ANSI bytes. Commands longer than 64k characters are bounded.

## Agent activity: capabilities and limits

- **Inputs**: `user/message` and `tool/call` are recorded when committed to the session, so user text and command arguments are visible before a command finishes.
- **Outputs**: `tool/result` carries the output. Native foreground tools such as `pwsh` buffer until the command finishes, so output appears at completion, not character by character; a running call shows its input only, with an explicit note.
- **System-reminder filter**: injected messages (`<system-reminder>`, time/environment notes, subagent completion notices) are excluded from the feed; they are Agent input but not terminal activity.
- **Scope and storage**: the subscription is process-wide and includes subagent sessions. At most 200 entries, bounded input/output, memory only.
- **Scrolling**: the panel is its own scroll container; each live log scrolls independently and never forces the page to the bottom.

## Use

1. Click the **PowerShell live runs** icon in the sidebar.
2. On **Runs**, enter a `.ps1` path in the `PS>` field (absolute, or relative to the working directory; the working directory defaults to the user profile directory), optionally a task name.
3. Click **Attach and run**: the card appears as Running, output arrives live, and the timeline fills in as the first output, last output and exit are observed.
4. The real exit code is shown when the process exits (or "Exit status unknown" when it cannot be determined). Switch a stream to **Arrivals** to inspect individual chunks.
5. Closing the panel, switching sessions or disconnecting never terminates a run. Finished runs stay until **Clear finished**.

## Limits

- **Active attach only**: only runs attached here or through `pspilot_run` are observed. Commands the Agent runs directly in the native terminal are not observed; the plugin does not hook terminals, change profiles, or add a tool call per terminal command.
- **Encoding**: a one-time hidden `pwsh` probe detects the child's redirected output encoding, and output is decoded with that label. If a script changes `[Console]::OutputEncoding` mid-run, later output may decode incorrectly (no per-task override yet). On a host whose code page cannot represent the script's characters (for example CP437 or CP1252 on an English Windows install), PowerShell replaces them with `?` **before** the plugin receives any bytes; have the script set `[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)` before writing non-ASCII text, or run on a host whose code page supports the text.
- **Exit code fidelity**: the child process exit code is authoritative; `$LASTEXITCODE` is not used to infer it.
- **Bounded output**: 128 KiB per stream by default, dropping the oldest content and reporting dropped chunks and bytes. The page keeps roughly the last 200 KB and 400 arrival records per stream.
- **Lifecycle**: a viewer disconnect only removes a subscriber and never signals the child; unloading the plugin does not explicitly terminate an attached process (capture stops).
- **Other limits**: child stdin is closed, so interactive commands wait; there is no kill button by design. At most 20 tasks; stdout/stderr are buffered separately, so exact interleaving is not guaranteed; the Arrivals view covers only chunks received while this page is connected.
- **Privacy**: `pspilot_read` puts bounded output tails into model context. The panel shows the script file name and directory, not full command-line arguments.
- **Local routes**: the Host registers routes under `/pspilot`; the Harness web layer authenticates them (unauthenticated requests get 401), and writes additionally check same-origin.

## Verification status

- Host: routes, SSE, encoding detection, `pspilot_run` / `pspilot_read` verified on DSH 0.2.3-alpha.2, Windows 11 build 26200, PowerShell 7.7.0 (live first output, exit codes 0 and 23, encoding, concurrency isolation, long-output truncation, relative paths, error paths).
- Client: the `main` slot key `pspilot` and the `sidebar.panellist` id `pspilot` register in the running page; disabling the plugin removes both and re-enabling restores them.
- Panel 0.3.0: `node --check` passes; plugin tests 10/10 and the prototype suite 33/33 pass; a script confirms only Host theme tokens are used; English and Chinese dictionaries each have the same 116 keys. Pixel-level layout and contrast still need a logged-in visual check; this environment has no browser debugging endpoint.
- Agent activity: a `tool/call` input is visible before the tool completes; a finished `pwsh` call shows command and output; subagent user input is captured; system reminders are filtered.
- PTY: PS 5.1 session opens and is reused; one-line-per-second output streams live; a 1–3 s timeout is recoverable after SIGINT; `cmd /c exit 7` reports failure with exit code 7; `exit` reopens a new terminal; Chinese, blank lines and stderr render correctly; the PSModulePath fix restores execution policy.
- PowerShell 5.1 vs 7 case study: [`prototype/cases/PSPILOT-CASES-2.md`](../prototype/cases/PSPILOT-CASES-2.md).
- Full verification record: [`docs/evidence/plugin-verification.md`](evidence/plugin-verification.md).
