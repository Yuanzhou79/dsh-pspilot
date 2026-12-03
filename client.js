// PSPilot Harness plugin — Client half.
//
// Registers a first-class main panel plus its sidebar icon. The panel is drawn
// as a PowerShell console: a chrome bar with terminal dots, terminal-style tabs,
// a run card that reads like a console session (prompt, command, timeline,
// stream panes with an arrival log), an Agent transcript with a sequence rail,
// and a PTY view that renders the live screen and its command history.
//
// All output is rendered as React text children (escaped), styled exclusively
// with host theme tokens, and no Harness Client package is imported.

window.__ModuleLoader__.load({
  id: 'dsh-pspilot',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useSyncExternalStore, useMemo } = React

    const NS = 'pspilot'
    const API = 'pspilot/'
    const MAX_CLIENT_CHARS = 60000
    const MAX_CLIENT_CHUNKS = 400

    const EN = {
      navLabel: 'PowerShell live runs',
      pageTitle: 'PowerShell live runs',
      pageSubtitle: 'Attach a PowerShell script, watch stdout and stderr arrive, and read the real exit code.',
      hostLabel: 'Windows PowerShell',
      connected: 'Live',
      connecting: 'Connecting',
      disconnected: 'Disconnected',
      encodingLabel: 'Encoding',
      encodingPending: 'Detecting encoding…',
      encodingFailed: 'Encoding detection failed',
      monitorLabel: 'Monitored',
      eventsLabel: 'Events',
      runsLabel: 'Runs',
      tabRuns: 'Runs',
      tabAgent: 'Agent activity',
      tabPty: 'PTY terminal',
      scopeNote: 'Only tasks attached here or through the pspilot_run tool are observed. Closing this panel never terminates a task.',
      scriptLabel: 'Script path',
      scriptPlaceholder: 'D:\\work\\demo.ps1 (absolute, or relative to the working directory)',
      labelLabel: 'Task name (optional)',
      labelPlaceholder: 'e.g. integration test',
      cwdLabel: 'Working directory (optional)',
      cwdPlaceholder: 'Defaults to the user profile directory',
      startButton: 'Attach and run',
      startingButton: 'Attaching…',
      tasksTitle: 'Runs',
      filterPlaceholder: 'Filter by name, script or id',
      filterEmpty: 'No run matches this filter',
      clearButton: 'Clear finished',
      clearHint: 'Finished runs stay visible for review until cleared.',
      limitReached: 'Task limit reached. Clear finished runs before attaching another.',
      errTaskLimit: 'Task limit reached — clear finished runs first.',
      emptyTitle: 'No PowerShell run attached yet',
      emptyBody: 'Attach a script above, or ask the agent to call pspilot_run. The panel updates live while a run is in progress.',
      running: 'Running',
      exitCode: 'Exit code',
      unknownExit: 'Exit status unknown',
      unknownStatus: 'Status unknown',
      disconnectedTask: 'Disconnected · status unknown',
      pidLabel: 'PID',
      startedLabel: 'Started',
      durationLabel: 'Elapsed',
      cwdShort: 'Directory',
      traceTitle: 'Timeline',
      traceStart: 'start',
      traceFirst: 'first output',
      traceLast: 'last output',
      traceNow: 'now',
      traceExit: 'exit',
      streamText: 'Text',
      streamArrivals: 'Arrivals',
      arrivalsEmpty: 'No arrival recorded on this page yet.',
      partialCoverage: 'Arrival records start after this page connects; output from before a (re)connect exists only as text.',
      colSeq: 'seq',
      colOffset: 'offset',
      colTime: 'time',
      colBytes: 'bytes',
      colContent: 'content',
      chunkUnit: 'chunks',
      copyOutput: 'Copy output',
      copyId: 'Copy task id',
      copied: 'Copied',
      copyFailed: 'Copy blocked',
      expand: 'Show all',
      collapse: 'Collapse',
      jumpLatest: 'Jump to latest',
      truncated: 'Earlier output was truncated: the bounded buffer holds',
      droppedPieces: 'and dropped',
      pieces: 'chunks',
      clientTrimmed: 'This page keeps only the most recent output; earlier text was removed from the page.',
      noOutput: 'No output yet.',
      stdoutLabel: 'stdout',
      stderrLabel: 'stderr',
      agentNote: 'Live view of the inputs the Agent receives and sends (user messages, tool-call arguments such as the shell command) and the output each tool returned. Native foreground tools such as pwsh return their output only when the command finishes, so a running call shows its input but no incremental output; use Runs for character-level live output.',
      agentEmptyTitle: 'No Agent activity captured yet',
      agentEmptyBody: 'User messages, tool calls and their outputs appear here live after they are committed to the Session.',
      agentFilterAll: 'All',
      agentFilterUser: 'User',
      agentFilterTool: 'Tools',
      agentInputLabel: 'Input',
      agentOutputLabel: 'Output',
      agentRunning: 'Running',
      agentDone: 'Done',
      agentFailed: 'Failed',
      agentUserInput: 'User input',
      agentToolCall: 'Tool call',
      agentToolResult: 'Tool result',
      agentAwaitingOutput: 'Output not returned yet (native tools return it when the command finishes).',
      agentSession: 'Session',
      agentClear: 'Clear activity',
      ptyNote: 'Persistent PTY session opened through the Host terminal controller (Windows PowerShell 5.1, under the Session sandbox policy). Commands reuse this session; output streams into the live screen immediately and each command also returns a bounded final result.',
      ptyEmptyTitle: 'No PTY session yet',
      ptyEmptyBody: 'Ask the Agent to call pspilot_pty_exec or pspilot_pty_open; the persistent terminal and its live output appear here.',
      ptyTitle: 'PTY terminal',
      ptyPersistent: 'persistent session',
      ptyShellLabel: 'Shell',
      ptyCwdLabel: 'CWD',
      ptySandboxLabel: 'Sandbox',
      ptyScreenLabel: 'Live screen',
      ptyScreenHint: 'Live screen · follows new output',
      ptyScreenIdleHint: 'Session ended · last screen retained',
      ptyExecsTitle: 'Commands',
      ptyNoExecs: 'No commands yet.',
      ptyRunning: 'Running',
      ptyDone: 'Done',
      ptyFailed: 'Failed',
      ptyTimeout: 'Timed out',
      ptyOutputLabel: 'Output',
      ptyExecRunningNote: 'The command is running; its output streams into the live screen above.',
      ptyUserControl: 'The user has taken over this terminal; the Agent can no longer type into or close it.',
      ptyStateExited: 'Exited',
      ptyNoOutput: '(no output)',
      ptyOpenedLabel: 'Opened',
      ptySizeLabel: 'Size',
      ptySessionExit: 'session exited',
      errorLabel: 'Error',
    }

    const ZH = {
      navLabel: 'PowerShell 实时运行',
      pageTitle: 'PowerShell 实时运行',
      pageSubtitle: '接入 PowerShell 脚本，实时观看 stdout / stderr 到达，并读取真实退出码。',
      hostLabel: 'Windows PowerShell',
      connected: '实时连接',
      connecting: '连接中',
      disconnected: '连接中断',
      encodingLabel: '输出编码',
      encodingPending: '正在探测输出编码…',
      encodingFailed: '输出编码探测失败',
      monitorLabel: '监控时长',
      eventsLabel: '事件',
      runsLabel: '任务',
      tabRuns: '运行任务',
      tabAgent: 'Agent 活动',
      tabPty: 'PTY 终端',
      scopeNote: '只观察在此面板或通过 pspilot_run 工具显式接入的任务。关闭本面板不会终止任务。',
      scriptLabel: '脚本路径',
      scriptPlaceholder: 'D:\\work\\demo.ps1（绝对路径，或相对工作目录）',
      labelLabel: '任务名（可选）',
      labelPlaceholder: '例如：集成测试',
      cwdLabel: '工作目录（可选）',
      cwdPlaceholder: '默认使用用户主目录',
      startButton: '接入并运行',
      startingButton: '接入中…',
      tasksTitle: '运行任务',
      filterPlaceholder: '按任务名、脚本或编号筛选',
      filterEmpty: '没有匹配的任务',
      clearButton: '清除已结束',
      clearHint: '已结束的任务会保留供回看，直到手动清除。',
      limitReached: '任务数已达上限；请先清除已结束任务再接入。',
      errTaskLimit: '任务数已达上限：请先清除已结束的任务。',
      emptyTitle: '还没有接入 PowerShell 任务',
      emptyBody: '在上方接入一个脚本，或让 Agent 调用 pspilot_run 工具。任务运行期间面板会实时更新。',
      running: '运行中',
      exitCode: '退出码',
      unknownExit: '退出状态未知',
      unknownStatus: '状态未知',
      disconnectedTask: '连接断开 · 状态未知',
      pidLabel: 'PID',
      startedLabel: '启动',
      durationLabel: '耗时',
      cwdShort: '目录',
      traceTitle: '时间线',
      traceStart: '启动',
      traceFirst: '首个输出',
      traceLast: '最后输出',
      traceNow: '现在',
      traceExit: '结束',
      streamText: '文本',
      streamArrivals: '到达',
      arrivalsEmpty: '本页面还没有记录到分段到达。',
      partialCoverage: '到达记录从本页面连接后开始；断线重连前的输出只有整段文本。',
      colSeq: '序号',
      colOffset: '偏移',
      colTime: '时刻',
      colBytes: '字节',
      colContent: '内容',
      chunkUnit: '段',
      copyOutput: '复制输出',
      copyId: '复制任务编号',
      copied: '已复制',
      copyFailed: '复制被拦截',
      expand: '展开全文',
      collapse: '收起',
      jumpLatest: '回到底部',
      truncated: '早期输出已截断：有界缓存上限',
      droppedPieces: '已丢弃',
      pieces: '段',
      clientTrimmed: '页面只保留最近输出，更早内容已从页面移除。',
      noOutput: '还没有输出。',
      stdoutLabel: '标准输出',
      stderrLabel: '标准错误',
      agentNote: '这里实时显示 Agent 收到的输入与发出的输入（用户消息、工具调用参数，例如终端命令），以及工具返回的输出。原生 pwsh 等前台工具在命令结束时一次性返回输出，所以运行中的调用只有输入、没有逐字输出；需要逐字实时输出请使用“运行任务”。',
      agentEmptyTitle: '还没有捕获到 Agent 活动',
      agentEmptyBody: '用户消息、工具调用及其输出提交到会话后会实时出现在这里。',
      agentFilterAll: '全部',
      agentFilterUser: '用户',
      agentFilterTool: '工具',
      agentInputLabel: '输入',
      agentOutputLabel: '输出',
      agentRunning: '运行中',
      agentDone: '完成',
      agentFailed: '失败',
      agentUserInput: '用户输入',
      agentToolCall: '工具调用',
      agentToolResult: '工具输出',
      agentAwaitingOutput: '输出尚未返回（原生工具在命令结束后一次性返回）。',
      agentSession: '会话',
      agentClear: '清除活动',
      ptyNote: '通过 Host 终端控制器打开的持久 PTY 会话（Windows PowerShell 5.1，受当前会话沙箱策略约束）。命令在同一会话内复用；输出会实时出现在下方“实时屏幕”，命令结束后还会返回完整的有界结果。',
      ptyEmptyTitle: '还没有 PTY 会话',
      ptyEmptyBody: '让 Agent 调用 pspilot_pty_exec 或 pspilot_pty_open 后，持久终端与实时输出会显示在这里。',
      ptyTitle: 'PTY 终端',
      ptyPersistent: '持久会话',
      ptyShellLabel: 'Shell',
      ptyCwdLabel: '工作目录',
      ptySandboxLabel: '沙箱',
      ptyScreenLabel: '实时屏幕',
      ptyScreenHint: '实时屏幕 · 自动跟随最新输出',
      ptyScreenIdleHint: '会话已结束 · 保留最后屏幕',
      ptyExecsTitle: '命令历史',
      ptyNoExecs: '还没有执行过命令。',
      ptyRunning: '运行中',
      ptyDone: '完成',
      ptyFailed: '失败',
      ptyTimeout: '超时',
      ptyOutputLabel: '输出',
      ptyExecRunningNote: '命令正在运行；输出会实时出现在上方“实时屏幕”。',
      ptyUserControl: '用户已接管该终端，Agent 不能再写入或关闭它。',
      ptyStateExited: '已退出',
      ptyNoOutput: '（无输出）',
      ptyOpenedLabel: '打开于',
      ptySizeLabel: '尺寸',
      ptySessionExit: '会话已退出',
      errorLabel: '错误',
    }

    const CSS = `
      .pspilot-page {
        --psp-mono: ui-monospace, "Cascadia Mono", "Cascadia Code", "SFMono-Regular", Consolas, "Liberation Mono", monospace;
        box-sizing: border-box;
        height: 100%;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: calc(20px + var(--dsh-frame-top-clearance, 0px)) 28px 44px;
        color: var(--dsw-alias-label-primary);
        background: var(--dsw-alias-bg-base);
        font-size: 13px;
        line-height: 1.55;
      }
      .pspilot-inner { max-width: 1180px; margin: 0 auto; min-width: 0; }

      /* ---- console chrome ---- */
      .pspilot-chrome {
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 14px;
        background: var(--dsw-alias-bg-layer-1);
        overflow: hidden;
        box-shadow: 0 18px 40px -34px color-mix(in srgb, var(--dsw-alias-label-primary) 70%, transparent);
      }
      .pspilot-chrome-bar {
        display: flex; align-items: center; gap: 10px;
        padding: 8px 12px;
        border-bottom: 1px solid var(--dsw-alias-border-l1);
        background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 62%, transparent);
      }
      .pspilot-dots { display: flex; gap: 6px; flex: none; }
      .pspilot-dots i { display: block; width: 9px; height: 9px; border-radius: 50%; }
      .pspilot-dots i:nth-child(1) { background: var(--dsw-alias-state-error-primary); }
      .pspilot-dots i:nth-child(2) { background: var(--dsw-alias-state-warn-primary); }
      .pspilot-dots i:nth-child(3) { background: var(--dsw-alias-state-success-primary); }
      .pspilot-brand {
        flex: none;
        font: 700 10px/1 var(--psp-mono); letter-spacing: 0.06em;
        color: var(--dsw-alias-bg-base); background: var(--dsw-alias-brand-primary);
        padding: 4px 6px; border-radius: 5px;
      }
      .pspilot-chrome-title {
        margin: 0; flex: 0 1 auto; min-width: 0;
        font-size: 13px; font-weight: 600;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .pspilot-chrome-host {
        flex: 0 1 auto; min-width: 0;
        font: 400 11px/1 var(--psp-mono);
        color: var(--dsw-alias-label-secondary);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .pspilot-chrome-pills {
        margin-left: auto; display: flex; align-items: center; gap: 6px;
        flex-wrap: wrap; justify-content: flex-end;
      }
      .pspilot-chrome-meta {
        display: flex; align-items: baseline; gap: 8px 18px;
        flex-wrap: wrap; padding: 9px 14px 10px;
      }
      .pspilot-sub {
        margin: 0; flex: 1 1 280px; min-width: 0;
        color: var(--dsw-alias-label-secondary); font-size: 12px;
      }
      .pspilot-stats {
        margin-left: auto; display: flex; gap: 14px; flex-wrap: wrap;
        font-family: var(--psp-mono); font-size: 11px;
        color: var(--dsw-alias-label-secondary);
      }
      .pspilot-stat b { margin-left: 5px; color: var(--dsw-alias-label-primary); font-weight: 600; }

      /* ---- terminal tabs ---- */
      .pspilot-tabs {
        display: flex; gap: 2px; padding: 0 10px;
        border-top: 1px solid var(--dsw-alias-border-l1);
        background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 45%, transparent);
        overflow-x: auto; scrollbar-width: none;
      }
      .pspilot-tabs::-webkit-scrollbar { display: none; }
      .pspilot-tab {
        display: inline-flex; align-items: center; gap: 7px;
        padding: 8px 11px; border: none; border-bottom: 2px solid transparent;
        background: transparent; color: var(--dsw-alias-label-secondary);
        font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap;
      }
      .pspilot-tab:hover { color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 70%, transparent); }
      .pspilot-tab[aria-selected='true'] {
        color: var(--dsw-alias-label-primary); font-weight: 600;
        border-bottom-color: var(--dsw-alias-brand-primary);
        background: var(--dsw-alias-bg-base);
      }
      .pspilot-tab-glyph {
        font: 600 10px/1 var(--psp-mono); color: var(--dsw-alias-label-secondary);
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 4px; padding: 2px 4px;
      }
      .pspilot-tab[aria-selected='true'] .pspilot-tab-glyph {
        color: var(--dsw-alias-brand-primary);
        border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, transparent);
      }
      .pspilot-tab-count {
        font-family: var(--psp-mono); font-size: 11px;
        color: var(--dsw-alias-label-secondary);
        background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
        border-radius: 999px; padding: 0 5px;
      }
      .pspilot-tab-live {
        width: 6px; height: 6px; border-radius: 50%;
        background: var(--dsw-alias-state-success-primary);
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-success-primary) 18%, transparent);
        animation: pspilot-pulse 1.8s ease-in-out infinite;
      }
      .pspilot-body { padding-top: 16px; }

      /* ---- notes, form, buttons ---- */
      .pspilot-note {
        position: relative; margin: 0 0 14px; padding: 8px 12px 8px 30px;
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
        background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 72%, transparent);
        color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6;
      }
      .pspilot-note::before {
        content: '#'; position: absolute; left: 12px; top: 8px;
        font: 600 12px/1.6 var(--psp-mono); color: var(--dsw-alias-brand-primary);
      }
      .pspilot-form {
        display: grid; gap: 10px;
        grid-template-columns: minmax(240px, 1.6fr) minmax(140px, 0.7fr) minmax(160px, 0.9fr) auto;
        align-items: end; padding: 14px;
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px;
        background: var(--dsw-alias-bg-layer-1);
      }
      .pspilot-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
      .pspilot-field > span {
        font-size: 11px; letter-spacing: 0.05em; text-transform: uppercase;
        color: var(--dsw-alias-label-secondary);
      }
      .pspilot-input {
        box-sizing: border-box; width: 100%; min-width: 0;
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px;
        background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
        padding: 7px 9px; font: inherit; font-size: 12.5px;
      }
      .pspilot-input::placeholder { color: color-mix(in srgb, var(--dsw-alias-label-secondary) 72%, transparent); }
      .pspilot-page :focus-visible {
        outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 60%, transparent);
        outline-offset: 2px;
      }
      .pspilot-log:focus-visible, .pspilot-pre:focus-visible, .pspilot-arrivals:focus-visible {
        outline-offset: -2px;
      }
      .pspilot-input:focus-visible {
        outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent);
        outline-offset: 0; border-color: var(--dsw-alias-brand-primary);
      }
      .pspilot-promptfield { position: relative; display: flex; align-items: center; min-width: 0; }
      .pspilot-promptfield .pspilot-input { padding-left: 44px; font-family: var(--psp-mono); }
      .pspilot-promptfield .pspilot-prompt { position: absolute; left: 10px; pointer-events: none; }
      .pspilot-prompt {
        font: 600 12px/1 var(--psp-mono); color: var(--dsw-alias-brand-primary);
        letter-spacing: 0.01em; white-space: nowrap;
      }
      .pspilot-button {
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px;
        background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
        padding: 7px 13px; font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap;
      }
      .pspilot-button:hover { border-color: var(--dsw-alias-border-l2); }
      .pspilot-button.primary {
        background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary);
        color: var(--dsw-alias-bg-base); font-weight: 600;
      }
      .pspilot-button:disabled { opacity: 0.55; cursor: default; }
      .pspilot-error {
        margin-top: 12px; padding: 8px 12px; border-radius: 8px; font-size: 12.5px;
        border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent);
        background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
        color: var(--dsw-alias-state-error-primary);
      }
      .pspilot-toolbar { display: flex; align-items: center; gap: 10px; margin: 20px 0 10px; flex-wrap: wrap; }
      .pspilot-toolbar h2 { margin: 0; font-size: 13px; font-weight: 600; }
      .pspilot-spacer { flex: 1; }
      .pspilot-filter { width: 210px; max-width: 40vw; }

      /* ---- pills and chips ---- */
      .pspilot-pill {
        display: inline-flex; align-items: center; gap: 5px;
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px;
        padding: 2px 9px; font-size: 11.5px; line-height: 16px;
        color: var(--dsw-alias-label-primary); white-space: nowrap;
      }
      .pspilot-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
      .pspilot-pill.live .pspilot-dot {
        animation: pspilot-pulse 1.8s ease-in-out infinite;
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent);
      }
      .pspilot-pill.ok { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 50%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 6%, transparent); }
      .pspilot-pill.ok .pspilot-dot { background: var(--dsw-alias-state-success-primary); }
      .pspilot-pill.warn { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 50%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, transparent); }
      .pspilot-pill.warn .pspilot-dot { background: var(--dsw-alias-state-warn-primary); }
      .pspilot-pill.err { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 50%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, transparent); }
      .pspilot-pill.err .pspilot-dot { background: var(--dsw-alias-state-error-primary); }
      .pspilot-pill.brand { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 50%, transparent); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, transparent); }
      .pspilot-pill.brand .pspilot-dot { background: var(--dsw-alias-brand-primary); }
      .pspilot-chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 10px 12px 0; }
      .pspilot-chip {
        display: inline-flex; align-items: center; gap: 5px; max-width: 100%;
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px;
        padding: 2px 8px; font-family: var(--psp-mono); font-size: 11px; line-height: 16px;
        color: var(--dsw-alias-label-secondary);
        background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 60%, transparent);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .pspilot-chip b {
        display: inline-block; min-width: 0; max-width: 100%;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        font-weight: 600; color: var(--dsw-alias-label-primary);
      }
      .pspilot-id {
        font-family: var(--psp-mono); font-size: 11px; line-height: 16px;
        color: var(--dsw-alias-label-secondary);
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 4px; padding: 0 5px;
      }
      .pspilot-copy {
        display: inline-flex; align-items: center; gap: 4px;
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px;
        background: transparent; color: var(--dsw-alias-label-secondary);
        padding: 2px 6px; font: inherit; font-size: 11px; cursor: pointer;
      }
      .pspilot-copy:hover { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l2); }
      .pspilot-copy[data-state='done'] {
        color: var(--dsw-alias-label-primary);
        border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, transparent);
      }
      .pspilot-copy[data-state='failed'] {
        color: var(--dsw-alias-label-primary);
        border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 55%, transparent);
        background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
      }
      .pspilot-seg {
        display: inline-flex; border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 6px; overflow: hidden; background: var(--dsw-alias-bg-layer-2);
      }
      .pspilot-seg button {
        border: none; background: transparent; color: var(--dsw-alias-label-secondary);
        font: inherit; font-size: 11px; padding: 3px 7px; cursor: pointer;
        letter-spacing: 0; text-transform: none;
      }
      .pspilot-seg button[aria-pressed='true'] {
        background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); font-weight: 600;
      }

      /* ---- run card ---- */
      .pspilot-run {
        margin-bottom: 14px; border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 12px; background: var(--dsw-alias-bg-layer-1); overflow: hidden;
      }
      .pspilot-run[data-status='running'] { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, var(--dsw-alias-border-l1)); }
      .pspilot-run[data-status='failed'] { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, var(--dsw-alias-border-l1)); }
      .pspilot-run-head {
        display: flex; align-items: flex-start; gap: 10px;
        padding: 11px 13px 9px; border-bottom: 1px solid var(--dsw-alias-border-l1);
      }
      .pspilot-run-head .pspilot-prompt { padding-top: 3px; }
      .pspilot-run-title { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
      .pspilot-run-title h3 { margin: 0; font-size: 13.5px; font-weight: 600; word-break: break-word; }
      .pspilot-run-cmd {
        display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
        font-family: var(--psp-mono); font-size: 11px; color: var(--dsw-alias-label-secondary);
      }
      .pspilot-run-side { flex: none; display: flex; align-items: center; gap: 8px; }
      .pspilot-elapsed { font-family: var(--psp-mono); font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .pspilot-facts {
        display: flex; flex-wrap: wrap; gap: 4px 18px;
        padding: 8px 13px; border-bottom: 1px solid var(--dsw-alias-border-l1);
        font-size: 11.5px; color: var(--dsw-alias-label-secondary);
      }
      .pspilot-fact { display: inline-flex; align-items: baseline; gap: 5px; min-width: 0; }
      .pspilot-fact b {
        font: 500 11.5px/1.4 var(--psp-mono); color: var(--dsw-alias-label-primary);
        max-width: 340px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }

      /* ---- timeline rail ---- */
      .pspilot-trace {
        display: flex; align-items: flex-start; flex-wrap: nowrap;
        padding: 10px 13px 9px; border-bottom: 1px solid var(--dsw-alias-border-l1);
        overflow-x: auto; scrollbar-width: none;
      }
      .pspilot-trace::-webkit-scrollbar { display: none; }
      .pspilot-trace-node { flex: 0 0 auto; min-width: 58px; display: flex; flex-direction: column; gap: 1px; }
      .pspilot-trace-dot {
        width: 9px; height: 9px; border-radius: 50%; margin-bottom: 3px;
        border: 2px solid var(--dsw-alias-bg-layer-1);
        background: var(--dsw-alias-label-secondary);
      }
      .pspilot-trace-node[data-kind='start'] .pspilot-trace-dot { background: var(--dsw-alias-brand-primary); }
      .pspilot-trace-node[data-kind='first'] .pspilot-trace-dot { background: var(--dsw-alias-state-success-primary); }
      .pspilot-trace-node[data-kind='exit'] .pspilot-trace-dot { background: var(--dsw-alias-state-success-primary); }
      .pspilot-trace-node[data-kind='exit'][data-failed='true'] .pspilot-trace-dot { background: var(--dsw-alias-state-error-primary); }
      .pspilot-trace-node[data-kind='now'] .pspilot-trace-dot {
        background: var(--dsw-alias-brand-primary);
        animation: pspilot-pulse 1.8s ease-in-out infinite;
      }
      .pspilot-trace-label {
        font-size: 11px; letter-spacing: 0.04em;
        color: var(--dsw-alias-label-secondary); white-space: nowrap;
      }
      .pspilot-trace-time { font: 500 11px/1.2 var(--psp-mono); color: var(--dsw-alias-label-primary); white-space: nowrap; }
      .pspilot-trace-line {
        flex: 1 1 24px; min-width: 18px; height: 1px; margin-top: 4px;
        background: var(--dsw-alias-border-l2); opacity: 0.7;
      }

      /* ---- stream panes ---- */
      .pspilot-stream { border-top: 1px solid var(--dsw-alias-border-l1); }
      .pspilot-run > .pspilot-stream:first-of-type { border-top: none; }
      .pspilot-stream-head {
        display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
        padding: 6px 13px;
        background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, transparent);
        font-size: 11px; letter-spacing: 0.05em; text-transform: uppercase;
        color: var(--dsw-alias-label-secondary);
      }
      .pspilot-stream-name { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; }
      .pspilot-stream-name i { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-success-primary); }
      .pspilot-stream[data-stream='stderr'] .pspilot-stream-name i { background: var(--dsw-alias-state-error-primary); }
      .pspilot-stream[data-stream='stderr'] .pspilot-stream-head {
        box-shadow: inset 3px 0 0 color-mix(in srgb, var(--dsw-alias-state-error-primary) 65%, transparent);
      }
      .pspilot-stream-meta {
        display: inline-flex; gap: 10px; text-transform: none; letter-spacing: 0;
        font-family: var(--psp-mono); font-size: 11px;
      }
      .pspilot-stream-tail { margin-left: auto; display: flex; align-items: center; gap: 6px; }
      .pspilot-log-wrap { position: relative; }
      .pspilot-log {
        margin: 0; padding: 10px 13px 12px; max-height: 260px; overflow: auto;
        font-family: var(--psp-mono); font-size: 12px; line-height: 1.6;
        white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere;
        color: var(--dsw-alias-label-primary);
        background: color-mix(in srgb, var(--dsw-alias-bg-base) 94%, var(--dsw-alias-brand-primary) 6%);
      }
      .pspilot-log::-webkit-scrollbar, .pspilot-arrivals::-webkit-scrollbar, .pspilot-pre::-webkit-scrollbar { width: 10px; height: 10px; }
      .pspilot-log::-webkit-scrollbar-thumb, .pspilot-arrivals::-webkit-scrollbar-thumb, .pspilot-pre::-webkit-scrollbar-thumb {
        background: color-mix(in srgb, var(--dsw-alias-label-secondary) 35%, transparent);
        border-radius: 999px; border: 2px solid transparent; background-clip: padding-box;
      }
      .pspilot-log::-webkit-scrollbar-track, .pspilot-arrivals::-webkit-scrollbar-track, .pspilot-pre::-webkit-scrollbar-track { background: transparent; }
      .pspilot-jump {
        position: absolute; right: 12px; bottom: 10px;
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px;
        background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary);
        padding: 3px 10px; font: inherit; font-size: 10.5px; cursor: pointer;
        box-shadow: 0 4px 14px -8px color-mix(in srgb, var(--dsw-alias-label-primary) 70%, transparent);
      }
      .pspilot-arrivals {
        max-height: 260px; overflow: auto;
        background: color-mix(in srgb, var(--dsw-alias-bg-base) 94%, var(--dsw-alias-brand-primary) 6%);
        font-family: var(--psp-mono); font-size: 11.5px;
      }
      .pspilot-arrivals-head {
        position: sticky; top: 0; z-index: 1;
        display: grid; grid-template-columns: 52px 58px 92px 56px minmax(0, 1fr);
        gap: 8px; padding: 5px 13px;
        background: var(--dsw-alias-bg-layer-2);
        border-bottom: 1px solid var(--dsw-alias-border-l1);
        font-size: 10.5px; letter-spacing: 0.06em; text-transform: uppercase;
        color: var(--dsw-alias-label-secondary);
      }
      .pspilot-arrivals-list { margin: 0; padding: 4px 0; list-style: none; }
      .pspilot-arrival {
        display: grid; grid-template-columns: 52px 58px 92px 56px minmax(0, 1fr);
        gap: 8px; align-items: baseline; padding: 3px 13px;
      }
      .pspilot-arrival:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, transparent); }
      .pspilot-arrival-seq { color: var(--dsw-alias-label-primary); font-weight: 600; }
      .pspilot-arrival-meta { color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .pspilot-arrival-preview {
        min-width: 0; color: var(--dsw-alias-label-secondary);
        white-space: pre-wrap; overflow: hidden;
        display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
      }
      .pspilot-footnote {
        padding: 5px 13px 8px; font-size: 10.5px; line-height: 1.5;
        color: var(--dsw-alias-label-secondary);
        border-top: 1px dashed color-mix(in srgb, var(--dsw-alias-border-l2) 70%, transparent);
        background: color-mix(in srgb, var(--dsw-alias-bg-base) 94%, var(--dsw-alias-brand-primary) 6%);
      }

      /* ---- banners ---- */
      .pspilot-banner {
        margin: 8px 13px; padding: 6px 10px; border-radius: 7px;
        font-size: 11.5px; line-height: 1.5;
        color: var(--dsw-alias-label-primary);
        border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 40%, transparent);
        border-left: 3px solid var(--dsw-alias-state-warn-primary);
        background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent);
      }
      .pspilot-banner.danger {
        color: var(--dsw-alias-label-primary);
        border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 42%, transparent);
        border-left: 3px solid var(--dsw-alias-state-error-primary);
        background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, transparent);
      }

      /* ---- empty states ---- */
      .pspilot-empty {
        border: 1px dashed var(--dsw-alias-border-l1); border-radius: 12px;
        padding: 26px 18px; text-align: center; color: var(--dsw-alias-label-secondary);
        background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 70%, transparent);
      }
      .pspilot-empty-prompt {
        display: flex; align-items: center; justify-content: center; gap: 6px;
        margin-bottom: 10px; font-family: var(--psp-mono);
      }
      .pspilot-empty strong { display: block; margin-bottom: 4px; color: var(--dsw-alias-label-primary); font-size: 13px; }
      .pspilot-empty-body { font-size: 12px; max-width: 560px; margin: 0 auto; }
      .pspilot-cursor {
        display: inline-block; width: 0.5em; height: 1.05em; margin-left: 2px; vertical-align: -0.18em;
        background: var(--dsw-alias-brand-primary);
        animation: pspilot-blink 1.1s step-end infinite;
      }

      /* ---- agent transcript ---- */
      .pspilot-entry {
        display: flex; gap: 10px; margin-bottom: 8px; overflow: hidden;
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
        background: var(--dsw-alias-bg-layer-1);
      }
      .pspilot-entry-gutter {
        position: relative; flex: none; width: 92px;
        padding: 9px 8px 9px 14px;
        border-right: 1px solid var(--dsw-alias-border-l1);
        font-family: var(--psp-mono); font-size: 11px; line-height: 1.5;
        color: var(--dsw-alias-label-secondary);
        display: flex; flex-direction: column; gap: 1px;
      }
      .pspilot-entry-gutter::before {
        content: ''; position: absolute; left: 5px; top: 8px; bottom: 8px; width: 2px;
        border-radius: 2px;
        background: color-mix(in srgb, var(--dsw-alias-label-secondary) 28%, transparent);
      }
      .pspilot-entry[data-kind='tool-call'] .pspilot-entry-gutter::before { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent); }
      .pspilot-entry[data-kind='user-input'] .pspilot-entry-gutter::before { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, transparent); }
      .pspilot-entry-seq { color: var(--dsw-alias-label-primary); font-weight: 600; }
      .pspilot-entry-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; padding: 9px 12px 9px 0; }
      .pspilot-entry-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .pspilot-entry-title {
        margin: 0; min-width: 0; font-family: var(--psp-mono); font-size: 12.5px; font-weight: 600;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .pspilot-entry-tag {
        font-size: 10.5px; letter-spacing: 0.05em; text-transform: uppercase;
        color: var(--dsw-alias-label-secondary);
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; padding: 0 6px;
      }
      .pspilot-entry-side { margin-left: auto; display: flex; align-items: center; gap: 6px; }
      .pspilot-entry-text {
        margin: 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-primary);
        white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere;
        max-height: 220px; overflow: auto;
      }
      .pspilot-block { border-top: 1px dashed color-mix(in srgb, var(--dsw-alias-border-l2) 70%, transparent); padding-top: 6px; }
      .pspilot-block-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
      .pspilot-block-label {
        font-size: 10.5px; letter-spacing: 0.05em; text-transform: uppercase;
        color: var(--dsw-alias-label-secondary);
      }
      .pspilot-pre {
        margin: 0; padding: 8px 10px; overflow: auto;
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px;
        background: color-mix(in srgb, var(--dsw-alias-bg-base) 94%, var(--dsw-alias-brand-primary) 6%);
        font-family: var(--psp-mono); font-size: 11.5px; line-height: 1.55;
        white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere;
        color: var(--dsw-alias-label-primary);
      }
      .pspilot-more {
        margin-top: 4px; padding: 0; border: none; background: transparent;
        color: var(--dsw-alias-brand-primary); font: inherit; font-size: 11px; cursor: pointer;
      }

      /* ---- PTY console window ---- */
      .pspilot-pty {
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px;
        background: var(--dsw-alias-bg-layer-1); overflow: hidden; margin-bottom: 18px;
        box-shadow: 0 18px 40px -34px color-mix(in srgb, var(--dsw-alias-label-primary) 70%, transparent);
      }
      .pspilot-pty-head {
        display: flex; align-items: center; gap: 10px; padding: 8px 12px;
        border-bottom: 1px solid var(--dsw-alias-border-l1);
        background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 62%, transparent);
      }
      .pspilot-pty-title { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0; }
      .pspilot-pty-title strong { font-size: 12.5px; font-weight: 600; }
      .pspilot-pty-title span {
        font: 400 10.5px/1.3 var(--psp-mono); color: var(--dsw-alias-label-secondary);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .pspilot-screen-block { padding: 8px 12px 12px; }
      .pspilot-screen-head {
        display: flex; align-items: center; justify-content: space-between;
        gap: 10px; flex-wrap: wrap; padding: 2px 2px 6px;
      }
      .pspilot-live {
        display: inline-flex; align-items: center; gap: 6px;
        font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase;
        color: var(--dsw-alias-label-secondary);
      }
      .pspilot-live i {
        width: 7px; height: 7px; border-radius: 50%;
        background: var(--dsw-alias-state-success-primary);
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-success-primary) 18%, transparent);
        animation: pspilot-pulse 1.8s ease-in-out infinite;
      }
      .pspilot-live[data-live='false'] i { background: var(--dsw-alias-label-secondary); box-shadow: none; animation: none; }
      .pspilot-hint { font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .pspilot-screen-wrap { position: relative; }
      .pspilot-log.pspilot-screen {
        max-height: 400px; padding: 12px 14px;
        border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
        font-size: 12.5px; line-height: 1.62; tab-size: 4;
      }
      .pspilot-exec {
        margin-bottom: 10px; overflow: hidden;
        border: 1px solid var(--dsw-alias-border-l1); border-left-width: 3px;
        border-radius: 10px; background: var(--dsw-alias-bg-layer-1);
      }
      .pspilot-exec[data-state='running'] { border-left-color: var(--dsw-alias-brand-primary); }
      .pspilot-exec[data-state='done'] { border-left-color: var(--dsw-alias-state-success-primary); }
      .pspilot-exec[data-state='failed'] { border-left-color: var(--dsw-alias-state-error-primary); }
      .pspilot-exec[data-state='timeout'] { border-left-color: var(--dsw-alias-state-warn-primary); }
      .pspilot-exec[data-state='exited'] { border-left-color: var(--dsw-alias-state-warn-primary); }
      .pspilot-exec-line { display: flex; align-items: flex-start; gap: 8px; flex-wrap: wrap; padding: 9px 12px; }
      .pspilot-exec-line .pspilot-prompt { padding-top: 2px; }
      .pspilot-exec-cmd {
        flex: 1 1 240px; min-width: 0;
        font-family: var(--psp-mono); font-size: 12px; line-height: 1.6;
        white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere;
        color: var(--dsw-alias-label-primary);
      }
      .pspilot-exec-meta { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-left: auto; }
      .pspilot-exec-body { padding: 0 12px 12px; }

      @keyframes pspilot-pulse {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.5; transform: scale(0.82); }
      }
      @keyframes pspilot-blink {
        0%, 100% { opacity: 1; }
        50% { opacity: 0; }
      }
      @media (prefers-reduced-motion: reduce) {
        .pspilot-tab-live, .pspilot-trace-dot, .pspilot-live i, .pspilot-cursor { animation: none; }
      }
      @media (max-width: 860px) {
        .pspilot-page { padding: calc(14px + var(--dsh-frame-top-clearance, 0px)) 14px 32px; }
        .pspilot-form { grid-template-columns: 1fr; }
        .pspilot-filter { width: 100%; max-width: none; }
        .pspilot-entry-gutter { width: 74px; }
      }
    `

    // ---- formatting ---------------------------------------------------------

    function pad(value, size = 2) {
      return String(value).padStart(size, '0')
    }

    function formatClock(ms) {
      if (!ms) return '—'
      const date = new Date(ms)
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
    }

    function formatStamp(ms) {
      if (!ms) return '—'
      const date = new Date(ms)
      const now = new Date()
      const sameDay = date.getFullYear() === now.getFullYear() &&
        date.getMonth() === now.getMonth() &&
        date.getDate() === now.getDate()
      const clock = formatClock(ms)
      return sameDay ? clock : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${clock}`
    }

    function formatOffset(ms) {
      const value = Math.max(0, Number(ms) || 0)
      if (value < 60000) return `${(value / 1000).toFixed(2)}s`
      const totalSeconds = value / 1000
      const minutes = Math.floor(totalSeconds / 60)
      return `${minutes}m ${(totalSeconds - minutes * 60).toFixed(1)}s`
    }

    function formatDuration(ms) {
      const value = Number(ms)
      if (!Number.isFinite(value) || value < 0) return '—'
      if (value < 1000) return `${Math.round(value)} ms`
      if (value < 60000) return `${(value / 1000).toFixed(2)} s`
      return `${(value / 60000).toFixed(1)} min`
    }

    function formatUptime(ms) {
      const value = Math.max(0, Number(ms) || 0)
      const total = Math.floor(value / 1000)
      const hours = Math.floor(total / 3600)
      const minutes = Math.floor((total % 3600) / 60)
      const seconds = total % 60
      return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
    }

    function formatBytes(bytes) {
      const value = Number(bytes) || 0
      if (value < 1024) return `${value} B`
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`
      return `${(value / 1024 / 1024).toFixed(1)} MiB`
    }

    function byteLengthUtf8(value) {
      const text = String(value ?? '')
      let bytes = 0
      for (let index = 0; index < text.length; index += 1) {
        const code = text.charCodeAt(index)
        if (code < 0x80) bytes += 1
        else if (code < 0x800) bytes += 2
        else if (code >= 0xd800 && code <= 0xdbff) {
          bytes += 4
          index += 1
        } else bytes += 3
      }
      return bytes
    }

    function shellBaseName(shellPath) {
      const value = String(shellPath || '')
      return value.split(/[\\/]/u).pop() || value
    }

    // ---- state --------------------------------------------------------------

    function emptyStream() {
      return {
        text: '',
        chunks: [],
        bytes: 0,
        info: null,
        trimmed: false,
        firstAt: null,
        lastAt: null,
        firstSeq: null,
        lastSeq: null,
        chunksLost: false,
      }
    }

    function normalizeStream(raw) {
      const text = String(raw?.text ?? '')
      return {
        text,
        chunks: [],
        bytes: Number.isFinite(raw?.retainedBytes) ? raw.retainedBytes : byteLengthUtf8(text),
        info: raw || null,
        trimmed: false,
        firstAt: null,
        lastAt: null,
        firstSeq: null,
        lastSeq: null,
        chunksLost: text.length > 0,
      }
    }

    function normalizeSnapshot(snapshot) {
      const tasks = (snapshot?.tasks || []).map((task) => ({
        ...task,
        stdout: normalizeStream(task.stdout),
        stderr: normalizeStream(task.stderr),
      }))
      return {
        tasks,
        encoding: snapshot?.encoding || null,
        limits: snapshot?.limits || null,
        seq: snapshot?.seq || 0,
        startedAtMs: snapshot?.startedAtMs || null,
        agentEntries: (snapshot?.agent?.entries || [])
          .slice()
          .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0) || (b.seq || 0) - (a.seq || 0)),
        pty: {
          terminal: snapshot?.pty?.terminal || null,
          screen: snapshot?.pty?.screen || '',
          maxScreenChars: snapshot?.pty?.maxScreenChars || 200000,
          execs: (snapshot?.pty?.execs || []).slice(),
        },
      }
    }

    function upsertTask(prev, taskMeta) {
      const list = (prev?.tasks || []).slice()
      const index = list.findIndex((task) => task.id === taskMeta.id)
      if (index === -1) {
        list.push({ ...taskMeta, stdout: emptyStream(), stderr: emptyStream() })
        list.sort((a, b) => b.startedAtMs - a.startedAtMs)
        return { ...prev, tasks: list }
      }
      const current = list[index]
      list[index] = { ...current, ...taskMeta, stdout: current.stdout, stderr: current.stderr }
      return { ...prev, tasks: list }
    }

    function appendChunk(prev, event) {
      if (!prev) return prev
      const list = prev.tasks.slice()
      const index = list.findIndex((task) => task.id === event.taskId)
      if (index === -1) return prev
      const task = list[index]
      const key = event.stream === 'stderr' ? 'stderr' : 'stdout'
      const stream = task[key] || emptyStream()
      const text = String(event.text ?? '')
      let nextText = stream.text + text
      let trimmed = stream.trimmed
      if (nextText.length > MAX_CLIENT_CHARS) {
        nextText = nextText.slice(-MAX_CLIENT_CHARS)
        trimmed = true
      }
      const at = Number.isFinite(event.at) ? event.at : Date.now()
      const seq = Number.isFinite(event.seq) ? event.seq : null
      let chunks = stream.chunks.concat({ seq, at, text, bytes: byteLengthUtf8(text) })
      if (chunks.length > MAX_CLIENT_CHUNKS) chunks = chunks.slice(-MAX_CLIENT_CHUNKS)
      list[index] = {
        ...task,
        [key]: {
          ...stream,
          text: nextText,
          chunks,
          bytes: stream.bytes + byteLengthUtf8(text),
          trimmed,
          firstAt: stream.firstAt == null ? at : stream.firstAt,
          lastAt: at,
          firstSeq: stream.firstSeq == null && seq != null ? seq : stream.firstSeq,
          lastSeq: seq != null ? seq : stream.lastSeq,
        },
      }
      return { ...prev, tasks: list }
    }

    function updateTask(prev, taskId, patch) {
      if (!prev) return prev
      const list = prev.tasks.slice()
      const index = list.findIndex((task) => task.id === taskId)
      if (index === -1) return prev
      list[index] = { ...list[index], ...patch }
      return { ...prev, tasks: list }
    }

    function updateStreamInfo(prev, event) {
      if (!prev) return prev
      const key = event.stream === 'stderr' ? 'stderr' : 'stdout'
      const task = prev.tasks.find((item) => item.id === event.taskId)
      const stream = task?.[key] || emptyStream()
      return updateTask(prev, event.taskId, {
        [key]: {
          ...stream,
          info: {
            ...(stream.info || {}),
            truncated: true,
            droppedBytes: event.droppedBytes,
            droppedChunks: event.droppedChunks,
            maxBytes: event.maxBytes ?? stream.info?.maxBytes ?? prev.limits?.maxBytesPerStream ?? null,
          },
        },
      })
    }

    function upsertAgentEntry(prev, entry) {
      if (!prev) return prev
      const list = (prev.agentEntries || []).slice()
      const index = list.findIndex((item) => item.id === entry.id)
      if (index === -1) list.push(entry)
      else list[index] = { ...list[index], ...entry }
      list.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0) || (b.seq || 0) - (a.seq || 0))
      return { ...prev, agentEntries: list.slice(0, 200) }
    }

    function keepTail(text, limit) {
      const value = String(text ?? '')
      return value.length <= limit ? value : value.slice(-limit)
    }

    function updatePty(prev, patch) {
      if (!prev) return prev
      const pty = prev.pty || { terminal: null, screen: '', execs: [], maxScreenChars: 200000 }
      return { ...prev, pty: { ...pty, ...patch } }
    }

    function appendPtyScreen(prev, text) {
      if (!prev || !text) return prev
      const pty = prev.pty || { terminal: null, screen: '', execs: [], maxScreenChars: 200000 }
      const max = pty.maxScreenChars || 200000
      return { ...prev, pty: { ...pty, screen: keepTail((pty.screen || '') + text, max) } }
    }

    function upsertPtyExec(prev, exec) {
      if (!prev) return prev
      const pty = prev.pty || { terminal: null, screen: '', execs: [], maxScreenChars: 200000 }
      const list = (pty.execs || []).slice()
      const index = list.findIndex((item) => item.id === exec.id)
      if (index === -1) list.unshift(exec)
      else list[index] = { ...list[index], ...exec }
      return { ...prev, pty: { ...pty, execs: list.slice(0, 30) } }
    }

    function truncationText(t, info) {
      const cap = info.maxBytes ? formatBytes(info.maxBytes) : '?'
      return `${t('truncated')} ${cap} · ${t('droppedPieces')} ${info.droppedChunks} ${t('pieces')} / ${formatBytes(info.droppedBytes)}`
    }

    function taskStatusOf(task, connected, t) {
      if (task.status === 'running') {
        return connected
          ? { kind: 'brand', text: t('running'), live: true }
          : { kind: 'warn', text: t('disconnectedTask'), live: false }
      }
      if (task.status === 'exited') {
        if (!task.exitKnown) return { kind: 'warn', text: t('unknownExit'), live: false }
        return {
          kind: task.exitCode === 0 ? 'ok' : 'err',
          text: `${t('exitCode')} ${task.exitCode}`,
          live: false,
        }
      }
      return { kind: 'warn', text: t('unknownStatus'), live: false }
    }

    // ---- primitives ---------------------------------------------------------

    function useNow(active) {
      const [now, setNow] = useState(() => Date.now())
      useEffect(() => {
        if (!active) return undefined
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
      }, [active])
      return now
    }

    function Pill({ kind = '', text, live = false }) {
      return h('span', { className: `pspilot-pill${kind ? ` ${kind}` : ''}${live ? ' live' : ''}` },
        h('span', { className: 'pspilot-dot' }),
        text,
      )
    }

    function CopyButton({ value, label, t }) {
      const [state, setState] = useState('idle')
      useEffect(() => {
        if (state === 'idle') return undefined
        const timer = setTimeout(() => setState('idle'), 1400)
        return () => clearTimeout(timer)
      }, [state])
      const copy = async () => {
        const text = String(value ?? '')
        try {
          if (navigator?.clipboard?.writeText) await navigator.clipboard.writeText(text)
          else throw new Error('clipboard-unavailable')
          setState('done')
        } catch {
          setState('failed')
        }
      }
      const done = state === 'done'
      return h('button', {
        type: 'button',
        className: 'pspilot-copy',
        'data-state': state,
        onClick: copy,
        title: label,
        'aria-label': label,
      },
        h('svg', { width: 11, height: 11, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
          h('rect', { x: 5.5, y: 5.5, width: 8, height: 8, rx: 1.6, stroke: 'currentColor', strokeWidth: 1.3 }),
          h('path', {
            d: 'M10.5 3.5v-1A1.5 1.5 0 0 0 9 1H3.5A1.5 1.5 0 0 0 2 2.5V9a1.5 1.5 0 0 0 1.5 1.5h1',
            stroke: 'currentColor',
            strokeWidth: 1.3,
            strokeLinecap: 'round',
          }),
        ),
        done ? h('span', null, t('copied')) : state === 'failed' ? h('span', null, t('copyFailed')) : null,
      )
    }

    function Segmented({ value, options, onChange }) {
      return h('div', { className: 'pspilot-seg', role: 'group' },
        options.map((option) => h('button', {
          key: option.value,
          type: 'button',
          'aria-pressed': value === option.value,
          onClick: () => onChange(option.value),
        }, option.label)),
      )
    }

    function FollowLog({ text, className, t, cursor = false, label }) {
      const ref = useRef(null)
      const follow = useRef(true)
      const [pinned, setPinned] = useState(true)
      useEffect(() => {
        const node = ref.current
        if (node && follow.current) node.scrollTop = node.scrollHeight
      }, [text])
      const onScroll = () => {
        const node = ref.current
        if (!node) return
        const next = node.scrollHeight - node.scrollTop - node.clientHeight < 40
        follow.current = next
        setPinned((current) => (current === next ? current : next))
      }
      const jump = () => {
        const node = ref.current
        if (!node) return
        follow.current = true
        setPinned(true)
        node.scrollTop = node.scrollHeight
      }
      return h('div', { className: 'pspilot-log-wrap' },
        h('pre', {
          ref,
          className,
          onScroll,
          tabIndex: 0,
          role: 'region',
          'aria-label': label,
        },
          text,
          cursor ? h('span', { className: 'pspilot-cursor', 'aria-hidden': true }) : null,
        ),
        pinned ? null : h('button', { type: 'button', className: 'pspilot-jump', onClick: jump }, t('jumpLatest')),
      )
    }

    function Block({ label, text, maxHeight = 220, t, tone }) {
      const [open, setOpen] = useState(false)
      const value = String(text ?? '')
      const long = value.length > 900 || value.split('\n').length > 12
      return h('div', { className: 'pspilot-block' },
        h('div', { className: 'pspilot-block-head' },
          h('span', { className: 'pspilot-block-label' }, label),
          h('span', { className: 'pspilot-spacer' }),
          h(CopyButton, { value, label: t('copyOutput'), t }),
        ),
        h('pre', {
          className: 'pspilot-pre',
          'data-tone': tone || undefined,
          style: open ? undefined : { maxHeight },
        }, value),
        long ? h('button', {
          type: 'button',
          className: 'pspilot-more',
          onClick: () => setOpen((current) => !current),
        }, open ? t('collapse') : t('expand')) : null,
      )
    }

    // ---- timeline -----------------------------------------------------------

    function TraceRail({ task, now, t }) {
      const nodes = []
      nodes.push({ key: 'start', kind: 'start', label: t('traceStart'), at: task.startedAtMs })
      const firstAt = [task.stdout?.firstAt, task.stderr?.firstAt].filter((value) => value != null)
      const lastAt = [task.stdout?.lastAt, task.stderr?.lastAt].filter((value) => value != null)
      if (firstAt.length > 0) {
        nodes.push({ key: 'first', kind: 'first', label: t('traceFirst'), at: Math.min(...firstAt) })
      }
      if (lastAt.length > 0) {
        const latest = Math.max(...lastAt)
        if (latest !== (firstAt.length > 0 ? Math.min(...firstAt) : null)) {
          nodes.push({ key: 'last', kind: 'last', label: t('traceLast'), at: latest })
        }
      }
      if (task.status === 'running' && now) {
        nodes.push({ key: 'now', kind: 'now', label: t('traceNow'), at: now })
      }
      if (task.exitedAtMs) {
        nodes.push({
          key: 'exit',
          kind: 'exit',
          label: t('traceExit'),
          at: task.exitedAtMs,
          failed: task.exitKnown && task.exitCode !== 0,
        })
      }
      if (nodes.length < 2) return null
      const base = task.startedAtMs
      const children = []
      nodes.forEach((node, index) => {
        if (index > 0) children.push(h('span', { key: `line-${node.key}`, className: 'pspilot-trace-line', 'aria-hidden': true }))
        children.push(h('div', {
          key: node.key,
          className: 'pspilot-trace-node',
          'data-kind': node.kind,
          'data-failed': node.failed ? 'true' : undefined,
          title: `${node.label} · ${formatStamp(node.at)}`,
        },
          h('span', { className: 'pspilot-trace-dot' }),
          h('span', { className: 'pspilot-trace-label' }, node.label),
          h('span', { className: 'pspilot-trace-time' }, node.kind === 'now' ? formatUptime(node.at - base) : `+${formatOffset(node.at - base)}`),
        ))
      })
      return h('div', {
        className: 'pspilot-trace',
        role: 'group',
        'aria-label': t('traceTitle'),
      }, children)
    }

    // ---- stream pane --------------------------------------------------------

    function StreamPane({ streamName, stream, limit, baseAt, t }) {
      const [mode, setMode] = useState('text')
      const chunks = stream?.chunks || []
      const maxBytes = stream?.info?.maxBytes ?? limit ?? null
      const seqFrom = stream?.firstSeq
      const seqTo = stream?.lastSeq
      const partial = stream?.chunksLost === true
      const range = seqFrom != null && seqTo != null
        ? `${partial ? '~' : ''}#${seqFrom}–#${seqTo}`
        : null
      const bytesText = `${formatBytes(stream?.bytes || 0)}${maxBytes ? ` / ${formatBytes(maxBytes)}` : ''}`
      return h('section', { className: 'pspilot-stream', 'data-stream': streamName },
        h('div', { className: 'pspilot-stream-head' },
          h('span', { className: 'pspilot-stream-name' },
            h('i', { 'aria-hidden': true }),
            streamName === 'stderr' ? t('stderrLabel') : t('stdoutLabel'),
          ),
          h('span', { className: 'pspilot-stream-meta' },
            h('span', null, bytesText),
            range ? h('span', { title: partial ? t('partialCoverage') : undefined }, range) : null,
            h('span', null, `${chunks.length} ${t('chunkUnit')}`),
          ),
          h('span', { className: 'pspilot-stream-tail' },
            h(Segmented, {
              value: mode,
              options: [
                { value: 'text', label: t('streamText') },
                { value: 'arrivals', label: t('streamArrivals') },
              ],
              onChange: setMode,
            }),
            h(CopyButton, { value: stream?.text || '', label: t('copyOutput'), t }),
          ),
        ),
        mode === 'text'
          ? (stream?.text
              ? h('div', null,
                  h(FollowLog, {
                    text: stream.text,
                    className: 'pspilot-log',
                    t,
                    label: streamName === 'stderr' ? t('stderrLabel') : t('stdoutLabel'),
                  }),
                  (stream.chunksLost || stream.trimmed)
                    ? h('div', { className: 'pspilot-footnote' },
                        [
                          stream.chunksLost ? t('partialCoverage') : '',
                          stream.trimmed ? t('clientTrimmed') : '',
                        ].filter(Boolean).join(' '))
                    : null,
                )
              : h('div', { className: 'pspilot-footnote' }, t('noOutput')))
          : h('div', null,
              chunks.length === 0
                ? h('div', { className: 'pspilot-footnote' }, t('arrivalsEmpty'))
                : h('div', {
                    className: 'pspilot-arrivals',
                    tabIndex: 0,
                    role: 'region',
                    'aria-label': streamName === 'stderr' ? t('stderrLabel') : t('stdoutLabel'),
                  },
                    h('div', { className: 'pspilot-arrivals-head' },
                      h('span', null, t('colSeq')),
                      h('span', null, t('colOffset')),
                      h('span', null, t('colTime')),
                      h('span', null, t('colBytes')),
                      h('span', null, t('colContent')),
                    ),
                    h('ol', { className: 'pspilot-arrivals-list' },
                      chunks.map((chunk, index) => h('li', {
                        key: `${chunk.seq ?? 'x'}-${index}`,
                        className: 'pspilot-arrival',
                      },
                        h('span', { className: 'pspilot-arrival-seq' }, chunk.seq == null ? '—' : `#${chunk.seq}`),
                        h('span', { className: 'pspilot-arrival-meta' }, `+${formatOffset(chunk.at - baseAt)}`),
                        h('span', { className: 'pspilot-arrival-meta' }, formatClock(chunk.at)),
                        h('span', { className: 'pspilot-arrival-meta' }, formatBytes(chunk.bytes)),
                        h('span', { className: 'pspilot-arrival-preview', title: chunk.text }, chunk.text),
                      )),
                    ),
                  ),
              partial || stream?.trimmed
                ? h('div', { className: 'pspilot-footnote' },
                    [partial ? t('partialCoverage') : '', stream?.trimmed ? t('clientTrimmed') : ''].filter(Boolean).join(' '))
                : null,
            ),
      )
    }

    // ---- run card -----------------------------------------------------------

    function TaskCard({ task, connected, now, limit, t }) {
      const status = taskStatusOf(task, connected, t)
      const elapsed = task.exitedAtMs
        ? task.exitedAtMs - task.startedAtMs
        : task.status === 'running'
          ? Math.max(0, now - task.startedAtMs)
          : null
      const failed = task.status === 'exited' ? (task.exitKnown && task.exitCode !== 0) : false
      const dataStatus = task.status === 'running' ? 'running' : failed ? 'failed' : task.status === 'exited' ? 'done' : 'unknown'
      const showStderr = Boolean(task.stderr?.text) ||
        Boolean(task.stderr?.info?.truncated) ||
        Boolean(task.stderr?.trimmed) ||
        (task.stderr?.chunks?.length || 0) > 0
      const banners = []
      if (task.stdout?.info?.truncated) banners.push(truncationText(t, task.stdout.info))
      if (task.stderr?.info?.truncated) banners.push(truncationText(t, task.stderr.info))
      if (task.stdout?.trimmed || task.stderr?.trimmed) banners.push(t('clientTrimmed'))
      if (task.error) banners.push(task.error)

      const facts = []
      facts.push(['startedLabel', formatStamp(task.startedAtMs)])
      if (task.cwd) facts.push(['cwdShort', task.cwd])
      if (task.pid) facts.push(['pidLabel', String(task.pid)])
      if (task.encoding) facts.push(['encodingLabel', task.encoding])

      return h('article', { className: 'pspilot-run', 'data-status': dataStatus },
        h('header', { className: 'pspilot-run-head' },
          h('span', { className: 'pspilot-prompt', 'aria-hidden': true }, 'PS>'),
          h('div', { className: 'pspilot-run-title' },
            h('h3', null, task.label),
            h('div', { className: 'pspilot-run-cmd' },
              h('code', null, task.scriptName || '?'),
              h('code', { className: 'pspilot-id', title: task.id }, task.id),
              h(CopyButton, { value: task.id, label: t('copyId'), t }),
            ),
          ),
          h('div', { className: 'pspilot-run-side' },
            h('span', { className: 'pspilot-elapsed', title: t('durationLabel') }, formatDuration(elapsed)),
            h(Pill, { kind: status.kind, text: status.text, live: status.live && connected }),
          ),
        ),
        h('div', { className: 'pspilot-facts' },
          facts.map(([labelKey, value]) => h('span', {
            key: labelKey,
            className: 'pspilot-fact',
            title: value,
          }, h('span', null, t(labelKey)), h('b', null, value))),
        ),
        h(TraceRail, { task, now, t }),
        banners.length === 0
          ? null
          : banners.map((text, index) => h('div', { key: `banner-${index}`, className: 'pspilot-banner' }, text)),
        h(StreamPane, {
          streamName: 'stdout',
          stream: task.stdout,
          limit,
          baseAt: task.startedAtMs,
          t,
        }),
        showStderr
          ? h(StreamPane, {
              streamName: 'stderr',
              stream: task.stderr,
              limit,
              baseAt: task.startedAtMs,
              t,
            })
          : null,
      )
    }

    const TaskCardMemo = React.memo(TaskCard)

    // ---- agent transcript ---------------------------------------------------

    function AgentEntry({ entry, now, t }) {
      const isUser = entry.kind === 'user-input'
      const running = entry.status === 'running'
      const failed = entry.isError === true || entry.status === 'error'
      const badge = running
        ? { text: t('agentRunning'), kind: 'brand' }
        : failed
          ? { text: t('agentFailed'), kind: 'err' }
          : { text: t('agentDone'), kind: 'ok' }
      const title = isUser
        ? t('agentUserInput')
        : entry.toolName || t('agentToolResult')
      const sessionShort = entry.sessionId
        ? String(entry.sessionId).replace(/^session-/u, '').slice(0, 8)
        : ''
      const elapsed = Number.isFinite(entry.startedAt)
        ? (() => {
            const endAt = Number.isFinite(entry.endedAt)
              ? entry.endedAt
              : entry.status === 'running'
                ? now
                : null
            return Number.isFinite(endAt) ? endAt - entry.startedAt : null
          })()
        : null
      return h('article', { className: 'pspilot-entry', 'data-kind': entry.kind || 'tool-call' },
        h('div', { className: 'pspilot-entry-gutter' },
          h('span', { className: 'pspilot-entry-seq' }, `#${entry.seq ?? '—'}`),
          h('span', null, formatClock(entry.startedAt)),
          sessionShort ? h('span', { title: `${t('agentSession')} ${entry.sessionId}` }, sessionShort) : null,
        ),
        h('div', { className: 'pspilot-entry-body' },
          h('div', { className: 'pspilot-entry-head' },
            h('h3', { className: 'pspilot-entry-title', title }, title),
            h('span', { className: 'pspilot-entry-tag' },
              isUser ? t('agentInputLabel') : entry.kind === 'tool-result' ? t('agentToolResult') : t('agentToolCall')),
            elapsed != null ? h('span', { className: 'pspilot-elapsed' }, formatDuration(elapsed)) : null,
            h('span', { className: 'pspilot-entry-side' },
              h(Pill, { kind: badge.kind, text: badge.text, live: running }),
            ),
          ),
          entry.input
            ? (isUser
              ? h('pre', { className: 'pspilot-entry-text' }, entry.input)
              : h(Block, { label: t('agentInputLabel'), text: entry.input, maxHeight: 200, t }))
            : null,
          entry.output
            ? h(Block, { label: t('agentOutputLabel'), text: entry.output, maxHeight: 240, t })
            : running
              ? h('div', { className: 'pspilot-banner' }, t('agentAwaitingOutput'))
              : null,
        ),
      )
    }

    const AgentEntryMemo = React.memo(AgentEntry)

    // ---- PTY view -----------------------------------------------------------

    function PtyExec({ exec, t }) {
      const running = exec.status === 'running'
      const timedOut = exec.status === 'timeout'
      const sessionExit = exec.status === 'exited'
      const failed = timedOut || exec.status === 'error' || exec.success === false
      const visual = running ? 'running' : timedOut ? 'timeout' : sessionExit ? 'exited' : failed ? 'failed' : 'done'
      const badge = running
        ? { text: t('ptyRunning'), kind: 'brand' }
        : timedOut
          ? { text: t('ptyTimeout'), kind: 'warn' }
          : sessionExit
            ? { text: t('ptySessionExit'), kind: 'warn' }
            : failed
              ? { text: t('ptyFailed'), kind: 'err' }
              : { text: t('ptyDone'), kind: 'ok' }
      const duration = Number.isFinite(exec.endedAt) && Number.isFinite(exec.startedAt)
        ? exec.endedAt - exec.startedAt
        : null
      return h('article', { className: 'pspilot-exec', 'data-state': visual },
        h('div', { className: 'pspilot-exec-line' },
          h('span', { className: 'pspilot-prompt', 'aria-hidden': true }, 'PS>'),
          h('code', { className: 'pspilot-exec-cmd' }, exec.command),
          h('span', { className: 'pspilot-exec-meta' },
            h('code', { className: 'pspilot-id' }, exec.id),
            duration != null ? h('span', { className: 'pspilot-elapsed' }, formatDuration(duration)) : null,
            Number.isInteger(exec.lastExitCode) ? h('code', { className: 'pspilot-id' }, `$LASTEXITCODE=${exec.lastExitCode}`) : null,
            h(Pill, { kind: badge.kind, text: badge.text, live: running }),
          ),
        ),
        running
          ? h('div', { className: 'pspilot-exec-body' }, h('div', { className: 'pspilot-banner' }, t('ptyExecRunningNote')))
          : exec.output
            ? h('div', { className: 'pspilot-exec-body' },
                h(Block, { label: t('ptyOutputLabel'), text: exec.output, maxHeight: 280, t }),
              )
            : h('div', { className: 'pspilot-exec-body' },
                h('div', { className: 'pspilot-footnote' }, t('ptyNoOutput')),
              ),
      )
    }

    const PtyExecMemo = React.memo(PtyExec)

    function PtyView({ pty, t }) {
      const terminal = pty?.terminal
      const execs = pty?.execs || []
      if (!terminal) {
        return h('div', null,
          h('p', { className: 'pspilot-note' }, t('ptyNote')),
          h('div', { className: 'pspilot-empty' },
            h('div', { className: 'pspilot-empty-prompt' },
              h('span', { className: 'pspilot-prompt' }, 'PS>'),
              h('span', { className: 'pspilot-cursor', 'aria-hidden': true }),
            ),
            h('strong', null, t('ptyEmptyTitle')),
            h('p', { className: 'pspilot-empty-body' }, t('ptyEmptyBody')),
          ),
        )
      }
      const running = terminal.state === 'running'
      const stateBadge = running
        ? { text: t('ptyRunning'), kind: 'brand' }
        : terminal.state === 'failed'
          ? { text: t('ptyFailed'), kind: 'err' }
          : { text: t('ptyStateExited'), kind: 'warn' }
      const shellPath = terminal.shell?.path || ''
      const shell = shellBaseName(shellPath)
      const opened = terminal.openedAt ? formatStamp(terminal.openedAt) : null
      const size = terminal.cols && terminal.rows ? `${terminal.cols}×${terminal.rows}` : null
      return h('div', null,
        h('p', { className: 'pspilot-note' }, t('ptyNote')),
        h('section', { className: 'pspilot-pty' },
          h('header', { className: 'pspilot-pty-head' },
            h('div', { className: 'pspilot-dots', 'aria-hidden': true }, h('i'), h('i'), h('i')),
            h('div', { className: 'pspilot-pty-title' },
              h('strong', null, t('ptyTitle')),
              h('span', null, shell ? `${shell} · ${t('ptyPersistent')}` : t('ptyPersistent')),
            ),
            h(Pill, { kind: stateBadge.kind, text: stateBadge.text, live: running }),
          ),
          h('div', { className: 'pspilot-chips' },
            h('span', { className: 'pspilot-chip', title: shellPath }, `${t('ptyShellLabel')} `, h('b', null, shell || '?')),
            h('span', { className: 'pspilot-chip', title: terminal.cwd || '' }, `${t('ptyCwdLabel')} `, h('b', null, terminal.cwd || '?')),
            terminal.sandboxMode ? h('span', { className: 'pspilot-chip' }, `${t('ptySandboxLabel')} `, h('b', null, terminal.sandboxMode)) : null,
            terminal.pid ? h('span', { className: 'pspilot-chip' }, 'PID ', h('b', null, String(terminal.pid))) : null,
            size ? h('span', { className: 'pspilot-chip' }, `${t('ptySizeLabel')} `, h('b', null, size)) : null,
            opened ? h('span', { className: 'pspilot-chip' }, `${t('ptyOpenedLabel')} `, h('b', null, opened)) : null,
          ),
          terminal.control === 'user' ? h('div', { className: 'pspilot-banner danger' }, t('ptyUserControl')) : null,
          h('div', { className: 'pspilot-screen-block' },
            h('div', { className: 'pspilot-screen-head' },
              h('span', { className: 'pspilot-live', 'data-live': running ? 'true' : 'false' },
                h('i', { 'aria-hidden': true }),
                t('ptyScreenLabel'),
              ),
              h('span', { className: 'pspilot-hint' }, running ? t('ptyScreenHint') : t('ptyScreenIdleHint')),
            ),
            h('div', { className: 'pspilot-screen-wrap' },
              h(FollowLog, {
                text: pty.screen || '',
                className: 'pspilot-log pspilot-screen',
                t,
                cursor: running,
                label: t('ptyScreenLabel'),
              }),
            ),
          ),
        ),
        h('div', { className: 'pspilot-toolbar' },
          h('h2', null, t('ptyExecsTitle')),
          h('span', { className: 'pspilot-id' }, String(execs.length)),
        ),
        execs.length === 0
          ? h('div', { className: 'pspilot-empty' }, h('p', { className: 'pspilot-empty-body' }, t('ptyNoExecs')))
          : execs.map((exec) => h(PtyExecMemo, { key: exec.id, exec, t })),
      )
    }

    // ---- panel --------------------------------------------------------------

    function makeComponents(ctx) {
      const subscribeLocale = (callback) => ctx.locale.subscribe(callback)
      const getLocaleSnapshot = () => ctx.locale.getSnapshot()
      const useLocale = () => useSyncExternalStore(subscribeLocale, getLocaleSnapshot)
      const useTranslator = () => {
        const locale = useLocale()
        return useMemo(() => ctx.locale.bind(NS), [locale])
      }

      class PanelBoundary extends React.Component {
        constructor(props) {
          super(props)
          this.state = { failed: false }
        }

        static getDerivedStateFromError() {
          return { failed: true }
        }

        componentDidCatch(error) {
          // The host console remains the place for the full stack.
          console.error('[pspilot] panel render failed', error)
        }

        render() {
          if (this.state.failed) {
            return h('div', { className: 'pspilot-page' },
              h('style', null, CSS),
              h('div', { className: 'pspilot-error' },
                'PowerShell 实时运行面板渲染失败；刷新页面或查看 Harness 控制台。',
              ),
            )
          }
          return this.props.children
        }
      }

      function NavIcon(props) {
        const size = props?.size || 18
        const active = props?.active === true
        const color = active ? 'var(--dsw-alias-brand-primary)' : 'currentColor'
        return h('svg', {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          'aria-hidden': true,
          style: { display: 'block' },
        },
          h('path', {
            d: 'M4.5 7l4.5 5-4.5 5',
            stroke: color,
            strokeWidth: 2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          }),
          h('path', {
            d: 'M11 17h8.5',
            stroke: color,
            strokeWidth: 2,
            strokeLinecap: 'round',
          }),
          h('circle', { cx: 18.5, cy: 6.5, r: 2, fill: color }),
        )
      }

      function Page() {
        const t = useTranslator()
        const [data, setData] = useState(null)
        const [connection, setConnection] = useState('connecting')
        const [script, setScript] = useState('')
        const [label, setLabel] = useState('')
        const [cwd, setCwd] = useState('')
        const [busy, setBusy] = useState(false)
        const [error, setError] = useState(null)
        const [tab, setTab] = useState('runs')
        const [runFilter, setRunFilter] = useState('')
        const [agentFilter, setAgentFilter] = useState('all')
        const [eventCount, setEventCount] = useState(0)

        useEffect(() => {
          let disposed = false
          let source = null

          const fetchState = async () => {
            try {
              const response = await fetch(`${API}state`, { headers: { accept: 'application/json' } })
              if (!response.ok) return
              const snapshot = await response.json()
              if (!disposed) setData((prev) => prev || normalizeSnapshot(snapshot))
            } catch {
              // The live stream owns the primary path.
            }
          }
          void fetchState()

          const bump = () => {
            if (!disposed) setEventCount((value) => value + 1)
          }

          const connect = () => {
            source = new EventSource(`${API}events`)
            source.onopen = () => {
              if (!disposed) setConnection('connected')
            }
            source.onerror = () => {
              if (!disposed) setConnection('disconnected')
            }
            source.addEventListener('snapshot', (message) => {
              if (disposed) return
              try {
                bump()
                setConnection('connected')
                setData(normalizeSnapshot(JSON.parse(message.data)))
              } catch {
                // ignore malformed event
              }
            })
            source.addEventListener('task', (message) => {
              if (disposed) return
              try {
                const event = JSON.parse(message.data)
                if (!event?.task) return
                bump()
                setData((prev) => upsertTask(prev, event.task))
              } catch {
                // ignore
              }
            })
            source.addEventListener('chunk', (message) => {
              if (disposed) return
              try {
                bump()
                setData((prev) => appendChunk(prev, JSON.parse(message.data)))
              } catch {
                // ignore
              }
            })
            source.addEventListener('exit', (message) => {
              if (disposed) return
              try {
                const event = JSON.parse(message.data)
                bump()
                setData((prev) => updateTask(prev, event.taskId, {
                  status: 'exited',
                  exitCode: event.exitCode,
                  exitKnown: event.exitKnown,
                  signal: event.signal ?? null,
                  exitedAtMs: event.at ?? Date.now(),
                }))
              } catch {
                // ignore
              }
            })
            source.addEventListener('status', (message) => {
              if (disposed) return
              try {
                const event = JSON.parse(message.data)
                bump()
                setData((prev) => updateTask(prev, event.taskId, {
                  status: event.status,
                  error: event.error,
                }))
              } catch {
                // ignore
              }
            })
            source.addEventListener('truncated', (message) => {
              if (disposed) return
              try {
                bump()
                setData((prev) => updateStreamInfo(prev, JSON.parse(message.data)))
              } catch {
                // ignore
              }
            })
            source.addEventListener('cleared', () => {
              if (disposed) return
              bump()
              setData((prev) => prev ? ({ ...prev, tasks: prev.tasks.filter((task) => task.status === 'running') }) : prev)
            })
            source.addEventListener('encoding', (message) => {
              if (disposed) return
              try {
                const event = JSON.parse(message.data)
                bump()
                setData((prev) => prev ? ({ ...prev, encoding: event.encoding }) : prev)
              } catch {
                // ignore
              }
            })
            source.addEventListener('agent-entry', (message) => {
              if (disposed) return
              try {
                const event = JSON.parse(message.data)
                if (!event?.entry) return
                bump()
                setData((prev) => upsertAgentEntry(prev, event.entry))
              } catch {
                // ignore
              }
            })
            source.addEventListener('agent-cleared', () => {
              if (disposed) return
              bump()
              setData((prev) => prev ? ({ ...prev, agentEntries: [] }) : prev)
            })
            source.addEventListener('pty-terminal', (message) => {
              if (disposed) return
              try {
                const event = JSON.parse(message.data)
                bump()
                setData((prev) => updatePty(prev, { terminal: event.terminal || null }))
              } catch {
                // ignore
              }
            })
            source.addEventListener('pty-output', (message) => {
              if (disposed) return
              try {
                const event = JSON.parse(message.data)
                bump()
                setData((prev) => appendPtyScreen(prev, event.text))
              } catch {
                // ignore
              }
            })
            source.addEventListener('pty-screen-reset', () => {
              if (disposed) return
              bump()
              setData((prev) => updatePty(prev, { screen: '' }))
            })
            source.addEventListener('pty-exec', (message) => {
              if (disposed) return
              try {
                const event = JSON.parse(message.data)
                bump()
                if (event?.exec) setData((prev) => upsertPtyExec(prev, event.exec))
              } catch {
                // ignore
              }
            })
          }
          connect()

          return () => {
            disposed = true
            if (source) source.close()
          }
        }, [])

        const tasks = data?.tasks || []
        const agentEntries = data?.agentEntries || []
        const pty = data?.pty || null
        const ptyExecs = pty?.execs || []
        const encoding = data?.encoding
        const runningTask = tasks.some((task) => task.status === 'running')
        const runningAgent = agentEntries.some((entry) => entry.status === 'running')
        const runningPty = pty?.terminal?.state === 'running'
        // The header clock keeps ticking so the uptime stat is honest while the
        // panel is open; memoized cards receive it only while they are running.
        const now = useNow(true)

        let encodingText
        if (!encoding || encoding.status === 'detecting') encodingText = t('encodingPending')
        else if (encoding.status === 'error') encodingText = `${t('encodingFailed')} · ${encoding.error || ''}`
        else encodingText = `${t('encodingLabel')} ${encoding.label || 'utf-8'}`

        const connectionKind = connection === 'connected' ? 'ok' : connection === 'connecting' ? 'warn' : 'err'
        const connectionText = connection === 'connected' ? t('connected') : connection === 'connecting' ? t('connecting') : t('disconnected')
        const maxTasks = data?.limits?.maxTasks ?? 20
        const atLimit = tasks.length >= maxTasks
        const hasFinished = tasks.some((task) => task.status !== 'running')
        const limitBytes = data?.limits?.maxBytesPerStream ?? null

        const filterValue = runFilter.trim().toLowerCase()
        const visibleTasks = filterValue
          ? tasks.filter((task) => [task.label, task.scriptName, task.id]
              .filter(Boolean)
              .some((value) => String(value).toLowerCase().includes(filterValue)))
          : tasks
        const visibleAgent = agentFilter === 'all'
          ? agentEntries
          : agentEntries.filter((entry) => (agentFilter === 'user'
              ? entry.kind === 'user-input'
              : entry.kind !== 'user-input'))

        const submit = async (event) => {
          event.preventDefault()
          if (!script.trim() || busy) return
          setBusy(true)
          setError(null)
          try {
            const response = await fetch(`${API}runs`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                script: script.trim(),
                label: label.trim() || undefined,
                cwd: cwd.trim() || undefined,
              }),
            })
            const body = await response.json().catch(() => ({}))
            if (!response.ok) {
              const failure = new Error(body.error || `HTTP ${response.status}`)
              failure.code = body.code
              throw failure
            }
            if (body.task) setData((prev) => upsertTask(prev, body.task))
            setLabel('')
          } catch (err) {
            setError(err?.code === 'task-limit' ? t('errTaskLimit') : String(err?.message ?? err))
          } finally {
            setBusy(false)
          }
        }

        const postAction = async (path) => {
          setError(null)
          try {
            const response = await fetch(`${API}${path}`, { method: 'POST' })
            const body = await response.json().catch(() => ({}))
            if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`)
            return body
          } catch (err) {
            setError(String(err?.message ?? err))
            return null
          }
        }

        const clearFinished = () => postAction('clear-finished')
        const clearAgentActivity = () => postAction('agent/clear')

        const TAB_ORDER = ['runs', 'agent', 'pty']
        const selectTab = (value, focus = false) => {
          setTab(value)
          if (!focus) return
          const node = document.getElementById(`pspilot-tab-${value}`)
          if (node && typeof node.focus === 'function') node.focus()
        }
        const onTabKeyDown = (event) => {
          const index = TAB_ORDER.indexOf(tab)
          let next = null
          if (event.key === 'ArrowRight') next = TAB_ORDER[(index + 1) % TAB_ORDER.length]
          else if (event.key === 'ArrowLeft') next = TAB_ORDER[(index + TAB_ORDER.length - 1) % TAB_ORDER.length]
          else if (event.key === 'Home') next = TAB_ORDER[0]
          else if (event.key === 'End') next = TAB_ORDER[TAB_ORDER.length - 1]
          if (!next) return
          event.preventDefault()
          selectTab(next, true)
        }

        const tabButton = (value, glyph, labelText, count, live) => h('button', {
          type: 'button',
          role: 'tab',
          id: `pspilot-tab-${value}`,
          'aria-selected': tab === value,
          'aria-controls': `pspilot-panel-${value}`,
          tabIndex: tab === value ? 0 : -1,
          className: 'pspilot-tab',
          onClick: () => selectTab(value),
        },
          h('span', { className: 'pspilot-tab-glyph', 'aria-hidden': true }, glyph),
          labelText,
          count > 0 ? h('span', { className: 'pspilot-tab-count' }, String(count)) : null,
          live ? h('span', { className: 'pspilot-tab-live', 'aria-hidden': true }) : null,
        )

        const errorBanner = error
          ? h('div', { className: 'pspilot-error', role: 'alert' }, `${t('errorLabel')}: ${error}`)
          : null

        const runsView = h('div', null,
          h('p', { className: 'pspilot-note' }, t('scopeNote')),
          h('form', { className: 'pspilot-form', onSubmit: submit },
            h('label', { className: 'pspilot-field' },
              h('span', null, t('scriptLabel')),
              h('div', { className: 'pspilot-promptfield' },
                h('span', { className: 'pspilot-prompt', 'aria-hidden': true }, 'PS>'),
                h('input', {
                  className: 'pspilot-input',
                  value: script,
                  placeholder: t('scriptPlaceholder'),
                  spellCheck: false,
                  onChange: (event) => setScript(event.target.value),
                }),
              ),
            ),
            h('label', { className: 'pspilot-field' },
              h('span', null, t('labelLabel')),
              h('input', {
                className: 'pspilot-input',
                value: label,
                placeholder: t('labelPlaceholder'),
                onChange: (event) => setLabel(event.target.value),
              }),
            ),
            h('label', { className: 'pspilot-field' },
              h('span', null, t('cwdLabel')),
              h('input', {
                className: 'pspilot-input',
                value: cwd,
                placeholder: t('cwdPlaceholder'),
                spellCheck: false,
                onChange: (event) => setCwd(event.target.value),
              }),
            ),
            h('button', {
              type: 'submit',
              className: 'pspilot-button primary',
              disabled: busy || !script.trim() || atLimit,
            }, busy ? t('startingButton') : t('startButton')),
          ),
          errorBanner,
          atLimit ? h('div', { className: 'pspilot-banner' }, t('limitReached')) : null,
          h('div', { className: 'pspilot-toolbar' },
            h('h2', null, t('tasksTitle')),
            h('span', { className: 'pspilot-id' }, `${tasks.length} / ${maxTasks}`),
            h('span', { className: 'pspilot-spacer' }),
            h('input', {
              className: 'pspilot-input pspilot-filter',
              value: runFilter,
              placeholder: t('filterPlaceholder'),
              'aria-label': t('filterPlaceholder'),
              onChange: (event) => setRunFilter(event.target.value),
            }),
            hasFinished ? h('button', {
              type: 'button',
              className: 'pspilot-button',
              title: t('clearHint'),
              onClick: clearFinished,
            }, t('clearButton')) : null,
          ),
          visibleTasks.length === 0
            ? h('div', { className: 'pspilot-empty' },
                h('div', { className: 'pspilot-empty-prompt' },
                  h('span', { className: 'pspilot-prompt' }, 'PS>'),
                  h('span', { className: 'pspilot-cursor', 'aria-hidden': true }),
                ),
                h('strong', null, tasks.length === 0 ? t('emptyTitle') : t('filterEmpty')),
                h('p', { className: 'pspilot-empty-body' }, tasks.length === 0 ? t('emptyBody') : ''),
              )
            : h('div', { role: 'region', 'aria-label': t('tasksTitle') },
                visibleTasks.map((task) => h(TaskCardMemo, {
                  key: task.id,
                  task,
                  connected: connection === 'connected',
                  now: task.status === 'running' ? now : 0,
                  limit: limitBytes,
                  t,
                }))),
          connection === 'disconnected' && runningTask
            ? h('div', { className: 'pspilot-banner' }, t('disconnectedTask'))
            : null,
        )

        const agentView = h('div', null,
          h('p', { className: 'pspilot-note' }, t('agentNote')),
          errorBanner,
          h('div', { className: 'pspilot-toolbar' },
            h('h2', null, t('tabAgent')),
            h('span', { className: 'pspilot-id' }, String(agentEntries.length)),
            h('span', { className: 'pspilot-spacer' }),
            h(Segmented, {
              value: agentFilter,
              options: [
                { value: 'all', label: t('agentFilterAll') },
                { value: 'user', label: t('agentFilterUser') },
                { value: 'tool', label: t('agentFilterTool') },
              ],
              onChange: setAgentFilter,
            }),
            agentEntries.length > 0 ? h('button', {
              type: 'button',
              className: 'pspilot-button',
              onClick: clearAgentActivity,
            }, t('agentClear')) : null,
          ),
          visibleAgent.length === 0
            ? h('div', { className: 'pspilot-empty' },
                h('div', { className: 'pspilot-empty-prompt' },
                  h('span', { className: 'pspilot-prompt' }, '>'),
                  h('span', { className: 'pspilot-cursor', 'aria-hidden': true }),
                ),
                h('strong', null, agentEntries.length === 0 ? t('agentEmptyTitle') : t('filterEmpty')),
                h('p', { className: 'pspilot-empty-body' }, agentEntries.length === 0 ? t('agentEmptyBody') : ''),
              )
            : h('div', { role: 'region', 'aria-label': t('tabAgent') },
                visibleAgent.map((entry) => h(AgentEntryMemo, {
                  key: entry.id,
                  entry,
                  now: entry.status === 'running' ? now : 0,
                  t,
                }))),
        )

        return h('div', { className: 'pspilot-page' },
          h('style', null, CSS),
          h('div', { className: 'pspilot-inner' },
            h('section', { className: 'pspilot-chrome', 'aria-label': t('pageTitle') },
              h('div', { className: 'pspilot-chrome-bar' },
                h('div', { className: 'pspilot-dots', 'aria-hidden': true }, h('i'), h('i'), h('i')),
                h('span', { className: 'pspilot-brand', 'aria-hidden': true }, 'PS'),
                h('h1', { className: 'pspilot-chrome-title' }, t('pageTitle')),
                h('span', { className: 'pspilot-chrome-host' }, t('hostLabel')),
                h('div', { className: 'pspilot-chrome-pills' },
                  h('span', { role: 'status', 'aria-live': 'polite' },
                    h(Pill, { kind: connectionKind, text: connectionText, live: connection === 'connected' }),
                  ),
                  h('span', { className: 'pspilot-chip' }, encodingText),
                ),
              ),
              h('div', { className: 'pspilot-chrome-meta' },
                h('p', { className: 'pspilot-sub' }, t('pageSubtitle')),
                h('div', { className: 'pspilot-stats' },
                  h('span', { className: 'pspilot-stat' }, t('monitorLabel'),
                    h('b', null, data?.startedAtMs ? formatUptime(now - data.startedAtMs) : '—')),
                  h('span', { className: 'pspilot-stat' }, t('eventsLabel'), h('b', null, String(eventCount))),
                  h('span', { className: 'pspilot-stat' }, t('runsLabel'), h('b', null, String(tasks.length))),
                ),
              ),
              h('nav', {
                className: 'pspilot-tabs',
                role: 'tablist',
                'aria-label': t('pageTitle'),
                onKeyDown: onTabKeyDown,
              },
                tabButton('runs', '01', t('tabRuns'), tasks.length, runningTask),
                tabButton('agent', '02', t('tabAgent'), agentEntries.length, runningAgent),
                tabButton('pty', '03', t('tabPty'), ptyExecs.length, runningPty),
              ),
            ),
            h('div', {
              className: 'pspilot-body',
              role: 'tabpanel',
              id: `pspilot-panel-${tab}`,
              'aria-labelledby': `pspilot-tab-${tab}`,
            },
              tab === 'runs'
                ? runsView
                : tab === 'agent'
                  ? agentView
                  : h(PtyView, { pty, t }),
            ),
          ),
        )
      }

      function PageWithBoundary() {
        return h(PanelBoundary, null, h(Page))
      }

      return { Page: PageWithBoundary, NavIcon }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const { Page, NavIcon } = makeComponents(ctx)
        const disposers = []
        disposers.push(ctx.locale.register(NS, 'en', EN))
        disposers.push(ctx.locale.register(NS, 'zh', ZH))
        disposers.push(ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'pspilot',
        }, Page)))
        disposers.push(ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'pspilot',
          order: 20,
          label: () => ctx.locale.bind(NS)('navLabel'),
          locale: NS,
        }, NavIcon)))
        return () => {
          for (const dispose of disposers) {
            try {
              dispose?.()
            } catch {
              // best-effort cleanup
            }
          }
        }
      },
    }
  },
})
