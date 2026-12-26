; OpenDesk Suite v3.4.0 — WPS-Style Lightweight Online Installer
; - Branded welcome & header banners + 7-size flagship OpenDesk icon
; - WPS-Style Install Scope choice: All Users (Program Files, Admin) OR Just For Me (LocalAppData, Standard User)
; - Custom Install Directory picker + Default File Associations (Word/Excel/Presentation/PDF)
; - First launch automatically starts WPS-style animated download of all 4 offline engines
; - Uninstaller includes WPS-style Feedback Survey, Keep-Backups toggle & Two-Step Confirmation

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "nsDialogs.nsh"

Name "OpenDesk Suite 4.6.2"
OutFile "../../dist/OpenDesk-Setup.exe"
Unicode True
InstallDir "$LOCALAPPDATA\OpenDesk"
RequestExecutionLevel highest
SetCompressor /SOLID lzma

!define PRODUCT_NAME "OpenDesk"
!define PRODUCT_PUBLISHER "OpenDesk Contributors"
!define PRODUCT_VERSION "4.6.2"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenDesk"
!define LEGACY_UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ArtOffice"

VIProductVersion "4.6.2.0"
VIAddVersionKey "ProductName" "OpenDesk Suite"
VIAddVersionKey "CompanyName" "OpenDesk Contributors"
VIAddVersionKey "LegalCopyright" "Apache-2.0 — OpenDesk Contributors (Proudly Made in India)"
VIAddVersionKey "FileDescription" "OpenDesk Suite v4.6.2 Lightweight Online Installer"
VIAddVersionKey "FileVersion" "4.6.2.0"
VIAddVersionKey "ProductVersion" "4.6.2"

!define MUI_ICON "artoffice.ico"
!define MUI_UNICON "artoffice.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "wizard-welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "wizard-welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "wizard-header.bmp"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Welcome to OpenDesk Suite v4.6.2"
!define MUI_WELCOMEPAGE_TEXT "Install or upgrade OpenDesk — Free & Open-Source Alternative to WPS Office (Proudly Made in India):$\r$\n$\r$\n• Unified Word, Excel, Presentation & PDF (+ Local OCR) in one fast native desktop app$\r$\n• Choose All Users (Program Files) or Current User Only, plus custom install folder$\r$\n• 100% Free, Local-First, Zero Ads, Zero Subscriptions, Zero Mandatory Paid AI$\r$\n• Smart In-Place Upgrade preserves all your documents, backups & settings"

; Installer Pages (WPS-Style Flow)
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "../../docs/THIRD_PARTY_LICENSES.md"
Page custom ScopePageCreate ScopePageLeave
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\ArtOffice.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch OpenDesk & Download Offline Engines Automatically"
!insertmacro MUI_PAGE_FINISH

; Uninstaller Pages (WPS-Style Feedback + Two-Step Confirmation)
UninstPage custom un.FeedbackPageCreate un.FeedbackPageLeave
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

; Installer Scope State
Var IsAdmin
Var InstallAllUsers
Var ScopeDialog
Var RadioAllUsers
Var RadioCurrentUser

; Uninstaller dialog state variables
Var UnDialog
Var UnChk1
Var UnChk2
Var UnChk3
Var UnChk4
Var UnChk5
Var UnTxtNote
Var UnChkKeepData
Var UnKeepDataState

