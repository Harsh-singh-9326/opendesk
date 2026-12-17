# OpenDesk Code Signing Policy

> Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).

## 1. Purpose & Scope
This policy governs the cryptographic code signing of official Windows release artifacts distributed by **OpenDesk Suite** (`https://github.com/Harsh-singh-9326/opendesk`), an open-source, Apache-2.0 licensed, local-first desktop office suite.

### Artifacts Eligible for Signing
Only artifacts built directly from tagged commits in the official OpenDesk repository via reproducible GitHub Actions CI workflows are eligible for signing:
- `ArtOffice.exe` — OpenDesk Native 64-bit Win32 + WebView2 desktop host
- `OpenDesk-Setup.exe` — Lightweight NSIS Online Installer
- `OpenDesk-Offline-Setup.exe` — Standalone NSIS Full Offline Installer

Third-party binaries (such as `WebView2Loader.dll` provided by Microsoft) are not re-signed with OpenDesk's certificate; Microsoft's original Authenticode signature is preserved intact.

## 2. Team Roles & Responsibilities
- **Committers & Reviewers:** Project maintainers listed in `https://github.com/Harsh-singh-9326/opendesk` (`Harsh-singh-9326`).
- **Approvers:** Repository owner / designated release approvers authorized to approve SignPath signing requests for tagged releases.
- **Security Requirement:** All committers, reviewers, and approvers with repository or SignPath access MUST enforce **Two-Factor Authentication (2FA)** on both GitHub and SignPath.io.

## 3. Privacy & User Safety Commitment
- OpenDesk is **100% local-first** and collects **zero telemetry, zero analytics, and zero advertisements**.
- No documents or user files are uploaded to any server unless a user explicitly enables optional encrypted cloud backup or configures a self-hosted enterprise server.
- All installers include a full, clean Windows **Uninstaller** (`Uninstall.exe`) registered in Add/Remove Programs and announce file-association options clearly during setup.
- OpenDesk does not include any security-exploitation tools, adware, or potentially unwanted programs (PUPs).

## 4. Reporting Security Issues
To report a security vulnerability or suspected signing abuse, please see [SECURITY.md](../SECURITY.md) or open a private Security Advisory on GitHub.
