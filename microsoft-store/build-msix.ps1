<#
.SYNOPSIS
  Builds an upload-ready MSIX package for Microsoft Store (OpenDesk.OpenDesk / 9NX1N1WR6H2G).
.DESCRIPTION
  Stages native binaries, WebView2Loader.dll, UI shell, offline Rust/WASM modules (recommended
  for Store Policy 10.2.3 compliance), notices, manifest, and visual assets, then invokes
  Windows SDK MakeAppx.exe to produce microsoft-store\output\OpenDesk_4.4.4.0_x64.msix.

  Do NOT upload a locally self-signed MSIX to Partner Center unless testing locally; Microsoft
  Store signs the submitted package automatically with its Store-managed digital certificate.
#>
[CmdletBinding()]
param(
  [string]$Version = "4.5.0.0",
  [switch]$StageOnly,
  [switch]$SkipModules,
  [switch]$SignLocalDev,
  [string]$DevCertSubject = "CN=014BF8B8-78C7-44E5-9228-BC764635E232"
)

$ErrorActionPreference = "Stop"
$StoreDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $StoreDir
$StageDir = Join-Path $StoreDir ".stage"
$OutDir   = Join-Path $StoreDir "output"
$OutMsix  = Join-Path $OutDir ("OpenDesk_{0}_x64.msix" -f $Version)

if (-not $StageOnly) {
  $MakeAppx = Get-ChildItem "C:\Program Files (x86)\Windows Kits\10\bin\*\x64\makeappx.exe" -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending | Select-Object -First 1
  if (-not $MakeAppx) {
    throw "Windows 10/11 SDK makeappx.exe not found under 'C:\Program Files (x86)\Windows Kits\10\bin'. Install Windows SDK (free)."
  }
}

$RequiredFiles = @(
  (Join-Path $RepoRoot "dist\ArtOffice.exe"),
  (Join-Path $RepoRoot "native-win\webview2\WebView2Loader.dll"),
  (Join-Path $RepoRoot "native-win\ui\index.html"),
  (Join-Path $StoreDir "AppxManifest.xml")
)
foreach ($f in $RequiredFiles) {
  if (-not (Test-Path $f)) { throw "Missing required build input: $f" }
}

if (Test-Path $StageDir) { Remove-Item -Recurse -Force $StageDir }
New-Item -ItemType Directory -Force -Path $StageDir, (Join-Path $StageDir "ui"), (Join-Path $StageDir "Assets"), $OutDir | Out-Null

# Stage core native Win32 host + WebView2 loader + per-app launchers (used for Explorer 'Open with')
Copy-Item (Join-Path $RepoRoot "dist\ArtOffice.exe") $StageDir
foreach ($exe in @("OpenDesk.exe", "OpenDesk Word.exe", "OpenDesk Excel.exe", "OpenDesk Presentation.exe", "OpenDesk PDF.exe")) {
  $p = Join-Path $RepoRoot ("dist\" + $exe)
  Copy-Item -LiteralPath $p -Destination $StageDir
}
Copy-Item (Join-Path $RepoRoot "native-win\webview2\WebView2Loader.dll") $StageDir
Copy-Item (Join-Path $RepoRoot "native-win\ui\*") (Join-Path $StageDir "ui") -Recurse

# Bundle all 4 offline Rust/WASM office engines directly inside MSIX for zero-network Store launch
if (-not $SkipModules) {
  $BundledRoot = Join-Path $RepoRoot "bundled-modules"
  foreach ($m in @("word", "grid", "deck", "pdf")) {
    $srcMod = Join-Path $BundledRoot $m
    if (-not (Test-Path (Join-Path $srcMod "index.html"))) {
      throw "Offline module '$m' missing in $srcMod. Populate bundled-modules\ or pass -SkipModules for dev-only staging."
    }
    $dstMod = Join-Path $StageDir ("modules\" + $m)
    New-Item -ItemType Directory -Force -Path $dstMod | Out-Null
    Copy-Item (Join-Path $srcMod "*") $dstMod -Recurse
  }
}

# Stage legal docs, manifest (with parameterized version), and visual assets
foreach ($doc in @("LICENSE", "PRIVACY.md", "docs\THIRD_PARTY_LICENSES.md")) {
  $p = Join-Path $RepoRoot $doc
  if (Test-Path $p) { Copy-Item $p $StageDir }
}
$manifestXml = [System.Xml.XmlDocument]::new()
$manifestXml.PreserveWhitespace = $true
$manifestXml.Load((Join-Path $StoreDir "AppxManifest.xml"))
$manifestXml.Package.Identity.SetAttribute("Version", $Version)
$manifestXml.Save((Join-Path $StageDir "AppxManifest.xml"))
Copy-Item (Join-Path $StoreDir "Assets\*") (Join-Path $StageDir "Assets")

& (Join-Path $StoreDir "check-payload.ps1") -Root $StageDir -SkipModules:$SkipModules

if ($StageOnly) {
  Write-Host "Staged package inputs in $StageDir"
  return
}

Write-Host "Packing Microsoft Store MSIX: $OutMsix"
& $MakeAppx.FullName pack /d $StageDir /p $OutMsix /o
if ($LASTEXITCODE -ne 0) { throw "makeappx pack failed with exit code $LASTEXITCODE" }

if ($SignLocalDev) {
  $SignTool = Get-ChildItem "C:\Program Files (x86)\Windows Kits\10\bin\*\x64\signtool.exe" -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending | Select-Object -First 1
  if (-not $SignTool) { throw "signtool.exe not found in Windows SDK." }

  $DevMsix = Join-Path $OutDir ("OpenDesk_{0}_x64_LocalDevTest.msix" -f $Version)
  Copy-Item $OutMsix $DevMsix -Force
  $cert = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Where-Object { $_.Subject -eq $DevCertSubject } | Select-Object -First 1
  if (-not $cert) {
    $cert = New-SelfSignedCertificate -Type Custom -Subject $DevCertSubject -KeyUsage DigitalSignature `
      -FriendlyName "OpenDesk Local Dev Test Cert (Do Not Upload)" -CertStoreLocation "Cert:\CurrentUser\My" `
      -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.3", "2.5.29.19={text}")
  }
  $pfx = Join-Path $OutDir "local-dev-test.pfx"
  $pwd = ConvertTo-SecureString -String "OpenDeskDevTest!" -Force -AsPlainText
  Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $pwd | Out-Null
  & $SignTool.FullName sign /fd SHA256 /f $pfx /p "OpenDeskDevTest!" $DevMsix
  if ($LASTEXITCODE -ne 0) { throw "signtool local dev test signing failed" }
  Write-Host "Local sideload test MSIX created & self-signed: $DevMsix"
  Write-Host "REMINDER: Upload '$OutMsix' (NOT the LocalDevTest build) to Microsoft Partner Center."
}

$sha = (Get-FileHash $OutMsix -Algorithm SHA256).Hash.ToLower()
"$sha  $(Split-Path -Leaf $OutMsix)" | Set-Content (Join-Path $OutDir "SHA256SUMS.txt") -Encoding UTF8
Write-Host "Done! SHA-256: $sha"
