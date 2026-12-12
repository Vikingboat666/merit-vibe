# Native visibility and exit controls. Hiding keeps the dispatcher and inbox alive.
function Test-MeritRecordEnabled($record) {
  $at = [DateTimeOffset]::MinValue
  if (![DateTimeOffset]::TryParse([string]$record.completedAt,[ref]$at)) { return $false }
  if ($script:meritSettings.pausedSince -and $at -ge [DateTimeOffset]$script:meritSettings.pausedSince) { return $false }
  foreach ($interval in $script:meritSettings.pausedIntervals) {
    if ($at -ge [DateTimeOffset]$interval.from -and $at -lt [DateTimeOffset]$interval.to) { return $false }
  }
  return $true
}
function Set-PetVisibility([bool]$visible) {
  $script:petHidden = !$visible
  Apply-PetVisibility
}
function Apply-PetVisibility {
  $visible = !$script:petHidden -and !$script:fullScreenHidden
  if ($visible) { if (!$window.IsVisible) { $window.Show(); Keep-PetOnScreen } }
  else {
    if ($window.ContextMenu) { $window.ContextMenu.IsOpen = $false }
    if ($window.IsVisible) { $window.Hide() }
  }
  if ($script:tray) {
    $script:tray.Text = if ($visible) { 'Merit Vibe' } else { Get-MeritText 'tray.restore' }
  }
}
function Request-PetExit {
  if ($script:exitProcess) { return }
  try {
    # The stop command persists the global pause before the window is closed.
    $script:exitProcess = Invoke-Merit 'pet-stop'
  } catch {
    $script:controlError = Get-MeritText 'control.exitFailed'
    if ($script:tray) { $script:tray.Text = $script:controlError }
  }
}
function Update-PetControl {
  if ($script:exitProcess -and $script:exitProcess.HasExited) {
    if ($script:exitProcess.ExitCode -ne 0) {
      $script:controlError = Get-MeritText 'control.exitFailed'
      $script:tray.Text = $script:controlError
    }
    $script:exitProcess.Dispose(); $script:exitProcess = $null
  }
  if (([DateTime]::UtcNow - $script:lastControlPoll).TotalMilliseconds -lt 150) { return }
  $script:lastControlPoll = [DateTime]::UtcNow
  try {
    $request = Get-Content -Raw -Encoding UTF8 -ErrorAction Stop -LiteralPath (Join-Path $dataDir 'pet-control.json') | ConvertFrom-Json
    $age = ([DateTimeOffset]::UtcNow - [DateTimeOffset]$request.at).TotalSeconds
    if ($request.id -eq $script:controlId -or $request.id -notmatch '^[a-f0-9-]{36}$' -or $age -lt 0 -or $age -gt 30) { return }
    if ($request.action -notin @('show','hide')) { return }
    Set-PetVisibility ($request.action -eq 'show')
    $script:controlId = $request.id
  } catch {}
}
function Initialize-PetTray {
  Add-Type -AssemblyName System.Drawing
  if (!('MeritVibeIcon' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class MeritVibeIcon {
  [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr icon);
}
'@
  }
  $image = New-Object Drawing.Bitmap (Join-Path $PSScriptRoot '../assets/images/wooden-fish-side.png')
  $small = New-Object Drawing.Bitmap 32,32
  $graphics = [Drawing.Graphics]::FromImage($small)
  try {
    $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.DrawImage($image,0,3,32,25)
    $handle = $small.GetHicon()
    try { $script:trayIcon = [Drawing.Icon]::FromHandle($handle).Clone() }
    finally { [void][MeritVibeIcon]::DestroyIcon($handle) }
  } finally { $graphics.Dispose(); $small.Dispose(); $image.Dispose() }
  $script:tray = New-Object Windows.Forms.NotifyIcon
  $script:tray.Icon = $script:trayIcon
  $script:tray.Text = 'Merit Vibe'
  $script:trayMenu = $menu
  $script:tray.Add_MouseClick({ param($sender,$eventArgs)
    if ($eventArgs.Button -eq [Windows.Forms.MouseButtons]::Left) { Set-PetVisibility $true }
    elseif ($eventArgs.Button -eq [Windows.Forms.MouseButtons]::Right) {
      $script:trayMenu.Placement = 'MousePoint'
      $script:trayMenu.IsOpen = $true
    }
  })
  $script:tray.Visible = $true
}
function Start-PetMessageLoop {
  # ShowDialog returns on Hide; an explicit dispatcher frame survives tray-only mode.
  $script:petFrame = New-Object Windows.Threading.DispatcherFrame
  $window.Add_Closed({ $script:petFrame.Continue = $false })
  $window.Show()
  [Windows.Threading.Dispatcher]::PushFrame($script:petFrame)
}
