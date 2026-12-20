# OpenDesk Windows Distribution Channels (Microsoft Store, WinGet, Chocolatey, GitHub Releases)

OpenDesk ships ready-to-submit packaging definitions for all four major Windows distribution channels:

---

## 1. GitHub Releases (Automated)
- **Workflow:** `.github/workflows/publish-release.yml`
- **Formats Built:** `OpenDesk-Setup.exe` (NSIS), `OpenDesk-x64.msix`, `OpenDesk-Windows-Portable.zip`, `ArtOffice.exe`, `opendesk_4.0.1_amd64.deb`, `SHA256SUMS.txt` (+ Tauri Android APK attempt).
- **Trigger:** Push any `v*` tag (`git tag v4.0.1 && git push origin v4.0.1`) or run manually from GitHub Actions.

---

## 2. Microsoft Store (MSIX — Zero SmartScreen Warnings!)
Microsoft Store signs and distributes your MSIX package using Microsoft's own certificate.
- **Manifest & Icons:** `installer/windows/msix/AppxManifest.xml` + `installer/windows/msix/Assets/`
- **How to Submit:**
  1. Register an individual account on **Microsoft Partner Center** (Windows & Xbox).
  2. Reserve the app name **OpenDesk Suite** and copy your assigned `Publisher="CN=..."` identity string into `installer/windows/msix/AppxManifest.xml`.
  3. Download `OpenDesk-x64.msix` from GitHub Releases (or build with `makeappx pack`) and upload it to your Microsoft Store submission.

---

## 3. WinGet (`winget-pkgs`)
- **Manifests:** `packaging/winget/`
  - `OpenDeskContributors.OpenDesk.yaml`
  - `OpenDeskContributors.OpenDesk.installer.yaml`
  - `OpenDeskContributors.OpenDesk.locale.en-US.yaml`
- **How to Submit (from Windows):**
  1. Update `InstallerSha256` in `.installer.yaml` to match the exact `SHA256SUMS.txt` hash on the GitHub Release.
  2. Fork `microsoft/winget-pkgs` and submit a PR with those 3 files under `manifests/o/OpenDeskContributors/OpenDesk/4.0.1/` (or use `wingetcreate submit`).
  3. Once merged, users can install directly via: `winget install OpenDeskContributors.OpenDesk`

---

## 4. Chocolatey (`community.chocolatey.org`)
- **Package Files:** `packaging/chocolatey/`
  - `opendesk.nuspec`
  - `tools/chocolateyinstall.ps1`
  - `tools/chocolateyuninstall.ps1`
- **How to Pack & Publish (from Windows):**
  ```powershell
  cd packaging\chocolatey
  # Update checksum64 in tools\chocolateyinstall.ps1 to match GitHub Release SHA256SUMS.txt
  choco pack
  choco push opendesk.4.0.1.nupkg --source https://push.chocolatey.org/ --api-key YOUR_API_KEY
  ```
  Once approved, users can install directly via: `choco install opendesk`
