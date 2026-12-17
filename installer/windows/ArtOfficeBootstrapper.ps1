<#
.SYNOPSIS
  ArtOffice WPS-Style Windows Online Installer & In-Place Upgrader
  - Detects existing ArtOffice installation and installed engine versions (install-state.json)
  - Upgrades older versions IN PLACE automatically (no uninstall or manual delete required!)
  - Skips components already installed at the exact latest version + SHA-256
  - Uses atomic backup-and-swap with automatic rollback if an upgrade fails
  - Preserves all user documents, settings, recent files, and local backups
#>
param(
  [Parameter(Mandatory=$true)][string]$InstallDir,
  [string]$SuiteVersion = "1.0.0",
  [string]$InstallWord  = "1",
  [string]$InstallGrid  = "1",
  [string]$InstallDeck  = "1",
  [string]$InstallPdf   = "1",
  [switch]$ForceReinstall
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
$AppDir     = Join-Path $InstallDir "app"
$EnginesDir = Join-Path $InstallDir "engines"
$RuntimeDir = Join-Path $InstallDir "runtime"
$StagingDir = Join-Path $InstallDir ".staging"
$StatePath  = Join-Path $InstallDir "install-state.json"

New-Item -ItemType Directory -Force -Path $AppDir, $EnginesDir, $RuntimeDir, $StagingDir | Out-Null

# 1. Read existing installation state to detect in-place upgrade vs fresh install
$PrevState = $null
$PrevEngines = @{}
if (Test-Path $StatePath) {
  try {
    $PrevState = Get-Content -Raw -Path $StatePath | ConvertFrom-Json
    Write-Host "[ArtOffice] Detected existing installation (v$($PrevState.version)) — upgrading in place (user files & settings preserved)..."
    if ($PrevState.engines) {
      foreach ($prop in $PrevState.engines.PSObject.Properties) {
        $PrevEngines[$prop.Name] = $prop.Value
      }
    }
  } catch {
    Write-Host "[ArtOffice] Existing state unreadable; performing clean repair upgrade..."
  }
} else {
  Write-Host "[ArtOffice] Starting fresh ArtOffice v$SuiteVersion installation..."
}

# 2. Gracefully stop any running ArtOffice engines from this install directory before replacing binaries
foreach ($procName in @("wordcraft", "gridcraft", "deckcraft", "pdfcraft")) {
  Get-Process -Name $procName -ErrorAction SilentlyContinue | Where-Object {
    try { $_.Path -like "$InstallDir*" } catch { $false }
  } | Stop-Process -Force -ErrorAction SilentlyContinue
}

function Download-Verify-And-Swap {
  param(
    [string]$Id,
    [string]$Name,
    [string]$Version,
    [string]$Url,
    [string]$ExpectedSha256,
    [string]$DestDir
  )

  # Skip if already installed at the exact same version + SHA-256 (fast incremental upgrade!)
  if (-not $ForceReinstall -and $PrevEngines.ContainsKey($Id)) {
    $prev = $PrevEngines[$Id]
    if ($prev.version -eq $Version -and $prev.sha256 -eq $ExpectedSha256 -and (Test-Path $DestDir)) {
      Write-Host "[ArtOffice] $Name ($Version) is already up to date — skipping download."
      return @{ version=$Version; sha256=$ExpectedSha256; action="up-to-date" }
    }
    Write-Host "[ArtOffice] Upgrading $Id from $($prev.version) -> $Version in place..."
  } else {
    Write-Host "[ArtOffice] Downloading $Name ($Version)..."
  }

  $OutZip  = Join-Path $StagingDir "$Id-$Version.zip"
  $NextDir = Join-Path $StagingDir "$Id-next"
  $BakDir  = "$DestDir.previous"

  $attempt = 0
  $ok = $false
  while (-not $ok -and $attempt -lt 3) {
    $attempt++
    try {
      $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
      if ($curl) {
        & curl.exe -L -C - --retry 3 --fail --progress-bar -o $OutZip $Url
        if ($LASTEXITCODE -ne 0) { throw "curl exit $LASTEXITCODE" }
      } else {
        Invoke-WebRequest -Uri $Url -OutFile $OutZip -UseBasicParsing
      }
      Write-Host "[ArtOffice] Verifying SHA-256 checksum for $Name..."
      $actual = (Get-FileHash -Path $OutZip -Algorithm SHA256).Hash.ToLower()
      if ($ExpectedSha256 -ne "" -and $actual -ne $ExpectedSha256.ToLower()) {
        Remove-Item -Force $OutZip -ErrorAction SilentlyContinue
        throw "SHA-256 mismatch for $Name (expected $ExpectedSha256, got $actual)"
      }
      $ok = $true
    } catch {
      if ($attempt -ge 3) { throw }
      Start-Sleep -Seconds ($attempt * 2)
    }
  }

  if (Test-Path $NextDir) { Remove-Item -Recurse -Force $NextDir }
  Expand-Archive -Path $OutZip -DestinationPath $NextDir -Force
  Remove-Item -Force $OutZip -ErrorAction SilentlyContinue

  # Atomic swap with automatic rollback on failure
  if (Test-Path $BakDir) { Remove-Item -Recurse -Force $BakDir }
  try {
    if (Test-Path $DestDir) { Move-Item -Path $DestDir -Destination $BakDir -Force }
    Move-Item -Path $NextDir -Destination $DestDir -Force
    if (Test-Path $BakDir) { Remove-Item -Recurse -Force $BakDir -ErrorAction SilentlyContinue }
  } catch {
    Write-Host "[ArtOffice] Upgrade swap failed for $Id — rolling back to previous version..."
    if (Test-Path $DestDir) { Remove-Item -Recurse -Force $DestDir -ErrorAction SilentlyContinue }
    if (Test-Path $BakDir) { Move-Item -Path $BakDir -Destination $DestDir -Force }
    throw
  }

  return @{ version=$Version; sha256=$ExpectedSha256; action="upgraded" }
}

# 3. Ensure portable Node.js runtime exists for the ArtOffice Unified Home Launcher
$NodeExe = Join-Path $RuntimeDir "node.exe"
$SysNode = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not (Test-Path $NodeExe) -and $null -eq $SysNode) {
  Write-Host "[ArtOffice] Downloading portable launcher runtime..."
  $NodeZip = Join-Path $StagingDir "node-win-x64.zip"
  $NodeTmp = Join-Path $StagingDir "node-ext"
  Invoke-WebRequest -Uri "https://nodejs.org/dist/v22.14.0/node-v22.14.0-win-x64.zip" -OutFile $NodeZip -UseBasicParsing
  Expand-Archive -Path $NodeZip -DestinationPath $NodeTmp -Force
  Copy-Item -Path (Join-Path $NodeTmp "node-v22.14.0-win-x64\node.exe") -Destination $NodeExe -Force
  Remove-Item -Force $NodeZip -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force $NodeTmp -ErrorAction SilentlyContinue
}
$ResolvedNode = if (Test-Path $NodeExe) { $NodeExe } else { $SysNode.Source }

