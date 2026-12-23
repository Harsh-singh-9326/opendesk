# Check an MSIX staging tree or an unpacked package before release.
param([Parameter(Mandatory)][string]$Root, [switch]$SkipModules)
$ErrorActionPreference = "Stop"

function Assert-PayloadFile([string]$Path) {
  $file = Get-Item -LiteralPath $Path -ErrorAction Stop
  if ($file.PSIsContainer -or $file.Length -eq 0) { throw "Missing or empty package file: $Path" }
}

foreach ($name in @("AppxManifest.xml", "ArtOffice.exe", "OpenDesk.exe", "WebView2Loader.dll",
                    "OpenDesk Word.exe", "OpenDesk Excel.exe", "OpenDesk Presentation.exe",
                    "OpenDesk PDF.exe", "ui/index.html")) {
  Assert-PayloadFile (Join-Path $Root $name)
}

if (-not $SkipModules) {
  foreach ($editor in @("word", "grid", "deck", "pdf")) {
    $moduleDir = Join-Path $Root "modules/$editor"
    $index = Join-Path $moduleDir "index.html"
    Assert-PayloadFile $index
    $html = Get-Content -LiteralPath $index -Raw
    foreach ($suffix in @("js", "wasm")) {
      $refs = [regex]::Matches($html, "['`"]\./([^'`"?#]+\.$suffix)['`"]")
      if ($refs.Count -eq 0) { throw "$index has no local .$suffix references" }
      foreach ($ref in $refs) { Assert-PayloadFile (Join-Path $moduleDir $ref.Groups[1].Value) }
    }
  }
}
