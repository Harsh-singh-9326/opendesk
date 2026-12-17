# Security & Privacy Architecture

## Privacy Guarantees

1. **Local-First by Default:** Documents are stored solely on the user's local storage.
2. **Zero Telemetry & Zero Ads:** No analytics SDKs, crash-report phone-homes, ad networks, or forced accounts.
3. **Zero Mandatory Paid AI or External APIs:** Core functionality works 100% offline.
4. **Opt-In Encrypted Cloud Backup Only:** Disabled by default (`cloudBackup.enabled = false`). Requires explicit user consent per upload, enforces storage quotas, detects version conflicts without silent overwrites, and encrypts payloads client-side using **AES-256-GCM** with `scrypt` key derivation prior to leaving the device.

## Application & Supply-Chain Security Controls

- **Desktop Process Isolation:** Electron runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and `webSecurity: true`. Only explicitly allow-listed `https://`, `http://`, and `mailto:` external links may open in the OS browser.
- **Loopback API Authentication:** The local desktop backend binds strictly to `127.0.0.1` and requires a cryptographically random 192-bit per-session Bearer token (`x-artoffice-token`) on every `/api/*` call.
- **Document Parsing Hardening:**
  - ZIP reader enforces maximum entry count (5,000), maximum inflated payload size (128 MiB ZIP-bomb cap), CRC-32 verification, and blocks `..` path traversal entries.
  - Imported HTML is sanitized to strip `<script>`, `<iframe>`, `<object>`, `<embed>`, inline `on*=` handlers, and `javascript:`/`vbscript:` URIs.
  - Non-regular files (FIFOs, device nodes, directories) are rejected before reading.
  - Recovery snapshots, lockfiles, version history, and backups are stored with `0o700` directory / `0o600` file permissions on Unix.
- **Installer & Updater Integrity:**
  - Release manifests are signed with **Ed25519** (`manifest.json.sig`) and verified before any component download begins.
  - Every component ZIP is verified against its **SHA-256** digest in a staging directory prior to extraction.
  - Updates use atomic directory swap with automatic **rollback** if post-update health verification fails, never touching user documents or settings.
- **PDF Password Authorization:** Removing password protection strictly requires validating the authorized password; unauthorized removal attempts fail closed.
