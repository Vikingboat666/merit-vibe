param([int]$PetProcessId,[int]$BrowserProcessId)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class FullScreenAcceptanceRead {
  [StructLayout(LayoutKind.Sequential)] public struct Rect {public int Left,Top,Right,Bottom;}
  [StructLayout(LayoutKind.Sequential)] public struct Monitor {public int Size;public Rect Bounds,Work;public uint Flags;}
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flags);
  [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd,System.Text.StringBuilder text,int count);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd,out Rect rect);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr hwnd,uint flags);
  [DllImport("user32.dll",CharSet=CharSet.Auto)] static extern bool GetMonitorInfo(IntPtr monitor,ref Monitor info);
  [DllImport("user32.dll",EntryPoint="GetWindowLongPtrW")] static extern IntPtr GetStyle(IntPtr hwnd,int index);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
  public static object Read(IntPtr pet,int expectedBrowserPid) {
    var old=SetThreadDpiAwarenessContext(new IntPtr(-3));
    try {
      var hwnd=GetForegroundWindow();uint pid;GetWindowThreadProcessId(hwnd,out pid);
      var monitor=MonitorFromWindow(hwnd,2);var info=new Monitor{Size=Marshal.SizeOf(typeof(Monitor))};
      Rect rect;GetWindowRect(hwnd,out rect);GetMonitorInfo(monitor,ref info);
      var owner=GetAncestor(hwnd,3);Rect ownerRect;GetWindowRect(owner,out ownerRect);
      var caption=new System.Text.StringBuilder(200);
      if(pid==expectedBrowserPid)GetWindowText(hwnd,caption,caption.Capacity);
      return new {pid,process=Process.GetProcessById((int)pid).ProcessName,rect,
        caption=caption.ToString(),owner=owner.ToInt64(),ownerRect,ownerStyle=GetStyle(owner,-16).ToInt64().ToString("X"),
        style=GetStyle(hwnd,-16).ToInt64().ToString("X"),info,sameMonitor=monitor==MonitorFromWindow(pet,2),pet=pet.ToInt64()};
    }finally{if(old!=IntPtr.Zero)SetThreadDpiAwarenessContext(old);}
  }
}
'@
$pet=Get-Process -Id $PetProcessId
@{native=[FullScreenAcceptanceRead]::Read($pet.MainWindowHandle,$BrowserProcessId)} | ConvertTo-Json -Depth 6 -Compress
