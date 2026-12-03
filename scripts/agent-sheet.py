#!/usr/bin/env python3
"""Turn the hero's own sprite sheets into Agent John.

Why not generate new art: John *is* the runner's duplicate, so the strongest
read is the identical silhouette and the identical animation. Every pose he
ever takes is already drawn in `assets/hero-*.png`; this script re-colours those
cells and stamps the details that make him wrong, so the two can never drift
apart in style, timing or body size.

What changes, pose by pose:

* the oxblood jacket and the olive trousers go dark and desaturated, because his
  copy is worn a thousand times longer and never gets repaired;
* the red scarf is removed (the scarf is the one thing the vault never copied)
  and a thin black necktie takes its place;
* the eyes get a flat amber light behind the glass instead of a face;
* `J-01` is stencilled on the shoulder, and his number grows between fights;
* an amber rim replaces the hero's phosphor green one, so a tracer in the air
  tells you who fired before you see the body.

Run:  python3 scripts/agent-sheet.py      (needs Pillow; not part of `npm test`)
"""

import sys
from PIL import Image, ImageDraw, ImageFilter

# The four sheets gameplay already uses. Anything the hero can do, John can do:
# that is the entire point of him.
SHEETS = [
    ('john-run', 'assets/hero-run.png', 6),
    ('john-misc', 'assets/hero-misc.png', 4),
    ('john-air', 'assets/hero-air.png', 4),
    ('john-act', 'assets/hero-act.png', 4),
]

# Colours of the copy. Deliberately not pure black: at 58 px on a dark level a
# flat black disappears, so "dark" is a cold charcoal that still reads.
JACKET = (38, 30, 28)
JACKET_HI = (62, 48, 44)
PANTS = (40, 40, 44)
PANTS_HI = (60, 60, 66)
TIE = (18, 20, 26)
TIE_HI = (44, 48, 58)
AMBER = (255, 184, 77)
AMBER_HOT = (255, 232, 180)
STENCIL = (206, 214, 220)


def rgb(p):
    return p[0], p[1], p[2]


# The shipped sheets are darker and duller than the concept art: the run cycle's
# jacket is #502118 over black, the trousers #302e1b..#4b4630, the fleece collar
# #cbc4bb. So the rules below are written against those measured values, not
# against what the art "looks like" on a bright screen.
#
# Skirt the classic trap: the leather highlight (#916e56) is nearly the same hue
# as skin. Lightness is what separates them, so skin needs r > 165 and the
# highlight does not qualify.
def is_skin(p):
    r, g, b = rgb(p)
    return r > 165 and 20 < r - g < 78 and b < 195 and r - b > 55 and g > b


def is_scarf(p):
    """The scarf is brighter and far more saturated than the oxblood jacket."""
    r, g, b = rgb(p)
    return r > 112 and g < 92 and b < 92 and r - g > 62 and r - b > 50


def is_bright(p):
    """Specular white: the scarf's own highlight, the collar, chrome."""
    r, g, b = rgb(p)
    return min(r, g, b) > 148


def is_stripe(p):
    """The amber signature stripe: keep it, it is how you recognise him."""
    r, g, b = rgb(p)
    return r > 140 and 95 < g < 200 and b < 120 and r - g > 28 and g - b > 22


def is_olive(p):
    r, g, b = rgb(p)
    if is_skin(p) or is_scarf(p) or is_stripe(p):
        return False
    return abs(r - g) < 20 and b < g - 16 and b < 90 and g < 160


def is_leather(p):
    r, g, b = rgb(p)
    if is_skin(p) or is_scarf(p) or is_stripe(p) or is_olive(p):
        return False
    return r > 40 and r >= g and r - b > 14 and b < 110 and r < 175


def is_collar(p):
    """The cream fleece collar: bright, but grey rather than flesh."""
    r, g, b = rgb(p)
    return r > 175 and g > 160 and b > 140 and abs(r - b) < 60 and r - g < 34


def scarf_dark(p):
    """The scarf's own shadow, used only to grow a seed already known to be scarf.

    A global rule cannot separate this from the jacket (both are dark warm reds),
    so the dark pixels are collected by connectivity instead: everything touching
    a bright scarf pixel and still red-shifted belongs to the scarf.
    """
    r, g, b = rgb(p)
    return r > 46 and r - g > 16 and r - b > 14 and g < 110 and b < 105


