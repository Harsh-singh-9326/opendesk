# OpenDesk — Microsoft Store Packaging & Submission Kit

This directory contains everything required to package, validate, and submit **OpenDesk** (`OpenDesk.OpenDesk`, Store ID `9NX1N1WR6H2G`) to the Microsoft Store with **Store-managed digital signing** (no commercial code-signing certificate, Azure account, or paid third-party service needed).

## Directory Contents
- `AppxManifest.xml` — Production MSIX manifest bound to Microsoft Partner Center identity (`OpenDesk.OpenDesk`, Publisher `CN=014BF8B8-78C7-44E5-9228-BC764635E232`, PFN `OpenDesk.OpenDesk_5hccg0erjpnxw`).
- `Assets/` — Full Windows 10/11 Store visual assets (`51` PNGs covering `StoreLogo`, `Square44x44Logo` plated & unplated taskbar target sizes, `Square150x150Logo`, `Wide310x150Logo`, `Square310x310Logo`, `SplashScreen`, and per-document file icons).
- `build-msix.ps1` — Free Windows SDK (`makeappx.exe`) build script generating upload-ready `output\OpenDesk_4.4.4.0_x64.msix` (plus `-SignLocalDev` for local dev testing only).
- `validate-msix.ps1` — Manifest/identity/asset validator, container unpack verifier, local install/launch test (`-RunInstallTest`), and Windows App Certification Kit runner (`-RunWack`).
- `store-listing.md` — Copy-paste Store listing text, Pricing (Free, Public, Direct link only), Properties, Age Ratings, Features, and Keywords.
- `privacy-policy.md` — Store privacy policy verified against OpenDesk behavior.
- `certification-notes.md` — Restricted `runFullTrust` capability justification and Step-by-Step Reviewer Testing Instructions.
- `compatibility-report.md` — Technical Store policy & MSIX compatibility audit report.
- `submission-checklist.md` — End-to-end manual Partner Center upload checklist.
- `CHANGELOG.md` — Release notes for `4.4.4.0`.
- `output/` — Target directory for generated `.msix` packages and `SHA256SUMS.txt`.

## Prepare and test the offline payload

For v4.4.4 use the four engine archives from `https://github.com/Harsh-singh-9326/opendesk/releases/download/v4.4.4/` or the matching local `dist/packages/` cache. Check each archive against the following SHA-256 values before extracting it directly into `bundled-modules/<editor>/`. These hashes match the local archives used for this build.

| Archive | SHA-256 |
| --- | --- |
| word.zip | `77f63a68bbaf1da029980cc3400cc7ee79abdf88cb702bf08d1e1ca562ec8db2` |
| grid.zip | `1cf919744f0e7862266b9218c8b580e63a29691bf458f4a96ee7e4a7953a0f88` |
| deck.zip | `1f1c3179156f2c1c73cf34c001f89ba04378a1d27ce95235a4b195826a72157b` |
| pdf.zip | `1d66e1b9e81b1a73b32190c3100663353eb4da69e658a87613e418c57b366643` |

With the native binaries in `dist/`, run these from the repository root in PowerShell. The first command exercises version changes and missing-file failures in an isolated temporary directory. The second stages the actual application and validates its offline payload. On Windows, omit `-StageOnly` to invoke the Windows SDK packer.

```powershell
./tests/store-staging.ps1
./microsoft-store/build-msix.ps1 -StageOnly
```
