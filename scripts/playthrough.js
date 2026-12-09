#!/usr/bin/env node
/**
 * A full playthrough, played by a bot through the same inputs a player has.
 *
 * The smoke test asserts contracts; this asks a different question: can the run
 * be finished? It boots the real game in a VM with a real canvas and walks all
 * three roads on the keyboard -- no teleports, no god mode, no poking at the
 * level. It fights what the road puts in front of it, spends at the dispensary,
 * buys at the yard, boards the boat and reads the win screen. Milestones and
 * every hit taken are printed; the frames it passed can be written next to it.
 *
 *   node scripts/playthrough.js [--shots DIR] [--verbose]
 *
 * Exit code 0 means the bot reached "НА БОРТУ".
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const nac = require('@napi-rs/canvas');

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? argv[i + 1] : dflt;
};
const SHOTS = arg('shots', '');
const REPORT = arg('report', '');
// --start 2 walks straight to the third road's opening. The roads are independent
// (each one is its own level), so checking one road is checking one level; it is
// not a shortcut through the level, and god mode is still not used.
const START = Math.max(0, Math.min(2, Number(arg('start', '0')) | 0));
const VERBOSE = argv.includes('--verbose');
const MAX_FRAMES = 60 * 60 * 30;      // 30 game-minutes; a run that needs more is stuck

// --- the harness -----------------------------------------------------------
const canvas = nac.createCanvas(960, 540);
canvas.style = {};
canvas.addEventListener = () => {};
const listeners = new Map();
let pending = [];

class RealImage extends nac.Image {
  constructor() { super(); this._src = ''; }
  set src(v) {
    this._src = v;
    const base = String(v).split('?')[0];
    try { super.src = fs.readFileSync(path.isAbsolute(base) ? base : path.join(ROOT, base)); }
    catch (e) { /* optional art */ }
    if (this.onload) setTimeout(() => { try { this.onload(); } catch (e) {} }, 0);
  }
  get src() { return this._src; }
  get complete() { return this.width > 0; }
  get naturalWidth() { return this.width; }
}

const store = new Map();
const sandbox = {
  console, Math, Date, JSON, performance: { now: () => Date.now() },
  innerWidth: 960, innerHeight: 540, devicePixelRatio: 1,
  document: {
    documentElement: { clientWidth: 960, clientHeight: 540, style: {} },
    getElementById: (id) => (id === 'game' ? canvas : { textContent: '', style: {}, addEventListener() {} }),
    createElement: (t) => {
      if (t === 'canvas') { const c = nac.createCanvas(2, 2); c.style = {}; return c; }
      return { style: {}, appendChild() {}, setAttribute() {}, addEventListener() {} };
    },
    addEventListener() {}, removeEventListener() {}
  },
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v))
  },
  // The game paints in requestAnimationFrame. A headless run has to give it a
  // frame loop or the screen it checks is never drawn.
  requestAnimationFrame: (cb) => { pending.push(cb); },
  setInterval: () => 0, clearInterval: () => {},
  setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 0; },
  cancelAnimationFrame() {},
  addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
  removeEventListener() {},
  getComputedStyle: () => ({ getPropertyValue: () => '0px' }),
  Image: RealImage,
  navigator: { maxTouchPoints: 0 },
  AudioContext: function () { throw new Error('no audio in a headless run'); }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

for (const f of ['js/audio.js', 'js/world.js', 'js/build-info.js', 'js/runner-art.js', 'js/game.js']) {
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
}

let clock = 0;
const g = sandbox.VRGame;
const paint = (ms) => {
  const q = pending; pending = [];
  clock += ms;
  for (const cb of q) cb(clock);
};
paint(16);

// --- input, the way a keyboard does it -------------------------------------
const held = new Set();
function press(code, key) {
  for (const fn of listeners.get('keydown') || []) {
    fn({
      code, key: key || '', repeat: false,
      ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
      preventDefault() {}, stopPropagation() {}
    });
  }
}
function release(code) {
  for (const fn of listeners.get('keyup') || []) fn({ code, key: '', preventDefault() {}, stopPropagation() {} });
}
function hold(code, key) { if (!held.has(code)) { held.add(code); press(code, key); } }
function unhold(code) { if (held.has(code)) { held.delete(code); release(code); } }
function tap(code, key) { press(code, key); release(code); }

const transcript = [];
const log = (...a) => {
  const line = a.map((v) => (typeof v === 'string' ? v : String(v))).join(' ');
  transcript.push(line);
  console.log(...a);
};

function shoot(name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  paint(16);
  fs.writeFileSync(path.join(SHOTS, name + '.png'), canvas.toBuffer('image/png'));
}

// One frame of the game. Damage is logged where it happens -- a hit taken inside
// a helper's frames is still a hit, and a bot that only looks once a frame would
// blame the wrong moment for it.
let onDamage = null;
function frame(dt) {
  const p = g.player();
  const before = p ? { hp: p.hp, lives: g.lives(), x: p.x, y: p.y } : null;
  g.tick(dt || 1 / 60);
  if (before && p && (p.hp !== before.hp || g.lives() !== before.lives) && onDamage) {
    onDamage(before, { hp: p.hp, lives: g.lives() }, p);
  }
}

