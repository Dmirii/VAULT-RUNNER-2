#!/usr/bin/env node
/**
 * Headless smoke test for VAULT RUNNER.
 *
 * Loads js/audio.js, js/world.js and js/game.js into a Node VM with a fake
 * canvas/DOM, then exercises the state machine, world generator, scoring,
 * pickups, collisions and persistence. No browser, Android SDK or audio device.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

function makeContext2d() {
  const gradient = { addColorStop() {} };
  return {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    lineCap: 'butt',
    lineJoin: 'miter',
    setTransform() {},
    save() {},
    restore() {},
    translate() {},
    scale() {},
    rotate() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    arcTo() {},
    ellipse() {},
    rect() {},
    clip() {},
    fill() {},
    stroke() {},
    fillRect() {},
    strokeRect() {},
    fillText() {},
    measureText(t) { return { width: String(t).length * 8 }; },
    createLinearGradient() { return gradient; },
    createRadialGradient() { return gradient; },
    clearRect() {},
    setLineDash() {}
  };
}

function makeSandbox() {
  const store = new Map();
  const listeners = new Map();
  const canvas = {
    width: 0,
    height: 0,
    style: {},
    getContext() { return makeContext2d(); },
    getBoundingClientRect() { return { left: 0, top: 0, width: 390, height: 844 }; },
    addEventListener() {},
    removeEventListener() {},
    setPointerCapture() {}
  };
  const sandbox = {
    console,
    Math,
    Date,
    JSON,
    parseInt,
    parseFloat,
    isNaN,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    performance: { now: () => Date.now() },
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    },
    navigator: { userAgent: 'node-headless' },
    document: {
      hidden: false,
      documentElement: { clientWidth: 390, clientHeight: 844, style: {} },
      getElementById(id) {
        assert.strictEqual(id, 'game');
        return canvas;
      },
      addEventListener() {},
      removeEventListener() {}
    },
    getComputedStyle() {
      return { getPropertyValue: () => '0px' };
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.addEventListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  sandbox.removeEventListener = () => {};
  sandbox.innerWidth = 390;
  sandbox.innerHeight = 844;
  sandbox.devicePixelRatio = 2;
  sandbox.__listeners = listeners;
  sandbox.__canvas = canvas;
  return sandbox;
}

function load(file, sandbox) {
  const code = fs.readFileSync(path.join(ROOT, file), 'utf8');
  vm.runInNewContext(code, sandbox, { filename: file });
}

function blankObject(type, lane, z, y) {
  return {
    type,
    lane,
    x: lane == null || lane < 0 ? 0 : (lane - 1) * 1.6,
    z,
    y: y == null ? 0 : y,
    phase: 0,
    checked: false,
    dead: false
  };
}

function main() {
  const sandbox = makeSandbox();
  load('js/audio.js', sandbox);
  load('js/world.js', sandbox);
  load('js/game.js', sandbox);

  const game = sandbox.VRGame;
  assert(game, 'VRGame debug handle should be exposed');
  assert.strictEqual(game.state(), 'menu');

  // World generation invariants over a long run.
  const world = game.world();
  assert(world.objects.length > 0, 'world is pre-populated');
  for (let i = 0; i < 4000; i++) {
    world.update(1 / 60, 22);
for (const o of world.objects) {
        assert(Number.isFinite(o.x), 'object x finite');
      assert(Number.isFinite(o.y), 'object y finite');
      assert(o.z < 400, 'no runaway spawn positions');
      if (o.lane >= 0) {
        assert(o.lane >= 0 && o.lane <= 2, 'lane index in range');
        assert(Math.abs(o.x - (o.lane - 1) * 1.6) < 1e-9, 'lane x mapping');
      }
    }
  }
  assert(world.distance > 1000, 'world should have advanced');

  // Start a run.
  game.start();
  assert.strictEqual(game.state(), 'playing');
  assert.strictEqual(game.run().coins, 0);
  assert(game.score() >= 0);

  // Pickups: coin, gem, shield, magnet.
  const w = game.world();
  w.objects = [
    blankObject('coin', 1, 0.5, 0.95),
    blankObject('gem', 1, 0.5, 0.95),
    blankObject('shield', 1, 0.5, 0.95),
    blankObject('magnet', 1, 0.5, 0.95)
  ];
  game.tick(1 / 60);
  assert.strictEqual(game.run().coins, 1, 'coin collected');
  assert.strictEqual(game.run().gems, 1, 'gem collected');
  assert.strictEqual(game.run().shield, true, 'shield collected');
  assert(game.run().magnet > 0, 'magnet collected');
  assert(game.score() >= 25 + 150, 'pickups add score');

  // Collision without shield -> game over.
  game.start();
  const w2 = game.world();
  w2.objects = [blankObject('block', 1, 0.2, 0)];
  game.tick(1 / 60);
  assert.strictEqual(game.state(), 'gameover', 'block collision ends the run');
  assert(game.score() >= 0);

  // Shield absorbs one collision.
  game.start();
  game.run().shield = true;
  const w3 = game.world();
  w3.objects = [blankObject('block', 1, 0.2, 0)];
  game.tick(1 / 60);
  assert.strictEqual(game.state(), 'playing', 'shield keeps the run alive');
  assert.strictEqual(game.run().shield, false, 'shield is consumed');

  // Barrier can be jumped, laser can be slid under.
  game.start();
  const p = game.player();
  p.y = 1.0;
  const w4 = game.world();
  w4.objects = [blankObject('barrier', -1, 0.2, 0)];
  game.tick(1 / 60);
  assert.strictEqual(game.state(), 'playing', 'high jump clears barrier');

  game.start();
  const p2 = game.player();
  p2.slide = 0.5;
  const w5 = game.world();
  w5.objects = [blankObject('laser', -1, 0.2, 0)];
  game.tick(1 / 60);
  assert.strictEqual(game.state(), 'playing', 'slide clears laser');

  game.start();
  const w6 = game.world();
  w6.objects = [blankObject('laser', -1, 0.2, 0)];
  game.tick(1 / 60);
  assert.strictEqual(game.state(), 'gameover', 'standing laser collision ends run');

  // Pause / menu / persistence.
  game.start();
  game.world().distance = 1234;
  game.run().bonus = 50;
  game.tick(0);
  assert.strictEqual(game.score(), 1234 * 2 + 50, 'score formula');
  game.pause();
  assert.strictEqual(game.state(), 'paused', 'pause toggles');
  game.pause();
  assert.strictEqual(game.state(), 'playing', 'resume toggles');
  game.menu();
  assert.strictEqual(game.state(), 'menu');
  assert.strictEqual(game.run().shield, false, 'menu resets run');

  // Input listeners and audio API.
  assert((sandbox.__listeners.get('keydown') || []).length > 0, 'keyboard listener');
  assert.strictEqual(typeof sandbox.VRAudio.toggle, 'function');
  assert.strictEqual(typeof sandbox.VRAudio.sfx, 'function');

  // Files that the Android build packages must exist.
  for (const f of ['js/audio.js', 'js/world.js', 'js/game.js', 'index.html']) {
    assert(fs.existsSync(path.join(ROOT, f)), `${f} exists`);
  }

  process.stdout.write('ok - headless game smoke test\n');
}

try {
  main();
} catch (err) {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
}
