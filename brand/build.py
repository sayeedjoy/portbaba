"""Builds the Port Baba brand SVGs into brand/. Needs: pip install fonttools brotli."""
import io
import math
import os
import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(REPO, "brand")
os.makedirs(OUT, exist_ok=True)

INK = "#171717"
RED = "#d91f26"  # flat brand red; the icon's gradient runs #ff5c5c → this
WHITE = "#ffffff"


def fmt(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def poly(points):
    return "M" + " L".join(f"{fmt(x)} {fmt(y)}" for x, y in points) + " Z"


def rrect(l, t, r, b, rad):
    return (
        f"M{fmt(l + rad)} {fmt(t)} H{fmt(r - rad)} A{fmt(rad)} {fmt(rad)} 0 0 1 {fmt(r)} {fmt(t + rad)} "
        f"V{fmt(b - rad)} A{fmt(rad)} {fmt(rad)} 0 0 1 {fmt(r - rad)} {fmt(b)} H{fmt(l + rad)} "
        f"A{fmt(rad)} {fmt(rad)} 0 0 1 {fmt(l)} {fmt(b - rad)} V{fmt(t + rad)} "
        f"A{fmt(rad)} {fmt(rad)} 0 0 1 {fmt(l + rad)} {fmt(t)} Z"
    )



def tf(points, s, c, o=128):
    return [(c + (x - o) * s, c + (y - o) * s) for x, y in points]


# --- Master geometry (256 grid) -----------------------------------------------------
# Socket body 32..224 (r32) with the mouth cut out, latch on top. The mark is
# "Red mouth": the opening itself is filled red. The port is dead; no symbol needed.
MOUTH = [(100, 72), (156, 72), (156, 94), (186, 94), (186, 184), (70, 184), (70, 94), (100, 94)]
# The red fill sits under the socket, 1.5 units larger than the hole, so
# anti-aliasing never opens a hairline gap between the two.
MOUTH_FILL = [
    (98.5, 70.5), (157.5, 70.5), (157.5, 92.5), (187.5, 92.5),
    (187.5, 185.5), (68.5, 185.5), (68.5, 92.5), (98.5, 92.5),
]


def body(s=1.0, c=128):
    l, t, r, b = (c + (v - 128) * s for v in (32, 32, 224, 224))
    return rrect(l, t, r, b, 32 * s) + " " + poly(tf(MOUTH, s, c))


def write(name, svg):
    with open(os.path.join(OUT, name), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(svg)


def mark_paths(socket, mouth, indent="  "):
    """Red fill under the socket; a one-colour mark (mouth=None) leaves the mouth open."""
    out = f'{indent}<path fill="{mouth}" d="{poly(MOUTH_FILL)}"/>\n' if mouth else ""
    return out + f'{indent}<path fill="{socket}" fill-rule="evenodd" d="{body()}"/>\n'


def mark_svg(socket, mouth, title):
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">\n'
        f"  <title>{title}</title>\n" + mark_paths(socket, mouth) + "</svg>\n"
    )


write("mark.svg", mark_svg(INK, RED, "Port Baba"))
write("mark-reversed.svg", mark_svg(WHITE, RED, "Port Baba"))
# One colour: the mouth stays open, or the socket would read as a solid block.
write("mark-black.svg", mark_svg("#000000", None, "Port Baba"))
write("mark-white.svg", mark_svg(WHITE, None, "Port Baba"))

# --- App icon (1024) -----------------------------------------------------------------
TILE_R = 0.2237  # Apple's continuous-corner proportion, approximated with a circle arc

DEFS = (
    '<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">'
    '<stop offset="0" stop-color="#2a2a2c"/><stop offset="1" stop-color="#0b0b0c"/></linearGradient>'
    '<linearGradient id="glyph" x1="0" y1="0" x2="0" y2="1">'
    '<stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#dcdce1"/></linearGradient>'
    '<linearGradient id="red" x1="0" y1="0" x2="0" y2="1">'
    f'<stop offset="0" stop-color="#ff5c5c"/><stop offset="1" stop-color="{RED}"/></linearGradient>'
    '<linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">'
    '<stop offset="0" stop-color="#fff" stop-opacity=".22"/>'
    '<stop offset=".35" stop-color="#fff" stop-opacity="0"/></linearGradient>'
)


def app_icon(tile, glyph_scale, rim=True):
    """tile = (left, top, size) inside the 1024 canvas."""
    l, t, size = tile
    c = l + size / 2
    r = size * TILE_R
    s = glyph_scale * size / 1024
    parts = [
        f'<path fill="url(#bg)" d="{rrect(l, t, l + size, t + size, r)}"/>',
        f'<path fill="url(#red)" d="{poly(tf(MOUTH_FILL, s, c))}"/>',
        f'<path fill="url(#glyph)" fill-rule="evenodd" d="{body(s, c)}"/>',
    ]
    if rim:
        w = size * 12 / 1024
        parts.append(
            f'<path fill="none" stroke="url(#rim)" stroke-width="{fmt(w)}" '
            f'd="{rrect(l + w / 2, t + w / 2, l + size - w / 2, t + size - w / 2, r - w / 2)}"/>'
        )
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">\n'
        f"<title>Port Baba</title>\n<defs>{DEFS}</defs>\n" + "\n".join(parts) + "\n</svg>\n"
    )


