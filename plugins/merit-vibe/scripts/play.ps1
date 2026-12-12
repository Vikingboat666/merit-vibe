$ErrorActionPreference = 'Stop'
if ($env:MERIT_VIBE_WAV) {
  $settingsPath = Join-Path ([IO.Path]::GetDirectoryName($env:MERIT_VIBE_WAV)) 'settings.json'
  if (Test-Path -LiteralPath $settingsPath) {
    $settings = Get-Content -Raw -Encoding UTF8 -LiteralPath $settingsPath | ConvertFrom-Json
    if ($settings.enabled -eq $false -or $settings.sound -eq $false) { exit }
  }
}
$player = New-Object System.Media.SoundPlayer
$player.SoundLocation = $env:MERIT_VIBE_WAV
$player.Load()
$player.PlaySync()
$player.Dispose()
