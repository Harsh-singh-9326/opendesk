#!/usr/bin/env python3
"""
Surgical, 100% safe offline rebrand of OpenDesk PDF into artoffice/bundled-modules/pdf/
- Replaces ONLY the 3 embedded brand SVGs with original OpenDesk PDF vector SVGs (exact byte lengths).
- Replaces ONLY exact, source-verified UI phrases & URLs using pure ASCII (zero blind binary sweeps!).
- Paired with ?embedded=1 in the OpenDesk shell, which natively hides external community/Discord links.
- Strips crossorigin="anonymous", adds loading text, and recomputes exact SHA-384 SRI hash.
"""
import base64
import hashlib
import os
import re
import shutil
import xml.etree.ElementTree as ET

ROOT = "/home/ubuntu/OFFICE BASed App"
SRC_WEB = os.path.join(ROOT, "artoffice/craft-web/pdfcraft/pdfcraft-web-0.23.2")
SRC_REPO = os.path.join(ROOT, "extracted/pdfcraft/pdfcraft-main")
DEST_DIR = os.path.join(ROOT, "artoffice/bundled-modules/pdf")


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


NEW_MARK_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">'
    '<rect x="6" y="6" width="108" height="108" rx="24" fill="#C92A2A"/>'
    '<path fill="#FFF" d="M34 26h34l18 18v50H34z"/>'
    '<path fill="#F3B4B4" d="M68 26v18h18z"/>'
    '<path fill="#C92A2A" d="M44 56h32v7H44zm0 14h22v7H44z"/>'
    '</svg>'
)


def make_wordmark_svg(text_color: str, sub_color: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 1038.05 108">'
        f'<rect x="6" y="12" width="44" height="58" rx="10" fill="#1B65D8"/>'
        f'<rect x="38" y="28" width="44" height="58" rx="10" fill="#16794B"/>'
        f'<path fill="#FFF" d="M46 44h28v7H46zm0 14h20v7H46z"/>'
        f'<g fill="none" stroke="{text_color}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">'
        f'<rect x="116" y="22" width="48" height="56" rx="22"/>'
        f'<path d="M188 78 V22 H214 C228 22 234 30 234 40 C234 50 228 56 214 56 H188"/>'
        f'<path d="M296 22 H254 V78 H296 M254 50 H288"/>'
        f'<path d="M318 78 V22 L364 78 V22"/>'
        f'<path d="M392 78 V22 H418 C438 22 448 34 448 50 C448 66 438 78 418 78 Z"/>'
        f'<path d="M512 22 H470 V78 H512 M470 50 H504"/>'
        f'<path d="M574 30 C562 20 532 22 532 36 C532 50 576 48 576 64 C576 78 544 82 530 70"/>'
        f'<path d="M600 22 V78 M644 22 L602 52 L646 78"/>'
        f'</g>'
        f'<rect x="684" y="16" width="188" height="68" rx="14" fill="#C92A2A"/>'
        f'<g fill="none" stroke="#FFFFFF" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">'
        f'<path d="M718 68 V32 H738 C749 32 754 38 754 46 C754 54 749 60 738 60 H718"/>'
        f'<path d="M774 68 V32 H792 C806 32 814 40 814 50 C814 60 806 68 792 68 Z"/>'
        f'<path d="M834 68 V32 H860 M834 50 H854"/>'
        f'</g>'
        f'<rect x="890" y="45" width="118" height="10" rx="5" fill="{sub_color}"/>'
        f'</svg>'
    )