// --- geometry, read from the same tile grid the renderer draws --------------
const TILE = 48;
const GRAVITY = 2600;   // W.GRAVITY, read from js/world.js
// The SAME rule the game uses (solidAt in js/game.js): tiles 1, 2, 4 and 5 are
// ground you can stand on; 3 is spikes and 6 is decor. A "not empty" test here
// made the bot treat a bed of spikes as a floor and walk onto it eight times.
const SOLID_TILES = { 1: 1, 2: 1, 4: 1, 5: 1 };
const solid = (lv, tx, ty) =>
  tx >= 0 && tx < lv.width && ty >= 0 && ty < lv.rows &&
  SOLID_TILES[lv.tiles[ty * lv.width + tx]] === 1;
const tileCol = (p) => Math.floor((p.x + p.w * 0.5) / TILE);
const footRow = (p) => Math.round((p.y + p.h * 0.5) / TILE);   // the row of tile the feet stand on

// Is there road to walk on two tiles ahead? The level's own ground row is the
// road: a ledge above it is scenery to jump on only when it blocks the way.
function roadState(lv, p) {
  const col = tileCol(p);
  const feet = Math.floor((p.y + p.h * 0.5) / TILE);
  // The floor is at or BELOW the feet. A solid tile above the head is a ceiling,
  // not a surface -- reading it as one made the bot think it was standing on the
  // ledge overhead and then walk into the wall under it.
  const down = (tx) => {
    for (let ty = Math.max(0, feet); ty <= feet + 5 && ty < lv.rows; ty++) {
      if (solid(lv, tx, ty)) return ty;
    }
    return -1;
  };
  const here = down(col);
  let edgeAhead = false;
  if (here < 0) return 'air';
  // spikes on or just above the surface he is walking on
  for (let d = 0; d <= 2; d++) {
    for (let ty = here - 2; ty <= here; ty++) {
      if (lv.tiles[ty * lv.width + col + d] === 3) return 'spikes';
    }
  }
  for (let d = 1; d <= 2; d++) {
    const ahead = down(col + d);
    // A hole is only a hole when it is the NEXT column. Jumping at one two columns
    // early spends the jump on the approach and drops him into the far wall of it:
    // that is how he fell into the 2-wide shaft at col 135 eight times.
    if (ahead < 0) { if (d === 1) return 'hole'; edgeAhead = true; continue; }
    if (ahead > here + 1) return 'pit';            // nothing to land on at his level
    if (ahead < here) return 'block';              // the floor rises: climb it
    // The floor is level, but the head is not free: a low ledge sits on the road
    // and the only way past it is on top of it. The same is true of a ledge two
    // tiles up with a gap under it -- the crawlspace is wide enough for the body
    // and too low for a jump, so walking in is a trap, and the way on is over it.
    // A wall standing ON the road is a step to climb. A ledge one row higher is
    // NOT: the gap under it is a full tile and the body is 46 px, so the player
    // walks under it -- and a bot that jumps at it hits the ceiling and wedges,
    // which is what happened to him at x=4930 on the first road, twice a run.
    if (solid(lv, col + d, here - 1)) return 'block';
  }
  return edgeAhead ? 'edge' : 'road';
}

// Spikes inside the ground he is about to land on. Falling from the roofs is
// slow and wide: the columns that matter are the next handful, not the one
// under his boots.
function spikesInLanding(lv, p) {
  const col = tileCol(p);
  const reach = Math.max(3, Math.round(Math.abs(p.vx) * 0.35));
  for (let d = 0; d <= reach; d++) {
    for (let ty = 0; ty < lv.rows; ty++) {
      if (lv.tiles[ty * lv.width + col + d] !== 3) continue;
      // only spikes he could actually come down on: at or below his feet
      if (ty * TILE >= p.y + p.h * 0.5 - TILE) return true;
    }
  }
  return false;
}

// Would he land somewhere he cannot stand, or nowhere at all? Asked only while
// falling, and it is the whole reason the second jump exists.
function gapWidth(lv, p) {
  const col = tileCol(p);
  const feet = Math.floor((p.y + p.h * 0.5) / TILE);
  const down = (tx) => {
    for (let ty = Math.max(0, feet - 2); ty <= feet + 5 && ty < lv.rows; ty++) {
      if (solid(lv, tx, ty)) return ty;
    }
    return -1;
  };
  const here = down(col);
  let w = 0;
  while (w < 6 && down(col + 1 + w) < 0) w++;
  return { here, w };
}

// Nothing to land on below his feet, in his own column, all the way down. The
// plainest rule of the genre, and the one that was missing: a jump begun from a
// metre back does not clear a three-tile hole, and this is the frame to spend the
// second jump.
function overNothing(lv, p) {
  const tx = Math.floor((p.x + p.w * 0.5) / TILE);
  const start = Math.floor((p.y + p.h * 0.5) / TILE);
  for (let ty = start; ty < lv.rows; ty++) if (solid(lv, tx, ty)) return false;
  return true;
}

