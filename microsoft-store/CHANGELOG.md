# Changelog — OpenDesk Microsoft Store Package

## [4.4.4.0] — 2026-12-22
### Added
- Dedicated `microsoft-store/` Store packaging, manifest, validation scripts, visual assets (`51` PNG scale/targetsize/file-type assets), and Partner Center submission kit for `OpenDesk.OpenDesk` (`9NX1N1WR6H2G`).
- `AppxManifest.xml` file type associations (`opendesk-word`, `opendesk-excel`, `opendesk-presentation`, `opendesk-pdf`) covering `.docx`, `.doc`, `.odt`, `.rtf`, `.txt`, `.md`, `.xlsx`, `.xls`, `.csv`, `.tsv`, `.ods`, `.gridcraft`, `.pptx`, `.ppt`, `.odp`, `.potx`, `.ppsx`, `.deckcraft`, and `.pdf`, plus `opendesk.exe` App Execution Alias.
- `IsRunningInMsixContainer()` (`GetCurrentPackageFullName`) runtime Store awareness in `native-win/ArtOfficeServer.cpp` and `native-win/ui/index.html` to disable external self-updates, runtime WebView2 `.exe` downloads, and direct `HKCU\Software\Classes` registry writes inside Microsoft Store installations.

### Performance & Security
- Enabled GPU WebGL2 rendering (`&webgl`) on PDF Studio alongside Word, Excel, and Presentation, added zero-RAM idle Chromium cache warming (`warmEngineCachesIdle`), adaptive up-to-`2 MB` HTTP streaming, and `ETag` `304 Not Modified` support.
- Enforced 256-bit `X-OpenDesk-Token` session authentication on local loopback APIs, strict `Host` validation, ZIP-bomb actual inflated byte accounting, and Strict Offline Mode enforcement.