Function .onInit
  StrCpy $IsAdmin "0"
  StrCpy $InstallAllUsers "0"
  UserInfo::GetAccountType
  Pop $0
  ${If} $0 == "Admin"
    StrCpy $IsAdmin "1"
    StrCpy $InstallAllUsers "1"
    SetShellVarContext all
    StrCpy $INSTDIR "$PROGRAMFILES64\OpenDesk"
  ${Else}
    SetShellVarContext current
    StrCpy $INSTDIR "$LOCALAPPDATA\OpenDesk"
  ${EndIf}

  ; Detect existing installation (All Users or Current User or legacy ArtOffice)
  ReadRegStr $0 HKLM "${UNINST_KEY}" "InstallLocation"
  ${If} $0 != ""
    ${If} $IsAdmin == "1"
      StrCpy $InstallAllUsers "1"
      SetShellVarContext all
      StrCpy $INSTDIR $0
      ReadRegStr $1 HKLM "${UNINST_KEY}" "DisplayVersion"
      MessageBox MB_ICONINFORMATION|MB_OKCANCEL "OpenDesk v$1 is already installed for All Users in:$\r$\n$INSTDIR$\r$\n$\r$\nClick OK to upgrade in place to v${PRODUCT_VERSION} (your documents, backups, and settings will be preserved)." /SD IDOK IDOK +2
      Abort
      Return
    ${EndIf}
  ${EndIf}

  ReadRegStr $0 HKCU "${UNINST_KEY}" "InstallLocation"
  ${If} $0 == ""
    ReadRegStr $0 HKCU "${LEGACY_UNINST_KEY}" "InstallLocation"
    ReadRegStr $1 HKCU "${LEGACY_UNINST_KEY}" "DisplayVersion"
  ${Else}
    ReadRegStr $1 HKCU "${UNINST_KEY}" "DisplayVersion"
  ${EndIf}
  ${If} $0 != ""
    StrCpy $InstallAllUsers "0"
    SetShellVarContext current
    StrCpy $INSTDIR $0
    MessageBox MB_ICONINFORMATION|MB_OKCANCEL "OpenDesk v$1 is already installed in:$\r$\n$INSTDIR$\r$\n$\r$\nClick OK to upgrade in place to v${PRODUCT_VERSION} (your documents, backups, and settings will be preserved)." /SD IDOK IDOK +2
    Abort
  ${EndIf}
FunctionEnd

Function ScopePageCreate
  !insertmacro MUI_HEADER_TEXT "Choose Installation Scope" "Select whether OpenDesk should be installed for everyone on this PC or only for your Windows account."
  nsDialogs::Create 1018
  Pop $ScopeDialog
  ${If} $ScopeDialog == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 24u "Choose who can use OpenDesk on this computer. You can customize the exact installation folder on the next step."
  Pop $0

  ${NSD_CreateRadioButton} 8u 30u 94% 14u "Install for all users on this computer (Program Files — Administrator)"
  Pop $RadioAllUsers
  ${NSD_CreateLabel} 22u 46u 88% 20u "Installs to C:\Program Files\OpenDesk with shared Start Menu & Desktop shortcuts. Every user keeps their own private documents & backups."
  Pop $1

  ${NSD_CreateRadioButton} 8u 74u 94% 14u "Install just for me (Current User — no Administrator required)"
  Pop $RadioCurrentUser
  ${NSD_CreateLabel} 22u 90u 88% 20u "Installs locally to your personal user folder (%LOCALAPPDATA%\OpenDesk). Ideal for standard non-administrator accounts."
  Pop $2

  ${If} $IsAdmin == "1"
    ${If} $InstallAllUsers == "1"
      ${NSD_Check} $RadioAllUsers
    ${Else}
      ${NSD_Check} $RadioCurrentUser
    ${EndIf}
  ${Else}
    EnableWindow $RadioAllUsers 0
    ${NSD_Check} $RadioCurrentUser
    ${NSD_CreateLabel} 8u 118u 94% 16u "Note: Run Setup as Administrator if you want to install OpenDesk for all Windows users."
    Pop $3
  ${EndIf}

  nsDialogs::Show
FunctionEnd

Function ScopePageLeave
  ${NSD_GetState} $RadioAllUsers $0
  ${If} $0 == ${BST_CHECKED}
  ${AndIf} $IsAdmin == "1"
    StrCpy $InstallAllUsers "1"
    SetShellVarContext all
    ${If} $INSTDIR == "$LOCALAPPDATA\OpenDesk"
    ${OrIf} $INSTDIR == "$LOCALAPPDATA\ArtOffice"
      StrCpy $INSTDIR "$PROGRAMFILES64\OpenDesk"
    ${EndIf}
  ${Else}
    StrCpy $InstallAllUsers "0"
    SetShellVarContext current
    ${If} $INSTDIR == "$PROGRAMFILES64\OpenDesk"
      StrCpy $INSTDIR "$LOCALAPPDATA\OpenDesk"
    ${EndIf}
  ${EndIf}
FunctionEnd

