#!/usr/bin/env node
'use strict';

// Icon exporter: turns the illustrated master into every icon the project
// ships, so browser, menu and APK can never drift apart:
//
//   assets/icon-source.png            master art (the only hand-made file)
//   assets/icon-512.png               launcher / store icon
//   assets/favicon-{32,180,192}.png   browser + touch icons
//   android/.../mipmap-*/ic_launcher.png
//
// The driver comes from the master art; the eight-tooth brass gear is drawn by
// RunnerArt.drawGear() on top, so the branding geometry stays ours. The same
// PNG is what the in-game menu blits.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const SIZE = 512;
const ICON_RADIUS = 0.385; // fraction of size, see drawIcon call below

function loadCanvasModule() {
  try {
    return require('@napi-rs/canvas');
  } catch (e) {
    try {
      return require('/tmp/qa/node_modules/@napi-rs/canvas');
    } catch (e2) {
      console.error('Missing @napi-rs/canvas. Run: npm i --no-save @napi-rs/canvas');
      process.exit(1);
    }
  }
}

const { createCanvas, Image } = loadCanvasModule();

// ---------------------------------------------------------------- recording
function mul(a, b) {
  // a * b, both as [a, b, c, d, e, f]
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5]
  ];
}

function num(n) {
  const v = Math.round(n * 1000) / 1000;
  return Object.is(v, -0) ? '0' : String(v);
}

class Recorder {
  constructor() {
    this.ops = [];
    this.warnings = new Set();
    this.m = [1, 0, 0, 1, 0, 0];
    this.stack = [];
    this.path = [];
    this.cur = null;      // {x,y} start of current subpath
    this.pen = null;      // last point
    this.fillStyle = '#000';
    this.strokeStyle = '#000';
    this.lineWidth = 1;
    this.globalAlpha = 1;
    this.lineCap = 'butt';
    this.globalCompositeOperation = 'source-over';
    this.font = '10px sans-serif';
    this.textAlign = 'left';
  }

  warn(msg) { this.warnings.add(msg); }

  // ---- state
  save() { this.stack.push({ m: this.m, fill: this.fillStyle, stroke: this.strokeStyle, lw: this.lineWidth, a: this.globalAlpha, cap: this.lineCap, gco: this.globalCompositeOperation }); }
  restore() {
    const s = this.stack.pop();
    if (!s) return;
    this.m = s.m; this.fillStyle = s.fill; this.strokeStyle = s.stroke;
    this.lineWidth = s.lw; this.globalAlpha = s.a; this.lineCap = s.cap;
    this.globalCompositeOperation = s.gco;
  }
  translate(x, y) { this.m = mul(this.m, [1, 0, 0, 1, x, y]); }
  scale(x, y) { this.m = mul(this.m, [x, 0, 0, y, 0, 0]); }
  rotate(a) { const c = Math.cos(a), s = Math.sin(a); this.m = mul(this.m, [c, s, -s, c, 0, 0]); }
  setTransform(a, b, c, d, e, f) { this.m = [a, b, c, d, e, f]; }
  resetTransform() { this.m = [1, 0, 0, 1, 0, 0]; }
  getTransform() { const m = this.m; return { a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }; }

  setLineDash(v) { if (v && v.length) this.warn('dashed strokes are exported solid'); }
  getLineDash() { return []; }
  measureText(t) { return { width: String(t).length * 6 }; }
  fillText(t, x, y) { this.warn('text is not exported (SVG/vector icon uses shapes only)'); }

  // ---- paints: gradients collapse to their midpoint stop
  createLinearGradient(x0, y0, x1, y1) {
    const stops = [];
    return {
      __grad: true, kind: 'linear', x0, y0, x1, y1, stops,
      addColorStop(o, c) { stops.push([o, c]); }
    };
  }
  createRadialGradient(x0, y0, r0, x1, y1, r1) {
    const stops = [];
    return {
      __grad: true, kind: 'radial', x0, y0, r0, x1, y1, r1, stops,
      addColorStop(o, c) { stops.push([o, c]); }
    };
  }
  createPattern() { this.warn('patterns are not exported'); return null; }

