# PSPilot 2.0 案例报告：Windows PowerShell 5.1 全程开发 + PS5/PS7 对照实验

- 采集时间：2026-11-30（America/Denver）
- 目标：把 PSPilot 接到 DeepSeek Harness 的 PTY / 持久终端通道；开发期间**所有 Agent 终端命令只使用 Windows PowerShell 5.1**，并同步记录 PS5 使用中遇到的问题，与 PowerShell 7 做对照。
- 运行环境：Windows 10.0.26200 / zh-CN；Windows PowerShell **5.1.26100.9818** Desktop；PowerShell **7.7.0** Core；DeepSeek Harness 0.2.3-alpha.2（Desktop profile）。
- 约束执行方式：
  - 前期引导命令通过 `powershell.exe -NoProfile -ExecutionPolicy Bypass ...` 执行，外层 DSH 工具只是启动器；
  - v2 的 `pspilot_pty_exec`/`pspilot_pty_open` 就绪后，**所有开发终端命令全部通过该工具在 Windows PowerShell 5.1 持久 PTY 中执行**；
  - PowerShell 7 **仅作为明确标注的对照子进程**被 PS5 启动（`pwsh -File`/`pwsh -Command`），不是 Agent 的终端。
- 证据目录：[`probe/v2/`](probe/v2/)（驱动脚本、实验体、对照输出）；插件 PTY 代码：[`dsh-pspilot/engine/pty.js`](dsh-pspilot/engine/pty.js)。

---

## 0. 结论先行

1. **PS5 能胜任本项目的交互/PTY 开发**：持久 PTY、逐行实时输出、超时中断、原生退出码、中文输出、脚本执行均验证通过。
2. **最大的 PS5 坑不是语法，而是环境继承**：DSH 宿主把为 PowerShell 7 配置的 `PSModulePath` 传给了 PS5 子进程，导致 PS5 尝试加载 PS7 的 `Microsoft.PowerShell.Security 7.0.0.0` 并失败，`Set-ExecutionPolicy` / `Get-ExecutionPolicy` 直接不可用。修复方式：给 PS5 PTY 显式设置 Windows PowerShell 原生模块路径（插件已实现）。
3. **第二大的坑是编码**：PS5 的 `>` / `Set-Content -Encoding UTF8` 默认写出 **UTF-16LE BOM / UTF-8 BOM**，而 PS7 写 UTF-8 无 BOM；PS5 的 `Get-Content` 默认按 ANSI 解码 UTF-8 无 BOM 文件，直接乱码。跨版本共享文本文件必须显式编码。
4. **第三大的坑是原生命令参数引号**：PS5 作为父进程向原生 exe 传入含双引号的 `-Command` 字符串时，引号会被剥离（PS7 默认保留）；这会让“从 PS5 调 pwsh/powershell 子进程执行带引号命令”悄悄变形。应使用 `-File`、脚本文件或 `-EncodedCommand`。
5. 对照结果：PS5 与 PS7 在 `-File` 的原生退出码传播上**一致**（`cmd /c exit 5` 两者都返回 0；`exit 7` 两者都返回 7）；差异集中在**编码、模块环境、参数传递、语言特性和错误文本本地化**。

---

## 1. 自然遇到的 PS5 问题

### CASE-2.01 PS5 文件写入编码与 PS7 不同：BOM / UTF-16LE

- 操作：在两个解释器中分别执行 `"中文ABC" > $file`，再用 `[IO.File]::ReadAllBytes` 看字节。
- 实测：

  ```text
  PS 5.1: A: redirect-bytes=16 first=FF second=FE
  PS 7:   A: redirect-bytes=11 first=E4 second=B8
  PS 5.1: A2: setcontent-bytes=8 first=EF second=BB   （Set-Content -Encoding UTF8）
  PS 7:   A2: setcontent-bytes=5 first=41 second=42   （无 BOM）
  ```

