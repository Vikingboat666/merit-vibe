. (Join-Path $PSScriptRoot 'claude-terminal.ps1')
function Get-ClaudeTargetPath([string]$homeDir,[string]$sessionId) {
  $hash = [Security.Cryptography.SHA256]::Create()
  try { $key = [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($sessionId.ToLowerInvariant()))).Replace('-','').ToLowerInvariant() }
  finally { $hash.Dispose() }
  return Join-Path $homeDir ('claude-targets/' + $key + '.json')
}
function Read-ClaudeTarget([string]$path,[string]$sessionId) {
  try {
    $target=Get-Content -ErrorAction Stop -Raw -Encoding UTF8 -LiteralPath $path | ConvertFrom-Json
    if ($target.source -eq 'claude-code' -and $target.sessionId -eq $sessionId -and [IO.Path]::IsPathRooted($target.cwd) -and (Test-Path -LiteralPath $target.cwd -PathType Container)) { return $target }
  } catch {}
  return $null
}
function Save-ClaudeNavigationStatus([string]$homeDir,[string]$sessionId,[string]$status) {
  try {
    @{sessionId=$sessionId;status=$status;at=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $homeDir 'claude-navigation-status.json')
  } catch {}
}
function Get-ClaudeBindingWindow($binding) {
  if (!(Test-ClaudeProcess $binding) -or !([long]$binding.consoleWindow -gt 0)) { return 0 }
  $window=[long]$binding.consoleWindow
  $owner=[MeritVibeClaudeConsole]::Owner($window)
  if ($owner -ne [int]$binding.consoleOwnerPid) { return 0 }
  try {
    if ([Diagnostics.Process]::GetProcessById($owner).StartTime.ToUniversalTime().Ticks.ToString() -ne [string]$binding.consoleOwnerTicks) { return 0 }
  } catch { return 0 }
  return [MeritVibeClaudeConsole]::TargetFor($window)
}
function Focus-ClaudeBinding($binding) {
  $destination=Get-ClaudeBindingWindow $binding
  if ($destination -eq 0) { return $false }
  $window=[long]$binding.consoleWindow
  [void][MeritVibeClaudeConsole]::Focus($window)
  for ($i=0;$i -lt 5;$i++) {
    if ([MeritVibeClaudeConsole]::GetForegroundWindow().ToInt64() -eq $destination) { return $true }
    Start-Sleep -Milliseconds 80
  }
  return $false
}
function Refresh-ClaudeBinding($binding) {
  if (!(Test-ClaudeProcess $binding)) { return $binding }
  if ([long]$binding.consoleWindow -gt 0) { return $binding }
  $output=Join-Path $env:TEMP ('merit-claude-' + [guid]::NewGuid().ToString('N') + '.json')
  try {
    $info=New-Object Diagnostics.ProcessStartInfo
    $info.FileName=(Get-Command powershell.exe -ErrorAction Stop).Source
    $info.Arguments='-NoProfile -NonInteractive -File "' + (Join-Path $PSScriptRoot 'claude-terminal.ps1') + '"'
    $info.UseShellExecute=$false; $info.CreateNoWindow=$true
    $info.EnvironmentVariables['MERIT_CLAUDE_PROBE_PARENT']=[string]$binding.processId
    $info.EnvironmentVariables['MERIT_CLAUDE_PROBE_OUTPUT']=$output
    $probe=[Diagnostics.Process]::Start($info)
    if ($probe.WaitForExit(3500)) {
      $fresh=Get-Content -Raw -ErrorAction Stop -LiteralPath $output | ConvertFrom-Json
      if ($fresh.processId -eq $binding.processId -and $fresh.startTicks -eq $binding.startTicks) { return $fresh }
    }
  } catch {} finally { Remove-Item -LiteralPath $output -ErrorAction SilentlyContinue }
  return $binding
}
function Test-ClaudeSessionBinding($target,[string]$homeDir) {
  if ($target.endedAt -or !(Test-ClaudeProcess $target.binding)) { return $false }
  $identity=$target.binding
  $activePath=Join-Path $homeDir ('claude-targets/process-' + [int]$identity.processId + '-' + [string]$identity.startTicks + '.json')
  try {
    $active=Get-Content -Raw -ErrorAction Stop -LiteralPath $activePath | ConvertFrom-Json
    if ($active.sessionId -ne $target.sessionId) { return $false }
  } catch {}
  return $true
}
function Start-ClaudeSession([string]$sessionId,[string]$cwd) {
  $executable=(Get-Command claude.exe -ErrorAction Stop).Source
  $newPid=[MeritVibeClaudeConsole]::Resume($executable,$sessionId,$cwd)
  return Get-ClaudeProcessIdentity $newPid
}
function Open-ClaudeTask($record) {
  $sessionId=[string]$record.sessionId
  if ($sessionId -notmatch '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$') { return $false }
  $homeDir=$env:MERIT_VIBE_HOME
  if (!$homeDir) { $homeDir=Join-Path $env:USERPROFILE '.merit-vibe' }
  $path=Get-ClaudeTargetPath $homeDir $sessionId
  try {
    $target=Read-ClaudeTarget $path $sessionId
    if (!$target) {
      $nodePath=$env:MERIT_VIBE_NODE; if (!$nodePath) { $nodePath=(Get-Command node -ErrorAction Stop).Source }
      $cliPath=$env:MERIT_VIBE_CLI; if (!$cliPath) { $cliPath=Join-Path $PSScriptRoot '../bin/merit-vibe.mjs' }
      $info=New-Object Diagnostics.ProcessStartInfo
      $info.FileName=$nodePath; $info.Arguments='"' + $cliPath + '" resolve-claude-session ' + $sessionId
      $info.UseShellExecute=$false; $info.CreateNoWindow=$true; $info.RedirectStandardOutput=$true; $info.RedirectStandardError=$true
      $resolve=[Diagnostics.Process]::Start($info)
      if (!$resolve.WaitForExit(4000)) { Save-ClaudeNavigationStatus $homeDir $sessionId 'session-lookup-timeout'; return $false }
      $target=Read-ClaudeTarget $path $sessionId
    }
    if (!$target) { Save-ClaudeNavigationStatus $homeDir $sessionId 'session-data-not-found'; return $false }
    if (Test-ClaudeSessionBinding $target $homeDir) {
      $binding=Refresh-ClaudeBinding $target.binding
      if (Focus-ClaudeBinding $binding) { Save-ClaudeNavigationStatus $homeDir $sessionId 'existing-terminal-focused'; return $true }
      Save-ClaudeNavigationStatus $homeDir $sessionId 'live-terminal-unavailable'
      return $false
    }
    $launchPath=$path + '.launch.json'
    $launch=$null
    try { $launch=Get-Content -ErrorAction Stop -Raw -LiteralPath $launchPath | ConvertFrom-Json } catch {}
    # Legacy notifications have no process identity. Do not duplicate an unidentified live CLI.
    if (!$target.binding -and !(Test-ClaudeProcess $launch) -and @(Get-Process -Name claude -ErrorAction SilentlyContinue).Count -gt 0) {
      Save-ClaudeNavigationStatus $homeDir $sessionId 'unidentified-live-terminal'
      return $false
    }
    if (!(Test-ClaudeProcess $launch)) {
      $launch=Start-ClaudeSession $sessionId $target.cwd
      if (!$launch) { Save-ClaudeNavigationStatus $homeDir $sessionId 'launch-failed'; return $false }
      [IO.File]::WriteAllText($launchPath,($launch | ConvertTo-Json),(New-Object Text.UTF8Encoding $false))
    }
    $deadline=[DateTime]::UtcNow.AddSeconds(12)
    while ([DateTime]::UtcNow -lt $deadline) {
      $current=Read-ClaudeTarget $path $sessionId
      if ($current -and (Test-ClaudeSessionBinding $current $homeDir) -and $current.binding.processId -eq $launch.processId -and $current.binding.startTicks -eq $launch.startTicks) {
        if (!(Focus-ClaudeBinding (Refresh-ClaudeBinding $current.binding))) {
          Save-ClaudeNavigationStatus $homeDir $sessionId 'resumed-terminal-not-focused'
          return $false
        }
        Save-ClaudeNavigationStatus $homeDir $sessionId 'same-session-resumed'
        return $true
      }
      if (!(Test-ClaudeProcess $launch)) { break }
      Start-Sleep -Milliseconds 150
    }
    Save-ClaudeNavigationStatus $homeDir $sessionId 'launch-awaiting-session-start'
    return $false
  } catch { Save-ClaudeNavigationStatus $homeDir $sessionId 'open-failed'; return $false }
}
