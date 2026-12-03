# PSPilot DSH 插件验证记录

- 时间：2026-11-30
- 运行环境：DeepSeek Harness `0.2.3-alpha.2`（Desktop，profile `desktop`）、Windows 10.0.26200、PowerShell 7.7.0 Core、Node v24.14.0、zh-CN
- 插件：`@local/dsh-pspilot` v0.1.0，bundle 行 `pspilot`，entryId `include:pspilot`，本地链接目录 `<repo>\dsh-pspilot`

## 1. 安装与激活

`plugin_manager install_bundle` → `application: "applied"`；`list_plugins` 中 `include:pspilot` 为 `enabled: true, fiberPhase: "active"`；`list_bundles` 中 `@local/dsh-pspilot` 为 `availability: "profile", enabled: true, installed: true`，source 为 `link:<repo>\dsh-pspilot`。

## 2. Client 注册（运行中的页面，经 cordis_inspect）

- `main` 槽 occupants 包含：`{ "key": "pspilot", "active": true }`
- `sidebar.panellist` 槽 occupants 包含：`{ "id": "pspilot", "order": 20, "active": true }`
- 插件禁用后再次检查：`main` 与 `sidebar.panellist` 中的 `pspilot` occupant 均消失；重新启用后重新出现（说明注册随插件卸载被正确移除）。
- 说明：cordis_inspect 的 occupant `registrant` 显示为 client runtime 的 `zE`，不是包名；这不影响入口 id 与 active 状态，但说明注册归属显示到运行时层。

## 3. Host 工具（真实 pwsh 任务）

| 验证 | 输入 | 实际结果 |
| --- | --- | --- |
| 实时增量 | `pspilot_run` 接入 `scripts/demo-realtime-slow.ps1` | 返回任务 `t_5b89d13132f0`；运行中调用 `pspilot_read` 读到 `第一段（此时进程仍在运行）`，状态 `运行中` |
| 退出码 0 | 同上，约 10s 后读取 | `退出码 0`，stdout 含两段 |
| 退出码 23 | `scripts/demo-exit.ps1` | `退出码 23`，stdout `即将以退出码 23 退出` |
| 编码/空行/转义 | `scripts/demo-encoding.ps1` | 中文正常；空行保留；`<b>…</b>`、`<script>alert('x')</script>`、引号/方括号/反斜杠均按原文 |
| 长输出截断 | `scripts/demo-long.ps1`，`pspilot_read maxChars=800` | 提示 `stdout 有界缓存已截断：丢弃 2153 段 / 71857 字节`；尾部含 `END-OF-LONG-OUTPUT` |
| 并发隔离 | A/B 两个脚本同时接入 | A 退出码 3、B 退出码 0；A 只有 `任务A：`、B 只有 `任务B：` |
| 相对路径 | `script=scripts/demo-exit.ps1` + `cwd=<repo>` | 正常接入，退出码 23 |
| 不存在脚本 | `script=...\missing-file.ps1` | 工具报错 `无法读取脚本 …（ENOENT）` |

编码探测结果：`gb2312` / cp936 / PowerShell 7.7.0 / zh-CN。

## 4. Host 路由与鉴权

未登录 fetch `http://127.0.0.1:61038/pspilot/state` → HTTP **401**（Harness web 层统一鉴权）。这说明 `/pspilot` 路由已注册且受宿主鉴权保护；未使用本地 shell 绕过鉴权读取输出。已登录页面中的 fetch/EventSource 走同一鉴权 Cookie，但本次自动化环境无法登录浏览器，未做页面级端到端取数验证。

## 5. 浏览器 / 视觉验证

**未完成**：Harness 页面需要登录 token（未读取用户凭据）。因此未截图、未目视核对面板布局/主题。已确认的是：
- Client 模块已被运行中的页面加载（slot occupants active）；
- 无 JS 语法错误（`node --check`）；
- 失败时由面板内 ErrorBoundary 显示兜底文案，而不是空白。

## 5b. Agent 活动监控验证（新增）

来源：Host 订阅 DSH `session/event`（`user/message`、`tool/call`、`tool/result`），经 `pspilot_agent_activity` 工具与面板“Agent 活动”标签展示。

| 验证 | 实际结果 |
| --- | --- |
| 输入在完成前可见 | 并行发起 `pwsh`（`Start-Sleep -Seconds 2`）与 `pspilot_agent_activity`；后者在自身尚未返回时，快照中已出现它自己的调用条目：输入 `{"limit":4}`、状态 **运行中**、输出“尚未返回” |
| 已完成输出可见 | 同一快照中 `pwsh` 条目为 **完成**，输入为完整命令与参数，输出为 `activity-live-check` |
| 用户输入捕获 | 子 Agent 会话的用户消息被捕获为 **用户输入** 条目（例如 `Agent lead sent a message: Reply with exactly OK...`），会话 id 为另一个 session |
| 系统提醒过滤 | 子 Agent 注入的 `<system-reminder>`、时间/环境提示、子 Agent 完成通知未出现在活动流；只保留真实 prompt 与工具活动 |
| 清理 | 面板“清除活动”对应 `POST /pspilot/agent/clear`；Host 清空并广播 `agent-cleared` |
| 边界 | 原生前台 `pwsh` 工具的输出在命令结束时一次性返回；运行中的调用只能看到输入与“运行中”，**没有逐字输出**；逐字输出仅对插件“手动接入”任务成立 |

