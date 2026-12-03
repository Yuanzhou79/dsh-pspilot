> **Archived notes (v2 layout).** This document was written when the DSH plugin lived in `dsh-pspilot/` inside a prototype workspace. The plugin now lives at the repository root; current documentation is in [`../README.md`](../README.md) and [`../docs/USAGE.md`](../docs/USAGE.md). Paths below refer to the old layout and are kept as a historical record.

# PSPilot · PowerShell 实时运行（DeepSeek Harness 插件 + 独立原型）

本仓库现在以 **DeepSeek Harness（DSH）插件** 为主交付：在 Harness 左侧栏里增加一个 **PowerShell 实时运行** 面板，实时观看你显式接入的 PowerShell 脚本；同时提供 Agent 工具 `pspilot_run` / `pspilot_read`。面板按 **PowerShell 控制台** 绘制：窗口条、终端标签、`PS>` 运行卡、时间线、逐块到达记录与持久 PTY 实时屏幕。

> 插件已安装并在此 profile（`desktop`）中启用：包名 `@local/dsh-pspilot`，bundle 行 `pspilot`，入口 `include:pspilot`，当前运行状态 `active`。
> 交付前的独立查看器原型仍保留在仓库根目录（`src/`、`test/`、`scripts/`），作为本插件的引擎来源与自动化验收/证据工具。

---

## 一、DSH 插件（主交付）

### 位置与组成

| 部分 | 位置 |
| --- | --- |
| 插件包 | [`dsh-pspilot/`](dsh-pspilot/) |
| Host 半（路由、SSE、工具、运行引擎） | [`dsh-pspilot/index.js`](dsh-pspilot/index.js)、[`dsh-pspilot/engine/`](dsh-pspilot/engine/) |
| Client 半（主面板 + 侧边栏入口，React 单文件、无构建） | [`dsh-pspilot/client.js`](dsh-pspilot/client.js) |
| Bundle 补丁 / 元数据 / 详情 | [`cordis.patch.yml`](dsh-pspilot/cordis.patch.yml)、[`locale/`](dsh-pspilot/locale/)、[`docs/DETAIL.md`](dsh-pspilot/docs/DETAIL.md)、[`icon.svg`](dsh-pspilot/icon.svg) |

### 使用（最短路径）

1. 保持 Harness 页面打开，看左侧栏（面板列表）多出的 `>_` 图标，标签为 **PowerShell 实时运行**；
2. 点击图标 → 主区域打开面板；
3. 在表单里填 `.ps1` 绝对路径（相对路径按“工作目录”解析，工作目录缺省为用户主目录），可选填任务名，点 **接入并运行**；
4. 卡片先显示 `运行中`，stdout/stderr 分面板实时到达；结束后显示 **真实退出码**（无法判定时显示“退出状态未知”）；
5. 关闭面板/切换会话不会终止任务；点 **清除已结束** 清理卡片。

面板有三个终端标签——**运行任务**（默认打开：接入表单 + 实时输出）、**Agent 活动**（实时显示 Agent 输入与工具输出）和 **PTY 终端**（v2.0 持久 PowerShell 5.1 会话）：

- **Agent 活动 · 输入实时可见**：用户消息、Agent 的工具调用及参数（例如 `pwsh` 命令文本）在提交到会话时即出现；运行中的调用会显示“运行中”。
- **输出在工具返回时显示**：原生 `pwsh` 等前台工具**在命令结束时一次性返回输出**，所以面板里的输出是“完成即显示”，不是逐字流；需要逐字实时输出请用“手动接入”任务。
- 系统提醒类注入消息默认过滤（不显示在活动流中）；点 **清除活动** 清空记录。
- 该数据只存在内存（最多 200 条），不落盘。

### 界面：控制台风格（v3）

面板不再是一组通用卡片，而是按 PowerShell 交互端的信息结构重绘：

