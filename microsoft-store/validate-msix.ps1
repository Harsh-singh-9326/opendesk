<#
.SYNOPSIS
  Validates OpenDesk Microsoft Store MSIX manifest, identity consistency, assets, package integrity,
  and optional Windows install/launch + WACK certification tests.
#>
[CmdletBinding()]
param(
  [string]$MsixPath = "",
  [switch]$RunInstallTest,
  [switch]$RunWack
)

$ErrorActionPreference = "Stop"
$StoreDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $MsixPath) {
  $MsixPath = Get-ChildItem (Join-Path $StoreDir "output\*.msix") -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -notlike "*LocalDevTest*" } |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
}

Write-Host "=== 1. Validating AppxManifest.xml Identity & Capabilities ==="
[xml]$xml = Get-Content (Join-Path $StoreDir "AppxManifest.xml")
$id = $xml.Package.Identity
if ($id.Name -ne "OpenDesk.OpenDesk") { throw "Expected Package Identity Name 'OpenDesk.OpenDesk', got '$($id.Name)'" }
if ($id.Publisher -ne "CN=014BF8B8-78C7-44E5-9228-BC764635E232") { throw "Expected Publisher 'CN=014BF8B8-78C7-44E5-9228-BC764635E232', got '$($id.Publisher)'" }
if ($xml.Package.Properties.DisplayName -ne "OpenDesk") { throw "DisplayName mismatch" }
if ($xml.Package.Properties.PublisherDisplayName -ne "OpenDesk") { throw "PublisherDisplayName mismatch" }
Write-Host "Identity OK: $($id.Name) v$($id.Version) ($($id.ProcessorArchitecture))"

Write-Host "=== 2. Checking Required Visual Assets ==="
$ReqAssets = @(
  "StoreLogo.png", "StoreLogo.scale-100.png", "StoreLogo.scale-200.png",
  "Square44x44Logo.png", "Square44x44Logo.scale-100.png", "Square44x44Logo.scale-200.png",
  "Square44x44Logo.targetsize-16_altform-unplated.png", "Square44x44Logo.targetsize-24_altform-unplated.png",
  "Square44x44Logo.targetsize-32_altform-unplated.png", "Square44x44Logo.targetsize-48_altform-unplated.png",
  "Square44x44Logo.targetsize-256_altform-unplated.png",
  "Square150x150Logo.png", "Square150x150Logo.scale-100.png", "Square150x150Logo.scale-200.png",
  "Wide310x150Logo.png", "Wide310x150Logo.scale-200.png",
  "Square310x310Logo.png", "Square310x310Logo.scale-200.png",
  "SplashScreen.png", "SplashScreen.scale-200.png",
  "FileWordLogo.png", "FileExcelLogo.png", "FilePresentationLogo.png", "FilePdfLogo.png"
)
foreach ($a in $ReqAssets) {
  $p = Join-Path $StoreDir ("Assets\" + $a)
  if (-not (Test-Path $p)) { throw "Missing asset: $p" }
}
Write-Host "All $($ReqAssets.Count) Store PNG visual assets present."

if (-not $MsixPath -or -not (Test-Path $MsixPath)) {
  throw "MSIX package missing. Build the package or supply -MsixPath."
}

Write-Host "=== 3. Verifying MSIX Container Structure ($MsixPath) ==="
$MakeAppx = Get-ChildItem "C:\Program Files (x86)\Windows Kits\10\bin\*\x64\makeappx.exe" -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending | Select-Object -First 1
if (-not $MakeAppx) { throw "Windows SDK makeappx.exe is required for package validation." }
& {
  $UnpackDir = Join-Path $StoreDir ".validate-unpack"
  if (Test-Path $UnpackDir) { Remove-Item -Recurse -Force $UnpackDir }
  & $MakeAppx.FullName unpack /p $MsixPath /d $UnpackDir /o | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "makeappx unpack failed with exit code $LASTEXITCODE" }
  & (Join-Path $StoreDir "check-payload.ps1") -Root $UnpackDir
  Remove-Item -Recurse -Force $UnpackDir
  Write-Host "makeappx unpack structural verification PASSED."
}

if ($RunInstallTest) {
  Write-Host "=== 4. Local Install, Startup & Uninstall Smoke Test ==="
  $DevMsix = Get-ChildItem (Join-Path $StoreDir "output\*LocalDevTest.msix") -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $DevMsix) { throw "Run .\build-msix.ps1 -SignLocalDev first for sideload test." }
  Add-AppxPackage -Path $DevMsix.FullName -ForceUpdateFromAnyVersion
  $pkg = Get-AppxPackage -Name "OpenDesk.OpenDesk"
  if (-not $pkg) { throw "Package failed to register after Add-AppxPackage" }
  Write-Host "Installed PackageFullName: $($pkg.PackageFullName)"
  Start-Process "shell:AppsFolder\$($pkg.PackageFamilyName)!OpenDesk"
  Start-Sleep -Seconds 4
  $proc = Get-Process ArtOffice -ErrorAction SilentlyContinue
  if (-not $proc) { throw "ArtOffice.exe did not stay running after launch" }
  Stop-Process -Name ArtOffice -Force -ErrorAction SilentlyContinue
  Remove-AppxPackage -Package $pkg.PackageFullName
  Write-Host "Install -> Launch -> Uninstall PASSED."
}

if ($RunWack) {
  Write-Host "=== 5. Windows App Certification Kit (WACK) ==="
  $AppCert = "C:\Program Files (x86)\Windows Kits\10\App Certification Kit\appcert.exe"
  if (-not (Test-Path $AppCert)) { throw "WACK appcert.exe not found under Windows Kits\10\App Certification Kit." }
  $WackReport = Join-Path $StoreDir "output\wack-report.xml"
  & $AppCert reset
  if ($LASTEXITCODE -ne 0) { throw "WACK reset failed with exit code $LASTEXITCODE" }
  if (Test-Path $WackReport) { Remove-Item $WackReport }
  & $AppCert test -appxpackagepath $MsixPath -reportoutputpath $WackReport
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $WackReport)) { throw "WACK did not complete successfully." }
  Write-Host "WACK report written to: $WackReport"
}