Section "OpenDesk Native Desktop Suite (Required)" SecCore
  SectionIn RO
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM ArtOffice.exe'
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM OpenDesk.exe'
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "OpenDesk Word.exe"'
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "OpenDesk Excel.exe"'
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "OpenDesk Presentation.exe"'
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "OpenDesk PDF.exe"'
  nsExec::Exec '"$SYSDIR\cmd.exe" /C for /f "tokens=5" %a in ($\'netstat -aon ^| findstr :47290$\') do taskkill /F /PID %a'
  Sleep 700

  ; Clean legacy v1.x Node scripts while strictly preserving modules/, backups/, recent.tsv & settings.ini!
  Delete "$INSTDIR\ArtOffice.vbs"
  Delete "$INSTDIR\ArtOffice.cmd"
  Delete "$INSTDIR\Start-ArtOffice.ps1"
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\runtime"

  SetOutPath "$INSTDIR"
  File "../../dist/ArtOffice.exe"
  File "../../dist/OpenDesk.exe"
  File "../../dist/OpenDesk Word.exe"
  File "../../dist/OpenDesk Excel.exe"
  File "../../dist/OpenDesk Presentation.exe"
  File "../../dist/OpenDesk PDF.exe"
  File "../../native-win/webview2/WebView2Loader.dll"
  File "artoffice.ico"
  File "../../docs/THIRD_PARTY_LICENSES.md"
  SetOutPath "$INSTDIR\ui"
  File "../../native-win/ui/index.html"
  File "../../native-win/ui/favicon.ico"
  File "../../native-win/ui/opendesk-logo.png"
  File "../../native-win/ui/opendesk-logo.svg"
  SetOutPath "$INSTDIR"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr SHCTX "${UNINST_KEY}" "DisplayName" "${PRODUCT_NAME} ${PRODUCT_VERSION}"
  WriteRegStr SHCTX "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\ArtOffice.exe,0"
  WriteRegStr SHCTX "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr SHCTX "${UNINST_KEY}" "InstallScope" "$InstallAllUsers"
  WriteRegStr SHCTX "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr SHCTX "${UNINST_KEY}" "Publisher" "${PRODUCT_PUBLISHER}"
  WriteRegStr SHCTX "${UNINST_KEY}" "DisplayVersion" "${PRODUCT_VERSION}"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\ArtOffice.exe" "" "$INSTDIR\ArtOffice.exe"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\ArtOffice.exe" "Path" "$INSTDIR"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk.exe" "" "$INSTDIR\OpenDesk.exe"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk.exe" "Path" "$INSTDIR"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk Word.exe" "" "$INSTDIR\OpenDesk Word.exe"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk Word.exe" "Path" "$INSTDIR"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk Excel.exe" "" "$INSTDIR\OpenDesk Excel.exe"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk Excel.exe" "Path" "$INSTDIR"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk Presentation.exe" "" "$INSTDIR\OpenDesk Presentation.exe"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk Presentation.exe" "Path" "$INSTDIR"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk PDF.exe" "" "$INSTDIR\OpenDesk PDF.exe"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk PDF.exe" "Path" "$INSTDIR"
  ; Register lightweight background Downloads Assistant (shows lower-right popup when PDF/Office files finish downloading)
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "OpenDeskDownloadAssistant" '"$INSTDIR\ArtOffice.exe" --watch'
  Exec '"$INSTDIR\ArtOffice.exe" --watch'

  ; Enterprise All-Users Shared Offline Engine Store (C:\ProgramData\OpenDesk\modules)
  ; When Admin installs for All Users, every Windows user account shares one offline copy of Word/Excel/Presentation/PDF!
  ${If} $InstallAllUsers == "1"
    CreateDirectory "$APPDATA\OpenDesk\modules"
    nsExec::Exec '"$SYSDIR\icacls.exe" "$APPDATA\OpenDesk\modules" /grant *S-1-5-32-545:(OI)(CI)RX /grant *S-1-5-32-544:(OI)(CI)F /T /C /Q'
  ${EndIf}
SectionEnd

Section "Desktop Shortcut" SecDesktop
  Delete "$DESKTOP\ArtOffice.lnk"
  CreateShortcut "$DESKTOP\OpenDesk.lnk" "$INSTDIR\ArtOffice.exe" "" "$INSTDIR\ArtOffice.exe" 0
SectionEnd

