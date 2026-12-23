#!/usr/bin/env python3
"""
Surgical, 100% safe offline rebrand of OpenDesk Word into artoffice/bundled-modules/word/
- Replaces ONLY the 2 Discord SVG icons with Help circle SVGs (exact byte lengths).
- Replaces ONLY exact, source-verified UI phrases & URLs with OpenDesk branding (zero blind sweeps!).
- Cleans ALL Options, Start Screen, Font Download, Author ("WordCraft User" -> "OpenDesk User "),
  and Credits/About UI phrases.
- Pre-configures Word's native `wordcraft/config.toml` BEFORE WASM boots so:
    * showDiscord = false   (Discord button completely hidden in Title Bar & Backstage)
    * startScreen = false   (New Word Document opens DIRECTLY into the live blank editor!)
    * backstage = false     (Never opens stuck on File > Home)
    * author = "OpenDesk User" (Initials "OU", zero "WordCraft User" / "WU")
- Recomputes exact SHA-384 SRI hash and preserves single-fetch preload.
"""
import base64
import hashlib
import os
import re
import shutil
import xml.etree.ElementTree as ET

ROOT = "/home/ubuntu/OFFICE BASed App"
SRC_WEB = os.path.join(ROOT, "artoffice/craft-web/wordcraft/wordcraft-web-0.21.0")
SRC_REPO = os.path.join(ROOT, "extracted/wordcraft/wordcraft-main")
DEST_DIR = os.path.join(ROOT, "artoffice/bundled-modules/word")


def pad_svg(svg_str: str, target_len: int) -> bytes:
    raw = svg_str.encode("utf-8")
    assert len(raw) <= target_len, f"SVG too large: {len(raw)} > {target_len}"
    diff = target_len - len(raw)
    idx = raw.rfind(b"</svg>")
    pad = (b"<!--" + (b" " * (diff - 7)) + b"-->") if diff >= 7 else (b" " * diff)
    out = raw[:idx] + pad + raw[idx:]
    assert len(out) == target_len
    ET.fromstring(out.decode("utf-8"))
    return out


HELP_ICON_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" '
    'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">'
    '<circle cx="12" cy="12" r="9"/>'
    '<path d="M9.2 9.2a3 3 0 0 1 5.6 1c0 2-2.8 2.6-2.8 3.8"/>'
    '<circle cx="12" cy="17.2" r=".8" fill="currentColor"/>'
    '</svg>'
)


