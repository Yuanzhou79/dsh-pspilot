# 验收 2：编码与转义（中文 / 空行 / 形似 HTML / 引号 / 方括号 / 反斜杠）。
Write-Output "中文：实时输出正常"
Write-Output ""
Write-Output "<b>这不是 HTML，是纯文本</b>"
Write-Output '单引号 ''x'' 双引号 "y" 方括号 [abc] 反斜杠 C:\temp\new'
Write-Output "特殊符号 < > & | ; % # @ !"
Write-Output "<script>alert('x')</script>"