  // ---- paths
  beginPath() { this.path = []; this.cur = null; this.pen = null; }
  closePath() { if (this.path.length) this.path.push('Z'); this.pen = this.cur; }
  moveTo(x, y) { this.path.push(['M', x, y]); this.pen = { x, y }; this.cur = { x, y }; }
  lineTo(x, y) { if (!this.pen) return this.moveTo(x, y); this.path.push(['L', x, y]); this.pen = { x, y }; }
  quadraticCurveTo(cx, cy, x, y) { this.path.push(['Q', cx, cy, x, y]); this.pen = { x, y }; }
  bezierCurveTo(c1x, c1y, c2x, c2y, x, y) { this.path.push(['C', c1x, c1y, c2x, c2y, x, y]); this.pen = { x, y }; }
  // Canvas starts a new subpath at the arc's first point. Without this explicit
  // moveTo the exported path would begin with a line and SVG would draw it from
  // the origin, dragging a huge diagonal across the icon.
  arc(cx, cy, r, a0, a1, ccw) {
    if (!this.path.length) {
      const p = arcStart(cx, cy, r, r, 0, a0);
      this.path.push(['M', p.x, p.y]);
      this.cur = p; this.pen = p;
    }
    this.path.push(['A', cx, cy, r, a0, a1, !!ccw]);
  }
  ellipse(cx, cy, rx, ry, rot, a0, a1, ccw) {
    if (!this.path.length) {
      const p = arcStart(cx, cy, rx, ry, rot, a0);
      this.path.push(['M', p.x, p.y]);
      this.cur = p; this.pen = p;
    }
    this.path.push(['E', cx, cy, rx, ry, rot, a0, a1, !!ccw]);
  }
  arcTo(x1, y1, x2, y2, r) {
    // Only used by roundRect-style helpers; approximate with a line to the
    // corner and let the exporter smooth nothing. Warn so regressions surface.
    this.lineTo(x1, y1);
  }
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
  fillRect(x, y, w, h) {
    const p = this.path, pen = this.pen, cur = this.cur;
    this.beginPath();
    this.rect(x, y, w, h);
    this.fill();
    this.path = p; this.pen = pen; this.cur = cur;
  }
  strokeRect(x, y, w, h) {
    const p = this.path, pen = this.pen, cur = this.cur;
    this.beginPath();
    this.rect(x, y, w, h);
    this.stroke();
    this.path = p; this.pen = pen; this.cur = cur;
  }
  clearRect() { this.warn('clearRect is not exported'); }
  clip() { this.warn('clip() is ignored by the exporters'); }
  fill() {
    if (!this.path.length) return;
    this.ops.push({ t: 'path', d: this.path.slice(), fill: this.fillStyle, stroke: null,
      lw: 0, alpha: this.globalAlpha, cap: this.lineCap, m: this.m.slice(), gco: this.globalCompositeOperation });
  }
  stroke() {
    if (!this.path.length) return;
    this.ops.push({ t: 'path', d: this.path.slice(), fill: null, stroke: this.strokeStyle,
      lw: this.lineWidth, alpha: this.globalAlpha, cap: this.lineCap, m: this.m.slice(), gco: this.globalCompositeOperation });
  }
  drawImage() { this.warn('drawImage is not exported'); }
}

function arcStart(cx, cy, rx, ry, rot, a) {
  const px = Math.cos(a) * rx;
  const py = Math.sin(a) * ry;
  return {
    x: cx + px * Math.cos(rot) - py * Math.sin(rot),
    y: cy + px * Math.sin(rot) + py * Math.cos(rot)
  };
}

// -------------------------------------------------------------- path output
// Everything is baked into absolute coordinates before export: transforms and
// arcs both caused silent corruption in the first version (rgba() alpha was
// dropped, and decomposing a rotation+scale matrix is not unique). Baking keeps
// SVG and the Android VectorDrawable byte-for-byte comparable.

function arcPoints(cx, cy, rx, ry, rot, a0, a1, ccw, steps) {
  let d = a1 - a0;
  if (ccw) { if (d > 0) d -= Math.PI * 2; } else if (d < 0) d += Math.PI * 2;
  const n = steps || Math.max(8, Math.ceil(Math.abs(d) / (Math.PI / 8)));
  const pts = [];
  for (let i = 1; i <= n; i++) {
    const a = a0 + (d * i) / n;
    const px = Math.cos(a) * rx;
    const py = Math.sin(a) * ry;
    pts.push({
      x: cx + px * Math.cos(rot) - py * Math.sin(rot),
      y: cy + px * Math.sin(rot) + py * Math.cos(rot)
    });
  }
  return pts;
}

