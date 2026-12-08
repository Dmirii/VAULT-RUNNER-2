'use strict';

// VAULT RUNNER II: NEON PROTOCOL — side-scrolling 2.5D platformer world.
// Tile-based level with a visual depth lane for Matrix dodges.
window.VRWorld = (function () {
  const TILE = 48;
  const ROWS = 13;
  const GROUND_ROW = 10;
  const GRAVITY = 2600;
  const LEVEL_WIDTH_TILES = 236;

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
      to: 78,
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
      from: 78,
      to: 158,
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
      from: 158,
      to: LEVEL_WIDTH_TILES,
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

  function buildLevel(seed) {
    const rnd = mulberry32(seed || 0xC0FFEE);
    const tiles = new Uint8Array(LEVEL_WIDTH_TILES * ROWS);
    const enemies = [];
    const collectibles = [];
    const checkpoints = [];
    const crates = [];
    const decor = [];
    const signs = [];

    function idx(tx, ty) { return ty * LEVEL_WIDTH_TILES + tx; }
    function set(tx, ty, v) {
      if (tx < 0 || tx >= LEVEL_WIDTH_TILES || ty < 0 || ty >= ROWS) return;
      tiles[idx(tx, ty)] = v;
    }
    function get(tx, ty) {
      if (tx < 0 || tx >= LEVEL_WIDTH_TILES || ty < 0 || ty >= ROWS) return 0;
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
    for (let tx = 0; tx < LEVEL_WIDTH_TILES; tx++) {
      const inIntro = tx < 14;
      const gap = !inIntro && tx > 18 && tx < LEVEL_WIDTH_TILES - 20 && rnd() < 0.075;
      if (gap) {
        const len = 2 + ((rnd() * 2) | 0);
        for (let g = 0; g < len && tx + g < LEVEL_WIDTH_TILES - 18; g++) {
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
      if (tx > 14 && tx < LEVEL_WIDTH_TILES - 12 && get(tx, GROUND_ROW - 1) === 0) {
        const er = rnd();
        if (er < 0.075) {
          enemies.push({ type: 'walker', x: (tx + 0.5) * TILE, y: (GROUND_ROW - 1) * TILE, dir: rnd() < 0.5 ? -1 : 1 });
        } else if (er < 0.105 && tx > 30) {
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
    while (tx < LEVEL_WIDTH_TILES - 16) {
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
        // never right before a pit, otherwise the jump arc is trapped.
        let clear = true;
        for (let dx = -3; dx <= 6; dx++) {
          if (!ground(tx + dx)) { clear = false; break; }
        }
        if (clear) {
          set(tx, GROUND_ROW - 2, 5);
          set(tx + 1, GROUND_ROW - 2, 5);
          if (rnd() < 0.6) collectibles.push({ type: 'coin', x: (tx + 0.5) * TILE, y: (GROUND_ROW - 1) * TILE, taken: false });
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
    for (let sx = 20; sx < LEVEL_WIDTH_TILES - 14; sx++) {
      if (get(sx, GROUND_ROW - 1) !== 0) continue;
      if (get(sx, GROUND_ROW - 2) !== 0) continue;
      if (!isFairSpikeSpot(sx)) continue;
      // A pickup already sitting on this tile wins: a coin with a spike grown
      // through it reads as a bug, and a reward you cannot take is worse than
      // one less hazard.
      if (collectibles.some(c => Math.abs(c.x - (sx + 0.5) * TILE) < TILE * 0.6 && c.y > (GROUND_ROW - 2) * TILE)) continue;
      if (rnd() < 0.06) set(sx, GROUND_ROW - 1, 3);
    }

    // Checkpoints every ~52 tiles, on the ground. Two machines per sector, one
    // early and one late, so the road always offers a place to spend money and
    // save the run -- both are the same object in this level: a checkpoint
    // without the dispensary is a wasted stop.
    for (let sec = 0; sec < SECTORS.length; sec++) {
      const a = SECTORS[sec].from + Math.round((SECTORS[sec].to - SECTORS[sec].from) * 0.42);
      const b = SECTORS[sec].from + Math.round((SECTORS[sec].to - SECTORS[sec].from) * 0.86);
      for (const want of [a, b]) {
        // a machine needs flat ground and no wall: look for the nearest such tile
        for (let k = 0; k < 12; k++) {
          const cx = want + k;
          if (cx < 20 || cx > LEVEL_WIDTH_TILES - 12) continue;
          if (!ground(cx)) continue;
          if (get(cx, GROUND_ROW - 1) !== 0 || get(cx, GROUND_ROW - 2) !== 0) continue;
          checkpoints.push({ x: (cx + 0.5) * TILE, y: (GROUND_ROW - 1) * TILE, active: false });
          break;
        }
      }
    }

    // He is already here. The cameo is a place, not an enemy: a figure standing
    // on the last stretch before the port, watching the runner arrive. No
    // collision, no health -- just the moment the level admits someone else got
    // this far. The fights themselves come later.
    // He stands on something solid and does not stand on spikes: a cameo with
    // a spike strip grown through his boots is the kind of detail that undoes
    // the scene. Prefer a step to stand on, fall back to the open floor.
    let cameoX = (LEVEL_WIDTH_TILES - 24) * TILE;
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
    const fightMarks = [
      { kind: 'copy', at: 0.62 },     // end of the wasteland sector
      { kind: 'glitch', at: 0.88 }    // end of the road, before the port
    ];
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
      const mark = Math.round(LEVEL_WIDTH_TILES * fightMarks[f].at);
      let best = null, bestScore = -1, bestDist = 0;
      // Search close to the mark first; only widen if the sector simply has no
      // open floor there. The two fights must never collapse onto one spot, and
      // an arena already claimed by the other fight is out of bounds.
      for (const radius of [24, 60]) {
        for (let c = Math.max(24, mark - radius); c < Math.min(LEVEL_WIDTH_TILES - 26, mark + radius); c++) {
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
        // Three rows of clear air: the runner is two tiles tall and he jumps.
        // A ledge over the arena would make the fight a crawl.
        set(best + d, GROUND_ROW - 1, 0);
        set(best + d, GROUND_ROW - 2, 0);
        set(best + d, GROUND_ROW - 3, 0);
      }
      agentFights.push({
        kind: fightMarks[f].kind,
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

    // Finish gate.
    const finishX = (LEVEL_WIDTH_TILES - 8) * TILE;
    for (let y = GROUND_ROW - 5; y < GROUND_ROW; y++) set(LEVEL_WIDTH_TILES - 9, y, 6);

    // Atmospheric decor at different depths (z > 0 is behind the play plane).
    const levelPx = LEVEL_WIDTH_TILES * TILE;
    for (let i = 0; i < 190; i++) {
      const layer = i % 3;
      const x = rnd() * levelPx;
      const sector = SECTORS[sectorIndexAtTile(Math.floor(x / TILE))];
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
      const sector = SECTORS[sectorIndexAtTile(Math.floor(x / TILE))];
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
      const edge = SECTORS[si].from;
      const from = Math.max(18, edge - 8);
      // wide enough on the far side that whatever the generator built there
      // (and whatever it built a step of) is gone too -- a stair inside the new
      // sector is a wall at the first tile of it
      const to = Math.min(LEVEL_WIDTH_TILES - 16, edge + 9);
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
    for (let sx = 30; sx < LEVEL_WIDTH_TILES - 16; sx++) {
      const sec = sectorIndexAtTile(sx);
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
      const kind = sec === 0 ? 'turret' : (sec === 1 ? 'shielder' : 'hound');
      if (enemies.some(e => e.type === kind)) continue;
      const from = Math.max(24, SECTORS[sec].from + 6);
      const to = Math.min(LEVEL_WIDTH_TILES - 12, SECTORS[sec].to - 6);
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
      const span = SECTORS[sec].to - SECTORS[sec].from;
      const wants = [
        { type: 'cell', at: SECTORS[sec].from + Math.round(span * 0.55) },
        { type: 'ammo', at: SECTORS[sec].from + Math.round(span * 0.3) }
      ];
      for (const want of wants) {
        // Search outward from the mark before giving up: the level's platform
        // layout is random, and "no perfect tile within two dozen" is common.
        // A pickup placed a few tiles further along still does its job; an
        // absent one leaves a sector with nothing to run for.
        let spot = null;
        const ok = (sx) => sx >= 16 && sx <= LEVEL_WIDTH_TILES - 14 &&
          ground(sx) && get(sx, GROUND_ROW - 1) === 0 && !ledgeAbove(sx) &&
          openLeft(sx) && landingFloor(sx) && !placed.some(px => Math.abs(px - sx) < 10);
        for (let k = 0; k < 70 && spot == null; k++) {
          if (ok(want.at + k)) spot = want.at + k;
          else if (ok(want.at - k)) spot = want.at - k;
        }
        if (spot != null) {
          collectibles.push({ type: want.type, x: (spot + 0.5) * TILE, y: LANE_Y, taken: false });
          placed.push(spot);
        }
      }
    }
    // Plus a thin scatter, so a long level is not a fixed script either.
    for (let sx = 24; sx < LEVEL_WIDTH_TILES - 18; sx++) {
      if (!ground(sx) || get(sx, GROUND_ROW - 1) !== 0 || ledgeAbove(sx) || !openLeft(sx)) continue;
      // the same fairness rules as the guaranteed aid: nothing at a pit lip
      if (!ground(sx - 1) || !landingFloor(sx)) continue;
      if (placed.some(px => Math.abs(px - sx) < 14)) continue;
      if (rnd() < 0.02) {
        collectibles.push({ type: 'cell', x: (sx + 0.5) * TILE, y: LANE_Y, taken: false });
        placed.push(sx);
      }
    }

    // An echo is a spare body, so it stands where a body can stand: on a real
    // platform, one tier up, and never in mid-air. If the sector has no platform
    // near its mark we walk outward until we find a ledge; failing that the echo
    // drops to the ground lane rather than hanging unreachable in the dark.
    const echoSpots = [0.33, 0.62, 0.88];
    for (let e = 0; e < echoSpots.length; e++) {
      const mark = Math.round(LEVEL_WIDTH_TILES * echoSpots[e]);
      let spot = null;
      for (let span = 0; span <= 30 && !spot; span++) {
        for (const side of (span === 0 ? [0] : [-1, 1])) {
          const tx = mark + side * span;
          if (tx < 20 || tx >= LEVEL_WIDTH_TILES - 18) continue;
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
        while (tx < LEVEL_WIDTH_TILES - 18 && !ground(tx)) tx++;
        spot = { x: (tx + 0.5) * TILE, y: LANE_Y };
      }
      collectibles.push({ type: 'echo', x: spot.x, y: spot.y, taken: false });
    }

    // --- weapon crates ----------------------------------------------------
    // Three crates, one per sector, on flat ground the player cannot miss:
    // the shotgun before the dust, the rail before the fury road, and one
    // spare shotgun for the climb to the port.
    const crateSpots = [0.22, 0.5, 0.78];
    for (let i = 0; i < crateSpots.length; i++) {
      let tx2 = Math.round(LEVEL_WIDTH_TILES * crateSpots[i]);
      for (let k = 0; k < 24 && (!ground(tx2) || get(tx2, GROUND_ROW - 1) !== 0); k++) tx2++;
      crates.push({
        x: (tx2 + 0.5) * TILE,
        // A case stands ON the road, and the road's surface is the TOP face of
        // the ground tile: `GROUND_ROW * TILE`. `(GROUND_ROW - 1) * TILE` put
        // every crate a whole tile up in the air -- the same off-by-one-tile
        // anchor that floated the pier over its own water.
        y: GROUND_ROW * TILE,
        weapon: i === 1 ? 'rail' : 'shotgun',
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

    // Intro and control signs.
    signs.push({ x: 3 * TILE, y: (GROUND_ROW - 3) * TILE, text: '← → / A D — БЕГ' });
    signs.push({ x: 8 * TILE, y: (GROUND_ROW - 3) * TILE, text: 'SPACE / ↑ — ПРЫЖОК ×2' });
    signs.push({ x: 13 * TILE, y: (GROUND_ROW - 3) * TILE, text: 'SHIFT — ЦИФРОВОЙ ФОКУС' });

    return {
      tiles: tiles,
      width: LEVEL_WIDTH_TILES,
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
    makeEnemy: makeEnemy
  };
})();
