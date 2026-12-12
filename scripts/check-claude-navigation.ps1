$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
. (Join-Path $root 'plugins/merit-vibe/scripts/navigation.ps1')
. (Join-Path $root 'plugins/merit-vibe/scripts/claude-navigation.ps1')
$env:MERIT_VIBE_HOME=Join-Path $root ('.runtime/claude-navigation-check-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory((Join-Path $env:MERIT_VIBE_HOME 'claude-targets'))
function Assert($value,$message) {if(!$value){throw $message}}
$session='22222222-2222-4222-8222-222222222222'
$record=[pscustomobject]@{source='claude-code';sessionId=$session}
Assert ((Get-TaskUri $record) -eq 'merit-vibe:claude-session') 'Claude must be clickable'
Assert (!(Get-TaskUri ([pscustomobject]@{source='claude-code';sessionId=($session+' & calc')}))) 'Reject command-shaped identity'
Assert (!(Test-ClaudeProcess ([pscustomobject]@{processId=$PID;startTicks='1'}))) 'Non-Claude PID and stale identity cannot be reused'
$targetPath=Get-ClaudeTargetPath $env:MERIT_VIBE_HOME $session
$script:launches=0;$script:focusWorks=$true;$script:phase='live'
$binding=[pscustomobject]@{processId=123;startTicks='456';processName='claude';alive=$true;consoleWindow='1'}
$target=[pscustomobject]@{source='claude-code';sessionId=$session;cwd=$root;binding=$binding}
$target|ConvertTo-Json -Depth 5|Set-Content -Encoding UTF8 -LiteralPath $targetPath
# Decision tests use isolated metadata and explicit launcher/focus doubles. No external app is opened.
function Test-ClaudeProcess($identity) { return $identity -and $identity.alive }
function Refresh-ClaudeBinding($identity) { return $identity }
function Focus-ClaudeBinding($identity) { return $script:focusWorks }
function Start-ClaudeSession($id,$cwd) { $script:launches++; return $binding }
Assert (Open-ClaudeTask $record) 'Live exact session should focus'
Assert ($script:launches -eq 0) 'Live focus must not launch another CLI'
$script:focusWorks=$false
Assert (!(Open-ClaudeTask $record)) 'Failed foreground verification must retain notification'
Assert ($script:launches -eq 0) 'Unlocatable live terminal must not be duplicated'
$target.binding=$null
$target|ConvertTo-Json -Depth 5|Set-Content -Encoding UTF8 -LiteralPath $targetPath
$binding|ConvertTo-Json -Depth 5|Set-Content -Encoding UTF8 -LiteralPath ($targetPath+'.launch.json')
# Already-started resume is recognized from SessionStart on the second metadata read.
$script:reads=0;$script:focusWorks=$true
function Read-ClaudeTarget($path,$id) {
  $script:reads++
  if($script:reads -gt 1){$target.binding=$binding}
  return $target
}
Assert (Open-ClaudeTask $record) 'Pending launch must await and recognize the same session'
Assert ($script:launches -eq 0) 'Retry while resume is alive must reuse its process'
$active=Join-Path $env:MERIT_VIBE_HOME 'claude-targets/process-123-456.json'
'{"sessionId":"another-session"}'|Set-Content -Encoding UTF8 -LiteralPath $active
Assert (!(Test-ClaudeSessionBinding $target $env:MERIT_VIBE_HOME)) 'CLI switched to another session must not be focused as the old chat'
Write-Output 'Claude navigation: UUID safety, live focus, PID protection, failure retention, pending launch reuse and session-switch protection passed.'
