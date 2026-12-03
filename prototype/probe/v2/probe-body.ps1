# One experiment body executed by whichever PowerShell interpreter runs it.
# ASCII only: PS 5.1 reads a UTF-8 no-BOM script as ANSI, so literals stay ASCII.
$ErrorActionPreference = 'Continue'
$cn = ([string][char]0x4E2D) + ([char]0x6587) + 'ABC'

'PSVERSION=' + $PSVersionTable.PSVersion.ToString() + ' EDITION=' + $PSVersionTable.PSEdition

# A. Redirect encoding: "text" > file
$p = Join-Path $env:TEMP ('pspilot_v2_redir_' + $PID + '.txt')
$cn > $p
$b = [IO.File]::ReadAllBytes($p)
'A: redirect-bytes=' + $b.Length + ' first=' + $b[0].ToString('X2') + ' second=' + $b[1].ToString('X2')
Remove-Item -LiteralPath $p -Force
$pA2 = Join-Path $env:TEMP ('pspilot_v2_setcontent_' + $PID + '.txt')
'ABC' | Set-Content -LiteralPath $pA2 -Encoding UTF8
$bA2 = [IO.File]::ReadAllBytes($pA2)
'A2: setcontent-bytes=' + $bA2.Length + ' first=' + $bA2[0].ToString('X2') + ' second=' + $bA2[1].ToString('X2')
Remove-Item -LiteralPath $pA2 -Force

# B. Get-Content default decoding of UTF-8 without BOM
$p2 = Join-Path $env:TEMP ('pspilot_v2_read_' + $PID + '.txt')
[IO.File]::WriteAllText($p2, $cn, (New-Object System.Text.UTF8Encoding($false)))
$c = Get-Content -Raw -LiteralPath $p2
'B: get-content=[' + $c + ']'
try { Get-Content -AsByteStream -TotalCount 1 -LiteralPath $p2 | Out-Null; 'B2: asbytestream=ok' } catch { 'B2: asbytestream=error' }
try { Get-Content -Encoding Byte -TotalCount 1 -LiteralPath $p2 | Out-Null; 'B3: encoding-byte=ok' } catch { 'B3: encoding-byte=error' }
Remove-Item -LiteralPath $p2 -Force

# C. curl name resolution
$curl = Get-Command curl
'C: curl-type=' + $curl.CommandType + ' source=' + $curl.Source

# D. Ternary operator parsing (Invoke-Expression keeps the parent script parseable)
try {
    $v = Invoke-Expression '$true ? "yes" : "no"'
    'D: ternary=' + $v
} catch {
    'D: ternary-error'
}

# E. $PSStyle availability
'E: hasPSStyle=' + ($null -ne (Get-Variable PSStyle -ErrorAction SilentlyContinue))

# F. Set-ExecutionPolicy -Scope Process Bypass
try {
    Set-ExecutionPolicy -Scope Process Bypass -ErrorAction Stop
    'F: set-policy=ok'
} catch {
    'F: set-policy-error=' + $_.Exception.Message
}

# G. Default execution policies
'G: policies=' + ((Get-ExecutionPolicy -List | ForEach-Object { "$($_.Scope)=$($_.ExecutionPolicy)" }) -join ',')

# H. Exit-code propagation through -File and -EncodedCommand "& script"
$exe = (Get-Process -Id $PID).Path
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$exit5 = Join-Path $dir ('exit5_' + $PID + '.ps1')
$exit7 = Join-Path $dir ('exit7_' + $PID + '.ps1')
Set-Content -LiteralPath $exit5 -Value 'cmd /c exit 5' -Encoding ASCII
Set-Content -LiteralPath $exit7 -Value 'exit 7' -Encoding ASCII

& $exe -NoProfile -ExecutionPolicy Bypass -File $exit5
'H: file-exit5=' + $LASTEXITCODE
& $exe -NoProfile -ExecutionPolicy Bypass -File $exit7
'H: file-exit7=' + $LASTEXITCODE

$amp7 = '& "' + $exit7 + '"'
$b64 = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($amp7))
& $exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand $b64
'H: encoded-amp-exit7=' + $LASTEXITCODE
$amp5 = '& "' + $exit5 + '"'
$b645 = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($amp5))
& $exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand $b645
'H: encoded-amp-exit5=' + $LASTEXITCODE
Remove-Item -LiteralPath $exit5, $exit7 -Force

# I. ConvertTo-Json default depth
'I: json=' + (@{ a = @{ b = @{ c = 1 } } } | ConvertTo-Json -Compress)

# J. Security module availability
$module = Get-Module -ListAvailable Microsoft.PowerShell.Security | Select-Object -First 1
if ($null -ne $module) { 'J: security-module=' + $module.Version } else { 'J: security-module=missing' }

# K. Native-command argument passing: pass a quoted command line to the same interpreter
$self = (Get-Process -Id $PID).Path
$quotedCommand = '$v = "A B"; "v=$v"'
$kOut = & $self -NoProfile -Command $quotedCommand 2>&1
'K: quoted-call-exit=' + $LASTEXITCODE + ' output=[' + (($kOut | Out-String).Trim()) + ']'

# L. PS7-only native argument-passing switch
$setting = Get-Variable PSNativeCommandArgumentPassing -ErrorAction SilentlyContinue
if ($null -ne $setting) { 'L: native-arg-passing=' + $setting.Value } else { 'L: native-arg-passing=absent' }

'END'
