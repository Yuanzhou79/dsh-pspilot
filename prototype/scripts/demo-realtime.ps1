# 验收 1：真实时性。第一段必须能在进程仍运行时看到，停顿 2 秒后输出第二段。
Write-Output "第一段 $(Get-Date -Format 'HH:mm:ss.fff')"
Start-Sleep -Seconds 2
Write-Output "第二段 $(Get-Date -Format 'HH:mm:ss.fff')"
