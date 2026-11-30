#!/usr/bin/env python3
"""Generate the original 400x560 RGBA art-deco card back for QuattroCell."""

import math
from pathlib import Path
from PIL import Image, ImageDraw

WIDTH = 400
HEIGHT = 560
SCALE = 2
W = WIDTH * SCALE
H = HEIGHT * SCALE
RADIUS = 17 * SCALE

BG_DEEP = (11, 46, 31, 255)
BG_DARK = (7, 30, 20, 255)
BG_MID = (18, 69, 47, 255)
GOLD = (201, 162, 74, 255)
GOLD_BRIGHT = (226, 195, 116, 255)
GOLD_DIM = (140, 109, 40, 255)


def draw_club(draw: ImageDraw.ImageDraw, cx: float, cy: float, size: float, fill: tuple) -> None:
    """Draw a crisp geometric club motif centered at (cx, cy)."""
    r = size * 0.24
    # Top lobe
    draw.ellipse((cx - r, cy - size * 0.42 - r, cx + r, cy - size * 0.42 + r), fill=fill)
    # Left and right lobes
    dx = size * 0.27
    dy = size * 0.04
    draw.ellipse((cx - dx - r, cy + dy - r, cx - dx + r, cy + dy + r), fill=fill)
    draw.ellipse((cx + dx - r, cy + dy - r, cx + dx + r, cy + dy + r), fill=fill)
    # Center fill to join lobes cleanly
    draw.ellipse((cx - r * 0.65, cy - size * 0.14 - r * 0.65, cx + r * 0.65, cy - size * 0.14 + r * 0.65), fill=fill)
    # Splayed stem
    stem = [
        (cx - size * 0.07, cy + size * 0.06),
        (cx + size * 0.07, cy + size * 0.06),
        (cx + size * 0.20, cy + size * 0.46),
        (cx - size * 0.20, cy + size * 0.46),
    ]
    draw.polygon(stem, fill=fill)


def draw_art_deco_fans(draw: ImageDraw.ImageDraw, x0: int, y0: int, x1: int, y1: int) -> None:
    """Tile art-deco scalloped fan arcs and chevrons inside the inner panel."""
    step_x = 40 * SCALE
    step_y = 40 * SCALE
    rows = (y1 - y0) // (step_y // 2) + 3
    cols = (x1 - x0) // step_x + 3

    for row in range(-1, rows):
        cy = y0 + row * (step_y // 2)
        offset = (step_x // 2) if (row % 2 == 1) else 0
        for col in range(-1, cols):
            cx = x0 + col * step_x + offset
            for ring, color, width in (
                (26 * SCALE, BG_MID, 0),
                (24 * SCALE, GOLD_DIM, 2),
                (17 * SCALE, BG_DEEP, 0),
                (16 * SCALE, GOLD_DIM, 2),
                (9 * SCALE, BG_MID, 0),
                (8 * SCALE, GOLD, 2),
            ):
                box = (cx - ring, cy - ring, cx + ring, cy + ring)
                if width == 0:
                    draw.pieslice(box, 180, 360, fill=color)
                else:
                    draw.arc(box, 180, 360, fill=color, width=width)
            # Radial art-deco ribs
            for deg in (-150, -120, -90, -60, -30):
                rad = math.radians(deg)
                rx = cx + math.cos(rad) * (24 * SCALE)
                ry = cy + math.sin(rad) * (24 * SCALE)
                draw.line((cx, cy, rx, ry), fill=GOLD_DIM, width=1)


def generate_back() -> Image.Image:
    img = Image.new("RGBA", (W, H), BG_DARK)
    draw = ImageDraw.Draw(img)

    # Outer deep green border band
    pad1 = 10 * SCALE
    draw.rounded_rectangle((pad1, pad1, W - pad1 - 1, H - pad1 - 1), radius=12 * SCALE, fill=BG_DEEP, outline=GOLD_DIM, width=2 * SCALE)

    # Inner patterned field
    pad2 = 22 * SCALE
    ix0, iy0, ix1, iy1 = pad2, pad2, W - pad2 - 1, H - pad2 - 1
    pattern_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    pdraw = ImageDraw.Draw(pattern_layer)
    draw_art_deco_fans(pdraw, ix0, iy0, ix1, iy1)

    # Clip pattern to inner rounded rectangle
    inner_mask = Image.new("L", (W, H), 0)
    imdraw = ImageDraw.Draw(inner_mask)
    imdraw.rounded_rectangle((ix0, iy0, ix1, iy1), radius=8 * SCALE, fill=255)
    img.paste(pattern_layer, (0, 0), inner_mask)

    # Thin gold inner frame + corner chevrons
    draw.rounded_rectangle((ix0, iy0, ix1, iy1), radius=8 * SCALE, outline=GOLD, width=2 * SCALE)
    pad3 = 16 * SCALE
    draw.rounded_rectangle((pad3, pad3, W - pad3 - 1, H - pad3 - 1), radius=10 * SCALE, outline=GOLD_BRIGHT, width=1 * SCALE)

    # Corner art-deco diamonds
    for cx, cy in ((ix0 + 18 * SCALE, iy0 + 18 * SCALE),
                   (ix1 - 18 * SCALE, iy0 + 18 * SCALE),
                   (ix0 + 18 * SCALE, iy1 - 18 * SCALE),
                   (ix1 - 18 * SCALE, iy1 - 18 * SCALE)):
        d = 7 * SCALE
        draw.polygon([(cx, cy - d), (cx + d, cy), (cx, cy + d), (cx - d, cy)], fill=BG_DARK, outline=GOLD_BRIGHT)

    # Central art-deco medallion with club motif
    mcx, mcy = W // 2, H // 2
    mw, mh = 76 * SCALE, 106 * SCALE
    draw.polygon(
        [(mcx, mcy - mh), (mcx + mw, mcy), (mcx, mcy + mh), (mcx - mw, mcy)],
        fill=BG_DARK,
        outline=GOLD,
    )
    mw2, mh2 = 64 * SCALE, 90 * SCALE
    draw.polygon(
        [(mcx, mcy - mh2), (mcx + mw2, mcy), (mcx, mcy + mh2), (mcx - mw2, mcy)],
        fill=BG_DEEP,
        outline=GOLD_BRIGHT,
    )

    draw_club(draw, mcx, mcy, 56 * SCALE, GOLD_BRIGHT)

    # Small flanking clubs above and below medallion
    draw_club(draw, mcx, iy0 + 48 * SCALE, 22 * SCALE, GOLD)
    draw_club(draw, mcx, iy1 - 48 * SCALE, 22 * SCALE, GOLD)

    # Apply outer rounded-corner transparency mask (radius 17px at 1x)
    outer_mask = Image.new("L", (W, H), 0)
    omdraw = ImageDraw.Draw(outer_mask)
    omdraw.rounded_rectangle((0, 0, W - 1, H - 1), radius=RADIUS, fill=255)
    img.putalpha(outer_mask)

    return img.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)


def main() -> None:
    out_path = Path(__file__).resolve().parent.parent / "cards" / "back.png"
    generate_back().save(out_path, format="PNG")
    print(f"Wrote {out_path}")


if __name__ == "__main__":
    main()
