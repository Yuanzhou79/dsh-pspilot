# 脚本自行把输出编码切换为 UTF-8：查看器需要用 --child-encoding utf-8 解码。
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Write-Output "脚本自行切换为 UTF-8 输出：中文正常"
Write-Output "第二行也是 UTF-8"