## 6. UX 复审与修复（静态复审，无浏览器）

按交付要求通过 subagent 做了一次 UI/UX 复审。复审发现并已在插件中修复：

1. 运行中接入的任务触发截断时，页面横幅的“缓存上限”会显示 `0 B`：Host 的 `truncated` 事件现在携带 `maxBytes`，Client 以 `event.maxBytes ?? snapshot.limits.maxBytesPerStream` 兜底。
2. 错误只挤在一个不换行的状态胶囊里、且错误横幅是死代码：状态胶囊改为短文案“状态未知”，长错误统一进入可换行的横幅。
3. 每个 chunk 都重渲染所有任务（长输出下 DOM 过重）：任务卡片改为 `React.memo`，页面单流保留上限从 20 万字符降到 6 万字符，并复用 `clientTrimmed` 提示。
4. 其他小修：截断横幅单位修正（不再出现 “KiB 字节”）、接入成功后立即用 POST 响应合并卡片、达到任务上限时禁用提交并提示、仅在存在已结束任务时显示“清除已结束”、连接状态 `role="status"`。

这些修改已通过语法检查、插件引擎测试（3/3）与 profile 重组后的 slot 注册复核；浏览器像素级效果仍属未验证项。

## 7. 用户反馈修复：主面板无法滚动查看历史

用户反馈：观看实时任务时无法滚动查看之前的任务。

- 推测根因：Host 给 `main` 面板的容器是限高的（其他插件页面用 `height:100%; min-height:0` 的 flex 容器），而 PSPilot 的 `.pspilot-page` 只有 `min-height:100%`、没有自己的滚动条，内容超过视口时被宿主容器裁剪，无法滚动。
- 修复：`.pspilot-page` 改为独立滚动容器：`height:100%; min-height:0; overflow-y:auto; overscroll-behavior:contain`，并加上 Harness 的 `--dsh-frame-top-clearance` 顶部安全区；窄屏 padding 同步调整。实时输出仍只滚动各自的 `<pre>`，不会强制整页到底部。
- 状态：代码已修改、语法检查通过、profile 已重组；**滚动效果需要用户在已登录页面目视确认**（自动化环境无法登录页面）。

## 8. 未验证项（明确列出）

- 点击侧栏图标后面板的实际像素布局、暗/亮主题对比度、重复内边距；
- 登录态下 `/pspilot/state`、`/pspilot/events`（SSE）的完整链路（已登录页面取数）；
- 浏览器端 locale 切换时标签文字更新；
- 相对路径 `pspilot/events` 在非根路径部署下的解析（当前 GUI URL 为根路径 `http://127.0.0.1:61038/`，推断可行，未实测）；
- 修复后主面板的滚动行为（需用户目视确认）。

## 9. v2.0 PTY 持久终端验证（新增）

- 插件版本 `0.2.0`；通道为 Host `terminalController.openForAgent`，shell 固定 `powershell.exe`（Windows PowerShell 5.1），按当前会话 `sandboxPolicy` 启动。
- 工具 schema 实时更新：`pspilot_pty_open/exec/read/send/close`。
- 打开：`pspilot_pty_open` 返回 shell `C:\WINDOWS\System32\WindowsPowerShell\v1.0\powershell.EXE`、sandbox `danger-full-access`、cwd 正确。
- 复用：多次 `pspilot_pty_exec` 在同一个终端 id 上执行（例如 `c43905ea-16d1-4721-bc12-d656eddd8e0a`），确认持久会话。
- 实时：`1..10` 逐秒输出的命令运行约 10 秒，运行期间插件按行向面板推送，完成后返回全部 10 行。
- 超时：`timeoutMs=1200/2500` 的 10 秒命令返回 `timedOut=true` 与部分输出；发送 SIGINT 后，同一终端继续执行下一条命令成功。
- 退出码：`cmd /c exit 7` 返回 `success=false`、`$LASTEXITCODE=7`；下一条命令执行前 `$LASTEXITCODE` 已重置。
- 会话退出：`exit` 后结果 `waitReason=session_exit`；下一次调用自动打开新 terminal id（`a0eec...` → `2f9ef...`）。
- 编码/错误：中文、空行、`[Console]::Error.WriteLine` 原文显示；`Get-Item` 不存在的错误返回 `success=false`。
- 环境修复：PS5 继承 PS7 `PSModulePath` 导致 Security 模块 7.0.0.0 加载失败、`Set-ExecutionPolicy`/`Get-ExecutionPolicy` 不可用；插件注入 Windows PowerShell 原生模块路径后 `Get-ExecutionPolicy -List` 正常、`Process=Bypass`，可直接 `& .ps1` 运行脚本。
- 自动化测试：`dsh-pspilot` `node --test` **8/8**（新增 PtyStore 2 项）。
- 未验证：PTY 标签页的像素级效果（需要用户在已登录页面确认）。

