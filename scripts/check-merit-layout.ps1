$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$env:MERIT_VIBE_HOME = Join-Path $root ('.runtime/merit-layout-' + [guid]::NewGuid().ToString('N'))
$sourcePath = Join-Path $root 'plugins/merit-vibe/scripts/pet.ps1'
$source = [IO.File]::ReadAllText($sourcePath).Replace('$PSScriptRoot', ("'" + (Split-Path $sourcePath -Parent) + "'"))
$checks = @'
  function Assert($value, $message) { if (!$value) { throw $message } }
  $script:inbox = @()
  Render-Inbox
  foreach ($count in @(0, 1, 9999, 1234567890)) {
    $todayMerit.Text = $todayLabel + ' ' + $count
    $scene.Measure((New-Object Windows.Size 340, ([double]::PositiveInfinity)))
    $scene.Arrange((New-Object Windows.Rect 0, 0, 340, $scene.DesiredSize.Height))
    $scene.UpdateLayout()
    $badge = $todayMerit.Parent
    $badgeBottom = $badge.TransformToAncestor($scene).Transform((New-Object Windows.Point 0, $badge.ActualHeight)).Y
    Assert (($scene.DesiredSize.Height - $badgeBottom) -ge 10) 'Idle window must reserve space below daily merit and its shadow'
    Assert ($todayMerit.ActualHeight -ge 18) 'Chinese text needs enough line height'
    Assert ($badge.ActualHeight -ge ($todayMerit.ActualHeight + 10)) 'Badge must preserve vertical text padding'
    Assert ($badge.ActualWidth -lt 320) 'Large merit counts must fit inside the window'
  }
  Start-StrikeFeedback ([pscustomobject]@{tokens=1000000;source='layout-test'})
  Update-StrikeFrame 0.25
  $scene.Measure((New-Object Windows.Size 340, ([double]::PositiveInfinity)))
  $scene.Arrange((New-Object Windows.Rect 0, 0, 340, $scene.DesiredSize.Height))
  $scene.UpdateLayout()
  $badge = $todayMerit.Parent
  $badgeBottom = $badge.TransformToAncestor($scene).Transform((New-Object Windows.Point 0, $badge.ActualHeight)).Y
  Assert (($scene.DesiredSize.Height - $badgeBottom) -ge 10) 'Large strike must retain bottom space for the daily merit badge'
  Update-StrikeFrame 1.3
  Write-Output 'Daily merit text, large counts, idle bottom clearance and large-strike layout passed.'
'@
$source = $source.Replace('  Start-PetMessageLoop', $checks)
Invoke-Expression $source
