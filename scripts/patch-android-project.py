#!/usr/bin/env python3
"""
Patches Tauri v2 generated Android project (`src-tauri/gen/android/app/src/main`)
so OpenDesk appears in Android's system "Open with" sheet for PDF, Word, Excel,
and Presentation files, and forwards `content://` / `file://` URIs into the UI.
"""
import glob
import json
from pathlib import Path
import os
import re
import shutil
import sys


CONFIG = Path(__file__).resolve().parents[1] / "apps/desktop-tauri/src-tauri/tauri.conf.json"
ASSOCIATIONS = json.loads(CONFIG.read_text(encoding="utf-8"))["bundle"]["fileAssociations"]
SUFFIXES = [suffix for group in ASSOCIATIONS for suffix in group["ext"]]
if not all(re.fullmatch(r"[a-z0-9]+", suffix) for suffix in SUFFIXES):
    raise ValueError("Unexpected document extension")

INTENT_FILTERS = r"""
            <!-- OpenDesk Android 'Open with' document handlers -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <action android:name="android.intent.action.EDIT" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:mimeType="application/pdf" />
                <data android:mimeType="application/vnd.openxmlformats-officedocument.wordprocessingml.document" />
                <data android:mimeType="application/msword" />
                <data android:mimeType="application/vnd.oasis.opendocument.text" />
                <data android:mimeType="application/rtf" />
                <data android:mimeType="text/plain" />
                <data android:mimeType="text/markdown" />
                <data android:mimeType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
                <data android:mimeType="application/vnd.ms-excel" />
                <data android:mimeType="text/tab-separated-values" />
                <data android:mimeType="application/vnd.openxmlformats-officedocument.presentationml.template" />
                <data android:mimeType="application/vnd.openxmlformats-officedocument.presentationml.slideshow" />
                <data android:mimeType="text/csv" />
                <data android:mimeType="text/comma-separated-values" />
                <data android:mimeType="application/vnd.oasis.opendocument.spreadsheet" />
                <data android:mimeType="application/vnd.openxmlformats-officedocument.presentationml.presentation" />
                <data android:mimeType="application/vnd.ms-powerpoint" />
                <data android:mimeType="application/vnd.oasis.opendocument.presentation" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:host="*" />
                <data android:mimeType="*/*" />
""" + "".join(
    f'                <data android:pathPattern=".*\\\\.{ext}" />\n'
    for suffix in SUFFIXES
    for ext in (suffix, suffix.upper())
) + """
            </intent-filter>
"""


