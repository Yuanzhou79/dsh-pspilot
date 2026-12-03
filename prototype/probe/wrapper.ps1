param(
  [Parameter(Mandatory)][string] $Target,
  [Parameter(ValueFromRemainingArguments)][string[]] $TargetArgs
)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
& $Target @TargetArgs
"wrapper-saw-LASTEXITCODE=$LASTEXITCODE"
exit 0