- 根因（已验证）：PS5 的 `>`/`Out-File` 默认 `Unicode`（UTF-16LE BOM）；`Set-Content -Encoding UTF8` 在 PS5 也带 BOM。PS7 默认 UTF-8 无 BOM。
- 影响：跨版本共享文件时，PS7 读到 BOM 可能显示 `﻿`；PS5 写出的 UTF-16 文件被当 UTF-8 解析会失败。
- PSPilot 介入点：**目标终端探测 + 编码写入 API**；本插件在 PTY 启动时显式设置 `$OutputEncoding`/`[Console]::OutputEncoding` 为 UTF-8，并把 PS5 相关脚本限制为 ASCII 源文件。

### CASE-2.02 PS5 读取 UTF-8 无 BOM 默认按 ANSI 解码 → 中文乱码

- 操作：PS5 用 .NET 写 UTF-8 无 BOM 文件（内容 `中文ABC`），再分别用两个解释器 `Get-Content -Raw`。
- 实测：

  ```text
  PS 5.1: B: get-content=[涓枃ABC]
  PS 7:   B: get-content=[中文ABC]
  ```

- 根因（已验证）：PS5 `Get-Content` 默认编码是 ANSI（本机 CP936），无 BOM 的 UTF-8 字节被按 GBK 解码；PS7 默认 UTF-8。
- 影响：读 UTF-8 配置/日志/JSON/脚本文件时中文系统性损坏，而且不报错。
- PSPilot 介入点：**目标终端探测**（先探测默认解码方式）+ Skill 提醒显式 `-Encoding UTF8`。

### CASE-2.03 PS5 原生命令参数里的双引号被剥离（PS7 不会）

- 操作：由各解释器调用**同一个解释器**的子进程，传入带引号的命令字符串：

  ```powershell
  $self = (Get-Process -Id $PID).Path
  & $self -NoProfile -Command '$v = "A B"; "v=$v"'
  ```

- 实测：

  ```text
  PS 5.1: K: quoted-call-exit=1  output=[... A : 术语 'A' ... v=$v ...]
  PS 7:   K: quoted-call-exit=0  output=[v=A B]
  PS 7:   L: native-arg-passing=Windows
  PS 5.1: L: native-arg-passing=absent
  ```

- 根因（已验证）：PS5 使用旧版原生参数拼接（无 `$PSNativeCommandArgumentPassing`），嵌入的双引号在向原生 exe 传递时被丢弃；PS7 默认 `Windows` 策略保留引号。
- 影响：从 PS5 调 `pwsh -Command "..."`、调 `node -e "..."`、调带空格路径/JSON 的命令时会在子进程里变成另一条命令。
- PSPilot 介入点：Skill 提醒 + 执行器建议 **用 `-File`/脚本/`-EncodedCommand`，避免嵌套 `-Command` 字符串**；这也是本阶段对照脚本改用 `.ps1` 文件驱动的原因。

### CASE-2.04 PS5 继承了 PS7 的 PSModulePath，模块加载失败、执行策略命令不可用

- 现象：在 PS5 PTY 首次启动时执行 `Set-ExecutionPolicy -Scope Process Bypass` 失败：

  ```text
  Set-ExecutionPolicy : 在模块“Microsoft.PowerShell.Security”中找到“Set-ExecutionPolicy”
  命令，但无法加载该模块。
  ```

  之后 `Get-ExecutionPolicy` 同样失败；`Get-Module -ListAvailable Microsoft.PowerShell.Security` 显示版本 **7.0.0.0**（这是 PS7 的模块版本）。
- 根因（已验证）：PS5 子进程继承的 `PSModulePath` 前几项是 PS7 路径：

  ```text
  C:\Users\<user>\Documents\PowerShell\Modules
  C:\Program Files\PowerShell\Modules
  c:\program files\windowsapps\microsoft.powershell_7.7.0.0_x64__...\Modules
  C:\Program Files\WindowsPowerShell\Modules
  C:\WINDOWS\system32\WindowsPowerShell\v1.0\Modules
  ```

  PS5 按此路径自动加载了 PS7 的 Security 模块 7.0.0.0，PS5 无法加载，于是相关命令全部失效。
- 修复（已实现于插件）：给 PS5 PTY 显式设置 Windows PowerShell 原生模块路径：
  `%USERPROFILE%\Documents\WindowsPowerShell\Modules;%ProgramFiles%\WindowsPowerShell\Modules;%SystemRoot%\System32\WindowsPowerShell\v1.0\Modules`。
  修复后实测：

  ```text
  PolicyList: Process=Bypass ... Effective: Bypass
  ```

