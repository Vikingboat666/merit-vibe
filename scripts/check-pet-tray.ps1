$ErrorActionPreference = 'Stop'
# Component acceptance of our own real WPF/NotifyIcon controls, not other apps.
$root = Split-Path $PSScriptRoot -Parent
$env:MERIT_VIBE_HOME = Join-Path $root ('.runtime/tray-' + [guid]::NewGuid().ToString('N'))
$env:MERIT_VIBE_NODE = (Get-Command node.exe).Source
$env:MERIT_VIBE_CLI = Join-Path $root 'plugins/merit-vibe/bin/merit-vibe.mjs'
$path = Join-Path $root 'plugins/merit-vibe/scripts/pet.ps1'
$source = [IO.File]::ReadAllText($path).Replace('$PSScriptRoot',("'" + (Split-Path $path -Parent) + "'"))
$checks = @'
  function Assert($condition,[string]$message) { if (!$condition) { throw $message } }
  $window.Show();$window.UpdateLayout()
  $script:inbox=@([pscustomobject]@{source='codex';sessionId='saved';id='saved';title='Saved reminder';completedAt=[DateTime]::UtcNow.ToString('o')})
  Save-Inbox
  $hideItem.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.MenuItem]::ClickEvent)))
  Assert (!$window.IsVisible -and $script:tray.Visible) 'Hide must retain a live tray icon'
  $click=New-Object Windows.Forms.MouseEventArgs ([Windows.Forms.MouseButtons]::Left),1,0,0,0
  $flags=[Reflection.BindingFlags]::NonPublic -bor [Reflection.BindingFlags]::Instance
  [void]$script:tray.GetType().GetMethod('OnMouseClick',$flags).Invoke($script:tray,[object[]]@($click.PSObject.BaseObject))
  Assert $window.IsVisible 'Tray left-click must restore the actual WPF window'
  $hideItem.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.MenuItem]::ClickEvent)))
  Assert (!$window.IsVisible) 'Tray hide menu must work'
  $showItem.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.MenuItem]::ClickEvent)))
  Assert $window.IsVisible 'Tray show menu must restore'
  Assert ($script:inbox.Count -eq 1) 'Tray transitions must preserve unread messages'
  Assert ([object]::ReferenceEquals($window.ContextMenu,$script:trayMenu)) 'Fish and tray must share one menu and sound switch'
  $hideItem.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.MenuItem]::ClickEvent)))
  $rightClick=New-Object Windows.Forms.MouseEventArgs ([Windows.Forms.MouseButtons]::Right),1,0,0,0
  [void]$script:tray.GetType().GetMethod('OnMouseClick',$flags).Invoke($script:tray,[object[]]@($rightClick.PSObject.BaseObject))
  Assert ($menu.IsOpen -and $showItem.Visibility -eq 'Visible' -and $hideItem.Visibility -eq 'Collapsed') 'Tray right-click must open the styled menu with the restore action'
  $menu.IsOpen=$false
  $showItem.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.MenuItem]::ClickEvent)))
  $exitItem.RaiseEvent((New-Object Windows.RoutedEventArgs ([Windows.Controls.MenuItem]::ClickEvent)))
  $deadline=[DateTime]::UtcNow.AddSeconds(6)
  while ([DateTime]::UtcNow -lt $deadline -and !(Test-Path -LiteralPath $stopFile)) { Start-Sleep -Milliseconds 50 }
  Assert (Test-Path -LiteralPath $stopFile) 'Exit menu must persist the stop request'
  $config=Get-Content -Raw -LiteralPath (Join-Path $dataDir 'settings.json') | ConvertFrom-Json
  Assert ($config.enabled -eq $false -and $config.pet -eq $false) 'Tray exit must pause counting and automatic restart'
  Write-Output 'Real NotifyIcon click, show/hide menus, unread preservation and global exit state passed.'
'@
Invoke-Expression ($source.Replace('  Start-PetMessageLoop',$checks))
