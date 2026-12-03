# dsh-pspilot

**A PowerShell console inside [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).** Attach a `.ps1` script, watch stdout and stderr arrive, read the real exit code, see what the Agent is running, and keep one persistent Windows PowerShell 5.1 terminal beside it.

[![npm](https://img.shields.io/npm/v/dsh-pspilot)](https://www.npmjs.com/package/dsh-pspilot)
[![CI](https://github.com/Yuanzhou79/dsh-pspilot/actions/workflows/ci.yml/badge.svg)](https://github.com/Yuanzhou79/dsh-pspilot/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DeepSeek%20Harness-0.2.3--alpha.2-111)](package.json)

[中文](README.zh.md) | English

![PSPilot panel layout: console-style run cards with a timeline beside a persistent PTY screen](docs/preview.svg)

## What it does

The panel is drawn as a PowerShell console: a window bar, terminal-style tabs, a `PS>` prompt on every run, a timeline, and a live PTY screen. Three surfaces:

| Tab | What you get |
| --- | --- |
| **Runs** (default) | Attach a `.ps1`, stream stdout/stderr live, read the real child exit code, and inspect each output chunk's arrival time. |
| **Agent activity** | The inputs the Agent receives and sends (user messages, tool arguments such as the `pwsh` command) and the output each tool returned, with sequence numbers and elapsed time. |
| **PTY terminal** | One persistent Windows PowerShell 5.1 session: live screen, shell/cwd/sandbox/PID facts, and every command with its duration, `$?` and `$LASTEXITCODE`. |

The design goal is traceability: task id, event sequence range, per-chunk arrival offsets, elapsed time, real exit code, dropped bytes and truncation are all visible instead of inferred.

## Install

DeepSeek Harness is in developer preview. This plugin declares `engines.dsh: ^0.2.3-alpha.2` and is refused on versions outside that range.

### From npm

```bash
dsh plugin --profile <profile> add dsh-pspilot
```

Or, in DSH Desktop: **Plugins → Add plugin → `dsh-pspilot`**.

### From GitHub

```bash
dsh plugin --profile <profile> add github:Yuanzhou79/dsh-pspilot
```

The package lives at the repository root, so the `github:` spec installs it directly. Pin a tag for reproducibility: `github:Yuanzhou79/dsh-pspilot#v0.3.0`.

### From the release tarball

```bash
dsh plugin --profile <profile> add https://github.com/Yuanzhou79/dsh-pspilot/releases/download/v0.3.0/dsh-pspilot-0.3.0.tgz
```

The tarball is attached to every GitHub Release, so this path works without an npm publication.

### From a local checkout

```bash
dsh plugin --profile <profile> add link:/absolute/path/to/dsh-pspilot
```

Or point **Plugins → Add plugin** at the checkout directory. A local install links the directory, so source edits reload at the next profile recomposition (toggle the plugin row off and on); the client half also needs a page refresh.

After installing, enable the bundle if it is not enabled, then restart DSH once if the row reports `restart-required`. Open the panel from the `>_` icon in the left sidebar.

## Use

1. Open **PowerShell live runs** from the sidebar.
2. On **Runs**, type a `.ps1` path in the `PS>` field. Absolute, or relative to the working directory; the working directory defaults to the user profile directory.
3. Click **Attach and run**. The card appears as *Running*, output streams in, and the timeline fills as the first output, last output and exit are observed.
4. When the process exits, the card shows the real exit code. Switch a stream to **Arrivals** to inspect individual chunks.
5. Ask the Agent to run a script with `pspilot_run`, or to use `pspilot_pty_exec` for the persistent terminal. Both appear in the same panel.

Closing the panel, switching sessions or losing the page connection never kills a run.

## Agent tools

| Tool | Purpose |
| --- | --- |
| `pspilot_run` | Attach a `.ps1` and return its task id immediately; output streams to the panel. |
| `pspilot_read` | Read one run's status and bounded output, including directory, elapsed time and exit code. |
| `pspilot_agent_activity` | Read the recorded Agent activity (inputs, tool calls, outputs). |
| `pspilot_pty_open` / `pspilot_pty_exec` | Open or reuse the persistent PS 5.1 terminal, then run a command in it. |
| `pspilot_pty_read` / `pspilot_pty_send` | Read the rendered screen or type into the same session. |
| `pspilot_pty_close` | Close the Agent's terminal. A terminal the user took over stays open. |

## Install matrix

| Path | Command | Notes |
| --- | --- | --- |
| npm | `dsh plugin add dsh-pspilot` | Requires the package to be published; recommended once 0.3.x is on npm. |
| GitHub | `dsh plugin add github:Yuanzhou79/dsh-pspilot#v0.3.0` | Pin a tag or commit for a stable install. |
| Release tarball | [v0.3.0 asset](https://github.com/Yuanzhou79/dsh-pspilot/releases/download/v0.3.0/dsh-pspilot-0.3.0.tgz) | Installable now, before the npm package exists. |
| Local link | `dsh plugin add link:<path>` | Development workflow; source changes need a recompose and a page refresh. |
| Desktop UI | **Plugins → Add plugin** | Desktop profiles are managed by the app; prefer this over hand-editing the profile. |

## How it works

The plugin is a standard DSH bundle: a Host half registers `/pspilot` routes and the agent tools, and a dependency-free client half renders the panel through the Harness slot system. It writes nothing to disk; runs, activity and PTY screens are bounded in memory.

```
.browser  ── SSE /pspilot/events ──┐
                                   ├─ engine/runs.js   child pwsh + bounded streams + encoding
Agent tools ── Host /pspilot ──────┼─ engine/activity.js  session/event subscription
                                   └─ engine/pty.js    terminalController.openForAgent
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the file map, SSE event vocabulary and security boundaries. Long-form behavior and limits: [`docs/USAGE.md`](docs/USAGE.md).

## Security and scope

This plugin runs PowerShell scripts. That is its purpose, and the trust boundary matters:

- **Explicit attach only.** A script runs because a user attached it or an Agent called `pspilot_run`. No watcher, no startup hook, no profile changes.
- **Same permissions as the Host.** Child processes inherit the Host environment and run under the session's sandbox policy; the PTY goes through the Host terminal controller, not a private spawn path.
- **Local routes, authenticated.** Routes live under `/pspilot` behind the Harness web layer (unauthenticated requests get 401); writes also require a same-origin request.
- **Memory only.** Output and activity are never written to disk by this plugin.
- **Rendered as text.** Terminal and tool output are rendered as escaped React text children, not HTML.
- **Known limits.** Child stdin is closed, so interactive scripts wait; there is no kill button by design; stdout and stderr are buffered separately, so exact interleaving is not preserved; the Arrivals view only covers chunks received while the page was connected.

Read [`SECURITY.md`](SECURITY.md) before deploying it on a shared machine.

## Compatibility

- Windows 10/11 (the PTY pins Windows PowerShell 5.1; run tasks use `pwsh`, PowerShell 7.7.0 was used for verification).
- DeepSeek Harness `^0.2.3-alpha.2`.
- Node.js `>=20`.
- No runtime dependencies, no build step.
- Non-ASCII output depends on the host console code page: if the code page cannot represent the text (for example CP437 or CP1252), PowerShell replaces the characters before the plugin sees them. See [the encoding note](docs/USAGE.md#limits).

## Development

```bash
npm run check          # syntax-check the Host and client halves
npm test               # engine tests (node:test), 10 cases
npm run test:prototype # the standalone viewer prototype, 23 cases
npm run verify         # manifest, locale, patch and loader-id consistency
npm run pack:check     # npm pack dry run, confirms the published file list
```

`prototype/` keeps the standalone viewer this engine came from, plus the PowerShell 5.1 / 7 case studies and the acceptance evidence under [`docs/evidence/`](docs/evidence/). See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the plugin conventions used here.

## Disclaimer

This is an unofficial community plugin, not affiliated with or endorsed by DeepSeek. "DeepSeek Harness" is used descriptively.

## License

[MIT](LICENSE) © 2026 Yuanzhou79
