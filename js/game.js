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
      version: gen ? gen.version : '3.0.0',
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
  // Latin + kana only: the pseudographic line sits in 6 px type under the sign
  // text, where a katakana or a box-drawing char turns into a row of tofu boxes in
  // the Android WebView. These are the glyphs every system font already has.
  const ASCII_GLYPHS = '01:#/\\|=+-*<>[]{}abcdefhknrstuvxyz';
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
    if (!level) return SECTORS[0];
    return SECTORS[level.tier || 0] || SECTORS[0];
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
  // What the run has taken, for the HUD and the end screen: the player has to
  // see the collection grow, or the pickups stop existing once he passes them.
  let taken = 0;
  let takenTotal = 0;
  // expanding rings and a brief scale-pop on the counters, both purely for the
  // feel of taking something; they carry no information the HUD does not.
  let pickupFx = [];
  let scorePop = 0;
  // --- the dispensary -------------------------------------------------------
  // Money is only worth picking up if it buys something. Every checkpoint has a
  // machine; it opens when he stands at it and deals in credits, priced by what
  // the run is actually short of.
  let shop = null;            // the panel is up
  let shopCp = null;          // the checkpoint he is standing at, if any
  let shopBought = 0;         // how many things this machine has sold him
  const SHOP_ITEMS = [
    { id: 'med', name: '+1 HP', desc: 'тело и аптечка', cost: 40, color: '#ff4d5a' },
    { id: 'ammo', name: '+12 ПАТРОНОВ', desc: 'в текущий ствол', cost: 25, color: '#ffb84d' },
    { id: 'focus', name: '+40 ФОКУС', desc: 'замедление', cost: 30, color: '#38e8ff' },
    { id: 'life', name: 'ЗАПАСНОЕ ТЕЛО', desc: 'жизнь про запас', cost: 120, color: '#b8ffe0' }
  ];
  let lastShot = [];      // the rounds the last trigger pull actually put in the air
  let extraLabel = null;   // the one line a pickup raises about its own effect
  let gems = 0;
  let echoes = 1;          // spare bodies: the only real "life"
  let lifelineUsed = false; // the second chance has already been spent
  // --- the agent, and how loudly you are running --------------------------
  // Tail is pressure, not stealth: loud play makes him arrive sooner.
  const TAIL_MAX = 3;
  let tail = 0;
  let tailCooldown = 0;
  let tailIdle = 0;
  let agentFight = null;       // the fight in progress, if any
  let pursuit = null;          // he caught up outside an arena
  // The boat is not waiting for a fight: it leaves on a schedule.
  const BOAT_SECONDS = 90;     // countdown once the finale starts
  const CHASE_SECONDS = 25;    // last stretch: the deck gives way behind you
  let boat = null;             // {left, started, collapsed}
  // The finale is a LOADING, not a question. The boat has room for a runner, a
  // pistol and a med kit; everything else -- the spare bodies in the cold store,
  // the credits, the guns he found on the road -- stays on the quay. There is no
  // button that trades a body for a seat any more: the seat is his, and the pile
  // on the pier is what he pays for it.
  let loadout = null;          // the loading scene, while it is open
  let missedBoat = false;
  // --- god mode ------------------------------------------------------------
  // Typed, not pressed: "iddqd" anywhere in the run. It exists so the author
  // (and anyone checking a build) can walk the whole level without spending a
  // life on every spike. It is deliberately not a button: no UI advertises it,
  // and the save file records the run as unclean.
  const GOD_WORD = 'iddqd';
  let god = false;
  let godTyped = '';
  let godFlash = 0;
  let deaths = 0;
  let best = 0;
  let newBest = false;
  let levelTime = 0;
  let lastSectorIdx = 0;
  let sectorBanner = 0;
  // Between locations the runner stops, the world is held, and he says what he
  // is walking into. It is a pause with a point: the player reads the place
  // before it starts shooting at him.
  const PRE_SECONDS = 3.4;
  let preamble = null;        // { sec, t, shown, lines }
  // The opening sector is marked as already introduced: the hand-off card
  // ('ПРОТОКОЛ «ARGON» ЗАВЕРШЁН') already says where he is and what happened, so
  // a second card straight after it repeats the same news and delays the run.
  // Sector 1 and 2 still get their cards when he actually walks into them.
  let preambleSeen = [true, false, false];
  let lastPlayerX = null;
  // Opening beat: the story hands off from part 1 here, so the first seconds of
  // a run caption the wreck instead of dropping the player in cold.
  // Legend card, shown over the opening seconds: it explains what happened at
  // the end of part 1 and what the player is looking at.
  let legendTime = 0;
  let legendDone = false;   // the hand-off card is an opening, not a loop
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
    // Ivory, not green: the sector it drops in is already green.
    coin: { kind: 'credits', value: 1, score: 25, color: '#e6eee9', label: '+25', radius: 16 },
    gem: { kind: 'focus', value: 25, score: 250, color: '#38e8ff', label: 'ФОКУС +25', radius: 18 },
    cell: { kind: 'health', value: 1, score: 150, color: '#ff4d5a', label: '+HP', radius: 19 },
    ammo: { kind: 'ammo', value: 6, score: 100, color: '#cfe9d8', label: '+6 ПАТРОНОВ', radius: 17 },
    echo: { kind: 'life', value: 1, score: 500, color: '#b8ffe0', label: 'ТЕЛО +1 ЖИЗНЬ', radius: 22 }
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
    agentIn: ['Он. Уже здесь.', 'Ну здравствуй.', 'Ты меня дождался.'],
    agentWin: ['У меня ещё есть тела.', 'Это ничего не меняет.', 'До порта.'],
    tail: ['Он идёт по следу.', 'Ещё немного шума — и он будет здесь.'],
    boat: ['Катер уходит по расписанию. Не для меня.', 'Сорок минут. Дальше он уйдёт сам.'],
    chase: ['Настил не держит. Беги.'],
    cameo: [
      'Он уже здесь. Стоит и ждёт.',
      'Стоит так, будто порт его.',
      'Мы с ним одинаково устали.'
    ]
  };
  // Letters only. Keyboard layout does not matter: e.key is already the letter
  // the player typed, so "iddqd" works on a Russian layout too ("iddqd" на
  // русской раскладке даёт те же буквы в e.key).
  function typeGodLetter(ch) {
    if (!ch || ch.length !== 1) return;
    const c = ch.toLowerCase();
    if (c < 'a' || c > 'z') return;
    godTyped = (godTyped + c).slice(-GOD_WORD.length);
    if (godTyped !== GOD_WORD) return;
    godTyped = '';
    toggleGod();
  }

  function toggleGod() {
    god = !god;
    godFlash = 1;
    if (god && player) {
      player.hp = player.maxHp;
      player.invuln = Math.max(player.invuln, 1.2);
    }
    addFloater(god ? 'РЕЖИМ БОГА' : 'РЕЖИМ БОГА ВЫКЛ', player.x, player.y - 64,
      god ? '#39ff88' : '#76a686');
    burst(player.x, player.y, god ? '#39ff88' : '#76a686', god ? 34 : 12, 260);
    camera.flash = god ? 0.8 : 0.3;
    A.checkpoint();
  }

  // A fall in god mode is not a death: it is a step. The runner is put down just
  // past the pit he fell into, on the first floor tile that is high enough to
  // stand on -- "за провалом", not "у чекпоинта".
  function rescueFromFall() {
    const px = player.x;
    const tx = Math.floor(px / TILE);
    const laneY = level.cameo ? level.cameo.y : (W.GROUND_ROW - 1) * TILE;
    for (let ahead = 1; ahead <= 10; ahead++) {
      const cx = tx + ahead;
      for (let ty = W.GROUND_ROW; ty >= 1; ty--) {
        if (!solidAt(cx, ty)) continue;
        // Standing room: the tile he occupies and the one above must be empty.
        let clear = true;
        for (let up = 1; up <= 2; up++) {
          if (solidAt(cx, ty - up)) { clear = false; break; }
        }
        if (!clear) continue;
        player.x = (cx + 0.5) * TILE;
        // The body is centred on y, so standing on the top of tile `ty` means
        // its centre is half a body above that tile's top edge -- plus the
        // tile he stands IN. The old formula used (ty - 1) * TILE, which is a
        // full tile too low: he came back from a fall inside the floor, where
        // nothing draws him and the camera has already left.
        player.y = ty * TILE - player.h / 2;
        player.vx = 0;
        player.vy = 0;
        player.onGround = true;
        player.jumps = 0;
        lastPlayerX = player.x;
        player.invuln = Math.max(player.invuln, 1.2);
        camera.x = Math.max(0, Math.min(level.width * TILE - viewW, player.x - viewW * 0.38));
        addFloater('ВЫТАЩИЛ', player.x, player.y - 56, '#39ff88');
        burst(player.x, player.y, '#39ff88', 18, 200);
        camera.shake = Math.max(camera.shake, 5);
        A.checkpoint();
        return;
      }
    }
    // Nothing solid within ten tiles (a long bridge of pits): stand him on the
    // lane row rather than drop him again. The feet go on the lane line, so the
    // body centre is half a body above it -- the same anchor bug as above.
    player.x = px;
    player.y = laneY - player.h / 2;
    player.vx = 0;
    player.vy = 0;
    player.onGround = true;
    player.jumps = 0;
    player.invuln = Math.max(player.invuln, 1.2);
    lastPlayerX = player.x;
  }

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

  // --- Agent John ----------------------------------------------------------
  // He is not a bullet sponge: the fight is about reading him. Every attack
  // has a telegraph, every attack has an opening, and the numbers below are
  // tuned so a full clip of the blaster is not enough but a rail shot into the
  // window nearly is.
  // --- bosses ---------------------------------------------------------------
  // Every level ends on one machine, and the machine is the answer to what the
  // level taught: the Warden shoots a spread you have to move for, the Harvester
  // walks you down and slams, the Interceptor charges the lane. They are built on
  // the agent's own body (type 'agent', an arena, a lock, a health read) because
  // that is the only shape in the game that is already a duel -- what changes is
  // the number in AGENT and which sheet draws it.
  const BOSSES = {
    warden: {
      art: 'boss_warden', hp: 26, speed: 150, shoot: 1.35, telegraph: 0.5, windup: 0.55,
      dash: 380, recover: 1.1, lag: 0.55, reward: 2500, bodies: 1, spread: 3, halo: '57,255,136'
    },
    harvester: {
      art: 'boss_harvester', hp: 38, speed: 120, shoot: 1.9, telegraph: 0.6, windup: 0.7,
      dash: 340, recover: 1.2, lag: 0.6, reward: 4000, bodies: 1, spread: 2, slam: true, halo: '255,160,60'
    },
    interceptor: {
      art: 'boss_interceptor', hp: 52, speed: 230, shoot: 1.6, telegraph: 0.45, windup: 0.5,
      dash: 620, recover: 0.85, lag: 0.45, reward: 6000, bodies: 2, spread: 3, halo: '255,90,60'
    }
  };

  const AGENT = {
    copy: {
      hp: 24, speed: 190, shoot: 1.15, telegraph: 0.42, windup: 0.5,
      dash: 470, recover: 1.1, lag: 0.6, reward: 2000
    },
    glitch: {
      hp: 32, speed: 165, shoot: 1.4, telegraph: 0.55, windup: 0.7,
      dash: 400, recover: 0.9, lag: 0.5, reward: 3000, swap: 7
    }
  };

  // How far inside its own edge each arena wall stands. The wall is a column of
  // code with a body: stopping exactly on the far edge lines the runner up with
  // the glyphs drawn on top of him.
  const LOCK_EDGE = 18;
  const LEGEND_SECONDS = 9;
  const LEGEND = {
    kicker: 'ПРОТОКОЛ «ARGON» ЗАВЕРШЁН — ДАЛЬШЕ ПЕШКОМ',
    title: 'ЧАСТЬ I · ARGON',
    body: [
      'Машина ещё цела — но дальше не проехать.',
      'Придётся прорываться до порта.',
      'У причала ждёт катер «Прорыв».'
    ],
    foot: 'ЧАСТЬ II · NEON'
  };
  // Parts are named after gases, one gas each. Part 2 is NEON: the gas the vault
  // glows with, and the only gas name allowed inside this build.
  const PART_GAS = (window.VRWorld && window.VRWorld.PARTS)
    ? (window.VRWorld.PARTS[1] || {}).gas || 'NEON'
    : 'NEON';
  let buttons = [];
  let touch = {
    left: false, right: false, jump: false, fire: false, focus: false, dodge: false, down: false
  };
  // The left half of a phone screen is not two buttons, it is a thumb. One
  // floating stick: press anywhere on that side and the ring appears under the
  // finger, so nothing has to be aimed at. Pull right to run, back to slow down
  // and turn, down to slide. This replaces the left/right pair -- not with a
  // single "forward/back" toggle, which would make "stop now" a two-tap idea,
  // but with one control that is analog and always under the thumb.
  const stick = { id: null, active: false, ox: 0, oy: 0, dx: 0, dy: 0, r: 60 };
  let safeInsetBottom = 0;
  let safeInsetLeft = 0;
  let safeInsetRight = 0;
  let keys = Object.create(null);
  const activePointers = new Map();

  function touchIdle() {
    touch.left = false;
    touch.right = false;
    touch.jump = false;
    touch.fire = false;
    touch.focus = false;
    touch.dodge = false;
    touch.down = false;
  }

  function syncTouch() {
    touchIdle();
    activePointers.forEach(function (id) {
      if (id === 'left') touch.left = true;
      else if (id === 'right') touch.right = true;
      else if (id === 'jump') touch.jump = true;
      else if (id === 'fire') touch.fire = true;
      else if (id === 'focus') touch.focus = true;
      else if (id === 'dodge') touch.dodge = true;
      else if (id === 'down') touch.down = true;
    });
    // The stick is analog where it matters and binary where the physics is:
    // past the deadzone it is a direction, and a drag down is a slide. It is
    // read after the buttons so a held stick and a held button cannot fight.
    if (stick.active) {
      const dead = 0.22;
      if (stick.dx < -dead) touch.left = true;
      else if (stick.dx > dead) touch.right = true;
      if (stick.dy > 0.55) touch.down = true;
      if (stick.dy < -0.7) touch.jump = true;
    }
  }

  // --- persistence ---------------------------------------------------------
  // Every saved thing is stamped with the build it was written by. A new deploy
  // changes the stamp, and the game starts from a clean state: no old record
  // standing from an older build, no leftover flag from a previous run, no god
  // mode carried over because the tab was never closed. Testing happens in the
  // browser on each update, so an update has to mean "this build, from zero".
  const BUILD_STAMP = (window.VRBuild && (window.VRBuild.version || window.VRBuild.code)) || 'dev';
  const STATE_PREFIX = 'vaultRunner.state.' + BUILD_STAMP + '.';
  let stateWiped = false;

  function wipeOldBuilds() {
    try {
      const keep = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf('vaultRunner.') === 0 && k.indexOf(STATE_PREFIX) !== 0) keep.push(k);
      }
      for (let i = 0; i < keep.length; i++) localStorage.removeItem(keep[i]);
      stateWiped = keep.length > 0;
    } catch (e) { /* no storage, no problem */ }
  }

  function stateGet(key) {
    try { return localStorage.getItem(STATE_PREFIX + key); } catch (e) { return null; }
  }
  function stateSet(key, value) {
    try { localStorage.setItem(STATE_PREFIX + key, String(value)); } catch (e) { /* ignore */ }
  }

  // The full set of things a run may have flipped. Everything here is reset on a
  // reload -- either because it lives only in the tab (god, audio) or because the
  // build stamp wipes it (record). The list exists so the reset is provable.
  function defaultOptions() {
    return {
      music: true,
      sfx: true,
      god: false,
      best: 0,
      legend: true
    };
  }
  let options = defaultOptions();

  function loadBest() {
    try {
      const v = parseInt(stateGet('best'), 10);
      return isNaN(v) ? 0 : v;
    } catch (e) { return 0; }
  }
  function saveBest(v) {
    // A god run is a walkthrough, not a score run: it never touches the record.
    if (god) return;
    stateSet('best', v);
  }
  wipeOldBuilds();
  best = loadBest();

  // --- sizing --------------------------------------------------------------
  function resize() {
    cw = Math.max(320, window.innerWidth || document.documentElement.clientWidth || 960);
    ch = Math.max(360, window.innerHeight || document.documentElement.clientHeight || 540);
    // The thumb controls must clear the home-gesture bar and the rounded
    // corners. index.html exposes env(safe-area-inset-*) as CSS variables; the
    // ones that matter here are the bottom (buttons) and the left/right
    // (wrap-around phones). Reading them is best-effort: a browser without
    // env() reports 0 and the old fixed margin stays.
    safeInsetBottom = 0;
    try {
      const cs = window.getComputedStyle && window.getComputedStyle(document.documentElement);
      if (cs) {
        const b = parseFloat(cs.getPropertyValue('--sab')) || 0;
        const l = parseFloat(cs.getPropertyValue('--sal')) || 0;
        const rr = parseFloat(cs.getPropertyValue('--sar')) || 0;
        safeInsetBottom = Math.max(0, Math.min(60, b));
        safeInsetLeft = Math.max(0, Math.min(60, l));
        safeInsetRight = Math.max(0, Math.min(60, rr));
      }
    } catch (e) { /* no computed style, no insets */ }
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

  // Which level of the run we are on: 0 ruins, 1 dust, 2 the road to the port.
  // Everything that used to be "the sector the runner is standing in" now reads
  // this instead, because a level is one sector and the runner never leaves it
  // by walking -- he leaves it through the yard at the end.
  let levelIndex = 0;
  let runScore = 0;        // the score carried across levels, before the local one
  let levelTotal = 0;      // the run clock: every level, not the one he is on
  let equip = null;        // what the truck carries between levels
  let upgrade = null;      // the shop at the end of a level, while it is open

  function levelSeed(tier, seed) {
    // Each level is its own road: a different seed, so the three are not the
    // same level three times in a different colour.
    const base = (seed == null ? 0xC0FFEE : seed) >>> 0;
    return (base ^ Math.imul(0x9E3779B1, (tier | 0) + 1)) >>> 0;
  }

  // Everything a level brings with it: the tile map, the roster, the crates, the
  // pickups, the boss, the weather seed. Loading a level used to fill in only
  // the level object; the player was left where he stood with the gun he had in
  // his hands, so a run that started after another one opened on the old road's
  // crate, at the old road's coordinate, with a shotgun he never picked up. The
  // body, the bullets and the world's own state are reset here, in one place,
  // for every caller -- a new run, the next level, and the tools.
  function loadLevelAt(tier, seed) {
    levelIndex = Math.max(0, Math.min(W.LEVELS - 1, tier | 0));
    // Tests and tools hold on to `level()` across a restart, so the object is
    // refilled in place instead of replaced: a stale handle then still points at
    // the level the game is actually playing.
    const fresh = W.buildLevelAt(seed == null ? levelSeed(levelIndex) : seed, levelIndex);
    if (level && level !== fresh) {
      for (const k in level) delete level[k];
      Object.assign(level, fresh);
    } else {
      level = fresh;
    }
    // How much is out there at all: the HUD needs the denominator.
    takenTotal = 0;
    for (let i = 0; i < level.collectibles.length; i++) {
      if (!level.collectibles[i].taken) takenTotal++;
    }
    enemies = level.enemies.map(W.makeEnemy);
    bullets = [];
    lastShot = [];
    particles = [];
    pickupFx = [];
    scorePop = 0;
    floaters = [];
    afterimages = [];
    resetPlayer();
    camera.x = Math.max(0, player.x - viewW * 0.35);
    camera.y = 0;
    lastSectorIdx = 0;
    sectorBanner = 0;
    // One run, one hand-off: the legend opens the FIRST road. Carrying its clock
    // into the yard raised it again after the shop, over the arrival card of the
    // second place -- and two cards on one screen is none.
    legendTime = legendDone ? LEGEND_SECONDS + 1 : 0;
    // The arrival card is raised by whoever moved him here -- startPreamble from
    // nextLevel -- and only after the body exists and stands where the new road
    // puts him. Here it is cleared, never set.
    preamble = null;
    preambleSeen = [true, false, false];
    lastPlayerX = player ? player.x : null;
    showLegendPaused = false;
    return fresh;
  }

  function loadLevel(seed) {
    // Tests and tools hold on to `level()` across a restart, so the object is
    // refilled in place instead of replaced: a stale handle then still points at
    // the level the game is actually playing.
    const fresh = W.buildLevel(seed || 0xC0FFEE);
    if (level && level !== fresh) {
      for (const k in level) delete level[k];
      Object.assign(level, fresh);
    } else {
      level = fresh;
    }
    // How much is out there at all: the HUD needs the denominator, otherwise
    // "24" is a number with nothing to compare it to.
    takenTotal = 0;
    for (let i = 0; i < level.collectibles.length; i++) {
      if (!level.collectibles[i].taken) takenTotal++;
    }
    enemies = level.enemies.map(W.makeEnemy);
    bullets = [];
    particles = [];
    pickupFx = [];
    scorePop = 0;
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
    preamble = null;
    preambleSeen = [true, false, false];
    lastPlayerX = player ? player.x : null;
    showLegendPaused = false;
  }

  // --- the run is three levels ----------------------------------------------
  // What carries from one level to the next is what the runner IS: bodies, HP
  // ceiling, focus, credits, the spare bodies in the bank. What does not carry
  // is what belongs to a place: the weapon case is the level's own, the
  // collectibles are the level's own, the checkpoints are the level's own. The
  // truck takes him and the money; it does not take the shotgun.
  function startRun() {
    A.unlock();
    A.setGameState(true);
    A.sfx('start');
    score = 0;
    runScore = 0;
    coins = 0;
    gems = 0;
    taken = 0;
    shop = null;
    shopCp = null;
    deaths = 0;
    echoes = 1;          // one spare body from the start
    lifelineUsed = false;
    tail = 0;
    tailCooldown = 0;
    tailIdle = 0;
    agentFight = null;
    pursuit = null;
    boat = null;
    loadout = null;
    missedBoat = false;
    newBest = false;
    levelTime = 0;
    levelTotal = 0;
    equip = null;        // the weapon, the HP he has left and the credits stay HERE
    levelIndex = 0;
    legendDone = false;  // a new run gets its hand-off again
    // A run starts from the ground up: fresh body, empty hands, this level's own
    // road. Nothing from a previous run survives except the record on the wall.
    loadLevelAt(0);
    say('start');
    state = 'playing';
    A.startMusic();
    A.setTrack(0, true);
  }

  function startGame() { startRun(); }

  // --- what the truck carries ------------------------------------------------
  function takeEquip() {
    return {
      weapon: player.weapon,
      ammo: player.ammo,
      reserve: player.reserve || 0,
      hp: player.hp,
      maxHp: player.maxHp,
      focus: player.focus,
      maxFocus: player.maxFocus,
      echoes: echoes,
      coins: coins,
      gems: gems,
      score: score
    };
  }

  function applyEquip(eq) {
    if (!eq) return;
    player.weapon = eq.weapon;
    player.ammo = eq.ammo;
    player.reserve = eq.reserve;
    player.hp = eq.hp;
    player.maxHp = eq.maxHp;
    player.focus = eq.focus;
    player.maxFocus = eq.maxFocus;
    echoes = eq.echoes;
    coins = eq.coins;
    gems = eq.gems;
    score = eq.score;
  }

  // The shop at the end of a level, then the next road. This is the whole of
  // "a sector is a level": the runner does not walk into sector 2, he drives
  // there, and the drive is where the spending happens.
  function nextLevel() {
    if (levelIndex >= W.LEVELS - 1) return false;
    const eq = takeEquip();
    levelIndex++;
    // The hand-off is spent the moment the first road is left, even if he ran
    // through it faster than the card could fade: it is an opening, not a jingle.
    legendDone = true;
    shop = null;
    shopCp = null;
    upgrade = null;
    loadLevelAt(levelIndex);
    applyEquip(eq);
    // A weapon does not travel: the case of the new level is the new level's
    // answer, and the first crate is the first thing to run for.
    player.weapon = 'blaster';
    player.ammo = 0;
    // He starts the new road with the health he ended the last one, but never
    // below half: a level that opens on one hit point is a level you lose to
    // the first drone, which is not a difficulty curve.
    player.hp = Math.max(Math.ceil(player.maxHp / 2), Math.min(player.maxHp, player.hp));
    player.spawnX = player.x;
    player.spawnY = player.y;
    player.checkpoint = 0;
    levelTotal += levelTime;
    levelTime = 0;
    boat = null;
    loadout = null;
    agentFight = null;
    pursuit = null;
    A.setTrack(levelIndex, true);
    A.checkpoint();
    state = 'playing';
    // The card the player gets on arrival names the place, the boss and what
    // the level is short of. It is the same card as a sector border used to
    // raise, only now it is the only way in.
    startPreamble(levelIndex, true);
    return true;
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
    if (state === 'loadout') return;   // the loading is not pausable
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

  // --- the boat -------------------------------------------------------------
  // Three ways the finale can end, and only one of them is a fight.
  function boardBoat() {
    // Reachable from the loading scene as well as from a run where there was
    // nothing to leave behind, so it accepts both.
    if (state !== 'playing' && state !== 'loadout') return;
    state = 'won';
    if (player.matrix) matrixOff();
    // The med kit is one of the two things that fit, so it does what a med kit
    // does: he arrives patched up, not on his last hit point.
    player.hp = Math.min(player.maxHp, player.hp + 1);
    // A boat you caught is worth more than a boat that waited: the countdown
    // that is left on the clock is the margin you brought.
    score += 5000 + Math.floor((boat ? boat.left : 0) * 40) + player.hp * 500;
    if (score > best) { best = score; saveBest(best); newBest = !god; }
    A.setGameState(false);
    A.win();
  }

  function missBoat() {
    // Reachable from the loading scene too: the boat does not wait for a man to
    // finish packing.
    if (state !== 'playing' && state !== 'loadout') return;
    missedBoat = true;
    if (player.matrix) matrixOff();
    if (score > best) { best = score; saveBest(best); newBest = !god; }
    state = 'lost';
    A.setGameState(false);
    A.gameOver();
  }

  // What the boat will take, and what it will not. The list is the SCENE, not a
  // menu: the panel shows the real numbers of this run, and the tap that closes
  // it is the moment he leaves them behind.
  function loadoutRows() {
    const rows = [
      { id: 'pistol', take: true, name: 'ПИСТОЛЕТ', note: 'в кобуре, на поясе' },
      { id: 'medkit', take: true, name: 'АПТЕЧКА', note: '+1 HP' + (player.maxHp > 3 ? ' · потолок ' + player.maxHp : '') },
      { id: 'bodies', take: false, name: 'ЗАПАСНЫЕ ТЕЛА', note: echoes > 0 ? echoes + ' шт · холодный склад порта' : 'ни одного' }
    ];
    // The blaster IS the pistol, so it does not get a second row of its own: a
    // manifest that lists the sidearm twice reads as a mistake. Only a gun he
    // FOUND on the road is something the boat refuses.
    if (player.weapon === 'shotgun' || player.weapon === 'rail') {
      rows.push({
        id: 'weapon',
        take: false,
        name: player.weapon === 'shotgun' ? 'ДРОБОВИК «КУВАЛДА»' : 'РЕЛЬСА «ИГЛА»',
        note: 'ствол с дороги остаётся'
      });
    }
    rows.push(
      { id: 'credits', take: false, name: '₵ ' + coins, note: 'кредиты на причале' },
      { id: 'loot', take: false, name: 'СОБРАНО ' + taken, note: 'всё, что он подобрал' }
    );
    return rows;
  }

  function openLoadout() {
    if (loadout || state !== 'playing') return false;
    state = 'loadout';
    if (player && player.matrix) matrixOff();
    loadout = { t: 0, rows: loadoutRows(), total: echoes };
    A.suspend();
    A.checkpoint();
    return true;
  }

  // Board. The seat is his; the pile stays. What the boat takes is written on the
  // win screen, so the player can read what he gave up for it.
  function loadUp() {
    if (!loadout || state !== 'loadout') return false;
    const paid = { bodies: echoes, credits: coins, weapon: player.weapon, loot: taken };
    echoes = 0;
    coins = 0;
    player.weapon = 'blaster';
    player.ammo = 0;
    loadout = { t: 0, rows: loadoutRows(), total: 0, done: paid };
    A.resume();
    A.setGameState(true);
    boardBoat();
    return true;
  }

  function completeLevel() {
    if (state !== 'playing') return;
    state = 'won';
    if (player.matrix) matrixOff();
    score += Math.max(0, 5000 - Math.floor(levelTime) * 20) + player.hp * 500;
    if (score > best) {
      best = score;
      saveBest(best);
      newBest = !god;
    }
    A.setGameState(false);
    A.win();
  }

  function killPlayer(reason) {
    if (state !== 'playing' || player.invuln > 0) return;
    // God mode: nothing takes a life. Contact still costs nothing, spikes still
    // hurt the screen a little, but the HP bar does not move.
    if (god) {
      if (reason !== 'fall') player.invuln = 0.6;
      return;
    }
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
        openSpawnPod();
        dismissJohn();
        addFloater('ТЕЛО · ЕЩЁ РАЗ', player.x, player.y - 50, '#b8ffe0');
        burst(player.x, player.y, '#b8ffe0', 30, 300);
        return;
      }
      // One honest second chance per run, on top of the echo bodies.
      if (!lifelineUsed) {
        lifelineUsed = true;
        player.hp = Math.max(1, Math.ceil(player.maxHp / 2));
        respawn();
        player.invuln = 2.4;
        addFloater('ВТОРОЕ ДЫХАНИЕ', player.x, player.y - 50, '#39ff88');
        burst(player.x, player.y, '#39ff88', 26, 280);
        camera.flash = 1;
        return;
      }
      deaths++;
      if (player.matrix) matrixOff();
      if (score > best) { best = score; saveBest(best); newBest = !god; }
      state = 'gameover';
      A.setGameState(false);
      A.gameOver();
      return;
    }
    respawn();
  }

  // Standing at a checkpoint opens the dispensary. Standing at a checkpoint
  // *before* it is lit does not: the machine is asleep until the run reaches it.
  function updateShop() {
    if (shop) return;
    shopCp = null;
    for (let i = 0; i < level.checkpoints.length; i++) {
      const cp = level.checkpoints[i];
      if (!cp.active) continue;
      // Standing on it, not next to it: the machine is a step you take, and the
      // window is generous enough that a runner does not have to stop exactly.
      if (Math.abs(cp.x - player.x) < 70 && Math.abs(cp.y - player.y) < 90) { shopCp = cp; break; }
    }
  }

  function openShop() {
    if (!shopCp) return false;
    shop = { idx: level.checkpoints.indexOf(shopCp), t: 0 };
    shopBought = 0;
    if (player && player.matrix) matrixOff();
    A.sfx('menu');
    return true;
  }

  function closeShop() {
    if (!shop) return false;
    shop = null;
    A.sfx('select');
    return true;
  }

  // --- the end of a level: the shop, then the road ---------------------------
  // The dispensary at a checkpoint sells what a run is short of in the middle of
  // a road; this one sells what the NEXT level is going to be short of, which is
  // a different question. Two things are on offer there and nothing else: a body
  // for the bank, and a bigger health ceiling. A level that ends with a full
  // shelf of consumables is a level you never have to be careful in.
  const UPGRADE_ITEMS = [
    { id: 'life', name: 'ЗАПАСНОЕ ТЕЛО', desc: 'жизнь про запас · уходит с тобой', base: 120, step: 110, color: '#b8ffe0', max: 3 },
    { id: 'hp', name: '+1 HP НАВСЕГДА', desc: 'потолок здоровья на весь забег', base: 90, step: 80, color: '#ff4d5a', max: 5 },
    { id: 'focus', name: '+50 ФОКУС', desc: 'замедление на старте', base: 40, step: 30, color: '#38e8ff', max: 150 }
  ];

  function openUpgrade() {
    if (upgrade) return false;
    level.reachedYard = true;
    upgrade = { bought: 0, t: 0, sel: 0 };
    if (player && player.matrix) matrixOff();
    A.checkpoint();
    return true;
  }

  function upgradePrice(it) {
    return Math.round(it.base + it.step * (upgrade ? upgrade.bought : 0));
  }

  function upgradeFull(it) {
    if (it.id === 'life') return echoes >= it.max;
    if (it.id === 'hp') return player.maxHp >= it.max;
    return player.maxFocus >= 150;
  }

  function buyUpgrade(id) {
    if (!upgrade || level.isFinal) return false;
    const it = UPGRADE_ITEMS.find(function (x) { return x.id === id; });
    if (!it) return false;
    if (upgradeFull(it)) { A.sfx('deny'); return false; }
    const price = upgradePrice(it);
    if (coins < price) { A.sfx('deny'); return false; }
    coins -= price;
    upgrade.bought++;
    if (id === 'life') echoes = Math.min(it.max, echoes + 1);
    else if (id === 'hp') { player.maxHp = Math.min(5, player.maxHp + 1); player.hp = player.maxHp; }
    else { player.maxFocus = 150; player.focus = Math.min(player.maxFocus, player.focus + 50); }
    score += 80;
    A.gem();
    burst(player.x, player.y - 10, it.color, 18, 160);
    return true;
  }

  // Leave the yard. This is the only door between levels, so everything that
  // belongs to a level and not to the runner is decided here, once.
  function leaveYard() {
    if (!upgrade || level.isFinal) return false;
    upgrade = null;
    nextLevel();
    return true;
  }

  function shopPrice(item) {
    // Everything gets about a third more expensive with each purchase from the
    // same machine, so a checkpoint is a decision about what to buy first, not
    // a tap-to-win. The life is already the expensive one.
    return Math.round(item.cost * (1 + 0.35 * shopBought));
  }

  function buy(id) {
    if (!shop) return false;
    const item = SHOP_ITEMS.find(function (it) { return it.id === id; });
    if (!item) return false;
    const price = shopPrice(item);
    if (coins < price) { A.sfx('deny'); return false; }
    if (id === 'med' && player.maxHp >= 5 && player.hp >= player.maxHp) {
      addFloater('HP ПОЛОН', player.x, player.y - 44, '#ff4d5a');
      A.sfx('deny');
      return false;
    }
    if (id === 'life' && echoes >= 3) { A.sfx('deny'); return false; }
    coins -= price;
    shopBought++;
    if (id === 'med') {
      player.maxHp = Math.min(5, player.maxHp + (player.maxHp < 5 ? 1 : 0));
      player.hp = Math.min(player.maxHp, player.hp + 1);
    } else if (id === 'ammo') {
      const w = weaponStats();
      if (w.id === 'blaster') player.reserve = Math.min(40, (player.reserve || 0) + 12);
      else player.ammo = Math.min(w.ammoPerCrate * 2, player.ammo + 12);
    } else if (id === 'focus') {
      player.focus = Math.min(player.maxFocus, player.focus + 40);
      gems += 40;
    } else if (id === 'life') {
      echoes = Math.min(3, echoes + 1);
    }
    score += 50;
    addFloater('-₵' + price, player.x, player.y - 44, '#ffb84d');
    burst(player.x, player.y - 10, item.color, 16, 150);
    A.gem();
    return true;
  }

  // The pod the body came back out of, so the lid can stand open for a beat
  // instead of the machine pretending nothing happened. Purely a read: the state
  // decays on its own and touches no gameplay number.
  // He does not camp the pod. A spare body is a rewind to the checkpoint, and the
  // checkpoint is where the copy that caught him was standing a moment ago: put
  // the runner back and leave the copy there and the rewind is a death sentence
  // -- he rebuilds, lands on the same two hounds and the same man, and the whole
  // run is spent inside one tile of the level. Every rewind sends him away, and
  // the arena fight he belongs to ends with him (the wall opens, the road is
  // his again). Read this next to `respawn()`: the same rule, both doors.
  function dismissJohn() {
    let left = false;
    for (const e of enemies) {
      if (e.type !== 'agent') continue;
      if (!e.alive) continue;
      e.alive = false;
      left = true;
      if (e.twin) e.twin.alive = false;
    }
    if (pursuit) { pursuit = null; left = true; }
    if (agentFight) {
      // The appointment was kept and his HP was the price of it: the road past
      // the arena is open, and the boss is not standing in it again.
      agentFight.done = true;
      if (agentFight.agent) agentFight.agent.alive = false;
      // ...and the walls come down with him. `agentFight` is what holds the two
      // code columns up and clamps the runner inside them: leaving it set while
      // the fight is `done` traps him in an arena with nobody in it.
      agentFight = null;
      addFloater('ОН УШЁЛ', player.x, player.y - 70, '#76a686');
    }
    if (left) { tail = 0; tailCooldown = 25; }
    return left;
  }

  function openSpawnPod() {
    if (!level || !level.checkpoints) return;
    let best = null;
    let bestD = 160;
    for (let i = 0; i < level.checkpoints.length; i++) {
      const cp = level.checkpoints[i];
      const d = Math.abs(cp.x - player.spawnX);
      if (d < bestD) { bestD = d; best = cp; }
    }
    if (best) best.open = 5;
  }

  function respawn() {
    player.x = player.spawnX;
    player.y = player.spawnY;
    player.vx = 0;
    player.vy = 0;
    player.invuln = 1.6;
    openSpawnPod();
    dismissJohn();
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
    extraLabel = null;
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
          // The label is raised ONCE, by takePickup below, from what actually
          // happened to the number. This used to raise an unconditional
          // "+ПАТРОНЫ В ЗАПАС" here and then "+6 В ЗАПАС · ДО ПЕРВОГО ЯЩИКА"
          // on top of it, at the same x and y: two strings in the same pixels
          // render as a doubled, half-reversed smear that reads like mirrored
          // text over the spot where the box was taken.
          extraLabel = p.reserve >= 40 ? 'ЗАПАС ПОЛОН' : null;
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
    taken++;
    // The moment of contact is the whole point: a short punch of light, a ring
    // that expands out of him, the number rising and the coin's own sound. One
    // cue of each kind, all in the first 120 ms -- that is the loop a player
    // repeats a hundred times a level.
    burst(p.x, p.y - 6, d.color, d.kind === 'life' ? 26 : 14, 160);
    pickupFx.push({ x: p.x, y: p.y - 8, color: d.color, life: 0.42, max: 0.42, big: d.kind !== 'credits' });
    // What rises out of the pickup is what actually happened to the number. Before
    // this, a box taken with no gun in hand added six rounds to the reserve and
    // still announced "+6 ПАТРОНОВ" -- nothing in the HUD moved, so the box read
    // as un-picked-up. A pickup that lies about its effect is worse than a dull
    // one.
    let line = d.label;
    if (d.kind === 'ammo' && weaponStats().id === 'blaster') {
      line = extraLabel || ('+' + (d.value || 6) + ' В ЗАПАС · ДО ПЕРВОГО ЯЩИКА');
    }
    addFloater(line, p.x, p.y - 44, d.color);
    scorePop = Math.min(1, scorePop + (d.kind === 'credits' ? 0.35 : 0.8));
    if (d.kind === 'health' && p.hp >= p.maxHp) say('cell');
    if (d.kind === 'life') say('echo');
    return true;
  }

  // ---- tail -----------------------------------------------------------------
  // Loud play makes him arrive sooner. This is pressure, not stealth: nothing
  // here punishes a player for fighting, it just moves the appointment up.
  function addTail(amount, why) {
    if (state !== 'playing' || agentFight) return;
    if (tailCooldown > 0) return;
    tail = Math.min(TAIL_MAX, tail + amount);
    if (tail >= TAIL_MAX && !pursuit) {
      tailCooldown = 12;
      startPursuit();
      return;
    }
    if (tail > 0) tailCooldown = 1.2;
    if (tail === 2) say('tail');
  }

  // He catches up anywhere, once. The fight is the same body; the difference is
  // that it has no arena, so it is a chase with shooting, not a duel.
  function startPursuit() {
    const fight = agentFight || { kind: 'copy', x: player.x, y: player.y, from: player.x - 300, to: player.x + 300, done: false };
    const agent = spawnAgent(fight, 'copy');
    agent.pursuit = true;
    agent.hp = 12;                       // a skirmish, not a boss
    agent.maxHp = 12;
    enemies.push(agent);
    pursuit = { agent: agent, fight: fight };
    camera.shake = 8;
    say('agentIn');
    addFloater('ОН ДОГНАЛ', player.x, player.y - 80, '#ffb84d');
    A.checkpoint();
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
  // The height the machine's own base has to stand at.
  //
  // The road is the block of tiles that contains the ground row. Scanning down
  // from the sky finds a CEILING first -- the first machine sits under an
  // overhang three rows up, and that is exactly how the pod ended up hanging in
  // the air with its base plate floating while the runner walked through it.
  // So: take the ground row, climb to the top of the solid block it belongs to,
  // and that top face is the floor. A pit under the column falls back to the
  // authored lane.
  function floorHeight(x, fallbackY) {
    const tx = Math.floor(x / TILE);
    let ty = W.GROUND_ROW;
    if (!solidAt(tx, ty)) {
      for (let t = ty + 1; t < W.ROWS; t++) {
        if (solidAt(tx, t)) { ty = t; break; }
      }
    }
    if (!solidAt(tx, ty)) return fallbackY;
    while (ty > 0 && solidAt(tx, ty - 1)) ty--;
    return ty * TILE;
  }

  function solidAt(tx, ty) {
    const t = tileAt(tx, ty);
    return t === 1 || t === 2 || t === 4 || t === 5;
  }

  function moveBody(body, dt, isPlayer) {
    // A body in the air (a flyer, a dive, a jump) is stopped by a wall in front of
    // it, not by a ledge it is level with: the vertical test used the whole
    // hitbox, so a hound carrying its belly 4 px above a block was blocked by
    // that block and hovered against it forever. Only the part of the box ABOVE
    // its feet is what a wall can be hit with.
    const feetFloor = Math.floor((body.y + body.h / 2 - 2) / TILE);
    const wallTop = body.onGround ? feetFloor : feetFloor - 1;
    if (body.vx !== 0) {
      body.x += body.vx * dt;
      let box = body;
      const tx0 = Math.floor((box.x - box.w / 2) / TILE);
      const tx1 = Math.floor((box.x + box.w / 2) / TILE);
      const sy0 = Math.floor((box.y - box.h / 2) / TILE);
      const sy1 = Math.max(sy0, wallTop);
      if (body.vx > 0) {
        for (let ty = sy0; ty <= sy1; ty++) {
          if (solidAt(tx1, ty)) {
            body.x = tx1 * TILE - box.w / 2 - 0.01;
            body.vx = 0;
            break;
          }
        }
      } else {
        for (let ty = sy0; ty <= sy1; ty++) {
          if (solidAt(tx0, ty)) {
            body.x = (tx0 + 1) * TILE + box.w / 2 + 0.01;
            body.vx = 0;
            break;
          }
        }
      }
    }
    let box = body;
    let tx0 = Math.floor((box.x - box.w / 2) / TILE);
    let tx1 = Math.floor((box.x + box.w / 2) / TILE);
    let ty0 = Math.floor((box.y - box.h / 2) / TILE);
    let ty1 = Math.floor((box.y + box.h / 2) / TILE);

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

  // The name on the bar. A boss is the PLACE's monster and is called by the
  // place's name (СТОРОЖ, ЖНЕЦ, ПЕРЕХВАТЧИК); John is John only when it is
  // actually John. The bar used to print "ДЖОН-01 · КОПИЯ" over the Warden,
  // because the label was written back when every fight was John.
  function fightLabel(ag) {
    if (!ag) return 'ДЖОН-01 · КОПИЯ';
    if (ag.boss) return W.BOSS_NAMES[ag.tier || 0] || 'БОСС';
    return ag.kind === 'glitch' ? 'ДЖОН-02 · СБОЙ' : 'ДЖОН-01 · КОПИЯ';
  }

  // ---- the agent -----------------------------------------------------------
  // One body per fight. `mode` is the only thing the rest of the game cares
  // about: 'copy' repeats the runner's input after a lag, 'glitch' is two
  // bodies that trade places and lie to you about which is which.
  function spawnAgent(fight, kind) {
    const boss = fight && fight.boss ? BOSSES[fight.boss] : null;
    const def = boss || AGENT[kind] || AGENT.copy;
    const fromLeft = player.x < fight.x;
    const agent = {
      type: 'agent',
      kind: kind,
      // A boss is the level's, and it carries its own art, health and size. The
      // body is the agent's, because that is the fight the game already had.
      boss: boss ? fight.boss : null,
      art: boss ? boss.art : null,
      spread: boss ? (boss.spread || 1) : 1,
      // He arrives from the far edge of the arena, whichever side the runner
      // came in from -- but never behind a wall: the arena's own edge, not a
      // spot 150 px away that can land on the wrong side of the lock.
      x: Math.max(fight.from + LOCK_EDGE + 40, Math.min(fight.to - LOCK_EDGE - 40, fight.x + (fromLeft ? 150 : -150))),
      y: fight.y,
      baseY: fight.y,
      w: 30,
      h: 48,
      vx: 0,
      vy: 0,
      dir: fromLeft ? -1 : 1,
      hp: def.hp,
      maxHp: def.hp,
      alive: true,
      onGround: false,
      hurtFlash: 0,
      state: 'intro',
      stateTime: 0,
      lag: def.lag,
      history: [],
      shootTimer: 1.2,
      telegraph: 0,
      dash: 0,
      dashCool: 2.4,
      recover: 0,
      phase: 0,
      // the glitch twin: a second body that lies
      twin: null,
      swapTimer: def.swap || 0,
      // ...and the tier it arrived in, which is the difficulty of its numbers
      tier: (fight && fight.tier) || 0,
      // he does not shoot on the frame he appears
      intro: boss ? 2.2 : 1.5
    };
    if (boss) {
      // Wider and taller than a man: the body is what the bullets and the
      // bullets' hitboxes agree on, so a machine drawn at 104 px gets a 104 px
      // body instead of a 48 px one hidden inside its own art.
      agent.w = 46;
      agent.h = boss.slam ? 78 : 64;
      // The level's difficulty, spent on the boss it ends with: +40% health per
      // level on top of what the machine already is.
      agent.hp = Math.round(def.hp * (1 + 0.4 * (fight.tier || 0)));
      agent.maxHp = agent.hp;
      // A boss does not lie with a twin, it just hits harder.
      agent.twin = null;
    }
    if (kind === 'glitch' && !boss) {
      agent.twin = {
        x: agent.x + (fromLeft ? -110 : 110), y: agent.y, vx: 0, vy: 0,
        dir: -agent.dir, hp: 1, alive: true, ghost: true, hurtFlash: 0
      };
    }
    return agent;
  }

  // The agent does not "walk to the player": it commits. Dash, or shoot, or
  // keep a distance while the telegraph charges. Every branch has a window.
  function updateAgent(e, dt, p) {
    const def = (e.boss && BOSSES[e.boss]) || AGENT[e.kind] || AGENT.copy;
    e.stateTime += dt;
    e.hurtFlash = Math.max(0, e.hurtFlash - dt);
    const wasTelegraph = e.telegraph > 0;
    e.telegraph = Math.max(0, e.telegraph - dt);
    e.recover = Math.max(0, e.recover - dt);
    e.dashCool = Math.max(0, e.dashCool - dt);
    const dx = p.x - e.x;
    const dir = dx < 0 ? -1 : 1;
    const dist = Math.abs(dx);

    if (e.state === 'intro') {
      // land, straighten up, look at you. Nothing can hurt him yet.
      e.dir = dir;
      e.vy += W.GRAVITY * dt;
      moveBody(e, dt, false);
      if (e.stateTime > e.intro) {
        e.state = 'fight';
        e.stateTime = 0;
      }
      return;
    }

    if (e.state === 'recover') {
      // The window. He stands in it, breathing, and takes extra damage.
      e.vx *= 0.86;
      e.vy += W.GRAVITY * dt;
      moveBody(e, dt, false);
      if (e.recover <= 0) {
        e.state = 'fight';
        e.stateTime = 0;
      }
      return;
    }

    if (e.state === 'dash') {
      e.vx = e.dir * def.dash;
      e.vy += W.GRAVITY * dt;
      moveBody(e, dt, false);
      if (e.vx === 0 || e.stateTime > 0.55) {
        e.state = 'recover';
        e.stateTime = 0;
        e.recover = def.recover;
        e.dashCool = 2.4 + Math.random();
        burst(e.x, e.y + e.h * 0.4, '#ffb84d', 10, 120);
      }
      return;
    }

    // --- fight: keep the range, shoot on the clock, dash when it is time ---
    e.dir = dir;
    if (e.boss) {
      // A boss does not mirror the runner, it owns the arena: it walks him down
      // at its own pace, backs off a step when he is inside its barrel, and
      // shoots on a clock. The three differ by the numbers in BOSSES (reach,
      // cadence, dash) and by what their art is telling the player.
      const want = e.boss === 'interceptor' ? 240 : 170;
      const targetVx = dist > want + 50 ? def.speed : (dist < want - 60 ? -def.speed * 0.6 : 0);
      e.vx += (targetVx - e.vx) * Math.min(1, dt * 3.5);
      if (e.vx > 0 && dir < 0) e.vx = -Math.abs(e.vx);
      if (e.vx < 0 && dir > 0) e.vx = Math.abs(e.vx);
      e.phase += dt * 2;
    } else if (e.kind === 'copy') {
      // He mirrors the runner: hold the same distance he last saw you keep,
      // and jump when you jump. That is why the fight reads as a duel.
      const want = 190;
      const targetVx = dist > want + 40 ? def.speed : (dist < want - 40 ? -def.speed : 0);
      e.vx += (targetVx - e.vx) * Math.min(1, dt * 4);
      if (e.vx > 0 && dir < 0) e.vx = -Math.abs(e.vx);
      if (e.vx < 0 && dir > 0) e.vx = Math.abs(e.vx);
    } else {
      // The glitch paces and lets the twin do the lying.
      e.phase += dt * 2.4;
      e.vx += (Math.sin(e.phase) * 90 - e.vx) * Math.min(1, dt * 3);
    }
    e.vy += W.GRAVITY * dt;
    moveBody(e, dt, false);

    // Never leave the arena. A pursuit has no walls, but a fight does: without
    // the leash he follows the runner out of the level and the duel becomes a
    // corridor. The body is clamped, not the AI, so he never jitters at the edge.
    const fight = agentFight;
    if (fight) {
      const pad = 14;
      if (e.x < fight.from + pad) { e.x = fight.from + pad; e.vx = Math.abs(e.vx); }
      if (e.x > fight.to - pad) { e.x = fight.to - pad; e.vx = -Math.abs(e.vx); }
    } else if (pursuit && Math.abs(e.x - p.x) > 260) {
      // A pursuit that falls too far behind simply gives up.
      e.alive = false;
      pursuit = null;
      tail = 0;
      tailCooldown = 25;
      addFloater('УШЁЛ', e.x, e.y - 40, '#76a686');
    }

    if (!wasTelegraph && e.dashCool <= 0 && dist > 70 && dist < 340) {
      e.state = 'dash';
      e.stateTime = 0;
      e.dir = dir;
      e.telegraph = 0;
      return;
    }

    if (wasTelegraph) {
      if (e.telegraph <= 0) {
        // fired: a single amber round, aimed where you stood -- or, for a boss,
        // a fan of them, which is the one shot a player cannot walk out of: it
        // has to be jumped over or taken on the floor he chose.
        const dy = p.y - e.y - 6;
        const len = Math.hypot(dx, dy) || 1;
        const shots = e.boss ? (e.spread || 1) : 1;
        for (let k = 0; k < shots; k++) {
          const spread = (k - (shots - 1) / 2) * 0.17;
          const cos = Math.cos(spread);
          const sin = Math.sin(spread);
          const vx = ((dx / len) * cos - (dy / len) * sin) * 420;
          const vy = ((dx / len) * sin + (dy / len) * cos) * 420;
          bullets.push({
            x: e.x + dir * 20, y: e.y - 6,
            vx: vx, vy: vy,
            r: e.boss ? 6 : 5, friendly: false, life: 3,
            color: (BOSSES[e.boss] && e.boss !== 'warden') ? '#ff8e3c' : '#ffb84d',
            fromAgent: true
          });
        }
        A.enemyShoot();
        e.shootTimer = def.shoot;
      }
    } else {
      e.shootTimer -= dt;
      if (e.shootTimer <= 0 && dist < 560) {
        e.telegraph = def.telegraph;
        e.shootTimer = def.shoot;
      }
    }

    // --- the twin ---------------------------------------------------------
    if (e.twin && e.twin.alive) {
      const tw = e.twin;
      tw.x += Math.sin(time * 1.7 + 1) * 24 * dt;
      tw.y = e.y;
      tw.dir = -e.dir;
      e.swapTimer -= dt;
      if (e.swapTimer <= 0) {
        e.swapTimer = def.swap;
        // Trade places: the real one steps into the twin's body and out again.
        // The twin never takes damage, and the real one is the one that keeps
        // shooting -- that is the tell, and it is honest.
        const tx = tw.x;
        tw.x = e.x;
        e.x = tx;
        e.phase += 1.7;
        burst(e.x, e.y, '#38e8ff', 14, 160);
        A.gem();
      }
    }
  }

  function startAgentFight(fight) {
    if (!fight || fight.done || agentFight) return;
    const kind = fight.kind;
    const agent = spawnAgent(fight, kind);
    enemies.push(agent);
    agentFight = fight;
    fight.agent = agent;
    A.checkpoint();
    say('agentIn');
    camera.shake = fight.boss ? 12 : 6;
    if (fight.boss) {
      // A boss announces itself with the level's own name for it, not with a
      // copy of John: the player has met John three times already.
      const nm = W.BOSS_NAMES[fight.tier || 0] || 'БОСС';
      level.bossIntro = { name: nm, t: 2.6 };
      addFloater(nm, agent.x, agent.y - 82, '#ff6b4a');
      A.enemyShoot();
    } else {
      addFloater(kind === 'glitch' ? 'ДЖОН-02 · СБОЙ' : 'ДЖОН-01 · КОПИЯ', agent.x, agent.y - 70, '#ffb84d');
    }
  }

  function endAgentFight(agent) {
    if (agent.pursuit) {
      // A skirmish has no reward and no speech: he simply is not there any more
      // until the next time the tail fills up.
      score += 400;
      pursuit = null;
      tail = 0;
      tailCooldown = 20;
      addFloater('+400', agent.x, agent.y - 30, '#ffb84d');
      burst(agent.x, agent.y, '#ffb84d', 24, 260);
      return null;
    }
    if (!agentFight) return agent;
    const def = AGENT[agent.kind] || AGENT.copy;
    agentFight.done = true;
    score += def.reward || 1500;
    addFloater('+' + (def.reward || 1500), agent.x, agent.y - 30, '#ffb84d');
    burst(agent.x, agent.y, '#ffb84d', 40, 340);
    for (const other of enemies) {
      if (other.twin) other.twin.alive = false;
    }
    if (agent.twin) agent.twin.alive = false;
    // He does not die. He leaves, and he says so.
    say('agentWin');
    // A boss pays once. The copy's old "leaves a spare body" rule was written
    // when he was a mid-run encounter; now he IS the level's boss, and paying
    // him twice for one fight is just a bigger number on the same moment.
    if (agentFight.kind === 'copy' && !agent.boss) {
      // a spare body: he leaves one behind
      echoes = Math.min(3, echoes + 1);
      addFloater('ТЕЛО +1', agent.x, agent.y - 54, '#b8ffe0');
    }
    // A level's boss pays in the one currency the story is made of: a body. The
    // last one pays two, because after it there is a boat and a choice to make.
    if (agent.boss) {
      const pay = (BOSSES[agent.boss] && BOSSES[agent.boss].bodies) || 1;
      echoes = Math.min(5, echoes + pay);
      addFloater('ТЕЛО +' + pay, agent.x, agent.y - 54, '#b8ffe0');
      if (level) level.bossBeaten = true;
    }
    const done = agentFight;
    agentFight = null;
    // The next time he arrives, it is on his own terms.
    tail = 0;
    return done;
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
    // A shot is a shot, not the bullets already in the air: the test that counts
    // what left the barrel has to read it from here, because a boss's fan and
    // the previous trigger pull are in the same array.
    lastShot = [];
    // Only the loud barrels count: the blaster is the quiet option, which is
    // what makes "play loud" a decision instead of a button.
    if (w.id !== 'blaster') addTail(1, w.id);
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
        lastShot.push(bullets[bullets.length - 1]);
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
      lastShot.push(bullets[bullets.length - 1]);
    } else {
      bullets.push({
        x: bx, y: by,
        vx: player.dir * w.speed, vy: 0,
        r: w.radius, friendly: true, life: 1.1,
        damage: w.damage, pierce: false, hit: [],
        color: w.color
      });
      lastShot.push(bullets[bullets.length - 1]);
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
    // The shop is a mode, not an overlay: the world holds while you count your
    // money, exactly like the boat loading does. It cannot be opened mid-air or
    // mid-fight.
    if (shop) { shop.t += dt; return; }
    // The yard at the end of a level holds the world the same way: the level is
    // over, and the only thing left to do is spend or leave.
    if (upgrade) { upgrade.t += dt; return; }
    const slowTarget = state === 'playing' && player && (player.matrix || player.dodge > 0) ? 1 : 0;
    focusFx += (slowTarget - focusFx) * Math.min(1, dt * (slowTarget ? 5.5 : 3.2));
    // Ambient weather is part of the time-slow read: rain, dust and fog nearly
    // stop while the runner stays responsive.
    ambientTime += dt * (1 - 0.94 * Math.min(1, focusFx));
    // The loading is not a pause of the SCHEDULE: the boat keeps ticking behind
    // the panel, exactly as it did when this was a question with two answers.
    // The clock lives further down this function, so the scene is a state the
    // boat block still sees -- it is the RUNNER and the world that hold, not the
    // timetable. If the clock runs out while he is reading the manifest, he has
    // missed the boat with his bag half packed, and that is the point of it.
    if (state === 'loadout') {
      if (loadout) loadout.t += dt;
      // The timetable keeps running here, and ONLY here: this state is the one
      // place in the game where the world holds while the clock does not. It is
      // also not pausable (togglePause refuses it): a scene with one way out has
      // no second door, and ESC over a schedule would be a free stopwatch.
      if (boat && boat.left > 0) {
        if (!god) boat.left = Math.max(0, boat.left - dt);
        if (boat.left <= 0) missBoat();
      }
      return;
    }
    if (state !== 'playing') return;
    levelTime += dt;
    if (legendTime < LEGEND_SECONDS) legendTime += dt;
    else legendDone = true;
    if (heroLineTime > 0) heroLineTime = Math.max(0, heroLineTime - dt);
    heroNextBlink -= dt;
    if (heroNextBlink <= 0) {
      heroBlink = 1;
      heroNextBlink = 2.2 + Math.random() * 3.4;
    }
    if (heroBlink > 0) heroBlink = Math.max(0, heroBlink - dt * 6.5);

    const p = player;
    // A level is one sector, so the runner cannot walk from one place to
    // another any more: the card that introduces a place is raised on arrival
    // (see nextLevel), not by crossing a line that was never a door. What used
    // to be a border is now the end of the road, and the end of the road is
    // where the level stops.
    lastPlayerX = p.x;
    if (sectorBanner > 0) sectorBanner = Math.max(0, sectorBanner - dt);

    // A card opened while the runner was in the air used to freeze him there, and
    // three seconds later he landed in the same pit the jump was clearing -- the
    // "the card dropped me" bug. He is now put down on the nearest floor BEFORE
    // the card freezes anything, so what the player sees frozen is a runner
    // standing, not a runner hanging.
    if (preamble && preamble.t < dt * 1.5) {
      if (!floorUnder(p)) setDownOnFloor(p);
    }
    // The preamble holds the world: he stops, the place is named, then he goes
    // on. Nothing the player owns moves while the card is up.
    if (preamble) {
      preamble.t += dt;
      p.vx = 0;
      p.vy = 0;
      // Anything pressed during the card is swallowed, or the key that was held
      // down when it opened would fire on the frame it closes -- which reads as
      // the game throwing him into a pit the instant the card is gone.
      p.jumpBuffer = 0;
      if (preamble.t >= PRE_SECONDS) endPreamble(p);
      // The countdown in the card footer is the only thing moving; the road
      // resumes on the exact frame it closes.
      return;
    }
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
    const down = keys.ArrowDown || keys.KeyS || touch.down;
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
    // Holding the fire button fires, at the weapon's own rate. A phone thumb
    // cannot tap out a 0.22 s cooldown, and a weapon you have to tap is a
    // weapon that shoots once while the drone lines up a second shot.
    if (touch.fire) fire();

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

    if (p.y > W.ROWS * TILE + 120) {
      if (god) rescueFromFall();
      else killPlayer('fall');
    }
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

    // Standing at a lit checkpoint is what opens the dispensary. It is a place
    // on the road, not a button: the machine has to be reached first.
    updateShop();

    // Checkpoints. Reaching one saves the run, heals a body and fills the
    // focus, so a long stretch without one is the real risk.
    for (let i = 0; i < level.checkpoints.length; i++) {
      const cp = level.checkpoints[i];
      // The lid closes itself: the art state is a read of an event, not a mode.
      if (cp.open > 0) cp.open = Math.max(0, cp.open - dt);
      // The window is measured in FEET, not in worlds: the record's y is the
      // authored lane, and at the first machine that lane is a ledge above the
      // road, so comparing centres put the claim out of reach for a runner
      // standing right under the capsule.
      const floorY = floorHeight(cp.x, cp.y + player.h * 0.5);
      cp.floorY = floorY;
      const feetY = p.y + p.h * 0.5;
      // The capsule is a column of air, not a point: the claim window is the
      // floor under it (a runner standing on the base plate, not floating a
      // storey above it) plus a generous horizontal reach, so he never has to
      // stop exactly on the pixel.
      const reachY = Math.abs(feetY - floorY) < 46 ||
        (feetY <= floorY + 4 && feetY >= floorY - TILE * 2.2);
      if (!cp.active && Math.abs(cp.x - p.x) < 44 && reachY) {
        cp.active = true;
        p.spawnX = cp.x;
        // Come back standing on the floor, never inside it: spawnY is the body
        // centre, so it is half a body above the base plate.
        p.spawnY = floorY - p.h * 0.5;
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

    // --- the appointment ---------------------------------------------------
    // Walking into a fight arena starts it. Walking into it while another fight
    // is already running cannot happen: the arenas are far apart.
    //
    // Not while a location card is up, though. The card freezes the world and
    // covers the top half of the screen, and a fight that begins underneath it
    // begins unwatched: the player reads a card, the card closes, and there is a
    // man with 24 HP already standing in the lane and a wall behind him. The
    // appointment is kept, just not during the intermission.
    const fights = level.agentFights || [];
    if (!preamble) {
      for (let i = 0; i < fights.length; i++) {
        const f = fights[i];
        if (f.done || agentFight) continue;
        if (Math.abs(p.x - f.x) < 120) startAgentFight(f);
      }
    }
    /**
     * The gate after the boss. A level's boss stands between the runner and the
     * yard, so the yard cannot be walked round: if the machine is still standing,
     * the last stretch is shut and says why. In god mode the gate opens, because
     * a walkthrough has to be able to reach the ending it is checking.
     */
    const gateBoss = !level.isFinal && level.bossFight && !level.bossFight.done;
    if (gateBoss && !god && player.x > level.finishX - 16 * TILE) {
      const edge = level.finishX - 16 * TILE;
      player.x = edge;
      if (player.vx > 0) player.vx = 0;
      if (!level.gateSaid) {
        level.gateSaid = true;
        const nm = level.bossName || 'БОСС';
        addFloater('ШАГ ЗАКРЫТ · ' + nm + ' ЕЩЁ СТОИТ', player.x, player.y - 66, '#ff6b4a');
        A.sfx('deny');
      }
    }
    // While he is alive the arena is SHUT, on both sides: he raises a wall of
    // code at each edge, and you finish the conversation before you leave the
    // room. Only the far wall existed before, which made the fight read as a
    // dead end you could sidestep: walk in, watch him arrive, turn around, and
    // the game lets you stroll back out of the screen while the boss is still
    // standing there. That is not a duel, it is a cutscene with a hitbox.
    //
    // God mode is a walkthrough and walks through both walls -- but see below:
    // walking through is now an explicit step, not an accident of the camera.
    // --- the boss fight: the escort, the lock, the leash --------------------
    // A boss is not fought alone in an empty room: the level's own flyers and
    // walkers come with it. Two adds, spawned once when the duel opens -- the
    // same machines the road has been teaching the player to kill, so the boss
    // fight is not a new vocabulary, it is the old one under pressure.
    if (agentFight && player && agentFight.boss) {
      const f = agentFight;
      const boss = enemies.find(function (en) { return en.type === 'agent' && en.boss; });
      if (boss && boss.state !== 'intro' && f.adds == null) {
        const tier = f.tier || 0;
        f.adds = true;
        const loAdd = f.from + LOCK_EDGE + 24;
        const hiAdd = f.to - LOCK_EDGE - 24;
        const add1X = Math.max(loAdd, Math.min(hiAdd, f.x - 120));
        enemies.push(Object.assign(W.makeEnemy({ type: 'drone', x: add1X, y: f.y - 150, dir: 1 })));
        if (tier >= 1) {
          const add2X = Math.max(loAdd, Math.min(hiAdd, f.x + 130));
          enemies.push(Object.assign(W.makeEnemy({
            type: tier >= 2 ? 'hound' : 'walker',
            x: add2X, y: f.y - 40, dir: -1
          })));
        }
        addFloater('СВИТА', f.x, f.y - 120, '#ff8e3c');
      }
    }
    if (agentFight && player) {
      const f = agentFight;
      const leftStop = f.from + LOCK_EDGE;
      const rightStop = f.to - LOCK_EDGE;
      // The camera frames the stage and not the runner, so use the arena as the
      // frame: anything it cannot show is out of bounds too.
      // The arena is 8 tiles and a wide screen shows more than that, so the two
      // walls are the frame: a lock made of camera edges would silently invert
      // itself whenever the camera is wider than the room.
      const lo = leftStop;
      const hi = Math.max(lo + 1, rightStop);
      if (!god) {
        if (player.x > hi) {
          player.x = hi;
          if (player.vx > 0) player.vx = 0;
        } else if (player.x < lo) {
          player.x = lo;
          if (player.vx < 0) player.vx = 0;
        }
        // The wall is a wall, not a suggestion: he cannot jump over it either.
        // It is six tiles of code, taller than anything the runner can clear.
        if (player.jumpBuffer > 0 && player.x > hi - 26) {
          player.jumpBuffer = 0;
        }
      }
      // One announcement per fight, when he first tries to leave: a wall you
      // cannot cross has to say why, or it reads as an invisible bug.
      const pressedBack = !god && player.x <= lo + 0.5;
      const pressedAhead = !god && player.x >= hi - 0.5;
      if ((pressedBack || pressedAhead) && !f.lockSaid) {
        f.lockSaid = true;
        addFloater('ДВЕРЬ ЗАПЕРТА · ОН ЖДЁТ', player.x, player.y - 62, '#ffb84d');
        A.sfx('deny');
      }
      f.locked = !god;
      f.lockLo = lo;
      f.lockHi = hi;
    }
    // The walls are rebuilt every frame while the fight lasts, so they survive
    // the camera and the physics: they are a rule, not a sprite.

    // The tail: standing still and shooting both count as noise, but the clock
    // is slow enough that a careful runner never sees him twice.
    if (tailCooldown > 0) tailCooldown = Math.max(0, tailCooldown - dt);
    if (!agentFight && !pursuit) {
      if (Math.abs(p.vx) < 20 && p.onGround) {
        tailIdle += dt;
        if (tailIdle > 10) { tailIdle = 0; addTail(1, 'idle'); }
      } else {
        tailIdle = 0;
      }
    }

    // --- the boat ----------------------------------------------------------
    // The finale is a schedule, not a duel. The port sends the boat on its own
    // timer so nothing can be waiting for it; the only question is whether the
    // runner is aboard.
    // The end wall belongs to the PORT: a level that ends in a yard has to be
    // walkable into the yard, so the gate is opened as soon as the level's boss
    // is down (the wall's other job -- keeping the runner out before the fight --
    // is done by the lock above).
    if (!level.isFinal && !level.gateOpen && (!level.bossFight || level.bossFight.done)) {
      level.gateOpen = true;
      const gateCol = level.width - 9;
      for (let ty = level.groundRow - 5; ty < level.groundRow; ty++) {
        level.tiles[ty * level.width + gateCol] = 0;
      }
    }

    // The port only exists at the end of the LAST road. Levels 1 and 2 end at a
    // yard with a truck, and a boat clock started there would sail on a road
    // that has neither water nor a pier.
    if (!boat && level.isFinal && level.finishX && p.x > level.finishX - 34 * TILE) {
      boat = { left: BOAT_SECONDS, started: true, collapsed: false, announced: false };
      say('boat');
    }
    if (boat && boat.left > 0) {
      // A walkthrough needs the ending, and the ending is a clock. God mode
      // freezes the departure on the pier instead of sailing without you: the
      // chase, the deck and the loading all stay, only the "too late" branch goes.
      const boatDt = god ? 0 : dt;
      boat.left = Math.max(0, boat.left - boatDt);
      if (!boat.announced && boat.left < CHASE_SECONDS) {
        boat.announced = true;
        say('chase');
        camera.shake = 10;
      }
      if (boat.left <= 0 && state === 'playing') missBoat();
    }

    // --- the chase --------------------------------------------------------
    // Over the last stretch the deck gives way behind the runner. It is not a
    // timed hazard: it only ever removes floor he has already left, so a runner
    // who keeps moving is never trapped by it.
    if (boat && boat.left < CHASE_SECONDS && !god) {
      const behind = Math.floor((p.x - 150) / TILE);
      for (let tx = Math.max(1, behind - 2); tx <= behind; tx++) {
        if (tx < 2) continue;
        if (level.tiles[level.groundRow * level.width + tx] !== 0) {
          level.tiles[level.groundRow * level.width + tx] = 0;
          if (Math.random() < 0.25) burst((tx + 0.5) * TILE, level.groundRow * TILE, '#c88a3a', 4, 90);
        }
      }
    }

    if (p.x > level.finishX && state === 'playing') {
      if (!level.isFinal) {
        // Not the port: the yard where the truck waits, the end of a level.
        // The shop opens here, because the money the road gave him is only
        // worth what the next level costs, and he has not seen the next level.
        openUpgrade();
        return;
      }
      // At the cabin, with the boat still there, the run stops for the loading:
      // the boat has room for the runner and almost nothing else.
      if (boat && boat.left > 0 && !loadout && openLoadout()) return;
      if (boat && boat.left > 0) boardBoat();
      else completeLevel();
    }

    // Enemies
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive) continue;
      if (e.hurtFlash > 0) e.hurtFlash = Math.max(0, e.hurtFlash - dt);
      // A fall out of the world is not a tactic. The holes in the road are two
      // tiles wide and a guard that stepped into one used to fall for the rest of
      // the run: alive, off the bottom of the level, unreachable and still taking
      // up a slot. Anything below the map is gone.
      if (e.y > level.rows * TILE + 240) { e.alive = false; continue; }
      if (e.type === 'agent') {
        updateAgent(e, wdt, p);
      } else if (e.type === 'walker') {
        // A patrol, not a drone: it walks, it turns at the edge of the ground it
        // is standing on, and it turns at a wall. `walkPhase` counts the tiles it
        // has actually covered, which is what the two walk frames are chosen by.
        //
        // One turn per frame, decided once. The three separate "did I hit
        // something" tests this used to run (a zeroed velocity, an empty tile
        // ahead, no movement at all) fired in the same frame and flipped the
        // direction back again -- a guard that bumped into a crate or a single
        // step of stair stood there with its legs frozen for the whole level,
        // which is exactly what the first guard of the run did.
        e.vy += W.GRAVITY * wdt;
        // A cliff is seen BEFORE the step, so the body never overhangs it.
        if (e.onGround) {
          const aheadTx = Math.floor((e.x + e.dir * (e.w / 2 + 8)) / TILE);
          const footTy = Math.floor((e.y + e.h / 2 + 8) / TILE);
          if (!solidAt(aheadTx, footTy)) {
            e.dir *= -1;
            e.stalled = true;
          }
        }
        e.vx = e.dir * 42;
        const oldX = e.x;
        moveBody(e, wdt, false);
        // A wall is read off the result: the body was pushed back and did not
        // travel. `vx === 0` alone is not enough -- moveBody sets it for the next
        // frame anyway -- so the test is on the DISTANCE.
        if (Math.abs(e.x - oldX) < 0.05 && Math.abs(e.vx) < 1) {
          e.dir *= -1;
          e.stalled = true;
        }
        e.walkPhase = (e.walkPhase || 0) + Math.abs(e.x - oldX) / TILE * 2;
      } else if (e.type === 'turret') {
        // The hunter: it hovers, so it moves -- slowly along its beat, and with a
        // little drift in the air so it never looks bolted to a post. It keeps a
        // homing patrol around the spot it was placed on (`baseY`), turns at the
        // ends of its beat, and holds its distance the way it always did: the
        // three-round burst comes when the player is near but not inside
        // stabbing range.
        e.phase += wdt * 3;
        const dist = Math.abs(e.x - p.x);
        // Patrol: 110 px either side of where it started, at a speed a player can
        // read and outrun -- it is a hunter, but a fair one.
        const beat = Math.sin(e.phase * 0.5) * 110;
        const beatTarget = (e.patrolX == null ? (e.patrolX = e.x) : e.patrolX) + beat;
        if (e.patrolX != null) {
          const dx = beatTarget - e.x;
          const step = Math.max(-64 * wdt, Math.min(64 * wdt, dx));
          const hw = e.w / 2, hh = e.h / 2;
          const freeAt = (x, y) => {
            const tx0 = Math.floor((x - hw) / TILE), tx1 = Math.floor((x + hw) / TILE);
            const ty0 = Math.floor((y - hh) / TILE), ty1 = Math.floor((y + hh) / TILE);
            for (let ty = ty0; ty <= ty1; ty++) {
              for (let tx = tx0; tx <= tx1; tx++) {
                if (tx < 0 || tx >= level.width || ty < 0 || ty >= level.rows) return false;
                const t = tileAt(tx, ty);
                if (t === 1 || t === 2 || t === 4 || t === 5) return false;
              }
            }
            return true;
          };
          if (freeAt(e.x + step, e.y)) e.x += step;
          // The hunter leads with its lens: it faces the way it is drifting, and
          // it turns to the player when it stops to aim.
          if (Math.abs(dx) > 6) e.dir = dx > 0 ? 1 : -1;
          if (e.telegraph > 0) e.dir = p.x > e.x ? 1 : -1;
        }
        // Body bob: a couple of pixels, all it takes to read as "hovering".
        e.y = (e.baseY || e.y) + Math.sin(e.phase * 1.7) * 3;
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
        const oldX = e.x;
        moveBody(e, wdt, false);
        if (Math.abs(e.x - oldX) < 0.05 && Math.abs(e.vx) < 1) {
          e.dir *= -1;
        } else if (e.onGround) {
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
        e.lunge = Math.max(0, (e.lunge || 0) - wdt);
        // A hunter hovers level with the runner's head, and the road has steps:
        // keep horizontal and vertical moves inside free in-bounds air so a
        // staircase never shoves it out of the bottom of the map.
        {
          const hw = e.w / 2, hh = e.h / 2;
          const free = (x, y) => {
            const tx0 = Math.floor((x - hw) / TILE), tx1 = Math.floor((x + hw) / TILE);
            const ty0 = Math.floor((y - hh) / TILE), ty1 = Math.floor((y + hh) / TILE);
            for (let ty = ty0; ty <= ty1; ty++) {
              for (let tx = tx0; tx <= tx1; tx++) {
                if (tx < 0 || tx >= level.width || ty < 0 || ty >= level.rows) return false;
                const t = tileAt(tx, ty);
                if (t === 1 || t === 2 || t === 4 || t === 5) return false;
              }
            }
            return true;
          };
          const oldX = e.x, oldY = e.y;
          e.x = Math.max(TILE, Math.min((level.width - 1) * TILE, e.x + e.vx * wdt));
          if (!free(e.x, oldY)) {
            let stepped = false;
            for (const dy of [-TILE * 0.5, -TILE, TILE * 0.5]) {
              const ny = oldY + dy;
              if (ny > TILE && ny < (level.groundRow - 0.5) * TILE && free(e.x, ny)) {
                e.y = ny;
                stepped = true;
                break;
              }
            }
            if (!stepped) { e.x = oldX; e.vx = 0; }
          }
          const targetY = Math.max(TILE * 1.5, Math.min((level.groundRow - 0.5) * TILE, p.y - 26 - Math.sin(e.phase) * 10));
          const nextY = e.y + (targetY - e.y) * Math.min(1, wdt * 2.6);
          if (free(e.x, nextY)) e.y = nextY;
          if (!free(e.x, e.y)) {
            let out = false;
            for (let d = 1; d <= 6 && !out; d++) {
              for (const sgn of [-1, 1]) {
                const ny = e.y + sgn * d * TILE * 0.5;
                if (ny > TILE * 0.5 && ny < (level.rows - 0.5) * TILE && free(e.x, ny)) {
                  e.y = ny;
                  out = true;
                  break;
                }
              }
            }
            if (!out) { e.x = oldX; e.y = oldY; e.vx = 0; }
          }
        }
        if (Math.abs(e.x - p.x) < 170 && e.lunge <= 0 && Math.random() < wdt * 0.9) {
          e.lunge = 0.5;
          e.vx = chase * 420;
        }
      } else {
        e.phase += wdt * 2.1;
        if (e.fired > 0) e.fired = Math.max(0, e.fired - wdt);
        // A flyer does not walk, so it never collided with anything: it only
        // turned round at the edge of the camera, and a floating block, a
        // staircase or a low overhang built over its lane simply had it flying
        // through the concrete. Ask the map before the move, and turn back the
        // way it came -- same rule as a wall, a frame early.
        e.x += e.vx * wdt;
        if (e.x < TILE) { e.x = TILE; e.vx = Math.abs(e.vx); }
        else if (e.x > (level.width - 1) * TILE) { e.x = (level.width - 1) * TILE; e.vx = -Math.abs(e.vx); }
        // Its lane is not free: a floating block, a staircase or an overhang was
        // built over it, and the flyer has no collision at all, so it simply went
        // through the concrete. The lane is resolved against the map once per
        // frame instead: a wall in front sends it back, and a lane that is solid
        // in its own column sends it up and over -- the way a flyer would.
        e.y = e.baseY + Math.sin(e.phase) * 42;
        {
          const hw = e.w / 2, hh = e.h / 2;
          const free = (x, y) => {
            const tx0 = Math.floor((x - hw) / TILE), tx1 = Math.floor((x + hw) / TILE);
            const ty0 = Math.floor((y - hh) / TILE), ty1 = Math.floor((y + hh) / TILE);
            for (let ty = ty0; ty <= ty1; ty++) {
              for (let tx = tx0; tx <= tx1; tx++) {
                if (tx < 0 || tx >= level.width || ty < 0 || ty >= level.rows) return false;
                const t = tileAt(tx, ty);
                // Spikes are a floor hazard, not a wall: a flyer is not stopped
                // by one, it is stopped by geometry.
                if (t === 1 || t === 2 || t === 4 || t === 5) return false;
              }
            }
            return true;
          };
          if (!free(e.x, e.y)) {
            // Push it up out of the block first (or down, whichever is nearer),
            // then sideways if there is no room above.
            let lifted = false;
            for (let d = 1; d <= 5 && !lifted; d++) {
              for (const sgn of [-1, 1]) {
                const ny = e.y + sgn * d * TILE * 0.5;
                if (ny > TILE * 0.5 && ny < (level.rows - 0.5) * TILE && free(e.x, ny)) {
                  e.baseY = ny - Math.sin(e.phase) * 42;
                  e.y = ny;
                  lifted = true;
                  break;
                }
              }
            }
            if (!lifted) e.vx *= -1;
          } else if (!free(e.x + e.vx * 0.5, e.y)) {
            e.vx *= -1;
          }
        }
        if (e.x < Math.max(TILE, camera.x - 200) || e.x > Math.min((level.width - 1) * TILE, camera.x + viewW + 500)) e.vx *= -1;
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
            // The firing frame needs to know it just fired; `telegraph` is already
            // back to zero by then, and a frame chosen by a clock would blink.
            e.fired = 0.22;
            A.enemyShoot();
          }
        } else if (e.shootTimer <= 0 && dist < 620 && dist > 80 && hasLineOfSight(e.x, e.y, p.x, p.y)) {
          e.shootTimer = 1.4 + Math.random() * 1.2;
          e.telegraph = 0.42;
        }
      }

      // Player stomp / contact
      if (e.type === 'agent') {
        // You cannot stand on him. He is a person, and he hits back.
        if (p.invuln <= 0 && e.state !== 'intro' &&
            Math.abs(e.x - p.x) < (e.w + p.w) / 2 + 2 && Math.abs(e.y - p.y) < (e.h + p.h) / 2 + 2) {
          killPlayer('agent');
          if (state !== 'playing') return;
        }
        continue;
      }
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
            let dmg = b.damage || 1;
            if (e.type === 'agent') {
              // The window is the whole fight: hit him while he is recovering
              // and every round counts for more.
              if (e.state === 'recover') dmg = Math.round(dmg * 1.5);
              if (e.state === 'intro') dmg = 0;
            }
            e.hp = (e.hp == null ? 1 : e.hp) - dmg;
            e.hurtFlash = 0.16;
            if (b.hit) b.hit.push(e);
            if (e.hp <= 0) {
              e.alive = false;
              e.deathTimer = 0.35;
              if (e.type === 'agent') {
                endAgentFight(e);
                A.stomp();
                continue;
              }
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
    for (let i = 0; i < pickupFx.length; i++) pickupFx[i].life -= dt;
    pickupFx = pickupFx.filter(function (f) { return f.life > 0; });
    if (scorePop > 0) scorePop = Math.max(0, scorePop - dt * 3.4);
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
    let targetX = Math.max(0, Math.min(level.width * TILE - viewW, p.x - viewW * 0.38 + lookAhead));
    // A boss fight frames the stage, not the runner: follow the fight's camera
    // mark so the wall and the whole arena stay on screen while he dashes at
    // you. Outside a fight the camera is the usual over-the-shoulder chase.
    // ...but only while he is IN the room. Parking the camera on the arena while
    // the runner walks out of it is how he ended up off the screen with a boss
    // fight still running: the frame stayed on the stage, he did not. The lock
    // keeps a player inside; in god mode he can leave, and then the camera has
    // to come with him.
    if (agentFight && agentFight.camX != null &&
        p.x > agentFight.from - 40 && p.x < agentFight.to + 40) {
      const fovX = Math.max(0, Math.min(level.width * TILE - viewW, agentFight.camX - viewW * 0.5));
      targetX = targetX * 0.25 + fovX * 0.75;
    }
    // Whatever framed what: the runner is on the screen. A lock keeps a player
    // inside the room, but god mode walks out, and the stage framing then held
    // the camera on an empty arena while the runner ran a screen and a half
    // away. This is the one rule the camera is never allowed to break.
    const followX = Math.max(0, Math.min(level.width * TILE - viewW, p.x - viewW * 0.38 + lookAhead));
    const safeL = p.x - viewW * 0.9;
    const safeR = p.x - viewW * 0.1;
    if (targetX < safeL) targetX = safeL;
    if (targetX > safeR) targetX = Math.max(followX, safeR);
    targetX = Math.max(0, Math.min(level.width * TILE - viewW, targetX));
    camera.x += (targetX - camera.x) * Math.min(1, dt * 5.5);
    // Where the runner sits on the screen, as a fraction of its height. In
    // portrait he is a little above the middle and the road fills the rest; in
    // landscape he drops to 0.62, because the bottom of the screen is under the
    // thumbs and the top is where the platforms and the drones are. Same
    // framing idea, different proportions for a different shape of window.
    const worldH = ch / scale;
    const anchor = cw > ch ? 0.6 : 0.68;
    const targetY = Math.max(-420, Math.min(120, p.y - worldH * anchor));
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

  function sectorAtWorldTile(tx) {
    if (level && level.mode !== 'run') return currentSector();
    return SECTORS[W.sectorIndexAtTile(tx)] || SECTORS[0];
  }

  function drawDecorLayer(layer, alpha, parallax) {
    const list = level ? level.decor : [];
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (d.layer !== layer) continue;
      if (d.x < camera.x - 500 || d.x > camera.x + viewW + 500) continue;
      const sec = sectorAtWorldTile(Math.floor(d.x / TILE));
      const proj = depthProject(d.x, d.y, d.z);
      const w = d.w * proj.scale;
      const h = d.h * proj.scale;
      const x = proj.x - w / 2;
      const baseY = proj.y;
      const topY = baseY - h;
      if (x + w < -60 || x > cw + 60 || topY > ch + 80 || topY + h < -80) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      if (layer === 0) {
        drawBuilding(d, x, topY, w, h, proj, sec);
      } else if (layer === 1) {
        drawRuin(d, x, topY, w, h, proj, sec);
      } else if (layer === 3) {
        // Near-road props use a floor/base anchor; passing topY floated them
        // one whole object height above their projected ground position.
        drawProp(d, x, baseY, w, h, proj, sec);
      } else {
        // Foreground silhouettes are also drawn upward from their depth plane.
        drawForeground(d, x, baseY, w, h, proj, sec);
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

  // The preamble card: the same chrome as the hand-off card, because it is the
  // same narrator -- the hero, standing still, telling you what this is.
  // The safety net for a card that closes over nothing: he has no floor under
  // him, nothing below within eight tiles, and no speed left to carry him
  // anywhere. That is the one case where the card really would drop him, so he
  // is set down on the nearest floor on that line -- forward first, because that
  // is the direction he was going.
  function floorUnder(p) {
    const feet = (p.y + p.h / 2) / TILE;
    const tx = Math.floor(p.x / TILE);
    if (solidAt(tx, Math.ceil(feet - 0.02)) || solidAt(tx, Math.ceil(feet))) return true;
    for (let d = 1; d <= 8; d++) {
      if (solidAt(tx, Math.ceil(feet + d))) return true;
    }
    return false;
  }

  // Put his feet on a floor. The body is centred on y, so the top of the tile he
  // stands on IS the answer: y = tileTop - h/2. The version before this one
  // subtracted a further half tile, which planted him inside the platform -- no
  // sprite, no floor, and the camera already moving. Nearest first, forward
  // before backward, and never a tile he cannot stand in.
  function setDownOnFloor(p) {
    const feetRow = Math.round((p.y + p.h / 2) / TILE);
    const tx = Math.floor(p.x / TILE);
    const stand = (cx, ty) => {
      if (cx < 1 || cx >= level.width - 1 || ty < 1 || ty >= level.rows) return false;
      if (!solidAt(cx, ty)) return false;
      if (solidAt(cx, ty - 1) || solidAt(cx, ty - 2)) return false;
      p.x = (cx + 0.5) * TILE;
      p.y = ty * TILE - p.h / 2;
      p.vx = 0;
      p.vy = 0;
      p.onGround = true;
      p.jumps = 0;
      p.coyote = 0.1;
      lastPlayerX = p.x;
      return true;
    };
    if (stand(tx, feetRow)) return true;
    for (let d = 1; d <= 12; d++) {
      for (const dir of [p.dir >= 0 ? 1 : -1, p.dir >= 0 ? -1 : 1]) {
        for (let ty = Math.max(1, feetRow - 1); ty < level.rows; ty++) {
          if (stand(tx + d * dir, ty)) return true;
        }
      }
    }
    return false;
  }

  function startPreamble(idx, force) {
    const sec = SECTORS[idx] || SECTORS[0];
    if (preambleSeen[idx] && !force) return false;
    preambleSeen[idx] = true;
    preamble = { sec: sec, idx: idx, t: 0 };
    if (player) {
      // The crossing is usually a running jump, and in this level a sector
      // border can sit over a pit (sector 3 starts exactly over one). So the card
      // must not *stop* him -- it pauses him: his velocity is put aside and
      // handed back when the card closes, and the jump arc picks up where it was.
      // Zeroing it, which is what this did before, dropped him out of the air
      // over the pit the moment the card went away.
      preamble.resume = { vx: player.vx, vy: player.vy };
      player.vx = 0;
      player.vy = 0;
      player.jumps = 0;
      // The last frame before the card is the one the crossing was measured
      // against. Without this the first frame after it counts the whole 3.4 s
      // of the card as one enormous step, which is exactly how a second card
      // can be mistaken for a teleport.
      lastPlayerX = player.x;
    }
    if (player && player.matrix) matrixOff();
    A.checkpoint();
    return true;
  }

  // The card hands the runner back, it does not drop him: his velocity comes back
  // exactly as it was, so a jump across the border continues instead of becoming
  // a fall. Only if he has nothing to land on and no speed is he set down.
  function endPreamble(p) {
    const resume = preamble && preamble.resume;
    preamble = null;
    if (!p) return;
    if (resume) {
      p.vx = resume.vx;
      p.vy = resume.vy;
    }
    lastPlayerX = p.x;
    // A card that is skipped or expires is not a licence to hover: if he is
    // standing on nothing, he is put down. Fast or slow, either way.
    if (!p.onGround && !floorUnder(p)) setDownOnFloor(p);
  }

  // Wrap one line of card copy to the card's own text column.
  //
  // The card is a fixed layout -- portrait column, rule, text -- and on a
  // portrait phone the text column is 250 px wide while a sentence is 420. The
  // copy used to be drawn as one line per authored entry, so everything past
  // "Пустошь. Пепел вместо снега, и ветер" ran off the right edge of the panel
  // and out of the screen. Wrapping is the fix; the authored strings stay as
  // they are, one sentence each.
  function wrapText(str, maxW, size, weight) {
    ctx.font = (weight || 600) + ' ' + Math.round(size) + 'px ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace';
    const words = String(str).split(' ');
    const out = [];
    let line = '';
    for (let i = 0; i < words.length; i++) {
      const next = line ? line + ' ' + words[i] : words[i];
      if (line && ctx.measureText(next).width > maxW) {
        out.push(line);
        line = words[i];
      } else {
        line = next;
      }
    }
    if (line) out.push(line);
    return out;
  }

  function drawPreambleCard(alpha) {
    if (!preamble) return;
    const sec = preamble.sec;
    const appear = Math.min(1, preamble.t / 0.35);
    // Portrait screens are tall and narrow. The landscape card -- a bust in a
    // column on the left, copy beside it -- cannot be squeezed into 520 px of
    // width: the copy column ends up 250 px wide and every sentence runs off the
    // right edge. Above a square the portrait moves to its own row on top and
    // the copy gets the full width of the card, and the copy is wrapped to it.
    const portrait = ch > cw * 1.05;
    const w = Math.min(portrait ? cw - 28 : cw * 0.78, 700);
    const lines = sec.preamble || [];
    const txCol = portrait ? 18 : w * 0.31 + 20;
    const bodyW = w - txCol - 18;
    const body = [];
    for (let i = 0; i < lines.length; i++) {
      const wrapped = wrapText(lines[i], bodyW, 12, 600);
      for (let j = 0; j < wrapped.length; j++) body.push(wrapped[j]);
    }
    const faceH = portrait ? Math.min(w * 0.44, 190) : Math.min(w * 0.30, 176);
    const topPad = portrait ? 18 : 28;
    const headH = portrait ? faceH + 44 : 62;   // portrait block, or the title row
    // The portrait layout spends its extra room on the bust and on the title
    // row under it; the copy and the countdown must still fit INSIDE the panel.
    const h = (portrait ? faceH + 140 : 176) + body.length * 22;
    const x = cw / 2 - w / 2;
    const y = ch * 0.5 - h / 2;
    ctx.save();
    ctx.globalAlpha = alpha * appear;
    // Dim the road behind him: the card is a moment, not an overlay.
    ctx.fillStyle = 'rgba(2,6,4,0.55)';
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = 'rgba(5,12,9,0.95)';
    ctx.strokeStyle = sec.accent;
    ctx.lineWidth = 1.6;
    roundRect(x, y, w, h, 6);
    ctx.fill();
    ctx.stroke();
    // brass corner ticks, the vault chrome
    ctx.strokeStyle = '#b98643';
    ctx.lineWidth = 2;
    const tick = 16;
    for (const [px, py, dx, dy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) {
      ctx.beginPath();
      ctx.moveTo(px + dx * tick, py);
      ctx.lineTo(px, py);
      ctx.lineTo(px, py + dy * tick);
      ctx.stroke();
    }
    // The hero, alive, delivering it: he breathes and blinks the whole time.
    // Same rule as the intro card: the bust ends inside the frame, it is clipped
    // to its own slot, and the phosphor floor line goes UNDER him.
    const faceX = portrait ? x + w * 0.5 : x + w * 0.17;
    const faceY = portrait ? y + 14 + faceH * 0.5 : y + h * 0.45;
    let alive = false;
    if (window.RunnerArt && window.RunnerArt.drawCompanion) {
      const tickMs = preamble.t * 60;
      ctx.save();
      ctx.beginPath();
      if (portrait) ctx.rect(x + 1, y + 1, w - 2, faceH + 16);
      else ctx.rect(x + 1, y + 1, w * 0.31 - 2, h - 2);
      ctx.clip();
      alive = window.RunnerArt.drawCompanion(ctx, faceX, faceY, faceH, tickMs, {
        blink: heroBlink > 0.5 ? 1 : (heroBlink > 0 ? heroBlink * 2 : 0),
        glance: Math.sin(tickMs / 90) * 0.7
      });
      ctx.restore();
    }
    if (!alive) {
      // The bust is a big image and on a slow first load it is not decoded yet
      // when the first card lands. The runner himself fits the slot, so show
      // him instead of an empty ring -- a portrait frame with nobody in it
      // reads as a bug, not as a style.
      // The rig hangs from its hips, not from its feet: the body spans roughly
      // -0.42h..+0.58h around the anchor, so the anchor sits a touch high.
      const standH = (portrait ? faceH : h) * 0.9;
      const standDrawn = window.RunnerArt && window.RunnerArt.draw &&
        window.RunnerArt.draw(ctx, 'idle', preamble.t * 60, faceX,
          faceY - (portrait ? 0 : h * 0.06), standH, standH, false, 1, null);
      if (!standDrawn) {
        ctx.strokeStyle = 'rgba(57,255,136,0.18)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(faceX, faceY, faceH * 0.42, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // the phosphor floor he stands on, under his boots and inside the frame
    const bootY = portrait ? y + faceH + 20 : y + h - 8;
    const bootHalf = w * (portrait ? 0.17 : 0.105);
    ctx.strokeStyle = 'rgba(57,255,136,0.32)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(faceX - bootHalf, bootY);
    ctx.lineTo(faceX + bootHalf, bootY);
    ctx.stroke();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const pool = ctx.createRadialGradient(faceX, bootY, 1, faceX, bootY, w * 0.14);
    pool.addColorStop(0, 'rgba(57,255,136,0.15)');
    pool.addColorStop(1, 'rgba(57,255,136,0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.ellipse(faceX, bootY, w * 0.14, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (!portrait) {
      // a rule between the bust and the copy, on the wide card only
      ctx.strokeStyle = 'rgba(255,184,77,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.31, y + 20);
      ctx.lineTo(x + w * 0.31, y + h - 20);
      ctx.stroke();
    }

    const tx = x + txCol;
    const headY = portrait ? bootY + 26 : y + topPad;
    // A title the card cannot fit is a title the player cannot read: on a narrow
    // card the sector name is set smaller until it fits the copy column.
    let titleSize = portrait ? 15 : 17;
    ctx.font = '900 ' + Math.round(titleSize) + 'px ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace';
    while (titleSize > 10 && ctx.measureText(sec.name).width > bodyW) {
      titleSize -= 1;
      ctx.font = '900 ' + Math.round(titleSize) + 'px ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace';
    }
    // Which leg of the road this is, without a row of pips cluttering the card.
    // A level is a place, so the card does not say "changing location": the
    // shop is the location change. It says which road this is and out of how
    // many.
    text('УЧАСТОК ' + (preamble.idx + 1) + '/' + W.LEVELS, tx, headY, 9, '#ffb84d', 'left', 800);
    text(sec.name, tx, headY + 23, titleSize, sec.accent, 'left', 900);
    text(sec.air || '', tx, headY + 39, 9, '#76a686', 'left', 700);
    ctx.strokeStyle = 'rgba(57,255,136,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tx, headY + 50);
    ctx.lineTo(x + w - 18, headY + 50);
    ctx.stroke();
    for (let i = 0; i < body.length; i++) {
      text(body[i], tx, headY + 72 + i * 22, 12, '#cfe9d8', 'left', 600);
    }
    // It leaves on its own, so say when instead of hiding the control.
    const left = Math.max(0, PRE_SECONDS - preamble.t);
    text('ДАЛЬШЕ · ' + left.toFixed(1) + ' С', x + w - 18, y + h - 16, 8, '#76a686', 'right', 700);
    ctx.restore();
  }

  function drawLegendCard(alpha, cx, cy) {
    const portrait = ch > cw * 1.05;
    const w = Math.min(portrait ? cw - 28 : cw * 0.78, 640);
    const pad = 16;
    const colFrac = 0.34;
    const txRel = portrait ? 18 : w * colFrac + 18;
    const bodyW = w - txRel - pad;
    const body = [];
    for (let i = 0; i < LEGEND.body.length; i++) {
      const wrapped = wrapText(LEGEND.body[i], bodyW, 12, 600);
      for (let j = 0; j < wrapped.length; j++) body.push(wrapped[j]);
    }
    const faceH = portrait ? Math.min(w * 0.44, 168) : 172;
    const h = portrait
      ? faceH + 128 + body.length * 22
      : Math.max(214, 118 + body.length * 22);
    const x = cx - w / 2;
    const y = portrait ? Math.max(16, ch * 0.5 - h / 2) : cy - h / 2;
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
    // The bust has to END inside the card: clipped to its own slot, with the
    // phosphor floor line sitting under it.
    const faceX = portrait ? x + w * 0.5 : x + w * (colFrac * 0.54);
    const faceY = portrait ? y + 14 + faceH * 0.5 : y + h * 0.44;
    let alive = false;
    if (window.RunnerArt && window.RunnerArt.drawCompanion) {
      const tickMs = (legendTime > 0 ? legendTime : time) * 60;
      ctx.save();
      ctx.beginPath();
      if (portrait) ctx.rect(x + 1, y + 1, w - 2, faceH + 14);
      else ctx.rect(x + 1, y + 1, w * colFrac - 2, h - 2);
      ctx.clip();
      alive = window.RunnerArt.drawCompanion(ctx, faceX, faceY, faceH, tickMs, {
        blink: heroBlink > 0.5 ? 1 : (heroBlink > 0 ? heroBlink * 2 : 0),
        glance: Math.sin(tickMs / 90) * 0.8
      });
      ctx.restore();
    }
    if (!alive) {
      // No decoded bust yet: stand the game's own runner in the frame. An
      // empty ring with a scrollbar of text beside it reads as a broken image.
      const standH = (portrait ? faceH : h) * 0.9;
      const standDrawn = window.RunnerArt && window.RunnerArt.draw &&
        window.RunnerArt.draw(ctx, 'idle', (legendTime > 0 ? legendTime : time) * 60,
          faceX, faceY - (portrait ? 0 : h * 0.06), standH, standH, false, 1, null);
      if (!standDrawn) {
        ctx.strokeStyle = 'rgba(57,255,136,0.18)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(faceX, faceY, faceH * 0.42, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    const bootY = portrait ? y + faceH + 18 : y + h - 11;
    const bootHalf = w * (portrait ? 0.17 : 0.115);
    ctx.strokeStyle = 'rgba(57,255,136,0.32)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(faceX - bootHalf, bootY);
    ctx.lineTo(faceX + bootHalf, bootY);
    ctx.stroke();
    // and a soft pool of light on that floor, so the line is a place he stands
    // rather than a rule drawn near him
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const pool = ctx.createRadialGradient(faceX, bootY, 1, faceX, bootY, w * 0.16);
    pool.addColorStop(0, 'rgba(57,255,136,0.16)');
    pool.addColorStop(1, 'rgba(57,255,136,0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.ellipse(faceX, bootY, w * 0.16, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (!portrait) {
      // vertical rule between portrait and text
      const colX = x + w * colFrac;
      ctx.strokeStyle = 'rgba(255,184,77,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(colX, y + 22);
      ctx.lineTo(colX, y + h - 22);
      ctx.stroke();
    }

    const tx = x + txRel;
    const headY = portrait ? bootY + 24 : y + 30;
    let kickerSize = portrait ? 9 : 10;
    ctx.font = '800 ' + kickerSize + 'px ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace';
    while (kickerSize > 7 && ctx.measureText(LEGEND.kicker).width > bodyW) {
      kickerSize -= 0.5;
      ctx.font = '800 ' + Math.round(kickerSize) + 'px ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace';
    }
    text(LEGEND.kicker, tx, headY, kickerSize, '#ffb84d', 'left', 800);
    text(LEGEND.title, tx, headY + 24, portrait ? 15 : 16, '#39ff88', 'left', 900);
    ctx.strokeStyle = 'rgba(57,255,136,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tx, headY + 36);
    ctx.lineTo(x + w - pad, headY + 36);
    ctx.stroke();
    for (let i = 0; i < body.length; i++) {
      text(body[i], tx, headY + 58 + i * 22, 12, '#cfe9d8', 'left', 600);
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
        const sec = sectorAtWorldTile(tx);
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

  // ---- pickups: objects of the world, not abstract tokens --------------------
  // The money in this world is not a coin: it is a data shard in the ruins, a
  // bottle cap in the wasteland and a fuel cell on the road. Same pickup, three
  // looks, chosen by the sector the object stands in -- which is why the draw
  // call reads the tile, not the level.
  function pickupSector(x) {
    return sectorAtWorldTile(Math.floor(x / TILE));
  }

  // Pickups are drawn from the same PICKUPS table the logic uses, so a new type
  // can never exist in the world without a look. The look is illustrated
  // (assets/loot.png?v=f2a99af3), not procedural: everything the player can touch has to
  // be drawn like the hero and the machines, never in the level's own shapes
  // and never in the level's own palette.
  function lootArtKind(def, c) {
    if (def.kind === 'credits') {
      // Money looks like where you found it: a shard in the ruins, a bottle
      // cap in the wasteland, a fuel cell on the road. One pickup, three
      // objects -- the sector decides, so the loot always belongs to the place.
      const sec = pickupSector(c.x);
      if (sec.id === 'matrix') return 'shard';
      if (sec.id === 'rad') return 'cap';
      return 'fuel';
    }
    if (def.kind === 'focus') return 'focus';
    if (def.kind === 'health') return 'health';
    // Rounds look like the place they were found in: a loose hull in the neon
    // ruins, a belt strip once the road turns to dust. Same rule as money.
    if (def.kind === 'ammo') {
      const sec = pickupSector(c.x);
      return sec.id === 'matrix' ? 'shell' : 'shell-belt';
    }
    if (def.kind === 'life') return 'life';
    return null;
  }

  // Loot height in world pixels. Big enough to read as an object rather than a
  // dot, small enough not to fight the hero (he is ~72 px).
  function lootHeight(kind) {
    // The shell prop is LOW and its art already fills the cell, so a single hull
    // and a belt strip have to be sized separately: one number for both made the
    // hull a stick and the belt a slab.
    if (kind === 'shell') return 36;
    if (kind === 'shell-belt') return 30;
    if (kind === 'life') return 40;
    if (kind === 'health') return 30;
    if (kind === 'ammo') return 30;
    if (kind === 'focus') return 27;
    return 26;
  }

  // A column of light over the valuable things. This is the ARPG answer to
  // "I cannot see it": a beam tall enough to read across the screen, in the
  // item's own colour, thin for money and fat-and-sparking for what actually
  // changes the run. The beam is not decoration, it is a promise made from a
  // distance -- and the whole point of a distant promise is that you can see it.
  function drawLootBeam(p, def, kind, big) {
    const h = (big ? 176 : 96) * scale;
    const w = (big ? 15 : 7) * scale;
    const pulse = 0.72 + 0.28 * Math.sin(time * 3.2 + p.x * 0.02);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createLinearGradient(p.x, p.y - h, p.x, p.y);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.42, def.color + '00');
    grad.addColorStop(1, def.color);
    // the column itself
    ctx.globalAlpha = 0.32 * pulse;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(p.x - w * 0.35, p.y);
    ctx.lineTo(p.x - w, p.y - h * 0.82);
    ctx.lineTo(p.x + w, p.y - h * 0.82);
    ctx.lineTo(p.x + w * 0.35, p.y);
    ctx.closePath();
    ctx.fill();
    // a brighter core, so it reads at a glance even in a green sector
    ctx.globalAlpha = 0.72 * pulse;
    ctx.fillStyle = grad;
    ctx.fillRect(p.x - w * 0.2, p.y - h * 0.92, w * 0.4, h * 0.92);
    // the pool of light on the floor under it
    ctx.globalAlpha = 0.3 * pulse;
    const pool = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, w * 4.2);
    pool.addColorStop(0, def.color);
    pool.addColorStop(1, def.color + '00');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 2, w * 4.2, w * 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // rising sparks, only on the things worth crossing the room for
    if (big) {
      for (let k = 0; k < 3; k++) {
        const ph = (time * 0.55 + k * 0.37) % 1;
        ctx.globalAlpha = (1 - ph) * 0.9;
        ctx.fillStyle = '#ffffff';
        const sx = p.x + Math.sin((time + k * 3.1) * 2.2) * w * 0.7;
        ctx.fillRect(sx, p.y - h * 0.15 - ph * h * 0.8, 1.6 * scale, 1.6 * scale);
      }
    }
    ctx.restore();
  }

  function drawCollectibles() {
    // A soft halo under every pickup: the one thing all of them share, so the
    // rule "glowing with a ring under it = mine" is learnable in one screen.
    const halo = function (p, kind, def) {
      const tint = def.color;
      ctx.save();
      const pulse = 0.55 + 0.35 * Math.sin(time * 2.4 + p.x * 0.01);
      ctx.globalAlpha = 0.30 * pulse;
      ctx.shadowColor = tint;
      ctx.shadowBlur = 22 * scale;
      ctx.strokeStyle = tint;
      ctx.lineWidth = 1.4 * scale;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 2, 15 * scale, 5.5 * scale, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    };
    const list = level.collectibles;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.taken) continue;
      const def = PICKUPS[c.type];
      if (!def) continue;
      if (c.x < camera.x - 90 || c.x > camera.x + viewW + 90) continue;
      const bob = Math.sin(time * (c.type === 'echo' ? 1.8 : 3) + i) * (c.type === 'echo' ? 3 : 2);
      const p = worldToScreen(c.x, c.y + bob);
      const kind = lootArtKind(def, c);
      const big = def.kind === 'life' || def.kind === 'health';
      const h = lootHeight(kind) * scale;
      ctx.save();
      if (kind) {
        drawLootBeam(p, def, kind, big);
        halo(p, kind, def);
        // Ammunition is a canister, not a loot cell: it has its own sheet, so it
        // is drawn with its own call. Everything else keeps the shared atlas.
        const art = window.RunnerArt;
        // Rounds are props, not loot cells: their sheets are wide and ground
        // anchored on their own wood, so they are drawn with their own call.
        const isShell = kind === 'shell' || kind === 'shell-belt';
        const drawn = (isShell && art && art.drawProp)
          ? art.drawProp(ctx, kind, time * 60 + i * 40, p.x, p.y + h * 0.52, h * 1.05, 1)
          : (art && art.drawLoot &&
            art.drawLoot(ctx, kind, time * 60 + i * 40, p.x, p.y + h * 0.42,
              h, c.type === 'echo' ? 0.85 + 0.15 * Math.sin(time * 2 + i) : 1, { seed: i * 1.3 }));
        if (!drawn) {
          // Before the atlas decodes (a cold first second) a bright token stands
          // in: never an invisible pickup, never a procedural fake either.
          ctx.fillStyle = def.color;
          ctx.shadowColor = def.color;
          ctx.shadowBlur = 12 * scale;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4.5 * scale, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }
  function drawCrates() {
    // A crate is a pickup, so it is drawn like one: an illustrated box with its
    // weapon colour burnt into it, a halo under it and a slow bob. The old
    // version was a glowing rectangle with a line on it -- furniture.
    const list = level.crates || [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (p_crateOffscreen(c)) continue;
      const p = worldToScreen(c.x, c.y);
      const s = scale;
      const wdef = WEAPONS[c.weapon];
      // An opened case is drawn as an opened case, not as the closed one dimmed.
      const kind = c.weapon === 'rail'
        ? (c.open ? 'case_open_rail' : 'crate_rail')
        : (c.open ? 'case_open_shotgun' : 'crate_shotgun');
      // A case, not a pickup: sized by its length (a shotgun fits inside), so it
      // reads as luggage you open rather than as another cartridge box.
      const w = 62 * s;
      ctx.save();
      if (c.open) {
        // Opened: the case stands open and dim, so a cleared crate never looks
        // like a missed one.
        const art = window.RunnerArt;
        const drawn = art && art.drawCase &&
          art.drawCase(ctx, kind, time * 60, p.x, p.y, w, 1);
        if (!drawn) {
          ctx.globalAlpha = 0.42;
          ctx.fillStyle = '#1a2418';
          roundRect(p.x - 17 * s, p.y - 8 * s, 34 * s, 10 * s, 3 * s);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }
      // the same halo every pickup wears: "ring on the floor = pick me up"
      const pulse = 0.55 + 0.35 * Math.sin(time * 2.4 + i);
      ctx.globalAlpha = 0.34 * pulse;
      ctx.strokeStyle = wdef.color;
      ctx.shadowColor = wdef.color;
      ctx.shadowBlur = 26 * s;
      ctx.lineWidth = 1.6 * s;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 2 * s, 34 * s, 8 * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      const bob = Math.sin(time * 2.4 + i) * 1.6 * s;
      const art = window.RunnerArt;
      const drawn = art && art.drawCase &&
        art.drawCase(ctx, kind, time * 60 + i * 30, p.x, p.y + bob, w, 1);
      if (!drawn) {
        // cold start, before the atlas decodes: the old readable box
        ctx.fillStyle = '#14200f';
        roundRect(p.x - 17 * s, p.y - 26 * s, 34 * s, 26 * s, 3 * s);
        ctx.fill();
        ctx.strokeStyle = wdef.color;
        ctx.lineWidth = 1.8 * s;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function p_crateOffscreen(c) {
    return c.x < camera.x - 90 || c.x > camera.x + viewW + 90;
  }

  function drawCheckpoints() {
    // A checkpoint is the hibernation pod from the run's own mythology: a steel
    // capsule with a body suspended in green fluid. The prototype is the user's
    // (the pod from The Matrix), and it replaced a thin green line with a dot on
    // top, which read as a lollipop sign rather than as a machine you walk up to
    // and trade at. Three states, drawn from one sheet: asleep before the run
    // reaches it, lit once claimed (and therefore a shop), open and empty on the
    // way back if the spare body inside it has been taken.
    for (let i = 0; i < level.checkpoints.length; i++) {
      const cp = level.checkpoints[i];
      // The base plate stands on the floor under the capsule, and the record's
      // own y only matters as a fallback: see groundUnder().
      const floorY = cp.active ? cp.floorY : floorHeight(cp.x, cp.y + player.h * 0.5);
      cp.floorY = floorY;
      const p = worldToScreen(cp.x, floorY);
      const s = scale;
      if (p.x < -160 * s || p.x > cw + 160 * s) continue;
      // A body fits inside the real thing, so the capsule is only a little
      // taller than the runner himself (58 px of art): at 96 it towered over him
      // and the figure in the glass read as a giant.
      const h = 78 * s;                       // capsule height, base plate on the road
      // 0 asleep, 1 lit and claimed (which makes it a shop), 2 open because a
      // body just came back out of it.
      const state = cp.open > 0 ? 2 : (cp.active ? 1 : 0);
      ctx.save();
      // A claimed pod pours light onto the road even before the halo is drawn:
      // the checkpoint has to advertise itself from the far side of the screen.
      if (state === 1) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.22 + 0.06 * Math.sin(time * 2.2);
        const g = ctx.createRadialGradient(p.x, p.y - h * 0.45, 4, p.x, p.y - h * 0.45, h * 1.15);
        g.addColorStop(0, 'rgba(57,255,136,0.5)');
        g.addColorStop(0.55, 'rgba(57,255,136,0.14)');
        g.addColorStop(1, 'rgba(57,255,136,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y - h * 0.45, h * 1.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
      // Contact shadow: the capsule is a heavy object on the road, and without
      // one it reads as a sticker pasted over the tiles.
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = '#020604';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 2 * s, 26 * s, 7 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      const art = window.RunnerArt;
      const drawn = art && art.drawPod && art.drawPod(ctx, state, time * 60 + i * 20, p.x, p.y + 2 * s, h, 1);
      if (!drawn) {
        // Before the sheet decodes (a cold first second) the machine still has
        // to exist: the capsule's own silhouette, not the old lollipop.
        const lit = state === 1;
        ctx.fillStyle = lit ? '#12261a' : '#0e1a13';
        roundRect(p.x - 13 * s, p.y - h, 26 * s, h, 5 * s);
        ctx.fill();
        ctx.strokeStyle = lit ? '#39ff88' : '#264833';
        ctx.lineWidth = 1.6 * s;
        ctx.stroke();
        ctx.fillStyle = lit ? 'rgba(57,255,136,0.55)' : 'rgba(30,61,40,0.9)';
        roundRect(p.x - 8 * s, p.y - h * 0.88, 16 * s, h * 0.62, 3 * s);
        ctx.fill();
        if (lit) {
          ctx.fillStyle = '#ffb84d';
          ctx.beginPath();
          ctx.arc(p.x, p.y - h * 0.1, 2.6 * s, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // The tall amber column is what you see from the other side of the road.
      // Amber, not green: the pod's own light is green, so the shop's column has
      // to be the thing that is not.
      if (state === 1) {
        ctx.save();
        ctx.globalAlpha = 0.26 + 0.08 * Math.sin(time * 2.2);
        ctx.globalCompositeOperation = 'lighter';
        const beam = ctx.createLinearGradient(p.x, p.y - h * 3.4, p.x, p.y);
        beam.addColorStop(0, 'rgba(255,150,50,0)');
        beam.addColorStop(0.55, 'rgba(255,196,96,0.35)');
        beam.addColorStop(1, 'rgba(255,214,140,0.95)');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(p.x - 3 * s, p.y);
        ctx.lineTo(p.x - 12 * s, p.y - h * 3.2);
        ctx.lineTo(p.x + 12 * s, p.y - h * 3.2);
        ctx.lineTo(p.x + 3 * s, p.y);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      // Standing at it, the HUD offers the machine.
      if (shopCp === cp) {
        const bob = Math.sin(time * 3) * 2 * s;
        const label = 'E · АВТОМАТ';
        ctx.font = '800 ' + Math.round(10 * s) + 'px ui-monospace, Menlo, Consolas, monospace';
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(4,11,8,0.9)';
        roundRect(p.x - tw / 2 - 8, p.y - h - 34 * s + bob, tw + 16, 18 * s, 3 * s);
        ctx.fill();
        ctx.strokeStyle = '#ffb84d';
        ctx.lineWidth = 1;
        ctx.stroke();
        text(label, p.x, p.y - h - 24 * s + bob, 10 * s, '#ffb84d', 'center', 800);
      }
      ctx.restore();
    }
  }

  // The goal: the port, not a way out of the vault. v3.4.1 removes the lift shaft
  // the level used to end on -- the ending is a boat at a pier, and there was no
  // water anywhere on the map, so the "goal" contradicted the story the intro
  // tells. What stands at the end now is what the hero is actually running for.
  function drawPort() {
    // Only the last level ends at water. A quay, a lighthouse and a boat at the
    // end of a dust road would be a port in the middle of nowhere.
    if (!level.isFinal) return;
    if (typeof level.finishX !== 'number') return;
    const p = worldToScreen(level.finishX, W.GROUND_ROW * TILE);
    const s = TILE * scale;
    const t = time;
    if (p.x > cw + 900 * scale || p.x < -900 * scale) return;
    ctx.save();

    // --- the quay -----------------------------------------------------------
    // A stone lip at the end of the ground, with bollards and a coiled rope: the
    // road stops being road here. Its top edge is the road's own surface line --
    // the runner's feet and the quay are the same y, so he stands ON the quay
    // instead of wading above the water. The first version anchored the whole
    // port two tiles up the screen, and the hero ended up walking in the
    // harbour while his road ran underneath it like a bridge into nowhere.
    const deckY = p.y;
    const deckX = p.x - s * 9;
    // Stone quay: the road stops being road, so the ground under his feet reads
    // as cut stone from here on, not as another stretch of the same tiles.
    ctx.fillStyle = '#0f1a1a';
    ctx.fillRect(deckX, deckY, s * 13.4, s * 1.4);
    // The deck's surface band is centred on the road's own line, so the quay is
    // literally the road continued in stone: his boots land in the middle of it
    // instead of on its top edge with a hole under them.
    ctx.fillStyle = '#2b3d38';
    ctx.fillRect(deckX, deckY - s * 0.16, s * 13.4, s * 0.4);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(140,220,200,0.07)' : 'rgba(0,0,0,0.22)';
      ctx.fillRect(deckX + i * s * 2.2, deckY + s * 0.26, s * 1.9, s * 0.62);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(deckX + i * s * 2.2 + 0.5, deckY + s * 0.26 + 0.5, s * 1.9, s * 0.62);
    }
    // bollards
    for (const bx of [deckX + s * 1.2, deckX + s * 11.6]) {
      ctx.fillStyle = '#241f18';
      ctx.fillRect(bx, deckY - s * 0.42, s * 0.34, s * 0.6);
      ctx.fillStyle = '#4a3a20';
      ctx.beginPath();
      ctx.ellipse(bx + s * 0.17, deckY - s * 0.42, s * 0.22, s * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // --- water --------------------------------------------------------------
    // Dark harbour, a phosphor sheen on the near crests, and moving glints: the
    // one place in the game that is not a floor.
    // The harbour goes to the bottom of the screen: without this the road tiles
    // carried on under the water and the port looked like a bridge.
    const waterTop = deckY + s * 1.15;
    const waterH = Math.max(s * 4, ch - waterTop + s);
    const wg = ctx.createLinearGradient(0, waterTop, 0, waterTop + waterH);
    wg.addColorStop(0, 'rgba(10,30,34,0.95)');
    wg.addColorStop(1, 'rgba(4,12,16,0.98)');
    ctx.fillStyle = wg;
    // The harbour covers everything below the quay, all the way across: the
    // ground tiles continue past the port in the level data, and a road running
    // under the water is exactly the "bridge into nowhere" this replaced.
    ctx.fillRect(deckX, waterTop, Math.max(0, cw - deckX) + s * 4, waterH);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 14; i++) {
      const y = waterTop + (i / 14) * waterH + Math.sin(t * 0.9 + i) * 1.4 * scale;
      const len = s * (1.4 + ((i * 7) % 5) * 0.5);
      const x = deckX - s * 3 + ((i * 61) % (s * 22)) + Math.sin(t * 0.5 + i * 2) * s * 0.8;
      ctx.fillStyle = 'rgba(90,220,200,' + (0.10 - i * 0.004).toFixed(3) + ')';
      ctx.fillRect(x, y, len, Math.max(1, 1.2 * scale));
    }
    // the boat's reflection, warm against the cold water
    const bot = boatAnchor();
    if (bot) {
      const rg = ctx.createLinearGradient(0, waterTop, 0, waterTop + waterH);
      rg.addColorStop(0, 'rgba(255,150,60,0.22)');
      rg.addColorStop(1, 'rgba(255,150,60,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(bot.x - s * 1.6, waterTop, s * 3.2, waterH);
    }
    ctx.restore();

    // --- pier: posts and planks ---------------------------------------------
    // The jetty stands to the right of where the boat is tied, not over it: it
    // used to start half a tile past the finish line, so the planks ran straight
    // across the cabin and the boat read as parked under a bridge.
    const pierX = p.x + s * 3.4;
    for (let i = 0; i < 4; i++) {
      const px2 = pierX + i * s * 1.5;
      ctx.fillStyle = '#3a2a18';
      ctx.fillRect(px2, deckY, s * 0.22, s * 2.9);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(px2 + s * 0.14, deckY, s * 0.08, s * 2.9);
    }
    ctx.fillStyle = '#241a10';
    ctx.fillRect(pierX - s * 0.2, deckY, s * 5.0, s * 0.34);
    ctx.fillStyle = '#40301c';
    ctx.fillRect(pierX - s * 0.2, deckY, s * 5.0, s * 0.1);

    // --- the boat: "ПРОРЫВ" ------------------------------------------------
    // It is tied up while the boat clock runs, casts off when it does not, and
    // is simply gone when it has left. The hull is the shape of the promise.
    const bx = bot ? bot.x : pierX + s * 3.2;
    // the hull sits IN the water line, not on the quay
    const by = waterTop + s * 0.18 + (bot ? bot.bob : 0);
    ctx.save();
    if (bot && !bot.here) ctx.globalAlpha = 0.0;
    const win = 0.6 + 0.4 * Math.abs(Math.sin(t * 1.8));
    // The hull is illustrated (assets/boat.png?v=b033761f), not three rectangles: this is
    // the object the whole run is running towards, so it gets the same
    // treatment as the runner and the machines. The vector hull stays as the
    // fallback for a browser that never decoded the PNG.
    const boatArt = window.RunnerArt;
    const boatH = s * 2.3;
    // The art's ground line IS the waterline: the hull is drawn with the bottom
    // of the cell as the bottom of the boat, so it has to sit a little under
    // the surface, not on top of the quay.
    const drawnBoat = bot && boatArt && boatArt.drawProp &&
      boatArt.drawProp(ctx, 'boat', time * 60, bx, waterTop + s * 0.62 + (bot ? bot.bob : 0), boatH, 1);
    if (!drawnBoat) {
      ctx.fillStyle = '#1d2a33';
      ctx.beginPath();
      ctx.moveTo(bx - s * 1.7, by);
      ctx.lineTo(bx + s * 1.9, by);
      ctx.lineTo(bx + s * 1.3, by + s * 0.72);
      ctx.lineTo(bx - s * 1.2, by + s * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(140,200,190,0.45)';
      ctx.lineWidth = Math.max(1, 1.4 * scale);
      ctx.stroke();
      // cabin with the one lit window that tells him it is ready
      ctx.fillStyle = '#243642';
      ctx.fillRect(bx - s * 0.5, by - s * 0.86, s * 1.5, s * 0.86);
      ctx.strokeStyle = 'rgba(140,200,190,0.35)';
      ctx.strokeRect(bx - s * 0.5, by - s * 0.86, s * 1.5, s * 0.86);
    }
    // the lit window is drawn either way: it is the signal, not decoration
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const lg = ctx.createRadialGradient(bx + s * 0.6, by - s * 0.6, 1, bx + s * 0.6, by - s * 0.6, s * 1.5);
    lg.addColorStop(0, 'rgba(255,200,110,' + (0.5 * win) + ')');
    lg.addColorStop(1, 'rgba(255,180,80,0)');
    ctx.fillStyle = lg;
    ctx.beginPath(); ctx.arc(bx + s * 0.6, by - s * 0.6, s * 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if (!drawnBoat) {
      ctx.fillStyle = 'rgba(255,226,170,' + (0.7 + 0.3 * win) + ')';
      ctx.fillRect(bx + s * 0.34, by - s * 0.62, s * 0.52, s * 0.3);
      // bow light on the mast
      ctx.fillStyle = '#2a3238';
      ctx.fillRect(bx + s * 1.0, by - s * 1.5, s * 0.12, s * 0.68);
      ctx.fillStyle = 'rgba(120,240,200,' + (0.5 + 0.5 * win) + ')';
      ctx.beginPath(); ctx.arc(bx + s * 1.06, by - s * 1.52, s * 0.11, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // --- name plate on the quay ---------------------------------------------
    // plate on the bollard, under the lamp instead of across it
    const plateX = deckX + s * 0.2;
    ctx.fillStyle = 'rgba(4,12,10,0.92)';
    ctx.fillRect(plateX, deckY - s * 1.34, s * 4.6, s * 0.7);
    ctx.strokeStyle = 'rgba(255,184,77,0.65)';
    ctx.lineWidth = 1;
    ctx.strokeRect(plateX, deckY - s * 1.34, s * 4.6, s * 0.7);
    text('ПРИЧАЛ «ПРОРЫВ»', plateX + s * 0.16, deckY - s * 0.99, 8 * scale, '#ffd79a', 'left', 800);
    ctx.restore();
  }

  // Where the boat is this frame. It is tied up at the pier, casts off on the
  // last stretch of the clock, and is gone when the clock is out -- the water
  // keeps working after the boat does not.
  //
  // It is tied alongside the pier, two tiles off the finish line. It was 3.6
  // tiles out, which put a third of a bigger hull off the right edge of a
  // portrait phone: the one object the whole run points at was the one object
  // the phone cropped.
  function boatAnchor() {
    if (typeof level.finishX !== 'number') return null;
    const s = TILE * scale;
    const bx = worldToScreen(level.finishX, 0).x;
    if (!boat) return { x: bx + s * 1.2, bob: Math.sin(time * 1.1) * 1.6 * scale, here: true };
    const k = Math.max(0, Math.min(1, boat.left / BOAT_SECONDS));
    const cast = k < 0.28 ? (0.28 - k) / 0.28 : 0;
    return {
      x: bx + s * 1.2 + cast * s * 7,
      bob: Math.sin(time * 1.1) * 1.6 * scale + cast * Math.sin(time * 2) * 1.2 * scale,
      here: boat.left > 0
    };
  }

  // When the boat clock starts, the sky over the port changes: the evening
  // closes in instead of a text popup doing the talking.
  function drawDusk() {
    if (!boat) return;
    const k = Math.max(0, Math.min(1, boat.left / BOAT_SECONDS));
    const alpha = 0.16 + 0.3 * (1 - k);
    ctx.save();
    ctx.fillStyle = 'rgba(10,4,10,' + alpha.toFixed(3) + ')';
    ctx.fillRect(0, 0, cw, ch);
    // a low sun sitting on the horizon once the chase starts
    if (k < 0.35) {
      const sy = ch * 0.78;
      const g = ctx.createRadialGradient(cw * 0.5, sy, 4, cw * 0.5, sy, ch * 0.7);
      g.addColorStop(0, 'rgba(255,120,60,' + (0.20 * (1 - k / 0.35)).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,120,60,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
    }
    ctx.restore();
  }

  function drawBeacons() {
    // The goal is the port, not an arbitrary flag: the harbour lighthouse, its
    // lamp sweeping the road, visible from the start of the level so the player
    // always knows which way the water is. Levels 1 and 2 have no water, so they
    // get a flare over the yard instead (see drawYard).
    if (!level.isFinal) return;
    const fx = level.finishX;
    if (typeof fx !== 'number') return;
    // `|| 9` used to put the lighthouse a whole row above the road whenever the
    // level reported no ground row; the road is always GROUND_ROW.
    const p = worldToScreen(fx, (level.groundRow || W.GROUND_ROW) * TILE);
    const s = TILE * scale;
    if (p.x > cw + 200 || p.x < -200) return;
    const t = time;
    const top = p.y - s * 7.4;
    // mast
    ctx.fillStyle = '#1d2a22';
    ctx.fillRect(p.x - s * 0.16, top, s * 0.32, s * 7.4);
    ctx.fillStyle = '#38513f';
    ctx.fillRect(p.x - s * 0.05, top, s * 0.10, s * 7.4);
    // lamp housing: a lighthouse head, banded like a harbour tower
    ctx.fillStyle = '#2a2119';
    ctx.fillRect(p.x - s * 0.62, top - s * 0.5, s * 1.24, s * 0.62);
    ctx.fillStyle = '#182720';
    ctx.fillRect(p.x - s * 0.78, top - s * 0.62, s * 1.56, s * 0.16);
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

  // --- the end of a level: the yard, the truck, the stand ------------------
  // The pier is the port's ending; the other two levels have to end somewhere a
  // shotgun can be traded for a rail. So the last stretch of every level but the
  // last is a floodlit yard with a truck parked across the road: drive on and
  // the shop opens. It is drawn, not a menu button -- the player has to see
  // where the level stops.
  function drawYard() {
    if (level.isFinal || typeof level.finishX !== 'number') return;
    const p = worldToScreen(level.finishX, (level.groundRow || W.GROUND_ROW) * TILE);
    const s = TILE * scale;
    if (p.x > cw + 700 * scale || p.x < -700 * scale) return;
    const t = time;
    const accent = (SECTORS[level.tier] || SECTORS[0]).accent;
    ctx.save();
    // chain-link fence behind the road, so the yard reads as enclosed
    ctx.strokeStyle = 'rgba(150,170,160,0.18)';
    ctx.lineWidth = Math.max(1, s * 0.05);
    for (let i = 0; i < 10; i++) {
      const fx = p.x - s * 7 + i * s * 1.5;
      ctx.beginPath();
      ctx.moveTo(fx, p.y - s * 3.1);
      ctx.lineTo(fx + s * 1.5, p.y);
      ctx.moveTo(fx + s * 1.5, p.y - s * 3.1);
      ctx.lineTo(fx, p.y);
      ctx.stroke();
    }
    ctx.fillStyle = '#1b2620';
    ctx.fillRect(p.x - s * 7, p.y - s * 3.2, s * 14, s * 0.12);
    // two lamps on masts, the only light in the yard
    for (const lx of [p.x - s * 4.2, p.x + s * 4.2]) {
      ctx.fillStyle = '#26302a';
      ctx.fillRect(lx, p.y - s * 4.6, s * 0.18, s * 4.6);
      ctx.fillStyle = '#2e3a32';
      ctx.fillRect(lx - s * 0.35, p.y - s * 4.8, s * 0.88, s * 0.24);
      const glow = 0.6 + 0.4 * Math.sin(t * 3 + lx * 0.01);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(lx + s * 0.09, p.y - s * 4.66, 1, lx + s * 0.09, p.y - s * 4.66, s * 2.6);
      g.addColorStop(0, 'rgba(255,226,170,' + (0.5 * glow).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,226,170,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lx + s * 0.09, p.y - s * 4.66, s * 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(255,240,210,' + (0.7 + 0.3 * glow).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(lx + s * 0.09, p.y - s * 4.66, s * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
    // the truck: a long box hauler across the road, nose to the right
    const tx = p.x - s * 1.4;
    const ty = p.y;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(tx + s * 3.2, ty + s * 0.05, s * 4.4, s * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    // wheels
    for (const wx of [tx + s * 0.9, tx + s * 1.9, tx + s * 4.5, tx + s * 5.5]) {
      ctx.fillStyle = '#0a0d0b';
      ctx.beginPath();
      ctx.arc(wx, ty - s * 0.28, s * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(160,180,168,0.35)';
      ctx.lineWidth = Math.max(1, s * 0.05);
      ctx.stroke();
    }
    // trailer
    ctx.fillStyle = '#232c26';
    ctx.fillRect(tx, ty - s * 2.5, s * 3.4, s * 2.1);
    ctx.fillStyle = '#2c3730';
    ctx.fillRect(tx, ty - s * 2.5, s * 3.4, s * 0.18);
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = Math.max(1, s * 0.06);
    ctx.strokeRect(tx + s * 0.1, ty - s * 2.4, s * 3.2, s * 1.9);
    ctx.globalAlpha = 1;
    // cab
    ctx.fillStyle = '#2a3a30';
    ctx.fillRect(tx + s * 3.5, ty - s * 2.2, s * 2.1, s * 1.8);
    ctx.fillStyle = '#3a4f42';
    ctx.fillRect(tx + s * 3.5, ty - s * 2.2, s * 2.1, s * 0.16);
    // windscreen, lit from inside: someone is waiting to drive
    ctx.fillStyle = 'rgba(160,220,190,0.28)';
    ctx.fillRect(tx + s * 4.5, ty - s * 1.9, s * 0.85, s * 0.8);
    context_glow_window(tx + s * 4.9, ty - s * 1.5, s);
    // headlights on, pointed down the road
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const hy of [ty - s * 0.9, ty - s * 0.4]) {
      const g = ctx.createLinearGradient(tx + s * 5.6, hy, tx + s * 9.5, hy);
      g.addColorStop(0, 'rgba(255,240,190,0.20)');
      g.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(tx + s * 5.6, hy);
      ctx.lineTo(tx + s * 9.5, hy - s * 0.8);
      ctx.lineTo(tx + s * 9.5, hy + s * 0.8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // the shop stand: a counter with three crates on it, under the near lamp
    const bx = p.x + s * 2.2;
    ctx.fillStyle = '#241d15';
    ctx.fillRect(bx - s * 1.5, ty - s * 0.9, s * 3.0, s * 0.9);
    ctx.fillStyle = '#3b2f21';
    ctx.fillRect(bx - s * 1.6, ty - s * 1.02, s * 3.2, s * 0.14);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === 0 ? '#3f2a1c' : (i === 1 ? '#243a30' : '#3a2020');
      ctx.fillRect(bx - s * 1.2 + i * s * 0.85, ty - s * 1.5, s * 0.7, s * 0.48);
      ctx.strokeStyle = 'rgba(255,200,140,0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx - s * 1.2 + i * s * 0.85, ty - s * 1.5, s * 0.7, s * 0.48);
    }
    // a hanging sign over the counter, blinking on its own clock
    const lit = 0.72 + 0.28 * Math.sin(t * 4.2);
    ctx.save();
    ctx.globalAlpha = lit;
    text('МАСТЕРСКАЯ · ДАЛЬШЕ', bx, ty - s * 2.4, Math.max(8, 9 * scale), accent, 'center', 800);
    ctx.restore();
    ctx.restore();
  }

  // A tiny helper so the truck's cabin can be lit without repeating the
  // gradient maths inline: a warm rectangle of light inside the glass.
  function context_glow_window(x, y, s) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, y, 1, x, y, s * 1.1);
    g.addColorStop(0, 'rgba(190,255,215,0.35)');
    g.addColorStop(1, 'rgba(190,255,215,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, s * 1.1, 0, Math.PI * 2);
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
  // The wall of code: the visual half of the rule that keeps the fight a fight.
  // Five columns of falling glyphs, scrolling at different speeds -- a buffer he
  // refuses to flush, not a fence.
  function drawCodeColumn(wx) {
    if (wx < camera.x - 60 || wx > camera.x + viewW + 60) return;
    const bottom = (level.groundRow - 1) * TILE;
    const top = bottom - 6.4 * TILE;
    const bot = worldToScreen(wx, bottom);
    const tp = worldToScreen(wx, top);
    const h = bot.y - tp.y;
    const w = 34 * scale;
    const rows = 26;
    const stepY = h / rows;
    ctx.save();
    // A wide, dim field of falling glyphs: it has to read as "the buffer closes"
    // at a glance, without becoming a fence that hides the man behind it.
    const gr = ctx.createLinearGradient(bot.x - w, 0, bot.x + w, 0);
    gr.addColorStop(0, 'rgba(255,184,77,0)');
    gr.addColorStop(0.5, 'rgba(255,184,77,0.16)');
    gr.addColorStop(1, 'rgba(255,184,77,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(bot.x - w, tp.y, w * 2, h);
    // Two bright rails down the middle of the field: at a glance the wall is a
    // gate with posts, not a patch of brighter rain.
    ctx.fillStyle = 'rgba(255,196,96,0.20)';
    ctx.fillRect(bot.x - w * 0.5, tp.y, 1.4 * scale, h);
    ctx.fillRect(bot.x + w * 0.5, tp.y, 1.4 * scale, h);
    for (let c = 0; c < 11; c++) {
      const fx = (c / 10) * 2 - 1;
      const cx = bot.x + fx * w * 0.86;
      const speed = 26 + ((c * 37) % 46);
      const off = (time * speed + c * 13) % stepY;
      for (let r = -1; r < rows; r++) {
        const y = tp.y + r * stepY + off;
        if (y < tp.y || y > bot.y) continue;
        const f = (y - tp.y) / h;
        const a = (0.10 + 0.34 * Math.abs(Math.sin(time * 2.1 + c * 1.3 + f * 5))) * (0.55 + 0.45 * (1 - Math.abs(fx)));
        ctx.fillStyle = 'rgba(255,' + (196 + ((c * 11) % 34)) + ',128,' + a.toFixed(3) + ')';
        const gw = ((c + r) % 3 === 0 ? 5 : 3) * scale;
        const gh = ((c + r) % 4 === 0 ? 1.4 : 2.4) * scale;
        ctx.fillRect(cx - gw * 0.5, y, gw, gh);
      }
    }
    // The bottom of the column is a threshold, not a fade: two bright feet on
    // the road plus a warning strip, so the lane the player is stopped in looks
    // like the place he is stopped.
    ctx.globalCompositeOperation = 'lighter';
    const pulse = 0.55 + 0.45 * Math.sin(time * 3.2);
    ctx.fillStyle = 'rgba(255,184,77,' + (0.5 * pulse).toFixed(3) + ')';
    ctx.fillRect(bot.x - w * 0.7, bot.y - 3 * scale, w * 1.4, 3 * scale);
    ctx.beginPath();
    ctx.arc(bot.x, bot.y - 1.5 * scale, 10 * scale, 0, Math.PI * 2);
    const pool = ctx.createRadialGradient(bot.x, bot.y - 1.5 * scale, 1, bot.x, bot.y - 1.5 * scale, 10 * scale);
    pool.addColorStop(0, 'rgba(255,196,96,' + (0.35 * pulse).toFixed(3) + ')');
    pool.addColorStop(1, 'rgba(255,196,96,0)');
    ctx.fillStyle = pool;
    ctx.fill();
    // A header beam across the top: the columns end somewhere, and an end you
    // cannot see reads as scenery instead of as a wall.
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(255,184,77,' + (0.35 + 0.2 * pulse).toFixed(3) + ')';
    ctx.fillRect(bot.x - w, tp.y - 2, w * 2, 2 * scale);
    // A small stencil on the column itself: the wall is a lock and it says so.
    if (h > 120) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.save();
      ctx.translate(bot.x, tp.y + h * 0.5);
      ctx.rotate(-Math.PI / 2);
      ctx.font = '800 ' + Math.round(8 * scale) + 'px ui-monospace, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,214,140,' + (0.55 + 0.25 * pulse).toFixed(3) + ')';
      ctx.fillText('LOCK · ЖДИ', 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  // The two walls of the arena. Before this there was only the far one, and the
  // fight could be walked out of backwards; the entrance is a wall while he is
  // alive, exactly like the exit.
  function drawArenaWall() {
    if (!agentFight || god) return;
    drawCodeColumn(agentFight.lockLo != null ? agentFight.lockLo : agentFight.from + LOCK_EDGE);
    drawCodeColumn(agentFight.lockHi != null ? agentFight.lockHi : agentFight.to - LOCK_EDGE);
  }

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

  // ---- the agent on screen -------------------------------------------------
  // He is drawn from the same sheets as the runner, so the silhouette does the
  // work: the only things added are the tells the fight depends on -- the
  // telegraph glow before a dash, and the amber charge before a shot.
  // A boss is drawn from its own sheet on the agent's body: same arena, same
  // lock, same health read, a machine instead of a man.
  function drawBossBody(e, p, s) {
    const def = BOSSES[e.boss] || BOSSES.warden;
    const art = window.RunnerArt;
    const sheet = art && art.ENEMY_SHEETS && art.ENEMY_SHEETS[def.art];
    if (!sheet || !art.drawEnemy) return false;
    const size = (sheet.size || 96) * s;
    const halo = def.halo || '255,184,77';
    const groundY = p.y + e.h * 0.5 * s;
    ctx.save();
    // Its own light, like the agent's: a boss the player cannot find is not a
    // boss, it is a rumour.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, size * 0.85);
    glow.addColorStop(0, 'rgba(' + halo + ',0.20)');
    glow.addColorStop(0.55, 'rgba(' + halo + ',0.08)');
    glow.addColorStop(1, 'rgba(' + halo + ',0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, size * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // shadow on the road, so the machine has weight
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(p.x, groundY + 2 * s, e.w * 0.75 * s, 5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    // Frame: idle, the attack it is known for while it winds up, and the damaged
    // frame once it is nearly out of health -- the art is the health bar.
    let frame = 0;
    if (e.hurtFlash > 0 || (e.hp / e.maxHp) < 0.33) frame = 2;
    else if (e.telegraph > 0 || e.state === 'dash') frame = 1;
    const y = sheet.ground ? groundY - size * 0.5 : p.y;
    const ok = art.drawEnemy(ctx, def.art, time * 60, p.x, y, size, e.dir < 0, 1, frame);
    ctx.restore();
    return ok;
  }

  function drawAgentBody(e, p, s) {
    const size = 58 * s;
    const feetY = p.y + 23 * s;
    const drawY = feetY - size * 0.58;
    let anim = 'idle';
    let tick = time * 60;
    if (e.state === 'dash') anim = 'dodge';
    else if (e.state === 'recover') anim = 'hurt';
    else if (e.telegraph > 0) anim = 'shoot';
    else if (!e.onGround) anim = e.vy < 0 ? 'jump' : 'fall';
    else if (Math.abs(e.vx) > 20) anim = 'run';

    ctx.save();
    // Ground shadow: he is a body, not a sticker.
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(p.x, feetY + 3 * s, 16 * s, 4 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    // He is charcoal on a dark level, so he carries his own light: a low amber
    // halo behind the body. Without it the boss is a silhouette you cannot
    // find, and a fight you cannot see is not a fight.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(p.x, p.y - 8 * s, 2, p.x, p.y - 8 * s, 52 * s);
    halo.addColorStop(0, 'rgba(255,184,77,0.18)');
    halo.addColorStop(0.55, 'rgba(255,150,60,0.07)');
    halo.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 8 * s, 52 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // The twin: a colder, flickering copy. It is drawn first and never takes
    // damage -- hitting it is information, not a mistake.
    if (e.twin && e.twin.alive) {
      const tp = worldToScreen(e.twin.x, e.twin.y);
      const flick = 0.35 + 0.35 * Math.abs(Math.sin(time * 9));
      if (window.RunnerArt && window.RunnerArt.drawAgent) {
        window.RunnerArt.drawAgent(ctx, 'idle', time * 60, tp.x, drawY, size, size, false, flick, '#38e8ff');
      }
      // error tag over the copy
      text('ERR-0', tp.x, drawY - 10 * s, 8 * s, 'rgba(56,232,255,0.8)', 'center', 800);
    }

    // The tell: a bead of amber at the muzzle while he charges. It sits behind
    // the body so it never paints a lamp on his chest.
    if (e.state === 'fight' && e.telegraph > 0) {
      const k = 1 - Math.min(1, e.telegraph / 0.6);
      const mx = p.x + e.dir * 24 * s;
      const my = p.y - 9 * s;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(mx, my, 1, mx, my, (4 + 10 * k) * s);
      g.addColorStop(0, 'rgba(255,232,180,' + (0.26 + 0.34 * k) + ')');
      g.addColorStop(1, 'rgba(255,184,77,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(mx, my, (4 + 10 * k) * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (e.hurtFlash > 0) {
      ctx.globalAlpha = 0.7;
    }
    // No tinted pass over the body: the sheets already carry an amber rim edge
    // from scripts/agent-sheet.py, and a screen-blended copy washed his chest
    // into a lamp. The halo behind him is the only added light.
    let ok = window.RunnerArt && window.RunnerArt.drawAgent &&
      window.RunnerArt.drawAgent(ctx, anim, tick, p.x, drawY, size, size, e.dir < 0, 1);
    if (!ok) {
      ctx.fillStyle = '#2a2420';
      roundRect(p.x - 11 * s, p.y - 22 * s, 22 * s, 44 * s, 5 * s);
      ctx.fill();
      ctx.strokeStyle = '#ffb84d';
      ctx.lineWidth = 1.2 * s;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    if (e.state === 'dash' || (e.dashCool <= 0.5 && e.state === 'fight')) {
      // the wind-up: eyes go flat, plates snap open
      const hot = e.state === 'dash';
      ctx.strokeStyle = hot ? 'rgba(255,232,180,0.55)' : 'rgba(255,184,77,0.28)';
      ctx.lineWidth = 1.2 * s;
      ctx.beginPath();
      // A short arc at his feet, on the side he is about to move: the movement
      // is telegraphed by direction, not by a halo around the whole body.
      ctx.arc(p.x, p.y + 14 * s, 15 * s, (e.dir > 0 ? -0.5 : Math.PI - 0.5), (e.dir > 0 ? 0.5 : Math.PI + 0.5));
      ctx.stroke();
    }

    // Name plate, only while he is actually fighting.
    if (agentFight && (e.state !== 'intro')) {
      const label = fightLabel(e);
      text(label, p.x, drawY - 34 * s, 9 * s, e.boss ? '#ff8e3c' : '#ffb84d', 'center', 800);
      // his health, as a thin bar: a boss bar in the corner would be a different
      // game, and this one is a duel.
      const bw = 46 * s;
      const frac = Math.max(0, e.hp / e.maxHp);
      ctx.fillStyle = 'rgba(3,8,5,0.85)';
      ctx.fillRect(p.x - bw / 2, drawY - 27 * s, bw, 4 * s);
      ctx.fillStyle = e.state === 'recover' ? '#ffe2a8' : '#ffb84d';
      ctx.fillRect(p.x - bw / 2, drawY - 27 * s, bw * frac, 4 * s);
    }
    ctx.restore();
  }

  function drawEnemies() {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive) continue;
      if (e.x < camera.x - 100 || e.x > camera.x + viewW + 100) continue;
      const p = worldToScreen(e.x, e.y);
      const s = scale;
      if (e.type === 'agent') {
        if (e.boss && drawBossBody(e, p, s)) continue;
        drawAgentBody(e, p, s);
        continue;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      if (e.hurtFlash > 0) ctx.globalAlpha = 0.55;
      if (e.type === 'walker') {
        const w = e.w * s;
        const h = e.h * s;
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.beginPath(); ctx.ellipse(0, h / 2 + 3 * s, w * 0.6, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
        // The guard: an oxblood Fallout mech, drawn on its own sheet since v3.4.
        // Before that this branch drew a red rectangle and the comment below was
        // an apology for it. Two rules kept from the old path: the walk frames
        // are chosen by its own distance travelled (not by a clock, so a stopped
        // guard stands still), and the vector body below stays as the fallback
        // for a browser that never decoded the PNG.
        const art = window.RunnerArt;
        const sheet = art && art.ENEMY_SHEETS && art.ENEMY_SHEETS.walker;
        const artH = ((sheet && sheet.size) || 62) * s;
        const step = (e.walkPhase || 0) % 2;
        const frame = e.hurtFlash > 0 ? 3 : (e.stalled ? 2 : (step < 1 ? 0 : 1));
        // Drawn so its BOOTS are on the body's bottom edge: `y` is the centre of
        // the drawn figure, and half its height is exactly the floor line.
        const drawn = art && art.enemyReady && art.enemyReady('walker') &&
          art.drawEnemy(ctx, 'walker', time * 60 + i * 60, 0, h * 0.5 - artH * 0.5, artH, e.dir < 0, 1, frame);
        if (!drawn) {
          ctx.fillStyle = '#1a1216';
          roundRect(-w / 2, -h / 2, w, h, 5 * s);
          ctx.fill();
          ctx.strokeStyle = '#d9645a';
          ctx.lineWidth = 1.4 * s;
          ctx.stroke();
          ctx.fillStyle = '#ff4d5a';
          ctx.shadowColor = '#ff4d5a';
          ctx.shadowBlur = 8 * s;
          ctx.fillRect(-7 * s * e.dir, -h * 0.22, 5 * s, 3 * s);
          ctx.shadowBlur = 0;
          // legs, so the silhouette reads as something that walks
          ctx.fillStyle = '#2a1c22';
          ctx.fillRect(-w * 0.36, h * 0.36, w * 0.22, 4 * s);
          ctx.fillRect(w * 0.14, h * 0.36, w * 0.22, 4 * s);
        }
      } else if (e.type === 'turret') {
        // Sentry: illustrated, four frames. The frame is chosen by state rather
        // than by a clock, because the tell has to be the drawing -- a player
        // must be able to read "it is about to fire" without watching a timer.
        // The vector tripod below is only the fallback for a browser that never
        // decoded the PNG.
        const warming = (e.telegraph || 0) > 0;
        const firing = (e.burst || 0) > 0;
        const frame = warming ? 1 : (firing ? 2 : (e.hurtFlash > 0 ? 3 : 0));
        const art = window.RunnerArt;
        const float = Math.sin(time * 2.2 + (e.phase || 0)) * 2.4 * s;
        // Enemy bodies in this codebase do not all carry w/h (the turret never
        // did -- the vector path used fixed offsets). Fall back to the sentry's
        // own silhouette instead of drawing a NaN-sized sprite.
        // The frame is drawn at the size of the *machine*. v3.3.1 shrank the
        // hunter twice: first the body came down from "taller than the runner"
        // to 38 px, and it still read as a fat robot, because a lens splashed
        // over half the hull plus a tail makes a silhouette, not a measurement.
        // The frame is drawn at the size of the machine, taken from the sheet's
        // `size` (not `fig`: `fig` is how tall the drawing is inside its cell and
        // is only the divisor). The pod is ~23 px of hull against the runner's
        // 58. Everything below -- glow, lens, shadow -- is derived from this one
        // number, so nothing here can quietly make it look bigger.
        const artH = ((art && art.ENEMY_SHEETS && art.ENEMY_SHEETS.sentry && art.ENEMY_SHEETS.sentry.size) || 46) * s;
        // The machine is charcoal on a dark sector, so it carries its own light:
        // the eye's amber spills onto the deck under it, and a cool rim keeps the
        // silhouette off the background. Without this it reads as a smudge.
        if (art && art.enemyReady && art.enemyReady('sentry')) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const glowR = artH * 0.46;
          const gg = ctx.createRadialGradient(0, float * 0.4, 2, 0, float * 0.4, glowR);
          gg.addColorStop(0, warming ? 'rgba(255,196,96,0.22)' : 'rgba(255,150,60,0.10)');
          gg.addColorStop(1, 'rgba(255,150,60,0)');
          ctx.fillStyle = gg;
          ctx.beginPath();
          ctx.arc(0, float * 0.4, glowR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        if (art && art.drawEnemy &&
            art.drawEnemy(ctx, 'sentry', time * 60, 0, float, artH, e.dir < 0, 1, frame)) {
          // The lens is the read. At 40 px on a near-black deck the armour is
          // detail nobody can see, but a burning amber eye tells you exactly
          // where the machine is looking and when it is about to fire. It is
          // drawn on top of the sprite, never baked in, so the telegraph can
          // change without another sheet.
          //
          // The coordinates come from the sheet itself (the glowing lens sits at
          // 0.335 of the cell from the centre, 0.03 above it), not from a guess:
          // the first version splashed the glow over the middle of the hull,
          // which is why the machine kept looking bigger than it is. It also
          // shrinks on the charging frame, where the drawn lens blooms outward.
          const sentrySheet = (art.ENEMY_SHEETS && art.ENEMY_SHEETS.sentry) || { cell: 128, fig: 66 };
          const lensScale = warming ? 0.82 : (firing ? 0.88 : 1);
          const pxPerCell = artH / sentrySheet.fig;
          const lensX = e.dir * pxPerCell * sentrySheet.cell * 0.335;
          const lensY = float - pxPerCell * sentrySheet.cell * 0.03;
          const heat = warming ? 1 : (firing ? 0.85 : 0.42);
          const pulse = warming ? (0.75 + 0.25 * Math.sin(time * 26)) : 1;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const lr = pxPerCell * sentrySheet.cell * (0.075 + 0.05 * heat) * pulse * lensScale;
          const lg = ctx.createRadialGradient(lensX, lensY, 1, lensX, lensY, lr);
          lg.addColorStop(0, 'rgba(255,238,190,' + (0.75 * heat).toFixed(2) + ')');
          lg.addColorStop(0.35, 'rgba(255,180,70,' + (0.42 * heat).toFixed(2) + ')');
          lg.addColorStop(1, 'rgba(255,140,40,0)');
          ctx.fillStyle = lg;
          ctx.beginPath();
          ctx.arc(lensX, lensY, lr, 0, Math.PI * 2);
          ctx.fill();
          // the thin beam it aims with, only while charging
          if (warming) {
            ctx.strokeStyle = 'rgba(255,200,110,0.20)';
            ctx.lineWidth = 1.2 * s;
            ctx.beginPath();
            ctx.moveTo(lensX + e.dir * artH * 0.06, lensY);
            ctx.lineTo(e.dir * artH * 1.6, lensY + 2);
            ctx.stroke();
          }
          // The lens glow ends here; the outer save (translate to the enemy)
          // stays open for the shadow below. Only ONE restore belongs here: a
          // second one unwound the world draw, and every frame after that was
          // painted at the shifted origin -- the left column of the screen went
          // black, the HUD moved, and the location card never appeared.
          ctx.restore();
          // A dim ground shadow tells the eye where it hangs above the deck.
          // No save here: this branch leaves the loop early, and the enemy's own
          // save (the translate above) has to be closed before the `continue`,
          // or the shadow's transform survives into the next frame.
          ctx.fillStyle = 'rgba(0,0,0,0.34)';
          ctx.beginPath();
          ctx.ellipse(-e.dir * 3 * s, 15 * s, 9 * s, 2.2 * s, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          continue;
        }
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
        // Shield bearer: the plate is on his facing side, which is exactly the
        // side bullets bounce off. Illustrated since v3.7.2 -- the old body was
        // a rounded rectangle with a plate stuck to it, which the player
        // correctly called a fridge. The frame follows his state, not a clock:
        // the braced pose (2) is the tell that shooting him in the face is
        // pointless right now.
        const art = window.RunnerArt;
        const w = e.w * s;
        const h = e.h * s;
        const artH = ((art && art.ENEMY_SHEETS && art.ENEMY_SHEETS.shielder &&
          art.ENEMY_SHEETS.shielder.size) || 62) * s;
        const frame = e.hurtFlash > 0 ? 3 : (e.braced ? 2 : (Math.abs(e.vx) > 4 ? 1 : 0));
        const drawn = art && art.enemyReady && art.enemyReady('shielder') &&
          art.drawEnemy(ctx, 'shielder', time * 60, 0, h * 0.5 - artH * 0.5, artH, e.dir < 0, 1, frame);
        if (!drawn) {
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
        }
      } else if (e.type === 'hound') {
        // Hunting drone: low, long, with a slicing wake. It reads as a blade
        // with an engine -- its silhouette was always an arrowhead, so from
        // v3.7.2 it is drawn as one: an HK-Aerial plate (The Terminator) packed
        // into three frames. Cruise, lunge, and the frame it dies in.
        const art = window.RunnerArt;
        const w = e.w * s;
        const artH = ((art && art.ENEMY_SHEETS && art.ENEMY_SHEETS.hound &&
          art.ENEMY_SHEETS.hound.size) || 30) * s;
        const frame = e.hurtFlash > 0 ? 2 : (e.lunge > 0 ? 1 : 0);
        const drawn = art && art.enemyReady && art.enemyReady('hound') &&
          art.drawEnemy(ctx, 'hound', time * 60, 0, 0, artH, e.dir > 0, 1, frame);
        if (!drawn) {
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
        }
      } else if (e.type === 'drone') {
        // The red flyer: a camera-sentry with a rotor ring. The frame is the
        // state, like the hunter -- spinning on its beat, a red scan cone while
        // it is winding up, the eye blazing as it fires, wrecked when hit.
        const art = window.RunnerArt;
        const sheet = art && art.ENEMY_SHEETS && art.ENEMY_SHEETS.drone;
        const artH = ((sheet && sheet.size) || 54) * s;
        const firing = e.hurtFlash > 0;
        const warming = e.telegraph > 0;
        const frame = firing ? 3 : (e.fired > 0 ? 2 : (warming ? 1 : 0));
        const float = Math.sin(time * 2.6 + (e.phase || 0)) * 2.2 * s;
        // it hangs, so it lights the deck under itself: red, because everything
        // about it is a warning
        if (art && art.enemyReady && art.enemyReady('drone')) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const gg = ctx.createRadialGradient(0, float, 2, 0, float, artH * 0.7);
          gg.addColorStop(0, 'rgba(255,80,80,' + (warming ? 0.24 : 0.12) + ')');
          gg.addColorStop(1, 'rgba(255,60,60,0)');
          ctx.fillStyle = gg;
          ctx.beginPath(); ctx.arc(0, float, artH * 0.7, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        const drawn = art && art.drawEnemy && art.enemyReady && art.enemyReady('drone') &&
          art.drawEnemy(ctx, 'drone', time * 60, 0, float, artH, e.dir < 0, 1, frame);
        if (drawn) {
          // The eye is the read, drawn over the sprite so the tell can change
          // without another sheet. It sits where the sheet puts the lens.
          const lensX = e.dir * artH * 0.19;
          const lensY = float - artH * 0.02;
          const heat = firing ? 0 : (e.fired > 0 ? 0.95 : (warming ? 0.8 : 0.4));
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const lr = artH * (0.10 + 0.09 * heat) * (warming ? 0.8 + 0.2 * Math.sin(time * 24) : 1);
          const lg = ctx.createRadialGradient(lensX, lensY, 1, lensX, lensY, lr);
          lg.addColorStop(0, 'rgba(255,220,210,' + (0.7 * heat).toFixed(2) + ')');
          lg.addColorStop(0.4, 'rgba(255,70,70,' + (0.45 * heat).toFixed(2) + ')');
          lg.addColorStop(1, 'rgba(255,40,40,0)');
          ctx.fillStyle = lg;
          ctx.beginPath(); ctx.arc(lensX, lensY, lr, 0, Math.PI * 2); ctx.fill();
          if (warming) {
            // a short red scan cone, the same shape the sheet draws, so the
            // telegraph survives even on a frame that has no cone of its own
            ctx.globalAlpha = 0.16 + 0.10 * Math.sin(time * 14);
            ctx.fillStyle = '#ff4d5a';
            ctx.beginPath();
            ctx.moveTo(lensX + e.dir * artH * 0.08, lensY);
            ctx.lineTo(e.dir * artH * 1.6, lensY - artH * 0.34);
            ctx.lineTo(e.dir * artH * 1.6, lensY + artH * 0.34);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
          // The drone branch leaves the loop early, so the enemy's own save
          // (the translate above) is closed here, not by the shared bottom line.
          ctx.restore();
          continue;
        }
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
      } else {
        // Anything else still falls back to the old token. There is nothing left
        // that reaches this line today, but a new enemy type must not be drawn as
        // nothing at all while its art is being made.
        ctx.fillStyle = '#14251a';
        ctx.strokeStyle = '#ff4d5a';
        ctx.lineWidth = 1.5 * s;
        ctx.beginPath();
        ctx.ellipse(0, 0, e.w * s / 2, e.h * s / 2, 0, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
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
    // The ring from a pickup: it expands out of the runner and fades. Cheap,
    // and it is the cue that says "you took it" even when the number is off
    // screen or he is moving fast.
    for (let i = 0; i < pickupFx.length; i++) {
      const f = pickupFx[i];
      const t = 1 - f.life / f.max;
      const p = worldToScreen(f.x, f.y);
      const r = (f.big ? 46 : 30) * scale * (0.35 + t * 1.25);
      ctx.globalAlpha = Math.max(0, 1 - t) * 0.85;
      ctx.strokeStyle = f.color;
      ctx.lineWidth = Math.max(1, (f.big ? 3 : 2) * scale * (1 - t * 0.6));
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r, r * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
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
    // The bottom of a touch screen belongs to the thumbs: the stick lives in the
    // lower-left corner, which is exactly where the chip sits. On a phone it was
    // already hidden; on a tablet it now is too. The opening card introduces him
    // everywhere, and he is on the screen anyway.
    if (touch.enabled) return false;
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
    if (!ok) {
      // Same rule as the cards: if the bust has not decoded yet, the runner
      // stands in his own frame rather than leaving an empty chip.
      const standH = chipH * 0.9;
      const drew = window.RunnerArt && window.RunnerArt.draw &&
        window.RunnerArt.draw(ctx, 'idle', time * 60, x + chipW / 2,
          y + chipH * 0.46, standH, standH, false, 1, null);
      if (!drew) { ctx.restore(); return false; }
    }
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
    // A phone held sideways has ~390 px of height and two thumbs on the bottom
    // third of it. The HUD there is two short columns hugging the corners: the
    // counters collapse to one glyph line, the record line goes, and the
    // weapon chip moves into the top-right column where there is room. What
    // stays is what a runner reads mid-jump: HP, focus, gun, ammo, score.
    const compact = ch < 470;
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
      // The second line names the air of the place, never a second gas: one gas
      // per chapter, and this chapter is NEON.
      text(sec.air || sec.name, cw / 2, ch * 0.19 + 31, 9, '#9ce6b8', 'center', 700);
      ctx.restore();
    }
    // The duel, in the one place a player already looks for state: the top of the
    // screen. A boss fight used to be announced only by a floating name next to
    // his body, which scrolls away the moment he dashes -- so "he arrived" and
    // "why can I not move on" had no shared answer on screen.
    const showDuel = agentFight && agentFight.agent && agentFight.agent.alive &&
      (!god || (player.x > agentFight.from - 40 && player.x < agentFight.to + 40));
    if (showDuel) {
      const ag = agentFight.agent;
      const bw = Math.min(cw * 0.46, compact ? 260 : 340);
      const by = top + 4;
      const bx = cw / 2 - bw / 2;
      ctx.save();
      ctx.fillStyle = 'rgba(3,8,5,0.82)';
      ctx.strokeStyle = 'rgba(255,184,77,0.55)';
      ctx.lineWidth = 1.1;
      roundRect(bx, by, bw, compact ? 26 : 32, 4);
      ctx.fill();
      ctx.stroke();
      const label = fightLabel(ag);
      text(label, bx + 8, by + (compact ? 9 : 11), compact ? 8 : 9, ag.boss ? '#ff8e3c' : '#ffb84d', 'left', 800);
      text(god ? 'ЛОК СНЯТ · GOD' : 'ДВЕРЬ ЗАПЕРТА', bx + bw - 8, by + (compact ? 9 : 11),
        compact ? 7 : 8, god ? '#39ff88' : '#cfe9d8', 'right', 700);
      const frac = Math.max(0, ag.hp / ag.maxHp);
      ctx.fillStyle = 'rgba(255,184,77,0.14)';
      ctx.fillRect(bx + 8, by + (compact ? 17 : 20), bw - 16, compact ? 5 : 6);
      ctx.fillStyle = ag.state === 'recover' ? '#ffe2a8' : '#ffb84d';
      ctx.shadowColor = '#ffb84d';
      ctx.shadowBlur = 8;
      ctx.fillRect(bx + 8, by + (compact ? 17 : 20), (bw - 16) * frac, compact ? 5 : 6);
      ctx.restore();
    }
    // Tiny scrolling ASCII uplink line under the track name (suppressed while
    // the boat countdown box uses the same slot).
    if (!(boat && boat.left > 0)) {
      const uplink = '[' + asciiLine(Math.floor(time * 2) + (track.index + 1) * 31, 8) + '] NODE-' + String(currentSector().id).toUpperCase() + ' :: LINK OK';
      text(uplink, cw - pad, top + 90, 8, 'rgba(57,255,136,0.6)', 'right', 400);
    }

    bar(pad, top + 16, 150, 13, player.hp / player.maxHp, '#ff4d5a', 'HP');
    bar(pad, top + 48, 150, 10, player.focus / player.maxFocus, '#38e8ff', 'ФОКУС');
    drawWeaponChip(pad, top + 62, 150);
    // The tail: three marks, filled by noise. It sits under the gun because it
    // is the price of the gun, and it is the only HUD element that ever moves
    // on its own.
    const tailY = top + 88;
    text('ХВОСТ', pad, tailY, 8, tail > 0 ? '#ffb84d' : '#4f7460', 'left', 800);
    for (let i = 0; i < TAIL_MAX; i++) {
      const filled = i < tail;
      ctx.fillStyle = filled ? '#ffb84d' : 'rgba(255,184,77,0.16)';
      if (i === TAIL_MAX - 1 && tail >= TAIL_MAX) ctx.fillStyle = '#ff4d5a';
      ctx.fillRect(pad + 44 + i * 11, tailY - 4, 8, 7);
    }
    if (compact) {
      // one line for the three counters, with the score, at the top of the
      // column: in landscape the lower half belongs to the road and the thumbs
      text('СЧЁТ ' + score, pad, top + 100, 12, '#d7f5e1', 'left', 800);
      ctx.save();
      if (scorePop > 0.02) ctx.translate(0, -scorePop * 2);
      text('₵' + coins + ' ◆' + gems + ' ✚' + echoes + '  ' + taken + '/' + takenTotal,
        pad, top + 115, 10, '#ffb84d', 'left', 700);
      ctx.restore();
      if (god) {
        const gy = top + 130;
        ctx.fillStyle = 'rgba(57,255,136,0.12)';
        roundRect(pad, gy - 10, 112, 16, 3);
        ctx.fill();
        text('РЕЖИМ БОГА', pad + 6, gy, 8, '#39ff88', 'left', 800);
      }
      drawHudRight(compact);
      if (touch.enabled && state === 'playing' && !shop && !upgrade && !preamble) drawTouchControls();
      return;
    }
    text('СЧЁТ ' + score, pad, top + 108, 13, '#d7f5e1', 'left', 800);
    // The counters pop when something lands in them: a number that only ever
    // changes silently is a number nobody looks at.
    ctx.save();
    if (scorePop > 0.02) {
      ctx.translate(0, -scorePop * 2);
    }
    text('₵ ' + coins + '  ◆ ' + gems + '  ✚ ' + echoes, pad, top + 128, 12, '#ffb84d', 'left', 700);
    ctx.restore();
    // How much of the road has been picked up. The denominator is the point:
    // "12" alone says nothing, "12/34" is an unfinished job.
    text('СОБРАНО ' + taken + '/' + takenTotal, pad, top + 144, 9, taken >= takenTotal ? '#39ff88' : '#76a686', 'left', 700);
    text('РЕКОРД ' + Math.max(best, score) + (god ? '' : ''), pad, top + 160, 10, '#76a686', 'left', 700);
    // God mode says so, quietly, and it says the run does not count: a debug
    // switch that silently inflates the record is a bug, not a feature.
    if (god) {
      const gy = top + 176;
      ctx.fillStyle = 'rgba(57,255,136,0.12)';
      roundRect(pad, gy - 11, 128, 18, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(57,255,136,' + (0.35 + 0.35 * Math.abs(Math.sin(time * 3))).toFixed(2) + ')';
      ctx.lineWidth = 1;
      ctx.stroke();
      text('РЕЖИМ БОГА · IDDQD', pad + 7, gy, 8, '#39ff88', 'left', 800);
      text('рекорд не пишется', pad + 7, gy + 12, 7, '#5f8a70', 'left', 600);
    }

    drawHudRight(compact);

    if (touch.enabled && state === 'playing' && !shop && !upgrade && !preamble) drawTouchControls();
  }

  // The right-hand column of the HUD. Split out so the compact (landscape
  // phone) layout can draw it without repeating the whole HUD: same content,
  // same place, fewer lines.
  function drawHudRight(compact) {
    const pad = Math.max(14, cw * 0.025);
    const top = pad;
    const track = A.getTrackInfo();
    text(track.code + ' · ' + track.name, cw - pad, top + 10, 11, '#9ce6b8', 'right', 700);
    const sector = currentSector();
    text(sector.name, cw - pad, top + 28, 10, '#76a686', 'right', 700);
    // The track button and the checkpoint counter share the right column, so
    // the counter has to sit below the button instead of under it.
    text('УЧАСТОК ' + (levelIndex + 1) + '/' + W.LEVELS +
      ' · ЧЕКПОИНТ ' + (player.checkpoint + 1) + '/' + (level.checkpoints.length + 1),
      cw - pad, top + 76, 9, '#5f8a70', 'right', 700);

    // The boat: a schedule, not a boss bar. It goes red for the last stretch.
    if (boat && boat.left > 0) {
      const mm = Math.floor(boat.left / 60);
      const ss = Math.floor(boat.left % 60);
      const stamp = 'КАТЕР ' + mm + ':' + (ss < 10 ? '0' : '') + ss;
      const urgent = boat.left < CHASE_SECONDS;
      const col = urgent ? (Math.sin(time * 12) > 0 ? '#ff4d5a' : '#ffb84d') : '#ffb84d';
      // Under the checkpoint counter, never under the track button: that button
      // is drawn after this and would paint over the only clock in the game.
      // A dark plate behind the clock, because it lands over the ASCII uplink
      // line and the lift sign, and a countdown you have to look for is not a
      // countdown.
      const bw = 110;
      ctx.fillStyle = 'rgba(3,8,5,0.92)';
      roundRect(cw - pad - bw, top + 84, bw, urgent ? 42 : 30, 4);
      ctx.fill();
      ctx.strokeStyle = urgent ? 'rgba(255,77,90,0.7)' : 'rgba(255,184,77,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      text(stamp, cw - pad - 8, top + 99, 12, col, 'right', 800);
      ctx.fillStyle = 'rgba(255,184,77,0.22)';
      ctx.fillRect(cw - pad - bw + 8, top + 108, bw - 16, 2);
      ctx.fillStyle = urgent ? '#ff4d5a' : '#ffb84d';
      ctx.fillRect(cw - pad - bw + 8, top + 108, (bw - 16) * (boat.left / BOAT_SECONDS), 2);
      if (urgent) text('БЕГИ', cw - pad - 8, top + 118, 9, '#ff4d5a', 'right', 900);
    }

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
    const wideHud = cw >= 640 && !compact;
    // The line lives under the dial banner when there is one, or it prints over
    // it: "ДВЕРЬ ЗАПЕРТА" and "SHIFT+↓ — УКЛОНЕНИЕ" sharing a row read as one
    // broken sentence.
    const statusY = compact ? 0 : top + (wideHud ? (agentFight ? 44 : 20) : 156);
    if (compact) return;
    if (player.matrix) {
      text('◉ ЦИФРОВОЙ ФОКУС · 0.30×', cw / 2, statusY, wideHud ? 14 : 12, '#63f5d2', 'center', 900);
    } else if (player.dodge > 0) {
      text('◉ УКЛОНЕНИЕ · 0.16×', cw / 2, statusY, wideHud ? 14 : 12, '#38e8ff', 'center', 900);
    } else if (player.dodgeCooldown > 0) {
      text('УКЛОНЕНИЕ ' + player.dodgeCooldown.toFixed(1), cw / 2, statusY, wideHud ? 11 : 10, '#76a686', 'center', 700);
      // On a touch screen the stick and the buttons are on the screen already,
      // so this line is only for a keyboard or a mouse.
    } else if (player.focus >= 22 && !touch.enabled) {
      // A hint is only worth the pixels when the control is not on screen. On a
      // phone the stick and the labelled buttons ARE the instructions, and the
      // menu line said the same thing a second ago; a keyboard has nowhere else
      // to learn Shift+↓ from.
      text(cw >= 520 ? 'SHIFT+↓ / СВАЙП — УКЛОНЕНИЕ' : 'СВАЙП ↓ — УКЛОНЕНИЕ', cw / 2, statusY, wideHud ? 10 : 9, 'rgba(156,230,184,0.65)', 'center', 700);
    }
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

  // The thumb layout, built around the hands rather than the keyboard.
  //
  // Left: one floating stick in the lower-left quadrant -- no buttons to find,
  // the ring appears wherever the thumb lands. Right: a fat jump pad under the
  // thumb, fire just above the reach of it, and the two "special" verbs (focus
  // and dodge) tucked into the corner as small, clearly-labelled taps. Fire is
  // held, not tapped: the update loop repeats it at the weapon's own rate.
  //
  // Everything is lifted by the safe-area inset, and the corner buttons respect
  // the left/right insets too, so nothing hides under a home bar or a rounded
  // edge on a phone held in portrait.
  function touchLayout() {
    // Landscape is the cramped case: 390 px of height, and the bottom third is
    // under the thumbs. The radius follows the SHORT side there, not the width,
    // or a wide phone gets tablet-sized buttons stacked over the road.
    const shortSide = Math.min(cw, ch);
    const landscape = cw > ch;
    // 44 px is the smallest thing a thumb hits reliably; the portrait phone
    // lands at ~78 px across, which is the size of a real gamepad face button.
    const r = landscape
      ? Math.max(32, Math.min(46, shortSide * 0.115))
      : Math.max(38, Math.min(52, cw * 0.1));
    const pad = Math.max(16, safeInsetBottom + 12);
    const y = ch - r - pad;
    const jumpX = cw - r - Math.max(18, safeInsetRight + 10);
    const fireX = jumpX - r * 2.15;
    const cornerX = cw - Math.max(22, safeInsetRight + 14);
    return {
      r: r,
      y: y,
      jumpX: jumpX,
      fireX: fireX,
      fireY: y - r * 0.18,
      fireR: r * 0.9,
      // In landscape the two special verbs are ABOVE the jump pad in one row,
      // not stacked between the fire button and the HUD: stacked, they sat at
      // 200 px on a 390 px-tall screen, which is the middle of the play area.
      focusR: landscape ? r * 0.6 : r * 0.72,
      dodgeR: landscape ? r * 0.6 : r * 0.72,
      // In landscape the two small verbs sit in a row ABOVE the two big ones,
      // each over its own column: the thumb rolls up from jump to focus, from
      // fire to dodge, and never has to find a button between two others.
      dodgeX: landscape ? fireX : cornerX - r * 2.2,
      dodgeY: landscape ? y - r * 1.85 : y - r * 2.34,
      focusX: landscape ? jumpX : cornerX - r * 0.62,
      focusY: landscape ? y - r * 1.85 : y - r * 2.5,
      landscape: landscape,
      stickX: Math.max(20, safeInsetLeft + 16) + r * 1.15,
      stickY: y - r * 0.25
    };
  }

  function drawTouchControls() {
    const L = touchLayout();
    drawStick(L);
    buttonCircle('jump', '↑', L.jumpX, L.y, L.r, touch.jump);
    buttonCircle('fire', '●', L.fireX, L.fireY, L.fireR, touch.fire);
    buttonCircle('focus', '◈', L.focusX, L.focusY, L.focusR, touch.focus);
    buttonCircle('dodge', '⤨', L.dodgeX, L.dodgeY, L.dodgeR, touch.dodge);
  }

  // Base ring plus a knob that follows the finger. When the stick is idle the
  // ring sits in its home spot with the arrows showing what it does; when it is
  // held the ring jumps under the thumb, because that is where the thumb is.
  function drawStick(L) {
    const st = stick.active ? stick : { ox: L.stickX, oy: L.stickY, dx: 0, dy: 0 };
    const R = stick.active ? Math.max(52, L.r * 1.35) : L.r * 1.25;
    const kx = st.ox + st.dx * R * 0.62;
    const ky = st.oy + st.dy * R * 0.62;
    ctx.save();
    ctx.globalAlpha = stick.active ? 0.95 : 0.5;
    ctx.fillStyle = 'rgba(5,12,8,0.55)';
    ctx.strokeStyle = stick.active ? '#39ff88' : '#264833';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(st.ox, st.oy, R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // four marks, so the stick explains itself without text
    ctx.globalAlpha = stick.active ? 0.8 : 0.45;
    ctx.strokeStyle = '#9ce6b8';
    ctx.lineWidth = 2;
    const tick = R * 0.2;
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(st.ox + Math.cos(a) * (R - tick * 0.2), st.oy + Math.sin(a) * (R - tick * 0.2));
      ctx.lineTo(st.ox + Math.cos(a) * (R - tick), st.oy + Math.sin(a) * (R - tick));
      ctx.stroke();
    }
    ctx.globalAlpha = stick.active ? 1 : 0.7;
    ctx.fillStyle = stick.active ? 'rgba(57,255,136,0.45)' : 'rgba(57,255,136,0.22)';
    ctx.strokeStyle = stick.active ? '#39ff88' : '#3f7f5b';
    ctx.beginPath(); ctx.arc(kx, ky, R * 0.42, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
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
    const leftEdge = gearX + gearR * 1.12 + 10;
    const availW = Math.max(120, x + w - 14 - leftEdge);
    const titleX = leftEdge + availW / 2;
    const titleSize = Math.min(38, availW / 9.2);
    text('VAULT RUNNER II', titleX, y + h * 0.13, titleSize, '#39ff88', 'center', 900);
    // Gas naming for the chapters: VAULT RUNNER II · NEON
    text('NEON PROTOCOL', titleX, y + h * 0.13 + Math.min(32, titleSize * 0.85), Math.min(19, titleSize * 0.55), '#ffb84d', 'center', 800);
    text('2.5D ПЛАТФОРМЕР · ЦИФРОВОЙ ФОКУС', cx, y + h * 0.29, Math.min(11, w * 0.027), '#76a686', 'center', 700);


    // Same game, two sets of hands: a phone shows what its two thumbs hold, a
    // keyboard shows keys. Listing WASD on a device with no keyboard is a menu
    // that describes a different build.
    const lines = touch.enabled
      ? [
        ['⇦ ДЖОЙСТИК', 'БЕГ · ВПРАВО И ВЛЕВО'],
        ['↓ ПО ДЖОЙСТИКУ', 'ПОДКАТ'],
        ['↑ ПРЫЖОК', 'ДВОЙНОЙ, ДЕРЖИ ДЛЯ ВЫСОТЫ'],
        ['⤨ УКЛОНЕНИЕ', 'MATRIX, 0.16×'],
        ['● ОГОНЬ', 'ДЕРЖИ — СТРЕЛЯЕТ САМО']
      ]
      : [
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
    const w = Math.min(cw - 32, 480);
    const h = Math.min(ch - 40, 430);
    const x = (cw - w) / 2;
    const y = (ch - h) / 2;
    panel(x, y, w, h);
    const cx = cw / 2;
    // What he left on the quay. The seat was his; this is the bill for it, and
    // it is the last thing the run says.
    const left = loadout && loadout.done ? loadout.done : { bodies: 0, credits: 0, weapon: 'blaster', loot: taken };
    text('НА БОРТУ', cx, y + h * 0.13, Math.min(24, w * 0.055), '#39ff88', 'center', 900);
    text('«ПРОРЫВ» отошёл от причала', cx, y + h * 0.195, 10, '#76a686', 'center', 700);
    text('С НИМ: ПИСТОЛЕТ, АПТЕЧКА', cx, y + h * 0.26, 11, '#d7f5e1', 'center', 800);
    // Only what he actually had: a list of zeroes is not a bill.
    const gave = [];
    if (left.bodies > 0) gave.push('ТЕЛА ' + left.bodies);
    if (left.credits > 0) gave.push('₵ ' + left.credits);
    if (left.weapon && left.weapon !== 'blaster') {
      gave.push(left.weapon === 'shotgun' ? 'ДРОБОВИК' : 'РЕЛЬСА');
    }
    if (left.loot > 0) gave.push('ЛУТ ' + left.loot);
    text('ОСТАЛОСЬ НА ПРИЧАЛЕ:', cx, y + h * 0.325, 9, '#76a686', 'center', 700);
    text(gave.length ? gave.join(' · ') : 'НИЧЕГО, КРОМЕ ДОРОГИ', cx, y + h * 0.365, 10, '#9ce6b8', 'center', 600);
    text(String(score), cx, y + h * 0.45, Math.min(46, w * 0.11), '#d7f5e1', 'center', 900);
    text('ВРЕМЯ ' + levelTime.toFixed(1) + ' с', cx, y + h * 0.545, 12, '#9ce6b8', 'center', 700);
    text(newBest ? '★ НОВЫЙ РЕКОРД ★' : 'РЕКОРД  ' + best, cx, y + h * 0.615, 13, newBest ? '#ffb84d' : '#76a686', 'center', 800);
    const bw = w * 0.68;
    drawButton('restart', 'ПРОЙТИ СНОВА', cx - bw / 2, y + h * 0.71, bw, Math.max(44, h * 0.12), true);
    drawButton('menu', 'В МЕНЮ', cx - bw / 2, y + h * 0.855, bw, Math.max(36, h * 0.09), false);
  }

  // The boat left. This is not "you died": the run happened, the score counts,
  // the port simply keeps its schedule.
  function drawLost() {
    ctx.fillStyle = 'rgba(2,6,4,0.78)';
    ctx.fillRect(0, 0, cw, ch);
    const w = Math.min(cw - 32, 460);
    const h = Math.min(ch - 40, 420);
    const x = (cw - w) / 2;
    const y = (ch - h) / 2;
    panel(x, y, w, h);
    const cx = cw / 2;
    text('КАТЕР УШЁЛ', cx, y + h * 0.12, Math.min(24, w * 0.058), '#ffb84d', 'center', 900);
    text('23:40 · ПРИЧАЛ ЗАКРЫТ', cx, y + h * 0.2, 10, '#76a686', 'center', 800);
    text(String(score), cx, y + h * 0.34, Math.min(44, w * 0.11), '#d7f5e1', 'center', 900);
    text(newBest ? '★ НОВЫЙ РЕКОРД ★' : 'РЕКОРД  ' + best, cx, y + h * 0.44, 12, newBest ? '#ffb84d' : '#76a686', 'center', 800);
    // the honest line: the schedule did not care how far you got
    text('Он ушёл по расписанию.', cx, y + h * 0.53, 11, '#9ce6b8', 'center', 700);
    text('Джон остался на причале.', cx, y + h * 0.59, 11, '#9ce6b8', 'center', 700);
    const bw = w * 0.68;
    drawButton('restart', 'ЕЩЁ ЗАБЕГ', cx - bw / 2, y + h * 0.69, bw, Math.max(44, h * 0.12), true);
    drawButton('menu', 'В МЕНЮ', cx - bw / 2, y + h * 0.85, bw, Math.max(34, h * 0.09), false);
  }

  // The one choice. Two buttons, no timer on the panel itself -- the boat clock
  // is still ticking in the HUD behind it, which is the whole pressure.
  // The dispensary at a checkpoint. It is deliberately a *panel*, not a world
  // object: the run stops for it, so buying is a decision instead of a reflex
  // on the way past. Prices climb with each purchase from the same machine.
  function drawShop() {
    ctx.fillStyle = 'rgba(2,6,4,0.72)';
    ctx.fillRect(0, 0, cw, ch);
    const w = Math.min(cw - 32, 460);
    const rowH = 44;
    const h = Math.min(ch - 40, 176 + rowH * SHOP_ITEMS.length);
    const x = (cw - w) / 2;
    const y = (ch - h) / 2;
    panel(x, y, w, h);
    const cx = cw / 2;
    text('АВТОМАТ · ЧЕКПОИНТ', cx, y + 30, 11, '#ffb84d', 'center', 800);
    // Where you are on the road: a shop is also the moment the run takes stock.
    text('СЕКТОР ' + (preamble ? preamble.idx + 1 : lastSectorIdx + 1) + ' · ' +
      (taken + '/' + takenTotal + ' СОБРАНО'), cx, y + 112, 8, '#76a686', 'center', 700);
    text('₵ ' + coins, cx, y + 62, 26, '#e6eee9', 'center', 900);
    text('кредиты за подбор', cx, y + 80, 9, '#76a686', 'center', 600);
    for (let i = 0; i < SHOP_ITEMS.length; i++) {
      const it = SHOP_ITEMS[i];
      const price = shopPrice(it);
      const ry = y + 124 + i * rowH;
      const afford = coins >= price;
      buttons.push({ id: 'shop:' + it.id, x: x + 14, y: ry, w: w - 28, h: rowH - 8 });
      ctx.save();
      ctx.fillStyle = afford ? 'rgba(10,26,17,0.92)' : 'rgba(8,12,10,0.7)';
      ctx.strokeStyle = afford ? it.color : 'rgba(38,72,51,0.8)';
      ctx.lineWidth = 1.4;
      roundRect(x + 14, ry, w - 28, rowH - 8, 5);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      text(it.name, x + 28, ry + 16, 13, afford ? it.color : '#4a6a55', 'left', 800);
      text(it.desc, x + 28, ry + 30, 9, afford ? '#9ce6b8' : '#3d5a47', 'left', 600);
      text('₵ ' + price, x + w - 28, ry + 22, 13, afford ? '#e6eee9' : '#4a6a55', 'right', 800);
    }
    const closeY = y + h - 40;
    drawButton('shop:close', 'ЗАКРЫТЬ · E', cx - (w - 48) / 2, closeY, w - 48, Math.max(32, 34), false);
    text('1–4 — купить · E / ESC — уйти', cx, y + h + 16, 9, '#76a686', 'center', 700);
  }

  // The yard between levels: what the truck is carrying, what is for sale, and
  // one button that drives on. It is a shop, not a scoreboard -- the numbers are
  // there because they are what the next level will cost.
  function drawUpgrade() {
    if (!upgrade) return;
    ctx.fillStyle = 'rgba(2,6,4,0.78)';
    ctx.fillRect(0, 0, cw, ch);
    const w = Math.min(cw - 28, 520);
    const rowH = 54;
    // Room for the rows, then the button, then the legend UNDER it: the legend
    // used to sit on the button's own label.
    const h = Math.min(ch - 24, 120 + rowH * UPGRADE_ITEMS.length + 122);
    const x = (cw - w) / 2;
    const y = (ch - h) / 2;
    const cx = cw / 2;
    const accent = (SECTORS[levelIndex] || SECTORS[0]).accent;
    panel(x, y, w, h);
    text('МАСТЕРСКАЯ · УРОВЕНЬ ' + (levelIndex + 1) + '/' + W.LEVELS, cx, y + 28, 11, accent, 'center', 900);
    text('ГРУЗОВИК ЖДЁТ · СЛЕДУЮЩИЙ УЧАСТОК ЖЁСТЧЕ', cx, y + 46, 8, '#76a686', 'center', 700);
    // What he is carrying: the three numbers a level can take away from him.
    const stat = 'ТЕЛА ' + echoes + ' · HP ' + player.hp + '/' + player.maxHp + ' · ФОКУС ' + Math.round(player.focus);
    text(stat, cx, y + 68, 9, '#9ce6b8', 'center', 700);
    text('₵ ' + coins, cx, y + 98, 28, '#e6eee9', 'center', 900);
    for (let i = 0; i < UPGRADE_ITEMS.length; i++) {
      const it = UPGRADE_ITEMS[i];
      const price = upgradePrice(it);
      const full = upgradeFull(it);
      const ry = y + 120 + i * rowH;
      const afford = !full && coins >= price;
      buttons.push({ id: 'yard:' + it.id, x: x + 14, y: ry, w: w - 28, h: rowH - 10 });
      ctx.save();
      ctx.fillStyle = afford ? 'rgba(10,26,17,0.94)' : 'rgba(8,12,10,0.72)';
      ctx.strokeStyle = full ? 'rgba(57,255,136,0.5)' : (afford ? it.color : 'rgba(38,72,51,0.8)');
      ctx.lineWidth = 1.4;
      roundRect(x + 14, ry, w - 28, rowH - 10, 5);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      text(it.name, x + 30, ry + 18, 13, full ? '#39ff88' : (afford ? it.color : '#4a6a55'), 'left', 800);
      text(it.desc, x + 30, ry + 34, 9, full ? '#76a686' : (afford ? '#9ce6b8' : '#3d5a47'), 'left', 600);
      text(full ? 'ЕСТЬ' : '₵ ' + price, x + w - 30, ry + 24, full ? 10 : 13,
        full ? '#39ff88' : (afford ? '#e6eee9' : '#4a6a55'), 'right', 800);
    }
    const by = y + h - 66;
    const bw = w - 48;
    drawButton('yard:go', levelIndex >= W.LEVELS - 2 ? 'К ПОСЛЕДНЕМУ УЧАСТКУ' : 'ДАЛЬШЕ', cx - bw / 2, by, bw, Math.max(34, 40), true);
    text('1–3 — купить · E / ENTER — ехать', cx, y + h - 16, 9, '#76a686', 'center', 700);
  }

  // The loading. Not a question and not a menu: a manifest of what fits and what
  // does not. Two rows are in the boat, four stay on the quay, and the one button
  // is the moment he steps aboard. The live numbers are the run's own, so the
  // scene says what this particular run is giving up.
  function drawLoadout() {
    if (!loadout) return;
    ctx.fillStyle = 'rgba(2,6,4,0.8)';
    ctx.fillRect(0, 0, cw, ch);
    const w = Math.min(cw - 26, 540);
    const rows = loadout.rows || [];
    const rowH = Math.min(40, Math.max(28, Math.floor((ch - 156) / Math.max(1, rows.length))));
    // The panel is exactly as tall as the manifest: rows, the button, its one
    // line of help. It used to leave a third of the panel empty at the bottom.
    const h = Math.min(ch - 20, 82 + rowH * rows.length + 8 + 40 + 30);
    const x = (cw - w) / 2;
    const y = (ch - h) / 2;
    const cx = cw / 2;
    panel(x, y, w, h);
    text('НА БОРТУ МЕСТА НА ОДНОГО', cx, y + 26, Math.min(15, w * 0.036), '#ffb84d', 'center', 900);
    text('«ПРОРЫВ» уходит по расписанию · ' +
      Math.max(0, Math.floor(boat ? boat.left : 0)) + ' с', cx, y + 46, 9, '#76a686', 'center', 700);
    text('В ЛОДКУ: ПИСТОЛЕТ, АПТЕЧКА', cx, y + 64, 9, '#39ff88', 'center', 800);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const ry = y + 82 + i * rowH;
      const col = r.take ? '#39ff88' : '#7a5a3a';
      ctx.save();
      ctx.fillStyle = r.take ? 'rgba(10,26,17,0.92)' : 'rgba(14,10,7,0.85)';
      ctx.strokeStyle = r.take ? 'rgba(57,255,136,0.55)' : 'rgba(120,86,52,0.6)';
      ctx.lineWidth = 1.3;
      roundRect(x + 14, ry, w - 28, rowH - 8, 5);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      text(r.take ? '✓' : '✕', x + 30, ry + 16, 12, col, 'left', 900);
      text(r.name, x + 52, ry + 13, 12, r.take ? '#d7f5e1' : '#c0a184', 'left', 800);
      text(r.note, x + 52, ry + 26, 8, r.take ? '#76a686' : '#8a6f56', 'left', 600);
      text(r.take ? 'В ЛОДКУ' : 'НА ПРИЧАЛЕ', x + w - 28, ry + 16, 8, col, 'right', 800);
    }
    const bw = w - 48;
    const by = y + 82 + rowH * rows.length + 8;
    drawButton('board', 'СТУПИТЬ НА БОРТ', cx - bw / 2, by, bw, Math.max(34, 38), true);
    text('E / ENTER — отдать лишнее и уйти', cx, by + Math.max(34, 38) + 12, 8, '#76a686', 'center', 700);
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
    // The one place god mode is written down. Not in the menu, not in the HUD of
    // a normal run: a cheat that advertises itself stops being a test tool.
    text(god ? 'IDDQD — РЕЖИМ БОГА ВКЛ' : 'набери iddqd — режим бога',
      cx, y + h + 28, god ? 9 : 8, god ? '#39ff88' : 'rgba(118,166,134,0.45)', 'center', god ? 800 : 600);
  }

  // The invulnerability read, drawn UNDER the hero: a green shield halo and a
  // ring of ticks that breathe with the blink. It says "he cannot be hit" in the
  // place the player is already looking -- around the body -- instead of taking
  // the body away and hoping they notice the empty space.
  function drawGraceAura(blink, grace) {
    if (!grace || !player) return;
    const p = worldToScreen(player.x, player.y);
    const s = scale;
    const pulse = 0.5 + 0.5 * Math.sin(time * 9);
    const r = (26 + 2.5 * pulse) * s;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(p.x, p.y - 8 * s, 2, p.x, p.y - 8 * s, r * 1.8);
    g.addColorStop(0, 'rgba(57,255,136,' + (blink ? 0.26 : 0.16) + ')');
    g.addColorStop(0.55, 'rgba(57,255,136,0.07)');
    g.addColorStop(1, 'rgba(57,255,136,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 8 * s, r * 1.8, 0, Math.PI * 2);
    ctx.fill();
    // The ring itself turns, so grace is a state you can read at a glance even
    // while the body is mid-flash.
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = blink ? 0.55 : 0.3;
    ctx.strokeStyle = '#39ff88';
    ctx.lineWidth = 1.3 * s;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + player.h * 0.5 * s, 22 * s, 7 * s, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    if (camera.shake > 0) {
      ctx.translate((Math.random() - 0.5) * camera.shake, (Math.random() - 0.5) * camera.shake);
    }
    buttons = [];
    drawBackground();
    drawDusk();

    // World drawing uses worldToScreen() projection (no extra transform).
    drawSigns();
    drawBeacons();
    drawTiles();
    drawYard();
    drawPort();
    drawWreck();
    drawCrates();
    drawCheckpoints();
    drawCollectibles();
    drawCameo();
    drawArenaWall();
    drawEnemies();
    for (let i = 0; i < afterimages.length; i++) {
      const a = afterimages[i];
      ctx.save();
      ctx.globalAlpha = Math.max(0, a.life / a.max) * 0.5;
      drawRunner(a.x, a.y, a.dir, a.ducking, a.strength || 0.55, true, 0, a.tint);
      ctx.restore();
    }
    if (state !== 'menu' && player) {
      // God mode is visible on the body itself: a slow green halo under the
      // runner. It cannot be faked by the invulnerability blink, which is fast
      // and white.
      if (god) {
        const gp = worldToScreen(player.x, player.y);
        const r = (30 + 4 * Math.sin(time * 2.2)) * scale;
        const gr = ctx.createRadialGradient(gp.x, gp.y - 6 * scale, 2, gp.x, gp.y - 6 * scale, r);
        gr.addColorStop(0, 'rgba(57,255,136,0.16)');
        gr.addColorStop(0.6, 'rgba(57,255,136,0.07)');
        gr.addColorStop(1, 'rgba(57,255,136,0)');
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(gp.x, gp.y - 6 * scale, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Invulnerability is shown as a rim, not as a vanishing act. The old blink
      // dropped the runner to 35% opacity for the whole grace window -- at spawn,
      // after a spare body, after a fall rescue and for 2+ seconds after every
      // sector card -- so on a dark road he was simply gone. A player reads
      // "I am safe" from the glow around the body, never from the body itself
      // disappearing.
      const grace = player.invuln > 0;
      const blink = grace && Math.floor(player.invuln * 14) % 2 === 0;
      drawGraceAura(blink, grace);
      const lean = player.dodge > 0 ? -0.42 * Math.sin((0.34 - player.dodge) / 0.34 * Math.PI) : 0;
      // Even at the darkest beat of the flash the hero stays readable: 0.9 is a
      // shimmer, 0.35 was an invisibility cloak.
      drawRunner(player.x, player.y, player.dir, player.ducking, grace ? (blink ? 0.9 : 1) : 1, false, lean);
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
    // The damage flash belongs to the WORLD, not to the screen: it is the light
    // of the hit, so it goes under the HUD and under every panel. Drawn last it
    // washed the shop red -- and because the yard freezes the clock, the wash
    // never faded while the panel was open, which is how a red shop with an
    // unreadable button happened.
    if (camera.flash > 0) {
      ctx.fillStyle = 'rgba(255,77,90,' + (camera.flash * 0.45) + ')';
      ctx.fillRect(0, 0, cw, ch);
    }
    ctx.restore();

    if (state === 'playing' && !preamble && legendTime < LEGEND_SECONDS) {
      const a = legendAlpha();
      if (a > 0.01) drawLegendCard(a, cw / 2, ch * 0.42);
    }

    if (state !== 'menu') {
      drawHUD();
      if (state === 'playing' && !preamble && legendTime >= LEGEND_SECONDS) drawHeroChip();
    }
    // The location card goes over everything, HUD and hero chip included: it is
    // a moment, and a moment that the score line cuts in half is not one.
    if (state === 'playing' && preamble) {
      const fadeIn = Math.min(1, preamble.t / 0.28);
      const fadeOut = Math.min(1, Math.max(0, (PRE_SECONDS - preamble.t) / 0.45));
      const a = Math.min(fadeIn, fadeOut);
      if (a > 0.01) drawPreambleCard(a);
    }
    if (state === 'menu') drawMenu();
    else if (state === 'gameover') drawGameOver();
    else if (state === 'won') drawWon();
    else if (state === 'lost') drawLost();
    else if (state === 'loadout') drawLoadout();
    if (shop && state === 'playing') drawShop();
    if (upgrade && state === 'playing') drawUpgrade();
    else if (state === 'paused') drawPaused();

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
    if (id === 'yard:go') { leaveYard(); return; }
    if (id.indexOf('yard:') === 0) { buyUpgrade(id.slice(5)); return; }
    if (id === 'shop:close') { closeShop(); return; }
    if (id.indexOf('shop:') === 0) { buy(id.slice(5)); return; }
    if (id === 'left' || id === 'right' || id === 'jump' || id === 'fire' || id === 'focus' || id === 'dodge') return;
    A.click();
    if (id === 'board') { loadUp(); return; }
    if (id === 'start' || id === 'restart') startGame();
    else if (id === 'resume') togglePause();
    else if (id === 'menu') goMenu();
  }

  function onPointerDown(e) {
    e.preventDefault();
    A.unlock();
    const p = point(e);
    if (state === 'playing' && preamble) {
      endPreamble(player);
      return;
    }
    const id = hitButton(p);
    if (state === 'playing' && (shop || upgrade)) {
      if (id && (id.indexOf('shop:') === 0 || id.indexOf('yard:') === 0)) {
        activate(id);
      }
      return;
    }
    if (id) {
      if (id === 'left' || id === 'right' || id === 'jump' || id === 'fire' ||
          id === 'focus' || id === 'dodge' || id === 'down') {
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
    // No button under the finger: if it landed on the left third of the screen
    // while running, it is a thumb looking for the stick. The ring jumps there
    // and the drag starts from that point -- nothing to aim at, nothing to
    // learn, and the same finger can keep pulling right for the whole sector.
    if (state === 'playing' && touch.enabled && !stick.active && p.x < cw * 0.42) {
      stick.id = e.pointerId;
      stick.active = true;
      stick.ox = p.x;
      stick.oy = p.y;
      stick.dx = 0;
      stick.dy = 0;
      stick.r = Math.max(52, cw * 0.13);
      syncTouch();
      return;
    }
    if (state === 'playing') fire();
  }

  function onPointerMove(e) {
    if (!stick.active || stick.id !== e.pointerId) return;
    e.preventDefault();
    const p = point(e);
    const R = stick.r;
    let dx = (p.x - stick.ox) / R;
    let dy = (p.y - stick.oy) / R;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    stick.dx = dx;
    stick.dy = dy;
    syncTouch();
  }

  function onPointerUp(e) {
    e.preventDefault();
    if (stick.active && stick.id === e.pointerId) {
      stick.active = false;
      stick.id = null;
      stick.dx = 0;
      stick.dy = 0;
      syncTouch();
      return;
    }
    const wasFocus = activePointers.get(e.pointerId) === 'focus';
    const wasJump = activePointers.get(e.pointerId) === 'jump';
    activePointers.delete(e.pointerId);
    syncTouch();
    // Letting go of jump cuts the climb, exactly like letting go of Space. A
    // tap gets a small hop, a hold gets the full height, and the double jump is
    // still a second press -- the keyboard's rule, finally on the glass too.
    if (wasJump && player && player.vy < -260) player.vy *= 0.5;
    if (wasFocus && !touch.focus) matrixOff();
  }

  function onKeyDown(e) {
    const c = e.code;
    keys[c] = true;
    // The god word is typed, so it is read from e.key: it survives keyboard
    // layout, and it never fires from a bare modifier or a held repeat.
    if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) typeGodLetter(e.key);
    if (c === 'ArrowLeft' || c === 'ArrowRight' || c === 'ArrowUp' || c === 'ArrowDown' || c === 'Space') e.preventDefault();
    // The dispensary owns the input while it is open: numbers buy, E/ESC/Enter
    // leave, and nothing leaks through to the runner underneath.
    // The yard owns the input the way the dispensary does: numbers buy, E/Enter
    // drive on. Nothing may leak through to a runner standing in a finished level.
    // The loading owns the input too: it is a scene, not a prompt, and there is
    // one way out of it.
    if (state === 'loadout') {
      if (c === 'KeyE' || c === 'Enter' || c === 'Space') { loadUp(); return; }
      return;
    }
    if (upgrade) {
      if (c === 'KeyE' || c === 'Enter') { leaveYard(); return; }
      const n = /^Digit([1-4])$/.exec(c) || /^Numpad([1-4])$/.exec(c);
      if (n && UPGRADE_ITEMS[Number(n[1]) - 1]) { buyUpgrade(UPGRADE_ITEMS[Number(n[1]) - 1].id); return; }
      return;
    }
    if (shop) {
      if (c === 'KeyE' || c === 'Escape' || c === 'Enter' || c === 'KeyP') { closeShop(); return; }
      const n = /^Digit([1-4])$/.exec(c) || /^Numpad([1-4])$/.exec(c);
      if (n) { buy(SHOP_ITEMS[Number(n[1]) - 1].id); return; }
      return;
    }
    if (c === 'KeyE' && state === 'playing' && shopCp) { openShop(); return; }
    if (c === 'Enter') {
      if (preamble) { endPreamble(player); return; }
      if (state === 'menu' || state === 'gameover' || state === 'won' || state === 'lost') startGame();
      else if (state === 'paused') togglePause();
    }
    if (c === 'Space' || c === 'ArrowUp' || c === 'KeyW') {
      // The first press dismisses the location card instead of jumping, so the
      // card never eats an input the player meant for the road.
      if (preamble) { endPreamble(player); return; }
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
      options.music = A.isMusicEnabled();
      options.sfx = A.isEnabled();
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
  canvas.addEventListener('pointermove', onPointerMove, { passive: false });
  canvas.addEventListener('pointerup', onPointerUp, { passive: false });
  canvas.addEventListener('pointercancel', onPointerUp, { passive: false });
  canvas.addEventListener('pointerleave', onPointerUp, { passive: false });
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
  // Back / forward in the browser can restore the page from the back-forward
  // cache: no reload happens, so nothing above runs and a cheat or a half-run
  // would come back to life. Treat a restore as a refresh: god off, back to the
  // menu. The record is already stamped by build, so it follows the same rule.
  window.addEventListener('pageshow', function (e) {
    if (!e || !e.persisted) return;
    god = false;
    godTyped = '';
    goMenu();
    best = loadBest();
    last = 0;
  });

  // QA / debug handle
  try {
    window.VRGame = {
      start: startGame,
      // the run as three levels, reachable from tools and tests the same way the
      // yard reaches them
      tier: function () { return levelIndex; },
      levels: function () { return W.LEVELS; },
      nextLevel: nextLevel,
      pre: function () { return preambleSeen.slice(); },
      yard: function () {
        return upgrade
          ? {
              coins: coins,
              level: levelIndex,
              items: UPGRADE_ITEMS.map(function (it) { return { id: it.id, cost: upgradePrice(it), name: it.name, full: upgradeFull(it) }; }),
              bought: upgrade.bought
            }
          : null;
      },
      buyUpgrade: buyUpgrade,
      leaveYard: leaveYard,
      bosses: function () { return BOSSES; },
      pause: togglePause,
      menu: goMenu,
      state: function () { return state; },
      score: function () { return score; },
      best: function () { return best; },
      player: function () { return player; },
      level: function () { return level; },
      // The level's own name is the sector's name: a road IS a place now. The
      // card, the HUD and a capture tool all want the same string.
      levelName: function () {
        const sec = level && level.sec;
        return sec ? sec.name : (level ? level.bossName || '' : '');
      },
      // Where the runner stands in the level, start to finish. A harness that
      // drives a whole run reports progress with this instead of guessing.
      progress: function () {
        if (!level || !player) return 0;
        const span = level.finishX - level.spawnX;
        return span > 0 ? Math.max(0, Math.min(1, (player.x - level.spawnX) / span)) : 0;
      },
      enemies: function () { return enemies; },
      bullets: function () { return bullets; },
      lastShot: function () { return lastShot; },
      matrixOn: matrixOn,
      matrixOff: matrixOff,
      dodge: tryDodge,
      fire: fire,
      tick: function (dt) { update(typeof dt === 'number' ? dt : 1 / 60); },
      // The stick only exists on a touch device. Tests force the flag the way a
      // phone reports it, instead of pretending a keyboard is a thumb.
      touch: function () {
        if (!touch.enabled) touch.enabled = true;
        return touch;
      },
      // Walking is the only honest way to test a sector crossing, so the debug
      // handle lends the runner the same keys the player holds.
      hold: function (name, on) {
        if (name === 'right') touch.right = !!on;
        else if (name === 'left') touch.left = !!on;
        else if (name === 'jump') {
          // A jump is a press, not a state: the game reads it through the jump
          // buffer, exactly like a keydown, so holding it has to queue that
          // press or the runner would never leave the ground in a test.
          touch.jump = !!on;
          if (on && player) player.jumpBuffer = 0.14;
        } else keys[name] = !!on;
      },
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
      fights: function () { return level ? level.agentFights : []; },
      agents: function () { return enemies.filter(function (e) { return e.type === 'agent'; }); },
      tail: function () { return tail; },
      addTail: addTail,
      fight: function () { return agentFight; },
      pursuit: function () { return pursuit; },
      boat: function () { return boat; },
      preamble: function () { return preamble ? { idx: preamble.idx, t: preamble.t, name: preamble.sec.name } : null; },
      legend: function () { return { time: legendTime, seconds: LEGEND_SECONDS }; },
      skipPreamble: function () { endPreamble(player); },
      // the dispensary, reachable from tools and tests the same way the keys
      // reach it: no back door into the numbers themselves
      shop: function () {
        return shop
          ? {
              coins: coins,
              items: SHOP_ITEMS.map(function (it) {
                return { id: it.id, cost: shopPrice(it), name: it.name };
              }),
              bought: shopBought
            }
          : null;
      },
      shopCp: function () { return shopCp ? { x: shopCp.x, y: shopCp.y, idx: level.checkpoints.indexOf(shopCp) } : null; },
      openShop: openShop,
      closeShop: closeShop,
      buy: buy,
      taken: function () { return { taken: taken, total: takenTotal }; },
      godActive: function () { return god; },
      credits: function () { return coins; },
      giveCredits: function (n) { coins = Math.max(0, coins + (n | 0)); return coins; },
      startPreamble: startPreamble,
      fork: function () { return loadout; },
      loadout: function () {
        return loadout
          ? { rows: loadout.rows, done: loadout.done || null, t: loadout.t }
          : null;
      },
      loadUp: loadUp,
      missedBoat: function () { return missedBoat; },
      agentStats: function () { return AGENT; },
      // God mode for walkthroughs: the same path the keyboard takes, so a test
      // exercises the real typed word rather than a back door.
      typeWord: typeGodLetter,
      god: function () { return god; },
      options: function () { return { music: A.isMusicEnabled(), sfx: A.isEnabled(), god: god, best: best, legend: true }; },
      defaults: function () { return defaultOptions(); },
      restore: function () {
        god = false;
        godTyped = '';
        goMenu();
        best = loadBest();
      },
      toggleGod: toggleGod,
      // Screen-space position of the runner, so capture harnesses can crop the
      // hero reliably instead of guessing from the camera.
      camera: function () { return { x: camera.x, y: camera.y, scale: scale, viewW: viewW }; },
      // The phone layout, exposed for tests and for a real device check: where
      // the game believes each thumb target is on this screen.
      touchLayout: function () { return touchLayout(); },
      // What the game would press at this screen point: the same hit test the
      // pointer handler uses, so a layout bug is visible without guessing.
      hitAt: function (x, y) { return hitButton({ x: x, y: y }); },
      // Every button the last painted frame left on screen, with its box: a
      // layout bug is a mismatch between this and touchLayout().
      drawnButtons: function () {
        return buttons.map(function (b) {
          return b.id + '@' + Math.round(b.x) + ',' + Math.round(b.y) + ' ' +
            Math.round(b.w) + 'x' + Math.round(b.h);
        }).join(' | ');
      },
      // Resize is what reads the screen size and the safe-area insets, so a
      // test that changes them has to call it, like the browser's rotate does.
      resize: function (w, h) {
        if (typeof w === 'number') window.innerWidth = w;
        if (typeof h === 'number') window.innerHeight = h;
        resize();
        return { cw: cw, ch: ch, insetBottom: safeInsetBottom };
      },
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
