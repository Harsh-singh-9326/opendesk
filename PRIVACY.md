# OpenDesk Suite — Privacy Policy

**Effective Date:** December 2026  
**Project:** OpenDesk Suite (`https://github.com/Harsh-singh-9326/opendesk`)

## 1. Summary — 100% Local-First, Zero Telemetry
OpenDesk Suite is a local-first, open-source office suite designed to run completely offline on your computer.

- **Zero Telemetry or Analytics:** OpenDesk does **not** collect usage analytics, crash telemetry, advertising identifiers, or behavioral tracking data.
- **Zero Advertisements:** OpenDesk contains no ad SDKs or third-party trackers.
- **Zero Mandatory Accounts:** You never need to register or sign in to create, open, edit, print, or save Word, Excel, Presentation, or PDF files locally.
- **Local Document Ownership:** All documents, recent file lists, settings (`settings.ini`), and local backup snapshots remain exclusively on your own device (`%LOCALAPPDATA%\ArtOffice` and your chosen document folders).

## 2. Optional Network Features (User-Controlled)
OpenDesk only initiates outbound network requests in the following explicitly user-initiated or user-controllable cases (all of which can be completely disabled by turning on **Strict Offline Mode** in Settings):

1. **Offline Engine Downloads (Online Installer Only):** Downloads SHA-256 verified offline Word, Excel, Presentation, and PDF engine packages directly to your device. Once downloaded, all editing works 100% offline.
2. **Application Update Checks:** Checks a static version metadata file (`version.json`) to notify you when a newer release is available. You can disable automatic startup checks at any time via the **"Ignore future update popups"** option or in Settings.
3. **Optional Cloud Backup (Disabled by Default):** Never uploads any document unless you explicitly create an account or sign in and choose to upload files. Files are encrypted locally before upload.
4. **Optional Self-Hosted Enterprise Server (Disabled by Default):** Only connects if an organization administrator explicitly configures their own self-hosted OpenDesk Enterprise Server URL.

## 3. Data Deletion & Uninstallation
You remain in full control of your local data at all times. You can delete recent history, local snapshots, or your entire local data folder directly from the app or during uninstallation via OpenDesk's built-in uninstaller.

## 4. Code Signing & Transparency
Free code signing is provided by [SignPath.io](https://signpath.io), with certificates issued by the [SignPath Foundation](https://signpath.org). See [docs/CODE_SIGNING_POLICY.md](docs/CODE_SIGNING_POLICY.md) and [SECURITY.md](SECURITY.md) for full details.

## 5. Contact
For privacy or security inquiries, please open an issue or private Security Advisory at `https://github.com/Harsh-singh-9326/opendesk`.
