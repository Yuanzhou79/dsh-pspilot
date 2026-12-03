Write-Output "默认编码 中文 ABC"
Write-Output ""
Write-Output "<b>看似HTML</b> & '单引号' [方括号]"
Write-Output "第一段"
Start-Sleep -Milliseconds 1500
Write-Output "第二段"
[Console]::Error.WriteLine("stderr 中文 一行")
[Console]::Error.WriteLine("")
[Console]::Error.WriteLine("stderr 第二行")
exit 7
