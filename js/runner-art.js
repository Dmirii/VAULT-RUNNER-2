'use strict';

// VAULT RUNNER II: NEON PROTOCOL — shared hero artwork.
//
// The runner is a detailed procedural rig. Gameplay consumes a pre-rendered
// sprite atlas (one high-resolution cell per animation frame) while menus and
// branding can still render the same vectors directly. The CABIN CAM uses the
// original hand-drawn VAULT RUNNER driver sheet as its base artwork.
//
// Visual contract: Vault Runner 1's midnight blue, oxidised brass, amber and
// Matrix-green faceted medallion; Vault Runner 2's articulated runner. Temporal
// focus is expressed with cyan/teal chromatic separation, frozen highlights
// and suspended digital rain rather than a simple colour wash.
window.RunnerArt = (function () {
  const FRAMES = {
    idle: { list: [0, 1, 2, 1], fps: 4 },
    run: { list: [0, 1, 2, 3, 4, 5], fps: 12 },
    jump: { list: [0, 1], fps: 8 },
    fall: { list: [0, 1], fps: 8 },
    land: { list: [0], fps: 1 },
    duck: { list: [0, 1], fps: 8 },
    shoot: { list: [0, 1], fps: 12 },
    dodge: { list: [0, 1, 2, 3], fps: 18 },
    hurt: { list: [0, 1], fps: 10 },
    win: { list: [0, 1, 2, 3], fps: 6 }
  };

  // Midnight blue / oxidised brass / amber / phosphor green: the colour
  // language of the first game's icon, carried into the second game's hero.
  const C = {
    outline: '#080d18',
    outlineSoft: '#101a25',
    navy: '#07111f',
    navyLight: '#102a3a',
    brass: '#b98643',
    brassLight: '#e0b65c',
    brassDark: '#6b4525',
    jacket: '#214531',
    jacketLight: '#356548',
    jacketDark: '#10251b',
    jacketRim: '#6e9b74',
    jacketShade: '#193526',
    stripe: '#ffb84d',
    stripeHot: '#ffe0a3',
    visor: '#39ff88',
    visorDeep: '#0f8f57',
    visorHot: '#d8ffea',
    cyan: '#38e8ff',
    cyanDeep: '#16758d',
    skin: '#d69a70',
    skinLight: '#efba8d',
    skinShade: '#966044',
    hair: '#211914',
    hairLight: '#4a3527',
    pants: '#2b3b35',
    pantsLight: '#496052',
    pantsDark: '#15231c',
    boot: '#101814',
    bootEdge: '#718374',
    scarf: '#b83a36',
    scarfDark: '#712127',
    scarfLight: '#f06a55',
    blaster: '#344b3e',
    blasterDark: '#14231b',
    blasterEdge: '#9db8a4',
    muzzle: '#c9ffe0',
    steel: '#688078',
    darkSteel: '#263b34'
  };

  const CELL = 256;
  const ATLAS_COLS = 6;
  // Measured across all 29 frames the rig spans local x -4..131 and y -23..112
  // (scarf tip to blaster muzzle, raised win arm to boot soles): 136x136 units.
  // At 1.35x that is 184 px, leaving ~36 px of slack on every side of a 256 px
  // cell. Smaller cells sheared the muzzle and flattened the raised arm. The
  // pivot below is the centre of that ink box, so every frame sits mid-cell.
  //
  // Packing constants never affect gameplay: draw() maps local (50,108) to the
  // runner's feet and one world unit to h/100, exactly like the original
  // direct-vector path, so sprite resolution cannot change collision or scale.
  const SPRITE_SCALE = 1.35;
  const SPRITE_GROUND = 215;
  const SPRITE_CENTER_X = 109;
  const SPRITE_WORLD_GROUND = 108;

  let sheet = null;
  let sheetIndex = {};
  let tintCache = Object.create(null);
  let driverImage = null;
  let driverRequested = false;
  let portraitState = { frame: 0, previous: 0, blend: 1, lastTick: 0 };

  function rr(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function fillStroke(ctx, fill, stroke, width) {
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width || 1; ctx.stroke(); }
  }

  function capsule(ctx, x1, y1, x2, y2, width, color, outline) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = outline || C.outline;
    ctx.lineWidth = width + 2.4;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  function line(ctx, x1, y1, x2, y2, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  function joint(x, y, a1, l1, a2, l2) {
    const kx = x + Math.cos(a1) * l1;
    const ky = y + Math.sin(a1) * l1;
    return {
      kx: kx,
      ky: ky,
      fx: kx + Math.cos(a1 + a2) * l2,
      fy: ky + Math.sin(a1 + a2) * l2
    };
  }

  function poseFor(name, tick) {
    const t = tick / 60;
    const p = {
      bob: 0, lean: 0, torsoLean: 0, crouch: 0, bodyY: 0,
      thighF: 0.08, kneeF: 0.08, thighB: -0.08, kneeB: 0.08,
      armF: 1.28, elbowF: 0.34, armB: 1.62, elbowB: 0.28,
      scarf: 0, muzzle: 0, hurt: 0, blink: 0, visor: 1,
      armRaised: 0, blaster: 0
    };
    if (name === 'idle') {
      p.bob = Math.sin(t * 2.2) * 0.8;
      p.lean = Math.sin(t * 1.1) * 0.015;
      p.thighF = 0.06 + Math.sin(t * 1.3) * 0.02;
      p.thighB = -0.07;
      p.armF = 1.22 + Math.sin(t * 1.7) * 0.04;
      p.armB = 1.52;
      p.scarf = Math.sin(t * 2.4) * 0.5;
      p.blink = (t % 3.4) > 3.22 ? 1 : 0;
    } else if (name === 'run') {
      const ph = t * 11.5;
      const s = Math.sin(ph);
      const c = Math.cos(ph);
      p.bob = -Math.abs(c) * 2.4;
      p.lean = 0.05;
      p.torsoLean = 0.32;
      p.thighF = s * 0.82;
      p.kneeF = Math.max(0, -c) * 1.12 + 0.12;
      p.thighB = -s * 0.82;
      p.kneeB = Math.max(0, c) * 1.12 + 0.12;
      p.armF = -0.12 - s * 0.16;
      p.elbowF = 0.22 + Math.max(0, s) * 0.16;
      p.armB = 1.55 + s * 0.55;
      p.elbowB = 0.55 + Math.max(0, -s) * 0.35;
      p.scarf = 2.2 + s * 0.8;
      p.blaster = 1;
    } else if (name === 'jump') {
      p.bob = -1;
      p.lean = -0.14;
      p.thighF = -0.72; p.kneeF = 1.25;
      p.thighB = 0.46; p.kneeB = 0.9;
      p.armF = 0.55; p.elbowF = 0.5;
      p.armB = 1.95; p.elbowB = 0.4;
      p.scarf = 2.6;
    } else if (name === 'fall') {
      p.bob = 0;
      p.lean = 0.06;
      p.thighF = -0.32; p.kneeF = 0.42;
      p.thighB = 0.34; p.kneeB = 0.3;
      p.armF = 0.5; p.elbowF = 0.2;
      p.armB = 2.1; p.elbowB = 0.15;
      p.scarf = 2.9;
    } else if (name === 'land') {
      p.crouch = 0.6;
      p.thighF = 0.5; p.kneeF = 1.1;
      p.thighB = -0.3; p.kneeB = 1.1;
      p.armF = 0.9; p.armB = 1.8;
      p.scarf = 1;
    } else if (name === 'duck') {
      p.crouch = 0.72;
      p.lean = 0.12;
      p.torsoLean = 0.48;
      p.thighF = 0.9; p.kneeF = 1.5;
      p.thighB = -0.4; p.kneeB = 1.45;
      p.armF = 0.4; p.elbowF = 0.1;
      p.armB = 1.4; p.elbowB = 0.4;
      p.scarf = 1.4;
      p.blink = (tick % 36) > 30 ? 1 : 0;
    } else if (name === 'shoot') {
      p.lean = 0.04;
      p.torsoLean = 0.1;
      p.armF = -0.12; p.elbowF = 0.18;
      p.armB = 0.38; p.elbowB = 0.35;
      p.thighF = 0.12; p.thighB = -0.14;
      p.scarf = 1.4;
      p.muzzle = (tick % 30) < 7 ? 1 : 0;
    } else if (name === 'dodge') {
      const ph = (tick % 24) / 24;
      p.lean = -0.5 + ph * 0.22;
      p.bob = Math.sin(ph * Math.PI) * -3;
      p.thighF = 0.65 - ph * 0.4; p.kneeF = 1.0;
      p.thighB = -0.55 + ph * 0.25; p.kneeB = 0.8;
      p.armF = 2.8; p.elbowF = 0.15;
      p.armB = 2.2; p.elbowB = 0.25;
      p.scarf = 3.4;
      p.visor = 1.3;
    } else if (name === 'hurt') {
      p.lean = -0.42;
      p.bob = -1;
      p.thighF = 0.35; p.kneeF = 0.5;
      p.thighB = -0.35; p.kneeB = 0.6;
      p.armF = 0.8; p.armB = 2.4;
      p.scarf = 2;
      p.hurt = 1;
      p.visor = 0.7;
    } else if (name === 'win') {
      p.bob = Math.sin(t * 4) * 1.2;
      p.lean = -0.08;
      p.armF = -1.25; p.elbowF = -0.25;
      p.armB = 1.6;
      p.armRaised = 1;
      p.thighF = 0.08; p.thighB = -0.08;
      p.scarf = 1.6;
      p.visor = 1.25;
    }
    return p;
  }

  function drawScarf(ctx, p, time) {
    const wave = Math.sin(time * 7) * 2.2 + p.scarf * 1.5;
    const wave2 = Math.cos(time * 5.3) * 2 + p.scarf;
    // long tail, dark underside
    ctx.beginPath();
    ctx.moveTo(44, 33);
    ctx.bezierCurveTo(34, 29 - p.scarf, 26, 33 + wave, 14, 28 + wave * 0.6);
    ctx.lineTo(7, 31 + wave2);
    ctx.lineTo(11, 34 + wave2 * 0.8);
    ctx.lineTo(6, 36 + wave2);
    ctx.bezierCurveTo(21, 41 + wave2 * 0.4, 32, 39, 44, 40);
    ctx.closePath();
    fillStroke(ctx, C.scarfDark, C.outline, 1.3);
    // lit upper fold
    ctx.beginPath();
    ctx.moveTo(42, 34);
    ctx.bezierCurveTo(31, 31 - p.scarf * 0.6, 24, 35 + wave * 0.55, 12, 30 + wave * 0.45);
    ctx.lineTo(16, 34 + wave2 * 0.35);
    ctx.bezierCurveTo(27, 38, 34, 37, 42, 38);
    ctx.closePath();
    fillStroke(ctx, C.scarf, null, 1);
    line(ctx, 38, 34.5, 15, 32 + wave * 0.4, C.scarfLight, 1.1);
    // neck wrap and brass clasp
    rr(ctx, 41, 31, 14, 8, 3);
    fillStroke(ctx, C.scarf, C.outline, 1.2);
    ctx.fillStyle = C.scarfLight;
    ctx.fillRect(44, 32.2, 8, 1.4);
    ctx.fillStyle = C.brass;
    ctx.fillRect(51, 33, 3, 4);
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(51.5, 33.5, 1, 1.4);
  }

  function drawLeg(ctx, x, y, thigh, knee, front) {
    const a1 = Math.PI / 2 - thigh;
    const a2 = knee;
    const j = joint(x, y, a1, 18, a2, 18);
    const thighColor = front ? C.pantsLight : C.pants;
    capsule(ctx, x, y, j.kx, j.ky, front ? 11 : 10, thighColor);
    capsule(ctx, j.kx, j.ky, j.fx, j.fy, 8.5, front ? C.pants : C.pantsDark);
    // thigh seam and articulated knee
    line(ctx, x + 1, y + 2, j.kx + 1, j.ky - 2, front ? 'rgba(190,220,195,0.28)' : 'rgba(0,0,0,0.25)', 0.9);
    ctx.fillStyle = front ? C.darkSteel : C.pantsDark;
    ctx.strokeStyle = C.outline;
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(j.kx, j.ky, 4.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = front ? C.brass : C.brassDark;
    ctx.beginPath(); ctx.arc(j.kx + 0.6, j.ky - 0.5, 2.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.stripeHot;
    ctx.globalAlpha = front ? 0.75 : 0.35;
    ctx.fillRect(j.kx - 1.4, j.ky - 2.2, 2.8, 0.9);
    ctx.globalAlpha = 1;
    // shin guard with an amber piping edge
    const ang = a1 + a2;
    const mx = (j.kx + j.fx) / 2;
    const my = (j.ky + j.fy) / 2;
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(ang - Math.PI / 2);
    rr(ctx, -4.4, -7, 8.8, 14, 3);
    fillStroke(ctx, front ? C.jacketDark : C.pantsDark, C.outline, 1);
    ctx.fillStyle = front ? C.brassDark : C.outlineSoft;
    ctx.fillRect(1.2, -5.5, 1.7, 11);
    ctx.restore();
    // boot aligned to shin, with sole, heel and two straps
    ctx.save();
    ctx.translate(j.fx, j.fy);
    ctx.rotate(ang);
    rr(ctx, -5.5, -3.5, 16, 9, 3);
    fillStroke(ctx, C.boot, C.outline, 1.4);
    ctx.fillStyle = C.bootEdge;
    ctx.fillRect(-3, 3.8, 13, 1.8);
    ctx.fillStyle = '#050806';
    ctx.fillRect(-5, 5, 16, 1.5);
    ctx.fillStyle = C.darkSteel;
    ctx.fillRect(5.5, -2.2, 5, 2.2);
    ctx.fillStyle = C.brass;
    ctx.fillRect(1, -2.8, 5, 1.2);
    ctx.fillRect(1, 0, 5, 1.2);
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(2, -2.6, 2, 0.6);
    ctx.restore();
  }

  function armRig(sx, sy, a1, a2) {
    const j = joint(sx, sy, a1, 13, a2, 16);
    const handAngle = a1 + a2;
    return {
      kx: j.kx, ky: j.ky, fx: j.fx, fy: j.fy,
      hx: j.fx + Math.cos(handAngle) * 4,
      hy: j.fy + Math.sin(handAngle) * 4,
      angle: handAngle
    };
  }

  function drawArm(ctx, arm, front) {
    capsule(ctx, arm.sx, arm.sy, arm.kx, arm.ky, front ? 10 : 8, front ? C.jacketLight : C.jacketDark);
    // upper-arm seam / shoulder reinforcement
    line(ctx, arm.sx + 1, arm.sy + 1, arm.kx, arm.ky, front ? C.jacketRim : C.jacketShade, 1);
    capsule(ctx, arm.kx, arm.ky, arm.fx, arm.fy, 7, front ? C.jacket : C.jacketDark);
    // elbow disc
    ctx.fillStyle = front ? C.darkSteel : C.outlineSoft;
    ctx.strokeStyle = C.outline;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(arm.kx, arm.ky, 3.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = front ? C.brass : C.brassDark;
    ctx.beginPath(); ctx.arc(arm.kx, arm.ky, 1.6, 0, Math.PI * 2); ctx.fill();
    // forearm guard
    const mx = (arm.kx + arm.fx) / 2;
    const my = (arm.ky + arm.fy) / 2;
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(arm.angle);
    rr(ctx, -6, -4.1, 12, 8.2, 3);
    fillStroke(ctx, front ? C.jacketShade : C.outlineSoft, C.outline, 1);
    ctx.fillStyle = C.stripe;
    ctx.fillRect(-3.5, -3, 7, 1.2);
    ctx.fillStyle = C.brassLight;
    ctx.fillRect(3, -2, 1.2, 4);
    ctx.restore();
    // cuff and articulated glove
    ctx.fillStyle = C.brassDark;
    ctx.beginPath(); ctx.arc(arm.fx, arm.fy, 2.9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = front ? C.skinLight : C.skin;
    ctx.strokeStyle = C.outline;
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(arm.hx, arm.hy, 3.7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    line(ctx, arm.hx - 1.5, arm.hy, arm.hx + 2, arm.hy + 1, C.skinShade, 0.7);
  }

  function drawHead(ctx, p, x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    // neck with collar shadow
    rr(ctx, -4, 8, 9, 7, 2);
    fillStroke(ctx, C.skinShade, C.outline, 1.2);
    ctx.fillStyle = C.skin;
    ctx.fillRect(-2, 8, 5, 3);
    // face profile looking right
    ctx.beginPath();
    ctx.moveTo(-9, -10);
    ctx.quadraticCurveTo(0, -16, 8, -10);
    ctx.lineTo(11, -4);
    ctx.lineTo(14, -1);
    ctx.lineTo(11, 1);
    ctx.lineTo(10, 6);
    ctx.quadraticCurveTo(5, 12, -2, 11);
    ctx.quadraticCurveTo(-9, 10, -11, 3);
    ctx.closePath();
    fillStroke(ctx, C.skin, C.outline, 1.4);
    // cheek / jaw shading
    ctx.fillStyle = C.skinShade;
    ctx.beginPath();
    ctx.moveTo(5, 1);
    ctx.quadraticCurveTo(11, 1, 10, 6);
    ctx.quadraticCurveTo(7, 10, 2, 10);
    ctx.quadraticCurveTo(7, 6, 5, 1);
    ctx.fill();
    ctx.fillStyle = C.skinLight;
    ctx.globalAlpha = 0.5;
    ctx.beginPath(); ctx.ellipse(1, 5, 3.5, 2.2, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    // ear and headset
    ctx.fillStyle = C.skinLight;
    ctx.beginPath(); ctx.ellipse(-8, 0, 3.2, 4.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = C.skinShade; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(-8, 0, 1.7, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = C.darkSteel;
    ctx.beginPath(); ctx.arc(-9, -0.5, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.brass;
    ctx.fillRect(-11, -1, 2, 2.5);
    // swept hair
    ctx.beginPath();
    ctx.moveTo(-11, -5);
    ctx.quadraticCurveTo(-14, -14, -4, -16);
    ctx.quadraticCurveTo(7, -19, 11, -10);
    ctx.lineTo(9, -6);
    ctx.lineTo(5, -10);
    ctx.lineTo(1, -7);
    ctx.lineTo(-3, -11);
    ctx.lineTo(-7, -7);
    ctx.closePath();
    fillStroke(ctx, C.hair, C.outline, 1.2);
    ctx.fillStyle = C.hairLight;
    ctx.beginPath();
    ctx.moveTo(-7, -12);
    ctx.quadraticCurveTo(0, -16, 7, -11);
    ctx.quadraticCurveTo(0, -13, -7, -9);
    ctx.fill();
    line(ctx, -4, -14, 3, -15, 'rgba(224,182,92,0.35)', 0.8);
    // brass-framed visor / goggles
    if (p.blink) {
      ctx.strokeStyle = C.brassDark;
      ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.moveTo(-6, -4); ctx.quadraticCurveTo(3, -6, 12, -3); ctx.stroke();
      ctx.strokeStyle = C.visorDeep;
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(-5, -3); ctx.quadraticCurveTo(3, -5, 12, -3); ctx.stroke();
    } else {
      // outer brass housing
      ctx.beginPath();
      ctx.moveTo(-7, -7);
      ctx.quadraticCurveTo(3, -10, 13, -6);
      ctx.lineTo(14, -1);
      ctx.quadraticCurveTo(3, -2, -7, -1);
      ctx.closePath();
      fillStroke(ctx, C.brassDark, C.outline, 1.5);
      const grad = ctx.createLinearGradient(-5, -6, 12, 0);
      grad.addColorStop(0, C.visorDeep);
      grad.addColorStop(0.45, C.visor);
      grad.addColorStop(1, C.visorHot);
      ctx.beginPath();
      ctx.moveTo(-6, -6);
      ctx.quadraticCurveTo(3, -9, 12, -5);
      ctx.lineTo(13, -1);
      ctx.quadraticCurveTo(3, -3, -6, -2);
      ctx.closePath();
      fillStroke(ctx, grad, C.outline, 0.9);
      // glass scan and frozen cyan highlight
      ctx.fillStyle = 'rgba(216,255,234,' + (0.72 * p.visor) + ')';
      ctx.fillRect(-2, -5.5, 8, 1.1);
      ctx.fillStyle = 'rgba(56,232,255,' + (0.55 * p.visor) + ')';
      ctx.fillRect(7, -4.7, 4, 0.8);
      ctx.fillStyle = 'rgba(57,255,136,' + (0.22 * p.visor) + ')';
      ctx.fillRect(-5, -1.5, 17, 1);
      ctx.fillStyle = C.brassLight;
      ctx.fillRect(-7, -7, 2, 2);
      ctx.fillRect(11, -6, 2, 2);
    }
    // mouth and chin detail
    ctx.strokeStyle = C.skinShade;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(5, 6); ctx.quadraticCurveTo(8, 7, 10, 5.5); ctx.stroke();
    line(ctx, 7, 8.6, 9, 8, C.skinShade, 0.7);
    ctx.restore();
  }

  function drawTorso(ctx, p) {
    const crouch = p.crouch;
    const hipY = 61 + crouch * 5;
    const shoulderY = 35 + crouch * 15;
    ctx.save();

    // jacket body
    const grad = ctx.createLinearGradient(36, shoulderY, 65, hipY);
    grad.addColorStop(0, C.jacketLight);
    grad.addColorStop(0.45, C.jacket);
    grad.addColorStop(1, C.jacketDark);
    ctx.beginPath();
    ctx.moveTo(40, shoulderY);
    ctx.quadraticCurveTo(50, shoulderY - 4, 61, shoulderY + 1);
    ctx.lineTo(63, hipY - 4);
    ctx.quadraticCurveTo(59, hipY + 2, 51, hipY + 1);
    ctx.lineTo(40, hipY + 1);
    ctx.quadraticCurveTo(35, hipY - 2, 37, hipY - 8);
    ctx.closePath();
    fillStroke(ctx, grad, C.outline, 1.6);

    // ribbed undershirt visible under the open collar
    ctx.fillStyle = C.jacketDark;
    ctx.beginPath();
    ctx.moveTo(45, shoulderY + 1);
    ctx.lineTo(50, shoulderY + 7);
    ctx.lineTo(56, shoulderY + 1);
    ctx.lineTo(54, shoulderY + 10);
    ctx.lineTo(46, shoulderY + 10);
    ctx.closePath();
    ctx.fill();
    for (let i = 0; i < 3; i++) {
      line(ctx, 47 + i * 2.4, shoulderY + 5, 47 + i * 2.4, shoulderY + 10, C.jacketRim, 0.6);
    }

    // shoulder yoke / collar
    ctx.fillStyle = C.jacketDark;
    ctx.beginPath();
    ctx.moveTo(40, shoulderY);
    ctx.lineTo(46, shoulderY - 4);
    ctx.lineTo(50, shoulderY + 2);
    ctx.lineTo(55, shoulderY - 4);
    ctx.lineTo(61, shoulderY + 1);
    ctx.lineTo(58, shoulderY + 7);
    ctx.lineTo(42, shoulderY + 7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = C.jacketRim;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(41, shoulderY + 1); ctx.lineTo(47, shoulderY - 2); ctx.stroke();
    line(ctx, 55, shoulderY - 2, 60, shoulderY + 1, C.brassDark, 1);

    // panel seams, zipper and pull
    ctx.strokeStyle = 'rgba(8,13,24,0.55)';
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(41, shoulderY + 9); ctx.lineTo(40, hipY - 4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(59, shoulderY + 10); ctx.lineTo(60, hipY - 5); ctx.stroke();
    ctx.strokeStyle = C.jacketRim;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(50, shoulderY + 8); ctx.lineTo(50, hipY - 1); ctx.stroke();
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(49.4, shoulderY + 9, 1.2, 2.2);
    ctx.fillStyle = C.brass;
    ctx.fillRect(49.3, shoulderY + 11, 1.4, 2.4);

    // chest strap and small status lamp
    line(ctx, 42, shoulderY + 12, 59, hipY - 8, C.brassDark, 2.2);
    line(ctx, 42, shoulderY + 11.5, 59, hipY - 8.5, C.brass, 0.7);
    ctx.fillStyle = C.visor;
    ctx.fillRect(55, shoulderY + 13, 2, 1.5);
    ctx.fillStyle = C.visorHot;
    ctx.fillRect(55.4, shoulderY + 13.2, 1, 0.7);

    // amber signature stripe with stitched lower edge
    ctx.fillStyle = C.stripe;
    ctx.fillRect(38, 52 + crouch * 5, 25, 3.4);
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(39, 52 + crouch * 5, 22, 0.9);
    ctx.fillStyle = C.brassDark;
    for (let i = 0; i < 6; i++) ctx.fillRect(40 + i * 4, 55 + crouch * 5, 2, 0.7);

    // belt / pouches
    ctx.fillStyle = C.outline;
    ctx.fillRect(39, hipY - 3, 23, 3);
    ctx.fillStyle = C.brass;
    ctx.fillRect(48, hipY - 2.7, 4, 2.3);
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(49, hipY - 2.2, 2, 1.1);
    rr(ctx, 53, hipY - 6, 8, 7, 1.5);
    fillStroke(ctx, C.jacketDark, C.jacketRim, 0.8);
    ctx.fillStyle = C.stripe;
    ctx.fillRect(55, hipY - 4, 3, 2);
    rr(ctx, 38, hipY - 6, 7, 7, 1.4);
    fillStroke(ctx, C.jacketShade, C.brassDark, 0.8);

    // rim light on the right edge
    ctx.strokeStyle = 'rgba(150,205,165,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(61, shoulderY + 3); ctx.lineTo(62, hipY - 5); ctx.stroke();
    ctx.restore();
    return { hipY: hipY, shoulderY: shoulderY };
  }

  function drawBlaster(ctx, handX, handY, muzzle, angle) {
    ctx.save();
    ctx.translate(handX, handY);
    ctx.rotate(angle || 0);
    ctx.translate(1, -2);
    // receiver
    rr(ctx, -2, -4, 21, 9, 2.5);
    fillStroke(ctx, C.blaster, C.outline, 1.4);
    ctx.fillStyle = C.blasterDark;
    ctx.fillRect(1, -2.5, 13, 4);
    ctx.fillStyle = C.blasterEdge;
    ctx.fillRect(1, -2.5, 13, 0.8);
    // barrel with three cyan accelerator coils
    rr(ctx, 15, -2.6, 11, 4.5, 1.4);
    fillStroke(ctx, C.blasterEdge, C.outline, 1);
    ctx.fillStyle = C.blasterDark;
    ctx.fillRect(23, -1.7, 5, 2.4);
    ctx.fillStyle = C.cyan;
    for (let i = 0; i < 3; i++) ctx.fillRect(16.5 + i * 2.4, -3.1, 1.1, 5.6);
    // sight / energy cell
    ctx.fillStyle = C.darkSteel;
    ctx.fillRect(3.5, -6.3, 7, 2);
    ctx.fillStyle = C.visor;
    ctx.fillRect(4, -5.8, 6, 1.8);
    ctx.fillStyle = C.visorHot;
    ctx.fillRect(5, -5.7, 3, 0.8);
    ctx.fillStyle = C.cyan;
    ctx.fillRect(12, -3.8, 2, 1.2);
    // grip
    ctx.save();
    ctx.translate(4, 4);
    ctx.rotate(0.25);
    rr(ctx, -2, 0, 5, 9, 1.5);
    fillStroke(ctx, C.blasterDark, C.outline, 1);
    ctx.fillStyle = C.brassDark;
    ctx.fillRect(-1, 2, 3, 1);
    ctx.fillRect(-1, 5, 3, 1);
    ctx.restore();
    if (muzzle) {
      ctx.fillStyle = C.muzzle;
      ctx.beginPath();
      ctx.moveTo(28, -3.5);
      ctx.lineTo(39, 0);
      ctx.lineTo(28, 3.5);
      ctx.lineTo(30, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = C.cyan;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.moveTo(29, -1.8);
      ctx.lineTo(38, 0);
      ctx.lineTo(29, 1.8);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(28, -0.8, 7, 1.6);
    }
    ctx.restore();
  }

  function drawHero(ctx, name, tick) {
    const p = poseFor(name, tick);
    const t = tick / 60;
    const crouch = p.crouch;
    const bob = p.bob + crouch * 4;
    const hipY = 61 + crouch * 5;

    // Soft contact shadow on the ground plane.
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(50, 108, 24 - crouch * 4, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(57,255,136,0.09)';
    ctx.beginPath();
    ctx.ellipse(51, 108, 16 - crouch * 3, 2.4, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(0, bob);
    drawLeg(ctx, 46, hipY + 1, p.thighB, p.kneeB, false);
    drawLeg(ctx, 55, hipY + 2, p.thighF, p.kneeF, true);

    ctx.save();
    ctx.translate(50, hipY);
    ctx.rotate(p.torsoLean != null ? p.torsoLean : p.lean);
    ctx.translate(-50, -hipY);

    ctx.save();
    ctx.translate(0, crouch * 7);
    drawScarf(ctx, p, t);
    ctx.restore();

    const shoulderY = 35 + crouch * 15;
    const backArm = armRig(42, shoulderY + 5, p.armB, p.elbowB);
    backArm.sx = 42; backArm.sy = shoulderY + 5;
    const frontArm = armRig(57, shoulderY + 4, p.armF, p.elbowF);
    frontArm.sx = 57; frontArm.sy = shoulderY + 4;
    drawArm(ctx, backArm, false);
    drawArm(ctx, frontArm, true);

    drawTorso(ctx, p);
    drawBlaster(ctx, frontArm.hx, frontArm.hy, p.muzzle, frontArm.angle);
    drawHead(ctx, p, 50, shoulderY - 11, 0.9);
    ctx.restore();
    ctx.restore();
  }

  function frameFor(name, tick) {
    const f = FRAMES[name] || FRAMES.idle;
    const n = Math.floor((tick / 60) * f.fps);
    const idx = ((n % f.list.length) + f.list.length) % f.list.length;
    return { index: idx, value: f.list[idx] };
  }

  function drawVector(ctx, name, tick, x, y, w, h, flip, alpha) {
    const s = h / 100;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.translate(x, y);
    ctx.scale((flip ? -1 : 1) * s, s);
    ctx.translate(-50, -50);
    drawHero(ctx, name || 'idle', tick || 0);
    ctx.restore();
    return true;
  }

  function tintedSheet(tint) {
    if (!sheet) return null;
    if (tintCache[tint]) return tintCache[tint];
    if (typeof document === 'undefined' || !document.createElement) return null;
    const c = document.createElement('canvas');
    c.width = sheet.width;
    c.height = sheet.height;
    const g = c.getContext('2d');
    if (!g) return null;
    g.drawImage(sheet, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = tint;
    g.fillRect(0, 0, c.width, c.height);
    tintCache[tint] = c;
    return c;
  }

  function draw(ctx, name, tick, x, y, w, h, flip, alpha, tint) {
    if (!ctx) return false;
    const anim = FRAMES[name] ? name : 'idle';
    const t = tick || 0;
    const entry = sheetIndex[anim];
    if (!sheet || !entry) return drawVector(ctx, anim, t, x, y, w, h, flip, alpha);
    const f = frameFor(anim, t);
    const cell = entry[f.index];
    const source = tint ? tintedSheet(tint) : sheet;
    if (!source) return drawVector(ctx, anim, t, x, y, w, h, flip, alpha);
    // Preserve the original API's local-space anchoring: (x,y) is local
    // (50,50), and the boots sit at y + 0.58h.
    const ratio = (h / 100) / SPRITE_SCALE;
    const dw = CELL * ratio;
    const dh = CELL * ratio;
    const dx = x - SPRITE_CENTER_X * ratio;
    const dy = y - (SPRITE_GROUND - (SPRITE_WORLD_GROUND - 50) * SPRITE_SCALE) * ratio;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    if (flip) {
      ctx.translate(x, 0);
      ctx.scale(-1, 1);
      ctx.translate(-x, 0);
    }
    ctx.drawImage(source, cell.col * CELL, cell.row * CELL, CELL, CELL, dx, dy, dw, dh);
    ctx.restore();
    return true;
  }

  function drawGear(ctx, cx, cy, r, tick, hero) {
    ctx.save();
    ctx.translate(cx, cy);
    // oxidised brass teeth
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate(i * Math.PI / 4);
      rr(ctx, -r * 0.14, -r * 1.09, r * 0.28, r * 0.25, r * 0.035);
      fillStroke(ctx, i % 2 ? C.brassDark : '#76552f', C.brass, Math.max(1, r * 0.035));
      ctx.fillStyle = C.brassLight;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(-r * 0.08, -r * 1.055, r * 0.16, r * 0.035);
      ctx.globalAlpha = 1;
      ctx.restore();
    }
    // midnight-blue body and brass rim
    ctx.fillStyle = C.navy;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = C.brass;
    ctx.lineWidth = Math.max(1, r * 0.07);
    ctx.stroke();
    // faceted amber / phosphor inserts around the chamber
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#7e4d1d';
    ctx.beginPath(); ctx.moveTo(-r * 0.9, -r * 0.4); ctx.lineTo(-r * 0.2, -r * 0.85); ctx.lineTo(r * 0.05, r * 0.15); ctx.lineTo(-r * 0.75, r * 0.55); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c48b32';
    ctx.beginPath(); ctx.moveTo(-r * 0.75, -r * 0.55); ctx.lineTo(-r * 0.15, -r * 0.78); ctx.lineTo(-r * 0.22, -r * 0.12); ctx.lineTo(-r * 0.7, r * 0.1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#176044';
    ctx.beginPath(); ctx.moveTo(r * 0.2, -r * 0.88); ctx.lineTo(r * 0.9, -r * 0.35); ctx.lineTo(r * 0.75, r * 0.55); ctx.lineTo(r * 0.25, r * 0.2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#39a866';
    ctx.beginPath(); ctx.moveTo(r * 0.42, -r * 0.72); ctx.lineTo(r * 0.82, -r * 0.32); ctx.lineTo(r * 0.58, r * 0.18); ctx.lineTo(r * 0.25, -r * 0.05); ctx.closePath(); ctx.fill();
    ctx.restore();
    // inner chamber
    ctx.fillStyle = '#08120f';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(57,255,136,0.5)';
    ctx.lineWidth = Math.max(1, r * 0.025);
    ctx.stroke();
    // brass spokes / engraved cross
    ctx.strokeStyle = 'rgba(224,182,92,0.42)';
    ctx.lineWidth = Math.max(1, r * 0.025);
    for (let i = 0; i < 4; i++) {
      ctx.save(); ctx.rotate(i * Math.PI / 2 + Math.PI / 4);
      ctx.beginPath(); ctx.moveTo(0, -r * 0.88); ctx.lineTo(0, -r * 0.73); ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(57,255,136,0.82)';
    ctx.fillRect(-r * 0.55, r * 0.62, r * 1.1, Math.max(1, r * 0.035));
    if (hero) {
      ctx.save();
      // The rig spans ~117 units around its anchor (scarf tail to muzzle), so
      // 1.25r with a small offset keeps boots on the green floor line and the
      // blaster inside the brass rim instead of spilling past it.
      ctx.translate(-r * 0.05, -r * 0.125);
      draw(ctx, 'run', tick, 0, 0, r * 1.25, r * 1.25, false, 1);
      ctx.restore();
      ctx.fillStyle = 'rgba(255,184,77,0.3)';
      for (let i = 0; i < 5; i++) {
        const dx = -r * 0.18 - i * r * 0.17;
        const yy = r * 0.58 + ((i * 7 + Math.floor(tick / 6)) % 6) * r * 0.012;
        ctx.fillRect(dx, yy, r * 0.12, Math.max(1, r * 0.035));
      }
    }
    ctx.restore();
    return true;
  }

  // Launcher composition: the first game's faceted Vault medallion rebuilt
  // around the second game's runner. Large shapes and a bright visor keep it
  // legible at favicon scale; the bust supplies the detail up close.
  function drawIcon(ctx, cx, cy, r, tick) {
    ctx.save();
    ctx.translate(cx, cy);

    // midnight field
    ctx.fillStyle = C.navy;
    ctx.beginPath(); ctx.arc(0, 0, r * 1.04, 0, Math.PI * 2); ctx.fill();

    // eight heavy brass gear teeth
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate(i * Math.PI / 4);
      rr(ctx, -r * 0.15, -r * 1.1, r * 0.3, r * 0.26, r * 0.035);
      fillStroke(ctx, i % 2 ? '#6f471f' : '#8a5a24', C.brassLight, Math.max(0.7, r * 0.032));
      ctx.fillStyle = C.stripeHot;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(-r * 0.09, -r * 1.06, r * 0.18, r * 0.035);
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    // outer brass rim
    ctx.fillStyle = '#6b4525';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = C.brassLight;
    ctx.lineWidth = Math.max(0.8, r * 0.055);
    ctx.stroke();

    // Faceted gold/amber and Matrix-green fields, echoing the original icon.
    // All vertices stay inside the outer rim, and the midnight chamber below
    // covers their inner ends, so no clipping path is needed (important for
    // clean SVG/Android export).
    ctx.save();
    ctx.fillStyle = '#3a2518';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8a521d';
    ctx.beginPath(); ctx.moveTo(-r * 0.82, -r * 0.38); ctx.lineTo(-r * 0.25, -r * 0.81); ctx.lineTo(r * 0.02, -r * 0.12); ctx.lineTo(-r * 0.69, r * 0.52); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c48b32';
    ctx.beginPath(); ctx.moveTo(-r * 0.71, -r * 0.49); ctx.lineTo(-r * 0.22, -r * 0.76); ctx.lineTo(-r * 0.18, -r * 0.25); ctx.lineTo(-r * 0.7, r * 0.03); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f0c554';
    ctx.beginPath(); ctx.moveTo(-r * 0.62, -r * 0.62); ctx.lineTo(-r * 0.28, -r * 0.78); ctx.lineTo(-r * 0.28, -r * 0.38); ctx.lineTo(-r * 0.55, -r * 0.2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#0d3f31';
    ctx.beginPath(); ctx.moveTo(r * 0.11, -r * 0.82); ctx.lineTo(r * 0.82, -r * 0.33); ctx.lineTo(r * 0.7, r * 0.55); ctx.lineTo(r * 0.16, r * 0.2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#18734d';
    ctx.beginPath(); ctx.moveTo(r * 0.31, -r * 0.74); ctx.lineTo(r * 0.79, -r * 0.31); ctx.lineTo(r * 0.57, r * 0.25); ctx.lineTo(r * 0.18, -r * 0.02); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#48b96d';
    ctx.beginPath(); ctx.moveTo(r * 0.55, -r * 0.68); ctx.lineTo(r * 0.84, -r * 0.36); ctx.lineTo(r * 0.62, r * 0.05); ctx.lineTo(r * 0.37, -r * 0.15); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(57,255,136,0.42)';
    for (let i = 0; i < 6; i++) {
      const yy = -r * 0.55 + i * r * 0.18;
      ctx.fillRect(r * 0.34, yy, r * (0.28 + (i % 3) * 0.1), Math.max(0.6, r * 0.018));
    }
    // The faceted field is redrawn as a clean outer ring here. Keeping the
    // centre clear protects the runner's silhouette at favicon scale and
    // avoids the compositing fringes produced by destination-out in some
    // Canvas/SVG exporters.
    ctx.restore();

    // dark inner chamber with a thin phosphor ring
    ctx.fillStyle = '#08120f';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.73, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = C.brass;
    ctx.lineWidth = Math.max(0.8, r * 0.035);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(57,255,136,0.55)';
    ctx.lineWidth = Math.max(0.6, r * 0.018);
    ctx.beginPath(); ctx.arc(0, 0, r * 0.65, 0, Math.PI * 2); ctx.stroke();

    // shoulders / jacket, cut large so the silhouette reads at 16-32 px
    const g = ctx.createLinearGradient(0, -r * 0.12, 0, r * 0.72);
    g.addColorStop(0, C.jacketLight);
    g.addColorStop(0.45, C.jacket);
    g.addColorStop(1, C.jacketDark);
    ctx.beginPath();
    ctx.moveTo(-r * 0.61, r * 0.7);
    ctx.quadraticCurveTo(-r * 0.55, r * 0.08, -r * 0.22, -r * 0.06);
    ctx.lineTo(r * 0.19, -r * 0.07);
    ctx.quadraticCurveTo(r * 0.52, r * 0.03, r * 0.62, r * 0.7);
    ctx.closePath();
    fillStroke(ctx, g, C.outline, r * 0.035);
    // shoulder rim and panel seams
    ctx.strokeStyle = C.jacketRim;
    ctx.lineWidth = Math.max(0.7, r * 0.018);
    ctx.beginPath(); ctx.moveTo(-r * 0.52, r * 0.12); ctx.lineTo(-r * 0.2, -r * 0.02); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r * 0.2, -r * 0.02); ctx.lineTo(r * 0.52, r * 0.13); ctx.stroke();
    // amber signature stripe
    ctx.fillStyle = C.stripe;
    ctx.fillRect(-r * 0.58, r * 0.37, r * 1.16, r * 0.11);
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(-r * 0.52, r * 0.37, r * 1.02, r * 0.028);
    ctx.fillStyle = C.brassDark;
    for (let i = 0; i < 5; i++) ctx.fillRect(-r * 0.46 + i * r * 0.21, r * 0.47, r * 0.1, r * 0.025);
    // zipper and collar
    ctx.fillStyle = C.jacketDark;
    ctx.beginPath();
    ctx.moveTo(-r * 0.21, -r * 0.04);
    ctx.lineTo(0, r * 0.18);
    ctx.lineTo(r * 0.19, -r * 0.05);
    ctx.lineTo(r * 0.08, -r * 0.14);
    ctx.lineTo(-r * 0.09, -r * 0.13);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = C.jacketRim;
    ctx.lineWidth = Math.max(0.7, r * 0.018);
    ctx.beginPath(); ctx.moveTo(0, r * 0.16); ctx.lineTo(0, r * 0.66); ctx.stroke();
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(-r * 0.012, r * 0.18, r * 0.024, r * 0.055);
    // belt and pouches
    ctx.fillStyle = C.outline;
    ctx.fillRect(-r * 0.54, r * 0.58, r * 1.08, r * 0.055);
    ctx.fillStyle = C.brass;
    ctx.fillRect(-r * 0.04, r * 0.57, r * 0.09, r * 0.07);
    ctx.fillStyle = C.jacketDark;
    ctx.fillRect(r * 0.28, r * 0.52, r * 0.18, r * 0.13);
    ctx.fillRect(-r * 0.46, r * 0.52, r * 0.16, r * 0.12);

    // scarf: collar and wind-swept tail to the left
    ctx.fillStyle = C.scarfDark;
    ctx.beginPath();
    ctx.moveTo(-r * 0.15, -r * 0.08);
    ctx.bezierCurveTo(-r * 0.45, -r * 0.24, -r * 0.56, -r * 0.02, -r * 0.8, -r * 0.13);
    ctx.lineTo(-r * 0.66, r * 0.05);
    ctx.bezierCurveTo(-r * 0.44, r * 0.13, -r * 0.36, r * 0.02, -r * 0.12, r * 0.09);
    ctx.closePath();
    fillStroke(ctx, C.scarf, C.outline, r * 0.026);
    ctx.fillStyle = C.scarfLight;
    ctx.beginPath();
    ctx.moveTo(-r * 0.18, -r * 0.03);
    ctx.lineTo(-r * 0.67, -r * 0.08);
    ctx.lineTo(-r * 0.56, r * 0.025);
    ctx.lineTo(-r * 0.15, r * 0.045);
    ctx.closePath(); ctx.fill();
    rr(ctx, -r * 0.18, -r * 0.1, r * 0.38, r * 0.17, r * 0.05);
    fillStroke(ctx, C.scarf, C.outline, r * 0.024);
    ctx.fillStyle = C.brassLight;
    ctx.fillRect(r * 0.1, -r * 0.04, r * 0.07, r * 0.09);

    // neck and head — deliberately oversized for small-icon legibility
    rr(ctx, -r * 0.1, -r * 0.25, r * 0.21, r * 0.2, r * 0.04);
    fillStroke(ctx, C.skinShade, C.outline, r * 0.022);
    ctx.save();
    ctx.translate(r * 0.015, -r * 0.39);
    ctx.scale(r / 45, r / 45);
    const p = poseFor('idle', tick || 30);
    p.blink = 0;
    p.visor = 1.2;
    drawHead(ctx, p, 0, 0, 1.18);
    ctx.restore();

    // pulse blaster held across the lower-right chamber
    ctx.save();
    ctx.translate(r * 0.3, r * 0.38);
    ctx.rotate(-0.18);
    ctx.scale(r / 122, r / 122);
    drawBlaster(ctx, 0, 0, (tick || 0) % 60 < 20 ? 1 : 0, 0);
    ctx.restore();

    // green floor / launch line, echoing the original icon
    ctx.fillStyle = 'rgba(57,255,136,0.9)';
    ctx.fillRect(-r * 0.59, r * 0.65, r * 1.18, Math.max(1, r * 0.038));
    ctx.fillStyle = 'rgba(216,255,234,0.8)';
    ctx.fillRect(-r * 0.3, r * 0.65, r * 0.6, Math.max(0.6, r * 0.014));
    ctx.restore();
    return true;
  }

  function ensureDriver() {
    if (driverRequested) return;
    driverRequested = true;
    if (typeof Image === 'undefined') return;
    try {
      driverImage = new Image();
      driverImage.decoding = 'async';
      driverImage.src = 'assets/driver-sheet.jpg';
    } catch (e) { driverImage = null; }
  }

  function driverFrameReady() {
    return !!(driverImage && driverImage.complete && driverImage.naturalWidth >= 256);
  }

  function drawGoggleCode(ctx, size, intensity, tick, shift) {
    if (intensity <= 0.02) return;
    const lenses = [
      { cx: size * (0.405 + shift), cy: size * 0.258, rx: size * 0.082, ry: size * 0.062, rot: -0.07 },
      { cx: size * (0.595 + shift), cy: size * 0.258, rx: size * 0.082, ry: size * 0.062, rot: 0.07 }
    ];
    const glyphs = '01アイウエオカキクケコサシス:#/\\|=+*<>';
    ctx.save();
    for (let li = 0; li < lenses.length; li++) {
      const ln = lenses[li];
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(ln.cx, ln.cy, ln.rx, ln.ry, ln.rot, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = 'rgba(4,32,20,' + (0.46 * intensity) + ')';
      ctx.fillRect(ln.cx - ln.rx - 2, ln.cy - ln.ry - 2, ln.rx * 2 + 4, ln.ry * 2 + 4);
      ctx.font = 'bold ' + Math.max(5, size * 0.067) + 'px monospace';
      ctx.textAlign = 'center';
      const cols = 5;
      for (let c = 0; c < cols; c++) {
        const x = ln.cx - ln.rx * 0.72 + (c / (cols - 1)) * ln.rx * 1.44;
        const headY = ln.cy - ln.ry + ((tick * 0.045 + li * 7 + c * 3.7) % (ln.ry * 2.5));
        for (let row = 0; row < 4; row++) {
          const gy = headY - row * size * 0.058;
          const idx = Math.abs(Math.floor(tick * 0.18) + li * 11 + c * 3 + row * 7) % glyphs.length;
          ctx.fillStyle = row === 0
            ? 'rgba(216,255,234,' + (0.95 * intensity) + ')'
            : 'rgba(57,255,136,' + ((0.82 - row * 0.18) * intensity) + ')';
          ctx.fillText(glyphs[idx], x, gy);
        }
      }
      ctx.restore();
      const glow = ctx.createRadialGradient(ln.cx, ln.cy, 1, ln.cx, ln.cy, ln.rx * 1.9);
      glow.addColorStop(0, 'rgba(57,255,136,' + (0.28 * intensity) + ')');
      glow.addColorStop(1, 'rgba(57,255,136,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(ln.cx, ln.cy, ln.rx * 1.9, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawPortraitFallback(ctx, tick, size, opts) {
    const p = poseFor('idle', tick);
    p.blink = opts.blink ? 1 : 0;
    if (opts.mood === 'hurt') p.visor = 0.65;
    if (opts.mood === 'dodge' || opts.matrix) { p.visor = 1.35; p.scarf = 2.5; }
    const bg = ctx.createLinearGradient(0, 0, 0, size);
    bg.addColorStop(0, '#102a22');
    bg.addColorStop(1, '#040907');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
    ctx.save();
    ctx.translate(size / 2, size / 2);
    const s = size / 34;
    ctx.scale(s, s);
    rr(ctx, -18, 11, 36, 14, 6);
    const g = ctx.createLinearGradient(0, 10, 0, 25);
    g.addColorStop(0, C.jacketLight);
    g.addColorStop(1, C.jacketDark);
    fillStroke(ctx, g, C.outline, 1.3);
    ctx.fillStyle = C.stripe;
    ctx.fillRect(-17, 19, 34, 2.6);
    ctx.fillStyle = C.scarf;
    ctx.beginPath();
    ctx.moveTo(-10, 9); ctx.lineTo(8, 9); ctx.lineTo(6, 15); ctx.lineTo(-7, 15);
    ctx.closePath(); ctx.fill();
    ctx.translate(0, Math.sin(tick / 60 * 2.4) * 0.6);
    drawHead(ctx, p, 0, 0, 1.05);
    ctx.restore();
  }

  function portrait(ctx, tick, x, y, size, opts) {
    if (!ctx) return false;
    ensureDriver();
    opts = opts || {};
    const t = tick || 0;
    const mood = opts.mood || 'normal';
    let frame = typeof opts.frame === 'number' ? opts.frame : 0;
    if (frame < 0 || frame > 12) frame = 0;

    // The hand-drawn sheet is the source of truth. A procedural portrait is
    // only a first-frame/offline fallback.
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(-size / 2, -size / 2, size, size);
    ctx.clip();
    ctx.translate(-size / 2, -size / 2);

    let spriteDrawn = false;
    if (driverFrameReady()) {
      let dt = (t - portraitState.lastTick) / 60;
      if (!(dt >= 0) || dt > 0.25) dt = 0;
      portraitState.lastTick = t;
      if (frame !== portraitState.frame) {
        portraitState.previous = portraitState.frame;
        portraitState.frame = frame;
        portraitState.blend = frame === 12 ? 1 : 0;
      } else if (portraitState.blend < 1) {
        portraitState.blend = Math.min(1, portraitState.blend + dt * 14);
      }
      const drawFrame = function (idx, alpha) {
        if (alpha <= 0) return;
        ctx.save();
        ctx.globalAlpha = alpha;
        const pad = size * 0.04;
        ctx.drawImage(driverImage, idx * 256, 0, 256, 256,
          -pad, -pad, size + pad * 2, size + pad * 2);
        ctx.restore();
      };
      ctx.fillStyle = '#050a06';
      ctx.fillRect(0, 0, size, size);
      if (portraitState.blend < 1) {
        drawFrame(portraitState.previous, 1);
        drawFrame(portraitState.frame, portraitState.blend);
      } else {
        drawFrame(frame, 1);
      }
      spriteDrawn = true;
    }
    if (!spriteDrawn) drawPortraitFallback(ctx, t, size, opts);

    // Goggle code, restored from VAULT RUNNER 1. Matrix/dodge intensifies it.
    const intensity = Math.max(
      opts.matrix ? 0.95 : 0,
      opts.dodge ? 0.85 : 0,
      mood === 'hurt' ? 0.22 : 0,
      opts.code || 0
    );
    const shift = frame === 3 || frame === 4 ? -0.055 : frame === 5 || frame === 6 ? 0.055 : 0;
    if (intensity > 0.02) drawGoggleCode(ctx, size, intensity, t, shift);

    // Slow-motion cyan cast and a restrained glass reflection.
    if (opts.matrix || opts.dodge) {
      ctx.fillStyle = 'rgba(56,232,255,' + (opts.dodge ? 0.09 : 0.055) + ')';
      ctx.fillRect(0, 0, size, size);
    }
    const glare = ctx.createLinearGradient(0, 0, size, size);
    glare.addColorStop(0, 'rgba(216,255,234,0.08)');
    glare.addColorStop(0.35, 'rgba(216,255,234,0)');
    glare.addColorStop(1, 'rgba(56,232,255,0.04)');
    ctx.fillStyle = glare;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
    return true;
  }

  function build() {
    if (sheet) return sheet;
    if (typeof document === 'undefined' || !document.createElement) return null;
    const names = Object.keys(FRAMES);
    let total = 0;
    for (let i = 0; i < names.length; i++) total += FRAMES[names[i]].list.length;
    const rows = Math.ceil(total / ATLAS_COLS);
    const c = document.createElement('canvas');
    c.width = CELL * ATLAS_COLS;
    c.height = CELL * rows;
    const g = c.getContext('2d');
    if (!g) return null;
    let n = 0;
    names.forEach(function (name) {
      const f = FRAMES[name];
      sheetIndex[name] = [];
      for (let i = 0; i < f.list.length; i++) {
        const col = n % ATLAS_COLS;
        const row = Math.floor(n / ATLAS_COLS);
        g.save();
        g.translate(col * CELL + SPRITE_CENTER_X, row * CELL + SPRITE_GROUND);
        g.scale(SPRITE_SCALE, SPRITE_SCALE);
        g.translate(-50, -SPRITE_WORLD_GROUND);
        drawHero(g, name, (i * 60) / f.fps);
        g.restore();
        sheetIndex[name].push({ col: col, row: row, sample: f.list[i] });
        n++;
      }
    });
    sheet = c;
    return sheet;
  }

  function spriteInfo() {
    let frames = 0;
    const names = Object.keys(FRAMES);
    for (let i = 0; i < names.length; i++) frames += FRAMES[names[i]].list.length;
    return {
      cell: CELL,
      columns: ATLAS_COLS,
      frames: frames,
      built: !!sheet,
      driver: driverFrameReady()
    };
  }

  ensureDriver();

  return {
    CELL: CELL,
    FRAMES: FRAMES,
    build: build,
    draw: draw,
    drawGear: drawGear,
    drawIcon: drawIcon,
    portrait: portrait,
    spriteInfo: spriteInfo,
    preload: ensureDriver
  };
})();