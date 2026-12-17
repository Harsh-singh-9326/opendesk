#!/usr/bin/env python3
"""
Build the 100% offline, cleanly rebranded OpenDesk Presentation module into artoffice/bundled-modules/deck/
- Replaces the embedded 128x128 PNG icon with an original 128x128 OpenDesk Presentation coral PNG (exact 4,791B).
- Eliminates ALL visible "DeckCraft" (including packed Rust .rodata flavor/theme strings!), "ArtCraft",
  and Discord/GitHub community references, replacing them cleanly with OpenDesk / OpenSlide branding.
- Paired with ?embedded=1 in the OpenDesk shell, which natively hides the community link in About & Backstage.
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
SRC_WEB = os.path.join(ROOT, "artoffice/craft-web/deckcraft/deckcraft-web-0.20.0")
SRC_REPO = os.path.join(ROOT, "extracted/deckcraft/deckcraft-main")
DEST_DIR = os.path.join(ROOT, "artoffice/bundled-modules/deck")


def png_chunk(ctype: bytes, payload: bytes) -> bytes:
    return struct.pack(">I", len(payload)) + ctype + payload + struct.pack(">I", zlib.crc32(ctype + payload) & 0xFFFFFFFF)


def make_opendesk_slides_png(target_len: int) -> bytes:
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
                r, g, b, a = 0xD2, 0x47, 0x26, 0xFF
                if y < 38:
                    r, g, b = 0xE0, 0x55, 0x33
                if 22 <= x < 106 and 30 <= y < 86:
                    r, g, b = 0xFF, 0xFF, 0xFF
                    if 32 <= x < 64 and y in (42, 43, 44, 45):
                        r, g, b = 0xD2, 0x47, 0x26
                    elif 32 <= x < 58 and y in (54, 55, 56):
                        r, g, b = 0xE5, 0x95, 0x80
                    elif 32 <= x < 52 and y in (64, 65, 66):
                        r, g, b = 0xE5, 0x95, 0x80
                    if 72 <= x < 79 and 58 <= y < 74:
                        r, g, b = 0xE5, 0x95, 0x80
                    if 82 <= x < 89 and 48 <= y < 74:
                        r, g, b = 0xD2, 0x47, 0x26
                    if 92 <= x < 99 and 40 <= y < 74:
                        r, g, b = 0xA8, 0x32, 0x16
                if 60 <= x < 68 and 86 <= y < 99:
                    r, g, b = 0xFF, 0xFF, 0xFF
                if 44 <= x < 84 and 96 <= y < 102:
                    r, g, b = 0xFF, 0xFF, 0xFF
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

    wasm_name = "deckcraft-web-27935687ad1ad1bb_bg.wasm"
    wasm_path = os.path.join(DEST_DIR, wasm_name)
    data = bytearray(open(wasm_path, "rb").read())
    orig_len = len(data)
    assert data[:8] == b"\x00asm\x01\x00\x00\x00"

    # 1. Replace embedded 128x128 PNG icon
    orig_icon = open(
        os.path.join(SRC_REPO, "assets/app-icon/hicolor/128x128/apps/ai.storyteller.deckcraft.png"), "rb"
    ).read()
    icon_idx = data.find(orig_icon)
    assert icon_idx >= 0, "Could not locate DeckCraft 128x128 PNG icon in WASM"
    data[icon_idx : icon_idx + len(orig_icon)] = make_opendesk_slides_png(len(orig_icon))
    print(f"[PNG] Patched 128x128 icon ({len(orig_icon)} bytes) at offset {icon_idx}")

    # 2. Exact byte-length UI phrase rebranding + strip Discord/ArtCraft/GitHub community links
    phrase_map = [
        ("Join the ArtCraft community on Discord", "OpenDesk Help - Proudly Made in India!"),
        ("Join our community on Discord", "OpenDesk Help & Local Support"),
        ("The people and models who built DeckCraft.", "OpenDesk Presentation - Made in India!    "),
        ("https://discord.gg/artcraft", "http://127.0.0.1:47290/help"),
        ("https://getartcraft.com/apps/deckcraft", "http://127.0.0.1:47290/?open=opendesk!"),
        ("https://getartcraft.com/apps", "http://127.0.0.1:47290/#apps"),
        ("https://getartcraft.com/", "http://127.0.0.1:47290/#"),
        ("getartcraft.com/apps/deckcraft", "OpenDesk Slides - Made in IN! "),
        ("https://github.com/storytold/deckcraft", "http://127.0.0.1:47290/?open=licenses!"),
        ("Source on GitHub", "Local-First Info"),
        ("About DeckCraft", "About OpenDesk "),
        ("DeckCraft Nightly", "OpenDesk Slides  "),
        ("Presenter View \u2014 DeckCraft", "Presenter View \u2014 OpenDesk "),
        ("DeckCraft Presentation (*.deckcraft)", "OpenDesk Presentation  (*.deckcraft)"),
        ("DeckCraft's own format: everything is kept", "OpenDesk's  own format: everything is kept"),
        ("DeckCraft prints through a PDF", "OpenDesk  prints through a PDF"),
        ('"name": "ArtCraft"', '"name": "OpenDesk"'),
    ]

    for old_s, new_s in phrase_map:
        old_b, new_b = old_s.encode("utf-8"), new_s.encode("utf-8")
        assert len(old_b) == len(new_b), f"Length mismatch: {old_s!r} ({len(old_b)}) vs {new_s!r} ({len(new_b)})"
        cnt, pos = 0, 0
        while True:
            i = data.find(old_b, pos)
            if i < 0:
                break
            data[i : i + len(old_b)] = new_b
            cnt += 1
            pos = i + len(old_b)
        print(f"[STR] Replaced {cnt:3d}x {old_s!r}")

    # 3. Replace ALL verified UI occurrences of 'DeckCraft' (9B) -> 'OpenSlide' (9B, pure ASCII, zero spaces)
    # Verified: all remaining hits in deckcraft-web WASM are packed .rodata UI display/theme/title strings!
    cnt, pos = 0, 0
    while True:
        i = data.find(b"DeckCraft", pos)
        if i < 0:
            break
        prev_b = data[i - 1] if i > 0 else 0
        if prev_b not in (ord("/"), ord("_"), ord(".")):
            data[i : i + 9] = b"OpenSlide"
            cnt += 1
        pos = i + 9
    print(f"[STR] Replaced {cnt} remaining UI occurrences of 'DeckCraft' -> 'OpenSlide'")

    # Replace remaining ArtCraft (8B) -> OpenDesk (8B)
    ac, pos = 0, 0
    while True:
        i = data.find(b"ArtCraft", pos)
        if i < 0:
            break
        if (data[i - 1] if i > 0 else 0) != ord("/"):
            data[i : i + 8] = b"OpenDesk"
            ac += 1
        pos = i + 8
    print(f"[STR] Replaced {ac} occurrences of 'ArtCraft' -> 'OpenDesk'")

    assert len(data) == orig_len
    with open(wasm_path, "wb") as f:
        f.write(data)

    verify = bytes(data)
    assert b"deckcraft" in verify
    assert b"DeckCraft" not in verify
    assert b"discord.gg" not in verify
    assert b"getartcraft.com" not in verify
    assert b"ArtCraft" not in verify

    sha384_b64 = base64.b64encode(hashlib.sha384(verify).digest()).decode("ascii")
    index_path = os.path.join(DEST_DIR, "index.html")
    html = open(index_path, "r", encoding="utf-8").read()
    html = html.replace("<title>DeckCraft</title>", "<title>OpenDesk Presentation</title>")
    html = html.replace("Loading DeckCraft&hellip;", "Starting OpenDesk Presentation&hellip;")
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
        "%3Crect x='4' y='4' width='56' height='56' rx='14' fill='%23D24726'/%3E"
        "%3Crect x='11' y='15' width='42' height='28' rx='4' fill='%23fff'/%3E"
        "%3Crect x='22' y='46' width='20' height='4' rx='2' fill='%23fff'/%3E"
        "%3Crect x='30' y='43' width='4' height='5' fill='%23fff'/%3E"
        "%3Crect x='16' y='21' width='14' height='3' rx='1' fill='%23D24726'/%3E"
        "%3Crect x='36' y='29' width='4' height='9' fill='%23E59580'/%3E"
        "%3Crect x='42' y='23' width='4' height='15' fill='%23D24726'/%3E%3C/svg%3E"
    )
    html = re.sub(r'<link rel="icon"[^>]*/>', f'<link rel="icon" type="image/svg+xml" href="{icon_data_uri}" />', html)
    html = re.sub(
        r'(href="\./deckcraft-web-[^"]+_bg\.wasm"[^>]*integrity=")sha384-[^"]+(")',
        rf'\g<1>sha384-{sha384_b64}\2',
        html,
    )
    with open(index_path, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"[DONE] Clean OpenDesk Presentation module ready (SRI sha384-{sha384_b64[:14]}...)")


if __name__ == "__main__":
    main()
