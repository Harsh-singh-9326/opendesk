# Microsoft Partner Center Manual Submission Checklist — OpenDesk (`9NX1N1WR6H2G`)

Because Microsoft Partner Center requires your authenticated Microsoft developer account (and MFA) plus a Windows-built `.msix`, follow these exact steps:

## Step A — Build & Validate the Store Package on Windows 10/11
1. Install the free **Windows 10/11 SDK** (includes `makeappx.exe` and Windows App Certification Kit `appcert.exe`) if not already installed.
2. Open PowerShell in the repository root and verify native Windows binaries exist in `dist\` (`ArtOffice.exe`, `OpenDesk*.exe`), or copy them from GitHub Actions `windows-and-linux-artifacts`. Ensure `bundled-modules\{word,grid,deck,pdf}` exist for a 100% offline Store package.
3. Build the upload-ready unsigned Store `.msix`:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\microsoft-store\build-msix.ps1
   ```
   Output: `microsoft-store\output\OpenDesk_4.4.4.0_x64.msix`
4. Optional local sideload & Windows App Certification Kit (WACK) validation:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\microsoft-store\build-msix.ps1 -SignLocalDev
   powershell -ExecutionPolicy Bypass -File .\microsoft-store\validate-msix.ps1 -RunInstallTest -RunWack
   ```
   *(Never upload `*LocalDevTest.msix` to Partner Center — upload `OpenDesk_4.4.4.0_x64.msix` so Microsoft applies Store-managed signing.)*

---

## Step B — Complete Partner Center Submission (`9NX1N1WR6H2G`)
Sign in to [Microsoft Partner Center](https://partner.microsoft.com/dashboard) → **Apps and games** → **OpenDesk** (`9NX1N1WR6H2G`) → **Start your submission** (or edit the active submission):

1. **Pricing and availability**:
   - **Pricing:** Free (`$0.00`), Free trial: None.
   - **Visibility → Discoverability:** Select **Public** → **Make this product available but not discoverable in the Store (Direct link only)**.
   - **Markets:** Default all markets.
   - **Publish date:** As soon as possible.
   - Click **Save draft**.
2. **Properties**:
   - **Category:** `Productivity`
   - **Privacy Policy URL:** Link to `privacy-policy.md` on GitHub or your live privacy URL (`https://opendeskapp.in/privacy`).
   - **Website & Support contact:** `https://opendeskapp.in` / `https://github.com/Harsh-singh-9326/opendesk/issues`
   - **Declarations:** Declare restricted capability **`runFullTrust`** and paste justification from `microsoft-store/certification-notes.md`.
   - **System requirements:** Minimum `4 GB` RAM, `x64`, Keyboard + Mouse supported; Accessibility flags checked as documented in `store-listing.md`.
3. **Age ratings**:
   - Complete the **IARC** questionnaire using answers from `microsoft-store/store-listing.md` (Section 3 → **All ages / 3+**).
4. **Packages**:
   - Upload **`microsoft-store\output\OpenDesk_4.4.4.0_x64.msix`**.
   - Verify Partner Center parses `OpenDesk.OpenDesk` (`v4.4.4.0`, `x64`, publisher `CN=014BF8B8-78C7-44E5-9228-BC764635E232`) with zero manifest errors.
5. **Store listings (`English - United States`)**:
   - Copy **Short description**, **Description**, **What's new**, **Product features**, and **Search terms** verbatim from `microsoft-store/store-listing.md`.
   - Upload **4–6 desktop screenshots** (`1366x768` or `1920x1080` PNG) plus your `300x300` Store tile/logo if prompted.
6. **Submission options**:
   - Select **Publish automatically after certification**.
   - Paste **Reviewer Testing Instructions & Restricted Capability Justification** from `microsoft-store/certification-notes.md` into **Notes for certification**.
7. **Review & Submit**:
   - Confirm all 6 sections show green checkmarks (`Completed`), review legal/age/privacy declarations, and click **Submit to the Store**.
   - Direct Store link after certification: `https://apps.microsoft.com/detail/9NX1N1WR6H2G`
