param([Parameter(Mandatory=$true)][string]$EncodedBootstrap)
$ErrorActionPreference = 'Stop'
# Explorer launches the user's desktop companion independently of a short-lived hook.
# Bootstrap contains only locally resolved paths and environment values, encoded by our CLI.
$shell = New-Object -ComObject Shell.Application
try {
  $shell.ShellExecute((Join-Path $PSHOME 'powershell.exe'), ('-NoProfile -NonInteractive -STA -WindowStyle Hidden -EncodedCommand ' + $EncodedBootstrap), '', 'open', 0)
} finally { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell) }
