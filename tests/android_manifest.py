"""Check generated Android document handlers from the project root."""
import json
import runpy
from pathlib import Path
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET

generator = runpy.run_path("scripts/patch-android-project.py")
with TemporaryDirectory() as folder:
    path = Path(folder, "AndroidManifest.xml")
    path.write_text("""<manifest xmlns:android="http://schemas.android.com/apk/res/android">
        <application><activity android:name=".MainActivity">
            <intent-filter><action android:name="android.intent.action.MAIN" /></intent-filter>
        </activity></application></manifest>""")
    generator["patch_manifest"](path)
    original = path.read_text()
    # A locally initialized Tauri project can contain filters from an older run.
    path.write_text(original.replace(".tsv", ".previous"))
    generator["patch_manifest"](path)
    assert path.read_text() == original
    tree = ET.parse(path)
    assert len(tree.findall(".//intent-filter")) == 3
    attr = "{http://schemas.android.com/apk/res/android}pathPattern"
    patterns = {d.get(attr) for d in tree.findall(".//data") if attr in d.attrib}
    groups = json.loads(Path("apps/desktop-tauri/src-tauri/tauri.conf.json").read_text())["bundle"]["fileAssociations"]
    assert patterns == {r".*\\." + suffix for g in groups for e in g["ext"] for suffix in (e, e.upper())}

    activity = Path(folder, "java", "example", "MainActivity.kt")
    activity.parent.mkdir(parents=True)
    activity.write_text("package org.example\n")
    generator["patch_main_activity"](folder)
    kotlin = activity.read_text()
    assert kotlin.startswith("package org.example\n")
    assert "__SUFFIXES__" not in kotlin
    assert "Intent.ACTION_CREATE_DOCUMENT" in kotlin
    assert "readBytes()" not in kotlin
    assert "openOutputStream" in kotlin
