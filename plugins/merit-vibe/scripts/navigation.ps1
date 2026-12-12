param([string]$NavigationJobId)
# Only fixed host protocols are allowed. Never execute event-supplied URLs.
if (!('MeritVibeNavigationPermission' -as [type])) {
  Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
public static class MeritVibeNavigationPermission {
  [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int processId);
}
'@
}
function Get-TaskUri($record) {
  if ($record.source -eq 'workbuddy' -and [string]$record.sessionId -match '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$') { return 'workbuddy://chat/' + $record.sessionId }
  if ($record.source -eq 'claude-code' -and [string]$record.sessionId -match '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$') { return 'merit-vibe:claude-session' }
  if ($record.source -eq 'deepseek-harness' -and [string]$record.sessionId -match '^session-[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$') { return 'dsh://open' }
  if ($record.source -ne 'codex') { return $null }
  if ([string]$record.sessionId -notmatch '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$') { return $null }
  return 'codex://threads/' + $record.sessionId + '?hostId=local'
}

function Start-TaskHost([string]$uri) {
  $launch = New-Object Diagnostics.ProcessStartInfo
  $launch.FileName = $uri
  $launch.UseShellExecute = $true
  [void][Diagnostics.Process]::Start($launch)
}

function Get-TaskHostWindow([string]$source) {
  if ($source -eq 'deepseek-harness') { $protocol='dsh';$executableName='DeepSeek Harness.exe';$processName='DeepSeek Harness' }
  elseif ($source -eq 'workbuddy') { $protocol='workbuddy';$executableName='WorkBuddy.exe';$processName='WorkBuddy' }
  else { return $null }
  $registration = [Microsoft.Win32.Registry]::ClassesRoot.OpenSubKey($protocol + '\shell\open\command')
  if (!$registration) { return $null }
  try { $command = [string]$registration.GetValue('') } finally { $registration.Dispose() }
  if ($command -notmatch '^"([^"]+\.exe)"(?:\s|$)') { return $null }
  $executable = $Matches[1]
  if (![IO.Path]::IsPathRooted($executable) -or [IO.Path]::GetFileName($executable) -ne $executableName) { return $null }
  $candidates = @()
  foreach ($process in @(Get-Process -Name $processName -ErrorAction SilentlyContinue)) {
    try {
      if ($process.MainWindowHandle -eq [IntPtr]::Zero -or [IO.Path]::GetFullPath($process.Path) -ne [IO.Path]::GetFullPath($executable)) { continue }
      $candidates += [pscustomobject]@{ processId=$process.Id; startTicks=$process.StartTime.ToUniversalTime().Ticks; window=$process.MainWindowHandle.ToInt64(); executable=$executable }
    } catch {}
  }
  # Multiple desktop instances need an exact host binding, not a guessed window.
  if ($candidates.Count -ne 1) { return $null }
  return $candidates[0]
}

function Focus-TaskHostWindow([string]$source) {
  if (!('MeritVibeTaskWindow' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class MeritVibeTaskWindow {
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window,int command);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
  public static bool Foreground(long handle,int pid) {
    var window=new IntPtr(handle); uint owner;
    return IsWindow(window) && GetWindowThreadProcessId(window,out owner)!=0 && owner==pid && GetForegroundWindow()==window;
  }
  public static bool Focus(long handle,int pid) {
    var window=new IntPtr(handle); uint owner;
    if(!IsWindow(window)||GetWindowThreadProcessId(window,out owner)==0||owner!=pid)return false;
    if(IsIconic(window))ShowWindowAsync(window,9);
    SetForegroundWindow(window);
    return Foreground(handle,pid);
  }
}
'@
  }
  try {
    $binding = Get-TaskHostWindow $source
    if (!$binding) { return $null }
    $process = [Diagnostics.Process]::GetProcessById($binding.processId)
    if ($process.StartTime.ToUniversalTime().Ticks -ne $binding.startTicks) { return $null }
    if (![MeritVibeTaskWindow]::Focus($binding.window,$binding.processId)) { return $null }
    return $binding
  } catch { return $null }
}

function Confirm-DshTaskVisible($record, [string]$homeDir) {
  try {
    $binding = Focus-TaskHostWindow 'deepseek-harness'
    if (!$binding) { return $false }
    $view = Get-Content -Raw -Encoding UTF8 -ErrorAction Stop -LiteralPath (Join-Path $homeDir 'dsh-attention.json') | ConvertFrom-Json
    $age = ([DateTimeOffset]::UtcNow - [DateTimeOffset]$view.at).TotalMilliseconds
    return $view.source -eq 'deepseek-harness' -and $view.sessionId -eq $record.sessionId -and $view.focused -eq $true -and $age -ge 0 -and $age -le 1500 -and [MeritVibeTaskWindow]::Foreground($binding.window,$binding.processId)
  } catch { return $false }
}

