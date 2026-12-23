# OpenDesk Privacy Policy (Microsoft Store Edition)

**Effective Date:** December 2026  
**Product Name:** OpenDesk (`OpenDesk.OpenDesk`, Store ID `9NX1N1WR6H2G`)  
**Source Repository:** `https://github.com/Harsh-singh-9326/opendesk`

## 1. Local-First Privacy Summary
OpenDesk is an open-source, local-first desktop office productivity application designed to process documents locally on your Windows device.

- **No Telemetry or Behavioral Tracking:** OpenDesk does not collect usage analytics, crash telemetry, device advertising IDs, or diagnostic beacons.
- **No Advertisements:** OpenDesk contains zero advertising SDKs or third-party ad networks.
- **No Mandatory Account or Sign-In:** You can create, open, edit, print, export, and save Word, Excel, Presentation, and PDF files completely offline without creating an account.
- **On-Device OCR & File Processing:** All document parsing, rendering, spreadsheet calculation, PDF manipulation, and optical character recognition (OCR) run locally on your machine using embedded WebAssembly engines and local ONNX models. Files are never uploaded to external servers for processing.

## 2. Data Stored Locally on Your Device
OpenDesk stores application state strictly on your local computer inside `%LOCALAPPDATA%\ArtOffice` (managed within your Windows user profile):
- **Preferences (`settings.ini`):** Theme, language selection, UI zoom, GPU rendering mode, Strict Offline Mode toggle, and recent/first-run setup state.
- **Recent Document List (`recent.tsv`):** File paths, sizes, timestamps, and pinned status for documents you opened locally.
- **Session Recovery Metadata:** Locally stored `localStorage` metadata tracking open tab file paths for session recovery.
- **Optional Local Diagnostic Logs (`opendesk.log`):** Local startup and file-read error logs stored strictly on disk for troubleshooting; never transmitted automatically.
- **Local Extension Storage:** Optional user-installed JavaScript extensions under `%LOCALAPPDATA%\ArtOffice\plugins` store scoped settings in local browser storage.

## 3. Optional User-Initiated Network Features
All offline editing works without internet access. When installed from the Microsoft Store:
- **Application Updates:** Updates are delivered automatically through the Microsoft Store. OpenDesk does not download or install self-update executables in Store builds.
- **Strict Offline Mode:** Enabling **Strict Offline Mode** in OpenDesk Settings blocks optional outbound network requests (such as optional external engine verification, optional cloud vault testing, or self-hosted enterprise health checks).
- **External Links:** Clicking external documentation links (such as GitHub issue/documentation URLs) opens them in your default Windows web browser.
- **Optional Self-Hosted Enterprise Server:** Only connects if an administrator or user explicitly configures a server URL and tests/uses it.

## 4. Microsoft Store Digital Signing & Runtime
Microsoft Store builds of OpenDesk are packaged as MSIX and digitally signed by the Microsoft Store upon certification. OpenDesk hosts its user interface inside the Windows-provided Microsoft Edge WebView2 Runtime.

## 5. Your Control & Data Deletion
You can clear recent history from the Home screen, remove optional local data in `%LOCALAPPDATA%\ArtOffice`, or uninstall OpenDesk at any time from Windows **Settings → Apps → Installed apps** (your personal documents saved in Documents, Desktop, or Downloads are never deleted during uninstallation).

## 6. Contact
For privacy questions or security reports:  
`https://github.com/Harsh-singh-9326/opendesk/issues` and `https://github.com/Harsh-singh-9326/opendesk/security/advisories`
