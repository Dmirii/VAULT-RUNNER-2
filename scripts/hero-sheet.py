#!/usr/bin/env python3
"""Turn the generated hero art into the sprite sheets the game draws.

The source art lives in assets/sheet-*-raw.png: one horizontal row of poses of
the same young pilot on a white background. A generator will happily put two
poses in one panel, clip a boot at a panel edge or drop a floating scarf end, so
the raw sheets are never shipped as-is. This script:

1. cuts the panels on the boundaries listed in SHEETS below, nudged to the
   emptiest column nearby -- there is no even grid to trust,
2. keys the white out with a border flood fill, never a global key, because his
   boot highlights are near-white too,
3. keeps only the ink island that carries the body, so debris that is not
   attached to him is dropped,
4. finds his face from skin tones -- the one feature that is the same in every
   pose -- and uses it to align the frames: face centred horizontally, and
   either the boots on the ground line (grounded poses) or the face at standing
   height (airborne poses),
5. packs equal cells and scales the sheet so his face is the same size in every
   state, which is what makes a run cycle read as one character,
6. prints the JS constants to paste into js/runner-art.js.

Run:  python3 scripts/hero-sheet.py     (needs Pillow; not part of `npm test`)
"""
from collections import deque

from PIL import Image

# Each entry is one output sheet. `frames` lists the states in cell order and
# `sources` says where each of those drawings comes from: the raw sheet, which
# panel of it, and whether the pose is on the ground ('feet') or in the air
# ('head'). Not every sheet has a usable drawing of every state -- one sheet's
# "standing" is a three-quarter view, which would break the profile read of the
# run -- so a state is taken from whichever sheet drew it best.
SOURCES = {
    'run-a': {'raw': 'assets/sheet-run3a-raw.png', 'bounds': [524, 1054]},
    'run-b': {'raw': 'assets/sheet-run3b-raw.png', 'bounds': [481, 887]},
    'misc': {'raw': 'assets/sheet-misc2-raw.png', 'bounds': [222, 599, 935]},
    'air': {'raw': 'assets/sheet-air-raw.png', 'bounds': [300, 600, 900]},
    'act': {'raw': 'assets/sheet-act-raw.png', 'bounds': [350, 650, 930]},
    'act2': {'raw': 'assets/sheet-act2-raw.png', 'bounds': None},
}

SHEETS = [
    {
        # The run cycle is two generated sheets of three phases each: the
        # generator drops a stride when asked for six at once, and the two
        # halves share a palette and a stance, so they interleave cleanly.
        'name': 'hero-run',
        'frames': [
            ('run0', 'run-a', 0, 'feet'), ('run1', 'run-a', 1, 'feet'), ('run2', 'run-a', 2, 'feet'),
            ('run3', 'run-b', 0, 'feet'), ('run4', 'run-b', 1, 'feet'), ('run5', 'run-b', 2, 'feet'),
        ],
    },
    {
        # The HUD portrait and the menu use this standing pose, so it is the one
        # drawing that has to hold up on its own.
        'name': 'hero-misc',
        'frames': [
            ('stand', 'misc', 0, 'feet'), ('land', 'misc', 1, 'feet'),
            ('hurt', 'misc', 2, 'feet'), ('win', 'misc', 3, 'feet'),
        ],
    },
    {
        'name': 'hero-air',
        'frames': [
            ('jump', 'air', 0, 'head'), ('fall', 'air', 1, 'head'),
            ('slide', 'air', 2, 'feet'), ('shoot', 'air', 3, 'feet'),
        ],
    },
    {
        'name': 'hero-act',
        'frames': [
            ('idle', 'misc', 0, 'feet'), ('dash', 'act', 1, 'feet'),
            ('tuck', 'act2', 1, 'head'), ('duck', 'act2', 2, 'feet'),
        ],
    },
]

# How far inside a measured boundary to cut. The run sheet's generator drew a
# 3 px dark rule on every seam (and a grey halo one pixel wide either side), so
# it needs a wider trim than the sheets that only have white gutters.
DEFAULT_MARGIN = 2
# Face height, in source pixels, that every figure is normalized to before
# packing. The raw art draws a ~62 px face; 62 keeps the figures at their native
# painting scale while removing the size drift between generated panels.
FACE_REF = 62.0
# Final face height in the shipped sheet. Gameplay draws the runner ~58 px tall
# before the canvas scale, so a ~260 px figure is a comfortable buffer.
TARGET_FACE = 22.0
# Padding around the packed cells, in source pixels, before the rescale.
PAD = 10


def whitish(p):
    r, g, b = p
    return r > 236 and g > 236 and b > 236


