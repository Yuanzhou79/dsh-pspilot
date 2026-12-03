# Driver: runs probe-body.ps1 under Windows PowerShell 5.1 and PowerShell 7.
# ASCII only. The outer terminal remains Windows PowerShell 5.1; pwsh appears
# only as this labeled comparison child.
$ErrorActionPreference = 'Continue'
$work = Split-Path -Parent $MyInvocation.MyCommand.Path
$body = Join-Path $work 'probe-body.ps1'
$ps5 = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$pwshCommand = Get-Command pwsh -ErrorAction SilentlyContinue
if ($null -eq $pwshCommand) {
    'pwsh-not-found'
    exit 2
}
$ps7 = $pwshCommand.Source

'PS7-PATH=' + $ps7
''
'########## PS 5.1 ##########'
$out5 = & $ps5 -NoProfile -ExecutionPolicy Bypass -File $body 2>&1
$code5 = $LASTEXITCODE
foreach ($item in @($out5)) { [string]$item }
'ps5-driver-exit=' + $code5
''
'########## PS 7 ##########'
$out7 = & $ps7 -NoProfile -ExecutionPolicy Bypass -File $body 2>&1
$code7 = $LASTEXITCODE
foreach ($item in @($out7)) { [string]$item }
'ps7-driver-exit=' + $code7
''
'DONE'
