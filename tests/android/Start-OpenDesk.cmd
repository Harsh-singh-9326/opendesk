@echo off
setlocal EnableExtensions DisableDelayedExpansion
title OpenDesk Android Preview
set "NAME=OpenDesk_API35"
set "SERIAL=emulator-5580"
set "APK=%~dp0OpenDesk-Preview-4.4.7-Android-x86_64.apk"
if not exist "%APK%" set "APK=%~dp0..\..\dist\OpenDesk-Preview-4.4.7-Android-x86_64.apk"
if not exist "%APK%" (
  echo Extract the entire ZIP before running this launcher. The x86_64 APK is missing.
  goto failed
)
if not defined ANDROID_HOME set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if not defined JAVA_HOME if exist "%ProgramFiles%\Android\Android Studio\jbr\bin\java.exe" set "JAVA_HOME=%ProgramFiles%\Android\Android Studio\jbr"
set "CLI=%ANDROID_HOME%\cmdline-tools\latest\bin"
set "ADB=%ANDROID_HOME%\platform-tools\adb.exe"
set "EMU=%ANDROID_HOME%\emulator\emulator.exe"
set "IMAGE=system-images;android-35;default;x86_64"
if not exist "%CLI%\sdkmanager.bat" (
  echo In Android Studio open SDK Manager, SDK Tools and install Android SDK Command-line Tools ^(latest^).
  echo For a custom SDK location, set ANDROID_HOME first.
  goto failed
)
if not exist "%ADB%" goto setup
if not exist "%EMU%" goto setup
if exist "%ANDROID_HOME%\system-images\android-35\default\x86_64\system.img" goto ready
:setup
echo Downloading missing Android SDK components. Review any Google SDK license prompts.
call "%CLI%\sdkmanager.bat" "platform-tools" "emulator" "%IMAGE%"
if errorlevel 1 goto failed
:ready
"%ADB%" start-server || goto failed
"%ADB%" -s %SERIAL% emu avd name 2>nul | findstr /X /L "%NAME%" >nul
if not errorlevel 1 goto wait
"%ADB%" devices | findstr /B /L "%SERIAL%" >nul
if not errorlevel 1 (
  echo Another emulator is using port 5580. Close it and retry.
  goto failed
)
"%EMU%" -accel-check
if errorlevel 1 (
  echo Enable CPU virtualization and Windows Hypervisor Platform, restart and try again.
  goto failed
)
"%EMU%" -list-avds | findstr /X /L "%NAME%" >nul
if not errorlevel 1 goto boot
echo no| call "%CLI%\avdmanager.bat" create avd -n "%NAME%" -k "%IMAGE%" -d pixel_4
if errorlevel 1 goto failed
:boot
start "OpenDesk phone" "%EMU%" -avd %NAME% -port 5580 -cores 2 -memory 1536 -gpu auto -no-snapshot -no-boot-anim -no-audio
:wait
echo Waiting for Android 15 to finish starting...
for /L %%I in (1,1,150) do (
  "%ADB%" -s %SERIAL% shell getprop sys.boot_completed 2>nul | findstr /X "1" >nul && goto install
  timeout /t 2 /nobreak >nul
)
echo Android did not finish booting in five minutes.
goto failed
:install
"%ADB%" -s %SERIAL% emu avd name | findstr /X /L "%NAME%" >nul || goto failed
"%ADB%" -s %SERIAL% install -r "%APK%" || goto failed
if exist "%~dp0samples" "%ADB%" -s %SERIAL% push "%~dp0samples" /sdcard/Download/ || goto failed
"%ADB%" -s %SERIAL% shell am start -W -n org.opendesk.suite.preview/org.opendesk.suite.MainActivity || goto failed
echo OpenDesk Preview started. Sample documents are in Downloads under samples.
pause
exit /b 0
:failed
echo OpenDesk Preview setup did not finish. See the message above.
pause
exit /b 1
