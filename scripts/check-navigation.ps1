$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
. (Join-Path $root 'plugins/merit-vibe/scripts/navigation.ps1')
$env:MERIT_VIBE_HOME = Join-Path $root ('.runtime/navigation-check-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($env:MERIT_VIBE_HOME)
$script:launches = 0
$script:mismatch = $false
$script:dshVisible = $true
function Confirm-DshTaskVisible($record) { return $script:dshVisible }
function Focus-TaskHostWindow([string]$source) { if ($script:dshVisible) { return [pscustomobject]@{window=1;processId=1} }; return $null }
function Start-TaskHost([string]$uri) {
  if ($uri -ne 'dsh://open') { throw 'Unexpected launch URI' }
  $script:launches++
  $request = Get-Content -Encoding UTF8 -Raw -LiteralPath (Join-Path $env:MERIT_VIBE_HOME 'dsh-navigation-request.json') | ConvertFrom-Json
  $ack = @{requestId=$request.requestId; sessionId=$request.sessionId; at=[DateTime]::UtcNow.ToString('o')}
  if ($script:mismatch) { $ack.requestId = 'stale-ack' }
  [IO.File]::WriteAllText((Join-Path $env:MERIT_VIBE_HOME 'dsh-navigation-ack.json'), ($ack | ConvertTo-Json))
}
$record = [pscustomobject]@{source='deepseek-harness';sessionId='session-11111111-1111-4111-8111-111111111111'}
$readyPath = Join-Path $env:MERIT_VIBE_HOME 'dsh-navigation-ready.json'
[IO.File]::WriteAllText($readyPath, '{"at":"2020-01-01T00:00:00Z"}')
if (!(Open-Task $record)) { throw 'Stale heartbeat must not prevent wake and acknowledged navigation' }
Remove-Item -LiteralPath $readyPath
if (!(Open-Task $record)) { throw 'Missing heartbeat must not prevent wake and acknowledged navigation' }
if ($script:launches -ne 2) { throw 'Both attempts must launch the host' }
$script:dshVisible = $false
if (Open-Task $record) { throw 'A matching selection acknowledgement in a background window must retain the reminder' }
$script:dshVisible = $true
$script:mismatch = $true
if (Open-Task $record) { throw 'Mismatched acknowledgement must not report success' }
if (Test-Path -LiteralPath (Join-Path $env:MERIT_VIBE_HOME 'dsh-navigation-request.json')) { throw 'Timed out request must not navigate later' }
Write-Output 'Native navigation accepts stale/missing heartbeat, requires exact selection plus visible foreground, retains background failures and cancels timeout.'
$workbuddy = [pscustomobject]@{source='workbuddy';sessionId='33333333-3333-4333-8333-333333333333'}
if ((Get-TaskUri $workbuddy) -ne 'workbuddy://chat/33333333-3333-4333-8333-333333333333') { throw 'WorkBuddy must use its exact chat protocol' }
if (Get-TaskUri ([pscustomobject]@{source='workbuddy';sessionId='x & calc.exe'})) { throw 'Invalid WorkBuddy target must not launch' }
function Start-TaskHost([string]$uri) { throw 'Simulated protocol failure' }
if (Open-Task $workbuddy) { throw 'Protocol failure must retain unread notification' }
Write-Output 'WorkBuddy native protocol validation and dispatch-failure retention passed.'
function Start-TaskHost([string]$uri) { if ($uri -ne 'workbuddy://chat/33333333-3333-4333-8333-333333333333') { throw 'Wrong WorkBuddy URI' } }
if (!(Open-Task $workbuddy)) { throw 'Visible WorkBuddy window should complete navigation' }
$script:dshVisible=$false
if (Open-Task $workbuddy) { throw 'Protocol dispatch alone must not clear a background WorkBuddy reminder' }
Write-Output 'WorkBuddy also requires a verified foreground window before clearing the reminder.'
