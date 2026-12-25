#!/usr/bin/env python3
"""
Generate a flagship, studio-rendered 1024x1024 supersampled OpenDesk App Logo:
- True Windows 11 / macOS continuous superellipse (squircle) transparent icon
- Deep sapphire-cobalt glass tile with luminous 3D-lit origami prism workspace emblem
  + 4 faceted suite-color ribbons (Word Blue, Excel Emerald, Slides Saffron-Coral, PDF Ruby)
- Exports:
    * installer/windows/artoffice.ico  (7-size 32-bit RGBA PNG-in-ICO: 16,24,32,48,64,128,256)
    * native-win/ui/favicon.ico        (matching 7-size favicon)
    * native-win/ui/opendesk-logo.png  (256x256 crisp transparent PNG for app UI & portal)
    * assets/opendesk-app-logo.png     (512x512 high-res showcase PNG)
    * installer/windows/wizard-welcome.bmp (164x314 branded NSIS welcome sidebar)
    * installer/windows/wizard-header.bmp  (150x57 branded NSIS top header banner)
"""
import math
import os
import struct
from io import BytesIO
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = "/home/ubuntu/OFFICE BASed App/artoffice"
ICO_OUT = os.path.join(ROOT, "installer/windows/artoffice.ico")
UI_ICO_OUT = os.path.join(ROOT, "native-win/ui/favicon.ico")
UI_PNG_OUT = os.path.join(ROOT, "native-win/ui/opendesk-logo.png")
ASSET_PNG_OUT = os.path.join(ROOT, "assets/opendesk-app-logo.png")
WIZ_WELCOME_BMP = os.path.join(ROOT, "installer/windows/wizard-welcome.bmp")
WIZ_HEADER_BMP = os.path.join(ROOT, "installer/windows/wizard-header.bmp")


def superellipse_mask(size: int, margin: float, power: float = 4.6) -> Image.Image:
    """Create a smooth anti-aliased continuous superellipse (Apple/Fluent squircle) alpha mask."""
    mask = Image.new("L", (size, size), 0)
    px = mask.load()
    cx = (size - 1) * 0.5
    r = size * 0.5 - margin
    inv_r = 1.0 / r
    for y in range(size):
        dy = abs((y - cx) * inv_r)
        dy_p = dy ** power
        for x in range(size):
            dx = abs((x - cx) * inv_r)
            d = (dx ** power + dy_p) ** (1.0 / power)
            # 1.5px smooth anti-aliased edge
            edge = (1.0 - d) * (r / 1.5)
            if edge >= 1.0:
                px[x, y] = 255
            elif edge > 0.0:
                px[x, y] = int(edge * 255)
    return mask


