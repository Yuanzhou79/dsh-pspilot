# 验收 5：长输出。配合 --max-bytes 4096 观察有界缓存与截断提示。
for ($i = 1; $i -le 6000; $i++) {
  "行 $i 中文填充 0123456789"
}
Write-Output "END-OF-LONG-OUTPUT"
