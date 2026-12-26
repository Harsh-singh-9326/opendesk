// ArtOffice v2.2.0 — Pure Native 64-bit C++ Enterprise Unified Office Host
// Architecture:
//   - 100% Native C++ Win32 + Winsock2 + WinHTTP + BCrypt + ComDlg32 (ZERO Node.js, <15ms startup)
//   - Launches ONE unified modern WPS-inspired desktop window
//   - Full two-way craft-web-host (?host=parent) bridge with WordCraft, GridCraft, DeckCraft & PDFCraft:
//       * Native Windows File Open / Save As / Folder Picker dialogs
//       * Atomic local disk writes + automatic versioned Backup & 1-Click Restore
//       * Persisted Recent & Starred (Pinned) documents + Windows File Explorer integration
//       * Built-in multi-threaded WinHTTP module downloader, BCrypt SHA-256 verifier & in-place self-updater

#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#define WIN32_LEAN_AND_MEAN

#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <commdlg.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <ole2.h>
#include <winhttp.h>
#include <bcrypt.h>
#include "webview2/WebView2.h"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <fstream>
#include <iomanip>
#include <sstream>
#include <string>
#include <vector>

static const char*    APP_VERSION_A   = "4.6.2";
static const wchar_t* SELF_UPDATE_URL = L"https://github.com/Harsh-singh-9326/opendesk/releases/latest/download/version.json";
static const wchar_t* GH_RELEASE_LATEST_BASE   = L"https://github.com/Harsh-singh-9326/opendesk/releases/latest/download";
static const wchar_t* CLOUD_BASE_URL  = L"http://103.135.121.152:8080";
static const int      SERVER_PORT_DEFAULT = 47290;
static const int      SERVER_PORT_MAX     = 47390;
static int            g_serverPort        = SERVER_PORT_DEFAULT;
static std::string    g_apiToken;
static const wchar_t* OPENDESK_WND_CLASS = L"OpenDeskMainWindowClass";

#define WM_APP_FORCE_CLOSE (WM_APP + 1)
#define WM_APP_FOCUS_WIN   (WM_APP + 2)
#define WM_APP_RUN_DIALOG  (WM_APP + 3)
#define WM_APP_DOWNLOAD_NOTIFY (WM_APP + 4)

static void SyncDownloadWatcherAutoStart(bool enabled);

struct UiDialogRequest {
    int kind; // 1 = open file, 2 = save file, 3 = folder
    std::wstring suggestedName;
    std::string appKey;
    std::wstring title;
    std::wstring resultPath;
    bool ok = false;
    HANDLE doneEvent = nullptr;
};

static HWND g_mainWnd = nullptr;
static ICoreWebView2Controller* g_wvController = nullptr;
static ICoreWebView2* g_wv = nullptr;
static volatile LONG g_allowClose = 0;
static volatile LONG g_wvReady = 0;
static volatile LONG g_wvFailed = 0;
static volatile LONG g_hasUnsavedDocs = 0;
static std::wstring g_startUrl = L"http://127.0.0.1:47290/";

struct ModuleSpec {
    const char*    key;
    const wchar_t* keyW;
    const char*    name;
    const wchar_t* nameW;
    const char*    version;
    const char*    desc;
    const wchar_t* webUrl;
    const wchar_t* webUrlFallback;
    const wchar_t* webUrlMirror;
    const wchar_t* webSha256;
    int            sizeMB;
};

static const ModuleSpec MODULES[4] = {
    {
        "word", L"word", "Word", L"Word", "4.0.2",
        "Full Offline Word Processor — 683 commands, Ribbon UI, Track Changes, Citations, Mail Merge, DOCX/ODT/RTF/PDF",
        L"https://github.com/Harsh-singh-9326/opendesk/releases/latest/download/word.zip",
        L"https://github.com/Harsh-singh-9326/opendesk/releases/download/v4.4.1/word.zip",
        L"",
        L"77f63a68bbaf1da029980cc3400cc7ee79abdf88cb702bf08d1e1ca562ec8db2",
        42
    },
    {
        "grid", L"grid", "Excel", L"Excel", "4.0.2",
        "Full Offline Excel Spreadsheet — 507 Excel functions (XLOOKUP/LET/LAMBDA), PivotTables, Charts, Solver, XLSX/XLS/CSV",
        L"https://github.com/Harsh-singh-9326/opendesk/releases/latest/download/grid.zip",
        L"https://github.com/Harsh-singh-9326/opendesk/releases/download/v4.4.1/grid.zip",
        L"",
        L"1cf919744f0e7862266b9218c8b580e63a29691bf458f4a96ee7e4a7953a0f88",
        14
    },
    {
        "deck", L"deck", "Presentation", L"Presentation", "4.0.2",
        "Full Offline Presentation Studio — 180 shapes, 48 transitions, Animations, Slide Masters, Presenter View, PPTX/PPT/PDF",
        L"https://github.com/Harsh-singh-9326/opendesk/releases/latest/download/deck.zip",
        L"https://github.com/Harsh-singh-9326/opendesk/releases/download/v4.4.1/deck.zip",
        L"",
        L"1f1c3179156f2c1c73cf34c001f89ba04378a1d27ce95235a4b195826a72157b",
        14
    },
    {
        "pdf", L"pdf", "PDF", L"PDF", "4.0.2",
        "Full Offline PDF Studio — High-DPI Viewer, Local OCR, Redaction, Forms, Signatures, Merge/Split, Encryption, PDF/A",
        L"https://github.com/Harsh-singh-9326/opendesk/releases/latest/download/pdf.zip",
        L"https://github.com/Harsh-singh-9326/opendesk/releases/download/v4.4.1/pdf.zip",
        L"",
        L"1d66e1b9e81b1a73b32190c3100663353eb4da69e658a87613e418c57b366643",
        47
    }
};

struct TaskState {
    std::string phase = "idle";
    int percent = 0;
    double downloadedMB = 0.0;
    double totalMB = 0.0;
    double speedMBs = 0.0;
    std::string message;
};

struct RecentItem {
    bool pinned = false;
    std::string appKey;
    ULONGLONG size = 0;
    std::string modifiedIso;
    std::string path;
};

struct BackupEntry {
    std::string id;
    std::string timestamp;
    std::string appKey;
    ULONGLONG size = 0;
    std::string sha256;
    std::string origPath;
    std::string backupPath;
};

static CRITICAL_SECTION g_lock;
static TaskState g_tasks[4];
static volatile LONG g_running = 1;
static volatile LONG g_cancelFlags[4] = { 0, 0, 0, 0 };
static ULONGLONG g_lastActivity = 0;
static std::wstring g_exeDir;
static std::wstring g_dataDir;
static std::wstring g_uiDir;
static std::wstring g_modulesDir;
static std::wstring g_sharedModulesDir;
static std::wstring g_defaultDocsDir;
static bool g_isAllUsersInstall = false;
static std::vector<std::string> g_pendingExternalOpens;
static std::vector<std::string> g_pendingAppLaunches;

static void LogLine(const std::string& msg) {
    if (g_dataDir.empty()) return;
    std::wstring lp = g_dataDir + L"\\opendesk.log";
    HANDLE hf = CreateFileW(lp.c_str(), FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf != INVALID_HANDLE_VALUE) {
        SYSTEMTIME st{}; GetLocalTime(&st);
        char ts[40];
        snprintf(ts, sizeof(ts), "[%04u-%02u-%02u %02u:%02u:%02u] ", st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
        std::string line = std::string(ts) + msg + "\r\n";
        DWORD wr = 0;
        WriteFile(hf, line.data(), (DWORD)line.size(), &wr, nullptr);
        CloseHandle(hf);
    }
}

static bool IsBlockedExecutablePath(const std::string& rawPath) {
    std::string p = rawPath;
    while (!p.empty() && (p.back() == ' ' || p.back() == '.')) p.pop_back();
    if (p.empty()) return false;
    // Reject NTFS Alternate Data Streams (colon anywhere after optional drive prefix C:)
    size_t scanFrom = (p.size() >= 2 && isalpha((unsigned char)p[0]) && p[1] == ':') ? 2 : 0;
    if (p.find(':', scanFrom) != std::string::npos) return true;

    size_t slash = p.find_last_of("\\/");
    std::string base = (slash != std::string::npos) ? p.substr(slash + 1) : p;
    size_t d = base.find_last_of('.');
    if (d == std::string::npos) return false;
    std::string ext = base.substr(d);
    for (auto& c : ext) c = (char)tolower((unsigned char)c);
    static const char* blocked[] = {
        ".exe", ".bat", ".cmd", ".ps1", ".vbs", ".vbe", ".js", ".jse",
        ".wsf", ".wsh", ".msi", ".msp", ".scr", ".com", ".pif", ".hta",
        ".reg", ".lnk", ".dll", ".cpl", ".msc", ".jar", ".url", ".scf",
        ".library-ms", ".py", ".svg"
    };
    for (auto* b : blocked) if (ext == b) return true;
    return false;
}

static std::string GetHttpHeaderValue(const std::string& reqHdrs, const std::string& nameLower) {
    size_t pos = 0;
    while (pos < reqHdrs.size()) {
        size_t eol = reqHdrs.find("\r\n", pos);
        if (eol == std::string::npos) eol = reqHdrs.size();
        std::string line = reqHdrs.substr(pos, eol - pos);
        size_t col = line.find(':');
        if (col != std::string::npos) {
            std::string k = line.substr(0, col);
            for (auto& c : k) c = (char)tolower((unsigned char)c);
            if (k == nameLower) {
                std::string v = line.substr(col + 1);
                while (!v.empty() && (v.front() == ' ' || v.front() == '\t')) v.erase(v.begin());
                while (!v.empty() && (v.back() == ' ' || v.back() == '\t')) v.pop_back();
                return v;
            }
        }
        pos = eol + 2;
    }
    return "";
}

// --- String & Encoding Helpers ---
static std::string WideToUtf8(const std::wstring& w) {
    if (w.empty()) return "";
    int n = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), nullptr, 0, nullptr, nullptr);
    std::string out(n, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), &out[0], n, nullptr, nullptr);
    return out;
}

static std::wstring Utf8ToWide(const std::string& s) {
    if (s.empty()) return L"";
    int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), nullptr, 0);
    std::wstring out(n, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), &out[0], n);
    return out;
}

static std::string UrlEncode(const std::string& s) {
    static const char* hex = "0123456789ABCDEF";
    std::string out;
    out.reserve(s.size() * 2);
    for (unsigned char c : s) {
        if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.' || c == '~') {
            out += (char)c;
        } else {
            out += '%';
            out += hex[c >> 4];
            out += hex[c & 15];
        }
    }
    return out;
}

static std::string UrlDecode(const std::string& s) {
    std::string out;
    out.reserve(s.size());
    for (size_t i = 0; i < s.size(); ++i) {
        if (s[i] == '%' && i + 2 < s.size()) {
            char hex[3] = { s[i + 1], s[i + 2], 0 };
            out += (char)strtol(hex, nullptr, 16);
            i += 2;
        } else if (s[i] == '+') {
            out += ' ';
        } else {
            out += s[i];
        }
    }
    return out;
}

static std::string GetQueryParam(const std::string& rawUrl, const std::string& key) {
    size_t q = rawUrl.find('?');
    if (q == std::string::npos) return "";
    std::string qs = rawUrl.substr(q + 1);
    size_t pos = 0;
    while (pos < qs.size()) {
        size_t amp = qs.find('&', pos);
        std::string pair = amp == std::string::npos ? qs.substr(pos) : qs.substr(pos, amp - pos);
        size_t eq = pair.find('=');
        if (eq != std::string::npos && pair.substr(0, eq) == key) {
            return UrlDecode(pair.substr(eq + 1));
        }
        if (amp == std::string::npos) break;
        pos = amp + 1;
    }
    return "";
}

static std::string JsonEsc(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 16);
    for (unsigned char c : s) {
        if (c == '"') out += "\\\"";
        else if (c == '\\') out += "\\\\";
        else if (c == '\n') out += "\\n";
        else if (c == '\r') out += "\\r";
        else if (c == '\t') out += "\\t";
        else if (c < 0x20) out += ' ';
        else out += (char)c;
    }
    return out;
}

static std::string SanitizeTsvField(const std::string& s) {
    std::string out;
    out.reserve(s.size());
    for (unsigned char c : s) {
        if (c == '\t' || c == '\r' || c == '\n' || c == '\0') out += ' ';
        else out += (char)c;
    }
    return out;
}

static size_t FindJsonKeyPos(const std::string& json, const std::string& key) {
    bool inStr = false;
    int depth = 0;
    for (size_t i = 0; i < json.size(); ++i) {
        char c = json[i];
        if (inStr) {
            if (c == '\\' && i + 1 < json.size()) { ++i; continue; }
            if (c == '"') inStr = false;
            continue;
        }
        if (c == '{' || c == '[') { ++depth; continue; }
        if (c == '}' || c == ']') { if (depth > 0) --depth; continue; }
        if (c == '"') {
            size_t j = i + 1;
            std::string tok;
            while (j < json.size()) {
                char sc = json[j++];
                if (sc == '"') break;
                if (sc == '\\' && j < json.size()) { tok += json[j++]; }
                else tok += sc;
            }
            size_t k = j;
            while (k < json.size() && (json[k] == ' ' || json[k] == '\t' || json[k] == '\r' || json[k] == '\n')) ++k;
            if (depth == 1 && tok == key && k < json.size() && json[k] == ':') {
                return k;
            }
            i = j > 0 ? j - 1 : i;
        }
    }
    return std::string::npos;
}

static std::string JsonGetStr(const std::string& json, const std::string& key) {
    size_t p = FindJsonKeyPos(json, key);
    if (p == std::string::npos) return "";
    while (p + 1 < json.size() && (json[p + 1] == ' ' || json[p + 1] == '\t')) ++p;
    if (p + 1 >= json.size() || json[p + 1] != '"') return "";
    size_t i = p + 2;
    std::string out;
    while (i < json.size()) {
        char c = json[i++];
        if (c == '"') break;
        if (c == '\\' && i < json.size()) {
            char e = json[i++];
            if (e == '"' || e == '\\' || e == '/') out += e;
            else if (e == 'n') out += '\n';
            else if (e == 'r') out += '\r';
            else if (e == 't') out += '\t';
            else if (e == 'u' && i + 4 <= json.size()) {
                unsigned int cp = (unsigned int)strtoul(json.substr(i, 4).c_str(), nullptr, 16);
                i += 4;
                if (cp < 0x80) out += (char)cp;
                else if (cp < 0x800) { out += (char)(0xC0 | (cp >> 6)); out += (char)(0x80 | (cp & 0x3F)); }
                else { out += (char)(0xE0 | (cp >> 12)); out += (char)(0x80 | ((cp >> 6) & 0x3F)); out += (char)(0x80 | (cp & 0x3F)); }
            }
            else out += e;
        } else {
            out += c;
        }
    }
    return out;
}

static bool JsonHasTrue(const std::string& json, const std::string& key) {
    size_t p = FindJsonKeyPos(json, key);
    if (p == std::string::npos) return false;
    while (p + 1 < json.size() && (json[p + 1] == ' ' || json[p + 1] == '\t')) ++p;
    return json.compare(p + 1, 4, "true") == 0;
}

static int CompareSemverStr(const std::string& a, const std::string& b) {
    auto norm = [](const std::string& s) -> const char* {
        size_t i = 0;
        while (i < s.size() && (s[i] == 'v' || s[i] == 'V' || s[i] == ' ')) ++i;
        return s.c_str() + i;
    };
    int pa[3] = {0,0,0}, pb[3] = {0,0,0};
    sscanf(norm(a), "%d.%d.%d", &pa[0], &pa[1], &pa[2]);
    sscanf(norm(b), "%d.%d.%d", &pb[0], &pb[1], &pb[2]);
    for (int i = 0; i < 3; ++i) {
        if (pa[i] != pb[i]) return pa[i] > pb[i] ? 1 : -1;
    }
    return 0;
}

static std::string NowIsoLocal() {
    SYSTEMTIME st{};
    GetLocalTime(&st);
    char buf[32];
    snprintf(buf, sizeof(buf), "%04u-%02u-%02u %02u:%02u:%02u",
        st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
    return buf;
}

static std::string NowCompactStamp() {
    SYSTEMTIME st{};
    GetLocalTime(&st);
    char buf[32];
    snprintf(buf, sizeof(buf), "%04u%02u%02u-%02u%02u%02u",
        st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond);
    return buf;
}

static bool FileExistsW(const std::wstring& p) {
    DWORD a = GetFileAttributesW(p.c_str());
    return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
}

static bool DirExistsW(const std::wstring& p) {
    DWORD a = GetFileAttributesW(p.c_str());
    return a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY);
}

static ULONGLONG GetFileSizeWPath(const std::wstring& p) {
    WIN32_FILE_ATTRIBUTE_DATA fad{};
    if (!GetFileAttributesExW(p.c_str(), GetFileExInfoStandard, &fad)) return 0;
    ULARGE_INTEGER ui{};
    ui.LowPart = fad.nFileSizeLow;
    ui.HighPart = fad.nFileSizeHigh;
    return ui.QuadPart;
}

static void EnsureDirRecursive(const std::wstring& dir) {
    for (size_t i = 0; i < dir.size(); ++i) {
        if (dir[i] == L'\\' || dir[i] == L'/') {
            std::wstring sub = dir.substr(0, i);
            if (sub.size() > 2) CreateDirectoryW(sub.c_str(), nullptr);
        }
    }
    CreateDirectoryW(dir.c_str(), nullptr);
}

static std::string BaseNameUtf8(const std::string& p) {
    size_t s = p.find_last_of("\\/");
    return s == std::string::npos ? p : p.substr(s + 1);
}

static std::string DirNameUtf8(const std::string& p) {
    size_t s = p.find_last_of("\\/");
    return s == std::string::npos ? "" : p.substr(0, s);
}

static std::string DetectAppKeyFromPath(const std::string& p) {
    const auto dot = p.find_last_of('.');
    if (dot == std::string::npos) return {};
    std::string ext = p.substr(dot);
    for (auto& c : ext) c = (char)tolower((unsigned char)c);
    if (ext == ".docx" || ext == ".doc" || ext == ".odt" || ext == ".rtf" ||
        ext == ".txt" || ext == ".md" || ext == ".html" || ext == ".htm") return "word";
    if (ext == ".xlsx" || ext == ".xls" || ext == ".csv" || ext == ".tsv" || ext == ".ods" || ext == ".gridcraft") return "grid";
    if (ext == ".pptx" || ext == ".ppt" || ext == ".potx" || ext == ".ppsx" || ext == ".odp" || ext == ".deckcraft") return "deck";
    if (ext == ".pdf") return "pdf";
    return {};
}

static bool IsSupportedOfficeFile(const std::string& p) {
    return !DetectAppKeyFromPath(p).empty();
}

static std::string FormatFileTimeLocal(const FILETIME& ft) {
    FILETIME lft{};
    SYSTEMTIME st{};
    if (!FileTimeToLocalFileTime(&ft, &lft) || !FileTimeToSystemTime(&lft, &st)) return "";
    char buf[32];
    snprintf(buf, sizeof(buf), "%04u-%02u-%02u %02u:%02u", st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute);
    return buf;
}

static std::wstring SettingsIni() { return g_dataDir + L"\\settings.ini"; }

static std::string ReadSettingStr(const wchar_t* sec, const wchar_t* key, const wchar_t* defVal) {
    wchar_t buf[1024] = {};
    GetPrivateProfileStringW(sec, key, defVal, buf, 1024, SettingsIni().c_str());
    return WideToUtf8(buf);
}

static void WriteSettingStr(const wchar_t* sec, const wchar_t* key, const std::string& val) {
    WritePrivateProfileStringW(sec, key, Utf8ToWide(val).c_str(), SettingsIni().c_str());
}

static std::wstring GetBackupDirW() {
    std::string configured = ReadSettingStr(L"Backup", L"Dir", L"");
    if (!configured.empty()) return Utf8ToWide(configured);
    return g_dataDir + L"\\backups";
}

static std::wstring GetPluginsDirW() {
    std::wstring d = g_dataDir + L"\\plugins";
    EnsureDirRecursive(d);
    return d;
}

static bool IsValidPluginId(const std::string& id) {
    if (id.size() < 3 || id.size() > 64) return false;
    if (id.find("..") != std::string::npos) return false;
    for (unsigned char c : id) {
        if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '.' || c == '-' || c == '_')) return false;
    }
    return true;
}

static bool ReadWholeFileW(const std::wstring& path, std::string& out);
static std::string BuildPluginsJson() {
    std::wstring pdir = GetPluginsDirW();
    std::ostringstream ss;
    ss << "{\"pluginsDir\":\"" << JsonEsc(WideToUtf8(pdir)) << "\",\"plugins\":[";
    WIN32_FIND_DATAW fd{};
    HANDLE hf = FindFirstFileW((pdir + L"\\*").c_str(), &fd);
    bool first = true;
    if (hf != INVALID_HANDLE_VALUE) {
        do {
            if (!(fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) continue;
            if (wcscmp(fd.cFileName, L".") == 0 || wcscmp(fd.cFileName, L"..") == 0) continue;
            std::string id = WideToUtf8(fd.cFileName);
            if (!IsValidPluginId(id)) continue;
            std::wstring mpath = pdir + L"\\" + fd.cFileName + L"\\manifest.json";
            std::string raw;
            if (!ReadWholeFileW(mpath, raw)) continue;
            std::string name = JsonGetStr(raw, "name");
            if (name.empty()) name = id;
            std::string ver = JsonGetStr(raw, "version");
            if (ver.empty()) ver = "1.0.0";
            std::string author = JsonGetStr(raw, "author");
            if (author.empty()) author = "Community Developer";
            std::string desc = JsonGetStr(raw, "description");
            std::string cat = JsonGetStr(raw, "category");
            if (cat.empty()) cat = "Productivity";
            std::string perms = JsonGetStr(raw, "permissions");
            std::string source = JsonGetStr(raw, "source");
            if (source.empty()) source = "local";
            bool enabled = ReadSettingStr(L"Plugins", Utf8ToWide(id).c_str(), L"1") == "1";
            if (!first) ss << ",";
            first = false;
            ss << "{\"id\":\"" << JsonEsc(id)
               << "\",\"name\":\"" << JsonEsc(name)
               << "\",\"version\":\"" << JsonEsc(ver)
               << "\",\"author\":\"" << JsonEsc(author)
               << "\",\"description\":\"" << JsonEsc(desc)
               << "\",\"category\":\"" << JsonEsc(cat)
               << "\",\"permissions\":\"" << JsonEsc(perms)
               << "\",\"source\":\"" << JsonEsc(source)
               << "\",\"enabled\":" << (enabled ? "true" : "false") << "}";
        } while (FindNextFileW(hf, &fd));
        FindClose(hf);
    }
    ss << "]}";
    return ss.str();
}

static std::wstring FindModuleInBase(const std::wstring& base) {
    if (!DirExistsW(base)) return L"";
    if (FileExistsW(base + L"\\index.html")) return base;
    WIN32_FIND_DATAW fd;
    HANDLE h = FindFirstFileW((base + L"\\*").c_str(), &fd);
    if (h == INVALID_HANDLE_VALUE) return L"";
    std::wstring found;
    do {
        std::wstring n = fd.cFileName;
        if (n == L"." || n == L"..") continue;
        if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
            std::wstring cand = base + L"\\" + n;
            if (FileExistsW(cand + L"\\index.html")) { found = cand; break; }
        }
    } while (FindNextFileW(h, &fd));
    FindClose(h);
    return found;
}

static bool IsDirWritableW(const std::wstring& dir) {
    if (dir.empty()) return false;
    EnsureDirRecursive(dir);
    std::wstring probe = dir + L"\\.od_write_probe_" + std::to_wstring(GetCurrentProcessId());
    HANDLE h = CreateFileW(probe.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_TEMPORARY | FILE_FLAG_DELETE_ON_CLOSE, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    CloseHandle(h);
    return true;
}

static bool IsRunningInMsixContainer() {
    typedef LONG (WINAPI *PFN_GetCurrentPackageFullName)(UINT32*, PWSTR);
    static int cached = -1;
    if (cached >= 0) return cached == 1;
    HMODULE hk32 = GetModuleHandleW(L"kernel32.dll");
    auto pfn = hk32 ? reinterpret_cast<PFN_GetCurrentPackageFullName>(GetProcAddress(hk32, "GetCurrentPackageFullName")) : nullptr;
    if (!pfn) { cached = 0; return false; }
    UINT32 len = 0;
    LONG rc = pfn(&len, nullptr);
    cached = (rc == 122 || rc == 0) ? 1 : 0;
    return cached == 1;
}

static bool DetectAllUsersInstallW() {
    if (IsRunningInMsixContainer()) return false;
    HKEY hk = nullptr;
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\OpenDesk", 0, KEY_READ, &hk) == ERROR_SUCCESS) {
        RegCloseKey(hk);
        return true;
    }
    std::wstring low = g_exeDir;
    std::transform(low.begin(), low.end(), low.begin(), ::towlower);
    return low.find(L"\\program files") != std::wstring::npos;
}

static std::wstring GetModuleInstallRootDirW() {
    // Enterprise All-Users installs store engines in C:\ProgramData\OpenDesk\modules so EVERY Windows user shares one offline copy!
    if (g_isAllUsersInstall && !g_sharedModulesDir.empty() && IsDirWritableW(g_sharedModulesDir)) {
        return g_sharedModulesDir;
    }
    EnsureDirRecursive(g_modulesDir);
    return g_modulesDir;
}

static std::string ReadModuleVersionMarker(const std::wstring& modRootDir) {
    std::wstring vf = modRootDir + L"\\.opendesk-version";
    HANDLE hf = CreateFileW(vf.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return "";
    char buf[64] = {};
    DWORD rd = 0;
    bool ok = ReadFile(hf, buf, sizeof(buf) - 1, &rd, nullptr) != 0;
    CloseHandle(hf);
    if (!ok || rd == 0) return "";
    std::string s(buf, rd);
    while (!s.empty() && (s.back() == '\r' || s.back() == '\n' || s.back() == ' ')) s.pop_back();
    return s;
}

static void WriteModuleVersionMarker(const std::wstring& modRootDir, const char* ver) {
    if (!ver || !ver[0]) return;
    std::wstring vf = modRootDir + L"\\.opendesk-version";
    HANDLE hf = CreateFileW(vf.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf != INVALID_HANDLE_VALUE) {
        DWORD wr = 0;
        WriteFile(hf, ver, (DWORD)strlen(ver), &wr, nullptr);
        CloseHandle(hf);
    }
}

static std::wstring FindModuleIndexDir(int idx) {
    // 1. Check bundled offline module inside installer directory ($INSTDIR\modules\<key>) FIRST
    std::wstring bundled = FindModuleInBase(g_exeDir + L"\\modules\\" + MODULES[idx].keyW);
    if (!bundled.empty()) return bundled;
    // 2. Check machine-wide All-Users shared module store (C:\ProgramData\OpenDesk\modules\<key>)
    if (!g_sharedModulesDir.empty()) {
        std::wstring inShared = FindModuleInBase(g_sharedModulesDir + L"\\" + MODULES[idx].keyW);
        if (!inShared.empty()) return inShared;
    }
    // 3. Check active user data directory (%LOCALAPPDATA%\ArtOffice\modules\<key>)
    std::wstring inData = FindModuleInBase(g_modulesDir + L"\\" + MODULES[idx].keyW);
    if (!inData.empty()) return inData;
    return L"";
}

// --- Native Windows Default App / File Association Registry Manager ---
struct AssocGroup {
    const char* key;
    const char* name;
    const wchar_t* progId;
    const wchar_t* friendlyType;
    const wchar_t* appExe;
    const wchar_t* friendlyApp;
    const wchar_t* exts[6];
    int extCount;
};

static const AssocGroup ASSOC_GROUPS[4] = {
    { "word", "Word", L"OpenDesk.Word", L"OpenDesk Word Document", L"OpenDesk Word.exe", L"OpenDesk Word", { L".docx", L".doc", L".odt", L".rtf", L".txt", L".md" }, 6 },
    { "grid", "Excel", L"OpenDesk.Excel", L"OpenDesk Excel Spreadsheet", L"OpenDesk Excel.exe", L"OpenDesk Excel", { L".xlsx", L".xls", L".csv", L".ods", L".tsv", L".gridcraft" }, 6 },
    { "deck", "Presentation", L"OpenDesk.Presentation", L"OpenDesk Presentation", L"OpenDesk Presentation.exe", L"OpenDesk Presentation", { L".pptx", L".ppt", L".odp", L".potx", L".ppsx", L".deckcraft" }, 6 },
    { "pdf",  "PDF", L"OpenDesk.PDF", L"OpenDesk PDF Document", L"OpenDesk PDF.exe", L"OpenDesk PDF", { L".pdf", nullptr, nullptr, nullptr, nullptr, nullptr }, 1 }
};

static bool RegSetStrHKCU(const std::wstring& subKey, const wchar_t* valueName, const std::wstring& data) {
    HKEY hk = nullptr;
    if (RegCreateKeyExW(HKEY_CURRENT_USER, subKey.c_str(), 0, nullptr, 0, KEY_WRITE, nullptr, &hk, nullptr) != ERROR_SUCCESS) return false;
    LONG rc = RegSetValueExW(hk, valueName, 0, REG_SZ, (const BYTE*)data.c_str(), (DWORD)((data.size() + 1) * sizeof(wchar_t)));
    RegCloseKey(hk);
    return rc == ERROR_SUCCESS;
}

static std::wstring RegGetStrHKCU(const std::wstring& subKey, const wchar_t* valueName) {
    HKEY hk = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, subKey.c_str(), 0, KEY_READ, &hk) != ERROR_SUCCESS) return L"";
    wchar_t buf[512] = {};
    DWORD sz = sizeof(buf), type = 0;
    std::wstring out;
    if (RegQueryValueExW(hk, valueName, nullptr, &type, (LPBYTE)buf, &sz) == ERROR_SUCCESS && (type == REG_SZ || type == REG_EXPAND_SZ)) {
        out = buf;
    }
    RegCloseKey(hk);
    return out;
}

static void RegDelValHKCU(const std::wstring& subKey, const wchar_t* valueName) {
    HKEY hk = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, subKey.c_str(), 0, KEY_WRITE, &hk) == ERROR_SUCCESS) {
        RegDeleteValueW(hk, valueName);
        RegCloseKey(hk);
    }
}

