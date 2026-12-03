# PSPilot 案例报告 · PowerShell 实时运行查看器开发过程

采集时间：2026-11-30。报告只记录**开发过程中实际发生**的摩擦，以及**为验收/对照而主动构造**且已实测的复现。所有路径、仓库名与业务内容已脱敏为占位（`<workspace>` 等），但保留触发问题的字符特征（中文、空格、方括号、单双引号）。

## 0. 采集环境与责任边界

| 项目 | 值 |
| --- | --- |
| OS | Windows 10.0.26200（`[System.Environment]::OSVersion.VersionString`） |
| Agent 终端 Shell | PowerShell **7.7.0 Core**（`pwsh.exe`，Microsoft Store 安装；`PSEdition=Core`） |
| 区域/代码页 | zh-CN；隐藏子进程 ANSI 代码页 936、`[Console]::OutputEncoding.WebName = gb2312` |
| Node.js | v24.14.0（仅作为被 PowerShell 调用的外部程序） |
| 对照 Shell | Windows PowerShell 5.1.26100.9818（Desktop，`C:\WINDOWS\System32\WindowsPowerShell\v1.0\powershell.exe`） |
| 切换记录 | **未切换 Shell**。本报告所有 Agent 终端命令均由上述 `pwsh` 7.7.0 执行；仅在对照实验中用 Node 子进程调用了 `pwsh` 与 `powershell.exe`，这不属于切换 Shell。 |
| 未验证环境 | Git Bash、WSL、Windows PowerShell 5.1 以外的旧版本（均未安装/未测试，不作推断） |