function bake(cmds, m) {
  const out = [];
  let start = null;
  let pen = null;
  const tx = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  for (const c of cmds) {
    if (c === 'Z') { out.push('Z'); pen = start; continue; }
    const k = c[0];
    if (k === 'M') {
      const p = tx(c[1], c[2]);
      out.push(['M', p[0], p[1]]);
      start = p; pen = p;
    } else if (k === 'L') {
      const p = tx(c[1], c[2]);
      out.push(['L', p[0], p[1]]);
      pen = p;
    } else if (k === 'Q') {
      const c1 = tx(c[1], c[2]);
      const p = tx(c[3], c[4]);
      out.push(['Q', c1[0], c1[1], p[0], p[1]]);
      pen = p;
    } else if (k === 'C') {
      const c1 = tx(c[1], c[2]);
      const c2 = tx(c[3], c[4]);
      const p = tx(c[5], c[6]);
      out.push(['C', c1[0], c1[1], c2[0], c2[1], p[0], p[1]]);
      pen = p;
    } else if (k === 'A' || k === 'E') {
      const [cx, cy, rx, ry, rot, a0, a1, ccw] = k === 'A'
        ? [c[1], c[2], c[3], c[3], 0, c[4], c[5], c[6]]
        : c.slice(1);
      const pts = arcPoints(cx, cy, rx, ry, rot, a0, a1, ccw);
      for (const pt of pts) {
        const p = tx(pt.x, pt.y);
        out.push(['L', p[0], p[1]]);
        pen = p;
      }
    }
  }
  return out;
}

function toSvgPath(cmds) {
  const out = [];
  for (const c of cmds) {
    if (c === 'Z') { out.push('Z'); continue; }
    const k = c[0];
    if (k === 'M' || k === 'L') out.push(k + num(c[1]) + ' ' + num(c[2]));
    else if (k === 'Q') out.push('Q' + num(c[1]) + ' ' + num(c[2]) + ' ' + num(c[3]) + ' ' + num(c[4]));
    else if (k === 'C') out.push('C' + c.slice(1).map(num).join(' '));
  }
  return out.join('');
}

function toAndroidPath(cmds) {
  return toSvgPath(cmds);
}

