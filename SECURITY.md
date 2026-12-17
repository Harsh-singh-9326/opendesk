# OpenDesk Security Policy

## Supported Versions
| Version | Supported |
|---|---|
| `3.0.x` (OpenDesk Native C++ + Offline Rust Engines) | Yes |
| `< 3.0.0` (Legacy previews) | Upgrade to `3.0.x` |

## Security Architecture Highlights
- **Loopback-Only Local Service:** Native host binds strictly to `127.0.0.1:47290` with path-traversal protection (`..` / `\` rejected).
- **Cryptographic Package & Update Verification:** All offline modules and self-updates are verified via Windows native **BCrypt SHA-256** prior to installation or binary swap.
- **Crash-Safe Atomic Saves:** Documents are written to `.tmp` with `FlushFileBuffers` and swapped atomically via `MoveFileExW(..., MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)`.
- **Pre-Upload Encryption for Optional Cloud Backup:** Optional cloud backup is disabled by default; when explicitly enabled by the user, snapshots are encrypted and MAC-authenticated locally before transmission.
- **No Unconsented Telemetry:** Zero analytics, zero crash-dump phone-homes, zero forced accounts.

## Reporting a Vulnerability
Do **not** open a public GitHub issue for security vulnerabilities. Report privately with reproduction steps, affected version, and impact. Maintainers aim to acknowledge reports within 48 hours and release verified fixes promptly.
