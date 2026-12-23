# OpenDesk — Microsoft Store Certification Notes & Capability Justification

Paste the sections below into **Partner Center → Submission → Submission options → Notes for certification** and the **Restricted Capabilities (`runFullTrust`) justification prompt**.

---

## Restricted Capability Declaration (`runFullTrust`)
**Selected Capability:** `runFullTrust` (Full Trust Win32 Desktop Bridge application)

**Business & Technical Justification:**
> OpenDesk is a native 64-bit C++ Win32 desktop office suite (`ArtOffice.exe`) that uses embedded Microsoft Edge WebView2 (`WebView2Loader.dll`), native Win32 Common Item Dialogs (`IFileOpenDialog` / `IFileSaveDialog`), native filesystem atomic replacement (`MoveFileExW` / `FILE_FLAG_SEQUENTIAL_SCAN`), Windows Recycle Bin integration (`SHFileOperationW`), single-instance Win32 window messaging/mutexes, and a loopback `127.0.0.1` HTTP bridge (protected by a per-session `BCryptGenRandom` 256-bit `X-OpenDesk-Token`, `Host` validation, and `Sec-Fetch-Site` CSRF checks) to serve bundled local WebAssembly office engines (`Word`, `Excel`, `Presentation`, and `PDF + Local OCR`) offline with zero external server dependency. AppContainer alone cannot host native Win32 COM Item Dialogs across arbitrary user-selected OneDrive/Documents/Downloads/Desktop paths, atomic filesystem replacement, or the Win32 `ICoreWebView2` desktop shell controller used here.

---

## Reviewer Testing Instructions
1. **Launch OpenDesk**: Launch `OpenDesk` from Start Menu or via any supported file extension (`.docx`, `.xlsx`, `.pptx`, `.pdf`, `.odt`, `.ods`, `.odp`, `.csv`, `.txt`). No account creation, login, license key, or internet connection is required.
2. **Terms Acceptance**: On first launch, review the Apache-2.0 & OpenDesk privacy notice, check **I agree**, and click **Continue to OpenDesk**.
3. **Create & Edit Documents Offline**:
   - On the Home screen, click **Blank Document** (Word), **Blank Spreadsheet** (Excel), **Blank Presentation**, or **Blank PDF**.
   - Type text, insert formatting or formulas (e.g., `=SUM(10, 20)`), and press `Ctrl+S` or click Save to choose a local destination in Documents via the native Windows Save dialog.
4. **Open & Multi-Tab / Split View Verification**:
   - Click **Open Local File** (or drag and drop a `.docx`, `.xlsx`, `.pptx`, or `.pdf` file onto the window).
   - Verify the file opens inside a new tab in the single primary window without spawning duplicate windows.
   - Right-click any open tab and select **Split View** to view two documents side-by-side inside the same window.
5. **Store-Managed Lifecycle Compliance**:
   - Open **Help / Settings → Apps & Updates**. Note that in Microsoft Store MSIX builds (`GetCurrentPackageFullName` detected), OpenDesk automatically disables external self-update binary downloads and external WebView2 installer downloads, deferring all app updates to the Microsoft Store in accordance with Store Policy 10.2.3.

---

## Policy Alignment Notes (Store Policies 10.2, 10.2.3, 10.5)
- **No Self-Update / No Runtime EXE Execution (`10.2.3`)**: `ArtOfficeServer.cpp` checks `IsRunningInMsixContainer()` via `GetCurrentPackageFullName`. Inside MSIX:
  - `/api/self-update/apply` rejects requests (`storeManaged: true`).
  - `/api/self-update/check` reports `"Updates are delivered automatically by Microsoft Store."`
  - `EnsureWebView2RuntimeInstalled()` never downloads or launches `MicrosoftEdgeWebview2Setup.exe`.
  - `wWinMain()` / `RunNativeWebView2Window()` never download `WebView2Loader.dll` or `index.html` at runtime; all required binaries and all 4 offline modules are bundled inside the MSIX package.
- **Native Store File Associations (`10.2.1`)**: Declared cleanly in `AppxManifest.xml` (`opendesk-word`, `opendesk-excel`, `opendesk-presentation`, `opendesk-pdf`); `RegisterModuleAssociations()` is a no-op inside MSIX so raw registry keys outside the package are not altered.
- **Privacy (`10.5`)**: Zero analytics/telemetry, zero ads, zero mandatory login. Local OCR models (`modules/pdf/models/*.onnx`) run strictly offline on-device.
