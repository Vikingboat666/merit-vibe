param([Parameter(Mandatory=$true)][string]$SessionId,[Parameter(Mandatory=$true)][string]$DataHome)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
. (Join-Path $root 'plugins/merit-vibe/scripts/claude-navigation.ps1')
$original=Read-ClaudeTarget (Get-ClaudeTargetPath $DataHome $SessionId) $SessionId
if (!$original -or !(Test-ClaudeProcess $original.binding)) { throw 'Run only against an already-live acceptance session' }
$env:MERIT_VIBE_HOME=Join-Path $root ('.runtime/pet-claude-navigation-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory((Join-Path $env:MERIT_VIBE_HOME 'claude-targets'))
Copy-Item -LiteralPath (Get-ClaudeTargetPath $DataHome $SessionId) -Destination (Get-ClaudeTargetPath $env:MERIT_VIBE_HOME $SessionId)
$script:acceptSession=$SessionId
$script:acceptBefore=@(Get-Process -Name claude -ErrorAction SilentlyContinue).Id
$sourcePath=Join-Path $root 'plugins/merit-vibe/scripts/pet.ps1'
$source=[IO.File]::ReadAllText($sourcePath).Replace('$PSScriptRoot',("'" + (Split-Path $sourcePath -Parent) + "'"))
$checks=@'
  function Assert($value,$message){if(!$value){throw $message}}
  function Wait-Navigation {
    $watch=[Diagnostics.Stopwatch]::StartNew()
    while($script:navigationJob) {
      if($watch.Elapsed.TotalSeconds -gt 28){throw 'Navigation worker did not finish'}
      $frame=New-Object Windows.Threading.DispatcherFrame
      $pulse=New-Object Windows.Threading.DispatcherTimer
      $pulse.Interval=[TimeSpan]::FromMilliseconds(20)
      $pulse.Add_Tick({$frame.Continue=$false}.GetNewClosure())
      $pulse.Start();[Windows.Threading.Dispatcher]::PushFrame($frame);$pulse.Stop()
      Update-ConversationNavigation
    }
  }
  function Find-Open($node) {
    if($node -is [Windows.Controls.Button] -and $node.Name -eq 'OpenConversation'){$node}
    if($node -is [Windows.Controls.Border] -and $node.Child){Find-Open $node.Child}
    elseif($node -is [Windows.Controls.Panel]){foreach($child in $node.Children){Find-Open $child}}
    elseif($node -is [Windows.Controls.ContentControl] -and $node.Content -is [Windows.UIElement]){Find-Open $node.Content}
  }
  $other=[pscustomobject]@{source='codex';sessionId='other';id='other';title='Keep this notification';completedAt=[DateTime]::UtcNow.ToString('o')}
  $record=[pscustomobject]@{source='claude-code';sessionId=$script:acceptSession;id='claude';title='Claude navigation acceptance';completedAt=[DateTime]::UtcNow.ToString('o')}
  $script:inbox=@($other,$record)
  $script:expandedSource='claude-code'
  $meritBefore=$completedDates.Count
  Render-Inbox
  $open=@(Find-Open $noticeGroups)[0]
  Assert ($open.Tag.sessionId -eq $script:acceptSession) 'Click must target the exact Claude session'
  $open.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.Button]::ClickEvent)))
  Wait-Navigation
  Assert ($script:inbox.Count -eq 1 -and $script:inbox[0].id -eq 'other') 'Successful actual navigation must clear only the Claude conversation'
  $script:inbox=@($other,$record)
  $script:expandedSource='claude-code'
  Render-Inbox
  (@(Find-Open $noticeGroups)[0]).RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.Button]::ClickEvent)))
  Wait-Navigation
  Assert ($script:inbox.Count -eq 1) 'Repeat navigation must succeed without launching duplicate CLI'
  Assert ($completedDates.Count -eq $meritBefore) 'Opening a conversation must not award merit'
  $after=@(Get-Process -Name claude -ErrorAction SilentlyContinue).Id
  Assert ((@($after|Sort-Object) -join ',') -eq (@($script:acceptBefore|Sort-Object) -join ',')) 'Clicks must preserve the existing process set'
  Assert (@(Get-Content -Raw -LiteralPath $inboxPath|ConvertFrom-Json).Count -eq 1) 'Notification removal must persist'
  Write-Output 'Real Claude terminal + WPF notification button: exact focus, clear only matching conversation, repeated click without duplicate and no merit change passed.'
'@
Invoke-Expression ($source.Replace('  Start-PetMessageLoop',$checks))