MAIN_ACTIVITY_TEMPLATE = """package __PACKAGE__

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Base64OutputStream
import android.widget.Toast
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

class MainActivity : TauriActivity() {
    private val fileIo = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())


    private var copyPort: WebMessagePort? = null
    private var expectedBytes = 0L
    private var remaining = 0L
    private var output: java.io.OutputStream? = null

    private val createDocument = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val uri = result.data?.data
        if (expectedBytes == 0L || copyPort == null) {
            showOpenError("Copy interrupted. Please save a copy again.")
        } else if (result.resultCode != RESULT_OK || uri == null) {
            finishCopy("cancel")
        } else {
            fileIo.execute {
                try {
                    output = contentResolver.openOutputStream(uri, "wt") ?: throw java.io.IOException()
                    requestBlock()
                } catch (_: Exception) {
                    finishCopy("error")
                }
            }
        }
    }

    private fun finishCopy(status: String) {
        mainHandler.post {
            expectedBytes = 0L
            copyPort?.postMessage(WebMessage(status))
        }
    }

    private fun requestBlock() {
        mainHandler.post { copyPort?.postMessage(WebMessage("next")) }
    }

    private fun handleCopyMessage(data: String) {
        if (expectedBytes == 0L) {
            try {
                val request = JSONObject(data)
                val name = request.getString("name").substringAfterLast('/').take(255)
                val size = request.getLong("size")
                require(name.isNotBlank() && size > 0)
                expectedBytes = size
                remaining = size
                val mime = android.webkit.MimeTypeMap.getSingleton()
                    .getMimeTypeFromExtension(name.substringAfterLast('.').lowercase())
                createDocument.launch(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = mime ?: "application/octet-stream"
                    putExtra(Intent.EXTRA_TITLE, name)
                })
            } catch (_: Exception) {
                finishCopy("error")
            }
            return
        }
        fileIo.execute {
            val sink = output ?: return@execute
            try {
                if (data == "end") {
                    sink.close()
                    output = null
                    finishCopy(if (remaining == 0L) "done" else "error")
                } else {
                    require(data.length <= 32768)
                    val bytes = Base64.decode(data, Base64.NO_WRAP)
                    require(bytes.isNotEmpty() && bytes.size.toLong() <= remaining)
                    sink.write(bytes)
                    remaining -= bytes.size.toLong()
                    requestBlock()
                }
            } catch (_: Exception) {
                runCatching { sink.close() }
                output = null
                finishCopy("error")
            }
        }
    }

    // Only the packaged top-level app receives the channel. The app cannot
    // supply a filesystem path or URI. Android prompts for every destination.
    private fun connectCopyPort(attempt: Int = 0) {
        if (Build.VERSION.SDK_INT < 23 || isDestroyed || isFinishing || attempt >= 60) return
        fun retry() { mainHandler.postDelayed({ connectCopyPort(attempt + 1) }, 500L) }
        val view = findWebView(window.decorView) ?: return retry()
        val page = Uri.parse(view.url ?: return retry())
        if (page.host != "tauri.localhost" || page.scheme !in listOf("http", "https")) return retry()
        view.evaluateJavascript("window.__odCopyReady === true") { ready ->
            if (isDestroyed || isFinishing) return@evaluateJavascript
            if (ready != "true") return@evaluateJavascript retry()
            val ports = view.createWebMessageChannel()
            copyPort = ports[0]
            ports[0].setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
                override fun onMessage(port: WebMessagePort, message: WebMessage) {
                    if (!isDestroyed && !isFinishing) message.data?.let { handleCopyMessage(it) }
                }
            })
            view.postWebMessage(WebMessage("opendesk:device-copy", arrayOf(ports[1])),
                Uri.parse(page.scheme + "://" + page.authority))
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        // Size the whole WebView inside the usable screen, including in landscape.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val content = findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
            val area = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(area.left, area.top, area.right, area.bottom)
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(content)
        connectCopyPort()
        if (savedInstanceState != null) return
        extractUri(intent)?.let { deliverWhenReady(it) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        extractUri(intent)?.let { deliverWhenReady(it) }
    }

    private fun extractUri(intent: Intent?): Uri? {
        if (intent == null) return null
        val action = intent.action ?: return null
        if (action == Intent.ACTION_VIEW || action == Intent.ACTION_EDIT) {
            return intent.data
        }
        if (action == Intent.ACTION_SEND) {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_STREAM)
            }
        }
        return null
    }

    override fun onDestroy() {
        if (Build.VERSION.SDK_INT >= 23) copyPort?.close()
        copyPort = null
        fileIo.execute { runCatching { output?.close() } }
        fileIo.shutdown()
        mainHandler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    private fun findWebView(view: View?): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) {
            for (i in 0 until view.childCount) {
                findWebView(view.getChildAt(i))?.let { return it }
            }
        }
        return null
    }

    private fun providerName(uri: Uri): String {
        try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) {
                        val v = cursor.getString(idx)
                        if (!v.isNullOrBlank()) return v
                    }
                }
            }
        } catch (_: Exception) {}
        return uri.lastPathSegment?.substringAfterLast('/')?.ifBlank { null } ?: "Document"
    }

    private fun resolveDisplayName(uri: Uri): String {
        val name = providerName(uri).substringAfterLast('/').ifBlank { "Document" }
        if (name.contains('.')) return name
        val mime = contentResolver.getType(uri) ?: return name
        val ext = android.webkit.MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)
        return if (ext.isNullOrBlank()) name else "$name.$ext"
    }

    private fun showOpenError(message: String) {
        if (!isDestroyed && !isFinishing) Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }

    // Probe readiness without repeatedly reading a provider or sending a large payload.
    private fun deliverWhenReady(uri: Uri, attempt: Int = 0) {
        if (isDestroyed || isFinishing) return
        if (attempt >= 36) {
            showOpenError("OpenDesk is still loading. Please open the file again.")
            return
        }
        fun retry() {
            mainHandler.postDelayed({ deliverWhenReady(uri, attempt + 1) }, 450L)
        }
        val webView = findWebView(window.decorView) ?: return retry()
        val probe = "typeof window.__opendeskOpenAndroidIntent === 'function' && typeof window.openAppTab === 'function' && typeof state !== 'undefined' && !!state.status?.modules"
        webView.evaluateJavascript(probe) { ready ->
            if (isDestroyed || isFinishing) return@evaluateJavascript
            if (ready != "true") {
                retry()
            } else {
                fileIo.execute { readDocument(uri, webView) }
            }
        }
    }

    private fun readDocument(uri: Uri, webView: WebView) {
        try {
            val name = resolveDisplayName(uri)
            val output = ByteArrayOutputStream()
            if (name.substringAfterLast('.', "").lowercase() !in setOf(__SUFFIXES__, "html", "htm")) {
                mainHandler.post { showOpenError("Unsupported document format: $name") }
                return
            }
            val input = contentResolver.openInputStream(uri) ?: throw java.io.IOException()
            input.use { stream ->
                Base64OutputStream(output, Base64.NO_WRAP).use { encoder ->
                    val buffer = ByteArray(64 * 1024)
                    var total = 0
                    while (true) {
                        if (fileIo.isShutdown) return
                        val count = stream.read(buffer)
                        if (count < 0) break
                        total += count
                        if (total > 64 * 1024 * 1024) {
                            mainHandler.post { showOpenError("Open with supports files up to 64 MiB.") }
                            return
                        }
                        encoder.write(buffer, 0, count)
                    }
                    if (total == 0) throw java.io.IOException()
                }
            }
            val js = "window.__opendeskOpenAndroidIntent(" + JSONObject.quote(name) +
                ", '" + output.toString("US-ASCII") + "')"
            mainHandler.post {
                if (!isDestroyed && !isFinishing && Uri.parse(webView.url ?: "").host == "tauri.localhost") {
                    webView.evaluateJavascript(js) { result ->
                        if (result?.contains("ok") != true) showOpenError("Could not open the document.")
                    }
                }
            }
        } catch (_: Exception) {
            mainHandler.post { showOpenError("Could not read the document. Check file access and try again.") }
        }
    }
}
"""