# Full-bleed tile (Windows, Linux, in-app, favicon). Glyph ≈ 56% of the tile.
write("app-icon.svg", app_icon((0, 0, 1024), 3.0))
# macOS: the tile sits inside Apple's 824 px grid so it matches other Dock icons.
write("app-icon-macos.svg", app_icon((100, 100, 824), 3.0))
# Small-size cut (16–32 px): bigger glyph so the red opening stays a clear block; no rim.
write("app-icon-small.svg", app_icon((0, 0, 1024), 3.55, rim=False))

# --- Lockup: mark + "Port Baba" set in Geist SemiBold, converted to outlines -------------
font = TTFont(os.path.join(REPO, "src/assets/fonts/Geist-Variable.woff2"))
font = instancer.instantiateVariableFont(font, {"wght": 600})
glyphs = font.getGlyphSet()
cmap = font.getBestCmap()
upm = font["head"].unitsPerEm
cap = font["OS/2"].sCapHeight
hmtx = font["hmtx"]


TEXT = "Port Baba"
CAP_PX = 92  # cap height in the 256-high lockup: ~48% of the socket's 192 px body
scale = CAP_PX / cap
tracking = -0.01 * upm  # Geist display setting: very slightly tight


def text_path(text, x0, baseline):
    pen = SVGPathPen(glyphs)
    x = 0.0
    for ch in text:
        name = cmap[ord(ch)]
        adv = hmtx[name][0]
        if ch != " ":
            # Font units are y-up; flip into SVG space and place on the baseline.
            t = TransformPen(pen, (scale, 0, 0, -scale, x0 + x * scale, baseline))
            glyphs[name].draw(t)
        x += adv + tracking
    return pen.getCommands(), x * scale


GAP = 52  # mark → text: a little more than the socket wall (~44 px at this size)
baseline = 128 + CAP_PX / 2  # caps centred on the mark
d, width = text_path(TEXT, 256 + GAP - 32, baseline)  # mark's visible body starts at x=32
W = math.ceil(256 - 32 + GAP + width + 32)


def lockup(socket, mouth, text):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} 256">\n'
        "  <title>Port Baba</title>\n"
        '  <g transform="translate(-32 0)">\n'
        + mark_paths(socket, mouth, indent="    ")
        + "  </g>\n"
        f'  <path fill="{text}" d="{d}"/>\n'
        "</svg>\n"
    )


write("lockup.svg", lockup(INK, RED, INK))
write("lockup-reversed.svg", lockup(WHITE, RED, WHITE))
print("ok", W)