function fallingIntoPit(lv, p) {
  // The game's own physics, copied from moveBody: the hitbox is 28 x 46 about the
  // body's centre, the feet collide with the row they are in, and a landing is
  // solid only when BOTH columns the box covers are. Fly the descent forward -- the
  // bot runs while it does -- and report the first surface he would come down on.
  const halfW = p.w * 0.5;
  const halfH = p.h * 0.5;
  let x = p.x;
  let y = p.y + halfH;
  let vy = p.vy;
  for (let step = 1; step <= 50; step++) {
    vy += GRAVITY / 60;
    x += p.vx / 60;
    y += vy / 60;
    const ty = Math.floor(y / TILE);
    const tx0 = Math.floor((x - halfW) / TILE);
    const tx1 = Math.floor((x + halfW) / TILE);
    if (ty < 0 || ty >= lv.rows) continue;
    let hit = false;
    for (let tx = tx0; tx <= tx1; tx++) if (solid(lv, tx, ty)) hit = true;
    if (!hit) continue;
    // he touches this row: spikes standing in it, or on top of it, are a landing on
    // spikes, and a landing with no headroom is a landing into a wall
    for (let tx = tx0; tx <= tx1; tx++) {
      if (lv.tiles[ty * lv.width + tx] === 3) return true;
      if (ty > 0 && lv.tiles[(ty - 1) * lv.width + tx] === 3) return true;
    }
    for (let tx = tx0; tx <= tx1; tx++) {
      for (let up = ty - 1; up >= ty - 3; up--) if (solid(lv, tx, up)) return true;
    }
    return false;
  }
  return true;      // nothing under him within the screen: a fall into the dark
}

// Jumping, the way a thumb does it: down, hold through the climb, up at the top.
// A one-frame tap is a hop and clears nothing taller than itself, which is how
// the first version of this bot walked into the same 48 px ledge for a minute.
let jumpFramesLeft = 0;
const JUMP_FRAMES = 18;    // long enough for the climb a 48 px ledge needs
function hasLowCeilingAhead(lv, p) {
  if (!lv || !p) return false;
  const col = tileCol(p);
  const feet = Math.floor((p.y + p.h * 0.5) / TILE);
  // Only treat an overhead platform (3..4 tiles above feet) as a low ceiling
  // when there is NO wall/step in front of us at feet level (i.e. jumping a gap
  // under a bridge like L3 cols 55-57), never when trying to climb a block.
  for (let d = 1; d <= 2; d++) {
    if (solid(lv, col + d, feet - 1) || solid(lv, col + d, feet - 2)) return false;
  }
  for (let d = 0; d <= 2; d++) {
    if (solid(lv, col + d, feet - 4) || solid(lv, col + d, feet - 3)) return true;
  }
  return false;
}
function ceilingAbove(lv, p, px) {
  if (!lv || !p) return false;
  const headTy = Math.floor((p.y - p.h * 0.5 - (px || 44)) / TILE);
  const col0 = Math.floor((p.x - p.w * 0.5) / TILE);
  const col1 = Math.floor((p.x + p.w * 0.5 + 40) / TILE);
  for (let c = col0; c <= col1; c++) {
    if (solid(lv, c, headTy) || solid(lv, c, headTy + 1)) return true;
  }
  return false;
}
function pressJump(force, maxFrames) {
  if (jumpFramesLeft > 0 && !force) return false;
  // A force-press in the air is the SECOND jump: let go first for a frame, or
  // the key that is already down cannot register as a new press.
  if (force && jumpFramesLeft > 0) { unhold('Space'); }
  const lv = g.level();
  const p = g.player();
  const lowCeil = p && ((p.onGround && hasLowCeilingAhead(lv, p)) || (!p.onGround && ceilingAbove(lv, p, 84)));
  const cap = maxFrames || (lowCeil ? (force ? 3 : 4) : (force ? 10 : JUMP_FRAMES));
  jumpFramesLeft = cap;
  hold('Space', ' ');
  return true;
}
function tickJump() {
  if (jumpFramesLeft <= 0) return;
  const p = g.player();
  const lv = g.level();
  jumpFramesLeft--;
  let ceilingSoon = false;
  if (p && lv && p.vy < 0 && unstick <= 0) {
    const headTy = Math.floor((p.y - p.h * 0.5 - 24) / TILE);
    const col0 = Math.floor((p.x - p.w * 0.5) / TILE);
    const col1 = Math.floor((p.x + p.w * 0.5 + 12) / TILE);
    // Do not cut a block-climbing jump short unless we are actually jumping
    // forward under an overhanging bridge over a pit.
    if (solid(lv, col0, headTy) || (!solid(lv, col1, headTy + 3) && solid(lv, col1, headTy))) {
      ceilingSoon = true;
    }
  }
  // let go once he is clearly off the ground and on his way down, about to
  // touch a low ceiling, or when the hold has run out: a key left down cannot
  // be pressed again
  if (jumpFramesLeft === 0 || ceilingSoon || (!p.onGround && p.vy > 120)) {
    jumpFramesLeft = 0;
    unhold('Space');
  }
}