## 10. PS5 / PS7 对照实验（v2.0 双任务）

- 方式：所有 Agent 终端命令由 PS5 执行（PTY 就绪后全部走 `pspilot_pty_exec`）；PS7 只作为明确标注的对照子进程；脚本见 `probe/v2/`。
- 重定向编码：PS5 `>` 输出 UTF-16LE BOM（16 字节，`FF FE`）；PS7 UTF-8 无 BOM（11 字节，`E4 B8`）。
- `Set-Content -Encoding UTF8`：PS5 带 BOM；PS7 无 BOM。
- 读 UTF-8 无 BOM：PS5 默认 ANSI → `涓枃ABC`；PS7 → `中文ABC`。
- 字节读取：PS5 支持 `-Encoding Byte`、不支持 `-AsByteStream`；PS7 相反。
- `curl`：PS5 Alias；PS7 Application（`C:\WINDOWS\system32\curl.exe`）。
- ternary / `$PSStyle` / `$PSNativeCommandArgumentPassing`：PS5 无，PS7 有。
- `Set-ExecutionPolicy -Scope Process`：PS5 因模块加载失败，PS7 成功；根因是 PS7 `PSModulePath` 污染。
- 原生命令引号：PS5 父进程剥离嵌入双引号（子进程收到 `A B` 无引号而失败）；PS7 父进程保留（`v=A B`）。
- `-File` 退出码：`cmd /c exit 5` 两者均 0；`exit 7` 两者均 7。
- 完整 12 项对照、根因与正样本见工作区 `PSPILOT-CASES-2.md`。

## 11. 界面 v3：控制台风格改版（2026-12-02）

- 目标：外观美化、可读性、可追踪性，参考 PowerShell 交互端（窗口条、终端标签、`PS>` 提示符、时间线、逐段到达记录、PTY 桌面窗口）。
- 设计：`client.js` 重绘为窗口条（三色圆点 + `PS` 标记 + 连接/编码状态）、终端标签（`01/02/03` + 计数 + 运行脉冲）、运行卡（`PS>` + 脚本 + 任务号 + 状态胶囊 + 事实行 + 时间线 + 双视图流）、Agent 记录（序号栏 + 轨迹线 + 耗时 + 筛选）、PTY 控制台（窗口条 + 事实胶囊 + 实时屏幕 + `PS>` 命令历史）。
- 可追踪字段：任务号、事件序号范围（含快照 `~` 前缀）、到达偏移/时刻/字节、耗时、真实退出码、`$LASTEXITCODE`、丢弃段数与字节、监控时长与页面事件计数。
- Host 补充：运行存储新增 `cwd` 元数据（`/pspilot/runs` 与 `pspilot_read` 回报目录与耗时）；任务上限错误带稳定 `code: task-limit`，英文界面不再显示中文错误；`pspilot_agent_activity` 文本增加序号、耗时与退出码。
- 校验（PS 7.7 / zh-CN，命令按 `-LiteralPath` 引用含空格路径并检查 `$LASTEXITCODE`）：
  - `node --check client.js` / `index.js` / `engine/runs.js` 通过。
  - `dsh-pspilot` `node --test` **10/10**（新增目录元数据、任务上限 code 两项）；根目录 `npm test` **33/33**。
  - 主题 token 脚本核对：仅使用 Host 的 14 个 token 与本地 `--psp-mono` 变量；无自定义颜色泄漏；未引入 Harness Client 包。
  - locale：中英文各 116 键，无缺失、无重复、无单侧键。
  - 实时运行：`demo-exit.ps1` 接入后 `pspilot_read` 回报 `目录 <repo> · 退出码 23 · 耗时 1.25 s`；`demo-realtime.ps1` 回报 `耗时 3.12 s`。
  - 槽位：`main` occupant `pspilot` 与 `sidebar.panellist` id `pspilot`（order 20）在禁用/启用后重新注册并 active。
  - UI/UX 评审：一个子 Agent 按可发现性、主流程、反馈、一致性、可访问性审查源码；阻断项（默认标签、双圆点、状态色文字、复制/清除失败反馈、标签页语义、9.5px 中文、监控时长冻结、英文界面中文泄漏）已修复。
- 未验证：像素级布局、浅色/深色对比度与登录态下的实际取数——本环境无可用的浏览器调试端点；需在已登录页面刷新后目视确认。