def find_android_main(explicit_dir: str | None) -> str:
    if explicit_dir:
        return os.path.abspath(explicit_dir)
    candidates = [
        "src-tauri/gen/android/app/src/main",
        "apps/desktop-tauri/src-tauri/gen/android/app/src/main",
    ]
    for c in candidates:
        if os.path.isdir(c):
            return os.path.abspath(c)
    raise SystemExit("Could not locate gen/android/app/src/main")


def patch_manifest(manifest_path: str) -> None:
    with open(manifest_path, "r", encoding="utf-8") as f:
        text = f.read()

    # Refresh only the two filters previously emitted by this generator.
    marker = "<!-- OpenDesk Android 'Open with' document handlers -->"
    if marker in text:
        start = text.index(marker)
        end = start
        for _ in range(2):
            end = text.index("</intent-filter>", end) + len("</intent-filter>")
        text = text[:start] + INTENT_FILTERS.strip() + text[end:]
    else:
        if 'android:launchMode=' not in text:
            text = text.replace("<activity", '<activity\n            android:launchMode="singleTask"', 1)
        if "</activity>" not in text:
            raise SystemExit(f"Missing </activity> in {manifest_path}")
        text = text.replace("</activity>", f"{INTENT_FILTERS}\n        </activity>", 1)
    Path(manifest_path).write_text(text, encoding="utf-8")


def patch_main_activity(main_dir: str) -> None:
    matches = glob.glob(os.path.join(main_dir, "java", "**", "MainActivity.kt"), recursive=True)
    if not matches:
        raise SystemExit(f"Could not find MainActivity.kt under {main_dir}/java")
    for kt_path in matches:
        with open(kt_path, "r", encoding="utf-8") as f:
            orig = f.read()
        pkg_match = re.search(r"^\s*package\s+([A-Za-z0-9_.]+)", orig, re.MULTILINE)
        pkg = pkg_match.group(1) if pkg_match else "org.opendesk.suite"
        content = MAIN_ACTIVITY_TEMPLATE.replace("__PACKAGE__", pkg)
        content = content.replace("__SUFFIXES__", ", ".join(map(json.dumps, SUFFIXES)))
        with open(kt_path, "w", encoding="utf-8") as f:
            f.write(content)
        print(f"Patched MainActivity.kt ({pkg}): {kt_path}")


