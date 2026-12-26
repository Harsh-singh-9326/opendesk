import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

test('v4.0 Native Win32 + WebView2 host: taskbar identity, WM_CLOSE, maximized startup, UI-thread dialogs, elevated auto-restart updater', () => {
  const cpp = fs.readFileSync(path.join(root, 'native-win/ArtOfficeServer.cpp'), 'utf8');
  const rc = fs.readFileSync(path.join(root, 'native-win/resource.rc'), 'utf8');
  const manifest = fs.readFileSync(path.join(root, 'native-win/app.manifest'), 'utf8');

  assert.match(cpp, /APP_VERSION_A\s*=\s*"4\.6\.2"/);
  assert.match(cpp, /CSIDL_COMMON_APPDATA/);
  assert.match(cpp, /GetModuleInstallRootDirW/);
  assert.match(cpp, /\.opendesk-version/);
  assert.match(cpp, /session\.port/);
  assert.match(cpp, /SO_EXCLUSIVEADDRUSE/);
  assert.match(cpp, /https:\/\/github\.com\/Harsh-singh-9326\/opendesk\/releases\/latest\/download\/word\.zip/);
  assert.match(cpp, /https:\/\/github\.com\/Harsh-singh-9326\/opendesk\/releases\/latest\/download\/version\.json/);
  assert.match(cpp, /WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP/);
  assert.match(cpp, /X-OpenDesk-Token/);
  assert.match(cpp, /GenerateHexToken256/);
  assert.match(cpp, /ConstantTimeEq/);
  assert.match(cpp, /Incomplete request body received/);
  assert.match(cpp, /public, max-age=31536000, immutable/);
  assert.match(cpp, /chcp 65001/);
  assert.match(cpp, /ETag: /);
  assert.match(cpp, /304 Not Modified/);
  assert.match(cpp, /webUrlFallback/);
  assert.match(cpp, /\/api\/plugins\/install-local/);
  assert.match(cpp, /\/api\/plugins\/scaffold/);
  assert.match(cpp, /\/api\/plugins\/code/);
  assert.match(cpp, /Cache-Control: no-store, no-cache, must-revalidate/);
  assert.match(cpp, /SetOkButtonLabel\(L"Open"\)/);
  assert.match(cpp, /FOS_NOVALIDATE/);
  assert.match(cpp, /OFN_NOVALIDATE/);
  assert.match(cpp, /\/api\/fs\/places/);
  assert.match(cpp, /\/api\/fs\/list/);
  assert.match(cpp, /\/api\/file\/rename/);
  assert.match(cpp, /\/api\/file\/duplicate/);
  assert.match(cpp, /\/api\/file\/delete/);
  assert.match(cpp, /SHFileOperationW/);
  assert.match(cpp, /PostMessageW\(g_mainWnd,\s*WM_APP_RUN_DIALOG/);
  assert.doesNotMatch(cpp, /SendMessageW\(g_mainWnd,\s*WM_APP_RUN_DIALOG/, 'Must never use inter-thread SendMessageW for COM shell dialogs');
  assert.match(cpp, /IsCloudProviderWin32Err/);
  assert.match(cpp, /\/api\/onedrive\/launch/);
  assert.match(cpp, /EnsureWebView2RuntimeInstalled/);
  assert.match(cpp, /FetchLatestVersionManifest/);
  assert.match(cpp, /SyncPerAppFileIconsOnStartup/);
  assert.match(cpp, /LauncherIconsSyncProc/);
  assert.match(cpp, /wordExeUrl/);
  assert.match(cpp, /ie4uinit\.exe/);
  assert.match(cpp, /PatchWasmBrandStrings/);
  assert.match(cpp, /EnsureModuleBrandCleanDir/);
  const regAssocFn = cpp.slice(cpp.indexOf('static void RegisterModuleAssociations('), cpp.indexOf('static std::string BuildFileAssociationsJson('));
  assert.match(regAssocFn, /instDir\s*=\s*g_exeDir/, 'RegisterModuleAssociations must resolve per-app icon EXEs from g_exeDir');
  assert.doesNotMatch(regAssocFn, /GetModuleInstallRootDirW/, 'RegisterModuleAssociations must not look up launcher EXEs in modulesDir');
  assert.match(cpp, /ignoreUpdatePopup/);
  assert.match(cpp, /skipUpdateVersion/);
  assert.match(cpp, /OpenDesk_SingleInstance_Mutex_v4/);
  assert.match(cpp, /FILE_SHARE_READ \| FILE_SHARE_WRITE \| FILE_SHARE_DELETE/);
  assert.match(cpp, /GetOpenFileNameW\(&ofn\)/);
  assert.match(cpp, /Wv2WindowCloseHandler/);
  assert.match(cpp, /\/api\/app\/dirty/);
  assert.match(cpp, /SetCurrentProcessExplicitAppUserModelID\(L"OpenDesk\.OfficeSuite\.Desktop"\)/);
  assert.match(cpp, /RunNativeWebView2Window/);
  assert.match(cpp, /SW_SHOWMAXIMIZED/);
  assert.match(cpp, /case WM_CLOSE:/);
  assert.match(cpp, /typeof window\.showExitModal === 'function'\)\s*\{\s*window\.showExitModal\(\);/);
  const wmCloseBlock = cpp.slice(cpp.indexOf('case WM_CLOSE:'), cpp.indexOf('case WM_DESTROY:'));
  assert.doesNotMatch(wmCloseBlock, /g_hasUnsavedDocs/, 'WM_CLOSE must always show exit confirmation popup');
  assert.match(cpp, /WM_APP_RUN_DIALOG/);
  assert.match(cpp, /ShowOpenFileDialogDirectW\(hwnd,/);
  assert.match(cpp, /apply-update\.cmd/);
  assert.match(cpp, /ShellExecuteW\(g_mainWnd,\s*L"runas"/);
  assert.match(cpp, /WebView2Loader\.dll/);

  assert.match(rc, /1 24 "app\.manifest"/);
  assert.match(rc, /FILEVERSION\s+4,6,2,0/);
  assert.match(cpp, /RunDownloadWatcherMode/);
  assert.match(cpp, /ReadDirectoryChangesW/);
  assert.match(cpp, /DownloadToastWndProc/);
  assert.match(cpp, /OpenDeskDownloadAssistant/);
  assert.match(cpp, /WS_EX_NOACTIVATE/);
  assert.match(manifest, /Microsoft\.Windows\.Common-Controls/);
  assert.match(manifest, /PerMonitorV2/);
  assert.match(manifest, /8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a/);
});

test('v4.0 UI: zero-blink setup patching, Terms I-Agree screen, 22 languages + RTL, enterprise tabbed Settings, clean Help & Legal', () => {
  const html = fs.readFileSync(path.join(root, 'native-win/ui/index.html'), 'utf8');
  assert.match(html, /api\('\/api\/dialog\/open'/);
  assert.match(html, /id="nav-extensions"/);
  assert.match(html, /BUILTIN_MARKETPLACE/);
  assert.match(html, /Backup &amp; Restore Is Locked/);
  assert.match(html, /Help, Documentation &amp; Legal Center/);
  assert.match(html, /function activateTab\(tid, preserveSplit = false\)/);
  assert.match(html, /id="menubar"/);
  assert.match(html, /class="office-shelf"/);
  assert.match(html, /class="doc-thumb-row"/);
  assert.match(html, /id="nav-browse"/);
  assert.match(html, /async function renameLocalFile/);
  assert.match(html, /async function duplicateLocalFile/);
  assert.match(html, /function deleteLocalFile/);
  assert.match(html, /function showFileRowContextMenu/);
  assert.match(html, /async function browseDirectory/);
  assert.match(html, /badge-cloud/);
  assert.match(html, /badge-local/);

  // Zero-blink in-place patching + startup auto-update popup with Ignore checkbox
  assert.match(html, /if \(ov\.dataset\.mounted !== '1'\)/);
  assert.match(html, /if \(tab\.pane\.dataset\.dlMounted !== '1'\)/);
  assert.match(html, /function patchProgressInPlace/);
  assert.match(html, /async function checkAutoUpdateOnStartup/);
  assert.match(html, /schedulePostSetupStartupTasks/);
  assert.match(html, /id="chk-ignore-upd-popup"/);
  assert.match(html, /id="btn-set-autoupd"/);
  assert.match(html, /id="btn-set-dlpopup"/);
  assert.match(html, /window\.showExitModal = showExitModal;/);

  // Dedicated Terms onboarding with checkbox gate
  assert.match(html, /function showTermsOnboarding/);
  assert.match(html, /id="chk-terms-agree"/);
  assert.match(html, /id="btn-terms-accept" disabled/);

  // 22 Languages including Indian & Global + RTL (Arabic & Urdu)
  for (const code of ['en','hi','bn','mr','te','ta','gu','kn','ml','pa','ur','es','fr','de','pt','ar','zh','ja','ko','ru','id','tr']) {
    assert.ok(html.includes(`code: '${code}'`), `Missing language ${code}`);
  }
  assert.match(html, /code: 'ur'.*dir: 'rtl'/);
  assert.match(html, /code: 'ar'.*dir: 'rtl'/);

  // Enterprise tabbed Settings + Keyboard Shortcuts in Settings (not in Help & Legal)
  assert.match(html, /class="settings-shell"/);
  assert.match(html, /\['shortcuts',\s*I\.check,\s*'Keyboard Shortcuts'\]/);
  const helpPart = html.slice(html.indexOf("} else if (state.sec === 'help') {"));
  assert.ok(!helpPart.includes('Keyboard Shortcuts &amp; Workflow'), 'Keyboard Shortcuts should not clutter Help & Legal');

  // Drag-and-Drop + Fallback File Input + v4.1.0 Desktop Features
  assert.match(html, /id="drop-overlay"/);
  assert.match(html, /id="od-fallback-file-input"/);
  assert.match(html, /prefetchPromise/);
  assert.match(html, /sanitizeExtHtml/);
  assert.match(html, /X-OpenDesk-Token/);
  assert.match(html, /confirmClose === false/);
  assert.match(html, /async function openInMemoryFile/);
  assert.match(html, /function updateDocumentTitle/);
  assert.match(html, /function toggleSplitView/);
  assert.match(html, /function showContextMenu/);
  assert.match(html, /opendesk_session_v1/);
  assert.match(html, /File ▾/);
  assert.match(html, /PDF &amp; Document Quick Tools/);
});

test('v4.0 Installers bundle WebView2Loader.dll and embed Windows VERSIONINFO metadata', () => {
  for (const nsi of ['installer/windows/ArtOfficeOnlineSetup.nsi', 'installer/windows/OpenDeskOfflineSetup.nsi']) {
    const src = fs.readFileSync(path.join(root, nsi), 'utf8');
    assert.match(src, /!define PRODUCT_VERSION "4\.6\.2"/, `${nsi} version mismatch`);
    assert.match(src, /OpenDeskDownloadAssistant/, `${nsi} missing Downloads Assistant Run key`);
    assert.match(src, /File "\.\.\/\.\.\/native-win\/webview2\/WebView2Loader\.dll"/, `${nsi} missing WebView2Loader.dll`);
    assert.match(src, /File "\.\.\/\.\.\/dist\/OpenDesk Word\.exe"/, `${nsi} missing per-app redirector`);
    assert.match(src, /Applications\\OpenDesk Word\.exe/, `${nsi} missing Open with Applications registration`);
    assert.match(src, /\$SENDTO\\OpenDesk Word\.lnk/, `${nsi} missing SendTo shortcut`);
    assert.match(src, /VIProductVersion "4\.6\.2\.0"/, `${nsi} missing VIProductVersion`);
    assert.match(src, /VIAddVersionKey "CompanyName"/, `${nsi} missing CompanyName`);
  }

  const launcherSrc = fs.readFileSync(path.join(root, 'native-win/OpenDeskLauncher.cpp'), 'utf8');
  assert.match(launcherSrc, /FindTargetHostExe/);
  assert.match(launcherSrc, /CreateProcessW/);

  const androidPatcher = fs.readFileSync(path.join(root, 'scripts/patch-android-project.py'), 'utf8');
  assert.match(androidPatcher, /ACTION_VIEW/);
  assert.match(androidPatcher, /__opendeskOpenAndroidIntent/);

  const androidWorkflow = fs.readFileSync(path.join(root, '.github/workflows/build-android-apk.yml'), 'utf8');
  assert.doesNotMatch(androidWorkflow, /action-gh-release/, 'Android branch workflow must not hijack GitHub Releases ahead of publish-release.yml');

  const androidBridge = fs.readFileSync(path.join(root, 'native-win/ui/android-bridge.js'), 'utf8');
  assert.match(androidBridge, /window\.__opendeskOpenAndroidIntent/);
});

test('Microsoft Store MSIX packaging, Store identity, and runtime guards stay wired', () => {
  const hostSrc = fs.readFileSync(path.join(root, 'native-win/ArtOfficeServer.cpp'), 'utf8');
  assert.match(hostSrc, /IsRunningInMsixContainer/);
  assert.match(hostSrc, /storeManaged/);

  const uiHtml = fs.readFileSync(path.join(root, 'native-win/ui/index.html'), 'utf8');
  assert.match(uiHtml, /s\.storeManaged/);
  assert.match(uiHtml, /state\.status\.storeManaged/);

  for (const manifestRel of ['microsoft-store/AppxManifest.xml', 'installer/windows/msix/AppxManifest.xml']) {
    const manifestDir = path.dirname(path.join(root, manifestRel));
    const manifest = fs.readFileSync(path.join(root, manifestRel), 'utf8');
    assert.match(manifest, /Name="OpenDesk\.OpenDesk"/, `${manifestRel} identity mismatch`);
    assert.match(manifest, /Publisher="CN=014BF8B8-78C7-44E5-9228-BC764635E232"/, `${manifestRel} publisher mismatch`);
    assert.match(manifest, /runFullTrust/, `${manifestRel} missing runFullTrust`);
    for (const ext of ['.docx', '.xlsx', '.pptx', '.pdf']) {
      assert.ok(manifest.includes(`>${ext}</uap:FileType>`), `${manifestRel} missing ${ext}`);
    }
    const assetRefs = [...manifest.matchAll(/Assets\\[^"<\s]+\.png/g)].map((m) => m[0].replace(/\\/g, '/'));
    assert.ok(assetRefs.length >= 4, `${manifestRel} missing asset references`);
    for (const relAsset of assetRefs) {
      assert.ok(fs.existsSync(path.join(manifestDir, relAsset)), `${manifestRel} missing file ${relAsset}`);
    }
  }
});
