#!/usr/bin/env python3
"""Cut the illustrated enemy sheets into the sprites gameplay draws.

The hero and Agent John are illustrated; the enemies used to be drawn from
primitives in game.js. This script closes that gap for one enemy at a time,
using the same rules as scripts/hero-sheet.py so the two never drift apart:

1. cut the row of poses on the boundaries below, nudged to the emptiest column
   nearby -- the generator has no grid to trust,
2. key the white out with a border flood fill, never a global key, because the
   armour has near-white highlights on it,
3. keep only the ink island that carries the body, so sparks and debris that
   are not attached to the machine are dropped,
4. pad every frame to the same cell and align it on the same anchor, so the
   sprite does not jump when the animation changes frames,
5. print the constants to paste into js/runner-art.js.

Run:  python3 scripts/enemy-sheet.py            (needs Pillow; not in `npm test`)
      python3 scripts/enemy-sheet.py --check     (verifies the shipped sheet)
"""

import sys
from collections import deque

from PIL import Image

# One entry per enemy. `raw` is the generated sheet, `bounds` are the panel
# edges in raw pixels (x), `name` is the output file, `cell` the output cell.
SHEETS = [
    {
        'name': 'sentry',
        'raw': 'assets/sheet-sentry-raw.png',
        # Four panels, measured on the raw sheet. v3.3 redrew the hunter: no
        # tripod legs, a tail of cables behind it, and a smaller body -- it
        # hovers, so the gap between two panels is where a panel ends.
        'bounds': [20, 500, 1040, 1600],
        'out': 'assets/sentry.png',
        'cell': 128,
        'anchor': 'center',               # drones float: align on the body centre
        'gain': 2.05,
    },
    {
        'name': 'ammo',
        'raw': 'assets/ammo-box-raw.png',
        # Not an enemy: one illustrated prop. The runner's ammunition used to be
        # a cell borrowed from the loot atlas -- a tall olive box with brass
        # rounds, which read as a cigarette pack at 30 px. This is the redesigned
        # canister: squat, hazard-striped, with six glowing cells inside.
        'bounds': [0, 10000, 10000, 10000],
        'frames': 1,
        'out': 'assets/ammo-box.png',
        'cell': 128,
        'anchor': 'center',
        'gain': 1.6,
    },
    {
        'name': 'drone',
        'raw': 'assets/sheet-drone-raw.png',
        # The red flyers of the neon ruins: a hanging camera-sentry with a rotor
        # ring, in the Fallout register the user picked over a Matrix squid.
        # Panel 1 and 2 touch where the scanning cone is, so the split is at the
        # emptiest column between them (434), not at a guess.
        'bounds': [10, 450, 960, 1450],
        'out': 'assets/drone.png',
        'cell': 160,
        'anchor': 'center',               # it hangs: align on the body centre
        'gain': 1.75,
    },
    {
        'name': 'shielder',
        'raw': 'assets/sheet-shielder-raw.png',
        # The "fridge": a shield bearer from the dust sector that was drawn in
        # game.js as a rounded rectangle with a plate on one side. The user read
        # it as a fridge, which is a fair reading of a rectangle. Fallout's
        # super mutant was the chosen prototype: the same bulk and the same
        # slab, but it is a body now.
        'bounds': [20, 440, 880, 1275],
        'out': 'assets/shielder.png',
        'cell': 176,
        'anchor': 'ground',
        'gain': 1.5,
    },
    {
        'name': 'hound',
        'raw': 'assets/sheet-hound-raw.png',
        # The red arrowhead on the fury road. Its silhouette WAS an arrowhead --
        # four points and a dot -- so the prototype is the one that shape came
        # from: the HK-Aerial from The Terminator. Three poses: cruise, lunge,
        # knocked aside. The cell is a pair because the machine is a plate.
        'bounds': [10, 736, 1425, 2160],
        'frames': 3,
        'out': 'assets/hound.png',
        'cell': (200, 96),
        'anchor': 'center',
        'gain': 1.5,
    },
    {
        'name': 'boat',
        'raw': 'assets/sheet-boat-raw.png',
        # Not an enemy either: the boat the run ends on. Until now the finale was
        # three rectangles of hull and a lit window drawn in game.js, which is
        # fine for a silhouette in the distance and not fine for the one object
        # the whole run is running towards. The plate is long and low, so the
        # cell is a pair: a square would leave half the cell empty.
        'bounds': [0, 10000, 10000, 10000],
        'frames': 1,
        'out': 'assets/boat.png',
        'cell': (420, 176),
        'anchor': 'center',
        'gain': 1.45,
    },
    {
        'name': 'shell',
        'raw': 'assets/sheet-shells-raw.png',
        # Not an enemy either: the shotgun's own ammunition. The ammo pickup drew
        # a steel box with SCREWS on the lid (an earlier canister, redrawn with a
        # hex-head detail), which the player read -- correctly -- as hardware, not
        # as shells. Rounds for a shotgun have to look like shotgun rounds: a red
        # hull with a brass base. Four poses, all standing on the ground line:
        # live shell, spent/olive shell, the carton, and a belt strip.
        # The live red hull with a brass base. One round reads as "a round" at
        # pickup size; the open carton in the same master did not -- scaled down
        # its lid became a mushroom and the six shells inside blurred into red
        # dots, which is the same failure the old steel box had. The spent olive
        # hull stays in the master, unshipped: loot never shows a dud.
        'slices': [(108, 398)],
        'frames': 1,
        'out': 'assets/shell.png',
        'cell': 96,
        'anchor': 'ground',
        'gain': 1.45,
    },
    {
        'name': 'shell-belt',
        'raw': 'assets/sheet-shells-raw.png',
        # The same rounds on a belt strip, for the sectors where a belt reads
        # better than a single hull. Its own sheet because the strip is 2:1
        # landscape: packed into a square cell with the hull it would have been
        # scaled down to a sliver.
        'slices': [(1104, 1722)],
        'frames': 1,
        'out': 'assets/shell-belt.png',
        'cell': (200, 96),
        'anchor': 'ground',
        'gain': 1.45,
    },
    {
        'name': 'pod',
        'raw': 'assets/sheet-pod-raw.png',
        # Not an enemy either: the checkpoint. Until now it was a thin green line
        # with a dot on top, which read as a lollipop sign, not as a machine the
        # runner is meant to walk up to and trade at. The prototype is the user's
        # own: a hibernation pod out of The Matrix -- a ribbed steel capsule with
        # a body in green fluid inside. Three states, drawn in the row: asleep,
        # lit (the checkpoint is claimed, the machine is a shop), and open and
        # empty (a spare body was taken out of it).
        'bounds': [26, 574, 1160],
        'frames': 3,
        'out': 'assets/pod.png',
        'cell': 200,
        'anchor': 'ground',
        'gain': 1.5,
    },
    # --- bosses ---------------------------------------------------------------
    # One boss per level, three poses each (idle, the attack it is known for,
    # and the damaged frame). The raw sheet holds all three bosses stacked in
    # rows; the bounds below are the empty columns measured on it, so the same
    # script that cuts the walker cuts the thing the level ends with.
    {
        'name': 'boss_warden',
        'raw': 'assets/sheet-bosses-raw.png',
        # explicit per-frame spans, because the poses are separated by empty
        # gutters: cutting on consecutive edges would glue a gutter to a frame.
        'slices': [(68, 402), (484, 922), (1032, 1458)],
        'rows': [16, 300],
        'out': 'assets/boss-warden.png',
        'cell': 240,
        'anchor': 'center',               # it hovers, like the hunter it grew out of
        'gain': 1.5,
    },
    {
        'name': 'boss_harvester',
        'raw': 'assets/sheet-bosses-raw.png',
        'slices': [(15, 464), (564, 999), (1031, 1469)],
        'rows': [280, 640],
        'out': 'assets/boss-harvester.png',
        'cell': (240, 240),
        'anchor': 'ground',
        'gain': 1.5,
    },
    {
        'name': 'boss_interceptor',
        'raw': 'assets/sheet-bosses-raw.png',
        'slices': [(34, 539), (575, 1201), (1216, 1795)],
        'rows': [640, 845],
        'out': 'assets/boss-interceptor.png',
        'cell': (300, 176),
        'anchor': 'center',               # a wedge on wheels: center, not feet
        'gain': 1.5,
    },
    {
        'name': 'walker',
        'raw': 'assets/sheet-walker-raw.png',
        # The red rectangle the level used to draw for a patrolling guard: an
        # oxblood Fallout mech, two poses of a walk plus a standing guard and a
        # wrecked frame. Bounds are panel edges measured on the raw sheet.
        'bounds': [20, 500, 1030, 1520],
        'out': 'assets/walker.png',
        'cell': 176,
        'anchor': 'ground',               # it walks: the boots stay on one line
        # Heavier paint than the hunter's charcoal pod, which needed a strong
        # lift; at 2.05 the reds went pink.
        'gain': 1.5,
    },
]


