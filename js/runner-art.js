'use strict';

// VAULT RUNNER II: NEON PROTOCOL — shared hero artwork.
//
// The runner is illustrated, not procedural: his poses are drawn frames packed
// into the sheets in assets/ (see scripts/hero-sheet.py), cut from the same
// character design as the launcher icon and the HUD portrait, so the man in the
// menu, in the badge and in gameplay is one person. The old vector rig survives
// only as the emergency path for a browser that never decodes the PNGs -- it is
// never the intended look. There is exactly one driver in the project: the
// bearded veteran from part 1 is gone from the codebase, so no screen can fall
// back to him.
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
    // Young, sun-touched skin. No facial hair: the hero is not the veteran.
    skin: '#d29f74',
    skinLight: '#f0c298',
    skinShade: '#8d5f43',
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

  // ---- illustrated sprite sheets -----------------------------------------
  // The runner is drawn art, packed one animation per sheet: a single row of
  // equal cells. `ground` and `fig` come from scripts/hero-sheet.py and say
  // where his boots sit in a cell and how tall the standing figure is, so a
  // frame can be pinned to the physics body without per-frame guessing.
  //
  // `frame` repeats a frame index when a pose should be held (the shoot and
  // dash poses are single drawings, not loops).
  const SHEETS = {
    idle: { src: 'assets/hero-misc.png?v=73f80da3', cols: 4, cell: 200, ch: 272, ground: 268, fig: 265, frame: 0 },
    run: { src: 'assets/hero-run.png?v=f81128f9', cols: 6, cell: 232, ch: 255, ground: 252, fig: 248 },
    jump: { src: 'assets/hero-air.png?v=a3c5a10c', cols: 4, cell: 208, ch: 263, ground: 259, fig: 255, frame: 0 },
    fall: { src: 'assets/hero-air.png?v=a3c5a10c', cols: 4, cell: 208, ch: 263, ground: 259, fig: 255, frame: 1 },
    shoot: { src: 'assets/hero-air.png?v=a3c5a10c', cols: 4, cell: 208, ch: 263, ground: 259, fig: 255, frame: 3 },
    land: { src: 'assets/hero-misc.png?v=73f80da3', cols: 4, cell: 200, ch: 272, ground: 268, fig: 265, frame: 1 },
    hurt: { src: 'assets/hero-misc.png?v=73f80da3', cols: 4, cell: 200, ch: 272, ground: 268, fig: 265, frame: 2 },
    win: { src: 'assets/hero-misc.png?v=73f80da3', cols: 4, cell: 200, ch: 272, ground: 268, fig: 265, frame: 3 },
    duck: { src: 'assets/hero-act.png?v=06a868c6', cols: 4, cell: 253, ch: 268, ground: 265, fig: 261, frame: 3 },
    dodge: { src: 'assets/hero-act.png?v=06a868c6', cols: 4, cell: 253, ch: 268, ground: 265, fig: 261, frame: 2 }
  };

  // Agent John is the same body, so his sheets are the hero's own cells
  // re-coloured by scripts/agent-sheet.py: identical silhouette, identical
  // timing, and the two can never drift apart. One extra sheet holds the fight
  // poses the runner never uses (a dodge that reads as a dash, a shooting
  // stance for the arena).
  const AGENT_SHEETS = {
    idle: { src: 'assets/john-misc.png?v=dca410c5', cols: 4, cell: 200, ch: 272, ground: 268, fig: 265, frame: 0 },
    run: { src: 'assets/john-run.png?v=90c4cbd2', cols: 6, cell: 232, ch: 255, ground: 252, fig: 248 },
    jump: { src: 'assets/john-air.png?v=e02e63b1', cols: 4, cell: 208, ch: 263, ground: 259, fig: 255, frame: 0 },
    fall: { src: 'assets/john-air.png?v=e02e63b1', cols: 4, cell: 208, ch: 263, ground: 259, fig: 255, frame: 1 },
    shoot: { src: 'assets/john-air.png?v=e02e63b1', cols: 4, cell: 208, ch: 263, ground: 259, fig: 255, frame: 3 },
    land: { src: 'assets/john-misc.png?v=dca410c5', cols: 4, cell: 200, ch: 272, ground: 268, fig: 265, frame: 2 },
    hurt: { src: 'assets/john-misc.png?v=dca410c5', cols: 4, cell: 200, ch: 272, ground: 268, fig: 265, frame: 2 },
    duck: { src: 'assets/john-act.png?v=cd63e869', cols: 4, cell: 253, ch: 268, ground: 265, fig: 261, frame: 3 },
    dodge: { src: 'assets/john-act.png?v=cd63e869', cols: 4, cell: 253, ch: 268, ground: 265, fig: 261, frame: 1 }
  };

  // Enemies are illustrated too, but at a smaller size and with fewer frames
  // than the hero: the drone is a machine, and a machine that loops three
  // drawings reads as a machine. Cells are square and the body is centred,
  // because a floating enemy has no ground line to pin.
  const ENEMY_SHEETS = {
    // v3.3: the hunter was redrawn -- no tripod, a cable tail like the Matrix
    // sentinels, and a smaller body.
    //
    // TWO numbers, and they are not interchangeable -- this is what kept the
    // machine big through three rounds of "make it smaller":
    //   fig  = how tall the machine is INSIDE the cell (measured on the sheet,
    //          88 px of ink in a 128 px cell). drawEnemy divides by it.
    //   size = how tall it is DRAWN in the level. That is the only number the
    //          player ever sees; the runner is 58, so 46 is a machine the height
    //          of his torso, with a ~23 px pod.
    // Passing fig as the drawn height cancels out (k = fig/fig = 1) and draws the
    // sheet at full cell size, which is what was happening.
    sentry: { src: 'assets/sentry.png?v=558669c6', cols: 4, cell: 128, fig: 88, size: 46, fps: 7 },
    // The patrolling guard: an oxblood Fallout mech, drawn on two feet and much
    // heavier than the hunter. Frames 0/1 are a two-step walk, 2 is standing
    // guard (used when it has been knocked back or is turning) and 3 is the hit
    // frame. `size` is the drawn height: 62 px, slightly taller than the runner
    // but nothing like the old 128 px cell -- a guard that blocks the road
    // without blocking the view.
    // `ground` is where the boots sit inside the cell, as a fraction: the packer
    // puts them at the bottom with a 2 px pad, so the drawn figure has to be
    // lifted by (cell - ground*cell - figure) or the guard sinks below the floor.
    walker: { src: 'assets/walker.png?v=7fcb6cfa', cols: 4, cell: 176, fig: 143, size: 62, ground: 174 / 176, fps: 6 },
    // The red flyers: a camera-sentry on a rotor ring, chosen over the Matrix
    // squid because the hunter already owns the "floating thing with a tail"
    // silhouette. Drawn 54 px -- smaller than the guard, bigger than the hunter's
    // body -- so three machines can never be confused for one another.
    drone: { src: 'assets/drone.png?v=be21d024', cols: 4, cell: 160, fig: 130, size: 54, fps: 7 },
    // The shield bearer of the dust. Until v3.7.2 he was a rounded rectangle
    // with a plate on one side, which the player correctly identified as a
    // fridge. Four frames, standing: ground anchor puts the boots on the row.
    // Frames: 0 stand, 1 walk, 2 shield up (the braced pose the bullets bounce
    // off), 3 hurt.
    shielder: { src: 'assets/shielder.png?v=9fcab0ed', cols: 4, cell: 176, fig: 168, size: 62, ground: 174 / 176, fps: 6 },
    // The red hunter of the fury road. It was four points and a dot in code;
    // its shape was always an arrowhead, so the prototype is the HK-Aerial from
    // The Terminator. Three frames: cruise, lunge, knocked aside.
    hound: { src: 'assets/hound.png?v=097e2eb3', cols: 3, cell: 200, ch: 96, fig: 92, size: 30, fps: 8 },
    // --- bosses -----------------------------------------------------------
    // One per level, three poses each (idle / the attack it is known for /
    // damaged), cut by scripts/enemy-sheet.py from one generated sheet. They are
    // the only machines drawn wider than they are tall except the jet, so the
    // interceptor declares its own cell pair. `size` is the drawn height -- the
    // Warden and the Harvester stand head and shoulders over the runner (62),
    // the Interceptor is a low wedge and reads big by LENGTH.
    boss_warden: { src: 'assets/boss-warden.png?v=779f795b', cols: 3, cell: 240, fig: 200, size: 96, fps: 4 },
    boss_harvester: { src: 'assets/boss-harvester.png?v=d25609d1', cols: 3, cell: 240, fig: 168, size: 104, ground: 176 / 240, fps: 4 },
    boss_interceptor: { src: 'assets/boss-interceptor.png?v=a4cebcfc', cols: 3, cell: 300, ch: 176, fig: 100, size: 72, fps: 5 }
  };

  // --- pickups -------------------------------------------------------------
  // Everything the player can touch is illustrated, like the hero and the
  // machines: a procedural polygon in the sector's own palette read as part of
  // the scenery, and loot that looks like the wall is loot nobody picks up.
  // One atlas, one cell size, one shared ground anchor (scripts/loot-sheet.py).
  const LOOT_SHEET = { src: 'assets/loot.png?v=f2a99af3', cell: 96, cols: 11 };
  const LOOT_CELLS = {
    shard: 0,   // scrap money in NEON: broken glass in a brass frame
    cap: 1,     // scrap money in ASH: a bottle cap
    fuel: 2,    // scrap money on the ROAD: a fuel cell
    focus: 3,   // the crystal, cyan
    health: 4,  // medkit canister
    ammo: 5,    // cartridge box
    life: 6,    // a spare body in a tube
    crate_shotgun: 7,   // weapon case, amber chevrons
    crate_rail: 8,      // weapon case, cyan chevrons
    // Opened, emptied case. Two more cells, because a looted case must not be the
    // closed case at low alpha: the ghost of a box you have already opened is
    // indistinguishable from a box you have not.
    case_open_shotgun: 9,
    case_open_rail: 10
  };

  // The weapon case is a WIDE, LOW object (a gun lies inside it), so it cannot
  // be sized like a pickup: drawLoot sizes height, and height alone would make a
  // case as tall as a medkit and half the road long. `drawCase` sizes the WIDTH
  // and inherits the atlas' own ground line, so an open and a closed crate are
  // the same object at two opacities.
  function drawCase(ctx, kind, tick, x, y, wpx, alpha) {
    if (!ctx) return false;
    const idx = LOOT_CELLS[kind];
    if (idx == null) return false;
    const img = images[LOOT_SHEET.src];
    if (!img || !img.complete || !img.naturalWidth) return false;
    const s = LOOT_SHEET.cell;
    const k = wpx / (s * 0.92);
    const dw = s * k;
    const dh = s * k;
    const t = (tick || 0) / 60;
    const bob = Math.sin(t * 1.6) * dh * 0.02;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(x, y + bob);
    ctx.drawImage(img, idx * s, 0, s, s, -dw / 2, -dh, dw, dh);
    ctx.restore();
    return true;
  }


  // Props that are pickups but are not loot cells. Each is its own single-frame
  // sheet, drawn at the same ground line as the loot atlas so they can stand
  // next to each other on the road. `ammo` is the old steel canister, kept only
  // so a cached page cannot ask for a missing image; the pickup draws `shell`.
  const PROP_SHEETS = {
    ammo: { src: 'assets/ammo-box.png?v=1651c49c', cell: 128, cols: 1, ground: 126 / 128 },
    // The boat the run ends on. Not drawn with the loot props: it is big, it is
    // wide, and it sits in the water instead of on a ground line, so its cell is
    // a pair (420 x 176) rather than a square.
    boat: { src: 'assets/boat.png?v=b033761f', cell: 420, ch: 176, cols: 1, ground: 174 / 176 },
    // The checkpoint machine, and the reason it stopped being a line with a dot
    // on top (scripts/enemy-sheet.py, spec `pod`). One sheet, three states in a
    // row: asleep, lit (claimed -- and therefore a shop), and open and empty
    // because the spare body inside it has been taken. The user's own
    // prototype: the hibernation pod from The Matrix.
    pod: { src: 'assets/pod.png?v=dc490a78', cell: 200, ch: 200, cols: 3, ground: 196 / 200 },
    // Shotgun rounds, and the reason the ammo pickup stopped being a steel box
    // with screws on the lid: shells have to look like shells. Two sheets on the
    // same ground line -- one red hull with a brass base, and a belt strip of
    // five. The game picks by sector, the way money does. The strip gets its own
    // wide cell because it is 2:1 landscape; sharing a square cell with the hull
    // would have scaled it down to a sliver.
    shell: { src: 'assets/shell.png?v=d6cb375e', cell: 96, ch: 96, cols: 1, ground: 94 / 96 },
    'shell-belt': { src: 'assets/shell-belt.png?v=90aa986f', cell: 200, ch: 96, cols: 1, ground: 94 / 96 }
  };

  function propReady(kind) {
    const sh = PROP_SHEETS[kind];
    if (!sh) return false;
    const img = images[sh.src];
    return !!(img && img.complete && img.naturalWidth);
  }

  // The canister does not spin like a crystal: it is a heavy box. It breathes --
  // a slow bob and a 4% pulse -- and the six cells inside are what makes it glow.
  function drawProp(ctx, kind, tick, x, y, hpx, alpha, cellIndex) {
    if (!ctx) return false;
    const sh = PROP_SHEETS[kind];
    if (!sh) return false;
    const img = images[sh.src];
    if (!img || !img.complete || !img.naturalWidth) return false;
    const t = (tick || 0) / 60;
    const col = Math.max(0, Math.min((sh.cols || 1) - 1, cellIndex | 0));
    const cellH = sh.ch || sh.cell;
    // hpx is the drawn HEIGHT of the object, so the cell is scaled to keep the
    // art's own ground fraction; without it the prop overshoots and sinks.
    const groundFrac = sh.ground || 0.92;
    const dh = hpx / groundFrac;
    const k = dh / cellH;
    const dw = sh.cell * k;
    const bob = Math.sin(t * 2.0) * hpx * 0.05;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(x, y + bob);
    ctx.drawImage(img, col * sh.cell, 0, sh.cell, cellH, -dw / 2, -dh, dw, dh);
    ctx.restore();
    return true;
  }

  // A pod is a prop with states, so it gets a state argument instead of a bob.
  // `state`: 0 asleep, 1 lit, 2 open and empty. hpx is the drawn height of the
  // capsule, and the capsule stands ON the ground line, so the cell's own ground
  // fraction keeps the base plate on the road.
  function drawPod(ctx, state, tick, x, y, hpx, alpha) {
    if (!ctx) return false;
    const sh = PROP_SHEETS.pod;
    const img = images[sh.src];
    if (!img || !img.complete || !img.naturalWidth) return false;
    const t = (tick || 0) / 60;
    const col = Math.max(0, Math.min(sh.cols - 1, state | 0));
    const groundFrac = sh.ground;
    const dh = hpx / groundFrac;
    const k = dh / sh.ch;
    const dw = sh.cell * k;
    // A lit pod breathes: the fluid is alive in there. Asleep it is still.
    const breathe = col === 1 ? 1 + 0.012 * Math.sin(t * 2.4) : 1;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(x, y);
    ctx.drawImage(img, col * sh.cell, 0, sh.cell, sh.ch,
      -dw / 2, -dh * breathe, dw, dh * breathe);
    ctx.restore();
    return true;
  }

  function lootReady(kind) {
    const img = images[LOOT_SHEET.src];
    return !!(img && img.complete && img.naturalWidth);
  }

  // Bounce and a slow turn, the same body language for every pickup, so the
  // player learns one rule ("it moves, therefore it is mine") instead of five.
  function drawLoot(ctx, kind, tick, x, y, hpx, alpha, opts) {
    if (!ctx) return false;
    const idx = LOOT_CELLS[kind];
    if (idx == null) return false;
    const img = images[LOOT_SHEET.src];
    if (!img || !img.complete || !img.naturalWidth) return false;
    const t = (tick || 0) / 60;
    opts = opts || {};
    const s = LOOT_SHEET.cell;
    const k = hpx / (s * 0.86);
    const dw = s * k;
    const dh = s * k;
    const bob = Math.sin(t * 2.2 + (opts.seed || 0)) * hpx * 0.055;
    const turn = Math.cos(t * 1.7 + (opts.seed || 0));
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // The atlas sits on a shared ground line, so y is where it touches down.
    ctx.translate(x, y + bob);
    // A crystal can turn; a canister only sways. Squashing everything to zero
    // width would read as a glitch, not as a spin.
    const squeeze = 0.55 + 0.45 * Math.abs(turn);
    ctx.scale(squeeze, 1);
    ctx.drawImage(img, idx * s, 0, s, s, -dw / 2, -dh, dw, dh);
    ctx.restore();
    return true;
  }

  let tintCache = Object.create(null);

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

  // Head rig for the VAULT RUNNER II driver: a young runner, clean-shaven,
  // with goggles pushed up on the forehead. The phosphor band appears only
  // when the visor value is raised (focus, matrix dodge, victory), so the
  // character never reads as a masked blob.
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
    ctx.quadraticCurveTo(9.4, -8.6, 9.0, -7.6);         // brow ridge
    ctx.lineTo(10.8, -5.4);                             // bridge of the nose
    ctx.lineTo(12.6, -2.7);                             // nose tip
    ctx.lineTo(10.9, -1.3);                             // under the nose
    ctx.lineTo(11.4, 0.4);                              // philtrum
    ctx.lineTo(10.7, 1.4);                              // upper lip
    ctx.lineTo(11.0, 2.5);                              // lower lip
    ctx.quadraticCurveTo(9.9, 5.8, 7.2, 7.6);           // chin, kept narrow
    ctx.quadraticCurveTo(2.4, 10.8, -3.2, 9.9);         // jawline
    ctx.quadraticCurveTo(-9.0, 8.6, -10.4, 2.0);        // under the ear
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

    // cheekbone plane: lit on top, shaded along the jaw
    ctx.fillStyle = C.skinLight;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.ellipse(2.2, 1.2, 4.6, 2.8, -0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = C.skinShade;
    ctx.beginPath();
    ctx.moveTo(8.0, 0.6);
    ctx.quadraticCurveTo(10.6, 1.4, 9.8, 4.2);
    ctx.quadraticCurveTo(8.0, 6.2, 5.8, 6.6);
    ctx.quadraticCurveTo(7.6, 4.0, 8.0, 0.6);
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
    ctx.moveTo(10.2, -5.0);
    ctx.lineTo(12.4, -2.9);
    ctx.stroke();

    // ---- jaw: clean-shaven, just the shadow the jawbone casts ----
    ctx.fillStyle = C.skinShade;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.moveTo(8.2, 5.0);
    ctx.quadraticCurveTo(7.4, 6.8, 5.4, 7.9);
    ctx.quadraticCurveTo(1.6, 9.6, -3.0, 8.9);
    ctx.quadraticCurveTo(-7.0, 8.0, -8.4, 4.6);
    ctx.quadraticCurveTo(-6.6, 7.0, -2.2, 7.7);
    ctx.quadraticCurveTo(2.6, 8.0, 5.2, 5.8);
    ctx.quadraticCurveTo(7.0, 5.2, 8.2, 5.0);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    // faint chin dimple, so the jaw keeps structure without facial hair
    line(ctx, 2.4, 8.6, 2.6, 9.8, 'rgba(141,95,67,0.35)', 0.5);

    // mouth, sitting clean on the skin, slightly raised at the corner
    ctx.strokeStyle = 'rgba(48,24,18,0.78)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(6.9, 2.7);
    ctx.quadraticCurveTo(9.0, 3.1, 10.6, 2.3);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(141,95,67,0.45)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(7.5, 3.9);
    ctx.quadraticCurveTo(9.0, 4.0, 10.2, 3.5);
    ctx.stroke();
    // a glint on the lower lip
    line(ctx, 8.0, 4.1, 9.2, 3.9, 'rgba(232,180,137,0.5)', 0.6);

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
    // a soft shadow under the brow, not a ledge
    ctx.fillStyle = 'rgba(58,34,24,0.16)';
    ctx.beginPath();
    ctx.ellipse(-1.2, -3.6, 6.0, 1.4, -0.06, 0, Math.PI * 2);
    ctx.fill();
    // near eye: narrow, sun-squinted, deep under the brow
    if (p.blink) {
      line(ctx, 4.2, -3.2, 8.0, -3.0, C.outline, 1.2);
    } else {
      ctx.fillStyle = '#efe3cd';
      ctx.beginPath();
      ctx.ellipse(6.0, -3.2, 1.7, 1.15, -0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#57705a';
      ctx.beginPath();
      ctx.arc(6.5, -3.2, 0.9, 0, Math.PI * 2);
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

  // ---- sheet playback ------------------------------------------------------
  // fps is how fast a looping animation advances; one-shot poses use a single
  // drawing and let the game's state machine decide when to leave them.
  const FPS = { run: 13 };

  function frameAt(anim, tick) {
    const s = SHEETS[anim] || SHEETS.idle;
    if (s.frame != null) return s.frame;
    const fps = FPS[anim] || 10;
    const n = Math.floor(((tick || 0) / 60) * fps);
    return ((n % s.cols) + s.cols) % s.cols;
  }

  // The old vector rig, kept only as the last-resort path for a browser that
  // never decodes the PNGs. It mirrors the same API and the same anchor.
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

  function tintedSheet(img, tint) {
    const key = (img._vrSrc || 'sheet') + '|' + tint;
    if (tintCache[key]) return tintCache[key];
    if (typeof document === 'undefined' || !document.createElement) return img;
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    const g = c.getContext('2d');
    if (!g) return img;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = tint;
    g.fillRect(0, 0, c.width, c.height);
    tintCache[key] = c;
    return c;
  }

  // ctx: 2d context, name: animation, tick: ms-ish clock, x/y: where the body's
  // local (50, 50) sits -- the same contract the vector rig had, so gameplay
  // collision and camera work are untouched. h: height of the drawing, with the
  // boots landing at y + 0.58h exactly as before.
  function draw(ctx, name, tick, x, y, w, h, flip, alpha, tint) {
    if (!ctx) return false;
    const anim = (SHEETS[name] || FRAMES[name]) ? name : 'idle';
    const s = SHEETS[anim] || SHEETS.idle;
    const img = images[s.src];
    const t = tick || 0;
    if (!img || !img.complete || !img.naturalWidth) {
      return drawVector(ctx, anim, t, x, y, w, h, flip, alpha);
    }
    const source = tint ? tintedSheet(img, tint) : img;
    // One drawing height for every state: the figure inside a cell is scaled to
    // h, so the run cycle, the jump and the win pose are the same man at the
    // same size.
    const k = h / s.fig;
    const dw = s.cell * k;
    const dh = s.ch * k;
    // A single drawn pose is enough for most states, but a motionless idle
    // looks like a pasted sticker. A sub-pixel breath keeps him alive without
    // inventing frames the art does not have.
    const breathe = anim === 'idle' ? Math.sin(t / 60 * 2.1) * h * 0.005 : 0;
    const feet = y + h * 0.58 + breathe;
    const idx = frameAt(anim, t);
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (flip) {
      ctx.translate(x, 0);
      ctx.scale(-1, 1);
      ctx.translate(-x, 0);
    }
    ctx.drawImage(source, idx * s.cell, 0, s.cell, s.ch,
      x - dw / 2, feet - s.ground * k, dw, dh);
    ctx.restore();
    return true;
  }

  // Agent John, drawn on the same anchor contract as the hero so a boss body
  // can reuse the physics of any other enemy.
  function drawAgent(ctx, name, tick, x, y, w, h, flip, alpha, tint) {
    if (!ctx) return false;
    const anim = AGENT_SHEETS[name] ? name : 'idle';
    const s = AGENT_SHEETS[anim];
    const img = images[s.src];
    const t = tick || 0;
    if (!img || !img.complete || !img.naturalWidth) return false;
    const source = tint ? tintedSheet(img, tint) : img;
    const k = h / s.fig;
    const dw = s.cell * k;
    const dh = s.ch * k;
    // He breathes on the same clock as the runner, but never blinks.
    const breathe = anim === 'idle' ? Math.sin(t / 60 * 2.1) * h * 0.005 : 0;
    const feet = y + h * 0.58 + breathe;
    const idx = s.frame != null ? s.frame
      : ((Math.floor((t / 60) * (FPS[anim] || 10)) % s.cols) + s.cols) % s.cols;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (flip) {
      ctx.translate(x, 0);
      ctx.scale(-1, 1);
      ctx.translate(-x, 0);
    }
    ctx.drawImage(source, idx * s.cell, 0, s.cell, s.ch,
      x - dw / 2, feet - s.ground * k, dw, dh);
    ctx.restore();
    return true;
  }

  // Enemy sprite. `frame` can be forced (idle / charge / fire / hurt), otherwise
  // the sheet loops on its own clock. Returns false when the sheet is not
  // decoded yet, so the caller can fall back to the vector body instead of
  // drawing nothing.
  function drawEnemy(ctx, kind, tick, x, y, hpx, flip, alpha, frame) {
    if (!ctx) return false;
    const sh = ENEMY_SHEETS[kind];
    if (!sh) return false;
    const img = images[sh.src];
    if (!img || !img.complete || !img.naturalWidth) return false;
    const t = tick || 0;
    // Every sheet so far has square cells, so `ch` used to be `cell`. The flying
    // hunter is a long plate (200 x 96) and cannot be packed into a square
    // without either shrinking it to a sliver or leaving fields that read as a
    // bug, so the height is its own number when the sheet declares one.
    const cellH = sh.ch || sh.cell;
    const k = hpx / sh.fig;
    const dw = sh.cell * k;
    const dh = cellH * k;
    let idx;
    if (frame != null) idx = Math.max(0, Math.min(sh.cols - 1, frame | 0));
    else idx = ((Math.floor((t / 60) * sh.fps) % sh.cols) + sh.cols) % sh.cols;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (flip) {
      ctx.translate(x, 0);
      ctx.scale(-1, 1);
      ctx.translate(-x, 0);
    }
    // A standing machine is anchored by its BOOTS, a hovering one by its centre.
    // The body's bottom edge is y + hpx/2, so the image top has to be that far
    // down from the sprite's own boot line -- computing it from dh (the padded
    // cell) instead of hpx is what put the guard above the floor.
    const top = sh.ground
      ? y + hpx / 2 - sh.ground * cellH * k
      : y - dh / 2;
    ctx.drawImage(img, idx * sh.cell, 0, sh.cell, cellH, x - dw / 2, top, dw, dh);
    ctx.restore();
    return true;
  }

  function enemyReady(kind) {
    const sh = ENEMY_SHEETS[kind];
    if (!sh) return false;
    const img = images[sh.src];
    return !!(img && img.complete && img.naturalWidth);
  }

  function agentReady() {
    const img = images[AGENT_SHEETS.run.src];
    return !!(img && img.complete && img.naturalWidth);
  }

  function drawGear(ctx, cx, cy, r, tick, hero, ringOnly) {
    // The runner always breaks out of the gear: one composition for the menu
    // medallion and the launcher icon. `hero` is kept for API compatibility.
    // ringOnly draws just the brass work (teeth, rim, phosphor ring) so the
    // icon exporter can lay an illustrated driver inside the real gear.
    hero = !ringOnly;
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
    if (ringOnly) {
      // brasswork only: no navy body, no chamber, just the rim so an
      // illustrated driver can be composited inside it
      ctx.strokeStyle = C.brassLight;
      ctx.lineWidth = Math.max(1, r * 0.075);
      ctx.beginPath(); ctx.arc(0, 0, r * 0.975, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#6b4525';
      ctx.lineWidth = Math.max(1, r * 0.03);
      ctx.beginPath(); ctx.arc(0, 0, r * 0.925, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      return true;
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
  // ---- the launcher icon -------------------------------------------------
  // Static by design, like part 1: the hero bursts out of the gear and the
  // picture never moves. The master file is blitted as-is; there is NO vector
  // fallback, because a drawn stand-in used to flash the old look while the
  // PNG decoded. Until the file is ready we show a neutral placeholder.
  function drawIconPlaceholder(ctx, cx, cy, r) {
    ctx.save();
    ctx.strokeStyle = 'rgba(107,69,37,0.55)';
    ctx.lineWidth = Math.max(1, r * 0.09);
    ctx.setLineDash([r * 0.16, r * 0.12]);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawIcon(ctx, cx, cy, r, tick) {
    ensureIcon();
    if (!iconReady()) {
      drawIconPlaceholder(ctx, cx, cy, r);
      return false;
    }
    const d = r * 1.04 / 0.385 * 0.94;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // The file is a rounded square with a dark field. In the menu that field
    // must not read as a pasted rectangle, so the square is clipped to a disc
    // just outside the gear teeth and then feathered into the panel.
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.24, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(iconImage, cx - d / 2, cy - d / 2, d, d);
    ctx.restore();
    const fade = ctx.createRadialGradient(cx, cy, r * 0.92, cx, cy, r * 1.26);
    fade.addColorStop(0, 'rgba(6,14,11,0)');
    fade.addColorStop(0.55, 'rgba(6,14,11,0.55)');
    fade.addColorStop(1, 'rgba(6,14,11,1)');
    ctx.save();
    ctx.fillStyle = fade;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return true;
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

  // Glass treatment over any panel: scanlines were moved into drawGear, so
  // this only keeps the restrained reflection used by the menu medallion.
  function glass(ctx, x, y, size) {
    const glare = ctx.createLinearGradient(x, y, x + size, y + size);
    glare.addColorStop(0, 'rgba(216,255,234,0.08)');
    glare.addColorStop(0.35, 'rgba(216,255,234,0)');
    glare.addColorStop(1, 'rgba(56,232,255,0.04)');
    ctx.fillStyle = glare;
    ctx.fillRect(x, y, size, size);
  }

  // Decode every sheet once, before the first gameplay frame. Each entry is
  // resolved independently, so a slow or blocked file degrades that one state
  // to the vector fallback instead of stopping the game.
  const images = Object.create(null);
  const loaded = Object.create(null);

  function loadSheets() {
    if (typeof Image === 'undefined') return false;
    let ok = true;
    const all = Object.assign({}, SHEETS, prefix(AGENT_SHEETS, 'agent:'), prefix(ENEMY_SHEETS, 'enemy:'),
      prefix(PROP_SHEETS, 'prop:'), { 'loot:atlas': LOOT_SHEET });
    for (const anim in all) {
      const src = all[anim].src;
      if (images[src]) continue;
      try {
        const img = new Image();
        img.decoding = 'async';
        img._vrSrc = src;
        img.onload = function () { loaded[src] = true; };
        img.src = src;
        images[src] = img;
      } catch (e) { ok = false; }
    }
    return ok;
  }

  function prefix(obj, tag) {
    const out = {};
    for (const k in obj) out[tag + k] = obj[k];
    return out;
  }

  // True once at least the run sheet is decoded: gameplay can start drawing him
  // as art instead of the placeholder rig.
  function ready() {
    const img = images[SHEETS.run.src];
    return !!(img && img.complete && img.naturalWidth);
  }

  let iconImage = null;
  let iconRequested = false;

  function ensureIcon() {
    if (iconRequested) return;
    iconRequested = true;
    if (typeof Image === 'undefined') return;
    try {
      iconImage = new Image();
      iconImage.decoding = 'async';
      iconImage.src = 'assets/icon-512.png?v=f2c32e56';
    } catch (e) { iconImage = null; }
  }

  function iconReady() {
    return !!(iconImage && iconImage.complete && iconImage.naturalWidth > 0);
  }

  function spriteInfo() {
    let frames = 0;
    let decoded = 0;
    const sources = {};
    for (const anim in SHEETS) {
      const sh = SHEETS[anim];
      sources[sh.src] = true;
      frames += sh.frame != null ? 1 : sh.cols;
    }
    for (const src in sources) {
      if (images[src] && images[src].complete && images[src].naturalWidth) decoded++;
    }
    return {
      sheets: Object.keys(sources).length,
      decoded: decoded,
      frames: frames,
      cell: SHEETS.run.cell,
      built: ready()
    };
  }

  // ---- live portrait -------------------------------------------------------
  // The illustrated hero from the icon, brought into the UI as a talking head.
  // One transparent PNG is enough for a convincing "alive" read: he breathes,
  // blinks, glances down at the road, and reacts when he takes damage.
  let heroBust = null;
  let heroBustRequested = false;

  function ensureHeroBust() {
    if (heroBustRequested) return;
    heroBustRequested = true;
    if (typeof Image === 'undefined') return;
    try {
      heroBust = new Image();
      heroBust.decoding = 'async';
      heroBust.src = 'assets/hero-bust.png?v=9508968e';
    } catch (e) { heroBust = null; }
  }

  function heroBustReady() {
    return !!(heroBust && heroBust.complete && heroBust.naturalWidth > 0);
  }

  // ctx: 2d context, cx/cy: centre of the head area, size: portrait height,
  // tick: ms-ish clock, opts: { blink, hurt, glance, dim }
  function drawCompanion(ctx, cx, cy, size, tick, opts) {
    ensureHeroBust();
    if (!heroBustReady()) return false;
    opts = opts || {};
    const t = (tick || 0) / 60;
    const aspect = heroBust.naturalHeight / heroBust.naturalWidth;
    const h = size;
    const w = size / aspect;
    const breathe = Math.sin(t * 1.6) * size * 0.006;
    const glance = (opts.glance || 0) * size * 0.012;
    const lean = (opts.hurt ? Math.sin(t * 22) * size * 0.008 : 0);
    ctx.save();
    ctx.translate(cx + glance + lean, cy + breathe);
    // squash a hair on the exhale so the chest reads as breathing
    ctx.scale(1 + breathe / size * 0.5, 1 - breathe / size * 0.5);
    ctx.globalAlpha = opts.dim ? 0.55 : 1;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(heroBust, -w / 2, -h / 2, w, h);
    ctx.restore();

    // ---- eyelids ----
    // The whites and the iris are found from the art's own geometry, so the
    // blink lands on his actual eyes instead of an eyeballed offset.
    const eyeY = cy - h * 0.155 + breathe;
    const eyeDX = w * 0.108;
    const lid = opts.blink || 0;
    if (lid > 0.02) {
      ctx.save();
      ctx.fillStyle = 'rgba(58,32,24,0.92)';
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(cx + glance + sx * eyeDX, eyeY, w * 0.055, h * 0.016 * lid, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // lash line
      ctx.strokeStyle = 'rgba(24,14,10,0.85)';
      ctx.lineWidth = Math.max(1, h * 0.004);
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + glance + sx * eyeDX - w * 0.05, eyeY + h * 0.008 * lid);
        ctx.quadraticCurveTo(cx + glance + sx * eyeDX, eyeY + h * 0.02 * lid, cx + glance + sx * eyeDX + w * 0.05, eyeY + h * 0.006 * lid);
        ctx.stroke();
      }
      ctx.restore();
    }
    // ---- hit flash ----
    if (opts.hurt) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.18 + 0.12 * Math.sin(t * 18);
      ctx.beginPath();
      ctx.ellipse(cx, cy, w * 0.5, h * 0.46, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ff5a4a';
      ctx.fill();
      ctx.restore();
    }
    return true;
  }

  return {
    SHEETS: SHEETS,
    FRAMES: FRAMES,
    build: loadSheets,
    ready: ready,
    draw: draw,
    drawGear: drawGear,
    drawIcon: drawIcon,
    drawCompanion: drawCompanion,
    drawAgent: drawAgent,
    agentReady: agentReady,
    AGENT_SHEETS: AGENT_SHEETS,
    drawEnemy: drawEnemy,
    enemyReady: enemyReady,
    drawLoot: drawLoot,
    lootReady: lootReady,
    LOOT_CELLS: LOOT_CELLS,
    drawProp: drawProp,
    drawCase: drawCase,
    propReady: propReady,
    drawPod: drawPod,
    PROP_SHEETS: PROP_SHEETS,
    ENEMY_SHEETS: ENEMY_SHEETS,
    heroBustReady: heroBustReady,
    iconReady: iconReady,
    preloadIcon: ensureIcon,
    spriteInfo: spriteInfo
  };
})();