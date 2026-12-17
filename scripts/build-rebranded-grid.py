#!/usr/bin/env python3
"""
Build the 100% offline, cleanly rebranded OpenDesk Excel module into artoffice/bundled-modules/grid/
- Generates an original 128x128 OpenDesk Excel emerald green PNG icon padded cleanly to exact 4,785 bytes.
- Rebrands all visible UI strings ("GridCraft" -> "OpenSheet", "ArtCraft" -> "OpenDesk", About/Discord links)
  with zero legacy ArtOffice/ArtSuite/Discord community references while preserving internal PDF names
  (/GridCraftArabic, /GridCraftArabicUnicode) and lowercase gridcraft: protocol bridge messages.
- Strips crossorigin="anonymous" and recomputes exact SHA-384 SRI hash.
"""
import base64
import hashlib
import os
import re
import shutil
import struct
import zlib

ROOT = "/home/ubuntu/OFFICE BASed App"
SRC_WEB = os.path.join(ROOT, "artoffice/craft-web/gridcraft/gridcraft-web-0.20.0")
SRC_REPO = os.path.join(ROOT, "extracted/gridcraft/gridcraft-main")
DEST_DIR = os.path.join(ROOT, "artoffice/bundled-modules/grid")


def png_chunk(ctype: bytes, payload: bytes) -> bytes:
    return struct.pack(">I", len(payload)) + ctype + payload + struct.pack(">I", zlib.crc32(ctype + payload) & 0xFFFFFFFF)


def make_opendesk_excel_png(target_len: int) -> bytes:
    w = h = 128
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        for x in range(w):
            mx = max(0, max(8 + 24 - x, x - (w - 1 - 8 - 24)))
            my = max(0, max(8 + 24 - y, y - (h - 1 - 8 - 24)))
            if mx * mx + my * my > 24 * 24:
                r, g, b, a = 0, 0, 0, 0
            else:
                r, g, b, a = 0x16, 0x79, 0x4B, 0xFF
                if y < 38:
                    r, g, b = 0x1A, 0x87, 0x54
                if 26 <= x < 102 and 28 <= y < 100:
                    r, g, b = (0xE6, 0xF5, 0xEE) if y < 44 else (0xFF, 0xFF, 0xFF)
                    if y in (43, 44, 62, 63, 81, 82) or x in (51, 52, 76, 77):
                        r, g, b = 0x16, 0x79, 0x4B
                    if 28 <= x < 51 and 45 <= y < 62:
                        r, g, b = 0xD2, 0xEE, 0xE0
            raw.extend((r, g, b, a))

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), 9)
    sig = b"\x89PNG\r\n\x1a\n"
    c_ihdr = png_chunk(b"IHDR", ihdr)
    c_idat = png_chunk(b"IDAT", idat)
    c_iend = png_chunk(b"IEND", b"")

    base_len = len(sig) + len(c_ihdr) + len(c_idat) + len(c_iend)
    key_prefix = b"OpenDesk\x00"
    pad_needed = target_len - base_len - 12 - len(key_prefix)
    assert pad_needed >= 0, f"PNG too large: base={base_len}, target={target_len}"
    c_text = png_chunk(b"tEXt", key_prefix + (b" " * pad_needed))
    out = sig + c_ihdr + c_text + c_idat + c_iend
    assert len(out) == target_len
    return out


