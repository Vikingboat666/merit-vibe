$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$env:MERIT_VIBE_HOME = Join-Path $root ('.runtime/fullscreen-component-' + [guid]::NewGuid().ToString('N'))
$path = Join-Path $root 'plugins/merit-vibe/scripts/pet.ps1'
$source = [IO.File]::ReadAllText($path).Replace('$PSScriptRoot',("'" + (Split-Path $path -Parent) + "'"))
$checks = @'
  function Assert($condition,[string]$message) { if (!$condition) { throw $message } }
  $monitor = New-Object MeritVibeFullScreen+Rect
  $monitor.Right=1920;$monitor.Bottom=1080
  $rect=$monitor
  Assert ([MeritVibeFullScreen]::Matches('chrome',0,$rect,$monitor,$true)) 'Borderless browser covering its monitor is full-screen'
  Assert (![MeritVibeFullScreen]::Matches('chrome',0x00CF0000,$rect,$monitor,$true)) 'Maximized captioned window must not hide the pet, even with an auto-hide taskbar'
  Assert (![MeritVibeFullScreen]::Matches('chrome',0,$rect,$monitor,$false)) 'Full-screen on another monitor must not hide this pet'
  Assert (![MeritVibeFullScreen]::Matches('notepad',0,$rect,$monitor,$true)) 'Unrelated windows must not be treated as browser video'
  $rect.Bottom=1040
  Assert (![MeritVibeFullScreen]::Matches('msedge',0,$rect,$monitor,$true)) 'Work-area-sized browser is not full-screen'
  $window.Show();$window.UpdateLayout()
  $menu.PlacementTarget=$window;$menu.Placement='Right';$menu.IsOpen=$true
  $script:fullScreenHidden=$true;Apply-PetVisibility
  Assert (!$window.IsVisible -and !$script:petHidden) 'Automatic hiding must not overwrite the manual preference'
  Assert (!$menu.IsOpen) 'Full-screen hiding must also close an open context menu'
  Start-StrikeFeedback ([pscustomobject]@{source='codex';tokens=100})
  Assert (!$script:animation -and $script:strikeCount -eq 1 -and $gain.Opacity -eq 0) 'Hidden completion must not leave an animation to replay'
  $script:fullScreenHidden=$false;Apply-PetVisibility
  Assert $window.IsVisible 'Exit full-screen restores a previously visible pet'
  Set-PetVisibility $false
  $script:fullScreenHidden=$true;Apply-PetVisibility
  $script:fullScreenHidden=$false;Apply-PetVisibility
  Assert (!$window.IsVisible -and $script:petHidden) 'Exit full-screen must not restore a manually hidden pet'
  $script:fullScreenHidden=$true;Set-PetVisibility $true
  Assert (!$window.IsVisible -and !$script:petHidden) 'Open during full-screen must still respect automatic hiding'
  Write-Output 'Full-screen monitor/style classification, independent manual hiding, hidden completion and no replay passed.'
'@
Invoke-Expression ($source.Replace('  Start-PetMessageLoop',$checks))