- **窗口条**：三色圆点、`PS` 标记、标题与宿主 shell 名；右侧是连接状态与输出编码。下面是信息行：一句话用途 + **监控时长 / 事件 / 任务** 三个等宽计数。
- **终端标签**：`01 运行任务`、`02 Agent 活动`、`03 PTY 终端`，带条数；正在产出的标签有脉冲圆点。
- **运行卡**：`PS>` + 任务名 + 脚本名 + 任务编号（可复制）+ 状态胶囊；事实行给出启动时刻、目录、PID、编码、耗时。
- **时间线**：启动 → 首个输出 → 最后输出 → 结束（运行中追加“现在”），显示相对偏移，悬停看绝对时刻。
- **输出双视图**：每个流可在 **文本**（等宽、自动跟随、可“回到底部”）与 **到达**（序号 / 偏移 / 时刻 / 字节 / 内容预览的逐段表）之间切换；流头显示字节上限、事件序号范围与分段数，并可复制输出。
- **Agent 记录**：序号栏 + 竖向轨迹线 + 工具名 / 类型 / 耗时 / 状态；长输入输出限高并可展开、复制；可按 全部 / 用户 / 工具 筛选。
- **PTY 控制台**：窗口条 + 事实胶囊（shell、目录、沙箱、PID、尺寸、打开时刻）+ 实时屏幕（运行中带光标、可回到底部）+ 按 `PS>` 记录呈现的命令历史。
- **可追踪性**：任务编号、全局事件序号、到达时刻与字节数、耗时、真实退出码、`$LASTEXITCODE`、丢弃段数与字节都直接显示；到达视图明确标注“只覆盖本页面连接期间收到的分段”。

### PTY 持久终端（v2.0 新增）

插件已接入 Host 的持久 PTY 通道（`terminalController.openForAgent`，与 Harness 自带终端面板同一路径）：

- **默认 shell 固定为 Windows PowerShell 5.1**（`powershell.exe`），并按当前会话沙箱策略启动；终端由 Agent 打开，一个 Agent 复用同一个终端。
- 工具：`pspilot_pty_open` / `pspilot_pty_exec` / `pspilot_pty_read` / `pspilot_pty_send` / `pspilot_pty_close`。
- 面板新增 **PTY 终端** 标签页：显示终端 shell/目录/沙箱/PID、**实时屏幕**与命令历史；命令输出在运行时持续推送到屏幕，结束后返回有界输出、`$?` 与 `$LASTEXITCODE`。
- 实测：同一终端在多次调用中复用同一 id；`1..10` 的逐秒输出实时到达；1.2–2.5 秒超时后 SIGINT 可恢复；`cmd /c exit 7` 被识别为失败且 `$LASTEXITCODE=7`；`exit` 后自动重开新终端；中文/空行/stderr 正常。
- 该终端是 **Agent 控制、面板只读**：用户可在面板观看，但不能在本插件面板里输入（如需交互，由 Agent 用 `pspilot_pty_send` 或调用 `pspilot_pty_read` 检查屏幕）。
- v2 开发期间 **所有 Agent 终端命令均由 PS5 执行**（PTY 就绪后全部走 `pspilot_pty_exec`）；PowerShell 7 仅作为对照实验的标注子进程。完整对照见 [PSPILOT-CASES-2.md](PSPILOT-CASES-2.md)。

Agent 也可以显式接入任务：

```text
pspilot_run  script=D:\work\demo.ps1  label=集成测试
pspilot_read taskId=t_xxxxxxxxxxxx
```

### 插件能力与边界（已验证）

- **只覆盖主动接入模式**：只观察通过本面板或 `pspilot_run` 工具接入的任务；**不观察**宿主原生终端里 Agent 直接执行的命令（如 `pwsh` 终端工具），不 Hook 终端、不改 Profile、不为每条终端命令增加工具/MCP 调用。
- **Agent 活动监控（新增）**：**运行任务** 是默认标签（面板名字与主操作都在这里）；**Agent 活动** 标签实时显示 Agent 收到的用户输入、发出的工具调用及参数（`pwsh` 调用即命令文本）、以及工具返回的输出。**输入在调用发起时即可见**（实测运行中的调用在完成前显示输入与“运行中”）；**原生前台工具的输出在命令结束时一次性返回**，因此输出是“完成即显示”，不是逐字流。系统提醒类注入消息默认过滤；最多保留 200 条，仅内存。
- **实时增量（手动接入任务）**：Host 用 `pwsh -File <脚本>` 子进程 + SSE 推送到面板，stdout/stderr 逐块到达。实测：脚本输出“第一段（此时进程仍在运行）”时任务状态为 `运行中`，数秒后进程退出。
- **stdout / stderr 分开**：面板两个独立输出区；宿主把两路混流时按实际到达归属显示，不伪称保留精确时间交错顺序。
- **真实退出码**：以子进程真实退出码为准。实测 `exit 23` 显示 23；正常结束显示 0。
- **编码**：启动时一次隐藏 `pwsh` 探针检测子进程重定向输出编码（本机 `gb2312`/CP936），按该编码流式解码，中文、空行、形如 HTML 的字符串均按原文显示。若脚本运行中途自行切换 `[Console]::OutputEncoding`，后续输出可能解码错误（尚未提供逐任务覆盖项）。
- **有界输出**：每条流默认 128 KiB，丢弃最旧内容并提示丢弃段数/字节数；页面仅保留最近约 200 KB。实测长输出：丢弃 2153 段 / 71 857 字节，仍保留尾部与 `END-OF-LONG-OUTPUT`。
- **断开不终止任务**：查看器断线只移除订阅者，不发信号；插件卸载也不会显式终止已接管的进程（捕获会停止）。
- **本地接口**：只注册在 Host 的 `/pspilot` 前缀下；Harness web 层统一鉴权，未登录请求返回 401（实测），写操作额外校验同源。无持久化，不写磁盘。
- **限制**：子进程 stdin 关闭（交互式命令会等待）；单次最多 20 个任务；脚本必须存在于运行主机上；**Agent 原生前台工具的输出不是逐字实时**（DSH 工具缓冲到命令结束才返回；逐字实时只用“手动接入”任务）；面板视觉细节需要在你已登录的 Harness 页面里目视核对（当前自动化环境无法登录浏览器）。

