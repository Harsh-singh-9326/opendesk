$ErrorActionPreference = 'Stop'

$uninstalled = $false
$regPaths = @(
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenDesk',
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenDesk'
)

foreach ($rp in $regPaths) {
  if (Test-Path $rp) {
    $uninst = (Get-ItemProperty $rp).UninstallString -replace '"',''
    if ($uninst -and (Test-Path $uninst)) {
      Uninstall-ChocolateyPackage -PackageName $env:ChocolateyPackageName -FileType 'exe' -SilentArgs '/S' -File $uninst
      $uninstalled = $true
    }
  }
}

if (-not $uninstalled) {
  Write-Warning "OpenDesk uninstaller was not found in standard registry paths."
}
