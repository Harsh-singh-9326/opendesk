<#
.SYNOPSIS
  ArtOffice Windows Launcher v1.1.0 — Verified Health-Wait Startup (Zero "Failed to fetch"!)
  1. Checks if ArtOffice backend is already alive on http://127.0.0.1:47290/health
  2. If not running, ensures Node.js runtime exists (auto-downloads once with GUI progress bar if missing),
     starts launch.js with full logging to %USERPROFILE%\.artoffice\artoffice.log, and waits until
     http://127.0.0.1:47290/health returns 200 OK before opening the native Edge/Chrome App window!
#>
param(
  [Parameter(Mandatory=$true)][string]$InstallDir,
  [string]$OpenFile = ""
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$LogDir = Join-Path $env:USERPROFILE ".artoffice"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$LogFile = Join-Path $LogDir "artoffice.log"
$NodeErr = Join-Path $LogDir "artoffice-node-err.log"
$NodeOut = Join-Path $LogDir "artoffice-node-out.log"

function Write-Log([string]$msg) {
  Add-Content -Path $LogFile -Value "[$(Get-Date -Format o)] $msg"
}

function Test-BackendHealth {
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:47290/health" -UseBasicParsing -TimeoutSec 1
    return ($r.StatusCode -eq 200)
  } catch {
    return $false
  }
}

function Open-AppWindow([string]$url) {
  $candidates = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
  )
  foreach ($b in $candidates) {
    if ($b -and (Test-Path $b)) {
      Start-Process -FilePath $b -ArgumentList @("--app=$url", "--window-size=1320,860")
      return
    }
  }
  Start-Process $url
}

Write-Log "Launcher invoked (InstallDir=$InstallDir, OpenFile=$OpenFile)"

# If backend is already healthy on port 47290, open window immediately!
if (Test-BackendHealth) {
  Write-Log "Backend already healthy on 127.0.0.1:47290 — opening window."
  Open-AppWindow "http://127.0.0.1:47290/"
  exit 0
}

$AppDir     = Join-Path $InstallDir "app"
$RuntimeDir = Join-Path $InstallDir "runtime"
$LocalNode  = Join-Path $RuntimeDir "node.exe"
$LaunchJs   = Join-Path $AppDir "apps\desktop\server\launch.js"

function Resolve-NodeExe {
  if (Test-Path $LocalNode) { return $LocalNode }
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  foreach ($p in @("$env:ProgramFiles\nodejs\node.exe", "${env:ProgramFiles(x86)}\nodejs\node.exe")) {
    if (Test-Path $p) { return $p }
  }
  return $null
}

$NodeExe = Resolve-NodeExe

if (-not $NodeExe) {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $form = New-Object System.Windows.Forms.Form
  $form.Text = "ArtOffice — First-Time Setup"
  $form.Size = New-Object System.Drawing.Size(440, 155)
  $form.StartPosition = "CenterScreen"
  $form.FormBorderStyle = "FixedDialog"
  $form.MaximizeBox = $false
  $form.BackColor = [System.Drawing.Color]::White

  $lbl = New-Object System.Windows.Forms.Label
  $lbl.Text = "Downloading ArtOffice runtime (one-time setup, ~28 MB)..."
  $lbl.Location = New-Object System.Drawing.Point(20, 22)
  $lbl.Size = New-Object System.Drawing.Size(390, 24)
  $form.Controls.Add($lbl)

  $bar = New-Object System.Windows.Forms.ProgressBar
  $bar.Location = New-Object System.Drawing.Point(20, 56)
  $bar.Size = New-Object System.Drawing.Size(385, 22)
  $bar.Style = "Marquee"
  $form.Controls.Add($bar)

  $form.Show()
  [System.Windows.Forms.Application]::DoEvents()

  try {
    New-Item -ItemType Directory -Force -Path $RuntimeDir | Out-Null
    $zipPath = Join-Path $InstallDir "node-runtime.zip"
    $tmpExt  = Join-Path $InstallDir ".node-tmp"
    (New-Object System.Net.WebClient).DownloadFile("https://nodejs.org/dist/v22.14.0/node-v22.14.0-win-x64.zip", $zipPath)
    Expand-Archive -Path $zipPath -DestinationPath $tmpExt -Force
    Copy-Item -Path (Join-Path $tmpExt "node-v22.14.0-win-x64\node.exe") -Destination $LocalNode -Force
    Remove-Item -Force $zipPath -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $tmpExt -ErrorAction SilentlyContinue
    $NodeExe = $LocalNode
  } catch {
    $form.Close()
    Write-Log "Runtime download failed: $($_.Exception.Message)"
    [System.Windows.Forms.MessageBox]::Show("Could not download runtime: $($_.Exception.Message)", "ArtOffice Setup", "OK", "Error") | Out-Null
    exit 1
  }
  $form.Close()
}

Write-Log "Starting Node backend: $NodeExe `"$LaunchJs`""
$env:ARTOFFICE_HEADLESS = "1"
$env:ARTOFFICE_PORT = "47290"
$argList = @("`"$LaunchJs`"")
if ($OpenFile -ne "") { $argList += "`"$OpenFile`"" }

Start-Process -FilePath $NodeExe -ArgumentList $argList -WorkingDirectory $AppDir -WindowStyle Hidden -RedirectStandardOutput $NodeOut -RedirectStandardError $NodeErr

# Wait up to 10 seconds for backend health check to return 200 OK BEFORE opening window!
$ready = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 250
  if (Test-BackendHealth) { $ready = $true; break }
}

if (-not $ready) {
  $errTxt = if (Test-Path $NodeErr) { Get-Content -Raw $NodeErr } else { "No stderr output." }
  Write-Log "Backend failed health check on 127.0.0.1:47290. Stderr: $errTxt"
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show("ArtOffice local service failed to start on port 47290.`n`nDetails:`n$errTxt`n`nLog: $LogFile", "ArtOffice Startup Error", "OK", "Error") | Out-Null
  exit 1
}

Write-Log "Backend healthy on http://127.0.0.1:47290/ — opening ArtOffice window."
Open-AppWindow "http://127.0.0.1:47290/"
