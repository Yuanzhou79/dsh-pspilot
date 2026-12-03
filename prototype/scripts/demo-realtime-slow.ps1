# 用于浏览器截图/人工观察：第一段之后停 10 秒，方便在进程仍运行时打开查看器。
Write-Output "第一段（此时进程仍在运行）"
Start-Sleep -Seconds 10
Write-Output "第二段（进程即将退出）"
