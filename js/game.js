(function () {
  'use strict';

  var World = window.VRWorld;
  var Audio = window.VRAudio;

  var BEST_KEY = 'vaultRunner.best.v1';

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d', { alpha: false });

  var W = 0;
  var H = 0;
  var DPR = 1;
  var horizon = 0;
  var focal = 0;
  var camH = 2.4;

  var state = 'menu';
  var lastTime = 0;
  var time = 0;
  var shake = 0;
  var flash = 0;
  var buttons = [];
  var pointer = null;

  var world = new World();
  var player = {};
  var run = {};
  var particles = [];
  var floaters = [];
  var skyline = [];

  var STARS = [];
  for (var si = 0; si < 70; si++) {
    STARS.push({
      x: Math.random(),
      y: Math.random() * 0.28,
      r: 0.4 + Math.random() * 1.4,
      tw: Math.random() * 6.28
    });
  }

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, String(value)); } catch (e) { /* ignore */ }
  }

  function bestScore() {
    var n = parseInt(storageGet(BEST_KEY), 10);
    return isNaN(n) ? 0 : n;
  }

  function buildSkyline() {
    skyline = [];
    var seed = 1337;
    function rnd() {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    }
    var x = -60;
    while (x < W + 120) {
      var w = 22 + rnd() * 46;
      skyline.push({
        x: x,
        w: w,
        h: 0.04 + rnd() * 0.15,
        antenna: rnd() > 0.7,
        lights: rnd() > 0.35
      });
      x += w + 4 + rnd() * 10;
    }
  }

  function resize() {
    W = Math.max(320, window.innerWidth || document.documentElement.clientWidth || 360);
    H = Math.max(420, window.innerHeight || document.documentElement.clientHeight || 640);
    DPR = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    horizon = H * 0.3;
    focal = H * 1.02;
    buildSkyline();
  }

  function resetPlayer() {
    player = {
      lane: 1,
      x: 0,
      y: 0,
      vy: 0,
      slide: 0,
      invuln: 0,
      runPhase: 0
    };
  }

  function resetRun() {
    world.reset();
    world.spawnRow();
    world.spawnRow();
    world.spawnRow();
    run = {
      speed: 17.5,
      distance: 0,
      coins: 0,
      gems: 0,
      bonus: 0,
      shield: false,
      magnet: 0,
      newBest: false
    };
    particles = [];
    floaters = [];
    shake = 0;
    flash = 0;
  }

  function startGame() {
    Audio.ensure();
    Audio.sfx('start');
    resetPlayer();
    resetRun();
    state = 'playing';
    Audio.startMusic();
  }

  function goMenu() {
    state = 'menu';
    Audio.stopMusic();
    resetPlayer();
    resetRun();
  }

  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      Audio.stopMusic();
    } else if (state === 'paused') {
      state = 'playing';
      Audio.ensure();
      Audio.startMusic();
    }
  }

  function gameOver() {
    state = 'gameover';
    Audio.stopMusic();
    Audio.sfx('crash');
    shake = 18;
    flash = 0.65;
    var score = currentScore();
    if (score > bestScore()) {
      storageSet(BEST_KEY, score);
      run.newBest = true;
    }
  }

  function currentScore() {
    return Math.max(0, Math.floor(run.distance) * 2 + run.bonus);
  }

  function addFloater(text, color) {
    floaters.push({
      text: text,
      color: color,
      x: player.x,
      y: player.y + 1.8,
      z: 5.5,
      life: 1,
      max: 1
    });
  }

  function burst(x, y, z, color, count, power) {
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = (0.3 + Math.random() * 0.7) * (power || 1);
      particles.push({
        x: x,
        y: y,
        z: z,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp * 0.8 + 0.25,
        vz: (Math.random() - 0.5) * sp,
        life: 0.45 + Math.random() * 0.45,
        max: 0.9,
        color: color,
        size: 0.05 + Math.random() * 0.09
      });
    }
  }

  function moveLane(dir) {
    if (state !== 'playing') return;
    var next = Math.max(0, Math.min(2, player.lane + dir));
    if (next !== player.lane) {
      player.lane = next;
      Audio.sfx('click');
    }
  }

  function jump() {
    if (state !== 'playing') return;
    if (player.y <= 0.02 && player.slide <= 0.08) {
      player.vy = 7.6;
      player.slide = 0;
      Audio.sfx('jump');
    }
  }

  function slide() {
    if (state !== 'playing') return;
    if (player.y > 0.15) {
      player.vy = Math.min(player.vy, -4.5); // fast drop into a slide
      player.slide = Math.max(player.slide, 0.62);
      Audio.sfx('slide');
    } else if (player.slide <= 0.05) {
      player.slide = 0.68;
      Audio.sfx('slide');
    }
  }

  function collect(o) {
    o.dead = true;
    if (o.type === 'coin') {
      run.coins++;
      run.bonus += 25;
      Audio.sfx('coin');
      burst(o.x, o.y, o.z, '#ffd75a', 7, 0.9);
      addFloater('+25', '#ffd75a');
    } else if (o.type === 'gem') {
      run.gems++;
      run.bonus += 150;
      Audio.sfx('gem');
      burst(o.x, o.y, o.z, '#7df9ff', 14, 1.2);
      addFloater('+150', '#7df9ff');
    } else if (o.type === 'shield') {
      run.shield = true;
      Audio.sfx('power');
      burst(o.x, o.y, o.z, '#57e6ff', 16, 1.2);
      addFloater('ЩИТ', '#57e6ff');
    } else if (o.type === 'magnet') {
      run.magnet = Math.min(12, run.magnet + 8);
      Audio.sfx('power');
      burst(o.x, o.y, o.z, '#ff66d9', 16, 1.2);
      addFloater('МАГНИТ', '#ff66d9');
    }
  }

  function update(dt) {
    time += dt;
    if (state !== 'playing') return;

    run.distance = world.distance;
    var targetSpeed = 17.5 + Math.min(21, world.distance * 0.0075);
    run.speed += (targetSpeed - run.speed) * Math.min(1, dt * 1.5);
    world.update(dt, run.speed);
    run.distance = world.distance;

    Audio.setIntensity(Math.min(1, world.distance / 1800));

    var targetX = World.laneX(player.lane);
    player.x += (targetX - player.x) * Math.min(1, dt * 12);

    if (player.y > 0 || player.vy > 0) {
      player.vy -= 22 * dt;
      player.y += player.vy * dt;
      if (player.y <= 0) {
        player.y = 0;
        player.vy = 0;
      }
    }
    if (player.slide > 0) player.slide = Math.max(0, player.slide - dt);
    if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);
    if (run.magnet > 0) run.magnet = Math.max(0, run.magnet - dt);
    player.runPhase += dt * run.speed * 0.78;

    var objs = world.objects;
    var i;
    var o;
    var dx;
    var centerY = player.y + (player.slide > 0 && player.y < 0.2 ? 0.28 : 0.82);

    for (i = 0; i < objs.length; i++) {
      o = objs[i];
      if (o.dead) continue;

      if (o.type === 'coin' || o.type === 'gem' || o.type === 'shield' || o.type === 'magnet') {
        if (run.magnet > 0 && (o.type === 'coin' || o.type === 'gem') && o.z < 15 && o.z > 0) {
          var pull = Math.min(1, dt * 7);
          o.x += (player.x - o.x) * pull;
          o.y += (player.y + 0.9 - o.y) * pull;
        }
        dx = Math.abs(o.x - player.x);
        var collectZ = run.magnet > 0 && (o.type === 'coin' || o.type === 'gem') ? 1.8 : 1.05;
        if (o.z < collectZ && o.z > -collectZ && dx < 0.78 &&
            Math.abs(o.y - centerY) < (o.type === 'coin' || o.type === 'gem' ? 0.82 : 1.0)) {
          collect(o);
        }
        continue;
      }

      // Obstacles: evaluate once as they reach the player plane.
      var halfD = o.type === 'laser' ? 0.35 : 0.62;
      if (!o.checked && o.z <= halfD) {
        var hit = false;
        if (o.type === 'barrier') {
          hit = player.y < 0.72;
        } else if (o.type === 'laser') {
          var sliding = player.slide > 0.05 && player.y < 0.2;
          hit = !sliding;
        } else if (o.type === 'block') {
          hit = Math.abs(o.x - player.x) < 0.86;
        }
        if (hit && player.invuln <= 0) {
          if (run.shield) {
            run.shield = false;
            o.dead = true;
            player.invuln = 1.3;
            Audio.sfx('shield');
            shake = 10;
            burst(player.x, player.y + 0.8, 1.2, '#57e6ff', 22, 1.6);
            addFloater('ЩИТ СПАС', '#57e6ff');
          } else {
            o.checked = true;
            gameOver();
            return;
          }
        }
        if (o.z < -halfD) o.checked = true;
      }
    }

    for (i = 0; i < particles.length; i++) {
      var p = particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 1.8 * dt;
    }
    particles = particles.filter(function (p) { return p.life > 0; });

    for (i = 0; i < floaters.length; i++) {
      var f = floaters[i];
      f.life -= dt;
      f.y += dt * 0.8;
    }
    floaters = floaters.filter(function (f) { return f.life > 0; });
  }

  // --- Projection -----------------------------------------------------------

  function project(x, y, z) {
    var zz = Math.max(0.35, z);
    var scale = focal / zz;
    return {
      x: W * 0.5 + x * scale,
      y: horizon + (camH - y) * scale,
      s: scale
    };
  }

  function path(points) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (var i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
  }

  function quad(a, b, c, d, color) {
    path([a, b, c, d]);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function roundRectPath(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function font(weight, size) {
    return weight + ' ' + Math.round(size) + 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  }

  function text(str, x, y, size, color, align, weight) {
    ctx.font = font(weight || 700, size);
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  // --- Background & road ----------------------------------------------------

  function drawBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, horizon + H * 0.15);
    g.addColorStop(0, '#050716');
    g.addColorStop(0.55, '#101130');
    g.addColorStop(1, '#251544');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    for (var i = 0; i < STARS.length; i++) {
      var s = STARS[i];
      var alpha = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(time * 1.8 + s.tw));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#cfe6ff';
      ctx.beginPath();
      ctx.arc(s.x * W, s.y * H, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Moon with glow.
    var mx = W * 0.79;
    var my = H * 0.105;
    var mr = Math.min(W, H) * 0.045;
    var mg = ctx.createRadialGradient(mx, my, mr * 0.2, mx, my, mr * 3.2);
    mg.addColorStop(0, 'rgba(160,220,255,0.5)');
    mg.addColorStop(1, 'rgba(120,180,255,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(mx - mr * 3.2, my - mr * 3.2, mr * 6.4, mr * 6.4);
    ctx.fillStyle = '#dff3ff';
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b8d8ef';
    ctx.beginPath();
    ctx.arc(mx - mr * 0.3, my + mr * 0.15, mr * 0.18, 0, Math.PI * 2);
    ctx.fill();

    drawSkylineLayer(0.35, 0.72, '#0b0d20', 1);
    drawSkylineLayer(0.7, 0.9, '#080a17', 1.6);

    var gg = ctx.createLinearGradient(0, horizon, 0, H);
    gg.addColorStop(0, '#0a0b18');
    gg.addColorStop(1, '#03040a');
    ctx.fillStyle = gg;
    ctx.fillRect(0, horizon, W, H - horizon);
  }

  function drawSkylineLayer(alpha, heightMul, color, speedMul) {
    var base = horizon + 2;
    var shift = (world.distance * speedMul * 1.5) % (W + 240);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    for (var i = 0; i < skyline.length; i++) {
      var b = skyline[i];
      var x = b.x - shift;
      if (x + b.w < 0) x += W + 240;
      if (x > W + 60) continue;
      var bh = b.h * H * heightMul;
      ctx.fillRect(x, base - bh, b.w, bh);
      if (b.antenna) ctx.fillRect(x + b.w * 0.6, base - bh - H * 0.035, 2, H * 0.035);
      if (b.lights) {
        ctx.fillStyle = 'rgba(255,210,120,0.5)';
        var rows = Math.max(1, Math.floor(bh / 16));
        for (var r = 0; r < rows; r++) {
          if ((r + i) % 3 === 0) {
            ctx.fillRect(x + 5, base - bh + 7 + r * 16, 2.4, 3.4);
            if (b.w > 36) ctx.fillRect(x + b.w - 9, base - bh + 7 + r * 16, 2.4, 3.4);
          }
        }
        ctx.fillStyle = color;
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawRoad() {
    var step = 3;
    var offset = world.distance % (step * 2);
    for (var z = 124; z > 2.5; z -= step) {
      var z1 = z;
      var z2 = Math.max(2.4, z - step);
      var worldZ = z1 + world.distance - offset;
      var alt = Math.floor(worldZ / (step * 2)) % 2 === 0;
      var leftFar = project(-2.72, 0, z1);
      var rightFar = project(2.72, 0, z1);
      var leftNear = project(-2.72, 0, z2);
      var rightNear = project(2.72, 0, z2);
      quad([leftFar, rightFar, rightNear, leftNear], alt ? '#141a2b' : '#171e32');

      // Shoulders.
      var shL1 = project(-3.05, 0, z1);
      var shL2 = project(-3.05, 0, z2);
      var shR1 = project(3.05, 0, z1);
      var shR2 = project(3.05, 0, z2);
      quad([shL1, leftFar, leftNear, shL2], alt ? '#0e1424' : '#11182a');
      quad([rightFar, shR1, shR2, rightNear], alt ? '#0e1424' : '#11182a');
    }

    // Lane dashes, anchored to the world.
    var dashStart = -(world.distance % 7);
    for (var dz = dashStart + 3; dz < 122; dz += 7) {
      var a = project(-0.8, 0.012, dz);
      var b = project(-0.8, 0.012, dz + 3.2);
      var c = project(0.8, 0.012, dz);
      var d = project(0.8, 0.012, dz + 3.2);
      ctx.strokeStyle = 'rgba(150,190,255,0.45)';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1, a.s * 0.05);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y);
      ctx.stroke();
    }

    // Neon edge rails.
    var e1 = project(-2.72, 0.03, 2.6);
    var e2 = project(-2.72, 0.03, 124);
    var e3 = project(2.72, 0.03, 2.6);
    var e4 = project(2.72, 0.03, 124);
    ctx.lineWidth = Math.max(1.5, e1.s * 0.045);
    ctx.strokeStyle = 'rgba(75,225,255,0.85)';
    ctx.shadowColor = '#36d9ff';
    ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.moveTo(e1.x, e1.y); ctx.lineTo(e2.x, e2.y); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,80,210,0.8)';
    ctx.shadowColor = '#ff4fd8';
    ctx.beginPath(); ctx.moveTo(e3.x, e3.y); ctx.lineTo(e4.x, e4.y); ctx.stroke();
    ctx.shadowBlur = 0;

    // Light pylons.
    var lampStart = -(world.distance % 14);
    for (var lz = lampStart + 6; lz < 118; lz += 14) {
      drawLamp(-3.35, lz, '#39dfff');
      drawLamp(3.35, lz, '#ff56d7');
    }
  }

  function drawLamp(x, z, color) {
    var base = project(x, 0, z);
    var top = project(x, 2.2, z);
    ctx.strokeStyle = 'rgba(130,150,190,0.55)';
    ctx.lineWidth = Math.max(1, base.s * 0.05);
    ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.16;
    ctx.beginPath(); ctx.arc(top.x, top.y, base.s * 0.24, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.95;
    ctx.beginPath(); ctx.arc(top.x, top.y, Math.max(1.2, base.s * 0.065), 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // --- Objects --------------------------------------------------------------

  function drawObjects() {
    var visible = world.objects.filter(function (o) {
      return !o.dead && o.z > 1.8 && o.z < 128;
    });
    visible.sort(function (a, b) { return b.z - a.z; });
    for (var i = 0; i < visible.length; i++) drawObject(visible[i]);
  }

  function drawObject(o) {
    var p = project(o.x, o.y, o.z);
    var s = p.s;
    if (o.type === 'coin') {
      var spin = Math.abs(Math.cos(time * 5 + o.phase));
      var r = 0.3 * s;
      ctx.save();
      ctx.shadowColor = '#ffc93c';
      ctx.shadowBlur = Math.min(24, s * 0.18);
      ctx.fillStyle = '#ffd75a';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, Math.max(1.2, r * (0.25 + 0.75 * spin)), r, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, Math.max(0.6, r * 0.45 * (0.25 + 0.75 * spin)), r * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (o.type === 'gem') {
      var gr = 0.34 * s;
      ctx.save();
      ctx.shadowColor = '#5ff6ff';
      ctx.shadowBlur = Math.min(26, s * 0.2);
      ctx.fillStyle = '#7df9ff';
      path([
        { x: p.x, y: p.y - gr },
        { x: p.x + gr * 0.8, y: p.y },
        { x: p.x, y: p.y + gr },
        { x: p.x - gr * 0.8, y: p.y }
      ]);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      path([
        { x: p.x, y: p.y - gr * 0.65 },
        { x: p.x + gr * 0.32, y: p.y },
        { x: p.x, y: p.y + gr * 0.25 },
        { x: p.x - gr * 0.32, y: p.y }
      ]);
      ctx.fill();
      ctx.restore();
    } else if (o.type === 'shield' || o.type === 'magnet') {
      var pr = 0.42 * s;
      var isShield = o.type === 'shield';
      var col = isShield ? '#57e6ff' : '#ff66d9';
      ctx.save();
      ctx.shadowColor = col;
      ctx.shadowBlur = Math.min(28, s * 0.22);
      ctx.fillStyle = 'rgba(15,25,45,0.92)';
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.5, s * 0.045);
      ctx.beginPath(); ctx.arc(p.x, p.y, pr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.shadowBlur = 0;
      if (isShield) {
        ctx.fillStyle = col;
        path([
          { x: p.x, y: p.y - pr * 0.62 },
          { x: p.x + pr * 0.5, y: p.y - pr * 0.38 },
          { x: p.x + pr * 0.4, y: p.y + pr * 0.25 },
          { x: p.x, y: p.y + pr * 0.65 },
          { x: p.x - pr * 0.4, y: p.y + pr * 0.25 },
          { x: p.x - pr * 0.5, y: p.y - pr * 0.38 }
        ]);
        ctx.fill();
      } else {
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(2, pr * 0.24);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(p.x, p.y - pr * 0.05, pr * 0.45, 0, Math.PI, false);
        ctx.lineTo(p.x - pr * 0.45, p.y + pr * 0.45);
        ctx.moveTo(p.x + pr * 0.45, p.y - pr * 0.05);
        ctx.lineTo(p.x + pr * 0.45, p.y + pr * 0.45);
        ctx.stroke();
      }
      ctx.restore();
    } else if (o.type === 'block') {
      drawBlock(o, p, s);
    } else if (o.type === 'barrier') {
      drawBarrier(p, s);
    } else if (o.type === 'laser') {
      drawLaser(p, s);
    }
  }

  function drawBlock(o, p, s) {
    var w = 1.32 * s;
    var h = 1.22 * s;
    var depth = 0.5 * s;
    var x = p.x - w / 2;
    var y = p.y - h;
    ctx.save();
    ctx.shadowColor = 'rgba(255,120,50,0.8)';
    ctx.shadowBlur = Math.min(20, s * 0.12);
    ctx.fillStyle = '#2a2333';
    ctx.fillRect(x, y, w, h);
    ctx.shadowBlur = 0;
    // Top and side faces.
    quad([
      { x: x, y: y },
      { x: x + depth * 0.45, y: y - depth * 0.32 },
      { x: x + w + depth * 0.45, y: y - depth * 0.32 },
      { x: x + w, y: y }
    ], '#3d3347');
    quad([
      { x: x + w, y: y },
      { x: x + w + depth * 0.45, y: y - depth * 0.32 },
      { x: x + w + depth * 0.45, y: y + h - depth * 0.32 },
      { x: x + w, y: y + h }
    ], '#1b1724');
    ctx.strokeStyle = '#ff8a3d';
    ctx.lineWidth = Math.max(1, s * 0.035);
    ctx.strokeRect(x, y, w, h);
    // Hazard chevrons.
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.strokeStyle = 'rgba(255,170,60,0.75)';
    ctx.lineWidth = Math.max(2, s * 0.1);
    for (var k = -2; k < 6; k++) {
      var sx = x + k * w * 0.28;
      ctx.beginPath();
      ctx.moveTo(sx, y + h);
      ctx.lineTo(sx + w * 0.35, y);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = '#ffb15c';
    ctx.globalAlpha = 0.8;
    ctx.fillRect(x + w * 0.15, y + h * 0.12, w * 0.7, Math.max(1, s * 0.04));
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawBarrier(p, s) {
    var halfW = 2.35 * s;
    var h = 0.95 * s;
    var barH = 0.34 * s;
    var y = p.y;
    ctx.save();
    ctx.fillStyle = '#28304a';
    ctx.fillRect(p.x - halfW, y - h, s * 0.12, h);
    ctx.fillRect(p.x + halfW - s * 0.12, y - h, s * 0.12, h);
    var by = y - h + s * 0.16;
    ctx.shadowColor = '#ff9f43';
    ctx.shadowBlur = Math.min(18, s * 0.12);
    ctx.fillStyle = '#ff9f43';
    ctx.fillRect(p.x - halfW, by, halfW * 2, barH);
    ctx.shadowBlur = 0;
    ctx.save();
    ctx.beginPath(); ctx.rect(p.x - halfW, by, halfW * 2, barH); ctx.clip();
    ctx.strokeStyle = '#241726';
    ctx.lineWidth = Math.max(2, s * 0.12);
    for (var k = -6; k < 10; k++) {
      var sx = p.x - halfW + k * s * 0.42;
      ctx.beginPath();
      ctx.moveTo(sx, by + barH);
      ctx.lineTo(sx + s * 0.34, by);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = '#ffe1a3';
    ctx.fillRect(p.x - halfW, by, halfW * 2, Math.max(1, s * 0.03));
    ctx.restore();
  }

  function drawLaser(p, s) {
    var halfW = 2.4 * s;
    var h = 1.65 * s;
    var y = p.y;
    ctx.save();
    ctx.fillStyle = '#26304a';
    ctx.fillRect(p.x - halfW, y - h, s * 0.13, h);
    ctx.fillRect(p.x + halfW - s * 0.13, y - h, s * 0.13, h);
    ctx.fillStyle = '#ff56d7';
    ctx.globalAlpha = 0.9;
    ctx.fillRect(p.x - halfW, y - h, s * 0.13, s * 0.1);
    ctx.fillRect(p.x + halfW - s * 0.13, y - h, s * 0.13, s * 0.1);
    ctx.globalAlpha = 1;
    var levels = [0.78, 1.1, 1.42];
    for (var i = 0; i < levels.length; i++) {
      var yy = y - levels[i] * s;
      ctx.shadowColor = '#ff3fd4';
      ctx.shadowBlur = Math.min(22, s * 0.2);
      ctx.strokeStyle = 'rgba(255,90,220,0.85)';
      ctx.lineWidth = Math.max(1.5, s * 0.05);
      ctx.beginPath(); ctx.moveTo(p.x - halfW, yy); ctx.lineTo(p.x + halfW, yy); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,220,250,0.9)';
      ctx.lineWidth = Math.max(0.6, s * 0.015);
      ctx.beginPath(); ctx.moveTo(p.x - halfW, yy); ctx.lineTo(p.x + halfW, yy); ctx.stroke();
    }
    ctx.restore();
  }

  // --- Player ---------------------------------------------------------------

  function drawPlayer() {
    if (state === 'menu') return;
    var p = project(player.x, player.y, 6);
    var s = p.s;
    var sliding = player.slide > 0 && player.y < 0.25;
    var blink = player.invuln > 0 && Math.floor(player.invuln * 12) % 2 === 0;

    ctx.save();
    if (blink) ctx.globalAlpha = 0.35;

    if (run.shield) {
      ctx.save();
      ctx.globalAlpha = 0.24 + Math.sin(time * 5) * 0.06;
      ctx.fillStyle = '#57e6ff';
      ctx.shadowColor = '#57e6ff';
      ctx.shadowBlur = 24;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - s * 0.75, s * 0.8, s * 1.05, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Shadow on the road.
    var ground = project(player.x, 0, 6);
    ctx.globalAlpha = blink ? 0.15 : 0.35;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(ground.x, ground.y, s * (sliding ? 0.75 : 0.5), s * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = blink ? 0.35 : 1;

    ctx.translate(p.x, p.y);
    if (sliding) {
      ctx.rotate(-0.18);
      ctx.scale(1.1, 0.72);
      ctx.translate(0, s * 0.18);
    }

    var bob = player.y <= 0 && !sliding ? Math.abs(Math.sin(player.runPhase)) * s * 0.05 : 0;
    ctx.translate(0, -bob);
    var leg = Math.sin(player.runPhase) * (player.y > 0 ? 0.35 : 0.8);
    var bodyH = 1.5 * s;
    var bodyW = 0.52 * s;

    // Legs.
    ctx.strokeStyle = '#18243f';
    ctx.lineWidth = s * 0.16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -bodyH * 0.36);
    ctx.lineTo(-leg * s * 0.32, -bodyH * 0.08);
    ctx.lineTo(-leg * s * 0.48, 0);
    ctx.moveTo(0, -bodyH * 0.36);
    ctx.lineTo(leg * s * 0.32, -bodyH * 0.08);
    ctx.lineTo(leg * s * 0.48, 0);
    ctx.stroke();
    ctx.strokeStyle = '#57e6ff';
    ctx.lineWidth = s * 0.07;
    ctx.beginPath();
    ctx.moveTo(-leg * s * 0.48, 0); ctx.lineTo(-leg * s * 0.58, 0);
    ctx.moveTo(leg * s * 0.48, 0); ctx.lineTo(leg * s * 0.58, 0);
    ctx.stroke();

    // Torso.
    var tg = ctx.createLinearGradient(-bodyW / 2, 0, bodyW / 2, 0);
    tg.addColorStop(0, '#162a4a');
    tg.addColorStop(0.5, '#2b6b91');
    tg.addColorStop(1, '#1a2745');
    ctx.fillStyle = tg;
    roundRectPath(-bodyW / 2, -bodyH * 0.82, bodyW, bodyH * 0.5, s * 0.13);
    ctx.fill();
    ctx.strokeStyle = 'rgba(87,230,255,0.85)';
    ctx.lineWidth = Math.max(1, s * 0.035);
    ctx.stroke();

    // Arms.
    ctx.strokeStyle = '#2b6b91';
    ctx.lineWidth = s * 0.12;
    ctx.beginPath();
    ctx.moveTo(-bodyW * 0.45, -bodyH * 0.72);
    ctx.lineTo(-bodyW * 0.8 - leg * s * 0.2, -bodyH * 0.45);
    ctx.moveTo(bodyW * 0.45, -bodyH * 0.72);
    ctx.lineTo(bodyW * 0.8 + leg * s * 0.2, -bodyH * 0.45);
    ctx.stroke();

    // Head + visor.
    ctx.fillStyle = '#101a30';
    ctx.beginPath();
    ctx.arc(0, -bodyH * 0.95, s * 0.23, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7df9ff';
    ctx.shadowColor = '#57e6ff';
    ctx.shadowBlur = 10;
    roundRectPath(-s * 0.18, -bodyH * 0.99, s * 0.36, s * 0.11, s * 0.04);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.restore();

    // Particles and floating texts in world space.
    for (var i = 0; i < particles.length; i++) {
      var pt = particles[i];
      if (pt.z <= 0.3) continue;
      var pp = project(pt.x, pt.y, pt.z);
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pp.x, pp.y, Math.max(0.8, pt.size * pp.s), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (i = 0; i < floaters.length; i++) {
      var f = floaters[i];
      var fp = project(f.x, f.y, f.z);
      ctx.globalAlpha = Math.max(0, f.life / f.max);
      text(f.text, fp.x, fp.y, Math.max(13, fp.s * 0.16), f.color, 'center', 800);
    }
    ctx.globalAlpha = 1;
  }

  // --- HUD & overlays -------------------------------------------------------

  function drawButton(id, label, x, y, w, h, primary) {
    buttons.push({ id: id, x: x, y: y, w: w, h: h });
    ctx.save();
    if (primary) {
      var g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#25d9f2');
      g.addColorStop(1, '#7c5cff');
      ctx.fillStyle = g;
      ctx.shadowColor = 'rgba(70,220,255,0.65)';
      ctx.shadowBlur = 22;
    } else {
      ctx.fillStyle = 'rgba(25,35,60,0.92)';
      ctx.strokeStyle = 'rgba(120,200,255,0.45)';
      ctx.lineWidth = 1.5;
    }
    roundRectPath(x, y, w, h, h * 0.28);
    ctx.fill();
    if (!primary) ctx.stroke();
    ctx.shadowBlur = 0;
    text(label, x + w / 2, y + h / 2 + 1, Math.min(20, h * 0.4), primary ? '#04121c' : '#dff4ff', 'center', 800);
    ctx.restore();
  }

  function drawIconButton(id, kind, cx, cy, r) {
    buttons.push({ id: id, x: cx - r, y: cy - r, w: r * 2, h: r * 2 });
    ctx.save();
    ctx.fillStyle = 'rgba(10,16,32,0.68)';
    ctx.strokeStyle = 'rgba(140,210,255,0.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#dff4ff';
    if (kind === 'sound') {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.42, cy - r * 0.15);
      ctx.lineTo(cx - r * 0.15, cy - r * 0.15);
      ctx.lineTo(cx + r * 0.12, cy - r * 0.42);
      ctx.lineTo(cx + r * 0.12, cy + r * 0.42);
      ctx.lineTo(cx - r * 0.15, cy + r * 0.15);
      ctx.lineTo(cx - r * 0.42, cy + r * 0.15);
      ctx.closePath(); ctx.fill();
      if (Audio.muted) {
        ctx.strokeStyle = '#ff6b8a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx + r * 0.24, cy - r * 0.28);
        ctx.lineTo(cx + r * 0.62, cy + r * 0.28);
        ctx.moveTo(cx + r * 0.62, cy - r * 0.28);
        ctx.lineTo(cx + r * 0.24, cy + r * 0.28);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#7df9ff';
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(cx + r * 0.12, cy, r * 0.42, -0.8, 0.8); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx + r * 0.12, cy, r * 0.68, -0.8, 0.8); ctx.stroke();
      }
    } else if (kind === 'pause') {
      ctx.fillRect(cx - r * 0.3, cy - r * 0.4, r * 0.2, r * 0.8);
      ctx.fillRect(cx + r * 0.1, cy - r * 0.4, r * 0.2, r * 0.8);
    }
    ctx.restore();
  }

  function drawHUD() {
    var pad = Math.max(14, W * 0.045);
    var top = pad + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat')) || 0);
    var right = W - pad;
    var iconR = Math.max(18, Math.min(24, W * 0.055));

    drawIconButton('sound', 'sound', right - iconR, top + iconR, iconR);
    if (state === 'playing' || state === 'paused') {
      drawIconButton('pause', 'pause', right - iconR * 3.3, top + iconR, iconR);
    }

    if (state === 'playing' || state === 'paused') {
      ctx.textAlign = 'left';
      text('СЧЁТ', pad, top + 8, 11, 'rgba(190,220,255,0.7)', 'left', 700);
      text(String(currentScore()), pad, top + 30, Math.min(30, W * 0.072), '#f2f8ff', 'left', 800);
      text('РЕКОРД ' + Math.max(bestScore(), currentScore()), pad, top + 54, 11, 'rgba(190,220,255,0.65)', 'left', 700);

      var statsY = top + iconR * 2 + 16;
      ctx.fillStyle = '#ffd75a';
      ctx.beginPath(); ctx.arc(pad + 7, statsY, 6, 0, Math.PI * 2); ctx.fill();
      text('× ' + run.coins, pad + 19, statsY, 14, '#ffe9a8', 'left', 800);
      ctx.fillStyle = '#7df9ff';
      path([
        { x: pad + 7, y: statsY + 20 },
        { x: pad + 13, y: statsY + 27 },
        { x: pad + 7, y: statsY + 34 },
        { x: pad + 1, y: statsY + 27 }
      ]);
      ctx.fill();
      text('× ' + run.gems, pad + 19, statsY + 27, 14, '#bffaff', 'left', 800);

      var py = H - Math.max(24, H * 0.04);
      if (run.shield) {
        text('◉ ЩИТ', pad, py, 14, '#57e6ff', 'left', 800);
      }
      if (run.magnet > 0) {
        text('∪ МАГНИТ ' + run.magnet.toFixed(1), pad + (run.shield ? 100 : 0), py, 14, '#ff8ae6', 'left', 800);
      }
    }
  }

  function overlayBase() {
    ctx.fillStyle = 'rgba(3,5,14,0.68)';
    ctx.fillRect(0, 0, W, H);
  }

  function panel(x, y, w, h) {
    ctx.save();
    ctx.fillStyle = 'rgba(10,15,32,0.94)';
    ctx.strokeStyle = 'rgba(110,210,255,0.28)';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = 'rgba(40,160,255,0.25)';
    ctx.shadowBlur = 36;
    roundRectPath(x, y, w, h, Math.min(28, w * 0.07));
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.restore();
  }

  function drawMenu() {
    overlayBase();
    var w = Math.min(W - 32, 430);
    var x = (W - w) / 2;
    var h = Math.min(H - 50, 540);
    var y = (H - h) / 2;
    panel(x, y, w, h);

    var cx = W / 2;
    text('VAULT', cx, y + h * 0.13, Math.min(52, w * 0.13), '#7df9ff', 'center', 900);
    text('RUNNER', cx, y + h * 0.13 + Math.min(48, w * 0.115), Math.min(40, w * 0.095), '#ff8ae6', 'center', 900);
    text('НЕОНОВЫЙ ЗАБЕГ ПО КРЫШАМ', cx, y + h * 0.3, Math.min(12, w * 0.032), 'rgba(200,225,255,0.7)', 'center', 700);

    var best = bestScore();
    if (best > 0) {
      text('РЕКОРД  ' + best, cx, y + h * 0.37, 16, '#ffe9a8', 'center', 800);
    }

    var boxY = y + h * 0.44;
    var rowH = h * 0.088;
    var labels = [
      ['←  →', 'СМЕНА ПОЛОСЫ'],
      ['↑', 'ПРЫЖОК ЧЕРЕЗ БАРЬЕР'],
      ['↓', 'ПОДКАТ ПОД ЛАЗЕРОМ']
    ];
    for (var i = 0; i < labels.length; i++) {
      text(labels[i][0], cx - w * 0.27, boxY + i * rowH, Math.min(21, w * 0.052), '#7df9ff', 'center', 900);
      text(labels[i][1], cx + w * 0.07, boxY + i * rowH, Math.min(12, w * 0.031), 'rgba(220,235,255,0.82)', 'center', 700);
    }

    var bw = w * 0.72;
    drawButton('start', 'НАЧАТЬ ЗАБЕГ', cx - bw / 2, y + h * 0.75, bw, Math.max(50, h * 0.1), true);
    text(Audio.muted ? 'ЗВУК ВЫКЛЮЧЕН' : 'ЗВУК ВКЛЮЧЁН', cx, y + h * 0.91, 11, 'rgba(180,210,245,0.6)', 'center', 700);
  }

  function drawGameOver() {
    overlayBase();
    var w = Math.min(W - 32, 420);
    var h = Math.min(H - 50, 460);
    var x = (W - w) / 2;
    var y = (H - h) / 2;
    panel(x, y, w, h);
    var cx = W / 2;

    text('ЗАБЕГ ОКОНЧЕН', cx, y + h * 0.12, Math.min(26, w * 0.063), '#ff8ae6', 'center', 900);
    text(String(currentScore()), cx, y + h * 0.27, Math.min(50, w * 0.12), '#f4f8ff', 'center', 900);
    text('ОЧКОВ', cx, y + h * 0.35, 11, 'rgba(190,215,245,0.65)', 'center', 700);

    if (run.newBest) {
      text('★ НОВЫЙ РЕКОРД ★', cx, y + h * 0.43, Math.min(16, w * 0.04), '#ffe17d', 'center', 900);
    } else {
      text('РЕКОРД  ' + bestScore(), cx, y + h * 0.43, 13, 'rgba(200,225,255,0.7)', 'center', 700);
    }

    var stats = [
      ['ДИСТАНЦИЯ', Math.floor(run.distance) + ' м'],
      ['МОНЕТЫ', String(run.coins)],
      ['КРИСТАЛЛЫ', String(run.gems)]
    ];
    for (var i = 0; i < stats.length; i++) {
      var yy = y + h * (0.53 + i * 0.075);
      text(stats[i][0], x + w * 0.16, yy, Math.min(12, w * 0.031), 'rgba(185,210,240,0.7)', 'left', 700);
      text(stats[i][1], x + w * 0.84, yy, Math.min(15, w * 0.038), '#e8f5ff', 'right', 800);
    }

    var bw = w * 0.72;
    drawButton('restart', 'ЕЩЁ РАЗ', cx - bw / 2, y + h * 0.78, bw, Math.max(48, h * 0.1), true);
    drawButton('menu', 'В МЕНЮ', cx - bw / 2, y + h * 0.9, bw, Math.max(38, h * 0.072), false);
  }

  function drawPaused() {
    overlayBase();
    var w = Math.min(W - 40, 360);
    var h = Math.min(H - 80, 330);
    var x = (W - w) / 2;
    var y = (H - h) / 2;
    panel(x, y, w, h);
    var cx = W / 2;
    text('ПАУЗА', cx, y + h * 0.2, Math.min(30, w * 0.08), '#7df9ff', 'center', 900);
    var bw = w * 0.72;
    drawButton('resume', 'ПРОДОЛЖИТЬ', cx - bw / 2, y + h * 0.4, bw, Math.max(48, h * 0.16), true);
    drawButton('restart', 'ЗАНОВО', cx - bw / 2, y + h * 0.62, bw, Math.max(42, h * 0.13), false);
    drawButton('menu', 'В МЕНЮ', cx - bw / 2, y + h * 0.81, bw, Math.max(36, h * 0.1), false);
  }

  function draw() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.save();
    if (shake > 0) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }
    buttons = [];
    drawBackground();
    drawRoad();
    drawObjects();
    drawPlayer();
    ctx.restore();

    drawHUD();
    if (state === 'menu') drawMenu();
    else if (state === 'gameover') drawGameOver();
    else if (state === 'paused') drawPaused();

    if (flash > 0) {
      ctx.fillStyle = 'rgba(255,90,120,' + (flash * 0.55) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  // --- Input ----------------------------------------------------------------

  function pointFromEvent(e) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (W / rect.width),
      y: (e.clientY - rect.top) * (H / rect.height)
    };
  }

  function hitButton(p) {
    for (var i = buttons.length - 1; i >= 0; i--) {
      var b = buttons[i];
      if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b.id;
    }
    return null;
  }

  function activateButton(id) {
    if (id === 'sound') {
      Audio.toggle();
      return;
    }
    Audio.ensure();
    Audio.sfx('click');
    if (id === 'start' || id === 'restart') startGame();
    else if (id === 'pause' || id === 'resume') togglePause();
    else if (id === 'menu') goMenu();
  }

  function onPointerDown(e) {
    e.preventDefault();
    Audio.ensure();
    var p = pointFromEvent(e);
    var id = hitButton(p);
    if (id) {
      activateButton(id);
      pointer = null;
      return;
    }
    pointer = { x: p.x, y: p.y, t: performance.now(), id: e.pointerId };
    if (canvas.setPointerCapture && e.pointerId != null) {
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
  }

  function onPointerUp(e) {
    e.preventDefault();
    if (!pointer) return;
    var p = pointFromEvent(e);
    var dx = p.x - pointer.x;
    var dy = p.y - pointer.y;
    var dt = performance.now() - pointer.t;
    var ax = Math.abs(dx);
    var ay = Math.abs(dy);
    var threshold = Math.max(22, Math.min(W, H) * 0.035);

    if (state === 'playing') {
      if (Math.max(ax, ay) < threshold && dt < 320) {
        jump();
      } else if (ax > ay && ax > threshold) {
        moveLane(dx > 0 ? 1 : -1);
      } else if (ay > threshold) {
        if (dy < 0) jump(); else slide();
      }
    }
    pointer = null;
  }

  function onPointerCancel() {
    pointer = null;
  }

  function onKeyDown(e) {
    var code = e.code;
    if (code === 'ArrowLeft' || code === 'KeyA') { moveLane(-1); e.preventDefault(); }
    else if (code === 'ArrowRight' || code === 'KeyD') { moveLane(1); e.preventDefault(); }
    else if (code === 'ArrowUp' || code === 'KeyW' || code === 'Space') {
      if (state === 'menu' || state === 'gameover') startGame();
      else jump();
      e.preventDefault();
    }
    else if (code === 'ArrowDown' || code === 'KeyS') { slide(); e.preventDefault(); }
    else if (code === 'Enter') {
      if (state === 'menu' || state === 'gameover') startGame();
      else if (state === 'paused') togglePause();
      e.preventDefault();
    }
    else if (code === 'KeyP' || code === 'Escape') {
      if (state === 'playing' || state === 'paused') togglePause();
      e.preventDefault();
    }
    else if (code === 'KeyM') {
      Audio.toggle();
      e.preventDefault();
    }
  }

  function frame(ts) {
    var dt = lastTime ? (ts - lastTime) / 1000 : 0;
    lastTime = ts;
    if (dt < 0) dt = 0;
    if (dt > 0.05) dt = 0.05;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  function onVisibility() {
    if (document.hidden && state === 'playing') {
      togglePause();
    }
    lastTime = 0;
  }

  canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
  canvas.addEventListener('pointerup', onPointerUp, { passive: false });
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });
  document.addEventListener('visibilitychange', onVisibility);

  // Lightweight debug/QA handle. Used by scripts/test-game.js and handy in DevTools.
  try {
    window.VRGame = {
      start: startGame,
      pause: togglePause,
      menu: goMenu,
      score: currentScore,
      state: function () { return state; },
      player: function () { return player; },
      run: function () { return run; },
      world: function () { return world; },
      // Advance the simulation by a fixed step (used by scripts/test-game.js).
      tick: function (dt) { update(typeof dt === 'number' ? dt : 1 / 60); }
    };
  } catch (e) { /* ignore */ }

  resize();
  resetPlayer();
  resetRun();
  requestAnimationFrame(frame);
})();
