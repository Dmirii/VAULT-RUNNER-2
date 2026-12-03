'use strict';

// VAULT RUNNER II: NEON PROTOCOL
// Side-scrolling 2.5D platformer. Hero: the VAULT RUNNER racer.
(function () {
  const W = window.VRWorld;
  const A = window.VRAudio;
  const TILE = W.TILE;

  const SAVE_KEY = 'vaultRunner.protocol.best.v1';
  const VIEW_H = 540;

  // Build identity. Bumped with each release; shown in the menu (top right),
  // in the pause screen and as data-build on <html> so a running copy can be
  // matched against the deployed commit without opening devtools.
  const BUILD = (function () {
    const gen = (typeof window !== 'undefined' && window.VRBuild) || null;
    return {
      version: gen ? gen.version : '2.7.0',
      code: gen ? gen.code : 9,
      iconHash: gen ? gen.iconHash : '—'
    };
  })();

  try {
    const root = typeof document !== 'undefined' && document.documentElement;
    if (root && typeof root.setAttribute === 'function') {
      root.setAttribute('data-build', BUILD.version + '+' + BUILD.iconHash);
      root.setAttribute('data-build-code', String(BUILD.code));
    }
  } catch (e) { /* headless harnesses have a minimal document */ }

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d', { alpha: false });

  let cw = 960;
  let ch = 540;
  let dpr = 1;
  let scale = 1;
  let viewW = 960;
  let vignetteCanvas = null;
  let vignetteKey = '';
  let focusFx = 0;
  let ambientTime = 0;
  let dust = [];
  let fogBands = [];
  const PERSPECTIVE = 920;
  const SECTORS = W.SECTORS;
  // Targeted ASCII/pseudographic accents for terminals, signs and HUD only.
  // Characters and world geometry remain regular Canvas artwork.
  const ASCII_GLYPHS = '01アイウエオカキクケコサシスセソタチツテトナニヌネノ:#/\\|=+-*<>[]{}';
  function asciiLine(seed, len) {
    let n = (seed | 0) || 1;
    let out = '';
    for (let i = 0; i < len; i++) {
      n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff;
      out += ASCII_GLYPHS[n % ASCII_GLYPHS.length];
    }
    return out;
  }

  function currentSector() {
    if (!level || !player) return SECTORS[0];
    const tx = Math.floor(player.x / TILE);
    return SECTORS[W.sectorIndexAtTile(tx)];
  }

  let state = 'menu';
  let last = 0;
  let time = 0;
  let level = null;
  let player = null;
  let enemies = [];
  let bullets = [];
  let particles = [];
  let floaters = [];
  let glyphs = [];
  let afterimages = [];
  let camera = { x: 0, y: 0, shake: 0, flash: 0 };
  let score = 0;
  let coins = 0;
  let gems = 0;
  let echoes = 1;          // spare bodies: the only real "life"
  let lifelineUsed = false; // the second chance has already been spent
  let deaths = 0;
  let best = 0;
  let newBest = false;
  let levelTime = 0;
  let lastSectorIdx = 0;
  let sectorBanner = 0;
  // Opening beat: the story hands off from part 1 here, so the first seconds of
  // a run caption the wreck instead of dropping the player in cold.
  // Legend card, shown over the opening seconds: it explains what happened at
  // the end of part 1 and what the player is looking at.
  let legendTime = 0;
  // The legend can be re-read from the pause screen; a small button toggles it.
  let showLegendPaused = false;
  // Portrait blinking: a slow, irregular rhythm reads as alive; a fixed timer
  // reads as a robot.
  let heroBlink = 0;
  let heroNextBlink = 2.6;
  // The runner talks to himself in the HUD corner. Lines are picked by what is
  // happening, not on a timer, so they never feel random.
  let heroLine = '';
  let heroLineTime = 0;
  let heroLineKind = '';
  // --- what the runner actually picks up ------------------------------------
  // Three resources, three different decisions:
  //   credits  -> score, nothing else. Junk money, like bottle caps.
  //   shards   -> focus, so they extend the slow-motion budget.
  //   cell     -> one body of health, and the only thing that raises max HP.
  //   ammo     -> rounds for whatever is in his hands right now.
  //   echo     -> a life. The story is about copies; a spare body is the loot
  //               that belongs to it.
  const PICKUPS = {
    coin: { kind: 'credits', value: 1, score: 25, color: '#ffb84d', label: '+25', radius: 16 },
    gem: { kind: 'focus', value: 25, score: 250, color: '#38e8ff', label: 'ФОКУС +25', radius: 18 },
    cell: { kind: 'health', value: 1, score: 150, color: '#ff4d5a', label: '+HP', radius: 19 },
    ammo: { kind: 'ammo', value: 6, score: 100, color: '#cfe9d8', label: '+6 ПАТРОНОВ', radius: 17 },
    echo: { kind: 'life', value: 1, score: 500, color: '#b8ffe0', label: 'СЛЕПОК +1 ЖИЗНЬ', radius: 22 }
  };

  const LINES = {
    start: ['Машина встала. Дальше — на своих.', 'Порт близко. Надо прорываться.'],
    hurt: ['Я ещё иду.', 'Не сейчас. Не здесь.', 'Ещё раз — и всё.'],
    shard: ['Ещё один.', 'В копилку.'],
    dodge: ['Вот так.', 'Мимо.'],
    weapon: ['Это понадобится.', 'Прощайте, железки.', 'Ну, попробуем.'],
    cell: ['Заживёт.', 'Ещё подержусь.'],
    echo: ['Тело в запасе. Плохо это или хорошо — потом.'],
    ammo: ['Патроны. Хоть что-то.'],
    finish: ['Порт. «Прорыв» уже ждёт.', 'Успел.'],
    cameo: [
      'Он уже здесь. Стоит и ждёт.',
      'Стоит так, будто порт его.',
      'Мы с ним одинаково устали.'
    ]
  };
  function say(kind) {
    const pool = LINES[kind];
    if (!pool) return;
    heroLine = pool[(Math.random() * pool.length) | 0];
    heroLineKind = kind;
    heroLineTime = 3.4;
  }
  // --- weapons --------------------------------------------------------------
  // One trigger, three barrels, like Contra: the crate decides the tool, and
  // the situation decides whether that was the right crate to open.
  //   dps is per second, spread is degrees of shotgun cone, pierce lets a shot
  //   pass through a whole line of enemies (the rail's whole point).
  const WEAPONS = {
    blaster: {
      id: 'blaster', name: 'БЛАСТЕР', short: 'БЛАСТЕР',
      damage: 1, cooldown: 0.22, speed: 760, radius: 4,
      color: '#39ff88', ammoPerCrate: 0, spread: 0, pierce: false, kick: 1
    },
    shotgun: {
      id: 'shotgun', name: 'ДРОБОВИК «КУВАЛДА»', short: 'ДРОБОВИК',
      damage: 3, cooldown: 0.62, speed: 880, radius: 5,
      color: '#ffb84d', ammoPerCrate: 16, spread: 26, pellets: 5,
      pierce: false, falloff: 260, kick: 3
    },
    rail: {
      id: 'rail', name: 'РЕЛЬСА «ИГЛА»', short: 'РЕЛЬСА',
      damage: 4, cooldown: 0.95, speed: 1500, radius: 3,
      color: '#38e8ff', ammoPerCrate: 10, spread: 0, pierce: true, kick: 4
    }
  };
  const WEAPON_ORDER = ['blaster', 'shotgun', 'rail'];

  const LEGEND_SECONDS = 9;
  const LEGEND = {
    kicker: 'ПРОТОКОЛ ARGON ЗАВЕРШЁН',
    title: 'ЧАСТЬ I · ARGON',
    body: [
      'Машина ещё цела — но дальше не проехать.',
      'Придётся прорываться до порта.',
      'У причала ждёт катер «Прорыв».'
    ],
    foot: 'ЧАСТЬ II · NEON'
  };
  // Parts are named after gases. Part 2 is NEON: the gas the vault glows with.
  const PART_GAS = 'NEON';
  let buttons = [];
  let touch = { left: false, right: false, jump: false, fire: false, focus: false, dodge: false };
  let keys = Object.create(null);
  const activePointers = new Map();

  function syncTouch() {
    touch.left = false;
    touch.right = false;
    touch.jump = false;
    touch.fire = false;
    touch.focus = false;
    touch.dodge = false;
    activePointers.forEach(function (id) {
      if (id === 'left') touch.left = true;
      else if (id === 'right') touch.right = true;
      else if (id === 'jump') touch.jump = true;
      else if (id === 'fire') touch.fire = true;
      else if (id === 'focus') touch.focus = true;
      else if (id === 'dodge') touch.dodge = true;
    });
  }

  // --- persistence ---------------------------------------------------------
  function loadBest() {
    try {
      const v = parseInt(localStorage.getItem(SAVE_KEY), 10);
      return isNaN(v) ? 0 : v;
    } catch (e) { return 0; }
  }
  function saveBest(v) {
    try { localStorage.setItem(SAVE_KEY, String(v)); } catch (e) { /* ignore */ }
  }
  best = loadBest();

  // --- sizing --------------------------------------------------------------
  function resize() {
    cw = Math.max(320, window.innerWidth || document.documentElement.clientWidth || 960);
    ch = Math.max(360, window.innerHeight || document.documentElement.clientHeight || 540);
    // Mobile WebView budget from VAULT RUNNER part 1.
    dpr = Math.min(1.35, window.devicePixelRatio || 1);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    canvas.style.width = cw + 'px';
    canvas.style.height = ch + 'px';
    scale = Math.min(cw / 520, ch / VIEW_H);
    if (!isFinite(scale) || scale <= 0) scale = 1;
    viewW = cw / scale;
  }

  // Pseudo-3D projection. The gameplay plane is z=0; positive z is behind it,
  // negative z is in front. The horizon sits near the vertical center.
  function depthProject(x, y, z) {
    const pz = PERSPECTIVE / Math.max(230, PERSPECTIVE + z);
    const horizon = ch * 0.46;
    const groundY = (y - camera.y) * scale;
    return {
      x: (x - camera.x) * scale * pz + cw * (1 - pz) * 0.5,
      y: horizon + (groundY - horizon) * pz,
      scale: scale * pz,
      pz: pz
    };
  }

  function worldToScreen(x, y) {
    return {
      x: (x - camera.x) * scale,
      y: (y - camera.y) * scale
    };
  }

  // --- level / entities ----------------------------------------------------
  function resetPlayer() {
    player = {
      x: level.spawnX,
      y: level.spawnY,
      w: 28,
      h: 46,
      vx: 0,
      vy: 0,
      dir: 1,
      onGround: false,
      jumps: 0,
      maxJumps: 2,
      coyote: 0,
      jumpBuffer: 0,
      ducking: false,
      sliding: false,
      hp: 3,
      maxHp: 3,
      invuln: 0,
      focus: 100,
      maxFocus: 100,
      matrix: false,
      dodge: 0,
      dodgeCooldown: 0,
      runPhase: 0,
      aim: 0,
      fireCooldown: 0,
      anim: '',
      animTime: 0,
      landTimer: 0,
      hurtTimer: 0,
      muzzleTimer: 0,
      weapon: 'blaster',
      ammo: 0,
      volley: [],
      spawnX: level.spawnX,
      spawnY: level.spawnY,
      checkpoint: 0
    };
  }

  function loadLevel(seed) {
    level = W.buildLevel(seed || 0xC0FFEE);
    enemies = level.enemies.map(W.makeEnemy);
    bullets = [];
    particles = [];
    floaters = [];
    afterimages = [];
    glyphs = [];
    for (let i = 0; i < 46; i++) {
      glyphs.push({
        x: Math.random(),
        y: Math.random(),
        speed: 0.12 + Math.random() * 0.35,
        char: String.fromCharCode(0x30A0 + ((Math.random() * 96) | 0)),
        size: 10 + Math.random() * 14
      });
    }
    dust = [];
    for (let i = 0; i < 70; i++) {
      dust.push({
        x: Math.random(),
        y: Math.random(),
        drift: (Math.random() - 0.5) * 0.8,
        fall: 0.4 + Math.random() * 1.4,
        s: 0.6 + Math.random() * 1.8,
        a: 0.12 + Math.random() * 0.35
      });
    }
    fogBands = [];
    for (let i = 0; i < 7; i++) {
      fogBands.push({
        x: Math.random(),
        y: 0.32 + Math.random() * 0.55,
        w: 0.2 + Math.random() * 0.35,
        h: 0.05 + Math.random() * 0.16,
        speed: 0.15 + Math.random() * 0.5,
        a: 0.3 + Math.random() * 0.5
      });
    }
    resetPlayer();
    camera.x = Math.max(0, player.x - viewW * 0.35);
    camera.y = 0;
    lastSectorIdx = 0;
    sectorBanner = 0;
    legendTime = 0;
    showLegendPaused = false;
  }

  function startGame() {
    A.unlock();
    A.setGameState(true);
    A.sfx('start');
    score = 0;
    coins = 0;
    gems = 0;
    deaths = 0;
    echoes = 1;          // one spare body from the start
    lifelineUsed = false;
    newBest = false;
    levelTime = 0;
    say('start');
    loadLevel(0xC0FFEE);
    state = 'playing';
    A.startMusic();
  }

  function goMenu() {
    state = 'menu';
    A.setGameState(false);
    A.stopMusic();
    if (player && player.matrix) {
      player.matrix = false;
      A.matrix(false);
    }
  }

  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      if (player && player.matrix) matrixOff();
      A.setGameState(false);
      A.suspend();
    } else if (state === 'paused') {
      state = 'playing';
      A.resume();
      A.setGameState(true);
      A.startMusic();
    }
  }

  function completeLevel() {
    if (state !== 'playing') return;
    state = 'won';
    if (player.matrix) matrixOff();
    score += Math.max(0, 5000 - Math.floor(levelTime) * 20) + player.hp * 500;
    if (score > best) {
      best = score;
      saveBest(best);
      newBest = true;
    }
    A.setGameState(false);
    A.win();
  }

  function killPlayer(reason) {
    if (state !== 'playing' || player.invuln > 0) return;
    player.hp--;
    say('hurt');
    player.hurtTimer = 0.36;
    player.anim = '';
    player.animTime = 0;
    A.hurt();
    camera.shake = 14;
    camera.flash = 0.7;
    burst(player.x, player.y, '#ff4d5a', 20, 260);
    if (player.hp <= 0) {
      // A spare body is a rewind, not an extra hit point: the run continues
      // from the checkpoint with the level's damage already done to the world
      // (opened crates stay open), so it cannot be used to farm anything.
      if (echoes > 0) {
        echoes--;
        say('echo');
        camera.flash = 1;
        A.checkpoint();
        player.x = player.spawnX;
        player.y = player.spawnY;
        player.vx = 0;
        player.vy = 0;
        player.hp = player.maxHp;
        player.focus = Math.max(player.focus, 60);
        player.invuln = 2.2;
        player.matrix = false;
        A.matrix(false);
        camera.x = Math.max(0, player.x - viewW * 0.35);
        addFloater('СЛЕПОК · ЕЩЁ РАЗ', player.x, player.y - 50, '#b8ffe0');
        burst(player.x, player.y, '#b8ffe0', 30, 300);
        return;
      }
      // One honest second chance per run, on top of the echo bodies.
      if (!lifelineUsed) {
        lifelineUsed = true;
        player.hp = Math.max(1, Math.ceil(player.maxHp / 2));
        player.invuln = 2.4;
        addFloater('ВТОРОЕ ДЫХАНИЕ', player.x, player.y - 50, '#39ff88');
        burst(player.x, player.y, '#39ff88', 26, 280);
        camera.flash = 1;
        return;
      }
      deaths++;
      if (player.matrix) matrixOff();
      if (score > best) { best = score; saveBest(best); newBest = true; }
      state = 'gameover';
      A.setGameState(false);
      A.gameOver();
      return;
    }
    respawn();
  }

  function respawn() {
    player.x = player.spawnX;
    player.y = player.spawnY;
    player.vx = 0;
    player.vy = 0;
    player.invuln = 1.6;
    player.focus = Math.max(player.focus, 45);
    player.matrix = false;
    A.matrix(false);
    camera.x = Math.max(0, player.x - viewW * 0.35);
  }

  // One place for "what does this pickup do", so the HUD, the world and the
  // tests can never drift apart.
  function applyPickup(type, def, p) {
    const d = def || PICKUPS[type];
    if (!d) return false;
    score += d.score || 0;
    switch (d.kind) {
      case 'credits':
        coins += d.value;
        A.coin();
        break;
      case 'focus':
        gems += d.value;
        p.focus = Math.min(p.maxFocus, p.focus + d.value);
        A.gem();
        break;
      case 'health':
        // A health cell does two things: heals, and raises the ceiling. Past
        // three bodies the game would stop being tense, so the cap is 5.
        p.maxHp = Math.min(5, p.maxHp + (p.maxHp < 5 ? 1 : 0));
        p.hp = Math.min(p.maxHp, p.hp + d.value);
        A.gem();
        break;
      case 'ammo': {
        const w = weaponStats();
        if (w.id === 'blaster') {
          // No gun yet: the rounds go into the first crate's clip instead of
          // being wasted, so early ammo is not a dead pickup.
          p.reserve = Math.min(40, (p.reserve || 0) + d.value);
          addFloater('+ПАТРОНЫ В ЗАПАС', p.x, p.y - 44, d.color);
        } else {
          p.ammo = Math.min(w.ammoPerCrate * 2, p.ammo + d.value);
        }
        break;
      }
      case 'life':
        echoes = Math.min(3, echoes + d.value);
        A.checkpoint();
        break;
    }
    burst(p.x, p.y - 6, d.color, d.kind === 'life' ? 22 : 10, 140);
    addFloater(d.label, p.x, p.y - 44, d.color);
    if (d.kind === 'health' && p.hp >= p.maxHp) say('cell');
    if (d.kind === 'life') say('echo');
    return true;
  }

  function addFloater(text, x, y, color) {
    floaters.push({ text: text, x: x, y: y, color: color || '#39ff88', life: 1, max: 1 });
  }

  function burst(x, y, color, count, power) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.25 + Math.random() * 0.75) * (power || 160);
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 40,
        life: 0.35 + Math.random() * 0.45,
        max: 0.8,
        color: color,
        size: 2 + Math.random() * 4
      });
    }
  }

  // --- tile collision ------------------------------------------------------
  function tileAt(tx, ty) {
    if (!level) return 0;
    if (tx < 0 || tx >= level.width || ty < 0 || ty >= level.rows) return 0;
    return level.tiles[ty * level.width + tx];
  }
  function solidAt(tx, ty) {
    const t = tileAt(tx, ty);
    return t === 1 || t === 2 || t === 4 || t === 5;
  }

  function moveBody(body, dt, isPlayer) {
    body.x += body.vx * dt;
    let box = body;
    let tx0 = Math.floor((box.x - box.w / 2) / TILE);
    let tx1 = Math.floor((box.x + box.w / 2) / TILE);
    let ty0 = Math.floor((box.y - box.h / 2) / TILE);
    let ty1 = Math.floor((box.y + box.h / 2) / TILE);
    if (body.vx > 0) {
      for (let ty = ty0; ty <= ty1; ty++) {
        if (solidAt(tx1, ty)) {
          body.x = tx1 * TILE - box.w / 2 - 0.01;
          body.vx = 0;
          break;
        }
      }
    } else if (body.vx < 0) {
      for (let ty = ty0; ty <= ty1; ty++) {
        if (solidAt(tx0, ty)) {
          body.x = (tx0 + 1) * TILE + box.w / 2 + 0.01;
          body.vx = 0;
          break;
        }
      }
    }

    body.y += body.vy * dt;
    tx0 = Math.floor((box.x - box.w / 2) / TILE);
    tx1 = Math.floor((box.x + box.w / 2) / TILE);
    ty0 = Math.floor((box.y - box.h / 2) / TILE);
    ty1 = Math.floor((box.y + box.h / 2) / TILE);
    body.onGround = false;
    if (body.vy > 0) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (solidAt(tx, ty1)) {
          body.y = ty1 * TILE - box.h / 2 - 0.01;
          body.vy = 0;
          body.onGround = true;
          break;
        }
      }
    } else if (body.vy < 0) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (solidAt(tx, ty0)) {
          body.y = (ty0 + 1) * TILE + box.h / 2 + 0.01;
          body.vy = 0;
          break;
        }
      }
    }

    if (isPlayer && body.onGround) {
      body.jumps = 0;
      body.coyote = 0.1;
    }
    return body.onGround;
  }

  function hasLineOfSight(x0, y0, x1, y1) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(dist / 24));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (solidAt(Math.floor((x0 + dx * t) / TILE), Math.floor((y0 + dy * t) / TILE))) return false;
    }
    return true;
  }

  function hazardAt(x, y, w, h) {
    const tx0 = Math.floor((x - w / 2) / TILE);
    const tx1 = Math.floor((x + w / 2) / TILE);
    const ty0 = Math.floor((y - h / 2) / TILE);
    const ty1 = Math.floor((y + h / 2) / TILE);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (tileAt(tx, ty) === 3) return true;
      }
    }
    return false;
  }

  function hasHeadroom(body, height) {
    // Only the strip the taller body would newly occupy counts as a ceiling.
    // The floor the body already rests on (and the row just below its feet)
    // must never block standing up, otherwise the runner gets welded into the
    // duck pose for the rest of the run.
    const tx0 = Math.floor((body.x - body.w / 2) / TILE);
    const tx1 = Math.floor((body.x + body.w / 2) / TILE);
    const feet = body.y + (body.h || height) / 2;
    const top = Math.floor((feet - height) / TILE);
    const bottom = Math.floor((feet - 1) / TILE);
    for (let ty = top; ty <= bottom; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (solidAt(tx, ty)) return false;
      }
    }
    return true;
  }

  // --- actions -------------------------------------------------------------
  function matrixOn() {
    if (player.matrix || player.focus < 12 || player.dodge > 0) return;
    player.matrix = true;
    A.matrix(true);
    camera.flash = Math.max(camera.flash, 0.25);
    addFloater('ЦИФРОВОЙ ФОКУС', player.x, player.y - 44, '#39ff88');
  }

  function matrixOff() {
    if (!player.matrix) return;
    player.matrix = false;
    A.matrix(false);
  }

  function tryDodge() {
    if (state !== 'playing' || player.dodgeCooldown > 0) return;
    if (player.focus < 22) {
      addFloater('НЕТ ФОКУСА', player.x, player.y - 40, '#ff4d5a');
      return;
    }
    player.focus -= 22;
    player.dodge = 0.34;
    player.dodgeCooldown = 0.9;
    player.invuln = Math.max(player.invuln, 0.42);
    player.anim = '';
    player.animTime = 0;
    A.dash();
    // Space the trail out so the ghosts read as four separate silhouettes
    // instead of one smeared blob behind the runner, and fade them fast so the
    // live hero always stays the dominant shape.
    const ghostCount = 4;
    for (let i = 0; i < ghostCount; i++) {
      afterimages.push({
        x: player.x - player.dir * (26 + i * 27),
        y: player.y,
        dir: player.dir,
        ducking: player.ducking,
        tint: i === 0 ? null : '#39ff88',
        strength: 0.3 - i * 0.07,
        life: 0.24 - i * 0.04,
        max: 0.24
      });
    }
    camera.shake = Math.max(camera.shake, 4);
    burst(player.x, player.y, '#39ff88', 12, 150);
  }

  function tryJump() {
    if (state !== 'playing') return;
    if (player.jumps < player.maxJumps) {
      const second = player.jumps === 1;
      player.vy = second ? -790 : -850;
      player.jumps++;
      player.onGround = false;
      player.coyote = 0;
      if (second) {
        A.doubleJump();
        burst(player.x, player.y + player.h / 2, '#39ff88', 8, 110);
      } else {
        A.jump();
      }
    }
  }

  function weaponStats() {
    return WEAPONS[player && player.weapon] || WEAPONS.blaster;
  }

  // Weapon crates hand over the barrel and a clip. Ammo is per weapon and does
  // not carry over: a found shotgun is a burst of power, not an upgrade you
  // hoard, which keeps the crates as decisions instead of collectibles.
  function takeWeapon(id) {
    if (!WEAPONS[id] || !player) return false;
    player.weapon = id;
    player.ammo = WEAPONS[id].ammoPerCrate;
    player.volley = [];
    if (player.fireCooldown < 0.12) player.fireCooldown = 0.12;
    return true;
  }

  function spendAmmo() {
    const w = weaponStats();
    if (w.id === 'blaster') return true;
    if (player.ammo > 0) {
      player.ammo--;
      if (player.ammo === 0) {
        // Dry: fall back to the blaster instead of a dead trigger. The player
        // never stands there clicking an empty gun.
        const back = WEAPONS.blaster;
        addFloater(back.short, player.x, player.y - 52, back.color);
        player.weapon = 'blaster';
        player.volley = [];
      }
      return true;
    }
    player.weapon = 'blaster';
    return true;
  }

  function fire() {
    if (state !== 'playing' || player.fireCooldown > 0) return;
    const w = weaponStats();
    player.fireCooldown = w.cooldown;
    player.muzzleTimer = w.id === 'rail' ? 0.2 : 0.12;
    const bx = player.x + player.dir * 24;
    const by = player.y - 8;

    if (w.id === 'shotgun') {
      // A cone of pellets, each with its own life: in close it is three damage,
      // at range the pellets drift apart and most of them miss.
      const pellets = w.pellets || 5;
      for (let i = 0; i < pellets; i++) {
        const t = pellets === 1 ? 0 : (i / (pellets - 1)) * 2 - 1;
        const angle = (t * w.spread * Math.PI) / 180;
        bullets.push({
          x: bx, y: by,
          vx: Math.cos(angle) * w.speed * player.dir,
          vy: Math.sin(angle) * w.speed,
          r: w.radius, friendly: true, life: 0.42,
          damage: w.damage, pierce: false, hit: [],
          color: w.color
        });
      }
    } else if (w.id === 'rail') {
      // One long, thin, piercing round with a visible trail.
      bullets.push({
        x: bx, y: by,
        vx: player.dir * w.speed, vy: 0,
        r: w.radius, friendly: true, life: 0.9,
        damage: w.damage, pierce: true, hit: [], length: 42,
        color: w.color
      });
    } else {
      bullets.push({
        x: bx, y: by,
        vx: player.dir * w.speed, vy: 0,
        r: w.radius, friendly: true, life: 1.1,
        damage: w.damage, pierce: false, hit: [],
        color: w.color
      });
    }
    spendAmmo();
    camera.shake = Math.max(camera.shake, w.kick);
    A.shoot();
    burst(bx, by, w.color, w.id === 'blaster' ? 3 : 6, 70 + w.kick * 12);
  }

  // --- update --------------------------------------------------------------
  function slowAmount() {
    if (!player) return 0;
    const dodgeBoost = player.dodge > 0 ? 1.18 : 1;
    return Math.max(0, Math.min(1.18, focusFx * dodgeBoost));
  }

  function update(dt) {
    time += dt;
    const slowTarget = state === 'playing' && player && (player.matrix || player.dodge > 0) ? 1 : 0;
    focusFx += (slowTarget - focusFx) * Math.min(1, dt * (slowTarget ? 5.5 : 3.2));
    // Ambient weather is part of the time-slow read: rain, dust and fog nearly
    // stop while the runner stays responsive.
    ambientTime += dt * (1 - 0.94 * Math.min(1, focusFx));
    if (state !== 'playing') return;
    levelTime += dt;
    if (legendTime < LEGEND_SECONDS) legendTime += dt;
    if (heroLineTime > 0) heroLineTime = Math.max(0, heroLineTime - dt);
    heroNextBlink -= dt;
    if (heroNextBlink <= 0) {
      heroBlink = 1;
      heroNextBlink = 2.2 + Math.random() * 3.4;
    }
    if (heroBlink > 0) heroBlink = Math.max(0, heroBlink - dt * 6.5);

    const p = player;
    const sectorIdx = W.sectorIndexAtTile(Math.floor(p.x / TILE));
    if (sectorIdx !== lastSectorIdx) {
      lastSectorIdx = sectorIdx;
      sectorBanner = 3.2;
      // Each sector has its own procedural track; switch silently so the
      // checkpoint sting stays clean.
      A.setTrack(sectorIdx, true);
      A.checkpoint();
      addFloater(SECTORS[sectorIdx].name, p.x, p.y - 90, SECTORS[sectorIdx].accent);
    }
    if (sectorBanner > 0) sectorBanner = Math.max(0, sectorBanner - dt);
    const focusActive = p.matrix;
    const bulletTime = focusActive || p.dodge > 0;
    const worldScale = p.dodge > 0 ? 0.16 : (focusActive ? 0.3 : 1);
    const playerScale = bulletTime ? 0.9 : 1;
    const wdt = dt * worldScale;
    const pdt = dt * playerScale;

    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    if (p.fireCooldown > 0) p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    if (p.dodgeCooldown > 0) p.dodgeCooldown = Math.max(0, p.dodgeCooldown - dt);
    if (p.dodge > 0) p.dodge = Math.max(0, p.dodge - dt);
    if (p.landTimer > 0) p.landTimer = Math.max(0, p.landTimer - dt);
    if (p.hurtTimer > 0) p.hurtTimer = Math.max(0, p.hurtTimer - dt);
    if (p.muzzleTimer > 0) p.muzzleTimer = Math.max(0, p.muzzleTimer - dt);
    p.animTime += dt;

    if (focusActive) {
      p.focus = Math.max(0, p.focus - 24 * dt);
      if (p.focus <= 0) matrixOff();
    } else {
      p.focus = Math.min(p.maxFocus, p.focus + 13 * dt);
    }

    const left = keys.ArrowLeft || keys.KeyA || touch.left;
    const right = keys.ArrowRight || keys.KeyD || touch.right;
    const down = keys.ArrowDown || keys.KeyS || touch.dodge;
    const wantDuck = down && p.onGround && !focusActive;
    p.ducking = !!wantDuck;
    p.sliding = !!wantDuck && Math.abs(p.vx) > 140;

    let targetH = p.ducking ? 30 : 46;
    if (targetH > p.h && !hasHeadroom(p, targetH)) {
      targetH = p.h;
      p.ducking = true;
    }
    if (targetH !== p.h) {
      const dy = (p.h - targetH);
      p.h = targetH;
      // keep the feet on the same ground line when crouching/standing
      p.y += dy / 2;
    }

    const accel = p.onGround ? 2500 : 1500;
    const maxRun = p.sliding ? 380 : 300;
    if (left && !right) {
      p.vx -= accel * pdt;
      p.dir = -1;
    } else if (right && !left) {
      p.vx += accel * pdt;
      p.dir = 1;
    } else {
      const friction = (p.onGround ? 2400 : 500) * pdt;
      if (Math.abs(p.vx) <= friction) p.vx = 0;
      else p.vx -= Math.sign(p.vx) * friction;
    }
    p.vx = Math.max(-maxRun, Math.min(maxRun, p.vx));

    p.vy += W.GRAVITY * pdt * (p.vy < 0 && (keys.Space || keys.ArrowUp || keys.KeyW || touch.jump) ? 0.82 : 1);
    p.vy = Math.min(1200, p.vy);

    if (p.jumpBuffer > 0) p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
    if (p.coyote > 0) p.coyote = Math.max(0, p.coyote - dt);
    if (p.jumpBuffer > 0 && (p.onGround || p.coyote > 0 || p.jumps < p.maxJumps)) {
      tryJump();
      p.jumpBuffer = 0;
    }

    const wasGround = p.onGround;
    const fallSpeed = p.vy;
    moveBody(p, pdt, true);
    if (!wasGround && p.onGround && fallSpeed > 420) {
      A.land();
      p.landTimer = 0.13;
      p.anim = '';
      p.animTime = 0;
      burst(p.x, p.y + p.h / 2, '#9ce6b8', 6, 80);
      camera.shake = Math.max(camera.shake, Math.min(6, fallSpeed / 180));
    }
    p.runPhase += Math.abs(p.vx) * pdt * 0.045;

    let nextAnim = 'idle';
    if (p.hurtTimer > 0) nextAnim = 'hurt';
    else if (p.dodge > 0) nextAnim = 'dodge';
    else if (p.ducking) nextAnim = 'duck';
    else if (p.muzzleTimer > 0 || p.fireCooldown > 0.13) nextAnim = 'shoot';
    else if (!p.onGround) nextAnim = p.vy < 0 ? 'jump' : 'fall';
    else if (p.landTimer > 0) nextAnim = 'land';
    else if (Math.abs(p.vx) > 24) nextAnim = 'run';
    if (nextAnim !== p.anim) {
      p.anim = nextAnim;
      p.animTime = 0;
    }

    if (p.y > W.ROWS * TILE + 120) killPlayer('fall');
    if (hazardAt(p.x, p.y, p.w * 0.7, p.h * 0.7)) killPlayer('spikes');

    // Pickups
    const list = level.collectibles;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.taken) continue;
      const def = PICKUPS[c.type];
      if (!def) continue;
      // The art is 11-22 px; the pick-up radius has to be a friendly circle
      // around the body, not the sprite's exact box, or half the coins in a
      // jump arc are missed.
      const r = def.radius || 18;
      if (Math.abs(c.x - p.x) < 30 + r * 0.4 && Math.abs(c.y - p.y) < 34 + r * 0.4) {
        c.taken = true;
        applyPickup(c.type, def, p);
      }
    }

    // Checkpoints. Reaching one saves the run, heals a body and fills the
    // focus, so a long stretch without one is the real risk.
    for (let i = 0; i < level.checkpoints.length; i++) {
      const cp = level.checkpoints[i];
      if (!cp.active && Math.abs(cp.x - p.x) < 36 && Math.abs(cp.y - p.y) < 60) {
        cp.active = true;
        p.spawnX = cp.x;
        p.spawnY = cp.y - 20;
        p.checkpoint = i + 1;
        p.hp = Math.min(p.maxHp, p.hp + 1);
        p.focus = p.maxFocus;
        score += 300;
        A.checkpoint();
        addFloater('ЧЕКПОИНТ · +HP', cp.x, cp.y - 56, '#39ff88');
        burst(cp.x, cp.y - 30, '#39ff88', 18, 170);
      }
    }

    // Weapon crates
    const crates = level.crates || [];
    for (let i = 0; i < crates.length; i++) {
      const c = crates[i];
      if (c.open) continue;
      // The crate sits its own height above the floor and the runner's centre
      // is a body above it, so the vertical window has to span both.
      if (Math.abs(c.x - p.x) < 40 && Math.abs(c.y - p.y) < 90) {
        c.open = true;
        takeWeapon(c.weapon);
        score += 100;
        const w = WEAPONS[c.weapon];
        addFloater(w.short + ' · ' + w.ammoPerCrate, c.x, c.y - 58, w.color);
        burst(c.x, c.y - 18, w.color, 22, 200);
        A.gem();
        say('weapon');
      }
    }

    // Someone else got this far. One line, once, then he just stands there:
    // the level is telling you that you are not the first.
    const cameo = level.cameo;
    if (cameo && !cameo.seen && Math.abs(p.x - cameo.x) < 420) {
      cameo.seen = true;
      say('cameo');
      A.checkpoint();
    }

    if (p.x > level.finishX) completeLevel();

    // Enemies
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive) continue;
      if (e.hurtFlash > 0) e.hurtFlash = Math.max(0, e.hurtFlash - dt);
      if (e.type === 'walker') {
        e.vy += W.GRAVITY * wdt;
        e.vx = e.dir * 48;
        const oldX = e.x;
        moveBody(e, wdt, false);
        if (e.vx === 0) e.dir *= -1;
        // turn at ledges
        if (e.onGround) {
          const aheadTx = Math.floor((e.x + e.dir * (e.w / 2 + 6)) / TILE);
          const footTy = Math.floor((e.y + e.h / 2 + 8) / TILE);
          if (!solidAt(aheadTx, footTy)) e.dir *= -1;
        }
        if (e.x === oldX && Math.abs(e.vx) < 1) e.dir *= -1;
      } else if (e.type === 'turret') {
        // Sentry: cannot move, so it is pure position control. Three-round
        // burst, never inside stabbing distance.
        e.phase += wdt * 3;
        const dist = Math.abs(e.x - p.x);
        e.telegraph = Math.max(0, (e.telegraph || 0) - wdt);
        if (e.burst > 0) {
          e.burstTimer = (e.burstTimer || 0) - wdt;
          if (e.burstTimer <= 0) {
            e.burst--;
            e.burstTimer = 0.16;
            bullets.push({
              x: e.x, y: e.y - 8,
              vx: Math.sign(p.x - e.x) * 300, vy: 0,
              r: 4, friendly: false, life: 2.6, color: '#ff8e3c'
            });
            A.enemyShoot();
          }
        } else {
          e.shootTimer -= wdt;
          if (e.shootTimer <= 0 && dist < 520 && dist > 60 && hasLineOfSight(e.x, e.y, p.x, p.y)) {
            e.shootTimer = 2.4;
            e.telegraph = 0.5;
            e.burst = 3;
            e.burstTimer = 0.5;
          }
        }
      } else if (e.type === 'shielder') {
        // Shield up front: walk him down, then make the player go over or
        // around. Never bounces off a wall forever.
        e.vy += W.GRAVITY * wdt;
        e.vx = e.dir * 34;
        moveBody(e, wdt, false);
        if (e.vx === 0) e.dir *= -1;
        if (e.onGround) {
          const aheadTx = Math.floor((e.x + e.dir * (e.w / 2 + 6)) / TILE);
          const footTy = Math.floor((e.y + e.h / 2 + 8) / TILE);
          if (!solidAt(aheadTx, footTy)) e.dir *= -1;
        }
      } else if (e.type === 'hound') {
        // Hunting drone: keeps pace, dips to head height, lunges on cooldown.
        e.phase += wdt * 3.4;
        const chase = Math.sign(p.x - e.x) || 1;
        e.dir = chase;
        e.vx += (chase * 190 - e.vx) * Math.min(1, wdt * 2.2);
        e.x += e.vx * wdt;
        e.lunge = Math.max(0, (e.lunge || 0) - wdt);
        const targetY = p.y - 26 - Math.sin(e.phase) * 10;
        e.y += (targetY - e.y) * Math.min(1, wdt * 2.6);
        if (Math.abs(e.x - p.x) < 170 && e.lunge <= 0 && Math.random() < wdt * 0.9) {
          e.lunge = 0.5;
          e.vx = chase * 420;
        }
      } else {
        e.phase += wdt * 2.1;
        e.x += e.vx * wdt;
        e.y = e.baseY + Math.sin(e.phase) * 42;
        if (e.x < camera.x - 200 || e.x > camera.x + viewW + 500) e.vx *= -1;
        e.shootTimer -= wdt;
        const dist = Math.abs(e.x - p.x);
        if (e.telegraph > 0) {
          e.telegraph -= wdt;
          if (e.telegraph <= 0) {
            const dx2 = p.x - e.x;
            const dy2 = p.y - e.y;
            const len2 = Math.hypot(dx2, dy2) || 1;
            bullets.push({
              x: e.x, y: e.y,
              vx: (dx2 / len2) * 250,
              vy: (dy2 / len2) * 250,
              r: 5,
              friendly: false,
              life: 3.4,
              color: '#ff4d5a'
            });
            A.enemyShoot();
          }
        } else if (e.shootTimer <= 0 && dist < 620 && dist > 80 && hasLineOfSight(e.x, e.y, p.x, p.y)) {
          e.shootTimer = 1.4 + Math.random() * 1.2;
          e.telegraph = 0.42;
        }
      }

      // Player stomp / contact
      if (p.invuln <= 0 && Math.abs(e.x - p.x) < (e.w + p.w) / 2 - 4 && Math.abs(e.y - p.y) < (e.h + p.h) / 2 - 4) {
        const stomp = p.vy > 120 && (p.y + p.h / 2) < e.y + e.h * 0.35;
        if (stomp) {
          e.alive = false;
          p.vy = -560;
          p.jumps = Math.max(0, p.jumps - 1);
          const smash = e.type === 'drone' || e.type === 'hound' ? 200 : e.type === 'turret' ? 250 : 150;
          score += smash;
          A.stomp();
          burst(e.x, e.y, '#39ff88', 18, 220);
          addFloater('+' + smash, e.x, e.y - 20, '#39ff88');
        } else {
          killPlayer('enemy');
          if (state !== 'playing') return;
        }
      }
    }

    // Bullets
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i];
      b.life -= wdt;
      b.x += b.vx * wdt;
      b.y += b.vy * wdt;
      if (b.friendly) {
        for (let j = 0; j < enemies.length; j++) {
          const e = enemies[j];
          if (!e.alive) continue;
          if (b.hit && b.hit.indexOf(e) >= 0) continue;
          if (Math.abs(b.x - e.x) < e.w / 2 + 6 && Math.abs(b.y - e.y) < e.h / 2 + 6) {
            // The shield walker eats frontal fire; it is a movement problem, not
            // a damage problem, unless you get close or bring the rail.
            const shielded = e.type === 'shielder' && Math.sign(b.vx) !== e.dir;
            if (shielded) {
              b.hit.push(e);
              e.hurtFlash = 0.12;
              A.enemyShoot();
              burst(b.x, b.y, '#9fb3ac', 5, 90);
              if (!b.pierce) b.life = 0;
              continue;
            }
            e.hp = (e.hp == null ? 1 : e.hp) - (b.damage || 1);
            e.hurtFlash = 0.16;
            if (b.hit) b.hit.push(e);
            if (e.hp <= 0) {
              e.alive = false;
              e.deathTimer = 0.35;
              const reward = e.type === 'drone' || e.type === 'hound' ? 200 : e.type === 'turret' ? 250 : 150;
              score += reward;
              A.stomp();
              burst(e.x, e.y, '#39ff88', 18, 220);
              addFloater('+' + reward, e.x, e.y - 20, '#39ff88');
            } else {
              burst(b.x, b.y, '#ffb84d', 6, 120);
              A.enemyShoot();
            }
            if (!b.pierce) { b.life = 0; break; }
          }
        }
        if (solidAt(Math.floor(b.x / TILE), Math.floor(b.y / TILE))) {
          b.life = 0;
          burst(b.x, b.y, '#9ce6b8', 4, 80);
        }
      } else {
        const near = Math.abs(b.x - p.x) < 30 && Math.abs(b.y - p.y) < 34;
        if (near && (p.dodge > 0 || p.invuln > 0)) {
          // Matrix dodge: bullet time, no damage.
          if (p.dodge > 0 && !b.grazed) {
            b.grazed = true;
            score += 50;
            p.focus = Math.min(p.maxFocus, p.focus + 8);
            addFloater('УКЛОНЕНИЕ +50', p.x, p.y - 44, '#38e8ff');
            A.coin();
          }
        } else if (near) {
          b.life = 0;
          killPlayer('bullet');
          if (state !== 'playing') return;
        }
        if (solidAt(Math.floor(b.x / TILE), Math.floor(b.y / TILE))) {
          b.life = 0;
          burst(b.x, b.y, '#ff4d5a', 5, 90);
        }
      }
    }
    bullets = bullets.filter(function (b) { return b.life > 0; });
    enemies = enemies.filter(function (e) { return e.alive || e.deathTimer > 0; });

    // Particles / floaters
    for (let i = 0; i < particles.length; i++) {
      const pt = particles[i];
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 500 * dt;
    }
    particles = particles.filter(function (pt) { return pt.life > 0; });
    for (let i = 0; i < floaters.length; i++) {
      const f = floaters[i];
      f.life -= dt;
      f.y -= 34 * dt;
    }
    floaters = floaters.filter(function (f) { return f.life > 0; });
    for (let i = 0; i < afterimages.length; i++) afterimages[i].life -= dt;
    afterimages = afterimages.filter(function (a) { return a.life > 0; });
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i];
      const suspension = 1 - 0.96 * Math.min(1, focusFx);
      g.y += g.speed * dt * suspension;
      if (g.y > 1.1) {
        g.y = -0.1;
        g.x = Math.random();
        g.char = String.fromCharCode(0x30A0 + ((Math.random() * 96) | 0));
      }
    }

    if (camera.shake > 0) camera.shake = Math.max(0, camera.shake - dt * 32);
    if (camera.flash > 0) camera.flash = Math.max(0, camera.flash - dt * 1.8);

    // Camera follow.
    const lookAhead = p.dir * Math.min(150, Math.abs(p.vx) * 0.45);
    const targetX = Math.max(0, Math.min(level.width * TILE - viewW, p.x - viewW * 0.38 + lookAhead));
    camera.x += (targetX - camera.x) * Math.min(1, dt * 5.5);
    const worldH = ch / scale;
    const targetY = Math.max(-420, Math.min(120, p.y - worldH * 0.68));
    camera.y += (targetY - camera.y) * Math.min(1, dt * 4);
  }

  // --- rendering -----------------------------------------------------------
  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }

  function text(str, x, y, size, color, align, weight) {
    ctx.font = (weight || 700) + ' ' + Math.round(size) + 'px ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace';
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function roundRect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawBackground() {
    const sector = currentSector();
    const g = ctx.createLinearGradient(0, 0, 0, ch);
    g.addColorStop(0, sector.skyTop);
    g.addColorStop(0.58, sector.skyBottom);
    g.addColorStop(1, sector.fog);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);

    // Distant celestial body: green reactor / amber sun / red war moon.
    const mx = cw * 0.78;
    const my = ch * 0.16;
    const mr = Math.min(cw, ch) * (sector.id === 'rad' ? 0.07 : 0.052);
    const mg = ctx.createRadialGradient(mx, my, mr * 0.2, mx, my, mr * 3.6);
    const glow = sector.id === 'matrix' ? '57,255,136' : sector.id === 'rad' ? '255,184,77' : '255,90,60';
    mg.addColorStop(0, 'rgba(' + glow + ',0.28)');
    mg.addColorStop(1, 'rgba(' + glow + ',0)');
    ctx.fillStyle = mg;
    ctx.fillRect(mx - mr * 3.6, my - mr * 3.6, mr * 7.2, mr * 7.2);
    ctx.fillStyle = sector.id === 'matrix' ? '#0d1f14' : sector.id === 'rad' ? '#221507' : '#24100b';
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(' + glow + ',0.36)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Stars / ash flecks, tinted by sector.
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < 54; i++) {
      const sx = (i * 197.3) % cw;
      const sy = (i * 83.7) % (ch * 0.52);
      const tw = 0.4 + 0.6 * Math.sin(time * 1.6 + i);
      ctx.fillStyle = 'rgba(' + sector.dust + ',' + (0.18 * tw + 0.12) + ')';
      ctx.fillRect(sx, sy, sector.id === 'fury' ? 2.2 : 1.4, 1.4);
    }
    ctx.globalAlpha = 1;

    drawDecorLayer(0, 0.5, 1.0);
    drawDecorLayer(1, 0.82, 0.72);
    drawFog(sector, 0.35);
    drawDecorLayer(3, 1.0, 0.35);

    // Ground haze behind the play plane.
    const haze = ctx.createLinearGradient(0, ch * 0.45, 0, ch);
    haze.addColorStop(0, 'rgba(0,0,0,0)');
    haze.addColorStop(1, sector.fog);
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = haze;
    ctx.fillRect(0, ch * 0.4, cw, ch * 0.6);
    ctx.globalAlpha = 1;
  }

  function drawDecorLayer(layer, alpha, parallax) {
    const list = level ? level.decor : [];
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (d.layer !== layer) continue;
      if (d.x < camera.x - 500 || d.x > camera.x + viewW + 500) continue;
      const sec = SECTORS[W.sectorIndexAtTile(Math.floor(d.x / TILE))];
      const proj = depthProject(d.x, d.y, d.z);
      const w = d.w * proj.scale;
      const h = d.h * proj.scale;
      const x = proj.x - w / 2;
      const y = proj.y - h;
      if (x + w < -60 || x > cw + 60 || y > ch + 80 || y + h < -80) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      if (layer === 0) {
        drawBuilding(d, x, y, w, h, proj, sec);
      } else if (layer === 1) {
        drawRuin(d, x, y, w, h, proj, sec);
      } else if (layer === 3) {
        drawProp(d, x, y, w, h, proj, sec);
      } else {
        drawForeground(d, x, y, w, h, proj, sec);
      }
      ctx.restore();
    }
  }

  function drawBuilding(d, x, y, w, h, proj, sec) {
    const rgb = d.sector === 'matrix' ? '7,20,12' : d.sector === 'rad' ? '28,19,8' : '29,11,8';
    const edge = d.sector === 'matrix' ? '57,255,136' : d.sector === 'rad' ? '255,184,77' : '255,90,60';
    ctx.fillStyle = 'rgba(' + rgb + ',0.96)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(' + edge + ',0.12)';
    ctx.fillRect(x, y, 2 * proj.scale, h);
    ctx.fillRect(x + w - 2 * proj.scale, y, 2 * proj.scale, h);
    // rooftop / antenna
    ctx.fillStyle = 'rgba(' + rgb + ',0.96)';
    ctx.fillRect(x - 3 * proj.scale, y - 3 * proj.scale, w + 6 * proj.scale, 4 * proj.scale);
    if (d.antenna) {
      ctx.strokeStyle = 'rgba(' + edge + ',0.45)';
      ctx.lineWidth = Math.max(1, proj.scale);
      ctx.beginPath();
      ctx.moveTo(x + w * 0.65, y);
      ctx.lineTo(x + w * 0.65, y - 26 * proj.scale);
      ctx.stroke();
      ctx.fillStyle = 'rgba(' + edge + ',0.9)';
      ctx.beginPath();
      ctx.arc(x + w * 0.65, y - 26 * proj.scale, Math.max(1, 1.8 * proj.scale), 0, Math.PI * 2);
      ctx.fill();
    }
    if (d.lights && h > 30) {
      const rows = Math.max(1, Math.floor(h / (20 * proj.scale)));
      const cols = Math.max(1, Math.floor(w / (24 * proj.scale)));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if ((r * 7 + c * 3 + ((d.seed | 0) % 5)) % 4 !== 0) continue;
          ctx.fillStyle = 'rgba(' + edge + ',' + (0.18 + 0.25 * Math.sin(time * 1.3 + r + c)) + ')';
          ctx.fillRect(x + (4 + c * 24) * proj.scale, y + (8 + r * 20) * proj.scale, 3 * proj.scale, 4 * proj.scale);
        }
      }
    }
  }

  function drawRuin(d, x, y, w, h, proj, sec) {
    const edge = d.sector === 'matrix' ? '57,255,136' : d.sector === 'rad' ? '255,184,77' : '255,110,70';
    ctx.fillStyle = 'rgba(4,8,6,0.62)';
    if (d.kind === 'arch') {
      const leg = w * 0.22;
      ctx.fillRect(x, y, leg, h);
      ctx.fillRect(x + w - leg, y, leg, h);
      ctx.fillRect(x, y, w, h * 0.16);
      ctx.fillStyle = 'rgba(' + edge + ',0.18)';
      ctx.fillRect(x + leg, y + h * 0.16, w - leg * 2, Math.max(1, 2 * proj.scale));
    } else if (d.kind === 'silo') {
      ctx.fillRect(x, y, w, h);
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y, w / 2, w * 0.18, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = 'rgba(' + edge + ',0.18)';
      for (let yy = y + 8 * proj.scale; yy < y + h; yy += 12 * proj.scale) {
        ctx.fillRect(x, yy, w, Math.max(1, proj.scale));
      }
    } else if (d.kind === 'tower') {
      ctx.fillRect(x + w * 0.2, y, w * 0.6, h);
      ctx.fillRect(x, y + h * 0.12, w, h * 0.12);
      ctx.fillStyle = 'rgba(' + edge + ',0.3)';
      ctx.fillRect(x + w * 0.42, y + h * 0.12, w * 0.16, h * 0.7);
    } else {
      // broken ruin silhouette
      ctx.fillRect(x, y + h * 0.18, w, h * 0.82);
      ctx.beginPath();
      ctx.moveTo(x, y + h * 0.18);
      ctx.lineTo(x + w * 0.2, y);
      ctx.lineTo(x + w * 0.38, y + h * 0.12);
      ctx.lineTo(x + w * 0.58, y - h * 0.06);
      ctx.lineTo(x + w * 0.78, y + h * 0.16);
      ctx.lineTo(x + w, y + h * 0.06);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(' + edge + ',0.14)';
    ctx.fillRect(x, y + h * 0.86, w, Math.max(1, proj.scale));
  }

  function drawProp(d, x, y, w, h, proj, sec) {
    const s = proj.scale;
    const edge = d.sector === 'matrix' ? '#39ff88' : d.sector === 'rad' ? '#ffb84d' : '#ff6b4a';
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + 2 * s, w * 0.62, 4 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    if (d.kind === 'lamp') {
      ctx.strokeStyle = 'rgba(120,140,125,0.7)';
      ctx.lineWidth = Math.max(1, 2.2 * s);
      ctx.beginPath();
      ctx.moveTo(x + w / 2, y);
      ctx.lineTo(x + w / 2, y - h);
      ctx.stroke();
      ctx.fillStyle = edge;
      ctx.globalAlpha *= 0.15;
      ctx.beginPath(); ctx.arc(x + w / 2, y - h, 12 * s, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.arc(x + w / 2, y - h, Math.max(1.4, 3 * s), 0, Math.PI * 2); ctx.fill();
      if (Math.random() < 0.02) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x + w / 2 - 0.5 * s, y - h - 0.5 * s, s, s);
      }
    } else if (d.kind === 'barrel' || d.kind === 'radbarrel') {
      ctx.fillStyle = d.kind === 'radbarrel' ? '#3a2a12' : '#1b2c21';
      ctx.fillRect(x, y - h, w, h);
      ctx.strokeStyle = d.kind === 'radbarrel' ? '#ffb84d' : '#264833';
      ctx.lineWidth = Math.max(1, s);
      ctx.strokeRect(x, y - h, w, h);
      ctx.fillStyle = d.kind === 'radbarrel' ? '#ffb84d' : '#39ff88';
      ctx.globalAlpha *= 0.55;
      if (d.kind === 'radbarrel') {
        ctx.fillRect(x + w * 0.42, y - h * 0.72, w * 0.16, h * 0.22);
        ctx.fillRect(x + w * 0.42, y - h * 0.42, w * 0.16, h * 0.12);
      } else {
        for (let yy = y - h + 4 * s; yy < y; yy += 7 * s) ctx.fillRect(x, yy, w, Math.max(1, s));
      }
    } else if (d.kind === 'terminal') {
      ctx.fillStyle = '#0a130c';
      ctx.fillRect(x, y - h, w, h);
      ctx.strokeStyle = '#264833';
      ctx.lineWidth = Math.max(1, s);
      ctx.strokeRect(x, y - h, w, h);
      ctx.fillStyle = edge;
      ctx.globalAlpha *= 0.8;
      ctx.fillRect(x + 3 * s, y - h + 4 * s, w - 6 * s, h * 0.35);
      // ASCII readout on the terminal glass, clipped to the screen area.
      const screenH = h * 0.35;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + 3 * s, y - h + 4 * s, w - 6 * s, screenH - 4 * s);
      ctx.clip();
      const fontSize = Math.max(5, 6.5 * s);
      ctx.font = fontSize + 'px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(190,255,215,0.85)';
      const lineH = fontSize * 1.15;
      const lineCount = Math.max(1, Math.floor((screenH - 6 * s) / lineH));
      const cols = Math.max(2, Math.floor((w - 8 * s) / (fontSize * 0.62)));
      const tick = Math.floor(time * 2);
      for (let row = 0; row < lineCount; row++) {
        const line = asciiLine((d.seed | 0) + row * 17 + tick * (row % 3 === 0 ? 1 : 0), cols);
        ctx.fillText(line, x + 4 * s, y - h + 5 * s + row * lineH);
      }
      if (Math.floor(time * 2.4) % 2 === 0) {
        ctx.fillStyle = '#d7f5e1';
        ctx.fillRect(x + 4 * s, y - h + 5 * s + (lineCount - 1) * lineH, fontSize * 0.55, fontSize);
      }
      ctx.restore();
    } else if (d.kind === 'barrier') {
      ctx.fillStyle = '#1b2c21';
      ctx.fillRect(x, y - h, w, h * 0.4);
      ctx.fillStyle = '#ffb84d';
      ctx.globalAlpha *= 0.75;
      ctx.fillRect(x, y - h, w, h * 0.16);
    } else if (d.kind === 'tires') {
      ctx.fillStyle = '#0a0a0a';
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y - h * 0.5 + k * h * 0.22, w * 0.34, h * 0.15, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#2b2b28';
        ctx.stroke();
      }
    } else if (d.kind === 'spikesign') {
      ctx.fillStyle = '#2b1712';
      ctx.fillRect(x + w * 0.44, y - h, w * 0.12, h);
      ctx.fillStyle = '#3a1612';
      ctx.fillRect(x, y - h, w, h * 0.34);
      ctx.fillStyle = edge;
      ctx.globalAlpha *= 0.7;
      for (let k = 0; k < 4; k++) ctx.fillRect(x + (4 + k * 8) * s, y - h + 4 * s, 3 * s, 3 * s);
    } else {
      // wreck / dead tree / generic silhouette
      ctx.fillStyle = d.kind === 'deadtree' ? '#241608' : '#1c1512';
      if (d.kind === 'deadtree') {
        ctx.fillRect(x + w * 0.42, y - h, w * 0.16, h);
        ctx.strokeStyle = '#241608';
        ctx.lineWidth = Math.max(1, 3 * s);
        ctx.beginPath();
        ctx.moveTo(x + w * 0.5, y - h * 0.7);
        ctx.lineTo(x + w * 0.12, y - h * 0.95);
        ctx.moveTo(x + w * 0.5, y - h * 0.55);
        ctx.lineTo(x + w * 0.88, y - h * 0.85);
        ctx.stroke();
      } else {
        ctx.fillRect(x, y - h * 0.55, w, h * 0.55);
        ctx.fillStyle = 'rgba(255,184,77,0.18)';
        ctx.fillRect(x + w * 0.12, y - h * 0.45, w * 0.22, h * 0.16);
      }
    }
  }

  function drawForeground(d, x, y, w, h, proj, sec) {
    // Foreground shapes sit closer than the play plane (negative z).
    const edge = d.sector === 'matrix' ? '57,255,136' : d.sector === 'rad' ? '255,184,77' : '255,90,60';
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#020403';
    ctx.fillRect(x, y - h, w, h);
    ctx.fillStyle = 'rgba(' + edge + ',0.25)';
    ctx.fillRect(x, y - h, Math.max(1, 2 * proj.scale), h);
    ctx.globalAlpha = 0.12;
    for (let yy = y - h; yy < y; yy += 9 * proj.scale) ctx.fillRect(x, yy, w, Math.max(1, proj.scale));
  }

  function drawFog(sector, alpha) {
    for (let i = 0; i < fogBands.length; i++) {
      const f = fogBands[i];
      const fx = ((f.x * cw + ambientTime * f.speed * 12) % (cw + 300)) - 150;
      const fy = f.y * ch;
      const fw = f.w * cw;
      const fh = f.h * ch;
      const grad = ctx.createLinearGradient(fx, fy, fx + fw, fy);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.5, 'rgba(' + sector.dust + ',' + (alpha * f.a) + ')');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(fx, fy - fh / 2, fw, fh);
    }
  }

  function drawDust() {
    const sector = currentSector();
    for (let i = 0; i < dust.length; i++) {
      const d = dust[i];
      const x = ((d.x * cw + ambientTime * d.drift * 20) % (cw + 40)) - 20;
      const y = ((d.y * ch + ambientTime * d.fall * 12) % (ch + 20)) - 10;
      ctx.globalAlpha = d.a * (sector.id === 'fury' ? 1.3 : 1);
      ctx.fillStyle = 'rgba(' + sector.dust + ',1)';
      ctx.fillRect(x, y, d.s, d.s);
    }
    ctx.globalAlpha = 1;
  }

  // ---- the wreck -----------------------------------------------------------
  // Part 1 ends with the machine simply unable to go on, not destroyed. That is
  // the opening shot of part 2: the hero climbs out of the best car that ever
  // ran, and the wreck stays behind on the start runway as a silhouette.
  // Drawn in world space through worldToScreen so it sits in the level.
  // ---- legend card ---------------------------------------------------------
  // Shown once per run, over the opening seconds, and also available from the
  // pause screen. Kept text-only and calm: it is the hand-off from part 1, not
  // a tutorial.
  function legendAlpha() {
    if (legendTime <= 0 || legendTime > LEGEND_SECONDS) return 0;
    const fadeIn = Math.min(1, legendTime / 0.7);
    const fadeOut = Math.min(1, Math.max(0, (LEGEND_SECONDS - legendTime) / 1.2));
    return Math.max(0, Math.min(fadeIn, fadeOut));
  }

  function drawLegendCard(alpha, cx, cy) {
    const w = Math.min(cw * 0.70, 640);
    const h = 214;
    const x = cx - w / 2;
    const y = cy - h / 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    // panel
    ctx.fillStyle = 'rgba(5,12,9,0.94)';
    ctx.strokeStyle = 'rgba(255,184,77,0.65)';
    ctx.lineWidth = 1.5;
    roundRect(x, y, w, h, 6);
    ctx.fill();
    ctx.stroke();
    // brass corner ticks, matching the vault chrome
    ctx.strokeStyle = '#b98643';
    ctx.lineWidth = 2;
    const tick = 14;
    for (const [px, py, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
      ctx.beginPath();
      ctx.moveTo(px + dx * tick, py);
      ctx.lineTo(px, py);
      ctx.lineTo(px, py + dy * tick);
      ctx.stroke();
    }
    // The hero himself delivers the hand-off, drawn live: he breathes, blinks
    // and glances away while the card is up.
    const faceH = h * 1.06;
    const faceX = x + w * 0.185;
    const faceY = y + h * 0.5;
    let alive = false;
    if (window.RunnerArt && window.RunnerArt.drawCompanion) {
      const tickMs = (legendTime > 0 ? legendTime : time) * 60;
      alive = window.RunnerArt.drawCompanion(ctx, faceX, faceY, faceH, tickMs, {
        blink: heroBlink > 0.5 ? 1 : (heroBlink > 0 ? heroBlink * 2 : 0),
        glance: Math.sin(tickMs / 90) * 0.8
      });
    }
    if (!alive) {
      // no portrait yet: keep the frame honest instead of leaving a hole
      ctx.strokeStyle = 'rgba(57,255,136,0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(faceX, faceY, faceH * 0.42, 0, Math.PI * 2);
      ctx.stroke();
    }
    // a phosphor floor line under his boots ties him to the vault palette
    ctx.strokeStyle = 'rgba(57,255,136,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(faceX - w * 0.11, y + h * 0.93);
    ctx.lineTo(faceX + w * 0.11, y + h * 0.93);
    ctx.stroke();
    // vertical rule between portrait and text
    const colX = x + w * 0.36;
    ctx.strokeStyle = 'rgba(255,184,77,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(colX, y + 22);
    ctx.lineTo(colX, y + h - 22);
    ctx.stroke();

    const pad = 16;
    const tx = colX + 18;
    text(LEGEND.kicker, tx, y + 30, 10, '#ffb84d', 'left', 800);
    text(LEGEND.title, tx, y + 54, 16, '#39ff88', 'left', 900);
    ctx.strokeStyle = 'rgba(57,255,136,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tx, y + 66);
    ctx.lineTo(x + w - pad, y + 66);
    ctx.stroke();
    for (let i = 0; i < LEGEND.body.length; i++) {
      text(LEGEND.body[i], tx, y + 88 + i * 24, 12, '#cfe9d8', 'left', 600);
    }
    text(LEGEND.foot, x + w - pad, y + h - 18, 10, '#76a686', 'right', 800);
    ctx.restore();
  }

  function drawWreck() {
    ensureWreckSprite();
    if (typeof window !== 'undefined' && window.__wreckDebug) {
      window.__wreckDebug({ ready: wreckReady(), has: !!wreckSprite, w: wreckSprite && wreckSprite.naturalWidth });
    }
    if (!wreckReady()) return;
    // The dead machine from part 1, as a generated sprite (transparent PNG).
    // Its art faces LEFT by default, so it is mirrored to face down the runway.
    const groundY = (level.groundRow || 10) * TILE;
    const p = worldToScreen(level.spawnX - 3.75 * TILE, groundY);
    const s = TILE * scale;
    // Scale is set by the roof, not by the length: the runner's body is 46
    // world units, a muscle car's roof is about 0.8 of a standing man, and the
    // art is 900x245, so 3 tiles wide lands the roof on his shoulder instead of
    // towering over him (4.35 tiles made it read as a bus).
    const dw = s * 3.0;
    const dh = dw * (wreckSprite.naturalHeight / wreckSprite.naturalWidth);
    if (p.x > cw + 60 || p.x + dw < -60) return;
    const t = time;

    ctx.save();
    // contact shadow on the dust
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(p.x + dw * 0.5, p.y + 1.5, dw * 0.47, s * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
    // The sprite already faces the direction of travel: he drove in from the
    // left, so the nose points right, the way he now has to walk.
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(wreckSprite, p.x, p.y - dh, dw, dh);
    ctx.restore();

    // heat still venting off the exposed engine, drawn over the sprite
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const ph = (t * 0.30 + i * 0.34) % 1;
      const sr = s * (0.13 + ph * 0.46);
      ctx.fillStyle = 'rgba(180,220,205,' + (0.09 * (1 - ph)) + ')';
      ctx.beginPath();
      ctx.arc(p.x + dw * 0.80 + Math.sin(ph * 6 + i) * s * 0.10,
        p.y - dh * 0.72 - ph * s * 0.75, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  let wreckSprite = null;
  let wreckRequested = false;

  function ensureWreckSprite() {
    if (wreckRequested) return;
    wreckRequested = true;
    if (typeof Image === 'undefined') return;
    try {
      wreckSprite = new Image();
      wreckSprite.decoding = 'async';
      wreckSprite.src = 'assets/car-wreck.png?v=f0da1b23';
    } catch (e) { wreckSprite = null; }
  }

  function wreckReady() {
    return !!(wreckSprite && wreckSprite.complete && wreckSprite.naturalWidth > 0);
  }

  // Ship it early: the wreck is the first thing on screen after START.
  ensureWreckSprite();

  function drawTiles() {
    const startX = Math.max(0, Math.floor(camera.x / TILE) - 1);
    const endX = Math.min(level.width - 1, Math.ceil((camera.x + viewW) / TILE) + 1);
    for (let ty = 0; ty < level.rows; ty++) {
      for (let tx = startX; tx <= endX; tx++) {
        const t = tileAt(tx, ty);
        if (!t) continue;
        const sec = SECTORS[W.sectorIndexAtTile(tx)];
        const p = worldToScreen(tx * TILE, ty * TILE);
        const s = TILE * scale;
        if (t === 1) {
          rect(p.x, p.y, s + 0.5, s + 0.5, sec.ground);
          rect(p.x, p.y, s + 0.5, 5 * scale, sec.groundTop);
          ctx.fillStyle = sec.id === 'matrix' ? 'rgba(57,255,136,0.18)' : 'rgba(255,184,77,0.12)';
          ctx.fillRect(p.x, p.y, s + 0.5, 1.5 * scale);
          ctx.fillStyle = 'rgba(0,0,0,0.38)';
          ctx.fillRect(p.x + s * 0.72, p.y, s * 0.28, s);
          // distant plane hint: top face recedes into depth
          ctx.fillStyle = 'rgba(0,0,0,0.2)';
          ctx.fillRect(p.x, p.y + s * 0.82, s, s * 0.18);
          ctx.fillStyle = sec.id === 'matrix' ? 'rgba(255,184,77,0.09)' : 'rgba(255,220,140,0.08)';
          ctx.fillRect(p.x + 4 * scale, p.y + 12 * scale, 2 * scale, 2 * scale);
        } else if (t === 2) {
          rect(p.x, p.y, s + 0.5, s + 0.5, sec.id === 'matrix' ? '#14251a' : '#241a10');
          ctx.strokeStyle = sec.id === 'matrix' ? '#264833' : '#4a3517';
          ctx.lineWidth = Math.max(1, scale);
          ctx.strokeRect(p.x + 0.5, p.y + 0.5, s - 1, s - 1);
          ctx.fillStyle = sec.id === 'matrix' ? 'rgba(57,255,136,0.2)' : 'rgba(255,184,77,0.18)';
          ctx.fillRect(p.x, p.y, s, 3 * scale);
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(p.x + s * 0.7, p.y, s * 0.3, s);
          ctx.fillStyle = sec.accent;
          ctx.globalAlpha = 0.5;
          ctx.fillRect(p.x + s * 0.46, p.y + s * 0.46, 3 * scale, 3 * scale);
          ctx.globalAlpha = 1;
        } else if (t === 3) {
          const baseY = p.y + s;
          ctx.fillStyle = sec.id === 'rad' ? '#ffb84d' : '#ff4d5a';
          ctx.shadowColor = ctx.fillStyle;
          ctx.shadowBlur = 6 * scale;
          for (let k = 0; k < 4; k++) {
            const sx = p.x + (k / 4) * s;
            ctx.beginPath();
            ctx.moveTo(sx, baseY);
            ctx.lineTo(sx + s / 8, p.y + s * 0.25);
            ctx.lineTo(sx + s / 4, baseY);
            ctx.closePath();
            ctx.fill();
          }
          ctx.shadowBlur = 0;
        } else if (t === 4) {
          rect(p.x, p.y, s + 0.5, s + 0.5, '#1a2c1f');
          ctx.strokeStyle = sec.id === 'matrix' ? '#ffb84d' : '#ff8e3c';
          ctx.lineWidth = Math.max(1, 1.6 * scale);
          ctx.strokeRect(p.x + 2 * scale, p.y + 2 * scale, s - 4 * scale, s - 4 * scale);
          ctx.fillStyle = sec.id === 'matrix' ? '#ffb84d' : '#ff8e3c';
          ctx.globalAlpha = 0.75;
          ctx.fillRect(p.x + s * 0.42, p.y + s * 0.3, s * 0.16, s * 0.4);
          ctx.globalAlpha = 1;
        } else if (t === 5) {
          rect(p.x, p.y, s + 0.5, s + 0.5, sec.id === 'matrix' ? '#101d15' : '#1d130c');
          ctx.fillStyle = sec.id === 'matrix' ? '#ff4d5a' : '#ff8e3c';
          ctx.globalAlpha = 0.8;
          ctx.fillRect(p.x, p.y + s * 0.36, s, 3 * scale);
          ctx.globalAlpha = 1;
          ctx.fillStyle = 'rgba(0,0,0,0.4)';
          ctx.fillRect(p.x, p.y + s * 0.7, s, s * 0.3);
        } else if (t === 6) {
          rect(p.x, p.y, s + 0.5, s + 0.5, sec.id === 'matrix' ? '#1b2c21' : '#2a1a10');
          ctx.fillStyle = sec.accent;
          ctx.globalAlpha = 0.5 + Math.sin(time * 4) * 0.2;
          ctx.fillRect(p.x + s * 0.44, p.y, s * 0.12, s);
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  // Pickups are drawn from the same PICKUPS table the logic uses, so a new type
  // can never exist in the world without a look.
  function drawCollectibles() {
    const list = level.collectibles;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.taken) continue;
      const def = PICKUPS[c.type];
      if (!def) continue;
      if (c.x < camera.x - 90 || c.x > camera.x + viewW + 90) continue;
      const bob = Math.sin(time * (c.type === 'echo' ? 1.8 : 3) + i) * (c.type === 'echo' ? 5 : 4);
      const p = worldToScreen(c.x, c.y + bob);
      const r = 9 * scale;
      ctx.save();
      if (def.kind === 'credits') {
        // bottle-cap money: a brass disc with a notched rim
        const spin = 0.3 + 0.7 * Math.abs(Math.cos(time * 5 + i));
        ctx.shadowColor = def.color;
        ctx.shadowBlur = 10 * scale;
        ctx.fillStyle = def.color;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, r * spin, r, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3a2a0d';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, r * 0.52 * spin, r * 0.52, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = def.color;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, r * 0.3 * spin, r * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (def.kind === 'focus') {
        ctx.shadowColor = def.color;
        ctx.shadowBlur = 14 * scale;
        ctx.fillStyle = def.color;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - r * 1.15);
        ctx.lineTo(p.x + r * 0.85, p.y);
        ctx.lineTo(p.x, p.y + r * 1.15);
        ctx.lineTo(p.x - r * 0.85, p.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - r * 0.7);
        ctx.lineTo(p.x + r * 0.3, p.y);
        ctx.lineTo(p.x, p.y + r * 0.3);
        ctx.lineTo(p.x - r * 0.3, p.y);
        ctx.closePath();
        ctx.fill();
      } else if (def.kind === 'health') {
        // a med cell: red cross on a dark capsule, readable at 12 px
        const w = r * 1.5;
        const h = r * 1.9;
        ctx.shadowColor = def.color;
        ctx.shadowBlur = 14 * scale;
        ctx.fillStyle = '#241010';
        roundRect(p.x - w / 2, p.y - h / 2, w, h, 3 * scale);
        ctx.fill();
        ctx.strokeStyle = def.color;
        ctx.lineWidth = 1.6 * scale;
        ctx.stroke();
        ctx.fillStyle = def.color;
        const t = r * 0.36;
        ctx.fillRect(p.x - t / 2, p.y - r * 0.55, t, r * 1.1);
        ctx.fillRect(p.x - r * 0.55, p.y - t / 2, r * 1.1, t);
      } else if (def.kind === 'ammo') {
        // a box of rounds: two brass cartridges poking out
        const w = r * 1.7;
        const h = r * 1.25;
        ctx.shadowColor = '#9ce6b8';
        ctx.shadowBlur = 10 * scale;
        ctx.fillStyle = '#1d1a12';
        roundRect(p.x - w / 2, p.y - h / 2, w, h, 2 * scale);
        ctx.fill();
        ctx.strokeStyle = '#cfe9d8';
        ctx.lineWidth = 1.2 * scale;
        ctx.stroke();
        ctx.fillStyle = '#ffb84d';
        ctx.fillRect(p.x - w * 0.3, p.y - h * 0.72, w * 0.22, h * 0.8);
        ctx.fillRect(p.x + w * 0.08, p.y - h * 0.72, w * 0.22, h * 0.8);
      } else if (def.kind === 'life') {
        // an echo: a ghost copy of him, small, breathing, half in code
        const hh = 26 * scale;
        ctx.globalAlpha = 0.55 + 0.25 * Math.sin(time * 3 + i);
        ctx.shadowColor = def.color;
        ctx.shadowBlur = 20 * scale;
        if (!window.RunnerArt || !window.RunnerArt.draw ||
            !window.RunnerArt.draw(ctx, 'idle', time * 60 + i * 200, p.x, p.y - hh * 0.2, hh, hh, false, 1, def.color)) {
          ctx.fillStyle = def.color;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, r * 0.8, r * 1.4, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }
  }

  function drawCrates() {
    const list = level.crates || [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (p_crateOffscreen(c)) continue;
      const p = worldToScreen(c.x, c.y);
      const s = scale;
      const w = 34 * s;
      const h = 26 * s;
      const wdef = WEAPONS[c.weapon];
      ctx.save();
      if (c.open) {
        // opened: the lid lies flat and the glow is gone, so a cleared crate
        // never looks like a missed one
        ctx.globalAlpha = 0.42;
        ctx.fillStyle = '#1a2418';
        roundRect(p.x - w / 2, p.y - h * 0.55, w, h * 0.55, 3 * s);
        ctx.fill();
        ctx.strokeStyle = '#3a4a3a';
        ctx.lineWidth = 1.2 * s;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p.x - w / 2, p.y - h * 0.55);
        ctx.lineTo(p.x + w / 2, p.y - h * 0.2);
        ctx.stroke();
        ctx.restore();
        continue;
      }
      const bob = Math.sin(time * 2.4 + i) * 2 * s;
      ctx.translate(0, bob);
      ctx.shadowColor = wdef.color;
      ctx.shadowBlur = 18 * s;
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 2, w * 0.52, 4 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#14200f';
      roundRect(p.x - w / 2, p.y - h, w, h, 3 * s);
      ctx.fill();
      ctx.strokeStyle = wdef.color;
      ctx.lineWidth = 1.8 * s;
      ctx.stroke();
      // stencilled code on the lid
      ctx.shadowBlur = 0;
      ctx.fillStyle = wdef.color;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(p.x - w * 0.2, p.y - h * 0.62, w * 0.4, 2 * s);
      ctx.fillRect(p.x - w * 0.2, p.y - h * 0.42, w * 0.24, 2 * s);
      ctx.globalAlpha = 1;
      // the weapon silhouette on the front of the box
      ctx.strokeStyle = wdef.color;
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      if (c.weapon === 'rail') {
        ctx.moveTo(p.x - w * 0.28, p.y - h * 0.2);
        ctx.lineTo(p.x + w * 0.28, p.y - h * 0.2);
        ctx.moveTo(p.x + w * 0.2, p.y - h * 0.2);
        ctx.lineTo(p.x + w * 0.2, p.y - h * 0.05);
      } else {
        ctx.moveTo(p.x - w * 0.26, p.y - h * 0.18);
        ctx.lineTo(p.x + w * 0.26, p.y - h * 0.18);
        ctx.moveTo(p.x + w * 0.05, p.y - h * 0.18);
        ctx.lineTo(p.x + w * 0.05, p.y - h * 0.05);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  function p_crateOffscreen(c) {
    return c.x < camera.x - 90 || c.x > camera.x + viewW + 90;
  }

  function drawCheckpoints() {
    for (let i = 0; i < level.checkpoints.length; i++) {
      const cp = level.checkpoints[i];
      const p = worldToScreen(cp.x, cp.y);
      const h = 78 * scale;
      ctx.save();
      ctx.strokeStyle = cp.active ? '#39ff88' : '#264833';
      ctx.lineWidth = 3 * scale;
      ctx.shadowColor = '#39ff88';
      ctx.shadowBlur = cp.active ? 16 * scale : 0;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x, p.y - h);
      ctx.stroke();
      ctx.fillStyle = cp.active ? '#39ff88' : '#1e3d28';
      ctx.beginPath();
      ctx.arc(p.x, p.y - h, 7 * scale, 0, Math.PI * 2);
      ctx.fill();
      if (cp.active) {
        ctx.globalAlpha = 0.3 + Math.sin(time * 5) * 0.12;
        ctx.fillStyle = '#39ff88';
        ctx.beginPath();
        ctx.arc(p.x, p.y - h, 20 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // The goal: a lift shaft out of the vault. Part 1 ends because the machine
  // cannot go on; part 2 ends at the cage that takes him up to the port.
  function drawFinish() {
    const p = worldToScreen(level.finishX, (W.GROUND_ROW - 5) * TILE);
    const h = 6.4 * TILE * scale;
    const w = 2.6 * TILE * scale;
    const t = time;
    ctx.save();

    // shaft housing
    ctx.fillStyle = '#101a15';
    ctx.fillRect(p.x - w / 2, p.y, w, h);
    ctx.fillStyle = '#182720';
    ctx.fillRect(p.x - w / 2, p.y, w * 0.16, h);
    ctx.fillRect(p.x + w / 2 - w * 0.16, p.y, w * 0.16, h);
    // cross-braces
    ctx.strokeStyle = 'rgba(120,170,140,0.35)';
    ctx.lineWidth = Math.max(1, 2 * scale);
    for (let y = 0; y < h; y += 34 * scale) {
      ctx.beginPath();
      ctx.moveTo(p.x - w / 2, p.y + y);
      ctx.lineTo(p.x + w / 2, p.y + y + 20 * scale);
      ctx.stroke();
    }

    // open cage, waiting, with a lit floor plate
    const cw2 = w * 0.62;
    const ch2 = h * 0.42;
    ctx.fillStyle = 'rgba(57,255,136,0.10)';
    ctx.fillRect(p.x - cw2 / 2, p.y + h - ch2, cw2, ch2);
    ctx.strokeStyle = 'rgba(57,255,136,0.75)';
    ctx.lineWidth = Math.max(1.2, 2.4 * scale);
    ctx.strokeRect(p.x - cw2 / 2, p.y + h - ch2, cw2, ch2);
    for (let i = 1; i < 4; i++) {
      const bx = p.x - cw2 / 2 + (cw2 * i) / 4;
      ctx.strokeStyle = 'rgba(57,255,136,0.28)';
      ctx.lineWidth = Math.max(1, 1.4 * scale);
      ctx.beginPath();
      ctx.moveTo(bx, p.y);
      ctx.lineTo(bx, p.y + h - ch2);
      ctx.stroke();
    }
    // floor glow, pulsing like a call button
    const pulse = 0.6 + 0.4 * Math.sin(t * 3);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const gg = ctx.createRadialGradient(p.x, p.y + h, 2, p.x, p.y + h, w * 0.9);
    gg.addColorStop(0, 'rgba(57,255,136,' + (0.34 * pulse) + ')');
    gg.addColorStop(1, 'rgba(57,255,136,0)');
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.arc(p.x, p.y + h, w * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // sign above the door
    ctx.fillStyle = 'rgba(4,12,8,0.9)';
    ctx.fillRect(p.x - w * 0.42, p.y - 26 * scale, w * 0.84, 20 * scale);
    ctx.strokeStyle = 'rgba(255,184,77,0.7)';
    ctx.lineWidth = 1;
    ctx.strokeRect(p.x - w * 0.42, p.y - 26 * scale, w * 0.84, 20 * scale);
    text('ЛИФТ · ПОРТ', p.x, p.y - 16 * scale, 11 * scale, '#ffd79a', 'center', 800);
    ctx.restore();
  }

  function drawBeacons() {
    // The goal is a lift shaft, not an arbitrary flag: a tall mast with a
    // rotating phosphor lamp, visible from the start of the level.
    const fx = level.finishX;
    if (typeof fx !== 'number') return;
    const p = worldToScreen(fx, (level.groundRow || 9) * TILE);
    const s = TILE * scale;
    if (p.x > cw + 200 || p.x < -200) return;
    const t = time;
    const top = p.y - s * 7.4;
    // mast
    ctx.fillStyle = '#1d2a22';
    ctx.fillRect(p.x - s * 0.16, top, s * 0.32, s * 7.4);
    ctx.fillStyle = '#38513f';
    ctx.fillRect(p.x - s * 0.05, top, s * 0.10, s * 7.4);
    // lamp housing
    ctx.fillStyle = '#2a2119';
    ctx.fillRect(p.x - s * 0.5, top - s * 0.5, s, s * 0.62);
    const lamp = 0.55 + 0.45 * Math.abs(Math.sin(t * 2.2));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(p.x, top - s * 0.18, s * 0.05, p.x, top - s * 0.18, s * 2.4);
    g.addColorStop(0, 'rgba(255,200,90,' + (0.72 * lamp) + ')');
    g.addColorStop(0.4, 'rgba(255,150,60,' + (0.16 * lamp) + ')');
    g.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, top - s * 0.18, s * 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,226,160,' + (0.75 + 0.25 * lamp) + ')';
    ctx.beginPath(); ctx.arc(p.x, top - s * 0.18, s * 0.2, 0, Math.PI * 2); ctx.fill();
    // a slow sweep across the ground, so you can spot the direction of travel
    ctx.save();
    ctx.globalAlpha = 0.10 + 0.06 * lamp;
    ctx.fillStyle = '#ffc46b';
    ctx.beginPath();
    ctx.moveTo(p.x, top - s * 0.18);
    ctx.lineTo(p.x - s * 3.4, p.y + s * 0.2);
    ctx.lineTo(p.x + s * 3.4, p.y + s * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawSigns() {
    for (let i = 0; i < level.signs.length; i++) {
      const s = level.signs[i];
      const p = worldToScreen(s.x, s.y);
      const w = Math.max(160, s.text.length * 8.4) * scale;
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = 'rgba(5,12,8,0.85)';
      ctx.strokeStyle = '#264833';
      ctx.lineWidth = 1;
      roundRect(p.x - 8 * scale, p.y - 16 * scale, w + 16 * scale, 30 * scale, 4 * scale);
      ctx.fill();
      ctx.stroke();
      text(s.text, p.x, p.y, 11 * scale, '#9ce6b8', 'left', 700);
      ctx.globalAlpha = 0.55;
      text('> ' + asciiLine(i * 97 + 13, 16), p.x, p.y + 8 * scale, Math.max(5, 6.5 * scale), '#39ff88', 'left', 400);
      ctx.restore();
    }
  }

  function drawRunner(x, y, dir, ducking, alpha, ghost, lean, ghostTint) {
    const s = scale;
    const p = worldToScreen(x, y);
    // Artwork is rendered at a readable 58 px scale, but its logical ground
    // line (108) is anchored to the physics body's feet so boots never sink
    // into the terrain. Ducking uses a slightly smaller, wider rig.
    const size = (ducking ? 54 : 58) * s;
    const feetY = p.y + (player && player.h ? player.h * 0.5 : 23) * s;
    const drawY = feetY - size * 0.58;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (ghost) {
      ctx.globalCompositeOperation = 'lighter';
      const ok = window.RunnerArt && window.RunnerArt.draw(ctx, 'dodge', time * 60, p.x, drawY, size, size, dir < 0, alpha, ghostTint);
      if (!ok) {
        ctx.strokeStyle = '#39ff88';
        ctx.lineWidth = 2 * s;
        roundRect(p.x - 15 * s, p.y - 24 * s, 30 * s, 48 * s, 7 * s);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    const anim = player.anim || 'idle';
    const tick = player.animTime * 60;
    const slow = slowAmount();
    if (slow > 0.03 && window.RunnerArt && window.RunnerArt.draw) {
      // Wider, brighter separation: at gameplay scale the ghosts sit mostly
      // outside the silhouette, so they read as a cyan/warm aura instead of a
      // dark halo.
      // The tinted sheets carry their own alpha, so screen-blending them keeps
      // the fringe luminous instead of turning it into a muddy dark halo.
      const split = (1.6 + slow * 2.4) * s;
      const amount = Math.min(1, slow);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      window.RunnerArt.draw(ctx, anim, tick, p.x - split, drawY, size, size, dir < 0, alpha * (0.6 * amount), '#38e8ff');
      window.RunnerArt.draw(ctx, anim, tick, p.x + split, drawY, size, size, dir < 0, alpha * (0.2 * amount), '#ffb84d');
      ctx.restore();
    }
    const drawn = window.RunnerArt && window.RunnerArt.draw(ctx, anim, tick, p.x, drawY, size, size, dir < 0, alpha);
    if (!drawn) {
      // fallback: original compact vector runner
      ctx.fillStyle = '#264833';
      roundRect(p.x - 15 * s, p.y - 24 * s, 30 * s, 48 * s, 5 * s);
      ctx.fill();
      ctx.fillStyle = '#39ff88';
      ctx.fillRect(p.x - 6 * s, p.y - 18 * s, 13 * s, 5 * s);
    }
    ctx.restore();
  }

  // Agent John, waiting at the port. Drawn on the same anchor and at the same
  // size as the runner, because being the same man is the whole point.
  function drawCameo() {
    const c = level.cameo;
    if (!c) return;
    if (c.x < camera.x - 160 || c.x > camera.x + viewW + 160) return;
    const p = worldToScreen(c.x, c.y);
    const size = 58 * scale;
    const feetY = p.y + 23 * scale;
    const drawY = feetY - size * 0.58;
    ctx.save();
    // a faint pool of amber under his boots, so he is visible in the dark
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(p.x, feetY, 1, p.x, feetY, 46 * scale);
    glow.addColorStop(0, 'rgba(255,184,77,0.16)');
    glow.addColorStop(1, 'rgba(255,184,77,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, feetY, 46 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // he stands still and looks toward the lift
    const ok = window.RunnerArt && window.RunnerArt.drawAgent &&
      window.RunnerArt.drawAgent(ctx, 'idle', time * 60, p.x, drawY, size, size, false, 1);
    if (!ok) {
      ctx.save();
      ctx.fillStyle = '#2a2420';
      roundRect(p.x - 11 * scale, p.y - 22 * scale, 22 * scale, 44 * scale, 5 * scale);
      ctx.fill();
      ctx.strokeStyle = '#ffb84d';
      ctx.lineWidth = 1.2 * scale;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawEnemies() {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive) continue;
      if (e.x < camera.x - 100 || e.x > camera.x + viewW + 100) continue;
      const p = worldToScreen(e.x, e.y);
      const s = scale;
      ctx.save();
      ctx.translate(p.x, p.y);
      if (e.hurtFlash > 0) ctx.globalAlpha = 0.55;
      if (e.type === 'walker') {
        const w = e.w * s;
        const h = e.h * s;
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.beginPath(); ctx.ellipse(0, h / 2 + 3 * s, w * 0.6, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#18261d';
        roundRect(-w / 2, -h / 2, w, h, 5 * s);
        ctx.fill();
        ctx.strokeStyle = '#ff4d5a';
        ctx.lineWidth = 1.4 * s;
        ctx.stroke();
        ctx.fillStyle = '#ff4d5a';
        ctx.shadowColor = '#ff4d5a';
        ctx.shadowBlur = 8 * s;
        ctx.fillRect(-7 * s * e.dir, -h * 0.22, 5 * s, 3 * s);
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ff4d5a';
        ctx.globalAlpha = 0.6;
        ctx.fillRect(-w * 0.36, h * 0.36, w * 0.22, 4 * s);
        ctx.fillRect(w * 0.14, h * 0.36, w * 0.22, 4 * s);
      } else if (e.type === 'turret') {
        // Sentry: a squat tripod with a single lens that brightens before the
        // burst, so the telegraph is visible without reading the code.
        const w = e.w * s;
        const h = e.h * s;
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.beginPath(); ctx.ellipse(0, h / 2 + 3 * s, w * 0.7, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ff8e3c';
        ctx.lineWidth = 2 * s;
        ctx.beginPath();
        ctx.moveTo(-w * 0.5, h / 2); ctx.lineTo(-w * 0.2, -h * 0.1);
        ctx.moveTo(w * 0.5, h / 2); ctx.lineTo(w * 0.2, -h * 0.1);
        ctx.stroke();
        ctx.fillStyle = '#1d2118';
        ctx.beginPath();
        ctx.moveTo(-w * 0.46, -h * 0.06);
        ctx.lineTo(w * 0.46, -h * 0.06);
        ctx.lineTo(w * 0.3, -h * 0.5);
        ctx.lineTo(-w * 0.3, -h * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#ff8e3c';
        ctx.lineWidth = 1.4 * s;
        ctx.stroke();
        const hot = e.telegraph > 0 || e.burst > 0;
        ctx.fillStyle = hot ? '#fff3c4' : '#ff8e3c';
        ctx.shadowColor = '#ff8e3c';
        ctx.shadowBlur = (hot ? 18 : 8) * s;
        ctx.beginPath(); ctx.arc(e.dir * w * 0.1, -h * 0.26, (hot ? 4.5 : 3) * s, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
      } else if (e.type === 'shielder') {
        // Shield bearer: the plate is drawn on his facing side, which is
        // exactly the side bullets bounce off.
        const w = e.w * s;
        const h = e.h * s;
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.beginPath(); ctx.ellipse(0, h / 2 + 3 * s, w * 0.62, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#221b12';
        roundRect(-w / 2, -h / 2, w, h, 4 * s);
        ctx.fill();
        ctx.strokeStyle = '#c88a3a';
        ctx.lineWidth = 1.6 * s;
        ctx.stroke();
        ctx.fillStyle = '#5a4325';
        roundRect(e.dir * (w * 0.34) - w * 0.12, -h * 0.44, w * 0.24, h * 0.86, 3 * s);
        ctx.fill();
        ctx.strokeStyle = '#ffcf8a';
        ctx.lineWidth = 1.2 * s;
        ctx.stroke();
        ctx.fillStyle = '#39ff88';
        ctx.globalAlpha = 0.7;
        ctx.fillRect(e.dir * w * 0.16 - 2 * s, -h * 0.3, 4 * s, 3 * s);
        ctx.globalAlpha = 1;
      } else if (e.type === 'hound') {
        // Hunting drone: low, long, with a slicing wake. It reads as a blade
        // with an engine, which is the whole point of the third sector.
        const w = e.w * s;
        const h = e.h * s;
        ctx.fillStyle = '#1b0f0c';
        ctx.strokeStyle = '#ff4d5a';
        ctx.lineWidth = 1.6 * s;
        ctx.beginPath();
        ctx.moveTo(e.dir * w * 0.5, 0);
        ctx.lineTo(-e.dir * w * 0.18, -h * 0.5);
        ctx.lineTo(-e.dir * w * 0.46, 0);
        ctx.lineTo(-e.dir * w * 0.18, h * 0.5);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = e.lunge > 0 ? '#ffffff' : '#ff4d5a';
        ctx.shadowColor = '#ff4d5a';
        ctx.shadowBlur = 12 * s;
        ctx.beginPath(); ctx.arc(e.dir * w * 0.22, 0, (e.lunge > 0 ? 5 : 3.4) * s, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        // thruster trail
        ctx.strokeStyle = 'rgba(255,120,90,0.5)';
        ctx.lineWidth = 2 * s;
        ctx.beginPath();
        ctx.moveTo(-e.dir * w * 0.42, 0);
        ctx.lineTo(-e.dir * (w * 0.42 + 16 * (0.6 + Math.sin(time * 20) * 0.4)) * 1, 0);
        ctx.stroke();
      } else {
        const w = e.w * s;
        const h = e.h * s;
        ctx.fillStyle = '#14251a';
        ctx.strokeStyle = '#ff4d5a';
        ctx.lineWidth = 1.5 * s;
        ctx.beginPath();
        ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = e.telegraph > 0 ? '#ffffff' : '#ff4d5a';
        ctx.shadowColor = '#ff4d5a';
        ctx.shadowBlur = (e.telegraph > 0 ? 20 : 10) * s;
        ctx.beginPath(); ctx.arc(0, 0, (e.telegraph > 0 ? 6 : 4) * s, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255,77,90,0.5)';
        ctx.beginPath();
        ctx.moveTo(-w / 2, 0); ctx.lineTo(-w * 0.8, 0);
        ctx.moveTo(w / 2, 0); ctx.lineTo(w * 0.8, 0);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawBullets() {
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i];
      const p = worldToScreen(b.x, b.y);
      ctx.save();
      if (b.length) {
        // rail round: a needle with a long bright tail, so the pierce is
        // readable as one line through several enemies
        const dir = Math.sign(b.vx) || 1;
        const tail = b.length * scale;
        const grad = ctx.createLinearGradient(p.x - dir * tail, p.y, p.x, p.y);
        grad.addColorStop(0, 'rgba(56,232,255,0)');
        grad.addColorStop(1, b.color);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 3 * scale;
        ctx.beginPath();
        ctx.moveTo(p.x - dir * tail, p.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.fillStyle = '#dffcff';
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 16 * scale;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, 7 * scale, 2 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.r * scale * 0.7;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.moveTo(p.x - b.vx * 0.03 * scale, p.y - b.vy * 0.03 * scale);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = b.color;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 12 * scale;
      ctx.beginPath();
      ctx.arc(p.x, p.y, b.r * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawParticles() {
    for (let i = 0; i < particles.length; i++) {
      const pt = particles[i];
      const p = worldToScreen(pt.x, pt.y);
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.color;
      ctx.fillRect(p.x, p.y, pt.size * scale, pt.size * scale);
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < floaters.length; i++) {
      const f = floaters[i];
      const p = worldToScreen(f.x, f.y);
      ctx.globalAlpha = Math.max(0, f.life / f.max);
      text(f.text, p.x, p.y, 12 * scale, f.color, 'center', 800);
    }
    ctx.globalAlpha = 1;
  }

  function drawMatrixRain() {
    const slow = Math.min(1, slowAmount());
    const intensity = player.matrix || player.dodge > 0 ? 0.82 : 0.12;
    ctx.save();
    ctx.textAlign = 'center';
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i];
      const x = g.x * cw;
      const y = g.y * ch;
      const fontSize = Math.round(g.size * scale);
      ctx.font = fontSize + 'px ui-monospace, monospace';
      // During focus each drop becomes a short suspended trail; the bright
      // head and cyan tail make the slowdown visible even in still captures.
      const trail = slow > 0.03 ? 6 : 1;
      for (let k = trail - 1; k >= 0; k--) {
        const fade = 1 - k / (trail + 1);
        ctx.globalAlpha = intensity * (0.2 + g.speed) * fade;
        ctx.fillStyle = k === 0 && slow > 0.03 ? '#b8ffe0' : (k > 2 ? '#38e8ff' : '#39ff88');
        ctx.fillText(g.char, x, y - k * fontSize * 1.05);
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawFocusFX() {
    const amount = slowAmount();
    if (amount <= 0.015 || !player) return;
    const a = Math.min(1, amount);
    ctx.save();

    // Cyan/teal and warm edge separation gives the whole frame the same
    // chromatic signature as the runner's ghosted silhouette, without the
    // cost and softness of copying the full backbuffer on mobile WebViews.
    const edgeW = Math.max(24, cw * 0.2);
    let fringe = ctx.createLinearGradient(0, 0, edgeW, 0);
    fringe.addColorStop(0, 'rgba(56,232,255,' + (0.18 * a) + ')');
    fringe.addColorStop(0.35, 'rgba(56,232,255,' + (0.05 * a) + ')');
    fringe.addColorStop(1, 'rgba(56,232,255,0)');
    ctx.fillStyle = fringe;
    ctx.fillRect(0, 0, edgeW, ch);
    fringe = ctx.createLinearGradient(cw, 0, cw - edgeW, 0);
    fringe.addColorStop(0, 'rgba(255,110,100,' + (0.1 * a) + ')');
    fringe.addColorStop(0.35, 'rgba(255,150,110,' + (0.035 * a) + ')');
    fringe.addColorStop(1, 'rgba(255,120,100,0)');
    ctx.fillStyle = fringe;
    ctx.fillRect(cw - edgeW, 0, edgeW, ch);

    // A slow-moving scan band and fine raster make the time dilation read as
    // digital suspension rather than a colour filter.
    const bandY = ((time * 34) % (ch + 120)) - 60;
    const band = ctx.createLinearGradient(0, bandY - 45, 0, bandY + 45);
    band.addColorStop(0, 'rgba(56,232,255,0)');
    band.addColorStop(0.5, 'rgba(56,232,255,' + (0.06 * a) + ')');
    band.addColorStop(1, 'rgba(56,232,255,0)');
    ctx.fillStyle = band;
    ctx.fillRect(0, bandY - 45, cw, 90);
    ctx.fillStyle = 'rgba(4,15,22,' + (0.08 * a) + ')';
    const step = Math.max(3, Math.round(3 * scale));
    for (let y = 0; y < ch; y += step) ctx.fillRect(0, y, cw, 1);

    // A few frozen "time slice" lines; their positions drift very slowly so
    // they feel suspended in the simulation.
    ctx.globalAlpha = 0.35 * a;
    for (let i = 0; i < 5; i++) {
      const yy = Math.floor(((i * 173 + time * 3) % Math.max(1, ch - 20)) + 10);
      const len = cw * (0.08 + ((i * 37) % 20) / 100);
      const xx = (i * 211 + Math.floor(time * 2) * 17) % Math.max(1, Math.floor(cw - len));
      ctx.fillStyle = i % 2 ? 'rgba(56,232,255,0.3)' : 'rgba(77,255,192,0.24)';
      ctx.fillRect(xx, yy, len, Math.max(1, scale));
    }
    ctx.restore();
  }

  function drawVignette() {
    const slow = Math.min(1, slowAmount());
    const key = Math.round(cw) + 'x' + Math.round(ch) + (slow > 0.02 ? ':slow' : ':normal');
    if (!vignetteCanvas || vignetteKey !== key) {
      vignetteKey = key;
      vignetteCanvas = document.createElement ? document.createElement('canvas') : null;
      if (!vignetteCanvas) return;
      vignetteCanvas.width = Math.max(2, Math.round(cw * 0.5));
      vignetteCanvas.height = Math.max(2, Math.round(ch * 0.5));
      const vctx = vignetteCanvas.getContext('2d');
      const g = vctx.createRadialGradient(
        vignetteCanvas.width / 2, vignetteCanvas.height / 2, Math.min(cw, ch) * 0.14,
        vignetteCanvas.width / 2, vignetteCanvas.height / 2, Math.max(cw, ch) * 0.36
      );
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, slow > 0.02 ? 'rgba(1,8,14,0.72)' : 'rgba(0,5,2,0.68)');
      vctx.fillStyle = g;
      vctx.fillRect(0, 0, vignetteCanvas.width, vignetteCanvas.height);
    }
    ctx.drawImage(vignetteCanvas, 0, 0, cw, ch);
    if (slow > 0.02) {
      ctx.fillStyle = 'rgba(56,232,255,' + (0.045 * slow) + ')';
      ctx.fillRect(0, 0, cw, ch);
      // Inset phosphor frame: a restrained nod to VAULT RUNNER 1's Matrix
      // vignette, shifted to cyan for the sequel's time-slow state.
      ctx.save();
      ctx.globalAlpha = 0.5 * slow;
      ctx.strokeStyle = player.dodge > 0 ? '#38e8ff' : '#4dffc0';
      ctx.lineWidth = Math.max(1.2, 2 * scale);
      ctx.shadowColor = ctx.strokeStyle;
      ctx.shadowBlur = 14 * slow;
      ctx.strokeRect(2, 2, cw - 4, ch - 4);
      ctx.restore();
    } else if (player.matrix) {
      ctx.fillStyle = 'rgba(57,255,136,0.06)';
      ctx.fillRect(0, 0, cw, ch);
    }
  }

  // --- HUD / menus ---------------------------------------------------------
  function bar(x, y, w, h, value, color, label) {
    ctx.fillStyle = 'rgba(3,8,5,0.8)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#1e3d28';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = color;
    ctx.fillRect(x + 2, y + 2, (w - 4) * Math.max(0, Math.min(1, value)), h - 4);
    if (label) text(label, x, y - 9, 10, '#76a686', 'left', 700);
  }

  function drawButton(id, label, x, y, w, h, primary) {
    buttons.push({ id: id, x: x, y: y, w: w, h: h });
    ctx.save();
    if (primary) {
      ctx.fillStyle = '#39ff88';
      ctx.shadowColor = 'rgba(57,255,136,0.55)';
      ctx.shadowBlur = 18;
    } else {
      ctx.fillStyle = 'rgba(7,15,10,0.9)';
      ctx.strokeStyle = '#264833';
      ctx.lineWidth = 1.5;
    }
    roundRect(x, y, w, h, 5);
    ctx.fill();
    if (!primary) ctx.stroke();
    ctx.shadowBlur = 0;
    text(label, x + w / 2, y + h / 2 + 1, Math.min(17, h * 0.38), primary ? '#04110a' : '#9ce6b8', 'center', 800);
    ctx.restore();
  }

  // Small live portrait in the corner of the HUD: the same illustrated hero,
  // breathing and blinking, with a one-line remark when something happens.
  function drawHeroChip() {
    if (!window.RunnerArt || !window.RunnerArt.heroBustReady) return false;
    // The touch HUD owns the bottom of the screen on phones, so the chip is a
    // wide-screen companion; the opening card introduces him everywhere.
    if (touch.enabled && cw < 700) return false;
    const pad = Math.max(12, cw * 0.02);
    const wide = ch >= 480;
    const chipH = wide ? 118 : 84;
    const chipW = wide ? 96 : 70;
    const x = pad;
    const y = ch - pad - chipH;
    ctx.save();
    // frame
    ctx.fillStyle = 'rgba(4,11,8,0.72)';
    ctx.strokeStyle = heroLineTime > 0 ? 'rgba(255,184,77,0.75)' : 'rgba(38,72,51,0.9)';
    ctx.lineWidth = 1.2;
    roundRect(x, y, chipW, chipH, 5);
    ctx.fill();
    ctx.stroke();
    const blink = heroBlink > 0.5 ? 1 : (heroBlink > 0 ? heroBlink * 2 : 0);
    const hurt = player && player.hurtTimer > 0;
    const ok = window.RunnerArt.drawCompanion(ctx, x + chipW / 2, y + chipH * 0.5,
      chipH * 0.98, time * 60, {
        blink: blink,
        hurt: hurt,
        glance: Math.sin(time * 0.7) * 0.6
      });
    if (!ok) { ctx.restore(); return false; }
    // scanline wash so he belongs to the HUD, not a sticker
    ctx.globalAlpha = 0.10;
    for (let yy = y; yy < y + chipH; yy += 3) {
      ctx.fillStyle = '#39ff88';
      ctx.fillRect(x, yy, chipW, 1);
    }
    ctx.globalAlpha = 1;
    // his line, in a box to the right of the chip
    if (heroLineTime > 0 && heroLine) {
      const a = Math.min(1, heroLineTime, 0.6 + (3.4 - heroLineTime) * 2);
      ctx.globalAlpha = Math.max(0, Math.min(1, a));
      const size = wide ? 12 : 10;
      ctx.font = '700 ' + size + 'px ui-monospace, Menlo, Consolas, monospace';
      const tw = ctx.measureText(heroLine).width;
      const bx = x + chipW + 8;
      const by = y + chipH - size - 10;
      ctx.fillStyle = 'rgba(4,11,8,0.85)';
      ctx.fillRect(bx, by - size, tw + 14, size * 2.1);
      ctx.strokeStyle = 'rgba(57,255,136,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by - size, tw + 14, size * 2.1);
      text(heroLine, bx + 7, by, size, '#cfe9d8', 'left', 700);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    return true;
  }

  function drawHUD() {
    const pad = Math.max(14, cw * 0.025);
    const top = pad;
    const track = A.getTrackInfo();

    if (sectorBanner > 0) {
      const a = Math.min(1, sectorBanner, 3.2 - sectorBanner);
      ctx.save();
      ctx.globalAlpha = Math.max(0, a);
      const sec = currentSector();
      const bw = Math.min(cw * 0.72, 520);
      ctx.fillStyle = 'rgba(3,8,5,0.86)';
      ctx.strokeStyle = sec.accent;
      ctx.lineWidth = 1.2;
      roundRect(cw / 2 - bw / 2, ch * 0.19, bw, 42, 5);
      ctx.fill(); ctx.stroke();
      text(sec.name, cw / 2, ch * 0.19 + 15, 13, sec.accent, 'center', 900);
      const gasLine = {
        matrix: 'NEON · КОД · ДОЖДЬ',
        rad: 'KRYPTON · ПЫЛЬ · РАДИАЦИЯ',
        fury: 'ARGON · ГАРЬ · ЯРОСТЬ'
      };
      text(gasLine[sec.id] || 'NEON', cw / 2, ch * 0.19 + 31, 9, '#9ce6b8', 'center', 700);
      ctx.restore();
    }
    // Tiny scrolling ASCII uplink line under the track name.
    const uplink = '[' + asciiLine(Math.floor(time * 2) + (track.index + 1) * 31, 8) + '] NODE-' + String(currentSector().id).toUpperCase() + ' :: LINK OK';
    text(uplink, cw - pad, top + 90, 8, 'rgba(57,255,136,0.6)', 'right', 400);

    bar(pad, top + 16, 150, 13, player.hp / player.maxHp, '#ff4d5a', 'HP');
    bar(pad, top + 48, 150, 10, player.focus / player.maxFocus, '#38e8ff', 'ФОКУС');
    drawWeaponChip(pad, top + 62, 150);
    text('СЧЁТ ' + score, pad, top + 96, 13, '#d7f5e1', 'left', 800);
    text('₵ ' + coins + '  ◆ ' + gems + '  ✚ ' + echoes, pad, top + 116, 12, '#ffb84d', 'left', 700);
    text('РЕКОРД ' + Math.max(best, score), pad, top + 135, 10, '#76a686', 'left', 700);

    text(track.code + ' · ' + track.name, cw - pad, top + 10, 11, '#9ce6b8', 'right', 700);
    const sector = currentSector();
    text(sector.name, cw - pad, top + 28, 10, '#76a686', 'right', 700);
    // The track button and the checkpoint counter share the right column, so
    // the counter has to sit below the button instead of under it.
    text('ЧЕКПОИНТ ' + (player.checkpoint + 1) + '/' + (level.checkpoints.length + 1), cw - pad, top + 76, 9, '#5f8a70', 'right', 700);

    // music next button
    buttons.push({ id: 'track', x: cw - pad - 110, y: top + 38, w: 110, h: 26 });
    ctx.fillStyle = 'rgba(5,12,8,0.75)';
    ctx.strokeStyle = '#1e3d28';
    ctx.lineWidth = 1;
    roundRect(cw - pad - 110, top + 38, 110, 26, 4);
    ctx.fill(); ctx.stroke();
    text('♪ СЛЕДУЮЩИЙ ТРЕК', cw - pad - 55, top + 51, 9, '#9ce6b8', 'center', 700);

    // Centre status line. On narrow phones the left HUD block reaches nearly
    // to the middle of the screen, so the label drops below it instead of
    // colliding with the HP bar and the track name.
    const wideHud = cw >= 640;
    const statusY = top + (wideHud ? 20 : 156);
    if (player.matrix) {
      text('◉ ЦИФРОВОЙ ФОКУС · 0.30×', cw / 2, statusY, wideHud ? 14 : 12, '#63f5d2', 'center', 900);
    } else if (player.dodge > 0) {
      text('◉ УКЛОНЕНИЕ · 0.16×', cw / 2, statusY, wideHud ? 14 : 12, '#38e8ff', 'center', 900);
    } else if (player.dodgeCooldown > 0) {
      text('УКЛОНЕНИЕ ' + player.dodgeCooldown.toFixed(1), cw / 2, statusY, wideHud ? 11 : 10, '#76a686', 'center', 700);
    } else if (player.focus >= 22) {
      text(cw >= 520 ? 'SHIFT+↓ / СВАЙП — УКЛОНЕНИЕ' : 'СВАЙП ↓ — УКЛОНЕНИЕ', cw / 2, statusY, wideHud ? 10 : 9, 'rgba(156,230,184,0.65)', 'center', 700);
    }

    if (touch.enabled) drawTouchControls();
  }

  // Weapon + ammo, directly under the bars: the loadout has to be readable at a
  // glance in a fight, and it also needs to be obvious the instant the blaster
  // takes over because a clip ran dry.
  function drawWeaponChip(x, y, w) {
    const wdef = WEAPONS[player.weapon] || WEAPONS.blaster;
    const h = 18;
    ctx.save();
    ctx.fillStyle = 'rgba(4,10,6,0.78)';
    ctx.strokeStyle = wdef.color;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1;
    roundRect(x, y, w, h, 4);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;
    text(wdef.short, x + 7, y + h * 0.5, 9, wdef.color, 'left', 800);
    if (wdef.id === 'blaster') {
      text('∞', x + w - 8, y + h * 0.5, 11, wdef.color, 'right', 800);
    } else {
      // pip bar: one pip per round, so a clip reads as "three left", not "17"
      const n = player.ammo;
      const pipW = 4;
      const gap = 2;
      const maxPips = Math.floor((w - 74) / (pipW + gap));
      const shown = Math.min(n, maxPips);
      for (let i = 0; i < shown; i++) {
        ctx.fillStyle = wdef.color;
        ctx.globalAlpha = 0.9;
        ctx.fillRect(x + w - 8 - (shown - i) * (pipW + gap) + gap, y + h * 0.5 - 4, pipW, 8);
      }
      ctx.globalAlpha = 1;
      if (n > maxPips) text('+' + (n - maxPips), x + w - 8, y + h * 0.5, 8, wdef.color, 'right', 700);
    }
    ctx.restore();
  }

  function drawTouchControls() {
    const r = Math.max(34, Math.min(52, cw * 0.065));
    const y = ch - r - 22;
    const leftX = 24 + r;
    const rightX = leftX + r * 2.4;
    buttonCircle('left', '◀', leftX, y, r, touch.left);
    buttonCircle('right', '▶', rightX, y, r, touch.right);
    const jumpX = cw - 24 - r;
    buttonCircle('jump', '↑', jumpX, y, r, touch.jump);
    buttonCircle('fire', '●', jumpX - r * 2.3, y, r * 0.82, touch.fire);
    buttonCircle('focus', '◈', cw - 24 - r * 0.9, y - r * 2.05, r * 0.72, touch.focus);
    buttonCircle('dodge', '⤨', cw - 24 - r * 2.7, y - r * 1.9, r * 0.72, touch.dodge);
  }

  function buttonCircle(id, label, x, y, r, active) {
    buttons.push({ id: id, x: x - r, y: y - r, w: r * 2, h: r * 2 });
    ctx.save();
    ctx.globalAlpha = active ? 0.95 : 0.62;
    ctx.fillStyle = active ? 'rgba(57,255,136,0.3)' : 'rgba(5,12,8,0.7)';
    ctx.strokeStyle = id === 'focus' || id === 'dodge' ? '#39ff88' : '#264833';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    text(label, x, y + 1, r * 0.66, id === 'fire' ? '#ff4d5a' : '#9ce6b8', 'center', 800);
    ctx.restore();
  }

  function panel(x, y, w, h) {
    ctx.save();
    ctx.fillStyle = 'rgba(4,10,6,0.94)';
    ctx.strokeStyle = '#1e3d28';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = 'rgba(57,255,136,0.2)';
    ctx.shadowBlur = 32;
    roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.restore();
  }

  function drawMenu() {
    ctx.fillStyle = 'rgba(2,6,4,0.66)';
    ctx.fillRect(0, 0, cw, ch);
    const w = Math.min(cw - 32, 520);
    const h = Math.min(ch - 36, 480);
    const x = (cw - w) / 2;
    const y = (ch - h) / 2;
    panel(x, y, w, h);
    const cx = cw / 2;
    // Menu icon: byte-for-byte the launcher composition, so the medallion, the
    // favicon and the APK icon can never diverge.
    const gearR = Math.min(52, w * 0.13);
    const gearX = x + gearR + 22;
    const gearY = y + gearR + 20;
    if (window.RunnerArt && window.RunnerArt.drawIcon) {
      window.RunnerArt.drawIcon(ctx, gearX, gearY, gearR, time * 60);
    }
    const titleX = Math.min(cx + w * 0.12, x + w - 120);
    text('VAULT RUNNER II', titleX, y + h * 0.13, Math.min(38, w * 0.082), '#39ff88', 'center', 900);
    // Gas naming for the chapters: VAULT RUNNER II · NEON
    text('NEON PROTOCOL', titleX, y + h * 0.13 + Math.min(32, w * 0.07), Math.min(19, w * 0.043), '#ffb84d', 'center', 800);
    text('2.5D ПЛАТФОРМЕР · ЦИФРОВОЙ ФОКУС', cx, y + h * 0.29, Math.min(11, w * 0.027), '#76a686', 'center', 700);


    const lines = [
      ['← → / A D', 'БЕГ'],
      ['SPACE / ↑', 'ДВОЙНОЙ ПРЫЖОК'],
      ['SHIFT', 'ЗАМЕДЛЕНИЕ ВРЕМЕНИ'],
      ['SHIFT + ↓', 'MATRIX-УКЛОНЕНИЕ'],
      ['ЛКМ / X', 'ОГОНЬ · СТВОЛ ИЗ ЯЩИКА']
    ];
    const startY = y + h * 0.4;
    for (let i = 0; i < lines.length; i++) {
      text(lines[i][0], cx - w * 0.3, startY + i * h * 0.064, Math.min(14, w * 0.033), '#39ff88', 'center', 800);
      text(lines[i][1], cx + w * 0.09, startY + i * h * 0.064, Math.min(11, w * 0.026), '#d7f5e1', 'center', 700);
    }
    if (best > 0) text('РЕКОРД  ' + best, cx, y + h * 0.73, 13, '#ffe3b0', 'center', 800);
    const bw = w * 0.66;
    drawButton('start', 'НАЧАТЬ ЗАБЕГ', cx - bw / 2, y + h * 0.8, bw, Math.max(46, h * 0.095), true);
    text('M — ЗВУК · P / ESC — ПАУЗА', cx, y + h * 0.93, 10, '#76a686', 'center', 700);
    // Build stamp: answers "did my update land?" without opening devtools.
    // The hash is the same one in the favicon URL: if it matches the icon you
    // see, the whole update landed.
    text('v' + BUILD.version + ' · ICON ' + BUILD.iconHash.toUpperCase(), x + 12, y + h - 12, Math.min(9, w * 0.022), '#4f7460', 'left', 700);
  }

  function drawGameOver() {
    ctx.fillStyle = 'rgba(2,6,4,0.72)';
    ctx.fillRect(0, 0, cw, ch);
    const w = Math.min(cw - 32, 430);
    const h = Math.min(ch - 40, 390);
    const x = (cw - w) / 2;
    const y = (ch - h) / 2;
    panel(x, y, w, h);
    const cx = cw / 2;
    text('СИГНАЛ ПОТЕРЯН', cx, y + h * 0.15, Math.min(26, w * 0.06), '#ff4d5a', 'center', 900);
    text(String(score), cx, y + h * 0.31, Math.min(46, w * 0.11), '#d7f5e1', 'center', 900);
    text(newBest ? '★ НОВЫЙ РЕКОРД ★' : 'РЕКОРД  ' + best, cx, y + h * 0.42, 13, newBest ? '#ffb84d' : '#76a686', 'center', 800);
    text('₵ ' + coins + '   ◆ ' + gems + '   ✚ ' + echoes, cx, y + h * 0.52, 12, '#9ce6b8', 'center', 700);
    const bw = w * 0.68;
    drawButton('restart', 'ЕЩЁ РАЗ', cx - bw / 2, y + h * 0.64, bw, Math.max(44, h * 0.12), true);
    drawButton('menu', 'В МЕНЮ', cx - bw / 2, y + h * 0.81, bw, Math.max(36, h * 0.09), false);
  }

  function drawWon() {
    ctx.fillStyle = 'rgba(2,6,4,0.7)';
    ctx.fillRect(0, 0, cw, ch);
    const w = Math.min(cw - 32, 460);
    const h = Math.min(ch - 40, 410);
    const x = (cw - w) / 2;
    const y = (ch - h) / 2;
    panel(x, y, w, h);
    const cx = cw / 2;
    text('ПРОТОКОЛ ПРОЙДЕН', cx, y + h * 0.14, Math.min(24, w * 0.055), '#39ff88', 'center', 900);
    text(String(score), cx, y + h * 0.3, Math.min(46, w * 0.11), '#d7f5e1', 'center', 900);
    text('ВРЕМЯ ' + levelTime.toFixed(1) + ' с', cx, y + h * 0.41, 12, '#9ce6b8', 'center', 700);
    text(newBest ? '★ НОВЫЙ РЕКОРД ★' : 'РЕКОРД  ' + best, cx, y + h * 0.49, 13, newBest ? '#ffb84d' : '#76a686', 'center', 800);
    const bw = w * 0.68;
    drawButton('restart', 'ПРОЙТИ СНОВА', cx - bw / 2, y + h * 0.64, bw, Math.max(44, h * 0.12), true);
    drawButton('menu', 'В МЕНЮ', cx - bw / 2, y + h * 0.82, bw, Math.max(36, h * 0.09), false);
  }

  function drawPaused() {
    ctx.fillStyle = 'rgba(2,6,4,0.7)';
    ctx.fillRect(0, 0, cw, ch);
    if (showLegendPaused) {
      drawLegendCard(1, cw / 2, ch * 0.42);
      text('L — НАЗАД К ПАУЗЕ · P / ESC — ПРОДОЛЖИТЬ', cw / 2, ch * 0.42 + 120, 10, '#76a686', 'center', 700);
      return;
    }
    const w = Math.min(cw - 36, 360);
    const h = Math.min(ch - 60, 320);
    const x = (cw - w) / 2;
    const y = (ch - h) / 2;
    panel(x, y, w, h);
    const cx = cw / 2;
    text('ПАУЗА', cx, y + h * 0.2, 26, '#39ff88', 'center', 900);
    const bw = w * 0.68;
    drawButton('resume', 'ПРОДОЛЖИТЬ', cx - bw / 2, y + h * 0.38, bw, Math.max(44, h * 0.15), true);
    drawButton('restart', 'ЗАНОВО', cx - bw / 2, y + h * 0.6, bw, Math.max(38, h * 0.12), false);
    drawButton('menu', 'В МЕНЮ', cx - bw / 2, y + h * 0.79, bw, Math.max(34, h * 0.09), false);
    // the story stays readable for the whole run
    text(showLegendPaused ? 'L — СКРЫТЬ ИСТОРИЮ' : 'L — ИСТОРИЯ', cx, y + h + 14, 10, '#76a686', 'center', 700);
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    if (camera.shake > 0) {
      ctx.translate((Math.random() - 0.5) * camera.shake, (Math.random() - 0.5) * camera.shake);
    }
    buttons = [];
    drawBackground();

    // World drawing uses worldToScreen() projection (no extra transform).
    drawSigns();
    drawBeacons();
    drawTiles();
    drawWreck();
    drawCrates();
    drawCheckpoints();
    drawFinish();
    drawCollectibles();
    drawCameo();
    drawEnemies();
    for (let i = 0; i < afterimages.length; i++) {
      const a = afterimages[i];
      ctx.save();
      ctx.globalAlpha = Math.max(0, a.life / a.max) * 0.5;
      drawRunner(a.x, a.y, a.dir, a.ducking, a.strength || 0.55, true, 0, a.tint);
      ctx.restore();
    }
    if (state !== 'menu' && player) {
      const blink = player.invuln > 0 && Math.floor(player.invuln * 14) % 2 === 0;
      const lean = player.dodge > 0 ? -0.42 * Math.sin((0.34 - player.dodge) / 0.34 * Math.PI) : 0;
      drawRunner(player.x, player.y, player.dir, player.ducking, blink ? 0.35 : 1, false, lean);
    }
    drawBullets();
    drawParticles();

    drawDust();
    drawDecorLayer(2, 0.9, 1.0);
    drawMatrixRain();
    drawFocusFX();
    drawVignette();
    const sec = currentSector();
    if (sec && sec.tint) {
      ctx.fillStyle = sec.tint;
      ctx.fillRect(0, 0, cw, ch);
    }
    ctx.restore();

    if (state === 'playing' && legendTime < LEGEND_SECONDS) {
      const a = legendAlpha();
      if (a > 0.01) drawLegendCard(a, cw / 2, ch * 0.42);
    }
    if (state !== 'menu') {
      drawHUD();
      if (state === 'playing' && legendTime >= LEGEND_SECONDS) drawHeroChip();
    }
    if (state === 'menu') drawMenu();
    else if (state === 'gameover') drawGameOver();
    else if (state === 'won') drawWon();
    else if (state === 'paused') drawPaused();

    if (camera.flash > 0) {
      ctx.fillStyle = 'rgba(255,77,90,' + (camera.flash * 0.45) + ')';
      ctx.fillRect(0, 0, cw, ch);
    }
  }

  // --- input ---------------------------------------------------------------
  function point(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (cw / r.width),
      y: (e.clientY - r.top) * (ch / r.height)
    };
  }

  function hitButton(p) {
    for (let i = buttons.length - 1; i >= 0; i--) {
      const b = buttons[i];
      if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b.id;
    }
    return null;
  }

  function activate(id) {
    A.unlock();
    if (id === 'track') { A.nextTrack(); return; }
    if (id === 'left' || id === 'right' || id === 'jump' || id === 'fire' || id === 'focus' || id === 'dodge') return;
    A.click();
    if (id === 'start' || id === 'restart') startGame();
    else if (id === 'resume') togglePause();
    else if (id === 'menu') goMenu();
  }

  function onPointerDown(e) {
    e.preventDefault();
    A.unlock();
    const p = point(e);
    const id = hitButton(p);
    if (id) {
      if (id === 'left' || id === 'right' || id === 'jump' || id === 'fire' || id === 'focus' || id === 'dodge') {
        activePointers.set(e.pointerId, id);
        syncTouch();
        if (id === 'jump') player.jumpBuffer = 0.14;
        else if (id === 'fire') fire();
        else if (id === 'focus') matrixOn();
        else if (id === 'dodge') tryDodge();
      } else {
        activate(id);
      }
      return;
    }
    if (state === 'playing') fire();
  }

  function onPointerUp(e) {
    e.preventDefault();
    const wasFocus = activePointers.get(e.pointerId) === 'focus';
    activePointers.delete(e.pointerId);
    syncTouch();
    if (wasFocus && !touch.focus) matrixOff();
  }

  function onKeyDown(e) {
    const c = e.code;
    keys[c] = true;
    if (c === 'ArrowLeft' || c === 'ArrowRight' || c === 'ArrowUp' || c === 'ArrowDown' || c === 'Space') e.preventDefault();
    if (c === 'Enter') {
      if (state === 'menu' || state === 'gameover' || state === 'won') startGame();
      else if (state === 'paused') togglePause();
    }
    if (c === 'Space' || c === 'ArrowUp' || c === 'KeyW') {
      if (state === 'playing') player.jumpBuffer = 0.14;
      else if (state === 'menu' || state === 'gameover' || state === 'won') startGame();
    }
    if ((c === 'ShiftLeft' || c === 'ShiftRight') && state === 'playing') {
      if (keys.ArrowDown || keys.KeyS) tryDodge();
      else matrixOn();
    }
    if (c === 'ArrowDown' || c === 'KeyS') {
      if (state === 'playing' && player.matrix) tryDodge();
    }
    if (c === 'KeyX' || c === 'KeyJ' || c === 'KeyK') fire();
    if (c === 'KeyM') {
      A.setMusicEnabled(!A.isMusicEnabled());
      A.setEnabled(A.isEnabled());
    }
    if (c === 'KeyP' || c === 'Escape') {
      if (state === 'playing' || state === 'paused') togglePause();
    }
    if (c === 'KeyN') A.nextTrack();
    if (c === 'KeyL' && (state === 'paused' || state === 'playing')) {
      showLegendPaused = !showLegendPaused;
    }
  }

  function onKeyUp(e) {
    const c = e.code;
    keys[c] = false;
    if ((c === 'ShiftLeft' || c === 'ShiftRight') && player && player.matrix) matrixOff();
    if ((c === 'Space' || c === 'ArrowUp' || c === 'KeyW') && player && player.vy < -260) player.vy *= 0.5;
  }

  function onBlur() {
    if (state === 'playing') togglePause();
  }

  function frame(ts) {
    let dt = last ? (ts - last) / 1000 : 0;
    last = ts;
    if (dt < 0) dt = 0;
    if (dt > 0.05) dt = 0.05;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  // The menu medallion is the illustrated launcher icon; ask for it up front so
  // it is ready before the menu is first painted.
  try { if (window.RunnerArt && window.RunnerArt.preloadIcon) window.RunnerArt.preloadIcon(); } catch (e) { /* optional */ }

  // Touch detection
  touch.enabled = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

  canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
  canvas.addEventListener('pointerup', onPointerUp, { passive: false });
  canvas.addEventListener('pointercancel', onPointerUp, { passive: false });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state === 'playing') togglePause();
    last = 0;
  });

  // QA / debug handle
  try {
    window.VRGame = {
      start: startGame,
      pause: togglePause,
      menu: goMenu,
      state: function () { return state; },
      score: function () { return score; },
      player: function () { return player; },
      level: function () { return level; },
      enemies: function () { return enemies; },
      bullets: function () { return bullets; },
      matrixOn: matrixOn,
      matrixOff: matrixOff,
      dodge: tryDodge,
      fire: fire,
      tick: function (dt) { update(typeof dt === 'number' ? dt : 1 / 60); },
      touch: function () { return touch; },
      setTime: function (v) { levelTime = v; },
      weapons: function () { return WEAPONS; },
      takeWeapon: takeWeapon,
      setAnim: function (name, t) {
        if (!player) return false;
        player.anim = String(name || 'idle');
        player.animTime = typeof t === 'number' ? t : 0;
        return true;
      },
      anim: function () { return player ? { name: player.anim, time: player.animTime } : null; },
      say: say,
      lives: function () { return echoes; },
      pickups: function () { return PICKUPS; },
      cameo: function () { return level ? level.cameo : null; },
      // Screen-space position of the runner, so capture harnesses can crop the
      // hero reliably instead of guessing from the camera.
      screenPos: function () {
        if (!player) return null;
        return { x: (player.x - camera.x) * scale, y: (player.y - camera.y) * scale, scale: scale };
      }
    };
  } catch (e) { /* ignore */ }

  try {
    if (window.RunnerArt && window.RunnerArt.build) window.RunnerArt.build();
  } catch (e) { /* direct-vector fallback remains available */ }

  resize();
  loadLevel(0xC0FFEE);
  requestAnimationFrame(frame);
})();
