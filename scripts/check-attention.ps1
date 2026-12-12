$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
. (Join-Path $root 'plugins/merit-vibe/scripts/attention.ps1')
$attentionHome = Join-Path $root ('.runtime/attention-check-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($attentionHome)
$script:foreground = 'deepseek-harness'
function Get-ForegroundTool { return $script:foreground }
function Assert($value, $message) { if (!$value) { throw $message } }
$record = [pscustomobject]@{source='deepseek-harness';sessionId='chat-a'}
$view = @{source='deepseek-harness';sessionId='chat-a';focused=$true;at=[DateTime]::UtcNow.ToString('o')}
function Save-View { [IO.File]::WriteAllText((Join-Path $attentionHome 'dsh-attention.json'), ($view | ConvertTo-Json)) }
Assert (!(Test-ConversationViewed $record $attentionHome)) 'Missing snapshot must preserve reminder'
Save-View
Assert (Test-ConversationViewed $record $attentionHome) 'Exact visible foreground chat should suppress reminder'
$script:foreground = $null
Assert (!(Test-ConversationViewed $record $attentionHome)) 'Another foreground app must preserve reminder even if snapshot is focused'
$script:foreground = 'deepseek-harness'
$view.sessionId = 'chat-b'; Save-View
Assert (!(Test-ConversationViewed $record $attentionHome)) 'Another conversation must preserve reminder'
$view.sessionId = 'chat-a'; $view.focused = $false; Save-View
Assert (!(Test-ConversationViewed $record $attentionHome)) 'Background or non-chat panel must preserve reminder'
$view.focused = $true; $view.at = [DateTime]::UtcNow.AddSeconds(-3).ToString('o'); Save-View
Assert (!(Test-ConversationViewed $record $attentionHome)) 'Stale snapshot must preserve reminder'
$view.at = [DateTime]::UtcNow.AddSeconds(3).ToString('o'); Save-View
Assert (!(Test-ConversationViewed $record $attentionHome)) 'Future snapshot must preserve reminder'
$view.at = [DateTime]::UtcNow.ToString('o'); Save-View
$record.source = 'codex'
Assert (!(Test-ConversationViewed $record $attentionHome)) 'Unsupported tools must preserve reminders'
# Claude decisions require the session-to-process registry as well as an exact console.
$session='22222222-2222-4222-8222-222222222222'
$record=[pscustomobject]@{source='claude-code';sessionId=$session}
[void][IO.Directory]::CreateDirectory((Join-Path $attentionHome 'claude-targets'))
$targetPath=Get-ClaudeTargetPath $attentionHome $session
$binding=[pscustomobject]@{processId=123;startTicks='456';consoleWindow='1'}
$target=@{source='claude-code';sessionId=$session;cwd=$root;binding=$binding}
function Save-ClaudeTarget { $target | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 -LiteralPath $targetPath }
Save-ClaudeTarget
function Test-ClaudeProcess($identity) { return $identity -and $identity.processId -eq 123 }
$script:boundWindow=[MeritVibeClaudeConsole]::GetForegroundWindow().ToInt64()
function Get-ClaudeBindingWindow($identity) { return $script:boundWindow }
Assert (!(Test-ConversationViewed $record $attentionHome)) 'Missing process registry must retain a Claude reminder'
$activePath=Join-Path $attentionHome 'claude-targets/process-123-456.json'
@{sessionId=$session}|ConvertTo-Json|Set-Content -Encoding UTF8 -LiteralPath $activePath
Assert (Test-ConversationViewed $record $attentionHome) 'Exact live session in the foreground console should be recognized'
@{sessionId='another-session'}|ConvertTo-Json|Set-Content -Encoding UTF8 -LiteralPath $activePath
Assert (!(Test-ConversationViewed $record $attentionHome)) 'Another session in the same process must retain a reminder'
@{sessionId=$session}|ConvertTo-Json|Set-Content -Encoding UTF8 -LiteralPath $activePath
$script:boundWindow=0
Assert (!(Test-ConversationViewed $record $attentionHome)) 'Ambiguous or hidden console must retain a reminder'
$script:boundWindow=[MeritVibeClaudeConsole]::GetForegroundWindow().ToInt64()
$target.endedAt=[DateTime]::UtcNow.ToString('o'); Save-ClaudeTarget
Assert (!(Test-ConversationViewed $record $attentionHome)) 'An ended session must retain a reminder'
Write-Output 'DSH focus freshness and Claude exact session/process/console, missing registry, changed session, ambiguous console and ended-session checks passed.'