function Open-Task($record, [string]$navigationId) {
  if ($navigationId -and $navigationId -notmatch '^[a-f0-9]{32}$') { return $false }
  if ($record.source -eq 'claude-code') {
    . (Join-Path $PSScriptRoot 'claude-navigation.ps1')
    return Open-ClaudeTask $record
  }
  $uri = Get-TaskUri $record
  if (!$uri) { return $false }
  try {
    $requestId = $null
    $homeDir = $null
    if ($record.source -eq 'deepseek-harness') {
      $homeDir = $env:MERIT_VIBE_HOME
      if (!$homeDir) { $homeDir = Join-Path $env:USERPROFILE '.merit-vibe' }
      # A background/minimized Electron window may suspend its heartbeat.
      # Always wake the host; only its matching selection acknowledgement proves success.
      $requestId = if ($navigationId) { $navigationId } else { [guid]::NewGuid().ToString('N') }
      $request = @{ requestId=$requestId; sessionId=$record.sessionId; at=[DateTime]::UtcNow.ToString('o') } | ConvertTo-Json
      $requestPath = Join-Path $homeDir 'dsh-navigation-request.json'
      [IO.File]::WriteAllText($requestPath + '.tmp', $request, (New-Object Text.UTF8Encoding $false))
      Move-Item -LiteralPath ($requestPath + '.tmp') -Destination $requestPath -Force
    }
    Start-TaskHost $uri
    if ($requestId) {
      $selected = $false
      $nextWake = [DateTime]::MinValue
      $deadline = [DateTime]::UtcNow.AddSeconds(8)
      while ([DateTime]::UtcNow -lt $deadline) {
        # Wake before waiting: a throttled renderer cannot acknowledge until visible.
        if ([DateTime]::UtcNow -ge $nextWake) {
          [void](Focus-TaskHostWindow 'deepseek-harness')
          $nextWake = [DateTime]::UtcNow.AddMilliseconds(500)
        }
        try {
          $ack = Get-Content -ErrorAction Stop -Raw -LiteralPath (Join-Path $homeDir 'dsh-navigation-ack.json') | ConvertFrom-Json
          if ($ack.requestId -eq $requestId -and $ack.sessionId -eq $record.sessionId) {
            $selected = $true
            if (Confirm-DshTaskVisible $record $homeDir) {
              try { [IO.File]::WriteAllText((Join-Path $homeDir 'dsh-navigation-status.json'), (@{at=[DateTime]::UtcNow.ToString('o');sessionId=$record.sessionId;requestId=$requestId;status='foreground-confirmed'} | ConvertTo-Json)) } catch {}
              return $true
            }
          }
        } catch {}
        Start-Sleep -Milliseconds 100
      }
      try {
        $pending = Get-Content -ErrorAction Stop -Raw -LiteralPath $requestPath | ConvertFrom-Json
        if ($pending.requestId -eq $requestId) { Remove-Item -LiteralPath $requestPath -ErrorAction SilentlyContinue }
      } catch {}
      try { [IO.File]::WriteAllText((Join-Path $homeDir 'dsh-navigation-status.json'), (@{at=[DateTime]::UtcNow.ToString('o');sessionId=$record.sessionId;requestId=$requestId;status=$(if($selected){'selected-but-not-visible'}else{'selection-timeout'})} | ConvertTo-Json)) } catch {}
      return $false
    }
    if ($record.source -eq 'workbuddy') {
      $deadline = [DateTime]::UtcNow.AddSeconds(8)
      while ([DateTime]::UtcNow -lt $deadline) {
        if (Focus-TaskHostWindow 'workbuddy') { return $true }
        Start-Sleep -Milliseconds 100
      }
      return $false
    }
    return $true
  } catch {
    if ($homeDir) {
      try {
        @{ at=[DateTime]::UtcNow.ToString('o'); message=$_.Exception.Message } | ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $homeDir 'navigation-error.json')
      } catch {}
    }
    return $false
  }
}

# The UI starts this file as a bounded, independent worker. No UI objects cross processes.
if ($NavigationJobId) {
  $ErrorActionPreference = 'Stop'
  if ($NavigationJobId -notmatch '^[a-f0-9]{32}$') { throw 'Invalid navigation job' }
  $jobHome = $env:MERIT_VIBE_HOME
  if (!$jobHome) { $jobHome = Join-Path $env:USERPROFILE '.merit-vibe' }
  $jobDirectory = Join-Path $jobHome 'navigation-jobs'
  $jobPath = Join-Path $jobDirectory ($NavigationJobId + '.request.json')
  $resultPath = Join-Path $jobDirectory ($NavigationJobId + '.result.json')
  $success = $false
  $failure = ''
  $phase = 'request-read'
  try {
    $inputJob = Get-Content -Raw -Encoding UTF8 -LiteralPath $jobPath | ConvertFrom-Json
    $age = ([DateTimeOffset]::UtcNow - [DateTimeOffset]$inputJob.at).TotalSeconds
    if ($inputJob.jobId -ne $NavigationJobId -or $age -lt 0 -or $age -gt 30) { throw 'Expired navigation job' }
    $target = [pscustomobject]@{source=[string]$inputJob.source;sessionId=[string]$inputJob.sessionId}
    $phase = 'target-validation'
    if (!(Get-TaskUri $target)) { throw 'Invalid navigation target' }
    $phase = 'host-open'
    $success = [bool](Open-Task $target $NavigationJobId)
  } catch { $failure = $_.Exception.Message }
  $result = @{jobId=$NavigationJobId;success=$success;phase=$phase;error=$failure;at=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json
  [IO.File]::WriteAllText($resultPath + '.tmp', $result, (New-Object Text.UTF8Encoding $false))
  Move-Item -LiteralPath ($resultPath + '.tmp') -Destination $resultPath -Force
  exit $(if ($success) { 0 } else { 1 })
}