Section "Start Menu Shortcuts (Suite + Word, Excel, Presentation & PDF)" SecStartMenu
  RMDir /r "$SMPROGRAMS\ArtOffice"
  CreateDirectory "$SMPROGRAMS\OpenDesk"
  CreateShortcut "$SMPROGRAMS\OpenDesk\OpenDesk.lnk" "$INSTDIR\OpenDesk.exe" "" "$INSTDIR\OpenDesk.exe" 0
  CreateShortcut "$SMPROGRAMS\OpenDesk\OpenDesk Word.lnk" "$INSTDIR\OpenDesk Word.exe" "" "$INSTDIR\OpenDesk Word.exe" 0
  CreateShortcut "$SMPROGRAMS\OpenDesk\OpenDesk Excel.lnk" "$INSTDIR\OpenDesk Excel.exe" "" "$INSTDIR\OpenDesk Excel.exe" 0
  CreateShortcut "$SMPROGRAMS\OpenDesk\OpenDesk Presentation.lnk" "$INSTDIR\OpenDesk Presentation.exe" "" "$INSTDIR\OpenDesk Presentation.exe" 0
  CreateShortcut "$SMPROGRAMS\OpenDesk\OpenDesk PDF.lnk" "$INSTDIR\OpenDesk PDF.exe" "" "$INSTDIR\OpenDesk PDF.exe" 0
  CreateShortcut "$SMPROGRAMS\OpenDesk\Uninstall OpenDesk.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\artoffice.ico" 0

  ; Add Windows "Send to" menu shortcuts (always per-user $APPDATA\Microsoft\Windows\SendTo)
  SetShellVarContext current
  CreateShortcut "$SENDTO\OpenDesk Word.lnk" "$INSTDIR\OpenDesk Word.exe" "" "$INSTDIR\OpenDesk Word.exe" 0
  CreateShortcut "$SENDTO\OpenDesk Excel.lnk" "$INSTDIR\OpenDesk Excel.exe" "" "$INSTDIR\OpenDesk Excel.exe" 0
  CreateShortcut "$SENDTO\OpenDesk Presentation.lnk" "$INSTDIR\OpenDesk Presentation.exe" "" "$INSTDIR\OpenDesk Presentation.exe" 0
  CreateShortcut "$SENDTO\OpenDesk PDF.lnk" "$INSTDIR\OpenDesk PDF.exe" "" "$INSTDIR\OpenDesk PDF.exe" 0
  ${If} $InstallAllUsers == "1"
    SetShellVarContext all
  ${EndIf}
SectionEnd