static void RegisterModuleAssociations(const std::string& targetKey, bool enable) {
    if (IsRunningInMsixContainer()) {
        // Store MSIX file type associations are natively declared & managed in AppxManifest.xml
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, nullptr, nullptr);
        return;
    }
    wchar_t exePath[MAX_PATH] = {};
    GetModuleFileNameW(nullptr, exePath, MAX_PATH);
    std::wstring exeW(exePath);
    std::wstring cmdW = L"\"" + exeW + L"\" \"%1\"";
    std::wstring icoW = exeW + L",0";

    // Register OpenDesk in Windows Default Apps Capabilities
    RegSetStrHKCU(L"Software\\OpenDesk\\Capabilities", L"ApplicationName", L"OpenDesk");
    RegSetStrHKCU(L"Software\\OpenDesk\\Capabilities", L"ApplicationDescription", L"OpenDesk Enterprise Local-First Office Suite (Word, Excel, Presentation, PDF)");
    RegSetStrHKCU(L"Software\\RegisteredApplications", L"OpenDesk", L"Software\\OpenDesk\\Capabilities");

    // Per-app redirector EXEs (OpenDesk Word/Excel/Presentation/PDF.exe) live beside ArtOffice.exe in g_exeDir,
    // NOT in the downloaded modules directory.
    const std::wstring& instDir = g_exeDir;
    for (int i = 0; i < 4; ++i) {
        const auto& g = ASSOC_GROUPS[i];
        if (targetKey != "all" && targetKey != g.key) continue;
        std::wstring progKey = std::wstring(L"Software\\Classes\\") + g.progId;
        std::wstring appKey = std::wstring(L"Software\\Classes\\Applications\\") + g.appExe;
        std::wstring appExeFull = (!instDir.empty()) ? (instDir + L"\\" + g.appExe) : L"";
        std::wstring appCmdW = (appExeFull.empty() || !FileExistsW(appExeFull)) ? cmdW : (L"\"" + appExeFull + L"\" \"%1\"");
        std::wstring appIcoW = (appExeFull.empty() || !FileExistsW(appExeFull)) ? icoW : (appExeFull + L",0");

        if (enable) {
            RegSetStrHKCU(progKey, L"", g.friendlyType);
            RegSetStrHKCU(progKey + L"\\DefaultIcon", L"", appIcoW);
            RegSetStrHKCU(progKey + L"\\shell\\open\\command", L"", appCmdW);

            // Register per-app EXE in Windows "Open with" Applications list
            RegSetStrHKCU(appKey, L"FriendlyAppName", g.friendlyApp);
            RegSetStrHKCU(appKey + L"\\DefaultIcon", L"", appIcoW);
            RegSetStrHKCU(appKey + L"\\shell\\open\\command", L"", appCmdW);
            for (int e = 0; e < g.extCount; ++e) {
                std::wstring ext = g.exts[e];
                RegSetStrHKCU(L"Software\\Classes\\" + ext + L"\\OpenWithProgids", g.progId, L"");
                RegSetStrHKCU(appKey + L"\\SupportedTypes", ext.c_str(), L"");
                RegSetStrHKCU(L"Software\\Classes\\Applications\\OpenDesk.exe\\SupportedTypes", ext.c_str(), L"");
                RegSetStrHKCU(L"Software\\OpenDesk\\Capabilities\\FileAssociations", ext.c_str(), g.progId);
                RegSetStrHKCU(L"Software\\Classes\\" + ext, L"", g.progId);
            }
            RegSetStrHKCU(L"Software\\Classes\\Applications\\OpenDesk.exe", L"FriendlyAppName", L"OpenDesk Suite");
            RegSetStrHKCU(L"Software\\Classes\\Applications\\OpenDesk.exe\\DefaultIcon", L"", icoW);
            RegSetStrHKCU(L"Software\\Classes\\Applications\\OpenDesk.exe\\shell\\open\\command", L"", cmdW);
        } else {
            for (int e = 0; e < g.extCount; ++e) {
                std::wstring ext = g.exts[e];
                RegDelValHKCU(L"Software\\Classes\\" + ext + L"\\OpenWithProgids", g.progId);
                RegDelValHKCU(appKey + L"\\SupportedTypes", ext.c_str());
                RegDelValHKCU(L"Software\\OpenDesk\\Capabilities\\FileAssociations", ext.c_str());
                if (_wcsicmp(RegGetStrHKCU(L"Software\\Classes\\" + ext, L"").c_str(), g.progId) == 0) {
                    RegDelValHKCU(L"Software\\Classes\\" + ext, L"");
                }
            }
        }
    }
    SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, nullptr, nullptr);
    ShellExecuteW(nullptr, L"open", L"ie4uinit.exe", L"-show", nullptr, SW_HIDE);
}

static void SyncPerAppFileIconsOnStartup() {
    if (IsRunningInMsixContainer() || g_exeDir.empty()) return;
    bool changed = false;
    RegDelValHKCU(L"Software\\Classes\\ArtOffice.Document", L"");
    RegDeleteTreeW(HKEY_CURRENT_USER, L"Software\\Classes\\ArtOffice.Document");
    RegDeleteTreeW(HKEY_CURRENT_USER, L"Software\\Classes\\Applications\\ArtOffice.exe");

    for (int i = 0; i < 4; ++i) {
        const auto& g = ASSOC_GROUPS[i];
        std::wstring appExeFull = g_exeDir + L"\\" + g.appExe;
        if (!FileExistsW(appExeFull)) continue;
        std::wstring appIcoW = appExeFull + L",0";
        std::wstring appCmdW = L"\"" + appExeFull + L"\" \"%1\"";
        std::wstring progKey = std::wstring(L"Software\\Classes\\") + g.progId;
        std::wstring appKey  = std::wstring(L"Software\\Classes\\Applications\\") + g.appExe;

        if (RegGetStrHKCU(progKey + L"\\DefaultIcon", L"") != appIcoW) {
            RegSetStrHKCU(progKey, L"", g.friendlyType);
            RegSetStrHKCU(progKey + L"\\DefaultIcon", L"", appIcoW);
            RegSetStrHKCU(progKey + L"\\shell\\open\\command", L"", appCmdW);
            changed = true;
        }
        if (RegGetStrHKCU(appKey + L"\\DefaultIcon", L"") != appIcoW) {
            RegSetStrHKCU(appKey, L"FriendlyAppName", g.friendlyApp);
            RegSetStrHKCU(appKey + L"\\DefaultIcon", L"", appIcoW);
            RegSetStrHKCU(appKey + L"\\shell\\open\\command", L"", appCmdW);
            changed = true;
        }
        for (int e = 0; e < g.extCount; ++e) {
            std::wstring ext = g.exts[e];
            std::wstring curDef = RegGetStrHKCU(L"Software\\Classes\\" + ext, L"");
            if (curDef.find(L"ArtOffice") != std::wstring::npos ||
                curDef == L"Applications\\OpenDesk.exe" ||
                curDef == L"Applications\\ArtOffice.exe") {
                RegSetStrHKCU(L"Software\\Classes\\" + ext, L"", g.progId);
                changed = true;
            }
            RegDelValHKCU(L"Software\\Classes\\" + ext + L"\\OpenWithProgids", L"ArtOffice.Document");
        }
    }
    if (changed) {
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, nullptr, nullptr);
        ShellExecuteW(nullptr, L"open", L"ie4uinit.exe", L"-show", nullptr, SW_HIDE);
    }
}

static std::string BuildFileAssociationsJson() {
    std::ostringstream ss;
    ss << "{\"groups\":[";
    for (int i = 0; i < 4; ++i) {
        if (i > 0) ss << ",";
        const auto& g = ASSOC_GROUPS[i];
        std::wstring primaryExt = g.exts[0];
        std::wstring capVal = RegGetStrHKCU(L"Software\\OpenDesk\\Capabilities\\FileAssociations", primaryExt.c_str());
        bool registered = (_wcsicmp(capVal.c_str(), g.progId) == 0);
        std::wstring userChoice = RegGetStrHKCU(L"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\" + primaryExt + L"\\UserChoice", L"ProgId");
        std::wstring clsDef = RegGetStrHKCU(L"Software\\Classes\\" + primaryExt, L"");
        std::wstring effective = !userChoice.empty() ? userChoice : clsDef;
        bool isDefault = (_wcsicmp(effective.c_str(), g.progId) == 0) ||
                         (effective.find(L"OpenDesk") != std::wstring::npos) ||
                         (effective.find(L"ArtOffice") != std::wstring::npos);
        bool genericIconHandler = (_wcsicmp(effective.c_str(), L"ArtOffice.Document") == 0) ||
                                  (_wcsicmp(effective.c_str(), L"Applications\\ArtOffice.exe") == 0) ||
                                  (_wcsicmp(effective.c_str(), L"Applications\\OpenDesk.exe") == 0);

        ss << "{"
           << "\"key\":\"" << g.key << "\","
           << "\"name\":\"" << g.name << "\","
           << "\"progId\":\"" << JsonEsc(WideToUtf8(g.progId)) << "\","
           << "\"registered\":" << (registered ? "true" : "false") << ","
           << "\"isSystemDefault\":" << (isDefault ? "true" : "false") << ","
           << "\"genericIconHandler\":" << (genericIconHandler ? "true" : "false") << ","
           << "\"currentHandler\":\"" << JsonEsc(effective.empty() ? "Not assigned" : WideToUtf8(effective)) << "\","
           << "\"extensions\":[";
        for (int e = 0; e < g.extCount; ++e) {
            if (e > 0) ss << ",";
            ss << "\"" << JsonEsc(WideToUtf8(g.exts[e])) << "\"";
        }
        ss << "]}";
    }
    ss << "]}";
    return ss.str();
}

// --- Native BCrypt SHA-256 ---
static std::wstring ComputeSha256(const std::wstring& filePath) {
    BCRYPT_ALG_HANDLE hAlg = nullptr;
    BCRYPT_HASH_HANDLE hHash = nullptr;
    if (BCryptOpenAlgorithmProvider(&hAlg, BCRYPT_SHA256_ALGORITHM, nullptr, 0) != 0) return L"";
    DWORD objLen = 0, cb = 0;
    BCryptGetProperty(hAlg, BCRYPT_OBJECT_LENGTH, (PUCHAR)&objLen, sizeof(objLen), &cb, 0);
    std::vector<BYTE> obj(objLen);
    if (BCryptCreateHash(hAlg, &hHash, obj.data(), objLen, nullptr, 0, 0) != 0) {
        BCryptCloseAlgorithmProvider(hAlg, 0);
        return L"";
    }
    HANDLE hf = CreateFileW(filePath.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN, nullptr);
    if (hf == INVALID_HANDLE_VALUE) {
        BCryptDestroyHash(hHash); BCryptCloseAlgorithmProvider(hAlg, 0); return L"";
    }
    std::vector<BYTE> buf(65536);
    DWORD rd = 0;
    while (ReadFile(hf, buf.data(), (DWORD)buf.size(), &rd, nullptr) && rd > 0) {
        BCryptHashData(hHash, buf.data(), rd, 0);
    }
    CloseHandle(hf);
    BYTE digest[32] = {};
    BCryptFinishHash(hHash, digest, 32, 0);
    BCryptDestroyHash(hHash);
    BCryptCloseAlgorithmProvider(hAlg, 0);
    std::wostringstream ss;
    for (int i = 0; i < 32; ++i) ss << std::hex << std::setw(2) << std::setfill(L'0') << (int)digest[i];
    return ss.str();
}

static bool ComputeSha256Bytes(const BYTE* data, size_t len, BYTE outDigest[32]) {
    BCRYPT_ALG_HANDLE hAlg = nullptr;
    BCRYPT_HASH_HANDLE hHash = nullptr;
    if (BCryptOpenAlgorithmProvider(&hAlg, BCRYPT_SHA256_ALGORITHM, nullptr, 0) != 0) return false;
    DWORD objLen = 0, cb = 0;
    BCryptGetProperty(hAlg, BCRYPT_OBJECT_LENGTH, (PUCHAR)&objLen, sizeof(objLen), &cb, 0);
    std::vector<BYTE> obj(objLen);
    bool ok = false;
    if (BCryptCreateHash(hAlg, &hHash, obj.data(), objLen, nullptr, 0, 0) == 0) {
        if (len > 0) BCryptHashData(hHash, (PUCHAR)data, (ULONG)len, 0);
        if (BCryptFinishHash(hHash, outDigest, 32, 0) == 0) ok = true;
        BCryptDestroyHash(hHash);
    }
    BCryptCloseAlgorithmProvider(hAlg, 0);
    return ok;
}

static std::string Base64EncodeBytes(const BYTE* data, size_t len) {
    static const char* b64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string out;
    out.reserve(((len + 2) / 3) * 4);
    for (size_t i = 0; i < len; i += 3) {
        unsigned int v = (unsigned int)data[i] << 16;
        if (i + 1 < len) v |= (unsigned int)data[i + 1] << 8;
        if (i + 2 < len) v |= (unsigned int)data[i + 2];
        out.push_back(b64[(v >> 18) & 63]);
        out.push_back(b64[(v >> 12) & 63]);
        out.push_back(i + 1 < len ? b64[(v >> 6) & 63] : '=');
        out.push_back(i + 2 < len ? b64[v & 63] : '=');
    }
    return out;
}

static std::string ComputeSha384Base64(const BYTE* data, size_t len) {
    BCRYPT_ALG_HANDLE hAlg = nullptr;
    BCRYPT_HASH_HANDLE hHash = nullptr;
    if (BCryptOpenAlgorithmProvider(&hAlg, BCRYPT_SHA384_ALGORITHM, nullptr, 0) != 0) return "";
    DWORD objLen = 0, cb = 0;
    BCryptGetProperty(hAlg, BCRYPT_OBJECT_LENGTH, (PUCHAR)&objLen, sizeof(objLen), &cb, 0);
    std::vector<BYTE> obj(objLen);
    BYTE digest[48] = {};
    bool ok = false;
    if (BCryptCreateHash(hAlg, &hHash, obj.data(), objLen, nullptr, 0, 0) == 0) {
        if (len > 0) BCryptHashData(hHash, (PUCHAR)data, (ULONG)len, 0);
        if (BCryptFinishHash(hHash, digest, 48, 0) == 0) ok = true;
        BCryptDestroyHash(hHash);
    }
    BCryptCloseAlgorithmProvider(hAlg, 0);
    return ok ? Base64EncodeBytes(digest, 48) : "";
}

static bool ReadWholeFileBytes(const std::wstring& path, std::string& out) {
    HANDLE hf = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER sz{};
    if (!GetFileSizeEx(hf, &sz) || sz.QuadPart <= 0 || sz.QuadPart > 256 * 1024 * 1024) {
        CloseHandle(hf);
        return false;
    }
    out.resize((size_t)sz.QuadPart);
    size_t off = 0;
    while (off < out.size()) {
        DWORD chunk = (DWORD)std::min<size_t>(1048576, out.size() - off);
        DWORD rd = 0;
        if (!ReadFile(hf, &out[off], chunk, &rd, nullptr) || rd == 0) break;
        off += rd;
    }
    CloseHandle(hf);
    return off == out.size();
}

static bool PatchWasmBrandStrings(std::string& wasm) {
    if (wasm.size() < 8 || wasm.compare(0, 8, "\0asm\x01\0\0\0", 8) != 0) return false;
    static const char* preserve[] = {
        "PdfCraftParentResources", "/GridCraftArabic", "/PdfCraftOCR",
        "WordCraft_20_", "GridCraft_20_", "DeckCraft_20_", "PdfCraft_20_"
    };
    struct Rule { const char* oldStr; const char* newStr; size_t len; };
    static const Rule rules[] = {
        { "ArtCraft",  "OpenDesk",  8 },
        { "PdfCraft",  "OpenDesk",  8 },
        { "WordCraft", "OpenDesk ", 9 },
        { "GridCraft", "OpenDesk ", 9 },
        { "DeckCraft", "OpenDesk ", 9 },
        { "OpenSheet", "OpenDesk ", 9 },
        { "OpenSlide", "OpenDesk ", 9 }
    };
    bool modified = false;
    for (const auto& r : rules) {
        size_t pos = 0;
        while ((pos = wasm.find(r.oldStr, pos)) != std::string::npos) {
            bool skip = false;
            for (const char* p : preserve) {
                size_t plen = strlen(p);
                size_t wStart = pos >= plen ? pos - plen + 1 : 0;
                size_t wEnd = std::min(wasm.size(), pos + plen);
                if (wasm.find(p, wStart) < wEnd) { skip = true; break; }
            }
            unsigned char prevB = pos > 0 ? (unsigned char)wasm[pos - 1] : 0;
            unsigned char nextB = pos + r.len < wasm.size() ? (unsigned char)wasm[pos + r.len] : 0;
            if (!skip && prevB != '/' && prevB != '_' && nextB != '_') {
                wasm.replace(pos, r.len, r.newStr, r.len);
                modified = true;
            }
            pos += r.len;
        }
    }
    return modified;
}

static bool WriteFileAtomicW(const std::wstring& targetPath, const char* data, size_t len, std::string& errOut);

static std::wstring EnsureModuleBrandCleanDir(int idx, const std::wstring& root) {
    static const wchar_t* MARKER = L"\\.opendesk-rebrand-v447";
    if (FileExistsW(root + MARKER)) return root;
    std::wstring cleanFallback = g_dataDir + L"\\modules-clean\\" + MODULES[idx].keyW;
    if (FileExistsW(cleanFallback + MARKER)) return cleanFallback;

    EnterCriticalSection(&g_lock);
    if (FileExistsW(root + MARKER)) { LeaveCriticalSection(&g_lock); return root; }
    if (FileExistsW(cleanFallback + MARKER)) { LeaveCriticalSection(&g_lock); return cleanFallback; }

    std::wstring dest = IsDirWritableW(root) ? root : cleanFallback;
    EnsureDirRecursive(dest);

    std::string html;
    bool htmlLoaded = ReadWholeFileBytes(root + L"\\index.html", html);
    WIN32_FIND_DATAW fd{};
    HANDLE hFind = FindFirstFileW((root + L"\\*_bg.wasm").c_str(), &fd);
    if (hFind != INVALID_HANDLE_VALUE) {
        do {
            if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) continue;
            std::wstring wname = fd.cFileName;
            std::string wasm;
            if (!ReadWholeFileBytes(root + L"\\" + wname, wasm)) continue;
            bool changed = PatchWasmBrandStrings(wasm);
            if (changed || dest != root) {
                std::string wErr;
                WriteFileAtomicW(dest + L"\\" + wname, wasm.data(), wasm.size(), wErr);
                if (changed && htmlLoaded) {
                    std::string sri = ComputeSha384Base64((const BYTE*)wasm.data(), wasm.size());
                    if (!sri.empty()) {
                        std::string wnameUtf8 = WideToUtf8(wname);
                        size_t ref = html.find(wnameUtf8);
                        if (ref != std::string::npos) {
                            size_t intPos = html.find("integrity=\"sha384-", ref);
                            size_t lineEnd = html.find('>', ref);
                            if (intPos != std::string::npos && (lineEnd == std::string::npos || intPos < lineEnd)) {
                                size_t qStart = intPos + 18;
                                size_t qEnd = html.find('"', qStart);
                                if (qEnd != std::string::npos) {
                                    html.replace(qStart, qEnd - qStart, sri);
                                }
                            }
                        }
                    }
                }
            }
        } while (FindNextFileW(hFind, &fd));
        FindClose(hFind);
    }
    if (htmlLoaded) {
        for (const auto& pair : std::vector<std::pair<std::string, std::string>>{
            {"WordCraft", "OpenDesk"}, {"GridCraft", "OpenDesk"}, {"DeckCraft", "OpenDesk"}, {"PdfCraft", "OpenDesk"},
            {"OpenSheet", "OpenDesk"}, {"OpenSlide", "OpenDesk"}
        }) {
            size_t p = 0;
            while ((p = html.find(pair.first, p)) != std::string::npos) {
                if (p > 0 && html[p - 1] == '/') { p += pair.first.size(); continue; }
                html.replace(p, pair.first.size(), pair.second);
                p += pair.second.size();
            }
        }
        std::string hErr;
        WriteFileAtomicW(dest + L"\\index.html", html.data(), html.size(), hErr);
    }
    std::string mErr;
    WriteFileAtomicW(dest + MARKER, "1", 1, mErr);
    LeaveCriticalSection(&g_lock);
    return dest;
}

// Local pre-upload stream encryption (SHA-256 CTR keystream derived from user's local secret + random 16B salt)
// Format: "AOE1" (4B) + salt (16B) + ciphertext (NB) + SHA-256 MAC(key||salt||ciphertext) (32B)
static std::string EncryptLocalPayload(const std::string& plain, const std::string& secret) {
    BYTE salt[16] = {};
    BCryptGenRandom(nullptr, salt, 16, BCRYPT_USE_SYSTEM_PREFERRED_RNG);
    std::string out;
    out.reserve(4 + 16 + plain.size() + 32);
    out.append("AOE1", 4);
    out.append((const char*)salt, 16);

    BYTE keyMat[32] = {};
    ComputeSha256Bytes((const BYTE*)secret.data(), secret.size(), keyMat);

    std::string ct(plain.size(), '\0');
    DWORD ctr = 0;
    size_t pos = 0;
    while (pos < plain.size()) {
        BYTE blkIn[32 + 16 + 4];
        memcpy(blkIn, keyMat, 32);
        memcpy(blkIn + 32, salt, 16);
        memcpy(blkIn + 48, &ctr, 4);
        BYTE ks[32] = {};
        ComputeSha256Bytes(blkIn, sizeof(blkIn), ks);
        size_t take = std::min<size_t>(32, plain.size() - pos);
        for (size_t i = 0; i < take; ++i) ct[pos + i] = (char)((unsigned char)plain[pos + i] ^ ks[i]);
        pos += take;
        ++ctr;
    }
    out.append(ct);

    std::string macIn;
    macIn.reserve(32 + 16 + ct.size());
    macIn.append((const char*)keyMat, 32);
    macIn.append((const char*)salt, 16);
    macIn.append(ct);
    BYTE mac[32] = {};
    ComputeSha256Bytes((const BYTE*)macIn.data(), macIn.size(), mac);
    out.append((const char*)mac, 32);
    return out;
}

static bool DecryptLocalPayload(const std::string& blob, const std::string& secret, std::string& plainOut) {
    if (blob.size() < 52 || blob.compare(0, 4, "AOE1") != 0) {
        plainOut = blob; // Unencrypted fallback if uploaded with encryption off
        return true;
    }
    const BYTE* salt = (const BYTE*)blob.data() + 4;
    size_t ctLen = blob.size() - 52;
    const char* ct = blob.data() + 20;
    const BYTE* macGiven = (const BYTE*)blob.data() + 20 + ctLen;

    BYTE keyMat[32] = {};
    ComputeSha256Bytes((const BYTE*)secret.data(), secret.size(), keyMat);

    std::string macIn;
    macIn.reserve(32 + 16 + ctLen);
    macIn.append((const char*)keyMat, 32);
    macIn.append((const char*)salt, 16);
    macIn.append(ct, ctLen);
    BYTE macCalc[32] = {};
    ComputeSha256Bytes((const BYTE*)macIn.data(), macIn.size(), macCalc);
    if (memcmp(macCalc, macGiven, 32) != 0) return false;

    plainOut.resize(ctLen);
    DWORD ctr = 0;
    size_t pos = 0;
    while (pos < ctLen) {
        BYTE blkIn[32 + 16 + 4];
        memcpy(blkIn, keyMat, 32);
        memcpy(blkIn + 32, salt, 16);
        memcpy(blkIn + 48, &ctr, 4);
        BYTE ks[32] = {};
        ComputeSha256Bytes(blkIn, sizeof(blkIn), ks);
        size_t take = std::min<size_t>(32, ctLen - pos);
        for (size_t i = 0; i < take; ++i) plainOut[pos + i] = (char)((unsigned char)ct[pos + i] ^ ks[i]);
        pos += take;
        ++ctr;
    }
    return true;
}

static void RemoveDirRecursiveW(const std::wstring& dir) {
    if (!DirExistsW(dir)) return;
    WIN32_FIND_DATAW fd;
    HANDLE h = FindFirstFileW((dir + L"\\*").c_str(), &fd);
    if (h != INVALID_HANDLE_VALUE) {
        do {
            std::wstring n = fd.cFileName;
            if (n == L"." || n == L"..") continue;
            std::wstring full = dir + L"\\" + n;
            if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) RemoveDirRecursiveW(full);
            else DeleteFileW(full.c_str());
        } while (FindNextFileW(h, &fd));
        FindClose(h);
    }
    RemoveDirectoryW(dir.c_str());
}

static bool ReadWholeFileW(const std::wstring& path, std::string& out) {
    HANDLE hf = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return false;
    LARGE_INTEGER sz{}; GetFileSizeEx(hf, &sz);
    if (sz.QuadPart > 134217728LL) { CloseHandle(hf); return false; }
    out.resize((size_t)sz.QuadPart);
    size_t pos = 0;
    while (pos < out.size()) {
        DWORD rd = 0;
        DWORD chunk = (DWORD)std::min<size_t>(out.size() - pos, 1048576);
        if (!ReadFile(hf, &out[pos], chunk, &rd, nullptr) || rd == 0) break;
        pos += rd;
    }
    out.resize(pos);
    CloseHandle(hf);
    return true;
}

