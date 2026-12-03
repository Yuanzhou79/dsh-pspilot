# dsh-pspilot

**装在 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 里的 PowerShell 控制台。** 接入一个 `.ps1`，实时看 stdout/stderr 到达、读真实退出码、看 Agent 正在跑什么，并保留一个持久 PowerShell 5.1 终端。

[![npm](https://img.shields.io/npm/v/dsh-pspilot)](https://www.npmjs.com/package/dsh-pspilot)
[![CI](https://github.com/Yuanzhou79/dsh-pspilot/actions/workflows/ci.yml/badge.svg)](https://github.com/Yuanzhou79/dsh-pspilot/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DeepSeek%20Harness-0.2.3--alpha.2-111)](package.json)

中文 | [English](README.md)

![PSPilot 面板布局：控制台风格运行卡、时间线与持久 PTY 屏幕](docs/preview.svg)

## 它是什么

面板按 PowerShell 控制台绘制：窗口条、终端标签、每个任务前的 `PS>` 提示符、时间线，以及一块实时 PTY 屏幕。三个标签：

| 标签 | 内容 |
| --- | --- |
| **运行任务**（默认） | 接入 `.ps1`，实时看 stdout/stderr，读真实子进程退出码，逐段核对输出到达时刻。 |
| **Agent 活动** | Agent 收到与发出的输入（用户消息、工具参数，例如 `pwsh` 命令文本）以及每个工具返回的输出，带序号与耗时。 |
| **PTY 终端** | 一个持久 Windows PowerShell 5.1 会话：实时屏幕、shell/目录/沙箱/PID 事实、每条命令的时长、`$?` 与 `$LASTEXITCODE`。 |

设计目标是"可追踪"：任务编号、事件序号范围、逐段到达偏移、耗时、真实退出码、丢弃字节与截断，都直接显示而不是靠猜。

## 安装

DeepSeek Harness 处于 Developer Preview。本插件声明 `engines.dsh: ^0.2.3-alpha.2`，超出范围的宿主会拒绝加载。

### 从 npm

```bash
dsh plugin --profile <profile> add dsh-pspilot
```

或在 DSH Desktop 里：**插件 → 添加插件 → `dsh-pspilot`**。

### 从 GitHub

```bash
dsh plugin --profile <profile> add github:Yuanzhou79/dsh-pspilot
```

仓库根就是包，所以 `github:` 规格可直接安装。需要可复现时锁 tag：`github:Yuanzhou79/dsh-pspilot#v0.3.0`。

### 从 Release tarball

```bash
dsh plugin --profile <profile> add https://github.com/Yuanzhou79/dsh-pspilot/releases/download/v0.3.0/dsh-pspilot-0.3.0.tgz
```

每次 GitHub Release 都会附带该 tarball，因此在 npm 发布之前也可以直接安装。

### 从本地目录

```bash
dsh plugin --profile <profile> add link:/absolute/path/to/dsh-pspilot
```

或在 **插件 → 添加插件** 里选择该目录。本地安装是链接目录：改源码后需要一次 profile 重组（把插件行关掉再打开）生效，客户端部分还要刷新页面。

安装后如果没有自动启用，请在插件页启用它；只有当行状态显示 `restart-required` 时才需要重启 DSH。然后点击左侧栏的 `>_` 图标打开面板。

## 使用

1. 从侧栏打开 **PowerShell 实时运行**。
2. 在 **运行任务** 标签的 `PS>` 输入框填入 `.ps1` 路径（绝对路径，或相对工作目录；工作目录默认用户主目录）。
3. 点击 **接入并运行**。卡片先显示 *运行中*，输出实时进入，时间线随首个输出、最后输出、退出逐步补全。
4. 进程结束后显示真实退出码。把某个流切到 **到达** 可逐段核对。
5. 让 Agent 用 `pspilot_run` 接入脚本，或用 `pspilot_pty_exec` 在持久终端里执行命令，都会出现在同一面板。

关闭面板、切换会话或页面断线都不会终止任务。

## Agent 工具

| 工具 | 用途 |
| --- | --- |
| `pspilot_run` | 接入 `.ps1` 并立即返回任务 id；输出实时进入面板。 |
| `pspilot_read` | 读某个任务的状态与有界输出，含目录、耗时与退出码。 |
| `pspilot_agent_activity` | 读已记录的 Agent 活动（输入、工具调用、输出）。 |
| `pspilot_pty_open` / `pspilot_pty_exec` | 打开或复用持久 PS 5.1 终端，并在其中执行命令。 |
| `pspilot_pty_read` / `pspilot_pty_send` | 读取渲染后的屏幕，或向同一会话输入。 |
| `pspilot_pty_close` | 关闭 Agent 的终端；已被用户接管的终端保持打开。 |

## 安装方式对照

| 方式 | 命令 | 说明 |
| --- | --- | --- |
| npm | `dsh plugin add dsh-pspilot` | 需要包已发布；0.3.x 上架 npm 后推荐。 |
| GitHub | `dsh plugin add github:Yuanzhou79/dsh-pspilot#v0.3.0` | 锁 tag 或 commit 最稳。 |
| Release tarball | [v0.3.0 附件](https://github.com/Yuanzhou79/dsh-pspilot/releases/download/v0.3.0/dsh-pspilot-0.3.0.tgz) | npm 发布前即可安装。 |
| 本地链接 | `dsh plugin add link:<path>` | 开发流程；改源码需要重组 + 刷新页面。 |
| Desktop 界面 | **插件 → 添加插件** | Desktop profile 由应用管理，优先走这里而不是手改 profile。 |

## 工作原理

这是一个标准 DSH bundle：Host 半注册 `/pspilot` 路由与 Agent 工具，Client 半是无依赖的浏览器模块，通过 Harness 的槽位系统渲染面板。插件不写磁盘；运行、活动与 PTY 屏幕都是有界内存。

```
浏览器  ── SSE /pspilot/events ──┐
                                 ├─ engine/runs.js       pwsh 子进程 + 有界流 + 编码探测
Agent 工具 ── Host /pspilot ─────┼─ engine/activity.js   订阅 session/event
                                 └─ engine/pty.js       terminalController.openForAgent
```

文件地图、SSE 事件表与安全边界见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)；完整行为与限制见 [`docs/USAGE.md`](docs/USAGE.md)。

## 安全与边界

这个插件会运行 PowerShell 脚本。这是它的用途，也因此需要说清信任边界：

- **只做显式接入。** 脚本运行的原因是用户接入了它，或 Agent 调用了 `pspilot_run`。没有监视器、没有启动钩子、不改 Profile。
- **与 Host 同权限。** 子进程继承 Host 环境，并受当前会话沙箱策略约束；PTY 走 Host 终端控制器，不是插件私开进程。
- **本地路由、经过鉴权。** 路由在 `/pspilot` 前缀下，由 Harness web 层鉴权（未登录请求 401）；写操作还要求同源。
- **只在内存。** 插件不把输出或活动写到磁盘。
- **按文本渲染。** 终端与工具输出以转义后的 React 文本子节点渲染，不当作 HTML。
- **已知限制。** 子进程 stdin 关闭，交互式脚本会一直等待；出于防误杀没有“终止任务”按钮；stdout/stderr 分开缓存，不保证精确交错；到达视图只覆盖页面连接期间收到的分段。

在共享机器上部署前请读 [`SECURITY.md`](SECURITY.md)。

## 兼容性

- Windows 10/11（PTY 固定 Windows PowerShell 5.1；运行任务用 `pwsh`，验证使用 PowerShell 7.7.0）。
- DeepSeek Harness `^0.2.3-alpha.2`。
- Node.js `>=20`。
- 无运行时依赖，无构建步骤。
- 非 ASCII 输出取决于宿主控制台代码页：代码页无法表示该文本时（例如 CP437/CP1252），PowerShell 会在插件拿到字节之前就把字符替换成 `?`。见[编码说明](docs/USAGE.md#limits)。

## 开发

```bash
npm run check          # Host 半与 Client 半语法检查
npm test               # 引擎测试（node:test），10 项
npm run test:prototype # 独立查看器原型，23 项
npm run verify         # 清单、locale、patch 与 loader id 一致性
npm run pack:check     # npm pack 试运行，确认发布文件清单
```

`prototype/` 保留引擎来源的独立查看器、PowerShell 5.1/7 对照案例，验收证据在 [`docs/evidence/`](docs/evidence/)。插件约定见 [`CONTRIBUTING.md`](CONTRIBUTING.md)。

## 免责声明

这是非官方社区插件，与 DeepSeek 无隶属或背书关系。"DeepSeek Harness" 仅作描述性使用。

## 许可证

[MIT](LICENSE) © 2026 Yuanzhou79