// Colour parsing keeps rgba() alpha, which the first exporter silently dropped
// (that turned every soft overlay into an opaque slab).
function parseColor(input) {
  if (input == null) return null;
  let c = String(input).trim();
  const m = c.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    const parts = m[1].split(',').map((v) => parseFloat(v));
    const a = parts.length > 3 ? parts[3] : 1;
    const hex = '#' + [parts[0], parts[1], parts[2]]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('');
    return { color: hex, alpha: Math.max(0, Math.min(1, a)) };
  }
  if (/^#[0-9a-f]{3}$/i.test(c)) return { color: '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3], alpha: 1 };
  if (/^#[0-9a-f]{6}$/i.test(c)) return { color: c.toLowerCase(), alpha: 1 };
  if (/^#[0-9a-f]{8}$/i.test(c)) {
    return { color: c.slice(0, 7).toLowerCase(), alpha: parseInt(c.slice(7), 16) / 255 };
  }
  if (c === 'transparent') return { color: '#000000', alpha: 0 };
  if (/^[a-z]+$/i.test(c)) return { color: c.toLowerCase(), alpha: 1 };
  return { color: '#000000', alpha: 1 };
}

function paintFor(style, globalAlpha, warn) {
  if (!style) return { color: null, alpha: 0 };
  if (typeof style === 'string') {
    const p = parseColor(style);
    return { color: p.color, alpha: p.alpha * globalAlpha };
  }
  if (style.__grad) {
    const stops = style.stops.slice().sort((a, b) => a[0] - b[0]);
    const pick = (o) => stops.reduce((best, s) => (Math.abs(s[0] - o) < Math.abs(best[0] - o) ? s : best), stops[0]);
    const mid = parseColor(pick(0.5)[1]);
    const lo = parseColor(stops[0][1]);
    warn('gradient flattened to mid stop ' + mid.color + ' (from ' + lo.color + ')');
    return { color: mid.color, alpha: mid.alpha * globalAlpha };
  }
  warn('unsupported paint');
  return { color: '#000000', alpha: globalAlpha };
}

function hexOut(color, upper) {
  const c = color.startsWith('#') ? color : '#000000';
  return upper ? c.toUpperCase() : c.toLowerCase();
}

// ------------------------------------------------------------------ exports
function visibleOps(ops, warn) {
  const out = [];
  for (const op of ops) {
    const cmds = bake(op.d, op.m);
    if (!cmds.length || cmds[0] === 'Z' || cmds[0][0] !== 'M') {
      warn('dropped a subpath that did not start with a move');
      continue;
    }
    const d = toSvgPath(cmds);
    if (!d) continue;
    const fill = paintFor(op.fill, op.alpha, warn);
    const stroke = paintFor(op.stroke, op.alpha, warn);
    if (!fill.color && !stroke.color) continue;
    out.push({ d, fill, stroke, lw: op.lw, cap: op.lineCap, gco: op.globalCompositeOperation });
  }
  return out;
}

function buildSvg(ops, size, meta, warn) {
  const body = [];
  for (const op of visibleOps(ops, warn)) {
    const attrs = ['d="' + op.d + '"'];
    attrs.push('fill="' + (op.fill.color && op.fill.alpha > 0 ? hexOut(op.fill.color) : 'none') + '"');
    if (op.fill.color && op.fill.alpha > 0 && op.fill.alpha < 1) attrs.push('fill-opacity="' + num(op.fill.alpha) + '"');
    if (op.stroke.color && op.stroke.alpha > 0) {
      attrs.push('stroke="' + hexOut(op.stroke.color) + '"');
      attrs.push('stroke-width="' + num(op.lw) + '"');
      if (op.stroke.alpha < 1) attrs.push('stroke-opacity="' + num(op.stroke.alpha) + '"');
      if (op.cap && op.cap !== 'butt') attrs.push('stroke-linecap="' + op.cap + '"');
      attrs.push('stroke-linejoin="round"');
    }
    body.push('<path ' + attrs.join(' ') + '/>');
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!-- Generated by scripts/export-icons.js from js/runner-art.js — do not edit by hand. -->\n' +
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" width="' + size + '" height="' + size + '" role="img" aria-labelledby="title desc">' +
    '<title id="title">' + meta.title + '</title>' +
    '<desc id="desc">' + meta.desc + '</desc>' +
    body.join('') + '</svg>\n';
}

function buildAndroid(ops, size, meta, warn) {
  const body = [];
  for (const op of visibleOps(ops, warn)) {
    const attrs = ['android:pathData="' + op.d + '"'];
    const hasFill = op.fill.color && op.fill.alpha > 0;
    attrs.push('android:fillColor="' + (hasFill ? hexOut(op.fill.color, true) : '#00000000') + '"');
    if (hasFill && op.fill.alpha < 1) attrs.push('android:fillAlpha="' + num(op.fill.alpha) + '"');
    if (op.stroke.color && op.stroke.alpha > 0) {
      attrs.push('android:strokeColor="' + hexOut(op.stroke.color, true) + '"');
      attrs.push('android:strokeWidth="' + num(op.lw) + '"');
      if (op.stroke.alpha < 1) attrs.push('android:strokeAlpha="' + num(op.stroke.alpha) + '"');
      if (op.cap === 'round') attrs.push('android:strokeLineCap="round"');
      attrs.push('android:strokeLineJoin="round"');
    }
    body.push('<path ' + attrs.join(' ') + ' />');
  }
  return '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<!-- Generated by scripts/export-icons.js from js/runner-art.js — do not edit by hand. -->\n' +
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n' +
    '    android:width="108dp"\n' +
    '    android:height="108dp"\n    android:viewportWidth="' + size + '"\n' +
    '    android:viewportHeight="' + size + '">\n' +
    '    ' + body.join('\n    ') + '\n' +
    '</vector>\n';
}

// -------------------------------------------------------------------- main
function loadArt() {
  const sandbox = { console, Math, document: { createElement: () => createCanvas(16, 16) }, Image };
  sandbox.window = sandbox;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/runner-art.js'), 'utf8'), sandbox);
  return sandbox.RunnerArt;
}

// The launcher icon is an illustrated, static picture: the runner bursting out
// of the Vault gear, the way part 1 used a painted vehicle instead of live
// vectors. assets/icon-source.png is the master; every icon file is derived
// from it. Vector export remains available with --vector for reference.
function buildFromIllustration(fs, path, createCanvas, ROOT) {
  const src = path.join(ROOT, 'assets/icon-source.png');
  if (!fs.existsSync(src)) throw new Error('assets/icon-source.png is missing');
  const { loadImage } = require(process.env.NAPI_CANVAS || '@napi-rs/canvas');
  const resized = (image, px) => {
    const c = createCanvas(px, px);
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    x.drawImage(image, 0, 0, px, px);
    return c;
  };
  return loadImage(src).then((image) => {
    const big = resized(image, 512);
    fs.writeFileSync(path.join(ROOT, 'assets/icon-512.png'), big.toBuffer('image/png'));
    for (const px of [32, 180, 192]) {
      fs.writeFileSync(path.join(ROOT, 'assets/favicon-' + px + '.png'),
        resized(image, px).toBuffer('image/png'));
    }
    return { svgWritten: false };
  });
}

async function main() {
  const { createCanvas, loadImage } = loadCanvasModule();
  const SIZE = 512;
  const C = SIZE / 2;
  const R = SIZE * ICON_RADIUS;
  const art = loadArt();
  const src = path.join(ROOT, 'assets/icon-source.png');
  if (!fs.existsSync(src)) throw new Error('assets/icon-source.png is missing');
  const image = await loadImage(src);

  // 1) The illustrated hero, scaled so he fills the icon the way part 1 did:
  //    the gear is a badge BEHIND him, not a frame around him. The master art
  //    is square with transparency, so it is drawn straight onto our field.
  const composite = () => {
    const c = createCanvas(SIZE, SIZE);
    const x = c.getContext('2d');
    const field = x.createLinearGradient(0, 0, 0, SIZE);
    field.addColorStop(0, '#08120b');
    field.addColorStop(1, '#030705');
    x.fillStyle = field;
    x.fillRect(0, 0, SIZE, SIZE);
    x.imageSmoothingQuality = 'high';
    // Framing is tuned, not naive: the master art has its own margins (red
    // scarf up-left, boot down-centre) that crowd a launcher tile. 1.14x pushes
    // the figure to the edges so he reads at 32 px, and the shift keeps the
    // brass gear behind his shoulders instead of dropping it too low.
    const base = SIZE / image.width;
    const SCALE = base * 1.06;
    const dw = image.width * SCALE;
    const dh = image.height * SCALE;
    const dx = (SIZE - dw) / 2 + SIZE * 0.004;
    const dy = (SIZE - dh) / 2 + SIZE * 0.03;
    x.save();
    // Keep the boot off the very edge without eating into the face.
    x.beginPath();
    x.rect(0, 0, SIZE, SIZE);
    x.clip();
    x.drawImage(image, dx, dy, dw, dh);
    x.restore();
    return c;
  };

  const canvas = composite();
  fs.writeFileSync(path.join(ROOT, 'assets/icon-512.png'), canvas.toBuffer('image/png'));
  for (const px of [32, 180, 192]) {
    const small = createCanvas(px, px);
    const sctx = small.getContext('2d');
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(canvas, 0, 0, px, px);
    fs.writeFileSync(path.join(ROOT, 'assets/favicon-' + px + '.png'), small.toBuffer('image/png'));
  }
  // Android launcher icons are bitmaps now: the illustrated icon cannot be
  // expressed as a VectorDrawable without losing the artwork.
  for (const density of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
    const dir = path.join(ROOT, 'android/app/src/main/res/mipmap-' + density[0]);
    fs.mkdirSync(dir, { recursive: true });
    const m = createCanvas(density[1], density[1]);
    const mx = m.getContext('2d');
    mx.imageSmoothingQuality = 'high';
    mx.drawImage(canvas, 0, 0, density[1], density[1]);
    fs.writeFileSync(path.join(dir, 'ic_launcher.png'), m.toBuffer('image/png'));
  }

  // Cache-busting: browsers keep favicons in a cache that ignores plain
  // reloads, and GitHub Pages caches assets for ~10 minutes. The icon URLs in
  // index.html therefore carry a content hash, so a new icon is always a new
  // URL and an old one can never be served again.
  const crypto = require('crypto');
  const hashOf = (buf) => crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8);
  const hashes = { 'assets/icon-512.png': hashOf(fs.readFileSync(path.join(ROOT, 'assets/icon-512.png'))) };
  for (const px of [32, 180, 192]) {
    hashes['assets/favicon-' + px + '.png'] =
      hashOf(fs.readFileSync(path.join(ROOT, 'assets/favicon-' + px + '.png')));
  }
  hashes['assets/icon-source.png'] = hashOf(fs.readFileSync(path.join(ROOT, 'assets/icon-source.png')));
  // The wreck sprite and the hero sheets are normal game assets, but they are
  // also the first things a player sees, so they get the same content-hashed
  // URL treatment: new art can never be masked by a cached copy.
  for (const extra of [
    'assets/car-wreck.png',
    'assets/hero-bust.png',
    'assets/hero-run.png',
    'assets/hero-air.png',
    'assets/hero-misc.png',
    'assets/hero-act.png',
    'assets/john-run.png',
    'assets/john-air.png',
    'assets/john-misc.png',
    'assets/john-act.png'
  ]) {
    const p2 = path.join(ROOT, extra);
    if (fs.existsSync(p2)) hashes[extra] = hashOf(fs.readFileSync(p2));
  }
  const indexPath = path.join(ROOT, 'index.html');
  let indexHtml = fs.readFileSync(indexPath, 'utf8');
  const before = indexHtml;
  for (const [file, hash] of Object.entries(hashes)) {
    const esc = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('(href="' + esc + ')(\\?v=[^"]*)?(")', 'g');
    indexHtml = indexHtml.replace(re, '$1?v=' + hash + '$3');
  }
  if (indexHtml !== before) fs.writeFileSync(indexPath, indexHtml);
  // Every picture in assets/ gets the same treatment, not just the icons and
  // the hero: the list used to be a whitelist, and the sheets that were not on
  // it — loot.png, ammo-box.png, the enemy sheets — kept whatever hash they were
  // given the day they were written. The ammunition canister proved the cost:
  // 3.5.0 redrew it, the URL stayed at the old file's hash, and the WebView
  // (which caches by full URL) showed the pre-3.5.0 box on the phone while the
  // same file was already correct on the desktop.
  for (const entry of fs.readdirSync(path.join(ROOT, 'assets'))) {
    if (!/\.png$/.test(entry)) continue;
    const rel = 'assets/' + entry;
    hashes[rel] = hashOf(fs.readFileSync(path.join(ROOT, rel)));
  }
  // Bake the hash of every asset into the code and the page that load it.
  const codeFiles = ['js/game.js', 'js/runner-art.js', 'js/world.js'];
  for (const jsFile of codeFiles) {
    const jsPath = path.join(ROOT, jsFile);
    if (!fs.existsSync(jsPath)) continue;
    const src = fs.readFileSync(jsPath, 'utf8');
    let next = src;
    for (const asset of Object.keys(hashes)) {
      const pattern = asset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\?v=[0-9a-f]*)?';
      next = next.replace(new RegExp(pattern, 'g'), asset + '?v=' + hashes[asset]);
    }
    if (next !== src) fs.writeFileSync(jsPath, next);
  }
  // A script tag is a URL like any other: `js/game.js?v=210` is a constant that
  // nobody bumps, so a phone with a warm cache can run yesterday's game. The
  // scripts get the hash of their own contents instead.
  {
    const htmlPath = path.join(ROOT, 'index.html');
    let html = fs.readFileSync(htmlPath, 'utf8');
    for (const jsFile of ['js/audio.js', 'js/world.js', 'js/runner-art.js', 'js/game.js']) {
      const p3 = path.join(ROOT, jsFile);
      if (!fs.existsSync(p3)) continue;
      const h = hashOf(fs.readFileSync(p3));
      const esc = jsFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      html = html.replace(new RegExp('(src="' + esc + ')(\\?v=[^"]*)?(")', 'g'), '$1?v=' + h + '$3');
    }
    fs.writeFileSync(htmlPath, html);
  }

  // Generated build info: the menu shows the same icon hash that appears in
  // the favicon URL, so "did the new icon arrive?" is answerable by comparing
  // two strings instead of guessing at browser caches.
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const gradle = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8');
  const code = (gradle.match(/findProperty\('versionCode'\) \?: '(\d+)'/) || [, '0'])[1];
  const iconHash = hashes['assets/icon-512.png'];
  fs.writeFileSync(path.join(ROOT, 'js/build-info.js'),
    "'use strict';\n\n" +
    '// Generated by scripts/export-icons.js — do not edit.\n' +
    'window.VRBuild = {\n' +
    "  version: '" + pkg.version + "',\n" +
    '  code: ' + code + ',\n' +
    "  iconHash: '" + iconHash + "',\n" +
    "  sourceHash: '" + hashes['assets/icon-source.png'] + "'\n" +
    '};\n');

  console.log('icon: illustrated source -> 512 png, 32/180/192 favicons, 5 android mipmaps');
  console.log('cache keys:', Object.entries(hashes).map(([f, h]) => f.split('/').pop() + '=' + h).join(' '));
}

main();