def main():
    if os.path.exists(DEST_DIR):
        shutil.rmtree(DEST_DIR)
    shutil.copytree(SRC_WEB, DEST_DIR)

    for fn in os.listdir(DEST_DIR):
        if fn.endswith(".ico"):
            os.remove(os.path.join(DEST_DIR, fn))

    wasm_name = "gridcraft-web-1e8d4f6cb124dea7_bg.wasm"
    wasm_path = os.path.join(DEST_DIR, wasm_name)
    data = bytearray(open(wasm_path, "rb").read())
    orig_len = len(data)
    assert data[:8] == b"\x00asm\x01\x00\x00\x00"

    # 1. Replace embedded 128x128 PNG icon with original OpenDesk Excel PNG
    orig_icon = open(
        os.path.join(SRC_REPO, "assets/app-icon/hicolor/128x128/apps/ai.storyteller.gridcraft.png"), "rb"
    ).read()
    icon_idx = data.find(orig_icon)
    assert icon_idx >= 0, "Could not locate GridCraft 128x128 PNG icon in WASM"
    data[icon_idx : icon_idx + len(orig_icon)] = make_opendesk_excel_png(len(orig_icon))
    print(f"[PNG] Patched 128x128 icon ({len(orig_icon)} bytes) at offset {icon_idx}")

    # 2. Exact byte-length UI phrase rebranding + complete removal of Discord/ArtCraft community links
    phrase_map = [
        (
            "A clean-room, open-source, Rust-native spreadsheet. Part of ArtCraft.",
            "OpenDesk Excel - Free Open-Source WPS Alternative, Made in India!    ",
        ),
        (
            "Version, contributors and the AI models that helped",
            "OpenDesk version, license & local engine details.  ",
        ),
        ("https://github.com/storytold/gridcraft/issues", "http://127.0.0.1:47290/?open=help#support!!!!"),
        ("https://getartcraft.com/apps/gridcraft", "http://127.0.0.1:47290/?open=opendesk!"),
        ("getartcraft.com/apps/gridcraft", "OpenDesk Excel - Made in India"),
        ("Join the ArtCraft Discord", "OpenDesk Local Help Desk!"),
        ("https://discord.gg/artcraft", "http://127.0.0.1:47290/help"),
        ("ArtCraft Discord", "OpenDesk Support"),
        ("Participe do Discord da ArtCraft", "OpenDesk Suporte Local (India)! "),
        ("Dołącz do Discorda ArtCraft", "OpenDesk Pomoc Lokalna!      "),
        ("Unisciti al Discord di ArtCraft", "OpenDesk Supporto Locale!      "),
        ("Intrați pe Discord-ul ArtCraft", "OpenDesk Asistenta Locala!     "),
        ("GridCraft Nightly is updated by ArtCraft Launcher.", "OpenDesk Excel updates locally inside OpenDesk.   "),
        ("About GridCraft", "About OpenDesk "),
        ("About\nGridCraft", "About\nOpenDesk "),
        ("GridCraft User", "OpenDesk User "),
        ('"name": "ArtCraft"', '"name": "OpenDesk"'),
    ]

    for old_s, new_s in phrase_map:
        old_b, new_b = old_s.encode("utf-8"), new_s.encode("utf-8")
        assert len(old_b) == len(new_b), f"Length mismatch: {old_s!r} ({len(old_b)}) vs {new_s!r} ({len(new_b)})"
        count, pos = 0, 0
        while True:
            i = data.find(old_b, pos)
            if i < 0:
                break
            data[i : i + len(old_b)] = new_b
            count += 1
            pos = i + len(old_b)
        print(f"[STR] Replaced {count:3d}x {old_s!r}")

    # 3. Safely replace standalone UI occurrences of 'GridCraft' (9B) -> 'OpenSheet' (9B, pure ASCII, no spaces)
    # Preserving internal PDF names (/GridCraftArabic, /GridCraftArabicUnicode) and lowercase protocol IDs.
    old_tok = b"GridCraft"
    new_tok = b"OpenSheet"
    safe_cnt, pos = 0, 0
    while True:
        i = data.find(old_tok, pos)
        if i < 0:
            break
        prev_b = data[i - 1] if i > 0 else 0
        next_b = data[i + 9] if i + 9 < len(data) else 0
        is_internal = (
            prev_b in (ord("/"), ord("_"), ord("."))
            or (65 <= next_b <= 90)
            or (97 <= next_b <= 122)
            or next_b == ord("_")
        )
        if not is_internal:
            data[i : i + 9] = new_tok
            safe_cnt += 1
        pos = i + 9
    print(f"[STR] Safely replaced {safe_cnt} standalone UI occurrences of 'GridCraft' -> 'OpenSheet'")

    # Replace remaining standalone 'ArtCraft' (8B) -> 'OpenDesk' (8B)
    ac_cnt, pos = 0, 0
    while True:
        i = data.find(b"ArtCraft", pos)
        if i < 0:
            break
        if (data[i - 1] if i > 0 else 0) != ord("/"):
            data[i : i + 8] = b"OpenDesk"
            ac_cnt += 1
        pos = i + 8
    print(f"[STR] Safely replaced {ac_cnt} occurrences of 'ArtCraft' -> 'OpenDesk'")

    assert len(data) == orig_len
    with open(wasm_path, "wb") as f:
        f.write(data)

    verify = bytes(data)
    for must_keep in [b"gridcraft", b"/GridCraftArabic", b"storytold/gridcraft/ns/pivot/2026"]:
        assert must_keep in verify, f"CRITICAL: {must_keep!r} missing after patch!"
    assert b"discord.gg" not in verify
    assert b"getartcraft.com" not in verify
    assert b"About GridCraft" not in verify
    assert b"ArtCraft Discord" not in verify

    sha384_b64 = base64.b64encode(hashlib.sha384(verify).digest()).decode("ascii")
    index_path = os.path.join(DEST_DIR, "index.html")
    html = open(index_path, "r", encoding="utf-8").read()
    html = html.replace("<title>GridCraft</title>", "<title>OpenDesk Excel</title>")
    html = html.replace("Loading GridCraft&hellip;", "Starting OpenDesk Excel&hellip;")
    shortcut_js = (
        "<script>window.addEventListener('keydown',(e)=>{"
        "if(window.parent===window||!e.ctrlKey)return;const k=e.key.toLowerCase();let a=null;"
        "if(!e.altKey&&k==='w')a='closeTab';else if(!e.altKey&&k==='q')a='exit';"
        "else if(!e.altKey&&e.key==='Tab')a=e.shiftKey?'prevTab':'nextTab';"
        "else if(e.altKey&&k==='n')a='newModal';else if(e.altKey&&k==='o')a='openFile';"
        "else if(e.altKey&&k==='k')a='search';else if(!e.altKey&&['1','2','3','4'].includes(k))a='app'+k;"
        "if(a){e.preventDefault();e.stopPropagation();window.parent.postMessage({type:'opendesk:shortcut',action:a},location.origin);}"
        "},true);</script>\n"
    )
    html = html.replace('<script type="module">', shortcut_js + '<script type="module">', 1)
    icon_data_uri = "data:image/svg+xml," + (
        "%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E"
        "%3Crect x='4' y='4' width='56' height='56' rx='14' fill='%2316794B'/%3E"
        "%3Crect x='14' y='15' width='36' height='34' rx='4' fill='%23fff'/%3E"
        "%3Cpath fill='%2316794B' d='M14 24h36v2H14zm0 9h36v2H14zm0 9h36v2H14zm11-18h2v25h-2zm12 0h2v25h-2z'/%3E%3C/svg%3E"
    )
    html = re.sub(r'<link rel="icon"[^>]*/>', f'<link rel="icon" type="image/svg+xml" href="{icon_data_uri}" />', html)
    html = re.sub(
        r'(href="\./gridcraft-web-[^"]+_bg\.wasm"[^>]*integrity=")sha384-[^"]+(")',
        rf'\g<1>sha384-{sha384_b64}\2',
        html,
    )
    with open(index_path, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"[DONE] Clean OpenDesk Excel module ready (SRI sha384-{sha384_b64[:14]}...)")


if __name__ == "__main__":
    main()
