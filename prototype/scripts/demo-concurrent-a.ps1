# 验收 4：并发任务 A，输出可辨认标记，退出码 3。
1..4 | ForEach-Object {
  "任务A：第 $_ 步"
  Start-Sleep -Milliseconds 400
}
exit 3
