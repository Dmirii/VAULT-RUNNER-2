#!/usr/bin/env node
/**
 * Headless smoke test for VAULT RUNNER II: NEON PROTOCOL.
 *
 * Loads js/audio.js, js/world.js and js/game.js in a Node VM with a fake
 * canvas/DOM. Tests the platformer loop: movement, double jump, focus,
 * Matrix dodge, bullets, enemies, checkpoints and level completion.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

function makeContext2d() {
  const gradient = { addColorStop() {} };
  const base = {
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1,
    globalCompositeOperation: 'source-over', imageSmoothingEnabled: true,
    font: '', textAlign: 'left', textBaseline: 'alphabetic',
    shadowColor: 'transparent', shadowBlur: 0, lineCap: 'butt', lineJoin: 'miter',
    createLinearGradient() { return gradient; },
    createRadialGradient() { return gradient; },
    measureText(t) { return { width: String(t).length * 8 }; }
  };
  return new Proxy(base, {
    get(t, k) {
      if (k in t) return t[k];
      return function () {};
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

// A canvas context that knows when the code leaves it transformed. Every draw
// call in the game is expected to restore what it saves; a single unbalanced
// restore unwinds the world draw and the whole frame is painted at a shifted
// origin -- the left of the screen goes black, the HUD slides, the location card
// never shows up. That is invisible to a headless run that never calls draw(),
// so the smoke test renders real frames on a counting context.
function makeBalanceContext2d() {
  const inner = makeContext2d();
  const state = { depth: 0, max: 0, underflows: [] };
  // The headless context has no matrix of its own, so the balance context keeps
  // one: save/restore snapshot it, the transform calls move it, and a test can
  // ask what the frame left behind. Only the affine part matters here.
  const identity = () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  let m = identity();
  const stackM = [];
  const mul = (n) => {
    const r = {};
    r.a = m.a * n.a + m.c * n.b;
    r.b = m.b * n.a + m.d * n.b;
    r.c = m.a * n.c + m.c * n.d;
    r.d = m.b * n.c + m.d * n.d;
    r.e = m.a * n.e + m.c * n.f + m.e;
    r.f = m.b * n.e + m.d * n.f + m.f;
    m = r;
  };
  const set = (n) => { m = { a: n.a, b: n.b, c: n.c, d: n.d, e: n.e, f: n.f }; };
  const where = () => {
    const line = (new Error().stack || '').split('\n').filter(l => l.indexOf('test-game.js') < 0)[1] || '';
    return line.trim().replace(/^at /, '');
  };
  const proxied = new Proxy(inner, {
    get(t, k) {
      if (k === '__state') return state;
      if (k === 'getTransform') return function () { return { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f }; };
      if (k === 'setTransform') return function (a, b, c, d, e, f) {
        if (typeof a === 'object') set(a); else set({ a: a, b: b, c: c, d: d, e: e, f: f });
        t.setTransform(a, b, c, d, e, f);
      };
      if (k === 'translate') return function (x, y) { mul({ a: 1, b: 0, c: 0, d: 1, e: x || 0, f: y || 0 }); if (t.translate) t.translate(x, y); };
      if (k === 'scale') return function (x, y) { mul({ a: x, b: 0, c: 0, d: y === undefined ? x : y, e: 0, f: 0 }); if (t.scale) t.scale(x, y); };
      if (k === 'rotate') return function (r) {
        mul({ a: Math.cos(r), b: Math.sin(r), c: -Math.sin(r), d: Math.cos(r), e: 0, f: 0 });
        if (t.rotate) t.rotate(r);
      };
      // A real canvas restores the whole drawing state on restore(), not just
      // the matrix: alpha, blend mode, styles. The headless stub has no state of
      // its own, so the balance context keeps the ones the frame must hand back.
      if (k === 'save') return function () {
        state.depth++;
        if (state.depth > state.max) state.max = state.depth;
        stackM.push({ m: m, alpha: t.globalAlpha, gco: t.globalCompositeOperation });
        t.save();
      };
      if (k === 'restore') return function () {
        state.depth--;
        if (state.depth < 0) { state.underflows.push(where()); state.depth = 0; }
        const top = stackM.length ? stackM.pop() : { m: identity(), alpha: 1, gco: 'source-over' };
        m = top.m;
        t.globalAlpha = top.alpha;
        t.globalCompositeOperation = top.gco;
        t.restore();
      };
      const v = t[k];
      return typeof v === 'function' ? v.bind(t) : v;
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  return proxied;
}

function makeSandbox(sharedStore) {
  const store = sharedStore || new Map();
  const listeners = new Map();
  const balance = makeBalanceContext2d();
  const canvasListeners = new Map();
  const canvas = {
    width: 0, height: 0, style: {},
    getContext() { return balance; },
    __balance: balance.__state,
    // The CSS box follows the window, like a canvas that fills the viewport: a
    // pointer at (x, y) is a pointer at (x, y), not at a scaled-up version.
    getBoundingClientRect() {
      const w = sandbox.innerWidth || 960;
      const h = sandbox.innerHeight || 540;
      return { left: 0, top: 0, width: w, height: h };
    },
    // Recorded, not ignored: the phone controls are pointer events, so a test
    // that wants to press a button has to be able to reach the handler.
    addEventListener(type, fn) {
      if (!canvasListeners.has(type)) canvasListeners.set(type, []);
      canvasListeners.get(type).push(fn);
    },
    removeEventListener() {},
    setPointerCapture() {},
    pointer(type, x, y, id) {
      const ev = {
        clientX: x, clientY: y, pointerId: id || 1,
        preventDefault() {}, stopPropagation() {}
      };
      for (const fn of canvasListeners.get(type) || []) fn(ev);
      return ev;
    }
  };
  const sandbox = {
    console, Math, Date, JSON, parseInt, parseFloat, isNaN,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => Date.now() },
    // The frame loop schedules itself; keep the callback so a test can paint
    // real frames instead of only ticking the simulation.
    requestAnimationFrame(cb) { sandbox.__frame = cb; return 1; },
    cancelAnimationFrame() {},
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      key: (i) => Array.from(store.keys())[i] || null,
      get length() { return store.size; }
    },
    navigator: { userAgent: 'node-headless', maxTouchPoints: 0 },
    document: {
      hidden: false,
      documentElement: { clientWidth: 960, clientHeight: 540, style: {} },
      getElementById(id) {
        if (id === 'game') return canvas;
        return { width: 112, height: 112, style: {}, getContext: makeContext2d, addEventListener() {}, removeEventListener() {} };
      },
      createElement() {
        const c = {
          width: 16, height: 16, style: {},
          getContext: makeContext2d,
          addEventListener() {}, removeEventListener() {}
        };
        return c;
      },
      addEventListener() {}, removeEventListener() {}
    },
    innerWidth: 960, innerHeight: 540, devicePixelRatio: 1,
    getComputedStyle: () => ({ getPropertyValue: () => '0px' })
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  // The counting context and the real canvas, so the render check can look at
  // the state the game actually left behind.
  sandbox.__canvasBalance = balance.__state;
  sandbox.__canvasBalance.ctx = canvas.getContext('2d');
  sandbox.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  sandbox.removeEventListener = () => {};
  sandbox.__listeners = listeners;
  return sandbox;
}

function load(file, sandbox) {
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox, { filename: file });
}

// The run is three levels now: a test that is about the ENDING has to reach the
// last one first. This walks there the way a player does -- through the yard
// shop of each level, which is the only door between roads.
function toFinal(game, sandbox) {
  game.start();
  if (game.preamble()) game.skipPreamble();
  for (let q = 0; q < sandbox.VRWorld.LEVELS - 1; q++) {
    const p = game.player();
    p.invuln = 1e9;
    // god mode opens the gate after the boss: this helper is about the ENDING,
    // not about winning three duels first
    if (!game.god()) for (const ch of 'iddqd') game.typeWord(ch);
    // A teleport is not a walk: the level's own update has to see him arrive,
    // so he is not moved again between the two frames.
    p.x = game.level().finishX + 12;
    p.y = (game.level().groundRow - 1) * 48;
    for (let f = 0; f < 4 && !game.yard(); f++) game.tick(1 / 60);
    assert(game.yard(), 'the end of level ' + (q + 1) + ' opens the yard');
    game.leaveYard();
    // the arrival card of the new level holds the world: skip it, or the tester
    // is standing still inside a card and blames the level for it
    if (game.preamble()) game.skipPreamble();
  }
  return game.player();
}

function boot(sharedStore) {
  const sb = makeSandbox(sharedStore);
  load('js/audio.js', sb);
  load('js/world.js', sb);
  load('js/build-info.js', sb);
  load('js/runner-art.js', sb);
  load('js/game.js', sb);
  return sb;
}

function main() {
  const sandbox = boot();

  const game = sandbox.VRGame;
  assert(game, 'VRGame debug handle exposed');
  assert.strictEqual(game.state(), 'menu');

  const level = game.level();
  assert(level.width > 100, 'level is long');
  assert(level.enemies.length > 5, 'level has enemies');
  assert(level.collectibles.length > 20, 'level has collectibles');
  assert(level.checkpoints.length >= 2, 'level has checkpoints');
  assert(level.finishX > level.spawnX, 'finish is ahead of spawn');

  // Atmosphere: three sectors, depth-layered decor, valid palette data.
  assert(Array.isArray(level.decor) && level.decor.length > 250, 'rich depth decor');
  // An update wipes the old build's state: a record from an older version must
  // not stand, and nothing may survive from the previous run.
  {
    // A fresh storage with an old save in it, then a fresh boot on top of it:
    // this is exactly what a page update does in the browser.
    const disk = new Map();
    const stamp = (sandbox.VRBuild && (sandbox.VRBuild.version || sandbox.VRBuild.code)) || 'dev';
    const mine = 'vaultRunner.state.' + stamp + '.best';
    disk.set('vaultRunner.protocol.best.v1', '999');       // the old key format
    disk.set('vaultRunner.state.0.0.1.best', '5000');      // an older build
    disk.set('someOtherApp.setting', '1');                 // not ours, leave it
    disk.set(mine, '77');
    const fresh = boot(disk);
    const store = disk;
    assert.strictEqual(fresh.VRGame.best(), 77, 'the current build keeps its own record');
    assert(!store.has('vaultRunner.protocol.best.v1'), 'an old save key is wiped on update');
    assert(!store.has('vaultRunner.state.0.0.1.best'), 'another build\'s state is wiped');
    assert(store.has('someOtherApp.setting'), 'foreign keys are left alone');
    assert(store.has(mine), 'the current build\'s state survives');
    store.delete('someOtherApp.setting');
    store.delete(mine);
  }

  const sectors = sandbox.VRWorld.SECTORS;
  assert(sectors.length === 3, 'three atmosphere sectors');
  // One gas per chapter: the sectors are places, and no other chapter's gas name
  // may leak into this build as a sector label.
  const parts = sandbox.VRWorld.PARTS;
  assert(Array.isArray(parts) && parts.length === 3, 'three parts listed');
  assert.strictEqual(parts[1].gas, 'NEON', 'part II is NEON');
  const otherGases = parts.filter((p, i) => i !== 1).map(p => p.gas);
  for (const sec of sectors) {
    for (const gas of otherGases) {
      assert(sec.name.indexOf(gas) < 0, 'sector is not named after another part\'s gas: ' + sec.name);
    }
  }
  // The banners are Russian, the part gas is written in Latin in the HUD, so the
  // opening sector spells it in Cyrillic -- it still names the gas this part is.
  assert(/НЕОН/.test(sectors[0].name), 'the opening sector still names the part gas');
  // The whole-run map still walks all three places, because the debug handle and
  // the tools look at the run end to end; a LEVEL is one of them.
  const VRW = sandbox.VRWorld;
  const LT = VRW.LEVEL_TILES;
  assert.strictEqual(VRW.sectorIndexAtTile(0), 0);
  assert.strictEqual(VRW.sectorIndexAtTile(LT + 2), 1);
  assert.strictEqual(VRW.sectorIndexAtTile(LT * 2 + 2), 2);
  assert.strictEqual(LT, 190, 'a level is 190 tiles of road (~9100 px)');
  assert.strictEqual(VRW.LEVELS, 3, 'three levels, one per sector');
  const layers = new Set(level.decor.map(d => d.layer));
  assert(layers.has(0) && layers.has(1) && layers.has(2) && layers.has(3), 'background/foreground layers');
  assert(level.decor.some(d => d.z < 0), 'foreground is in front of the play plane');
  for (const d of level.decor) {
    assert(d.w > 0 && d.h > 0 && Number.isFinite(d.z), 'decor dimensions valid');
    assert(sectors.some(s => s.id === d.sector), 'decor sector valid');
  }
  // Buildings and ruins receive a top-left point, but near-road props and the
  // foreground silhouettes are drawn upward from the projected floor/depth
  // plane. Passing topY to their base-anchored routines floated them by h.
  {
    const src = fs.readFileSync(path.join(ROOT, 'js/game.js'), 'utf8');
    const decor = src.slice(src.indexOf('function drawDecorLayer('), src.indexOf('function drawBuilding('));
    assert(/const baseY = proj\.y;/.test(decor), 'decor keeps the projected ground line');
    assert(/drawProp\(d, x, baseY, w, h, proj, sec\)/.test(decor), 'road props sit on their projected base');
    assert(/drawForeground\(d, x, baseY, w, h, proj, sec\)/.test(decor), 'foreground decor sits on its depth plane');
    assert(/drawBuilding\(d, x, topY, w, h, proj, sec\)/.test(decor) &&
      /drawRuin\(d, x, topY, w, h, proj, sec\)/.test(decor), 'background silhouettes keep top-left anchors');
  }

  // Tutorial runway must stay free of hostile spawns.
  for (const e of level.enemies) {
    assert(e.x >= 20 * 48, 'no enemy can hit the spawn/tutorial runway');
  }

  // Spikes must be fair: never in the intro, never over a gap and never
  // hidden under a low overhang.
  const W = level.width;
  const R = level.rows;
  const G = level.groundRow;
  const tile = (tx, ty) => (tx < 0 || tx >= W || ty < 0 || ty >= R ? 0 : level.tiles[ty * W + tx]);
  for (let tx = 0; tx < W; tx++) {
    for (let ty = 0; ty < R; ty++) {
      if (tile(tx, ty) !== 3) continue;
      assert(tx >= 20, 'no spikes in the intro');
      for (let dx = -2; dx <= 2; dx++) assert(tile(tx + dx, G) !== 0, 'spikes stand on ground');
      for (let yy = G - 4; yy < G - 1; yy++) {
        for (let dx = -1; dx <= 1; dx++) assert(tile(tx + dx, yy) === 0, 'spikes have headroom');
      }
    }
  }

  // --- a level is one place, and its borders are gone ---------------------
  // The three sectors used to share one road, so the generator had to carve a
  // flat threshold wherever the road changed its name. A level IS a sector now:
  // there is no line in the middle of a road to walk over, only the yard at the
  // end of it. What has to hold is that every level is its own place, end to
  // end, and that its last stretch is walkable road (the run into the yard).
  {
    const VRW2 = sandbox.VRWorld;
    const perLevel = [0, 1, 2].map(t => VRW2.buildLevelAt(0xC0FFEE + t, t));
    for (let t = 0; t < perLevel.length; t++) {
      const lv = perLevel[t];
      assert.strictEqual(lv.tier, t, 'a level knows its place in the run');
      assert(lv.isFinal === (t === 2), 'only the last level ends at the port');
      assert(lv.finishX < lv.width * lv.tile, 'the finish is inside the level');
      assert(lv.enemies.length > 3, 'level ' + t + ' has something to fight');
      assert(lv.collectibles.length > 15, 'level ' + t + ' has loot on it');
      assert(lv.agentFights.length === 1 && lv.agentFights[0].boss, 'level ' + t + ' ends on exactly one boss');
      // the road exists right up to the yard: the last ten tiles are solid, so
      // the level cannot end over a pit the runner has to leap into the finish
      const row = lv.groundRow;
      const endTile = Math.floor(lv.finishX / lv.tile);
      for (let tx = endTile - 10; tx < endTile; tx++) {
        assert(lv.tiles[row * lv.width + tx] !== 0, 'the road reaches the end of level ' + t);
      }
    }
    // Taller difficulty, spent in all three ways at once.
    const d = VRW2.DIFFICULTY;
    assert(d[0].rate < d[1].rate && d[1].rate < d[2].rate, 'later levels spawn more');
    assert(d[0].hp < d[1].hp && d[1].hp < d[2].hp, 'later levels are tougher');
    assert(d[0].aid > d[1].aid && d[1].aid > d[2].aid, 'later levels hand out less');
    assert.strictEqual(perLevel[0].checkpoints.length, 2, 'a level has its own checkpoints');
  }

  // Start and basic physics.
  game.start();
  assert.strictEqual(game.state(), 'playing');
  const p = game.player();
  assert.strictEqual(p.hp, 3);
  assert.strictEqual(p.maxJumps, 2);
  const startY = p.y;
  for (let i = 0; i < 60; i++) game.tick(1 / 60);
  assert(p.onGround, 'player lands on the ground');
  assert(p.y > startY, 'player fell under gravity');
  assert(Math.abs(p.y - level.spawnY) < 200, 'player stays near spawn');

  // Crouch and stand back up on open ground. The floor under the runner must
  // never count as a ceiling, otherwise the taller body is judged blocked and
  // the hero stays stuck in the duck pose forever.
  const keys = sandbox.VRGame.touch();
  const standY = p.y;
  keys.down = true;
  for (let i = 0; i < 6; i++) game.tick(1 / 60);
  assert.strictEqual(p.ducking, true, 'down input crouches');
  const duckFeet = p.y + p.h / 2;
  assert(Math.abs(duckFeet - (standY + 23)) < 1.5, 'crouch keeps the feet on the ground');
  keys.down = false;
  for (let i = 0; i < 12; i++) game.tick(1 / 60);
  assert.strictEqual(p.ducking, false, 'runner stands up on open ground');
  assert.strictEqual(p.h, 46, 'standing hitbox restored');
  assert(Math.abs(p.y - standY) < 1.5, 'standing restores the original body position');

  // Double jump.
  p.jumps = 0;
  p.jumpBuffer = 0.1;
  game.tick(1 / 60);
  assert(p.vy < 0, 'first jump');
  p.jumpBuffer = 0.1;
  game.tick(1 / 60);
  assert(p.vy < 0, 'second jump');
  assert(p.jumps === 2, 'two jumps used');

  // Matrix focus drains and slows.
  p.focus = 100;
  game.matrixOn();
  assert.strictEqual(p.matrix, true, 'matrix enabled');
  assert.strictEqual(sandbox.VRAudio.isMatrix(), true, 'audio matrix state');
  for (let i = 0; i < 30; i++) game.tick(1 / 60);
  assert(p.focus < 100, 'focus drains while active');
  game.matrixOff();
  assert.strictEqual(p.matrix, false, 'matrix disabled');

  // Dodge: cooldown, cost and afterimages.
  p.focus = 100;
  p.dodgeCooldown = 0;
  game.dodge();
  assert(p.focus <= 78, 'dodge costs focus');
  assert(p.dodge > 0, 'dodge window active');
  assert(p.dodgeCooldown > 0, 'dodge cooldown set');

  // Fire and bullet lifecycle.
  p.fireCooldown = 0;
  const before = game.bullets().length;
  game.fire();
  assert(game.bullets().length === before + 1, 'blaster spawns a bullet');
  assert(game.bullets()[game.bullets().length - 1].friendly, 'bullet is friendly');

  // Matrix slows hostile bullets to bullet-time.
  p.focus = 100;
  p.dodge = 0;
  p.dodgeCooldown = 10;
  game.matrixOn();
  assert.strictEqual(p.matrix, true, 'matrix on with dodge cooldown');
  game.bullets().push({ x: 600, y: 300, vx: 100, vy: 0, r: 5, friendly: false, life: 2, color: '#ff4d5a' });
  const slowBullet = game.bullets()[game.bullets().length - 1];
  let bx = slowBullet.x;
  game.tick(1 / 60);
  const slowDx = slowBullet.x - bx;
  game.matrixOff();
  game.bullets().push({ x: 600, y: 300, vx: 100, vy: 0, r: 5, friendly: false, life: 2, color: '#ff4d5a' });
  const fastBullet = game.bullets()[game.bullets().length - 1];
  bx = fastBullet.x;
  game.tick(1 / 60);
  const fastDx = fastBullet.x - bx;
  assert(slowDx < fastDx * 0.5, 'matrix slows bullets to bullet-time');

  // Dodge grants i-frames against bullets.
  p.focus = 100;
  p.dodge = 0;
  p.dodgeCooldown = 0;
  p.invuln = 0;
  p.hp = 3;
  game.bullets().push({ x: p.x + 24, y: p.y, vx: -260, vy: 0, r: 5, friendly: false, life: 2, color: '#ff4d5a' });
  game.dodge();
  game.tick(1 / 60);
  assert.strictEqual(p.hp, 3, 'dodge avoids bullet damage');

  // Enemy collision without dodge hurts; with dodge it does not.
  const hpBefore = p.hp;
  p.invuln = 0;
  p.vx = 0;
  p.vy = 0;
  const enemy = sandbox.VRWorld.makeEnemy({ type: 'walker', x: p.x, y: p.y, dir: 1 });
  enemy.x = p.x;
  enemy.y = p.y;
  game.enemies().push(enemy);
  game.tick(1 / 60);
  assert(p.hp < hpBefore || game.state() === 'gameover', 'contact damages player');

  // A checkpoint is a machine that stands on the road. The record's y is the
  // authored lane, and at the first machine that lane is a ledge above the road:
  // drawing from it hung the capsule in the air with its base plate floating, and
  // the runner walked through it. Every machine must sit its base on the floor
  // under its own column -- which is the TOP of the ground block, not the first
  // solid pixel found scanning down from the sky (that is a ceiling).
  {
    const solidAtTile = (tx, ty) => {
      const t = level.tiles[ty * level.width + tx];
      return t === 1 || t === 2 || t === 4 || t === 5;
    };
    for (const c of game.level().checkpoints) {
      const tx = Math.floor(c.x / 48);
      const feet = game.player().h / 2;
      // where the player would stand: feet on the floor
      const p = game.player();
      p.x = c.x;
      p.y = (10 * 48) - feet;
      p.vy = 0;
      p.invuln = 1e9;
      game.tick(1 / 60);
      const standingY = p.y + feet;
      assert(solidAtTile(tx, Math.floor((standingY + 2) / 48)),
        'the checkpoint at ' + Math.round(c.x) + ' has solid road under it');
      assert.strictEqual(Math.round(c.floorY), Math.round(standingY),
        'the checkpoint at ' + Math.round(c.x) + ' stands on the road the runner walks on (' +
        c.floorY + ' vs ' + standingY + ')');
    }
  }

  // Checkpoint activation.
  game.start();
  const cp = game.level().checkpoints[0];
  if (cp) {
    const pp = game.player();
    pp.x = cp.x;
    pp.y = cp.y;
    pp.hp = 2;
    pp.vy = 0;
    game.tick(1 / 60);
    assert(cp.active, 'checkpoint activates');
    assert(pp.spawnX === cp.x, 'spawn moves to checkpoint');
    assert(pp.hp === 3, 'checkpoint heals');
  }

  // Finish line. Arriving with the boat clock running opens the LOADING first:
  // the boat takes a runner, a pistol and a med kit, and everything else stays on
  // the quay. The plain "finish completes level" case is the one with no boat left.
  // The port is at the end of the LAST level: levels 1 and 2 end in a yard.
  {
    game.start();
    const first = game.player();
    for (const ch of 'iddqd') game.typeWord(ch);
    first.invuln = 1e9;
    first.x = game.level().finishX + 12;
    first.y = (game.level().groundRow - 1) * 48;
    for (let f = 0; f < 4 && !game.yard(); f++) game.tick(1 / 60);
    assert(game.yard(), 'the first level ends in the yard, not at a port');
    assert.strictEqual(game.boat(), null, 'and there is no boat on a dust road');
    const lvl1 = game.level();
    game.leaveYard();
    assert.strictEqual(game.state(), 'playing', 'the yard drives on into level 2');
    assert.strictEqual(game.level().tier, 1, 'and it is the second road');
    assert(game.level().width < lvl1.width * 2, 'a level is a level, not the whole run');
    assert(game.level().finishX > game.level().spawnX, 'the new road has its own finish');
    if (game.preamble()) game.skipPreamble();
  }
  // The yard of level 2 is opened with the arrival card out of the way.
  toFinal(game, sandbox);
  assert.strictEqual(game.level().tier, 2, 'the last level is the road to the port');
  game.player().x = game.level().finishX + 10;
  game.matrixOn();
  game.tick(1 / 60);
  assert.strictEqual(game.state(), 'loadout', 'the port stops for the loading');
  game.loadUp();
  assert.strictEqual(game.state(), 'won', 'finish completes level');
  if (game.god()) for (const ch of 'iddqd') game.typeWord(ch);   // hand the run back clean
  assert(game.score() > 0, 'win adds score');
  assert.strictEqual(game.player().matrix, false, 'matrix turns off on win');

  // The ending is the port, not a lift shaft. The intro promises a boat at a
  // pier, the countdown is that boat's schedule, and there used to be no water
  // anywhere on the map -- the "goal" contradicted the story. Nothing in the
  // level should still call it a lift.
  {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'game.js'), 'utf8');
    assert(src.indexOf('ЛИФТ') < 0, 'the level does not signpost a lift');
    assert(src.indexOf('drawPort') >= 0, 'the port is drawn');
    // The boat exists before the clock starts, tied up: the player has to be able
    // to see what he is running for, not be told about it by a countdown.
    assert(src.indexOf('boatAnchor') >= 0, 'the boat is placed at the pier');
  }

  // The pier is geometry, so it is asserted as geometry. 3.7.6 anchored the port
  // two tiles up the screen `(GROUND_ROW - 2)`, which put the quay at world y 384
  // while the runner's feet are at 480: he stood 48 px above his own road, i.e.
  // wading in the harbour, and the road tiles drew on underneath the water. The
  // one rule that keeps the port honest is that the deck IS the road line.
  {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'game.js'), 'utf8');
    const port = src.slice(src.indexOf('function drawPort()'), src.indexOf('function boatAnchor()'));
    assert(port.indexOf('worldToScreen(level.finishX, W.GROUND_ROW * TILE)') >= 0,
      'the port is anchored on the road surface, not two tiles above it');
    assert(port.indexOf('GROUND_ROW - 2') < 0, 'the old two-tile-high port anchor is gone');
    assert(/const deckY = p\.y;/.test(port), 'the quay top is the runner\'s own ground line');
    // Water starts below the quay and never covers it: the harbour used to start
    // at deckY + 1.1 tiles and paint from `deckX - 2`, swallowing the quay lip.
    assert(/const waterTop = deckY \+ s \* 1\.15/.test(port), 'the waterline sits below the deck');
    assert(port.indexOf('ctx.fillRect(deckX, waterTop') >= 0, 'the water starts at the quay, not behind it');
    // The boat is a step bigger than the thing it replaced (was 1.95 tiles): it
    // is what you are running towards, and it has to read at a glance.
    const boat = src.slice(src.indexOf('function boatAnchor()'), src.indexOf('function drawDusk()'));
    assert(/const boatH = s \* 2\.3/.test(src), 'the boat is drawn a little larger');
    assert(port.indexOf('drawProp(ctx, \'boat\'') >= 0, 'the boat is illustrated art, not rectangles');
    assert(src.indexOf("drawProp(ctx, 'boat', time * 60, bx") >= 0, 'the boat sits in the water line');
  }

  // The weapon crate must not be the ammo box again. It used to be cell 5 --
  // the open cartridge box -- tinted amber or cyan, so a box of rounds and a box
  // with a gun in it were the same object in two colours on the same road. The
  // atlas now carries a separate closed case, and the two crates differ by the
  // colour of its stencilled chevrons only.
  {
    const art = sandbox.RunnerArt;
    assert.strictEqual(typeof art.drawCase, 'function', 'the weapon case has its own draw call');
    assert(art.LOOT_CELLS.crate_shotgun !== art.LOOT_CELLS.ammo &&
      art.LOOT_CELLS.crate_rail !== art.LOOT_CELLS.ammo,
      'a weapon crate is not the ammo box');
    const py = require('fs').readFileSync(require('path').join(__dirname, '..', 'scripts', 'loot-sheet.py'), 'utf8');
    const frames = py.slice(py.indexOf('FRAMES = ['), py.indexOf('NAMES ='));
    const rows = frames.split('\n').filter((l) => l.indexOf('# 7 crate') >= 0 || l.indexOf('# 8 crate') >= 0);
    assert.strictEqual(rows.length, 2, 'both weapon crates have a frame row');
    assert(rows.every((l) => l.indexOf('crate-case-raw.png') >= 0),
      'the crates come from their own art, not from the ammo-box crop');
    assert(rows.every((l) => l.indexOf('1062') < 0), 'the crate cell is no longer the ammo box');
    // ...and it stands ON the road, not a tile above it. `(GROUND_ROW - 1)`
    // hung every crate in the air, the same off-by-one-tile anchor that floated
    // the pier: a case has to share the runner's own ground line.
    game.start();
    const cr = game.level().crates;
    assert(cr.every((c) => c.y === 10 * 48), 'the weapon cases stand on the road surface');
  }

  // Enemy art: illustrated, but simpler than the hero -- fewer frames, no ground
  // line (it floats). The contract is the same: a sheet, cells, and a draw call
  // that reports failure instead of drawing nothing.
  {
    const art = sandbox.RunnerArt;
    assert(art.ENEMY_SHEETS, 'enemy sheets exposed');
    // Two machines now, and they must not be confused: the hunter floats and is
    // drawn smaller than the hero, the guard walks on two legs and is drawn
    // slightly taller than him. The red rectangle the level used to draw for a
    // patrolling guard is gone.
    const guard = art.ENEMY_SHEETS.walker;
    assert(guard, 'the walking guard has a sheet');
    assert(guard.src.indexOf('assets/walker.png') === 0, 'guard sheet is a real asset');
    assert.strictEqual(guard.cols, 4, 'guard sheet has four frames');
    assert(guard.size > 55 && guard.size < 72, 'guard is drawn near the hero size, not giant (size ' + guard.size + ')');
    assert(guard.fig > guard.size, 'guard sheet figure is not the drawn size either');
    // It walks: its boots have to land on the body's bottom edge, not under it.
    // `ground * cell` must be the boot line inside the cell, and `fig` must be the
    // figure's real height: a mismatch here is what made the guard walk through
    // the floor for two builds, so the numbers are checked, not eyeballed.
    assert(Math.abs(guard.ground * guard.cell - 174) < 2, 'the guard is anchored on its boots');
    assert(guard.fig > 130 && guard.fig < 150, 'the guard sheet figure is measured, not guessed');

    const sentry = art.ENEMY_SHEETS.sentry;
    assert(sentry, 'sentry has a sheet');
    assert.strictEqual(sentry.cols, 4, 'sentry sheet has four frames');
    assert(sentry.src.indexOf('assets/sentry.png') === 0, 'sentry sheet is a real asset');
    // v3.3: the hunter hovers on a cable tail and is deliberately smaller than
    // the runner. `fig` is the body, so a sheet that grew back to hero size would
    // still pass -- the two checks below are what keeps the scale honest.
    assert.strictEqual(sentry.cell, 128, 'sentry cells are 128 px');
    // `fig` is the height of the drawing inside its cell, `size` is the height it
    // is DRAWN at in the level. Keeping them apart is the whole bug fix: when the
    // game passed fig as both, the scale cancelled and the machine was drawn a
    // full cell tall no matter what number was "reduced".
    assert(sentry.fig > sentry.size, 'the sheet figure is not the drawn size');
    // The red flyers picked from a Fallout prototype: their own sheet, their own
    // size, and a canister for the ammunition that is not a loot cell either.
    assert(art.ENEMY_SHEETS.drone, 'the flyers have a sheet');
    assert(art.ENEMY_SHEETS.drone.src.indexOf('assets/drone.png') === 0, 'flyer sheet is a real asset');
    assert(art.PROP_SHEETS && art.PROP_SHEETS.ammo, 'ammunition is a prop with its own sheet');
    assert(art.PROP_SHEETS.ammo.src.indexOf('assets/ammo-box.png') === 0, 'the ammo canister is a real asset');
    assert(sentry.size <= 48, 'the hunter is well under the hero (size ' + sentry.size + ' vs 58)');
    assert(sentry.size >= 34, 'but still big enough to read');
    assert.strictEqual(typeof art.drawEnemy, 'function', 'drawEnemy exposed');
    assert.strictEqual(typeof art.enemyReady, 'function', 'enemyReady exposed');
    // not decoded in the headless sandbox: the call must refuse, so the game can
    // fall back to the vector body instead of drawing an empty rectangle
    assert.strictEqual(art.enemyReady('sentry'), false, 'enemy art reports not-ready in a headless run');
    assert.strictEqual(art.drawEnemy({}, 'sentry', 0, 0, 0, 80, false, 1, 0), false, 'drawEnemy refuses when undecoded');
    assert.strictEqual(art.drawEnemy({}, 'nope', 0, 0, 0, 80, false, 1, 0), false, 'unknown enemy is not drawn');
    // The ammunition canister is a prop, not a loot cell: it has to answer the
    // same way as the enemy sheets, so game.js can fall back to its bright token
    // on a cold first frame instead of drawing nothing where a pickup should be.
    assert.strictEqual(art.propReady('ammo'), false, 'the canister reports not-ready headless');
    assert.strictEqual(art.drawProp({}, 'ammo', 0, 0, 0, 30, 1), false, 'drawProp refuses when undecoded');
    assert.strictEqual(art.drawProp({}, 'nope', 0, 0, 0, 30, 1), false, 'unknown prop is not drawn');
    // Shells are what the shotgun eats, and they have to look like shells: two
    // cells on one ground line, a single hull and a belt strip, chosen by sector
    // the way money is. The old pickup was a steel box with screws on the lid.
    const shellSheet = art.PROP_SHEETS.shell;
    const beltSheet = art.PROP_SHEETS['shell-belt'];
    assert(shellSheet && beltSheet, 'the shotgun ammo has its own sheets');
    assert(/^assets\/shell\.png\?v=[0-9a-f]{8}$/.test(shellSheet.src), 'the shell sheet has a hashed URL');
    assert(/^assets\/shell-belt\.png\?v=[0-9a-f]{8}$/.test(beltSheet.src), 'the belt sheet has a hashed URL');
    assert(shellSheet.ground > 0.9 && beltSheet.ground > 0.9, 'the rounds stand on a ground line');
    assert(beltSheet.cell > beltSheet.ch, 'the belt cell is landscape, not a square');
    assert.strictEqual(art.drawProp({}, 'shell', 0, 0, 0, 30, 1), false, 'shell art refuses when undecoded');
    assert.strictEqual(art.drawProp({}, 'shell-belt', 0, 0, 0, 30, 1), false, 'belt art refuses when undecoded');
    // The boat the run ends on is a prop too, and its cell is WIDER than it is
    // tall (420 x 176): a square cell would either shrink the plate to a sliver
    // or keep a margin big enough to look like a bug. The height is what the
    // caller asks for, so the sheet has to carry its own cell height.
    // The two enemies that were still drawn in code: the shield bearer (a
    // rectangle the player called a fridge) and the hunter (four points and a
    // dot). Both must now resolve to a sheet with real poses, and the hunter's
    // cell is a plate, not a square.
    for (const kind of ['shielder', 'hound']) {
      const sh = art.ENEMY_SHEETS[kind];
      assert(sh, 'enemy is illustrated: ' + kind);
      assert(/\.png\?v=[0-9a-f]{8}$/.test(sh.src), 'sheet has a hashed URL: ' + kind);
      assert(sh.cols >= 3, 'at least three poses: ' + kind);
      assert(sh.fig > 0 && sh.size > 0, 'drawn size is declared: ' + kind);
      assert.strictEqual(art.enemyReady(kind), false, 'headless run reports not-ready: ' + kind);
    }
    assert.strictEqual(art.ENEMY_SHEETS.hound.ch, 96, 'the hunter cell is a plate');
    assert(art.ENEMY_SHEETS.hound.cell > art.ENEMY_SHEETS.hound.ch, 'wider than tall');
    assert(art.ENEMY_SHEETS.shielder.ground > 0.9, 'the bruiser stands on the ground line');

    // The Harvester art is packed boot-first at the bottom of its 240 px cell.
    // Its old 176 px anchor put the visible legs roughly 38 px through the road.
    const harvester = art.ENEMY_SHEETS.boss_harvester;
    assert(harvester && harvester.ground, 'the Harvester declares a ground anchor');
    assert(Math.abs(harvester.ground * harvester.cell - 236) < 2,
      'the Harvester boots anchor near the bottom of its packed cell');
    const artSrc = fs.readFileSync(path.join(ROOT, 'js/runner-art.js'), 'utf8');
    const enemyDraw = artSrc.slice(artSrc.indexOf('function drawEnemy('), artSrc.indexOf('function enemyReady('));
    assert(/const top = sh\.ground\s*\?\s*y \+ hpx \/ 2 - sh\.ground \* cellH \* k\s*:\s*y - dh \/ 2;/.test(enemyDraw),
      'grounded enemy sprites pin to their boot line; flyers stay center-anchored');
    const gameSrc = fs.readFileSync(path.join(ROOT, 'js/game.js'), 'utf8');
    const bossDraw = gameSrc.slice(gameSrc.indexOf('function drawBossBody('), gameSrc.indexOf('function drawAgentBody('));
    assert(/const groundY = p\.y \+ e\.h \* 0\.5 \* s;/.test(bossDraw) &&
      /const y = sheet\.ground \? groundY - size \* 0\.5 : p\.y;/.test(bossDraw),
      'boss art uses its body feet only when its sheet declares a ground line');
    for (const kind of ['sentry', 'drone', 'hound', 'boss_warden', 'boss_interceptor']) {
      assert(!art.ENEMY_SHEETS[kind].ground, kind + ' stays centered at its hover height');
    }

    const boatSheet = art.PROP_SHEETS.boat;
    assert(boatSheet, 'the finale boat has its own sheet');
    assert(boatSheet.ch && boatSheet.ch !== boatSheet.cell, 'the boat cell is not square');
    assert(boatSheet.cell > boatSheet.ch, 'the boat is wider than it is tall');
    assert(boatSheet.ground > 0.9 && boatSheet.ground <= 1, 'the boat sits on its waterline');

    // The checkpoint is a hibernation pod now, not a line with a dot on top.
    // Three states come from one sheet (asleep, lit, open), so the sheet has to
    // carry three cells and the game has to ask for all three inside the sheet.
    const podSheet = art.PROP_SHEETS.pod;
    assert(podSheet, 'the checkpoint has its own sheet');
    assert.strictEqual(podSheet.cols, 3, 'the pod has asleep, lit and open states');
    assert(/^assets\/pod\.png\?v=[0-9a-f]{8}$/.test(podSheet.src), 'the pod sheet has a hashed URL');
    assert(podSheet.ground > 0.9 && podSheet.ground <= 1, 'the pod stands on its base plate');
    assert.strictEqual(typeof art.drawPod, 'function', 'drawPod exposed');
    assert.strictEqual(art.drawPod({}, 1, 0, 0, 0, 80, 1), false, 'drawPod refuses when undecoded');
  }

  // Shared hero art: the illustrated sheets are the real look, so every state
  // must resolve to a file, a frame and a ground line.
  assert(sandbox.RunnerArt, 'RunnerArt exposed');
  const art = sandbox.RunnerArt;
  const artSheets = art.SHEETS;
  for (const name of ['idle', 'run', 'jump', 'fall', 'land', 'duck', 'shoot', 'dodge', 'hurt', 'win']) {
    const sh = artSheets[name];
    assert(sh, 'hero state is illustrated: ' + name);
    assert(/^assets\/hero-[a-z]+\.png\?v=[0-9a-f]{8}$/.test(sh.src), 'state points at a hashed sheet: ' + name);
    assert(sh.cols > 0 && sh.cell > 0 && sh.ch > 0, 'sheet cells are described: ' + name);
    // The boots and the standing height are what pin the art to the body.
    assert(sh.ground > 0 && sh.ground < sh.ch, 'ground line inside the cell: ' + name);
    assert(sh.fig > 0 && sh.fig <= sh.ch + 40, 'figure height sane: ' + name);
    if (sh.frame != null) assert(sh.frame >= 0 && sh.frame < sh.cols, 'held frame in range: ' + name);
  }
  // The run cycle is the one animation that has to be a loop.
  assert(artSheets.run.cols >= 6 && artSheets.run.frame == null, 'run is a six-frame loop');
  const artCtx = sandbox.document.createElement('canvas').getContext('2d');
  // Without a decoded PNG the drawing still answers true: the vector rig keeps
  // the game playable rather than dropping the runner from the screen.
  assert.strictEqual(art.draw(artCtx, 'run', 0.2, 64, 64, 58, 58, false, 1), true, 'gameplay draw is never silent');
  assert.strictEqual(sandbox.RunnerArt.ready(), false, 'sheets report not-ready without a browser image');
  assert.strictEqual(art.spriteInfo().sheets, 4, 'four illustrated sheets are wired');
  assert.strictEqual(art.spriteInfo().frames, 15, 'every illustrated frame is accounted for');
  assert.strictEqual(sandbox.RunnerArt.drawGear(artCtx, 64, 64, 50, 0.2, true), true, 'menu gear medallion draws');
  // Without a decoded PNG there is deliberately no vector fallback: the icon
  // function reports false and draws a neutral placeholder instead of an old
  // look-alike, so the menu never flashes the previous art.
  assert.strictEqual(sandbox.RunnerArt.drawIcon(artCtx, 64, 64, 50, 0.2), false, 'icon waits for the real file');
  assert.strictEqual(sandbox.RunnerArt.iconReady(), false, 'icon is not ready without a browser image');
  // The live portrait degrades to a plain "no" instead of throwing when the
  // PNG has not decoded yet, so the HUD can fall back cleanly.
  assert.strictEqual(sandbox.RunnerArt.drawCompanion(artCtx, 32, 32, 64, 0, {}), false,
    'companion reports not-ready instead of drawing a stand-in');
  assert.strictEqual(sandbox.RunnerArt.heroBustReady(), false, 'portrait waits for its file');
  assert.strictEqual(typeof sandbox.RunnerArt.portrait, 'undefined', 'the part-1 portrait API is gone');
  assert.strictEqual(game.setAnim('run', 0.2), true, 'debug animation hook');
  assert.strictEqual(game.anim().name, 'run', 'animation state set');

  // --- weapons, crates and the sector roster -------------------------------
  const weapons = game.weapons();
  assert(weapons && weapons.blaster && weapons.shotgun && weapons.rail, 'three weapons exist');
  game.start();
  const pw = game.player();
  assert.strictEqual(pw.weapon, 'blaster', 'the run starts on the blaster');
  assert.strictEqual(pw.ammo, 0, 'the blaster needs no ammo');

  // A level carries exactly one case, and it is the level's own answer to its
  // boss. Picking it up swaps the barrel; a level never arms itself twice.
  const crates = game.level().crates;
  assert.strictEqual(crates.length, 1, 'one weapon crate per level');
  assert.strictEqual(crates[0].weapon, 'shotgun', 'the ruins hand over the shotgun');
  assert(crates.every(c => c.weapon === 'shotgun' || c.weapon === 'rail'), 'crates hold real weapons');
  for (let i = 0; i < crates.length; i++) {
    // start() rebuilds the level, so the crate has to be read after it.
    game.start();
    const c = game.level().crates[i];
    const p2 = game.player();
    p2.x = c.x;
    p2.y = c.y;
    p2.invuln = 2;   // the crate is out in the world; ignore stray contact
    game.tick(1 / 60);
    assert(c.open, 'crate opens when the runner reaches it');
    assert.strictEqual(game.player().weapon, c.weapon, 'crate hands over its weapon');
    assert.strictEqual(game.player().ammo, weapons[c.weapon].ammoPerCrate, 'crate hands over a clip');
  }

  // Ammo is spent per shot, and a dry weapon falls back to the blaster instead
  // of leaving the trigger dead.
  game.start();
  game.takeWeapon('rail');
  const rp = game.player();
  assert.strictEqual(rp.weapon, 'rail');
  const ammoBefore = rp.ammo;
  rp.fireCooldown = 0;
  game.fire();
  assert.strictEqual(game.player().ammo, ammoBefore - 1, 'a rail shot spends one round');
  const fired = game.lastShot();
  assert.strictEqual(fired.length, 1, 'the rail fires one piercing round');
  assert.strictEqual(fired[0].pierce, true, 'the rail round pierces');
  assert.strictEqual(fired[0].damage, weapons.rail.damage, 'the rail round carries its damage');

  game.start();
  game.takeWeapon('shotgun');
  game.player().fireCooldown = 0;
  game.fire();
  assert.strictEqual(game.lastShot().length, weapons.shotgun.pellets, 'the shotgun fires a cone');

  game.start();
  game.takeWeapon('shotgun');
  game.player().ammo = 1;
  game.player().fireCooldown = 0;
  game.fire();
  assert.strictEqual(game.player().weapon, 'blaster', 'an empty shotgun falls back to the blaster');

  // Damage, not one-shot kills: a turret takes three blaster hits.
  game.start();
  const turret = game.enemies().find(e => e.type === 'turret');
  assert(turret, 'the ruins hold sentries');
  assert(turret.hp >= 3, 'sentries take more than one hit');
  // The roster is one silhouette per PLACE, and a place is a level now: the
  // ruins are sentries and flyers, the dust is shield bearers and guards, the
  // road is hounds. Each level answers for its own roster.
  {
    const VRW3 = sandbox.VRWorld;
    const roster = [
      { tier: 0, must: ['turret', 'drone'] },
      { tier: 1, must: ['shielder'] },
      { tier: 2, must: ['hound'] }
    ];
    for (const r of roster) {
      const lv = VRW3.buildLevelAt(0xC0FFEE + r.tier, r.tier);
      const kinds = new Set(lv.enemies.map(e => e.type));
      for (const k of r.must) assert(kinds.has(k), 'level ' + (r.tier + 1) + ' holds a ' + k);
    }
    // and the flyers are over the ruins, which is the first level
    const ruins = VRW3.buildLevelAt(0xC0FFEE, 0);
    assert(ruins.enemies.some(e => e.type === 'drone'), 'the neon ruins have red flyers over them');
    const dust = VRW3.buildLevelAt(0xC0FFEE + 1, 1);
    assert(dust.enemies.some(e => e.type === 'shielder'), 'shield bearers take two hits');
  }

  // A hunter that stands still is a turret with a better drawing. It has to move.
  {
    game.start();
    // The ruins, on their own: the run is three roads now, and a hunter on the
    // second one is not on this one.
    const hunter = game.enemies().find(e => e.type === 'turret');
    assert(hunter, 'the ruins hold hunters');
    assert.strictEqual(typeof hunter.patrolX, 'number', 'the hunter has a patrol centre');
    const x0 = hunter.x;
    let minX = hunter.x, maxX = hunter.x;
    for (let f = 0; f < 60 * 8; f++) {
      game.player().invuln = 1e9;
      game.player().vx = 0;
      game.tick(1 / 60);
      minX = Math.min(minX, hunter.x);
      maxX = Math.max(maxX, hunter.x);
    }
    assert(maxX - minX > 60, 'the hunter patrols instead of standing still (swept ' + Math.round(maxX - minX) + ' px)');
    assert(Math.abs(hunter.x - x0) < 140, 'and it stays on its beat');

    // The guard walks, and its walk phase is measured in distance walked, so a
    // guard that is jammed against something stops waving its legs.
    // A guard on a two-tile ledge paces and turns: what the walk cycle is
    // driven by is the DISTANCE it covered, not the clock, so the assertion is
    // that the phase follows the total of |dx| -- and that it grows whenever the
    // guard actually moves, turns included.
    const guard = game.enemies().find(e => e.type === 'walker');
    assert(guard, 'the ruins hold patrolling guards');
    const gx = guard.x, w0 = guard.walkPhase;
    let travelled = 0, lastX = guard.x;
    for (let f = 0; f < 60 * 3; f++) {
      game.player().invuln = 1e9;
      game.tick(1 / 60);
      travelled += Math.abs(guard.x - lastX);
      lastX = guard.x;
    }
    assert(travelled > 20, 'the guard patrols (' + Math.round(travelled) + ' px)');
    assert(guard.walkPhase > w0, 'and its walk animation is driven by distance');
  }

  // A pickup that lies about its effect is worse than a dull one: with no gun in
  // hand the rounds go to the reserve, so it must say so -- and it must be gone
  // from the world afterwards.
  {
    game.start();
    const runner = game.player();
    runner.invuln = 1e9;
    const box = game.level().collectibles.find(c => c.type === 'ammo');
    assert(box, 'the level carries ammunition');
    runner.reserve = 0;
    runner.x = box.x; runner.y = box.y;
    if (game.god()) for (const ch of 'iddqd') game.typeWord(ch);
    game.tick(1 / 60);
    assert.strictEqual(box.taken, true, 'the canister is taken');
    assert.strictEqual(runner.reserve, 6, 'rounds go to the reserve before the first gun');
    const left = game.level().collectibles.filter(c => !c.taken).length;
    assert(left < game.level().collectibles.length, 'and it is gone from the level');
  }

  // --- what the runner picks up -------------------------------------------
  // The economy is the reason to leave the straight line: credits are score,
  // shards are focus, cells are health, ammo feeds the gun, an echo is a life.
  game.start();
  const pk = game.pickups();
  for (const kind of ['coin', 'gem', 'cell', 'ammo', 'echo']) {
    assert(pk[kind], 'pickup is defined: ' + kind);
    assert(pk[kind].kind && pk[kind].label && pk[kind].color, 'pickup is described: ' + kind);
  }
  const kinds = Object.keys(pk).map(k => pk[k].kind).sort().join(',');
  assert.strictEqual(kinds, 'ammo,credits,focus,health,life', 'five distinct pickup effects');

  // Every level must carry all of them, and every one must be reachable: a
  // pickup inside a block or floating over a pit is a reward nobody can take.
  const pickLevel = game.level();
  const counts = {};
  for (const c of pickLevel.collectibles) counts[c.type] = (counts[c.type] || 0) + 1;
  for (const kind of ['coin', 'gem', 'cell', 'ammo', 'echo']) {
    assert(counts[kind] > 0, 'level carries ' + kind + ' pickups');
  }
  assert.strictEqual(counts.echo, 1, 'one spare body per level');
  const TILE = 48, ROWS = pickLevel.rows, GROUND = pickLevel.groundRow;
  const tileAt = (tx, ty) => (tx < 0 || ty < 0 || tx >= pickLevel.width || ty >= ROWS)
    ? 0 : pickLevel.tiles[ty * pickLevel.width + tx];
  const isSolid = (tx, ty) => [1, 2, 4, 5].indexOf(tileAt(tx, ty)) >= 0;
  for (const c of pickLevel.collectibles) {
    assert(!isSolid(Math.floor(c.x / TILE), Math.floor(c.y / TILE)),
      'pickup is not buried in a block: ' + c.type + ' @' + Math.round(c.x / TILE));
    if (c.type === 'echo') {
      // A spare body has to stand somewhere: solid ground directly under it.
      assert(isSolid(Math.floor(c.x / TILE), Math.floor(c.y / TILE) + 1),
        'echo stands on a ledge @' + Math.round(c.x / TILE));
    }
  }
  // Nothing on the running lane may be skewered by a spike strip.
  for (let tx = 0; tx < pickLevel.width; tx++) {
    if (tileAt(tx, GROUND - 1) !== 3) continue;
    assert(!pickLevel.collectibles.some(c => Math.abs(c.x - (tx + 0.5) * TILE) < 30 && c.y > (GROUND - 2) * TILE),
      'no pickup grows out of a spike @' + tx);
  }

  // And the runner actually grabs them by running over them.
  const lanePickups = pickLevel.collectibles
    .map((c, i) => ({ c: c, i: i }))
    .filter(o => o.c.type === 'cell' || o.c.type === 'ammo');
  assert(lanePickups.length > 0, 'there is something to pick up on the ground');
  // The runner is placed on the lane *tile* the pickup shares, one step away,
  // not an arbitrary 90 px: a pit two tiles to the left would otherwise drop
  // the body before it ever got there, which says nothing about the pickup.
  for (const o of lanePickups) {
    game.start();
    const rp2 = game.player();
    rp2.invuln = 60;
    rp2.x = o.c.x - 30;
    rp2.y = o.c.y + 25;
    rp2.vx = 0;
    rp2.vy = 0;
    for (let f = 0; f < 120 && !game.level().collectibles[o.i].taken; f++) {
      rp2.vx = 300;
      game.tick(1 / 60);
      if (rp2.y > o.c.y + 200) break;   // fell: this tile is a pit edge
    }
    assert(game.level().collectibles[o.i].taken, 'running into a ' + o.c.type + ' takes it');
  }

  // Effects, one at a time.
  game.start();
  let pc = game.player();
  pc.x = pc.y = -5000;                     // park the runner off the pickup grid
  pc.maxHp = 2; pc.hp = 1;
  const scoreBefore = game.score();
  const cellSpot = game.level().collectibles.find(c => c.type === 'cell');
  game.level().collectibles.forEach(c => { c.taken = true; });
  cellSpot.taken = false;
  pc.x = cellSpot.x; pc.y = cellSpot.y;
  game.tick(1 / 60);
  assert.strictEqual(game.player().maxHp, 3, 'a health cell raises the ceiling');
  assert.strictEqual(game.player().hp, 2, 'a health cell heals');
  assert(game.score() > scoreBefore, 'a health cell scores');

  game.start();
  pc = game.player();
  game.level().collectibles.forEach(c => { c.taken = true; });
  pc.x = pc.y = -5000;
  const beforeLives = game.lives();
  const echoSpot = game.level().collectibles.find(c => c.type === 'echo');
  echoSpot.taken = false;
  pc.x = echoSpot.x; pc.y = echoSpot.y;
  game.tick(1 / 60);
  assert.strictEqual(game.lives(), beforeLives + 1, 'an echo is an extra life');

  game.start();
  pc = game.player();
  game.level().collectibles.forEach(c => { c.taken = true; });
  pc.x = pc.y = -5000;
  const ammoSpot = game.level().collectibles.find(c => c.type === 'ammo');
  ammoSpot.taken = false;
  pc.x = ammoSpot.x; pc.y = ammoSpot.y;
  game.tick(1 / 60);
  assert(pc.reserve > 0, 'ammo with the blaster goes into the reserve');

  // A spare body is a rewind to the checkpoint, not a free hit point, and it
  // is spent one at a time.
  game.start();
  const dp = game.player();
  const livesBefore = game.lives();
  assert(livesBefore >= 1, 'the run starts with one spare body');
  // Take one real hit too many: a hostile round at point blank.
  const hit = () => {
    const q = game.player();
    q.invuln = 0;
    q.hp = Math.min(q.hp, 1);
    game.bullets().push({ x: q.x + 14, y: q.y, vx: -420, vy: 0, r: 6, friendly: false, life: 2, color: '#ff4d5a' });
    game.tick(1 / 60);
  };
  hit();
  let guard = 0;
  while (game.state() === 'playing' && game.lives() === livesBefore && guard++ < 40) hit();
  assert.strictEqual(game.lives(), livesBefore - 1, 'dying spends one spare body');
  assert.strictEqual(game.player().hp, game.player().maxHp, 'the spare body comes back at full HP');
  assert.strictEqual(game.state(), 'playing', 'the spare body keeps the run alive');

  // --- Agent John ---------------------------------------------------------
  // He is the hero's duplicate, so his sheets are the hero's own cells
  // re-coloured: same silhouette, same timing. The test pins that promise.
  const art2 = sandbox.RunnerArt;
  assert(art2.AGENT_SHEETS, 'the agent has his own sheets');
  const agentStates = ['idle', 'run', 'jump', 'fall', 'shoot', 'land', 'hurt', 'duck', 'dodge'];
  for (const name of agentStates) {
    const sh = art2.AGENT_SHEETS[name];
    assert(sh, 'agent state is illustrated: ' + name);
    assert(/^assets\/john-[a-z]+\.png(\?v=[0-9a-f]{8})?$/.test(sh.src), 'agent points at his own sheet: ' + name);
    // Same cells as the hero's sheet, because it *is* the hero's sheet.
    const heroName = { idle: 'idle', run: 'run', jump: 'jump', fall: 'fall', shoot: 'shoot',
      land: 'land', hurt: 'hurt', duck: 'duck', dodge: 'dodge' }[name];
    const hero = art2.SHEETS[heroName];
    assert.strictEqual(sh.cell, hero.cell, 'agent cell matches the hero: ' + name);
    assert.strictEqual(sh.ch, hero.ch, 'agent cell height matches the hero: ' + name);
    assert.strictEqual(sh.ground, hero.ground, 'agent stands on the hero ground line: ' + name);
    assert.strictEqual(sh.fig, hero.fig, 'agent is the hero height: ' + name);
  }
  // Without a decoded PNG he reports "not yet" instead of throwing, so a slow
  // phone shows the level and the boss appears a frame later.
  assert.strictEqual(typeof art2.drawAgent, 'function', 'drawAgent exists');
  assert.strictEqual(art2.drawAgent(artCtx, 'idle', 0, 10, 10, 58, 58, false, 1), false,
    'agent draw waits for its file');
  assert.strictEqual(art2.agentReady(), false, 'agent reports not-ready without a browser image');
  for (const f of ['assets/john-run.png', 'assets/john-air.png', 'assets/john-misc.png', 'assets/john-act.png']) {
    const bytes = fs.readFileSync(path.join(ROOT, f));
    assert(bytes.slice(1, 4).toString() === 'PNG', f + ' is a real PNG');
    assert(bytes.length > 5000, f + ' carries artwork');
  }

  // The cameo: John is already standing near the port, before any fight code.
  game.start();
  const cameo = game.cameo();
  assert(cameo, 'the level has a cameo spot');
  assert(cameo.x < game.level().finishX, 'the cameo is before the port');
  assert(cameo.x > game.level().finishX - 40 * 48, 'the cameo is near the port, not at the start');
  const cameoTx = Math.floor(cameo.x / 48);
  const cameoRow = Math.floor((cameo.y + 24) / 48);
  assert(isSolid(cameoTx, cameoRow), 'the cameo stands on solid ground');
  assert(!cameo.seen, 'he has not been seen yet');
  const cp2 = game.player();
  cp2.invuln = 60;
  cp2.x = cameo.x - 200;
  cp2.y = cameo.y - 20;
  for (let f = 0; f < 20 && !game.cameo().seen; f++) {
    cp2.vx = 0;
    game.tick(1 / 60);
  }
  assert(game.cameo().seen, 'approaching the port reveals him');
  assert.strictEqual(game.state(), 'playing', 'the cameo is not a fight');

  // --- Agent John, in code -------------------------------------------------
  // One fight per level, and it is the level's boss: the copy in the ruins, the
  // glitch in the dust, the interceptor on the road. A run does not stack three
  // Johns on one road any more -- it meets one of them at a time.
  game.start();
  const stats = game.agentStats();
  assert(stats.copy.hp === 24 && stats.glitch.hp === 32, 'the two Johns have their own health');
  {
    const VRW4 = sandbox.VRWorld;
    const tiers = [
      { tier: 0, boss: 'warden', kind: 'copy' },
      { tier: 1, boss: 'harvester', kind: 'glitch' },
      { tier: 2, boss: 'interceptor', kind: 'glitch' }
    ];
    for (const t of tiers) {
      const lv = VRW4.buildLevelAt(0xC0FFEE + t.tier, t.tier);
      assert.strictEqual(lv.agentFights.length, 1, 'level ' + (t.tier + 1) + ' has one fight');
      assert.strictEqual(lv.agentFights[0].boss, t.boss, 'level ' + (t.tier + 1) + ' boss is ' + t.boss);
      assert.strictEqual(lv.agentFights[0].kind, t.kind, 'level ' + (t.tier + 1) + ' fight kind');
      assert(lv.agentFights[0].x < lv.cameo.x, 'the fight is before the cameo on level ' + (t.tier + 1));
    }
  }
  const fights = game.fights();

  // Arena floor: he is a person, he needs ground, and so does the runner.
  for (const f of fights) {
    const tx = Math.floor(f.x / 48);
    for (let d = -5; d <= 5; d++) {
      assert(isSolid(tx + d, game.level().groundRow), 'arena floor is solid @' + (tx + d));
      assert(!isSolid(tx + d, game.level().groundRow - 1), 'arena air is clear @' + (tx + d));
      assert(!isSolid(tx + d, game.level().groundRow - 2), 'arena air is clear two tiles up @' + (tx + d));
    }
  }

  // Walking into the first arena starts the fight, and he starts invulnerable
  // for the length of his entrance.
  game.start();
  const f0 = game.fights()[0];
  const fp = game.player();
  fp.invuln = 60;
  fp.x = f0.x - 160;
  fp.y = f0.y - 23;
  for (let f = 0; f < 30 && game.agents().length === 0; f++) {
    fp.vx = 240;
    game.tick(1 / 60);
  }
  let agent = game.agents()[0];
  assert(agent, 'the fight starts when the runner reaches the arena');
  assert.strictEqual(agent.state, 'intro', 'he lands before he fights');
  const wardenHp = game.bosses().warden.hp;   // the boss of this level, scaled by its tier
  assert.strictEqual(agent.hp, wardenHp, 'the Warden starts at full health');
  assert(game.fight(), 'the fight is registered');

  // Shooting him during the intro does nothing, and the intro ends by itself.
  fp.fireCooldown = 0;
  fp.dir = 1;
  game.fire();
  for (let f = 0; f < 8; f++) game.tick(1 / 60);
  assert.strictEqual(agent.hp, wardenHp, 'he cannot be hurt during his entrance');
  for (let f = 0; f < 150; f++) game.tick(1 / 60);
  assert.strictEqual(agent.state !== 'intro', true, 'the entrance ends');

  // Damage lands, and the recover window is worth more than a normal hit.
  const hpBefore2 = agent.hp;
  agent.state = 'fight';
  game.bullets().push({ x: agent.x - 8, y: agent.y - 6, vx: 400, vy: 0, r: 5, friendly: true, life: 1, damage: 2, pierce: false, hit: [] });
  game.tick(1 / 60);
  assert.strictEqual(agent.hp, hpBefore2 - 2, 'a normal hit does its damage');
  agent.state = 'recover';
  agent.recover = 1;
  const hpBefore3 = agent.hp;
  game.bullets().push({ x: agent.x - 8, y: agent.y - 6, vx: 400, vy: 0, r: 5, friendly: true, life: 1, damage: 2, pierce: false, hit: [] });
  game.tick(1 / 60);
  assert.strictEqual(agent.hp, hpBefore3 - 3, 'the recover window multiplies damage');

  // Killing him ends the fight, pays out and leaves a spare body behind.
  const livesBeforeFight = game.lives();
  agent.hp = 1;
  agent.state = 'fight';
  game.bullets().push({ x: agent.x - 8, y: agent.y - 6, vx: 400, vy: 0, r: 5, friendly: true, life: 1, damage: 2, pierce: false, hit: [] });
  game.tick(1 / 60);
  assert(f0.done, 'the fight is marked done');
  // The body lingers for its death flash, so "gone" means "not alive".
  assert(game.agents().every(a => !a.alive), 'he is gone');
  assert.strictEqual(game.lives(), Math.min(3, livesBeforeFight + 1), 'the copy leaves a spare body');
  assert(!game.fight(), 'no fight is registered any more');

  // He cannot be stomped and he does not leave his arena.
  game.start();
  const f1 = game.fights()[0];
  const p3 = game.player();
  p3.invuln = 60;
  p3.x = f1.x - 120;
  p3.y = f1.y - 23;
  for (let f = 0; f < 20; f++) { p3.vx = 240; game.tick(1 / 60); }
  const ag2 = game.agents()[0];
  assert(ag2, 'second fight starts');
  ag2.state = 'fight';
  for (let f = 0; f < 240; f++) {
    p3.x = f1.x + 30;                 // park the runner in the middle of the arena
    p3.invuln = 60;
    game.tick(1 / 60);
  }
  assert(ag2.x >= f1.from && ag2.x <= f1.to + 20, 'he stays inside his arena');

  // --- the tail -----------------------------------------------------------
  game.start();
  assert.strictEqual(game.tail(), 0, 'the run starts quiet');
  game.takeWeapon('shotgun');
  game.player().fireCooldown = 0;
  game.fire();
  assert(game.tail() > 0, 'a shotgun blast leaves a trail');
  game.start();
  game.player().fireCooldown = 0;
  game.fire();
  assert.strictEqual(game.tail(), 0, 'the blaster is quiet');

  // Three loud beats and he arrives, once.
  game.start();
  const p4 = game.player();
  p4.invuln = 90;
  for (let k = 0; k < 3; k++) {
    game.addTail(1);
    for (let f = 0; f < 90; f++) game.tick(1 / 60);   // let the cooldown drain
  }
  const hunters = game.agents().filter(a => a.pursuit);
  assert(hunters.length <= 1, 'he catches up at most once at a time');
  if (hunters.length) {
    assert(hunters[0].hp < 24, 'a pursuit is a skirmish, not a boss');
    assert(game.pursuit(), 'the pursuit is tracked');
  }

  // --- a refresh starts clean ----------------------------------------------
  // The author tests in the browser and reloads between rounds, so "reload"
  // has to mean "defaults". This walks the same path a browser takes: flip
  // things, drop the tab, boot again on the same storage.
  {
    const disk = new Map();
    const first = boot(disk);
    const g1 = first.VRGame;
    g1.start();
    for (const ch of 'iddqd') g1.typeWord(ch);
    assert.strictEqual(g1.god(), true, 'god is on before the refresh');
    // The boat waits at the end of the LAST level, so a test about the pier has
    // to be on the last level: god mode alone does not move the runner through
    // the yard between roads.
    while (g1.tier() < sandbox.VRWorld.LEVELS - 1) {
      g1.player().x = g1.level().finishX + 12;
      g1.player().y = (g1.level().groundRow - 1) * 48;
      for (let f = 0; f < 4 && !g1.yard(); f++) g1.tick(1 / 60);
      g1.leaveYard();
      if (g1.preamble()) g1.skipPreamble();
    }
    g1.player().x = g1.level().finishX - 30 * 48;
    g1.player().y = (g1.level().groundRow - 1) * 48;
    for (let f = 0; f < 3 && !g1.boat(); f++) g1.tick(1 / 60);
    assert(g1.boat(), 'the run got as far as the pier');

    const second = boot(disk);
    const g2 = second.VRGame;
    const o = g2.options();
    assert.strictEqual(o.god, false, 'a refresh switches god mode off');
    assert.strictEqual(o.best, 0, 'a refresh does not inherit a record');
    assert.strictEqual(o.music, true, 'music is back on');
    assert.strictEqual(o.sfx, true, 'sound is back on');
    assert.strictEqual(g2.state(), 'menu', 'a refresh lands on the menu, not mid-run');
    assert.strictEqual(g2.boat(), null, 'no boat clock survives the refresh');
    assert.strictEqual(g2.loadout(), null, 'no loading scene survives the refresh');
    assert.strictEqual(g2.tail(), 0, 'the tail is empty');

    // the back/forward cache restores the page without a reload: same rule
    g2.start();
    for (const ch of 'iddqd') g2.typeWord(ch);
    assert.strictEqual(g2.god(), true, 'god is on again');
    g2.restore();
    assert.strictEqual(g2.god(), false, 'a history restore also switches god off');
    assert.strictEqual(g2.state(), 'menu', 'a history restore lands on the menu');
  }

  // --- god mode ------------------------------------------------------------
  // Typed, not pressed: i-d-d-q-d. It has to work from the real keyboard handler,
  // it has to survive a fall without taking a life, and it must not touch the
  // record.
  game.start();
  const godRun = game.player();
  godRun.x = 500;
  assert.strictEqual(game.god(), false, 'god mode is off by default');
  // a wrong word does nothing
  for (const ch of 'iddq') game.typeWord(ch);
  assert.strictEqual(game.god(), false, 'a partial word does not switch it on');
  game.typeWord('d');
  assert.strictEqual(game.god(), true, 'iddqd switches god mode on');

  // falls no longer kill: the runner is placed past the pit he fell into
  const beforeHp = game.player().hp;
  const beforeDeaths = game.score();
  const pitX = game.player().x;
  game.player().y = 4000;
  for (let f = 0; f < 3; f++) game.tick(1 / 60);
  assert.strictEqual(game.state(), 'playing', 'a fall does not end the run in god mode');
  assert.strictEqual(game.player().hp, beforeHp, 'a fall costs no HP in god mode');
  assert(game.player().y < 4000, 'the runner is pulled out of the pit');
  assert(game.player().x > pitX - 1, 'he lands at or after the edge he fell from');
  // And he is DRAWN: the rescue must plant his feet on top of a solid tile, not
  // bury the body in it. A centre-anchored body placed a tile too low is inside
  // the platform, which is exactly the invisible respawn the player reported.
  {
    const r = game.player();
    const feetRow = Math.round((r.y + r.h / 2) / 48);
    const col = Math.floor(r.x / 48);
    assert(tile(col, feetRow) !== 0, 'the rescued runner stands on a solid tile');
    assert.strictEqual(tile(col, feetRow - 1), 0, 'the rescued runner has air around him');
    assert(r.onGround === true, 'the rescued runner is standing, not falling again');
  }

  // and nothing else can kill him either
  game.player().hp = 1;
  for (let f = 0; f < 30; f++) {
    game.player().y = 4000;
    game.tick(1 / 60);
  }
  assert.strictEqual(game.state(), 'playing', 'god mode survives repeated falls');
  // HP may go up (he may land on a cell) but a fall can never take it down.
  assert(game.player().hp >= 1, 'god mode never spends HP on a fall');

  // The boat keeps its schedule, or a walkthrough has no ending to reach: the
  // departure is frozen in god mode, so "too late" is unreachable for a tester
  // but the fork and the boarding still work.
  // The pier is on the LAST level, so the walkthrough goes there the way a
  // player does -- through the yards.
  const gp = toFinal(game, sandbox);
  gp.invuln = 1e9;
  gp.x = game.level().finishX - 30 * 48;
  gp.y = (game.level().groundRow - 1) * 48;
  for (let f = 0; f < 3 && !game.boat(); f++) game.tick(1 / 60);
  assert(game.boat(), 'the finale has a boat');
  const clock = game.boat().left;
  for (let f = 0; f < 600; f++) { gp.invuln = 1e9; game.tick(1 / 60); }
  assert(game.boat(), 'the boat exists in god mode');
  assert(Math.abs(game.boat().left - clock) < 0.01, 'god mode freezes the boat clock');
  assert.strictEqual(game.state(), 'playing', 'god mode cannot miss the boat');

  // the word is a toggle, not a one-way door
  for (const ch of 'iddqd') game.typeWord(ch);
  assert.strictEqual(game.god(), false, 'iddqd again switches it off');

  // --- the arena is shut ---------------------------------------------------
  // He raises a wall of code at the far edge while he lives: a boss you can
  // sprint past is a decoration.
  game.start();
  const arena = game.fights()[0];
  const runner = game.player();
  runner.invuln = 1e9;
  runner.x = arena.x - 60;
  runner.y = arena.y - 23;
  for (let f = 0; f < 4; f++) game.tick(1 / 60);
  assert(game.agents().some(a => a.alive), 'the fight starts when he is close');
  for (let f = 0; f < 240; f++) {
    runner.invuln = 1e9;
    runner.vx = 400;
    game.tick(1 / 60);
  }
  assert(runner.x <= arena.to - 17, 'the wall holds the runner inside the arena');
  assert(game.agents().some(a => a.alive), 'and he is still standing there');

  // The ENTRANCE is shut too. Before this only the far wall existed, so a player
  // could walk in, watch John arrive, turn around and stroll back out of the
  // frame while the fight was still running -- which is exactly what "появился
  // агент, а я пошёл дальше за экран" was. The camera frames the stage, so
  // "outside the arena" means "off the screen".
  for (let f = 0; f < 240; f++) {
    runner.invuln = 1e9;
    runner.vx = -400;
    game.tick(1 / 60);
  }
  assert(runner.x >= arena.from + 16, 'the entrance wall holds him in the arena (' + Math.round(runner.x) + ')');
  const cam = game.camera();
  const onScreen = (runner.x - cam.x) * cam.scale;
  assert(onScreen > 0 && onScreen < 960, 'he is still on the screen while locked in (' + Math.round(onScreen) + ')');
  assert.strictEqual(arena.locked, true, 'the fight reports itself as a lock');

  // God mode is a walkthrough: the wall is a rule for players, not for the
  // person checking the build.
  for (const ch of 'iddqd') game.typeWord(ch);
  assert.strictEqual(game.god(), true, 'god mode is on for the walkthrough');
  for (let f = 0; f < 120; f++) {
    runner.invuln = 1e9;
    runner.vx = 400;
    game.tick(1 / 60);
  }
  assert(runner.x > arena.to, 'god mode walks through the arena wall');
  // ...and the camera comes with him. Parking the frame on the arena while the
  // runner leaves it is how he ended up off the screen with a boss fight still
  // running: the shot stayed on the stage, he did not.
  const walkCam = game.camera();
  const outShot = (runner.x - walkCam.x) * walkCam.scale;
  assert(outShot > -40 && outShot < 1000,
    'the camera follows him out of the arena in god mode (' + Math.round(outShot) + ')');
  for (const ch of 'iddqd') game.typeWord(ch);
  assert.strictEqual(game.god(), false, 'and it is off again');

  // --- the loading --------------------------------------------------------
  // At the cabin, with the boat still there, the game stops and shows the
  // manifest: two rows go aboard, the rest stays. There is no question and no way
  // to trade a body for a seat -- the seat is his, the pile is the price.
  const reachLift = () => {
    // The lift is the end of the LAST level: every earlier road ends in a yard.
    const p = toFinal(game, sandbox);
    p.invuln = 1e9;
    p.x = game.level().finishX - 30 * 48;
    p.y = (game.level().groundRow - 1) * 48;
    for (let f = 0; f < 3 && !game.boat(); f++) game.tick(1 / 60);
    p.x = game.level().finishX + 10;
    game.tick(1 / 60);
    return p;
  };
  reachLift();
  assert.strictEqual(game.state(), 'loadout', 'the loading scene opens at the cabin');
  const scene = game.loadout();
  assert(scene && scene.rows.length === 5, 'the manifest lists what fits and what does not');
  const aboard = scene.rows.filter(r => r.take).map(r => r.name);
  // the rows come from the sandbox realm, so the comparison is by value
  assert.strictEqual(aboard.join(','), 'ПИСТОЛЕТ,АПТЕЧКА', 'only the pistol and the med kit go aboard');
  const left = scene.rows.filter(r => !r.take).map(r => r.id);
  assert.strictEqual(left.join(','), 'bodies,credits,loot',
    'the bodies, the money and the loot stay on the quay');
  // The clock keeps running behind the panel: this is a schedule, not a pause.
  // God mode freezes the departure on the pier by design, so the clock is read in
  // a run of its own, without it -- the way a player meets the boat.
  {
    const g7 = boot().VRGame;
    const p7 = toFinal(g7, sandbox);
    if (g7.god()) for (const ch of 'iddqd') g7.typeWord(ch);
    p7.invuln = 1e9;
    p7.x = g7.level().finishX - 30 * 48;
    p7.y = (g7.level().groundRow - 1) * 48;
    for (let f = 0; f < 4 && !g7.boat(); f++) g7.tick(1 / 60);
    assert(g7.boat(), 'the last level has a boat');
    p7.x = g7.level().finishX + 10;
    p7.y = (g7.level().groundRow - 1) * 48;
    g7.tick(1 / 60);
    assert.strictEqual(g7.state(), 'loadout', 'the loading opens without god mode either');
    const beforeClock = g7.boat().left;
    for (let f = 0; f < 30; f++) g7.tick(1 / 60);
    assert(g7.boat().left < beforeClock, 'the boat clock runs behind the manifest');
    // and it runs OUT behind it: he misses the boat with his bag half packed
    g7.boat().left = 0.02;
    for (let f = 0; f < 6 && g7.state() === 'loadout'; f++) g7.tick(1 / 60);
    assert.strictEqual(g7.state(), 'lost', 'a manifest read too long misses the boat');
    assert.strictEqual(g7.missedBoat(), true, 'and the miss is recorded');
  }
  reachLift();

  const livesAtCabin = game.lives();
  const creditsAtCabin = game.credits();
  game.loadUp();
  assert.strictEqual(game.state(), 'won', 'boarding ends the chapter');
  assert.strictEqual(game.lives(), 0, 'the spare bodies stay on the quay');
  assert.strictEqual(game.credits(), 0, 'and so does the money');
  assert.strictEqual(game.player().weapon, 'blaster', 'the road gun does not come along');
  const done = game.loadout() && game.loadout().done;
  assert(done && done.bodies === livesAtCabin, 'the win screen remembers how many bodies were left');
  assert(done && done.credits === creditsAtCabin, 'and how much money');

  // --- loot is illustrated ---------------------------------------------------
  // Everything the player can touch is drawn like the hero and the machines.
  // A pickup that is made of the level's own shapes and palette reads as
  // scenery, and scenery does not get picked up.
  {
    assert(typeof sandbox.RunnerArt.drawLoot === 'function', 'the atlas drawing entry point exists');
    assert(typeof sandbox.RunnerArt.lootReady === 'function', 'and so does its readiness check');
    const cells = sandbox.RunnerArt.LOOT_CELLS;
    const kinds = ['shard', 'cap', 'fuel', 'focus', 'health', 'ammo', 'life', 'crate_shotgun', 'crate_rail'];
    const seen = new Set();
    for (const k of kinds) {
      assert.strictEqual(typeof cells[k], 'number', 'the atlas has a cell for ' + k);
      assert(!seen.has(cells[k]), 'no two pickups share a cell');
      seen.add(cells[k]);
    }
    // It refuses to draw until the sheet has decoded, exactly like the enemies:
    // a half-loaded atlas must never paint a wrong-cell square.
    const ctx = { save() {}, restore() {}, drawImage() {}, translate() {}, scale() {} };
    assert.strictEqual(sandbox.RunnerArt.drawLoot(ctx, 'shard', 0, 0, 0, 20, 1),
      false, 'drawLoot refuses when the atlas is not decoded');
    assert.strictEqual(sandbox.RunnerArt.drawLoot(ctx, 'nope', 0, 0, 0, 20, 1),
      false, 'and refuses an unknown kind');
  }

  // --- the dispensary -------------------------------------------------------
  // Money only pulls a runner off the straight line if it buys something. The
  // machine at a checkpoint is that reason, and a purchase is a decision: it
  // costs credits, it gets pricier on the same machine, and it refuses when the
  // money or the need is missing.
  {
    game.start();
    for (const ch of 'iddqd') game.typeWord(ch);
    const buyer = game.player();
    buyer.invuln = 1e9;
    for (let f = 0; f < 60 * 12; f++) {
      buyer.invuln = 1e9;
      buyer.vx = 0;
      if (game.preamble()) game.skipPreamble();
      game.tick(1 / 60);
    }
    const cp = game.level().checkpoints[0];
    assert(cp, 'the road has a checkpoint to shop at');
    // walking past does not open anything
    buyer.x = cp.x - 300;
    game.tick(1 / 60);
    assert.strictEqual(game.shop(), null, 'the machine is closed away from it');
    assert.strictEqual(game.shopCp(), null, 'and it is not offered there');
    // standing at it offers the machine, and only a keypress opens it
    buyer.x = cp.x;
    buyer.y = cp.y - 25;
    for (let f = 0; f < 5; f++) { buyer.invuln = 1e9; buyer.x = cp.x; game.tick(1 / 60); }
    assert(game.shopCp(), 'standing at a lit checkpoint offers the dispensary');
    assert.strictEqual(game.shop(), null, 'but it stays closed until asked');
    assert(game.openShop(), 'it opens');
    const panel = game.shop();
    assert(panel && panel.items.length === 4, 'the panel lists what is for sale');

    // no money, no goods
    const before = game.credits();
    assert.strictEqual(game.credits(), 0, 'a fresh run has no credits');
    assert.strictEqual(game.buy('med'), false, 'the machine refuses an empty pocket');
    assert.strictEqual(game.credits(), before, 'and takes nothing for trying');

    // with money it works, and the price climbs on the same machine
    game.giveCredits(500);
    const firstPrice = game.shop().items[1].cost;
    assert.strictEqual(game.buy('ammo'), true, 'credits buy rounds');
    assert(game.credits() < 500, 'and the credits are gone off the counter');
    assert(game.shop().items[1].cost > firstPrice, 'the second purchase costs more');

    // a body is a body: the shop will not sell HP past the ceiling
    buyer.maxHp = 5;
    buyer.hp = 5;
    const coinsNow = game.credits();
    assert.strictEqual(game.buy('med'), false, 'full health is not for sale');
    assert.strictEqual(game.credits(), coinsNow, 'and the refusal costs nothing');

    // the counter for the HUD moves when a pickup is taken, and only then
    const counter = game.taken();
    assert.strictEqual(counter.taken, 0, 'nothing taken yet');
    assert(counter.total > 20, 'the level has a total to complete');
    const loot = game.level().collectibles.find(c => !c.taken);
    game.level().collectibles.forEach(c => { c.taken = true; });
    game.closeShop();
    loot.taken = false;
    buyer.x = loot.x - 10;
    buyer.y = loot.y;
    for (let f = 0; f < 30 && game.taken().taken === 0; f++) { buyer.invuln = 1e9; game.tick(1 / 60); }
    assert.strictEqual(game.taken().taken, 1, 'taking a pickup moves the counter');
    assert(game.score() > 0, 'and it still scores');
  }

  // The block above left the run at a checkpoint with a shop open; the checks
  // that follow assume a clean run, so they get one.
  game.start();
  runEndgameChecks();

  // --- between locations ----------------------------------------------------
  // A level is one place. The card that names a place is raised when the runner
  // ARRIVES on a road, not when he crosses a line inside it -- there is no line
  // inside it any more, and a card in the middle of one place is a card that
  // tells him nothing. Walking a whole level must stay card-free, and the card
  // he gets on arrival must hold the world and let go by itself.
  {
    game.start();
    const walker = game.player();
    walker.invuln = 1e9;
    let midCard = null;
    for (let f = 0; f < 60 * 10; f++) {
      walker.invuln = 1e9;
      walker.vx = 0;
      game.tick(1 / 60);
      if (game.preamble()) { midCard = game.preamble(); break; }
    }
    assert.strictEqual(midCard, null, 'no card appears in the middle of a level');

    // The arrival card, on the other hand, is raised by the yard door.
    const p = game.player();
    p.invuln = 1e9;
    if (!game.god()) for (const ch of 'iddqd') game.typeWord(ch);
    p.x = game.level().finishX + 12;
    p.y = (game.level().groundRow - 1) * 48;
    for (let f = 0; f < 4 && !game.yard(); f++) game.tick(1 / 60);
    assert(game.yard(), 'the yard opens');
    game.leaveYard();
    if (game.god()) for (const ch of 'iddqd') game.typeWord(ch);
    assert(game.preamble(), 'arriving on the next road raises the card');
    assert.strictEqual(game.preamble().idx, 1, 'and it is the right place');
    const cardT = game.preamble().t;

    // the world is held while it is up: he does not move
    const held = game.player();
    const heldX = held.x;
    held.vx = 300;
    for (let f = 0; f < 20; f++) { held.invuln = 1e9; game.tick(1 / 60); }
    assert(Math.abs(held.x - heldX) < 1, 'the runner is held while the card is up');
    assert(game.preamble().t > cardT, 'and the card is counting down');

    // it lets go on its own
    for (let f = 0; f < 60 * 5; f++) { held.invuln = 1e9; game.tick(1 / 60); }
    assert.strictEqual(game.preamble(), null, 'the card closes by itself');
    held.vx = 300;
    const before = held.x;
    for (let f = 0; f < 10; f++) { held.invuln = 1e9; game.tick(1 / 60); }
    assert(held.x > before, 'and the runner moves again');
  }

  // The arrival card must not drop the runner. It used to be a border card over
  // a pit; now it is raised over the opening of a road, and the road under it
  // has to be solid, because a card that "stops" the hero instead of pausing
  // him closes over nothing and the first frame after it is a fall.
  {
    game.start();
    const T = 48;
    // The walk to the yard is in god mode -- the gate stays shut until the boss
    // is down, and this block is about the card, not about winning the duel.
    if (!game.god()) for (const ch of 'iddqd') game.typeWord(ch);
    const p = game.player();
    p.invuln = 1e9;
    p.x = game.level().finishX + 12;
    p.y = (game.level().groundRow - 1) * T;
    for (let f = 0; f < 4 && !game.yard(); f++) game.tick(1 / 60);
    assert(game.yard(), 'the yard opens');
    game.leaveYard();
    // and from here on he is on his own: a fall costs a body.
    if (game.god()) for (const ch of 'iddqd') game.typeWord(ch);
    const r = game.player();
    const hpBefore = r.hp;
    assert(game.preamble(), 'the new road names itself');
    const spawn = game.level().spawnX;
    assert(Math.abs(r.x - spawn) < 1, 'he starts the road at its own spawn');
    for (let f = 0; f < 60 * 5; f++) { r.invuln = 1e9; if (game.preamble()) game.skipPreamble(); game.tick(1 / 60); }
    assert.strictEqual(game.preamble(), null, 'the card closes');
    for (let f = 0; f < 120; f++) { r.invuln = 1e9; game.tick(1 / 60); }
    assert(r.onGround, 'he is standing on the new road, not falling');
    assert.strictEqual(r.hp, hpBefore, 'and the card cost him nothing');
  }

  // --- pickups are objects, not tokens --------------------------------------
  // The same pickup draws differently per sector: a shard in the ruins, a cap in
  // the wasteland, a fuel cell on the road. The rule lives in drawCollectibles,
  // but the data has to exist for all three, or one sector would have no loot.
  {
    // A level is one sector now, so the question is not "do all three palettes
    // appear on one road" but "does every road carry loot" -- and the three
    // roads together still show all three palettes.
    const VRW2 = sandbox.VRWorld;
    const seen = [];
    for (let t = 0; t < VRW2.LEVELS; t++) {
      const lv = VRW2.buildLevelAt(0x5EED + t, t);
      assert(lv.collectibles.length > 15, 'level ' + (t + 1) + ' has loot to draw');
      assert(lv.collectibles.some(c => c.type === 'coin'), 'level ' + (t + 1) + ' has money');
      assert(lv.collectibles.some(c => c.type === 'gem'), 'level ' + (t + 1) + ' has focus shards');
      seen.push(lv.tier);
    }
    assert.deepStrictEqual(seen, [0, 1, 2], 'the three roads are three places');
    assert(level.collectibles.some(c => c.type === 'coin'), 'money exists');
    assert(level.collectibles.some(c => c.type === 'gem'), 'focus shards exist');
  }

  // The banked tests run against the state the *previous* blocks left behind, so
  // they get their own level. Holding a handle across game.start() used to be
  // the normal thing to do; the shop block made the world swap levels, and a
  // stale handle silently made this suite test nothing at all.
  function runEndgameChecks() {
    // God mode survives a restart by design (a walkthrough stays a walkthrough),
    // so the block above has to hand back a normal run. Typed again, the word
    // turns it off -- the same path the player uses.
    if (game.god()) for (const ch of 'iddqd') game.typeWord(ch);
    // --- the boat -----------------------------------------------------------
    game.start();
    assert.strictEqual(game.boat(), null, 'the clock is not running at the start');
    // The port is the end of the last road, not of the first one.
    const p5 = toFinal(game, sandbox);
    // ...and the helper walks there in god mode, which freezes the boat clock
    // on purpose. This block is about the clock, so the walkthrough ends here.
    if (game.god()) for (const ch of 'iddqd') game.typeWord(ch);
    p5.invuln = 1e9;
    p5.x = game.level().finishX - 30 * 48;
    p5.y = (game.level().groundRow - 1) * 48;   // on the lane, not in the void
    p5.vx = 0;
    p5.vy = 0;
    for (let f = 0; f < 3 && !game.boat(); f++) game.tick(1 / 60);
    assert(game.boat(), 'reaching the port starts the boat clock');
    const left0 = game.boat().left;
    for (let f = 0; f < 60; f++) game.tick(1 / 60);
    assert(game.boat().left < left0, 'the clock counts down');

    // Missing it ends the chapter, and it is not a death.
    const b = game.boat();
    b.left = 0.02;
    game.tick(1 / 60);
    for (let f = 0; f < 4 && game.state() === 'playing'; f++) game.tick(1 / 60);
    assert.strictEqual(game.state(), 'lost', 'the boat leaves without you');
    assert.strictEqual(game.missedBoat(), true, 'the miss is recorded');

  }

  // Audio API surface.
  assert.strictEqual(typeof sandbox.VRAudio.matrix, 'function');
  assert.strictEqual(typeof sandbox.VRAudio.nextTrack, 'function');
  const info = sandbox.VRAudio.nextTrack();
  assert(info && info.count === 3, 'three music tracks available');
  assert(/^FM-0[123]$/.test(info.code), 'track cycles through the three-track deck');

  // Input listeners.
  assert((sandbox.__listeners.get('keydown') || []).length > 0, 'keyboard listener');

  // Every asset URL must carry the hash of the file it points at.
  //
  // This is the ammunition bug, stated as a rule. 3.5.0 redrew
  // assets/ammo-box.png but left the URL at ?v=5122c4a0, the hash of the OLD
  // file. The PNG loader and the WebView both cache by full URL, so the phone
  // kept drawing the pre-3.5.0 box for months while the file on disk was
  // already right. A stale stamp is invisible in a screenshot of a fresh
  // checkout and obvious on a phone that has played before, which is the worst
  // possible place to find it.
  {
    const crypto = require('crypto');
    const sha1 = (p) => crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex').slice(0, 8);
    const sources = ['js/audio.js', 'js/world.js', 'js/runner-art.js', 'js/game.js', 'index.html']
      .map((f) => ({ f, src: fs.readFileSync(path.join(ROOT, f), 'utf8') }));
    let checked = 0;
    for (const { f, src } of sources) {
      const re = /assets\/[A-Za-z0-9._-]+\.png(?:\?v=([0-9a-f]*))?/g;
      let m;
      while ((m = re.exec(src))) {
        const rel = m[0].split('?')[0];
        const full = path.join(ROOT, rel);
        // Only the game sheets matter here: the raw/reference art is never
        // loaded by the game, and index.html only links the icons.
        if (!fs.existsSync(full)) continue;
        assert(m[1], rel + ' in ' + f + ' has no cache stamp (?v=…)');
        assert.strictEqual(m[1], sha1(full),
          rel + ' in ' + f + ' is stamped ?v=' + m[1] + ' but the file is ' + sha1(full) +
          ' — a stale stamp means a cached copy can outlive the art');
        checked++;
      }
    }
    assert(checked > 10, 'the cache-stamp check actually looked at the sheets (' + checked + ')');
  }

  for (const f of ['js/audio.js', 'js/world.js', 'js/runner-art.js', 'js/game.js', 'index.html',
    'assets/icon-512.png', 'assets/icon-source.png', 'assets/favicon-32.png',
    'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png']) {
    assert(fs.existsSync(path.join(ROOT, f)), `${f} exists`);
  }
  // The launcher icon is an illustration, so Android ships bitmaps for every
  // density and the manifest must point at the mipmap, not a vector.
  const manifest = fs.readFileSync(path.join(ROOT, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert(manifest.includes('android:icon="@mipmap/ic_launcher"'), 'manifest points at the mipmap icon');
  assert(!fs.existsSync(path.join(ROOT, 'android/app/src/main/res/drawable/ic_launcher.xml')),
    'the old vector icon is gone');
  for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    const p = path.join(ROOT, 'android/app/src/main/res/mipmap-' + d + '/ic_launcher.png');
    assert(fs.existsSync(p), 'launcher bitmap exists: ' + d);
    assert(fs.readFileSync(p).length > 200, 'launcher bitmap is not empty: ' + d);
  }
  // A 512 px PNG always starts with the PNG signature; a truncated or
  // text-written file would fail here instead of on a phone.
  const iconBytes = fs.readFileSync(path.join(ROOT, 'assets/icon-512.png'));
  assert(iconBytes.slice(1, 4).toString() === 'PNG', 'icon-512.png is a real PNG');
  assert(iconBytes.length > 20000, 'icon-512.png carries real artwork');

  // The exported icon files must stay in sync with assets/icon-source.png. When
  // the exporter is available we re-run it and compare the bytes, so a new
  // illustration can never leave the launcher icon or favicons stale.
let iconDrift = 'skipped (exporter deps unavailable)';
try {
  require.resolve('@napi-rs/canvas');
  const os = require('os');
  const exported = path.join(os.tmpdir(), 'vr-icon-' + process.pid);
  fs.mkdirSync(exported, { recursive: true });
  const readIcons = () => ({
    big: fs.readFileSync(path.join(ROOT, 'assets/icon-512.png')),
    fav32: fs.readFileSync(path.join(ROOT, 'assets/favicon-32.png')),
    android: fs.readFileSync(path.join(ROOT, 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png'))
  });
  const before = readIcons();
  const res = require('child_process').spawnSync(process.execPath, [path.join(ROOT, 'scripts/export-icons.js')], {
    cwd: ROOT, encoding: 'utf8'
  });
  assert(res.status === 0, 'icon exporter runs: ' + (res.stderr || '').slice(0, 300));
  const after = readIcons();
  assert(before.big.equals(after.big), 'assets/icon-512.png matches the exporter output (run: npm run icons)');
  assert(before.fav32.equals(after.fav32), 'favicon-32.png matches the exporter output (run: npm run icons)');
  assert(before.android.equals(after.android), 'Android launcher bitmap matches the exporter output (run: npm run icons)');
  iconDrift = 'in sync';
  fs.rmSync(exported, { recursive: true, force: true });
} catch (e) {
  if (e && e.code === 'MODULE_NOT_FOUND') iconDrift = 'skipped (no @napi-rs/canvas)';
  else throw e;
}

  // --- thumbs, not keys ----------------------------------------------------
  // The phone layout is the only interface an APK player ever sees, and it used
  // to be wrong in three ways that a keyboard test could never notice: a held
  // fire button fired exactly once, letting go of the jump did not cut the
  // climb, and the dodge button also crouched because it was wired to "down".
  // All three are driven here through real pointer events on a phone-sized
  // canvas, plus the stick, which replaced the left/right pair.
  {
    const phone = boot();
    const canvasEl = phone.document.getElementById('game');
    // The handlers are real: the phone controls are pointer events, so the test
    // presses where a thumb would press and reads the runner's reaction.
    const press = (type, x, y, id) => canvasEl.pointer(type, x, y, id);
    assert(typeof canvasEl.pointer === 'function', 'the harness can deliver pointer events');
    const g = phone.VRGame;
    g.resize(390, 844);
    const LAY = g.touchLayout();
    assert(LAY.jumpX > 300 && LAY.y > 700, 'the thumb controls sit where a thumb is');
    const ctx = phone.document.getElementById('game').getContext('2d');
    assert(ctx, 'a context is available for the layout');
    g.start();
    for (const ch of 'iddqd') g.typeWord(ch);
    const p = g.player();
    const lv = g.level();
    // a long, flat, open stretch to test movement on
    const solid = (tx, ty) => {
      const t = (tx < 0 || tx >= lv.width || ty < 0 || ty >= lv.rows) ? 0 : lv.tiles[ty * lv.width + tx];
      return t === 1 || t === 2 || t === 4 || t === 5;
    };
    let flat = -1;
    for (let tx = 20; tx < lv.width - 20 && flat < 0; tx++) {
      let ok = true;
      for (let d = 0; d < 10; d++) if (!solid(tx + d, 10) || solid(tx + d, 9) || solid(tx + d, 8)) { ok = false; break; }
      if (ok) flat = tx;
    }
    assert(flat > 0, 'the level has open ground to test on');
    const stand = () => {
      for (let i = 0; i < 3; i++) {
        p.x = flat * 48 + 24; p.y = 10 * 48 - p.h / 2; p.vx = 0; p.vy = 0;
        p.onGround = true; p.invuln = 1e9;
        g.tick(1 / 60);
      }
    };
    for (let i = 0; i < 420; i++) { p.invuln = 1e9; if (g.preamble()) g.skipPreamble(); g.tick(1 / 60); }
    stand();
    // 1. down crouches, and the dodge flag is a separate thing
    const t = g.touch();
    t.down = true;
    for (let i = 0; i < 6; i++) { p.invuln = 1e9; g.tick(1 / 60); }
    assert.strictEqual(p.ducking, true, 'down on the stick crouches');
    t.down = false;
    for (let i = 0; i < 8; i++) { p.invuln = 1e9; g.tick(1 / 60); }
    assert.strictEqual(p.ducking, false, 'and letting go stands him back up');
    // 2. the stick is one thumb, not two buttons: press anywhere on the left
    // side, drag right and he runs; drag back and he turns; drag down and he
    // slides. No aiming required, which is the whole point of a floating stick.
    stand();
    const SX = 70, SY = 760;
    press('pointerdown', SX, SY, 21);
    for (let i = 0; i < 4; i++) { p.invuln = 1e9; g.tick(1 / 60); }
    assert(p.vx === 0, 'a thumb resting on the stick does not run');
    press('pointermove', SX + 80, SY, 21);
    for (let i = 0; i < 20; i++) { p.invuln = 1e9; g.tick(1 / 60); }
    assert(p.vx > 200, 'dragging the stick right runs him right');
    press('pointermove', SX - 80, SY, 21);
    for (let i = 0; i < 26; i++) { p.invuln = 1e9; g.tick(1 / 60); }
    assert(p.vx < -100, 'and dragging it back turns him around');
    press('pointermove', SX, SY + 80, 21);
    for (let i = 0; i < 10; i++) { p.invuln = 1e9; g.tick(1 / 60); }
    assert.strictEqual(p.ducking, true, 'dragging it down is a slide');
    press('pointerup', SX, SY + 80, 21);
    for (let i = 0; i < 10; i++) { p.invuln = 1e9; g.tick(1 / 60); }
    assert.strictEqual(p.ducking, false, 'letting go of the stick stands him up');

    // 3. holding fire keeps firing, at the weapon's own rate, and stops on
    // release. A tap-to-shoot button on a 0.22 s cooldown is one shot per fight.
    stand();
    // Mirror the layout the game uses, insets included (the harness reports a
    // flat 0px inset here, so the floor of 16 is what applies).
    const r = LAY.r;
    const by = LAY.y;
    const jumpX = LAY.jumpX;
    const fireX = LAY.fireX, fireY = LAY.fireY;
    // Count shots at the muzzle, not in the air: a blaster round lives ~0.6 s
    // and may be gone by the time the loop ends.
    let shots = 0;
    const countShot = () => {
      const before = p.fireCooldown;
      g.tick(1 / 60);
      if (p.fireCooldown > before + 0.1) shots++;
    };
    // Diagnostics: the run must actually be live here.
    assert.strictEqual(g.state(), 'playing', 'the touch block runs a live game');
    // The buttons only exist as hit boxes once they have been drawn, so paint a
    // frame first -- exactly what the browser does before a finger lands.
    phone.__frame(4900);
    phone.__frame(4920);
    press('pointerdown', fireX, fireY, 31);
    {
      // where did the game think the buttons were?
      const btns = (function () { return null; })();
      // probe directly: does the hit test find anything there at all?
      const probe = canvasEl;
      assert.strictEqual(g.hitAt(fireX, fireY), 'fire',
        'hit test at the fire button (got ' + g.hitAt(fireX, fireY) + ')');
      assert.strictEqual(g.touch().fire, true,
        'the fire button is under the thumb (fire ' + Math.round(fireX) + ',' + Math.round(fireY) +
        ', jump ' + Math.round(jumpX) + ',' + Math.round(by) + ', r ' + Math.round(r) + ')');
    }
    for (let i = 0; i < 90; i++) { p.invuln = 1e9; countShot(); }
    assert(shots >= 4, 'holding fire fires again and again (' + shots + ' shots in 1.5 s, state ' + g.state() + ', t.fire ' + g.touch().fire + ')');
    press('pointerup', fireX, fireY, 31);
    shots = 0;
    for (let i = 0; i < 60; i++) { p.invuln = 1e9; countShot(); }
    assert.strictEqual(shots, 0, 'and releasing it stops the fire');

    // 4. letting go of jump cuts the climb, like letting go of Space: a tap is
    // a hop, a hold is the full double jump.
    stand();
    p.jumps = 0;
    phone.__frame(5000);
    press('pointerdown', jumpX, by, 41);
    g.tick(1 / 60);
    g.tick(1 / 60);
    const vyBefore = p.vy;
    press('pointerup', jumpX, by, 41);
    assert(vyBefore < -300, 'the jump pad launches him');
    assert(p.vy > vyBefore * 0.8, 'and releasing it cuts the climb (' + Math.round(vyBefore) + ' -> ' + Math.round(p.vy) + ')');

    // 5. dodge is its own verb now: it dashes without crouching first
    stand();
    p.focus = 100;
    p.dodgeCooldown = 0;
    const dodgeX = LAY.dodgeX, dodgeY = LAY.dodgeY;
    phone.__frame(5100);
    press('pointerdown', dodgeX, dodgeY, 51);
    for (let i = 0; i < 3; i++) { p.invuln = 1e9; g.tick(1 / 60); }
    assert(p.dodge > 0, 'the ⤨ button dodges');
    assert.strictEqual(p.ducking, false, 'and it no longer crouches on the way');
    press('pointerup', dodgeX, dodgeY, 51);
  }

  // --- the phone is a device, not a small window ----------------------------
  // A tablet has touch controls too, so the hero chip must not sit under the
  // stick, and the controls must clear the home-gesture bar: the layout is
  // computed from the safe-area inset, not from a constant.
  {
    const tab = boot();
    const g = tab.VRGame;
    const el = tab.document.getElementById('game');
    g.start();
    const withInset = (inset) => {
      tab.getComputedStyle = () => ({ getPropertyValue: (k) => (k === '--sab' ? inset : '0px') });
      g.resize(1024, 768);
      return g.touchLayout();
    };
    const flat = withInset('0px');
    const notched = withInset('34px');
    assert(notched.y < flat.y, 'the buttons lift off a home-gesture bar (' + flat.y + ' -> ' + notched.y + ')');
    assert(flat.y + flat.r <= 768, 'and the jump pad fits on the screen');
    // a tablet is a touch device: no hero chip in the corner, because that is
    // where the stick is
    tab.getComputedStyle = () => ({ getPropertyValue: () => '0px' });
    g.resize(1024, 768);
    tab.__frame(6100);
    // the chip draws nothing at all on a touch screen: the frame is still clean
    assert.strictEqual(el.getContext('2d').globalAlpha, 1, 'a painted tablet frame is clean');
  }

  // --- landscape is its own layout -----------------------------------------
  // Portrait is roomy: 23 tiles of world height and a corner for every control.
  // A phone held sideways has ~390 px of height, an 11-tile window, and two
  // thumbs on the bottom third. So the layout there is computed from the SHORT
  // side, the small verbs sit in a row above the big ones rather than stacked
  // into the middle of the screen, and the HUD collapses to two corner columns.
  {
    const land = boot();
    const g = land.VRGame;
    const el = land.document.getElementById('game');
    land.getComputedStyle = () => ({ getPropertyValue: () => '0px' });
    // This is a phone: ask the debug handle for the touch state, which is what
    // the browser's `ontouchstart` detection does on a real device.
    g.touch();
    g.start();
    const sizes = [
      [844, 390], [780, 360], [926, 428], // phones held sideways
      [960, 540], [1280, 800] // landscape tablet viewports
    ];
    for (const [w, h] of sizes) {
      g.resize(w, h);
      const L = g.touchLayout();
      const tag = w + 'x' + h;
      assert(L.landscape === true, tag + ' is recognised as landscape');
      assert(L.y + L.r <= h, tag + ': the jump pad fits inside the screen');
      assert(L.stickX - L.r > 0 && L.jumpX + L.r <= w, tag + ': the controls are on the screen');
      // the five thumb targets are five different targets. The buttons only
      // exist as hit boxes once a frame has drawn them, so paint one first --
      // the browser does exactly this before a thumb arrives.
      land.__frame(7200 + w);
      el.pointer('pointerdown', 1, 1, 90); el.pointer('pointerup', 1, 1, 90);
      // A frame after the resize has to have PAINTED the touch controls for the
      // hit boxes to exist; if the state is not "playing" only the HUD draws.
      assert.strictEqual(g.state(), 'playing', tag + ': the run is live while the layout is checked');
      assert.strictEqual(g.hitAt(L.jumpX, L.y), 'jump', tag + ': the painted jump pad matches the layout');
      assert.strictEqual(g.hitAt(L.stickX, L.stickY), null, tag + ': the stick has no button under it');
      assert.strictEqual(g.hitAt(L.jumpX, L.y), 'jump',
        tag + ': jump is where it says (jump ' + Math.round(L.jumpX) + ',' + Math.round(L.y) +
        ', r ' + Math.round(L.r) + ', h ' + h + ', got ' + g.hitAt(L.jumpX, L.y) +
        ', layout ' + JSON.stringify(g.touchLayout()).slice(0, 200) + ')');
      assert.strictEqual(g.hitAt(L.fireX, L.fireY), 'fire', tag + ': fire is where it says');
      assert.strictEqual(g.hitAt(L.focusX, L.focusY), 'focus', tag + ': focus is where it says');
      assert.strictEqual(g.hitAt(L.dodgeX, L.dodgeY), 'dodge', tag + ': dodge is where it says');
      // the small verbs sit above the big ones, one over each column, never in
      // the middle of the play area
      assert(L.focusY < L.y && L.dodgeY < L.fireY, tag + ': the small verbs are above the big ones');
      assert(Math.abs(L.focusX - L.jumpX) < L.r, tag + ': focus sits over jump');
      assert(Math.abs(L.dodgeX - L.fireX) < L.r, tag + ': dodge sits over fire');
      assert(L.focusY - L.focusR > h * 0.4, tag + ': nothing is left in the middle of the road');
      // the runner is framed lower, so the play area above him has room
      const p = g.player();
      for (let f = 0; f < 40; f++) { p.invuln = 1e9; g.tick(1 / 60); }
      const sp = g.screenPos();
      assert(sp.y < h * 0.66, tag + ': the runner sits lower on a wide screen (' + Math.round(sp.y) + '/' + h + ')');
      land.__frame(7000 + w);
    }
    // and portrait is untouched by any of it
    g.resize(390, 844);
    const P = g.touchLayout();
    assert(!P.landscape, 'a portrait phone is not landscape');
    assert(P.focusY < P.y && P.dodgeY < P.y, 'portrait keeps its corner stack');
  }

  // --- the frame is drawn, and the canvas comes back clean ------------------
  // Rendering is not optional: a restore without its save does not crash, it
  // just paints the rest of the run somewhere else. The report that started this
  // was "the hero was not drawn, then the HUD slid across the screen and the
  // sector card never appeared" -- one unbalanced restore in the enemy draw, and
  // every later frame was off. So the smoke test paints real frames through the
  // real frame loop and checks the context after each one.
  {
    if (!sandbox.__frame) throw new Error('the frame loop schedules itself');
    // The balance state of THIS sandbox's canvas: other boots in the suite get
    // their own, and a leak in this frame loop must not be judged by another.
    const bal = sandbox.__canvasBalance;
    const clean = (label) => {
      assert.strictEqual(bal.depth, 0, 'the canvas is left untransformed after ' + label);
      assert.strictEqual(bal.underflows.length, 0, 'no restore without a save (' + (bal.underflows[0] || '') + ')');
      const m = bal.ctx.getTransform();
      assert(Math.abs(m.a - 1) < 1e-6 && Math.abs(m.b) < 1e-6 && Math.abs(m.c) < 1e-6 &&
        Math.abs(m.d - 1) < 1e-6 && Math.abs(m.e) < 1e-6 && Math.abs(m.f) < 1e-6,
        'the canvas transform is back to its own scale after ' + label);
      assert.strictEqual(bal.ctx.globalAlpha, 1, 'the canvas alpha is back to 1 after ' + label);
      assert.strictEqual(bal.ctx.globalCompositeOperation, 'source-over',
        'the blend mode is back to normal after ' + label + ' (it is ' + bal.ctx.globalCompositeOperation + ')');
    };
    let clock = 1000;
    const paint = (label) => {
      bal.depth = 0;
      clock += 16;
      sandbox.__frame(clock);
      clean(label);
    };
    // The leak lived in the branch that draws an *illustrated* enemy: a sprite
    // frame plus its lens glow. Headless the PNGs never decode, so that branch
    // only runs when art reports itself ready -- which is exactly the browser
    // case. Pretend the sheets are in, then stand next to every enemy type.
    const art = sandbox.RunnerArt;
    const realEnemyReady = art.enemyReady;
    const realDrawEnemy = art.drawEnemy;
    art.enemyReady = function () { return true; };
    art.drawEnemy = function () { return true; };

    game.start();
    const runner = game.player();
    for (let f = 0; f < 4; f++) {
      runner.invuln = 1e9;
      paint('the opening frames');
    }
    // Each enemy type gets its own painted frames: every branch of drawEnemies
    // has its own save, and one of them used to hand the canvas back crooked.
    const kinds = Array.from(new Set(level.enemies.map(e => e.type)));
    assert(kinds.length >= 3, 'the level still fields several enemy types');
    for (const kind of kinds) {
      const foe = level.enemies.filter(e => e.type === kind && e.alive !== false)[0];
      if (!foe) continue;
      game.menu();
      game.start();
      const near = game.player();
      near.x = foe.x - 40;
      near.y = foe.y - 20;
      near.invuln = 1e9;
      for (let f = 0; f < 3; f++) {
        near.invuln = 1e9;
        game.tick(1 / 60);
        paint('an illustrated ' + kind);
      }
    }
    art.enemyReady = realEnemyReady;
    art.drawEnemy = realDrawEnemy;
    // Raise the location card so it is on screen while painting: the card is
    // drawn last, and it was the thing that stopped appearing. A card is now
    // raised by arriving on a road -- through the yard door -- not by crossing
    // a line inside one.
    game.menu();
    game.start();
    const walker = game.player();
    walker.invuln = 1e9;
    if (!game.god()) game.toggleGod();
    walker.x = game.level().finishX + 12;
    walker.y = (game.level().groundRow - 1) * 48;
    let cardSeen = false;
    for (let f = 0; f < 240 && !cardSeen; f++) {
      walker.invuln = 1e9;
      game.tick(1 / 60);
      paint('walking into the yard');
      if (game.yard()) { game.leaveYard(); cardSeen = !!game.preamble(); }
    }
    assert(cardSeen, 'leaving the yard raises the location card');
    // and it is drawn: a card on screen for a whole second of frames
    for (let f = 0; f < 8; f++) paint('the location card');

    // --- the hero is on screen, at full strength, always --------------------
    // The report was "the hero vanished again", and it was not the camera or a
    // body buried in the floor: the invulnerability blink drew him at 35%
    // alpha for the whole grace window -- at spawn, after a spare body, after a
    // fall rescue, and for over two seconds after every sector card. On a dark
    // road that is a missing hero. Grace is a glow around the body now, so the
    // body itself must never fall below a readable alpha on a playing frame.
    {
      const art3 = sandbox.RunnerArt;
      const realDraw = art3.draw;
      const seen = [];
      const capture = function (c, anim, tick, x, y, w, h, flip, alpha, tint) {
        // Only the hero's own call: the ghosts pass a tint, the HUD bust is a
        // different size, and the location card draws him too.
        if (!tint && w > 40) seen.push(alpha);
        return realDraw.apply(this, arguments);
      };
      art3.draw = capture;
      const lowest = (label, frames) => {
        // The card draws the hero too, and a card is a moment, not the road: the
        // rule is about the frames the player is actually PLAYING.
        seen.length = 0;
        for (let f = 0; f < frames; f++) {
          while (game.preamble()) game.skipPreamble();
          paint(label);
        }
        const min = seen.length ? Math.min.apply(null, seen) : 1;
        assert(min >= 0.55, label + ': the hero is drawn at ' + min.toFixed(2) +
          ' alpha, which is invisible on a dark road');
        // And the shimmer is a shimmer, not a strobe: the hero may dip on some
        // of the frames, but the point of the report was a body that mostly was
        // not there. Half the frames dim was the old cloak; the rule now is that
        // most frames are the hero at full strength.
        // (The card draws him too, and a card is a moment, not the road.)
        const dim = seen.filter(a => a < 0.999).length;
        assert(dim < seen.length * 0.75, label + ': the hero flickers on ' + dim + ' of ' +
          seen.length + ' frames');
      };
      game.start();
      const hero = game.player();
      lowest('the opening grace', 30);
      // After a spare body: full HP, 2.2 s of grace, at the checkpoint.
      hero.invuln = 0;
      hero.hp = 1;
      game.bullets().push({ x: hero.x + 14, y: hero.y, vx: -420, vy: 0, r: 6, friendly: false, life: 2, color: '#ff4d5a' });
      game.tick(1 / 60);
      assert(game.state() === 'playing', 'the spare-body rewind still keeps the run alive');
      assert(game.player().invuln > 0, 'the rewind still grants grace');
      // ...and the man who caught him is not standing over the pod he rebuilt in.
      // A rewind that lands the runner on the same copy is a rewind into the same
      // death: the checkpoint IS where the fight was a moment ago.
      {
        const cp = game.level().checkpoints[0];
        game.player().spawnX = cp.x;
        game.player().spawnY = cp.y;
        // a copy right where he will stand, the way a pursuit catches him
        game.agents().push({
          type: 'agent', kind: 'copy', x: cp.x + 20, y: cp.y, w: 30, h: 48,
          hp: 12, maxHp: 12, alive: true, state: 'fight', stateTime: 1, dir: -1
        });
        game.player().invuln = 0;
        game.player().hp = 1;
        game.bullets().push({ x: game.player().x + 14, y: game.player().y, vx: -420, vy: 0, r: 6, friendly: false, life: 2, color: '#ff4d5a' });
        game.tick(1 / 60);
        const camped = game.agents().filter((a) => a.alive && a.type === 'agent');
        assert.strictEqual(camped.length, 0,
          'a spare body sends John away: he does not camp the pod he was killed at');
        assert.strictEqual(game.pursuit(), null, 'the skirmish ends with him');
      }
      lowest('the spare-body grace', 60);
      // After a fall rescue in god mode.
      if (!game.god()) game.toggleGod();
      const gp = game.player();
      // A pit on the road he is actually on: a sector-3 tile is off the end of
      // level 1, and dropping him there is a teleport out of the world.
      gp.x = Math.min(game.level().finishX - 40 * 48, gp.x + 30 * 48);
      gp.y = 4000;
      game.tick(1 / 60);
      assert(game.player().invuln > 0, 'the fall rescue still grants grace');
      assert(game.player().y < 4000, 'the rescue still pulls him out of the pit');
      lowest('the fall-rescue grace', 60);
      game.toggleGod();
      // And walking across a sector border keeps him readable once the card
      // closes: that is the exact moment the report described.
      game.start();
      const crosser = game.player();
      if (!game.god()) game.toggleGod();
      crosser.x = game.level().finishX + 12;
      crosser.y = (level.groundRow - 1) * 48;
      for (let f = 0; f < 240 && !game.yard(); f++) game.tick(1 / 60);
      if (game.yard()) game.leaveYard();
      // the arrival grace is the moment the report described: the card closes
      // and the hero is standing on a new road, blinking
      game.player().invuln = 2;
      for (let f = 0; f < 120 && game.preamble(); f++) { game.player().invuln = 2; game.tick(1 / 60); }
      lowest('the frame after the location card', 40);
      if (game.god()) game.toggleGod();
      art3.draw = realDraw;
    }
  }

  // --- nothing spawns, or lives, inside the level --------------------------
  // The road rolls its walkers while it is still a floor, and the platforms,
  // staircases and overhangs are built afterwards, on top of where a monster had
  // already been placed. A mech in the middle of a staircase and a drone inside a
  // floating block were on the first and the third road of every single run.
  //
  // Three separate ways a body ends up in concrete, one check for all of them:
  //   1. placed there at spawn (the platforms came after it),
  //   2. flying through it (a flyer had no collision at all),
  //   3. diving into it (a hunter follows the runner's head into a step).
  {
    const VRW7 = sandbox.VRWorld;
    const inside = (lv, e) => {
      const x0 = Math.floor((e.x - e.w / 2) / 48), x1 = Math.floor((e.x + e.w / 2) / 48);
      const y0 = Math.floor((e.y - e.h / 2) / 48), y1 = Math.floor((e.y + e.h / 2) / 48);
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          if (tx < 0 || tx >= lv.width || ty < 0 || ty >= lv.rows) return true;
          const t = lv.tiles[ty * lv.width + tx];
          if (t === 1 || t === 2 || t === 4 || t === 5) return true;
        }
      }
      return false;
    };
    const report = [];
    for (let tier = 0; tier < VRW7.LEVELS; tier++) {
      const g8 = boot().VRGame;
      g8.start();
      if (!g8.god()) g8.toggleGod();
      for (let k = 0; k < tier; k++) g8.nextLevel();
      const lv = g8.level();
      const p8 = g8.player();
      // at spawn
      for (const e of g8.enemies()) {
        if (e.alive && inside(lv, e)) report.push('level ' + (tier + 1) + ': ' + e.type +
          ' spawns inside the map at x=' + Math.round(e.x) + ' y=' + Math.round(e.y));
      }
      // and through ten seconds of a fight it cannot lose (god mode keeps the
      // runner alive; the monsters still move, dive and follow)
      p8.invuln = 1e9;
      for (let f = 0; f < 600; f++) {
        p8.invuln = 1e9;
        g8.tick(1 / 60);
        for (const e of g8.enemies()) {
          if (!e.alive || e.type === 'agent') continue;
          if (inside(lv, e)) report.push('level ' + (tier + 1) + ': ' + e.type +
            ' is inside the map at x=' + Math.round(e.x) + ' y=' + Math.round(e.y) +
            ' after ' + f + ' frames');
        }
        if (report.length > 6) break;
      }
    }
    assert.deepStrictEqual(report, [],
      'a monster is standing in the geometry:\n  ' + report.slice(0, 8).join('\n  '));
  }

  // --- the signs over the road --------------------------------------------
  // The three control panels are the first thing a new player reads, and each one
  // must hang in open air over its own piece of the road: a panel buried in a
  // platform reads as a broken slab with a caption sticking out, and the third
  // road has steps exactly at the height the panels used to be pinned to.
  {
    const VRW6 = sandbox.VRWorld;
    const solidT = (lv, tx, ty) => {
      if (ty < 0 || ty >= lv.rows) return false;
      const t = lv.tiles[ty * lv.width + tx];
      return t === 1 || t === 2 || t === 4 || t === 5;
    };
    for (let tier = 0; tier < VRW6.LEVELS; tier++) {
      const g6 = boot().VRGame;
      g6.start();
      if (!g6.god()) g6.toggleGod();
      for (let k = 0; k < tier; k++) g6.nextLevel();
      const lv = g6.level();
      assert(lv.signs.length >= 3, 'every road opens with the control panels');
      for (const sign of lv.signs) {
        const tx = Math.floor(sign.x / 48);
        const ty = Math.floor((sign.y - 12) / 48);      // the panel's own box
        assert(!solidT(lv, tx, ty) && !solidT(lv, tx, ty + 1),
          'the panel "' + sign.text + '" hangs in open air on level ' + (tier + 1) +
          ' (tile ' + tx + ',' + ty + ')');
      }
    }
  }

  // --- the run as three roads ----------------------------------------------
  // Each level is one place, as long as the whole game used to be, with its own
  // roster, its own boss and its own ending. These are the invariants the split
  // is made of; a regression in any of them is a level that quietly stopped
  // being a level.
  {
    const VRW5 = sandbox.VRWorld;
    const g5 = boot().VRGame;
    g5.start();
    let visited = 0;
    while (g5.tier() < VRW5.LEVELS - 1) {
      const lv = g5.level();
      assert.strictEqual(lv.isFinal, false, 'level ' + (g5.tier() + 1) + ' is not the finale');
      assert(lv.boss && lv.bossName, 'level ' + (g5.tier() + 1) + ' names its boss');
      // The gate holds while the boss stands, in god mode it opens.
      if (!g5.god()) g5.toggleGod();
      g5.player().x = lv.finishX + 12;
      g5.player().y = (lv.groundRow - 1) * 48;
      for (let f = 0; f < 8 && !g5.yard(); f++) g5.tick(1 / 60);
      assert(g5.yard(), 'a level ends in the yard, not in nothing');
      assert(g5.yard().items.length === 3, 'the yard sells three things');
      for (const it of g5.yard().items) {
        assert(it.cost > 0 && it.name, 'the yard item is priced and named: ' + it.id);
      }
      g5.leaveYard();
      if (g5.preamble()) g5.skipPreamble();
      assert.strictEqual(g5.tier(), visited + 1, 'the yard is the only door forward');
      assert.strictEqual(g5.state(), 'playing', 'the next road is playable at once');
      assert.strictEqual(g5.player().weapon, 'blaster', 'the weapon does not travel');
      assert(g5.player().maxHp >= 3, 'the body keeps its ceiling');
      visited++;
    }
    const fin = g5.level();
    assert.strictEqual(fin.isFinal, true, 'level 3 is the finale');
    assert.strictEqual(fin.boss, 'interceptor', 'the finale belongs to the Interceptor');
    assert.strictEqual(visited, VRW5.LEVELS - 1, 'two yards lead to the pier');

    // The boss gate: walking into the gate before the boss is down is a wall.
    const g6 = boot().VRGame;
    g6.start();
    if (g6.god()) g6.toggleGod();
    const l6 = g6.level();
    const p6 = g6.player();
    p6.invuln = 1e9;
    p6.x = l6.finishX - 20 * 48;
    p6.y = (l6.groundRow - 1) * 48;
    g6.hold('right', true);
    for (let f = 0; f < 240; f++) { p6.invuln = 1e9; g6.tick(1 / 60); }
    g6.hold('right', false);
    assert(p6.x <= l6.finishX - 15 * 48, 'the gate holds while the boss stands');
    assert.strictEqual(g6.yard(), null, 'and the yard is not open yet');

    // With the boss beaten the gate opens and the road runs to the yard.
    l6.bossFight.done = true;
    l6.bossBeaten = true;
    // This is a platformer: a runner who only holds "right" stops at the first
    // step, which is the game working, not the gate. He jumps like a player.
    g6.hold('right', true);
    for (let f = 0; f < 900 && !g6.yard(); f++) {
      p6.invuln = 1e9;
      if (p6.onGround && Math.abs(p6.vx) < 20) g6.hold('jump', true);
      g6.tick(1 / 60);
      g6.hold('jump', false);
    }
    g6.hold('right', false);
    assert(g6.yard(), 'and it opens when he is down');
  }

  // --- regression: world sanitiser & arena-free checkpoints across seeds ----
  {
    const VRW8 = sandbox.VRWorld;
    const TILE = VRW8.TILE || 48;
    const GROUND_SOLID = { 1: 1, 2: 1, 4: 1, 5: 1 };
    const SPAWN_SOLID = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 };
    for (let s = 0; s < 12; s++) {
      for (let tier = 0; tier < VRW8.LEVELS; tier++) {
        const seed = (0xC0FFEE ^ Math.imul(0x9E3779B1, tier + 1 + s * 7)) >>> 0;
        const lv = VRW8.buildLevelAt(seed, tier);
        const tile = (tx, ty) => (tx >= 0 && tx < lv.width && ty >= 0 && ty < lv.rows) ? lv.tiles[ty * lv.width + tx] : 0;
        for (const e of lv.enemies) {
          const me = VRW8.makeEnemy(e);
          const w = me.w, h = me.h;
          const x0 = Math.floor((e.x - w / 2) / TILE), x1 = Math.floor((e.x + w / 2) / TILE);
          const y0 = Math.floor((e.y - h / 2) / TILE), y1 = Math.floor((e.y + h / 2) / TILE);
          for (let ty = y0; ty <= y1; ty++) {
            for (let tx = x0; tx <= x1; tx++) {
              assert(!SPAWN_SOLID[tile(tx, ty)],
                'seed ' + seed + ' tier ' + tier + ': ' + e.type + ' spawns inside solid tile (' + tx + ',' + ty + ')');
            }
          }
          if (e.type === 'walker' || e.type === 'shielder') {
            const floorTy = Math.floor((e.y + h / 2 + 1) / TILE);
            const txc = Math.floor(e.x / TILE);
            assert(GROUND_SOLID[tile(txc, floorTy)],
              'seed ' + seed + ' tier ' + tier + ': ground enemy ' + e.type + ' lacks floor at (' + txc + ',' + floorTy + ')');
          }
        }
        const bossF = (lv.agentFights || []).find(f => f.boss);
        if (bossF) {
          const ax0 = bossF.x - 6 * TILE, ax1 = bossF.x + 6 * TILE;
          for (const cp of lv.checkpoints || []) {
            assert(cp.x < ax0 || cp.x >= ax1,
              'seed ' + seed + ' tier ' + tier + ': checkpoint x=' + cp.x + ' sits inside boss arena [' + ax0 + ',' + ax1 + ')');
          }
        }
        for (let tx = 1; tx < lv.width - 1; tx++) {
          if (tile(tx, lv.groundRow - 2) === 5) {
            assert(tile(tx, lv.groundRow - 1) === 0 &&
              tile(tx - 1, lv.groundRow - 1) === 0 &&
              tile(tx + 1, lv.groundRow - 1) === 0,
              'seed ' + seed + ' tier ' + tier + ': overhang at x=' + tx + ' has blocked slide lane');
          }
        }
      }
    }
  }

  // --- regression: !lifelineUsed pit respawn without spare echoes ----------
  {
    const sbLife = boot();
    const gLife = sbLife.VRGame;
    gLife.start();
    if (gLife.preamble()) gLife.skipPreamble();
    const pLife = gLife.player();
    // Spend the starting spare echo so echoes === 0 and lifelineUsed is still false.
    pLife.hp = 1;
    pLife.invuln = 0;
    pLife.y = 4000;
    gLife.tick(1 / 60);
    assert.strictEqual(gLife.lives(), 0, 'spare body spent first');
    assert.strictEqual(gLife.state(), 'playing', 'still playing after spare body');
    // Now drop into a pit with 0 spare bodies and !lifelineUsed: lifeline saves at 2 HP.
    pLife.invuln = 0;
    pLife.y = 4000;
    gLife.tick(1 / 60);
    assert.strictEqual(gLife.state(), 'playing', '!lifelineUsed pit fall rescues instead of gameover');
    assert.strictEqual(pLife.hp, 2, 'lifeline restores 2 HP on pit rescue');
    assert(pLife.y < 800 && pLife.invuln > 0, 'lifeline returns player cleanly to safe height with grace');
  }

  // --- regression: boss spread shots & glitch twin updates during telegraph --
  {
    for (let tier = 0; tier < 3; tier++) {
      const sbB = boot();
      const gB = sbB.VRGame;
      gB.start();
      for (let t = 0; t < tier; t++) {
        gB.nextLevel();
        if (gB.yard()) gB.leaveYard();
      }
      if (gB.preamble()) gB.skipPreamble();
      if (!gB.god()) gB.toggleGod();
      const lv = gB.level();
      const bf = lv.agentFights.find(f => f.boss);
      assert(bf, 'tier ' + tier + ' has boss fight');
      const expectedSpread = (gB.bosses()[bf.boss] && gB.bosses()[bf.boss].spread) || 1;
      gB.player().x = bf.x - 40;
      gB.player().y = (lv.groundRow - 1) * 48;
      let maxBossFan = 0;
      for (let f = 0; f < 600; f++) {
        gB.tick(1 / 60);
        const fan = gB.bullets().filter(b => b.fromAgent).length;
        if (fan > maxBossFan) maxBossFan = fan;
        if (maxBossFan >= expectedSpread) break;
      }
      assert(maxBossFan >= expectedSpread,
        'tier ' + tier + ' boss (' + bf.boss + ') fired expected spread ' + expectedSpread + ', saw ' + maxBossFan);
    }

    // Glitch agent (non-boss) keeps moving twin and counting swapTimer during telegraph.
    const sbT = boot();
    const gT = sbT.VRGame;
    gT.start();
    if (gT.preamble()) gT.skipPreamble();
    if (!gT.god()) gT.toggleGod();
    const lvT = gT.level();
    const gf = lvT.agentFights[0];
    gf.boss = null;
    gf.kind = 'glitch';
    gT.player().x = gf.x - 40;
    gT.player().y = (lvT.groundRow - 1) * 48;
    let seenTel = false, twinMoved = false, swapTicked = false;
    let prevTwinX = null, prevSwap = null;
    for (let f = 0; f < 720; f++) {
      gT.tick(1 / 60);
      const ag = gT.agents().find(a => a.alive && a.kind === 'glitch');
      if (ag && ag.twin && ag.twin.alive) {
        if (ag.telegraph > 0) {
          seenTel = true;
          if (prevTwinX !== null && Math.abs(ag.twin.x - prevTwinX) > 0.001) twinMoved = true;
          if (prevSwap !== null && ag.swapTimer < prevSwap) swapTicked = true;
          assert.strictEqual(ag.twin.dir, -ag.dir, 'glitch twin dir opposes agent during telegraph');
          assert.strictEqual(ag.twin.y, ag.y, 'glitch twin y tracks agent during telegraph');
        }
        prevTwinX = ag.twin.x;
        prevSwap = ag.swapTimer;
      }
      if (seenTel && twinMoved && swapTicked) break;
    }
    assert(seenTel && twinMoved && swapTicked, 'glitch twin updates and ticks swap timer during telegraph');
  }

  // --- regression: mobile layout balance, preamble touch suppression & pointer modal guards ---
  {
    for (const [w, h] of [[390, 844], [844, 390]]) {
      const sbM = boot();
      const gM = sbM.VRGame;
      const canvasM = sbM.document.getElementById('game');
      const paint = (ms) => {
        if (typeof sbM.__frame === 'function') sbM.__frame(ms);
        assert.strictEqual(sbM.__canvasBalance.depth, 0, w + 'x' + h + ' save/restore depth balanced');
        assert.strictEqual(sbM.__canvasBalance.underflows.length, 0, w + 'x' + h + ' no restore underflows');
      };
      gM.resize(w, h);
      gM.touch();
      let now = 16;
      paint(now); // menu
      gM.start();
      now += 200;
      paint(now); // legend card

      // Preamble suppresses touch buttons and pointer tap dismisses it without firing.
      gM.startPreamble(1);
      for (let i = 0; i < 6; i++) { now += 16; paint(now); }
      assert(!/\b(left|right|jump|fire|focus|dodge)@/.test(gM.drawnButtons()),
        w + 'x' + h + ' preamble suppresses touch controls');
      const bullets0 = gM.bullets().length;
      canvasM.pointer('pointerdown', w * 0.8, h * 0.5, 1);
      canvasM.pointer('pointerup', w * 0.8, h * 0.5, 1);
      assert.strictEqual(gM.preamble(), null, w + 'x' + h + ' tap skips preamble via endPreamble');
      assert.strictEqual(gM.bullets().length, bullets0, w + 'x' + h + ' preamble tap does not fire');

      // Shop modal blocks non-shop taps from firing.
      const cp0 = gM.level().checkpoints[0];
      gM.player().x = cp0.x;
      gM.player().y = cp0.y + 20;
      for (let i = 0; i < 4; i++) { now += 16; paint(now); }
      assert(gM.openShop(), w + 'x' + h + ' openShop');
      now += 16; paint(now);
      const bShop = gM.bullets().length;
      canvasM.pointer('pointerdown', 12, 12, 2);
      canvasM.pointer('pointerup', 12, 12, 2);
      assert(gM.shop() !== null, w + 'x' + h + ' outside tap keeps shop open');
      assert.strictEqual(gM.bullets().length, bShop, w + 'x' + h + ' shop blocks pointer fallthrough');
      gM.closeShop();

      // Loadout renders cleanly and blocks outside pointer taps.
      gM.nextLevel(); if (gM.yard()) gM.leaveYard();
      gM.nextLevel(); if (gM.yard()) gM.leaveYard();
      if (gM.preamble()) gM.skipPreamble();
      for (const f of gM.fights()) f.done = true;
      for (const e of gM.enemies()) if (e.type === 'agent') e.alive = false;
      gM.player().x = gM.level().finishX + 10;
      gM.player().y = (gM.level().groundRow - 1) * 48;
      for (let i = 0; i < 6; i++) { now += 16; paint(now); }
      assert.strictEqual(gM.state(), 'loadout', w + 'x' + h + ' reached loadout');
      assert(gM.drawnButtons().includes('board@'), w + 'x' + h + ' loadout draws board button');
      canvasM.pointer('pointerdown', 10, 10, 3);
      canvasM.pointer('pointerup', 10, 10, 3);
      assert.strictEqual(gM.state(), 'loadout', w + 'x' + h + ' outside tap stays in loadout');
    }
  }

  process.stdout.write('ok - neon protocol smoke test (icons: ' + iconDrift + ')\n');
}

try {
  main();
} catch (err) {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
}
