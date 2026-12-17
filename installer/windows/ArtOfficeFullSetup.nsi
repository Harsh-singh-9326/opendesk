; ArtOffice Standalone Full Windows Setup (.exe) — One-Click Install Experience
; Bundles the complete ArtOffice Suite (WordCraft, GridCraft, DeckCraft, PDFCraft + PDF engines)
; inside one single double-clickable Windows installer executable!

!include "MUI2.nsh"
!include "LogicLib.nsh"

Name "ArtOffice Suite 1.0.0"
OutFile "../../dist/ArtOffice-Setup-1.0.0.exe"
Unicode True
InstallDir "$LOCALAPPDATA\ArtOffice"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define PRODUCT_NAME "ArtOffice"
!define PRODUCT_PUBLISHER "ArtOffice Contributors"
!define PRODUCT_VERSION "1.0.0"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ArtOffice"

!define MUI_ICON "artoffice.ico"
!define MUI_UNICON "artoffice.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Install ArtOffice Suite 1.0.0"
!define MUI_WELCOMEPAGE_TEXT "Welcome! Click Next and Install to set up ArtOffice on Windows.$\r$\n$\r$\nIncludes:$\r$\n• WordCraft — Document Editor (DOCX, PDF, TXT)$\r$\n• GridCraft — Spreadsheets, Formulas & PivotTables (XLSX, CSV)$\r$\n• DeckCraft — Presentations & SVG Export (PPTX, SVG, PDF)$\r$\n• PDFCraft — PDF Viewer, Merge, Split, Sign & Forms$\r$\n$\r$\nFree, offline-first, zero ads, no account required."

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "../../docs/THIRD_PARTY_LICENSES.md"
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\ArtOffice.cmd"
!define MUI_FINISHPAGE_RUN_TEXT "Launch ArtOffice now"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "ArtOffice Complete Suite (Required)" SecCore
  SectionIn RO
  SetOutPath "$INSTDIR"
  File "ArtOfficeBootstrapper.ps1"
  File "artoffice.ico"

  SetOutPath "$INSTDIR\app"
  File /r "../../dist/.win-stage/*"

  DetailPrint "Configuring ArtOffice desktop launcher and runtime..."
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\ArtOfficeBootstrapper.ps1" -InstallDir "$INSTDIR" -EnsureRuntimeOnly'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "Runtime setup returned error code $0. Please ensure Node.js 20+ or internet access is available for first-time runtime setup."
    Abort "Runtime configuration failed."
  ${EndIf}

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${PRODUCT_NAME} ${PRODUCT_VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\artoffice.ico"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${PRODUCT_PUBLISHER}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${PRODUCT_VERSION}"
SectionEnd

Section "Desktop Shortcut" SecDesktop
  CreateShortcut "$DESKTOP\ArtOffice.lnk" "wscript.exe" '"$INSTDIR\ArtOffice.vbs"' "$INSTDIR\artoffice.ico" 0
SectionEnd

Section "Start Menu Shortcut" SecStartMenu
  CreateDirectory "$SMPROGRAMS\ArtOffice"
  CreateShortcut "$SMPROGRAMS\ArtOffice\ArtOffice.lnk" "wscript.exe" '"$INSTDIR\ArtOffice.vbs"' "$INSTDIR\artoffice.ico" 0
  CreateShortcut "$SMPROGRAMS\ArtOffice\Uninstall ArtOffice.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\artoffice.ico" 0
SectionEnd

Section "Register File Associations (.docx, .xlsx, .csv, .pptx, .pdf)" SecFileAssoc
  WriteRegStr HKCU "Software\Classes\ArtOffice.Document" "" "ArtOffice Document"
  WriteRegStr HKCU "Software\Classes\ArtOffice.Document\DefaultIcon" "" "$INSTDIR\artoffice.ico,0"
  WriteRegStr HKCU "Software\Classes\ArtOffice.Document\shell\open\command" "" 'wscript.exe "$INSTDIR\ArtOffice.vbs" "%1"'
  WriteRegStr HKCU "Software\Classes\.docx\OpenWithProgids" "ArtOffice.Document" ""
  WriteRegStr HKCU "Software\Classes\.xlsx\OpenWithProgids" "ArtOffice.Document" ""
  WriteRegStr HKCU "Software\Classes\.csv\OpenWithProgids" "ArtOffice.Document" ""
  WriteRegStr HKCU "Software\Classes\.pptx\OpenWithProgids" "ArtOffice.Document" ""
  WriteRegStr HKCU "Software\Classes\.pdf\OpenWithProgids" "ArtOffice.Document" ""
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\ArtOffice.lnk"
  RMDir /r "$SMPROGRAMS\ArtOffice"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\Classes\ArtOffice.Document"
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\runtime"
  Delete "$INSTDIR\ArtOffice.vbs"
  Delete "$INSTDIR\ArtOffice.cmd"
  Delete "$INSTDIR\ArtOfficeBootstrapper.ps1"
  Delete "$INSTDIR\artoffice.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
