#!/usr/bin/env python3
"""
Generate a flagship, studio-rendered 1024x1024 supersampled OpenDesk App Logo:
- True Windows 11 / macOS continuous superellipse (squircle) transparent icon
- Vibrant cobalt-sapphire glass tile with frosted back sheet, precision folded white
  document sheet, 4 luminous suite ribbon bars (Word Blue, Excel Emerald, Slides Orange,
  PDF Ruby), and a studio emerald checkmark badge with crisp white halo separation.
- Exports:
    * installer/windows/artoffice.ico  (7-size 32-bit RGBA PNG-in-ICO: 16..256)
    * native-win/ui/favicon.ico        (matching 7-size favicon)
    * native-win/ui/opendesk-logo.png  (256x256 crisp transparent PNG for app UI)
    * assets/opendesk-app-logo.png     (512x512 high-res showcase PNG)
    * installer/windows/wizard-welcome.bmp (164x314 branded NSIS welcome sidebar)
    * installer/windows/wizard-header.bmp  (150x57 branded NSIS top header banner)
    * microsoft-store/Assets/*.png & installer/windows/msix/Assets/*.png (app logos)
"""
import math
import os
import struct
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = str(Path(__file__).resolve().parents[1])
ICO_OUT = os.path.join(ROOT, "installer/windows/artoffice.ico")
UI_ICO_OUT = os.path.join(ROOT, "native-win/ui/favicon.ico")
UI_PNG_OUT = os.path.join(ROOT, "native-win/ui/opendesk-logo.png")
ASSET_PNG_OUT = os.path.join(ROOT, "assets/opendesk-app-logo.png")
WIZ_WELCOME_BMP = os.path.join(ROOT, "installer/windows/wizard-welcome.bmp")
WIZ_HEADER_BMP = os.path.join(ROOT, "installer/windows/wizard-header.bmp")


def superellipse_mask(size: int, margin: float, power: float = 4.8) -> Image.Image:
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
            edge = (1.0 - d) * (r / 1.4)
            if edge >= 1.0:
                px[x, y] = 255
            elif edge > 0.0:
                px[x, y] = int(edge * 255)
    return mask


def rounded_rect_gradient(size: int, box, radius: float, c_left, c_right) -> Image.Image:
    """Draw a smooth horizontal-gradient rounded capsule onto an RGBA canvas."""
    S = size
    x1, y1, x2, y2 = box
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([x1, y1, x2, y2], radius=radius, fill=255)
    lpx = layer.load()
    mpx = mask.load()
    w = max(1.0, x2 - x1)
    h = max(1.0, y2 - y1)
    ix0, iy0 = max(0, int(x1) - 1), max(0, int(y1) - 1)
    ix1, iy1 = min(S, int(x2) + 2), min(S, int(y2) + 2)
    for y in range(iy0, iy1):
        vy = max(0.0, min(1.0, (y - y1) / h))
        # Subtle top specular sheen on each bar
        sheen = max(0.0, 1.0 - vy * 2.4) * 20.0
        for x in range(ix0, ix1):
            a = mpx[x, y]
            if a:
                t = max(0.0, min(1.0, (x - x1) / w))
                r = min(255, int(c_left[0] * (1 - t) + c_right[0] * t + sheen))
                g = min(255, int(c_left[1] * (1 - t) + c_right[1] * t + sheen))
                b = min(255, int(c_left[2] * (1 - t) + c_right[2] * t + sheen))
                lpx[x, y] = (r, g, b, a)
    return layer