Section "Set OpenDesk Default for Word, Excel, Presentation & PDF" SecFileAssoc
  DeleteRegKey HKCU "Software\Classes\ArtOffice.Document"
  DeleteRegKey SHCTX "Software\Classes\ArtOffice.Document"
  DeleteRegKey SHCTX "Software\Classes\Applications\ArtOffice.exe"

  WriteRegStr SHCTX "Software\OpenDesk\Capabilities" "ApplicationName" "OpenDesk"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities" "ApplicationDescription" "OpenDesk — Free Open-Source Alternative to WPS Office"
  WriteRegStr SHCTX "Software\RegisteredApplications" "OpenDesk" "Software\OpenDesk\Capabilities"

  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe" "FriendlyAppName" "OpenDesk Suite"
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\DefaultIcon" "" "$INSTDIR\OpenDesk.exe,0"
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\shell\open\command" "" '"$INSTDIR\OpenDesk.exe" "%1"'

  WriteRegStr SHCTX "Software\Classes\OpenDesk.Word" "" "OpenDesk Word Document"
  WriteRegStr SHCTX "Software\Classes\OpenDesk.Word\DefaultIcon" "" "$INSTDIR\OpenDesk Word.exe,0"
  WriteRegStr SHCTX "Software\Classes\OpenDesk.Word\shell\open\command" "" '"$INSTDIR\OpenDesk Word.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Word.exe" "FriendlyAppName" "OpenDesk Word"
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Word.exe\DefaultIcon" "" "$INSTDIR\OpenDesk Word.exe,0"
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Word.exe\shell\open\command" "" '"$INSTDIR\OpenDesk Word.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\.docx" "" "OpenDesk.Word"
  WriteRegStr SHCTX "Software\Classes\.doc" "" "OpenDesk.Word"
  WriteRegStr SHCTX "Software\Classes\.odt" "" "OpenDesk.Word"
  WriteRegStr SHCTX "Software\Classes\.rtf" "" "OpenDesk.Word"
  WriteRegStr SHCTX "Software\Classes\.docx\OpenWithProgids" "OpenDesk.Word" ""
  WriteRegStr SHCTX "Software\Classes\.doc\OpenWithProgids" "OpenDesk.Word" ""
  WriteRegStr SHCTX "Software\Classes\.odt\OpenWithProgids" "OpenDesk.Word" ""
  WriteRegStr SHCTX "Software\Classes\.rtf\OpenWithProgids" "OpenDesk.Word" ""
  WriteRegStr SHCTX "Software\Classes\.txt\OpenWithProgids" "OpenDesk.Word" ""
  WriteRegStr SHCTX "Software\Classes\.md\OpenWithProgids" "OpenDesk.Word" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Word.exe\SupportedTypes" ".docx" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Word.exe\SupportedTypes" ".doc" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Word.exe\SupportedTypes" ".odt" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Word.exe\SupportedTypes" ".rtf" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Word.exe\SupportedTypes" ".txt" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Word.exe\SupportedTypes" ".md" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".docx" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".doc" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".odt" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".rtf" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".txt" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".md" ""
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".docx" "OpenDesk.Word"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".doc" "OpenDesk.Word"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".odt" "OpenDesk.Word"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".rtf" "OpenDesk.Word"

  WriteRegStr SHCTX "Software\Classes\OpenDesk.Excel" "" "OpenDesk Excel Spreadsheet"
  WriteRegStr SHCTX "Software\Classes\OpenDesk.Excel\DefaultIcon" "" "$INSTDIR\OpenDesk Excel.exe,0"
  WriteRegStr SHCTX "Software\Classes\OpenDesk.Excel\shell\open\command" "" '"$INSTDIR\OpenDesk Excel.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Excel.exe" "FriendlyAppName" "OpenDesk Excel"
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Excel.exe\DefaultIcon" "" "$INSTDIR\OpenDesk Excel.exe,0"
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Excel.exe\shell\open\command" "" '"$INSTDIR\OpenDesk Excel.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\.xlsx" "" "OpenDesk.Excel"
  WriteRegStr SHCTX "Software\Classes\.xls" "" "OpenDesk.Excel"
  WriteRegStr SHCTX "Software\Classes\.csv" "" "OpenDesk.Excel"
  WriteRegStr SHCTX "Software\Classes\.tsv" "" "OpenDesk.Excel"
  WriteRegStr SHCTX "Software\Classes\.ods" "" "OpenDesk.Excel"
  WriteRegStr SHCTX "Software\Classes\.gridcraft" "" "OpenDesk.Excel"
  WriteRegStr SHCTX "Software\Classes\.xlsx\OpenWithProgids" "OpenDesk.Excel" ""
  WriteRegStr SHCTX "Software\Classes\.xls\OpenWithProgids" "OpenDesk.Excel" ""
  WriteRegStr SHCTX "Software\Classes\.csv\OpenWithProgids" "OpenDesk.Excel" ""
  WriteRegStr SHCTX "Software\Classes\.ods\OpenWithProgids" "OpenDesk.Excel" ""
  WriteRegStr SHCTX "Software\Classes\.tsv\OpenWithProgids" "OpenDesk.Excel" ""
  WriteRegStr SHCTX "Software\Classes\.gridcraft\OpenWithProgids" "OpenDesk.Excel" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Excel.exe\SupportedTypes" ".xlsx" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Excel.exe\SupportedTypes" ".xls" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Excel.exe\SupportedTypes" ".csv" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Excel.exe\SupportedTypes" ".ods" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Excel.exe\SupportedTypes" ".tsv" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Excel.exe\SupportedTypes" ".gridcraft" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".xlsx" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".xls" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".csv" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".ods" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".tsv" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".gridcraft" ""
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".xlsx" "OpenDesk.Excel"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".xls" "OpenDesk.Excel"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".csv" "OpenDesk.Excel"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".ods" "OpenDesk.Excel"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".tsv" "OpenDesk.Excel"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".gridcraft" "OpenDesk.Excel"

  WriteRegStr SHCTX "Software\Classes\OpenDesk.Presentation" "" "OpenDesk Presentation"
  WriteRegStr SHCTX "Software\Classes\OpenDesk.Presentation\DefaultIcon" "" "$INSTDIR\OpenDesk Presentation.exe,0"
  WriteRegStr SHCTX "Software\Classes\OpenDesk.Presentation\shell\open\command" "" '"$INSTDIR\OpenDesk Presentation.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Presentation.exe" "FriendlyAppName" "OpenDesk Presentation"
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Presentation.exe\DefaultIcon" "" "$INSTDIR\OpenDesk Presentation.exe,0"
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Presentation.exe\shell\open\command" "" '"$INSTDIR\OpenDesk Presentation.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\.pptx" "" "OpenDesk.Presentation"
  WriteRegStr SHCTX "Software\Classes\.ppt" "" "OpenDesk.Presentation"
  WriteRegStr SHCTX "Software\Classes\.odp" "" "OpenDesk.Presentation"
  WriteRegStr SHCTX "Software\Classes\.potx" "" "OpenDesk.Presentation"
  WriteRegStr SHCTX "Software\Classes\.ppsx" "" "OpenDesk.Presentation"
  WriteRegStr SHCTX "Software\Classes\.deckcraft" "" "OpenDesk.Presentation"
  WriteRegStr SHCTX "Software\Classes\.pptx\OpenWithProgids" "OpenDesk.Presentation" ""
  WriteRegStr SHCTX "Software\Classes\.ppt\OpenWithProgids" "OpenDesk.Presentation" ""
  WriteRegStr SHCTX "Software\Classes\.odp\OpenWithProgids" "OpenDesk.Presentation" ""
  WriteRegStr SHCTX "Software\Classes\.potx\OpenWithProgids" "OpenDesk.Presentation" ""
  WriteRegStr SHCTX "Software\Classes\.ppsx\OpenWithProgids" "OpenDesk.Presentation" ""
  WriteRegStr SHCTX "Software\Classes\.deckcraft\OpenWithProgids" "OpenDesk.Presentation" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Presentation.exe\SupportedTypes" ".pptx" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Presentation.exe\SupportedTypes" ".ppt" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Presentation.exe\SupportedTypes" ".odp" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Presentation.exe\SupportedTypes" ".potx" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Presentation.exe\SupportedTypes" ".ppsx" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk Presentation.exe\SupportedTypes" ".deckcraft" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".pptx" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".ppt" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".odp" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".potx" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".ppsx" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".deckcraft" ""
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".pptx" "OpenDesk.Presentation"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".ppt" "OpenDesk.Presentation"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".odp" "OpenDesk.Presentation"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".potx" "OpenDesk.Presentation"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".ppsx" "OpenDesk.Presentation"
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".deckcraft" "OpenDesk.Presentation"

  WriteRegStr SHCTX "Software\Classes\OpenDesk.PDF" "" "OpenDesk PDF Document"
  WriteRegStr SHCTX "Software\Classes\OpenDesk.PDF\DefaultIcon" "" "$INSTDIR\OpenDesk PDF.exe,0"
  WriteRegStr SHCTX "Software\Classes\OpenDesk.PDF\shell\open\command" "" '"$INSTDIR\OpenDesk PDF.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk PDF.exe" "FriendlyAppName" "OpenDesk PDF"
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk PDF.exe\DefaultIcon" "" "$INSTDIR\OpenDesk PDF.exe,0"
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk PDF.exe\shell\open\command" "" '"$INSTDIR\OpenDesk PDF.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\.pdf" "" "OpenDesk.PDF"
  WriteRegStr SHCTX "Software\Classes\.pdf\OpenWithProgids" "OpenDesk.PDF" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk PDF.exe\SupportedTypes" ".pdf" ""
  WriteRegStr SHCTX "Software\Classes\Applications\OpenDesk.exe\SupportedTypes" ".pdf" ""
  WriteRegStr SHCTX "Software\OpenDesk\Capabilities\FileAssociations" ".pdf" "OpenDesk.PDF"

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
  ExecWait '"$SYSDIR\ie4uinit.exe" -show'
