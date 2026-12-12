$ErrorActionPreference = 'Stop'
# In-process WPF component tests. Never inspect or automate other applications.
$root = Split-Path $PSScriptRoot -Parent
$env:MERIT_VIBE_HOME = Join-Path $root ('.runtime/interactions-' + [guid]::NewGuid().ToString('N'))
$sourcePath = Join-Path $root 'plugins/merit-vibe/scripts/pet.ps1'
$source = [IO.File]::ReadAllText($sourcePath)
$source = $source.Replace('$PSScriptRoot', ("'" + (Split-Path $sourcePath -Parent) + "'"))
[void][IO.Directory]::CreateDirectory($env:MERIT_VIBE_HOME)
$script:TestWorkerPath = Join-Path $env:MERIT_VIBE_HOME 'navigation-fixture.ps1'
$fixture = @'
param([string]$NavigationJobId)
$homeDir=$env:MERIT_VIBE_HOME
$control=Get-Content -Raw -LiteralPath (Join-Path $homeDir 'navigation-control.json') | ConvertFrom-Json
Start-Sleep -Milliseconds $control.delay
$result=@{jobId=$NavigationJobId;success=$control.success;at=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json
[IO.File]::WriteAllText((Join-Path $homeDir ('navigation-jobs/' + $NavigationJobId + '.result.json')),$result)
'@
[IO.File]::WriteAllText($script:TestWorkerPath,$fixture)
$checks = @'
  function Assert($value, $message) { if (!$value) { throw $message } }
  function Click($button) { $button.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.Button]::ClickEvent))) }
  $script:inbox = @(
    [pscustomobject]@{source='codex';sessionId='a';id='1';title='First';completedAt='2026-10-31T10:00:00Z'},
    [pscustomobject]@{source='deepseek-harness';sessionId='a';id='2';title='Old title';completedAt='2026-10-31T10:00:00Z'},
    [pscustomobject]@{source='deepseek-harness';sessionId='a';id='3';title='New title';completedAt='2026-10-31T10:01:00Z'},
    [pscustomobject]@{source='deepseek-harness';sessionId='b';id='4';title='Other chat';completedAt='2026-10-31T10:02:00Z'}
  )
  function Find-Buttons($node, [string]$name) {
    if ($node -is [Windows.Controls.Button] -and $node.Name -eq $name) { $node }
    if ($node -is [Windows.Controls.Border] -and $node.Child) { Find-Buttons $node.Child $name }
    elseif ($node -is [Windows.Controls.Panel]) { foreach ($child in $node.Children) { Find-Buttons $child $name } }
    elseif ($node -is [Windows.Controls.ContentControl] -and $node.Content -is [Windows.UIElement]) { Find-Buttons $node.Content $name }
  }
  Render-Inbox
  Assert ($noticeGroups.Children.Count -eq 2) 'Collapsed tools should show two cards'
  Click (@(Find-Buttons $noticeGroups 'ToolHeader') | Where-Object Tag -eq 'codex')
  Assert ($script:expandedSource -eq 'codex') 'First group should expand'
  Assert (@(Find-Buttons $noticeGroups 'OpenConversation').Count -eq 1) 'One conversation should appear'
  Click (@(Find-Buttons $noticeGroups 'ToolHeader') | Where-Object Tag -eq 'deepseek-harness')
  Assert ($script:expandedSource -eq 'deepseek-harness') 'Second group should replace first expansion'
  Assert (@(Find-Buttons $noticeGroups 'OpenConversation').Count -eq 2) 'Only second group conversations should appear'
  $open = @(Find-Buttons $noticeGroups 'OpenConversation')[0]
  Assert ($open.Content.Children[0].Text -eq 'New title') 'Merged chat should show newest title'
  Assert ($open.Content.Children[1].Children[1].Text -match '2') 'Repeated completion count should be visible'
  $expectedDay=([DateTimeOffset]$open.Tag.completedAt).LocalDateTime.ToString('d',$script:displayCulture)
  Assert ($open.Content.Children[1].Children[0].Text.Contains($expectedDay)) 'Completion time should use the selected language culture'
  Assert ($open.Content.Children[0].TextWrapping -eq 'Wrap') 'Long titles should wrap'
  Assert ($open.Content.Children[0].MaxHeight -eq 40) 'Titles should stay within two lines'
  Click $open
  Assert ($script:inbox.Count -eq 4) 'Unsupported navigation must retain unread messages'
  Click (@(Find-Buttons $noticeGroups 'DismissConversation') | Where-Object Tag -eq 'deepseek-harness|a')
  Assert ($script:inbox.Count -eq 2) 'Dismiss must clear all completions for exactly one conversation'
  Assert ($script:inbox[0].source -eq 'codex') 'Same session id in another tool must remain'
  $saved = Get-Content -Raw -LiteralPath $inboxPath | ConvertFrom-Json
  Assert ($saved.Count -eq 2) 'Dismiss must persist'
  Click (@(Find-Buttons $noticeGroups 'ToolHeader') | Where-Object Tag -eq 'deepseek-harness')
  Assert ($null -eq $script:expandedSource) 'Expanded group should collapse on second click'
  Assert (@(Find-Buttons $noticeGroups 'OpenConversation').Count -eq 0) 'Collapsed state should hide conversations'
  $script:inbox = @(0..99 | ForEach-Object {
    [pscustomobject]@{source='deepseek-harness';sessionId=('chat-' + $_);id=('large-' + $_);title=('Conversation ' + $_);completedAt='2026-11-01T10:00:00Z'}
  })
  $script:expandedSource = 'deepseek-harness'
  Render-Inbox
  $firstPage = @(Find-Buttons $noticeGroups 'OpenConversation')
  Assert ($firstPage.Count -gt 0 -and $firstPage.Count -lt 100) 'Large inbox should be paged to fit the screen'
  Assert ($firstPage[0].Tag.sessionId -eq 'chat-0') 'First page should start with the first conversation'
  Click (@(Find-Buttons $noticeGroups 'NextPage')[0])
  Assert (@(Find-Buttons $noticeGroups 'OpenConversation')[0].Tag.sessionId -ne 'chat-0') 'Next page should reveal other conversations'
  Click (@(Find-Buttons $noticeGroups 'PreviousPage')[0])
  Assert (@(Find-Buttons $noticeGroups 'OpenConversation')[0].Tag.sessionId -eq 'chat-0') 'Previous page should restore the first conversations'
  $scene.Measure((New-Object Windows.Size 340, ([double]::PositiveInfinity)))
  Assert ($scene.DesiredSize.Height -le ([Windows.SystemParameters]::WorkArea.Height - 20)) 'Expanded page should fit the desktop'
  Assert ($notification.Padding.Left -ge 12 -and $notification.Padding.Right -ge 12) 'Card shadows need padding on both sides'
  Assert ($noticeGroups.Children[0].Effect.Direction -eq 270) 'Card shadows should fall vertically'
  Assert ($window.SizeToContent -eq 'Height') 'Window should grow with regular notification content'
  function Get-ForegroundTool { return 'deepseek-harness' }
  $view = @{source='deepseek-harness';sessionId='viewed';focused=$true;at=[DateTime]::UtcNow.ToString('o')}
  [IO.File]::WriteAllText((Join-Path $dataDir 'dsh-attention.json'), ($view | ConvertTo-Json))
  $script:inbox = @(); $strikes.Clear()
  $record = [pscustomobject]@{id='attention-record';source='deepseek-harness';sessionId='viewed';status='completed';completedAt=[DateTime]::UtcNow.ToString('o');tokens=1000}
  $countBefore = $completedDates.Count
  [void](Add-CompletedRecord $record)
  Assert (!(Add-CompletionFeedback $record)) 'Viewed completion should not create a card'
  Assert ($script:inbox.Count -eq 0) 'Viewed completion must not remain unread'
  Assert ($strikes.Count -eq 1) 'Viewed completion must still strike'
  Assert ($completedDates.Count -eq ($countBefore + 1)) 'Viewed completion must still earn merit'
  Assert ($script:suppressedCount -eq 1) 'Suppression should be diagnosable'
  $other = [pscustomobject]@{id='other-record';source='deepseek-harness';sessionId='other'}
  Assert (Add-CompletionFeedback $other) 'Other chat should create a card'
  $codex = [pscustomobject]@{id='codex-record';source='codex';sessionId='viewed'}
  Assert (Add-CompletionFeedback $codex) 'Unsupported source should retain its card'
  $view.sessionId = 'other'
  [IO.File]::WriteAllText((Join-Path $dataDir 'dsh-attention.json'), ($view | ConvertTo-Json))
  Assert (Clear-ViewedNotifications) 'Returning through host sidebar should clear only the viewed chat'
  Assert ($script:inbox.Count -eq 1 -and $script:inbox[0].source -eq 'codex') 'Other tools must retain unread state'
  Assert ($strikes.Count -eq 3) 'Marking viewed must not cancel completion strikes'
  $meritBeforeAnimation = $completedDates.Count
  $strikesBeforeAnimation = $script:strikeCount
  Start-StrikeFeedback $record
  Assert ($gainScale.ScaleX -lt 1 -and $gainScale.ScaleX -eq $gainScale.ScaleY) 'Merit popup should begin small'
  Update-StrikeFrame 0.05
  $earlyScale=$gainScale.ScaleX
  Update-StrikeFrame 0.2
  Assert ($gain.Text -eq ($word + ' +1')) 'Popup should match one completed task merit'
  Assert ($gain.Opacity -eq 1) 'Popup should be clearly visible during the strike'
  Assert (!$gain.IsHitTestVisible) 'Popup must not intercept clicks or dragging'
  Assert ($gainScale.ScaleX -gt 1 -and $gainScale.ScaleX -gt $earlyScale) 'Merit popup should grow with a small overshoot'
  $earlyY = $gainFloat.Y
  Update-StrikeFrame 0.9
  Assert ($gainFloat.Y -lt $earlyY) 'Merit text should rise above the fish'
  Assert ($gain.Opacity -gt 0 -and $gain.Opacity -lt 1) 'Merit text should fade naturally'
  Update-StrikeFrame 1.3
  Assert ($gain.Opacity -eq 0 -and $null -eq $script:animation) 'Popup must disappear after the strike'
  Assert ($gainScale.ScaleX -eq 0.55) 'Each popup must reset its scale for the next strike'
  Assert ($completedDates.Count -eq $meritBeforeAnimation) 'Animation must never award extra merit'
  Start-StrikeFeedback $record
  Update-StrikeFrame 0.2
  Assert ($script:strikeCount -eq ($strikesBeforeAnimation + 2) -and $gain.Opacity -eq 1) 'Each queued strike should show its own popup'
  Update-StrikeFrame 1.3
  # A slow host must not block dragging, tool expansion or other UI events.
  function Pump-Until($condition,[int]$timeoutMs) {
    $watch=[Diagnostics.Stopwatch]::StartNew()
    while (!(& $condition)) {
      if ($watch.ElapsedMilliseconds -gt $timeoutMs) { throw 'Navigation condition timed out' }
      $frame=New-Object Windows.Threading.DispatcherFrame
      $pulse=New-Object Windows.Threading.DispatcherTimer
      $pulse.Interval=[TimeSpan]::FromMilliseconds(20)
      $pulse.Add_Tick({ $frame.Continue=$false }.GetNewClosure())
      $pulse.Start()
      [Windows.Threading.Dispatcher]::PushFrame($frame)
      $pulse.Stop()
    }
  }
  $script:navigationEntry=$script:TestWorkerPath
  $controlPath=Join-Path $dataDir 'navigation-control.json'
  [IO.File]::WriteAllText($controlPath,(@{delay=1800;success=$false}|ConvertTo-Json))
  $strikes.Clear()
  $timer.Start()
  $script:NavigationPulses=0
  $responsiveTimer=New-Object Windows.Threading.DispatcherTimer
  $responsiveTimer.Interval=[TimeSpan]::FromMilliseconds(50)
  $responsiveTimer.Add_Tick({ $script:NavigationPulses++ })
  $responsiveTimer.Start()
  function Open-Task($record) { Start-Sleep -Milliseconds 1800; return $false }
  $slowRecord = [pscustomobject]@{id='slow-navigation';source='deepseek-harness';toolName='DeepSeek Harness';sessionId='session-11111111-1111-4111-8111-111111111111';title='Slow host';completedAt=[DateTime]::UtcNow.ToString('o')}
  $script:inbox = @($slowRecord,[pscustomobject]@{id='keep-tool';source='codex';toolName='Codex';sessionId='other';title='Keep other tool';completedAt=[DateTime]::UtcNow.ToString('o')})
  $script:expandedSource = 'deepseek-harness'
  Render-Inbox
  $clickWatch = [Diagnostics.Stopwatch]::StartNew()
  Click (@(Find-Buttons $noticeGroups 'OpenConversation')[0])
  $clickWatch.Stop()
  Assert ($clickWatch.ElapsedMilliseconds -lt 600) ('Navigation blocked the UI thread for ' + $clickWatch.ElapsedMilliseconds + 'ms')
  $jobId=$script:navigationJob.id
  Click (@(Find-Buttons $noticeGroups 'OpenConversation')[0])
  Assert ($script:navigationJob.id -eq $jobId) 'Repeated click must not launch duplicate workers'
  Click (@(Find-Buttons $noticeGroups 'ToolHeader') | Where-Object Tag -eq 'codex')
  Assert ($script:expandedSource -eq 'codex') 'Another tool must expand during navigation'
  Pump-Until { !$script:navigationJob } 10000
  Assert ($script:NavigationPulses -ge 12) 'UI dispatcher must continue running while the worker waits'
  Assert ($script:inbox.Count -eq 2) 'Failed worker must retain all reminders'
  $script:expandedSource='deepseek-harness';Render-Inbox
  Assert (@(Find-Buttons $noticeGroups 'OpenConversation')[0].IsEnabled) 'Failure must allow retry'
  [IO.File]::WriteAllText($controlPath,(@{delay=1200;success=$true}|ConvertTo-Json))
  Click (@(Find-Buttons $noticeGroups 'OpenConversation')[0])
  $newCompletion=$slowRecord.PSObject.Copy();$newCompletion.id='arrived-after-click'
  $script:inbox += $newCompletion
  Render-Inbox
  Pump-Until { !$script:navigationJob } 10000
  Assert ($script:inbox.Count -eq 2) 'Success must preserve other tools and new completions'
  Assert (@($script:inbox | Where-Object id -eq 'arrived-after-click').Count -eq 1) 'New completion must not be consumed by an old navigation result'
  [IO.File]::WriteAllText($controlPath,(@{delay=30000;success=$true}|ConvertTo-Json))
  $script:expandedSource='deepseek-harness';Render-Inbox
  Click (@(Find-Buttons $noticeGroups 'OpenConversation')[0])
  $script:navigationJob.timeoutMs=1400
  $workerId=$script:navigationJob.process.Id
  $pendingPath=Join-Path $dataDir 'dsh-navigation-request.json'
  [IO.File]::WriteAllText($pendingPath,(@{requestId=$script:navigationJob.id;sessionId=$slowRecord.sessionId;at=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json))
  $pulsesBefore=$script:NavigationPulses
  Pump-Until { !$script:navigationJob } 6000
  Assert ($script:NavigationPulses -gt $pulsesBefore + 10) 'Hung worker must not stop UI input'
  Assert ($script:inbox.Count -eq 2) 'Timeout must retain reminders'
  Assert (!(Test-Path -LiteralPath $pendingPath)) 'Timeout must cancel the exact pending DSH request'
  Pump-Until { @(Get-Process -Id $workerId -ErrorAction SilentlyContinue).Count -eq 0 } 2000
  $script:expandedSource='deepseek-harness';Render-Inbox
  Click (@(Find-Buttons $noticeGroups 'OpenConversation')[0])
  [IO.File]::WriteAllText($pendingPath,(@{requestId=$script:navigationJob.id;sessionId=$slowRecord.sessionId;at=[DateTime]::UtcNow.ToString('o')}|ConvertTo-Json))
  Click (@(Find-Buttons $noticeGroups 'DismissConversation') | Where-Object Tag -eq ('deepseek-harness|' + $slowRecord.sessionId))
  Assert (!$script:navigationJob) 'Dismissing a pending conversation must cancel its worker'
  Assert (!(Test-Path -LiteralPath $pendingPath)) 'Dismiss must cancel pending navigation'
  Assert ($script:inbox.Count -eq 1 -and $script:inbox[0].source -eq 'codex') 'Dismiss must preserve another tool'
  $responsiveTimer.Stop()
  Write-Output ('Slow navigation returned in ' + $clickWatch.ElapsedMilliseconds + 'ms; dispatcher stayed responsive; duplicate, failure, success/new-arrival and hung-worker cancellation checks passed.')
  Write-Output 'WPF grouping, exclusive expansion, title updates, unsupported navigation, conversation dismiss and persistence passed.'
'@
$source = $source.Replace('  Start-PetMessageLoop', $checks)
Invoke-Expression $source
