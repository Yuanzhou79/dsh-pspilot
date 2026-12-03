# 验收 4：并发任务 B，输出可辨认标记，退出码 0。
1..5 | ForEach-Object {
  "任务B：第 $_ 步"
  Start-Sleep -Milliseconds 350
}
exit 0
