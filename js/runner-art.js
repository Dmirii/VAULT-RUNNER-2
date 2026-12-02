'use strict';

// VAULT RUNNER: NEON PROTOCOL — articulated vector hero.
// One runner design is shared by gameplay, menu medallion, CABIN CAM,
// dodge afterimages and the Vault-gear icon. Limbs are posed by a small
// procedural rig, so every state stays smooth at any resolution.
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

  const C = {
    outline: '#0a120d',
    jacket: '#214531',
    jacketLight: '#356548',
    jacketDark: '#12291c',
    jacketRim: '#5b8a64',
    stripe: '#ffb84d',
    stripeHot: '#ffe0a3',
    visor: '#39ff88',
    visorDeep: '#0f8f57',
    visorHot: '#d8ffea',
    skin: '#d69a70',
    skinLight: '#efba8d',
    skinShade: '#966044',
    hair: '#241914',
    hairLight: '#433027',
    pants: '#2c3c33',
    pantsLight: '#435a4b',
    pantsDark: '#18251e',
    boot: '#121914',
    bootEdge: '#637665',
    scarf: '#b83a36',
    scarfDark: '#7f2428',
    scarfLight: '#f06a55',
    blaster: '#344b3e',
    blasterDark: '#17261d',
    blasterEdge: '#91ad9b',
    muzzle: '#c9ffe0'
  };

  let sheet = null;
  let sheetIndex = {};

  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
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

  function capsule(ctx, x1, y1, x2, y2, width, color) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = C.outline;
    ctx.lineWidth = width + 2.4;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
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
    ctx.fillStyle = C.scarfDark;
    ctx.strokeStyle = C.outline;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(44, 34);
    ctx.bezierCurveTo(35, 31 - p.scarf, 27, 34 + wave, 15, 29 + wave * 0.6);
    ctx.lineTo(9, 33 + wave2);
    ctx.bezierCurveTo(22, 39 + wave2 * 0.4, 32, 38, 44, 39);
    ctx.closePath();
    fillStroke(ctx, C.scarf, C.outline, 1.2);
    ctx.fillStyle = C.scarfLight;
    ctx.beginPath();
    ctx.moveTo(40, 35);
    ctx.bezierCurveTo(30, 34, 24, 36 + wave * 0.5, 14, 32 + wave * 0.4);
    ctx.lineTo(17, 35 + wave2 * 0.3);
    ctx.bezierCurveTo(26, 38, 33, 38, 41, 38);
    ctx.closePath();
    ctx.fill();
    // neck wrap
    rr(ctx, 42, 32, 13, 7, 3);
    fillStroke(ctx, C.scarf, C.outline, 1.2);
    ctx.fillStyle = C.scarfLight;
    ctx.fillRect(44, 33, 8, 1.5);
  }

  function drawLeg(ctx, x, y, thigh, knee, front, crouch) {
    const a1 = Math.PI / 2 - thigh;
    const a2 = knee;
    const j = joint(x, y, a1, 18, a2, 18);
    const thighColor = front ? C.pantsLight : C.pants;
    capsule(ctx, x, y, j.kx, j.ky, front ? 11 : 10, thighColor);
    capsule(ctx, j.kx, j.ky, j.fx, j.fy, 8.5, front ? C.pants : C.pantsDark);
    // knee pad
    ctx.fillStyle = C.pantsLight;
    ctx.beginPath(); ctx.arc(j.kx, j.ky, 4.2, 0, Math.PI * 2); ctx.fill();
    // boot aligned to shin
    const ang = a1 + a2;
    ctx.save();
    ctx.translate(j.fx, j.fy);
    ctx.rotate(ang);
    rr(ctx, -5, -3, 15, 8, 3);
    fillStroke(ctx, C.boot, C.outline, 1.4);
    ctx.fillStyle = C.bootEdge;
    ctx.fillRect(1, 3.5, 10, 1.6);
    ctx.fillStyle = '#26372b';
    ctx.fillRect(6, -2, 4, 2);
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
    capsule(ctx, arm.kx, arm.ky, arm.fx, arm.fy, 7, front ? C.jacket : C.jacketDark);
    // cuff and glove stay connected to the wrist
    ctx.fillStyle = C.stripe;
    ctx.beginPath(); ctx.arc(arm.fx, arm.fy, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.skin;
    ctx.strokeStyle = C.outline;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(arm.hx, arm.hy, 3.5, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }

  function drawHead(ctx, p, x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    // neck
    rr(ctx, -4, 8, 9, 7, 2);
    fillStroke(ctx, C.skinShade, C.outline, 1.2);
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
    // cheek shade
    ctx.fillStyle = C.skinShade;
    ctx.beginPath();
    ctx.moveTo(5, 1);
    ctx.quadraticCurveTo(11, 1, 10, 6);
    ctx.quadraticCurveTo(7, 10, 2, 10);
    ctx.quadraticCurveTo(7, 6, 5, 1);
    ctx.fill();
    // ear
    ctx.fillStyle = C.skinLight;
    ctx.beginPath(); ctx.ellipse(-8, 0, 3.2, 4.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = C.skinShade; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(-8, 0, 1.7, 0, Math.PI * 2); ctx.stroke();
    // hair mass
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
    // visor band
    if (p.blink) {
      ctx.strokeStyle = C.visorDeep;
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(-5, -3); ctx.quadraticCurveTo(3, -5, 12, -3); ctx.stroke();
    } else {
      const grad = ctx.createLinearGradient(-5, -6, 12, 0);
      grad.addColorStop(0, C.visorDeep);
      grad.addColorStop(0.45, C.visor);
      grad.addColorStop(1, C.visorHot);
      ctx.fillStyle = grad;
      ctx.strokeStyle = C.outline;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-6, -6);
      ctx.quadraticCurveTo(3, -9, 12, -5);
      ctx.lineTo(13, -1);
      ctx.quadraticCurveTo(3, -3, -6, -2);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      // visor glow / scan line
      ctx.fillStyle = 'rgba(216,255,234,' + (0.65 * p.visor) + ')';
      ctx.fillRect(-2, -5.5, 8, 1.1);
      ctx.fillStyle = 'rgba(57,255,136,' + (0.22 * p.visor) + ')';
      ctx.fillRect(-5, -1.5, 17, 1);
    }
    // mouth
    ctx.strokeStyle = C.skinShade;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(5, 6); ctx.quadraticCurveTo(8, 7, 10, 5.5); ctx.stroke();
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

    // zipper
    ctx.strokeStyle = C.jacketRim;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(50, shoulderY + 3); ctx.lineTo(50, hipY - 1); ctx.stroke();
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(49.4, shoulderY + 8, 1.2, 2);

    // amber signature stripe
    ctx.fillStyle = C.stripe;
    ctx.fillRect(38, 52 + crouch * 5, 25, 3.4);
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(39, 52 + crouch * 5, 22, 0.9);

    // belt / pouches
    ctx.fillStyle = C.outline;
    ctx.fillRect(39, hipY - 3, 23, 3);
    rr(ctx, 53, hipY - 5, 8, 6, 1.5);
    fillStroke(ctx, C.jacketDark, C.jacketRim, 0.8);
    ctx.fillStyle = C.stripe;
    ctx.fillRect(55, hipY - 3, 3, 2);

    // rim light on right edge
    ctx.strokeStyle = 'rgba(130,190,145,0.5)';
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
    // barrel
    rr(ctx, 15, -2.6, 11, 4.5, 1.4);
    fillStroke(ctx, C.blasterEdge, C.outline, 1);
    ctx.fillStyle = C.blasterDark;
    ctx.fillRect(23, -1.7, 5, 2.4);
    // sight / energy cell
    ctx.fillStyle = C.visor;
    ctx.fillRect(4, -5.5, 6, 1.8);
    ctx.fillStyle = C.visorHot;
    ctx.fillRect(5, -5.5, 3, 0.8);
    // grip
    ctx.save();
    ctx.translate(4, 4);
    ctx.rotate(0.25);
    rr(ctx, -2, 0, 5, 9, 1.5);
    fillStroke(ctx, C.blasterDark, C.outline, 1);
    ctx.restore();
    if (muzzle) {
      ctx.fillStyle = C.muzzle;
      ctx.beginPath();
      ctx.moveTo(28, -3.5);
      ctx.lineTo(38, 0);
      ctx.lineTo(28, 3.5);
      ctx.lineTo(30, 0);
      ctx.closePath();
      ctx.fill();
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
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(50, 108, 24 - crouch * 4, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(57,255,136,0.08)';
    ctx.beginPath();
    ctx.ellipse(51, 108, 16 - crouch * 3, 2.4, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(0, bob);
    // Legs stay planted on the ground plane while the torso, head and
    // weapon lean into the pose around the hip joint.
    drawLeg(ctx, 46, hipY + 1, p.thighB, p.kneeB, false, crouch);
    drawLeg(ctx, 55, hipY + 2, p.thighF, p.kneeF, true, crouch);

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

    // Re-seat the shoulders under the jacket yoke, then show the weapon.
    drawTorso(ctx, p);
    drawBlaster(ctx, frontArm.hx, frontArm.hy, p.muzzle, frontArm.angle);
    drawHead(ctx, p, 50, shoulderY - 11, 0.9);
    ctx.restore();
    ctx.restore();
  }

  function draw(ctx, name, tick, x, y, w, h, flip, alpha) {
    if (!ctx) return false;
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

  function drawGear(ctx, cx, cy, r, tick, hero) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#5b4d3f';
    ctx.strokeStyle = '#b98643';
    ctx.lineWidth = Math.max(1, r * 0.035);
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate(i * Math.PI / 4);
      rr(ctx, -r * 0.13, -r * 1.08, r * 0.26, r * 0.24, r * 0.04);
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#181c1a';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#b98643';
    ctx.lineWidth = Math.max(1, r * 0.07);
    ctx.stroke();
    ctx.fillStyle = '#0b100d';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(57,255,136,0.42)';
    ctx.lineWidth = Math.max(1, r * 0.025);
    ctx.stroke();
    ctx.fillStyle = 'rgba(57,255,136,0.8)';
    ctx.fillRect(-r * 0.55, r * 0.62, r * 1.1, Math.max(1, r * 0.035));
    if (hero) {
      ctx.save();
      ctx.translate(r * 0.25, -r * 0.2);
      // At icon scale the runner must read as a character, not a speck:
      // the figure breaks the upper-right arc and lands on the green floor.
      draw(ctx, 'run', tick, 0, 0, r * 1.55, r * 1.55, false, 1);
      ctx.restore();
      // dust streaks kicked back by the runner's boots
      ctx.fillStyle = 'rgba(255,184,77,0.28)';
      for (let i = 0; i < 5; i++) {
        const dx = -r * 0.18 - i * r * 0.17;
        const yy = r * 0.58 + ((i * 7 + Math.floor(tick / 6)) % 6) * r * 0.012;
        ctx.fillRect(dx, yy, r * 0.12, Math.max(1, r * 0.035));
      }
    }
    ctx.restore();
    return true;
  }

  // Icon-scale composition: the Vault gear from VAULT RUNNER 1 with a
  // close, chest-up version of the same runner. It stays readable at
  // 16-64 px where a full running figure would become visual noise.
  function drawIcon(ctx, cx, cy, r, tick) {
    ctx.save();
    ctx.translate(cx, cy);
    // eight gear teeth
    ctx.fillStyle = '#5b4d3f';
    ctx.strokeStyle = '#b98643';
    ctx.lineWidth = Math.max(1, r * 0.035);
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate(i * Math.PI / 4);
      rr(ctx, -r * 0.14, -r * 1.08, r * 0.28, r * 0.24, r * 0.04);
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#181c1a';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#b98643';
    ctx.lineWidth = Math.max(1, r * 0.065);
    ctx.stroke();
    ctx.fillStyle = '#0b100d';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.76, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(57,255,136,0.42)';
    ctx.lineWidth = Math.max(1, r * 0.022);
    ctx.stroke();

    // Bust composition stays inside the inner chamber, leaving the
    // visor, blaster and scarf to define the "bursting out" silhouette.

    // shoulders / jacket
    const g = ctx.createLinearGradient(0, -r * 0.15, 0, r * 0.72);
    g.addColorStop(0, C.jacketLight);
    g.addColorStop(0.45, C.jacket);
    g.addColorStop(1, C.jacketDark);
    ctx.beginPath();
    ctx.moveTo(-r * 0.58, r * 0.68);
    ctx.quadraticCurveTo(-r * 0.52, r * 0.06, -r * 0.2, -r * 0.05);
    ctx.lineTo(r * 0.18, -r * 0.06);
    ctx.quadraticCurveTo(r * 0.5, r * 0.04, r * 0.59, r * 0.68);
    ctx.closePath();
    fillStroke(ctx, g, C.outline, r * 0.035);

    // amber signature stripe
    ctx.fillStyle = C.stripe;
    ctx.fillRect(-r * 0.55, r * 0.35, r * 1.08, r * 0.1);
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(-r * 0.51, r * 0.35, r * 0.95, r * 0.025);
    // zipper and collar
    ctx.fillStyle = C.jacketDark;
    ctx.beginPath();
    ctx.moveTo(-r * 0.2, -r * 0.03);
    ctx.lineTo(0, r * 0.17);
    ctx.lineTo(r * 0.18, -r * 0.04);
    ctx.lineTo(r * 0.08, -r * 0.13);
    ctx.lineTo(-r * 0.09, -r * 0.12);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = C.jacketRim;
    ctx.lineWidth = Math.max(1, r * 0.018);
    ctx.beginPath(); ctx.moveTo(0, r * 0.15); ctx.lineTo(0, r * 0.64); ctx.stroke();
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(-r * 0.012, r * 0.17, r * 0.024, r * 0.05);

    // scarf: collar and wind-swept tail to the left
    ctx.fillStyle = C.scarfDark;
    ctx.beginPath();
    ctx.moveTo(-r * 0.15, -r * 0.07);
    ctx.bezierCurveTo(-r * 0.45, -r * 0.22, -r * 0.55, -r * 0.02, -r * 0.78, -r * 0.12);
    ctx.lineTo(-r * 0.65, r * 0.04);
    ctx.bezierCurveTo(-r * 0.44, r * 0.12, -r * 0.36, r * 0.02, -r * 0.12, r * 0.08);
    ctx.closePath();
    fillStroke(ctx, C.scarf, C.outline, r * 0.026);
    ctx.fillStyle = C.scarfLight;
    ctx.beginPath();
    ctx.moveTo(-r * 0.18, -r * 0.03);
    ctx.lineTo(-r * 0.66, -r * 0.07);
    ctx.lineTo(-r * 0.56, r * 0.02);
    ctx.lineTo(-r * 0.15, r * 0.04);
    ctx.closePath(); ctx.fill();
    rr(ctx, -r * 0.18, -r * 0.09, r * 0.37, r * 0.16, r * 0.05);
    fillStroke(ctx, C.scarf, C.outline, r * 0.024);

    // neck and head, large enough to read at favicon scale
    rr(ctx, -r * 0.09, -r * 0.23, r * 0.19, r * 0.19, r * 0.04);
    fillStroke(ctx, C.skinShade, C.outline, r * 0.022);
    ctx.save();
    ctx.translate(r * 0.015, -r * 0.37);
    ctx.scale(r / 50, r / 50);
    const p = poseFor('idle', tick || 30);
    p.blink = 0;
    p.visor = 1.15;
    drawHead(ctx, p, 0, 0, 1.12);
    ctx.restore();

    // Pulse blaster held across the lower-right chamber. It is scaled
    // down with the bust so it does not overpower the visor at icon size.
    ctx.save();
    ctx.translate(r * 0.28, r * 0.36);
    ctx.rotate(-0.18);
    ctx.scale(r / 132, r / 132);
    drawBlaster(ctx, 0, 0, (tick || 0) % 60 < 20 ? 1 : 0, 0);
    ctx.restore();

    // green floor/launch line, echoing the original icon
    ctx.fillStyle = 'rgba(57,255,136,0.85)';
    ctx.fillRect(-r * 0.58, r * 0.63, r * 1.16, Math.max(1, r * 0.035));
    ctx.restore();
    return true;
  }

  function portrait(ctx, tick, x, y, size, opts) {
    const blink = opts && opts.blink;
    const mood = (opts && opts.mood) || 'normal';
    const pose = (opts && opts.pose) || 0;
    const p = poseFor('idle', tick);
    p.blink = blink ? 1 : 0;
    if (mood === 'hurt') p.visor = 0.65;
    if (mood === 'dodge') { p.visor = 1.35; p.scarf = 2.5; }
    ctx.save();
    ctx.translate(x, y);
    const s = size / 34;
    ctx.scale(s, s);
    // shoulders
    rr(ctx, -18, 11, 36, 14, 6);
    const g = ctx.createLinearGradient(0, 10, 0, 25);
    g.addColorStop(0, C.jacketLight);
    g.addColorStop(1, C.jacketDark);
    fillStroke(ctx, g, C.outline, 1.3);
    ctx.fillStyle = C.stripe;
    ctx.fillRect(-17, 19, 34, 2.6);
    ctx.fillStyle = C.scarf;
    ctx.beginPath();
    ctx.moveTo(-10, 9);
    ctx.lineTo(8, 9);
    ctx.lineTo(6, 15);
    ctx.lineTo(-7, 15);
    ctx.closePath();
    ctx.fill();
    // bust bob
    ctx.translate(0, Math.sin(tick / 60 * 2.4) * 0.6 + (pose % 2 ? 0.3 : 0));
    drawHead(ctx, p, 0, 0, 1.05);
    ctx.restore();
    return true;
  }

  function build() {
    if (sheet) return sheet;
    if (typeof document === 'undefined' || !document.createElement) return null;
    const names = Object.keys(FRAMES);
    const c = document.createElement('canvas');
    c.width = 128 * names.length;
    c.height = 128;
    const g = c.getContext('2d');
    if (!g) return null;
    names.forEach(function (name, i) {
      g.save();
      g.translate(i * 128 + 64, 64);
      const s = 1.18;
      g.scale(s, s);
      g.translate(-50, -50);
      drawHero(g, name, i * 9 + 4);
      g.restore();
      sheetIndex[name] = i;
    });
    sheet = c;
    return sheet;
  }

  return {
    CELL: 128,
    FRAMES: FRAMES,
    build: build,
    draw: draw,
    drawGear: drawGear,
    drawIcon: drawIcon,
    portrait: portrait
  };
})();
