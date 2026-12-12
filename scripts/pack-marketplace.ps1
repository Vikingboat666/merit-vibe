param(
  [Parameter(Mandatory=$true)][string]$Marketplace,
  [Parameter(Mandatory=$true)][string]$Output
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = (Resolve-Path -LiteralPath $Marketplace).Path
$entries = @('.agents', '.claude-plugin', '.codebuddy-plugin', 'plugins', 'README.md', 'THIRD-PARTY-NOTICES.md')
if (Test-Path -LiteralPath (Join-Path $root 'LICENSE') -PathType Leaf) { $entries += 'LICENSE' }
$files = foreach ($entry in $entries) {
  $item = Get-Item -LiteralPath (Join-Path $root $entry) -Force
  if ($item.PSIsContainer) { Get-ChildItem -LiteralPath $item.FullName -File -Recurse -Force }
  else { $item }
}

# Archive metadata describes the release, not the developer workstation.
$timestamp = [DateTimeOffset]::new(2000, 1, 1, 0, 0, 0, [TimeSpan]::Zero)
$zip = [IO.Compression.ZipFile]::Open($Output, [IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($file in ($files | Sort-Object FullName)) {
    if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Release files must not include filesystem links.' }
    $name = $file.FullName.Substring($root.Length + 1).Replace('\', '/')
    $zipEntry = $zip.CreateEntry($name, [IO.Compression.CompressionLevel]::Optimal)
    $zipEntry.LastWriteTime = $timestamp
    $destination = $zipEntry.Open()
    try {
      $source = [IO.File]::OpenRead($file.FullName)
      try { $source.CopyTo($destination) } finally { $source.Dispose() }
    } finally {
      $destination.Dispose()
    }
  }
} finally {
  $zip.Dispose()
}