// --- Atomic File Write Helper ---
static bool WriteFileAtomicW(const std::wstring& targetPath, const char* data, size_t len, std::string& errOut) {
    size_t slash = targetPath.find_last_of(L"\\/");
    if (slash != std::wstring::npos) EnsureDirRecursive(targetPath.substr(0, slash));
    static volatile LONG s_tmpSeq = 0;
    LONG tseq = InterlockedIncrement(&s_tmpSeq);
    std::wstring tmpPath = targetPath + L".odtmp." + std::to_wstring(GetCurrentProcessId()) + L"." + std::to_wstring(tseq);
    HANDLE hf = CreateFileW(tmpPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) {
        DWORD le = GetLastError();
        errOut = "Cannot open file for writing (Win32 error " + std::to_string(le) + " — check permissions or if file is locked)";
        return false;
    }
    size_t written = 0;
    while (written < len) {
        DWORD chunk = (DWORD)std::min<size_t>(len - written, 1048576);
        DWORD wr = 0;
        if (!WriteFile(hf, data + written, chunk, &wr, nullptr) || wr != chunk) {
            DWORD le = GetLastError();
            CloseHandle(hf);
            DeleteFileW(tmpPath.c_str());
            errOut = "Disk write failed (Win32 error " + std::to_string(le) + ")";
            return false;
        }
        written += wr;
    }
    FlushFileBuffers(hf);
    CloseHandle(hf);
    if (!MoveFileExW(tmpPath.c_str(), targetPath.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        DWORD le = GetLastError();
        DeleteFileW(tmpPath.c_str());
        errOut = "Atomic file replace failed (Win32 error " + std::to_string(le) + " — file may be locked by another program)";
        return false;
    }
    return true;
}

// --- Persisted Recent & Pinned Documents (recent.tsv) ---
static std::wstring RecentFilePath() { return g_dataDir + L"\\recent.tsv"; }

static std::vector<RecentItem> LoadRecentUnlocked() {
    std::vector<RecentItem> items;
    HANDLE hf = CreateFileW(RecentFilePath().c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return items;
    LARGE_INTEGER sz{}; GetFileSizeEx(hf, &sz);
    std::string content((size_t)std::min<LONGLONG>(sz.QuadPart, 4194304), '\0');
    DWORD rd = 0;
    if (!content.empty()) ReadFile(hf, &content[0], (DWORD)content.size(), &rd, nullptr);
    CloseHandle(hf);
    content.resize(rd);

    std::istringstream iss(content);
    std::string line;
    while (std::getline(iss, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (line.empty()) continue;
        std::vector<std::string> cols;
        size_t pos = 0;
        for (int c = 0; c < 4; ++c) {
            size_t tab = line.find('\t', pos);
            if (tab == std::string::npos) break;
            cols.push_back(line.substr(pos, tab - pos));
            pos = tab + 1;
        }
        if (cols.size() == 4) {
            RecentItem it;
            it.pinned = (cols[0] == "1");
            it.appKey = cols[1];
            it.size = _strtoui64(cols[2].c_str(), nullptr, 10);
            it.modifiedIso = cols[3];
            it.path = line.substr(pos);
            if (!it.path.empty()) items.push_back(it);
        }
    }
    return items;
}

static void SaveRecentUnlocked(const std::vector<RecentItem>& items) {
    std::ostringstream oss;
    for (const auto& it : items) {
        oss << (it.pinned ? "1" : "0") << "\t" << SanitizeTsvField(it.appKey) << "\t"
            << it.size << "\t" << SanitizeTsvField(it.modifiedIso) << "\t" << SanitizeTsvField(it.path) << "\n";
    }
    std::string s = oss.str();
    std::string err;
    WriteFileAtomicW(RecentFilePath(), s.data(), s.size(), err);
}

static void TouchRecentDocument(const std::string& pathUtf8, const std::string& appKeyOverride = "") {
    std::string cleanPath = SanitizeTsvField(pathUtf8);
    if (!IsSupportedOfficeFile(cleanPath)) return;
    std::wstring pw = Utf8ToWide(cleanPath);
    if (!FileExistsW(pw)) return;
    ULONGLONG fsz = GetFileSizeWPath(pw);
    std::string appKey = appKeyOverride.empty() ? DetectAppKeyFromPath(cleanPath) : appKeyOverride;
    std::string now = NowIsoLocal();

    EnterCriticalSection(&g_lock);
    auto items = LoadRecentUnlocked();
    // Skip redundant atomic disk rewrite when the exact top item hasn't changed size
    if (!items.empty() && _stricmp(items[0].path.c_str(), cleanPath.c_str()) == 0 && items[0].size == fsz) {
        items[0].modifiedIso = now;
        LeaveCriticalSection(&g_lock);
        return;
    }
    bool wasPinned = false;
    std::vector<RecentItem> next;
    for (const auto& it : items) {
        if (_stricmp(it.path.c_str(), cleanPath.c_str()) == 0) {
            wasPinned = it.pinned;
        } else {
            next.push_back(it);
        }
    }
    RecentItem cur;
    cur.pinned = wasPinned;
    cur.appKey = appKey;
    cur.size = fsz;
    cur.modifiedIso = now;
    cur.path = cleanPath;
    next.insert(next.begin(), cur);
    if (next.size() > 80) next.resize(80);
    SaveRecentUnlocked(next);
    LeaveCriticalSection(&g_lock);
}

// --- Real Local Backup & Restore Engine (backups-index.tsv) ---
static std::wstring BackupsIndexPath() { return g_dataDir + L"\\backups-index.tsv"; }

static std::vector<BackupEntry> LoadBackupsUnlocked() {
    std::vector<BackupEntry> out;
    HANDLE hf = CreateFileW(BackupsIndexPath().c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return out;
    LARGE_INTEGER sz{}; GetFileSizeEx(hf, &sz);
    std::string content((size_t)std::min<LONGLONG>(sz.QuadPart, 4194304), '\0');
    DWORD rd = 0;
    if (!content.empty()) ReadFile(hf, &content[0], (DWORD)content.size(), &rd, nullptr);
    CloseHandle(hf);
    content.resize(rd);

    std::istringstream iss(content);
    std::string line;
    while (std::getline(iss, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (line.empty()) continue;
        std::vector<std::string> cols;
        size_t pos = 0;
        for (int c = 0; c < 6; ++c) {
            size_t tab = line.find('\t', pos);
            if (tab == std::string::npos) break;
            cols.push_back(line.substr(pos, tab - pos));
            pos = tab + 1;
        }
        if (cols.size() == 6) {
            BackupEntry be;
            be.id = cols[0];
            be.timestamp = cols[1];
            be.appKey = cols[2];
            be.size = _strtoui64(cols[3].c_str(), nullptr, 10);
            be.sha256 = cols[4];
            be.origPath = cols[5];
            be.backupPath = line.substr(pos);
            if (FileExistsW(Utf8ToWide(be.backupPath))) out.push_back(be);
        }
    }
    return out;
}

static void SaveBackupsUnlocked(const std::vector<BackupEntry>& entries) {
    std::ostringstream oss;
    for (const auto& b : entries) {
        oss << SanitizeTsvField(b.id) << "\t" << SanitizeTsvField(b.timestamp) << "\t" << SanitizeTsvField(b.appKey) << "\t"
            << b.size << "\t" << SanitizeTsvField(b.sha256) << "\t" << SanitizeTsvField(b.origPath) << "\t" << SanitizeTsvField(b.backupPath) << "\n";
    }
    std::string s = oss.str();
    std::string err;
    WriteFileAtomicW(BackupsIndexPath(), s.data(), s.size(), err);
}

static bool CreateBackupSnapshot(const std::string& srcPathUtf8, std::string& errOut) {
    std::wstring srcW = Utf8ToWide(srcPathUtf8);
    if (!FileExistsW(srcW)) { errOut = "Source file not found on disk"; return false; }

    std::wstring bdir = GetBackupDirW();
    EnsureDirRecursive(bdir);

    std::string base = BaseNameUtf8(srcPathUtf8);
    std::string stamp = NowCompactStamp();
    static volatile LONG s_seq = 0;
    LONG seq = InterlockedIncrement(&s_seq);
    std::string id = stamp + "_" + std::to_string(seq);
    std::wstring destW = bdir + L"\\" + Utf8ToWide(id + "_" + base);

    if (!CopyFileW(srcW.c_str(), destW.c_str(), FALSE)) {
        errOut = "CopyFile failed when creating backup snapshot";
        return false;
    }

    BackupEntry be;
    be.id = id;
    be.timestamp = NowIsoLocal();
    be.appKey = DetectAppKeyFromPath(srcPathUtf8);
    be.size = GetFileSizeWPath(destW);
    be.sha256 = WideToUtf8(ComputeSha256(destW));
    be.origPath = srcPathUtf8;
    be.backupPath = WideToUtf8(destW);

    int maxKeep = std::max(5, std::min(500, atoi(ReadSettingStr(L"Backup", L"Retention", L"100").c_str())));
    EnterCriticalSection(&g_lock);
    auto entries = LoadBackupsUnlocked();
    entries.insert(entries.begin(), be);
    while ((int)entries.size() > maxKeep) {
        DeleteFileW(Utf8ToWide(entries.back().backupPath).c_str());
        entries.pop_back();
    }
    SaveBackupsUnlocked(entries);
    LeaveCriticalSection(&g_lock);

    WriteSettingStr(L"Backup", L"LastBackupAt", be.timestamp);
    return true;
}

// --- Modern Native Windows 10/11 COM Shell Dialogs (IFileOpenDialog / IFileSaveDialog) ---
// Dispatched synchronously onto the main STA UI thread (parented to g_mainWnd) whenever the native
// WebView2 window is active so dialogs ALWAYS open in foreground, properly centered, with ComCtl32 v6.
static void SetDialogInitialFolder(IFileDialog* pfd, const std::wstring& dir) {
    if (!dir.empty() && DirExistsW(dir)) {
        IShellItem* pFolder = nullptr;
        if (SUCCEEDED(SHCreateItemFromParsingName(dir.c_str(), nullptr, IID_PPV_ARGS(&pFolder))) && pFolder) {
            pfd->SetFolder(pFolder);
            pFolder->Release();
        }
    }
}

static void SetDialogDefaultFolder(IFileDialog* pfd, const std::wstring& dir) {
    if (!dir.empty() && DirExistsW(dir)) {
        IShellItem* pFolder = nullptr;
        if (SUCCEEDED(SHCreateItemFromParsingName(dir.c_str(), nullptr, IID_PPV_ARGS(&pFolder))) && pFolder) {
            pfd->SetDefaultFolder(pFolder);
            pFolder->Release();
        }
    }
}

static bool ShowOpenFileDialogDirectW(HWND owner, std::wstring& outPath) {
    HRESULT hr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    bool ok = false;
    bool triedCom = false;
    IFileOpenDialog* pfd = nullptr;
    if (SUCCEEDED(CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&pfd))) && pfd) {
        triedCom = true;
        DWORD opts = 0;
        pfd->GetOptions(&opts);
        // Clear FOS_PICKFOLDERS, FOS_FILEMUSTEXIST, FOS_STRICTFILETYPES, and FOS_OKBUTTONNEEDSINTERACTION (0x200000)
        // and set FOS_NOVALIDATE so Windows Shell never blanks/disables the Open button when selecting
        // cloud-backed (OneDrive Files On-Demand) or reparse-point files; OpenDesk validates & hydrates on read.
        const DWORD clearMask = FOS_PICKFOLDERS | FOS_FILEMUSTEXIST | FOS_STRICTFILETYPES | 0x00200000u;
        pfd->SetOptions((opts & ~clearMask) | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR | FOS_NOVALIDATE);
        pfd->SetTitle(L"Open File — OpenDesk");
        pfd->SetOkButtonLabel(L"Open");
        static const COMDLG_FILTERSPEC filters[] = {
            { L"All Supported Office Files", L"*.docx;*.doc;*.odt;*.rtf;*.txt;*.md;*.html;*.htm;*.xlsx;*.xls;*.csv;*.tsv;*.ods;*.gridcraft;*.pptx;*.ppt;*.odp;*.potx;*.ppsx;*.deckcraft;*.pdf" },
            { L"Word Documents (*.docx;*.doc;*.odt;*.rtf;*.txt)", L"*.docx;*.doc;*.odt;*.rtf;*.txt;*.md;*.html;*.htm" },
            { L"Excel Spreadsheets (*.xlsx;*.xls;*.csv;*.ods)", L"*.xlsx;*.xls;*.csv;*.tsv;*.ods;*.gridcraft" },
            { L"Presentations (*.pptx;*.ppt;*.odp;*.potx;*.ppsx;*.deckcraft)", L"*.pptx;*.ppt;*.odp;*.potx;*.ppsx;*.deckcraft" },
            { L"PDF Documents (*.pdf)", L"*.pdf" },
            { L"All Files (*.*)", L"*.*" }
        };
        pfd->SetFileTypes(6, filters);
        pfd->SetFileTypeIndex(1);
        std::wstring initDir = Utf8ToWide(ReadSettingStr(L"Storage", L"DefaultSaveDir", g_defaultDocsDir.c_str()));
        SetDialogDefaultFolder(pfd, DirExistsW(initDir) ? initDir : g_defaultDocsDir);
        LogLine("Opening native file dialog (IFileOpenDialog)");
        HRESULT showHr = pfd->Show(owner);
        if (SUCCEEDED(showHr)) {
            IShellItem* psi = nullptr;
            if (SUCCEEDED(pfd->GetResult(&psi)) && psi) {
                PWSTR pszPath = nullptr;
                if (SUCCEEDED(psi->GetDisplayName(SIGDN_FILESYSPATH, &pszPath)) && pszPath) {
                    outPath = pszPath;
                    CoTaskMemFree(pszPath);
                    ok = true;
                    LogLine(std::string("IFileOpenDialog selected: ") + WideToUtf8(outPath));
                }
                psi->Release();
            }
        } else if (showHr == HRESULT_FROM_WIN32(ERROR_CANCELLED)) {
            LogLine("IFileOpenDialog cancelled by user");
        } else {
            char hbuf[96]; snprintf(hbuf, sizeof(hbuf), "IFileOpenDialog::Show failed hr=0x%08lX — falling back to GetOpenFileNameW", (unsigned long)showHr);
            LogLine(hbuf);
            triedCom = false;
        }
        pfd->Release();
    }
    if (!triedCom && !ok) {
        wchar_t buf[MAX_PATH * 4] = {};
        OPENFILENAMEW ofn{};
        ofn.lStructSize = sizeof(ofn);
        ofn.hwndOwner = owner;
        ofn.lpstrFilter =
            L"All Supported Office Files\0*.docx;*.doc;*.odt;*.rtf;*.txt;*.md;*.html;*.htm;*.xlsx;*.xls;*.csv;*.tsv;*.ods;*.gridcraft;*.pptx;*.ppt;*.odp;*.potx;*.ppsx;*.deckcraft;*.pdf\0"
            L"Word Documents (*.docx;*.doc;*.odt;*.rtf;*.txt)\0*.docx;*.doc;*.odt;*.rtf;*.txt;*.md;*.html;*.htm\0"
            L"Excel Spreadsheets (*.xlsx;*.xls;*.csv;*.tsv;*.ods)\0*.xlsx;*.xls;*.csv;*.tsv;*.ods;*.gridcraft\0"
            L"Presentations (*.pptx;*.ppt;*.odp;*.potx;*.ppsx;*.deckcraft)\0*.pptx;*.ppt;*.odp;*.potx;*.ppsx;*.deckcraft\0"
            L"PDF Documents (*.pdf)\0*.pdf\0"
            L"All Files (*.*)\0*.*\0";
        ofn.nFilterIndex = 1;
        ofn.lpstrFile = buf;
        ofn.nMaxFile = MAX_PATH * 4;
        std::wstring initDir = Utf8ToWide(ReadSettingStr(L"Storage", L"DefaultSaveDir", g_defaultDocsDir.c_str()));
        std::wstring activeInitDir = DirExistsW(initDir) ? initDir : g_defaultDocsDir;
        if (!activeInitDir.empty() && DirExistsW(activeInitDir)) {
            ofn.lpstrInitialDir = activeInitDir.c_str();
        }
        ofn.lpstrTitle = L"Open File — OpenDesk";
        ofn.Flags = OFN_EXPLORER | OFN_NOVALIDATE | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_HIDEREADONLY;
        LogLine("Opening native file dialog (GetOpenFileNameW fallback)");
        if (GetOpenFileNameW(&ofn)) {
            outPath = buf;
            ok = true;
            LogLine(std::string("GetOpenFileNameW selected: ") + WideToUtf8(outPath));
        } else {
            DWORD cdErr = CommDlgExtendedError();
            if (cdErr != 0) {
                std::ostringstream oss;
                oss << "GetOpenFileNameW failed with CommDlgExtendedError=0x" << std::hex << cdErr;
                LogLine(oss.str());
            } else {
                LogLine("GetOpenFileNameW cancelled by user");
            }
        }
    }
    if (SUCCEEDED(hr)) CoUninitialize();
    return ok;
}

static bool ShowSaveFileDialogDirectW(HWND owner, const std::wstring& suggestedName, const std::string& appKey, std::wstring& outPath) {
    HRESULT hr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    bool ok = false;
    IFileSaveDialog* pfd = nullptr;
    if (SUCCEEDED(CoCreateInstance(CLSID_FileSaveDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&pfd))) && pfd) {
        DWORD opts = 0;
        pfd->GetOptions(&opts);
        pfd->SetOptions(opts | FOS_FORCEFILESYSTEM | FOS_OVERWRITEPROMPT | FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR);
        pfd->SetTitle(L"Save / Export File — OpenDesk");
        // The engine has already serialized these bytes. Changing the dialog
        // filter cannot convert them to another format.
        const auto dot = suggestedName.find_last_of(L'.');
        std::wstring ext = dot == std::wstring::npos ? L"" : suggestedName.substr(dot + 1);
        if (ext.empty() || ext.size() > 16 ||
            ext.find_first_not_of(L"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") != std::wstring::npos) {
            ext = appKey == "grid" ? L"xlsx" : appKey == "deck" ? L"pptx" : appKey == "pdf" ? L"pdf" : L"docx";
        }
        const std::wstring pattern = L"*." + ext;
        const std::wstring label = L"Current format (" + pattern + L")";
        const COMDLG_FILTERSPEC filter{label.c_str(), pattern.c_str()};
        pfd->SetFileTypes(1, &filter);
        pfd->SetDefaultExtension(ext.c_str());
        if (!suggestedName.empty()) pfd->SetFileName(suggestedName.c_str());
        std::wstring initDir = Utf8ToWide(ReadSettingStr(L"Storage", L"DefaultSaveDir", g_defaultDocsDir.c_str()));
        SetDialogInitialFolder(pfd, DirExistsW(initDir) ? initDir : g_defaultDocsDir);
        if (SUCCEEDED(pfd->Show(owner))) {
            IShellItem* psi = nullptr;
            if (SUCCEEDED(pfd->GetResult(&psi)) && psi) {
                PWSTR pszPath = nullptr;
                if (SUCCEEDED(psi->GetDisplayName(SIGDN_FILESYSPATH, &pszPath)) && pszPath) {
                    outPath = pszPath;
                    CoTaskMemFree(pszPath);
                    ok = true;
                }
                psi->Release();
            }
        }
        pfd->Release();
    }
    if (SUCCEEDED(hr)) CoUninitialize();
    return ok;
}

static bool ShowOpenPluginDialogDirectW(HWND owner, std::wstring& outPath) {
    HRESULT hr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    bool ok = false;
    IFileOpenDialog* pfd = nullptr;
    if (SUCCEEDED(CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&pfd))) && pfd) {
        DWORD opts = 0; pfd->GetOptions(&opts);
        pfd->SetOptions((opts & ~(FOS_PICKFOLDERS | FOS_FILEMUSTEXIST | 0x00200000u)) | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR | FOS_NOVALIDATE);
        pfd->SetTitle(L"Install OpenDesk Extension Package (.odext / .json)");
        pfd->SetOkButtonLabel(L"Install");
        static const COMDLG_FILTERSPEC filters[] = {
            { L"OpenDesk Extension Package (*.odext;*.json)", L"*.odext;*.json" },
            { L"All Files (*.*)", L"*.*" }
        };
        pfd->SetFileTypes(2, filters);
        pfd->SetFileTypeIndex(1);
        if (SUCCEEDED(pfd->Show(owner))) {
            IShellItem* psi = nullptr;
            if (SUCCEEDED(pfd->GetResult(&psi)) && psi) {
                PWSTR pszPath = nullptr;
                if (SUCCEEDED(psi->GetDisplayName(SIGDN_FILESYSPATH, &pszPath)) && pszPath) {
                    outPath = pszPath; CoTaskMemFree(pszPath); ok = true;
                }
                psi->Release();
            }
        }
        pfd->Release();
    }
    if (SUCCEEDED(hr)) CoUninitialize();
    return ok;
}

static bool ShowFolderDialogDirectW(HWND owner, const wchar_t* title, std::wstring& outDir) {
    HRESULT hr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    bool ok = false;
    IFileOpenDialog* pfd = nullptr;
    if (SUCCEEDED(CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&pfd))) && pfd) {
        DWORD opts = 0;
        pfd->GetOptions(&opts);
        pfd->SetOptions(opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST);
        if (title) pfd->SetTitle(title);
        if (SUCCEEDED(pfd->Show(owner))) {
            IShellItem* psi = nullptr;
            if (SUCCEEDED(pfd->GetResult(&psi)) && psi) {
                PWSTR pszPath = nullptr;
                if (SUCCEEDED(psi->GetDisplayName(SIGDN_FILESYSPATH, &pszPath)) && pszPath) {
                    outDir = pszPath;
                    CoTaskMemFree(pszPath);
                    ok = true;
                }
                psi->Release();
            }
        }
        pfd->Release();
    }
    if (SUCCEEDED(hr)) CoUninitialize();
    return ok;
}

// IMPORTANT: Always dispatch modal Win32/COM shell dialogs via PostMessageW + Event (NEVER SendMessageW)!
// Inter-thread SendMessageW sets InSendMessage()==TRUE on the UI thread, which causes Windows COM/Explorer
// shell calls inside GetOpenFileNameW / IFileOpenDialog to fail with RPC_E_CANTCALLOUT_ININPUTSYNCCALL
// (0x8001010D) and leave the dialog's "Open" button disabled or unresponsive after selecting a file.
static bool DispatchUiDialog(UiDialogRequest& req) {
    if (g_mainWnd && IsWindow(g_mainWnd)) {
        req.doneEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
        if (req.doneEvent) {
            if (PostMessageW(g_mainWnd, WM_APP_RUN_DIALOG, (WPARAM)&req, 0)) {
                WaitForSingleObject(req.doneEvent, INFINITE);
                CloseHandle(req.doneEvent);
                req.doneEvent = nullptr;
                return req.ok;
            }
            CloseHandle(req.doneEvent);
            req.doneEvent = nullptr;
        }
    }
    if (req.kind == 1) req.ok = ShowOpenFileDialogDirectW(nullptr, req.resultPath);
    else if (req.kind == 2) req.ok = ShowSaveFileDialogDirectW(nullptr, req.suggestedName, req.appKey, req.resultPath);
    else if (req.kind == 3) req.ok = ShowFolderDialogDirectW(nullptr, req.title.c_str(), req.resultPath);
    else if (req.kind == 4) req.ok = ShowOpenPluginDialogDirectW(nullptr, req.resultPath);
    return req.ok;
}

static bool ShowOpenPluginDialogW(std::wstring& outPath) {
    UiDialogRequest req{}; req.kind = 4;
    if (DispatchUiDialog(req)) { outPath = req.resultPath; return true; }
    return false;
}

static bool ShowOpenFileDialogW(std::wstring& outPath) {
    UiDialogRequest req{}; req.kind = 1;
    if (DispatchUiDialog(req)) {
        outPath = req.resultPath;
        return true;
    }
    return false;
}

static bool ShowSaveFileDialogW(const std::wstring& suggestedName, const std::string& appKey, std::wstring& outPath) {
    UiDialogRequest req{}; req.kind = 2; req.suggestedName = suggestedName; req.appKey = appKey;
    if (DispatchUiDialog(req)) {
        outPath = req.resultPath;
        return true;
    }
    return false;
}

static bool ShowFolderDialogW(const wchar_t* title, std::wstring& outDir) {
    UiDialogRequest req{}; req.kind = 3; req.title = title ? title : L"Select Folder";
    if (DispatchUiDialog(req)) {
        outDir = req.resultPath;
        return true;
    }
    return false;
}