def scarf_mask(im, depth=7):
    """Find the scarf: its shadow by a short walk, its highlights by distance.

    The oxblood jacket is the same hue family as the scarf's shadow, so an
    unbounded flood eats the whole figure -- hence the depth limit. The scarf's
    white highlight is a different problem: it must not be walked *through*
    (that would tunnel into the fleece collar), so highlights are only collected
    from pixels close to the scarf, and only cut if they are not skin.
    """
    from collections import deque
    px = im.load()
    w, h = im.size
    core = set()
    dq = deque()
    for y in range(h):
        for x in range(w):
            if px[x, y][3] > 40 and is_scarf(px[x, y]):
                core.add((x, y))
                dq.append((x, y, 0))
    while dq:
        x, y, d = dq.popleft()
        if d >= depth:
            continue
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if nx < 0 or ny < 0 or nx >= w or ny >= h or (nx, ny) in core:
                continue
            q = px[nx, ny]
            if q[3] <= 40:
                continue
            if scarf_dark(q) or is_scarf(q):
                core.add((nx, ny))
                dq.append((nx, ny, d + 1))
    # Highlights: only the white that sits directly against the scarf's shadow,
    # and only one step out. Walking *through* white is what erased the fleece
    # collar the first time -- the collar is adjacent to the scarf, so it must
    # never be entered, only looked at.
    brite = set()
    for (x, y) in core:
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if nx < 0 or ny < 0 or nx >= w or ny >= h or (nx, ny) in core:
                continue
            q = px[nx, ny]
            if q[3] <= 40 or is_skin(q):
                continue
            if is_bright(q) and scarf_dark(px[min(w - 1, x + (x - nx)), y]):
                brite.add((nx, ny))
    return core | brite


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def recolour(im, scarf=None):
    """Map the hero's palette onto the duplicate's, pixel by pixel."""
    im = im.convert('RGBA')
    px = im.load()
    w, h = im.size
    bb0 = im.getbbox()
    neck_limit = bb0[1] + (bb0[3] - bb0[1]) * 0.34 if bb0 else 0
    erased = set()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 24:
                continue
            p = (r, g, b, a)
            lum = (r * 0.35 + g * 0.45 + b * 0.2) / 255.0
            if (scarf and (x, y) in scarf) or is_scarf(p):
                # the vault never copied the scarf: take it out, do not paint it
                px[x, y] = (0, 0, 0, 0)
                erased.add((x, y))
            elif is_stripe(p):
                # kept, but oxidised: amber that has been through a thousand runs
                px[x, y] = (int(r * 0.88), int(g * 0.74), int(b * 0.55), a)
            elif is_skin(p):
                # paler: a copy that has not seen the sun in a thousand runs
                px[x, y] = (int(r * 0.86 + 12), int(g * 0.83 + 10), int(b * 0.84 + 12), a)
            elif is_collar(p):
                px[x, y] = (132, 126, 116, a)
            elif is_olive(p):
                base = lerp(PANTS, PANTS_HI, min(1.0, lum * 1.6))
                px[x, y] = (base[0], base[1], base[2], a)
            elif is_leather(p):
                base = lerp(JACKET, JACKET_HI, min(1.0, lum * 1.7))
                px[x, y] = (base[0], base[1], base[2], a)
            elif b > g + 6 and g > r:
                # the teal henley: cooler and darker under the open jacket
                px[x, y] = (int(r * 0.74), int(g * 0.80), int(b * 0.94), a)
            elif is_bright(p) and not is_skin(p) and not is_stripe(p):
                # specular whites: the scarf's highlight, the fleece collar, the
                # hero's chrome pistol. A copy that spent a thousand runs in the
                # dark has none of them left. Only the scarf's own highlights are
                # cut out; anything else becomes dull steel, never a hole.
                if scarf and (x, y) in scarf:
                    px[x, y] = (0, 0, 0, 0)
                    erased.add((x, y))
                else:
                    px[x, y] = (88, 88, 92, a)
            else:
                # neutral darks (outlines, boot soles): cool them slightly, so
                # the whole figure sits in the same temperature as the amber rim
                px[x, y] = (int(r * 0.92 + 6), int(g * 0.94 + 6), int(b * 0.98 + 8), a)
    seal_scarf(im, erased)
    return im


def seal_scarf(im, erased, steps=8, max_lum=104):
    """Erase the scarf's own dark outline, which no colour rule can name.

    The cloth is gone but its ink edge is still drawn, so a black scarf-shaped
    ghost flaps behind the neck. Walk outward from the erased pixels through
    dark opaque ink only: the figure's own silhouette is never touched, because
    the walk starts inside the hole and never reaches the outside of the body.
    """
    if not erased:
        return
    px = im.load()
    w, h = im.size
    front = set(erased)
    for _ in range(steps):
        nxt = set()
        for (x, y) in front:
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if nx < 0 or ny < 0 or nx >= w or ny >= h or (nx, ny) in erased:
                    continue
                q = px[nx, ny]
                if q[3] < 40 or max(q[0], q[1], q[2]) > max_lum:
                    continue
                px[nx, ny] = (0, 0, 0, 0)
                nxt.add((nx, ny))
        erased |= nxt
        front = nxt
        if not front:
            break


