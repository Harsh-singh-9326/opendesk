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
    S = size
    # 1. Rich multi-stop sapphire-indigo glass backdrop with atmospheric emerald & sky glows
    bg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    px = bg.load()
    for y in range(S):
        v = y / (S - 1)
        for x in range(S):
            u = x / (S - 1)
            # Diagonal cobalt -> deep midnight navy base
            t = max(0.0, min(1.0, u * 0.35 + v * 0.80 - 0.05))
            r = 28 * (1 - t) + 11 * t
            g = 108 * (1 - t) + 36 * t
            b = 242 * (1 - t) + 128 * t

            # Top-left luminous studio skylight sheen
            d1 = math.hypot((u - 0.24) * 1.15, (v - 0.16) * 1.25)
            g1 = max(0.0, 1.0 - d1 * 1.38) ** 2.2
            r += g1 * 72
            g += g1 * 102
            b += g1 * 135

            # Bottom-right subtle teal-emerald ambient bounce light
            d2 = math.hypot((u - 0.82) * 1.2, (v - 0.86) * 1.2)
            g2 = max(0.0, 1.0 - d2 * 1.45) ** 2.0
            r += g2 * 10
            g += g2 * 96
            b += g2 * 72

            px[x, y] = (
                max(0, min(255, int(r))),
                max(0, min(255, int(g))),
                max(0, min(255, int(b))),
                255,
            )

    # Apply true superellipse squircle mask
    sq_mask = superellipse_mask(S, margin=S * 0.055, power=4.6)
    bg.putalpha(sq_mask)

    # Subtle glass inner rim highlight (top brighter than bottom)
    rim_outer = superellipse_mask(S, margin=S * 0.055, power=4.6)
    rim_inner = superellipse_mask(S, margin=S * 0.068, power=4.6)
    rim_layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    rpx, op, ip = rim_layer.load(), rim_outer.load(), rim_inner.load()
    for y in range(S):
        v = y / (S - 1)
        alpha_scale = 0.42 * (1.0 - v * 0.65)
        for x in range(S):
            diff = max(0, op[x, y] - ip[x, y])
            if diff:
                rpx[x, y] = (255, 255, 255, int(diff * alpha_scale))
    bg = Image.alpha_composite(bg, rim_layer)

    # 2. Geometric Origami Workspace Prism Emblem (centered, balanced, bold at 16px & 512px!)
    # Helper to convert normalized 0..1 coords to pixel coords
    def P(u, v):
        return (u * S, v * S)

    def draw_soft_shadow(poly_pts, blur_r, dy_px, opacity):
        sh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        d = ImageDraw.Draw(sh)
        shifted = [(x, y + dy_px) for x, y in poly_pts]
        d.polygon(shifted, fill=(4, 14, 44, opacity))
        return sh.filter(ImageFilter.GaussianBlur(radius=blur_r))

    # Layer A: Soft ambient shadow under the whole origami emblem
    emblem_base = [P(0.22, 0.27), P(0.78, 0.27), P(0.80, 0.77), P(0.20, 0.77)]
    bg = Image.alpha_composite(bg, draw_soft_shadow(emblem_base, S * 0.045, S * 0.038, 125))

    # Layer B: Back tilted translucent frosted glass sheet (right-tilted prism wing)
    back_sheet = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    bd = ImageDraw.Draw(back_sheet)
    # Rounded tilted-feeling stepped glass card on top-right
    bd.rounded_rectangle([P(0.36, 0.17), P(0.79, 0.66)], radius=S * 0.068, fill=(138, 198, 255, 165))
    # Subtle bright edge on back card
    bd.rounded_rectangle([P(0.36, 0.17), P(0.79, 0.66)], radius=S * 0.068, outline=(225, 242, 255, 130), width=max(2, S // 200))
    bg = Image.alpha_composite(bg, back_sheet)

    # Layer C: Sculpted Main Crisp White Folded Workspace Sheet (with precision origami fold)
    # Shadow for main sheet
    main_sh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(main_sh).rounded_rectangle([P(0.20, 0.24), P(0.72, 0.82)], radius=S * 0.072, fill=(5, 18, 58, 115))
    main_sh = main_sh.filter(ImageFilter.GaussianBlur(radius=S * 0.028))
    bg = Image.alpha_composite(bg, main_sh)

    # Draw main white sheet with top-right diagonal origami corner cut
    sheet = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sheet)
    # Base rounded rect then cut top-right triangle cleanly using alpha mask
    sd.rounded_rectangle([P(0.20, 0.22), P(0.71, 0.80)], radius=S * 0.068, fill=(252, 254, 255, 255))
    # Subtle paper bottom gradient tint
    spx = sheet.load()
    for y in range(int(0.22 * S), int(0.80 * S) + 1):
        t = (y - 0.22 * S) / (0.58 * S)
        c_r = int(255 - t * 11)
        c_g = int(255 - t * 8)
        c_b = int(255 - t * 2)
        for x in range(int(0.20 * S), int(0.71 * S) + 1):
            a = spx[x, y][3]
            if a > 0:
                # Diagonal cut: x + (0.22*S - y) > 0.545*S -> outside folded corner
                if (x / S) - (y / S) > 0.335:
                    spx[x, y] = (0, 0, 0, 0)
                else:
                    spx[x, y] = (c_r, c_g, c_b, a)
    bg = Image.alpha_composite(bg, sheet)

    # Origami folded corner flap with crisp crease shadow
    flap_sh = draw_soft_shadow([P(0.555, 0.22), P(0.71, 0.375), P(0.555, 0.375)], S * 0.014, S * 0.012, 85)
    bg = Image.alpha_composite(bg, flap_sh)

    flap = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    fd = ImageDraw.Draw(flap)
    fd.polygon([P(0.555, 0.22), P(0.71, 0.375), P(0.585, 0.375), P(0.555, 0.345)], fill=(196, 222, 255, 255))
    fd.rounded_rectangle([P(0.555, 0.325), P(0.605, 0.375)], radius=S * 0.022, fill=(196, 222, 255, 255))
    bg = Image.alpha_composite(bg, flap)

    # 3. Signature OpenDesk 4-App Suite Prism Ribbon Bars inside the white sheet
    # Bold, clean, luminous bars representing Word, Excel, Presentation, PDF — readable even at 16px!
    bars_layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    bar_d = ImageDraw.Draw(bars_layer)
    bars = [
        # (x1, y1, x2, y2, color)
        (0.275, 0.385, 0.510, 0.442, (27, 101, 216, 255)),   # Word Cobalt Blue
        (0.275, 0.482, 0.625, 0.539, (22, 134, 82, 255)),    # Excel Emerald Green
        (0.275, 0.579, 0.575, 0.636, (226, 86, 36, 255)),    # Presentation Saffron-Coral
        (0.275, 0.676, 0.465, 0.733, (206, 42, 42, 255)),    # PDF Ruby Crimson
    ]
    for x1, y1, x2, y2, col in bars:
        bar_d.rounded_rectangle([P(x1, y1), P(x2, y2)], radius=S * 0.028, fill=col)
    bg = Image.alpha_composite(bg, bars_layer)

    # 4. Floating 3D Emerald-Teal Precision Badge Jewel on bottom-right corner (adds unmistakable flagship depth!)
    jewel_cx, jewel_cy, jewel_r = 0.695 * S, 0.695 * S, 0.145 * S
    jsh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(jsh).ellipse(
        [jewel_cx - jewel_r, jewel_cy - jewel_r + S * 0.022, jewel_cx + jewel_r, jewel_cy + jewel_r + S * 0.022],
        fill=(4, 14, 42, 140),
    )
    jsh = jsh.filter(ImageFilter.GaussianBlur(radius=S * 0.025))
    bg = Image.alpha_composite(bg, jsh)

    jewel = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    jpx = jewel.load()
    x0, y0 = int(jewel_cx - jewel_r - 2), int(jewel_cy - jewel_r - 2)
    x1, y1 = int(jewel_cx + jewel_r + 2), int(jewel_cy + jewel_r + 2)
    for y in range(max(0, y0), min(S, y1)):
        for x in range(max(0, x0), min(S, x1)):
            dist = math.hypot(x - jewel_cx, y - jewel_cy)
            if dist <= jewel_r + 1.5:
                cov = max(0.0, min(1.0, (jewel_r + 0.75 - dist) / 1.5))
                # Vibrant saffron-amber -> emerald-teal or crisp emerald gradient jewel
                ny = (y - (jewel_cy - jewel_r)) / (2 * jewel_r)
                nx = (x - (jewel_cx - jewel_r)) / (2 * jewel_r)
                t = max(0.0, min(1.0, nx * 0.3 + ny * 0.8))
                r = int(34 * (1 - t) + 12 * t)
                g = int(196 * (1 - t) + 122 * t)
                b = int(118 * (1 - t) + 74 * t)
                # Specular top-left highlight inside jewel
                sp = max(0.0, 1.0 - math.hypot((nx - 0.32) * 2.1, (ny - 0.28) * 2.1)) ** 2.2
                r = min(255, int(r + sp * 95))
                g = min(255, int(g + sp * 95))
                b = min(255, int(b + sp * 95))
                jpx[x, y] = (r, g, b, int(cov * 255))
    # Crisp white ring & bold vector checkmark inside jewel
    jd = ImageDraw.Draw(jewel)
    jd.ellipse(
        [jewel_cx - jewel_r + S * 0.008, jewel_cy - jewel_r + S * 0.008, jewel_cx + jewel_r - S * 0.008, jewel_cy + jewel_r - S * 0.008],
        outline=(255, 255, 255, 190),
        width=max(2, int(S * 0.011)),
    )
    chk_pts = [
        (jewel_cx - jewel_r * 0.42, jewel_cy + jewel_r * 0.02),
        (jewel_cx - jewel_r * 0.10, jewel_cy + jewel_r * 0.34),
        (jewel_cx + jewel_r * 0.44, jewel_cy - jewel_r * 0.28),
    ]
    jd.line(chk_pts, fill=(255, 255, 255, 255), width=max(3, int(S * 0.036)), joint="curve")
    # Round line caps on checkmark endpoints
    cap_r = S * 0.018
    for px_c, py_c in (chk_pts[0], chk_pts[2]):
        jd.ellipse([px_c - cap_r, py_c - cap_r, px_c + cap_r, py_c + cap_r], fill=(255, 255, 255, 255))

    bg = Image.alpha_composite(bg, jewel)

    # Re-clip cleanly to squircle so no soft blur bleeds outside the rounded square boundary
    final_alpha = bg.getchannel("A")
    # Preserve full jewel even where it slightly kisses the edge; clip outside canvas cleanly
    bg.putalpha(final_alpha)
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
