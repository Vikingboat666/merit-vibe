$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'localization.ps1')
$previewHome=$env:MERIT_VIBE_HOME
if(!$previewHome){$previewHome=Join-Path $env:USERPROFILE '.merit-vibe'}
$previewLanguage='auto'
try{$previewLanguage=(Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $previewHome 'settings.json')|ConvertFrom-Json).language}catch{}
$script:displayLanguage=Resolve-MeritLanguage $previewLanguage
$script:displayCulture=[Globalization.CultureInfo]::GetCultureInfo($script:displayLanguage)
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class MeritPreviewWindow {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hwnd, int command);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
}
'@
[xml]$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Width="340" Height="310" WindowStyle="None" AllowsTransparency="True"
        Background="Transparent" ShowInTaskbar="False" Topmost="True"
        ShowActivated="False" ResizeMode="NoResize" Title="Merit Vibe Preview">
  <Grid IsHitTestVisible="False" Opacity="0" x:Name="Scene">
    <Grid.RenderTransform><TranslateTransform x:Name="Slide"/></Grid.RenderTransform>
    <Viewbox Width="240" Height="220" VerticalAlignment="Top" Margin="0,6,0,0" x:Name="FishBox">
      <Canvas Width="300" Height="260" RenderTransformOrigin="0.5,0.6">
        <Canvas.RenderTransform><ScaleTransform x:Name="Impact"/></Canvas.RenderTransform>
        <Ellipse Canvas.Left="48" Canvas.Top="213" Width="205" Height="22" Fill="#20000000"/>
        <Path Data="M 44,152 C 35,81 99,54 166,64 C 228,68 270,110 257,167 C 248,222 190,237 132,225 C 77,216 48,192 44,152 Z" Stroke="#946136" StrokeThickness="2">
          <Path.Fill><LinearGradientBrush StartPoint="0.2,0" EndPoint="0.8,1"><GradientStop Color="#DBAD70" Offset="0"/><GradientStop Color="#B88045" Offset="0.45"/><GradientStop Color="#704321" Offset="1"/></LinearGradientBrush></Path.Fill>
        </Path>
        <Path Data="M 62,126 C 113,101 183,111 241,170" Stroke="#F1CF98" StrokeThickness="12" StrokeStartLineCap="Round" StrokeEndLineCap="Round"/>
        <Path Data="M 62,136 C 114,113 183,123 239,179" Stroke="#48281B" StrokeThickness="22" StrokeStartLineCap="Round" StrokeEndLineCap="Round"/>
        <Path Data="M 78,106 C 114,78 170,82 205,103 M 73,171 C 99,146 135,153 156,170 M 105,208 C 132,177 168,170 199,189" Stroke="#B4814A" StrokeThickness="2" Opacity="0.7"/>
        <Canvas RenderTransformOrigin="0.78,0.2">
          <Canvas.RenderTransform><RotateTransform x:Name="Mallet" Angle="-20" CenterX="235" CenterY="45"/></Canvas.RenderTransform>
          <Path Data="M 195,83 L 272,22" Stroke="#704321" StrokeThickness="12" StrokeStartLineCap="Round" StrokeEndLineCap="Round"/>
          <Path Data="M 196,80 L 271,20" Stroke="#C2925A" StrokeThickness="5" StrokeStartLineCap="Round" StrokeEndLineCap="Round"/>
          <Ellipse Canvas.Left="166" Canvas.Top="68" Width="48" Height="34" Fill="#DAB073" Stroke="#B7854B" StrokeThickness="2"/>
        </Canvas>
      </Canvas>
    </Viewbox>
    <Border VerticalAlignment="Bottom" HorizontalAlignment="Center" Background="#EDFAF5EB" CornerRadius="16" Padding="18,10" Margin="0,0,0,10">
      <StackPanel>
        <TextBlock x:Name="Merit" FontSize="22" FontWeight="SemiBold" Foreground="#5D432A" HorizontalAlignment="Center"/>
        <TextBlock x:Name="Detail" FontSize="12" Foreground="#806C56" Margin="0,4,0,0" HorizontalAlignment="Center"/>
      </StackPanel>
    </Border>
  </Grid>