def rgb(p):
    return p[0], p[1], p[2]


def near_white(p, tol=18):
    return p[3] > 0 and p[0] >= 255 - tol and p[1] >= 255 - tol and p[2] >= 255 - tol


def key_white(im):
    """Transparent background by flood fill from the border.

    A global key would punch holes in the armour's white speculars; a border
    fill only reaches white that is connected to the outside.
    """
    im = im.convert('RGBA')
    w, h = im.size
    px = im.load()
    seen = bytearray(w * h)
    q = deque()

    def push(x, y):
        if x < 0 or y < 0 or x >= w or y >= h:
            return
        i = y * w + x
        if seen[i]:
            return
        if not near_white(px[x, y]):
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


def islands(im):
    """Connected groups of opaque pixels, largest first."""
    w, h = im.size
    px = im.load()
    seen = bytearray(w * h)
    out = []
    for y0 in range(h):
        for x0 in range(w):
            i0 = y0 * w + x0
            if seen[i0] or px[x0, y0][3] == 0:
                continue
            q = deque([(x0, y0)])
            seen[i0] = 1
            pts = []
            while q:
                x, y = q.popleft()
                pts.append((x, y))
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if nx < 0 or ny < 0 or nx >= w or ny >= h:
                        continue
                    i = ny * w + nx
                    if seen[i] or px[nx, ny][3] == 0:
                        continue
                    seen[i] = 1
                    q.append((nx, ny))
            out.append(pts)
    out.sort(key=len, reverse=True)
    return out


