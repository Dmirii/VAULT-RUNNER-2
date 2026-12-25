#!/usr/bin/env python3
"""Cut the illustrated pickups into the single sheet gameplay draws.

The rule from v3.1.1: **anything the player can touch is drawn, like the hero
and the enemies, and nothing he can touch is made of the level's own vocabulary.**
The pickups used to be procedural polygons in the sectors' own greens; they read
as scenery, and a shard you cannot tell from the rain is a shard nobody finds.

Two generated sheets feed this one atlas:

  assets/sheet-money-raw.png  shard / bottle cap / fuel cell  (scrap money)
  assets/sheet-loot-raw.png   cap / focus crystal / medkit / ammo box / spare body
  assets/crate-case-raw.png   the weapon case: closed, latched, one per weapon
  assets/crate-case-open-raw.png  the same case, opened and emptied

Frames are cut on measured x bounds, keyed white out with a border flood fill
(never a global key -- the glass has near-white highlights), lifted for the dark
sectors, outlined so they carry their own contour, then packed into equal cells
on a shared ground anchor so a pickup never jumps between frames.

Run:  python3 scripts/loot-sheet.py            (needs Pillow; not in `npm test`)
      python3 scripts/loot-sheet.py --check     (verifies the shipped sheet)
"""

import sys

from PIL import Image

OUT = 'assets/loot.png'
CELL = 96

# (source, x0, x1) per cell, in atlas order. The order is the contract with
# js/runner-art.js: LOOT_CELLS below names each one.
FRAMES = [
    ('assets/sheet-money-raw.png', 135, 489),    # 0 shard   -- scrap money in NEON
    ('assets/sheet-money-raw.png', 690, 1203),   # 1 cap     -- scrap money in ASH
    ('assets/sheet-money-raw.png', 1367, 1800),  # 2 fuel    -- scrap money on the ROAD
    ('assets/sheet-loot-raw.png', 457, 678),     # 3 focus   -- crystal
    ('assets/sheet-loot-raw.png', 786, 987),     # 4 health  -- medkit canister
    ('assets/sheet-loot-raw.png', 1062, 1438),   # 5 ammo    -- cartridge box
    ('assets/sheet-loot-raw.png', 1504, 1765),   # 6 life    -- spare body
    ('assets/crate-case-raw.png', 0, 1536),      # 7 crate   -- weapon case, amber chevrons
    ('assets/crate-case-raw.png', 0, 1536),      # 8 crate   -- weapon case, cyan chevrons
    # An opened case is a DIFFERENT object, not the closed one at low opacity.
    # Drawing the closed box at 38% alpha -- which is what the crate did -- left a
    # ghost of the closed case standing on the road forever after it was looted:
    # the one thing the player is told is over (this box is empty) still looked
    # exactly like a box he had not opened. Same rule as the closed case: the
    # markings take the weapon colour, the steel stays steel.
    ('assets/crate-case-open-raw.png', 0, 1536),  # 9 crate   -- opened, amber
    ('assets/crate-case-open-raw.png', 0, 1536),  # 10 crate  -- opened, cyan
]

NAMES = ['shard', 'cap', 'fuel', 'focus', 'health', 'ammo', 'life', 'crate_shotgun',
         'crate_rail', 'case_open_shotgun', 'case_open_rail']

# The weapon crates used to BE the ammo box with an amber or cyan wash over it,
# so the two things you meet on the same road -- a box of rounds and a box with
# a gun in it -- were the same object in two colours. They are now their own
# closed case: long, flat, latched, with a chevron stripe. Only the painted
# markings take the colour (STENCIL below), never the steel, so the crate cannot
# read as a recoloured pickup.
TINT = {
    'crate_shotgun': None,  # the case already comes painted amber
    'crate_rail': 178,      # cyan, the rail's colour in the HUD
    'case_open_shotgun': None,
    'case_open_rail': 178,
}


def near_white(p, tol=18):
    return p[3] > 0 and p[0] >= 255 - tol and p[1] >= 255 - tol and p[2] >= 255 - tol


