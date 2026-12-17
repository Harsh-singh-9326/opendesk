# Installation & Distribution Guide

ArtOffice uses a WPS-inspired **lightweight online bootstrapper** by default, paired with a **full offline installer** option for air-gapped or enterprise environments.

## 1. End-User Online Installation Flow

1. Download the lightweight installer (`ArtOffice-Online-Setup.exe` on Windows, or `gui-launcher.js` on Linux/macOS).
2. Review the open-source license (`MIT OR Apache-2.0`) and choose your installation directory (disk space is checked automatically).
3. Select optional Desktop shortcut, Start Menu shortcut, and File Associations (`.docx`, `.xlsx`, `.csv`, `.pptx`, `.pdf`).
4. The bootstrapper downloads the Ed25519-signed `manifest.json` + `manifest.json.sig`, skips components already installed at the matching version, streams only required packages with live progress/speed/ETA and HTTP `Range` pause/resume support, and verifies every SHA-256 checksum before extracting.
5. Click **Launch ArtOffice** when setup finishes.

## 2. Offline Installation

1. Build or download the full offline bundle (`dist/ArtOffice-Offline-1.0.0.zip`).
2. Run `runOfflineInstall({ bundlePath, publicKeyPem, installDir })` — verifies the embedded Ed25519 signature and all per-component SHA-256 checksums with zero internet access.

## 3. Production CDN Distribution Setup

Run `npm run build:release` to generate:
- `dist/cdn/channels/stable/manifest.json` & `manifest.json.sig`
- `dist/cdn/packages/<version>/*.zip` (6 modular component packages)
- `dist/ArtOffice-Offline-<version>.zip`

Upload `dist/cdn/` to any static object store or CDN (Cloudflare R2, Backblaze B2, GitHub Releases, or self-hosted NGINX with `Accept-Ranges: bytes`). No dynamic server or database is required; operating costs remain near-zero to ~$5/month.

## 4. Clean Uninstallation

- **Windows:** Use *Add or Remove Programs → ArtOffice* or run `Uninstall.exe` in the install folder.
- **Linux:** Run `installer/linux/install-desktop-integration.sh uninstall` or call `runUninstall(installDir)`.
- **Data Safety:** Uninstallation removes application binaries, shortcuts, and file-association registrations while **preserving user documents and settings by default**.
