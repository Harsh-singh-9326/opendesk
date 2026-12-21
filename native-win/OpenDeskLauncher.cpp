// OpenDesk Per-App Native Win32 Redirector Proxy
// Compiled into OpenDesk.exe, OpenDesk Word.exe, OpenDesk Excel.exe, OpenDesk Presentation.exe, and OpenDesk PDF.exe.
// Allows users to see and pick clearly named OpenDesk apps inside Windows File Explorer ("Open with -> Look for another app"),
// Start Menu, and Send To, while redirecting cleanly into the single unified ArtOffice.exe host window.
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <string>
#include <vector>

#ifndef LAUNCH_APP
#define LAUNCH_APP L""
#endif

static bool FileExistsW(const std::wstring& p) {
    DWORD a = GetFileAttributesW(p.c_str());
    return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
}

static std::wstring RegReadStr(HKEY root, const wchar_t* subKey, const wchar_t* valName) {
    HKEY hk = nullptr;
    if (RegOpenKeyExW(root, subKey, 0, KEY_READ, &hk) != ERROR_SUCCESS) return L"";
    wchar_t buf[1024] = {};
    DWORD sz = sizeof(buf), type = 0;
    std::wstring out;
    if (RegQueryValueExW(hk, valName, nullptr, &type, (LPBYTE)buf, &sz) == ERROR_SUCCESS &&
        (type == REG_SZ || type == REG_EXPAND_SZ)) {
        out = buf;
    }
    RegCloseKey(hk);
    return out;
}

static std::wstring FindTargetHostExe(const std::wstring& selfDir) {
    std::vector<std::wstring> cands;
    cands.push_back(selfDir + L"\\ArtOffice.exe");

    std::wstring uHkcu = RegReadStr(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\OpenDesk", L"InstallLocation");
    if (!uHkcu.empty()) cands.push_back(uHkcu + L"\\ArtOffice.exe");

    std::wstring uHklm = RegReadStr(HKEY_LOCAL_MACHINE, L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\OpenDesk", L"InstallLocation");
    if (!uHklm.empty()) cands.push_back(uHklm + L"\\ArtOffice.exe");

    std::wstring apHkcu = RegReadStr(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\ArtOffice.exe", L"");
    if (!apHkcu.empty()) cands.push_back(apHkcu);

    std::wstring apHklm = RegReadStr(HKEY_LOCAL_MACHINE, L"Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\ArtOffice.exe", L"");
    if (!apHklm.empty()) cands.push_back(apHklm);

    wchar_t localApp[MAX_PATH] = {};
    if (SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA, nullptr, 0, localApp) == S_OK) {
        cands.push_back(std::wstring(localApp) + L"\\OpenDesk\\ArtOffice.exe");
    }
    wchar_t progFiles[MAX_PATH] = {};
    if (SHGetFolderPathW(nullptr, CSIDL_PROGRAM_FILES, nullptr, 0, progFiles) == S_OK) {
        cands.push_back(std::wstring(progFiles) + L"\\OpenDesk\\ArtOffice.exe");
    }

    for (const auto& c : cands) {
        if (FileExistsW(c)) return c;
    }
    return L"";
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
    wchar_t selfPath[MAX_PATH] = {};
    GetModuleFileNameW(nullptr, selfPath, MAX_PATH);
    std::wstring sp(selfPath);
    size_t slash = sp.find_last_of(L"\\/");
    std::wstring selfDir = (slash != std::wstring::npos) ? sp.substr(0, slash) : L".";

    std::wstring target = FindTargetHostExe(selfDir);
    if (target.empty()) {
        MessageBoxW(nullptr,
            L"Could not locate OpenDesk (ArtOffice.exe). Please reinstall OpenDesk Suite.",
            L"OpenDesk Suite", MB_ICONERROR);
        return 1;
    }

    int argc = 0;
    LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    bool hasFileArg = false;
    std::wstring forwardArgs;
    if (argv) {
        for (int i = 1; i < argc; ++i) {
            std::wstring a = argv[i];
            if (a.empty()) continue;
            if (a[0] != L'-') hasFileArg = true;
            forwardArgs += L" \"" + a + L"\"";
        }
        LocalFree(argv);
    }

    std::wstring appMode = LAUNCH_APP;
    std::wstring cmd = L"\"" + target + L"\"";
    if (!hasFileArg && !appMode.empty()) {
        cmd += L" --app=" + appMode;
    }
    cmd += forwardArgs;

    STARTUPINFOW si{};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    std::vector<wchar_t> cmdBuf(cmd.begin(), cmd.end());
    cmdBuf.push_back(0);
    if (!CreateProcessW(target.c_str(), cmdBuf.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &si, &pi)) {
        MessageBoxW(nullptr, L"Failed to start OpenDesk Suite.", L"OpenDesk Suite", MB_ICONERROR);
        return 1;
    }
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return 0;
}
