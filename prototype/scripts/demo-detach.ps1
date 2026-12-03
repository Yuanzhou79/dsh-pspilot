# 验收 3b：查看器断开后，本进程仍需自行跑完。
Write-Output "已接入：任务开始运行"
Start-Sleep -Seconds 3
Write-Output "任务自行完成：查看器断开不影响本进程"
