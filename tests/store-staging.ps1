# Run with pwsh -File tests/store-staging.ps1 (no Windows SDK required).
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$root = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
$store = Join-Path $root "microsoft-store"
function New-FixtureFile([string]$Path, [string]$Content = "fixture") {
  $parent = Split-Path -Parent $Path
  New-Item -ItemType Directory -Force $parent | Out-Null
  Set-Content -LiteralPath $Path -Value $Content
}
try {
  New-Item -ItemType Directory $store | Out-Null
  foreach ($name in @("AppxManifest.xml", "build-msix.ps1", "check-payload.ps1")) {
    Copy-Item (Join-Path $repo "microsoft-store/$name") $store
  }
  New-FixtureFile "$store/Assets/StoreLogo.png"
  New-FixtureFile "$root/native-win/ui/index.html"
  New-FixtureFile "$root/native-win/webview2/WebView2Loader.dll"
  foreach ($name in @("ArtOffice", "OpenDesk", "OpenDesk Word", "OpenDesk Excel", "OpenDesk Presentation", "OpenDesk PDF")) {
    New-FixtureFile "$root/dist/$name.exe"
  }
  foreach ($editor in @("word", "grid", "deck", "pdf")) {
    $dir = "$root/bundled-modules/$editor"
    New-FixtureFile "$dir/index.html" "<script>import './engine.js'; const modulePath = './engine.wasm';</script>"
    New-FixtureFile "$dir/engine.js"
    New-FixtureFile "$dir/engine.wasm"
  }
  & "$store/build-msix.ps1" -StageOnly -Version 4.4.5.0
  [xml]$source = Get-Content "$store/AppxManifest.xml" -Raw
  [xml]$staged = Get-Content "$store/.stage/AppxManifest.xml" -Raw
  if ($staged.Package.Identity.Version -ne "4.4.5.0") { throw "Package version was not set" }
  $staged.Package.Identity.SetAttribute("Version", $source.Package.Identity.Version)
  if ($staged.OuterXml -cne $source.OuterXml) { throw "Other manifest data changed during staging" }

  foreach ($path in @("OpenDesk PDF.exe", "modules/grid/engine.js", "modules/pdf/engine.wasm")) {
    $file = Join-Path "$store/.stage" $path
    Move-Item $file "$file.bak"
    $failed = $false
    try { & "$store/check-payload.ps1" -Root "$store/.stage" } catch { $failed = $true }
    if (-not $failed) { throw "Accepted missing $path" }
    Move-Item "$file.bak" $file
  }
  Write-Host "Store staging and missing-payload regressions passed."
} finally {
  if (Test-Path $root) { Remove-Item -Recurse -Force $root }
}
