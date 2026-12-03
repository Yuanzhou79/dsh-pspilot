Write-Output "stdout 中文正常"
Write-Error "Write-Error 中文 报错"
try { throw "throw 中文 异常" } catch { Write-Output "caught: $($_.Exception.Message)" }
[Console]::Error.WriteLine("[Console]::Error 中文")
cmd /c "echo native-stderr 1>&2"
Write-Output "done"