// --- Native WinHTTP Streaming Downloader ---
static bool WinHttpDownload(int taskIdx, const std::wstring& url, const std::wstring& destPath, std::string& errOut) {
    URL_COMPONENTS uc{}; uc.dwStructSize = sizeof(uc);
    wchar_t host[256] = {}, pathBuf[2048] = {};
    uc.lpszHostName = host; uc.dwHostNameLength = 256;
    uc.lpszUrlPath = pathBuf; uc.dwUrlPathLength = 2048;
    if (!WinHttpCrackUrl(url.c_str(), 0, 0, &uc)) { errOut = "Invalid URL"; return false; }

    HINTERNET hS = WinHttpOpen(L"OpenDesk/4.4.1", WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, nullptr, nullptr, 0);
    if (!hS) { errOut = "WinHttpOpen failed"; return false; }
    WinHttpSetTimeouts(hS, 15000, 30000, 60000, 180000);
#ifndef WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP
#define WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP 1
#endif
    DWORD rp = WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP;
    WinHttpSetOption(hS, WINHTTP_OPTION_REDIRECT_POLICY, &rp, sizeof(rp));
    DWORD tlsProts = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2 | 0x00002000 /* TLS 1.3 */;
    WinHttpSetOption(hS, WINHTTP_OPTION_SECURE_PROTOCOLS, &tlsProts, sizeof(tlsProts));

    HINTERNET hC = WinHttpConnect(hS, host, uc.nPort, 0);
    DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
    HINTERNET hR = hC ? WinHttpOpenRequest(hC, L"GET", pathBuf, nullptr, nullptr, nullptr, flags) : nullptr;

    bool ok = false;
    if (hR && WinHttpSendRequest(hR, nullptr, 0, nullptr, 0, 0, 0) && WinHttpReceiveResponse(hR, nullptr)) {
        DWORD sc = 0, scSz = sizeof(sc);
        WinHttpQueryHeaders(hR, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &sc, &scSz, nullptr);
        if (sc < 200 || sc >= 300) {
            errOut = "HTTP " + std::to_string(sc);
        } else {
            wchar_t clBuf[64] = {}; DWORD clSz = sizeof(clBuf);
            ULONGLONG total = 0;
            if (WinHttpQueryHeaders(hR, WINHTTP_QUERY_CONTENT_LENGTH, nullptr, clBuf, &clSz, nullptr)) {
                total = _wcstoui64(clBuf, nullptr, 10);
            }
            HANDLE hf = CreateFileW(destPath.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
            if (hf == INVALID_HANDLE_VALUE) {
                errOut = "Could not create temp download file";
            } else {
                std::vector<BYTE> buf(65536);
                ULONGLONG done = 0;
                auto t0 = std::chrono::steady_clock::now();
                auto last = t0;
                bool ioOk = true;
                while (true) {
                    if (taskIdx >= 0 && InterlockedCompareExchange(&g_cancelFlags[taskIdx], 0, 0) != 0) {
                        errOut = "Cancelled by user"; ioOk = false; break;
                    }
                    DWORD avail = 0;
                    if (!WinHttpQueryDataAvailable(hR, &avail)) { errOut = "Connection lost"; ioOk = false; break; }
                    if (avail == 0) break;
                    DWORD toRead = std::min<DWORD>(avail, (DWORD)buf.size());
                    DWORD rd = 0;
                    if (!WinHttpReadData(hR, buf.data(), toRead, &rd)) { errOut = "Read failed"; ioOk = false; break; }
                    DWORD wr = 0;
                    if (!WriteFile(hf, buf.data(), rd, &wr, nullptr) || wr != rd) { errOut = "Disk write failed"; ioOk = false; break; }
                    done += wr;

                    if (taskIdx >= 0) {
                        auto now = std::chrono::steady_clock::now();
                        if (std::chrono::duration_cast<std::chrono::milliseconds>(now - last).count() >= 180) {
                            last = now;
                            double sec = std::max(0.1, std::chrono::duration<double>(now - t0).count());
                            EnterCriticalSection(&g_lock);
                            g_tasks[taskIdx].downloadedMB = (double)done / 1048576.0;
                            g_tasks[taskIdx].totalMB      = total > 0 ? (double)total / 1048576.0 : MODULES[taskIdx].sizeMB;
                            g_tasks[taskIdx].speedMBs     = g_tasks[taskIdx].downloadedMB / sec;
                            g_tasks[taskIdx].percent      = total > 0 ? (int)((done * 90) / total) : 45;
                            char m[160];
                            snprintf(m, sizeof(m), "Downloading %s (%.1f / %.1f MB · %.1f MB/s)",
                                MODULES[taskIdx].name, g_tasks[taskIdx].downloadedMB, g_tasks[taskIdx].totalMB, g_tasks[taskIdx].speedMBs);
                            g_tasks[taskIdx].message = m;
                            LeaveCriticalSection(&g_lock);
                        }
                    }
                }
                CloseHandle(hf);
                ok = ioOk;
                if (!ok) DeleteFileW(destPath.c_str());
            }
        }
    } else {
        errOut = "Network unreachable";
    }
    if (hR) WinHttpCloseHandle(hR);
    if (hC) WinHttpCloseHandle(hC);
    WinHttpCloseHandle(hS);
    return ok;
}

static bool WinHttpGetText(const std::wstring& url, std::string& out) {
    URL_COMPONENTS uc{}; uc.dwStructSize = sizeof(uc);
    wchar_t host[256] = {}, pathBuf[2048] = {};
    uc.lpszHostName = host; uc.dwHostNameLength = 256;
    uc.lpszUrlPath = pathBuf; uc.dwUrlPathLength = 2048;
    if (!WinHttpCrackUrl(url.c_str(), 0, 0, &uc)) return false;
    HINTERNET hS = WinHttpOpen(L"OpenDesk/4.4.1", WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, nullptr, nullptr, 0);
    if (!hS) return false;
    WinHttpSetTimeouts(hS, 10000, 15000, 15000, 30000);
    DWORD rp = WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP;
    WinHttpSetOption(hS, WINHTTP_OPTION_REDIRECT_POLICY, &rp, sizeof(rp));
    DWORD tlsProts = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2 | 0x00002000 /* TLS 1.3 */;
    WinHttpSetOption(hS, WINHTTP_OPTION_SECURE_PROTOCOLS, &tlsProts, sizeof(tlsProts));
    HINTERNET hC = WinHttpConnect(hS, host, uc.nPort, 0);
    DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
    HINTERNET hR = hC ? WinHttpOpenRequest(hC, L"GET", pathBuf, nullptr, nullptr, nullptr, flags) : nullptr;
    bool ok = false;
    if (hR && WinHttpSendRequest(hR, nullptr, 0, nullptr, 0, 0, 0) && WinHttpReceiveResponse(hR, nullptr)) {
        DWORD sc = 0, sz = sizeof(sc);
        WinHttpQueryHeaders(hR, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &sc, &sz, nullptr);
        if (sc == 200) {
            out.clear();
            DWORD avail = 0;
            while (WinHttpQueryDataAvailable(hR, &avail) && avail > 0) {
                std::string chunk(avail, '\0');
                DWORD rd = 0;
                if (WinHttpReadData(hR, &chunk[0], avail, &rd) && rd > 0) out.append(chunk.data(), rd);
            }
            ok = true;
        }
    }
    if (hR) WinHttpCloseHandle(hR);
    if (hC) WinHttpCloseHandle(hC);
    WinHttpCloseHandle(hS);
    return ok;
}

static bool FetchLatestVersionManifest(std::string& outJson) {
    if (WinHttpGetText(SELF_UPDATE_URL, outJson) && !JsonGetStr(outJson, "version").empty()) {
        return true;
    }
    // Fallback if /releases/latest points to a partial/APK-only release missing version.json:
    // scan recent GitHub Releases for the newest asset ending in /version.json.
    std::string apiJson;
    if (!WinHttpGetText(L"https://api.github.com/repos/Harsh-singh-9326/opendesk/releases?per_page=10", apiJson)) {
        return false;
    }
    size_t pos = 0;
    while (pos < apiJson.size()) {
        size_t hit = apiJson.find("/version.json\"", pos);
        if (hit == std::string::npos) break;
        size_t start = apiJson.rfind("https://", hit);
        if (start != std::string::npos && hit - start < 260) {
            std::string url = apiJson.substr(start, hit - start + 13);
            if (WinHttpGetText(Utf8ToWide(url), outJson) && !JsonGetStr(outJson, "version").empty()) {
                return true;
            }
        }
        pos = hit + 14;
    }
    return false;
}

static DWORD WINAPI LauncherIconsSyncProc(LPVOID) {
    if (IsRunningInMsixContainer() || g_exeDir.empty()) return 0;
    if (ReadSettingStr(L"Privacy", L"OfflineMode", L"0") == "1") return 0;
    if (!IsDirWritableW(g_exeDir)) return 0;
    std::string json;
    if (!FetchLatestVersionManifest(json)) return 0;
    struct { const char* urlKey; const char* shaKey; const wchar_t* destName; } items[5] = {
        { "suiteExeUrl", "suiteExeSha256", L"OpenDesk.exe" },
        { "wordExeUrl",  "wordExeSha256",  L"OpenDesk Word.exe" },
        { "gridExeUrl",  "gridExeSha256",  L"OpenDesk Excel.exe" },
        { "deckExeUrl",  "deckExeSha256",  L"OpenDesk Presentation.exe" },
        { "pdfExeUrl",   "pdfExeSha256",   L"OpenDesk PDF.exe" }
    };
    bool anyUpdated = false;
    for (const auto& it : items) {
        std::string url = JsonGetStr(json, it.urlKey);
        std::string sha = JsonGetStr(json, it.shaKey);
        if (url.rfind("https://", 0) != 0 || sha.empty()) continue;
        std::wstring dst = g_exeDir + L"\\" + it.destName;
        if (FileExistsW(dst) && _wcsicmp(ComputeSha256(dst).c_str(), Utf8ToWide(sha).c_str()) == 0) {
            continue;
        }
        std::wstring tmp = dst + L".tmp";
        DeleteFileW(tmp.c_str());
        std::string err;
        if (WinHttpDownload(-1, Utf8ToWide(url), tmp, err) &&
            _wcsicmp(ComputeSha256(tmp).c_str(), Utf8ToWide(sha).c_str()) == 0) {
            if (MoveFileExW(tmp.c_str(), dst.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
                anyUpdated = true;
            } else {
                DeleteFileW(tmp.c_str());
            }
        } else {
            DeleteFileW(tmp.c_str());
        }
    }
    WriteSettingStr(L"UI", L"LauncherIconsVer", APP_VERSION_A);
    if (anyUpdated) {
        SyncPerAppFileIconsOnStartup();
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, nullptr, nullptr);
        ShellExecuteW(nullptr, L"open", L"ie4uinit.exe", L"-show", nullptr, SW_HIDE);
    }
    return 0;
}

static int ReadSessionPort() {
    if (g_dataDir.empty()) return SERVER_PORT_DEFAULT;
    std::wstring pf = g_dataDir + L"\\session.port";
    HANDLE hf = CreateFileW(pf.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return SERVER_PORT_DEFAULT;
    char buf[32] = {};
    DWORD rd = 0;
    bool ok = ReadFile(hf, buf, sizeof(buf) - 1, &rd, nullptr) != 0;
    CloseHandle(hf);
    if (!ok || rd == 0) return SERVER_PORT_DEFAULT;
    int p = atoi(buf);
    return (p >= SERVER_PORT_DEFAULT && p <= SERVER_PORT_MAX) ? p : SERVER_PORT_DEFAULT;
}

static void WriteSessionPort(int port) {
    if (g_dataDir.empty()) return;
    std::wstring pf = g_dataDir + L"\\session.port";
    HANDLE hf = CreateFileW(pf.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf != INVALID_HANDLE_VALUE) {
        std::string s = std::to_string(port);
        DWORD wr = 0;
        WriteFile(hf, s.data(), (DWORD)s.size(), &wr, nullptr);
        CloseHandle(hf);
    }
}

static std::string ReadSessionToken() {
    if (g_dataDir.empty()) return "";
    std::wstring tf = g_dataDir + L"\\session.token";
    HANDLE hf = CreateFileW(tf.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf == INVALID_HANDLE_VALUE) return "";
    char buf[128] = {};
    DWORD rd = 0;
    bool ok = ReadFile(hf, buf, sizeof(buf) - 1, &rd, nullptr) != 0;
    CloseHandle(hf);
    return ok ? std::string(buf, rd) : "";
}

static void WriteSessionToken(const std::string& tok) {
    if (g_dataDir.empty() || tok.empty()) return;
    std::wstring tf = g_dataDir + L"\\session.token";
    HANDLE hf = CreateFileW(tf.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (hf != INVALID_HANDLE_VALUE) {
        DWORD wr = 0;
        WriteFile(hf, tok.data(), (DWORD)tok.size(), &wr, nullptr);
        CloseHandle(hf);
    }
}

static bool ConstantTimeEq(const std::string& a, const std::string& b) {
    if (a.size() != b.size() || a.empty()) return false;
    unsigned char diff = 0;
    for (size_t i = 0; i < a.size(); ++i) diff |= (unsigned char)a[i] ^ (unsigned char)b[i];
    return diff == 0;
}

static std::string GenerateHexToken256() {
    BYTE raw[32] = {};
    BCryptGenRandom(nullptr, raw, sizeof(raw), BCRYPT_USE_SYSTEM_PREFERRED_RNG);
    static const char* hx = "0123456789abcdef";
    std::string out;
    out.reserve(64);
    for (BYTE b : raw) { out += hx[b >> 4]; out += hx[b & 15]; }
    return out;
}

static void WinHttpPostJsonLocal(const wchar_t* path, const std::string& body, int port = 0) {
    if (port <= 0) port = g_serverPort;
    std::string tok = g_apiToken.empty() ? ReadSessionToken() : g_apiToken;
    HINTERNET hS = WinHttpOpen(L"OpenDesk/4.4.3", WINHTTP_ACCESS_TYPE_NO_PROXY, nullptr, nullptr, 0);
    if (!hS) return;
    HINTERNET hC = WinHttpConnect(hS, L"127.0.0.1", (INTERNET_PORT)port, 0);
    HINTERNET hR = hC ? WinHttpOpenRequest(hC, L"POST", path, nullptr, nullptr, nullptr, 0) : nullptr;
    if (hR) {
        std::wstring hdr = L"Content-Type: application/json\r\n";
        if (!tok.empty()) hdr += L"X-OpenDesk-Token: " + Utf8ToWide(tok) + L"\r\n";
        if (WinHttpSendRequest(hR, hdr.c_str(), (DWORD)hdr.size(), (LPVOID)body.data(), (DWORD)body.size(), (DWORD)body.size(), 0)) {
            WinHttpReceiveResponse(hR, nullptr);
        }
        WinHttpCloseHandle(hR);
    }
    if (hC) WinHttpCloseHandle(hC);
    WinHttpCloseHandle(hS);
}

static bool WinHttpRequestEx(
    const std::wstring& method,
    const std::wstring& fullUrl,
    const std::string& body,
    const std::wstring& contentType,
    const std::wstring& authBearer,
    DWORD& statusOut,
    std::string& respOut
) {
    statusOut = 0;
    respOut.clear();
    URL_COMPONENTS uc{}; uc.dwStructSize = sizeof(uc);
    wchar_t host[256] = {}, pathBuf[2048] = {};
    uc.lpszHostName = host; uc.dwHostNameLength = 256;
    uc.lpszUrlPath = pathBuf; uc.dwUrlPathLength = 2048;
    if (!WinHttpCrackUrl(fullUrl.c_str(), 0, 0, &uc)) return false;

    HINTERNET hS = WinHttpOpen(L"OpenDesk/4.6.2", WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, nullptr, nullptr, 0);
    if (!hS) return false;
    HINTERNET hC = WinHttpConnect(hS, host, uc.nPort, 0);
    DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
    HINTERNET hR = hC ? WinHttpOpenRequest(hC, method.c_str(), pathBuf, nullptr, nullptr, nullptr, flags) : nullptr;
    bool ok = false;
    if (hR) {
        std::wstring hdrs;
        if (!contentType.empty()) hdrs += L"Content-Type: " + contentType + L"\r\n";
        if (!authBearer.empty()) hdrs += L"Authorization: Bearer " + authBearer + L"\r\n";
        LPVOID payload = body.empty() ? WINHTTP_NO_REQUEST_DATA : (LPVOID)body.data();
        DWORD len = (DWORD)body.size();
        if (WinHttpSendRequest(hR, hdrs.empty() ? WINHTTP_NO_ADDITIONAL_HEADERS : hdrs.c_str(),
            hdrs.empty() ? 0 : (DWORD)hdrs.size(), payload, len, len, 0) &&
            WinHttpReceiveResponse(hR, nullptr)) {
            DWORD sz = sizeof(statusOut);
            WinHttpQueryHeaders(hR, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &statusOut, &sz, nullptr);
            DWORD avail = 0;
            while (WinHttpQueryDataAvailable(hR, &avail) && avail > 0) {
                std::string chunk(avail, '\0');
                DWORD rd = 0;
                if (WinHttpReadData(hR, &chunk[0], avail, &rd) && rd > 0) respOut.append(chunk.data(), rd);
            }
            ok = true;
        }
        WinHttpCloseHandle(hR);
    }
    if (hC) WinHttpCloseHandle(hC);
    WinHttpCloseHandle(hS);
    return ok;
}

static bool ExtractZipNative(const std::wstring& zipPath, const std::wstring& destDir) {
    EnsureDirRecursive(destDir);
    wchar_t sysDir[MAX_PATH] = {};
    UINT slen = GetSystemDirectoryW(sysDir, MAX_PATH);
    std::wstring tarExe = (slen > 0 && slen < MAX_PATH) ? (std::wstring(sysDir) + L"\\tar.exe") : L"tar.exe";
    std::wstring cmd = L"\"" + tarExe + L"\" -xf \"" + zipPath + L"\" -C \"" + destDir + L"\"";
    STARTUPINFOW si{}; si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    std::vector<wchar_t> buf(cmd.begin(), cmd.end()); buf.push_back(0);
    if (!CreateProcessW(nullptr, buf.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi)) return false;
    WaitForSingleObject(pi.hProcess, INFINITE);
    DWORD code = 1; GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
    return code == 0;
}

static DWORD WINAPI ModuleInstallWorker(LPVOID param) {
    int idx = (int)(INT_PTR)param;
    const auto& mod = MODULES[idx];
    std::wstring staging = g_dataDir + L"\\.staging";
    EnsureDirRecursive(staging);
    std::wstring zipPath = staging + L"\\" + mod.keyW + L"-web.zip";

    std::string err;
    const wchar_t* mirrors[3] = { mod.webUrl, mod.webUrlFallback, mod.webUrlMirror };
    bool downloaded = false;
    for (int m = 0; m < 3; m++) {
        if (!mirrors[m] || !mirrors[m][0]) continue;
        if (idx >= 0 && InterlockedCompareExchange(&g_cancelFlags[idx], 0, 0) != 0) {
            err = "Cancelled by user";
            break;
        }
        err.clear();
        if (WinHttpDownload(idx, mirrors[m], zipPath, err)) {
            downloaded = true;
            break;
        }
        LogLine(std::string("Mirror ") + std::to_string(m + 1) + " failed for " + mod.key + ": " + err);
    }
    if (!downloaded) {
        EnterCriticalSection(&g_lock);
        g_tasks[idx].phase = "error";
        g_tasks[idx].message = std::string(mod.name) + " download failed: " + err;
        LeaveCriticalSection(&g_lock);
        return 0;
    }

    EnterCriticalSection(&g_lock);
    g_tasks[idx].phase = "verifying";
    g_tasks[idx].percent = 93;
    g_tasks[idx].message = std::string("Verifying SHA-256 signature for ") + mod.name + "...";
    LeaveCriticalSection(&g_lock);

    std::wstring sha = ComputeSha256(zipPath);
    if (_wcsicmp(sha.c_str(), mod.webSha256) != 0) {
        DeleteFileW(zipPath.c_str());
        EnterCriticalSection(&g_lock);
        g_tasks[idx].phase = "error";
        g_tasks[idx].message = std::string("SHA-256 verification failed for ") + mod.name + ". Click Retry.";
        LeaveCriticalSection(&g_lock);
        return 0;
    }

    EnterCriticalSection(&g_lock);
    g_tasks[idx].phase = "extracting";
    g_tasks[idx].percent = 96;
    g_tasks[idx].message = std::string("Installing ") + mod.name + " into OpenDesk...";
    LeaveCriticalSection(&g_lock);

    std::wstring installRoot = GetModuleInstallRootDirW();
    std::wstring destDir = installRoot + L"\\" + mod.keyW;
    RemoveDirRecursiveW(destDir);
    if (!ExtractZipNative(zipPath, destDir)) {
        DeleteFileW(zipPath.c_str());
        EnterCriticalSection(&g_lock);
        g_tasks[idx].phase = "error";
        g_tasks[idx].message = std::string("Extraction failed for ") + mod.name;
        LeaveCriticalSection(&g_lock);
        return 0;
    }
    DeleteFileW(zipPath.c_str());
    WriteModuleVersionMarker(destDir, mod.version);
    WriteSettingStr(L"Modules", mod.keyW, mod.version);

    EnterCriticalSection(&g_lock);
    g_tasks[idx].phase = "installed";
    g_tasks[idx].percent = 100;
    g_tasks[idx].message = std::string(mod.name) + " v" + mod.version + " ready inside OpenDesk!";
    LeaveCriticalSection(&g_lock);
    return 0;
}

static void TriggerModuleInstall(int idx) {
    EnterCriticalSection(&g_lock);
    if (g_tasks[idx].phase == "downloading" || g_tasks[idx].phase == "verifying" || g_tasks[idx].phase == "extracting") {
        LeaveCriticalSection(&g_lock);
        return;
    }
    InterlockedExchange(&g_cancelFlags[idx], 0);
    g_tasks[idx].phase = "downloading";
    g_tasks[idx].percent = 2;
    g_tasks[idx].downloadedMB = 0;
    g_tasks[idx].totalMB = MODULES[idx].sizeMB;
    g_tasks[idx].speedMBs = 0;
    g_tasks[idx].message = std::string("Connecting to download ") + MODULES[idx].name + "...";
    LeaveCriticalSection(&g_lock);

    HANDLE ht = CreateThread(nullptr, 0, ModuleInstallWorker, (LPVOID)(INT_PTR)idx, 0, nullptr);
    if (ht) CloseHandle(ht);
}

// --- HTTP Response Helpers ---
static bool SendAll(SOCKET s, const char* data, size_t len) {
    size_t sent = 0;
    while (sent < len) {
        int r = send(s, data + sent, (int)std::min<size_t>(len - sent, 2097152), 0);
        if (r <= 0) return false;
        sent += (size_t)r;
    }
    return true;
}

static void SendHttp(SOCKET s, int code, const char* statusText, const char* ctype, const std::string& body, const char* extraHdr = "") {
    std::ostringstream hdr;
    hdr << "HTTP/1.1 " << code << " " << statusText << "\r\n"
        << "Content-Type: " << ctype << "\r\n"
        << "Content-Length: " << body.size() << "\r\n"
        << "X-Content-Type-Options: nosniff\r\n"
        << "Connection: close\r\n"
        << extraHdr
        << "\r\n";
    std::string h = hdr.str();
    SendAll(s, h.data(), h.size());
    if (!body.empty()) SendAll(s, body.data(), body.size());
}

static const char* MimeForPath(const std::wstring& p) {
    size_t d = p.find_last_of(L'.');
    if (d == std::wstring::npos) return "application/octet-stream";
    std::wstring ext = p.substr(d);
    for (auto& c : ext) c = (wchar_t)towlower(c);
    if (ext == L".html") return "text/html; charset=utf-8";
    if (ext == L".js" || ext == L".mjs") return "text/javascript; charset=utf-8";
    if (ext == L".css") return "text/css; charset=utf-8";
    if (ext == L".json") return "application/json; charset=utf-8";
    if (ext == L".wasm") return "application/wasm";
    if (ext == L".svg") return "image/svg+xml";
    if (ext == L".ico") return "image/x-icon";
    if (ext == L".png") return "image/png";
    if (ext == L".woff2") return "font/woff2";
    return "application/octet-stream";
}

static bool IsCloudProviderWin32Err(DWORD err) {
    // 362=ERROR_CLOUD_FILE_PROVIDER_NOT_RUNNING, 365=ERROR_CLOUD_FILE_NETWORK_UNAVAILABLE,
    // 380=ERROR_CLOUD_FILE_REQUEST_CANCELED, 390=ERROR_CLOUD_FILE_ACCESS_DENIED,
    // 396=ERROR_CLOUD_FILE_UNSUCCESSFUL, 1920=ERROR_CANT_ACCESS_FILE
    return err == 362 || err == 365 || err == 380 || err == 390 || err == 396 || err == 1920;
}

static void SendStreamFileError(SOCKET s, const std::wstring& fullPath, DWORD lastErr, const char* forceMime, const char* stage) {
    std::ostringstream oss;
    oss << "StreamLocalFile " << stage << " failed (" << lastErr << ") for: " << WideToUtf8(fullPath);
    LogLine(oss.str());
    if (forceMime && std::string(forceMime) == "application/octet-stream") {
        bool isCloud = IsCloudProviderWin32Err(lastErr);
        std::ostringstream jerr;
        jerr << "{\"error\":\"";
        if (lastErr == 362) {
            jerr << "Windows reported: The cloud file provider is not running (Win32 error 362). This file is a OneDrive cloud-only placeholder whose bytes are not on your PC yet. Sign in / resume OneDrive or right-click the file in File Explorer and choose Always keep on this device.";
        } else if (isCloud) {
            jerr << "Could not download this OneDrive cloud-only file (Win32 error " << lastErr << "). Check your OneDrive sign-in and internet connection, or mark it Always keep on this device.";
        } else {
            jerr << "Could not read file from disk (Win32 error " << lastErr << ").";
        }
        jerr << "\",\"cloudError\":" << (isCloud ? "true" : "false") << ",\"win32Error\":" << lastErr << "}";
        SendHttp(s, 502, "Bad Gateway", "application/json", jerr.str());
    } else {
        SendHttp(s, 404, "Not Found", "text/plain", "Not Found");
    }
}

static void StreamLocalFile(SOCKET s, const std::wstring& fullPath, bool allowSameOriginCors, const char* forceMime = nullptr, bool headOnly = false, bool immutableAsset = false, const std::string& ifNoneMatch = "") {
    HANDLE hf = INVALID_HANDLE_VALUE;
    DWORD lastErr = 0;
    for (int attempt = 0; attempt < 3; ++attempt) {
        hf = CreateFileW(fullPath.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN, nullptr);
        if (hf != INVALID_HANDLE_VALUE) break;
        lastErr = GetLastError();
        if (lastErr == 362) break; // Cloud provider not running won't clear in 300ms
        if (attempt < 2) Sleep(300);
    }
    if (hf == INVALID_HANDLE_VALUE) {
        SendStreamFileError(s, fullPath, lastErr, forceMime, "CreateFileW");
        return;
    }
    LARGE_INTEGER sz{}; GetFileSizeEx(hf, &sz);

    std::string etag;
    if (immutableAsset) {
        FILETIME ftWrite{};
        if (GetFileTime(hf, nullptr, nullptr, &ftWrite)) {
            char eb[64];
            snprintf(eb, sizeof(eb), "\"%llx-%lx-%lx\"", (unsigned long long)sz.QuadPart, (unsigned long)ftWrite.dwHighDateTime, (unsigned long)ftWrite.dwLowDateTime);
            etag = eb;
            if (!ifNoneMatch.empty() && ifNoneMatch == etag) {
                CloseHandle(hf);
                std::ostringstream nm;
                nm << "HTTP/1.1 304 Not Modified\r\nETag: " << etag
                   << "\r\nCache-Control: public, max-age=31536000, immutable\r\nConnection: close\r\n\r\n";
                std::string nmStr = nm.str();
                SendAll(s, nmStr.data(), nmStr.size());
                return;
            }
        }
    }

    // Pre-read the first chunk BEFORE sending HTTP 200 OK so OneDrive ReadFile hydration errors
    // (such as Win32 error 362 ERROR_CLOUD_FILE_PROVIDER_NOT_RUNNING) return a proper JSON error!
    size_t bufCap = (size_t)std::min<LONGLONG>(std::max<LONGLONG>(sz.QuadPart, 4096), 2097152);
    std::vector<char> buf(bufCap);
    DWORD firstRd = 0;
    if (!headOnly && sz.QuadPart > 0) {
        BOOL okRead = FALSE;
        for (int attempt = 0; attempt < 3; ++attempt) {
            okRead = ReadFile(hf, buf.data(), (DWORD)buf.size(), &firstRd, nullptr);
            if (okRead) break;
            lastErr = GetLastError();
            if (lastErr == 362) break;
            if (attempt < 2) Sleep(300);
        }
        if (!okRead) {
            CloseHandle(hf);
            SendStreamFileError(s, fullPath, lastErr, forceMime, "ReadFile");
            return;
        }
    }

    std::ostringstream hdr;
    hdr << "HTTP/1.1 200 OK\r\n"
        << "Content-Type: " << (forceMime ? forceMime : MimeForPath(fullPath)) << "\r\n"
        << "Content-Length: " << sz.QuadPart << "\r\n"
        << (allowSameOriginCors ? ("Access-Control-Allow-Origin: http://127.0.0.1:" + std::to_string(g_serverPort) + "\r\n") : "")
        << (!etag.empty() ? ("ETag: " + etag + "\r\n") : "")
        << (immutableAsset ? "Cache-Control: public, max-age=31536000, immutable\r\n" : "Cache-Control: no-store, no-cache, must-revalidate\r\nPragma: no-cache\r\n")
        << "X-Content-Type-Options: nosniff\r\n"
        << "Referrer-Policy: no-referrer\r\n"
        << "Connection: close\r\n\r\n";
    std::string h = hdr.str();
    if (!SendAll(s, h.data(), h.size()) || headOnly) { CloseHandle(hf); return; }

    if (firstRd > 0) {
        if (!SendAll(s, buf.data(), firstRd)) { CloseHandle(hf); return; }
    }
    DWORD rd = 0;
    while (ReadFile(hf, buf.data(), (DWORD)buf.size(), &rd, nullptr) && rd > 0) {
        if (!SendAll(s, buf.data(), rd)) break;
    }
    CloseHandle(hf);
}

static void StreamIndexHtmlWithToken(SOCKET s, const std::wstring& indexPath, bool headOnly) {
    std::string html;
    if (!ReadWholeFileW(indexPath, html)) {
        SendHttp(s, 404, "Not Found", "text/plain", "UI Not Found");
        return;
    }
    if (!g_apiToken.empty()) {
        std::string metaTag = "<meta name=\"od-token\" content=\"" + g_apiToken + "\">";
        size_t hp = html.find("<head>");
        if (hp != std::string::npos) html.insert(hp + 6, metaTag);
    }
    if (headOnly) {
        std::ostringstream hdr;
        hdr << "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " << html.size()
            << "\r\nCache-Control: no-store, no-cache, must-revalidate\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n";
        std::string h = hdr.str();
        SendAll(s, h.data(), h.size());
        return;
    }
    SendHttp(s, 200, "OK", "text/html; charset=utf-8", html, "Cache-Control: no-store, no-cache, must-revalidate\r\nPragma: no-cache\r\n");
}

// --- JSON Builders ---
static std::string BuildRecentJson() {
    EnterCriticalSection(&g_lock);
    auto items = LoadRecentUnlocked();
    LeaveCriticalSection(&g_lock);

    std::ostringstream ss;
    ss << "{\"items\":[";
    for (size_t i = 0; i < items.size(); ++i) {
        if (i > 0) ss << ",";
        std::wstring pw = Utf8ToWide(items[i].path);
        bool exists = FileExistsW(pw);
        ULONGLONG sz = exists ? GetFileSizeWPath(pw) : items[i].size;
        ss << "{"
           << "\"pinned\":" << (items[i].pinned ? "true" : "false") << ","
           << "\"appKey\":\"" << JsonEsc(items[i].appKey) << "\","
           << "\"name\":\"" << JsonEsc(BaseNameUtf8(items[i].path)) << "\","
           << "\"dir\":\"" << JsonEsc(DirNameUtf8(items[i].path)) << "\","
           << "\"path\":\"" << JsonEsc(items[i].path) << "\","
           << "\"size\":" << sz << ","
           << "\"modified\":\"" << JsonEsc(items[i].modifiedIso) << "\","
           << "\"exists\":" << (exists ? "true" : "false")
           << "}";
    }
    ss << "]}";
    return ss.str();
}

static std::string BuildBackupsJson() {
    EnterCriticalSection(&g_lock);
    auto entries = LoadBackupsUnlocked();
    LeaveCriticalSection(&g_lock);

    ULONGLONG totalBytes = 0;
    for (const auto& b : entries) totalBytes += b.size;

    std::ostringstream ss;
    ss << "{\"backupDir\":\"" << JsonEsc(WideToUtf8(GetBackupDirW())) << "\","
       << "\"autoBackupOnSave\":" << (ReadSettingStr(L"Backup", L"AutoOnSave", L"1") == "1" ? "true" : "false") << ","
       << "\"lastBackupAt\":\"" << JsonEsc(ReadSettingStr(L"Backup", L"LastBackupAt", L"")) << "\","
       << "\"totalBytes\":" << totalBytes << ","
       << "\"snapshots\":[";
    for (size_t i = 0; i < entries.size(); ++i) {
        if (i > 0) ss << ",";
        ss << "{"
           << "\"id\":\"" << JsonEsc(entries[i].id) << "\","
           << "\"timestamp\":\"" << JsonEsc(entries[i].timestamp) << "\","
           << "\"appKey\":\"" << JsonEsc(entries[i].appKey) << "\","
           << "\"name\":\"" << JsonEsc(BaseNameUtf8(entries[i].origPath)) << "\","
           << "\"size\":" << entries[i].size << ","
           << "\"sha256\":\"" << JsonEsc(entries[i].sha256.substr(0, 16)) << "\","
           << "\"origPath\":\"" << JsonEsc(entries[i].origPath) << "\","
           << "\"backupPath\":\"" << JsonEsc(entries[i].backupPath) << "\""
           << "}";
    }
    ss << "]}";
    return ss.str();
}

static std::string BuildStatusJson() {
    MEMORYSTATUSEX ms{}; ms.dwLength = sizeof(ms);
    GlobalMemoryStatusEx(&ms);
    DWORD totalRamGB = (DWORD)((ms.ullTotalPhys + 536870912ULL) / 1073741824ULL);

    EnterCriticalSection(&g_lock);
    auto pending = g_pendingExternalOpens;
    g_pendingExternalOpens.clear();
    auto pendingApps = g_pendingAppLaunches;
    g_pendingAppLaunches.clear();
    auto recentCount = LoadRecentUnlocked().size();
    auto backupCount = LoadBackupsUnlocked().size();
    LeaveCriticalSection(&g_lock);

    std::ostringstream ss;
    ss << "{\"version\":\"" << APP_VERSION_A << "\","
       << "\"engine\":\"Native 64-bit C++ Win32 + WebView2 Host + Offline Rust Engines (Zero Node.js)\","
       << "\"nativeWindow\":" << (g_mainWnd != nullptr ? "true" : "false") << ","
       << "\"storeManaged\":" << (IsRunningInMsixContainer() ? "true" : "false") << ","
       << "\"installDir\":\"" << JsonEsc(WideToUtf8(g_exeDir)) << "\","
       << "\"installScope\":\"" << (g_isAllUsersInstall ? "all-users" : "current-user") << "\","
       << "\"modulesDir\":\"" << JsonEsc(WideToUtf8(GetModuleInstallRootDirW())) << "\","
       << "\"sharedModulesDir\":\"" << JsonEsc(WideToUtf8(g_sharedModulesDir)) << "\","
       << "\"serverPort\":" << g_serverPort << ","
       << "\"ramGB\":" << totalRamGB << ","
       << "\"theme\":\"" << JsonEsc(ReadSettingStr(L"UI", L"Theme", L"light")) << "\","
       << "\"lang\":\"" << JsonEsc(ReadSettingStr(L"UI", L"Lang", L"en")) << "\","
       << "\"highContrast\":" << (ReadSettingStr(L"UI", L"HighContrast", L"0") == "1" ? "true" : "false") << ","
       << "\"reduceMotion\":" << (ReadSettingStr(L"UI", L"ReduceMotion", L"0") == "1" ? "true" : "false") << ","
       << "\"uiZoom\":" << std::max(75, std::min(150, atoi(ReadSettingStr(L"UI", L"UiZoom", L"100").c_str()))) << ","
       << "\"startupMode\":\"" << JsonEsc(ReadSettingStr(L"UI", L"StartupMode", L"home")) << "\","
       << "\"gpuMode\":\"" << JsonEsc(ReadSettingStr(L"UI", L"GpuMode", L"webgl")) << "\","
       << "\"toolbarItems\":\"" << JsonEsc(ReadSettingStr(L"UI", L"ToolbarItems", L"new,open,backup,defaults,lang,theme")) << "\","
       << "\"termsAccepted\":" << (ReadSettingStr(L"Legal", L"TermsAccepted", L"0") == "1" ? "true" : "false") << ","
       << "\"firstSetupDone\":" << (ReadSettingStr(L"UI", L"FirstSetupDone", L"0") == "1" ? "true" : "false") << ","
       << "\"confirmClose\":" << (ReadSettingStr(L"UI", L"ConfirmClose", L"1") == "1" ? "true" : "false") << ","
       << "\"downloadPopup\":" << (ReadSettingStr(L"UI", L"DownloadPopup", L"1") == "1" ? "true" : "false") << ","
       << "\"ignoreUpdatePopup\":" << (ReadSettingStr(L"Updates", L"IgnorePopup", L"0") == "1" ? "true" : "false") << ","
       << "\"skipUpdateVersion\":\"" << JsonEsc(ReadSettingStr(L"Updates", L"SkipVersion", L"")) << "\","
       << "\"offlineMode\":" << (ReadSettingStr(L"Privacy", L"OfflineMode", L"0") == "1" ? "true" : "false") << ","
       << "\"backupRetention\":" << std::max(5, atoi(ReadSettingStr(L"Backup", L"Retention", L"100").c_str())) << ","
       << "\"autoBackupOnSave\":" << (ReadSettingStr(L"Backup", L"AutoOnSave", L"1") == "1" ? "true" : "false") << ","
       << "\"cloudSignedIn\":" << (!ReadSettingStr(L"Cloud", L"Token", L"").empty() ? "true" : "false") << ","
       << "\"cloudEmail\":\"" << JsonEsc(ReadSettingStr(L"Cloud", L"Email", L"")) << "\","
       << "\"cloudName\":\"" << JsonEsc(ReadSettingStr(L"Cloud", L"DisplayName", L"")) << "\","
       << "\"cloudSyncMode\":\"" << JsonEsc(ReadSettingStr(L"Cloud", L"SyncMode", L"manual")) << "\","
       << "\"cloudEncrypt\":" << (ReadSettingStr(L"Cloud", L"Encrypt", L"1") == "1" ? "true" : "false") << ","
       << "\"authorName\":\"" << JsonEsc(ReadSettingStr(L"User", L"AuthorName", L"")) << "\","
       << "\"dataDir\":\"" << JsonEsc(WideToUtf8(g_dataDir)) << "\","
       << "\"backupDir\":\"" << JsonEsc(WideToUtf8(GetBackupDirW())) << "\","
       << "\"defaultSaveDir\":\"" << JsonEsc(ReadSettingStr(L"Storage", L"DefaultSaveDir", g_defaultDocsDir.c_str())) << "\","
       << "\"lastBackupAt\":\"" << JsonEsc(ReadSettingStr(L"Backup", L"LastBackupAt", L"")) << "\","
       << "\"recentCount\":" << recentCount << ","
       << "\"backupCount\":" << backupCount << ","
       << "\"pendingOpens\":[";
    for (size_t i = 0; i < pending.size(); ++i) {
        if (i > 0) ss << ",";
        ss << "\"" << JsonEsc(pending[i]) << "\"";
    }
    ss << "],\"pendingApps\":[";
    for (size_t i = 0; i < pendingApps.size(); ++i) {
        if (i > 0) ss << ",";
        ss << "\"" << JsonEsc(pendingApps[i]) << "\"";
    }
    ss << "],\"modules\":[";

    EnterCriticalSection(&g_lock);
    for (int i = 0; i < 4; ++i) {
        if (i > 0) ss << ",";
        bool inst = !FindModuleIndexDir(i).empty();
        bool bundled = !FindModuleInBase(g_exeDir + L"\\modules\\" + MODULES[i].keyW).empty();
        bool shared = !g_sharedModulesDir.empty() && !FindModuleInBase(g_sharedModulesDir + L"\\" + MODULES[i].keyW).empty();
        std::string instVer = bundled ? MODULES[i].version : "";
        if (instVer.empty() && shared) instVer = ReadModuleVersionMarker(g_sharedModulesDir + L"\\" + MODULES[i].keyW);
        if (instVer.empty()) instVer = ReadModuleVersionMarker(g_modulesDir + L"\\" + MODULES[i].keyW);
        if (instVer.empty()) instVer = ReadSettingStr(L"Modules", MODULES[i].keyW, L"");
        if (instVer.empty() && shared) instVer = MODULES[i].version; // Pre-populated shared ProgramData folder without marker
        bool outdated = inst && !bundled && (instVer != MODULES[i].version);
        TaskState st = g_tasks[i];
        if (inst && st.phase == "idle") { st.phase = "installed"; st.percent = 100; st.message = bundled ? "Bundled Offline inside Installer" : (shared ? "Ready Offline (Shared All-Users)" : (outdated ? "Update available" : "Ready Offline inside OpenDesk")); }
        ss << "{"
           << "\"key\":\"" << MODULES[i].key << "\","
           << "\"name\":\"" << MODULES[i].name << "\","
           << "\"version\":\"" << MODULES[i].version << "\","
           << "\"installedVersion\":\"" << JsonEsc(instVer) << "\","
           << "\"outdated\":" << (outdated ? "true" : "false") << ","
           << "\"shared\":" << (shared ? "true" : "false") << ","
           << "\"desc\":\"" << JsonEsc(MODULES[i].desc) << "\","
           << "\"sizeMB\":" << MODULES[i].sizeMB << ","
           << "\"installed\":" << (inst ? "true" : "false") << ","
           << "\"bundled\":" << (bundled ? "true" : "false") << ","
           << "\"phase\":\"" << st.phase << "\","
           << "\"percent\":" << st.percent << ","
           << "\"downloadedMB\":" << std::fixed << std::setprecision(1) << st.downloadedMB << ","
           << "\"totalMB\":" << st.totalMB << ","
           << "\"speedMBs\":" << st.speedMBs << ","
           << "\"message\":\"" << JsonEsc(st.message) << "\""
           << "}";
    }
    LeaveCriticalSection(&g_lock);
    ss << "]}";
    return ss.str();
}

// --- HTTP Client Request Handler ---
static DWORD WINAPI ClientHandler(LPVOID param) {
    SOCKET s = (SOCKET)(UINT_PTR)param;
    EnterCriticalSection(&g_lock);
    g_lastActivity = GetTickCount64();
    LeaveCriticalSection(&g_lock);

    DWORD timeout = 60000;
    setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, (const char*)&timeout, sizeof(timeout));
    int nodelay = 1;
    setsockopt(s, IPPROTO_TCP, TCP_NODELAY, (const char*)&nodelay, sizeof(nodelay));
    int sockBuf = 1048576;
    setsockopt(s, SOL_SOCKET, SO_SNDBUF, (const char*)&sockBuf, sizeof(sockBuf));
    setsockopt(s, SOL_SOCKET, SO_RCVBUF, (const char*)&sockBuf, sizeof(sockBuf));

    std::string req;
    std::vector<char> tmp(131072);
    size_t hdrEnd = std::string::npos;
    while (hdrEnd == std::string::npos && req.size() < 65536) {
        int n = recv(s, tmp.data(), (int)tmp.size(), 0);
        if (n <= 0) { closesocket(s); return 0; }
        req.append(tmp.data(), n);
        hdrEnd = req.find("\r\n\r\n");
    }
    if (hdrEnd == std::string::npos) { closesocket(s); return 0; }

    size_t sp1 = req.find(' ');
    size_t sp2 = sp1 != std::string::npos ? req.find(' ', sp1 + 1) : std::string::npos;
    if (sp1 == std::string::npos || sp2 == std::string::npos) { closesocket(s); return 0; }
    std::string method = req.substr(0, sp1);
    std::string rawUrl = req.substr(sp1 + 1, sp2 - sp1 - 1);
    size_t qpos = rawUrl.find('?');
    std::string pathStr = qpos != std::string::npos ? rawUrl.substr(0, qpos) : rawUrl;
    std::string decodedPath = UrlDecode(pathStr);

    std::string hdrBlock = req.substr(0, hdrEnd);
    std::string body = req.substr(hdrEnd + 4);
    std::string clVal = GetHttpHeaderValue(hdrBlock, "content-length");
    if (!clVal.empty()) {
        size_t cl = (size_t)std::strtoull(clVal.c_str(), nullptr, 10);
        const size_t maxBody = 268435456; // 256 MB max document save
        if (cl > maxBody) {
            SendHttp(s, 413, "Payload Too Large", "application/json", "{\"error\":\"File exceeds 256 MB limit\"}");
            closesocket(s);
            return 0;
        }
        if (cl > body.size()) {
            body.reserve(cl);
            while (body.size() < cl) {
                int m = recv(s, tmp.data(), (int)std::min<size_t>(tmp.size(), cl - body.size()), 0);
                if (m <= 0) break;
                body.append(tmp.data(), m);
            }
        }
        if (body.size() < cl) {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Incomplete request body received; file was NOT saved.\"}");
            closesocket(s);
            return 0;
        }
    }

    // Security: block path traversal (including encoded), DNS rebinding (Host check), and Cross-Origin/Unauthorized /api/* requests
    if (decodedPath.find("..") != std::string::npos || decodedPath.find('\\') != std::string::npos || decodedPath.find('\0') != std::string::npos) {
        SendHttp(s, 403, "Forbidden", "text/plain", "Forbidden");
        closesocket(s);
        return 0;
    }
    std::string hostHdr = GetHttpHeaderValue(hdrBlock, "host");
    std::string portStr = std::to_string(g_serverPort);
    if (hostHdr.empty() || (hostHdr != ("127.0.0.1:" + portStr) && hostHdr != ("localhost:" + portStr))) {
        SendHttp(s, 403, "Forbidden", "application/json", "{\"error\":\"Invalid Host header\"}");
        closesocket(s);
        return 0;
    }
    if (pathStr.rfind("/api/", 0) == 0) {
        std::string originHdr = GetHttpHeaderValue(hdrBlock, "origin");
        std::string fetchSite = GetHttpHeaderValue(hdrBlock, "sec-fetch-site");
        if (!originHdr.empty() && originHdr != ("http://127.0.0.1:" + portStr) && originHdr != ("http://localhost:" + portStr)) {
            SendHttp(s, 403, "Forbidden", "application/json", "{\"error\":\"Cross-origin API request blocked\"}");
            closesocket(s);
            return 0;
        }
        if (fetchSite == "cross-site") {
            SendHttp(s, 403, "Forbidden", "application/json", "{\"error\":\"Cross-site API request blocked\"}");
            closesocket(s);
            return 0;
        }
        std::string tokHdr = GetHttpHeaderValue(hdrBlock, "x-opendesk-token");
        if (!g_apiToken.empty() && !ConstantTimeEq(tokHdr, g_apiToken)) {
            SendHttp(s, 401, "Unauthorized", "application/json", "{\"error\":\"Missing or invalid local session token\"}");
            closesocket(s);
            return 0;
        }
    }

    if (pathStr == "/health" || pathStr == "/api/heartbeat") {
        EnterCriticalSection(&g_lock);
        bool hasPending = !g_pendingExternalOpens.empty() || !g_pendingAppLaunches.empty();
        LeaveCriticalSection(&g_lock);
        SendHttp(s, 200, "OK", "application/json",
            std::string("{\"ok\":true,\"version\":\"") + APP_VERSION_A + "\",\"hasPending\":" + (hasPending ? "true" : "false") + "}",
            "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/status") {
        SendHttp(s, 200, "OK", "application/json", BuildStatusJson(), "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/open-external" && method == "POST") {
        std::string p = JsonGetStr(body, "path");
        std::string app = JsonGetStr(body, "app");
        EnterCriticalSection(&g_lock);
        if (!p.empty()) g_pendingExternalOpens.push_back(p);
        if (!app.empty()) g_pendingAppLaunches.push_back(app);
        LeaveCriticalSection(&g_lock);
        SendHttp(s, 200, "OK", "application/json", "{\"queued\":true}");
    } else if (pathStr == "/api/recent" && method == "GET") {
        SendHttp(s, 200, "OK", "application/json", BuildRecentJson(), "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/recent/pin" && method == "POST") {
        std::string p = JsonGetStr(body, "path");
        EnterCriticalSection(&g_lock);
        auto items = LoadRecentUnlocked();
        for (auto& it : items) {
            if (_stricmp(it.path.c_str(), p.c_str()) == 0) it.pinned = !it.pinned;
        }
        SaveRecentUnlocked(items);
        LeaveCriticalSection(&g_lock);
        SendHttp(s, 200, "OK", "application/json", BuildRecentJson(), "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/recent/remove" && method == "POST") {
        std::string p = JsonGetStr(body, "path");
        EnterCriticalSection(&g_lock);
        auto items = LoadRecentUnlocked();
        items.erase(std::remove_if(items.begin(), items.end(), [&](const RecentItem& it) {
            return _stricmp(it.path.c_str(), p.c_str()) == 0;
        }), items.end());
        SaveRecentUnlocked(items);
        LeaveCriticalSection(&g_lock);
        SendHttp(s, 200, "OK", "application/json", BuildRecentJson(), "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/recent/clear" && method == "POST") {
        EnterCriticalSection(&g_lock);
        auto items = LoadRecentUnlocked();
        items.erase(std::remove_if(items.begin(), items.end(), [](const RecentItem& it) { return !it.pinned; }), items.end());
        SaveRecentUnlocked(items);
        LeaveCriticalSection(&g_lock);
        SendHttp(s, 200, "OK", "application/json", BuildRecentJson(), "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/dialog/open" && method == "POST") {
        std::wstring chosen;
        if (ShowOpenFileDialogW(chosen)) {
            if (!FileExistsW(chosen)) {
                SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":false,\"error\":\"The selected path does not exist or is a folder. Please choose a valid document file.\"}");
            } else if (!IsSupportedOfficeFile(WideToUtf8(chosen))) {
                SendHttp(s, 200, "OK", "application/json", "{\"error\":\"Unsupported format. Select a document, spreadsheet, presentation or PDF from the supported file list.\"}");
            } else {
                std::string p = WideToUtf8(chosen);
                std::string appKey = DetectAppKeyFromPath(p);
                std::ostringstream out;
                out << "{\"cancelled\":false,\"path\":\"" << JsonEsc(p)
                    << "\",\"name\":\"" << JsonEsc(BaseNameUtf8(p))
                    << "\",\"appKey\":\"" << appKey
                    << "\",\"size\":" << GetFileSizeWPath(chosen) << "}";
                SendHttp(s, 200, "OK", "application/json", out.str());
            }
        } else {
            SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":true}");
        }
    } else if (pathStr == "/api/dialog/save" && method == "POST") {
        std::string suggested = JsonGetStr(body, "suggestedName");
        std::string appKey = JsonGetStr(body, "appKey");
        if (suggested.empty()) suggested = "Document.docx";
        std::wstring chosen;
        if (ShowSaveFileDialogW(Utf8ToWide(suggested), appKey, chosen)) {
            std::string p = WideToUtf8(chosen);
            std::ostringstream out;
            out << "{\"cancelled\":false,\"path\":\"" << JsonEsc(p)
                << "\",\"name\":\"" << JsonEsc(BaseNameUtf8(p)) << "\"}";
            SendHttp(s, 200, "OK", "application/json", out.str());
        } else {
            SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":true}");
        }
    } else if (pathStr == "/api/dialog/folder" && method == "POST") {
        std::string target = JsonGetStr(body, "target");
        std::wstring chosen;
        if (ShowFolderDialogW(target == "save" ? L"Choose Default Documents Folder" : L"Choose OpenDesk Local Backup Folder", chosen)) {
            std::string p = WideToUtf8(chosen);
            if (target == "save") WriteSettingStr(L"Storage", L"DefaultSaveDir", p);
            else WriteSettingStr(L"Backup", L"Dir", p);
            SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":false,\"path\":\"" + JsonEsc(p) + "\"}");
        } else {
            SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":true}");
        }
    } else if (pathStr == "/api/file/read" && method == "POST") {
        std::string p = JsonGetStr(body, "path");
        std::wstring pw = Utf8ToWide(p);
        if (p.empty() || !FileExistsW(pw)) {
            SendHttp(s, 404, "Not Found", "application/json", "{\"error\":\"File no longer exists at that path\"}");
        } else if (!IsSupportedOfficeFile(p)) {
            SendHttp(s, 415, "Unsupported Media Type", "application/json", "{\"error\":\"Unsupported document format\"}");
        } else {
            TouchRecentDocument(p);
            StreamLocalFile(s, pw, false, "application/octet-stream");
        }
    } else if (pathStr == "/api/file/write" && method == "POST") {
        std::string p = GetQueryParam(rawUrl, "path");
        if (p.empty()) {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Missing path\"}");
        } else if (IsBlockedExecutablePath(p)) {
            SendHttp(s, 403, "Forbidden", "application/json", "{\"error\":\"Writing executable file types is blocked for security\"}");
        } else {
            std::wstring pw = Utf8ToWide(p);
            std::string err;
            if (!WriteFileAtomicW(pw, body.data(), body.size(), err)) {
                SendHttp(s, 500, "Internal Server Error", "application/json", "{\"error\":\"" + JsonEsc(err) + "\"}");
            } else {
                TouchRecentDocument(p);
                bool backedUp = false;
                if (ReadSettingStr(L"Backup", L"AutoOnSave", L"1") == "1") {
                    std::string berr;
                    backedUp = CreateBackupSnapshot(p, berr);
                }
                std::ostringstream out;
                out << "{\"saved\":true,\"path\":\"" << JsonEsc(p)
                    << "\",\"name\":\"" << JsonEsc(BaseNameUtf8(p))
                    << "\",\"size\":" << body.size()
                    << ",\"backedUp\":" << (backedUp ? "true" : "false") << "}";
                SendHttp(s, 200, "OK", "application/json", out.str());
            }
        }
    } else if (pathStr == "/api/file/reveal" && method == "POST") {
        std::string p = JsonGetStr(body, "path");
        std::string safeP;
        safeP.reserve(p.size());
        for (unsigned char c : p) {
            if (c != '"' && c >= 0x20) safeP += (char)c;
        }
        if (!safeP.empty()) {
            std::wstring arg = L"/select,\"" + Utf8ToWide(safeP) + L"\"";
            ShellExecuteW(nullptr, L"open", L"explorer.exe", arg.c_str(), nullptr, SW_SHOWNORMAL);
        }
        SendHttp(s, 200, "OK", "application/json", "{\"opened\":true}");
    } else if (pathStr == "/api/file/open-default" && method == "POST") {
        std::string p = JsonGetStr(body, "path");
        std::wstring pw = Utf8ToWide(p);
        if (IsBlockedExecutablePath(p)) {
            SendHttp(s, 403, "Forbidden", "application/json", "{\"error\":\"Launching executable files via document API is blocked\"}");
        } else if (!p.empty() && FileExistsW(pw)) {
            ShellExecuteW(nullptr, L"open", pw.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
            SendHttp(s, 200, "OK", "application/json", "{\"opened\":true}");
        } else {
            SendHttp(s, 404, "Not Found", "application/json", "{\"error\":\"File not found\"}");
        }
    } else if (pathStr == "/api/fs/places" && method == "GET") {
        struct Place { std::string id; std::string label; std::string kind; std::string path; };
        std::vector<Place> places;
        auto addPlace = [&](const std::string& id, const std::string& label, const std::string& kind, const std::wstring& dir) {
            if (!dir.empty() && DirExistsW(dir)) {
                std::string u8 = WideToUtf8(dir);
                for (const auto& ex : places) if (_stricmp(ex.path.c_str(), u8.c_str()) == 0) return;
                places.push_back({ id, label, kind, u8 });
            }
        };
        wchar_t prof[MAX_PATH] = {}, docs[MAX_PATH] = {}, desk[MAX_PATH] = {};
        if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_PROFILE, nullptr, 0, prof))) {
            addPlace("downloads", "Downloads", "folder", std::wstring(prof) + L"\\Downloads");
        }
        if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_PERSONAL, nullptr, 0, docs))) {
            addPlace("documents", "Documents", "folder", docs);
        }
        if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_DESKTOPDIRECTORY, nullptr, 0, desk))) {
            addPlace("desktop", "Desktop", "folder", desk);
        }
        if (prof[0]) {
            addPlace("onedrive", "OneDrive", "cloud", std::wstring(prof) + L"\\OneDrive");
            addPlace("home", "User Folder", "folder", prof);
        }
        DWORD mask = GetLogicalDrives();
        for (int i = 0; i < 26; ++i) {
            if (mask & (1u << i)) {
                wchar_t root[4] = { (wchar_t)(L'A' + i), L':', L'\\', 0 };
                UINT dt = GetDriveTypeW(root);
                if (dt == DRIVE_FIXED || dt == DRIVE_REMOVABLE || dt == DRIVE_REMOTE) {
                    std::string lbl = std::string("Local Disk (") + (char)('A' + i) + ":)";
                    if (dt == DRIVE_REMOVABLE) lbl = std::string("Removable (") + (char)('A' + i) + ":)";
                    else if (dt == DRIVE_REMOTE) lbl = std::string("Network (") + (char)('A' + i) + ":)";
                    addPlace(std::string("drive_") + (char)('a' + i), lbl, "drive", root);
                }
            }
        }
        std::ostringstream out;
        out << "{\"places\":[";
        for (size_t i = 0; i < places.size(); ++i) {
            if (i > 0) out << ",";
            out << "{\"id\":\"" << JsonEsc(places[i].id)
                << "\",\"label\":\"" << JsonEsc(places[i].label)
                << "\",\"kind\":\"" << JsonEsc(places[i].kind)
                << "\",\"path\":\"" << JsonEsc(places[i].path) << "\"}";
        }
        out << "]}";
        SendHttp(s, 200, "OK", "application/json", out.str(), "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/fs/list" && method == "POST") {
        std::string reqDir = JsonGetStr(body, "path");
        bool showAll = JsonHasTrue(body, "showAll");
        std::wstring dirW = Utf8ToWide(reqDir);
        if (dirW.empty() || !DirExistsW(dirW)) {
            wchar_t prof[MAX_PATH] = {};
            if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_PROFILE, nullptr, 0, prof)) && DirExistsW(std::wstring(prof) + L"\\Downloads")) {
                dirW = std::wstring(prof) + L"\\Downloads";
            } else {
                dirW = g_defaultDocsDir;
            }
        }
        while (dirW.size() > 3 && (dirW.back() == L'\\' || dirW.back() == L'/')) dirW.pop_back();
        std::wstring parentW;
        if (dirW.size() > 3) {
            size_t sl = dirW.find_last_of(L"\\/");
            if (sl != std::wstring::npos) {
                parentW = (sl <= 2) ? dirW.substr(0, sl + 1) : dirW.substr(0, sl);
            }
        }
        struct FsEntry {
            std::string name, path, appKey, modified;
            bool isDir = false;
            bool isCloudOnly = false;
            ULONGLONG size = 0;
        };
        std::vector<FsEntry> entries;
        std::wstring pattern = dirW;
        if (!pattern.empty() && pattern.back() != L'\\') pattern += L'\\';
        pattern += L"*";
        WIN32_FIND_DATAW fd{};
        HANDLE hFind = FindFirstFileW(pattern.c_str(), &fd);
        if (hFind != INVALID_HANDLE_VALUE) {
            do {
                if (wcscmp(fd.cFileName, L".") == 0 || wcscmp(fd.cFileName, L"..") == 0) continue;
                if (fd.dwFileAttributes & (FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM)) continue;
                if (wcsncmp(fd.cFileName, L"~$", 2) == 0) continue;
                bool isDir = (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0;
                std::string name = WideToUtf8(fd.cFileName);
                if (!isDir && !showAll && !IsSupportedOfficeFile(name)) continue;
                std::wstring fullW = dirW;
                if (!fullW.empty() && fullW.back() != L'\\') fullW += L'\\';
                fullW += fd.cFileName;
                FsEntry e;
                e.name = name;
                e.path = WideToUtf8(fullW);
                e.isDir = isDir;
                e.appKey = isDir ? "folder" : DetectAppKeyFromPath(name);
                e.isCloudOnly = !isDir && ((fd.dwFileAttributes & 0x00401000u) != 0);
                ULARGE_INTEGER ui{}; ui.LowPart = fd.nFileSizeLow; ui.HighPart = fd.nFileSizeHigh;
                e.size = ui.QuadPart;
                e.modified = FormatFileTimeLocal(fd.ftLastWriteTime);
                entries.push_back(std::move(e));
                if (entries.size() >= 600) break;
            } while (FindNextFileW(hFind, &fd));
            FindClose(hFind);
        }
        std::sort(entries.begin(), entries.end(), [](const FsEntry& a, const FsEntry& b) {
            if (a.isDir != b.isDir) return a.isDir > b.isDir;
            return _stricmp(a.name.c_str(), b.name.c_str()) < 0;
        });
        std::ostringstream out;
        out << "{\"path\":\"" << JsonEsc(WideToUtf8(dirW))
            << "\",\"parent\":\"" << JsonEsc(WideToUtf8(parentW))
            << "\",\"entries\":[";
        for (size_t i = 0; i < entries.size(); ++i) {
            if (i > 0) out << ",";
            out << "{\"name\":\"" << JsonEsc(entries[i].name)
                << "\",\"path\":\"" << JsonEsc(entries[i].path)
                << "\",\"isDir\":" << (entries[i].isDir ? "true" : "false")
                << ",\"appKey\":\"" << JsonEsc(entries[i].appKey)
                << "\",\"isCloudOnly\":" << (entries[i].isCloudOnly ? "true" : "false")
                << ",\"size\":" << entries[i].size
                << ",\"modified\":\"" << JsonEsc(entries[i].modified) << "\"}";
        }
        out << "]}";
        SendHttp(s, 200, "OK", "application/json", out.str(), "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/file/rename" && method == "POST") {
        std::string p = JsonGetStr(body, "path");
        std::string newName = JsonGetStr(body, "newName");
        bool badName = newName.empty() || newName == "." || newName == ".." ||
            newName.find_first_of("\\/:*?\"<>|") != std::string::npos;
        std::wstring srcW = Utf8ToWide(p);
        if (p.empty() || badName || !FileExistsW(srcW)) {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Invalid file path or file name.\"}");
        } else {
            std::string dir = DirNameUtf8(p);
            std::string dst = dir.empty() ? newName : (dir + "\\" + newName);
            std::wstring dstW = Utf8ToWide(dst);
            if (IsBlockedExecutablePath(dst)) {
                SendHttp(s, 403, "Forbidden", "application/json", "{\"error\":\"Renaming to an executable extension is blocked.\"}");
            } else if (FileExistsW(dstW)) {
                SendHttp(s, 409, "Conflict", "application/json", "{\"error\":\"A file with that name already exists in this folder.\"}");
            } else if (!MoveFileW(srcW.c_str(), dstW.c_str())) {
                DWORD err = GetLastError();
                SendHttp(s, 500, "Internal Server Error", "application/json",
                    "{\"error\":\"Could not rename file (Win32 error " + std::to_string(err) + "). Make sure it is not open in another app.\"}");
            } else {
                EnterCriticalSection(&g_lock);
                auto items = LoadRecentUnlocked();
                for (auto& it : items) {
                    if (_stricmp(it.path.c_str(), p.c_str()) == 0) {
                        it.path = dst;
                        it.appKey = DetectAppKeyFromPath(dst);
                    }
                }
                SaveRecentUnlocked(items);
                LeaveCriticalSection(&g_lock);
                SendHttp(s, 200, "OK", "application/json",
                    "{\"renamed\":true,\"path\":\"" + JsonEsc(dst) + "\",\"name\":\"" + JsonEsc(newName) + "\"}");
            }
        }
    } else if (pathStr == "/api/file/duplicate" && method == "POST") {
        std::string p = JsonGetStr(body, "path");
        std::wstring srcW = Utf8ToWide(p);
        if (p.empty() || !FileExistsW(srcW)) {
            SendHttp(s, 404, "Not Found", "application/json", "{\"error\":\"Source file not found.\"}");
        } else if (IsBlockedExecutablePath(p)) {
            SendHttp(s, 403, "Forbidden", "application/json", "{\"error\":\"Duplicating executable files is blocked.\"}");
        } else {
            std::string dir = DirNameUtf8(p);
            std::string base = BaseNameUtf8(p);
            size_t dot = base.find_last_of('.');
            std::string stem = dot == std::string::npos ? base : base.substr(0, dot);
            std::string ext  = dot == std::string::npos ? "" : base.substr(dot);
            std::string dst;
            for (int n = 1; n <= 99; ++n) {
                std::string cand = stem + (n == 1 ? " (Copy)" : (" (Copy " + std::to_string(n) + ")")) + ext;
                std::string full = dir.empty() ? cand : (dir + "\\" + cand);
                if (!FileExistsW(Utf8ToWide(full))) { dst = full; break; }
            }
            if (dst.empty()) {
                SendHttp(s, 409, "Conflict", "application/json", "{\"error\":\"Could not allocate a unique copy name.\"}");
            } else if (!CopyFileW(srcW.c_str(), Utf8ToWide(dst).c_str(), TRUE)) {
                DWORD err = GetLastError();
                bool isCloud = IsCloudProviderWin32Err(err);
                SendHttp(s, 502, "Bad Gateway", "application/json",
                    std::string("{\"error\":\"Could not duplicate file (Win32 error ") + std::to_string(err) +
                    (isCloud ? " — OneDrive cloud provider is not running)." : ").") +
                    "\",\"cloudError\":" + (isCloud ? "true" : "false") + "}");
            } else {
                TouchRecentDocument(dst, DetectAppKeyFromPath(dst));
                SendHttp(s, 200, "OK", "application/json",
                    "{\"duplicated\":true,\"path\":\"" + JsonEsc(dst) + "\",\"name\":\"" + JsonEsc(BaseNameUtf8(dst)) + "\"}");
            }
        }
    } else if (pathStr == "/api/file/delete" && method == "POST") {
        std::string p = JsonGetStr(body, "path");
        std::wstring pw = Utf8ToWide(p);
        if (p.empty() || !FileExistsW(pw)) {
            SendHttp(s, 404, "Not Found", "application/json", "{\"error\":\"File not found.\"}");
        } else {
            // Safely move to Windows Recycle Bin (FOF_ALLOWUNDO) so accidental deletions can be recovered
            std::vector<wchar_t> fromBuf(pw.begin(), pw.end());
            fromBuf.push_back(0);
            fromBuf.push_back(0);
            SHFILEOPSTRUCTW op{};
            op.wFunc = FO_DELETE;
            op.pFrom = fromBuf.data();
            op.fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI;
            int rc = SHFileOperationW(&op);
            if (rc != 0 || op.fAnyOperationsAborted) {
                SendHttp(s, 500, "Internal Server Error", "application/json",
                    "{\"error\":\"Could not move file to Recycle Bin (code " + std::to_string(rc) + "). Make sure it is not locked by another app.\"}");
            } else {
                EnterCriticalSection(&g_lock);
                auto items = LoadRecentUnlocked();
                items.erase(std::remove_if(items.begin(), items.end(), [&](const RecentItem& it) {
                    return _stricmp(it.path.c_str(), p.c_str()) == 0;
                }), items.end());
                SaveRecentUnlocked(items);
                LeaveCriticalSection(&g_lock);
                SendHttp(s, 200, "OK", "application/json", "{\"deleted\":true,\"recycled\":true}");
            }
        }
    } else if (pathStr == "/api/backups" && method == "GET") {
        SendHttp(s, 200, "OK", "application/json", BuildBackupsJson(), "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/backups/run" && method == "POST") {
        std::string singlePath = JsonGetStr(body, "path");
        int okCount = 0, skipCount = 0;
        if (!singlePath.empty()) {
            std::string err;
            if (CreateBackupSnapshot(singlePath, err)) okCount++; else skipCount++;
        } else {
            EnterCriticalSection(&g_lock);
            auto items = LoadRecentUnlocked();
            LeaveCriticalSection(&g_lock);
            for (const auto& it : items) {
                std::string err;
                if (FileExistsW(Utf8ToWide(it.path)) && CreateBackupSnapshot(it.path, err)) okCount++;
                else skipCount++;
            }
        }
        std::ostringstream out;
        out << "{\"backedUp\":" << okCount << ",\"skipped\":" << skipCount << ",\"state\":" << BuildBackupsJson() << "}";
        SendHttp(s, 200, "OK", "application/json", out.str());
    } else if (pathStr == "/api/backups/restore" && method == "POST") {
        std::string id = JsonGetStr(body, "id");
        bool chooseDest = JsonHasTrue(body, "chooseDestination");
        EnterCriticalSection(&g_lock);
        auto entries = LoadBackupsUnlocked();
        LeaveCriticalSection(&g_lock);
        const BackupEntry* found = nullptr;
        for (const auto& b : entries) if (b.id == id) { found = &b; break; }
        if (!found) {
            SendHttp(s, 404, "Not Found", "application/json", "{\"error\":\"Backup snapshot not found\"}");
        } else {
            std::wstring targetW = Utf8ToWide(found->origPath);
            if (chooseDest) {
                if (!ShowSaveFileDialogW(Utf8ToWide(BaseNameUtf8(found->origPath)), found->appKey, targetW)) {
                    SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":true}");
                    closesocket(s);
                    return 0;
                }
            }
            size_t sl = targetW.find_last_of(L"\\/");
            if (sl != std::wstring::npos) EnsureDirRecursive(targetW.substr(0, sl));
            std::string restoredPath = WideToUtf8(targetW);
            std::string rawBk, wErr;
            if (IsBlockedExecutablePath(restoredPath)) {
                SendHttp(s, 403, "Forbidden", "application/json", "{\"error\":\"Restoring executable file types is blocked for security\"}");
            } else if (ReadWholeFileW(Utf8ToWide(found->backupPath), rawBk) && WriteFileAtomicW(targetW, rawBk.data(), rawBk.size(), wErr)) {
                TouchRecentDocument(restoredPath, found->appKey);
                SendHttp(s, 200, "OK", "application/json",
                    "{\"restored\":true,\"path\":\"" + JsonEsc(restoredPath) + "\",\"name\":\"" + JsonEsc(BaseNameUtf8(restoredPath)) + "\"}");
            } else {
                SendHttp(s, 500, "Internal Server Error", "application/json", "{\"error\":\"Failed to restore file cleanly (" + JsonEsc(wErr) + ")\"}");
            }
        }
    } else if (pathStr == "/api/backups/delete" && method == "POST") {
        std::string id = JsonGetStr(body, "id");
        EnterCriticalSection(&g_lock);
        auto entries = LoadBackupsUnlocked();
        for (const auto& b : entries) if (b.id == id) DeleteFileW(Utf8ToWide(b.backupPath).c_str());
        entries.erase(std::remove_if(entries.begin(), entries.end(), [&](const BackupEntry& b) { return b.id == id; }), entries.end());
        SaveBackupsUnlocked(entries);
        LeaveCriticalSection(&g_lock);
        SendHttp(s, 200, "OK", "application/json", BuildBackupsJson());
    } else if (pathStr == "/api/backups/verify" && method == "POST") {
        std::string id = JsonGetStr(body, "id");
        EnterCriticalSection(&g_lock);
        auto entries = LoadBackupsUnlocked();
        LeaveCriticalSection(&g_lock);
        const BackupEntry* found = nullptr;
        for (const auto& b : entries) if (b.id == id) { found = &b; break; }
        if (!found) {
            SendHttp(s, 404, "Not Found", "application/json", "{\"error\":\"Snapshot not found\"}");
        } else {
            std::string actual = WideToUtf8(ComputeSha256(Utf8ToWide(found->backupPath)));
            bool match = !actual.empty() && _stricmp(actual.c_str(), found->sha256.c_str()) == 0;
            SendHttp(s, 200, "OK", "application/json",
                std::string("{\"verified\":") + (match ? "true" : "false") +
                ",\"sha256\":\"" + JsonEsc(actual.substr(0, 16)) + "\"}");
        }
    } else if (pathStr == "/api/backups/pick-and-backup" && method == "POST") {
        std::wstring chosen;
        if (!ShowOpenFileDialogW(chosen)) {
            SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":true}");
        } else {
            std::string p = WideToUtf8(chosen);
            std::string err;
            if (CreateBackupSnapshot(p, err)) {
                TouchRecentDocument(p);
                SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":false,\"backedUp\":true,\"name\":\"" + JsonEsc(BaseNameUtf8(p)) + "\",\"state\":" + BuildBackupsJson() + "}");
            } else {
                SendHttp(s, 500, "Internal Server Error", "application/json", "{\"error\":\"" + JsonEsc(err) + "\"}");
            }
        }
    } else if (pathStr == "/api/backups/open-dir" && method == "POST") {
        std::wstring bd = GetBackupDirW();
        EnsureDirRecursive(bd);
        ShellExecuteW(nullptr, L"open", bd.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
        SendHttp(s, 200, "OK", "application/json", "{\"opened\":true}");
    } else if (pathStr == "/api/module/remove" && method == "POST") {
        std::string target = JsonGetStr(body, "key");
        for (int i = 0; i < 4; ++i) {
            if (target == MODULES[i].key) {
                RemoveDirRecursiveW(g_modulesDir + L"\\" + MODULES[i].keyW);
                if (!g_sharedModulesDir.empty() && IsDirWritableW(g_sharedModulesDir)) {
                    RemoveDirRecursiveW(g_sharedModulesDir + L"\\" + MODULES[i].keyW);
                }
                EnterCriticalSection(&g_lock);
                g_tasks[i] = TaskState{};
                LeaveCriticalSection(&g_lock);
            }
        }
        SendHttp(s, 200, "OK", "application/json", BuildStatusJson(), "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/plugins" && method == "GET") {
        SendHttp(s, 200, "OK", "application/json", BuildPluginsJson(), "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/plugins/install" && method == "POST") {
        std::string id = JsonGetStr(body, "id");
        std::string name = JsonGetStr(body, "name");
        std::string ver = JsonGetStr(body, "version");
        std::string author = JsonGetStr(body, "author");
        std::string desc = JsonGetStr(body, "description");
        std::string cat = JsonGetStr(body, "category");
        std::string perms = JsonGetStr(body, "permissions");
        std::string source = JsonGetStr(body, "source");
        std::string code = JsonGetStr(body, "code");
        if (!IsValidPluginId(id) || name.empty() || code.empty() || code.size() > 512 * 1024) {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Invalid extension manifest (id must be lowercase a-z0-9._-, name and code required).\"}");
        } else {
            std::wstring pdir = GetPluginsDirW() + L"\\" + Utf8ToWide(id);
            EnsureDirRecursive(pdir);
            std::ostringstream man;
            man << "{\n"
                << "  \"id\": \"" << JsonEsc(id) << "\",\n"
                << "  \"name\": \"" << JsonEsc(name) << "\",\n"
                << "  \"version\": \"" << JsonEsc(ver.empty() ? "1.0.0" : ver) << "\",\n"
                << "  \"author\": \"" << JsonEsc(author.empty() ? "OpenDesk Community" : author) << "\",\n"
                << "  \"description\": \"" << JsonEsc(desc) << "\",\n"
                << "  \"category\": \"" << JsonEsc(cat.empty() ? "Productivity" : cat) << "\",\n"
                << "  \"permissions\": \"" << JsonEsc(perms.empty() ? "ui:modal,ui:toast,commands" : perms) << "\",\n"
                << "  \"source\": \"" << JsonEsc(source.empty() ? "marketplace" : source) << "\"\n"
                << "}\n";
            std::string manStr = man.str(), err;
            if (!WriteFileAtomicW(pdir + L"\\manifest.json", manStr.data(), manStr.size(), err) ||
                !WriteFileAtomicW(pdir + L"\\main.js", code.data(), code.size(), err)) {
                SendHttp(s, 500, "Internal Server Error", "application/json", "{\"error\":\"" + JsonEsc(err) + "\"}");
            } else {
                WriteSettingStr(L"Plugins", Utf8ToWide(id).c_str(), "1");
                SendHttp(s, 200, "OK", "application/json", "{\"installed\":true,\"id\":\"" + JsonEsc(id) + "\",\"state\":" + BuildPluginsJson() + "}", "Cache-Control: no-store\r\n");
            }
        }
    } else if (pathStr == "/api/plugins/install-local" && method == "POST") {
        std::wstring chosen;
        if (!ShowOpenPluginDialogW(chosen)) {
            SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":true}");
        } else {
            std::string raw;
            if (!ReadWholeFileW(chosen, raw) || raw.empty() || raw.size() > 768 * 1024) {
                SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Could not read extension package file.\"}");
            } else {
                std::string id = JsonGetStr(raw, "id");
                std::string name = JsonGetStr(raw, "name");
                std::string ver = JsonGetStr(raw, "version");
                std::string author = JsonGetStr(raw, "author");
                std::string desc = JsonGetStr(raw, "description");
                std::string cat = JsonGetStr(raw, "category");
                std::string perms = JsonGetStr(raw, "permissions");
                std::string code = JsonGetStr(raw, "code");
                if (!IsValidPluginId(id) || name.empty() || code.empty()) {
                    SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Invalid .odext/.json extension file: must include lowercase id, name, and code fields.\"}");
                } else {
                    std::wstring pdir = GetPluginsDirW() + L"\\" + Utf8ToWide(id);
                    EnsureDirRecursive(pdir);
                    std::ostringstream man;
                    man << "{\"id\":\"" << JsonEsc(id) << "\",\"name\":\"" << JsonEsc(name)
                        << "\",\"version\":\"" << JsonEsc(ver.empty() ? "1.0.0" : ver)
                        << "\",\"author\":\"" << JsonEsc(author.empty() ? "Local Developer" : author)
                        << "\",\"description\":\"" << JsonEsc(desc)
                        << "\",\"category\":\"" << JsonEsc(cat.empty() ? "Developer" : cat)
                        << "\",\"permissions\":\"" << JsonEsc(perms.empty() ? "ui:modal,ui:toast,commands" : perms)
                        << "\",\"source\":\"sideload\"}";
                    std::string manStr = man.str(), err;
                    if (!WriteFileAtomicW(pdir + L"\\manifest.json", manStr.data(), manStr.size(), err) ||
                        !WriteFileAtomicW(pdir + L"\\main.js", code.data(), code.size(), err)) {
                        SendHttp(s, 500, "Internal Server Error", "application/json", "{\"error\":\"" + JsonEsc(err) + "\"}");
                    } else {
                        WriteSettingStr(L"Plugins", Utf8ToWide(id).c_str(), "1");
                        SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":false,\"installed\":true,\"id\":\"" + JsonEsc(id) + "\",\"name\":\"" + JsonEsc(name) + "\",\"state\":" + BuildPluginsJson() + "}", "Cache-Control: no-store\r\n");
                    }
                }
            }
        }
    } else if (pathStr == "/api/plugins/toggle" && method == "POST") {
        std::string id = JsonGetStr(body, "id");
        bool en = JsonHasTrue(body, "enabled");
        if (!IsValidPluginId(id)) {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Invalid plugin id\"}");
        } else {
            WriteSettingStr(L"Plugins", Utf8ToWide(id).c_str(), en ? "1" : "0");
            SendHttp(s, 200, "OK", "application/json", BuildPluginsJson(), "Cache-Control: no-store\r\n");
        }
    } else if (pathStr == "/api/plugins/uninstall" && method == "POST") {
        std::string id = JsonGetStr(body, "id");
        if (!IsValidPluginId(id)) {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Invalid plugin id\"}");
        } else {
            RemoveDirRecursiveW(GetPluginsDirW() + L"\\" + Utf8ToWide(id));
            WritePrivateProfileStringW(L"Plugins", Utf8ToWide(id).c_str(), nullptr, SettingsIni().c_str());
            SendHttp(s, 200, "OK", "application/json", BuildPluginsJson(), "Cache-Control: no-store\r\n");
        }
    } else if (pathStr == "/api/plugins/code" && method == "GET") {
        std::string id = GetQueryParam(rawUrl, "id");
        if (!IsValidPluginId(id)) {
            SendHttp(s, 400, "Bad Request", "text/plain", "Invalid plugin id");
        } else {
            std::wstring cp = GetPluginsDirW() + L"\\" + Utf8ToWide(id) + L"\\main.js";
            if (!FileExistsW(cp)) SendHttp(s, 404, "Not Found", "text/plain", "Plugin code not found");
            else StreamLocalFile(s, cp, false, "text/javascript; charset=utf-8");
        }
    } else if (pathStr == "/api/plugins/scaffold" && method == "POST") {
        std::wstring chosenDir;
        if (!ShowFolderDialogW(L"Choose Folder to Export OpenDesk Starter Extension", chosenDir)) {
            SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":true}");
        } else {
            std::wstring pkgFile = chosenDir + L"\\my-opendesk-extension.odext.json";
            std::wstring mdFile  = chosenDir + L"\\OPENDESK-EXTENSION-README.md";
            std::string starterJson =
                "{\n"
                "  \"id\": \"dev.hello-opendesk\",\n"
                "  \"name\": \"My Custom OpenDesk Extension\",\n"
                "  \"version\": \"1.0.0\",\n"
                "  \"author\": \"Your Name\",\n"
                "  \"category\": \"Developer\",\n"
                "  \"description\": \"Sample OpenDesk extension showing registerCommand, openModal, toast, and status badge APIs.\",\n"
                "  \"permissions\": \"ui:modal,ui:toast,commands,status\",\n"
                "  \"code\": \"api.registerCommand('Hello Extension', function(){ var tab = api.getActiveTab(); api.openModal('Hello from My Extension', '<p>Active tab: <strong>' + (tab ? tab.title : 'Home Workspace') + '</strong></p><p>Edit <code>my-opendesk-extension.odext.json</code> and re-install via Extensions -> Install Local Extension.</p>'); }); api.toast('My Custom OpenDesk Extension loaded!');\"\n"
                "}\n";
            std::string readme =
                "# OpenDesk Extension Developer Starter Kit\n\n"
                "Build extensions for OpenDesk Suite just like VS Code / Chrome extensions.\n\n"
                "## Available `api` Methods inside `code`\n"
                "- `api.registerCommand(label, handler)` — Adds a runnable command to Extensions & Tools menu\n"
                "- `api.openModal(title, htmlContent, buttons)` — Opens a native desktop dialog\n"
                "- `api.toast(message)` — Displays a desktop notification toast\n"
                "- `api.setStatusBadge(text)` — Updates the extension badge in the status bar\n"
                "- `api.setAccentColor(hex)` — Customizes the workspace brand accent color\n"
                "- `api.getActiveTab()` — Returns `{ key, title, filePath, dirty }` or `null`\n"
                "- `api.openNewDoc(appKey)` — Opens a new `'word' | 'grid' | 'deck' | 'pdf'` tab\n"
                "- `api.storage.get(key)` / `api.storage.set(key, val)` — Scoped local extension storage\n\n"
                "## Install & Test\n"
                "1. Edit `my-opendesk-extension.odext.json`\n"
                "2. In OpenDesk, open **Extensions → Developer Studio → Install Local Extension (.odext / .json)**\n";
            std::string err;
            if (WriteFileAtomicW(pkgFile, starterJson.data(), starterJson.size(), err) &&
                WriteFileAtomicW(mdFile, readme.data(), readme.size(), err)) {
                SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":false,\"saved\":true,\"path\":\"" + JsonEsc(WideToUtf8(pkgFile)) + "\"}");
            } else {
                SendHttp(s, 500, "Internal Server Error", "application/json", "{\"error\":\"" + JsonEsc(err) + "\"}");
            }
        }
    } else if (pathStr == "/api/diagnostics/export" && method == "POST") {
        std::string content = JsonGetStr(body, "content");
        std::wstring chosen;
        if (!ShowSaveFileDialogW(L"OpenDesk-Diagnostics.txt", "word", chosen)) {
            SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":true}");
        } else {
            std::string err;
            if (WriteFileAtomicW(chosen, content.data(), content.size(), err)) {
                SendHttp(s, 200, "OK", "application/json", "{\"saved\":true,\"path\":\"" + JsonEsc(WideToUtf8(chosen)) + "\"}");
            } else {
                SendHttp(s, 500, "Internal Server Error", "application/json", "{\"error\":\"" + JsonEsc(err) + "\"}");
            }
        }
    } else if (pathStr == "/api/cloud/register" && method == "POST") {
        if (ReadSettingStr(L"Privacy", L"OfflineMode", L"0") == "1") {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Offline Mode is enabled in Settings. Disable it to sign up for optional Cloud Backup.\"}");
        } else {
            DWORD sc = 0; std::string resp;
            if (!WinHttpRequestEx(L"POST", std::wstring(CLOUD_BASE_URL) + L"/api/cloud/register", body, L"application/json", L"", sc, resp)) {
                SendHttp(s, 502, "Bad Gateway", "application/json", "{\"error\":\"Could not reach OpenDesk Cloud Backup service.\"}");
            } else {
                if (sc == 200) {
                    std::string tok = JsonGetStr(resp, "token");
                    std::string em = JsonGetStr(resp, "email");
                    std::string dn = JsonGetStr(resp, "displayName");
                    if (!tok.empty()) {
                        WriteSettingStr(L"Cloud", L"Token", tok);
                        WriteSettingStr(L"Cloud", L"Email", em);
                        WriteSettingStr(L"Cloud", L"DisplayName", dn);
                    }
                }
                SendHttp(s, (int)sc, sc == 200 ? "OK" : "Error", "application/json", resp);
            }
        }
    } else if (pathStr == "/api/cloud/login" && method == "POST") {
        if (ReadSettingStr(L"Privacy", L"OfflineMode", L"0") == "1") {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Offline Mode is enabled in Settings. Disable it to sign in to optional Cloud Backup.\"}");
        } else {
            DWORD sc = 0; std::string resp;
            if (!WinHttpRequestEx(L"POST", std::wstring(CLOUD_BASE_URL) + L"/api/cloud/login", body, L"application/json", L"", sc, resp)) {
                SendHttp(s, 502, "Bad Gateway", "application/json", "{\"error\":\"Could not reach OpenDesk Cloud Backup service.\"}");
            } else {
                if (sc == 200) {
                    std::string tok = JsonGetStr(resp, "token");
                    std::string em = JsonGetStr(resp, "email");
                    std::string dn = JsonGetStr(resp, "displayName");
                    if (!tok.empty()) {
                        WriteSettingStr(L"Cloud", L"Token", tok);
                        WriteSettingStr(L"Cloud", L"Email", em);
                        WriteSettingStr(L"Cloud", L"DisplayName", dn);
                    }
                }
                SendHttp(s, (int)sc, sc == 200 ? "OK" : "Error", "application/json", resp);
            }
        }
    } else if (pathStr == "/api/cloud/logout" && method == "POST") {
        WriteSettingStr(L"Cloud", L"Token", "");
        WriteSettingStr(L"Cloud", L"Email", "");
        WriteSettingStr(L"Cloud", L"DisplayName", "");
        WriteSettingStr(L"Cloud", L"SyncMode", "manual");
        SendHttp(s, 200, "OK", "application/json", BuildStatusJson());
    } else if (pathStr == "/api/cloud/config" && method == "POST") {
        std::string sm = JsonGetStr(body, "syncMode");
        std::string enc = JsonGetStr(body, "encrypt");
        if (!sm.empty()) WriteSettingStr(L"Cloud", L"SyncMode", sm);
        if (!enc.empty()) WriteSettingStr(L"Cloud", L"Encrypt", enc);
        SendHttp(s, 200, "OK", "application/json", BuildStatusJson());
    } else if (pathStr == "/api/cloud/list" && method == "GET") {
        if (ReadSettingStr(L"Privacy", L"OfflineMode", L"0") == "1") {
            SendHttp(s, 200, "OK", "application/json", "{\"signedIn\":false,\"offlineMode\":true,\"usedBytes\":0,\"quotaBytes\":524288000,\"items\":[]}");
        } else {
        std::string tok = ReadSettingStr(L"Cloud", L"Token", L"");
        if (tok.empty()) {
            SendHttp(s, 200, "OK", "application/json", "{\"signedIn\":false,\"usedBytes\":0,\"quotaBytes\":524288000,\"items\":[]}");
        } else {
            DWORD sc = 0; std::string resp;
            if (!WinHttpRequestEx(L"GET", std::wstring(CLOUD_BASE_URL) + L"/api/cloud/list", "", L"", Utf8ToWide(tok), sc, resp)) {
                SendHttp(s, 200, "OK", "application/json", "{\"signedIn\":true,\"offline\":true,\"usedBytes\":0,\"quotaBytes\":524288000,\"items\":[]}");
            } else {
                SendHttp(s, (int)sc, sc == 200 ? "OK" : "Error", "application/json", resp, "Cache-Control: no-store\r\n");
            }
        }
        }
    } else if (pathStr == "/api/cloud/upload" && method == "POST") {
        if (ReadSettingStr(L"Privacy", L"OfflineMode", L"0") == "1") {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Strict Offline Mode is active in Settings.\"}");
        } else {
        std::string tok = ReadSettingStr(L"Cloud", L"Token", L"");
        std::string email = ReadSettingStr(L"Cloud", L"Email", L"");
        bool doEnc = ReadSettingStr(L"Cloud", L"Encrypt", L"1") == "1";
        if (tok.empty()) {
            SendHttp(s, 401, "Unauthorized", "application/json", "{\"error\":\"Sign in to Optional Cloud Backup first.\"}");
        } else {
            std::string targetPath = JsonGetStr(body, "path");
            std::vector<std::string> toUpload;
            if (!targetPath.empty()) {
                toUpload.push_back(targetPath);
            } else {
                EnterCriticalSection(&g_lock);
                auto items = LoadRecentUnlocked();
                LeaveCriticalSection(&g_lock);
                for (const auto& it : items) if (FileExistsW(Utf8ToWide(it.path))) toUpload.push_back(it.path);
            }
            int uploaded = 0;
            std::string lastErr;
            for (const auto& p : toUpload) {
                std::string raw;
                if (!ReadWholeFileW(Utf8ToWide(p), raw)) continue;
                std::string payload = doEnc ? EncryptLocalPayload(raw, email + ":" + tok) : raw;
                std::string name = BaseNameUtf8(p);
                std::string appKey = DetectAppKeyFromPath(p);
                std::ostringstream url;
                url << WideToUtf8(CLOUD_BASE_URL) << "/api/cloud/upload?name=" << UrlEncode(name)
                    << "&appKey=" << appKey << "&encrypted=" << (doEnc ? "1" : "0");
                DWORD sc = 0; std::string resp;
                if (WinHttpRequestEx(L"POST", Utf8ToWide(url.str()), payload, L"application/octet-stream", Utf8ToWide(tok), sc, resp) && sc == 200) {
                    uploaded++;
                } else {
                    lastErr = JsonGetStr(resp, "error");
                    if (lastErr.empty()) lastErr = "Upload failed";
                }
            }
            std::ostringstream out;
            out << "{\"uploaded\":" << uploaded << ",\"encrypted\":" << (doEnc ? "true" : "false")
                << ",\"error\":\"" << JsonEsc(lastErr) << "\"}";
            SendHttp(s, 200, "OK", "application/json", out.str());
        }
        }
    } else if (pathStr == "/api/cloud/restore" && method == "POST") {
        if (ReadSettingStr(L"Privacy", L"OfflineMode", L"0") == "1") {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Strict Offline Mode is active in Settings.\"}");
        } else {
        std::string tok = ReadSettingStr(L"Cloud", L"Token", L"");
        std::string email = ReadSettingStr(L"Cloud", L"Email", L"");
        std::string id = JsonGetStr(body, "id");
        std::string name = JsonGetStr(body, "name");
        std::string appKey = JsonGetStr(body, "appKey");
        if (tok.empty() || id.empty()) {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Missing cloud session or backup ID.\"}");
        } else {
            DWORD sc = 0; std::string blob;
            if (!WinHttpRequestEx(L"GET", std::wstring(CLOUD_BASE_URL) + L"/api/cloud/download?id=" + Utf8ToWide(id), "", L"", Utf8ToWide(tok), sc, blob) || sc != 200) {
                SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Could not download cloud backup snapshot.\"}");
            } else {
                std::string plain;
                if (!DecryptLocalPayload(blob, email + ":" + tok, plain)) {
                    SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Decryption verification failed (integrity mismatch).\"}");
                } else {
                    std::wstring chosen;
                    if (!ShowSaveFileDialogW(Utf8ToWide(name.empty() ? "Restored.docx" : name), appKey, chosen)) {
                        SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":true}");
                    } else {
                        std::string err;
                        if (WriteFileAtomicW(chosen, plain.data(), plain.size(), err)) {
                            std::string outPath = WideToUtf8(chosen);
                            TouchRecentDocument(outPath, appKey);
                            SendHttp(s, 200, "OK", "application/json", "{\"restored\":true,\"name\":\"" + JsonEsc(BaseNameUtf8(outPath)) + "\",\"path\":\"" + JsonEsc(outPath) + "\"}");
                        } else {
                            SendHttp(s, 500, "Internal Server Error", "application/json", "{\"error\":\"" + JsonEsc(err) + "\"}");
                        }
                    }
                }
            }
        }
        }
    } else if (pathStr == "/api/cloud/delete" && method == "POST") {
        if (ReadSettingStr(L"Privacy", L"OfflineMode", L"0") == "1") {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Strict Offline Mode is active in Settings.\"}");
        } else {
        std::string tok = ReadSettingStr(L"Cloud", L"Token", L"");
        std::string id = JsonGetStr(body, "id");
        DWORD sc = 0; std::string resp;
        WinHttpRequestEx(L"DELETE", std::wstring(CLOUD_BASE_URL) + L"/api/cloud/delete?id=" + Utf8ToWide(id), "", L"", Utf8ToWide(tok), sc, resp);
        SendHttp(s, 200, "OK", "application/json", resp.empty() ? "{\"deleted\":true}" : resp);
        }
    } else if (pathStr == "/api/associations" && method == "GET") {
        SendHttp(s, 200, "OK", "application/json", BuildFileAssociationsJson(), "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/associations/set" && method == "POST") {
        std::string key = JsonGetStr(body, "key");
        bool enable = JsonHasTrue(body, "enable");
        if (key.empty()) key = "all";
        RegisterModuleAssociations(key, enable);
        SendHttp(s, 200, "OK", "application/json", BuildFileAssociationsJson(), "Cache-Control: no-store\r\n");
    } else if (pathStr == "/api/associations/open-windows-settings" && method == "POST") {
        ShellExecuteW(nullptr, L"open", L"ms-settings:defaultapps", nullptr, nullptr, SW_SHOWNORMAL);
        SendHttp(s, 200, "OK", "application/json", "{\"opened\":true}");
    } else if (pathStr == "/api/settings/reset" && method == "POST") {
        WriteSettingStr(L"UI", L"Theme", "light");
        WriteSettingStr(L"UI", L"Lang", "en");
        WriteSettingStr(L"UI", L"HighContrast", "0");
        WriteSettingStr(L"UI", L"ReduceMotion", "0");
        WriteSettingStr(L"UI", L"UiZoom", "100");
        WriteSettingStr(L"UI", L"StartupMode", "home");
        WriteSettingStr(L"UI", L"GpuMode", "webgl");
        WriteSettingStr(L"UI", L"ToolbarItems", "new,open,backup,defaults,lang,theme");
        WriteSettingStr(L"UI", L"ConfirmClose", "1");
        WriteSettingStr(L"Updates", L"IgnorePopup", "0");
        WriteSettingStr(L"Updates", L"SkipVersion", "");
        WriteSettingStr(L"Privacy", L"OfflineMode", "0");
        WriteSettingStr(L"Backup", L"AutoOnSave", "1");
        WriteSettingStr(L"Backup", L"Retention", "100");
        SendHttp(s, 200, "OK", "application/json", BuildStatusJson());
    } else if (pathStr == "/api/install" && method == "POST") {
        if (ReadSettingStr(L"Privacy", L"OfflineMode", L"0") == "1") {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Strict Offline Mode is enabled in Settings. Disable it to download engines.\"}");
        } else {
            std::string target = JsonGetStr(body, "key");
            for (int i = 0; i < 4; ++i) {
                if (target == "all" || target == MODULES[i].key) TriggerModuleInstall(i);
            }
            SendHttp(s, 200, "OK", "application/json", BuildStatusJson(), "Cache-Control: no-store\r\n");
        }
    } else if (pathStr == "/api/cancel" && method == "POST") {
        std::string target = JsonGetStr(body, "key");
        for (int i = 0; i < 4; ++i) {
            if (target == "all" || target == MODULES[i].key) InterlockedExchange(&g_cancelFlags[i], 1);
        }
        SendHttp(s, 200, "OK", "application/json", "{\"cancelled\":true}");
    } else if (pathStr == "/api/settings" && method == "POST") {
        std::string theme = JsonGetStr(body, "theme");
        std::string lang = JsonGetStr(body, "lang");
        std::string highC = JsonGetStr(body, "highContrast");
        std::string redMot = JsonGetStr(body, "reduceMotion");
        std::string uiZoom = JsonGetStr(body, "uiZoom");
        std::string startupM = JsonGetStr(body, "startupMode");
        std::string gpuM = JsonGetStr(body, "gpuMode");
        std::string tbItems = JsonGetStr(body, "toolbarItems");
        std::string terms = JsonGetStr(body, "termsAccepted");
        std::string autoBk = JsonGetStr(body, "autoBackupOnSave");
        std::string author = JsonGetStr(body, "authorName");
        std::string firstDone = JsonGetStr(body, "firstSetupDone");
        std::string confClose = JsonGetStr(body, "confirmClose");
        std::string dlPopup = JsonGetStr(body, "downloadPopup");
        std::string ignUpd = JsonGetStr(body, "ignoreUpdatePopup");
        std::string skipVer = JsonGetStr(body, "skipUpdateVersion");
        std::string offlineM = JsonGetStr(body, "offlineMode");
        std::string retention = JsonGetStr(body, "backupRetention");
        if (!theme.empty()) WriteSettingStr(L"UI", L"Theme", theme);
        if (!lang.empty()) WriteSettingStr(L"UI", L"Lang", lang);
        if (!highC.empty()) WriteSettingStr(L"UI", L"HighContrast", highC);
        if (!redMot.empty()) WriteSettingStr(L"UI", L"ReduceMotion", redMot);
        if (!uiZoom.empty()) WriteSettingStr(L"UI", L"UiZoom", uiZoom);
        if (!startupM.empty()) WriteSettingStr(L"UI", L"StartupMode", startupM);
        if (!gpuM.empty()) WriteSettingStr(L"UI", L"GpuMode", gpuM);
        if (body.find("\"toolbarItems\"") != std::string::npos) WriteSettingStr(L"UI", L"ToolbarItems", tbItems);
        if (!terms.empty()) WriteSettingStr(L"Legal", L"TermsAccepted", terms);
        if (!firstDone.empty()) WriteSettingStr(L"UI", L"FirstSetupDone", firstDone);
        if (!confClose.empty()) WriteSettingStr(L"UI", L"ConfirmClose", confClose);
        if (!dlPopup.empty()) {
            WriteSettingStr(L"UI", L"DownloadPopup", dlPopup);
            SyncDownloadWatcherAutoStart(dlPopup == "1");
        }
        if (!ignUpd.empty()) WriteSettingStr(L"Updates", L"IgnorePopup", ignUpd);
        if (body.find("\"skipUpdateVersion\"") != std::string::npos) WriteSettingStr(L"Updates", L"SkipVersion", skipVer);
        if (!offlineM.empty()) WriteSettingStr(L"Privacy", L"OfflineMode", offlineM);
        if (!autoBk.empty()) WriteSettingStr(L"Backup", L"AutoOnSave", autoBk);
        if (!retention.empty()) WriteSettingStr(L"Backup", L"Retention", retention);
        if (body.find("\"authorName\"") != std::string::npos) WriteSettingStr(L"User", L"AuthorName", author);
        SendHttp(s, 200, "OK", "application/json", BuildStatusJson());
    } else if (pathStr == "/api/app/dirty" && method == "POST") {
        bool hasUnsaved = JsonHasTrue(body, "unsaved");
        InterlockedExchange(&g_hasUnsavedDocs, hasUnsaved ? 1 : 0);
        SendHttp(s, 200, "OK", "application/json", "{\"ok\":true}");
    } else if (pathStr == "/api/app/exit" && method == "POST") {
        SendHttp(s, 200, "OK", "application/json", "{\"exiting\":true}");
        InterlockedExchange(&g_allowClose, 1);
        InterlockedExchange(&g_running, 0);
        if (g_mainWnd && IsWindow(g_mainWnd)) {
            PostMessageW(g_mainWnd, WM_APP_FORCE_CLOSE, 0, 0);
        }
    } else if (pathStr == "/api/open-data-dir" && method == "POST") {
        ShellExecuteW(nullptr, L"open", g_dataDir.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
        SendHttp(s, 200, "OK", "application/json", "{\"opened\":true}");
    } else if (pathStr == "/api/onedrive/launch" && method == "POST") {
        wchar_t lad[MAX_PATH] = {};
        std::wstring od;
        if (SUCCEEDED(SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA, nullptr, 0, lad))) {
            std::wstring cand = std::wstring(lad) + L"\\Microsoft\\OneDrive\\OneDrive.exe";
            if (FileExistsW(cand)) od = cand;
        }
        if (od.empty() && FileExistsW(L"C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe")) {
            od = L"C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe";
        }
        if (od.empty() && FileExistsW(L"C:\\Program Files (x86)\\Microsoft OneDrive\\OneDrive.exe")) {
            od = L"C:\\Program Files (x86)\\Microsoft OneDrive\\OneDrive.exe";
        }
        if (!od.empty()) {
            ShellExecuteW(nullptr, L"open", od.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
            SendHttp(s, 200, "OK", "application/json", "{\"launched\":true}");
        } else {
            SendHttp(s, 404, "Not Found", "application/json", "{\"launched\":false,\"error\":\"OneDrive.exe was not found on this PC.\"}");
        }
    } else if (pathStr == "/api/self-update/check" && method == "POST") {
        if (IsRunningInMsixContainer()) {
            SendHttp(s, 200, "OK", "application/json",
                std::string("{\"reachable\":true,\"currentVersion\":\"") + APP_VERSION_A + "\",\"availableVersion\":\"" + APP_VERSION_A + "\",\"storeManaged\":true,\"updateAvailable\":false,\"message\":\"Updates are delivered automatically by Microsoft Store.\"}");
        } else if (ReadSettingStr(L"Privacy", L"OfflineMode", L"0") == "1") {
            SendHttp(s, 200, "OK", "application/json", "{\"reachable\":false,\"updateAvailable\":false,\"message\":\"Strict Offline Mode is enabled — outbound update check disabled.\"}");
        } else {
        std::string json;
        if (!FetchLatestVersionManifest(json)) {
            SendHttp(s, 200, "OK", "application/json", "{\"reachable\":false,\"updateAvailable\":false,\"message\":\"Offline mode — update server unreachable.\"}");
        } else {
            std::string latest = JsonGetStr(json, "version");
            std::string remoteSha = JsonGetStr(json, "sha256");
            wchar_t curExe[MAX_PATH] = {}; GetModuleFileNameW(nullptr, curExe, MAX_PATH);
            bool newer = !latest.empty() && CompareSemverStr(latest, APP_VERSION_A) > 0;
            std::wstring probe = g_exeDir + L"\\.od_write_probe";
            HANDLE hp = CreateFileW(probe.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_TEMPORARY | FILE_FLAG_DELETE_ON_CLOSE, nullptr);
            bool needsElev = (hp == INVALID_HANDLE_VALUE);
            if (hp != INVALID_HANDLE_VALUE) CloseHandle(hp);
            std::ostringstream out;
            out << "{\"reachable\":true,\"currentVersion\":\"" << APP_VERSION_A
                << "\",\"availableVersion\":\"" << JsonEsc(latest)
                << "\",\"installDir\":\"" << JsonEsc(WideToUtf8(g_exeDir))
                << "\",\"needsElevation\":" << (needsElev ? "true" : "false")
                << ",\"updateAvailable\":" << (newer ? "true" : "false") << "}";
            SendHttp(s, 200, "OK", "application/json", out.str());
        }
        }
    } else if (pathStr == "/api/self-update/apply" && method == "POST") {
        if (IsRunningInMsixContainer()) {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Microsoft Store builds of OpenDesk update automatically via Microsoft Store.\"}");
        } else if (ReadSettingStr(L"Privacy", L"OfflineMode", L"0") == "1") {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Strict Offline Mode is enabled in Settings.\"}");
        } else {
        std::string json;
        if (!FetchLatestVersionManifest(json)) {
            SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"Update server unreachable.\"}");
        } else {
            std::string latest = JsonGetStr(json, "version");
            std::string dlUrl  = JsonGetStr(json, "exeUrl");
            std::string sha    = JsonGetStr(json, "sha256");
            std::string uiUrl  = JsonGetStr(json, "uiUrl");
            std::string uiSha  = JsonGetStr(json, "uiSha256");
            std::string dllUrl = JsonGetStr(json, "webview2DllUrl");
            std::string dllSha = JsonGetStr(json, "webview2DllSha256");

            wchar_t curExe[MAX_PATH] = {}; GetModuleFileNameW(nullptr, curExe, MAX_PATH);
            std::wstring stageDir = g_dataDir + L"\\.update";
            EnsureDirRecursive(stageDir);
            std::wstring stExe = stageDir + L"\\ArtOffice.exe";
            std::wstring stUi  = stageDir + L"\\index.html";
            std::wstring stDll = stageDir + L"\\WebView2Loader.dll";
            DeleteFileW(stExe.c_str());
            DeleteFileW(stUi.c_str());
            DeleteFileW(stDll.c_str());

            std::string err;
            bool ok = true;
            if (dlUrl.rfind("https://", 0) != 0 || sha.empty()) {
                err = "Update manifest missing HTTPS exeUrl or required SHA-256 checksum";
                ok = false;
            } else if (!WinHttpDownload(-1, Utf8ToWide(dlUrl), stExe, err)) {
                ok = false;
            } else if (_wcsicmp(ComputeSha256(stExe).c_str(), Utf8ToWide(sha).c_str()) != 0) {
                DeleteFileW(stExe.c_str());
                err = "Application EXE SHA-256 verification mismatch";
                ok = false;
            }
            bool hasUi = false;
            if (ok && !uiUrl.empty()) {
                if (uiUrl.rfind("https://", 0) != 0 || uiSha.empty()) {
                    err = "Update UI manifest missing HTTPS URL or SHA-256";
                    ok = false;
                } else if (!WinHttpDownload(-1, Utf8ToWide(uiUrl), stUi, err)) {
                    ok = false;
                } else if (_wcsicmp(ComputeSha256(stUi).c_str(), Utf8ToWide(uiSha).c_str()) != 0) {
                    DeleteFileW(stUi.c_str());
                    err = "UI index.html SHA-256 verification mismatch";
                    ok = false;
                } else {
                    hasUi = true;
                }
            }
            bool hasDll = false;
            if (ok && !dllUrl.empty() && dllUrl.rfind("https://", 0) == 0 && !dllSha.empty()) {
                if (WinHttpDownload(-1, Utf8ToWide(dllUrl), stDll, err)) {
                    if (_wcsicmp(ComputeSha256(stDll).c_str(), Utf8ToWide(dllSha).c_str()) == 0) {
                        hasDll = true;
                    } else {
                        DeleteFileW(stDll.c_str());
                    }
                }
            }

            struct LauncherStage {
                const char* urlKey;
                const char* shaKey;
                const wchar_t* destName;
                std::wstring stagedPath;
                bool ready = false;
            };
            LauncherStage launchers[5] = {
                { "suiteExeUrl", "suiteExeSha256", L"OpenDesk.exe", stageDir + L"\\OpenDesk.exe", false },
                { "wordExeUrl",  "wordExeSha256",  L"OpenDesk Word.exe", stageDir + L"\\OpenDesk Word.exe", false },
                { "gridExeUrl",  "gridExeSha256",  L"OpenDesk Excel.exe", stageDir + L"\\OpenDesk Excel.exe", false },
                { "deckExeUrl",  "deckExeSha256",  L"OpenDesk Presentation.exe", stageDir + L"\\OpenDesk Presentation.exe", false },
                { "pdfExeUrl",   "pdfExeSha256",   L"OpenDesk PDF.exe", stageDir + L"\\OpenDesk PDF.exe", false }
            };
            if (ok) {
                for (auto& l : launchers) {
                    DeleteFileW(l.stagedPath.c_str());
                    std::string lUrl = JsonGetStr(json, l.urlKey);
                    std::string lSha = JsonGetStr(json, l.shaKey);
                    if (!lUrl.empty() && lUrl.rfind("https://", 0) == 0 && !lSha.empty()) {
                        std::string lErr;
                        if (WinHttpDownload(-1, Utf8ToWide(lUrl), l.stagedPath, lErr) &&
                            _wcsicmp(ComputeSha256(l.stagedPath).c_str(), Utf8ToWide(lSha).c_str()) == 0) {
                            l.ready = true;
                        } else {
                            DeleteFileW(l.stagedPath.c_str());
                        }
                    }
                }
            }

            if (!ok) {
                SendHttp(s, 400, "Bad Request", "application/json", "{\"error\":\"" + JsonEsc(err) + "\"}");
            } else {
                // Determine if $INSTDIR requires UAC elevation (e.g. C:\Program Files\OpenDesk)
                std::wstring probe = g_exeDir + L"\\.od_write_probe";
                HANDLE hp = CreateFileW(probe.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_TEMPORARY | FILE_FLAG_DELETE_ON_CLOSE, nullptr);
                bool needsElev = (hp == INVALID_HANDLE_VALUE);
                if (hp != INVALID_HANDLE_VALUE) CloseHandle(hp);

                DWORD pid = GetCurrentProcessId();
                std::wstring cmdFile = stageDir + L"\\apply-update.cmd";
                std::ostringstream bat;
                bat << "@echo off\r\n"
                    << "chcp 65001 >nul\r\n"
                    << "setlocal\r\n"
                    << "set \"PID=" << pid << "\"\r\n"
                    << "for /L %%i in (1,1,20) do (\r\n"
                    << "  tasklist /FI \"PID eq %PID%\" 2>nul | find \"%PID%\" >nul\r\n"
                    << "  if errorlevel 1 goto DO_SWAP\r\n"
                    << "  ping -n 2 127.0.0.1 >nul\r\n"
                    << ")\r\n"
                    << "taskkill /F /PID %PID% >nul 2>&1\r\n"
                    << ":DO_SWAP\r\n"
                    << "for /L %%j in (1,1,15) do (\r\n"
                    << "  move /Y \"" << WideToUtf8(curExe) << "\" \"" << WideToUtf8(curExe) << ".old\" >nul 2>&1 && goto COPY_NEW\r\n"
                    << "  ping -n 2 127.0.0.1 >nul\r\n"
                    << ")\r\n"
                    << "goto RELAUNCH\r\n"
                    << ":COPY_NEW\r\n"
                    << "if not exist \"" << WideToUtf8(g_uiDir) << "\" mkdir \"" << WideToUtf8(g_uiDir) << "\"\r\n"
                    << "copy /Y \"" << WideToUtf8(stExe) << "\" \"" << WideToUtf8(curExe) << "\" >nul || (move /Y \"" << WideToUtf8(curExe) << ".old\" \"" << WideToUtf8(curExe) << "\" >nul 2>&1 & goto RELAUNCH)\r\n";
                if (hasUi) {
                    bat << "copy /Y \"" << WideToUtf8(stUi) << "\" \"" << WideToUtf8(g_uiDir + L"\\index.html") << "\" >nul\r\n";
                }
                if (hasDll) {
                    bat << "copy /Y \"" << WideToUtf8(stDll) << "\" \"" << WideToUtf8(g_exeDir + L"\\WebView2Loader.dll") << "\" >nul\r\n";
                }
                for (const auto& l : launchers) {
                    if (l.ready) {
                        bat << "copy /Y \"" << WideToUtf8(l.stagedPath) << "\" \"" << WideToUtf8(g_exeDir + L"\\" + l.destName) << "\" >nul\r\n";
                    }
                }
                bat << "ie4uinit.exe -show >nul 2>&1\r\n";
                bat << "del /F /Q \"" << WideToUtf8(curExe) << ".old\" >nul 2>&1\r\n";
                std::string safeVer;
                for (char c : latest) if ((c >= '0' && c <= '9') || c == '.') safeVer += c;
                if (!safeVer.empty()) {
                    bat << "reg add \"" << (needsElev ? "HKLM" : "HKCU")
                        << "\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\OpenDesk\" /v DisplayVersion /t REG_SZ /d \""
                        << safeVer << "\" /f >nul 2>&1\r\n";
                }
                bat << ":RELAUNCH\r\n";
                if (needsElev) {
                    bat << "explorer.exe \"" << WideToUtf8(curExe) << "\"\r\n";
                } else {
                    bat << "start \"\" \"" << WideToUtf8(curExe) << "\"\r\n";
                }
                bat << "del /F /Q \"%~f0\" >nul 2>&1\r\n";
                std::string batStr = bat.str();
                std::string wErr;
                if (!WriteFileAtomicW(cmdFile, batStr.data(), batStr.size(), wErr)) {
                    SendHttp(s, 500, "Internal Server Error", "application/json", "{\"error\":\"Could not stage updater helper script: " + JsonEsc(wErr) + "\"}");
                    closesocket(s);
                    return 0;
                }

                bool launched = false;
                if (needsElev) {
                    HRESULT coHr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
                    std::wstring args = L"/C \"" + cmdFile + L"\"";
                    HINSTANCE hi = ShellExecuteW(g_mainWnd, L"runas", L"cmd.exe", args.c_str(), nullptr, SW_HIDE);
                    launched = ((INT_PTR)hi > 32);
                    if (SUCCEEDED(coHr)) CoUninitialize();
                    if (!launched) {
                        SendHttp(s, 400, "Bad Request", "application/json",
                            "{\"error\":\"Administrator UAC approval was cancelled. Re-try and click Yes to update OpenDesk in Program Files.\"}");
                    }
                } else {
                    std::wstring cmdLine = L"cmd.exe /C \"" + cmdFile + L"\"";
                    STARTUPINFOW si{}; si.cb = sizeof(si);
                    PROCESS_INFORMATION pi{};
                    std::vector<wchar_t> cbuf(cmdLine.begin(), cmdLine.end()); cbuf.push_back(0);
                    if (CreateProcessW(nullptr, cbuf.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi)) {
                        CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
                        launched = true;
                    } else {
                        SendHttp(s, 500, "Internal Server Error", "application/json", "{\"error\":\"Could not launch update installer helper.\"}");
                    }
                }

                if (launched) {
                    std::ostringstream okOut;
                    okOut << "{\"updated\":true,\"restarting\":true,\"version\":\"" << JsonEsc(latest)
                          << "\",\"message\":\"Verified OpenDesk v" << JsonEsc(latest)
                          << " (EXE + UI). Closing and relaunching new version now...\"}";
                    SendHttp(s, 200, "OK", "application/json", okOut.str());
                    closesocket(s);
                    Sleep(350);
                    InterlockedExchange(&g_allowClose, 1);
                    InterlockedExchange(&g_running, 0);
                    if (g_mainWnd && IsWindow(g_mainWnd)) PostMessageW(g_mainWnd, WM_APP_FORCE_CLOSE, 0, 0);
                    Sleep(300);
                    ExitProcess(0);
                }
            }
        }
        }
    } else if (pathStr.rfind("/modules/", 0) == 0) {
        std::string rest = pathStr.substr(9);
        size_t slash = rest.find('/');
        std::string key = slash == std::string::npos ? rest : rest.substr(0, slash);
        std::string rel = slash == std::string::npos ? "index.html" : rest.substr(slash + 1);
        if (rel.empty()) rel = "index.html";
        int foundIdx = -1;
        for (int i = 0; i < 4; ++i) if (key == MODULES[i].key) foundIdx = i;
        if (foundIdx < 0) {
            SendHttp(s, 404, "Not Found", "text/plain", "Unknown module");
        } else {
            std::wstring root = FindModuleIndexDir(foundIdx);
            if (root.empty()) {
                SendHttp(s, 404, "Not Found", "text/plain", "Module not downloaded yet");
            } else {
                std::wstring cleanDir = EnsureModuleBrandCleanDir(foundIdx, root);
                std::wstring relW = Utf8ToWide(rel);
                std::replace(relW.begin(), relW.end(), L'/', L'\\');
                std::wstring targetPath = cleanDir + L"\\" + relW;
                if (cleanDir != root && !FileExistsW(targetPath)) targetPath = root + L"\\" + relW;
                bool isImmutable = (rel != "index.html" && rel.find(".html") == std::string::npos);
                StreamLocalFile(s, targetPath, true, nullptr, method == "HEAD", isImmutable, isImmutable ? GetHttpHeaderValue(hdrBlock, "if-none-match") : "");
            }
        }
    } else if (pathStr == "/" || pathStr == "/index.html") {
        StreamIndexHtmlWithToken(s, g_uiDir + L"\\index.html", method == "HEAD");
    } else {
        std::string rel = pathStr.substr(1);
        std::wstring relW = Utf8ToWide(rel);
        std::replace(relW.begin(), relW.end(), L'/', L'\\');
        StreamLocalFile(s, g_uiDir + L"\\" + relW, false, nullptr, method == "HEAD", false);
    }

    closesocket(s);
    return 0;
}