### 插件验证状态（实测）

| 验证项 | 结果 |
| --- | --- |
| 安装 | `install_bundle` → `application: applied`，profile 中 row `pspilot` active |
| Host 工具 | `pspilot_run` 启动真实脚本；`pspilot_read` 在任务运行中读到“第一段”；结束后读到退出码 0；`exit 23` 读回 23；编码脚本中文/空行/HTML 原文正确；v3 起回报 `目录` 与 `耗时`（实测 `目录 <user-home> · 退出码 0 · 耗时 3.12 s`） |
| 并发隔离 | A/B 两任务同时运行，输出标记互不混入，退出码 3 / 0 |
| 长输出 | 有界缓存触发并提示丢弃段数/字节数，尾部完整 |
| Agent 活动·输入实时 | 并行发起的慢 `pwsh` 命令与 `pspilot_agent_activity` 调用中，后者在自身完成前已显示输入与“运行中”；子 Agent 会话的用户输入也被捕获 |
| Agent 活动·输出 | 已完成的 `pwsh` 调用显示命令参数与输出；运行中的调用只显示输入，输出标记“尚未返回” |
| Agent 活动·过滤 | 系统提醒类注入（`<system-reminder>` 等）不进入活动流 |
| 单元/集成测试 | 插件 `node --test`：**10/10**（含目录元数据与任务上限 code）；根目录 `npm test`（原型 + 插件引擎）：**33/33** |
| 界面 v3 | `node --check client.js` 通过；中英文案 114/114 键对齐、无缺失；只用 Host 主题 token（脚本核对 14 个 token，本地 `--psp-mono` 变量除外）；未引入任何 Harness Client 包 |
| PTY 打开/复用 | `pspilot_pty_exec` 自动打开 `powershell.exe`（PS 5.1）；多次调用复用同一 terminal id；`pspilot_pty_open` 返回 shell/sandbox/cwd |
| PTY 实时/超时/退出 | 逐秒输出 10 行实时推送；超时返回部分输出+`timedOut` 且下次调用可恢复；`cmd /c exit 7` 记录失败/`$LASTEXITCODE=7`；`exit` 后重开新终端 |
| PTY 编码/错误 | 中文、空行、`[Console]::Error.WriteLine` 原文显示；cmdlet 错误返回 `success=false` |
| PTY 环境修复 | PS5 继承 PS7 `PSModulePath` 导致 Security 模块加载失败；插件注入 Windows PowerShell 原生模块路径后 `Get-ExecutionPolicy` 正常、进程级 Bypass 生效 |
| PS5/PS7 对照 | 重定向/Get-Content 编码、字节读取参数、curl、ternary、PSStyle、模块加载、原生命令引号、`-File` 退出码逐项对照（见 [PSPILOT-CASES-2.md](PSPILOT-CASES-2.md)） |
| Client 注册 | `cordis_inspect` 实时确认：`main` 槽 occupants 含 key `pspilot`；`sidebar.panellist` 含 id `pspilot`（order 20，active）；禁用插件后两处注册均消失，重新启用后恢复（注册随卸载正确清理） |
| 路由鉴权 | 未登录 loopback 请求 `GET /pspilot/state` → 401，确认路由存在且受 Harness 鉴权保护 |
| 视觉 | **未自动验证**：本环境没有可用的浏览器调试端点，无法截图；语法、主题 token、locale 键与槽位注册已核对。请在已登录页面刷新后点击侧栏图标，确认窗口条、终端标签、时间线与到达视图在浅色/深色主题下的显示 |

完整验证记录：[`evidence/plugin-verification.md`](evidence/plugin-verification.md)。

### 重新安装 / 更新插件