def keep_body(im, min_share=0.22):
    """Drop debris that is not attached to the machine."""
    groups = islands(im)
    if not groups:
        return im
    biggest = im.copy()
    px = biggest.load()
    limit = min_share * len(groups[0])
    keep = [g for g in groups if len(g) >= limit]
    for g in groups:
        if g in keep:
            continue
        for (x, y) in g:
            px[x, y] = (0, 0, 0, 0)
    return biggest


def lift(im, gain=1.22, contrast=1.06):
    """Pull the art out of the level's shadow.

    The raw drawings are lit for a white page; the sectors are near-black. A
    straight paste reads as a smudge, so the mid-tones come up a little and the
    darks come up more than the highlights -- the same trick the hero sheets use,
    and the reason he still reads at midnight.
    """
    px = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            # gamma-ish lift: darks gain most, highlights are protected
            f = gain * (1.0 - 0.35 * (max(r, g, b) / 255.0))
            nr = min(255, int((r * f - 128) * contrast + 128 + 12))
            ng = min(255, int((g * f - 128) * contrast + 128 + 12))
            nb = min(255, int((b * f - 128) * contrast + 128 + 10))
            px[x, y] = (max(0, nr), max(0, ng), max(0, nb), a)
    return im


def contour(im, colour=(4, 10, 8), width=3, strength=0.9):
    """A dark edge behind the art, so it separates from any backdrop.

    The sectors run from phosphor-dark to rust-dark; an illustrated machine with
    no contour disappears into whichever one it stands in. This is the same
    trick a sticker uses, and it costs nothing at runtime.
    """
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
    ring = ring.filter(ImageFilter.GaussianBlur(width * 0.7))
    glow = Image.new('RGBA', im.size, colour + (0,))
    glow.putalpha(ring.point(lambda v: int(v * strength)))
    out = Image.new('RGBA', im.size, (0, 0, 0, 0))
    out.alpha_composite(glow)
    out.alpha_composite(im)
    return out


def rim_light(im, colour=(255, 176, 84), width=3, strength=0.85):
    """A thin warm edge along the top-left of the silhouette and a cool one
    bottom-right.

    The first version wrapped the whole alpha ring in amber, which at 60 px read
    as a furry outline -- the machine looked like a glowing plush toy. A light
    that only touches one side reads as a lamp, not as a halo.
    """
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
                # only the outer-facing corners: up-left is the key light
                d = (x / max(1, w)) + (y / max(1, h))
                if d < 0.95:
                    rp[x, y] = gp[x, y]
    ring = ring.filter(ImageFilter.GaussianBlur(width * 0.55))
    glow = Image.new('RGBA', im.size, colour + (0,))
    glow.putalpha(ring.point(lambda v: int(v * strength * 0.55)))
    out = Image.new('RGBA', im.size, (0, 0, 0, 0))
    out.alpha_composite(glow)
    out.alpha_composite(im)
    return out


def bbox(im):
    return im.getbbox()