严格区分责任：以下案例均能定位到**PowerShell / 目标终端**层面的机制；与 PowerShell 无关的阻碍单列在 [第 4 节](#4-非-powershell-责任的观察避免误归因)，不计入 PSPilot 案例数。

补充口径：本次所有案例均**未改错目标**（没有误删/误改文件、没有把命令发到错误路径）；除明确标注的实测毫秒数外，单条案例的耗时/重试成本没有可靠计时，因此按“未测”处理，不估算耗时、Token 或成功率。

---

## 1. 开发中自然遇到

### CASE-01 子进程 `pwsh` 重定向输出不是 UTF-8，按 UTF-8 解码整段乱码

- **案例性质**：开发中自然遇到
- **实际环境**：Windows 10.0.26200；`pwsh` 7.7.0 Core；zh-CN；Node 24.14.0 以 `spawn(..., { windowsHide: true })` 启动子进程
- **当时要完成的动作**：为实时查看器写最小数据源探针：Node 捕获 `pwsh -File` 子任务的 stdout/stderr 增量字节并按 UTF-8 解码。
- **原始命令**（子进程命令与解码方式）：

  ```js
  spawn('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', 'probe/enc-default.ps1'],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  // 收到数据后：
  buf.toString('utf8')
  ```

  脚本内容含：`Write-Output "默认编码 中文 ABC"`、`[Console]::Error.WriteLine("stderr 中文 一行")`、`exit 7`。
- **预期结果**：中文正常显示，退出码 7。
- **实际结果**：中文变成 `Ĭ�ϱ��� ���� ABC`、`stderr ���� һ��` 等乱码；同一批字节用 `new TextDecoder('gbk')` 解码得到正确中文；退出码 7 正常。子进程探测显示 `[Console]::OutputEncoding.WebName = gb2312`（CodePage 936）。同一脚本在**不带** `windowsHide`、继承控制台（`[Console]::OutputEncoding = utf-8`，本会话控件台 CP=65001）时输出的是 UTF-8 字节。
- **如何发现异常**：`“默认编码 中文 ABC”` 的 UTF-8 预期是 25 字节，实际 `rawLen=19`（GBK 每汉字 2 字节），字节数对不上；再用 GBK 解码复核。
- **对任务的具体影响**：额外终端调用约 5 次（均为对照探针：流式捕获、编码机制 A/B/C 对照、隐藏/非隐藏对照、stderr 探针）；重试 2 轮（先怀疑解码，后确认是写入端编码）。计时未测。
- **根因及依据**：**已验证**。Windows 上 `pwsh` 子进程被重定向时按 `[Console]::OutputEncoding` 写字节；无控制台的隐藏子进程回退到系统 ANSI 代码页（936），不是 UTF-8。依据：子进程自报 `gb2312`；同一脚本换继承 UTF-8 控制台后字节为 UTF-8；两套解码对照。
- **最小修复**：查看器启动时用**一次隐藏 pwsh 探针**读取 `[Console]::OutputEncoding.WebName`，用对应 `TextDecoder` 做流式解码（本插件做法）；或让脚本自行 `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)`，然后以 `--child-encoding utf-8` 启动查看器。验证：中文输出与脚本字面量逐字一致、无 `�`。
- **PSPilot 最合适的介入点**：**目标终端探测**（启动子进程前/首次输出时识别代码页），配合 Skill 提醒“Windows 重定向输出不保证 UTF-8”。
- **相似但应放行的命令**：

  ```powershell
  pwsh -NoProfile -Command '$PSVersionTable.PSVersion.ToString()'
  ```

  输出全是 ASCII，任何代码页下都一致，不需要也不应触发“编码不确定”警告。

---

### CASE-02 用 `pwsh -Command "& <脚本>"` 包装后，脚本里的 `exit N` 被吞成退出码 0

- **案例性质**：开发中自然遇到（在尝试用包装方式注入 UTF-8 编码时触发）
- **实际环境**：同 CASE-01
- **当时要完成的动作**：在不改用户脚本的前提下，让子进程输出 UTF-8：用 `-Command` 先设置 `[Console]::OutputEncoding`，再 `&` 调用目标脚本。
- **原始命令**：

  ```powershell
  pwsh -NoLogo -NoProfile -NonInteractive -Command "& { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & 'probe/enc-default.ps1' }"
  ```

  对照：`pwsh -NoLogo -NoProfile -NonInteractive -File probe/enc-default.ps1`（脚本末尾 `exit 7`）
- **预期结果**：输出 UTF-8 中文，退出码 7。
- **实际结果**：中文正确了，但进程退出码是 **0**；同一脚本直接 `-File` 时为 **7**。包装器内部还能打印出 `wrapper-saw-LASTEXITCODE=7`，说明 `exit` 只结束了被调用脚本、外层继续执行到正常结束。
- **如何发现异常**：探针脚本同时打印子进程 `exitCode`；A（`-File`）与 B（`-Command &`）的退出码对照不一致。
- **对任务的具体影响**：额外对照运行 2 次；最终放弃包装注入方案（改回直接 `-File` + 解码检测），避免改变用户任务的退出码语义。计时未测。
- **根因及依据**：**已验证**。`-Command` 中 `&` 调用 `.ps1` 时，`exit` 结束被调用脚本并把值写入 `$LASTEXITCODE`，外层命令继续执行并以 0 结束；`-File` 时脚本本身是进程入口，`exit` 直接决定进程退出码。依据：B 输出 `wrapper-saw-LASTEXITCODE=7` 但进程 `exit=0`；A 直接 `-File` 为 7。
- **最小修复**：需要保留退出码时不要用 `-Command "& script"` 包裹；本插件直接 `pwsh -File <脚本>` 并读取真实进程退出码。若确需包装，至少要 `exit $LASTEXITCODE` 并在文档中说明语义变化。
- **PSPilot 最合适的介入点**：**执行后诊断**（退出码 0 但脚本内出现 `exit N` 语义标记时提示）+ AST/Token 检查（识别 `-Command` 包装脚本的模式）。
- **相似但应放行的命令**：

  ```powershell
  pwsh -NoProfile -Command 'Get-Process pwsh | Measure-Object | Select-Object -ExpandProperty Count'
  ```

  纯查询管道，没有脚本 `exit` 语义；包装与不包装退出码都应为 0，不应误报。

---

### CASE-03 `pwsh -File` 不把“脚本内最后一条原生命令失败”传递为进程退出码

- **案例性质**：开发中自然遇到（为评估包装器语义做的对照实验）
- **实际环境**：同 CASE-01
- **当时要完成的动作**：确认“包装后的退出码”能否等同于直接运行脚本；用一个末尾执行 `cmd /c exit 5` 但自身正常结束的脚本做对照。
- **原始命令**：

  ```powershell
  pwsh -NoLogo -NoProfile -NonInteractive -File probe/t-native-fail.ps1
  ```

  脚本：`Write-Output "t-native-fail start"; cmd /c exit 5; Write-Output "t-native-fail end"`
  对照：`pwsh … -File probe/t-exit.ps1`（脚本 `exit 23`）
- **预期结果**：按“最后一条命令失败即失败”的直觉，应为 5。
- **实际结果**：退出码 **0**；而 `exit 23` 的脚本为 **23**。
- **如何发现异常**：三个脚本（tail 失败、正常、`exit 23`）直接 `-File` 对照；另用包装器验证 `$LASTEXITCODE` 与进程退出码不是一回事。
- **对任务的具体影响**：额外对照运行 3 次；直接决定了本插件“以真实进程退出码为准、不用 `$LASTEXITCODE` 推断”的设计。计时未测。
- **根因及依据**：**已验证**。PowerShell 进程退出码来自脚本顶层 `exit`（或 `-Command` 的最后结果），不自动采用 `$LASTEXITCODE`。依据：直接 `-File` 三组对照；`cmd /c exit 5` 后再输出，进程仍为 0。
- **最小修复**：需要严格状态时显式断言，例如在脚本末尾写：

  ```powershell
  cmd /c exit 5
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  ```

  验证：重新运行后进程退出码为 5。查看器侧则直接展示真实退出码，不做猜测。
- **PSPilot 最合适的介入点**：**Skill 提醒**（写“严格失败”脚本时显式传播 `$LASTEXITCODE`）；不应把这种正常语义直接报成静默失败。
- **相似但应放行的命令**：

  ```powershell
  pwsh -File scripts/demo-exit.ps1; "last=$LASTEXITCODE"
  ```

  脚本本身 `exit 23`，`$LASTEXITCODE` 也应为 23；这是正确用法，不能因为“脚本内出现原生命令”就一律警告。

---

### CASE-04 空目录 `Get-ChildItem -Force` 无输出且退出码 0，需要额外验证才能确认“成功但为空”

- **案例性质**：开发中自然遇到
- **实际环境**：同 CASE-01；`<workspace>` 为空目录（路径本身含空格：`D:\...\<workspace with space>`）
- **当时要完成的动作**：开工前确认工作区是否已有仓库文件/约定。
- **原始命令**：

  ```powershell
  Get-ChildItem -Force | Select-Object Mode,Length,Name | Format-Table -AutoSize
  ```

- **预期结果**：列出文件；或在空目录时给出可辨识的信号。
- **实际结果**：**完全无输出**，退出码 0（宿主工具展示为 `(no output)`），无法从输出区分“目录为空”和“命令没生效/被吞掉”。
- **如何发现异常**：随后用写入探针文件与 glob 查询确认工作区确实为空；也就是说前一条命令本身没有错，但“空输出”不足以自证。
- **对任务的具体影响**：额外 2 次验证调用（写探针、路径查询）。计时未测。
- **根因及依据**：**已验证**。`Get-ChildItem` 对空目录不产生输出对象，管道到 `Format-Table` 后也没有标题/空表提示；PowerShell 退出码不因“无结果”而改变。
- **最小修复**：让“空”变成显式断言：

  ```powershell
  $items = @(Get-ChildItem -Force)
  "count=$($items.Count)"
  if ($items.Count -eq 0) { "目录为空" }
  ```

  验证：输出 `count=0` 与 `目录为空`。
- **PSPilot 最合适的介入点**：**执行后诊断**（零输出 + 0 退出 + 常见查询命令时提示“空结果 ≠ 失败，建议输出 count”）。
- **相似但应放行的命令**：

  ```powershell
  Get-ChildItem -Force -ErrorAction Stop | Select-Object Name
  ```

  在非空目录同样一次成功；不能因为“可能无输出”就拦截所有 `Get-ChildItem`。

---

### CASE-06 把 Unix 习惯的 `grep` 直接敲进 PowerShell，命令不存在

- **案例性质**：开发中自然遇到（轻微）
- **实际环境**：同 CASE-01（`pwsh` 7.7.0 Core，本机 PATH 中无 Git Bash 提供的 `grep` 命令可直接调用）
- **当时要完成的动作**：自查代码中是否还残留 `test/helpers` 的旧导入路径。
- **原始命令**：

  ```powershell
  grep -R "test/helpers" -n --exclude-dir=node_modules . 2>$null
  ```

- **预期结果**：匹配到引用或安静地无匹配。
- **实际结果**：命令报错：`grep: 术语 'grep' 不会被识别为 cmdlet、函数、脚本文件或可执行程序的名称。请检查名称的拼写…`；退出码未记录（当时立即改用其他方式，没有依赖该结果）。
- **如何发现异常**：报错直接可见。
- **对任务的具体影响**：额外 1 次终端调用；随后用宿主提供的专用搜索工具完成同一检查。计时未测。
- **根因及依据**：**已验证**。`grep` 是 Unix 工具，不是 PowerShell cmdlet/内置别名；本机没有让它作为外部命令可用的 PATH 入口。不是“文件不存在”或“权限”问题。
- **最小修复**（原生 PowerShell 等价物）：

  ```powershell
  Get-ChildItem -Recurse -File -Filter *.mjs | Select-String -Pattern 'test/helpers'
  ```

  验证：输出匹配行或空结果；空结果时用 `@(...).Count` 显式计数，避免 CASE-04 的空输出歧义。
- **PSPilot 最合适的介入点**：**Skill 提醒**（Unix 工具名 → PowerShell 等价物），或执行前的命令可用性检查。
- **相似但应放行的命令**：

  ```powershell
  git grep -n "test/helpers" -- '*.mjs'
  ```

  `git` 是真实存在的外部程序，在 PowerShell 中通过参数数组调用完全正常；不能把所有“看起来像 Unix 的命令”都拦下，只应针对不存在的命令名做提醒。

---

## 2. 验收或隔离环境补充复现

### CASE-05 同一 UTF-8（无 BOM）脚本：`pwsh` 7 成功，Windows PowerShell 5.1 既被策略挡住、又按 ANSI 解析出乱码

- **案例性质**：验收或隔离环境补充复现（主动构造的跨环境对照）
- **实际环境**：Windows 10.0.26200；PowerShell 7.7.0 Core 与 Windows PowerShell 5.1.26100.9818 Desktop；zh-CN；脚本文件为 UTF-8 **无 BOM**
- **当时要完成的动作**：确认“同一写法在不同 PowerShell 版本下是否表现一致”，为 README 的能力边界提供实测依据。
- **原始命令**：

  ```powershell
  powershell.exe -NoProfile -NonInteractive -File scripts/demo-encoding.ps1
  ```

  对照：

  ```powershell
  pwsh -NoLogo -NoProfile -NonInteractive -File scripts/demo-encoding.ps1
  ```

  5.1 的进程级绕过验证（不改系统设置）：

  ```powershell
  powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File scripts/demo-encoding.ps1
  ```

- **预期结果**：两者输出相同中文。
- **实际结果**：
  - 5.1 默认策略：**失败，退出码 1**，stderr 关键行 `无法加载文件 <path>。未对文件 <path> 进行数字签名。无法在当前系统上运行该脚本。`（`FullyQualifiedErrorId = UnauthorizedAccess`）；
  - 5.1 加 `-ExecutionPolicy Bypass` 后：能运行、退出码 0，但输出乱码（如 `杩欎笉鏄?HTML…`），且首行中文内容丢失；
  - `pwsh` 7：退出码 0，中文与脚本字面量一致。
- **如何发现异常**：对比两者退出码与 stdout 文本；单列 5.1 的 `PSEdition/版本`；用 GBK 解码 5.1 字节后得到“被二次解释”的乱码字符。
- **对任务的具体影响**：额外对照运行 3 次（默认策略、Bypass、pwsh 对照）+ 1 次身份探测；确认本工具固定使用 `pwsh` 7，并在 README 写明限制。计时未测。
- **根因及依据**：**已验证**（两条独立机制）：
  1. 5.1 默认执行策略（本机为受限）阻止未签名本地脚本；`pwsh` 7 的默认策略允许本地脚本运行；
  2. 5.1 把无 BOM 的 `.ps1` 按 ANSI（本机 CP936）解析，UTF-8 中文字节被当 GBK 解码后再输出，产生乱码；`pwsh` 7 默认按 UTF-8 读取脚本。
  依据：同一文件两套 shell 的输出对照；5.1 自报 `encoding=gb2312`；脚本未修改。
- **最小修复**：优先使用 `pwsh` 7。必须在 5.1 运行时：使用**进程级** `-ExecutionPolicy Bypass`（不修改机器策略），并把脚本另存为 UTF-8 **带 BOM** 或 ANSI。验证：退出码 0 且中文与 `pwsh` 7 输出逐字一致。
- **PSPilot 最合适的介入点**：**Skill 提醒**（先确认目标 shell 是 `pwsh` 还是 `powershell.exe`）+ **目标终端探测**（版本/策略/代码页）。
- **相似但应放行的命令**：

  ```powershell
  powershell.exe -NoProfile -Command '$PSVersionTable.PSEdition'
  ```

  纯 ASCII、单条 `-Command`，默认策略下也能成功；不能因为“是 5.1”就一律拒绝或强行加 Bypass。

---

## 3. 责任边界与未归因观察（避免误归因）

严格区分后，以下问题**不计入 PowerShell 案例**：

1. **开发首轮全部终端命令被宿主沙箱挡住**：错误为
   `sandbox-local: windows-acl workspace grant failed: Win32Error: SetNamedSecurityInfoW failed (Win32 5): grantWrite(<workspace>)`。
   根因是宿主（DSH）Windows 沙箱无法为工作区设置写入授权，与 PowerShell 无关；切换到完全权限后恢复正常。PSPilot 干预点：**无需介入**。
2. **`node --test test/` 报 `Cannot find module '<workspace>\test'`**：Node 测试运行器的入口解析行为，改用 `node --test` 即成功；与 PowerShell 无关。
3. **`Buffer.from(str, 'gbk')` 抛 `ERR_UNKNOWN_ENCODING`，而 `new TextDecoder('gbk')` 可用**：Node 的 Buffer 编码支持与 WHATWG 解码器不同；属于 Node 行为，不是 PowerShell 编码问题（但与 CASE-01 一起影响了实现选择）。
4. **被查看程序自身缓冲**：Node 捕获到的 stdout 是数据到达即触发（`spawn` 的 pipe），探测中对第一段/第二段的时间差与脚本 `Start-Sleep` 完全吻合；因此实时性问题的责任在传输与渲染链路，不在 PowerShell 端缓冲。本工具未发现 PowerShell 端缓冲导致的查看延迟。
5. **DSH 后台任务可增量读取**（`job_output` 中途读到 tick 1–9、状态 `running`）：属于宿主运行时内部机制，不是 PowerShell 能力，也不构成外部查看器可用的“原生终端增量输出接口”。

---

## 4. 正样本对照（实际一次成功、可直接执行）

以下命令在本次开发中**第一次执行即成功**，没有被本报告中的问题误伤：

1. 记录环境（一次成功，输出完整版本/Edition）：

   ```powershell
   $PSVersionTable | Format-List
   ```

2. 带空格路径与 `(x86)` 括号的可执行文件定位（一次成功；`-ErrorAction SilentlyContinue` 让不存在的候选安静跳过）：

   ```powershell
   Get-ChildItem 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe','C:\Program Files\Google\Chrome\Application\chrome.exe' -ErrorAction SilentlyContinue | Select-Object FullName,Length
   ```

3. 数组 splatting 运行子进程并读取真实退出码（一次成功，结果为 23）：

   ```powershell
   $base = @('-NoLogo','-NoProfile','-NonInteractive')
   & pwsh @base -File probe/t-exit.ps1
   "direct t-exit -> $LASTEXITCODE"
   ```

   与 CASE-02 的区别：这里没有用 `-Command "& script"` 包装，脚本是进程入口，退出码保真。

---

## 4b. DSH 插件形态复验（补充，不计入 PowerShell 案例）

把独立查看器改造成 DeepSeek Harness 插件后，用真实的 `pspilot_run` / `pspilot_read` 工具在本机重新跑了一遍真机脚本：

- CASE-01：子进程输出编码仍为 `gb2312`/cp936；插件按探测结果解码后中文正常、空行保留、形如 HTML 的字符串按原文显示。
- CASE-02/03：`exit 23` 的脚本经工具读回 **23**，正常脚本读回 **0**；插件以真实进程退出码为准。
- 长输出：有界缓存触发并提示“丢弃 2153 段 / 71857 字节”，尾部完整保留。
- 并发：A/B 两任务输出标记与退出码（3 / 0）互不混淆。
- 新增的“Agent 活动”监控（订阅 DSH `session/event`）在真机复验：运行中的工具调用在完成前即可看到其输入与“运行中”（实测并发发起慢 `pwsh` 命令与活动查询工具，后者自身条目显示输入但输出尚未返回）；已完成的 `pwsh` 调用显示命令与输出；子 Agent 会话的用户输入被捕获；系统提醒类注入被过滤。
- 结论：**插件化没有引入新的 PowerShell 失败案例**；本阶段遇到的阻碍都在 DSH 宿主一侧，按责任边界单列如下。

### 插件阶段遇到的宿主侧摩擦（非 PowerShell，PSPilot 无需介入）

1. **Harness web 层统一鉴权**：未登录的 loopback `GET /pspilot/state` 返回 **401**。这证明插件路由受宿主鉴权保护，但也使“用本地 shell 直接验证已登录页面所用的 HTTP/SSE 链路”不可行；改用 Agent 工具验证运行引擎，并在交付中明确“页面取数/视觉未自动验证”。（若要让 Agent 直接验证 UI，需要浏览器控制或用户凭据，二者都超出安全边界。）
2. **本地链接插件的代码更新需要 profile 重组**：修改 `dsh-pspilot` 目录后，必须用 `plugin_manager` 的 `set_plugin` 且传 `list_plugins` 给出的精确 `entryId`（`include:pspilot`）才会加载新代码；第一次按包名调用返回 `unknown-plugin`，按文档改用 entryId 后成功。
3. **client slot 归属显示**：`cordis_inspect` 中插件注册的 `registrant` 显示为客户端运行时 `zE`，而不是包名；入口 `id`/`active` 状态正确，但归属可读性弱于已安装的 `dsh-market`（显示自身包名）。

---

## 5. 汇总

| 编号 | 性质 | 一句话 | 最合适介入点 |
| --- | --- | --- | --- |
| CASE-01 | 自然遇到 | 隐藏 `pwsh` 子进程重定向输出是 ANSI/GBK，不是 UTF-8 | 目标终端探测 |
| CASE-02 | 自然遇到 | `-Command "& 脚本"` 吞掉脚本 `exit N` 退出码 | 执行后诊断 / AST 检查 |
| CASE-03 | 自然遇到 | `-File` 不把最后一条原生命令失败传播为退出码 | Skill 提醒 |
| CASE-04 | 自然遇到 | 空目录查询无输出且 0 退出，需额外验证 | 执行后诊断 |
| CASE-05 | 验收/构造复现 | 同一 UTF-8 无 BOM 脚本：PS5.1 策略拦截 + 按 ANSI 解析乱码 | Skill 提醒 + 目标终端探测 |
| CASE-06 | 自然遇到 | 在 PowerShell 里直接敲 `grep`，命令不存在 | Skill 提醒（Unix→PowerShell 等价物） |

一句话结论：本次开发中 PowerShell 造成的最大阻碍是 **CASE-01 的编码不透明**（直接导致查看器必须做“先探测再解码”的设计）；最值得 PSPilot 优先解决的是**在启动子进程/执行命令前明确目标终端与输出编码**，避免 Agent 先写出漂亮但乱码 pipelines，再花多轮终端调用去猜。