SectionEnd

; === WPS-Style Custom Uninstaller Feedback & Retention Page ===
Function un.onInit
  ReadRegStr $0 HKLM "${UNINST_KEY}" "InstallLocation"
  ${If} $0 != ""
    SetShellVarContext all
  ${Else}
    SetShellVarContext current
  ${EndIf}
FunctionEnd

Function un.FeedbackPageCreate
  !insertmacro MUI_HEADER_TEXT "Before You Uninstall OpenDesk" "Tell us why you are uninstalling (optional) — your personal documents are never deleted."
  nsDialogs::Create 1018
  Pop $UnDialog
  ${If} $UnDialog == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 22u "Uninstalling removes offline Word, Excel, Presentation, and PDF apps. Your personal documents remain completely safe. Why are you leaving? (Optional)"
  Pop $0

  ${NSD_CreateCheckbox} 4u 24u 95% 12u "Missing a feature I need"
  Pop $UnChk1
  ${NSD_CreateCheckbox} 4u 38u 95% 12u "Performance or startup speed issue"
  Pop $UnChk2
  ${NSD_CreateCheckbox} 4u 52u 95% 12u "File compatibility issue (DOCX / XLSX / PPTX / PDF)"
  Pop $UnChk3
  ${NSD_CreateCheckbox} 4u 66u 95% 12u "Switching to another office suite"
  Pop $UnChk4
  ${NSD_CreateCheckbox} 4u 80u 95% 12u "Just testing / temporary installation"
  Pop $UnChk5

  ${NSD_CreateLabel} 4u 96u 95% 10u "Additional feedback (saved locally only, never uploaded without consent):"
  Pop $0
  ${NSD_CreateText} 4u 108u 95% 14u ""
  Pop $UnTxtNote

  ${NSD_CreateCheckbox} 4u 126u 95% 12u "Keep my local backups, recent history & settings (Recommended)"
  Pop $UnChkKeepData
  ${NSD_Check} $UnChkKeepData

  nsDialogs::Show