def cut(im, bounds, count=4, slices=None):
    """Split on the given x edges; a 4th edge is the image width.

    `slices` is the explicit form, for a row whose wanted panels are not next to
    each other: a list of (x0, x1) pairs, one per frame.
    """
    w, h = im.size
    if slices:
        return [im.crop((max(0, a), 0, min(w, b), h)) for a, b in slices]
    edges = list(bounds)
    if len(edges) < 4:
        edges = edges + [w]
    frames = []
    for i in range(count):
        x0 = max(0, edges[i])
        x1 = min(w, edges[i + 1] if i + 1 < len(edges) else w)
        frames.append(im.crop((x0, 0, x1, h)))
    return frames


def pack(frames, cell, anchor):
    """Same cell for every frame, same anchor inside it.

    `cell` is either a square size or a (width, height) pair. The pair exists for
    things that are not people and not machines: a jet boat is 2.4 times longer
    than it is tall, and packing it into a square would either shrink it to a
    sliver or keep a margin big enough to look like a bug.

    Every frame is scaled by ONE factor, taken from the frame that needs it most,
    not one factor each: a fresh scale per frame would make the same machine grow
    and shrink as its state changes, which reads as a bug at gameplay size.
    """
    cw, ch = (cell, cell) if isinstance(cell, int) else cell
    boxes = [bbox(f) for f in frames]
    scale = 1.0
    for box in boxes:
        if not box:
            continue
        bw = box[2] - box[0]
        bh = box[3] - box[1]
        scale = min(scale, (cw - 8) / bw, (ch - 8) / bh)
    out = Image.new('RGBA', (cw * len(frames), ch), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        box = boxes[i]
        if not box:
            continue
        body = f.crop(box)
        bw, bh = body.size
        body = body.resize((max(1, int(bw * scale)), max(1, int(bh * scale))), Image.LANCZOS)
        bw, bh = body.size
        x = i * cw + (cw - bw) // 2
        if anchor == 'ground':
            y = ch - bh - 2
        else:
            y = (ch - bh) // 2
        out.paste(body, (x, y), body)
    return out


def process(spec):
    raw = Image.open(spec['raw'])
    if spec.get('rows'):
        # A sheet that holds several objects stacked in rows: take this one's
        # band before cutting it.
        y0, y1 = spec['rows']
        raw = raw.crop((0, y0, raw.size[0], y1))
    cut_frames = cut(raw, spec.get('bounds'), spec.get('frames', 4), spec.get('slices'))
    frames = []
    for f in cut_frames:
        f = key_white(f)
        f = keep_body(f)
        f = lift(f, gain=spec.get('gain', 1.8), contrast=1.12)
        f = contour(f, width=3, strength=0.92)
        f = rim_light(f, width=3, strength=1.0)
        frames.append(f)
    sheet = pack(frames, spec['cell'], spec['anchor'])
    sheet.save(spec['out'])
    print('%s: v=%s' % (spec['name'], stamp(spec['out'])))
    return sheet, frames


def stamp(out):
    """The cache-busting hash the game puts on the URL, like the hero sheets.

    SHA-1, first 8 hex digits -- the game's own `?v=` stamp and the smoke test
    both use that one function, so printing a SHA-256 here meant the number in
    this log was never the number to paste into runner-art.js.
    """
    import hashlib
    with open(out, 'rb') as fh:
        return hashlib.sha1(fh.read()).hexdigest()[:8]


def check(spec):
    im = Image.open(spec['out'])
    w, h = im.size
    frames = spec.get('frames', 4)
    spec_cell = spec['cell']
    cw, ch = (spec_cell, spec_cell) if isinstance(spec_cell, int) else spec_cell
    assert h == ch, '%s: wrong cell height %d' % (spec['out'], h)
    assert w == cw * frames, '%s: expected %d cells, got %d' % (spec['out'], frames, w // cw)
    for i in range(frames):
        cell = im.crop((i * cw, 0, (i + 1) * cw, ch))
        box = cell.getbbox()
        assert box, '%s: cell %d is empty' % (spec['out'], i)
        assert box[2] - box[0] > 20 and box[3] - box[1] > 20, '%s: cell %d is too small' % (spec['out'], i)
    print('ok - %s %dx%d, %d cells' % (spec['out'], w, h, frames))


def main():
    only_check = '--check' in sys.argv
    for spec in SHEETS:
        if only_check:
            check(spec)
            continue
        sheet, frames = process(spec)
        print('%s: %s %dx%d' % (spec['name'], spec['out'], sheet.size[0], sheet.size[1]))
        for i, f in enumerate(frames):
            box = bbox(f)
            print('  frame %d ink box %s' % (i, box))


if __name__ == '__main__':
    main()