def render_flagship_logo(size: int = 1024) -> Image.Image:
    S = size
    def P(u, v):
        return (u * S, v * S)

    # 1. Vibrant studio cobalt-sapphire glass squircle backdrop
    bg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    px = bg.load()
    for y in range(S):
        v = y / (S - 1)
        for x in range(S):
            u = x / (S - 1)
            t = max(0.0, min(1.0, u * 0.42 + v * 0.72 - 0.06))
            # Luminous cobalt top-left -> rich sapphire -> deep royal indigo bottom-right
            r = 46 * (1 - t) + 12 * t
            g = 128 * (1 - t) + 46 * t
            b = 255 * (1 - t) + 162 * t

            # Soft crystalline top-left skylight glow
            d1 = math.hypot((u - 0.22) * 1.15, (v - 0.14) * 1.25)
            g1 = max(0.0, 1.0 - d1 * 1.32) ** 2.1
            r += g1 * 56
            g += g1 * 88
            b += g1 * 90

            # Gentle cool cyan rim bounce along right-bottom
            d2 = math.hypot((u - 0.86) * 1.25, (v - 0.82) * 1.25)
            g2 = max(0.0, 1.0 - d2 * 1.50) ** 2.2
            r += g2 * 16
            g += g2 * 56
            b += g2 * 96

            px[x, y] = (
                max(0, min(255, int(r))),
                max(0, min(255, int(g))),
                max(0, min(255, int(b))),
                255,
            )

    sq_mask = superellipse_mask(S, margin=S * 0.048, power=4.8)
    bg.putalpha(sq_mask)

    # Crisp glass inner rim highlight (top brighter, fading gently toward bottom)
    rim_outer = superellipse_mask(S, margin=S * 0.048, power=4.8)
    rim_inner = superellipse_mask(S, margin=S * 0.060, power=4.8)
    rim_layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    rpx, op, ip = rim_layer.load(), rim_outer.load(), rim_inner.load()
    for y in range(S):
        v = y / (S - 1)
        alpha_scale = 0.44 * (1.0 - v * 0.62)
        for x in range(S):
            diff = max(0, op[x, y] - ip[x, y])
            if diff:
                rpx[x, y] = (255, 255, 255, int(diff * alpha_scale))
    bg = Image.alpha_composite(bg, rim_layer)

    # 2. Frosted translucent glass back document card (subtle offset top-right)
    back_sh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(back_sh).rounded_rectangle([P(0.355, 0.175), P(0.795, 0.695)], radius=S * 0.072, fill=(5, 20, 70, 90))
    back_sh = back_sh.filter(ImageFilter.GaussianBlur(radius=S * 0.026))
    bg = Image.alpha_composite(bg, back_sh)

    back_mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(back_mask).rounded_rectangle([P(0.355, 0.155), P(0.795, 0.675)], radius=S * 0.072, fill=255)
    back_card = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    bcpx, bmpx = back_card.load(), back_mask.load()
    for y in range(int(0.15 * S), int(0.68 * S)):
        t = max(0.0, min(1.0, (y - 0.155 * S) / (0.52 * S)))
        a_base = int((158 * (1 - t) + 102 * t))
        c_r = int(196 * (1 - t) + 132 * t)
        c_g = int(228 * (1 - t) + 190 * t)
        c_b = 255
        for x in range(int(0.35 * S), int(0.80 * S)):
            m = bmpx[x, y]
            if m:
                bcpx[x, y] = (c_r, c_g, c_b, int(m * a_base / 255))
    # Specular frosted border on back card
    ImageDraw.Draw(back_card).rounded_rectangle(
        [P(0.355, 0.155), P(0.795, 0.675)],
        radius=S * 0.072,
        outline=(235, 246, 255, 165),
        width=max(2, S // 210),
    )
    bg = Image.alpha_composite(bg, back_card)

    # 3. Sculpted Pure-White Folded Main Document Sheet
    # Rich two-layer ambient + contact shadow
    main_sh_far = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(main_sh_far).rounded_rectangle([P(0.195, 0.245), P(0.715, 0.835)], radius=S * 0.074, fill=(4, 16, 56, 125))
    main_sh_far = main_sh_far.filter(ImageFilter.GaussianBlur(radius=S * 0.032))
    bg = Image.alpha_composite(bg, main_sh_far)

    # Cut coordinate for top-right origami fold: (0.555, 0.215) -> (0.715, 0.375)
    fold_x0, fold_y0 = 0.555, 0.215
    fold_x1, fold_y1 = 0.715, 0.375

    sheet = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(sheet).rounded_rectangle([P(0.195, 0.215), P(0.715, 0.815)], radius=S * 0.072, fill=(255, 255, 255, 255))
    spx = sheet.load()
    for y in range(int(0.21 * S), int(0.82 * S) + 1):
        t = max(0.0, min(1.0, (y - 0.215 * S) / (0.60 * S)))
        c_r = int(255 - t * 12)
        c_g = int(255 - t * 8)
        c_b = int(255 - t * 2)
        for x in range(int(0.19 * S), int(0.72 * S) + 1):
            a = spx[x, y][3]
            if a > 0:
                u, v = x / S, y / S
                # Smooth anti-aliased diagonal clip along (u - fold_x0) - (v - fold_y0) = 0
                dist_px = ((u - fold_x0) - (v - fold_y0)) * S * 0.7071
                if dist_px > 1.0:
                    spx[x, y] = (0, 0, 0, 0)
                elif dist_px > -1.0:
                    keep = (1.0 - dist_px) * 0.5
                    spx[x, y] = (c_r, c_g, c_b, int(a * keep))
                else:
                    spx[x, y] = (c_r, c_g, c_b, a)
    bg = Image.alpha_composite(bg, sheet)

    # Origami folded corner shadow (clipped inside main sheet)
    flap_sh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(flap_sh).polygon([P(fold_x0, fold_y0), P(fold_x1, fold_y1), P(fold_x0, fold_y1 + 0.022)], fill=(12, 42, 108, 72))
    flap_sh = flap_sh.filter(ImageFilter.GaussianBlur(radius=S * 0.015))
    # Clip shadow strictly to sheet silhouette
    sh_alpha = Image.composite(flap_sh.getchannel("A"), Image.new("L", (S, S), 0), sheet.getchannel("A"))
    flap_sh.putalpha(sh_alpha)
    bg = Image.alpha_composite(bg, flap_sh)

    # Precision smooth-corner origami folded flap with cool pearl-blue gradient
    flap_mask = Image.new("L", (S, S), 0)
    fmd = ImageDraw.Draw(flap_mask)
    fmd.rounded_rectangle([P(fold_x0, fold_y0), P(fold_x1, fold_y1)], radius=S * 0.036, fill=255)
    fmpx = flap_mask.load()
    flap = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    flpx = flap.load()
    for y in range(int(fold_y0 * S) - 2, int(fold_y1 * S) + 2):
        for x in range(int(fold_x0 * S) - 2, int(fold_x1 * S) + 2):
            m = fmpx[x, y]
            if m:
                u, v = x / S, y / S
                dist_px = ((u - fold_x0) - (v - fold_y0)) * S * 0.7071
                if dist_px > 1.0:
                    continue
                aa = 1.0 if dist_px <= -1.0 else (1.0 - dist_px) * 0.5
                t = max(0.0, min(1.0, ((u - fold_x0) + (fold_y1 - v)) / 0.22))
                c_r = int(218 * (1 - t) + 178 * t)
                c_g = int(234 * (1 - t) + 212 * t)
                c_b = 255
                flpx[x, y] = (c_r, c_g, c_b, int(m * aa))
    bg = Image.alpha_composite(bg, flap)

    # 4. Signature OpenDesk 4-App Suite Ribbon Bars (crisp gradients + balanced rhythm)
    bars = [
        # (x1, y1, x2, y2, left_rgb, right_rgb)
        (0.270, 0.375, 0.500, 0.433, (29, 99, 237), (64, 142, 255)),   # Word Cobalt Blue
        (0.270, 0.474, 0.625, 0.532, (12, 138, 84), (24, 182, 118)),   # Excel Emerald Green
        (0.270, 0.573, 0.570, 0.631, (224, 83, 31), (249, 126, 42)),   # Presentation Coral-Orange
        (0.270, 0.672, 0.455, 0.730, (207, 38, 38), (242, 74, 74)),    # PDF Ruby Crimson
    ]
    for x1, y1, x2, y2, c_l, c_r in bars:
        bar_img = rounded_rect_gradient(S, (x1 * S, y1 * S, x2 * S, y2 * S), S * 0.029, c_l, c_r)
        bg = Image.alpha_composite(bg, bar_img)

    # 5. Upgraded Floating Emerald Checkmark Jewel (bottom-right with crisp white halo separation)
    jcx, jcy = 0.705 * S, 0.705 * S
    jr_outer = 0.166 * S  # Pure-white crisp separation ring
    jr_inner = 0.144 * S  # Luminous emerald disc

    # Soft shadow behind jewel
    jsh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(jsh).ellipse(
        [jcx - jr_outer, jcy - jr_outer + S * 0.024, jcx + jr_outer, jcy + jr_outer + S * 0.024],
        fill=(4, 16, 52, 145),
    )
    jsh = jsh.filter(ImageFilter.GaussianBlur(radius=S * 0.028))
    bg = Image.alpha_composite(bg, jsh)

    jewel = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    jpx = jewel.load()
    x0, y0 = max(0, int(jcx - jr_outer - 3)), max(0, int(jcy - jr_outer - 3))
    x1, y1 = min(S, int(jcx + jr_outer + 3)), min(S, int(jcy + jr_outer + 3))
    for y in range(y0, y1):
        for x in range(x0, x1):
            dist = math.hypot(x - jcx, y - jcy)
            if dist <= jr_outer + 1.4:
                cov_out = max(0.0, min(1.0, (jr_outer + 0.7 - dist) / 1.4))
                if dist <= jr_inner + 1.0:
                    cov_in = max(0.0, min(1.0, (jr_inner + 0.5 - dist) / 1.0))
                    ny = (y - (jcy - jr_inner)) / (2.0 * jr_inner)
                    nx = (x - (jcx - jr_inner)) / (2.0 * jr_inner)
                    t = max(0.0, min(1.0, nx * 0.25 + ny * 0.85))
                    # Smooth emerald-mint -> rich emerald gradient
                    er = int(42 * (1 - t) + 7 * t)
                    eg = int(214 * (1 - t) + 132 * t)
                    eb = int(134 * (1 - t) + 76 * t)
                    # Gentle natural top-arc sheen (studio diffused, not a harsh dot)
                    sheen = max(0.0, 1.0 - ny * 2.0) ** 2.2 * 38.0
                    er = min(255, int(er + sheen))
                    eg = min(255, int(eg + sheen))
                    eb = min(255, int(eb + sheen))
                    # Blend inner emerald cleanly into crisp white halo ring
                    r = int(er * cov_in + 255 * (1.0 - cov_in))
                    g = int(eg * cov_in + 255 * (1.0 - cov_in))
                    b = int(eb * cov_in + 255 * (1.0 - cov_in))
                    jpx[x, y] = (r, g, b, int(cov_out * 255))
                else:
                    jpx[x, y] = (255, 255, 255, int(cov_out * 255))

    # Crisp, optically balanced rounded-cap vector checkmark inside jewel
    jd = ImageDraw.Draw(jewel)
    chk_pts = [
        (jcx - jr_inner * 0.42, jcy + jr_inner * 0.03),
        (jcx - jr_inner * 0.11, jcy + jr_inner * 0.34),
        (jcx + jr_inner * 0.44, jcy - jr_inner * 0.26),
    ]
    stroke_w = max(4, int(S * 0.036))
    jd.line(chk_pts, fill=(255, 255, 255, 255), width=stroke_w, joint="curve")
    cap_r = stroke_w * 0.48
    for px_c, py_c in (chk_pts[0], chk_pts[1], chk_pts[2]):
        jd.ellipse([px_c - cap_r, py_c - cap_r, px_c + cap_r, py_c + cap_r], fill=(255, 255, 255, 255))

    bg = Image.alpha_composite(bg, jewel)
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
    w, h = 164, 314
    side = Image.new("RGB", (w, h))
    px = side.load()
    for y in range(h):
        t = y / (h - 1)
        for x in range(w):
            u = x / (w - 1)
            r = int(20 * (1 - t) + 10 * t + u * 8)
            g = int(86 * (1 - t) + 32 * t + (1 - t) * 14)
            b = int(212 * (1 - t) + 102 * t)
            px[x, y] = (min(255, r), min(255, g), min(255, b))
    logo_sm = master.resize((104, 104), Image.Resampling.LANCZOS)
    side.paste(logo_sm, ((w - 104) // 2, 34), logo_sm)
    d = ImageDraw.Draw(side)
    f_title = load_font(19, bold=True)
    f_sub = load_font(11, bold=False)
    f_tag = load_font(10, bold=True)
    d.text((w // 2, 158), "OpenDesk", fill=(255, 255, 255), font=f_title, anchor="mm")
    d.text((w // 2, 178), "Enterprise Office Suite", fill=(196, 222, 255), font=f_sub, anchor="mm")
    d.rounded_rectangle([24, 202, 140, 206], radius=2, fill=(45, 118, 232))
    d.text((w // 2, 224), "Word · Excel", fill=(230, 240, 255), font=f_sub, anchor="mm")
    d.text((w // 2, 240), "Presentation · PDF", fill=(230, 240, 255), font=f_sub, anchor="mm")
    d.rectangle([38, 272, 126, 275], fill=(255, 153, 51))
    d.rectangle([38, 275, 126, 278], fill=(255, 255, 255))
    d.rectangle([38, 278, 126, 281], fill=(19, 136, 8))
    d.text((w // 2, 294), "Proudly Made in India", fill=(220, 235, 255), font=f_tag, anchor="mm")
    side.save(WIZ_WELCOME_BMP, format="BMP")
    print(f"[BMP] Wrote {WIZ_WELCOME_BMP} ({w}x{h})")

    hw, hh = 150, 57
    hdr = Image.new("RGB", (hw, hh), (255, 255, 255))
    logo_hdr = master.resize((44, 44), Image.Resampling.LANCZOS)
    hdr.paste(logo_hdr, (hw - 50, (hh - 44) // 2), logo_hdr)
    hd = ImageDraw.Draw(hdr)
    hd.text((10, 22), "OpenDesk", fill=(22, 27, 38), font=load_font(15, bold=True), anchor="lm")
    hd.text((10, 39), "Made in India", fill=(71, 84, 103), font=load_font(10, bold=False), anchor="lm")
    hdr.save(WIZ_HEADER_BMP, format="BMP")
    print(f"[BMP] Wrote {WIZ_HEADER_BMP} ({hw}x{hh})")


def update_store_assets(master: Image.Image):
    """Sync all Microsoft Store / MSIX app logo PNGs (preserving distinct file-type icons)."""
    updated = 0
    for rel_dir in ("microsoft-store/Assets", "installer/windows/msix/Assets"):
        assets_dir = Path(ROOT) / rel_dir
        if not assets_dir.is_dir():
            continue
        for png in sorted(assets_dir.glob("*.png")):
            if png.name.lower().startswith("filetype"):
                continue
            with Image.open(png) as cur:
                w, h = cur.size
            canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
            if "SplashScreen" in png.name or "Wide310x150" in png.name:
                sz = int(min(w, h) * 0.68)
            elif "targetsize-" in png.name:
                sz = int(min(w, h) * 0.94)
            else:
                sz = int(min(w, h) * 0.84)
            sz = max(16, sz)
            resized = master.resize((sz, sz), Image.Resampling.LANCZOS)
            canvas.paste(resized, ((w - sz) // 2, (h - sz) // 2), resized)
            canvas.save(png, format="PNG", optimize=True)
            updated += 1
    print(f"[MSIX] Synced {updated} Store/MSIX app logo PNGs")


def main():
    master = render_flagship_logo(1024)
    os.makedirs(os.path.dirname(ASSET_PNG_OUT), exist_ok=True)
    master.resize((512, 512), Image.Resampling.LANCZOS).save(ASSET_PNG_OUT, format="PNG", optimize=True)
    master.resize((256, 256), Image.Resampling.LANCZOS).save(UI_PNG_OUT, format="PNG", optimize=True)
    print(f"[PNG] Wrote {ASSET_PNG_OUT} (512x512) & {UI_PNG_OUT} (256x256)")
    write_png_ico(master, [16, 24, 32, 48, 64, 128, 256], [ICO_OUT, UI_ICO_OUT])
    make_nsis_banners(master)
    update_store_assets(master)


if __name__ == "__main__":
    main()