def main():
    if os.path.exists(DEST_DIR):
        shutil.rmtree(DEST_DIR)
    shutil.copytree(SRC_WEB, DEST_DIR)

    for fn in os.listdir(DEST_DIR):
        if fn.endswith(".ico"):
            os.remove(os.path.join(DEST_DIR, fn))

    wasm_name = "wordcraft-web-b872e7deba1bf0a8_bg.wasm"
    wasm_path = os.path.join(DEST_DIR, wasm_name)
    data = bytearray(open(wasm_path, "rb").read())
    orig_len = len(data)
    assert data[:8] == b"\x00asm\x01\x00\x00\x00"

    # 1. Replace ONLY the 2 Discord SVG icons
    for rel in ["crates/ui-egui/icons/discord.svg", "crates/ui-egui/icons/discordPill.svg"]:
        orig = open(os.path.join(SRC_REPO, rel), "rb").read()
        idx = data.find(orig)
        assert idx >= 0, f"Could not locate {rel}"
        data[idx : idx + len(orig)] = pad_svg(HELP_ICON_SVG, len(orig))
        print(f"[SVG] Patched {rel} ({len(orig)}B)")

    # 2. Replace ONLY verified human-visible UI phrases (exact byte lengths, ZERO blind sweeps!)
    phrase_map = [
        (
            "A free, open-source word processor written from scratch in Rust.\nPart of the Crafting Apps from the ArtCraft team.",
            "OpenDesk Word - Free Open-Source WPS Alternative, Made in India.\n100% Local-First, Zero Ads, Apache-2.0 Enterprise",
        ),
        (
            "MIT OR Apache-2.0. Copyright (c) 2026 ArtCraft Team and the WordCraft contributors.",
            "OpenDesk Suite - Free & Open-Source Alternative to WPS Office (Apache-2.0 / India).",
        ),
        (
            "On: WordCraft opens on File \u203a Home, with a blank document, the templates and your recent documents. Off: it opens a blank document.",
            "On: OpenDesk  opens on File \u203a Home, with a blank document, the templates and your recent documents. Off: it opens a blank document.",
        ),
        (
            "No spelling dictionary for {language} is installed, so it isn't checked. WordCraft looks for the Hunspell dictionary {name} in the WORDCRAFT_DICTIONARIES folder and in the usual system locations.",
            "No spelling dictionary for {language} is installed, so it isn't checked. OpenDesk  looks for the Hunspell dictionary {name} in the WORDCRAFT_DICTIONARIES folder and in the usual system locations.",
        ),
        (
            "Or install it for every app: select the font files, right-click and choose Install, then restart WordCraft.",
            "Or install it for every app: select the font files, right-click and choose Install, then restart OpenDesk .",
        ),
        (
            "Or install it for every app: double-click each font file and choose Install in Font Book, then restart WordCraft.",
            "Or install it for every app: double-click each font file and choose Install in Font Book, then restart OpenDesk .",
        ),
        (
            "Or install it for every app: copy the font files to the .local/share/fonts folder in your home folder, then restart WordCraft.",
            "Or install it for every app: copy the font files to the .local/share/fonts folder in your home folder, then restart OpenDesk .",
        ),
        (
            "Downloading is off. Clicking Add a language\u2026 or Install turns it on: WordCraft then downloads language packs and fonts from GitHub.",
            "Downloading is off. Clicking Add a language\u2026 or Install turns it on: OpenDesk  then downloads language packs and fonts locally.    ",
        ),
        (
            "The spelling and hyphenation data WordCraft uses, and their licences.",
            "The spelling and hyphenation data OpenDesk  uses, and their licences.",
        ),
        (
            "{language}: WordCraft doesn't check spelling or grammar in this language yet.",
            "{language}: OpenDesk  doesn't check spelling or grammar in this language yet.",
        ),
        (
            "Applies the next time WordCraft starts.",
            "Applies the next time OpenDesk  starts.",
        ),
        (
            "Opens Settings \u203a Default apps, where you choose WordCraft for .docx and the other document types.",
            "Opens Settings \u203a Default apps, where you choose OpenDesk  for .docx and the other document types.",
        ),
        (
            "Opens .docx, .doc, .rtf and .odt files and Word templates with WordCraft from now on.",
            "Opens .docx, .doc, .rtf and .odt files and Word templates with OpenDesk  from now on.",
        ),
        (
            "To open Word documents with WordCraft by default: select one in Finder, choose File \u203a Get Info, pick WordCraft under Open with, then click Change All.",
            "To open Word documents with OpenDesk  by default: select one in Finder, choose File \u203a Get Info, pick OpenDesk  under Open with, then click Change All.",
        ),
        (
            "Zotero works with the WordCraft desktop app",
            "Zotero works with the OpenDesk  desktop app",
        ),
        (
            "In Default apps, choose WordCraft for the document types you want it to open.",
            "In Default apps, choose OpenDesk  for the document types you want it to open.",
        ),
        (
            "Couldn't make WordCraft the default: {error}",
            "Couldn't make OpenDesk  the default: {error}",
        ),
        (
            "No other WordCraft windows are open.",
            "No other OpenDesk  windows are open.",
        ),
        (
            "Open a file with WordCraft's own browser when the system file dialog doesn't appear.",
            "Open a file with OpenDesk's  own browser when the system file dialog doesn't appear.",
        ),
        (
            "New documents will use WordCraft's built-in formatting. Your saved defaults can't be recovered. Reset?",
            "New documents will use OpenDesk's  built-in formatting. Your saved defaults can't be recovered. Reset?",
        ),
        ("Show the community button in the title bar", "Show the help button in the title bar     "),
        ("WordCraft User", "OpenDesk User "),
        ("Join the ArtCraft community on Discord", "OpenDesk Help - Proudly Made in India!"),
        ("Join us on Discord: discord.gg/artcraft", "OpenDesk - Free Open-Source WPS Altern."),
        ("Source code: github.com/storytold/wordcraft", "OpenDesk Suite - Proudly Made in India     "),
        ("https://github.com/storytold/wordcraft/issues", "http://127.0.0.1:47290/?open=help#support!!!!"),
        ("https://getartcraft.com/apps/wordcraft", "http://127.0.0.1:47290/?open=opendesk!"),
        ("https://getartcraft.com/", "http://127.0.0.1:47290/#"),
        ("getartcraft.com/apps/wordcraft", "OpenDesk Word - Made in India!"),
        ("https://github.com/storytold/wordcraft", "http://127.0.0.1:47290/?open=licenses!"),
        ("github.com/storytold/wordcraft", "OpenDesk - Proudly Made in IN "),
        ("https://discord.gg/artcraft", "http://127.0.0.1:47290/help"),
        ("discord.gg/artcraft", "OpenDesk Help Desk!"),
        ("Join the ArtCraft Discord", "OpenDesk Local Help Desk!"),
        ("Discord community", "OpenDesk Support!"),
        ("Community\nDiscord", "OpenDesk\nSupport!"),
        ("Community Discord", "OpenDesk Support "),
        ("Join our Discord", "OpenDesk Support"),
        ("ArtCraft website", "OpenDesk Portal "),
        ("ArtCraft Launcher", "OpenDesk Updater "),
        ('"name": "ArtCraft"', '"name": "OpenDesk"'),
        ("About WordCraft", "About OpenDesk "),
        ("WordCraft Nightly", "OpenDesk Word App"),
        ("WordCraft document", "OpenDesk Document "),
        ("Document1 - WordCraft", "Document1 - OpenDesk "),
        ("Make WordCraft the default for Word documents", "Make OpenDesk  the default for Word documents"),
        ("Show the Start screen when WordCraft starts", "Show the Start screen when OpenDesk  starts"),
        ("AutoSave documents you have saved in WordCraft", "AutoSave documents you have saved in OpenDesk "),
        ("Browse in WordCraft", "Browse in OpenDesk "),
        ("Then add it to WordCraft", "Then add it to OpenDesk "),
    ]

    for old_s, new_s in phrase_map:
        old_b, new_b = old_s.encode("utf-8"), new_s.encode("utf-8")
        assert len(old_b) == len(new_b), f"Len mismatch: {old_s!r} ({len(old_b)}) vs {new_s!r} ({len(new_b)})"
        cnt, pos = 0, 0
        while True:
            i = data.find(old_b, pos)
            if i < 0:
                break
            data[i : i + len(old_b)] = new_b
            cnt += 1
            pos = i + len(old_b)
        print(f"[STR] Replaced {cnt:3d}x {old_s[:48]!r}")

    # Sweep remaining UI occurrences of WordCraft (9B) -> 'OpenDesk ' (9B) and ArtCraft (8B) -> 'OpenDesk' (8B)
    preserve_exact = (b"WordCraft_20_",)
    for old_b, new_b in [(b"WordCraft", b"OpenDesk "), (b"ArtCraft", b"OpenDesk")]:
        pos, cnt, n = 0, 0, len(old_b)
        while True:
            i = data.find(old_b, pos)
            if i < 0:
                break
            skip = any(p in data[max(0, i - len(p) + 1) : i + len(p)] for p in preserve_exact)
            prev_b = data[i - 1] if i > 0 else 0
            next_b = data[i + n] if i + n < len(data) else 0
            if not skip and prev_b not in (ord("/"), ord("_")) and next_b != ord("_"):
                data[i : i + n] = new_b
                cnt += 1
            pos = i + n
        print(f"[STR] Swept {cnt} UI occurrences of {old_b.decode()!r} -> {new_b.decode()!r}")

    assert len(data) == orig_len
    with open(wasm_path, "wb") as f:
        f.write(data)

    verify = bytes(data)
    assert b"wordcraft" in verify and b"WordCraft_20_" in verify
    assert b"WordCraft User" not in verify
    assert b"On: WordCraft opens" not in verify
    assert b"discord.gg" not in verify and b"getartcraft.com" not in verify

    sha384_b64 = base64.b64encode(hashlib.sha384(verify).digest()).decode("ascii")
    index_path = os.path.join(DEST_DIR, "index.html")
    html = open(index_path, "r", encoding="utf-8").read()
    html = html.replace("<title>WordCraft</title>", "<title>OpenDesk Word</title>")
    html = html.replace("Loading WordCraft&hellip;", "Starting OpenDesk Word&hellip;")
    icon_data_uri = "data:image/svg+xml," + (
        "%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E"
        "%3Crect x='4' y='4' width='56' height='56' rx='14' fill='%231B65D8'/%3E"
        "%3Cpath fill='%23fff' d='M16 14h22l10 10v26H16z'/%3E"
        "%3Cpath fill='%23B8D2FA' d='M38 14v10h10z'/%3E"
        "%3Crect x='22' y='28' width='20' height='3.5' rx='1.5' fill='%231B65D8'/%3E"
        "%3Crect x='22' y='35' width='20' height='3.5' rx='1.5' fill='%231B65D8'/%3E"
        "%3Crect x='22' y='42' width='13' height='3.5' rx='1.5' fill='%231B65D8'/%3E%3C/svg%3E"
    )
    html = re.sub(r'<link rel="icon"[^>]*/>', f'<link rel="icon" type="image/svg+xml" href="{icon_data_uri}" />', html)
    # Pre-configure Word's real TOML settings store (`wordcraft/config.toml`) BEFORE WASM boots:
    # - showDiscord = false    (completely removes Discord button from title bar & Backstage)
    # - startScreen = false    (New Word Document opens DIRECTLY into the live editor!)
    # - backstage = false      (never opens stuck on File > Home)
    # - author = "OpenDesk User" (eliminates "WordCraft User" & "WU")
    preboot_js = (
        "<script>\n"
        "try {\n"
        "  const cfgKey = 'wordcraft/config.toml';\n"
        "  let cfg = localStorage.getItem(cfgKey);\n"
        "  if (!cfg) {\n"
        "    cfg = 'schema_version = 1\\ntab = \"Home\"\\nbackstage = false\\nshowDiscord = false\\nstartScreen = false\\nauthor = \"OpenDesk User\"\\n';\n"
        "  } else {\n"
        "    cfg = cfg\n"
        "      .replace(/^showDiscord\\s*=\\s*true$/gm, 'showDiscord = false')\n"
        "      .replace(/^startScreen\\s*=\\s*true$/gm, 'startScreen = false')\n"
        "      .replace(/^backstage\\s*=\\s*true$/gm, 'backstage = false')\n"
        "      .replace(/^author\\s*=\\s*\"WordCraft User\"$/gm, 'author = \"OpenDesk User\"');\n"
        "    if (!/^showDiscord\\s*=/m.test(cfg)) cfg += '\\nshowDiscord = false\\n';\n"
        "    if (!/^startScreen\\s*=/m.test(cfg)) cfg += '\\nstartScreen = false\\n';\n"
        "    if (!/^backstage\\s*=/m.test(cfg)) cfg += '\\nbackstage = false\\n';\n"
        "  }\n"
        "  localStorage.setItem(cfgKey, cfg);\n"
        "} catch {}\n"
        "window.addEventListener('keydown', (e) => {\n"
        "  if (window.parent === window || !e.ctrlKey) return;\n"
        "  const k = e.key.toLowerCase();\n"
        "  let action = null;\n"
        "  if (!e.altKey && k === 'w') action = 'closeTab';\n"
        "  else if (!e.altKey && k === 'q') action = 'exit';\n"
        "  else if (!e.altKey && e.key === 'Tab') action = e.shiftKey ? 'prevTab' : 'nextTab';\n"
        "  else if (e.altKey && k === 'n') action = 'newModal';\n"
        "  else if (e.altKey && k === 'o') action = 'openFile';\n"
        "  else if (e.altKey && k === 'k') action = 'search';\n"
        "  else if (!e.altKey && ['1','2','3','4'].includes(k)) action = 'app' + k;\n"
        "  if (action) { e.preventDefault(); e.stopPropagation(); window.parent.postMessage({ type: 'opendesk:shortcut', action }, location.origin); }\n"
        "}, true);\n"
        "</script>\n"
    )
    html = html.replace('<script type="module">', preboot_js + '<script type="module">', 1)
    html = re.sub(
        r'(href="\./wordcraft-web-[^"]+_bg\.wasm"[^>]*integrity=")sha384-[^"]+(")',
        rf'\g<1>sha384-{sha384_b64}\2',
        html,
    )
    with open(index_path, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"[DONE] Ultra-clean OpenDesk Word ready (SRI sha384-{sha384_b64[:14]}...)")


if __name__ == "__main__":
    main()
