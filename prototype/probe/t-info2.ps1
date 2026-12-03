param([Parameter(ValueFromRemainingArguments)][string[]] $Rest)
"PSScriptRoot=$PSScriptRoot"
"PSCommandPath=$PSCommandPath"
"args=$($Rest -join '|')"
"line3"
