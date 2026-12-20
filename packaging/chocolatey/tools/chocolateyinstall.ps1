$ErrorActionPreference = 'Stop'

$packageArgs = @{
  packageName    = $env:ChocolateyPackageName
  fileType       = 'exe'
  url64bit       = 'https://github.com/Harsh-singh-9326/opendesk/releases/download/v4.0.1/OpenDesk-Setup.exe'
  checksum64     = '8ee344bb89bf7286f86c11972ac6d6afdbbbf1cffb971529e909679080f997e6'
  checksumType64 = 'sha256'
  silentArgs     = '/S'
  validExitCodes = @(0)
}

Install-ChocolateyPackage @packageArgs