def key_white(im):
    """Transparent background by flood fill from the border.

    A global key would punch holes in the glass highlights; a border fill only
    reaches white connected to the outside.
    """
    from collections import deque
    im = im.convert('RGBA')
    w, h = im.size
    px = im.load()
    seen = bytearray(w * h)
    q = deque()

    def push(x, y):
        if x < 0 or y < 0 or x >= w or y >= h:
            return
        i = y * w + x
        if seen[i] or not near_white(px[x, y]):
            return
        seen[i] = 1
        q.append((x, y))

    for x in range(w):
        push(x, 0)
        push(x, h - 1)
    for y in range(h):
        push(0, y)
        push(w - 1, y)
    while q:
        x, y = q.popleft()
        px[x, y] = (0, 0, 0, 0)
        push(x + 1, y)
        push(x - 1, y)
        push(x, y + 1)
        push(x, y - 1)
    return im


def recolour(im, hue_from=(70, 165), hue_to=190, sat=1.0):
    """Turn the green glow of one item into another hue.

    The spare-body tube came out of the generator glowing green, and the NEON
    sector is green: the one pickup that hands back a life was the one that
    disappeared into the rain. Only strongly green pixels move, so the steel
    caps and the brass tag stay metal.
    """
    im = im.convert('RGBA')
    hsv = im.convert('HSV')
    px = hsv.load()
    w, h = hsv.size
    for y in range(h):
        for x in range(w):
            hh, ss, vv = px[x, y]
            # PIL hue is 0..255 for 0..360 degrees
            deg = hh * 360.0 / 255.0
            if hue_from[0] <= deg <= hue_from[1] and ss > 60:
                px[x, y] = (int(hue_to * 255 / 360) % 256, min(255, int(ss * sat)), vv)
    out = hsv.convert('RGBA')
    out.putalpha(im.split()[3])
    return out


def tint(im, r, g, b, amount=0.30):
    """Push a figure toward a colour, keeping its own light and shade."""
    px = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            pr, pg, pb, a = px[x, y]
            if a == 0:
                continue
            k = amount
            nr = int(pr * (1 - k) + r * k)
            ng = int(pg * (1 - k) + g * k)
            nb = int(pb * (1 - k) + b * k)
            px[x, y] = (nr, ng, nb, a)
    return im


def stencil(im, hue, amount=0.9, hue_from=(24, 36), sat_min=110):
    """Move only the painted stripe and lamp of the weapon case to a new hue.

    The two crates are one box with two stencils, exactly as the HUD names them.
    Tinting the whole figure was the bug: a wash over the steel turned the ammo
    crate's olive box into a coloured ammo crate. Here the body keeps its paint
    and only the orange markings move -- shotgun stays amber, the rail goes cyan.
    """
    im = im.convert('RGBA')
    hsv = im.convert('HSV')
    px = hsv.load()
    w, h = hsv.size
    target = int(hue * 255 / 360) % 256
    for y in range(h):
        for x in range(w):
            hh, ss, vv = px[x, y]
            deg = hh * 360.0 / 255.0
            if hue_from[0] <= deg <= hue_from[1] and ss >= sat_min:
                px[x, y] = (target, min(255, int(ss * 1.05)), vv)
    out = hsv.convert('RGBA')
    out.putalpha(im.split()[3])
    return im, out


def lift(im, gain=1.5, contrast=1.08):
    """Pull the art out of the sectors' shadow.

    The raw drawings are lit for a white page and the sectors are near-black;
    without this the cap is a brown smudge on ash.
    """
    px = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            f = gain * (1.0 - 0.35 * (max(r, g, b) / 255.0))
            nr = min(255, int((r * f - 128) * contrast + 128 + 10))
            ng = min(255, int((g * f - 128) * contrast + 128 + 10))
            nb = min(255, int((b * f - 128) * contrast + 128 + 8))
            px[x, y] = (max(0, nr), max(0, ng), max(0, nb), a)
    return im


