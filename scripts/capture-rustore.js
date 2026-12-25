#!/usr/bin/env node
'use strict';

// Capture real in-game Canvas frames for RuStore phone or tablet listings. This
// uses the same game scripts and draw path as the app. Default: phone output
// 1080x1920 portrait; pass --tablet for 1920x1080 landscape output rendered from
// a 960x540 CSS viewport at 2x density. No promo art is added.
//
// One-time setup: npm install --no-save @napi-rs/canvas
// Run: node scripts/capture-rustore.js [--tablet]

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let canvasLib;
try {
  canvasLib = require('@napi-rs/canvas');
} catch (err) {
  console.error('Missing @napi-rs/canvas. Install it with: npm install --no-save @napi-rs/canvas');
  process.exit(1);
}

const { createCanvas, Image } = canvasLib;
const ROOT = path.resolve(__dirname, '..');
const TABLET = process.argv.includes('--tablet');
const DEVICE = TABLET ? 'tablet' : 'phone';
const OUT = path.join(ROOT, 'store', 'rustore', TABLET ? 'tablet-screenshots' : 'screenshots');
const WIDTH = TABLET ? 1920 : 1080;
const HEIGHT = TABLET ? 1080 : 1920;
const VIEWPORT_WIDTH = TABLET ? 960 : WIDTH;
const VIEWPORT_HEIGHT = TABLET ? 540 : HEIGHT;
const DEVICE_PIXEL_RATIO = TABLET ? 2 : 1;
const ORIENTATION = TABLET ? 'landscape 16:9' : 'portrait 9:16';
const TILE = 48;
const canvas = createCanvas(WIDTH, HEIGHT);
const outputCanvas = TABLET ? createCanvas(WIDTH, HEIGHT) : canvas;
const outputCtx = TABLET ? outputCanvas.getContext('2d') : null;
canvas.style = {};
canvas.addEventListener = () => {};
let callbacks = [];
let now = 0;

class LocalImage extends Image {
  constructor() {
    super();
    this._src = '';
  }
  set src(value) {
    this._src = value;
    const relative = String(value).split('?')[0];
    const fullPath = path.isAbsolute(relative) ? relative : path.join(ROOT, relative);
    try { super.src = fs.readFileSync(fullPath); } catch (_) { /* game keeps its vector fallback */ }
    if (this.onload) setTimeout(() => { try { this.onload(); } catch (_) {} }, 0);
  }
  get src() { return this._src; }
  get complete() { return this.width > 0; }
  get naturalWidth() { return this.width; }
}