- PSPilot 介入点：**目标终端探测**（父进程版本/模块路径）+ 启动环境清理；这是“从 Agent 宿主启动旧版 shell”最容易忽视的污染。

### CASE-2.05 PS5 与 PS7 的 API/语言面差异

| 检查 | PS 5.1 | PS 7.7 |
| --- | --- | --- |
| `ternary`（`$true ? "yes" : "no"`） | 解析错误 | 正常输出 `yes` |
| `$PSStyle` | 不存在 | 存在 |
| `curl` | **Alias**（→ Invoke-WebRequest） | **Application**（`C:\WINDOWS\system32\curl.exe`） |
| `Get-Content -AsByteStream` | 不支持 | 支持 |
| `Get-Content -Encoding Byte` | 支持 | 不支持 |
| `$PSNativeCommandArgumentPassing` | 不存在 | `Windows` |
| `Set-ExecutionPolicy -Scope Process` | 受 CASE-2.04 影响失败 | 正常 |

- 影响：同一段脚本/命令在 PS5 上可能“命令存在但类型完全不同”（curl 别名）或直接解析失败（ternary）；字节读取 API 的版本差异会让“读 PNG/二进制”脚本在另一版本报参数错误。
- PSPilot 介入点：Skill 提醒（版本相关等价物）+ 目标终端探测。

### CASE-2.06 错误消息本地化差异（同 zh-CN 系统）

- 实测：同一错误（`$v = A B`）由 PS5 子进程输出英文：

  ```text
  The term 'A' is not recognized as the name of a cmdlet...
  ```

  由 PS7 子进程输出中文：

  ```text
  术语 'A' 不会被识别为 cmdlet、函数、脚本文件...
  ```

- 影响：按错误文本做匹配/重试逻辑的 Agent 脚本在不同版本上会失效。
- PSPilot 介入点：Skill 提醒按错误码/异常类型判断，不要依赖本地化文本。

### CASE-2.07 终端控制器启动参数只带 `-NoLogo`，PS5 会加载 Profile

- 现象：通过 `terminalController.openForAgent` 打开的 PS5 PTY，实际启动参数由 shell profile 决定为 `-NoLogo`（不是 `-NoProfile`），`$PROFILE` 指向 `...\WindowsPowerShell\Microsoft.PowerShell_profile.ps1`。
- 影响：PS5 的 profile 可能改变提示符、别名、函数，导致“同一命令在 PTY 与 `pwsh` 工具中行为不同”；若 profile 报错还会污染启动屏幕。
- PSPilot 处理：PTY 启动后统一注入 `function global:prompt { "PSPILOT> " }`、设置 UTF-8 输出、设置进程级 Bypass，保证可解析；profile 本身仍会执行，Agent 应把 PTY 视为“带 profile 的交互终端”。

### CASE-2.08 外层 DSH 工具是 pwsh 7，任务却要求 PS5（开发流程问题）

- 现象：Agent 的 `pwsh` 工具固定启动 PowerShell 7；要“全程只用 PS5”，需要额外启动 `powershell.exe`，于是出现“外层 PS7 解析 → 内层 PS5 执行”的双层引号/编码问题（CASE-2.03 的直接诱因）。
- 处理：v2 的 PTY 工具就绪后，所有命令改由 PS5 PTY 直接键入执行，不再经过双层 `-Command`；复杂实验写入 ASCII `.ps1` 由 PS5 `-File` 运行。
- PSPilot 介入点：这是“宿主与目标终端版本不一致”的通用问题，建议 Skill 在启动子进程前显式检查父/子 shell 版本。

---

## 2. 对照实验汇总（同一实验体，分别由 PS5/PS7 运行）

实验体：[`probe/v2/probe-body.ps1`](probe/v2/probe-body.ps1)；驱动：[`probe/v2/run-compare.ps1`](probe/v2/run-compare.ps1)（由 PS5 启动，PS7 为对照子进程）。

