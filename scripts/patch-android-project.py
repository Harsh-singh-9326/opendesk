#!/usr/bin/env python3
"""
Patches Tauri v2 generated Android project (`src-tauri/gen/android/app/src/main`)
so OpenDesk appears in Android's system "Open with" sheet for PDF, Word, Excel,
and Presentation files, and forwards `content://` / `file://` URIs into the UI.
"""
import glob
import os
import re
import sys


INTENT_FILTERS = """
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
                <data android:pathPattern=".*\\.pdf" />
                <data android:pathPattern=".*\\.PDF" />
                <data android:pathPattern=".*\\.docx" />
                <data android:pathPattern=".*\\.doc" />
                <data android:pathPattern=".*\\.odt" />
                <data android:pathPattern=".*\\.rtf" />
                <data android:pathPattern=".*\\.txt" />
                <data android:pathPattern=".*\\.xlsx" />
                <data android:pathPattern=".*\\.xls" />
                <data android:pathPattern=".*\\.csv" />
                <data android:pathPattern=".*\\.ods" />
                <data android:pathPattern=".*\\.pptx" />
                <data android:pathPattern=".*\\.ppt" />
                <data android:pathPattern=".*\\.odp" />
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
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import org.json.JSONObject

class MainActivity : TauriActivity() {
    private var pendingUri: Uri? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var deliveryAttempt = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        extractUri(intent)?.let { uri ->
            pendingUri = uri
            scheduleDelivery(reset = true)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        extractUri(intent)?.let { uri ->
            pendingUri = uri
            scheduleDelivery(reset = true)
        }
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

    private fun scheduleDelivery(reset: Boolean) {
        if (reset) deliveryAttempt = 0
        mainHandler.postDelayed({ tryDeliverPendingUri() }, if (reset) 350L else 450L)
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

    private fun resolveDisplayName(uri: Uri): String {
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
        return uri.lastPathSegment?.substringAfterLast('/')?.ifBlank { null } ?: "Document.pdf"
    }

    private fun tryDeliverPendingUri() {
        val uri = pendingUri ?: return
        val webView = findWebView(window?.decorView)
        if (webView == null) {
            if (deliveryAttempt++ < 35) scheduleDelivery(reset = false)
            return
        }

        val name = resolveDisplayName(uri)
        val b64 = try {
            contentResolver.openInputStream(uri)?.use { stream ->
                val bytes = stream.readBytes()
                if (bytes.isEmpty() || bytes.size > 64 * 1024 * 1024) "" else Base64.encodeToString(bytes, Base64.NO_WRAP)
            } ?: ""
        } catch (_: Exception) {
            ""
        }
        if (b64.isEmpty()) {
            pendingUri = null
            return
        }

        val js = "window.__opendeskOpenAndroidIntent ? window.__opendeskOpenAndroidIntent(" +
            JSONObject.quote(name) + ", " + JSONObject.quote(b64) + ") : 'pending'"
        webView.evaluateJavascript(js) { result ->
            if (result != null && result.contains("ok")) {
                pendingUri = null
            } else if (deliveryAttempt++ < 35) {
                scheduleDelivery(reset = false)
            }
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

    if "OpenDesk Android 'Open with' document handlers" not in text:
        if 'android:launchMode=' not in text:
            text = text.replace(
                "<activity",
                '<activity\n            android:launchMode="singleTask"',
                1,
            )
        if "</activity>" not in text:
            raise SystemExit(f"Missing </activity> in {manifest_path}")
        text = text.replace("</activity>", f"{INTENT_FILTERS}\n        </activity>", 1)
        with open(manifest_path, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"Patched AndroidManifest.xml: {manifest_path}")
    else:
        print(f"AndroidManifest.xml already patched: {manifest_path}")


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
        with open(kt_path, "w", encoding="utf-8") as f:
            f.write(content)
        print(f"Patched MainActivity.kt ({pkg}): {kt_path}")


def main() -> None:
    main_dir = find_android_main(sys.argv[1] if len(sys.argv) > 1 else None)
    manifest_path = os.path.join(main_dir, "AndroidManifest.xml")
    if not os.path.isfile(manifest_path):
        raise SystemExit(f"Missing {manifest_path}")
    patch_manifest(manifest_path)
    patch_main_activity(main_dir)


if __name__ == "__main__":
    main()
