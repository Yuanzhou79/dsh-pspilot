# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.0] - 2026-12-02

### Added

- Console-style panel: window bar, terminal-style tabs, `PS>` prompts on run cards and PTY commands.
- Run timeline (start → first output → last output → exit) with relative offsets and absolute timestamps on hover.
- Per-stream **Arrivals** view: sequence, offset, timestamp, bytes and content preview for each chunk.
- Copy buttons for task ids and output; expand/collapse for long input and output; per-stream follow controls.
- Keyboard and screen-reader support for the tab strip (`aria-controls`, roving tab index, arrow/Home/End keys) and labelled scroll regions.
- Host: run metadata now includes the working directory, and `pspilot_read` reports directory and duration.
- Host: the task-limit error carries a stable `code: task-limit` so locales can present it.
- `scripts/verify-manifest.mjs` release guard (`npm run verify`).
- English and Chinese package READMEs, architecture, usage, security and contributing documents.

### Changed

- The default tab is **Runs** so the primary attach flow is visible on first open.
- Status pills encode state with a dot, border and text instead of colored small text; label text uses the primary token for contrast.
- Live status uses one pulsing dot instead of two dots.
- The monitoring uptime keeps ticking while the panel is open.
- PTY header shows the actual shell name; an exited session is reported as a session exit, not a failed command.
- Agent tool-result entries use their own type tag.

### Fixed

- Copy failures and failed clear actions now surface feedback instead of silently doing nothing.
- The output encoding and truncation notes now state that per-chunk arrival records start when the page connects.
- Chinese-only error text no longer leaks into the English UI for the task-limit case.

## [0.2.0] - 2026-11-30

### Added

- Persistent PTY terminal through the Host terminal controller (`pspilot_pty_open|exec|read|send|close`) with a live screen and command history.
- Agent activity feed (`pspilot_agent_activity`) recording user inputs, tool calls and tool results.
- PSModulePath repair so Windows PowerShell 5.1 can autoload its own Security module.

## [0.1.0] - 2026-11-30

### Added

- Initial DSH bundle: attach a `.ps1`, stream stdout/stderr over SSE, report the real exit code, bounded per-stream buffers, one-time child encoding detection, and `pspilot_run` / `pspilot_read`.