const sandbox = {
  console,
  Math,
  Date,
  JSON,
  performance: { now: () => Date.now() },
  innerWidth: VIEWPORT_WIDTH,
  innerHeight: VIEWPORT_HEIGHT,
  devicePixelRatio: DEVICE_PIXEL_RATIO,
  document: {
    documentElement: { clientWidth: VIEWPORT_WIDTH, clientHeight: VIEWPORT_HEIGHT, style: {} },
    getElementById: (id) => id === 'game' ? canvas : { textContent: '', style: {}, addEventListener() {} },
    createElement: (tag) => {
      if (tag === 'canvas') {
        const c = createCanvas(2, 2);
        c.style = {};
        return c;
      }
      return { style: {}, appendChild() {}, setAttribute() {}, addEventListener() {} };
    },
    addEventListener() {},
    removeEventListener() {}
  },
  localStorage: { getItem() { return null; }, setItem() {} },
  requestAnimationFrame: (cb) => { callbacks.push(cb); },
  cancelAnimationFrame() {},
  addEventListener() {},
  Image: LocalImage,
  navigator: { maxTouchPoints: 5 },
  AudioContext: function () { throw new Error('audio disabled in screenshot harness'); }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

for (const file of ['js/audio.js', 'js/world.js', 'js/build-info.js', 'js/runner-art.js', 'js/game.js']) {
  const full = path.join(ROOT, file);
  vm.runInNewContext(fs.readFileSync(full, 'utf8'), sandbox, { filename: file });
}

const game = sandbox.VRGame;
function frame(ms = 16) {
  const queue = callbacks;
  callbacks = [];
  now += ms;
  for (const cb of queue) cb(now);
}
function frames(count, ms = 16) {
  for (let i = 0; i < count; i++) frame(ms);
}
function capture(filename) {
  const full = path.join(OUT, filename);
  if (TABLET) {
    outputCtx.clearRect(0, 0, WIDTH, HEIGHT);
    outputCtx.imageSmoothingEnabled = true;
    outputCtx.drawImage(canvas, 0, 0, WIDTH, HEIGHT);
  }
  const renderCanvas = TABLET ? outputCanvas : canvas;
  fs.writeFileSync(full, renderCanvas.toBuffer('image/png'));
  const stat = fs.statSync(full);
  console.log(`${filename}: ${WIDTH}x${HEIGHT}, ${(stat.size / 1024 / 1024).toFixed(2)} MB`);
}
function placeOnRoad(x) {
  const p = game.player();
  const level = game.level();
  p.x = x;
  p.y = level.groundRow * TILE - p.h / 2 - 0.01;
  p.vx = 0;
  p.vy = 0;
  p.onGround = true;
  p.jumps = 0;
  p.invuln = 0;
  p.dodge = 0;
  p.dodgeCooldown = 0;
  p.dir = 1;
  p.fireCooldown = 0;
}
function clearRunOpening() {
  // The opening narration fades during the first nine seconds of an ordinary run.
  frames(610);
}
function settleCamera() {
  frames(90);
}
function assertExpectedOrientation() {
  if (game.touchLayout().landscape !== TABLET) {
    throw new Error(`capture viewport does not match expected ${ORIENTATION} orientation`);
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  // Let the real sprite sheets decode before taking any frame.
  frame(16);
  await new Promise((resolve) => setTimeout(resolve, 2600));
  frame(16);
  assertExpectedOrientation();

  // Optional menu image; keep it after gameplay in the console gallery.
  capture('06-menu.png');

  game.start();
  clearRunOpening();
  placeOnRoad(1260);
  settleCamera();
  capture('01-gameplay.png');

  // Move to the ash sector and capture its real shielded enemy with the shotgun.
  game.nextLevel();
  game.skipPreamble();
  frames(3);
  const ashLevel = game.level();
  const shielder = game.enemies().find((enemy) => enemy.type === 'shielder' && enemy.alive);
  if (!shielder) throw new Error('no shielder found for the ash-sector capture');
  placeOnRoad(shielder.x - 180);
  settleCamera();
  game.takeWeapon('shotgun');
  game.player().fireCooldown = 0;
  game.fire();
  frames(2);
  capture('02-wasteland.png');

  // Actual checkpoint dispensary, activated and opened through the game API.
  game.closeShop();
  const checkpoint = ashLevel.checkpoints[0];
  checkpoint.active = true;
  game.giveCredits(500);
  placeOnRoad(checkpoint.x);
  settleCamera();
  if (!game.openShop()) throw new Error('could not open the checkpoint shop for capture');
  frames(20);
  capture('03-checkpoint-shop.png');
  game.closeShop();

  // Boss fight: approach the tier-two road's actual Harvester arena.
  const bossFight = game.fights().find((fight) => fight.boss);
  if (!bossFight) throw new Error('no boss arena found for capture');
  placeOnRoad(bossFight.x - 300);
  settleCamera();
  const bossRunner = game.player();
  bossRunner.x = bossFight.x - 90;
  bossRunner.y = game.level().groundRow * TILE - bossRunner.h / 2 - 0.01;
  bossRunner.vx = 0;
  bossRunner.vy = 0;
  bossRunner.onGround = true;
  bossRunner.dir = 1;
  frames(84);
  if (!game.agents().some((agent) => agent.boss)) throw new Error('boss did not spawn for capture');
  capture('04-boss.png');

  // Load the final road directly through the game's tier transition, then frame
  // the real pier and scheduled boat before the loading scene begins.
  game.nextLevel();
  game.skipPreamble();
  frames(3);
  const finalLevel = game.level();
  placeOnRoad(finalLevel.finishX - 140);
  settleCamera();
  if (!game.boat()) throw new Error('final boat did not enter its scheduled window');
  capture('05-port.png');

  console.log(`RuStore ${DEVICE} capture complete. Output: ${WIDTH}x${HEIGHT}; CSS viewport: ${VIEWPORT_WIDTH}x${VIEWPORT_HEIGHT} at ${DEVICE_PIXEL_RATIO}x; ${ORIENTATION}; live game canvas.`);
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