// --- Native Win32 + WebView2 COM Event Handlers ---
class Wv2NewWindowHandler final : public ICoreWebView2NewWindowRequestedEventHandler {
    std::atomic<LONG> m_ref{1};
public:
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_ICoreWebView2NewWindowRequestedEventHandler) {
            *ppv = static_cast<ICoreWebView2NewWindowRequestedEventHandler*>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return (ULONG)++m_ref; }
    ULONG STDMETHODCALLTYPE Release() override {
        LONG r = --m_ref;
        if (r == 0) delete this;
        return (ULONG)r;
    }
    HRESULT STDMETHODCALLTYPE Invoke(ICoreWebView2*, ICoreWebView2NewWindowRequestedEventArgs* args) override {
        LPWSTR uri = nullptr;
        if (args && SUCCEEDED(args->get_Uri(&uri)) && uri) {
            std::wstring u(uri);
            CoTaskMemFree(uri);
            args->put_Handled(TRUE);
            std::wstring pW = std::to_wstring(g_serverPort);
            if (u.rfind(L"http://127.0.0.1:" + pW, 0) == 0 || u.rfind(L"http://localhost:" + pW, 0) == 0) {
                if (g_wv) g_wv->Navigate(u.c_str());
            } else if (u.rfind(L"http://", 0) == 0 || u.rfind(L"https://", 0) == 0) {
                ShellExecuteW(nullptr, L"open", u.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
            }
        }
        return S_OK;
    }
};

