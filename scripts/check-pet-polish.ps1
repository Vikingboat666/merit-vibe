$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$env:MERIT_VIBE_HOME=Join-Path $root ('.runtime/pet-polish-' + [guid]::NewGuid().ToString('N'))
$env:MERIT_VIBE_NODE=(Get-Command node.exe).Source
$env:MERIT_VIBE_CLI=Join-Path $root 'plugins/merit-vibe/bin/merit-vibe.mjs'
[void][IO.Directory]::CreateDirectory($env:MERIT_VIBE_HOME)
[IO.File]::WriteAllText((Join-Path $env:MERIT_VIBE_HOME 'settings.json'),'{"enabled":true,"pet":true,"sound":true,"volume":0.38}')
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
  function Layout-Scene {
    $scene.Measure((New-Object Windows.Size 340,([double]::PositiveInfinity)))
    $scene.Arrange((New-Object Windows.Rect 0,0,340,$scene.DesiredSize.Height))
    $scene.UpdateLayout()
  }
  function Save-Visual($visual,[string]$name) {
    $width=[int][Math]::Ceiling($visual.ActualWidth);$height=[int][Math]::Ceiling($visual.ActualHeight)
    $bitmap=New-Object Windows.Media.Imaging.RenderTargetBitmap $width,$height,96,96,([Windows.Media.PixelFormats]::Pbgra32)
    $bitmap.Render($visual)
    $encoder=New-Object Windows.Media.Imaging.PngBitmapEncoder
    $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
    $file=[IO.File]::Create((Join-Path $dataDir ($name+'.png')))
    try{$encoder.Save($file)}finally{$file.Dispose()}
  }
  $record=[pscustomobject]@{source='codex';toolName='Codex';sessionId='polish';id='polish';title='Native appearance acceptance';completedAt=[DateTime]::UtcNow.ToString('o')}
  $script:inbox=@($record)
  foreach($expanded in @($null,'codex')) {
    $script:expandedSource=$expanded;Render-Inbox;Layout-Scene
    $header=$noticeGroups.Children[0].Child.Children[0]
    $chevron=$header.Content.Children[0];$shape=$chevron.Child
    Assert ($chevron.Name -eq 'GroupChevron' -and $chevron.ActualWidth -eq 16 -and $chevron.ActualHeight -eq 16) 'Chevron needs a fixed center independent of font metrics'
    $ink=[Windows.Media.VisualTreeHelper]::GetDescendantBounds($shape)
    $center=$shape.TransformToAncestor($chevron).Transform((New-Object Windows.Point ($ink.X+$ink.Width/2),($ink.Y+$ink.Height/2)))
    Assert ([Math]::Abs($center.X-8) -le 0.6 -and [Math]::Abs($center.Y-8) -le 0.6) ('Chevron stroke must be centered in both states: '+$center+' ink='+$ink+' size='+$shape.ActualWidth+','+$shape.ActualHeight)
    Save-Visual $scene $(if($expanded){'expanded'}else{'collapsed'})
  }
  Start-StrikeFeedback ([pscustomobject]@{source='polish';tokens=30000})
  $frames=@()
  foreach($time in @(0.02,0.08,0.2,0.5,0.9,1.3)){
    Update-StrikeFrame $time;Layout-Scene
    $frames+=@{time=$time;scale=$gainScale.ScaleX;opacity=$gain.Opacity;y=$gainFloat.Y}
    Save-Visual $scene ('gain-'+[int]($time*1000))
    if($gain.Opacity -gt 0){
      $bounds=$gain.TransformToAncestor($scene).TransformBounds((New-Object Windows.Rect 0,0,$gain.ActualWidth,$gain.ActualHeight))
      Assert ($bounds.Top -ge 0) 'Growing merit text must not be cut off at the top'
    }
  }
  Assert ($frames[0].scale -lt 1 -and $frames[2].scale -gt 1 -and $frames[4].opacity -gt 0 -and $frames[4].opacity -lt 1 -and $frames[5].opacity -eq 0) 'Merit must grow, float, fade and finish'
  $window.Left=40;$window.Top=40;$window.Show();$window.UpdateLayout()
  $menu.PlacementTarget=$window;$menu.Placement='Right';$menu.IsOpen=$true;$menu.UpdateLayout()
  Assert (@($menu.Items|Where-Object {$_ -is [Windows.Controls.MenuItem] -and $_.IsCheckable}).Count -eq 1) 'There must be exactly one sound toggle'
  Assert ([object]::ReferenceEquals($menu,$script:trayMenu)) 'Tray and fish must share their menu and sound state'
  Assert ($soundSwitch.IsChecked -and $soundSwitch.StaysOpenOnClick) 'Switch must display the current enabled preference'
  Save-Visual $menu 'menu-sound-on'
  $activate=[Windows.Controls.MenuItem].GetMethod('OnClick',([Reflection.BindingFlags]::Instance -bor [Reflection.BindingFlags]::NonPublic))
  [void]$activate.Invoke($soundSwitch,$null)
  Pump-UI
  if($script:soundProcess){Assert (!$soundSwitch.IsEnabled) 'Persisting a sound change must prevent conflicting clicks'}
  $deadline=[DateTime]::UtcNow.AddSeconds(6)
  while($script:soundProcess -and [DateTime]::UtcNow -lt $deadline){Start-Sleep -Milliseconds 50;Update-SoundSwitch}
  Assert (!$script:soundProcess -and !$soundSwitch.IsChecked -and $soundSwitch.IsEnabled) 'Turning sound off must persist and update the same switch'
  $saved=Get-Content -Raw -LiteralPath (Join-Path $dataDir 'settings.json')|ConvertFrom-Json
  Assert (!$saved.sound -and $saved.volume -eq 0.38 -and $saved.enabled -and $saved.pet) 'Sound must preserve volume, visibility and counting preferences'
  $menu.UpdateLayout();Save-Visual $menu 'menu-sound-off'
  [void]$activate.Invoke($soundSwitch,$null)
  Pump-UI
  $deadline=[DateTime]::UtcNow.AddSeconds(6)
  while($script:soundProcess -and [DateTime]::UtcNow -lt $deadline){Start-Sleep -Milliseconds 50;Update-SoundSwitch}
  Assert ($soundSwitch.IsChecked) 'The same switch must turn sound back on'
  $saved.sound=$false
  $saved|ConvertTo-Json|Set-Content -Encoding UTF8 -LiteralPath (Join-Path $dataDir 'settings.json')
  Update-SoundSwitch
  Assert (!$soundSwitch.IsChecked) 'Sound changed by another host must be reflected'
  function Invoke-Merit([string]$command){throw 'Intentional acceptance failure'}
  [void]$activate.Invoke($soundSwitch,$null)
  Pump-UI
  Assert (!$soundSwitch.IsChecked -and $soundSwitch.IsEnabled) 'A failed toggle must restore the saved preference'
  $menu.IsOpen=$false
  @{status='passed';frames=$frames;checks=@('Centered chevrons in both states','One persisted sound switch shared with tray','Cross-host preference refresh and failure rollback','Merit scale, float, fade and top clearance')}|ConvertTo-Json -Depth 5|Set-Content -Encoding utf8 -LiteralPath (Join-Path $dataDir 'acceptance.json')
  Write-Output ('Pet UI acceptance passed: '+$dataDir)
'@
Invoke-Expression ($source.Replace('  Start-PetMessageLoop',$checks))
