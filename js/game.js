'use strict';

// VAULT RUNNER: NEON PROTOCOL
// Side-scrolling 2.5D platformer. Hero: the VAULT RUNNER racer.
(function () {
  const W = window.VRWorld;
  const A = window.VRAudio;
  const TILE = W.TILE;

  const SAVE_KEY = 'vaultRunner.protocol.best.v1';
  const VIEW_H = 540;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d', { alpha: false });

  let cw = 960;
  let ch = 540;
  let dpr = 1;
  let scale = 1;
  let viewW = 960;
  let vignetteCanvas = null;
  let vignetteKey = '';
  let driverSheet = null;
  let driverReady = false;
  let cabinCanvas = null;
  let cabinCtx = null;
  let cabinTimer = 0;
  let cabinFrame = 0;
  let cabinNextBlink = 2.4;
  let cabinBlink = 0;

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
  let deaths = 0;
  let best = 0;
  let newBest = false;
  let levelTime = 0;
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
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    canvas.style.width = cw + 'px';
    canvas.style.height = ch + 'px';
    scale = ch / VIEW_H;
    viewW = cw / scale;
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
    resetPlayer();
    camera.x = Math.max(0, player.x - viewW * 0.35);
    camera.y = 0;
  }

  function startGame() {
    A.unlock();
    A.setGameState(true);
    A.sfx('start');
    score = 0;
    coins = 0;
    gems = 0;
    deaths = 0;
    newBest = false;
    levelTime = 0;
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
    A.hurt();
    camera.shake = 14;
    camera.flash = 0.7;
    burst(player.x, player.y, '#ff4d5a', 20, 260);
    if (player.hp <= 0) {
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
    const tx0 = Math.floor((body.x - body.w / 2) / TILE);
    const tx1 = Math.floor((body.x + body.w / 2) / TILE);
    const top = Math.floor((body.y - height / 2) / TILE);
    const bottom = Math.floor((body.y + height / 2 - 1) / TILE);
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
    A.dash();
    for (let i = 0; i < 4; i++) {
      afterimages.push({
        x: player.x - player.dir * i * 10,
        y: player.y,
        dir: player.dir,
        ducking: player.ducking,
        life: 0.35 + i * 0.06,
        max: 0.6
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

  function fire() {
    if (state !== 'playing' || player.fireCooldown > 0) return;
    player.fireCooldown = 0.22;
    const bx = player.x + player.dir * 24;
    const by = player.y - 8;
    bullets.push({
      x: bx, y: by,
      vx: player.dir * 760,
      vy: 0,
      r: 4,
      friendly: true,
      life: 1.1,
      color: '#39ff88'
    });
    A.shoot();
    burst(bx, by, '#9ce6b8', 3, 70);
  }

  // --- update --------------------------------------------------------------
  function update(dt) {
    time += dt;
    if (state !== 'playing') return;
    levelTime += dt;

    const p = player;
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
      burst(p.x, p.y + p.h / 2, '#9ce6b8', 6, 80);
      camera.shake = Math.max(camera.shake, Math.min(6, fallSpeed / 180));
    }
    p.runPhase += Math.abs(p.vx) * pdt * 0.045;

    if (p.y > W.ROWS * TILE + 120) killPlayer('fall');
    if (hazardAt(p.x, p.y, p.w * 0.7, p.h * 0.7)) killPlayer('spikes');

    // Collectibles
    const list = level.collectibles;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.taken) continue;
      if (Math.abs(c.x - p.x) < 30 && Math.abs(c.y - p.y) < 38) {
        c.taken = true;
        if (c.type === 'coin') {
          coins++;
          score += 25;
          A.coin();
          burst(c.x, c.y, '#ffb84d', 8, 110);
          addFloater('+25', c.x, c.y - 10, '#ffb84d');
        } else {
          gems++;
          score += 250;
          p.focus = Math.min(p.maxFocus, p.focus + 25);
          A.gem();
          burst(c.x, c.y, '#38e8ff', 16, 160);
          addFloater('ФОКУС +25', c.x, c.y - 10, '#38e8ff');
        }
      }
    }

    // Checkpoints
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
          score += e.type === 'drone' ? 200 : 150;
          A.stomp();
          burst(e.x, e.y, '#39ff88', 18, 220);
          addFloater('+' + (e.type === 'drone' ? 200 : 150), e.x, e.y - 20, '#39ff88');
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
          if (Math.abs(b.x - e.x) < e.w / 2 + 6 && Math.abs(b.y - e.y) < e.h / 2 + 6) {
            e.alive = false;
            b.life = 0;
            score += e.type === 'drone' ? 200 : 150;
            A.stomp();
            burst(e.x, e.y, '#39ff88', 18, 220);
            addFloater('+' + (e.type === 'drone' ? 200 : 150), e.x, e.y - 20, '#39ff88');
            break;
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
      g.y += g.speed * dt * (focusActive ? 0.45 : 1);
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
    const g = ctx.createLinearGradient(0, 0, 0, ch);
    g.addColorStop(0, '#020604');
    g.addColorStop(0.55, '#06110a');
    g.addColorStop(1, '#0a160d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);

    // stars / data dust
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < 46; i++) {
      const sx = ((i * 197.3) % cw);
      const sy = ((i * 83.7) % (ch * 0.5));
      const tw = 0.4 + 0.6 * Math.sin(time * 1.7 + i);
      ctx.fillStyle = 'rgba(156,230,184,' + (0.25 * tw + 0.15) + ')';
      ctx.fillRect(sx, sy, 1.5, 1.5);
    }
    ctx.globalAlpha = 1;

    // distant moon / reactor
    const mx = cw * 0.8;
    const my = ch * 0.15;
    const mr = Math.min(cw, ch) * 0.055;
    const mg = ctx.createRadialGradient(mx, my, mr * 0.2, mx, my, mr * 3.4);
    mg.addColorStop(0, 'rgba(57,255,136,0.24)');
    mg.addColorStop(1, 'rgba(57,255,136,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(mx - mr * 3.4, my - mr * 3.4, mr * 6.8, mr * 6.8);
    ctx.fillStyle = '#0d1f14';
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(57,255,136,0.4)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    drawSkyline(0.18, 0.34, '#07110a', 0.7);
    drawSkyline(0.4, 0.55, '#050c07', 1.15);
  }

  function drawSkyline(alpha, heightMul, color, par) {
    const baseY = (W.GROUND_ROW * TILE - camera.y) * scale;
    const offset = (camera.x * par * scale) % 420;
    ctx.globalAlpha = alpha;
    for (let i = -1; i < Math.ceil(cw / 160) + 3; i++) {
      const bx = i * 160 - offset + 420;
      const bw = 60 + ((i * 53 + 420) % 80 + 80) % 80;
      const bh = (80 + ((i * 97 + 420) % 150 + 150) % 150) * heightMul;
      ctx.fillStyle = color;
      ctx.fillRect(bx, baseY - bh, bw, bh);
      ctx.fillStyle = 'rgba(57,255,136,0.25)';
      const rows = Math.max(1, Math.floor(bh / 22));
      for (let r = 0; r < rows; r++) {
        if ((r + i) % 3 === 0) {
          ctx.fillRect(bx + 8, baseY - bh + 10 + r * 22, 3, 4);
          if (bw > 90) ctx.fillRect(bx + bw - 14, baseY - bh + 10 + r * 22, 3, 4);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawTiles() {
    const startX = Math.max(0, Math.floor(camera.x / TILE) - 1);
    const endX = Math.min(level.width - 1, Math.ceil((camera.x + viewW) / TILE) + 1);
    for (let ty = 0; ty < level.rows; ty++) {
      for (let tx = startX; tx <= endX; tx++) {
        const t = tileAt(tx, ty);
        if (!t) continue;
        const p = worldToScreen(tx * TILE, ty * TILE);
        const s = TILE * scale;
        if (t === 1) {
          rect(p.x, p.y, s + 0.5, s + 0.5, '#0b160f');
          rect(p.x, p.y, s + 0.5, 5 * scale, '#1e3d28');
          ctx.fillStyle = 'rgba(57,255,136,0.16)';
          ctx.fillRect(p.x, p.y, s + 0.5, 1.5 * scale);
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(p.x + s * 0.72, p.y, s * 0.28, s);
          ctx.fillStyle = 'rgba(255,184,77,0.08)';
          ctx.fillRect(p.x + 4 * scale, p.y + 12 * scale, 2 * scale, 2 * scale);
        } else if (t === 2) {
          rect(p.x, p.y, s + 0.5, s + 0.5, '#14251a');
          ctx.strokeStyle = '#264833';
          ctx.lineWidth = Math.max(1, scale);
          ctx.strokeRect(p.x + 0.5, p.y + 0.5, s - 1, s - 1);
          ctx.fillStyle = 'rgba(57,255,136,0.2)';
          ctx.fillRect(p.x, p.y, s, 3 * scale);
          ctx.fillStyle = 'rgba(0,0,0,0.35)';
          ctx.fillRect(p.x + s * 0.7, p.y, s * 0.3, s);
          ctx.fillStyle = '#ffb84d';
          ctx.globalAlpha = 0.5;
          ctx.fillRect(p.x + s * 0.46, p.y + s * 0.46, 3 * scale, 3 * scale);
          ctx.globalAlpha = 1;
        } else if (t === 3) {
          const baseY = p.y + s;
          ctx.fillStyle = '#ff4d5a';
          for (let k = 0; k < 4; k++) {
            const sx = p.x + (k / 4) * s;
            ctx.beginPath();
            ctx.moveTo(sx, baseY);
            ctx.lineTo(sx + s / 8, p.y + s * 0.25);
            ctx.lineTo(sx + s / 4, baseY);
            ctx.closePath();
            ctx.fill();
          }
        } else if (t === 4) {
          rect(p.x, p.y, s + 0.5, s + 0.5, '#1a2c1f');
          ctx.strokeStyle = '#ffb84d';
          ctx.lineWidth = Math.max(1, 1.6 * scale);
          ctx.strokeRect(p.x + 2 * scale, p.y + 2 * scale, s - 4 * scale, s - 4 * scale);
          ctx.fillStyle = '#ffb84d';
          ctx.globalAlpha = 0.75;
          ctx.fillRect(p.x + s * 0.42, p.y + s * 0.3, s * 0.16, s * 0.4);
          ctx.globalAlpha = 1;
        } else if (t === 5) {
          rect(p.x, p.y, s + 0.5, s + 0.5, '#101d15');
          ctx.fillStyle = '#ff4d5a';
          ctx.globalAlpha = 0.8;
          ctx.fillRect(p.x, p.y + s * 0.36, s, 3 * scale);
          ctx.globalAlpha = 1;
          ctx.fillStyle = 'rgba(0,0,0,0.4)';
          ctx.fillRect(p.x, p.y + s * 0.7, s, s * 0.3);
        } else if (t === 6) {
          rect(p.x, p.y, s + 0.5, s + 0.5, '#1b2c21');
          ctx.fillStyle = '#39ff88';
          ctx.globalAlpha = 0.5 + Math.sin(time * 4) * 0.2;
          ctx.fillRect(p.x + s * 0.44, p.y, s * 0.12, s);
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  function drawCollectibles() {
    const list = level.collectibles;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.taken) continue;
      if (c.x < camera.x - 80 || c.x > camera.x + viewW + 80) continue;
      const p = worldToScreen(c.x, c.y + Math.sin(time * 3 + i) * 4);
      const r = (c.type === 'gem' ? 11 : 9) * scale;
      ctx.save();
      ctx.shadowColor = c.type === 'gem' ? '#38e8ff' : '#ffb84d';
      ctx.shadowBlur = 14 * scale;
      if (c.type === 'gem') {
        ctx.fillStyle = '#38e8ff';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - r);
        ctx.lineTo(p.x + r * 0.8, p.y);
        ctx.lineTo(p.x, p.y + r);
        ctx.lineTo(p.x - r * 0.8, p.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - r * 0.6);
        ctx.lineTo(p.x + r * 0.3, p.y);
        ctx.lineTo(p.x, p.y + r * 0.25);
        ctx.lineTo(p.x - r * 0.3, p.y);
        ctx.closePath();
        ctx.fill();
      } else {
        const spin = 0.3 + 0.7 * Math.abs(Math.cos(time * 5 + i));
        ctx.fillStyle = '#ffb84d';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, r * spin, r, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe3b0';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, r * 0.45 * spin, r * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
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

  function drawFinish() {
    const p = worldToScreen(level.finishX, (W.GROUND_ROW - 5) * TILE);
    const h = 5 * TILE * scale;
    ctx.save();
    ctx.shadowColor = '#39ff88';
    ctx.shadowBlur = 24 * scale;
    ctx.fillStyle = 'rgba(57,255,136,0.2)';
    ctx.fillRect(p.x - 6 * scale, p.y, 12 * scale, h);
    ctx.fillStyle = '#39ff88';
    for (let y = 0; y < h; y += 14 * scale) {
      ctx.fillRect(p.x - 12 * scale, p.y + y, 24 * scale, 5 * scale);
    }
    ctx.restore();
    text('ВЫХОД', p.x, p.y - 18 * scale, 12 * scale, '#39ff88', 'center', 800);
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
      ctx.restore();
    }
  }

  function drawRunner(x, y, dir, ducking, alpha, ghost, lean) {
    const s = scale;
    const p = worldToScreen(x, y);
    const w = (ducking ? 36 : 30) * s;
    const h = (ducking ? 30 : 48) * s;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    ctx.scale(dir, 1);
    if (lean) ctx.transform(1, 0, lean, 1, 0, 0);

    // shadow
    ctx.globalAlpha = alpha * 0.35;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(0, h / 2 + 3 * s, w * 0.6, 5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = alpha;

    if (ghost) {
      ctx.strokeStyle = '#39ff88';
      ctx.lineWidth = 2 * s;
      ctx.globalAlpha = alpha * 0.6;
      roundRect(-w / 2, -h / 2, w, h, 7 * s);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const leg = Math.sin(player.runPhase) * (player.onGround ? 0.8 : 0.25);
    // legs
    ctx.strokeStyle = '#1b2c21';
    ctx.lineWidth = 6 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4 * s, h * 0.18);
    ctx.lineTo((-6 - leg * 5) * s, h * 0.42);
    ctx.lineTo((-8 - leg * 7) * s, h * 0.5);
    ctx.moveTo(4 * s, h * 0.18);
    ctx.lineTo((6 + leg * 5) * s, h * 0.42);
    ctx.lineTo((8 + leg * 7) * s, h * 0.5);
    ctx.stroke();
    ctx.strokeStyle = '#39ff88';
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo((-8 - leg * 7) * s, h * 0.5);
    ctx.lineTo((-3 - leg * 7) * s, h * 0.5);
    ctx.moveTo((8 + leg * 7) * s, h * 0.5);
    ctx.lineTo((13 + leg * 7) * s, h * 0.5);
    ctx.stroke();

    // torso / jacket
    const bodyGrad = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    bodyGrad.addColorStop(0, '#14251a');
    bodyGrad.addColorStop(0.5, '#264833');
    bodyGrad.addColorStop(1, '#0e1a13');
    ctx.fillStyle = bodyGrad;
    roundRect(-w * 0.46, -h * 0.3, w * 0.92, h * 0.52, 5 * s);
    ctx.fill();
    ctx.strokeStyle = '#39ff88';
    ctx.lineWidth = 1.2 * s;
    ctx.stroke();
    // amber stripe
    ctx.fillStyle = '#ffb84d';
    ctx.fillRect(-w * 0.46, -h * 0.05, w * 0.92, 3 * s);

    // arm + blaster
    ctx.strokeStyle = '#264833';
    ctx.lineWidth = 5 * s;
    ctx.beginPath();
    ctx.moveTo(w * 0.35, -h * 0.2);
    ctx.lineTo(w * 0.6, -h * 0.05);
    ctx.stroke();
    ctx.fillStyle = '#ffb84d';
    ctx.fillRect(w * 0.5, -h * 0.12, 12 * s, 5 * s);
    ctx.fillStyle = '#39ff88';
    ctx.fillRect(w * 0.5 + 10 * s, -h * 0.12 + s, 4 * s, 3 * s);

    // head + visor
    ctx.fillStyle = '#0a120d';
    ctx.beginPath();
    ctx.arc(0, -h * 0.38, 8.5 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#39ff88';
    ctx.shadowColor = '#39ff88';
    ctx.shadowBlur = 9 * s;
    roundRect(-6 * s, -h * 0.42, 13 * s, 5 * s, 2 * s);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(-4 * s, -h * 0.42, 6 * s, 1.5 * s);
    ctx.restore();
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
    const intensity = player.matrix ? 0.8 : 0.12;
    ctx.save();
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i];
      const x = g.x * cw;
      const y = g.y * ch;
      ctx.globalAlpha = intensity * (0.25 + g.speed);
      ctx.fillStyle = '#39ff88';
      ctx.font = Math.round(g.size * scale) + 'px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(g.char, x, y);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawVignette() {
    const key = Math.round(cw) + 'x' + Math.round(ch);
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
      g.addColorStop(1, 'rgba(0,5,2,0.68)');
      vctx.fillStyle = g;
      vctx.fillRect(0, 0, vignetteCanvas.width, vignetteCanvas.height);
    }
    ctx.drawImage(vignetteCanvas, 0, 0, cw, ch);
    if (player.matrix) {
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

  function drawCabin(dt) {
    if (!cabinCtx || !driverReady) return;
    cabinTimer -= dt;
    if (cabinTimer <= 0) {
      cabinTimer = 0.14;
      const moving = Math.min(1, Math.abs(player.vx) / 260);
      cabinNextBlink -= 0.14;
      if (cabinNextBlink <= 0) {
        cabinBlink = 0.18;
        cabinNextBlink = 2 + Math.random() * 3.5;
      }
      cabinBlink = Math.max(0, cabinBlink - 0.14);
      let frame = 0;
      if (cabinBlink > 0) frame = 4;
      else if (player.hp <= 1) frame = 8;
      else if (moving > 0.2) frame = 1 + ((Math.floor(time * 7) + Math.floor(moving * 2)) % 3);
      if (player.dodge > 0) frame = 2;
      cabinFrame = frame % 13;
    }
    const c = cabinCtx;
    const size = cabinCanvas.width;
    c.clearRect(0, 0, size, size);
    c.fillStyle = '#050a06';
    c.fillRect(0, 0, size, size);
    c.drawImage(driverSheet, cabinFrame * 256, 0, 256, 256, 0, 0, size, size);
    c.fillStyle = 'rgba(57,255,136,0.10)';
    for (let y = 0; y < size; y += 3) c.fillRect(0, y, size, 1);
    const tag = document.getElementById('cabin-tag');
    if (tag) {
      const track = A.getTrackInfo();
      tag.textContent = track.code + ' · ' + (player.matrix ? 'MATRIX' : 'REC');
    }
  }

  function drawHUD() {
    const pad = Math.max(14, cw * 0.025);
    const top = pad;
    const track = A.getTrackInfo();

    bar(pad, top + 16, 150, 13, player.hp / player.maxHp, '#ff4d5a', 'HP');
    bar(pad, top + 48, 150, 10, player.focus / player.maxFocus, '#38e8ff', 'ФОКУС');
    text('СЧЁТ ' + score, pad, top + 80, 13, '#d7f5e1', 'left', 800);
    text('₵ ' + coins + '  ◆ ' + gems, pad, top + 100, 12, '#ffb84d', 'left', 700);
    text('РЕКОРД ' + Math.max(best, score), pad, top + 119, 10, '#76a686', 'left', 700);

    text(track.code + ' · ' + track.name, cw - pad, top + 10, 11, '#9ce6b8', 'right', 700);
    text('СЕКТОР 01 · ' + (player.checkpoint + 1) + '/' + (level.checkpoints.length + 1), cw - pad, top + 28, 10, '#76a686', 'right', 700);

    // music next button
    buttons.push({ id: 'track', x: cw - pad - 110, y: top + 38, w: 110, h: 26 });
    ctx.fillStyle = 'rgba(5,12,8,0.75)';
    ctx.strokeStyle = '#1e3d28';
    ctx.lineWidth = 1;
    roundRect(cw - pad - 110, top + 38, 110, 26, 4);
    ctx.fill(); ctx.stroke();
    text('♪ СЛЕДУЮЩИЙ ТРЕК', cw - pad - 55, top + 51, 9, '#9ce6b8', 'center', 700);

    if (player.matrix) {
      text('◉ MATRIX DODGE', cw / 2, top + 20, 14, '#39ff88', 'center', 900);
    } else if (player.dodgeCooldown > 0) {
      text('УКЛОНЕНИЕ ' + player.dodgeCooldown.toFixed(1), cw / 2, top + 20, 11, '#76a686', 'center', 700);
    } else if (player.focus >= 22) {
      text('SHIFT+↓ / СВАЙП — УКЛОНЕНИЕ', cw / 2, top + 20, 10, 'rgba(156,230,184,0.65)', 'center', 700);
    }

    if (touch.enabled) drawTouchControls();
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
    text('VAULT RUNNER', cx, y + h * 0.13, Math.min(42, w * 0.09), '#39ff88', 'center', 900);
    text('NEON PROTOCOL', cx, y + h * 0.13 + Math.min(34, w * 0.075), Math.min(20, w * 0.046), '#ffb84d', 'center', 800);
    text('2.5D ПЛАТФОРМЕР · ЦИФРОВОЙ ФОКУС', cx, y + h * 0.29, Math.min(11, w * 0.027), '#76a686', 'center', 700);

    const lines = [
      ['← → / A D', 'БЕГ'],
      ['SPACE / ↑', 'ДВОЙНОЙ ПРЫЖОК'],
      ['SHIFT', 'ЗАМЕДЛЕНИЕ ВРЕМЕНИ'],
      ['SHIFT + ↓', 'MATRIX-УКЛОНЕНИЕ'],
      ['ЛКМ / X', 'ИМПУЛЬСНЫЙ БЛАСТЕР']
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
    text('МОНЕТЫ ' + coins + '   КРИСТАЛЛЫ ' + gems, cx, y + h * 0.52, 12, '#9ce6b8', 'center', 700);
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
    drawTiles();
    drawCheckpoints();
    drawFinish();
    drawCollectibles();
    drawEnemies();
    for (let i = 0; i < afterimages.length; i++) {
      const a = afterimages[i];
      ctx.save();
      ctx.globalAlpha = Math.max(0, a.life / a.max) * 0.5;
      drawRunner(a.x, a.y, a.dir, a.ducking, 0.55, true, 0);
      ctx.restore();
    }
    if (state !== 'menu' && player) {
      const blink = player.invuln > 0 && Math.floor(player.invuln * 14) % 2 === 0;
      const lean = player.dodge > 0 ? -0.42 * Math.sin((0.34 - player.dodge) / 0.34 * Math.PI) : 0;
      drawRunner(player.x, player.y, player.dir, player.ducking, blink ? 0.35 : 1, false, lean);
    }
    drawBullets();
    drawParticles();

    drawMatrixRain();
    drawVignette();
    ctx.restore();

    if (state !== 'menu') drawHUD();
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
    if (state === 'playing') drawCabin(dt);
    requestAnimationFrame(frame);
  }

  // Touch detection
  touch.enabled = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

  try {
    cabinCanvas = document.getElementById('cabin-canvas');
    cabinCtx = cabinCanvas ? cabinCanvas.getContext('2d') : null;
    driverSheet = new Image();
    driverSheet.onload = function () { driverReady = true; };
    driverSheet.src = 'assets/driver-sheet.jpg';
  } catch (e) { /* portrait is decorative */ }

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
      setTime: function (v) { levelTime = v; }
    };
  } catch (e) { /* ignore */ }

  resize();
  loadLevel(0xC0FFEE);
  requestAnimationFrame(frame);
})();