class Wv2TitleHandler final : public ICoreWebView2DocumentTitleChangedEventHandler {
    std::atomic<LONG> m_ref{1};
public:
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_ICoreWebView2DocumentTitleChangedEventHandler) {
            *ppv = static_cast<ICoreWebView2DocumentTitleChangedEventHandler*>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return (ULONG)++m_ref; }
    ULONG STDMETHODCALLTYPE Release() override {
        LONG r = --m_ref;
        if (r == 0) delete this;
        return (ULONG)r;
    }
    HRESULT STDMETHODCALLTYPE Invoke(ICoreWebView2* sender, IUnknown*) override {
        LPWSTR title = nullptr;
        if (sender && g_mainWnd && SUCCEEDED(sender->get_DocumentTitle(&title)) && title) {
            std::wstring t(title);
            CoTaskMemFree(title);
            if (t.empty()) t = L"OpenDesk Suite";
            SetWindowTextW(g_mainWnd, t.c_str());
        }
        return S_OK;
    }
};

class Wv2WindowCloseHandler final : public ICoreWebView2WindowCloseRequestedEventHandler {
    std::atomic<LONG> m_ref{1};
public:
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_ICoreWebView2WindowCloseRequestedEventHandler) {
            *ppv = static_cast<ICoreWebView2WindowCloseRequestedEventHandler*>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return (ULONG)++m_ref; }
    ULONG STDMETHODCALLTYPE Release() override {
        LONG r = --m_ref;
        if (r == 0) delete this;
        return (ULONG)r;
    }
    HRESULT STDMETHODCALLTYPE Invoke(ICoreWebView2*, IUnknown*) override {
        if (g_mainWnd && IsWindow(g_mainWnd)) {
            PostMessageW(g_mainWnd, WM_APP_FORCE_CLOSE, 0, 0);
        }
        return S_OK;
    }
};