// --- the one mechanic the game is named after -------------------------------
// Shift is digital focus: hostile bullets crawl, the runner does not. It costs
// the focus bar, so it is held in bursts while something is incoming, and let go
// when the bar is low.
let focusing = false;
function manageFocus() {
  const p = g.player();
  if (!p) return;
  const incoming = g.bullets().some((b) => !b.friendly &&
    Math.abs(b.x - p.x) < 320 && Math.abs(b.y - p.y) < 160 &&
    Math.sign(b.vx) === Math.sign(p.x - b.x || 1));
  const close = g.enemies().some((e) => e.alive && e.type !== 'turret' &&
    Math.abs(e.x - p.x) < 150 && Math.abs((e.y || 0) - p.y) < 90);
  // A boss duel is exactly what the focus bar is for: its fan is faster than any
  // walk, and bullet time turns it into something a runner can step out of.
  // Do not burn focus while a boss/agent is still in its invulnerable intro.
  const duel = g.agents().some((a) => a.alive && a.state !== 'intro' && Math.abs(a.x - p.x) < 620);
  const want = (incoming || close || duel) && p.focus > 18;
  if (want && !focusing) { hold('ShiftLeft', 'Shift'); focusing = true; }
  else if (!want && focusing) { unhold('ShiftLeft'); focusing = false; }
}

// --- the reflex a player has and a bot has to be taught ---------------------
// Rounds travel at his body height, so going over them is the cheapest answer,
// and the dodge roll is the answer when the round is already at his feet.
function incomingRound(p, dist) {
  return g.bullets().some((b) => {
    if (b.friendly) return false;
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    if (Math.abs(dy) > 70) return false;
    if (Math.sign(b.vx) !== Math.sign(-dx || 1)) return false;   // going away
    return Math.abs(dx) < dist;
  });
}

function evade(p) {
  // Never jump over a round while he is in the air over a hazard: the dodge roll is
  // free (i-frames on the ground and off it) and a jump is not -- it spends the one
  // rescue he has left, and this is exactly how he fell onto the spikes at col 50.
  if (!incomingRound(p, 150)) return false;
  if (p.focus > 20 && !p.dodge) { hold('ArrowDown', 'ArrowDown'); tap('ShiftLeft', 'Shift'); focusing = false; unhold('ArrowDown'); return true; }
  if (p.onGround) return pressJump();
  return false;
}

// --- what the bot can see ---------------------------------------------------
// Walking is a direction the bot holds, like a thumb on the key.
function walkDir(dir) {
  if (dir > 0) { hold('ArrowRight'); unhold('ArrowLeft'); }
  else if (dir < 0) { hold('ArrowLeft'); unhold('ArrowRight'); }
  else { unhold('ArrowRight'); unhold('ArrowLeft'); }
}

const P = () => g.player();
const S = () => g.state();

const seen = new Set();
const milestone = (key, text) => {
  if (seen.has(key)) return;
  seen.add(key);
  log('  · ' + text);
};

// Is there a corridor of air from his chest to the target's? Same grid, same
// solidity: rounds stop on walls, and a bot that fires into a wall has stopped
// fighting without knowing it.
function lineClear(p, target) {
  const x0 = p.x, y0 = p.y, x1 = target.x, y1 = target.y || p.y;
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 24));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const tx = Math.floor((x0 + (x1 - x0) * t) / TILE);
    const ty = Math.floor((y0 + (y1 - y0) * t) / TILE);
    if (solid(g.level(), tx, ty)) return false;
  }
  return true;
}

// Sorted by how much trouble each one is RIGHT NOW: a thing on his floor and in
// his face first, a drone a storey up last. Nearest-in-x alone kept him shooting
// a harmless drone while a walker closed in.
const urgency = (p, e) => Math.abs(e.x - p.x) + Math.abs((e.y || 0) - p.y) * 1.6;
const nearestEnemy = (p, reach) => {
  let best = null;
  for (const e of g.enemies()) {
    if (!e.alive || e.type === 'agent') continue;
    const dx = e.x - p.x;
    if (dx < -80 || dx > reach) continue;
    const dy = (e.y || 0) - p.y;
    if (dy < -260 || dy > 140) continue;
    if (!best || urgency(p, e) < urgency(p, best)) best = e;
  }
  return best;
};

// Fire when the trigger is ready and there is something to fire at. The game
// works out the cadence: a bot that clears fireCooldown is not playing the game,
// it is editing it.
function shootAt(p, target) {
  p.dir = target.x >= p.x ? 1 : -1;
  // A round has to be able to reach it. Walking through a living turret and
  // firing at a drone two storeys up is how the bot lost the arena at x=7533:
  // the gun is a straight line, so aim only where the line is clear.
  if (!lineClear(p, target)) return false;
  // The cooldown is the gun's own clock. (`lastShot` is the record of the last
  // trigger pull, not a "busy" flag -- reading it kept the bot from ever firing
  // twice, which is why it stood there being eaten.)
  if ((p.fireCooldown || 0) > 0) return false;
  g.fire();
  return true;
}

