$ErrorActionPreference = 'Stop'
if (!('MeritVibeClaudeConsole' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class MeritVibeClaudeConsole {
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool AttachConsole(uint processId);
  [DllImport("kernel32.dll")] static extern bool FreeConsole();
  [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
  [DllImport("kernel32.dll")] static extern uint GetConsoleProcessList(uint[] list, uint size);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
  [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int command);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from,uint to,bool attach);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr window);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window,uint flags);
  delegate bool EnumWindowsProc(IntPtr window,IntPtr param);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc callback,IntPtr param);
  static string Class(IntPtr window) { var name=new StringBuilder(128); GetClassName(window,name,name.Capacity); return name.ToString(); }
  public static long TargetFor(long handle) {
    var window=new IntPtr(handle);
    if(!IsWindow(window))return 0;
    if(Class(window)=="ConsoleWindowClass")return IsWindowVisible(window)?handle:0;
    if(Class(window)!="PseudoConsoleWindow")return 0;
    var root=GetAncestor(window,3);
    if(root==window || !IsWindowVisible(root) || Class(root)!="CASCADIA_HOSTING_WINDOW_CLASS")return 0;
    // A window is an exact destination only when it hosts one console. Never guess a tab/pane.
    int count=0;
    EnumWindows((candidate,param)=>{if(Class(candidate)=="PseudoConsoleWindow" && GetAncestor(candidate,3)==root)count++; return true;},IntPtr.Zero);
    return count==1?root.ToInt64():0;
  }
  public static long ConsoleFor(int pid) {
    FreeConsole();
    if (!AttachConsole((uint)pid)) return 0;
    try {
      var window=GetConsoleWindow(); var processes=new uint[4096];
      uint count=GetConsoleProcessList(processes,(uint)processes.Length);
      bool found=false;
      for(uint i=0;i<Math.Min(count,(uint)processes.Length);i++) if(processes[i]==pid) found=true;
      return found && (Class(window)=="PseudoConsoleWindow" || (IsWindowVisible(window) && Class(window)=="ConsoleWindowClass")) ? window.ToInt64() : 0;
    } finally { FreeConsole(); }
  }
  public static int Owner(long window) { uint pid; GetWindowThreadProcessId(new IntPtr(window),out pid); return (int)pid; }
  public static bool Focus(long handle) {
    var window=new IntPtr(TargetFor(handle));
    if(window==IntPtr.Zero)return false;
    ShowWindowAsync(window,9); SetForegroundWindow(window);
    if(GetForegroundWindow()!=window) {
      uint ignored;
      uint foregroundThread=GetWindowThreadProcessId(GetForegroundWindow(),out ignored);
      uint current=GetCurrentThreadId();
      bool attached=foregroundThread!=0 && foregroundThread!=current && AttachThreadInput(current,foregroundThread,true);
      try { BringWindowToTop(window); SetForegroundWindow(window); }
      finally { if(attached)AttachThreadInput(current,foregroundThread,false); }
    }
    return GetForegroundWindow()==window;
  }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct STARTUPINFO {
    public int cb; public string reserved, desktop, title; public int x,y,xSize,ySize,xChars,yChars,fill,flags; public short show,reservedSize; public IntPtr reserved2,input,output,error;
  }
  [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr process,thread; public uint pid,tid; }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder args,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref STARTUPINFO si,out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  public static int Resume(string executable,string session,string cwd) {
    var si=new STARTUPINFO(); si.cb=Marshal.SizeOf(si); PROCESS_INFORMATION pi;
    // Fixed executable plus validated UUID; no shell, prompt, or event-supplied command.
    if(!CreateProcess(executable,new StringBuilder("\""+executable+"\" --resume "+session),IntPtr.Zero,IntPtr.Zero,false,0x10,IntPtr.Zero,cwd,ref si,out pi))
      throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    CloseHandle(pi.thread); CloseHandle(pi.process); return (int)pi.pid;
  }
}
'@
}
function Get-ClaudeProcessIdentity([int]$processId) {
  try {
    $p = [Diagnostics.Process]::GetProcessById($processId)
    if ($p.ProcessName -ne 'claude') { return $null }
    return @{ processId=$p.Id; processName=$p.ProcessName; startTicks=$p.StartTime.ToUniversalTime().Ticks.ToString() }
  } catch { return $null }
}
function Test-ClaudeProcess($binding) {
  if (!$binding -or !$binding.processId -or !$binding.startTicks) { return $false }
  $current = Get-ClaudeProcessIdentity ([int]$binding.processId)
  return $current -and $current.startTicks -eq [string]$binding.startTicks
}

# Probe runs in a separate short-lived process, so attaching/detaching never affects the pet.
if ($env:MERIT_CLAUDE_PROBE_OUTPUT -and $env:MERIT_CLAUDE_PROBE_PARENT) {
  $rows = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name
  $parentId = [int]$env:MERIT_CLAUDE_PROBE_PARENT
  for ($depth=0; $depth -lt 24 -and $parentId -gt 0; $depth++) {
    $row = $rows | Where-Object ProcessId -eq $parentId | Select-Object -First 1
    if (!$row) { break }
    if ($row.Name -eq 'claude.exe') {
      $identity = Get-ClaudeProcessIdentity $parentId
      if ($identity) {
        $identity.consoleWindow = [MeritVibeClaudeConsole]::ConsoleFor($parentId).ToString()
        if ([long]$identity.consoleWindow -gt 0) {
          $identity.consoleOwnerPid = [MeritVibeClaudeConsole]::Owner([long]$identity.consoleWindow)
          try { $identity.consoleOwnerTicks = [Diagnostics.Process]::GetProcessById($identity.consoleOwnerPid).StartTime.ToUniversalTime().Ticks.ToString() } catch { $identity.consoleWindow='0' }
        }
        [IO.File]::WriteAllText($env:MERIT_CLAUDE_PROBE_OUTPUT, ($identity | ConvertTo-Json))
      }
      break
    }
    $parentId = [int]$row.ParentProcessId
  }
}
