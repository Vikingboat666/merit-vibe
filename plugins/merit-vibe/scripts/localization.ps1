param([switch]$SystemLanguage)
if (!('MeritVibeLanguage' -as [type])) {
  Add-Type -TypeDefinition @'
using System.Globalization;
using System.Runtime.InteropServices;
public static class MeritVibeLanguage {
  [DllImport("kernel32.dll")] static extern ushort GetUserDefaultUILanguage();
  public static string SystemLanguage() { return CultureInfo.GetCultureInfo(GetUserDefaultUILanguage()).Name; }
}
'@
}
function Get-MeritSystemLanguage {
  try { return [MeritVibeLanguage]::SystemLanguage() } catch { return [Globalization.CultureInfo]::CurrentUICulture.Name }
}
if ($SystemLanguage) { Write-Output (Get-MeritSystemLanguage); return }
$script:languageCodes=Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot '../assets/locales/index.json')|ConvertFrom-Json
$script:languageCatalogs=@{}
foreach($code in $script:languageCodes) {
  $script:languageCatalogs[$code]=Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot "../assets/locales/$code.json")|ConvertFrom-Json
}
function Resolve-MeritLanguage([string]$preference,[string]$systemLanguage=(Get-MeritSystemLanguage)) {
  $tag=$preference.Replace('_','-').ToLowerInvariant()
  if(!$tag -or $tag -eq 'auto') { $tag=$systemLanguage.Replace('_','-').ToLowerInvariant() }
  if($tag -match '^zh(-|$)') {
    if($tag -match '(^|-)(hant|tw|hk|mo)(-|$)') { return 'zh-Hant' }
    return 'zh-Hans'
  }
  foreach($code in $script:languageCodes) { if($tag -eq $code.ToLowerInvariant() -or $tag.StartsWith($code.ToLowerInvariant()+'-')) { return $code } }
  return 'en'
}
function Get-MeritText([string]$key,[hashtable]$values=@{}) {
  $text=$script:languageCatalogs[$script:displayLanguage].PSObject.Properties[$key].Value
  if(!$text) { $text=$script:languageCatalogs.en.PSObject.Properties[$key].Value }
  if(!$text) { return $key }
  foreach($name in $values.Keys) { $text=$text.Replace('{'+$name+'}',[string]$values[$name]) }
  return $text
}
function Format-MeritNumber($number) { return ([long]$number).ToString('N0',$script:displayCulture) }