插件以本地链接方式安装在 profile 中（`link:<repo>\dsh-pspilot`）。修改源码后需要一次 profile 重组才会生效：在 **Plugins** 页面把 `PowerShell 实时运行` 关闭再打开，或让 Agent 调用 `plugin_manager`（`set_plugin`，entryId `include:pspilot`，`enabled: true`）。从零安装：把 `dsh-pspilot` 目录交给 **Plugins → Add plugin** 的本地目录安装，或让 Agent 执行 `plugin_manager` 的 `install_bundle`（target 为本目录）。

---

## 二、独立查看器原型（引擎来源 + 验收工具）

`src/` 下是纯 Node.js（零依赖）的独立查看器：同样的任务存储/编码/有界缓存/SSE/文本安全渲染，可在没有 DSH 的机器上单跑，也是本插件 Host 引擎的实现来源。

```powershell
# 演示：浏览器里看到“第一段”实时输出
node src/cli.mjs run scripts/demo-realtime.ps1 --open

# 只在终端看实时事件
node src/cli.mjs run scripts/demo-realtime.ps1 --print-events --keep-alive 0

# 自动化测试
npm test                 # 根目录：原型 23 项 + 插件引擎 10 项 = 33 项全通过
(cd dsh-pspilot; node --test)  # 仅插件引擎测试：10 项
node scripts/run-acceptance.mjs  # 生成 evidence/：JSONL 时间线 + 摘要 + 浏览器截图
```

原型验收（最近一次全绿）：真实时性（第一段→退出 2147ms，第一段到达时 running）、编码/转义、退出码 23、断开安全（600ms 后仍存活、自然退出 0）、并发隔离（3/0）、长输出截断（上限 4 KiB，保留 3590 B，丢弃 419 段/199 323 B）。证据与截图见 [`evidence/`](evidence/)：`acceptance-2026-11-30T15-09-14-356Z-summary.json`、`screenshots/2026-11-30T15-09-14-356Z/`。

**能力边界（独立原型同理）**：只覆盖主动接入模式；原生终端任务不覆盖；stdin 关闭；查看器断开不终止任务，但退出查看器进程会结束捕获。

---

## 三、架构前置验证（先做无副作用实验）

实验环境：Windows 10.0.26200、PowerShell **7.7.0 Core**、Node v24.14.0、zh-CN；Agent 终端命令由 `pwsh` 执行，未切换 Shell。

### 3.1 主动接入模式：已验证

[`probe/stream-probe.mjs`](probe/stream-probe.mjs) 用独立 Node 进程 `spawn` 一个 `pwsh -File` 子任务，实测时间线：`+0.091s` 启动 → `+0.870s` stdout 第一段 → `+2.370s` stdout 第二段 → `+2.502s` 退出码 7。结论：开始 / 增量输出 / 结束三类事件 + stdout/stderr 分离 + 真实退出码均可拿到，因此主动接入模式可做实时查看。

### 3.2 原生终端模式：未交付（无可复用入口）

| 观察手段 | 实测结论 |
| --- | --- |
| Agent 前台终端工具 | 命令结束后才返回完整输出，无增量句柄 |
| 宿主后台任务 | `1..10 \| ForEach-Object { "tick $_ …"; Start-Sleep -Milliseconds 1000 }` 后台运行，中途读到 tick 1–9 且 `running`：宿主内部有增量流，但它是该 Agent 显式后台化命令的运行时 API，外部查看器读不到，不是通用原生终端附着面 |
| `Get-Process pwsh` | 只证明进程存在（实测 3 个 pwsh 进程及启动时间），无输出 |
| 退出后读日志 | 只在启动时重定向文件才可回看，非实时 |

结论：插件只做主动接入模式，并在面板与文档中写明覆盖范围。

---

## 四、目录结构

```text
dsh-pspilot/        DSH 插件（主交付）
  index.js          Host：/pspilot 路由、SSE、pspilot_run / pspilot_read 工具
  engine/           编码探测、流式解码、有界缓存、pwsh 运行器
  client.js         Client：main 面板 + sidebar.panellist 图标、实时 UI
  locale/ icon.svg docs/  bundle 元数据与详情
src/                独立查看器原型（CLI + HTTP/SSE + viewer.html）
test/               原型测试（node:test）
scripts/            演示脚本、验收证据生成、无头浏览器截图
probe/              架构前置验证实验（流式/编码/PS5.1 对照）
evidence/           原型验收证据（JSONL / 摘要 / 截图）
PSPILOT-CASES.md    PSPilot 案例报告（6 条案例 + 正样本）
```

## 五、安全声明

未修改系统设置：没有改执行策略、注册表、PowerShell Profile，没有安装服务或 Hook 全部终端。插件只注册 Harness 内部路由与工具，运行任务由用户或 Agent 显式接入；输出按不可信纯文本渲染，仅保存在内存。