def key_out(im):
    """Flood the background white out from the border; feather the rim a bit."""
    im = im.convert('RGB')
    w, h = im.size
    p = im.load()
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    o = out.load()
    seen = [[False] * w for _ in range(h)]
    dq = deque()
    for x in range(w):
        for y in (0, h - 1):
            if whitish(p[x, y]) and not seen[y][x]:
                seen[y][x] = True
                dq.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if whitish(p[x, y]) and not seen[y][x]:
                seen[y][x] = True
                dq.append((x, y))
    while dq:
        x, y = dq.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and not seen[ny][nx] and whitish(p[nx, ny]):
                seen[ny][nx] = True
                dq.append((nx, ny))
    for y in range(h):
        for x in range(w):
            if seen[y][x]:
                continue
            r, g, b = p[x, y]
            a = 255
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and seen[ny][nx]:
                    a = 90
            # Neutral mid-greys are the generator's own panel rules; keep them
            # out or they read as a bar behind the runner.
            if abs(r - g) < 14 and abs(g - b) < 14 and 55 < r < 205:
                continue
            o[x, y] = (r, g, b, a)
    return out


def keep_body(im, gap=12):
    """Keep the island of ink that carries the body; drop floating debris.

    The dilation gap is deliberately larger than the handful of pixels that
    separate a dropped glove from a boot: the generator likes to park a spare
    hand or a spare boot beside the figure as if it were debris.
    """
    w, h = im.size
    p = im.load()
    dist = [[-1] * w for _ in range(h)]
    dq = deque()
    for y in range(h):
        for x in range(w):
            if p[x, y][3]:
                dist[y][x] = 0
                dq.append((x, y))
    while dq:  # small dilation, so a glove held an inch away stays attached
        x, y = dq.popleft()
        d = dist[y][x]
        if d >= gap:
            continue
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and dist[ny][nx] < 0:
                dist[ny][nx] = d + 1
                dq.append((nx, ny))
    lab = [[-1] * w for _ in range(h)]
    ink = []
    for y in range(h):
        for x in range(w):
            if dist[y][x] >= 0 and lab[y][x] < 0:
                idx = len(ink)
                ink.append(0)
                lab[y][x] = idx
                stack = [(x, y)]
                while stack:
                    cx, cy = stack.pop()
                    if p[cx, cy][3]:
                        ink[idx] += 1
                    for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                        if 0 <= nx < w and 0 <= ny < h and dist[ny][nx] >= 0 and lab[ny][nx] < 0:
                            lab[ny][nx] = idx
                            stack.append((nx, ny))
    best = max(range(len(ink)), key=lambda i: ink[i])
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    o = out.load()
    for y in range(h):
        for x in range(w):
            if p[x, y][3] and lab[y][x] == best:
                o[x, y] = p[x, y]
    return out


def skin(p):
    r, g, b, a = p
    return a > 128 and r > 150 and g > 95 and b > 70 and r > g + 25 and g > b + 5 and b < 200


def face(im):
    """Bounding box of the biggest skin patch near the top of the figure."""
    bb = im.getbbox()
    w, h = im.size
    p = im.load()
    ymax = int(bb[1] + (bb[3] - bb[1]) * 0.3)
    seen = set()
    best = None
    for y in range(bb[1], ymax):
        for x in range(w):
            if (x, y) in seen or not skin(p[x, y]):
                continue
            xs, ys = [], []
            stack = [(x, y)]
            seen.add((x, y))
            while stack:
                cx, cy = stack.pop()
                xs.append(cx)
                ys.append(cy)
                for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                    if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen and skin(p[nx, ny]):
                        seen.add((nx, ny))
                        stack.append((nx, ny))
            if len(xs) > 120 and (best is None or len(xs) > best[4]):
                best = (min(xs), min(ys), max(xs), max(ys), len(xs))
    return best


def snap_bounds(src, bounds, window=45):
    """Move each boundary to the emptiest column nearby.

    A generated sheet can drop a glove or a scarf end into the widest gap, and a
    cut through that fragment would leave a piece of the wrong pose in the cell.
    The emptiest column inside the window is white at every height, so cutting
    there keeps both figures whole.
    """
    W, H = src.size
    px = src.load()
    out = []
    for b in bounds:
        best, best_ink = b, None
        for x in range(max(1, b - window), min(W - 1, b + window)):
            ink = sum(0 if whitish(px[x, y]) else 1 for y in range(0, H, 2))
            if best_ink is None or ink < best_ink:
                best, best_ink = x, ink
        out.append(best)
    return out


