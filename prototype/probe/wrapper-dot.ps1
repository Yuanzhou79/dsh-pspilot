param(
  [Parameter(Mandatory)][string] $Target,
  [Parameter(ValueFromRemainingArguments)][string[]] $TargetArgs
)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Continue'
. $Target @TargetArgs
"dot-wrapper-reached-end LASTEXITCODE=$LASTEXITCODE"
exit 0