def contour(im, colour=(3, 7, 6), width=2, strength=0.9):
    """A dark edge behind the art, so it separates from any backdrop."""
    from PIL import ImageFilter
    alpha = im.split()[3]
    grown = alpha.filter(ImageFilter.MaxFilter(width * 2 + 1))
    ring = Image.new('L', im.size, 0)
    rp = ring.load()
    gp = grown.load()
    ap = alpha.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            if gp[x, y] > 0 and ap[x, y] == 0:
                rp[x, y] = gp[x, y]
    ring = ring.filter(ImageFilter.GaussianBlur(width * 0.55))
    glow = Image.new('RGBA', im.size, colour + (0,))
    glow.putalpha(ring.point(lambda v: int(v * strength)))
    out = Image.new('RGBA', im.size, (0, 0, 0, 0))
    out.alpha_composite(glow)
    out.alpha_composite(im)
    return out


def pack(frames, cell=CELL):
    """Same cell, same ground anchor: a pickup never jumps between cells."""
    out = Image.new('RGBA', (cell * len(frames), cell), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        box = f.getbbox()
        if not box:
            continue
        body = f.crop(box)
        bw, bh = body.size
        k = min((cell - 8) / bw, (cell - 8) / bh)
        body = body.resize((max(1, int(bw * k)), max(1, int(bh * k))), Image.LANCZOS)
        bw, bh = body.size
        x = i * cell + (cell - bw) // 2
        y = cell - bh - 3
        out.paste(body, (x, y), body)
    return out


def process():
    frames = []
    for i, (src, x0, x1) in enumerate(FRAMES):
        im = Image.open(src).convert('RGBA').crop((x0, 0, x1, Image.open(src).size[1]))
        im = key_white(im)
        # NEON is green from wall to rain, so the two pickups that carry their
        # own glow were the two that vanished: the money glass goes warm and the
        # spare body goes ice blue. Only the glow moves -- frames stay brass.
        if TINT.get(NAMES[i]) is not None:
            _, im = stencil(im, TINT[NAMES[i]])
        if NAMES[i] == 'life':
            im = recolour(im, hue_from=(60, 175), hue_to=192, sat=0.72)
        elif NAMES[i] == 'shard':
            im = recolour(im, hue_from=(100, 165), hue_to=38, sat=0.45)
        im = lift(im)
        im = contour(im)
        frames.append(im)
    sheet = pack(frames)
    sheet.save(OUT)
    print('%s: v=%s %dx%d' % (OUT, stamp(), sheet.size[0], sheet.size[1]))
    return sheet


def stamp():
    import hashlib
    with open(OUT, 'rb') as fh:
        return hashlib.sha256(fh.read()).hexdigest()[:8]


def check():
    im = Image.open(OUT)
    w, h = im.size
    assert h == CELL, '%s: wrong cell height %d' % (OUT, h)
    assert w == CELL * len(FRAMES), '%s: expected %d cells, got %d' % (OUT, len(FRAMES), w // CELL)
    for i in range(len(FRAMES)):
        cell = im.crop((i * CELL, 0, (i + 1) * CELL, CELL))
        box = cell.getbbox()
        assert box, '%s: cell %d (%s) is empty' % (OUT, i, NAMES[i])
        # A crystal is legitimately narrow; the check is that the cell is not
        # a speck, and that the figure fills the cell vertically.
        # A case is wide and low on purpose (a gun lies in it), so it is
        # checked by area against its own ground line, not by height alone.
        area_ok = (box[3] - box[1] > 40) or (box[2] - box[0] > 60 and box[3] - box[1] > 20)
        assert box[2] - box[0] > 24 and area_ok, \
            '%s: cell %d (%s) is too small' % (OUT, i, NAMES[i])
        # the art must sit on the shared ground line, not float in the middle
        assert box[3] >= CELL - 6, '%s: cell %d (%s) is not grounded' % (OUT, i, NAMES[i])
    print('ok - %s %dx%d, %d pickups: %s' % (OUT, w, h, len(FRAMES), ', '.join(NAMES)))


def main():
    if '--check' in sys.argv:
        check()
    else:
        process()


if __name__ == '__main__':
    main()