def median(vals):
    vals = sorted(vals)
    n = len(vals)
    return vals[n // 2] if n % 2 else (vals[n // 2 - 1] + vals[n // 2]) / 2


def find_bounds(src, count):
    """Split a sheet with no measured boundaries on its widest white gutters."""
    W, H = src.size
    px = src.load()
    ink = []
    for x in range(W):
        ink.append(sum(0 if whitish(px[x, y]) else 1 for y in range(0, H, 2)))
    # walk the gaps: any stretch with zero ink wider than a few pixels is a cut
    gaps = []
    x = 0
    while x < W:
        if ink[x] == 0:
            s0 = x
            while x < W and ink[x] == 0:
                x += 1
            if x - s0 > 8 and s0 > 0 and x < W:
                gaps.append((s0 + x) // 2)
        else:
            x += 1
    if len(gaps) != count - 1:
        raise SystemExit('expected %d gutters, found %d' % (count - 1, len(gaps)))
    return gaps


def panel_of(entry):
    name, source, index, anchor = entry
    src = SOURCES[source]
    img = Image.open(src['raw']).convert('RGB')
    W, H = img.size
    bounds = src['bounds'] or find_bounds(img, 3)
    edges = [0] + snap_bounds(img, bounds) + [W]
    x0 = edges[index] + (DEFAULT_MARGIN if index > 0 else 0)
    x1 = edges[index + 1] - (DEFAULT_MARGIN if index < len(edges) - 2 else 0)
    return img.crop((x0, 0, x1, H)).copy()


def build(spec):
    frames = []
    anchors = [f[3] for f in spec['frames']]
    for entry in spec['frames']:
        name = entry[0]
        panel = panel_of(entry)
        frame = keep_body(key_out(panel))
        fb = face(frame)
        if fb is None:
            raise SystemExit('no face found in %s/%s' % (spec['name'], name))
        bb = frame.getbbox()
        img = frame.crop(bb)
        # Generated sheets draw the same man at slightly different sizes. The
        # face is the invariant, so every figure is rescaled to one face height
        # before packing: that is what stops the run cycle from pulsing.
        fh = fb[3] - fb[1] + 1
        k = FACE_REF / fh
        w = max(1, round(img.width * k))
        h = max(1, round(img.height * k))
        frames.append({
            'name': name,
            'image': img.resize((w, h), Image.LANCZOS),
            'face': (round((fb[0] - bb[0]) * k), round((fb[1] - bb[1]) * k),
                     round((fb[2] - bb[0]) * k), round((fb[3] - bb[1]) * k)),
            'raw_face': fh,
        })
        print('  %-6s face %2d px -> x%.2f  figure %dx%d' % (name, fh, k, w, h))

    # Head is the anchor for horizontal alignment, so a lean does not slide him.
    for f in frames:
        f['shift'] = round(f['image'].width / 2 - (f['face'][0] + f['face'][2]) / 2)

    width = max(f['image'].width for f in frames) + PAD * 2 + 2 * max(abs(f['shift']) for f in frames)
    height = max(f['image'].height for f in frames) + PAD * 2
    ground = height - PAD

    # Grounded poses stand on the ground line; airborne ones keep the face at
    # the head height of the standing pose, so a jump does not read as a scale
    # change mid-air.
    stand = None
    for f, anchor in zip(frames, anchors):
        if anchor == 'feet':
            f['y'] = ground - f['image'].height
            top = f['y'] + f['face'][1]
            if stand is None or top < stand:
                stand = top
    if stand is None:
        stand = ground - frames[0]['image'].height + frames[0]['face'][1]
    for f, anchor in zip(frames, anchors):
        if anchor == 'head':
            f['y'] = stand - f['face'][1]

    sheet = Image.new('RGBA', (width * len(frames), height), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        x = i * width + (width - f['image'].width) // 2 + f['shift']
        y = max(0, min(f['y'], height - f['image'].height))
        sheet.alpha_composite(f['image'], (x, y))

    # Final uniform downscale: gameplay draws him ~58 px before the canvas
    # scale, so a 250-260 px figure is plenty and the textures stay small.
    k = TARGET_FACE / FACE_REF
    # One figure is the reference for every other: the standing height. Keeping
    # the ratio against the *median feet height* rather than the face means the
    # odd pose with a tilted head cannot resize the whole cast.
    feet = median([f['image'].height for f, a in zip(frames, anchors) if a == 'feet'])
    sheet = sheet.resize((max(1, round(sheet.width * k)), max(1, round(sheet.height * k))), Image.LANCZOS)
    out = 'assets/%s.png' % spec['name']
    sheet.save(out, optimize=True)
    cols = len(frames)
    cw = sheet.width // cols
    # Standing height for the renderer: from the ground line up to the top of
    # the hair of the standing pose (the one whose frame the game holds as
    # 'stand'). Using the ink height, not the face, keeps it a silhouette number.
    upright = [f for f, a in zip(frames, anchors) if a == 'feet']
    stand_h = max(f['image'].height for f in upright) if upright else feet
    fig = round(stand_h * k)
    print('%-9s %-22s cell %dx%d  %d frames  ground %d  fig %d  %d KB' % (
        spec['name'], out, cw, sheet.height, cols, round(ground * k), fig,
        round(len(open(out, 'rb').read()) / 1024)))
    print("  %s: { src: '%s', cols: %d, cell: %d, ch: %d, ground: %d, fig: %d },"
          % (spec['name'].split('-')[1], out, cols, cw, sheet.height,
             round(ground * k), fig))
    return dict(name=spec['name'], cell=cw, height=sheet.height,
                ground=round(ground * k), cols=cols, fig=fig)


if __name__ == '__main__':
    for s in SHEETS:
        build(s)
