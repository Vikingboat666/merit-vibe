$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Windows.Forms
. (Join-Path $PSScriptRoot 'navigation.ps1')
. (Join-Path $PSScriptRoot 'inbox.ps1')
. (Join-Path $PSScriptRoot 'attention.ps1')
. (Join-Path $PSScriptRoot 'pet-lifecycle.ps1')
. (Join-Path $PSScriptRoot 'fullscreen.ps1')
. (Join-Path $PSScriptRoot 'localization.ps1')
$dataDir = $env:MERIT_VIBE_HOME
if (!$dataDir) { $dataDir = Join-Path $env:USERPROFILE '.merit-vibe' }
[void][IO.Directory]::CreateDirectory($dataDir)
$hash = [Security.Cryptography.SHA256]::Create()
$key = [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($dataDir.ToLowerInvariant()))).Replace('-', '')
$mutex = New-Object Threading.Mutex($false, ('Local\MeritVibe-' + $key))
if (!$mutex.WaitOne(0)) { $mutex.Dispose(); exit }
$stopFile = Join-Path $dataDir 'pet-stop'
Remove-Item -LiteralPath $stopFile -ErrorAction SilentlyContinue
$statusPath = Join-Path $dataDir 'pet-status.json'
$window = $null
$script:tray = $null
$script:exitProcess = $null
$script:petHidden = $false
$script:controlId = $null
$script:controlError = $null
$script:lastControlPoll = [DateTime]::MinValue
$script:fullScreenHidden = $false
$script:fullScreenCandidate = $false
$script:fullScreenCandidateAt = [DateTime]::MinValue
$script:lastFullScreenPoll = [DateTime]::MinValue
$script:notificationState = -1
$script:meritSettings = @{}
try { $script:meritSettings = Get-Content -Raw -Encoding UTF8 -ErrorAction Stop -LiteralPath (Join-Path $dataDir 'settings.json') | ConvertFrom-Json } catch {}
$script:languagePreference = if($script:meritSettings.language){$script:meritSettings.language}else{'auto'}
$script:displayLanguage = Resolve-MeritLanguage $script:languagePreference
$script:displayCulture = [Globalization.CultureInfo]::GetCultureInfo($script:displayLanguage)
try {
  if ($script:meritSettings.enabled -eq $false) { return }
  [xml]$markup = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'pet.xaml')
  $window = [Windows.Markup.XamlReader]::Load((New-Object Xml.XmlNodeReader $markup))
  if ($env:MERIT_VIBE_PET_INSPECT -eq '1') { $window.ShowInTaskbar = $true }
  function Read-PetSprite([string]$path) {
    $bitmap = New-Object Windows.Media.Imaging.BitmapImage
    $bitmap.BeginInit()
    $bitmap.CacheOption = [Windows.Media.Imaging.BitmapCacheOption]::OnLoad
    $bitmap.UriSource = [Uri]$path
    $bitmap.EndInit(); $bitmap.Freeze()
    return $bitmap
  }
  $window.FindName('BodySprite').Source = Read-PetSprite (Join-Path $PSScriptRoot '../assets/images/wooden-fish-side.png')
  $window.FindName('MalletSprite').Source = Read-PetSprite (Join-Path $PSScriptRoot '../assets/images/mallet.png')
  $scene = $window.FindName('Scene'); $fish = $window.FindName('FishBox')
  $impact = $window.FindName('Impact'); $mallet = $window.FindName('Mallet')
  $gain = $window.FindName('MeritGain'); $gainFloat = $window.FindName('GainFloat'); $gainScale = $window.FindName('GainScale')
  $merit = $window.FindName('Merit'); $detail = $window.FindName('Detail')
  $notification = $window.FindName('Notification')
  $endedText = Get-MeritText 'completion.ended'
  $word = Get-MeritText 'merit.word'
  $todayLabel = (Get-MeritText 'merit.today' @{count=''}).Trim()
  $totalLabel = (Get-MeritText 'merit.total' @{count=''}).Trim()
  $todayMerit = $window.FindName('TodayMerit')
  $completedDates = New-Object 'Collections.Generic.List[datetime]'
  function Add-CompletedRecord($record) {
    if (!$record -or ($record.status -and $record.status -ne 'completed')) { return $false }
    if (!(Test-MeritRecordEnabled $record)) { return $false }
    $date = [DateTimeOffset]::MinValue
    if (![DateTimeOffset]::TryParse([string]$record.completedAt, [ref]$date)) { return $false }
    $completedDates.Add($date.LocalDateTime.Date)
    return $true
  }
  function Update-MeritDisplay {
    $script:todayCount = @($completedDates | Where-Object { $_ -eq [DateTime]::Today }).Count
    $todayMerit.Text = Get-MeritText 'merit.today' @{count=(Format-MeritNumber $script:todayCount)}
    $totalItem.Header = Get-MeritText 'merit.total' @{count=(Format-MeritNumber $completedDates.Count)}
  }
  $seen = New-Object 'Collections.Generic.HashSet[string]'
  $script:inbox = @()
  $strikes = New-Object Collections.Queue
  $script:strikeCount = 0
  $script:lastStrikeSource = $null
  $script:suppressedCount = 0
  $script:expandedSource = $null
  $script:noticePages = @{}
  $script:navigationJob = $null
  $script:navigationErrorKey = $null
  $script:navigationEntry = Join-Path $PSScriptRoot 'navigation.ps1'
  $inboxPath = Join-Path $dataDir 'pet-inbox.json'
  $noticeGroups = $window.FindName('NoticeGroups')
  function Save-Inbox {
    $json = ConvertTo-Json -InputObject @($script:inbox) -Depth 8
    [IO.File]::WriteAllText($inboxPath + '.tmp', $json, (New-Object Text.UTF8Encoding $false))
    Move-Item -LiteralPath ($inboxPath + '.tmp') -Destination $inboxPath -Force
  }
  function Remove-Conversation([string]$key) {
    if ($script:navigationJob -and $script:navigationJob.key -eq $key) { Stop-ConversationNavigation }
    $script:inbox = @($script:inbox | Where-Object { (Get-ConversationKey $_) -ne $key })
    Save-Inbox
    Render-Inbox
  }
  function Stop-ConversationNavigation {
    $job = $script:navigationJob
    if (!$job) { return }
    $script:navigationJob = $null
    try { if (!$job.process.HasExited) { $job.process.Kill() } } catch {}
    $job.process.Dispose()
    # A killed worker must not leave a request that could navigate later.
    if ($job.source -eq 'deepseek-harness') {
      $requestPath = Join-Path $dataDir 'dsh-navigation-request.json'
      try {
        $pending = Get-Content -Raw -Encoding UTF8 -ErrorAction Stop -LiteralPath $requestPath | ConvertFrom-Json
        if ($pending.requestId -eq $job.id) { Remove-Item -LiteralPath $requestPath -ErrorAction SilentlyContinue }
      } catch {}
    }
    foreach ($suffix in @('.request.json','.result.json','.result.json.tmp')) {
      Remove-Item -LiteralPath (Join-Path $job.directory ($job.id + $suffix)) -ErrorAction SilentlyContinue
    }
  }
  function Start-ConversationNavigation($record) {
    if ($script:navigationJob -or !(Get-TaskUri $record)) { return }
    $key = Get-ConversationKey $record
    $script:navigationErrorKey = $null
    $id = [guid]::NewGuid().ToString('N')
    $directory = Join-Path $dataDir 'navigation-jobs'
    [void][IO.Directory]::CreateDirectory($directory)
    $request = @{jobId=$id;source=[string]$record.source;sessionId=[string]$record.sessionId;at=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json
    $path = Join-Path $directory ($id + '.request.json')
    [IO.File]::WriteAllText($path,$request,(New-Object Text.UTF8Encoding $false))
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = (Get-Command powershell.exe -ErrorAction Stop).Source
    $info.Arguments = '-NoProfile -NonInteractive -File "' + $script:navigationEntry + '" -NavigationJobId ' + $id
    $info.UseShellExecute = $false; $info.CreateNoWindow = $true
    $info.EnvironmentVariables['MERIT_VIBE_HOME'] = $dataDir
    try {
      $process = [Diagnostics.Process]::Start($info)
      [void][MeritVibeNavigationPermission]::AllowSetForegroundWindow($process.Id)
      $script:navigationJob = @{id=$id;key=$key;source=$record.source;process=$process;directory=$directory;clock=[Diagnostics.Stopwatch]::StartNew();timeoutMs=$(if($record.source -eq 'claude-code'){24000}elseif($record.source -in @('deepseek-harness','workbuddy')){10000}else{6000});ids=@($script:inbox | Where-Object { (Get-ConversationKey $_) -eq $key } | ForEach-Object { [string]$_.id })}
    } catch { Remove-Item -LiteralPath $path -ErrorAction SilentlyContinue }
    Render-Inbox
  }
  function Update-ConversationNavigation {
    $job = $script:navigationJob
    if (!$job) { return }
    $expired = $job.clock.ElapsedMilliseconds -ge $job.timeoutMs
    $finished = $false
    try { $finished = $job.process.HasExited } catch { $finished = $true }
    if (!$expired -and !$finished) { return }
    $success = $false
    $result = $null
    if (!$expired -and $finished) {
      try {
        $result = Get-Content -Raw -Encoding UTF8 -ErrorAction Stop -LiteralPath (Join-Path $job.directory ($job.id + '.result.json')) | ConvertFrom-Json
        $success = $result.jobId -eq $job.id -and $result.success -is [bool] -and $result.success -eq $true
      } catch {}
    }
    $openedIds = $job.ids
    try {
      @{jobId=$job.id;source=$job.source;at=[DateTime]::UtcNow.ToString('o');status=$(if($expired){'timeout'}elseif($success){'opened'}else{'failed'});phase=$result.phase;error=$result.error} | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $dataDir 'navigation-last.json')
    } catch {}
    Stop-ConversationNavigation
    if ($success) {
      # Do not consume completions which arrived after the click started.
      $script:inbox = @($script:inbox | Where-Object { [string]$_.id -notin $openedIds })
      Save-Inbox
    } else { $script:navigationErrorKey = $job.key }
    Render-Inbox
  }
  function Add-CompletionFeedback($record) {
    $strikes.Enqueue($record)
    if (Test-ConversationViewed $record $dataDir) { $script:suppressedCount++; return $false }
    $script:inbox += $record
    return $true
  }
  function Clear-ViewedNotifications {
    $remaining = @($script:inbox | Where-Object { !(Test-ConversationViewed $_ $dataDir) })
    if ($remaining.Count -eq $script:inbox.Count) { return $false }
    $script:inbox = $remaining
    return $true
  }
  function New-NoticeText([string]$value, [double]$size, [string]$color) {
    $text = New-Object Windows.Controls.TextBlock
    $text.Text = $value
    $text.FontSize = $size
    $text.Foreground = [Windows.Media.BrushConverter]::new().ConvertFromString($color)
    return $text
  }
  function New-NoticeButton([string]$text) {
    $button = New-Object Windows.Controls.Button
    $button.Content = $text
    $button.Style = $window.FindResource('NoticeButton')
    return $button
  }
  function Render-Inbox {
    $noticeGroups.Children.Clear()
    $groups = @(Get-InboxGroups $script:inbox)
    if (!$groups.Count) { $notification.Visibility = 'Collapsed'; $merit.Text = ''; return }
    $notification.Visibility = 'Visible'
    if ($script:expandedSource -and $script:expandedSource -notin @($groups | ForEach-Object { $_.source })) { $script:expandedSource = $null }
    $first = $groups[0].conversations.Values | Select-Object -First 1
    $merit.Text = $groups[0].name + ' / ' + $first.record.title
    # Reserve room for the largest strike animation, tool headers, shadows and paging.
    # Regular groups grow naturally; very large groups use pages instead of a scroll area.
    $pageSize = [Math]::Max(1, [Math]::Floor(([Windows.SystemParameters]::WorkArea.Height - 400 - 50 * $groups.Count) / 90))
    foreach ($group in $groups) {
      $expanded = $script:expandedSource -eq $group.source
      $card = New-Object Windows.Controls.Border
      $card.Tag = $group.source
      $card.Background = [Windows.Media.BrushConverter]::new().ConvertFromString('#F2F7F7FA')
      $card.BorderBrush = [Windows.Media.BrushConverter]::new().ConvertFromString('#E6FFFFFF')
      $card.BorderThickness = 1
      $card.CornerRadius = 18
      $card.Margin = '0,0,0,8'
      $shadow = New-Object Windows.Media.Effects.DropShadowEffect
      $shadow.BlurRadius = 12; $shadow.ShadowDepth = 2; $shadow.Opacity = 0.13; $shadow.Direction = 270
      $card.Effect = $shadow
      $body = New-Object Windows.Controls.StackPanel
      $card.Child = $body
      $header = New-NoticeButton ''
      $header.Tag = $group.source
      $header.Name = 'ToolHeader'
      $headerContent = New-Object Windows.Controls.DockPanel
      $chevron = New-Object Windows.Controls.Border
      $chevron.Name = 'GroupChevron'; $chevron.Width = 16; $chevron.Height = 16
      $chevronPath = New-Object Windows.Shapes.Path
      $chevronPath.Width = 10; $chevronPath.Height = 6; $chevronPath.Stretch = 'Uniform'; $chevronPath.UseLayoutRounding = $false
      $chevronPath.Data = [Windows.Media.Geometry]::Parse('M 0,0 L 4,4 L 8,0')
      $chevronPath.Stroke = [Windows.Media.BrushConverter]::new().ConvertFromString('#777C87')
      $chevronPath.StrokeThickness = 1.6; $chevronPath.StrokeStartLineCap = 'Round'; $chevronPath.StrokeEndLineCap = 'Round'; $chevronPath.StrokeLineJoin = 'Round'
      $chevronPath.HorizontalAlignment = 'Center'; $chevronPath.VerticalAlignment = 'Center'
      $chevronPath.RenderTransformOrigin = '0.5,0.5'
      if ($expanded) { $chevronPath.RenderTransform = New-Object Windows.Media.RotateTransform 180 }
      $chevron.Child = $chevronPath
      $chevron.Margin = '8,0,0,0'; $chevron.VerticalAlignment = 'Center'
      [Windows.Controls.DockPanel]::SetDock($chevron, 'Right')
      [void]$headerContent.Children.Add($chevron)
      $badge = New-Object Windows.Controls.Border
      $badge.Background = [Windows.Media.BrushConverter]::new().ConvertFromString('#E4E7ED')
      $badge.CornerRadius = 8; $badge.MinWidth = 22; $badge.Padding = '5,2'
      $countText = New-NoticeText ([string]$group.conversations.Count) 11 '#5D6370'
      $countText.HorizontalAlignment = 'Center'
      $badge.Child = $countText
      [Windows.Controls.DockPanel]::SetDock($badge, 'Right')
      [void]$headerContent.Children.Add($badge)
      $toolText = New-NoticeText $group.name 12 '#414753'
      $toolText.FontWeight = 'SemiBold'; $toolText.VerticalAlignment = 'Center'
      [void]$headerContent.Children.Add($toolText)
      $header.Content = $headerContent
      [Windows.Automation.AutomationProperties]::SetName($header, ($group.name + ' (' + $group.conversations.Count + ')'))
      $header.Add_Click({
        param($sender, $eventArgs)
        $eventArgs.Handled = $true
        if ($script:expandedSource -eq $sender.Tag) { $script:expandedSource = $null } else { $script:expandedSource = $sender.Tag }
        Render-Inbox
      })
      [void]$body.Children.Add($header)
      [void]$noticeGroups.Children.Add($card)
      if (!$expanded) { continue }
      $separator = New-Object Windows.Controls.Border
      $separator.Height = 1; $separator.Margin = '12,0,12,4'
      $separator.Background = [Windows.Media.BrushConverter]::new().ConvertFromString('#18727987')
      [void]$body.Children.Add($separator)
      $conversations = @($group.conversations.Values)
      $pageCount = [int][Math]::Ceiling($conversations.Count / $pageSize)
      $page = 0
      if ($script:noticePages.ContainsKey($group.source)) { $page = [Math]::Min($script:noticePages[$group.source], $pageCount - 1) }
      $script:noticePages[$group.source] = $page
      foreach ($conversation in ($conversations | Select-Object -Skip ($page * $pageSize) -First $pageSize)) {
        $record = $conversation.record
        $row = New-Object Windows.Controls.DockPanel
        $row.Margin = '5,0,7,6'
        $close = New-NoticeButton ([char]0x00D7).ToString()
        $close.Tag = $conversation.key; $close.Name = 'DismissConversation'
        $close.Width = 24; $close.Height = 24; $close.Padding = 0
        $close.Margin = '2,6,0,0'; $close.VerticalAlignment = 'Top'
        $close.Foreground = [Windows.Media.BrushConverter]::new().ConvertFromString('#878C97')
        $close.HorizontalContentAlignment = 'Center'
        $close.FontSize = 16
        $close.ToolTip = Get-MeritText 'task.dismiss'
        [Windows.Automation.AutomationProperties]::SetName($close, $close.ToolTip)
        [Windows.Controls.DockPanel]::SetDock($close, 'Right')
        $close.Add_Click({ param($sender,$eventArgs) $eventArgs.Handled = $true; Remove-Conversation $sender.Tag })
        [void]$row.Children.Add($close)
        $title = $record.title
        if (!$title) { $title = Get-MeritText 'task.unnamed' }
        $open = New-NoticeButton ''
        $open.Tag = $record; $open.Name = 'OpenConversation'
        $open.Padding = '8,6'
        $content = New-Object Windows.Controls.StackPanel
        $text = New-NoticeText $title 13 '#20242B'
        $text.FontWeight = 'Medium'; $text.TextTrimming = 'CharacterEllipsis'
        $text.TextWrapping = 'Wrap'; $text.MaxHeight = 40; $text.MaxWidth = 216
        [void]$content.Children.Add($text)
        $metadata = New-Object Windows.Controls.DockPanel
        $metadata.Margin = '0,5,0,0'
        $when = ''
        try { $when = ([DateTimeOffset]$record.completedAt).LocalDateTime.ToString('g',$script:displayCulture) } catch {}
        $timeText = New-NoticeText $when 10 '#858B96'
        $timeText.Margin = '10,0,0,0'
        [Windows.Controls.DockPanel]::SetDock($timeText, 'Right')
        [void]$metadata.Children.Add($timeText)
        $completed = Get-MeritText 'completion.done'
        if ($conversation.count -gt 1) { $completed = Get-MeritText 'completion.repeat' @{count=(Format-MeritNumber $conversation.count)} }
        $stateText = New-NoticeText $completed 10 '#747B86'
        $stateText.TextTrimming = 'CharacterEllipsis'
        [void]$metadata.Children.Add($stateText)
        [void]$content.Children.Add($metadata)
        $open.Content = $content
        $open.ToolTip = $title
        if ($script:navigationErrorKey -eq $conversation.key) {
          $open.ToolTip = Get-MeritText 'task.openFailed'
        }
        if ($script:navigationJob) {
          $open.IsEnabled = $false
          $open.ToolTip = Get-MeritText 'task.opening'
        }
        [Windows.Automation.AutomationProperties]::SetName($open, ($title + ' (' + $conversation.count + ')'))
        if (!(Get-TaskUri $record)) {
          $open.Cursor = 'Arrow'
          $open.ToolTip = $title + ' / ' + (Get-MeritText 'task.unavailable')
        }
        $open.Add_Click({
          param($sender,$eventArgs)
          $eventArgs.Handled = $true
          if (!(Get-TaskUri $sender.Tag)) { return }
          Start-ConversationNavigation $sender.Tag
        })
        [void]$row.Children.Add($open)
        [void]$body.Children.Add($row)
      }
      if ($pageCount -gt 1) {
        $paging = New-Object Windows.Controls.DockPanel
        $paging.Margin = '8,0,8,6'
        foreach ($step in @(-1, 1)) {
          $glyph = if ($step -lt 0) { [char]0x2039 } else { [char]0x203A }
          $button = New-NoticeButton ([string]$glyph)
          $button.Name = if ($step -lt 0) { 'PreviousPage' } else { 'NextPage' }
          $button.Tag = @{ source = $group.source; page = $page + $step }
          $button.Width = 32; $button.Height = 28; $button.Padding = 0
          $button.FontSize = 18; $button.HorizontalContentAlignment = 'Center'
          $button.IsEnabled = ($page + $step -ge 0 -and $page + $step -lt $pageCount)
          $button.ToolTip = if ($step -lt 0) { Get-MeritText 'page.previous' } else { Get-MeritText 'page.next' }
          [Windows.Automation.AutomationProperties]::SetName($button, $button.ToolTip)
          [Windows.Controls.DockPanel]::SetDock($button, $(if ($step -lt 0) { 'Left' } else { 'Right' }))
          $button.Add_Click({
            param($sender,$eventArgs)
            $eventArgs.Handled = $true
            $script:noticePages[$sender.Tag.source] = $sender.Tag.page
            Render-Inbox
          })
          [void]$paging.Children.Add($button)
        }
        $pageText = New-NoticeText ($page + 1).ToString() 10 '#747B86'
        $pageText.Text += ' / ' + $pageCount
        $pageText.HorizontalAlignment = 'Center'; $pageText.VerticalAlignment = 'Center'
        [void]$paging.Children.Add($pageText)
        [void]$body.Children.Add($paging)
      }
    }
  }
  $notification.Add_MouseLeftButtonDown({ param($sender,$eventArgs) $eventArgs.Handled = $true })
  if (Test-Path -LiteralPath $inboxPath) {
    try {
      $savedItems = Get-Content -Encoding UTF8 -Raw -LiteralPath $inboxPath | ConvertFrom-Json
      $script:inbox = @($savedItems | Where-Object { $_ })
    } catch {}
  }
  Render-Inbox
  $recordsDir = Join-Path $dataDir 'records'
  [void][IO.Directory]::CreateDirectory($recordsDir)
  foreach ($file in Get-ChildItem -LiteralPath $recordsDir -Filter '*.json') {
    try {
      $record = Get-Content -Encoding UTF8 -Raw -LiteralPath $file.FullName | ConvertFrom-Json
      [void](Add-CompletedRecord $record)
      [void]$seen.Add($file.Name)
    } catch {}
  }
  $fish.Width = 165; $fish.Height = 152
  if (!$script:inbox.Count) { $merit.Text = $word + ' ' + $completedDates.Count }
  $detail.Text = 'MERIT VIBE'
  $area = [Windows.SystemParameters]::WorkArea
  $window.MaxHeight = $area.Height - 20
  $window.Left = $area.Right - 355; $window.Top = $area.Bottom - $window.Height - 10
  function Keep-PetOnScreen {
    # Expanding near a screen edge must keep every card and its shadow on screen.
    $window.Top = [Math]::Max($area.Top + 10, [Math]::Min($window.Top, $area.Bottom - $window.ActualHeight - 10))
    $window.Left = [Math]::Max($area.Left + 10, [Math]::Min($window.Left, $area.Right - $window.ActualWidth - 10))
  }
  $window.Add_SizeChanged({ if ($window.IsLoaded) { Keep-PetOnScreen } })
  $window.Add_MouseLeftButtonDown({ try { $window.DragMove() } catch {} })
  # Context actions use the same CLI/settings as lifecycle hooks.
  function Invoke-Merit([string]$command) {
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = $env:MERIT_VIBE_NODE
    $info.Arguments = '"' + $env:MERIT_VIBE_CLI + '" ' + $command
    $info.UseShellExecute = $false; $info.CreateNoWindow = $true
    $info.EnvironmentVariables['MERIT_VIBE_HOME'] = $dataDir
    return [Diagnostics.Process]::Start($info)
  }
  $menu = New-Object Windows.Controls.ContextMenu
  $menu.Style = $window.FindResource('PetContextMenu')
  $totalItem = New-Object Windows.Controls.MenuItem
  $totalItem.IsEnabled = $false; $totalItem.Focusable = $false; $totalItem.FontSize = 12
  [void]$menu.Items.Add($totalItem)
  $separator = New-Object Windows.Controls.Separator; $separator.Style = $window.FindResource('PetMenuSeparator')
  [void]$menu.Items.Add($separator)
  Update-MeritDisplay
  $soundSwitch = New-Object Windows.Controls.MenuItem
  $soundSwitch.Name = 'ToggleSound'; $soundSwitch.Header = Get-MeritText 'menu.sound'
  $soundSwitch.IsCheckable = $true; $soundSwitch.StaysOpenOnClick = $true
  $soundSwitch.IsChecked = $script:meritSettings.sound -ne $false
  [Windows.Automation.AutomationProperties]::SetName($soundSwitch, $soundSwitch.Header)
  $script:soundProcess = $null
  function Update-SoundSwitch {
    if ($script:soundProcess) {
      if (!$script:soundProcess.HasExited) { return }
      if ($script:soundProcess.ExitCode -ne 0) { $soundSwitch.IsChecked = !$soundSwitch.IsChecked }
      $script:soundProcess.Dispose(); $script:soundProcess = $null
    }
    try {
      $config = Get-Content -Raw -Encoding UTF8 -ErrorAction Stop -LiteralPath (Join-Path $dataDir 'settings.json') | ConvertFrom-Json
      $soundSwitch.IsChecked = $config.sound -ne $false
    } catch {}
    $soundSwitch.IsEnabled = $true
  }
  $soundSwitch.Add_Click({
    param($sender, $eventArgs)
    $eventArgs.Handled = $true
    $sender.IsEnabled = $false
    try {
      $command = if ($sender.IsChecked) { 'unmute' } else { 'mute' }
      $script:soundProcess = Invoke-Merit $command
    } catch { $sender.IsChecked = !$sender.IsChecked; Update-SoundSwitch }
  })
  [void]$menu.Items.Add($soundSwitch)
  $languageMenu = New-Object Windows.Controls.MenuItem
  $languageMenu.Name = 'SelectLanguage'; $languageMenu.Header = Get-MeritText 'menu.language'
  $languageMenu.ItemContainerStyle = $window.FindResource('PetMenuItem')
  $script:languageProcess = $null
  foreach($code in @('auto')+$script:languageCodes) {
    $option=New-Object Windows.Controls.MenuItem
    $option.Tag=$code; $option.IsCheckable=$true
    $option.Header=if($code -eq 'auto'){Get-MeritText 'language.auto'}else{$script:languageCatalogs[$code].PSObject.Properties['language.name'].Value}
    $option.Add_Click({
      param($sender,$eventArgs)
      $eventArgs.Handled=$true
      $languageMenu.IsEnabled=$false
      try { $script:languageProcess=Invoke-Merit ('language '+$sender.Tag) }
      catch { Update-PetLanguage }
    })
    [void]$languageMenu.Items.Add($option)
  }
  [void]$menu.Items.Add($languageMenu)
  function Update-PetLanguage {
    if($script:languageProcess) {
      if(!$script:languageProcess.HasExited){return}
      $script:languageProcess.Dispose();$script:languageProcess=$null
    }
    $languageMenu.IsEnabled=$true
    try {
      $config=Get-Content -Raw -Encoding UTF8 -ErrorAction Stop -LiteralPath (Join-Path $dataDir 'settings.json')|ConvertFrom-Json
      $preference=if($config.language){[string]$config.language}else{'auto'}
    } catch { $preference=$script:languagePreference }
    $selected=Resolve-MeritLanguage $preference
    $changed=$selected -ne $script:displayLanguage
    $script:languagePreference=$preference
    $script:displayLanguage=$selected
    $script:displayCulture=[Globalization.CultureInfo]::GetCultureInfo($selected)
    foreach($option in $languageMenu.Items){
      $option.IsChecked=$option.Tag -eq $preference
      if($option.Tag -eq 'auto'){$option.Header=Get-MeritText 'language.auto'}
    }
    if(!$changed){return}
    $script:endedText=Get-MeritText 'completion.ended'
    $script:word=Get-MeritText 'merit.word'
    $script:todayLabel=(Get-MeritText 'merit.today' @{count=''}).Trim()
    $script:totalLabel=(Get-MeritText 'merit.total' @{count=''}).Trim()
    $soundSwitch.Header=Get-MeritText 'menu.sound'
    [Windows.Automation.AutomationProperties]::SetName($soundSwitch,$soundSwitch.Header)
    $languageMenu.Header=Get-MeritText 'menu.language'
    $showItem.Header=Get-MeritText 'menu.show'
    $hideItem.Header=Get-MeritText 'menu.hide'
    $exitItem.Header=Get-MeritText 'menu.exit'
    $gain.Text=Get-MeritText 'merit.gain' @{count=(Format-MeritNumber 1)}
    if($script:tray){$script:tray.Text=if($window.IsVisible){'Merit Vibe'}else{Get-MeritText 'tray.restore'}}
    Update-MeritDisplay;Render-Inbox
  }
  $showItem = New-Object Windows.Controls.MenuItem
  $showItem.Name = 'ShowPet'; $showItem.Header = Get-MeritText 'menu.show'
  $showItem.Add_Click({ Set-PetVisibility $true })
  [void]$menu.Items.Add($showItem)
  $hideItem = New-Object Windows.Controls.MenuItem
  $hideItem.Name = 'HidePet'
  $hideItem.Header = Get-MeritText 'menu.hide'
  $hideItem.Add_Click({ Set-PetVisibility $false })
  [void]$menu.Items.Add($hideItem)
  $separator = New-Object Windows.Controls.Separator; $separator.Style = $window.FindResource('PetMenuSeparator')
  [void]$menu.Items.Add($separator)
  $exitItem = New-Object Windows.Controls.MenuItem
  $exitItem.Name = 'ExitPet'; $exitItem.Foreground = [Windows.Media.BrushConverter]::new().ConvertFromString('#D74B48')
  $exitItem.Header = Get-MeritText 'menu.exit'
  $exitItem.Add_Click({ Request-PetExit })
  [void]$menu.Items.Add($exitItem)
  $menu.Add_Opened({
    Update-PetLanguage; Update-MeritDisplay; Update-SoundSwitch
    $showItem.Visibility = if ($script:petHidden) { 'Visible' } else { 'Collapsed' }
    $hideItem.Visibility = if ($script:petHidden) { 'Collapsed' } else { 'Visible' }
  })
  Update-SoundSwitch
  Update-PetLanguage
  $window.ContextMenu = $menu
  Initialize-PetTray
  $script:animation = $null
  function Start-StrikeFeedback($strike) {
    $script:strikeCount++
    $script:lastStrikeSource = $strike.source
    if ($script:fullScreenHidden) { return }
    $energy = 0.12
    if ($null -ne $strike.tokens) { $energy = [Math]::Min(1.0, [Math]::Log10(1 + $strike.tokens / 1000) / 3) }
    $fish.Width = 190 * (0.75 + 0.65 * $energy); $fish.Height = 175 * (0.75 + 0.65 * $energy)
    # Merit is currently one per completed task, independent of token count.
    $gain.Text = Get-MeritText 'merit.gain' @{count=(Format-MeritNumber 1)}
    $gain.Opacity = 0; $gainFloat.Y = 12; $gainScale.ScaleX = 0.55; $gainScale.ScaleY = 0.55
    $script:animation = [Diagnostics.Stopwatch]::StartNew()
  }
  function Update-StrikeFrame([double]$t) {
    $impact.ScaleX = 1 + 0.08 * [Math]::Exp(-4 * $t) * [Math]::Sin(18 * $t)
    $impact.ScaleY = 1 - 0.06 * [Math]::Exp(-4 * $t) * [Math]::Sin(18 * $t)
    $mallet.Angle = 15 - 27 * [Math]::Exp(-5 * $t)
    $progress = [Math]::Min(1.0, $t / 1.15)
    $gainFloat.Y = 12 - 22 * (1 - [Math]::Pow(1 - $progress, 2))
    $pop = [Math]::Min(1.0, $t / 0.32) - 1
    $scale = 0.55 + 0.55 * (1 + 2.70158 * [Math]::Pow($pop, 3) + 1.70158 * [Math]::Pow($pop, 2))
    $gainScale.ScaleX = $scale; $gainScale.ScaleY = $scale
    $gain.Opacity = if ($t -lt 0.08) { [Math]::Max(0.0, $t / 0.08) } elseif ($t -le 0.65) { 1.0 } else { [Math]::Max(0.0, 1.0 - ($t - 0.65) / 0.5) }
    if ($t -gt 1.2) {
      $script:animation = $null; $fish.Width = 165; $fish.Height = 152
      $impact.ScaleX = 1; $impact.ScaleY = 1; $mallet.Angle = 15
      $gain.Opacity = 0; $gainFloat.Y = 12; $gainScale.ScaleX = 0.55; $gainScale.ScaleY = 0.55
    }
  }
  $script:lastPoll = [DateTime]::MinValue
  $timer = New-Object Windows.Threading.DispatcherTimer
  $timer.Interval = [TimeSpan]::FromMilliseconds(33)
  $timer.Add_Tick({
    if (Test-Path -LiteralPath $stopFile) { $window.Close(); return }
    Update-PetControl
    Update-FullScreenVisibility
    Update-ConversationNavigation
    if (([DateTime]::UtcNow - $script:lastPoll).TotalSeconds -ge 1) {
      $script:lastPoll = [DateTime]::UtcNow
      $arrivals = @()
      foreach ($file in Get-ChildItem -LiteralPath $recordsDir -Filter '*.json') {
        if (!$seen.Contains($file.Name)) {
          try {
            $record = Get-Content -Encoding UTF8 -Raw -LiteralPath $file.FullName | ConvertFrom-Json
            [void]$seen.Add($file.Name)
            if (Add-CompletedRecord $record) { $arrivals += $record }
          } catch {}
        }
      }
      $inboxChanged = $false
      foreach ($arrival in $arrivals | Sort-Object completedAt,id) {
        $inboxChanged = (Add-CompletionFeedback $arrival) -or $inboxChanged
      }
      # Returning through the host's own sidebar also marks that exact chat as viewed.
      $inboxChanged = (Clear-ViewedNotifications) -or $inboxChanged
      if ($inboxChanged) { Save-Inbox; Render-Inbox }
      Update-MeritDisplay
      Update-SoundSwitch
      Update-PetLanguage
$statusJson = @{ heartbeat = [DateTime]::UtcNow.ToString('o'); pid = $PID; visible = $window.IsVisible; hidden = $script:petHidden; fullScreenHidden = $script:fullScreenHidden; notificationState = $script:notificationState; trayVisible = $script:tray.Visible; controlId = $script:controlId; controlError = $script:controlError; lifecycleVersion = 2; language = $script:displayLanguage; languagePreference = $script:languagePreference; total = $completedDates.Count; today = $script:todayCount; unread = $script:inbox.Count; groups = @((Get-InboxGroups $script:inbox) | ForEach-Object { @{ source = $_.source; conversations = $_.conversations.Count; completions = $_.count } }); expandedSource = $script:expandedSource; notice = $merit.Text; navigating = [bool]$script:navigationJob; strikes = $script:strikeCount; gainVisible = ($gain.Opacity -gt 0); gainText = $(if ($gain.Opacity -gt 0) { $gain.Text } else { '' }); suppressed = $script:suppressedCount; lastStrikeSource = $script:lastStrikeSource; left = $window.Left; top = $window.Top } | ConvertTo-Json
      [IO.File]::WriteAllText($statusPath, $statusJson)
    }
    if (!$script:animation -and $strikes.Count -gt 0) {
      Start-StrikeFeedback ($strikes.Dequeue())
    }
    if ($script:animation) {
      Update-StrikeFrame $script:animation.Elapsed.TotalSeconds
    }
  })
  $window.Add_Loaded({ Keep-PetOnScreen; $timer.Start() })
  Start-PetMessageLoop
} catch {
  @{ error = $_.Exception.Message; at = [DateTime]::UtcNow.ToString('o') } | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath (Join-Path $dataDir 'pet-error.json')
  throw
} finally {
  if ($timer) { $timer.Stop() }
  if ($script:navigationJob) { Stop-ConversationNavigation }
  if ($window) { $window.Close() }
  if ($script:tray) { $script:tray.Visible = $false; $script:tray.Dispose() }
  if ($script:trayMenu) { $script:trayMenu.IsOpen = $false }
  if ($script:soundProcess) { $script:soundProcess.Dispose() }
  if ($script:languageProcess) { $script:languageProcess.Dispose() }
  if ($script:trayIcon) { $script:trayIcon.Dispose() }
  if ($script:exitProcess) { $script:exitProcess.Dispose() }
  Remove-Item -LiteralPath $statusPath -ErrorAction SilentlyContinue
  $mutex.ReleaseMutex(); $mutex.Dispose()
}
