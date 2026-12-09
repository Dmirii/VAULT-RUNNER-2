'use strict';

// VAULT RUNNER II: NEON PROTOCOL — side-scrolling 2.5D platformer world.
// Tile-based level with a visual depth lane for Matrix dodges.
window.VRWorld = (function () {
  const TILE = 48;
  const ROWS = 13;
  const GROUND_ROW = 10;
  const GRAVITY = 2600;
  // --- the run is three levels ---------------------------------------------
  // It used to be ONE 236-tile road that called itself three sectors: the
  // opening card, the music and the palette all changed at a border, but the
  // level, the clock and the ending never did -- you crossed all three sectors
  // and then reached the boat once. Now a sector IS a level: its own road, its
  // own fights, its own boss, the shop at the end of it, and the boat only at
  // the end of the last one. 190 tiles of road is ~9100 px: a bit shorter than
  // the old full run, so three of them make a game the length of three runs.
  const LEVEL_TILES = 190;
  const LEVELS = 3;
  const LEVEL_WIDTH_TILES = LEVEL_TILES * LEVELS;  // the three roads laid end to end

  // Three atmospheric sectors inside part II: Matrix ruins, Fallout wasteland,
  // Mad Max fury road. They are not gases and not parts -- the whole part is
  // already one gas (see PARTS below), and a sector named after a second gas
  // read as if the game changed chapters three times on one road.
  const SECTORS = [
    {
      id: 'matrix',
      name: 'СЕКТОР 01 · НЕОН · РУИНЫ',
      air: 'NEON · КОД · ДОЖДЬ',
      // Spoken by the runner, standing still, the moment he walks in. This is
      // the game's only exposition: no narrator, no text crawl, just a man who
      // has to cross the place telling himself what he is looking at.
      preamble: [
        'Руины. Здесь сеть ещё жива — дождь из кода идёт сам по себе.',
        'Держись настила. Всё, что ниже, уже не существует.'
      ],
      preLine: 'Назад в руины. Дождь из кода всё ещё идёт.',
      from: 0,
      to: LEVEL_TILES,
      skyTop: '#020604',
      skyBottom: '#0a160d',
      fog: '#07110a',
      accent: '#39ff88',
      accent2: '#38e8ff',
      ground: '#0b160f',
      groundTop: '#1e3d28',
      dust: '57,255,136',
      tint: 'rgba(57,255,136,0.035)'
    },
    {
      id: 'rad',
      name: 'СЕКТОР 02 · ПЕПЕЛ · ПУСТОШЬ',
      air: 'ПЕПЕЛ · ПЫЛЬ · РАДИАЦИЯ',
      preamble: [
        'Пустошь. Пепел вместо снега, и ветер несёт его в одну сторону.',
        'Радиация по щиколотку. Здесь живут те, кто не успел уйти.'
      ],
      preLine: 'Назад в пустошь. Пепел лежит, как лёг.',
      from: LEVEL_TILES,
      to: LEVEL_TILES * 2,
      skyTop: '#0b0703',
      skyBottom: '#1b1006',
      fog: '#150e05',
      accent: '#ffb84d',
      accent2: '#ff8e3c',
      ground: '#161008',
      groundTop: '#3a2a12',
      dust: '255,184,77',
      tint: 'rgba(255,160,60,0.05)'
    },
    {
      id: 'fury',
      name: 'СЕКТОР 03 · ГАРЬ · ШОССЕ ЯРОСТИ',
      air: 'ГАРЬ · РЖАВЧИНА · ЯРОСТЬ',
      preamble: [
        'Шоссе. Гарь, ржавчина и те, кто гонится за таким же катером.',
        'До порта — один рывок. Если успею до отправки.'
      ],
      preLine: 'Назад на шоссе. Порт всё ещё ждёт.',
      from: LEVEL_TILES * 2,
      to: LEVEL_TILES * 3,
      skyTop: '#0b0303',
      skyBottom: '#1c0805',
      fog: '#160705',
      accent: '#ff6b4a',
      accent2: '#ff4d5a',
      ground: '#170b08',
      groundTop: '#3a1612',
      dust: '255,110,70',
      tint: 'rgba(255,70,40,0.05)'
    }
  ];

  // The chapters are named after gases, one gas each. Part II is NEON -- the gas
  // the vault glows with -- so nothing inside it is allowed to be called by
  // another chapter's gas. The sectors are places, not gases.
  const PARTS = [
    { n: 'I', gas: 'ARGON', world: 'убежище и руины вокруг него' },
    { n: 'II', gas: 'NEON', world: 'NEON PROTOCOL — эта часть' },
    { n: 'III', gas: 'KRYPTON', world: 'не написана' }
  ];

  function sectorIndexAtTile(tx) {
    for (let i = SECTORS.length - 1; i >= 0; i--) {
      if (tx >= SECTORS[i].from) return i;
    }
    return 0;
  }

  // The sector a tile belongs to INSIDE one built span, whose own road starts
  // at `base`. A level is one sector, so on a level this is a constant; on the
  // debug whole-run span it still walks the three.
  let spanBase = 0;
  function sectorAtTile(tx) {
    return sectorIndexAtTile(tx + spanBase);
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // A level is one sector, and the difficulty is a property of the level, not of
  // the sector it happens to be: every drop of it is spent on the SAME three
  // things, a little at a time -- more of them, tougher them, less aid.
  //   rate   how often the scatter places an enemy (x1, x1.3, x1.6)
  //   hp     extra hit points on every body the level spawns
  //   aid    the share of health/ammo the road hands out, before the shop
  const DIFFICULTY = [
    { rate: 1.0, hp: 0, aid: 1.0 },
    { rate: 1.3, hp: 1, aid: 0.85 },
    { rate: 1.6, hp: 2, aid: 0.7 }
  ];
  const spanCheckpoints = [0.14, 0.84];
  const BOSS_NAMES = ['СТОРОЖ', 'ЖНЕЦ', 'ПЕРЕХВАТЧИК'];

  function buildLevel(seed) {
    return buildLevelAt(seed, 0);
  }

  // One level of the run: its own road, its own boss, its own shop at the end.
  function buildLevelAt(seed, tier) {
    return buildSpan(seed, tier, tier, tier, tier === LEVELS - 1 ? 'final' : 'level');
  }

  // The whole run as one connected road. Kept for the debug handle and the smoke
  // test, which use it to look at all three places at once.
  function buildRun(seed) {
    return buildSpan(seed, 0, LEVELS - 1, 0, 'run');
  }

  // The one generator. A level, a stretch between two shops and the whole run
  // are all the same object built over a different span of tiles: `base` is
  // where the span starts on the full road, `a`..`b` are the sectors it covers.
  // The level index rides in `hit.tier` so the difficulty, the bodies and the
  // boss can all read it from the same place.
  function buildSpan(seed, a, b, tier, mode) {
    const rnd = mulberry32(seed || 0xC0FFEE);
    const W = LEVEL_TILES;   // one level's own road
    const diff = DIFFICULTY[Math.max(0, Math.min(DIFFICULTY.length - 1, tier | 0))];
    const base = SECTORS[a].from;
    spanBase = base;
    const spanStart = base;
    const spanEnd = SECTORS[b].to;
    const spanTiles = spanEnd - spanStart;
    const tiles = new Uint8Array(W * ROWS);
    const enemies = [];
    const collectibles = [];
    const checkpoints = [];
    const crates = [];
    const decor = [];
    const signs = [];

    function idx(tx, ty) { return ty * W + tx; }
    function set(tx, ty, v) {
      if (tx < 0 || tx >= W || ty < 0 || ty >= ROWS) return;
      tiles[idx(tx, ty)] = v;
    }
    function get(tx, ty) {
      if (tx < 0 || tx >= W || ty < 0 || ty >= ROWS) return 0;
      return tiles[idx(tx, ty)];
    }
    function ground(tx) {
      return get(tx, GROUND_ROW) !== 0;
    }
    function solid(tx, ty) {
      const t = get(tx, ty);
      return t === 1 || t === 2 || t === 4 || t === 5;
    }

    // Money on the ground is rationed by a countdown, not by a dice roll: a run
    // of six tiles with nothing, then one coin. Dice cluster; a countdown
    // rhythm reads as a trail.
    let moneyRun = 4;

    function isFairSpikeSpot(tx) {
      // Needs flat ground on both sides and at least 4 tiles of headroom,
      // so a spike is never hidden under an overhang or next to a wall.
      for (let dx = -2; dx <= 2; dx++) {
        if (!ground(tx + dx)) return false;
      }
      for (let ty = GROUND_ROW - 4; ty < GROUND_ROW - 1; ty++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (get(tx + dx, ty) !== 0) return false;
        }
      }
      return true;
    }

    // The first tiles are a pure flat runway: the player must be able to hold
    // "run" the instant the level starts, without a crate at the spawn wall.
    const RUNWAY_TILES = 10;

    // Base ground line with a few deliberate gaps.
    const gaps = [];
    for (let tx = 0; tx < W; tx++) {
      const inIntro = tx < 14;
      const gap = !inIntro && tx > 18 && tx < W - 20 && rnd() < 0.075;
      if (gap) {
        const len = 2 + ((rnd() * 2) | 0);
        for (let g = 0; g < len && tx + g < W - 18; g++) {
          gaps.push(tx + g);
          set(tx + g, GROUND_ROW, 0);
        }
        tx += len - 1;
        continue;
      }
      for (let ty = GROUND_ROW; ty < ROWS; ty++) set(tx, ty, 1);
      if (tx >= RUNWAY_TILES && rnd() < 0.22) set(tx, GROUND_ROW - 1, 2);
      if (tx > 20 && rnd() < 0.045 && isFairSpikeSpot(tx)) {
        // spike strip only on an open, flat, fully jumpable lane
        set(tx, GROUND_ROW - 1, 3);
      }
      if (tx > 14 && tx < W - 12 && get(tx, GROUND_ROW - 1) === 0) {
        // Each hostile is its own roll, and every level carries at least a
        // handful of each of its kinds: one roll for "walker or drone" made the
        // roster a coin toss, so a level could be all guards or all flyers, and
        // the levels were not comparable in difficulty at all. `rate` is the
        // density, not the odds of one kind against another.
        if (rnd() < 0.055 * diff.rate && tx > 16) {
          enemies.push({ type: 'walker', x: (tx + 0.5) * TILE, y: (GROUND_ROW - 1) * TILE, dir: rnd() < 0.5 ? -1 : 1 });
        }
        if (rnd() < 0.04 * diff.rate && tx > 26) {
          enemies.push({ type: 'drone', x: (tx + 0.5) * TILE, y: (GROUND_ROW - 5) * TILE, dir: rnd() < 0.5 ? -1 : 1 });
        }
        // Money is deliberately rationed: one coin every few tiles, never a
        // carpet. A pick-up you meet constantly stops being a pick-up and
        // becomes the floor -- and the eye learns to ignore it.
        moneyRun--;
        if (moneyRun <= 0) {
          moneyRun = 7;
          const clear = get(tx, GROUND_ROW - 2) === 0 && get(tx - 1, GROUND_ROW - 2) === 0;
          collectibles.push({
            type: 'coin',
            x: (tx + 0.5) * TILE,
            y: clear ? (GROUND_ROW - 1) * TILE : (GROUND_ROW - 2) * TILE,
            taken: false
          });
        }
      }
    }

    // Elevated platforms, crates and bonus routes.
    let tx = 10;
    while (tx < W - 16) {
      const r = rnd();
      if (r < 0.34) {
        // Higher ledges exist, but the jump has to reach them from the floor:
        // a running jump is 2.9 tiles and a double jump 5.4, so 3-4 tiles up is
        // comfortable and 5 is a double jump with no margin. Five-tile ledges
        // used to sit under the ceiling too, which left the runner as a head-
        // bump target when he tried to climb them from the low ground.
        const len = 2 + ((rnd() * 4) | 0);
        const baseY = GROUND_ROW - (3 + ((rnd() * 2) | 0));
        for (let i = 0; i < len; i++) set(tx + i, baseY, 2);
        // A reward at the far end of the ledge instead of a row of coins along
        // it: the pickup marks the destination, the route stays readable.
        if (rnd() < 0.55) {
          collectibles.push({ type: 'coin', x: (tx + len - 0.5) * TILE, y: (baseY - 1) * TILE, taken: false });
        }
        if (rnd() < 0.34) {
          collectibles.push({ type: 'gem', x: (tx + len / 2) * TILE, y: (baseY - 2) * TILE, taken: false });
        }
        if (rnd() < 0.35 && tx > 18) {
          enemies.push({ type: 'walker', x: (tx + 0.5) * TILE, y: (baseY - 1) * TILE, dir: rnd() < 0.5 ? -1 : 1 });
        }
        tx += len + 2;
      } else if (r < 0.55) {
        // staircase up
        const steps = 2 + ((rnd() * 3) | 0);
        for (let i = 0; i < steps; i++) {
          for (let y = 0; y <= i; y++) set(tx + i, GROUND_ROW - 1 - y, 2);
          // one coin on top of the staircase, not one per step
          if (i === steps - 1 && rnd() < 0.8) collectibles.push({ type: 'coin', x: (tx + i + 0.5) * TILE, y: (GROUND_ROW - 3 - i) * TILE, taken: false });
        }
        for (let i = steps; i < steps + 2; i++) {
          for (let y = 0; y < steps; y++) set(tx + i, GROUND_ROW - 1 - y, 2);
        }
        tx += steps + 3;
      } else if (r < 0.72) {
        // floating single blocks
        const len = 1 + ((rnd() * 2) | 0);
        for (let i = 0; i < len; i++) set(tx + i, GROUND_ROW - 4, 4);
        if (rnd() < 0.6 && tx > 22) enemies.push({ type: 'drone', x: (tx + len / 2) * TILE, y: (GROUND_ROW - 6) * TILE, dir: rnd() < 0.5 ? -1 : 1 });
        if (rnd() < 0.7) collectibles.push({ type: 'coin', x: (tx + len / 2) * TILE, y: (GROUND_ROW - 6) * TILE, taken: false });
        tx += len + 4;
      } else if (r < 0.86) {
        // Low overhang: slide or jump over. It must sit on a clean runway —
        // never right before a pit, and never on top of a crate, spike or stair
        // that would plug the slide lane underneath it. Keep the coin roll
        // conditioned on groundOk so skipping a blocked overhang does not shift
        // the rest of the level's random stream.
        let groundOk = true;
        for (let dx = -3; dx <= 6; dx++) {
          if (!ground(tx + dx)) { groundOk = false; break; }
        }
        let laneOk = groundOk;
        for (let dx = -1; laneOk && dx <= 2; dx++) {
          if (get(tx + dx, GROUND_ROW - 1) !== 0 || get(tx + dx, GROUND_ROW - 2) !== 0) {
            laneOk = false;
            break;
          }
        }
        if (groundOk) {
          const dropCoin = rnd() < 0.6;
          if (laneOk) {
            set(tx, GROUND_ROW - 2, 5);
            set(tx + 1, GROUND_ROW - 2, 5);
            if (dropCoin) collectibles.push({ type: 'coin', x: (tx + 0.5) * TILE, y: (GROUND_ROW - 1) * TILE, taken: false });
          }
        }
        tx += 5;
      } else {
        // An arc over a gap is the one place a line of coins earns its keep: it
        // draws the jump, so the shape is the information.
        const len = 5;
        for (let i = 0; i < len; i++) {
          const arcY = GROUND_ROW - 2 - Math.round(Math.sin((i / (len - 1)) * Math.PI) * 2);
          collectibles.push({ type: 'coin', x: (tx + i + 0.5) * TILE, y: arcY * TILE, taken: false });
        }
        tx += 7;
      }
      tx += 1 + ((rnd() * 3) | 0);
    }

    // Spikes are placed after platforms so they are always in the open,
    // never under a low overhang or right next to a wall.
    for (let sx = 20; sx < W - 14; sx++) {
      if (get(sx, GROUND_ROW - 1) !== 0) continue;
      if (get(sx, GROUND_ROW - 2) !== 0) continue;
      if (!isFairSpikeSpot(sx)) continue;
      // A pickup already sitting on this tile wins: a coin with a spike grown
      // through it reads as a bug, and a reward you cannot take is worse than
      // one less hazard.
      if (collectibles.some(c => Math.abs(c.x - (sx + 0.5) * TILE) < TILE * 0.6 && c.y > (GROUND_ROW - 2) * TILE)) continue;
      if (rnd() < 0.06) set(sx, GROUND_ROW - 1, 3);
    }

    // Checkpoints on the ground, relative to THIS span: one at the door, one
    // just before the boss. A level's checkpoints are the same object as its
    // shops -- a checkpoint without the dispensary is a wasted stop -- and the
    // last one has to be close enough to the boss that losing to it twice is not
    // a ten-minute walk back.
    for (const share of spanCheckpoints) {
      const want = spanStart + Math.round(spanTiles * share);
      // a machine needs flat ground and no wall: look for the nearest such tile
      for (let k = 0; k < 12; k++) {
        const cx = want + k - spanStart;
        if (cx < 20 || cx > W - 12) continue;
        if (!ground(cx)) continue;
        if (get(cx, GROUND_ROW - 1) !== 0 || get(cx, GROUND_ROW - 2) !== 0) continue;
        checkpoints.push({ x: (cx + 0.5) * TILE, y: (GROUND_ROW - 1) * TILE, active: false });
        break;
      }
    }

    // He is already here. The cameo is a place, not an enemy: a figure standing
    // on the last stretch before the port, watching the runner arrive. No
    // collision, no health -- just the moment the level admits someone else got
    // this far. The fights themselves come later.
    // He stands on something solid and does not stand on spikes: a cameo with
    // a spike strip grown through his boots is the kind of detail that undoes
    // the scene. Prefer a step to stand on, fall back to the open floor.
    // The cameo (and the boss) belong to the END of a level's road, measured
    // from the span and not from the whole run: a figure standing at tile 212 of
    // a 190-tile road is a figure nobody ever walks past.
    // In front of the gate, not behind it: the gate is the last thing on the
    // road (tile W-9) and the finish line is at W-8, so a figure at W-5 would
    // stand in the yard, on the far side of the wall the runner is walking to.
    let cameoX = (W - 14) * TILE;
    let cameoY = (GROUND_ROW - 1) * TILE;
    let cameoOk = false;
    for (let k = 0; k < 60; k++) {
      const tx = Math.floor(cameoX / TILE);
      if (tx < 4) break;
      const step = get(tx, GROUND_ROW - 1);
      if (step === 2) { cameoY = (GROUND_ROW - 1) * TILE; cameoOk = true; break; }
      if (step === 0 && ground(tx) && get(tx, GROUND_ROW - 1) === 0) {
        cameoY = GROUND_ROW * TILE - 24;
        cameoOk = true;
        break;
      }
      cameoX -= TILE;
    }
    if (!cameoOk) cameoY = GROUND_ROW * TILE - 24;
    const cameo = { x: cameoX, y: cameoY, seen: false };

    // --- agent fights ------------------------------------------------------
    // Two of them, at the end of the two hostile sectors, on flat open ground
    // with room to dodge: a fight in a corridor is not a fight, it is a wall.
    // The arena is marked so the renderer can draw the ring and the test can
    // prove both bodies fit.
    const agentFights = [];
    // One boss per level, placed on the level's own road. The old run had two
    // of John at 62% and 88% of the ONLY length there was, which is why the
    // third sector had no boss in it. `at` is a share of this span.
    // The silhouette belongs to the sector: the Warden keeps the ruins, the
    // Harvester walks the dust, the Interceptor owns the road to the port. The
    // mark is a share of the road, and the arena search picks the flat ground
    // nearest to it.
    const BOSS_BY_TIER = ['warden', 'harvester', 'interceptor'];
    const KIND_BY_TIER = ['copy', 'glitch', 'glitch'];
    const fightMarks = [];
    if (mode === 'run') {
      for (let t = 0; t < LEVELS; t++) {
        fightMarks.push({ kind: KIND_BY_TIER[t], at: 0.9 - 0.28 * (LEVELS - 1 - t), boss: BOSS_BY_TIER[t], tier: t });
      }
    } else {
      fightMarks.push({ kind: KIND_BY_TIER[tier] || 'copy', at: 0.88, boss: BOSS_BY_TIER[tier] || 'warden', tier: tier });
    }
    // A fight needs floor, not a corridor. Score every candidate by how much
    // clear ground it has either side (the minimum of the two wins: a ledge with
    // a pit on one side is not an arena), then prefer the spot closest to the
    // sector mark so the fight still lands where the story expects it.
    function arenaScore(c) {
      let left = 0;
      while (left < 9 && ground(c - left - 1) && get(c - left - 1, GROUND_ROW - 1) === 0) left++;
      let right = 0;
      while (right < 9 && ground(c + right + 1) && get(c + right + 1, GROUND_ROW - 1) === 0) right++;
      return Math.min(left, right);
    }
    const taken = [];
    for (let f = 0; f < fightMarks.length; f++) {
      const mark = Math.round(W * fightMarks[f].at);
      let best = null, bestScore = -1, bestDist = 0;
      // Search close to the mark first; only widen if the sector simply has no
      // open floor there. The two fights must never collapse onto one spot, and
      // an arena already claimed by the other fight is out of bounds.
      for (const radius of [24, 60]) {
        for (let c = Math.max(24, mark - radius); c < Math.min(W - 26, mark + radius); c++) {
          if (!ground(c) || get(c, GROUND_ROW - 1) !== 0) continue;
          if (taken.some(t => Math.abs(t - c) < 22)) continue;
          const sc = arenaScore(c);
          const dist = Math.abs(c - mark);
          if (sc > bestScore || (sc === bestScore && dist < bestDist)) {
            best = c; bestScore = sc; bestDist = dist;
          }
        }
        if (best != null && bestScore >= 2) break;
      }
      if (best == null) best = mark;
      taken.push(best);
      // Level the stage. A boss fight on a two-tile ledge is unwinnable, and the
      // generator happily drops pits in the middle of an arena. Five tiles
      // either side get a floor and clear air above it; this is the one place in
      // the level where the world is edited after generation, and it is done
      // before anything else reads the tiles.
      for (let d = -6; d <= 6; d++) {
        set(best + d, GROUND_ROW, 1);
        for (let ty = GROUND_ROW + 1; ty < ROWS; ty++) set(best + d, ty, 1);
        // Clear all rows above the stage floor: the runner double-jumps and
        // the boss escort drone spawns 150 px above the floor, so no leftover
        // floating blocks or upper ledges can hang inside the arena.
        for (let ty = 1; ty < GROUND_ROW; ty++) set(best + d, ty, 0);
      }
      // Drop any ledge collectibles that were sitting on cleared upper tiles
      // inside this arena slice so nothing floats without a platform.
      const ax0 = (best - 6) * TILE;
      const ax1 = (best + 7) * TILE;
      for (let i = collectibles.length - 1; i >= 0; i--) {
        const c = collectibles[i];
        if (c.x >= ax0 && c.x < ax1 && c.y < (GROUND_ROW - 1) * TILE) {
          collectibles.splice(i, 1);
        }
      }
      // Keep checkpoints just ahead of the arena entrance rather than inside
      // the locked duel ring, so the pod never overlaps the boss or its code
      // wall and can still be activated/shopped before the fight begins.
      for (let i = 0; i < checkpoints.length; i++) {
        const cp = checkpoints[i];
        if (cp.x < ax0 || cp.x >= ax1) continue;
        let placed = false;
        for (let k = 7; k <= 18; k++) {
          const cx = best - k;
          if (cx < 20) break;
          if (!ground(cx)) continue;
          if (get(cx, GROUND_ROW - 1) !== 0 || get(cx, GROUND_ROW - 2) !== 0) continue;
          cp.x = (cx + 0.5) * TILE;
          cp.y = (GROUND_ROW - 1) * TILE;
          placed = true;
          break;
        }
        if (!placed) {
          const cx = Math.max(20, best - 7);
          set(cx, GROUND_ROW, 1);
          for (let ty = GROUND_ROW + 1; ty < ROWS; ty++) set(cx, ty, 1);
          set(cx, GROUND_ROW - 1, 0);
          set(cx, GROUND_ROW - 2, 0);
          cp.x = (cx + 0.5) * TILE;
          cp.y = (GROUND_ROW - 1) * TILE;
        }
      }
      agentFights.push({
        kind: fightMarks[f].kind,
        boss: fightMarks[f].boss,
        tier: tier,
        x: (best + 0.5) * TILE,
        y: (GROUND_ROW - 1) * TILE,
        from: (best - 4) * TILE,
        to: (best + 4) * TILE,
        arena: 5,
        // Where the camera parks: the centre of the arena. A fight at the edge
        // of the screen hides either the wall or the boss, and both of them are
        // the fight.
        camX: (best + 0.5) * TILE,
        done: false
      });
    }

    // The finish gate stands at the END OF THIS ROAD, whatever it leads to: the
    // pier at the end of the last level, the yard where the truck waits after
    // the first and the second. Moving the finish from the run's end to each
    // level's end is the whole of "a sector is a level".
    const finishX = (W - 8) * TILE;
    for (let y = GROUND_ROW - 5; y < GROUND_ROW; y++) set(W - 9, y, 6);

    // Atmospheric decor at different depths (z > 0 is behind the play plane).
    const levelPx = W * TILE;
    for (let i = 0; i < 190; i++) {
      const layer = i % 3;
      const x = rnd() * levelPx;
      const sector = SECTORS[sectorAtTile(Math.floor(x / TILE))];
      if (layer === 0) {
        decor.push({
          kind: 'building',
          x: x,
          y: GROUND_ROW * TILE,
          z: 620 + rnd() * 620,
          w: 80 + rnd() * 150,
          h: 120 + rnd() * 280,
          layer: 0,
          sector: sector.id,
          antenna: rnd() > 0.55,
          lights: rnd() > 0.25,
          seed: rnd() * 1000
        });
      } else if (layer === 1) {
        const roll = rnd();
        decor.push({
          kind: roll < 0.46 ? 'ruin' : roll < 0.7 ? 'silo' : roll < 0.88 ? 'arch' : 'tower',
          x: x,
          y: GROUND_ROW * TILE,
          z: 220 + rnd() * 330,
          w: 50 + rnd() * 110,
          h: 60 + rnd() * 170,
          layer: 1,
          sector: sector.id,
          antenna: rnd() > 0.5,
          lights: rnd() > 0.35,
          seed: rnd() * 1000
        });
      } else {
        decor.push({
          kind: 'foreground',
          x: x,
          y: GROUND_ROW * TILE,
          z: -150 - rnd() * 100,
          w: 40 + rnd() * 90,
          h: 90 + rnd() * 190,
          layer: 2,
          sector: sector.id,
          antenna: false,
          lights: false,
          seed: rnd() * 1000
        });
      }
    }

    // Near-road props, strongly tied to the sector fantasy.
    for (let i = 0; i < 120; i++) {
      const x = rnd() * levelPx;
      const sector = SECTORS[sectorAtTile(Math.floor(x / TILE))];
      const roll = rnd();
      let kind = 'barrel';
      if (sector.id === 'matrix') {
        kind = roll < 0.34 ? 'terminal' : roll < 0.62 ? 'barrier' : roll < 0.82 ? 'lamp' : 'barrel';
      } else if (sector.id === 'rad') {
        kind = roll < 0.34 ? 'radbarrel' : roll < 0.58 ? 'wreck' : roll < 0.8 ? 'deadtree' : 'lamp';
      } else {
        kind = roll < 0.34 ? 'wreck' : roll < 0.58 ? 'tires' : roll < 0.8 ? 'spikesign' : 'lamp';
      }
      decor.push({
        kind: kind,
        x: x,
        y: GROUND_ROW * TILE,
        z: 45 + rnd() * 110,
        w: 24 + rnd() * 30,
        h: 30 + rnd() * 54,
        layer: 3,
        sector: sector.id,
        antenna: false,
        lights: kind === 'lamp' || kind === 'terminal',
        seed: rnd() * 1000
      });
    }

    // --- the sector borders are thresholds, not cliffs ---------------------
    // Where the level changes its name, the runner must not be fighting the
    // geometry. A staircase and a shelf that both reached the ceiling, with a
    // pit right behind them, made the border a wall with a view: the player had
    // to climb out of a low spot and could not. So every border gets a flat,
    // air-cleared threshold on BOTH sides -- no shelf over the head, no step at
    // the line, nothing to jump onto because nothing needs jumping over.
    for (let si = 1; si < SECTORS.length; si++) {
      if (si < a || si > b) continue;
      const edge = SECTORS[si].from - spanStart;
      const from = Math.max(18, edge - 8);
      // wide enough on the far side that whatever the generator built there
      // (and whatever it built a step of) is gone too -- a stair inside the new
      // sector is a wall at the first tile of it
      const to = Math.min(W - 16, edge + 9);
      for (let col = from; col <= to; col++) {
        // the road itself must be there: a threshold cannot be a bridge
        for (let ty = GROUND_ROW; ty < ROWS; ty++) set(col, ty, 1);
        // clear everything from the lane up to the sky
        for (let ty = 1; ty < GROUND_ROW; ty++) set(col, ty, 0);
      }
      // nothing left floating in the cleared box either
      for (let i = collectibles.length - 1; i >= 0; i--) {
        const c = collectibles[i];
        const tx = Math.floor(c.x / TILE);
        if (tx >= from && tx <= to && c.y < (GROUND_ROW - 1) * TILE) collectibles.splice(i, 1);
      }
    }

    // --- sector-specific opposition ---------------------------------------
    // One new silhouette per sector, so the level reads as a story: sentries in
    // the neon ruins, shield bearers in the dust, hounds on the fury road.
    // Each one is placed on flat, open ground so it is always fair to fight.
    for (let sx = 30; sx < W - 16; sx++) {
      const sec = sectorAtTile(sx);
      if (!ground(sx) || get(sx, GROUND_ROW - 1) !== 0 || get(sx, GROUND_ROW - 2) !== 0) continue;
      const roll = rnd();
      if (sec === 0 && roll < 0.025) {
        enemies.push({ type: 'turret', x: (sx + 0.5) * TILE, y: (GROUND_ROW - 1) * TILE, dir: -1 });
      } else if (sec === 0 && roll < 0.055) {
        // Red flyers over the ruins: the same beat the hunter patrols, one tier
        // up. They are the reason the first sector is not only a turret gallery.
        enemies.push({ type: 'drone', x: (sx + 0.5) * TILE, y: (GROUND_ROW - 4) * TILE, dir: rnd() < 0.5 ? -1 : 1 });
      } else if (sec === 1 && roll < 0.03) {
        enemies.push({ type: 'shielder', x: (sx + 0.5) * TILE, y: (GROUND_ROW - 1) * TILE, dir: -1 });
      } else if (sec === 2 && roll < 0.035) {
        enemies.push({ type: 'hound', x: (sx + 0.5) * TILE, y: (GROUND_ROW - 3) * TILE, dir: -1 });
      }
    }

    // The roster is a promise, not a dice roll: a ruins sector without a sentry
    // is a sector that quietly stopped telling its story, and the level seed is
    // free to change whenever the generator is tuned.
    for (let sec = 0; sec < SECTORS.length; sec++) {
      if (sec < a || sec > b) continue;
      const kind = sec === 0 ? 'turret' : (sec === 1 ? 'shielder' : 'hound');
      if (enemies.some(e => e.type === kind)) continue;
      const from = Math.max(24, SECTORS[sec].from - spanStart + 6);
      const to = Math.min(W - 12, SECTORS[sec].to - spanStart - 6);
      for (let sx = from; sx < to; sx++) {
        if (!ground(sx) || get(sx, GROUND_ROW - 1) !== 0 || get(sx, GROUND_ROW - 2) !== 0) continue;
        enemies.push({
          type: kind,
          x: (sx + 0.5) * TILE,
          y: kind === 'hound' ? (GROUND_ROW - 3) * TILE : (GROUND_ROW - 1) * TILE,
          dir: -1
        });
        break;
      }
    }

    // --- survival pickups -------------------------------------------------
    // Health cells and ammo sit on the ground lane at chest height, so a runner
    // who is low has something to run *to*: the pickup has to be grabbable by
    // simply running over it, never by stopping and jumping at air.
    const placed = [];
    const LANE_Y = (GROUND_ROW - 1) * TILE;   // same line as the ground coins
    // A ledge whose lip is right above the lane stops a runner dead: the body
    // has to jump, and a pickup placed there is a pickup you walk past. Skip
    // those tiles so aid is always something you run over.
    const ledgeAbove = (sx) => get(sx - 1, GROUND_ROW - 2) !== 0 || get(sx, GROUND_ROW - 2) !== 0;
    // Aid has to be reachable from the left as well as from the right: a block
    // two tiles to the left of a cell means the runner has to jump into it, and
    // a pickup you have to solve before you may take it is a pickup you skip.
    // Clear *and* solid for two tiles on the approach: a pickup right after a
    // pit cannot be run into from the left, and a pickup right before a pit is
    // taken at the lip and then the runner falls in.
    const openLeft = (sx) => {
      for (let d = 1; d <= 2; d++) {
        if (!ground(sx - d)) return false;
        if (get(sx - d, GROUND_ROW - 1) !== 0 || get(sx - d, GROUND_ROW - 2) !== 0) return false;
      }
      return true;
    };
    // And there has to be floor on the far side too: a pickup at the lip of a
    // pit is taken, and then the runner falls into the pit, which reads as the
    // pickup having cost him a life.
    // The floor has to be the *lane floor*, not a platform one tile up: a ledge
    // that starts right after the pickup is a wall the lucky runner smashes into.
    // Two clear lane tiles on each side, wall-free: a single far tile is exactly
    // the spot a runner reaches at full speed before a spike or a pit.
    const landingFloor = (sx) => {
      for (let d = 1; d <= 2; d++) {
        if (!ground(sx + d) || get(sx + d, GROUND_ROW - 1) !== 0 || get(sx + d, GROUND_ROW - 2) !== 0) return false;
      }
      return true;
    };
    // Guaranteed aid: every sector carries at least one cell and one box of
    // rounds on the lane. A three-percent scatter meant whole stretches of road
    // with nothing to run for -- and a runner with no reason to cross the screen
    // never learns that the things on the road are worth crossing it for.
    for (let sec = 0; sec < SECTORS.length; sec++) {
      if (sec < a || sec > b) continue;
      const span = SECTORS[sec].to - SECTORS[sec].from;
      const wants = [
        { type: 'cell', at: SECTORS[sec].from - spanStart + Math.round(span * 0.55) },
        { type: 'ammo', at: SECTORS[sec].from - spanStart + Math.round(span * 0.3) },
        // A focus shard is guaranteed too. Gems used to come only from the
        // 34%-per-ledge roll, so a whole level could roll none -- and a level
        // with no shards is a level where the one mechanic the game is named
        // after has no fuel.
        { type: 'gem', at: SECTORS[sec].from - spanStart + Math.round(span * 0.75) }
      ];
      for (const want of wants) {
        // Search outward from the mark before giving up: the level's platform
        // layout is random, and "no perfect tile within two dozen" is common.
        // A pickup placed a few tiles further along still does its job; an
        // absent one leaves a sector with nothing to run for.
        let spot = null;
        const ok = (sx) => sx >= 16 && sx <= W - 14 &&
          ground(sx) && get(sx, GROUND_ROW - 1) === 0 && !ledgeAbove(sx) &&
          openLeft(sx) && landingFloor(sx) && !placed.some(px => Math.abs(px - sx) < 10);
        for (let k = 0; k < 70 && spot == null; k++) {
          if (ok(want.at + k)) spot = want.at + k;
          else if (ok(want.at - k)) spot = want.at - k;
        }
        // Second pass, wider and less fussy: a level MUST carry its aid, and the
        // perfect tile (no ledge above, clear lane both sides) does not exist on
        // every road -- some seeds rolled a level with no cell and no rounds at
        // all. A pickup standing beside a step still does its job; a pickup that
        // was never placed does not.
        if (spot == null) {
          const loose = (sx) => sx >= 16 && sx <= W - 14 && ground(sx) &&
            get(sx, GROUND_ROW - 1) === 0 && !placed.some(px => Math.abs(px - sx) < 6);
          for (let k = 0; k < W - 30 && spot == null; k++) {
            if (loose(want.at + k)) spot = want.at + k;
            else if (loose(want.at - k)) spot = want.at - k;
          }
        }
        // `aid` is the difficulty's say in how much the road hands out. A later
        // level still always has SOMETHING, it just has less of it and leans on
        // the shop instead.
        // The aid is GUARANTEED: `aid` decides how much of the thin scatter the
        // road keeps, not whether the one med cell of a level exists at all. A
        // later level is short of health because it hands out less of it, not
        // because the dice said no.
        if (spot != null) {
          collectibles.push({ type: want.type, x: (spot + 0.5) * TILE, y: LANE_Y, taken: false });
          placed.push(spot);
        }
      }
    }
    // Plus a thin scatter, so a long level is not a fixed script either.
    for (let sx = 24; sx < W - 18; sx++) {
      if (!ground(sx) || get(sx, GROUND_ROW - 1) !== 0 || ledgeAbove(sx) || !openLeft(sx)) continue;
      // the same fairness rules as the guaranteed aid: nothing at a pit lip
      if (!ground(sx - 1) || !landingFloor(sx)) continue;
      if (placed.some(px => Math.abs(px - sx) < 14)) continue;
      if (rnd() < 0.02 * diff.aid) {
        collectibles.push({ type: 'cell', x: (sx + 0.5) * TILE, y: LANE_Y, taken: false });
        placed.push(sx);
      }
    }

    // An echo is a spare body, so it stands where a body can stand: on a real
    // platform, one tier up, and never in mid-air. If the sector has no platform
    // near its mark we walk outward until we find a ledge; failing that the echo
    // drops to the ground lane rather than hanging unreachable in the dark.
    // A spare body is the loot of the story's own myth, so it is rare: one per
    // level (two in the last, where the boss is a long walk from the shop).
    const echoSpots = tier >= LEVELS - 1 ? [0.36, 0.66] : [0.55];
    for (let e = 0; e < echoSpots.length; e++) {
      const mark = Math.round(W * echoSpots[e]);
      let spot = null;
      for (let span = 0; span <= 30 && !spot; span++) {
        for (const side of (span === 0 ? [0] : [-1, 1])) {
          const tx = mark + side * span;
          if (tx < 20 || tx >= W - 18) continue;
          for (let ty = GROUND_ROW - 3; ty >= GROUND_ROW - 5 && !spot; ty--) {
            // solid top, two clear tiles above it: a ledge the double jump
            // can actually land on
            if (!solid(tx, ty)) continue;
            if (solid(tx, ty - 1) || solid(tx, ty - 2)) continue;
            if (get(tx, GROUND_ROW - 1) === 3) continue;
            spot = { x: (tx + 0.5) * TILE, y: ty * TILE - 24 };
          }
          if (spot) break;
        }
      }
      if (!spot) {
        let tx = mark;
        while (tx < W - 18 && !ground(tx)) tx++;
        spot = { x: (tx + 0.5) * TILE, y: LANE_Y };
      }
      collectibles.push({ type: 'echo', x: spot.x, y: spot.y, taken: false });
    }

    // --- weapon crates ----------------------------------------------------
    // One case per level, on flat ground the player cannot miss, and the barrel
    // it holds is the level's own answer to the next boss: the shotgun for the
    // ruins, the rail for the dust and for the road. A weapon does not carry
    // between levels -- the truck takes it -- so each level arms its own runner
    // early and the crate is the first thing worth running for.
    {
      const crateAt = 0.24;
      let tx2 = Math.round(W * crateAt);
      for (let k = 0; k < 24 && (!ground(tx2) || get(tx2, GROUND_ROW - 1) !== 0); k++) tx2++;
      crates.push({
        x: (tx2 + 0.5) * TILE,
        // A case stands ON the road, and the road's surface is the TOP face of
        // the ground tile: `GROUND_ROW * TILE`. `(GROUND_ROW - 1) * TILE` put
        // every crate a whole tile up in the air -- the same off-by-one-tile
        // anchor that floated the pier over its own water.
        y: GROUND_ROW * TILE,
        weapon: tier === 0 ? 'shotgun' : 'rail',
        open: false
      });
    }

    // Hard guarantee: the spawn/tutorial runway is always safe. A drone that
    // wandered left or spawned too close is removed before the level starts.
    for (let i = enemies.length - 1; i >= 0; i--) {
      if (enemies[i].x < 20 * TILE) enemies.splice(i, 1);
    }

    // A pickup buried inside a block is a bug, not a bonus: the stepped
    // platforms and staircases are built after the base coin scatter, so a few
    // coins can end up swallowed by a step. Anything whose own tile turned
    // solid is dropped rather than left glinting inside concrete.
    for (let i = collectibles.length - 1; i >= 0; i--) {
      const c = collectibles[i];
      if (solid(Math.floor(c.x / TILE), Math.floor(c.y / TILE))) collectibles.splice(i, 1);
    }

    // --- nobody spawns inside concrete --------------------------------------
    // The road rolls its walkers early -- while the road is still only a floor --
    // and the platforms, staircases and overhangs are built afterwards, on top of
    // where a guard had already been placed. The result was a mech standing in
    // the middle of a staircase and a drone inside a floating block: two of them
    // on the first road, two on the third, every single run.
    //
    // A body is free when every tile its hitbox covers is free. A buried one is
    // moved to the nearest tile where it is, and one that cannot be moved out is
    // dropped: a monster inside a wall is worse than one monster fewer.
    {
      const GROUND_SOLID = { 1: 1, 2: 1, 4: 1, 5: 1 };
      const SPAWN_SOLID = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 };
      const bodyFree = (x, y, w, h) => {
        const x0 = Math.floor((x - w / 2) / TILE);
        const x1 = Math.floor((x + w / 2) / TILE);
        const y0 = Math.floor((y - h / 2) / TILE);
        const y1 = Math.floor((y + h / 2) / TILE);
        for (let ty = y0; ty <= y1; ty++) {
          for (let tcx = x0; tcx <= x1; tcx++) {
            if (tcx < 0 || tcx >= W || ty < 0 || ty >= ROWS) return false;
            if (SPAWN_SOLID[get(tcx, ty)]) return false;
          }
        }
        return true;
      };
      const dims = { walker: [30, 38], drone: [34, 24], turret: [28, 34], shielder: [34, 42], hound: [40, 20] };
      // Settle a ground walker onto the solid tile directly beneath its feet
      // (checking BOTH left and right edges so it never overhangs a pit) and
      // return the snapped centre Y, or null if no solid floor lies within 1 row.
      const settleGroundY = (x, y, w, h) => {
        const tx0 = Math.floor((x - w / 2) / TILE);
        const tx1 = Math.floor((x + w / 2) / TILE);
        const tyStart = Math.floor((y + h / 2) / TILE);
        for (let floorTy = tyStart; floorTy <= Math.min(ROWS - 1, tyStart + 1); floorTy++) {
          let allSolid = true;
          for (let tcx = tx0; tcx <= tx1; tcx++) {
            if (tcx < 0 || tcx >= W || !GROUND_SOLID[get(tcx, floorTy)]) {
              allSolid = false;
              break;
            }
          }
          if (!allSolid) continue;
          const sy = floorTy * TILE - h / 2 - 0.01;
          if (bodyFree(x, sy, w, h)) return sy;
        }
        return null;
      };
      const hasWalkRoom = (x, sy, w, h) => {
        for (const sgn of [-1, 1]) {
          const nx = x + sgn * TILE;
          if (nx < TILE || nx > (W - 1) * TILE) continue;
          if (settleGroundY(nx, sy, w, h) === sy) return true;
        }
        return false;
      };
      const turretClear = (x, y, w, h) =>
        bodyFree(x, y, w, h) && bodyFree(x - 64, y, w, h) && bodyFree(x + 64, y, w, h);
      const needsFloor = (type) => type === 'walker' || type === 'shielder';
      for (let i = enemies.length - 1; i >= 0; i--) {
        const e = enemies[i];
        const [w, h] = dims[e.type] || dims.walker;
        if (needsFloor(e.type)) {
          let sy = settleGroundY(e.x, e.y, w, h);
          if (sy != null && hasWalkRoom(e.x, sy, w, h)) {
            e.y = sy;
            continue;
          }
          let moved = false;
          const tryYs = e.y === (GROUND_ROW - 1) * TILE ? [e.y] : [e.y, (GROUND_ROW - 1) * TILE];
          for (const requireRoom of [true, false]) {
            for (let d = 0; d <= 6 && !moved; d++) {
              const sgns = d === 0 ? [0] : [-1, 1];
              for (const sgn of sgns) {
                const nx = e.x + sgn * d * TILE;
                if (nx < TILE || nx > (W - 1) * TILE) continue;
                for (const tyY of tryYs) {
                  sy = settleGroundY(nx, tyY, w, h);
                  if (sy == null) continue;
                  if (requireRoom && !hasWalkRoom(nx, sy, w, h)) continue;
                  e.x = nx;
                  e.y = sy;
                  moved = true;
                  break;
                }
                if (moved) break;
              }
            }
            if (moved) break;
          }
          if (!moved) enemies.splice(i, 1);
          continue;
        }
        if (e.type === 'turret') {
          if (turretClear(e.x, e.y, w, h)) continue;
          let moved = false;
          for (const requireClear of [true, false]) {
            for (let d = 0; d <= 6 && !moved; d++) {
              const sgns = d === 0 ? [0] : [-1, 1];
              for (const sgn of sgns) {
                const nx = e.x + sgn * d * TILE;
                if (nx < TILE || nx > (W - 1) * TILE) continue;
                const ok = requireClear ? turretClear(nx, e.y, w, h) : bodyFree(nx, e.y, w, h);
                if (!ok) continue;
                e.x = nx;
                moved = true;
                break;
              }
            }
            if (moved) break;
          }
          if (!moved) enemies.splice(i, 1);
          continue;
        }
        if (bodyFree(e.x, e.y, w, h)) continue;
        let moved = false;
        for (let d = 1; d <= 6 && !moved; d++) {
          for (const sgn of [-1, 1]) {
            const nx = e.x + sgn * d * TILE;
            if (nx < TILE || nx > (W - 1) * TILE) continue;
            if (!bodyFree(nx, e.y, w, h)) continue;
            e.x = nx;
            moved = true;
            break;
          }
        }
        if (moved) continue;
        // Straight up or down, for a flyer whose block moved under it
        for (let d = 1; d <= 5 && !moved; d++) {
          for (const sgn of [-1, 1]) {
            const ny = e.y + sgn * d * TILE;
            if (ny < TILE || ny > (ROWS - 1) * TILE) continue;
            if (!bodyFree(e.x, ny, w, h)) continue;
            e.y = ny;
            if (e.baseY != null) e.baseY = ny;
            moved = true;
            break;
          }
        }
        if (!moved) enemies.splice(i, 1);
      }
    }

    // A near-road prop standing on a pickup is not background, it is a decoy.
    //
    // Nothing collides here, so the scatter loop happily put a rad barrel in
    // front of the sector-2 ammo belt and a wreck in front of two coins: the
    // pickup vanished when taken and a barrel-sized silhouette stayed exactly
    // where it had been, which reads as the shell that refuses to disappear.
    // Same rule as the buried pickups above -- the pickup wins, the ambient
    // prop is dropped. Layer 3 only: the far skyline never covers the road.
    const footprint = collectibles.concat(crates);
    for (let i = decor.length - 1; i >= 0; i--) {
      const d = decor[i];
      if (d.layer !== 3) continue;
      // A lamp is a pole with a light on it and reads fine beside a pickup; a
      // barrel, a wreck or a sign is a solid body that keeps the pickup's place.
      const pad = d.kind === 'lamp' ? 0 : 30;
      for (let k = 0; k < footprint.length; k++) {
        const f = footprint[k];
        if (f.x > d.x - pad && f.x < d.x + d.w + pad) { decor.splice(i, 1); break; }
      }
    }

    // Every road is someone's first: a level that opens on a `walker` and a drone
    // teaches nothing, and the first level used to be safe only because it was
    // where the controls were explained. The tutorial is the OPENING of each
    // level now -- fifteen tiles of clear runway before the first hostile -- and
    // the difficulty ramp starts from there.
    for (let i = enemies.length - 1; i >= 0; i--) {
      if (enemies[i].x < 16 * TILE) enemies.splice(i, 1);
    }

    // Intro and control signs.
    //
    // They hang at head height over the road, on the level's OWN ground row, not
    // three rows above it: the roads are built from steps and ledges, and at
    // GROUND_ROW - 3 a sign is regularly buried under a platform -- on the third
    // level two of the three were drawn behind solid tiles and read as broken
    // slabs with a caption sticking out. Three rows up is also two jumps up, which
    // is not where a player reads "press SPACE".
    // Each panel goes over ITS OWN piece of road, three rows above whatever
    // surface is under that column, and if a ledge is in the way it steps up
    // until it has two clear rows to hang in. A sign buried in concrete reads as
    // a broken slab, and the third road has platforms exactly at sign height.
    const signPanel = (tx, text) => {
      let surface = GROUND_ROW;
      for (let ty = 0; ty < ROWS; ty++) if (get(tx, ty) !== 0) { surface = ty; break; }
      let ty = surface - 3;
      for (let k = 0; k < 8; k++) {
        const top = ty - 1, bottom = ty;
        if (get(tx, top) === 0 && get(tx, bottom) === 0 &&
            get(tx - 1, top) === 0 && get(tx - 1, bottom) === 0 &&
            get(tx + 1, top) === 0 && get(tx + 1, bottom) === 0) break;
        ty--;
      }
      signs.push({ x: tx * TILE + 8, y: Math.max(30, ty * TILE + TILE * 0.5), text });
    };
    signPanel(3, '← → / A D — БЕГ');
    signPanel(8, 'SPACE / ↑ — ПРЫЖОК ×2');
    signPanel(13, 'SHIFT — ЦИФРОВОЙ ФОКУС');

    // A level knows what it is: its index in the run, how hard it is, what stands
    // at the end of it and whether that end is a shop or the boat.
    const isFinal = mode === 'final';
    const bossFights = agentFights.filter(f => f.boss);
    return {
      tier: tier || 0,
      sec: SECTORS[tier || 0] || SECTORS[0],
      diff: diff,
      mode: mode,
      boss: bossFights.length ? bossFights[0].boss : null,
      bossName: bossFights.length ? BOSS_NAMES[tier] : null,
      bossFight: bossFights.length ? bossFights[0] : null,
      isFinal: isFinal,
      portal: !isFinal,
      tiles: tiles,
      width: W,
      rows: ROWS,
      tile: TILE,
      groundRow: GROUND_ROW,
      enemies: enemies,
      collectibles: collectibles,
      checkpoints: checkpoints,
      crates: crates,
      decor: decor,
      signs: signs,
      cameo: cameo,
      agentFights: agentFights,
      finishX: finishX,
      // The broken machine from part 1 sits on tiles 1-5; the hero starts just
      // clear of the torn door, so the opening reads as "already climbed out
      // and set off" instead of spawning inside his own car.
      spawnX: 8.8 * TILE,
      spawnY: (GROUND_ROW - 2) * TILE
    };
  }

  function makeEnemy(def) {
    if (def.type === 'drone') {
      return {
        type: 'drone',
        x: def.x,
        y: def.y,
        baseY: def.y,
        vx: 55 * (def.dir || 1),
        vy: 0,
        w: 34,
        h: 24,
        dir: def.dir || 1,
        hp: 1,
        phase: Math.random() * Math.PI * 2,
        alive: true,
        shootTimer: 1.1 + Math.random() * 1.5,
        telegraph: 0,
        hurtFlash: 0
      };
    }
    if (def.type === 'turret') {
      return {
        type: 'turret',
        x: def.x, y: def.y, baseY: def.y,
        vx: 0, vy: 0,
        w: 28, h: 34,
        dir: def.dir || -1,
        hp: 3,
        phase: Math.random() * Math.PI * 2,
        // The hunter hovers, so it has a beat to patrol: `patrolX` is the centre
        // of it, set here rather than lazily on the first tick.
        patrolX: def.x,
        alive: true,
        shootTimer: 1.2 + Math.random(),
        burst: 0,
        telegraph: 0,
        hurtFlash: 0
      };
    }
    if (def.type === 'shielder') {
      return {
        type: 'shielder',
        x: def.x, y: def.y,
        vx: 34 * (def.dir || 1), vy: 0,
        w: 34, h: 42,
        dir: def.dir || -1,
        hp: 2,
        phase: Math.random() * Math.PI * 2,
        alive: true,
        onGround: false,
        hurtFlash: 0
      };
    }
    if (def.type === 'hound') {
      return {
        type: 'hound',
        x: def.x, y: def.y,
        vx: 130 * (def.dir || -1), vy: 0,
        w: 40, h: 20,
        dir: def.dir || -1,
        hp: 2,
        phase: Math.random() * Math.PI * 2,
        alive: true,
        lunge: 0,
        hurtFlash: 0
      };
    }
    // The patrolling guard. v3.4: it is a Fallout mech now, so it patrols at a
    // heavy pace, and `walkPhase` is the distance it has walked -- the sprite
    // picks its two walk frames from that, so a guard that stops against a wall
    // stands on a planted foot instead of jogging in place.
    return {
      type: 'walker',
      x: def.x,
      y: def.y,
      vx: 42 * (def.dir || 1),
      vy: 0,
      w: 30,
      h: 38,
      dir: def.dir || 1,
      hp: 1,
      phase: Math.random() * Math.PI * 2,
      alive: true,
      onGround: false,
      hurtFlash: 0,
      walkPhase: 0,
      stalled: false
    };
  }

  return {
    TILE: TILE,
    ROWS: ROWS,
    GROUND_ROW: GROUND_ROW,
    GRAVITY: GRAVITY,
    LEVEL_WIDTH_TILES: LEVEL_WIDTH_TILES,
    SECTORS: SECTORS,
    PARTS: PARTS,
    sectorIndexAtTile: sectorIndexAtTile,
    buildLevel: buildLevel,
    buildLevelAt: buildLevelAt,
    buildRun: buildRun,
    LEVEL_TILES: LEVEL_TILES,
    LEVELS: LEVELS,
    DIFFICULTY: DIFFICULTY,
    BOSS_NAMES: BOSS_NAMES,
    makeEnemy: makeEnemy
  };
})();