class Wv2CtrlHandler final : public ICoreWebView2CreateCoreWebView2ControllerCompletedHandler {
    std::atomic<LONG> m_ref{1};
public:
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_ICoreWebView2CreateCoreWebView2ControllerCompletedHandler) {
            *ppv = static_cast<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler*>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return (ULONG)++m_ref; }
    ULONG STDMETHODCALLTYPE Release() override {
        LONG r = --m_ref;
        if (r == 0) delete this;
        return (ULONG)r;
    }
    HRESULT STDMETHODCALLTYPE Invoke(HRESULT hr, ICoreWebView2Controller* ctrl) override {
        if (FAILED(hr) || !ctrl) {
            char buf[96]; snprintf(buf, sizeof(buf), "Wv2CtrlHandler failed hr=0x%08lX", (unsigned long)hr);
            LogLine(buf);
            InterlockedExchange(&g_wvFailed, 1);
            if (g_mainWnd) PostMessageW(g_mainWnd, WM_APP_FORCE_CLOSE, 0, 0);
            return hr;
        }
        LogLine("Wv2CtrlHandler succeeded — WebView2 active inside native Win32 window");
        g_wvController = ctrl;
        g_wvController->AddRef();
        g_wvController->get_CoreWebView2(&g_wv);

        RECT rc{};
        if (g_mainWnd) GetClientRect(g_mainWnd, &rc);
        g_wvController->put_Bounds(rc);
        g_wvController->put_IsVisible(TRUE);

        if (g_wv) {
            ICoreWebView2Settings* st = nullptr;
            if (SUCCEEDED(g_wv->get_Settings(&st)) && st) {
                st->put_IsScriptEnabled(TRUE);
                st->put_AreDefaultScriptDialogsEnabled(TRUE);
                st->put_IsWebMessageEnabled(TRUE);
                st->put_AreDefaultContextMenusEnabled(TRUE);
                st->put_AreDevToolsEnabled(FALSE);
                st->put_IsStatusBarEnabled(FALSE);
                st->put_IsBuiltInErrorPageEnabled(TRUE);
                st->Release();
            }
            EventRegistrationToken tok1{}, tok2{}, tok3{};
            auto* nw = new Wv2NewWindowHandler();
            g_wv->add_NewWindowRequested(nw, &tok1);
            nw->Release();
            auto* th = new Wv2TitleHandler();
            g_wv->add_DocumentTitleChanged(th, &tok2);
            th->Release();
            auto* wc = new Wv2WindowCloseHandler();
            g_wv->add_WindowCloseRequested(wc, &tok3);
            wc->Release();

            InterlockedExchange(&g_wvReady, 1);
            g_wv->Navigate(g_startUrl.c_str());
        }
        return S_OK;
    }
};

class Wv2EnvHandler final : public ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler {
    std::atomic<LONG> m_ref{1};
public:
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler) {
            *ppv = static_cast<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler*>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return (ULONG)++m_ref; }
    ULONG STDMETHODCALLTYPE Release() override {
        LONG r = --m_ref;
        if (r == 0) delete this;
        return (ULONG)r;
    }
    HRESULT STDMETHODCALLTYPE Invoke(HRESULT hr, ICoreWebView2Environment* env) override {
        if (FAILED(hr) || !env || !g_mainWnd) {
            char buf[96]; snprintf(buf, sizeof(buf), "Wv2EnvHandler failed hr=0x%08lX", (unsigned long)hr);
            LogLine(buf);
            InterlockedExchange(&g_wvFailed, 1);
            if (g_mainWnd) PostMessageW(g_mainWnd, WM_APP_FORCE_CLOSE, 0, 0);
            return hr;
        }
        LogLine("Wv2EnvHandler succeeded — creating WebView2 controller");
        auto* ch = new Wv2CtrlHandler();
        HRESULT hr2 = env->CreateCoreWebView2Controller(g_mainWnd, ch);
        ch->Release();
        if (FAILED(hr2)) {
            InterlockedExchange(&g_wvFailed, 1);
            if (g_mainWnd) PostMessageW(g_mainWnd, WM_APP_FORCE_CLOSE, 0, 0);
        }
        return hr2;
    }
};

static LRESULT CALLBACK OpenDeskWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    switch (msg) {
        case WM_SIZE:
            if (g_wvController) {
                RECT rc{};
                GetClientRect(hwnd, &rc);
                g_wvController->put_Bounds(rc);
            }
            return 0;
        case WM_SETFOCUS:
            if (g_wvController) {
                g_wvController->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            }
            return 0;
        case WM_APP_FOCUS_WIN:
            if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
            SetForegroundWindow(hwnd);
            return 0;
        case WM_APP_RUN_DIALOG: {
            auto* req = reinterpret_cast<UiDialogRequest*>(wParam);
            if (req) {
                if (req->kind == 1) req->ok = ShowOpenFileDialogDirectW(hwnd, req->resultPath);
                else if (req->kind == 2) req->ok = ShowSaveFileDialogDirectW(hwnd, req->suggestedName, req->appKey, req->resultPath);
                else if (req->kind == 3) req->ok = ShowFolderDialogDirectW(hwnd, req->title.c_str(), req->resultPath);
                else if (req->kind == 4) req->ok = ShowOpenPluginDialogDirectW(hwnd, req->resultPath);
                if (req->doneEvent) SetEvent(req->doneEvent);
            }
            return 0;
        }
        case WM_APP_FORCE_CLOSE:
            InterlockedExchange(&g_allowClose, 1);
            DestroyWindow(hwnd);
            return 0;
        case WM_CLOSE:
            LogLine("WM_CLOSE received — showing in-app exit confirmation");
            if (InterlockedCompareExchange(&g_allowClose, 0, 0) == 0 && g_wv) {
                if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
                SetForegroundWindow(hwnd);
                g_wv->ExecuteScript(
                    L"if (typeof window.showExitModal === 'function') { window.showExitModal(); } else { fetch('/api/app/exit', {method:'POST'}).catch(function(){}); }",
                    nullptr);
                return 0;
            }
            InterlockedExchange(&g_running, 0);
            DestroyWindow(hwnd);
            return 0;
        case WM_DESTROY:
            LogLine("WM_DESTROY received — closing OpenDesk");
            if (g_wv) { g_wv->Release(); g_wv = nullptr; }
            if (g_wvController) { g_wvController->Close(); g_wvController->Release(); g_wvController = nullptr; }
            g_mainWnd = nullptr;
            PostQuitMessage(0);
            return 0;
        default:
            return DefWindowProcW(hwnd, msg, wParam, lParam);
    }
}

typedef HRESULT (STDAPICALLTYPE *PFN_CreateCoreWebView2EnvironmentWithOptions)(
    PCWSTR browserExecutableFolder,
    PCWSTR userDataFolder,
    ICoreWebView2EnvironmentOptions* environmentOptions,
    ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler* environmentCreatedHandler);

static bool EnsureWebView2RuntimeInstalled() {
    HKEY hk = nullptr;
    const wchar_t* k1 = L"SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
    const wchar_t* k2 = L"SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, k1, 0, KEY_READ, &hk) == ERROR_SUCCESS) { RegCloseKey(hk); return true; }
    if (RegOpenKeyExW(HKEY_CURRENT_USER,  k2, 0, KEY_READ, &hk) == ERROR_SUCCESS) { RegCloseKey(hk); return true; }
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, k2, 0, KEY_READ, &hk) == ERROR_SUCCESS) { RegCloseKey(hk); return true; }
    if (IsRunningInMsixContainer()) {
        LogLine("WebView2 Runtime not detected inside MSIX — skipping external setup download (Store Policy 10.2.3)");
        return false;
    }

    LogLine("WebView2 Runtime not detected — downloading official Microsoft Edge WebView2 Bootstrapper...");
    wchar_t tmpDir[MAX_PATH] = {};
    GetTempPathW(MAX_PATH, tmpDir);
    std::wstring setupExe = std::wstring(tmpDir) + L"MicrosoftEdgeWebview2Setup.exe";
    std::string err;
    if (!WinHttpDownload(-1, L"https://go.microsoft.com/fwlink/p/?LinkId=2124703", setupExe, err)) {
        LogLine("WebView2 Runtime download failed: " + err);
        return false;
    }
    STARTUPINFOW si{}; si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    std::wstring cmd = L"\"" + setupExe + L"\" /silent /install";
    std::vector<wchar_t> cbuf(cmd.begin(), cmd.end()); cbuf.push_back(0);
    if (CreateProcessW(nullptr, cbuf.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi)) {
        WaitForSingleObject(pi.hProcess, 180000);
        DWORD rc = 1; GetExitCodeProcess(pi.hProcess, &rc);
        CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
        DeleteFileW(setupExe.c_str());
        char buf[64]; snprintf(buf, sizeof(buf), "WebView2 Runtime installer exited rc=%lu", (unsigned long)rc);
        LogLine(buf);
        return rc == 0;
    }
    return false;
}

static bool RunNativeWebView2Window(HINSTANCE hInst, const std::wstring& url) {
    EnsureWebView2RuntimeInstalled();
    std::wstring dllPath = g_exeDir + L"\\WebView2Loader.dll";
    if (!FileExistsW(dllPath) && !IsRunningInMsixContainer()) {
        std::string err;
        WinHttpDownload(-1, std::wstring(GH_RELEASE_LATEST_BASE) + L"/WebView2Loader.dll", dllPath, err);
    }
    HMODULE hLoader = LoadLibraryW(dllPath.c_str());
    if (!hLoader) hLoader = LoadLibraryW(L"WebView2Loader.dll");
    if (!hLoader) {
        char buf[96]; snprintf(buf, sizeof(buf), "LoadLibrary(WebView2Loader.dll) failed err=%lu", (unsigned long)GetLastError());
        LogLine(buf);
        return false;
    }

    auto pfnCreate = reinterpret_cast<PFN_CreateCoreWebView2EnvironmentWithOptions>(
        GetProcAddress(hLoader, "CreateCoreWebView2EnvironmentWithOptions"));
    if (!pfnCreate) { LogLine("GetProcAddress(CreateCoreWebView2EnvironmentWithOptions) failed"); FreeLibrary(hLoader); return false; }

    g_startUrl = url;
    InterlockedExchange(&g_wvReady, 0);
    InterlockedExchange(&g_wvFailed, 0);
    InterlockedExchange(&g_allowClose, 0);

    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.style = CS_HREDRAW | CS_VREDRAW;
    wc.lpfnWndProc = OpenDeskWndProc;
    wc.hInstance = hInst;
    wc.hIcon = LoadIconW(hInst, MAKEINTRESOURCEW(1));
    wc.hIconSm = (HICON)LoadImageW(hInst, MAKEINTRESOURCEW(1), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_DEFAULTCOLOR);
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hbrBackground = CreateSolidBrush(RGB(243, 245, 248));
    wc.lpszClassName = OPENDESK_WND_CLASS;
    RegisterClassExW(&wc);

    RECT wa{};
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &wa, 0);
    int w = std::max(1024, (int)((wa.right - wa.left) * 0.88));
    int h = std::max(680, (int)((wa.bottom - wa.top) * 0.88));
    int x = wa.left + ((wa.right - wa.left) - w) / 2;
    int y = wa.top + ((wa.bottom - wa.top) - h) / 2;

    g_mainWnd = CreateWindowExW(
        0, OPENDESK_WND_CLASS, L"OpenDesk Suite",
        WS_OVERLAPPEDWINDOW, x, y, w, h,
        nullptr, nullptr, hInst, nullptr);
    if (!g_mainWnd) { FreeLibrary(hLoader); return false; }

    ShowWindow(g_mainWnd, SW_SHOWMAXIMIZED);
    UpdateWindow(g_mainWnd);

    std::wstring wvDataDir = g_dataDir + L"\\webview2-data";
    EnsureDirRecursive(wvDataDir);

    auto* envHandler = new Wv2EnvHandler();
    HRESULT hr = pfnCreate(nullptr, wvDataDir.c_str(), nullptr, envHandler);
    envHandler->Release();
    if (FAILED(hr)) {
        DestroyWindow(g_mainWnd);
        g_mainWnd = nullptr;
        FreeLibrary(hLoader);
        return false;
    }

    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    FreeLibrary(hLoader);
    return InterlockedCompareExchange(&g_wvFailed, 0, 0) == 0;
}

static BOOL CALLBACK FindOpenDeskWinCb(HWND hwnd, LPARAM lParam) {
    if (!IsWindowVisible(hwnd)) return TRUE;
    wchar_t cls[128] = {};
    GetClassNameW(hwnd, cls, 127);
    if (wcscmp(cls, OPENDESK_WND_CLASS) == 0) {
        *(HWND*)lParam = hwnd;
        return FALSE;
    }
    return TRUE;
}

static bool FocusExistingOpenDeskWindow() {
    HWND found = FindWindowW(OPENDESK_WND_CLASS, nullptr);
    if (!found) EnumWindows(FindOpenDeskWinCb, (LPARAM)&found);
    if (!found) return false;
    if (IsIconic(found)) ShowWindow(found, SW_RESTORE);
    SetForegroundWindow(found);
    PostMessageW(found, WM_APP_FOCUS_WIN, 0, 0);
    return true;
}

static bool IsPortHealthy(int port) {
    std::string out;
    std::wstring u = L"http://127.0.0.1:" + std::to_wstring(port) + L"/health";
    return WinHttpGetText(u, out) && out.find("\"ok\":true") != std::string::npos;
}

static HANDLE LaunchDedicatedAppWindow(const std::wstring& url) {
    const wchar_t* cands[4] = {
        L"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        L"C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        L"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        L"C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"
    };
    std::wstring browser;
    for (auto* c : cands) { if (FileExistsW(c)) { browser = c; break; } }
    if (browser.empty()) {
        ShellExecuteW(nullptr, L"open", url.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
        return nullptr;
    }
    std::wstring profileDir = g_dataDir + L"\\ui-profile";
    EnsureDirRecursive(profileDir);
    std::wstring cmd = L"\"" + browser + L"\" --app=" + url +
        L" --start-maximized --user-data-dir=\"" + profileDir +
        L"\" --no-first-run --no-default-browser-check --disable-background-mode";
    STARTUPINFOW si{}; si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    std::vector<wchar_t> buf(cmd.begin(), cmd.end()); buf.push_back(0);
    if (CreateProcessW(nullptr, buf.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &si, &pi)) {
        CloseHandle(pi.hThread);
        return pi.hProcess;
    }
    return nullptr;
}

static DWORD WINAPI ServerAcceptLoop(LPVOID param) {
    SOCKET listenSock = (SOCKET)(UINT_PTR)param;
    while (InterlockedCompareExchange(&g_running, 0, 0) != 0) {
        SOCKET client = accept(listenSock, nullptr, nullptr);
        if (client == INVALID_SOCKET) break;
        HANDLE ht = CreateThread(nullptr, 0, ClientHandler, (LPVOID)(UINT_PTR)client, 0, nullptr);
        if (ht) CloseHandle(ht);
        else closesocket(client);
    }
    return 0;
}

// ============================================================================
// OpenDesk Background Downloads Assistant (--watch)
// Watches Windows Downloads via ReadDirectoryChangesW (0% idle CPU) and displays
// a sleek, non-focus-stealing lower-right corner popup to open newly downloaded
// PDF, Word, Excel, or Presentation files in OpenDesk (running or not).
// ============================================================================

struct DownloadFileInfo {
    bool supported = false;
    const wchar_t* moduleLabel = L"";
    const wchar_t* badgeText = L"";
    COLORREF accent = RGB(29, 99, 237);
};

struct DownloadToastPayload {
    std::wstring fullPath;
    std::wstring fileName;
    std::wstring moduleLabel;
    std::wstring badgeText;
    std::wstring sizeText;
    COLORREF accent = RGB(29, 99, 237);
};

static const wchar_t* WATCHER_MUTEX_NAME = L"Local\\OpenDesk_DownloadWatcher_Mutex_v1";
static const wchar_t* WATCHER_STOP_EVENT = L"Local\\OpenDesk_DownloadWatcher_Stop_v1";
static const wchar_t* WATCHER_HOST_CLASS = L"OpenDeskDownloadWatchHost";
static const wchar_t* WATCHER_TOAST_CLASS = L"OpenDeskDownloadToastCard";

static HWND g_watchHostWnd = nullptr;
static HWND g_activeToastWnd = nullptr;
static HANDLE g_watchStopEvent = nullptr;

static DownloadFileInfo ClassifyDownloadFileW(const std::wstring& fullPath) {
    DownloadFileInfo info{};
    size_t slash = fullPath.find_last_of(L"\\/");
    std::wstring base = (slash != std::wstring::npos) ? fullPath.substr(slash + 1) : fullPath;
    if (base.empty() || base[0] == L'.' || base.rfind(L"~$", 0) == 0) return info;
    size_t dot = base.find_last_of(L'.');
    if (dot == std::wstring::npos) return info;
    std::wstring ext = base.substr(dot);
    for (auto& c : ext) c = (wchar_t)towlower(c);
    if (ext == L".crdownload" || ext == L".part" || ext == L".tmp" || ext == L".opdownload" || ext == L".download") {
        return info;
    }
    if (ext == L".pdf") {
        return { true, L"PDF Document", L"PDF", RGB(220, 38, 38) };
    }
    if (ext == L".docx" || ext == L".doc" || ext == L".odt" || ext == L".rtf" || ext == L".txt" || ext == L".md" || ext == L".wordcraft") {
        return { true, L"Word Document", L"WORD", RGB(37, 99, 235) };
    }
    if (ext == L".xlsx" || ext == L".xls" || ext == L".csv" || ext == L".tsv" || ext == L".ods" || ext == L".gridcraft") {
        return { true, L"Excel Spreadsheet", L"EXCEL", RGB(16, 154, 94) };
    }
    if (ext == L".pptx" || ext == L".ppt" || ext == L".odp" || ext == L".potx" || ext == L".ppsx" || ext == L".deckcraft") {
        return { true, L"Presentation", L"SLIDES", RGB(234, 88, 12) };
    }
    return info;
}

static std::wstring GetDownloadsDirW() {
    typedef HRESULT (WINAPI *PFN_SHGetKnownFolderPath)(REFKNOWNFOLDERID, DWORD, HANDLE, PWSTR*);
    HMODULE hShell = GetModuleHandleW(L"shell32.dll");
    if (!hShell) hShell = LoadLibraryW(L"shell32.dll");
    if (hShell) {
        auto pfn = (PFN_SHGetKnownFolderPath)GetProcAddress(hShell, "SHGetKnownFolderPath");
        if (pfn) {
            static const GUID kDownloads = { 0x374DE290, 0x123F, 0x4565, { 0x91, 0x64, 0x39, 0xC4, 0x92, 0x5E, 0x46, 0x7B } };
            PWSTR out = nullptr;
            if (SUCCEEDED(pfn(kDownloads, 0, nullptr, &out)) && out) {
                std::wstring res(out);
                CoTaskMemFree(out);
                if (!res.empty()) return res;
            }
        }
    }
    wchar_t prof[MAX_PATH] = {};
    if (GetEnvironmentVariableW(L"USERPROFILE", prof, MAX_PATH) > 0) {
        return std::wstring(prof) + L"\\Downloads";
    }
    return L"";
}

static std::wstring FormatHumanSizeW(ULONGLONG bytes) {
    wchar_t buf[64] = {};
    if (bytes >= 1024ULL * 1024ULL) {
        swprintf(buf, 64, L"%.1f MB", (double)bytes / (1024.0 * 1024.0));
    } else if (bytes >= 1024ULL) {
        swprintf(buf, 64, L"%llu KB", (unsigned long long)((bytes + 512) / 1024));
    } else {
        swprintf(buf, 64, L"%llu B", (unsigned long long)bytes);
    }
    return buf;
}

static void SyncDownloadWatcherAutoStart(bool enabled) {
    if (IsRunningInMsixContainer() || g_exeDir.empty()) return;
    std::wstring watchCmd = L"\"" + g_exeDir + L"\\ArtOffice.exe\" --watch";
    if (enabled) {
        RegSetStrHKCU(L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", L"OpenDeskDownloadAssistant", watchCmd);
        HANDLE hCheck = OpenMutexW(SYNCHRONIZE, FALSE, WATCHER_MUTEX_NAME);
        if (hCheck) {
            CloseHandle(hCheck);
            return; // Already running
        }
        STARTUPINFOW si{}; si.cb = sizeof(si);
        PROCESS_INFORMATION pi{};
        std::vector<wchar_t> cmdBuf(watchCmd.begin(), watchCmd.end());
        cmdBuf.push_back(0);
        if (CreateProcessW(nullptr, cmdBuf.data(), nullptr, nullptr, FALSE, DETACHED_PROCESS, nullptr, g_exeDir.c_str(), &si, &pi)) {
            CloseHandle(pi.hThread);
            CloseHandle(pi.hProcess);
        }
    } else {
        HKEY hKey = nullptr;
        if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, KEY_SET_VALUE, &hKey) == ERROR_SUCCESS) {
            RegDeleteValueW(hKey, L"OpenDeskDownloadAssistant");
            RegCloseKey(hKey);
        }
        HANDLE hStop = OpenEventW(EVENT_MODIFY_STATE, FALSE, WATCHER_STOP_EVENT);
        if (hStop) {
            SetEvent(hStop);
            CloseHandle(hStop);
        }
    }
}