// --- the two things that are not running ------------------------------------
// The dispensary: stop on a lit machine and buy what the run is short of.
// A machine he has finished with is not a place to turn round at: the pad is 70 px
// wide and a bot that steps back onto it would shop forever.
const shopEmpty = new Set();
let shopDoneAt = -1;
function useShop(p) {
  const cp = g.shopCp();
  if (!cp || shopEmpty.has(cp.idx)) return false;
  // The machine is a step you take: stop dead, let a frame pass, then E.
  for (let i = 0; i < 3; i++) {
    unhold('ArrowRight'); unhold('ArrowLeft');
    frame();
  }
  if (!g.shopCp()) return false;
  tap('KeyE', 'e');
  if (!g.shop()) return false;
  const before = g.credits();
  for (let i = 0; i < 8; i++) {
    const shop = g.shop();
    if (!shop) break;
    const can = (id) => shop.items.find((it) => it.id === id && it.cost <= shop.coins);
    const want = (p.hp <= 1 && can('med')) || (g.lives() < 1 && can('life')) ||
                 (p.ammo < 6 && can('ammo')) || (p.hp < p.maxHp && g.credits() >= 90 && can('med'));
    if (!want) break;
    tap('Digit' + (shop.items.indexOf(want) + 1), String(shop.items.indexOf(want) + 1));
    frame();
  }
  tap('KeyE', 'e');
  shopEmpty.add(cp.idx);
  shopDoneAt = cp.idx;
  milestone('shop' + cp.idx, 'dispensary: credits ' + before + ' → ' + g.credits() +
    ', bodies ' + g.lives() + ', hp ' + p.hp + '/' + p.maxHp);
  // off the pad, or the machine is under him on the next frame
  hold('ArrowRight');
  for (let i = 0; i < 14; i++) frame();
  return true;
}

// The yard: spend, then drive on to the next road.
function useYard() {
  const y = g.yard();
  if (!y) return false;
  log('  · yard ' + (y.level + 1) + ': credits ' + y.coins + ', bodies ' + g.lives());
  const pick = y.items.find((it) => it.id === 'life' && !it.full && it.cost <= y.coins) ||
               y.items.find((it) => it.id === 'hp' && !it.full && it.cost <= y.coins);
  if (pick) {
    tap('Digit' + (y.items.indexOf(pick) + 1), String(y.items.indexOf(pick) + 1));
    frame();
    log('    bought ' + pick.name + ' for ' + pick.cost);
  }
  tap('KeyE', 'e');
  frame();
  if (g.preamble()) { tap('Space', ' '); frame(); }
  return true;
}

function boardBoat() {
  const lo = g.loadout();
  if (!lo) return false;
  log('  · loading: ' + lo.rows.map((r) => (r.take ? '+' : '−') + r.name).join('  '));
  shoot('loadout');
  tap('KeyE', 'e');
  frame();
  return true;
}

// --- getting unstuck --------------------------------------------------------
// A bot will find the place a runner can wedge himself: under a ledge, against a
// step with a ceiling over it, in a pocket between two blocks. A player wriggles
// out -- backs off, jumps, walks in again -- so this does the same, and says so.
let unstick = 0;         // frames of a backing-off move still to play
let unstickDir = -1;
function startUnstick() {
  unstick = 70;
  unstickDir = -1;
  unhold('Space');
  jumpFramesLeft = 0;
}
function tickUnstick() {
  if (unstick <= 0) return false;
  unstick--;
  const p = g.player();
  // first back off, then jump straight up and step forward again
  if (unstick > 40) walkDir(unstickDir);
  else if (unstick > 30) { walkDir(0); if (p.onGround) pressJump(false, JUMP_FRAMES); }
  else walkDir(1);
  if (unstick === 0) { unhold('ArrowRight'); unhold('ArrowLeft'); }
  return true;
}