FunctionEnd

Function un.FeedbackPageLeave
  ${NSD_GetState} $UnChkKeepData $UnKeepDataState
  ${NSD_GetState} $UnChk1 $1
  ${NSD_GetState} $UnChk2 $2
  ${NSD_GetState} $UnChk3 $3
  ${NSD_GetState} $UnChk4 $4
  ${NSD_GetState} $UnChk5 $5
  ${NSD_GetText}  $UnTxtNote $6

  FileOpen $9 "$LOCALAPPDATA\ArtOffice\uninstall-feedback.log" a
  ${If} $9 != ""
    FileSeek $9 0 END
    FileWrite $9 "Uninstall v${PRODUCT_VERSION} | reasons=$1,$2,$3,$4,$5 | keepData=$UnKeepDataState | note=$6$\r$\n"
    FileClose $9
  ${EndIf}

  MessageBox MB_ICONQUESTION|MB_YESNO|MB_DEFBUTTON2 "Are you sure you want to uninstall OpenDesk Suite?$\r$\n$\r$\nYou will lose offline access to Word, Excel, Presentation, and PDF.$\r$\n(Tip: Click No to keep OpenDesk, or Yes to proceed to final confirmation.)" IDYES +2
  Abort
FunctionEnd

Section "Uninstall"
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM ArtOffice.exe'
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM OpenDesk.exe'
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "OpenDesk Word.exe"'
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "OpenDesk Excel.exe"'
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "OpenDesk Presentation.exe"'
  nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "OpenDesk PDF.exe"'
  Delete "$DESKTOP\ArtOffice.lnk"
  Delete "$DESKTOP\OpenDesk.lnk"
  RMDir /r "$SMPROGRAMS\ArtOffice"
  RMDir /r "$SMPROGRAMS\OpenDesk"
  SetShellVarContext current
  Delete "$SENDTO\OpenDesk Word.lnk"
  Delete "$SENDTO\OpenDesk Excel.lnk"
  Delete "$SENDTO\OpenDesk Presentation.lnk"
  Delete "$SENDTO\OpenDesk PDF.lnk"
  ReadRegStr $0 HKLM "${UNINST_KEY}" "InstallLocation"
  ${If} $0 != ""
    SetShellVarContext all
  ${EndIf}
  DeleteRegKey SHCTX "${UNINST_KEY}"
  DeleteRegKey HKCU "${LEGACY_UNINST_KEY}"
  DeleteRegKey SHCTX "Software\Classes\ArtOffice.Document"
  DeleteRegValue SHCTX "Software\Classes\.docx\OpenWithProgids" "OpenDesk.Word"
  DeleteRegValue SHCTX "Software\Classes\.doc\OpenWithProgids" "OpenDesk.Word"
  DeleteRegValue SHCTX "Software\Classes\.odt\OpenWithProgids" "OpenDesk.Word"
  DeleteRegValue SHCTX "Software\Classes\.rtf\OpenWithProgids" "OpenDesk.Word"
  DeleteRegValue SHCTX "Software\Classes\.txt\OpenWithProgids" "OpenDesk.Word"
  DeleteRegValue SHCTX "Software\Classes\.md\OpenWithProgids" "OpenDesk.Word"
  DeleteRegValue SHCTX "Software\Classes\.xlsx\OpenWithProgids" "OpenDesk.Excel"
  DeleteRegValue SHCTX "Software\Classes\.xls\OpenWithProgids" "OpenDesk.Excel"
  DeleteRegValue SHCTX "Software\Classes\.csv\OpenWithProgids" "OpenDesk.Excel"
  DeleteRegValue SHCTX "Software\Classes\.ods\OpenWithProgids" "OpenDesk.Excel"
  DeleteRegValue SHCTX "Software\Classes\.tsv\OpenWithProgids" "OpenDesk.Excel"
  DeleteRegValue SHCTX "Software\Classes\.gridcraft\OpenWithProgids" "OpenDesk.Excel"
  DeleteRegValue SHCTX "Software\Classes\.pptx\OpenWithProgids" "OpenDesk.Presentation"
  DeleteRegValue SHCTX "Software\Classes\.ppt\OpenWithProgids" "OpenDesk.Presentation"
  DeleteRegValue SHCTX "Software\Classes\.odp\OpenWithProgids" "OpenDesk.Presentation"
  DeleteRegValue SHCTX "Software\Classes\.potx\OpenWithProgids" "OpenDesk.Presentation"
  DeleteRegValue SHCTX "Software\Classes\.ppsx\OpenWithProgids" "OpenDesk.Presentation"
  DeleteRegValue SHCTX "Software\Classes\.deckcraft\OpenWithProgids" "OpenDesk.Presentation"
  DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "OpenDesk.PDF"
  DeleteRegKey SHCTX "Software\Classes\OpenDesk.Word"
  DeleteRegKey SHCTX "Software\Classes\OpenDesk.Excel"
  DeleteRegKey SHCTX "Software\Classes\OpenDesk.Presentation"
  DeleteRegKey SHCTX "Software\Classes\OpenDesk.PDF"
  DeleteRegKey SHCTX "Software\Classes\Applications\OpenDesk.exe"
  DeleteRegKey SHCTX "Software\Classes\Applications\OpenDesk Word.exe"
  DeleteRegKey SHCTX "Software\Classes\Applications\OpenDesk Excel.exe"
  DeleteRegKey SHCTX "Software\Classes\Applications\OpenDesk Presentation.exe"
  DeleteRegKey SHCTX "Software\Classes\Applications\OpenDesk PDF.exe"
  DeleteRegKey SHCTX "Software\OpenDesk"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "OpenDesk"
  DeleteRegKey SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\ArtOffice.exe"
  DeleteRegKey SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk.exe"
  DeleteRegKey SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk Word.exe"
  DeleteRegKey SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk Excel.exe"
  DeleteRegKey SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk Presentation.exe"
  DeleteRegKey SHCTX "Software\Microsoft\Windows\CurrentVersion\App Paths\OpenDesk PDF.exe"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "OpenDeskDownloadAssistant"
  DeleteRegValue SHCTX "Software\Microsoft\Windows\CurrentVersion\Run" "OpenDeskDownloadAssistant"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'

  RMDir /r "$INSTDIR\ui"
  RMDir /r "$INSTDIR\modules"
  RMDir /r "$INSTDIR\engines"
  RMDir /r "$INSTDIR\ui-profile"
  RMDir /r "$INSTDIR\.staging"
  Delete "$INSTDIR\ArtOffice.exe"
  Delete "$INSTDIR\ArtOffice.exe.old"
  Delete "$INSTDIR\OpenDesk.exe"
  Delete "$INSTDIR\OpenDesk Word.exe"
  Delete "$INSTDIR\OpenDesk Excel.exe"
  Delete "$INSTDIR\OpenDesk Presentation.exe"
  Delete "$INSTDIR\OpenDesk PDF.exe"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\artoffice.ico"
  Delete "$INSTDIR\THIRD_PARTY_LICENSES.md"
  Delete "$INSTDIR\Uninstall.exe"

  ${If} $UnKeepDataState != ${BST_CHECKED}
    RMDir /r "$APPDATA\OpenDesk\modules"
    RMDir "$APPDATA\OpenDesk"
    RMDir /r "$LOCALAPPDATA\ArtOffice\backups"
    Delete "$LOCALAPPDATA\ArtOffice\settings.ini"
    Delete "$LOCALAPPDATA\ArtOffice\recent.tsv"
    Delete "$LOCALAPPDATA\ArtOffice\backups-index.tsv"
  ${EndIf}
  RMDir "$INSTDIR"
SectionEnd
