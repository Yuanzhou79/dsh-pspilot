# stdout / stderr 分离演示：两路输出必须归属到各自面板。
Write-Output "stdout：第 1 行"
[Console]::Error.WriteLine("stderr：只应出现在 stderr 面板")
Write-Output "stdout：第 2 行"
Start-Sleep -Milliseconds 400
[Console]::Error.WriteLine("stderr：第 2 行")
Write-Output "stdout：第 3 行"