def face_box(im):
    """Skin bbox inside the top third of the figure: where the head is."""
    bb = im.getbbox()
    if not bb:
        return None
    top, bottom = bb[1], bb[3]
    h = bottom - top
    px = im.load()
    xs, ys = [], []
    for y in range(bb[1], min(im.height, int(top + h * 0.34))):
        for x in range(bb[0], bb[2]):
            if is_skin(px[x, y]):
                xs.append(x)
                ys.append(y)
    if len(xs) < 30:
        return None
    return (min(xs), min(ys), max(xs), max(ys))


def head_box(im):
    """The skull, not the whole skin: the widest skin run in the top quarter.

    The shoot pose raises a hand to the face, so a plain bbox of skin would
    include the fist. The face is the *narrow* continuous run, the hand is a
    blob, so rows are filtered against the median width.
    """
    bb = im.getbbox()
    if not bb:
        return None
    px = im.load()
    rows = []
    for y in range(bb[1], min(im.height, int(bb[1] + (bb[3] - bb[1]) * 0.28))):
        xs = [x for x in range(bb[0], bb[2]) if is_skin(px[x, y])]
        if len(xs) >= 3:
            rows.append((y, min(xs), max(xs)))
    if len(rows) < 8:
        return None
    widths = sorted(r[2] - r[1] for r in rows)
    med = widths[len(widths) // 2]
    keep = [r for r in rows if med * 0.55 <= (r[2] - r[1]) <= med * 1.25]
    if not keep:
        keep = rows
    y0, y1 = keep[0][0], keep[-1][0]
    x0 = min(r[1] for r in keep)
    x1 = max(r[2] for r in keep)
    return (x0, y0, x1, y1)


def row_extent(im, y, around_x):
    """Opaque run of the silhouette on one row, centred on around_x."""
    if y < 0 or y >= im.height:
        return None
    px = im.load()
    xs = [x for x in range(im.width) if px[x, y][3] > 60]
    if not xs:
        return None
    # the run that contains (or is nearest to) the face centre
    runs = []
    start = xs[0]
    prev = xs[0]
    for x in xs[1:]:
        if x != prev + 1:
            runs.append((start, prev))
            start = x
        prev = x
    runs.append((start, prev))
    best = min(runs, key=lambda r: 0 if r[0] <= around_x <= r[1] else min(abs(r[0] - around_x), abs(r[1] - around_x)))
    return best


def neck_box(im, hb, h):
    """Where the neckline is: just under the jaw, on the jacket's centre line."""
    px = im.load()
    fx = (hb[0] + hb[2]) / 2.0
    y = hb[3]
    while y < im.height - 1 and y < hb[3] + h * 0.10:
        y += 1
    return fx, y


def clipped(im, draw_fn, alpha_min=60):
    """Draw onto a transparent layer and keep only what lands on the figure."""
    layer = Image.new('RGBA', im.size, (0, 0, 0, 0))
    draw_fn(ImageDraw.Draw(layer, 'RGBA'), layer)
    mask = im.split()[3].point(lambda v: 255 if v > alpha_min else 0)
    ink = layer.split()[3]
    layer.putalpha(Image.composite(ink, Image.new('L', im.size, 0), mask))
    return Image.alpha_composite(im, layer)


def eyes_at(im, hb):
    """The eyes are the two darkest pixels inside the face box."""
    px = im.load()
    best = []
    for y in range(hb[1], hb[3] + 1):
        for x in range(hb[0], hb[2] + 1):
            r, g, b, a = px[x, y]
            if a < 80:
                continue
            best.append((r + g + b, x, y, r, g, b))
    if not best:
        return None
    best.sort()
    dark = best[:max(2, len(best) // 12)]
    xs = [d[1] for d in dark]
    ys = [d[2] for d in dark]
    return (min(xs), min(ys), max(xs), max(ys))


def paint_details(im, ticks=1):
    """Goggles down, necktie, shoulder ticks, amber rim."""
    im = im.convert('RGBA')
    bb = im.getbbox()
    if not bb:
        return im
    w = bb[2] - bb[0]
    h = bb[3] - bb[1]
    hb = head_box(im)
    if not hb:
        return im
    fw = max(4.0, hb[2] - hb[0])
    fh = max(4.0, hb[3] - hb[1])
    fx = (hb[0] + hb[2]) / 2.0
    # The runner is drawn in profile facing right, so the lens covers the front
    # of the skull: from just behind the eye to the tip of the nose -- and never
    # a pixel beyond the head itself, or it reads as a pipe in his face.
    ey = hb[1] + fh * 0.54
    ext = row_extent(im, int(round(ey)), fx)
    right = hb[2] + fw * 0.10
    if ext:
        right = min(right, ext[1])
    ex0 = hb[0] + fw * 0.16
    ex1 = right

    def goggles(d, layer):
        # the glass pane: a thin lens exactly on the eyes, not a mask
        r = max(1.4, fh * 0.085)
        x0, x1 = sorted((ex0 - r * 0.6, ex1 + r * 0.6))
        if x1 - x0 < 3:
            return
        d.rounded_rectangle([x0, ey - r, x1, ey + r], radius=r * 0.9, fill=AMBER + (170,))
        # the hot line across it, and the frame under it
        d.line([ex0, ey, ex1, ey], fill=AMBER_HOT + (245,), width=1)
        d.line([min(ex0, ex1) - 1, ey + r, max(ex0, ex1) + 1, ey + r], fill=(92, 56, 18, 210), width=1)
    im = clipped(im, goggles)

    # necktie: a narrow black wedge from the neckline to mid-chest
    nx, ny = neck_box(im, hb, h)
    ty0 = ny + h * 0.005
    ty1 = bb[1] + h * 0.46
    tw = max(1.4, w * 0.017)

    def tie(d, layer):
        d.polygon([(nx - tw * 0.7, ty0), (nx + tw * 0.7, ty0),
                   (nx + tw * 1.6, ty1), (nx, ty1 + h * 0.05), (nx - tw * 1.6, ty1)],
                  fill=TIE + (236,))
        d.line([(nx - tw * 0.3, ty0 + 2), (nx + tw * 0.25, ty1)], fill=TIE_HI + (140,), width=1)
    im = clipped(im, tie)
    # shoulder badge: one pip per generation. A digit is unreadable at 58 px,
    # a pip is not, and the count is what says how many times he came back.
    bx = bb[0] + w * 0.60
    by = bb[1] + h * 0.27
    bw = max(3.0, w * 0.045)
    bh = max(2.0, h * 0.018)

    def badge(d, layer):
        d.rectangle([bx, by, bx + bw, by + bh * (ticks * 1.6)], fill=(28, 30, 34, 225))
        for k in range(ticks):
            y = by + bh * 0.4 + k * bh * 1.6
            d.rectangle([bx + 1, y, bx + bw - 1, y + bh * 0.8], fill=AMBER + (215,))
    im = clipped(im, badge)
    return im


def amber_rim(im):
    """A warm edge on the silhouette instead of the hero's green one."""
    alpha = im.split()[3]
    edge = alpha.filter(ImageFilter.FIND_EDGES).point(lambda v: 255 if v > 30 else 0)
    glow = Image.new('RGBA', im.size, (0, 0, 0, 0))
    glow.putalpha(edge.point(lambda v: int(v * 0.55)))
    tint = Image.new('RGBA', im.size, AMBER + (255,))
    glow = Image.composite(tint, Image.new('RGBA', im.size, (0, 0, 0, 0)), glow.split()[3])
    glow.putalpha(edge.point(lambda v: int(v * 0.42)))
    out = Image.alpha_composite(im, glow)
    return out


def despeckle(im, min_run=8):
    """Remove 1-2 px specks: the remap can leave single dots on a dark boot."""
    from collections import deque
    px = im.load()
    w, h = im.size
    seen = set()
    kill = []
    for y in range(h):
        for x in range(w):
            if (x, y) in seen or px[x, y][3] < 60:
                continue
            comp = []
            dq = deque([(x, y)])
            seen.add((x, y))
            while dq:
                cx, cy = dq.popleft()
                comp.append((cx, cy))
                for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                    if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen and px[nx, ny][3] >= 60:
                        seen.add((nx, ny))
                        dq.append((nx, ny))
            if len(comp) < min_run:
                kill.extend(comp)
    for (x, y) in kill:
        px[x, y] = (0, 0, 0, 0)
    return im


def build(name, path, cols, ticks=1):
    src = Image.open(path).convert('RGBA')
    cw = src.width // cols
    sheet = Image.new('RGBA', src.size, (0, 0, 0, 0))
    for i in range(cols):
        cell = src.crop((i * cw, 0, (i + 1) * cw, src.height))
        cell = recolour(cell, scarf_mask(cell))
        cell = paint_details(cell, ticks)
        sheet.alpha_composite(cell, (i * cw, 0))
    sheet = despeckle(sheet)
    sheet = amber_rim(sheet)
    out = 'assets/%s.png' % name
    sheet.save(out, optimize=True)
    print('%-10s %s -> %s  cell %dx%d  %d frames' % (name, path, out, cw, src.height, cols))
    return out


if __name__ == '__main__':
    # the number of bars on his shoulder is the number of fights he has had:
    # J-01, J-02, J-03. A digit drawn with the default font is unreadable at
    # gameplay size, a bar is not.
    ticks = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    for name, path, cols in SHEETS:
        build(name, path, cols, ticks)
