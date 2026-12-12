# Read only native window metadata; never inspect URLs, browser history or video content.
if (!('MeritVibeFullScreen' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
public sealed class MeritVibeFullScreenState {
  public bool Valid;
  public bool FullScreen;
  public string Browser;
  public int NotificationState;
}
public static class MeritVibeFullScreen {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int Size; public Rect Monitor, Work; public uint Flags; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
  [DllImport("user32.dll", CharSet=CharSet.Auto)] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
  [DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")] static extern IntPtr GetStyle64(IntPtr window, int index);
  [DllImport("user32.dll", EntryPoint="GetWindowLongW")] static extern int GetStyle32(IntPtr window, int index);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
  public static bool Matches(string browser, long style, Rect window, Rect monitor, bool sameMonitor) {
    bool supported = browser == "chrome" || browser == "msedge" || browser == "firefox" || browser == "brave";
    bool caption = (style & 0x00C00000L) == 0x00C00000L;
    return supported && sameMonitor && !caption &&
      Math.Abs(window.Left-monitor.Left)<=2 && Math.Abs(window.Top-monitor.Top)<=2 &&
      Math.Abs(window.Right-monitor.Right)<=2 && Math.Abs(window.Bottom-monitor.Bottom)<=2;
  }
  public static MeritVibeFullScreenState Read(IntPtr petWindow) {
    var result = new MeritVibeFullScreenState { NotificationState = -1 };
    IntPtr previous = IntPtr.Zero;
    try {
      // Use one coordinate system for window/monitor bounds, then restore WPF's context.
      previous = SetThreadDpiAwarenessContext(new IntPtr(-3));
      var foreground = GetForegroundWindow();
      if (foreground == IntPtr.Zero || petWindow == IntPtr.Zero) return result;
      int notificationState;
      if (SHQueryUserNotificationState(out notificationState) == 0) result.NotificationState = notificationState;
      uint pid; GetWindowThreadProcessId(foreground, out pid);
      using (var process = Process.GetProcessById((int)pid)) result.Browser = process.ProcessName.ToLowerInvariant();
      Rect rect;
      var monitor = MonitorFromWindow(foreground, 2);
      var info = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
      if (!GetWindowRect(foreground, out rect) || !GetMonitorInfo(monitor, ref info)) return result;
      long style = IntPtr.Size == 8 ? GetStyle64(foreground, -16).ToInt64() : GetStyle32(foreground, -16);
      result.FullScreen = Matches(result.Browser, style, rect, info.Monitor, monitor == MonitorFromWindow(petWindow, 2));
      result.Valid = true;
    } catch { } finally { if (previous != IntPtr.Zero) SetThreadDpiAwarenessContext(previous); }
    return result;
  }
}
'@
}
function Update-FullScreenVisibility {
  if (([DateTime]::UtcNow - $script:lastFullScreenPoll).TotalMilliseconds -lt 200) { return }
  $script:lastFullScreenPoll = [DateTime]::UtcNow
  $handle = (New-Object Windows.Interop.WindowInteropHelper $window).Handle
  $state = [MeritVibeFullScreen]::Read($handle)
  if (!$state.Valid) { return }
  $script:notificationState = $state.NotificationState
  if ($state.FullScreen -ne $script:fullScreenCandidate) {
    $script:fullScreenCandidate = $state.FullScreen
    $script:fullScreenCandidateAt = [DateTime]::UtcNow
  }
  $delay = if ($state.FullScreen) { 150 } else { 400 }
  if ($state.FullScreen -eq $script:fullScreenHidden -or ([DateTime]::UtcNow - $script:fullScreenCandidateAt).TotalMilliseconds -lt $delay) { return }
  $script:fullScreenHidden = $state.FullScreen
  if ($script:fullScreenHidden -and $script:animation) { Update-StrikeFrame 2 }
  Apply-PetVisibility
}
