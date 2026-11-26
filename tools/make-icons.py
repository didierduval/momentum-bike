"""Generate the Momentum app icons (PNG + SVG) — "ring + go" concept from docs/UX_SPEC.md.

Near-black rounded square, an 80 % progress ring in the sunset gradient (#FF8A4C at the start of
the arc → #FF2E93 at its end) starting at 12 o'clock on a dark track, and a bold white forward
chevron in the centre. In the SVG the stops run #FF2E93 → #FF8A4C: the ring's rotate(-90) puts
them bottom-left → top-right, which matches the PNGs.
Usage:  python tools/make-icons.py      (writes assets/icons/*; needs Pillow)
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "icons"
BG = (10, 12, 16)            # #0A0C10
TRACK = (34, 38, 48)         # dark ring track
START = (255, 138, 76)       # #FF8A4C
END = (255, 46, 147)         # #FF2E93
SS = 4                       # supersampling factor


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def draw_icon(size, *, maskable=False):
    """Render one icon at `size` px (drawn at SS× and downsampled for anti-aliasing)."""
    S = size * SS
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    if maskable:
        d.rectangle([0, 0, S, S], fill=BG + (255,))   # full bleed; launcher applies the mask
        ring_frac = 0.62                             # ring diameter as a fraction of the canvas
    else:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=round(S * 0.22), fill=BG + (255,))
        ring_frac = 0.74

    cx = cy = S / 2
    outer = S * ring_frac / 2
    width = S * ring_frac * 0.14
    r_mid = outer - width / 2
    box = [cx - outer, cy - outer, cx + outer, cy + outer]

    # Track (full circle), then the gradient arc: 80 % = 288°, clockwise from 12 o'clock.
    d.ellipse(box, outline=TRACK + (255,), width=round(width))
    sweep = 288
    steps = 576
    for i in range(steps):
        t = i / (steps - 1)
        a0 = -90 + sweep * i / steps
        a1 = -90 + sweep * (i + 1) / steps + 0.6     # slight overlap: no hairline gaps
        d.arc(box, start=a0, end=a1, fill=lerp(START, END, t) + (255,), width=round(width))
    # Rounded caps at both ends of the arc.
    for ang, col in ((-90, START), (-90 + sweep, END)):
        rad = math.radians(ang)
        px, py = cx + r_mid * math.cos(rad), cy + r_mid * math.sin(rad)
        r = width / 2
        d.ellipse([px - r, py - r, px + r, py + r], fill=col + (255,))

    # Forward chevron (white, round caps/joint), optically nudged right.
    s = S * ring_frac
    stroke = s * 0.12
    pts = [(cx - s * 0.10, cy - s * 0.20), (cx + s * 0.11, cy), (cx - s * 0.10, cy + s * 0.20)]
    d.line(pts, fill=(255, 255, 255, 255), width=round(stroke), joint="curve")
    for px, py in (pts[0], pts[2], pts[1]):
        r = stroke / 2
        d.ellipse([px - r, py - r, px + r, py + r], fill=(255, 255, 255, 255))

    return img.resize((size, size), Image.LANCZOS)


SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FF2E93"/><stop offset="1" stop-color="#FF8A4C"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="113" fill="#0A0C10"/>
  <circle cx="256" cy="256" r="163" fill="none" stroke="#222630" stroke-width="53"/>
  <circle cx="256" cy="256" r="163" fill="none" stroke="url(#g)" stroke-width="53"
          stroke-linecap="round" stroke-dasharray="819.4 1024.2" transform="rotate(-90 256 256)"/>
  <polyline points="218,180 298,256 218,332" fill="none" stroke="#fff" stroke-width="45"
            stroke-linecap="round" stroke-linejoin="round"/>
</svg>
"""


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    draw_icon(192).save(OUT / "icon-192.png", optimize=True)
    draw_icon(512).save(OUT / "icon-512.png", optimize=True)
    draw_icon(512, maskable=True).save(OUT / "icon-maskable-512.png", optimize=True)
    draw_icon(180).save(OUT / "apple-touch-icon.png", optimize=True)
    draw_icon(32).save(OUT / "favicon-32.png", optimize=True)
    with open(OUT / "icon.svg", "w", encoding="utf-8", newline="\n") as f:   # LF on every platform
        f.write(SVG)
    print("wrote", sorted(p.name for p in OUT.iterdir()))


if __name__ == "__main__":
    main()