// --- the run ----------------------------------------------------------------
async function main() {
  await new Promise((r) => setTimeout(r, 2000));   // let the art decode
  paint(16);

  const build = sandbox.VRBuild || {};
  log('VAULT RUNNER — playthrough');
  log('  build ' + (build.version || '?') + ' code ' + (build.code || '?') + ', ' +
      sandbox.VRWorld.LEVELS + ' levels');

  onDamage = (before, now, p) => {
    const near = g.enemies().filter((e) => e.alive && Math.abs(e.x - before.x) < 420)
      .map((e) => e.type + '@' + Math.round(e.x - before.x) + ',' + Math.round((e.y || 0) - before.y));
    log('    DAMAGE x=' + Math.round(before.x) + ' y=' + Math.round(before.y) +
        ': hp ' + before.hp + '→' + now.hp + ', bodies ' + before.lives + '→' + now.lives +
        (near.length ? ' · near ' + near.join(' ') : ' · near nothing'));
  };

  tap('Enter', 'Enter');           // menu → run
  frame();
  if (g.preamble()) { tap('Space', ' '); frame(); }
  // --start N opens on the Nth road's own beginning. No god mode: the tier switch
  // is the game's own "next road", and from there the bot plays the level.
  for (let t = 0; t < START; t++) {
    g.nextLevel();
    for (let i = 0; i < 30; i++) frame();
    if (g.preamble()) { tap('Space', ' '); frame(); }
  }

  let pinned = 0, bestX = 0, jumps = 0, lastTier = -1, why = '';
  let agent = null, agentHp = -1, agentLastHit = 0, duelLastX = 0, duelPinned = 0;

  let loopFrames = 0;
  let lastX = 0, sameX = 0, deepX = 0, lastPursuit = null;
  for (let frames = 0; frames < MAX_FRAMES; frames++, loopFrames++) {
    tickJump();
    // The game is named after its one defensive move and the first version of
    // this bot never used it. Digital focus slows hostile rounds to bullet time;
    // a player holds it exactly when something is shooting at him.
    manageFocus();
    // Mid-wriggle: the unstick owns the keys until it is done.
    if (tickUnstick()) { frame(); continue; }
    // A round on its way to his chest is answered before anything else.
    if (S() === 'playing' && !g.yard() && evade(g.player())) { frame(); continue; }

    const st = S();
    if (st === 'menu') { tap('Enter', 'Enter'); frame(); continue; }
    if (st === 'gameover' || st === 'lost' || st === 'won') break;
    if (st === 'loadout') { boardBoat(); continue; }
    if (g.shop()) { tap('KeyE', 'e'); frame(); continue; }
    if (g.yard()) { useYard(); continue; }
    // The opening hand-off card covers the top half of the screen for nine
    // seconds while the road runs underneath it. Clear it: the bot has read it.
    if (g.preamble()) { tap('Space', ' '); frame(); continue; }

    const p = P();
    const lv = g.level();
    // A pursuit is a copy that catches him in the open: same fight, no arena.
    if (g.pursuit() && !lastPursuit) log('  · John has caught up in the open: a skirmish');
    lastPursuit = g.pursuit();
    if (g.tier() !== lastTier) {
      lastTier = g.tier();
      bestX = p.x; pinned = 0;
      log('  level ' + (lastTier + 1) + '/' + sandbox.VRWorld.LEVELS + ' — ' + g.levelName() +
          ' · boss: ' + (lv.bossName || 'нет'));
      shoot('level-' + (lastTier + 1));
    }

    // 1. a duel. John's copy is a wall across the road: face it, keep the rate,
    //    and walk in if the rounds are hitting scenery instead of him.
    //
    //    Not while falling into a shaft, though. The duel branch walks and fires
    //    and never looks at the ground, and a bot that opens the third road by
    //    dropping into the spike-capped crawlspace next to the spawn and then
    //    argues with a copy of itself for two minutes is the bot's bug, not the
    //    game's: the duel is a place, and a place has a floor.
    const activeAgent = g.agents().find((a) => a.alive);
    const duel = activeAgent && (p.onGround || (!overNothing(lv, p) && !spikesInLanding(lv, p)))
      ? activeAgent : null;
    if (duel) {
      if (duel !== agent) { agent = duel; agentHp = duel.hp; agentLastHit = frames; }
      if (duel.hp < agentHp) { agentHp = duel.hp; agentLastHit = frames; }
      const dx = duel.x - p.x;
      const adx = Math.abs(dx);
      const stalled = frames - agentLastHit;
      const want = stalled > 40 ? 80 : 200;
      const band = stalled > 40 ? 30 : 110;
      // Half a minute without a hit is not a duel any more: the rounds are going
      // somewhere else (a wall between them, a copy that mirrors his feet). A
      // player would close the distance and put the barrel against the chest, so
      // that is what he does -- and if THAT fails, the run is honestly stuck
      // rather than five game-minutes of standing still.
      // A step between them blocks every round: ammo goes out, the wall eats it,
      // the copy never loses a point, and the bot stands there for two minutes.
      // A player steps in or up until the barrel has a line, so that is the move.
      const clear = lineClear(p, duel);
      const pointBlank = stalled > 900 || !clear;
      const walking = pointBlank || adx > want || adx < want - band;
      if (pointBlank) { hold(dx > 0 ? 'ArrowRight' : 'ArrowLeft'); unhold(dx > 0 ? 'ArrowLeft' : 'ArrowRight'); }
      else if (adx > want) { hold(dx > 0 ? 'ArrowRight' : 'ArrowLeft'); unhold(dx > 0 ? 'ArrowLeft' : 'ArrowRight'); }
      else if (adx < want - band) { hold(dx > 0 ? 'ArrowLeft' : 'ArrowRight'); unhold(dx > 0 ? 'ArrowRight' : 'ArrowLeft'); }
      else { unhold('ArrowRight'); unhold('ArrowLeft'); }
      if (walking && Math.abs(p.x - duelLastX) < 0.8) duelPinned++; else duelPinned = 0;
      duelLastX = p.x;
      // If the boss is still in its invulnerable intro, or an escort add is
      // right on top of the player while the boss is across the arena, clear the
      // close threat instead of walking into it.
      const closeAdd = g.enemies().filter((e) => e.alive && e.x > p.x - 420 && e.x < p.x + 420 && lineClear(p, e))
        .sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0];
      const aimTarget = (duel.state === 'intro' && closeAdd) || (closeAdd && Math.abs(closeAdd.x - p.x) < 160 && adx > 140) ? closeAdd : duel;
      p.dir = (aimTarget.x - p.x) >= 0 ? 1 : -1;
      // Up and over when the copy is standing on a step above him or a wall
      // blocks the open-road pursuit; otherwise fire when clear or point-blank.
      const directCeil = lv && (solid(lv, Math.floor((p.x - p.w * 0.5) / TILE), Math.floor((p.y - p.h * 0.5 - 32) / TILE)) ||
        solid(lv, Math.floor((p.x + p.w * 0.5) / TILE), Math.floor((p.y - p.h * 0.5 - 32) / TILE)));
      if (!clear && directCeil && stalled > 120 && p.onGround) {
        startUnstick();
      } else if (((!clear && (duel.y || 0) < p.y - 40) || duelPinned > 8) && p.onGround) {
        if (pressJump()) { jumps++; duelPinned = 0; }
      }
      if ((aimTarget !== duel || clear || adx < 90) && p.fireCooldown <= 0) {
        if (aimTarget !== duel) shootAt(p, aimTarget);
        else g.fire();
      }
      if (VERBOSE && frames % 90 === 0) {
        log('    duel his-hp ' + duel.hp + '/' + duel.maxHp + ' state=' + duel.state +
            ' x=' + Math.round(duel.x) + ' mine=' + Math.round(p.x) + ' bullets=' + g.bullets().length);
      }
      // the dash is coming: go over it
      if ((duel.state === 'telegraph' || duel.state === 'windup') && p.onGround) { if (pressJump()) jumps++; }
      // Bullet time is a dodge roll too: SHIFT + DOWN gives i-frames through a
      // round, and a duel is a stream of them.
      const near = g.bullets().some((b) => !b.friendly && Math.abs(b.x - p.x) < 90 && Math.abs(b.y - p.y) < 60);
      if (near && p.focus > 25 && !p.dodge) { hold('ArrowDown', 'ArrowDown'); tap('ShiftLeft', 'Shift'); focusing = false; unhold('ArrowDown'); }
      if (VERBOSE && frames % 30 === 0) {
        log('    duel x=' + Math.round(p.x) + ' dx=' + Math.round(dx) + ' hp=' + p.hp +
            ' his=' + duel.hp + '/' + duel.maxHp + ' ' + duel.state + ' stalled=' + stalled +
            ' y=' + Math.round(p.y) + ' hisY=' + Math.round(duel.y || 0) + ' g=' + (p.onGround ? 1 : 0) +
            ' cd=' + (p.fireCooldown || 0).toFixed(2) + ' dir=' + p.dir + ' weapon=' + p.weapon +
            ' ammo=' + p.ammo + ' clear=' + lineClear(p, duel) + ' state=' + S());
      }
      milestone('agent' + lastTier + duel.kind, 'duel: ' + (duel.boss || duel.kind) +
        ' (' + duel.hp + ' hp) at x=' + Math.round(duel.x));
      shoot('duel-' + (lastTier + 1));
      frame();
      pinned = 0;
      continue;
    }
    agent = null;

    // 2. the dispensary, if he is standing on one
    // `useShop` answers false for a machine he has already emptied: standing on a
    // used one is not a reason to stop playing, it is a reason to walk on.
    const usedPad = (() => {
      const cp = g.shopCp();
      if (!cp) return null;
      return shopEmpty.has(cp.idx) ? cp : null;
    })();
    if (g.shopCp() && useShop(p)) continue;


    // 3. the road.
    //
    //    Survival first, aim second. Spikes and holes are jumped on sight, and a
    //    fall that is heading for either is answered with the second jump -- the
    //    one reflex a platformer teaches. Only then does the bot decide what to
    //    shoot and where to walk, because a bot that reasons about a walker while
    //    falling onto a bed of spikes has its priorities in the wrong order.
    const road = roadState(lv, p);
    const target = nearestEnemy(p, 520);
    let handled = false;

    // A fall is a state, not an event: it lasts thirty frames, and a bot that
    // answers it on the first frame of a drop it can walk out of wastes the one
    // second jump it has. So the ground rule (jump at spikes and holes on sight)
    // and the rescue (jump out of a fall that is going nowhere good) are separate,
    // and the rescue fires on the frame the fall is known to be bad.
    const lowCeilAir = !p.onGround && ceilingAbove(lv, p, 56);
    if (p.onGround && (road === 'spikes' || road === 'hole')) {
      // Under a low ceiling before a pit (L3 col 54->55), wait until the edge
      // of the tile instead of jumping early into the pit's far wall.
      if (!(road === 'hole' && hasLowCeilingAhead(lv, p) && p.x < (tileCol(p) + 1) * TILE - 18)) {
        if (pressJump()) jumps++;
        handled = true;
      }
    } else if (!p.onGround && p.jumps < 2 && p.vy > 80 && p.y > (lowCeilAir ? 410 : 360) &&
               (fallingIntoPit(lv, p) || (p.y > 395 && overNothing(lv, p)))) {
      if (pressJump(true)) jumps++;
      handled = true;
    }

    if (!handled) {
      if (target) {
        const dx = target.x - p.x;
        const dy = (target.y || 0) - p.y;
        // On his own surface, not "within 110 px": a walker one storey below is
        // read as far away and the bot used to walk off the roof to shoot it.
        const sameLevel = Math.abs(dy) < 70 && p.onGround;
        why = 'target ' + target.type + ' dx=' + Math.round(dx) + ' dy=' + Math.round(dy) +
          ' clear=' + lineClear(p, target) + ' held=' + [...held].join(',');
        if (sameLevel && Math.abs(dx) < 240 && road !== 'hole' && road !== 'edge' && road !== 'pit') walkDir(0);
        else walkDir(1);
        // Standing still to shoot something the rounds cannot reach is how a run
        // stalls at one tile for a game-hour (the hound at x=1795 looks straight
        // at him through a step). If the line is blocked, walk: the road is the
        // only way to get an angle. Stop-and-shoot only pays when the line is clear.
        if (!lineClear(p, target)) walkDir(1);
        shootAt(p, target);
        if (sameLevel && Math.abs(dx) < 80 && p.focus > 25 && !p.dodge) {
          hold('ArrowDown', 'ArrowDown'); tap('ShiftLeft', 'Shift'); focusing = false; unhold('ArrowDown');
        }
      } else {
        walkDir(1);
        if (p.onGround && (road === 'block' || road === 'pit')) {
          if (pressJump()) jumps++;
        } else if (!p.onGround && p.jumps < 2 && p.vy > 80 && p.y > (lowCeilAir ? 410 : 360) && fallingIntoPit(lv, p)) {
          if (pressJump(true)) jumps++;
        }
      }
    }

    // A CEILING over his head stops a jump before it starts: the second body is
    // spawned under a low ledge on some roads, and the honest answer is to walk
    // out from under it first. Jumping is what a player would try, and it fails
    // for the same reason here.
    const headTy = Math.floor((p.y - p.h * 0.5) / TILE);
    const ceiling = solid(lv, tileCol(p), headTy) || solid(lv, tileCol(p), headTy - 1);
    // Below the deep point he already reached, a ceiling means he is in the
    // crawlspace under a ledge and should back out. Above it, he is simply
    // walking on under an overhang, which is what a player does.
    if (ceiling && p.onGround && p.x < deepX - 60) {
      walkDir(-1);
      frame();
      continue;
    }

    // A block in the road stops him: the key is held and the body does not move.
    // Velocity is the wrong thing to watch -- a runner pushed against a wall keeps
    // his run speed and loses the step -- so this counts FRAMES WITHOUT PROGRESS,
    // and jumping is the answer, exactly as it is for a player.
    if (p.x > bestX + 3) { bestX = p.x; pinned = 0; } else pinned++;
    if (pinned > 6 && p.onGround && pressJump()) { jumps++; pinned = 0; }

    if (VERBOSE && frames % 60 === 0) {
      log('    road x=' + Math.round(p.x) + ' y=' + Math.round(p.y) + ' hp=' + p.hp +
          ' bodies=' + g.lives() + ' ammo=' + p.ammo + ' ' + road);
    }

    // Wedged: back off and try again, the way a player wriggles out. Only if that
    // fails for a long time is the bot actually stuck and worth reporting.
    if (p.x > deepX + 3) deepX = p.x;
    if (Math.abs(p.x - lastX) < 1) sameX++; else { sameX = 0; lastX = p.x; }
    if (sameX === 45 && unstick <= 0) {
      log('    wedged at x=' + Math.round(p.x) + ' y=' + Math.round(p.y) + ' (road=' + road +
          ', held=' + [...held].join(',') + ') — backing off');
      startUnstick();
    }
    if (sameX > 600) {
      log('  STUCK at x=' + Math.round(p.x) + ' y=' + Math.round(p.y) + ' on level ' +
          (g.tier() + 1) + ' — road=' + road + ', held=' + [...held].join(','));
      unhold('ArrowRight'); unhold('ArrowLeft'); unhold('Space');
      shoot('stuck');
      log('  RESULT: the bot is stuck');
      return 2;
    }

    frame();
    // A heartbeat, always on: a run that ends at the frame cap has to say where it
    // spent the time, and the last line of the log is the place it stood.
    if (frames % 600 === 0) {
      log('  ... t=' + frames + ' x=' + Math.round(p.x) + ' hp=' + p.hp + ' bodies=' + g.lives() +
          ' level ' + (g.tier() + 1) + ' why=' + why);
    }
    if (VERBOSE && (frames % 120 === 0 || (p.x > 2450 && p.x < 2800 && g.tier() === 2))) {
      log('    t=' + frames + ' x=' + Math.round(p.x) + ' y=' + Math.round(p.y) +
          ' vx=' + Math.round(p.vx) + ' g=' + (p.onGround ? 1 : 0) + ' pinned=' + pinned +
          ' road=' + road + ' held=' + [...held].join(',') + ' jumps=' + p.jumps + ' why=' + why);
    }
  }

  unhold('ArrowRight'); unhold('ArrowLeft'); unhold('Space');
  for (let i = 0; i < 4; i++) paint(16);

  const st = S();
  const p = P();
  log('  end after ' + loopFrames + ' frames: ' + st + ' at x=' + Math.round(p.x) + ', score ' + g.score() +
      ', level ' + (g.tier() + 1) + '/' + sandbox.VRWorld.LEVELS +
      ', hp ' + p.hp + ', bodies ' + g.lives());
  shoot('final-' + st);

  if (REPORT) {
    fs.mkdirSync(path.dirname(path.resolve(REPORT)), { recursive: true });
    fs.writeFileSync(REPORT, transcript.join('\n') + '\n');
  }
  if (st !== 'won') {
    log('  RESULT: the run ended as ' + st);
    return 3;
  }
  const lo = g.loadout();
  log('  aboard: bodies ' + g.lives() + ', credits ' + g.credits() + ', weapon ' + p.weapon);
  log('  left on the quay: ' + (lo && lo.done ? JSON.stringify(lo.done) : 'n/a'));
  log('  RESULT: the run is finished');
  return 0;
}

main().then((c) => process.exit(c)).catch((e) => { console.error(e); process.exit(1); });