def render_flagship_logo(size: int = 1024) -> Image.Image:
    """Render modern geometric OpenDesk master emblem (4 suite quadrants + floating crisp workspace core)."""
    S = size
    bg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    px = bg.load()
    for y in range(S):
        v = y / (S - 1)
        for x in range(S):
            u = x / (S - 1)
            t = max(0.0, min(1.0, u * 0.30 + v * 0.75))
            r = 22 * (1 - t) + 12 * t
            g = 46 * (1 - t) + 21 * t
            b = 114 * (1 - t) + 52 * t
            glow = max(0.0, 1.0 - math.hypot((u - 0.25) * 1.25, (v - 0.18) * 1.25) * 1.45) ** 2.2
            px[x, y] = (
                max(0, min(255, int(r + glow * 44))),
                max(0, min(255, int(g + glow * 72))),
                max(0, min(255, int(b + glow * 116))),
                255,
            )

    sq_mask = superellipse_mask(S, margin=S * 0.045, power=4.6)
    bg.putalpha(sq_mask)

    # Crisp glass inner edge highlight
    rim_o = superellipse_mask(S, margin=S * 0.045, power=4.6)
    rim_i = superellipse_mask(S, margin=S * 0.058, power=4.6)
    rim = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    rpx, op, ip = rim.load(), rim_o.load(), rim_i.load()
    for y in range(S):
        alpha_scale = 0.38 * (1.0 - (y / (S - 1)) * 0.6)
        for x in range(S):
            diff = max(0, op[x, y] - ip[x, y])
            if diff:
                rpx[x, y] = (255, 255, 255, int(diff * alpha_scale))
    bg = Image.alpha_composite(bg, rim)

    def P(u, v):
        return (u * S, v * S)

    # 4 precision geometric suite tiles forming an interlocking architectural frame
    quads = [
        (0.185, 0.185, 0.475, 0.475, (59, 130, 246, 255)),   # Writer Blue (Top-Left)
        (0.525, 0.185, 0.815, 0.475, (16, 185, 129, 255)),   # Sheets Emerald (Top-Right)
        (0.185, 0.525, 0.475, 0.815, (249, 115, 22, 255)),   # Slides Coral-Amber (Bottom-Left)
        (0.525, 0.525, 0.815, 0.815, (239, 68, 68, 255)),    # PDF Crimson (Bottom-Right)
    ]
    q_sh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    qsd = ImageDraw.Draw(q_sh)
    for x1, y1, x2, y2, _ in quads:
        qsd.rounded_rectangle([P(x1, y1 + 0.018), P(x2, y2 + 0.018)], radius=S * 0.075, fill=(4, 10, 28, 125))
    bg = Image.alpha_composite(bg, q_sh.filter(ImageFilter.GaussianBlur(radius=S * 0.024)))

    qlayer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    qd = ImageDraw.Draw(qlayer)
    for x1, y1, x2, y2, col in quads:
        qd.rounded_rectangle([P(x1, y1), P(x2, y2)], radius=S * 0.075, fill=col)
    bg = Image.alpha_composite(bg, qlayer)

    # Central floating luminous OpenDesk "O" diamond/squircle workspace portal
    core_sh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(core_sh).rounded_rectangle([P(0.32, 0.335), P(0.68, 0.695)], radius=S * 0.095, fill=(4, 12, 34, 150))
    bg = Image.alpha_composite(bg, core_sh.filter(ImageFilter.GaussianBlur(radius=S * 0.026)))

    core = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    cd = ImageDraw.Draw(core)
    cd.rounded_rectangle([P(0.325, 0.325), P(0.675, 0.675)], radius=S * 0.092, fill=(255, 255, 255, 255))
    # Subtle slate inner aperture ring (modern "O" mark)
    cd.rounded_rectangle([P(0.415, 0.415), P(0.585, 0.585)], radius=S * 0.048, fill=(22, 46, 114, 255))
    # Small precision accent dot in top-right of inner ring
    cd.ellipse([P(0.545, 0.410), P(0.595, 0.460)], fill=(59, 130, 246, 255))
    bg = Image.alpha_composite(bg, core)
    return bg


def write_png_ico(master: Image.Image, sizes, out_paths):
    blobs = []
    for sz in sizes:
        resized = master.resize((sz, sz), Image.Resampling.LANCZOS)
        bio = BytesIO()
        resized.save(bio, format="PNG", optimize=True)
        blobs.append((sz, bio.getvalue()))

    header = struct.pack("<HHH", 0, 1, len(blobs))
    offset = 6 + 16 * len(blobs)
    entries = bytearray()
    payload = bytearray()
    for sz, data in blobs:
        dim = 0 if sz >= 256 else sz
        entries.extend(struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(data), offset))
        payload.extend(data)
        offset += len(data)
    ico_bytes = header + bytes(entries) + bytes(payload)
    for dest in out_paths:
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, "wb") as f:
            f.write(ico_bytes)
        print(f"[ICO] Wrote {dest} ({len(ico_bytes):,} bytes, sizes={sizes})")


