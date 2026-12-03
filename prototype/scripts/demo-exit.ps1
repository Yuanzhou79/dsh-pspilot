# 验收 3a：主动以退出码 23 退出，查看器必须显示 23，而不是 0/成功。
Write-Output "即将以退出码 23 退出"
Start-Sleep -Milliseconds 200
exit 23
