# PSPilot 2.0: PowerShell 5.1 vs PowerShell 7 comparison probes.
# ASCII only. The outer host is Windows PowerShell 5.1; pwsh is launched only as
# a labeled comparison child process.

$ErrorActionPreference = 'Continue'
$work = Split-Path -Parent $MyInvocation.MyCommand.Path
$ps5 = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$ps7 = Join-Path $env:ProgramFiles 'PowerShell\7\pwsh.exe'
$cn = ([string][char]0x4E2D) + ([char]0x6587) + 'ABC'

function Header([string]$text) {
    ''
    '=================================================='
    "== $text"
    '=================================================='
}

function RunCmd([string]$label, [string]$exe, [string]$command) {
    "--- $label ---"
    $out = & $exe -NoProfile -ExecutionPolicy Bypass -Command $command 2>&1
    $code = $LASTEXITCODE
    "exit=$code"
    if ($null -ne $out) {
        foreach ($item in @($out)) { "| $item" }
    }
    ''
}

Header 'A. Redirect encoding: "text" > file'
$redir = '$p = Join-Path $env:TEMP "pspilot_v2_redir.txt"; ' +
         '$cn = [string][char]0x4E2D + [char]0x6587 + "ABC"; ' +
         '$cn > $p; ' +
         '$b = [IO.File]::ReadAllBytes($p); ' +
         '"len=$($b.Length) first=$($b[0].ToString(""X2""))"; ' +
         'Remove-Item -LiteralPath $p -Force'
RunCmd 'PS5 redirect' $ps5 $redir
RunCmd 'PS7 redirect' $ps7 $redir

Header 'B. Get-Content default decoding of UTF-8 without BOM'
$utf8NoBomPath = Join-Path $work 'utf8-no-bom.txt'
[IO.File]::WriteAllText($utf8NoBomPath, $cn, (New-Object System.Text.UTF8Encoding($false)))
$readCmd = '$c = Get-Content -Raw -LiteralPath "PATH"; "content=[$c]"'.Replace('PATH', $utf8NoBomPath)
RunCmd 'PS5 Get-Content' $ps5 $readCmd
RunCmd 'PS7 Get-Content' $ps7 $readCmd

Header 'C. curl name resolution'
$curl = '"type=$((Get-Command curl).CommandType) source=$((Get-Command curl).Source)"'
RunCmd 'PS5 curl' $ps5 $curl
RunCmd 'PS7 curl' $ps7 $curl

Header 'D. Ternary operator parsing'
$ternary = 'try { $x = $true ? "yes" : "no"; "ternary=$x" } catch { "ternary-caught" }'
RunCmd 'PS5 ternary' $ps5 $ternary
RunCmd 'PS7 ternary' $ps7 $ternary

Header 'E. $PSStyle availability'
$pstyle = '"hasPSStyle=$($null -ne (Get-Variable PSStyle -ErrorAction SilentlyContinue))"'
RunCmd 'PS5 $PSStyle' $ps5 $pstyle
RunCmd 'PS7 $PSStyle' $ps7 $pstyle

Header 'F. Set-ExecutionPolicy -Scope Process Bypass'
$policy = 'try { Set-ExecutionPolicy -Scope Process Bypass -ErrorAction Stop; "policy=ok" } catch { "policy=error: $($_.Exception.Message)" }'
RunCmd 'PS5 set-policy' $ps5 $policy
RunCmd 'PS7 set-policy' $ps7 $policy

Header 'G. Default execution policies'
$policyList = 'Get-ExecutionPolicy -List | ForEach-Object { "$($_.Scope)=$($_.ExecutionPolicy)" }'
RunCmd 'PS5 policy-list' $ps5 $policyList
RunCmd 'PS7 policy-list' $ps7 $policyList

Header 'H. -File exit-code propagation'
$exit5 = Join-Path $work 'exit-child.ps1'
$exit7 = Join-Path $work 'exit7-child.ps1'
Set-Content -LiteralPath $exit5 -Value 'cmd /c exit 5' -Encoding ASCII
Set-Content -LiteralPath $exit7 -Value 'exit 7' -Encoding ASCII
foreach ($pair in @(@('PS5', $ps5), @('PS7', $ps7))) {
    $label = $pair[0]
    $exe = $pair[1]
    & $exe -NoProfile -ExecutionPolicy Bypass -File $exit5
    "--- $label -File exit5 --- exit=$LASTEXITCODE"
    & $exe -NoProfile -ExecutionPolicy Bypass -File $exit7
    "--- $label -File exit7 --- exit=$LASTEXITCODE"
    $amp = '& "PATH"'.Replace('PATH', $exit7)
    $null = & $exe -NoProfile -ExecutionPolicy Bypass -Command $amp
    "--- $label -Command & exit7 --- exit=$LASTEXITCODE"
    $amp5 = '& "PATH"'.Replace('PATH', $exit5)
    $null = & $exe -NoProfile -ExecutionPolicy Bypass -Command $amp5
    "--- $label -Command & exit5 --- exit=$LASTEXITCODE"
    ''
}

Header 'I. ConvertTo-Json default depth'
$json = '$o = @{ a = @{ b = @{ c = 1 } } }; $o | ConvertTo-Json -Compress'
RunCmd 'PS5 json' $ps5 $json
RunCmd 'PS7 json' $ps7 $json

Header 'J. Security module availability'
$module = 'Get-Module -ListAvailable Microsoft.PowerShell.Security | Select-Object -First 1 -ExpandProperty Version'
RunCmd 'PS5 security-module' $ps5 $module
RunCmd 'PS7 security-module' $ps7 $module

'DONE'