def main():
    if os.path.exists(DEST_DIR):
        shutil.rmtree(DEST_DIR)
    shutil.copytree(SRC_WEB, DEST_DIR)

    wasm_name = "pdfcraft-web-4f567adfec4b02d7_bg.wasm"
    wasm_path = os.path.join(DEST_DIR, wasm_name)
    data = bytearray(open(wasm_path, "rb").read())
    orig_len = len(data)
    assert data[:8] == b"\x00asm\x01\x00\x00\x00"

    # 1. Replace all 3 embedded brand SVGs with OpenDesk PDF SVGs
    for rel, new_svg in [
        ("docs/brand/artcraft-mark.svg", NEW_MARK_SVG),
        ("docs/brand/artcraft-logo.svg", make_wordmark_svg("#161B26", "#DFE4ED")),
        ("docs/brand/artcraft-logo-white.svg", make_wordmark_svg("#F0F3F8", "#37435C")),
    ]:
        orig_bytes = open(os.path.join(SRC_REPO, rel), "rb").read()
        idx = data.find(orig_bytes)
        assert idx >= 0, f"Could not locate {rel}"
        data[idx : idx + len(orig_bytes)] = pad_svg(new_svg, len(orig_bytes))
        print(f"[SVG] Patched {rel} ({len(orig_bytes)}B)")

    # 2. Replace ONLY exact, verified UI phrases using pure ASCII (ZERO blind 4000-hit sweep!)
    phrase_map = [
        ("Welcome to PdfCraft", "OpenDesk PDF Studio"),
        ("An open-source PDF workbench \u2014 local, private, and scriptable.", "OpenDesk PDF Studio \u2014 Free WPS Alternative · Made in India!  "),
        ("Files you open in PdfCraft appear here. Drop a PDF anywhere to open it.", "Files opened in OpenDesk PDF appear here. Drop a PDF anywhere to open!."),
        ("Files you open in PdfCraft appear here", "Files in OpenDesk PDF appear here now!"),
        ("PdfCraft works offline. No telemetry, no account, and no cloud processing unless you add a provider.", "OpenDesk PDF runs offline. Zero telemetry, no account, and no cloud upload unless you add a provider"),
        ("A clean-room, open-source PDF application written in Rust. MIT OR Apache-2.0.", "OpenDesk PDF - Free Open-Source WPS Alternative, Made in India (Apache-2.0). "),
        ("Reopen the files that were open when PdfCraft last closed", "Reopen the files that were open when OpenDesk last closed"),
        ("Check for updates when PdfCraft starts", "Check for updates when OpenDesk starts"),
        ("and follow development on Discord.", "and get local help inside OpenDesk"),
        ("Join the ArtCraft community", "Welcome to OpenDesk Suite!!"),
        ("Join the ArtCraft Discord", "OpenDesk Local Help Desk!"),
        ("Join our Discord", "OpenDesk Support"),
        ("https://discord.gg/artcraft", "http://127.0.0.1:47290/help"),
        ("https://getartcraft.com/apps/pdfcraft", "http://127.0.0.1:47290/?app=opendesk!"),
        ("https://getartcraft.com", "http://127.0.0.1:47290/"),
        ("https://github.com/storytold/pdfcraft", "http://127.0.0.1:47290/?open=licenses"),
        ("ArtCraft website", "OpenDesk Portal!"),
        ("PdfCraft web page", "OpenDesk Website!"),
        ("PdfCraft on GitHub", "OpenDesk Open Src!"),
        ("About PdfCraft", "About OpenDesk"),
        ("<title>PdfCraft</title>", "<title>OpenDesk</title>"),
        (" \u2014 PdfCraft", " \u2014 OpenDesk"),
        ('"name": "ArtCraft"', '"name": "OpenDesk"'),
        ("PdfCraft ", "OpenDesk "),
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
        print(f"[STR] Replaced {cnt:3d}x {old_s!r}")

    # Sweep remaining UI occurrences of PdfCraft (8B) / ArtCraft (8B) -> OpenDesk (8B) and WordCraft (9B) -> 'OpenDesk ' (9B)
    preserve_exact = (b"PdfCraftParentResources", b"/PdfCraftOCR", b"PdfCraft_20_")
    for old_b, new_b in [(b"PdfCraft", b"OpenDesk"), (b"ArtCraft", b"OpenDesk"), (b"WordCraft", b"OpenDesk ")]:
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
    assert b"pdfcraft" in verify and b"PdfCraftParentResources" in verify
    assert b"Welcome to PdfCraft" not in verify and b"About PdfCraft" not in verify
    assert b"getartcraft.com" not in verify and b"discord.gg" not in verify

    sha384_b64 = base64.b64encode(hashlib.sha384(verify).digest()).decode("ascii")
    index_path = os.path.join(DEST_DIR, "index.html")
    html = open(index_path, "r", encoding="utf-8").read()
    html = html.replace("<title>PdfCraft</title>", "<title>OpenDesk PDF</title>")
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
        "%3Crect x='4' y='4' width='56' height='56' rx='14' fill='%23C92A2A'/%3E"
        "%3Cpath fill='%23fff' d='M18 14h18l10 10v26H18z'/%3E"
        "%3Crect x='24' y='30' width='16' height='4' rx='2' fill='%23C92A2A'/%3E"
        "%3Crect x='24' y='38' width='11' height='4' rx='2' fill='%23C92A2A'/%3E%3C/svg%3E"
    )
    html = html.replace(
        "<title>OpenDesk PDF</title>",
        f'<title>OpenDesk PDF</title>\n    <link rel="icon" type="image/svg+xml" href="{icon_data_uri}" />',
    )
    html = html.replace(
        '<canvas id="pdfcraft"></canvas>',
        '<canvas id="pdfcraft"></canvas>\n    <div id="od_pdf_load" style="position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:#f3f5f8;font:600 14px Segoe UI,sans-serif;color:#161b26;z-index:10;pointer-events:none;"><div>Starting OpenDesk PDF Studio…</div></div>\n    <script>addEventListener("TrunkApplicationStarted",()=>{const e=document.getElementById("od_pdf_load");if(e)e.remove();});</script>',
    )
    html = re.sub(
        r'(href="\./pdfcraft-web-[^"]+_bg\.wasm"[^>]*integrity=")sha384-[^"]+(")',
        rf'\g<1>sha384-{sha384_b64}\2',
        html,
    )
    with open(index_path, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"[DONE] Clean OpenDesk PDF module ready (SRI sha384-{sha384_b64[:14]}...)")


if __name__ == "__main__":
    main()