static void LaunchOpenDeskForFile(const std::wstring& fullPath) {
    if (g_exeDir.empty() || fullPath.empty()) return;
    std::wstring cmd = L"\"" + g_exeDir + L"\\ArtOffice.exe\" \"" + fullPath + L"\"";
    STARTUPINFOW si{}; si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    std::vector<wchar_t> buf(cmd.begin(), cmd.end());
    buf.push_back(0);
    if (CreateProcessW(nullptr, buf.data(), nullptr, nullptr, FALSE, 0, nullptr, g_exeDir.c_str(), &si, &pi)) {
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
    }
}

struct ToastState {
    DownloadToastPayload data;
    int dpi = 96;
    int targetY = 0;
    int startY = 0;
    int animStep = 0;
    int idleTicks = 0;
    bool mouseInside = false;
    int hoverBtn = 0; // 1 = open, 2 = dismiss, 3 = closeX
    RECT rcOpen{};
    RECT rcDismiss{};
    RECT rcClose{};
    HICON hAppIcon = nullptr;
};

static int ScaleDpi(int px, int dpi) { return MulDiv(px, dpi, 96); }

static void FillRoundRectGdi(HDC hdc, const RECT& rc, int r, COLORREF fill, COLORREF border, bool hasBorder) {
    HBRUSH br = CreateSolidBrush(fill);
    HPEN pen = hasBorder ? CreatePen(PS_SOLID, 1, border) : (HPEN)GetStockObject(NULL_PEN);
    HGDIOBJ oldBr = SelectObject(hdc, br);
    HGDIOBJ oldPen = SelectObject(hdc, pen);
    RoundRect(hdc, rc.left, rc.top, rc.right, rc.bottom, r, r);
    SelectObject(hdc, oldPen);
    SelectObject(hdc, oldBr);
    if (hasBorder) DeleteObject(pen);
    DeleteObject(br);
}

static LRESULT CALLBACK DownloadToastWndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    auto* st = reinterpret_cast<ToastState*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    switch (msg) {
        case WM_NCCREATE: {
            auto* cs = reinterpret_cast<CREATESTRUCTW*>(lp);
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(cs->lpCreateParams));
            return TRUE;
        }
        case WM_CREATE: {
            if (st) {
                HDC hdc = GetDC(hwnd);
                st->dpi = hdc ? GetDeviceCaps(hdc, LOGPIXELSX) : 96;
                if (hdc) ReleaseDC(hwnd, hdc);
                st->hAppIcon = (HICON)LoadImageW(GetModuleHandleW(nullptr), MAKEINTRESOURCEW(1), IMAGE_ICON,
                    ScaleDpi(20, st->dpi), ScaleDpi(20, st->dpi), LR_DEFAULTCOLOR);
                // Windows 11 native rounded corners via dynamic DwmSetWindowAttribute
                HMODULE hDwm = LoadLibraryW(L"dwmapi.dll");
                if (hDwm) {
                    typedef HRESULT (WINAPI *PFN_DwmSetWindowAttribute)(HWND, DWORD, LPCVOID, DWORD);
                    auto pDwm = (PFN_DwmSetWindowAttribute)GetProcAddress(hDwm, "DwmSetWindowAttribute");
                    if (pDwm) {
                        DWORD cornerPref = 2; // DWMWCP_ROUND
                        pDwm(hwnd, 33 /*DWMWA_WINDOW_CORNER_PREFERENCE*/, &cornerPref, sizeof(cornerPref));
                    }
                    FreeLibrary(hDwm);
                }
                SetLayeredWindowAttributes(hwnd, 0, 20, LWA_ALPHA);
                SetTimer(hwnd, 1, 16, nullptr);  // Smooth slide-up + fade-in
                SetTimer(hwnd, 2, 500, nullptr); // 12s auto-dismiss countdown (pauses on hover)
            }
            return 0;
        }
        case WM_MOUSEACTIVATE:
            return MA_NOACTIVATE;
        case WM_TIMER: {
            if (!st) return 0;
            if (wp == 1) {
                st->animStep++;
                const int totalSteps = 10;
                double t = std::min(1.0, (double)st->animStep / totalSteps);
                double ease = 1.0 - (1.0 - t) * (1.0 - t) * (1.0 - t);
                int curY = st->startY + (int)((st->targetY - st->startY) * ease);
                RECT wr{}; GetWindowRect(hwnd, &wr);
                SetWindowPos(hwnd, HWND_TOPMOST, wr.left, curY, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE);
                BYTE alpha = (BYTE)(20 + (int)(235 * ease));
                SetLayeredWindowAttributes(hwnd, 0, alpha, LWA_ALPHA);
                if (st->animStep >= totalSteps) KillTimer(hwnd, 1);
            } else if (wp == 2) {
                if (!st->mouseInside) {
                    st->idleTicks++;
                    if (st->idleTicks >= 24) { // 24 * 500ms = 12s
                        DestroyWindow(hwnd);
                    }
                }
            }
            return 0;
        }
        case WM_MOUSEMOVE: {
            if (!st) return 0;
            if (!st->mouseInside) {
                st->mouseInside = true;
                st->idleTicks = 0;
                TRACKMOUSEEVENT tme{ sizeof(tme), TME_LEAVE, hwnd, 0 };
                TrackMouseEvent(&tme);
            }
            POINT pt{ (short)LOWORD(lp), (short)HIWORD(lp) };
            int nextHover = 0;
            if (PtInRect(&st->rcOpen, pt)) nextHover = 1;
            else if (PtInRect(&st->rcDismiss, pt)) nextHover = 2;
            else if (PtInRect(&st->rcClose, pt)) nextHover = 3;
            if (nextHover != st->hoverBtn) {
                st->hoverBtn = nextHover;
                InvalidateRect(hwnd, nullptr, FALSE);
            }
            SetCursor(LoadCursorW(nullptr, nextHover ? IDC_HAND : IDC_ARROW));
            return 0;
        }
        case WM_MOUSELEAVE: {
            if (st) {
                st->mouseInside = false;
                if (st->hoverBtn != 0) {
                    st->hoverBtn = 0;
                    InvalidateRect(hwnd, nullptr, FALSE);
                }
            }
            return 0;
        }
        case WM_LBUTTONUP: {
            if (!st) return 0;
            POINT pt{ (short)LOWORD(lp), (short)HIWORD(lp) };
            if (PtInRect(&st->rcClose, pt) || PtInRect(&st->rcDismiss, pt)) {
                DestroyWindow(hwnd);
            } else {
                // Clicking "Open in OpenDesk" or the file body opens the downloaded file
                std::wstring pathCopy = st->data.fullPath;
                DestroyWindow(hwnd);
                LaunchOpenDeskForFile(pathCopy);
            }
            return 0;
        }
        case WM_PAINT: {
            PAINTSTRUCT ps{};
            HDC hdc = BeginPaint(hwnd, &ps);
            if (st && hdc) {
                RECT rc{}; GetClientRect(hwnd, &rc);
                int w = rc.right - rc.left;
                int h = rc.bottom - rc.top;
                int d = st->dpi;
                auto S = [d](int v) { return ScaleDpi(v, d); };

                HDC mem = CreateCompatibleDC(hdc);
                HBITMAP bmp = CreateCompatibleBitmap(hdc, w, h);
                HGDIOBJ oldBmp = SelectObject(mem, bmp);
                SetBkMode(mem, TRANSPARENT);

                // Card background & crisp border
                HBRUSH bgBr = CreateSolidBrush(RGB(255, 255, 255));
                FillRect(mem, &rc, bgBr);
                DeleteObject(bgBr);
                HPEN bPen = CreatePen(PS_SOLID, 1, RGB(214, 224, 238));
                HGDIOBJ oldP = SelectObject(mem, bPen);
                HGDIOBJ oldB = SelectObject(mem, GetStockObject(NULL_BRUSH));
                Rectangle(mem, 0, 0, w, h);
                SelectObject(mem, oldB);
                SelectObject(mem, oldP);
                DeleteObject(bPen);

                // Colored left accent stripe
                RECT stripe{ 0, 0, S(5), h };
                HBRUSH accBr = CreateSolidBrush(st->data.accent);
                FillRect(mem, &stripe, accBr);
                DeleteObject(accBr);

                // Embedded OpenDesk app icon
                int padL = S(18);
                int topY = S(13);
                if (st->hAppIcon) {
                    DrawIconEx(mem, padL, topY, st->hAppIcon, S(20), S(20), 0, nullptr, DI_NORMAL);
                }

                HFONT fBrand = CreateFontW(-S(12), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");
                HFONT fBadge = CreateFontW(-S(10), 0, 0, 0, FW_BOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");
                HFONT fFile  = CreateFontW(-S(14), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");
                HFONT fSub   = CreateFontW(-S(12), 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");
                HFONT fBtn   = CreateFontW(-S(12), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");

                // Header: "OpenDesk" + colored format pill
                SelectObject(mem, fBrand);
                SetTextColor(mem, RGB(71, 85, 105));
                RECT rcBrand{ padL + S(26), topY + S(1), padL + S(98), topY + S(20) };
                DrawTextW(mem, L"OpenDesk", -1, &rcBrand, DT_LEFT | DT_VCENTER | DT_SINGLELINE);

                RECT rcPill{ padL + S(96), topY + S(1), padL + S(148), topY + S(20) };
                FillRoundRectGdi(mem, rcPill, S(8), st->data.accent, st->data.accent, false);
                SelectObject(mem, fBadge);
                SetTextColor(mem, RGB(255, 255, 255));
                DrawTextW(mem, st->data.badgeText.c_str(), -1, &rcPill, DT_CENTER | DT_VCENTER | DT_SINGLELINE);

                // Close '×' button top-right
                st->rcClose = { w - S(34), S(10), w - S(10), S(34) };
                if (st->hoverBtn == 3) {
                    FillRoundRectGdi(mem, st->rcClose, S(6), RGB(241, 245, 249), RGB(241, 245, 249), false);
                }
                SelectObject(mem, fFile);
                SetTextColor(mem, st->hoverBtn == 3 ? RGB(15, 23, 42) : RGB(100, 116, 139));
                DrawTextW(mem, L"\u00D7", -1, &st->rcClose, DT_CENTER | DT_VCENTER | DT_SINGLELINE);

                // Downloaded filename
                SelectObject(mem, fFile);
                SetTextColor(mem, RGB(15, 23, 42));
                RECT rcFile{ padL, S(42), w - S(16), S(64) };
                DrawTextW(mem, st->data.fileName.c_str(), -1, &rcFile, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);

                // Subtitle: module type + file size
                SelectObject(mem, fSub);
                SetTextColor(mem, RGB(100, 116, 139));
                std::wstring sub = st->data.moduleLabel + L" \u00B7 " + st->data.sizeText + L" \u00B7 Downloaded";
                RECT rcSub{ padL, S(65), w - S(16), S(84) };
                DrawTextW(mem, sub.c_str(), -1, &rcSub, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);

                // Action buttons row
                int btnY = S(94);
                int btnH = S(32);
                st->rcOpen = { padL, btnY, padL + S(156), btnY + btnH };
                st->rcDismiss = { padL + S(166), btnY, padL + S(246), btnY + btnH };

                COLORREF openBg = (st->hoverBtn == 1) ? RGB(21, 79, 204) : RGB(29, 99, 237);
                FillRoundRectGdi(mem, st->rcOpen, S(8), openBg, openBg, false);
                SelectObject(mem, fBtn);
                SetTextColor(mem, RGB(255, 255, 255));
                DrawTextW(mem, L"Open in OpenDesk", -1, &st->rcOpen, DT_CENTER | DT_VCENTER | DT_SINGLELINE);

                COLORREF disBg = (st->hoverBtn == 2) ? RGB(226, 232, 240) : RGB(241, 245, 249);
                FillRoundRectGdi(mem, st->rcDismiss, S(8), disBg, RGB(214, 224, 238), true);
                SetTextColor(mem, RGB(51, 65, 85));
                DrawTextW(mem, L"Dismiss", -1, &st->rcDismiss, DT_CENTER | DT_VCENTER | DT_SINGLELINE);

                BitBlt(hdc, 0, 0, w, h, mem, 0, 0, SRCCOPY);

                DeleteObject(fBrand);
                DeleteObject(fBadge);
                DeleteObject(fFile);
                DeleteObject(fSub);
                DeleteObject(fBtn);
                SelectObject(mem, oldBmp);
                DeleteObject(bmp);
                DeleteDC(mem);
            }
            EndPaint(hwnd, &ps);
            return 0;
        }
        case WM_DESTROY: {
            if (g_activeToastWnd == hwnd) g_activeToastWnd = nullptr;
            if (st) {
                if (st->hAppIcon) DestroyIcon(st->hAppIcon);
                delete st;
                SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            }
            return 0;
        }
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

static void ShowDownloadToastCard(const DownloadToastPayload& payload) {
    if (g_activeToastWnd && IsWindow(g_activeToastWnd)) {
        DestroyWindow(g_activeToastWnd);
        g_activeToastWnd = nullptr;
    }
    RECT wa{};
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &wa, 0);
    HDC hdc = GetDC(nullptr);
    int dpi = hdc ? GetDeviceCaps(hdc, LOGPIXELSX) : 96;
    if (hdc) ReleaseDC(nullptr, hdc);

    int w = ScaleDpi(372, dpi);
    int h = ScaleDpi(138, dpi);
    int margin = ScaleDpi(16, dpi);
    int x = wa.right - w - margin;
    int targetY = wa.bottom - h - margin;
    int startY = targetY + ScaleDpi(24, dpi);

    auto* st = new ToastState();
    st->data = payload;
    st->dpi = dpi;
    st->targetY = targetY;
    st->startY = startY;

    HWND hwnd = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED,
        WATCHER_TOAST_CLASS, L"OpenDesk Download",
        WS_POPUP,
        x, startY, w, h,
        nullptr, nullptr, GetModuleHandleW(nullptr), st);
    if (!hwnd) {
        delete st;
        return;
    }
    g_activeToastWnd = hwnd;
    ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    UpdateWindow(hwnd);
}

static LRESULT CALLBACK WatchHostWndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    if (msg == WM_APP_DOWNLOAD_NOTIFY) {
        auto* p = reinterpret_cast<DownloadToastPayload*>(lp);
        if (p) {
            if (ReadSettingStr(L"UI", L"DownloadPopup", L"1") == "1") {
                ShowDownloadToastCard(*p);
            }
            delete p;
        }
        return 0;
    }
    if (msg == WM_CLOSE || msg == WM_DESTROY) {
        if (g_activeToastWnd && IsWindow(g_activeToastWnd)) DestroyWindow(g_activeToastWnd);
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wp, lp);
}

struct SeenDownload {
    std::wstring key;
    ULONGLONG size = 0;
    DWORD writeLow = 0;
};

static DWORD WINAPI DownloadWatcherThread(LPVOID) {
    std::wstring dlDir = GetDownloadsDirW();
    if (dlDir.empty() || !FileExistsW(dlDir)) return 0;

    HANDLE hDir = CreateFileW(
        dlDir.c_str(), FILE_LIST_DIRECTORY,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED, nullptr);
    if (hDir == INVALID_HANDLE_VALUE) return 0;

    HANDLE hDirEv = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    std::vector<BYTE> buffer(64 * 1024);
    std::vector<SeenDownload> seen;

    while (WaitForSingleObject(g_watchStopEvent, 0) != WAIT_OBJECT_0) {
        OVERLAPPED ov{};
        ov.hEvent = hDirEv;
        ResetEvent(hDirEv);
        DWORD bytesRet = 0;
        BOOL ok = ReadDirectoryChangesW(
            hDir, buffer.data(), (DWORD)buffer.size(), FALSE,
            FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_LAST_WRITE | FILE_NOTIFY_CHANGE_SIZE,
            &bytesRet, &ov, nullptr);
        if (!ok && GetLastError() != ERROR_IO_PENDING) {
            Sleep(1000);
            continue;
        }
        HANDLE waits[2] = { hDirEv, g_watchStopEvent };
        DWORD wr = WaitForMultipleObjects(2, waits, FALSE, INFINITE);
        if (wr == WAIT_OBJECT_0 + 1) {
            CancelIo(hDir);
            break;
        }
        if (wr != WAIT_OBJECT_0 || !GetOverlappedResult(hDir, &ov, &bytesRet, FALSE) || bytesRet == 0) {
            continue;
        }

        if (ReadSettingStr(L"UI", L"DownloadPopup", L"1") != "1") continue;

        BYTE* ptr = buffer.data();
        for (;;) {
            auto* fni = reinterpret_cast<FILE_NOTIFY_INFORMATION*>(ptr);
            if (fni->Action == FILE_ACTION_ADDED || fni->Action == FILE_ACTION_RENAMED_NEW_NAME || fni->Action == FILE_ACTION_MODIFIED) {
                std::wstring rel(fni->FileName, fni->FileNameLength / sizeof(wchar_t));
                std::wstring full = dlDir + L"\\" + rel;
                DownloadFileInfo info = ClassifyDownloadFileW(full);
                if (info.supported) {
                    // Wait briefly until browser finishes flushing & releasing exclusive lock
                    ULONGLONG fsize = 0;
                    DWORD writeLow = 0;
                    bool ready = false;
                    for (int attempt = 0; attempt < 6; ++attempt) {
                        if (WaitForSingleObject(g_watchStopEvent, 350) == WAIT_OBJECT_0) break;
                        WIN32_FILE_ATTRIBUTE_DATA fad{};
                        if (!GetFileAttributesExW(full.c_str(), GetFileExInfoStandard, &fad)) continue;
                        if (fad.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) break;
                        ULONGLONG sz = (((ULONGLONG)fad.nFileSizeHigh) << 32) | fad.nFileSizeLow;
                        if (sz == 0) continue;
                        HANDLE hf = CreateFileW(full.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
                        if (hf != INVALID_HANDLE_VALUE) {
                            CloseHandle(hf);
                            fsize = sz;
                            writeLow = fad.ftLastWriteTime.dwLowDateTime;
                            ready = true;
                            break;
                        }
                    }
                    if (ready && g_watchHostWnd) {
                        std::wstring norm = full;
                        for (auto& c : norm) c = (wchar_t)towlower(c);
                        bool dup = false;
                        for (const auto& s : seen) {
                            if (s.key == norm && s.size == fsize && s.writeLow == writeLow) { dup = true; break; }
                        }
                        if (!dup) {
                            seen.push_back({ norm, fsize, writeLow });
                            if (seen.size() > 32) seen.erase(seen.begin());
                            auto* payload = new DownloadToastPayload();
                            payload->fullPath = full;
                            payload->fileName = rel;
                            payload->moduleLabel = info.moduleLabel;
                            payload->badgeText = info.badgeText;
                            payload->sizeText = FormatHumanSizeW(fsize);
                            payload->accent = info.accent;
                            PostMessageW(g_watchHostWnd, WM_APP_DOWNLOAD_NOTIFY, 0, reinterpret_cast<LPARAM>(payload));
                        }
                    }
                }
            }
            if (fni->NextEntryOffset == 0) break;
            ptr += fni->NextEntryOffset;
        }
    }
    CloseHandle(hDirEv);
    CloseHandle(hDir);
    if (g_watchHostWnd) PostMessageW(g_watchHostWnd, WM_CLOSE, 0, 0);
    return 0;
}

static int RunDownloadWatcherMode(HINSTANCE hInst) {
    if (ReadSettingStr(L"UI", L"DownloadPopup", L"1") != "1") return 0;

    HANDLE hWatchMutex = CreateMutexW(nullptr, TRUE, WATCHER_MUTEX_NAME);
    if (!hWatchMutex || GetLastError() == ERROR_ALREADY_EXISTS) {
        if (hWatchMutex) CloseHandle(hWatchMutex);
        return 0;
    }

    g_watchStopEvent = CreateEventW(nullptr, TRUE, FALSE, WATCHER_STOP_EVENT);
    if (g_watchStopEvent) ResetEvent(g_watchStopEvent);

    WNDCLASSEXW wch{ sizeof(wch) };
    wch.lpfnWndProc = WatchHostWndProc;
    wch.hInstance = hInst;
    wch.lpszClassName = WATCHER_HOST_CLASS;
    RegisterClassExW(&wch);

    WNDCLASSEXW wct{ sizeof(wct) };
    wct.lpfnWndProc = DownloadToastWndProc;
    wct.hInstance = hInst;
    wct.lpszClassName = WATCHER_TOAST_CLASS;
    wct.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    RegisterClassExW(&wct);

    g_watchHostWnd = CreateWindowExW(0, WATCHER_HOST_CLASS, L"OpenDesk Downloads Assistant", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, hInst, nullptr);
    HANDLE hThread = CreateThread(nullptr, 0, DownloadWatcherThread, nullptr, 0, nullptr);

    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    if (g_watchStopEvent) SetEvent(g_watchStopEvent);
    if (hThread) {
        WaitForSingleObject(hThread, 2000);
        CloseHandle(hThread);
    }
    if (g_watchStopEvent) CloseHandle(g_watchStopEvent);
    CloseHandle(hWatchMutex);
    return 0;
}

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE, PWSTR, int) {
    // Dedicated Windows Taskbar AppUserModelID (never grouped under Microsoft Edge!)
    SetCurrentProcessExplicitAppUserModelID(L"OpenDesk.OfficeSuite.Desktop");
    OleInitialize(nullptr);
    InitializeCriticalSection(&g_lock);

    wchar_t exePath[MAX_PATH] = {};
    GetModuleFileNameW(nullptr, exePath, MAX_PATH);
    DeleteFileW((std::wstring(exePath) + L".old").c_str());
    std::wstring ep(exePath);
    g_exeDir = ep.substr(0, ep.find_last_of(L"\\/"));
    g_uiDir  = g_exeDir + L"\\ui";
    if (!FileExistsW(g_uiDir + L"\\index.html") && !IsRunningInMsixContainer()) {
        EnsureDirRecursive(g_uiDir);
        std::string uiErr;
        WinHttpDownload(-1, std::wstring(GH_RELEASE_LATEST_BASE) + L"/index.html", g_uiDir + L"\\index.html", uiErr);
    }
    if (!FileExistsW(g_uiDir + L"\\opendesk-logo.png") && !IsRunningInMsixContainer()) {
        EnsureDirRecursive(g_uiDir);
        std::string uiErr;
        WinHttpDownload(-1, std::wstring(GH_RELEASE_LATEST_BASE) + L"/opendesk-logo.png", g_uiDir + L"\\opendesk-logo.png", uiErr);
    }
    if (!FileExistsW(g_uiDir + L"\\favicon.ico") && !IsRunningInMsixContainer()) {
        EnsureDirRecursive(g_uiDir);
        std::string uiErr;
        WinHttpDownload(-1, std::wstring(GH_RELEASE_LATEST_BASE) + L"/favicon.ico", g_uiDir + L"\\favicon.ico", uiErr);
    }

    wchar_t localApp[MAX_PATH] = {};
    SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA, nullptr, 0, localApp);
    g_dataDir    = std::wstring(localApp) + L"\\ArtOffice";

    // Lightweight background Downloads Assistant mode (--watch): zero WebView2, zero TCP port!
    {
        int wArgc = 0;
        LPWSTR* wArgv = CommandLineToArgvW(GetCommandLineW(), &wArgc);
        bool isWatchMode = false;
        if (wArgv) {
            for (int i = 1; i < wArgc; ++i) {
                if (_wcsicmp(wArgv[i], L"--watch") == 0) { isWatchMode = true; break; }
            }
            LocalFree(wArgv);
        }
        if (isWatchMode) {
            int rc = RunDownloadWatcherMode(hInst);
            DeleteCriticalSection(&g_lock);
            OleUninitialize();
            return rc;
        }
    }

    g_modulesDir = g_dataDir + L"\\modules";
    EnsureDirRecursive(g_modulesDir);
    EnsureDirRecursive(GetBackupDirW());
    SyncDownloadWatcherAutoStart(ReadSettingStr(L"UI", L"DownloadPopup", L"1") == "1");

    wchar_t commonApp[MAX_PATH] = {};
    if (SHGetFolderPathW(nullptr, CSIDL_COMMON_APPDATA, nullptr, 0, commonApp) == S_OK) {
        g_sharedModulesDir = std::wstring(commonApp) + L"\\OpenDesk\\modules";
    }
    g_isAllUsersInstall = DetectAllUsersInstallW();
    SyncPerAppFileIconsOnStartup();
    if (!IsRunningInMsixContainer() && ReadSettingStr(L"UI", L"LauncherIconsVer", L"") != APP_VERSION_A) {
        HANDLE hIconSync = CreateThread(nullptr, 0, LauncherIconsSyncProc, nullptr, 0, nullptr);
        if (hIconSync) CloseHandle(hIconSync);
    }
    LogLine(std::string("OpenDesk starting v") + APP_VERSION_A + " from " + WideToUtf8(g_exeDir)
        + " scope=" + (g_isAllUsersInstall ? "all-users" : "current-user")
        + " sharedModules=" + WideToUtf8(g_sharedModulesDir));

    wchar_t docsPath[MAX_PATH] = {};
    if (SHGetFolderPathW(nullptr, CSIDL_PERSONAL, nullptr, 0, docsPath) == S_OK) {
        g_defaultDocsDir = docsPath;
    } else {
        g_defaultDocsDir = g_dataDir;
    }

    // Collect any files or --app=<word|grid|deck|pdf> shortcuts passed via Explorer / Start Menu
    int argc = 0;
    LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    std::vector<std::string> cmdFiles;
    std::vector<std::string> cmdApps;
    if (argv) {
        for (int i = 1; i < argc; ++i) {
            std::wstring arg = argv[i];
            if (arg.rfind(L"--app=", 0) == 0) {
                std::string k = WideToUtf8(arg.substr(6));
                if (k == "word" || k == "grid" || k == "deck" || k == "pdf") cmdApps.push_back(k);
            } else if (!arg.empty() && arg[0] != L'-' && FileExistsW(arg)) {
                cmdFiles.push_back(WideToUtf8(arg));
            }
        }
        LocalFree(argv);
    }

    // Strict Per-User Single-Instance Mutex + Isolated Session Port Handoff:
    // NEVER allow a second OpenDesk window in THIS user's session, AND never collide across Windows RDS / Fast User Switching!
    HANDLE hSingleMutex = CreateMutexW(nullptr, TRUE, L"Local\\OpenDesk_SingleInstance_Mutex_v4");
    bool alreadyExists = (hSingleMutex && GetLastError() == ERROR_ALREADY_EXISTS);
    if (alreadyExists) {
        int existingPort = ReadSessionPort();
        for (int wait = 0; wait < 25 && !IsPortHealthy(existingPort); ++wait) {
            Sleep(150);
            existingPort = ReadSessionPort();
        }
        for (const auto& f : cmdFiles) {
            WinHttpPostJsonLocal(L"/api/open-external", "{\"path\":\"" + JsonEsc(f) + "\"}", existingPort);
        }
        for (const auto& a : cmdApps) {
            WinHttpPostJsonLocal(L"/api/open-external", "{\"app\":\"" + JsonEsc(a) + "\"}", existingPort);
        }
        if (!FocusExistingOpenDeskWindow()) {
            HANDLE h = LaunchDedicatedAppWindow(L"http://127.0.0.1:" + std::to_wstring(existingPort) + L"/");
            if (h) CloseHandle(h);
        }
        if (hSingleMutex) CloseHandle(hSingleMutex);
        DeleteCriticalSection(&g_lock);
        OleUninitialize();
        return 0;
    }

    if (!cmdFiles.empty()) g_pendingExternalOpens = cmdFiles;
    if (!cmdApps.empty())  g_pendingAppLaunches = cmdApps;

    WSADATA wsa{};
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) { OleUninitialize(); return 1; }

    SOCKET listenSock = INVALID_SOCKET;
    bool bound = false;
    for (int candPort = SERVER_PORT_DEFAULT; candPort <= SERVER_PORT_MAX; ++candPort) {
        SOCKET sTry = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
        if (sTry == INVALID_SOCKET) continue;
        BOOL excl = TRUE;
        setsockopt(sTry, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, (const char*)&excl, sizeof(excl));
        sockaddr_in addr{};
        addr.sin_family = AF_INET;
        addr.sin_port = htons((u_short)candPort);
        addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        if (bind(sTry, (sockaddr*)&addr, sizeof(addr)) == 0 && listen(sTry, SOMAXCONN) == 0) {
            listenSock = sTry;
            g_serverPort = candPort;
            bound = true;
            break;
        }
        closesocket(sTry);
    }

    if (!bound) {
        WSACleanup();
        if (hSingleMutex) CloseHandle(hSingleMutex);
        OleUninitialize();
        MessageBoxW(nullptr, L"Could not bind OpenDesk local service on ports 47290-47390.", L"OpenDesk Suite", MB_ICONERROR);
        return 1;
    }
    g_apiToken = GenerateHexToken256();
    WriteSessionPort(g_serverPort);
    WriteSessionToken(g_apiToken);
    LogLine("OpenDesk local service bound to 127.0.0.1:" + std::to_string(g_serverPort));

    g_lastActivity = GetTickCount64();
    HANDLE hSrv = CreateThread(nullptr, 0, ServerAcceptLoop, (LPVOID)(UINT_PTR)listenSock, 0, nullptr);

    // Primary Path: True Native Win32 + Embedded WebView2 Desktop Window (own taskbar icon, maximized, WM_CLOSE protected!)
    std::wstring startUrl = L"http://127.0.0.1:" + std::to_wstring(g_serverPort) + L"/?v=" + Utf8ToWide(APP_VERSION_A);
    bool ranNative = RunNativeWebView2Window(hInst, startUrl);

    // Fallback Path ONLY if Microsoft Edge WebView2 Runtime is missing on an older PC
    if (!ranNative) {
        ULONGLONG tLaunch = GetTickCount64();
        HANDLE hWin = LaunchDedicatedAppWindow(startUrl);
        bool handedOff = false;
        if (hWin) {
            WaitForSingleObject(hWin, INFINITE);
            CloseHandle(hWin);
            if (GetTickCount64() - tLaunch < 4000) handedOff = true;
        } else {
            handedOff = true;
        }
        if (handedOff) {
            ULONGLONG startWait = GetTickCount64();
            while (InterlockedCompareExchange(&g_running, 0, 0) != 0) {
                Sleep(2000);
                EnterCriticalSection(&g_lock);
                ULONGLONG last = g_lastActivity;
                LeaveCriticalSection(&g_lock);
                ULONGLONG now = GetTickCount64();
                if (now - startWait > 20000 && now - last > 15000) break;
            }
        }
    }

    InterlockedExchange(&g_running, 0);
    closesocket(listenSock);
    if (hSrv) { WaitForSingleObject(hSrv, 1500); CloseHandle(hSrv); }
    DeleteFileW((g_dataDir + L"\\session.port").c_str());
    DeleteFileW((g_dataDir + L"\\session.token").c_str());
    if (hSingleMutex) CloseHandle(hSingleMutex);
    WSACleanup();
    DeleteCriticalSection(&g_lock);
    OleUninitialize();
    return 0;
}
