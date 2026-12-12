# Foreground verification is part of the pet itself; never infer a conversation from a title.
. (Join-Path $PSScriptRoot 'claude-navigation.ps1')
if (!('MeritVibeForeground' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class MeritVibeForeground {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  public static int ProcessId() { uint id; GetWindowThreadProcessId(GetForegroundWindow(), out id); return (int)id; }
}
'@
}
function Get-ForegroundTool {
  try {
    $process = [Diagnostics.Process]::GetProcessById([MeritVibeForeground]::ProcessId())
    if ($process.ProcessName -eq 'DeepSeek Harness') { return 'deepseek-harness' }
  } catch {}
  return $null
}
function Test-ConversationViewed($record, [string]$homeDir) {
  if ($record.source -eq 'claude-code') { return Test-ClaudeConversationViewed $record $homeDir }
  if ($record.source -ne 'deepseek-harness' -or !$record.sessionId) { return $false }
  if ((Get-ForegroundTool) -ne $record.source) { return $false }
  try {
    $view = Get-Content -ErrorAction Stop -Raw -Encoding UTF8 -LiteralPath (Join-Path $homeDir 'dsh-attention.json') | ConvertFrom-Json
    $age = ([DateTimeOffset]::UtcNow - [DateTimeOffset]$view.at).TotalMilliseconds
    return $view.source -eq $record.source -and $view.sessionId -eq $record.sessionId -and $view.focused -eq $true -and $age -ge 0 -and $age -le 1500
  } catch { return $false }
}
function Test-ClaudeConversationViewed($record, [string]$homeDir) {
  if ([string]$record.sessionId -notmatch '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$') { return $false }
  try {
    $target=Read-ClaudeTarget (Get-ClaudeTargetPath $homeDir $record.sessionId) $record.sessionId
    if (!$target -or !(Test-ClaudeSessionBinding $target $homeDir)) { return $false }
    $identity=$target.binding
    $activePath=Join-Path $homeDir ('claude-targets/process-' + [int]$identity.processId + '-' + [string]$identity.startTicks + '.json')
    $active=Get-Content -Raw -ErrorAction Stop -LiteralPath $activePath | ConvertFrom-Json
    if ($active.sessionId -ne $record.sessionId) { return $false }
    $window=Get-ClaudeBindingWindow $identity
    return $window -gt 0 -and [MeritVibeClaudeConsole]::GetForegroundWindow().ToInt64() -eq $window
  } catch { return $false }
}