# 4. Install or upgrade selected native Rust Windows x64 Craft engines in place
$Catalog = @(
  @{ Flag=$InstallWord; Id="wordcraft"; Version="0.21.0"; Name="WordCraft v0.21.0"; Url="https://github.com/storytold/wordcraft/releases/download/v0.21.0/wordcraft-0.21.0-windows-x64-portable.zip"; Sha256="84a967c288c661a6ed08575501e33608cc975da788725a1a3fce170a714b66e0" },
  @{ Flag=$InstallGrid; Id="gridcraft"; Version="0.20.0"; Name="GridCraft v0.20.0"; Url="https://github.com/storytold/gridcraft/releases/download/v0.20.0/gridcraft-0.20.0-windows-x64-portable.zip"; Sha256="947fc02b71b3b9a7ee69fa4e3f3c769427349f2e2da588a2c06bf471021563ca" },
  @{ Flag=$InstallDeck; Id="deckcraft"; Version="0.20.0"; Name="DeckCraft v0.20.0"; Url="https://github.com/storytold/deckcraft/releases/download/v0.20.0/deckcraft-0.20.0-windows-x64-portable.zip"; Sha256="742230a2cc80460cac8346d91454e80bdde6b3d722055a517cf61ab8aa9e14b5" },
  @{ Flag=$InstallPdf;  Id="pdfcraft";  Version="0.23.2"; Name="PDFCraft v0.23.2";  Url="https://github.com/storytold/pdfcraft/releases/download/v0.23.2/pdfcraft-0.23.2-windows-x64-portable.zip";   Sha256="8ff837be2c27953da6e22eea943915e491352eb0c7e70440850d88712ab17f4d" }
)

$UpdatedEngines = @{}
foreach ($k in $PrevEngines.Keys) { $UpdatedEngines[$k] = $PrevEngines[$k] }

foreach ($item in $Catalog) {
  if ($item.Flag -eq "1") {
    $destDir = Join-Path $EnginesDir $item.Id
    $res = Download-Verify-And-Swap -Id $item.Id -Name $item.Name -Version $item.Version -Url $item.Url -ExpectedSha256 $item.Sha256 -DestDir $destDir
    $UpdatedEngines[$item.Id] = @{ version=$res.version; sha256=$res.sha256; updatedAt=(Get-Date).ToString("o") }
  }
}

Remove-Item -Recurse -Force $StagingDir -ErrorAction SilentlyContinue

# 5. Create silent ArtOffice Unified Launcher & 1-click Upgrader shortcut
$LaunchJs = Join-Path $AppDir "apps\desktop\server\launch.js"
$VbsContent = @"
Set WshShell = CreateObject("WScript.Shell")
Dim args, i
args = ""
For i = 0 To WScript.Arguments.Count - 1
  args = args & " """ & WScript.Arguments(i) & """"
Next
WshShell.Run """$ResolvedNode"" ""$LaunchJs""" & args, 0, False
"@
Set-Content -Path (Join-Path $InstallDir "ArtOffice.vbs") -Value $VbsContent -Encoding ASCII

$CmdContent = "@echo off`r`nwscript.exe `"$InstallDir\ArtOffice.vbs`" %*`r`n"
Set-Content -Path (Join-Path $InstallDir "ArtOffice.cmd") -Value $CmdContent -Encoding ASCII

# 6. Persist authoritative installation & upgrade receipt (never touches user documents/settings!)
$NewState = @{
  productName     = "ArtOffice"
  version         = $SuiteVersion
  previousVersion = if ($PrevState) { $PrevState.version } else { $null }
  upgradedInPlace = [bool]($null -ne $PrevState)
  updatedAt       = (Get-Date).ToString("o")
  installDir      = $InstallDir
  engines         = $UpdatedEngines
}
$NewState | ConvertTo-Json -Depth 5 | Set-Content -Path $StatePath -Encoding UTF8

if ($PrevState) {
  Write-Host "[ArtOffice] Upgraded in place from v$($PrevState.version) -> v$SuiteVersion cleanly! All user documents & settings preserved."
} else {
  Write-Host "[ArtOffice] Installed v$SuiteVersion cleanly!"
}
