$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$env:MERIT_VIBE_HOME=Join-Path $root ('.runtime/localization-' + [guid]::NewGuid().ToString('N'))
$env:MERIT_VIBE_NODE=(Get-Command node.exe).Source
$env:MERIT_VIBE_CLI=Join-Path $root 'plugins/merit-vibe/bin/merit-vibe.mjs'
[void][IO.Directory]::CreateDirectory($env:MERIT_VIBE_HOME)
[IO.File]::WriteAllText((Join-Path $env:MERIT_VIBE_HOME 'settings.json'),'{"enabled":true,"pet":true,"sound":false,"volume":0.38,"language":"en"}')
$path=Join-Path $root 'plugins/merit-vibe/scripts/pet.ps1'
$source=[IO.File]::ReadAllText($path).Replace('$PSScriptRoot',("'" + (Split-Path $path -Parent) + "'"))
$checks=@'
  function Assert($value,$message){if(!$value){throw $message}}
  function Pump-UI {
    $frame=New-Object Windows.Threading.DispatcherFrame
    $pulse=New-Object Windows.Threading.DispatcherTimer
    $pulse.Interval=[TimeSpan]::FromMilliseconds(20)
    $pulse.Add_Tick({$frame.Continue=$false}.GetNewClosure())
    $pulse.Start();[Windows.Threading.Dispatcher]::PushFrame($frame);$pulse.Stop()
  }
  function Save-Visual($visual,[string]$name) {
    $visual.UpdateLayout()
    $width=[int][Math]::Ceiling($visual.ActualWidth);$height=[int][Math]::Ceiling($visual.ActualHeight)
    Assert ($width -gt 0 -and $height -gt 0) 'Native visual must be realized before capture'
    $bitmap=New-Object Windows.Media.Imaging.RenderTargetBitmap $width,$height,96,96,([Windows.Media.PixelFormats]::Pbgra32)
    $drawing=New-Object Windows.Media.DrawingVisual
    $context=$drawing.RenderOpen()
    try{
      $brush=New-Object Windows.Media.VisualBrush $visual
      $brush.ViewboxUnits='Absolute';$brush.Viewbox=New-Object Windows.Rect 0,0,$width,$height
      $context.DrawRectangle($brush,$null,(New-Object Windows.Rect 0,0,$width,$height))
    }finally{$context.Close()}
    $bitmap.Render($drawing)
    $encoder=New-Object Windows.Media.Imaging.PngBitmapEncoder
    $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
    $stream=[IO.File]::Create((Join-Path $dataDir ($name+'.png')))
    try{$encoder.Save($stream)}finally{$stream.Dispose()}
  }
  Assert ((Resolve-MeritLanguage 'auto' 'ja-JP') -eq 'ja') 'System Japanese should resolve'
  Assert ((Resolve-MeritLanguage 'auto' 'fr-FR') -eq 'en') 'Unsupported system language must fall back to English'
  Assert ((Resolve-MeritLanguage 'zh-HK' 'en-US') -eq 'zh-Hant') 'Chinese script resolution must match the shared CLI'
  $originalTitle='Original title / '+$script:languageCatalogs.ja.PSObject.Properties['language.name'].Value+' / '+$script:languageCatalogs.ko.PSObject.Properties['language.name'].Value
  $script:inbox=@(
    [pscustomobject]@{source='codex';toolName='Codex';sessionId='original';id='1';title=$originalTitle;completedAt='2026-11-09T10:00:00Z'},
    [pscustomobject]@{source='codex';toolName='Codex';sessionId='untitled';id='2';title='';completedAt='2026-11-09T10:00:00Z'},
    [pscustomobject]@{source='codex';toolName='Codex';sessionId='original';id='3';title=$originalTitle;completedAt='2026-11-09T10:01:00Z'}
  )
  Save-Inbox
  $savedInbox=[IO.File]::ReadAllText($inboxPath)
  $script:expandedSource='codex'
  Render-Inbox
  $window.Left=40;$window.Top=40;$window.Show();$window.UpdateLayout()
  Pump-UI;$timer.Stop()
  $activate=[Windows.Controls.MenuItem].GetMethod('OnClick',([Reflection.BindingFlags]::Instance -bor [Reflection.BindingFlags]::NonPublic))
  $observations=@()
  foreach($code in $script:languageCodes){
    $menu.PlacementTarget=$window;$menu.Placement='Right';$menu.IsOpen=$true
    $languageMenu.IsSubmenuOpen=$true;Pump-UI
    $popup=$languageMenu.Template.FindName('PART_Popup',$languageMenu)
    Assert ($popup.IsOpen -and $popup.Child.IsVisible) 'The styled language submenu must actually open'
    Save-Visual $popup.Child ($code+'-languages')
    $option=@($languageMenu.Items|Where-Object Tag -eq $code)[0]
    [void]$activate.Invoke($option,$null);Pump-UI
    $deadline=[DateTime]::UtcNow.AddSeconds(8)
    do {Start-Sleep -Milliseconds 40;Update-PetLanguage;Pump-UI}while($script:languageProcess -and [DateTime]::UtcNow -lt $deadline)
    Assert (!$script:languageProcess -and $script:displayLanguage -eq $code) 'Menu selection must persist and update the live language'
    Assert (@($languageMenu.Items|Where-Object IsChecked).Count -eq 1) 'Language choices must be mutually exclusive'
    Assert ($soundSwitch.Header -eq (Get-MeritText 'menu.sound')) 'Sound label must update in place'
    Assert ($script:inbox.Count -eq 3 -and $script:inbox[0].title -eq $originalTitle) 'Language changes must preserve user titles and unread messages'
    Assert ([IO.File]::ReadAllText($inboxPath) -eq $savedInbox) 'Translations must not rewrite persisted task data'
    $menu.IsOpen=$true;$menu.UpdateLayout();Save-Visual $menu ($code+'-menu');$menu.IsOpen=$false
    $todayMerit.Text=Get-MeritText 'merit.today' @{count=(Format-MeritNumber 1234567890)}
    Start-StrikeFeedback ([pscustomobject]@{source='localization';tokens=30000})
    Update-StrikeFrame 0.2
    $window.InvalidateMeasure();$window.UpdateLayout();Pump-UI
    Assert ($gain.Text -eq (Get-MeritText 'merit.gain' @{count='1'})) 'Merit animation must use the selected language'
    Assert ($todayMerit.Parent.ActualWidth -lt 320) 'Large translated merit badge must fit the desktop companion'
    Assert ($todayMerit.Parent.ActualWidth -ge $todayMerit.DesiredSize.Width+26) 'Translated badge must retain horizontal text padding'
    $badgeBottom=$todayMerit.Parent.TransformToAncestor($scene).Transform((New-Object Windows.Point 0,$todayMerit.Parent.ActualHeight)).Y
    Assert (($scene.DesiredSize.Height-$badgeBottom) -ge 10) 'Translated text must preserve bottom clearance'
    Save-Visual $scene ($code+'-scene')
    Update-StrikeFrame 1.3
    $config=Get-Content -Raw -LiteralPath (Join-Path $dataDir 'settings.json')|ConvertFrom-Json
    Assert ($config.language -eq $code -and !$config.sound -and $config.volume -eq 0.38 -and $config.enabled) 'Only the language preference may change'
    $observations+=@{language=$code;meritText=$gain.Text;badgeText=$todayMerit.Text;badgeWidth=$todayMerit.Parent.ActualWidth;textWidth=$todayMerit.DesiredSize.Width;unread=$script:inbox.Count}
  }
  $english=$script:languageCatalogs.en.PSObject.Properties['menu.sound'].Value
  $original=$script:languageCatalogs.ko.PSObject.Properties['menu.sound'].Value
  $script:languageCatalogs.ko.PSObject.Properties.Remove('menu.sound')
  Assert ((Get-MeritText 'menu.sound') -eq $english) 'A missing native translation must fall back to English'
  $script:languageCatalogs.ko|Add-Member -NotePropertyName 'menu.sound' -NotePropertyValue $original
  @{status='passed';languages=$observations;sharedMenu=$true;hotSwitch=$true;taskDataPreserved=$true}|ConvertTo-Json -Depth 5|Set-Content -Encoding utf8 -LiteralPath (Join-Path $dataDir 'acceptance.json')
  Write-Output ('Localization native acceptance passed: '+$dataDir)
'@
Invoke-Expression ($source.Replace('  Start-PetMessageLoop',$checks))