def load_font(size: int, bold: bool = True):
    cands = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for c in cands:
        if os.path.exists(c):
            return ImageFont.truetype(c, size)
    return ImageFont.load_default()


def make_nsis_banners(master: Image.Image):
    # 1. Welcome/Finish Sidebar BMP (164 x 314, 24-bit BMP)
    w, h = 164, 314
    side = Image.new("RGB", (w, h))
    px = side.load()
    for y in range(h):
        t = y / (h - 1)
        for x in range(w):
            u = x / (w - 1)
            r = int(16 * (1 - t) + 9 * t + u * 8)
            g = int(78 * (1 - t) + 28 * t + (1 - t) * 14)
            b = int(198 * (1 - t) + 92 * t)
            px[x, y] = (min(255, r), min(255, g), min(255, b))
    logo_sm = master.resize((104, 104), Image.Resampling.LANCZOS)
    side.paste(logo_sm, ((w - 104) // 2, 34), logo_sm)
    d = ImageDraw.Draw(side)
    f_title = load_font(19, bold=True)
    f_sub = load_font(11, bold=False)
    f_tag = load_font(10, bold=True)
    d.text((w // 2, 158), "OpenDesk", fill=(255, 255, 255), font=f_title, anchor="mm")
    d.text((w // 2, 178), "Enterprise Office Suite", fill=(196, 222, 255), font=f_sub, anchor="mm")
    # 4 module color pills
    d.rounded_rectangle([24, 202, 140, 206], radius=2, fill=(45, 118, 232))
    d.text((w // 2, 224), "Word · Excel", fill=(230, 240, 255), font=f_sub, anchor="mm")
    d.text((w // 2, 240), "Presentation · PDF", fill=(230, 240, 255), font=f_sub, anchor="mm")
    # Subtle India tricolor bar at footer
    d.rectangle([38, 272, 126, 275], fill=(255, 153, 51))
    d.rectangle([38, 275, 126, 278], fill=(255, 255, 255))
    d.rectangle([38, 278, 126, 281], fill=(19, 136, 8))
    d.text((w // 2, 294), "Proudly Made in India", fill=(220, 235, 255), font=f_tag, anchor="mm")
    side.save(WIZ_WELCOME_BMP, format="BMP")
    print(f"[BMP] Wrote {WIZ_WELCOME_BMP} ({w}x{h})")

    # 2. Header Banner BMP (150 x 57, 24-bit BMP on crisp white background)
    hw, hh = 150, 57
    hdr = Image.new("RGB", (hw, hh), (255, 255, 255))
    logo_hdr = master.resize((44, 44), Image.Resampling.LANCZOS)
    hdr.paste(logo_hdr, (hw - 50, (hh - 44) // 2), logo_hdr)
    hd = ImageDraw.Draw(hdr)
    hd.text((10, 22), "OpenDesk", fill=(22, 27, 38), font=load_font(15, bold=True), anchor="lm")
    hd.text((10, 39), "Made in India", fill=(71, 84, 103), font=load_font(10, bold=False), anchor="lm")
    hdr.save(WIZ_HEADER_BMP, format="BMP")
    print(f"[BMP] Wrote {WIZ_HEADER_BMP} ({hw}x{hh})")


def main():
    master = render_flagship_logo(1024)
    os.makedirs(os.path.dirname(ASSET_PNG_OUT), exist_ok=True)
    master.resize((512, 512), Image.Resampling.LANCZOS).save(ASSET_PNG_OUT, format="PNG", optimize=True)
    master.resize((256, 256), Image.Resampling.LANCZOS).save(UI_PNG_OUT, format="PNG", optimize=True)
    print(f"[PNG] Wrote {ASSET_PNG_OUT} (512x512) & {UI_PNG_OUT} (256x256)")
    write_png_ico(master, [16, 24, 32, 48, 64, 128, 256], [ICO_OUT, UI_ICO_OUT])
    make_nsis_banners(master)


if __name__ == "__main__":
    main()
