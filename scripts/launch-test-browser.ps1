param([string]$BrowserExe,[string]$Profile,[string]$Url)
$ErrorActionPreference='Stop'
if (([IO.Path]::GetFileName($BrowserExe) -notin @('chrome.exe','msedge.exe')) -or !(Test-Path -LiteralPath $BrowserExe)) { throw 'Invalid test browser' }
if ($Url -notmatch '^http://127\.0\.0\.1:\d+/$') { throw 'Test browser is restricted to the local fixture' }
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../.runtime'))
$profilePath=[IO.Path]::GetFullPath($Profile)
if (!$profilePath.StartsWith($root + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'A separate fixture profile is required' }
[void][IO.Directory]::CreateDirectory($profilePath)
$arguments='--remote-debugging-address=127.0.0.1 --remote-debugging-port=0 --enable-automation --no-first-run --no-default-browser-check --window-position=40,40 --window-size=1100,900 --user-data-dir="' + $profilePath + '" "' + $Url + '"'
$shell=New-Object -ComObject Shell.Application
# A normal visible desktop launch; all subsequent browser inputs use Playwright.
$shell.ShellExecute($BrowserExe,$arguments,$root,'open',1)