| 编号 | 实验 | PS 5.1 结果 | PS 7.7 结果 | 差异 |
| --- | --- | --- | --- | --- |
| A | `>` 重定向字节 | 16 字节，`FF FE`（UTF-16LE BOM） | 11 字节，`E4 B8`（UTF-8） | **是** |
| A2 | `Set-Content -Encoding UTF8` | 8 字节，`EF BB`（UTF-8 BOM） | 5 字节，`41 42`（ASCII/UTF-8 无 BOM） | **是** |
| B | 读 UTF-8 无 BOM | `涓枃ABC`（ANSI 误解码） | `中文ABC` | **是** |
| B2/B3 | 字节读取参数 | `-AsByteStream` 失败，`-Encoding Byte` 正常 | 反之 | **是** |
| C | `curl` 解析 | Alias | Application（curl.exe） | **是** |
| D | `? :` 三元 | 解析错误 | `yes` | **是** |
| E | `$PSStyle` | False | True | **是** |
| F | `Set-ExecutionPolicy -Scope Process` | 模块加载失败 | 成功 | **是**（环境继承） |
| G | 执行策略列表 | 命令不可用 | `LocalMachine=RemoteSigned, Process=Bypass` | **是** |
| H | `-File` 退出码：`cmd /c exit 5` | 0 | 0 | 否（两者都吞） |
| H | `-File` 退出码：`exit 7` | 7 | 7 | 否 |
| I | `ConvertTo-Json` 嵌套 | `{"a":{"b":{"c":1}}}` | 相同 | 否 |
| J | Security 模块版本 | 7.0.0.0（但 PS5 加载失败） | 7.0.0.0（可加载） | **是** |
| K | 原生命令引号传递 | 引号被剥离、命令失败 | 保留、`v=A B` | **是** |
| L | 原生参数传递策略 | 变量不存在 | `Windows` | **是** |

> 注：H 的 `-Command "& script"` 经 `-EncodedCommand` 调用时两者均返回 1，与 `-File` 的 7 不同；该路径尚未单独定因，未作为可靠对照结论使用。

---

## 3. 正样本对照（PS5 上实际一次成功、可直接执行）

1. 读取自身版本（PS5 PTY 内）：

   ```powershell
   $PSVersionTable.PSVersion.ToString(); $PSVersionTable.PSEdition
   ```

   实测输出 `5.1.26100.9818` / `Desktop`。

2. 中文与错误流：

   ```powershell
   "中文第一行"; ""; [Console]::Error.WriteLine("错误流：测试"); "结束"
   ```

   中文、空行、错误流均按原文显示（插件 PTY 已设置 UTF-8 输出）。

3. 原生退出码：

   ```powershell
   cmd /c exit 7
   ```

   插件记录 `success=false`、`$LASTEXITCODE=7`；下一条 cmdlet 前的 `$LASTEXITCODE` 已被重置。

4. 执行策略修复后直接运行脚本：

   ```powershell
   & "<repo>\probe\v2\pty-script-ok.ps1"
   ```

   输出 `script-ok 5.1.26100.9818 Desktop`。

5. 用 PS5 驱动 PS7 对照实验：

   ```powershell
   & "C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" `
     -NoProfile -ExecutionPolicy Bypass -File "<repo>\probe\v2\run-compare.ps1"
   ```

   一次成功输出 12 项对照结果。

---

## 4. 对 PSPilot 的产品含义（按优先级）

1. **启动子进程/终端前显式声明目标 shell 版本与模块路径**（CASE-2.04）：这比“语法检查”更早、更致命。
2. **文件 I/O 必须带显式编码**（CASE-2.01/02）：PS5 的默认值会静默损坏中文；探测目标终端后应选择显式编码。
3. **避免用字符串拼原生命令行**（CASE-2.03）：优先 `-File`、脚本、`-EncodedCommand`，或改用 PTY 直接键入。
4. **不要依赖错误文本本地化与命令类型**（CASE-2.05/06）：用错误码/异常类型；`curl` 这类名字在不同版本类型完全不同。
5. 以上问题在 PSPilot 2.0 中已部分内建：PTY 环境清理、UTF-8 输出、执行策略、完成标记与 `$LASTEXITCODE` 重置。
