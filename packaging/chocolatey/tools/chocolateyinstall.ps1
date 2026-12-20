$ErrorActionPreference = 'Stop'

$packageArgs = @{
  packageName    = $env:ChocolateyPackageName
  fileType       = 'exe'
  url64bit       = 'https://github.com/Harsh-singh-9326/opendesk/releases/download/v4.0.1/OpenDesk-Setup.exe'
  checksum64     = '98be71336a5a251300d4f381e27594e338291436a84557be3a797b533997c446'
  checksumType64 = 'sha256'
  silentArgs     = '/S'
  validExitCodes = @(0)
}

Install-ChocolateyPackage @packageArgs
