param([string] $WrapperTarget)
[Console]::OutputEncoding.WebName
[Console]::IsOutputRedirected
$OutputEncoding.WebName
(Get-Culture).Name
(Get-WinSystemLocale).Name
"pwsh=$($PSVersionTable.PSVersion) edition=$($PSVersionTable.PSEdition)"