def stage_pdf_reader() -> None:
    """Include locked PDF.js, pdf-lib, and OOXML mobile editor dependencies in Tauri's offline frontend."""
    root = Path(__file__).resolve().parents[1]
    package = root / "node_modules/pdfjs-dist"
    target = root / "native-win/ui/vendor/pdfjs"
    if not (package / "legacy/build/pdf.min.mjs").is_file():
        raise SystemExit("Run npm ci in the OpenDesk repository before packaging Android.")
    target.mkdir(parents=True, exist_ok=True)
    for module in ("pdf.min", "pdf.worker.min"):
        # Tauri serves .js with a JavaScript MIME type on all supported WebViews.
        shutil.copyfile(package / f"legacy/build/{module}.mjs", target / f"{module}.js")
    for directory in ("cmaps", "standard_fonts"):
        shutil.copytree(package / directory, target / directory, dirs_exist_ok=True)
    shutil.copyfile(package / "LICENSE", target / "LICENSE")

    pdflib = root / "node_modules/pdf-lib"
    pdflib_target = root / "native-win/ui/vendor/pdf-lib"
    if not (pdflib / "dist/pdf-lib.esm.min.js").is_file():
        raise SystemExit("Missing pdf-lib in node_modules; run npm ci before packaging Android.")
    pdflib_target.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(pdflib / "dist/pdf-lib.esm.min.js", pdflib_target / "pdf-lib.esm.js")
    if (pdflib / "LICENSE.md").is_file():
        shutil.copyfile(pdflib / "LICENSE.md", pdflib_target / "LICENSE.md")

    office_target = root / "native-win/ui/vendor/office"
    office_target.mkdir(parents=True, exist_ok=True)
    office_files = {
        "node_modules/fflate/umd/index.js": "fflate.js",
        "node_modules/jszip/dist/jszip.min.js": "jszip.min.js",
        "node_modules/docx/dist/index.iife.js": "docx.iife.js",
        "node_modules/docx-preview/dist/docx-preview.min.js": "docx-preview.min.js",
        "node_modules/pptxgenjs/dist/pptxgen.bundle.js": "pptxgen.bundle.js",
        "node_modules/marked/lib/marked.umd.js": "marked.umd.js",
        "node_modules/turndown/dist/turndown.js": "turndown.js",
    }
    for src_rel, dst_name in office_files.items():
        src_path = root / src_rel
        if not src_path.is_file():
            raise SystemExit(f"Missing {src_rel}; run npm ci before packaging Android.")
        shutil.copyfile(src_path, office_target / dst_name)


def stage_android_icons(main_dir: str) -> None:
    """Stamp consistent OpenDesk launcher icons into Android mipmap/drawable folders when present."""
    root = Path(__file__).resolve().parents[1]
    logo = root / "assets/opendesk-app-logo.png"
    res_dir = Path(main_dir) / "res"
    if not logo.is_file() or not res_dir.is_dir():
        return
    try:
        from PIL import Image
    except ImportError:
        return
    master = Image.open(logo).convert("RGBA")
    for pattern, scale_ratio in (("ic_launcher.png", 1.0), ("ic_launcher_round.png", 0.92), ("ic_launcher_foreground.png", 0.68)):
        for target in res_dir.rglob(pattern):
            with Image.open(target) as cur:
                w, h = cur.size
            canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
            sz = max(16, int(min(w, h) * scale_ratio))
            resized = master.resize((sz, sz), Image.Resampling.LANCZOS)
            canvas.paste(resized, ((w - sz) // 2, (h - sz) // 2), resized)
            canvas.save(target, format="PNG", optimize=True)


def main() -> None:
    main_dir = find_android_main(sys.argv[1] if len(sys.argv) > 1 else None)
    manifest_path = os.path.join(main_dir, "AndroidManifest.xml")
    if not os.path.isfile(manifest_path):
        raise SystemExit(f"Missing {manifest_path}")
    stage_pdf_reader()
    stage_android_icons(main_dir)
    patch_manifest(manifest_path)
    patch_main_activity(main_dir)


if __name__ == "__main__":
    main()