</Window>
'@
$reader = New-Object System.Xml.XmlNodeReader $xaml
$window = [Windows.Markup.XamlReader]::Load($reader)
$scene = $window.FindName('Scene')
$fish = $window.FindName('FishBox')
$impact = $window.FindName('Impact')
$mallet = $window.FindName('Mallet')
$slide = $window.FindName('Slide')
$scale = [double]::Parse($env:MERIT_VIBE_POPUP_SCALE, [Globalization.CultureInfo]::InvariantCulture)
if ($scale -lt 0.75 -or $scale -gt 1.4) { throw 'Invalid scale' }
$fish.Width = 190 * $scale
$fish.Height = 175 * $scale
# Keep source ASCII-compatible for Windows PowerShell 5.1's default encoding.
$window.FindName('Merit').Text = Get-MeritText 'merit.gain' @{count=(Format-MeritNumber 1)}
$window.FindName('Detail').Text = Get-MeritText 'preview.detail' @{tokens=(Format-MeritNumber $env:MERIT_VIBE_POPUP_TOKENS)}
$area = [Windows.SystemParameters]::WorkArea
$window.Left = $area.Right - $window.Width - 28
$window.Top = $area.Bottom - $window.Height - 24
$duration = 4.2
if ($env:MERIT_VIBE_POPUP_INSPECT -eq '1') {
  $duration = 15
  $window.ShowInTaskbar = $true
  Add-Type -AssemblyName System.Windows.Forms
  $screenArea = [Windows.Forms.Screen]::FromPoint([Windows.Forms.Cursor]::Position).WorkingArea
  $window.Add_SourceInitialized({
    $source = [Windows.PresentationSource]::FromVisual($window)
    $point = New-Object Windows.Point ($screenArea.Left + $screenArea.Width / 2), ($screenArea.Top + $screenArea.Height / 2)
    $center = $source.CompositionTarget.TransformFromDevice.Transform($point)
    $window.Left = $center.X - $window.Width / 2
    $window.Top = $center.Y - $window.Height / 2
  })
}
$player = New-Object System.Media.SoundPlayer $env:MERIT_VIBE_WAV
$player.Load()
$watch = New-Object Diagnostics.Stopwatch
$timer = New-Object Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(16)
$script:struck = $false
$timer.Add_Tick({
  $t = $watch.Elapsed.TotalSeconds
  if ($t -ge $duration) { $timer.Stop(); $window.Close(); return }
  $scene.Opacity = [Math]::Min(1, [Math]::Max(0, [Math]::Min($t / 0.25, ($duration - $t) / 0.5)))
  $slide.Y = 18 * (1 - $scene.Opacity)
  if ($t -lt 0.65) { $mallet.Angle = -20 + 35 * [Math]::Min(1, [Math]::Max(0, ($t - 0.3) / 0.35)) }
  else {
    if (!$script:struck) { $script:struck = $true; $player.Play() }
    $elapsed = $t - 0.65
    $impact.ScaleX = 1 + 0.09 * [Math]::Exp(-7 * $elapsed) * [Math]::Sin(20 * $elapsed)
    $impact.ScaleY = 1 - 0.07 * [Math]::Exp(-7 * $elapsed) * [Math]::Sin(20 * $elapsed)
    $mallet.Angle = 15 - 35 * [Math]::Min(1, $elapsed / 0.3)
  }
})
$window.Add_ContentRendered({
  $handle = (New-Object Windows.Interop.WindowInteropHelper $window).Handle
  # A hidden console launch must not suppress the actual GUI window.
  [void][MeritPreviewWindow]::ShowWindow($handle, 8)
  Write-Output ('Popup visible: ' + [MeritPreviewWindow]::IsWindowVisible($handle))
  $watch.Start(); $timer.Start()
})
try { [void]$window.ShowDialog() }
finally { $timer.Stop(); $player.Stop(); $player.Dispose(); $window.Close() }
Write-Output 'Native preview shown and closed; no merit recorded.'
