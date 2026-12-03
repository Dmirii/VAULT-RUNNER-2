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
    // Worn oxblood leather: the runner's flight jacket.
    leather: '#6d3327',
    leatherLight: '#8f4a34',
    leatherDark: '#381a16',
    leatherEdge: '#a8624a',
    leatherShade: '#4a2119',
    // Ribbed oxide-teal henley under the open jacket.
    shirt: '#33605e',
    shirtLight: '#4a807b',
    shirtDark: '#1c3838',
    // Amber signature stripe on the jacket hem and sleeves.
    stripe: '#ffb84d',
    stripeHot: '#ffe0a3',
    visor: '#39ff88',
    visorDeep: '#0f8f57',
    visorHot: '#d8ffea',
    cyan: '#38e8ff',
    cyanDeep: '#16758d',
    // Weathered skin with a copper-russet beard.
    skin: '#d29f74',
    skinLight: '#f0c298',
    skinShade: '#8d5f43',
    stubble: '#5e4030',
    hair: '#2c1a12',
    hairLight: '#5d3520',
    hairHot: '#8a5225',
    pants: '#38332c',
    pantsLight: '#544a3d',
    pantsDark: '#211d17',
    boot: '#141009',
    bootEdge: '#775f42',
    scarf: '#9d342c',
    scarfDark: '#5c1a18',
    scarfLight: '#d96b4c',
    // Blaster: dark steel with brass furniture and cyan coils.
    blaster: '#3d4a46',
    blasterDark: '#161d1c',
    blasterEdge: '#9fb3ac',
    blasterBrass: '#b98643',
    muzzle: '#c9ffe0',
    steel: '#688078',
    darkSteel: '#263b34',
    // Goggle glass: pale grey-cyan, pitted and dusty.
    lens: '#7c8f8d',
    lensLight: '#b9cdc7'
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
    fillStroke(ctx, front ? C.leatherDark : C.pantsDark, C.outline, 1);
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
    capsule(ctx, arm.sx, arm.sy, arm.kx, arm.ky, front ? 10.6 : 8.4, front ? C.leatherLight : C.leatherDark);
    // upper-arm seam / shoulder reinforcement
    line(ctx, arm.sx + 1, arm.sy + 1, arm.kx, arm.ky, front ? C.leatherEdge : C.leatherShade, 1);
    capsule(ctx, arm.kx, arm.ky, arm.fx, arm.fy, 7, front ? C.leather : C.leatherDark);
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
    fillStroke(ctx, front ? C.leatherShade : C.outlineSoft, C.outline, 1);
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

  // Head rig for the VAULT RUNNER II driver: a weathered wasteland pilot in
  // the spirit of the first game's portrait. Goggles are pushed up on the
  // forehead, the brow is heavy, and the jaw carries a copper beard. The
  // phosphor band appears only when the visor value is raised (focus, matrix
  // dodge, victory), so the character does not read as a masked blob.
  // Head rig for the VAULT RUNNER II driver: a weathered wasteland pilot in
  // the spirit of the first game's portrait. Hard brow, protruding nose,
  // copper beard, goggles pushed up on the forehead. The phosphor band only
  // appears when the visor value is charged (focus, matrix dodge, victory),
  // so the character never reads as a masked blob.
  function drawHead(ctx, p, x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // ---- neck, with the jacket collar shadow on top ----
    rr(ctx, -4.6, 7.5, 9.6, 8.5, 2.4);
    fillStroke(ctx, C.skinShade, C.outline, 1.2);
    ctx.fillStyle = C.skin;
    ctx.fillRect(-2.2, 7.5, 4.8, 4);
    ctx.fillStyle = 'rgba(8,13,24,0.4)';
    ctx.fillRect(-4.6, 9.4, 9.6, 2.4);
    // tendon running into the jaw
    line(ctx, 1.6, 8.2, 2.6, 5.2, 'rgba(141,95,67,0.55)', 0.8);

    // ---- skull + jaw silhouette, three-quarter view facing right ----
    ctx.beginPath();
    ctx.moveTo(-10.0, -7.0);                            // left temple
    ctx.quadraticCurveTo(-4.6, -13.8, 4.4, -12.0);      // forehead
    ctx.lineTo(9.2, -7.4);                              // heavy brow ridge
    ctx.lineTo(11.2, -5.2);                             // bridge of the nose
    ctx.lineTo(14.0, -2.4);                             // nose tip
    ctx.lineTo(11.4, -1.2);                             // under the nose
    ctx.lineTo(12.2, 0.6);                              // philtrum
    ctx.lineTo(11.4, 1.6);                              // upper lip
    ctx.lineTo(11.8, 2.8);                              // lower lip
    ctx.quadraticCurveTo(10.6, 6.6, 7.8, 8.6);          // chin
    ctx.quadraticCurveTo(2.6, 12.4, -3.4, 11.2);        // jawline
    ctx.quadraticCurveTo(-9.6, 9.6, -11.0, 2.0);        // under the ear
    ctx.closePath();
    fillStroke(ctx, C.skin, C.outline, 1.4);

    // far side of the face falls into shadow
    ctx.fillStyle = C.skinShade;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.moveTo(-10.6, -6.4);
    ctx.quadraticCurveTo(-8.4, 0.6, -9.8, 6.4);
    ctx.quadraticCurveTo(-6.4, 10.4, -1.6, 10.6);
    ctx.quadraticCurveTo(-6.2, 4.0, -6.4, -4.0);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;

    // cheekbone plane: lit on top, shaded where the beard starts
    ctx.fillStyle = C.skinLight;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.ellipse(2.2, 1.2, 4.6, 2.8, -0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.62;
    ctx.fillStyle = C.skinShade;
    ctx.beginPath();
    ctx.moveTo(7.6, 0.4);
    ctx.quadraticCurveTo(10.4, 1.4, 9.6, 4.6);
    ctx.quadraticCurveTo(7.6, 6.8, 5.4, 7.0);
    ctx.quadraticCurveTo(7.4, 4.2, 7.6, 0.4);
    ctx.fill();
    ctx.globalAlpha = 1;

    // nose: shadow under the tip and a nostril
    ctx.fillStyle = 'rgba(141,95,67,0.8)';
    ctx.beginPath();
    ctx.moveTo(11.6, -1.0);
    ctx.quadraticCurveTo(13.4, -0.6, 12.6, 0.6);
    ctx.quadraticCurveTo(11.6, 1.0, 11.4, 0.2);
    ctx.fill();
    ctx.fillStyle = 'rgba(72,40,30,0.62)';
    ctx.beginPath();
    ctx.ellipse(12.1, 0.3, 0.9, 0.4, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,180,137,0.7)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(10.4, -5.0);
    ctx.lineTo(13.0, -2.8);
    ctx.stroke();

    // a road scar across the left cheek
    ctx.strokeStyle = 'rgba(196,132,102,0.85)';
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(-3.6, -5.4);
    ctx.quadraticCurveTo(-1.6, -3.4, -2.6, -0.6);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(90,52,38,0.5)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(-3.2, -5.2);
    ctx.quadraticCurveTo(-1.2, -3.2, -2.2, -0.4);
    ctx.stroke();

    // ---- copper beard along the jaw, with hair strokes ----
    ctx.fillStyle = C.stubble;
    ctx.globalAlpha = 0.78;
    ctx.beginPath();
    ctx.moveTo(9.6, 2.2);
    ctx.quadraticCurveTo(9.4, 6.6, 6.6, 9.2);
    ctx.quadraticCurveTo(1.6, 12.6, -3.6, 11.0);
    ctx.quadraticCurveTo(-8.8, 9.2, -10.0, 2.6);
    ctx.quadraticCurveTo(-8.0, 7.6, -2.8, 8.8);
    ctx.quadraticCurveTo(2.4, 9.6, 6.0, 6.2);
    ctx.quadraticCurveTo(8.2, 4.2, 9.6, 2.2);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = C.hairHot;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 0.55;
    for (let i = 0; i < 8; i++) {
      const bx = -8.6 + i * 2.2;
      const by = 8.4 - Math.abs(i - 3.4) * 0.55;
      line(ctx, bx, by, bx + 0.9, by + 2.4 - Math.abs(i - 3) * 0.3, C.hairHot, 0.55);
    }
    ctx.globalAlpha = 1;

    // mouth sits on top of the beard, otherwise the moustache swallows it
    line(ctx, 8.4, 3.2, 11.4, 2.8, 'rgba(48,24,18,0.85)', 0.9);
    line(ctx, 8.8, 4.4, 10.8, 4.0, 'rgba(141,95,67,0.55)', 0.7);
    line(ctx, 10.4, 1.6, 11.0, 2.8, 'rgba(48,24,18,0.55)', 0.6);
    // a glint on the lower lip
    line(ctx, 9.0, 4.6, 10.2, 4.3, 'rgba(232,180,137,0.5)', 0.6);

    // ---- ear with the flight-headset earpiece ----
    ctx.fillStyle = C.skinLight;
    ctx.beginPath();
    ctx.ellipse(-8.6, 0.6, 3.0, 4.1, 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = C.skinShade;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(-8.4, 0.6, 1.6, -0.8, 2.6);
    ctx.stroke();
    ctx.fillStyle = C.darkSteel;
    ctx.beginPath();
    ctx.arc(-9.8, -0.2, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.brass;
    ctx.fillRect(-12.0, -0.8, 2.2, 2.4);
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(-11.5, -0.4, 1.1, 0.8);

    // ---- eyes ----
    // far eye, mostly lost in the shadow of the brow
    if (!p.blink) {
      ctx.fillStyle = '#d8ccb6';
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      ctx.ellipse(-4.0, -2.8, 1.25, 0.72, 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#46543f';
      ctx.beginPath();
      ctx.arc(-3.8, -2.8, 0.52, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(40,24,18,0.55)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(-5.4, -3.3);
      ctx.quadraticCurveTo(-4.0, -3.9, -2.6, -3.2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(40,24,18,0.6)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(-5.4, -3.0);
      ctx.quadraticCurveTo(-4.0, -3.5, -2.6, -2.9);
      ctx.stroke();
    }
    // the brow shelf casts a shadow across both sockets
    ctx.fillStyle = 'rgba(58,34,24,0.22)';
    ctx.beginPath();
    ctx.ellipse(-1.2, -3.4, 6.4, 1.8, -0.06, 0, Math.PI * 2);
    ctx.fill();
    // near eye: narrow, sun-squinted, deep under the brow
    if (p.blink) {
      line(ctx, 4.2, -3.2, 8.0, -3.0, C.outline, 1.2);
    } else {
      ctx.fillStyle = '#efe3cd';
      ctx.beginPath();
      ctx.ellipse(6.0, -3.2, 1.6, 1.0, -0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#57705a';
      ctx.beginPath();
      ctx.arc(6.5, -3.2, 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = C.outline;
      ctx.beginPath();
      ctx.arc(6.7, -3.2, 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.beginPath();
      ctx.arc(6.1, -3.6, 0.26, 0, Math.PI * 2);
      ctx.fill();
      // heavy upper lid and the brow pressing down on it
      ctx.strokeStyle = C.outline;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(4.2, -3.8);
      ctx.quadraticCurveTo(6.2, -4.5, 7.9, -3.4);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(44,26,18,0.9)';
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      ctx.moveTo(3.0, -5.9);
      ctx.quadraticCurveTo(6.0, -6.5, 8.4, -5.6);
      ctx.stroke();
      // crow's feet
      line(ctx, 2.4, -4.6, 1.4, -4.2, 'rgba(141,95,67,0.8)', 0.6);
      line(ctx, 8.2, -2.2, 9.2, -1.8, 'rgba(141,95,67,0.7)', 0.6);
    }

    // sunlit rim along the brow, cheekbone and jaw
    ctx.strokeStyle = 'rgba(232,180,137,0.55)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(6.0, -10.4);
    ctx.lineTo(9.0, -7.6);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(232,180,137,0.42)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(11.6, 0.0);
    ctx.quadraticCurveTo(10.8, 5.2, 7.6, 8.2);
    ctx.stroke();

    // ---- windswept hair ----
    ctx.beginPath();
    ctx.moveTo(-10.6, -2.6);
    ctx.quadraticCurveTo(-13.8, -10.4, -7.2, -14.6);
    ctx.quadraticCurveTo(-3.0, -17.8, 1.6, -15.6);
    ctx.quadraticCurveTo(7.2, -18.6, 9.8, -12.2);
    ctx.quadraticCurveTo(12.4, -9.0, 8.6, -7.2);
    ctx.lineTo(6.0, -10.6);
    ctx.lineTo(3.0, -8.0);
    ctx.lineTo(-1.2, -11.4);
    ctx.lineTo(-4.8, -7.8);
    ctx.lineTo(-8.0, -5.8);
    ctx.closePath();
    fillStroke(ctx, C.hair, C.outline, 1.2);
    ctx.strokeStyle = C.hairLight;
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(-7.0, -12.6); ctx.quadraticCurveTo(-2.0, -15.6, 3.0, -13.8); ctx.stroke();
    ctx.strokeStyle = C.hairHot;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(-5.2, -13.8); ctx.quadraticCurveTo(-1.2, -16.0, 2.0, -14.8); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = C.hairLight;
    ctx.beginPath(); ctx.moveTo(6.2, -14.8); ctx.quadraticCurveTo(9.4, -13.4, 9.8, -10.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-11.4, -6.0); ctx.quadraticCurveTo(-13.0, -9.4, -11.6, -12.4); ctx.stroke();
    // wind-blown tuft, kept inside the hair mass so it never reads as antennae
    ctx.strokeStyle = C.hair;
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-3.0, -15.0); ctx.quadraticCurveTo(-5.6, -17.4, -9.0, -16.4); ctx.stroke();

    // ---- flight goggles pushed up on the forehead ----
    ctx.strokeStyle = C.leatherDark;
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(-11.0, -5.2);
    ctx.quadraticCurveTo(-6.6, -10.8, 1.0, -11.4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(168,98,74,0.5)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-10.2, -6.0);
    ctx.quadraticCurveTo(-6.2, -10.2, 0.6, -10.8);
    ctx.stroke();
    // buckles on the strap
    ctx.fillStyle = C.brass;
    ctx.fillRect(-9.6, -8.2, 1.6, 1.4);
    ctx.fillRect(0.2, -11.2, 1.6, 1.4);
    // two oval lenses, tilted with the head
    for (let i = 0; i < 2; i++) {
      const lx = -4.6 + i * 8.0;
      const ly = -10.4 + i * 1.6;
      const lr = 4.0 - i * 0.3;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(-0.22 + i * 0.06);
      ctx.fillStyle = C.brassDark;
      ctx.strokeStyle = C.outline;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(0, 0, lr, lr * 0.82, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.lens;
      ctx.beginPath(); ctx.ellipse(0, 0.1, lr - 1.0, lr * 0.82 - 0.9, 0, 0, Math.PI * 2); ctx.fill();
      // dusty sky reflection
      ctx.fillStyle = C.lensLight;
      ctx.globalAlpha = 0.55;
      ctx.beginPath(); ctx.ellipse(-0.9, -1.0, lr * 0.55, lr * 0.25, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 0.5;
      ctx.beginPath(); ctx.moveTo(-lr * 0.5, lr * 0.35); ctx.lineTo(lr * 0.45, -lr * 0.3); ctx.stroke();
      ctx.restore();
    }
    // brass bridge between the lenses
    ctx.strokeStyle = C.brass;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-0.8, -9.8);
    ctx.quadraticCurveTo(0.2, -9.2, 1.6, -9.1);
    ctx.stroke();

    // ---- phosphor focus band: only when the visor is charged ----
    if (p.visor > 1.02) {
      const glow = Math.min(1, (p.visor - 1) / 0.3);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = 'rgba(57,255,136,' + (0.45 * glow) + ')';
      ctx.beginPath();
      ctx.moveTo(-6.0, -4.4);
      ctx.quadraticCurveTo(2.4, -6.2, 10.0, -3.2);
      ctx.lineTo(10.2, -1.8);
      ctx.quadraticCurveTo(2.4, -4.0, -5.8, -2.4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(216,255,234,' + (0.85 * glow) + ')';
      ctx.fillRect(-3.8, -3.9, 7.6, 0.8);
      ctx.restore();
      ctx.fillStyle = 'rgba(57,255,136,' + (0.16 * glow) + ')';
      ctx.beginPath();
      ctx.ellipse(-6.4, -0.6, 2.6, 1.3, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawTorso(ctx, p) {
    const crouch = p.crouch;
    const hipY = 61 + crouch * 5;
    const shoulderY = 35 + crouch * 15;
    ctx.save();

    // jacket body: broad shoulders tapering into the waist, so the hero reads
    // as an adult silhouette instead of a child-sized block
    const grad = ctx.createLinearGradient(33, shoulderY, 68, hipY);
    grad.addColorStop(0, C.leatherLight);
    grad.addColorStop(0.42, C.leather);
    grad.addColorStop(0.78, C.leatherShade);
    grad.addColorStop(1, C.leatherDark);
    ctx.beginPath();
    ctx.moveTo(35, shoulderY + 1.5);
    ctx.quadraticCurveTo(42, shoulderY - 5.5, 50, shoulderY - 4.5);
    ctx.quadraticCurveTo(58, shoulderY - 5.5, 64.5, shoulderY + 1.5);
    ctx.quadraticCurveTo(66, shoulderY + 8, 64, hipY - 8);
    ctx.lineTo(62.5, hipY - 3);
    ctx.quadraticCurveTo(58, hipY + 2.6, 50.5, hipY + 1.8);
    ctx.lineTo(38, hipY + 1.8);
    ctx.quadraticCurveTo(33.4, hipY - 1.6, 34.6, hipY - 9);
    ctx.closePath();
    fillStroke(ctx, grad, C.outline, 1.7);
    // weathered leather: creases at the armpit and elbow of the fabric
    ctx.strokeStyle = 'rgba(20,8,6,0.42)';
    ctx.lineWidth = 0.85;
    ctx.beginPath(); ctx.moveTo(37.4, shoulderY + 6); ctx.quadraticCurveTo(40, shoulderY + 10, 39.4, shoulderY + 15); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(62.2, shoulderY + 7); ctx.quadraticCurveTo(60.4, shoulderY + 12, 61, shoulderY + 17); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(44, hipY - 14); ctx.quadraticCurveTo(47, hipY - 11, 46, hipY - 7); ctx.stroke();
    // scuffed highlight along the chest
    ctx.strokeStyle = 'rgba(168,98,74,0.42)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(41, shoulderY + 3.4); ctx.quadraticCurveTo(46, shoulderY + 1.6, 50.6, shoulderY + 2.6); ctx.stroke();

    // ribbed undershirt visible under the open collar
    ctx.fillStyle = C.leatherDark;
    ctx.beginPath();
    ctx.moveTo(45, shoulderY + 1);
    ctx.lineTo(50, shoulderY + 7);
    ctx.lineTo(56, shoulderY + 1);
    ctx.lineTo(54, shoulderY + 10);
    ctx.lineTo(46, shoulderY + 10);
    ctx.closePath();
    ctx.fill();
    for (let i = 0; i < 3; i++) {
      line(ctx, 47 + i * 2.4, shoulderY + 5, 47 + i * 2.4, shoulderY + 10, C.leatherEdge, 0.6);
    }

    // shoulder yoke / collar
    ctx.fillStyle = C.leatherDark;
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
    ctx.strokeStyle = C.leatherEdge;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(41, shoulderY + 1); ctx.lineTo(47, shoulderY - 2); ctx.stroke();
    line(ctx, 55, shoulderY - 2, 60, shoulderY + 1, C.brassDark, 1);

    // panel seams, zipper and pull
    ctx.strokeStyle = 'rgba(8,13,24,0.55)';
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(41, shoulderY + 9); ctx.lineTo(40, hipY - 4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(59, shoulderY + 10); ctx.lineTo(60, hipY - 5); ctx.stroke();
    ctx.strokeStyle = C.leatherEdge;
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
    ctx.fillRect(36, 52 + crouch * 5, 29, 3.4);
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(37, 52 + crouch * 5, 26, 0.9);
    ctx.fillStyle = C.brassDark;
    for (let i = 0; i < 7; i++) ctx.fillRect(38 + i * 4, 55 + crouch * 5, 2, 0.7);

    // belt / pouches
    ctx.fillStyle = C.outline;
    ctx.fillRect(37, hipY - 3, 27, 3);
    ctx.fillStyle = C.brass;
    ctx.fillRect(48.5, hipY - 2.7, 4.4, 2.4);
    ctx.fillStyle = C.stripeHot;
    ctx.fillRect(49.4, hipY - 2.2, 2.2, 1.1);
    rr(ctx, 55.5, hipY - 6.5, 8.5, 7.5, 1.5);
    fillStroke(ctx, C.leatherDark, C.leatherEdge, 0.8);
    ctx.fillStyle = C.stripe;
    ctx.fillRect(57.5, hipY - 4, 3.2, 2);
    rr(ctx, 35.5, hipY - 6.5, 7.5, 7.5, 1.4);
    fillStroke(ctx, C.leatherShade, C.brassDark, 0.8);

    // warm rim light on the right edge, then the cold neon kicker behind
    ctx.strokeStyle = 'rgba(255,184,77,0.5)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(61.4, shoulderY + 3); ctx.lineTo(62.4, hipY - 5); ctx.stroke();
    ctx.strokeStyle = 'rgba(57,255,136,0.13)';
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(63.6, shoulderY + 8); ctx.lineTo(64.2, hipY - 9); ctx.stroke();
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
    const backArm = armRig(40.5, shoulderY + 5, p.armB, p.elbowB);
    backArm.sx = 40.5; backArm.sy = shoulderY + 5;
    const frontArm = armRig(59, shoulderY + 4, p.armF, p.elbowF);
    frontArm.sx = 59; frontArm.sy = shoulderY + 4;
    drawArm(ctx, backArm, false);
    drawArm(ctx, frontArm, true);

    drawTorso(ctx, p);
    drawBlaster(ctx, frontArm.hx, frontArm.hy, p.muzzle, frontArm.angle);
    drawHead(ctx, p, 50.5, shoulderY - 11.5, 0.9);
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

    // ---- the runner bursting out of the gear ----
    // A phosphor glow behind the figure separates the leather silhouette from
    // the dark chamber, and keeps the hero visible at 16 px.
    const glow = ctx.createRadialGradient(r * 0.04, r * 0.08, r * 0.05, r * 0.04, r * 0.08, r * 0.72);
    glow.addColorStop(0, 'rgba(57,255,136,0.32)');
    glow.addColorStop(0.55, 'rgba(57,255,136,0.1)');
    glow.addColorStop(1, 'rgba(57,255,136,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.fill();

    // speed arcs behind him, drawn before the figure so they read as motion
    ctx.save();
    ctx.strokeStyle = 'rgba(255,184,77,0.5)';
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const y = -r * 0.22 + i * r * 0.2;
      const len = r * (0.42 - i * 0.06);
      ctx.lineWidth = Math.max(0.7, r * (0.035 - i * 0.005));
      ctx.globalAlpha = 0.75 - i * 0.15;
      ctx.beginPath();
      ctx.moveTo(-r * 0.08 - len, y);
      ctx.lineTo(-r * 0.1, y - r * 0.02);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // exhaust sparks off the boots
    ctx.fillStyle = 'rgba(57,255,136,0.55)';
    for (let i = 0; i < 5; i++) {
      const bx = -r * 0.3 - i * r * 0.11;
      const by = r * 0.56 - (i % 2) * r * 0.05;
      ctx.fillRect(bx, by, r * (0.09 + (i % 3) * 0.03), Math.max(0.7, r * 0.022));
    }
    ctx.restore();

    // the hero himself: same rig as gameplay, so the icon cannot drift from
    // the sprite. Feet land on the launch line; the scarf and blaster are
    // allowed to break past the rim, which sells the "bursting out" idea.
    ctx.save();
    ctx.translate(r * 0.02, -r * 0.30);
    draw(ctx, 'run', (tick || 0) + 8, 0, 0, r * 1.46, r * 1.46, false, 1);
    ctx.restore();

    // The front half of the rim is redrawn over the figure. That single
    // overlap is what reads as "emerging from the gear" instead of "sticker on
    // a circle", and it keeps his boots from floating over the brass.
    ctx.save();
    ctx.lineCap = 'butt';
    const a0 = Math.PI * 0.18;
    const a1 = Math.PI * 0.82;
    ctx.strokeStyle = '#6b4525';
    ctx.lineWidth = r * 0.17;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.955, a0, a1); ctx.stroke();
    ctx.strokeStyle = C.brass;
    ctx.lineWidth = r * 0.055;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.955, a0, a1); ctx.stroke();
    ctx.strokeStyle = '#8a5a24';
    ctx.lineWidth = r * 0.085;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.855, a0, a1); ctx.stroke();
    // phosphor spill where the chamber light hits his legs
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(57,255,136,0.14)';
    ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath(); ctx.arc(0, 0, r * 0.73, a0, Math.PI); ctx.stroke();
    ctx.restore();

    // green floor / launch line, echoing the original icon
    ctx.fillStyle = 'rgba(57,255,136,0.9)';
    ctx.fillRect(-r * 0.6, r * 0.64, r * 1.2, Math.max(1, r * 0.038));
    ctx.fillStyle = 'rgba(216,255,234,0.85)';
    ctx.fillRect(-r * 0.16, r * 0.64, r * 0.66, Math.max(0.6, r * 0.014));
    // dust kicked up where he breaks the line
    ctx.fillStyle = 'rgba(255,184,77,0.35)';
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(-r * 0.62 + i * r * 0.09, r * 0.6 - (i % 2) * r * 0.05, r * 0.07, Math.max(0.6, r * 0.018));
    }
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
    // Head and shoulders framed for a square: the face sits slightly above
    // centre, shoulders fill the bottom edge, nothing is cropped.
    ctx.translate(0, 4.6 + Math.sin((tick / 60) * 2.4) * 0.45);
    rr(ctx, -19, 6.4, 38, 16, 6);
    const g = ctx.createLinearGradient(0, 6, 0, 23);
    g.addColorStop(0, C.leatherLight);
    g.addColorStop(1, C.leatherDark);
    fillStroke(ctx, g, C.outline, 1.4);
    // open jacket over the teal henley
    ctx.fillStyle = C.shirt;
    ctx.beginPath();
    ctx.moveTo(-4.6, 7.2); ctx.lineTo(4.2, 7.2); ctx.lineTo(3.4, 19); ctx.lineTo(-3.8, 19);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = C.stripe;
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(-17.4, 17.4); ctx.lineTo(17.4, 17.4); ctx.stroke();
    ctx.strokeStyle = C.stripeHot;
    ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(-17.4, 16.6); ctx.lineTo(17.4, 16.6); ctx.stroke();
    // collar of the scarf, tucked under the jaw
    ctx.fillStyle = C.scarf;
    ctx.beginPath();
    ctx.moveTo(-8.4, 5.0); ctx.lineTo(6.6, 5.0); ctx.lineTo(5.4, 9.6); ctx.lineTo(-6.4, 9.6);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.scarfLight;
    ctx.fillRect(-6.6, 5.8, 10.6, 0.9);
    // zipper pull
    ctx.fillStyle = C.brass;
    ctx.fillRect(-0.7, 9.4, 1.6, 2.6);
    drawHead(ctx, p, 0, -1.1, 0.56);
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