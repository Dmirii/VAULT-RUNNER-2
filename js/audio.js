'use strict';

// VAULT RUNNER II: NEON PROTOCOL — procedural Web Audio engine.
// Architecture follows VAULT RUNNER part 1 (Dmirii/Gta0):
// one-time shared filter buses, lookahead tracker, 3 contrasting tracks,
// matrix slow-down with a lowpass sweep. No audio files required.
window.VRAudio = (function () {
  let ctx = null;
  let noiseBuf = null;
  let masterComp = null;
  let masterGain = null;
  let sfxBus = null;
  let musicBus = null;
  let musicFilter = null;
  let musicBassBus = null;
  let musicArpBus = null;
  let musicLeadBus = null;
  let musicPadBus = null;
  let musicSnareBus = null;
  let musicHatBus = null;

  let sfxEnabled = true;
  let musicEnabled = true;
  let matrixSlow = false;
  let gameActive = false;

  let musicTimer = null;
  let musicStep = 0;
  let nextStepTime = 0;
  let musicPlaying = false;
  let currentTrackIdx = 0;

  const LOOKAHEAD = 0.36;

  function mtof(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  const TRACKS = [
    {
      id: 'razor-neon',
      code: 'FM-01',
      name: 'RAZOR NEON',
      bpm: 138,
      slowBpm: 82,
      style: 'keygen',
      chords: [
        [62, 65, 69, 38], [58, 62, 65, 34], [60, 64, 67, 36], [57, 60, 64, 33],
        [62, 65, 69, 38], [58, 62, 65, 34], [55, 58, 62, 31], [57, 61, 64, 33],
        [58, 62, 65, 34], [60, 64, 67, 36], [62, 65, 69, 38], [65, 69, 72, 41],
        [55, 58, 62, 31], [57, 60, 64, 33], [58, 62, 65, 34], [57, 61, 64, 33]
      ],
      lead: [
        74, 0, 77, 0, 81, -1, 79, 0, 77, 0, 76, 0, 74, 0, 72, 0,
        70, 0, 74, 0, 77, -1, 74, 0, 72, 0, 70, 0, 69, 0, 70, 0,
        72, 0, 76, 0, 79, -1, 76, 0, 74, 0, 72, 0, 74, 0, 76, 0,
        76, -1, 74, 0, 72, 0, 69, 0, 72, 0, 74, 0, 76, 0, 79, 0,
        81, 0, 81, 0, 86, -1, 84, 0, 81, 0, 79, 0, 77, 0, 81, 0,
        82, 0, 82, 0, 81, 0, 79, 0, 77, 0, 74, 0, 77, 0, 82, 0,
        79, 0, 77, 0, 74, 0, 70, 0, 74, 0, 77, 0, 79, 0, 82, 0,
        81, -1, 79, 0, 76, 0, 73, 0, 76, 0, 79, 0, 81, 0, 85, 0,
        74, 0, 70, 74, 77, 0, 74, 0, 82, 0, 81, 0, 77, 0, 74, 0,
        76, 0, 72, 76, 79, 0, 76, 0, 84, 0, 81, 0, 79, 0, 76, 0,
        77, 0, 74, 77, 81, 0, 77, 0, 86, 0, 84, 0, 81, 0, 79, 0,
        81, -1, 77, 0, 81, 0, 84, 0, 86, -1, 84, 0, 81, 0, 77, 0,
        79, 0, 74, 77, 79, 0, 82, 0, 81, 0, 79, 0, 77, 0, 74, 0,
        76, 0, 72, 74, 76, 0, 81, 0, 79, 0, 76, 0, 74, 0, 72, 0,
        74, 77, 82, 0, 81, 0, 77, 0, 74, 77, 82, 0, 84, 0, 82, 0,
        81, 0, 79, 0, 76, 0, 73, 0, 76, 79, 81, 85, 88, 0, 85, 0
      ],
      bass: [0, 12, 0, 12, 0, 12, 7, 12, 0, 12, 0, 12, 7, 10, 12, 7]
    },
    {
      id: 'nightcall-1986',
      code: 'FM-02',
      name: 'NIGHTCALL 1986',
      bpm: 104,
      slowBpm: 68,
      style: 'synthwave',
      chords: [
        [48, 55, 63, 36], [44, 51, 60, 32], [41, 48, 56, 29], [43, 50, 59, 31],
        [51, 55, 58, 39], [46, 53, 58, 34], [41, 48, 56, 29], [43, 50, 59, 31],
        [44, 51, 60, 32], [46, 53, 62, 34], [48, 55, 63, 36], [51, 55, 63, 39],
        [41, 48, 56, 29], [48, 55, 63, 36], [44, 51, 60, 32], [43, 50, 59, 31]
      ],
      lead: [
        79, -1, -1, -1, -1, -1, 75, -1, 74, -1, 72, -1, -1, -1, 0, 0,
        72, -1, -1, -1, 75, -1, 79, -1, 80, -1, -1, -1, 79, -1, 75, -1,
        77, -1, -1, -1, -1, -1, 75, -1, 72, -1, 75, -1, 77, -1, 0, 0,
        74, -1, -1, -1, -1, -1, 0, 0, 71, -1, 74, -1, 79, -1, -1, -1,
        82, -1, -1, -1, 79, -1, 75, -1, 79, -1, -1, -1, 75, -1, 0, 0,
        77, -1, -1, -1, 74, -1, 70, -1, 74, -1, -1, -1, 77, -1, 75, -1,
        72, -1, -1, -1, 75, -1, 77, -1, 80, -1, -1, -1, 77, -1, 75, -1,
        79, -1, -1, -1, -1, -1, 77, -1, 74, -1, -1, -1, 0, 0, 72, 74,
        75, -1, -1, -1, -1, -1, 79, -1, 80, -1, -1, -1, 84, -1, -1, -1,
        82, -1, -1, -1, -1, -1, 79, -1, 77, -1, -1, -1, 74, -1, 77, -1,
        79, -1, -1, -1, -1, -1, 75, -1, 72, -1, -1, -1, 75, -1, 79, -1,
        82, -1, -1, -1, 84, -1, 82, -1, 79, -1, -1, -1, 0, 0, 75, -1,
        77, -1, -1, -1, 80, -1, 77, -1, 75, -1, 72, -1, 75, -1, 77, -1,
        79, -1, -1, -1, 75, -1, 72, -1, 67, -1, -1, -1, 72, -1, 75, -1,
        80, -1, -1, -1, -1, -1, 79, -1, 75, -1, -1, -1, 72, -1, -1, -1,
        74, -1, -1, -1, -1, -1, 71, -1, 74, -1, 77, -1, 74, -1, 0, 0
      ],
      bass: [0, -99, 0, -99, 0, -99, 0, -99, 0, -99, 0, -99, 12, -99, 7, -99]
    },
    {
      id: 'matrix-rave',
      code: 'FM-03',
      name: 'MATRIX RAVE',
      bpm: 128,
      slowBpm: 78,
      style: 'industrial',
      chords: [
        [54, 57, 61, 30], [54, 57, 61, 30], [55, 59, 62, 31], [54, 57, 61, 30],
        [54, 57, 61, 30], [50, 54, 57, 26], [52, 55, 59, 28], [55, 59, 62, 31],
        [54, 57, 61, 30], [55, 59, 62, 31], [59, 62, 66, 35], [61, 64, 68, 37],
        [50, 54, 57, 26], [52, 55, 59, 28], [55, 59, 62, 31], [54, 57, 61, 30]
      ],
      lead: [
        66, 0, 0, 66, 0, 0, 67, 0, 66, 0, 0, 73, 0, 0, 67, 0,
        66, 0, 0, 66, 0, 69, 0, 0, 73, 0, 74, 0, 73, 0, 67, 0,
        67, 0, 0, 67, 0, 0, 71, 0, 74, 0, 0, 71, 0, 0, 67, 0,
        66, 0, 0, 73, 0, 0, 67, 0, 66, 0, 61, 0, 66, 0, 0, 0,
        78, 0, 0, 73, 0, 0, 74, 0, 73, 0, 0, 69, 0, 0, 66, 0,
        74, 0, 0, 69, 0, 0, 74, 0, 78, 0, 0, 74, 0, 69, 0, 0,
        76, 0, 0, 71, 0, 0, 76, 0, 79, 0, 0, 76, 0, 71, 0, 0,
        79, 0, 74, 0, 71, 0, 74, 0, 79, 0, 0, 78, 0, 74, 71, 0,
        78, 0, 0, 79, 0, 0, 78, 0, 73, 0, 0, 78, 0, 79, 78, 0,
        79, 0, 0, 83, 0, 0, 79, 0, 74, 0, 0, 79, 0, 83, 79, 0,
        83, 0, 0, 78, 0, 0, 83, 0, 86, 0, 0, 83, 0, 78, 0, 0,
        85, 0, 0, 80, 0, 0, 85, 0, 88, 0, 85, 0, 80, 0, 73, 0,
        86, 0, 0, 81, 0, 0, 78, 0, 74, 0, 0, 78, 0, 81, 0, 0,
        88, 0, 0, 83, 0, 0, 79, 0, 76, 0, 0, 79, 0, 83, 0, 0,
        79, 0, 0, 74, 0, 79, 0, 0, 83, 0, 0, 79, 0, 74, 0, 0,
        78, 0, 73, 0, 74, 0, 73, 0, 67, 0, 66, 0, 73, 0, 66, 0
      ],
      bass: [0, -99, 0, 12, -99, 0, 7, -99, 0, 12, -99, 0, 7, -99, 12, 7]
    }
  ];

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC({ latencyHint: 'playback' });
      } catch (e) {
        try { ctx = new AC(); } catch (e2) { return null; }
      }
      masterComp = ctx.createDynamicsCompressor();
      masterComp.threshold.value = -16;
      masterComp.knee.value = 14;
      masterComp.ratio.value = 6;
      masterComp.attack.value = 0.004;
      masterComp.release.value = 0.18;
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.82;
      masterComp.connect(masterGain);
      masterGain.connect(ctx.destination);

      sfxBus = ctx.createGain();
      sfxBus.gain.value = sfxEnabled ? 0.92 : 0;
      sfxBus.connect(masterComp);

      musicBus = ctx.createGain();
      musicBus.gain.value = 0.16;
      musicFilter = ctx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = 2600;
      musicFilter.Q.value = 0.5;
      musicBus.connect(musicFilter);
      musicFilter.connect(masterComp);

      function bus(type, freq, q, gain) {
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.frequency.value = freq;
        f.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = gain;
        f.connect(g);
        g.connect(musicBus);
        return f;
      }
      musicBassBus = bus('lowpass', 620, 0.8, 0.95);
      musicArpBus = bus('lowpass', 3600, 0.5, 0.55);
      musicLeadBus = bus('lowpass', 5200, 0.7, 0.8);
      musicPadBus = bus('lowpass', 2200, 0.4, 0.5);
      musicSnareBus = bus('bandpass', 1900, 0.9, 0.7);
      musicHatBus = bus('highpass', 6500, 0.7, 0.5);

      noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') {
      try { ctx.resume(); } catch (e) { /* ignore */ }
    }
    return ctx;
  }

  function tone(freq, endFreq, dur, type, gainVal, when, cutoff, dest) {
    if (!ctx) return;
    const t0 = when != null ? when : ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    }
    g.gain.setValueAtTime(Math.max(0.0001, gainVal || 0.08), t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    if (cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      osc.connect(f);
      f.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(dest || sfxBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(dur, gainVal, filterFreq, filterType, endFreq, when, dest) {
    if (!ctx || !sfxEnabled) return;
    const t0 = when != null ? when : ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = filterType || 'lowpass';
    filt.frequency.setValueAtTime(filterFreq || 1100, t0);
    if (endFreq && endFreq !== filterFreq) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + dur);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, gainVal || 0.12), t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(dest || sfxBus);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  // --- Tracker -------------------------------------------------------------
  function scheduleStep(step, when, stepDur) {
    const trk = TRACKS[currentTrackIdx];
    const style = trk.style;
    const s = step % 16;
    const chord = trk.chords[Math.floor(step / 16) % 4];

    if (s % 4 === 0 && chord) {
      tone(mtof(chord[3]), null, stepDur * 3.2, 'triangle', 0.30, when, 500, musicBassBus);
      if (style === 'industrial') {
        tone(mtof(chord[3] - 12), null, stepDur * 3.0, 'sawtooth', 0.12, when, 300, musicBassBus);
      }
    }

    if (s === 0 || s === 8 || (style === 'industrial' && s === 10)) {
      tone(120, 34, 0.15, 'sine', 0.62, when, 260, musicSnareBus);
    }
    if (s === 4 || s === 12) {
      noise(0.12, 0.18, 1800, 'bandpass', 500, when, musicSnareBus);
    }
    if (s % 2 === 0) {
      noise(0.025, 0.085, 7600, 'highpass', null, when, musicHatBus);
    } else if (style !== 'synthwave') {
      noise(0.018, 0.045, 9000, 'highpass', null, when, musicHatBus);
    }

    if (style === 'synthwave' && chord && s % 4 === 0) {
      const padNotes = [chord[0], chord[1], chord[2]];
      for (let i = 0; i < padNotes.length; i++) {
        tone(mtof(padNotes[i]), null, stepDur * 14, 'sawtooth', 0.045, when, 1300, musicPadBus);
        tone(mtof(padNotes[i] + 12), null, stepDur * 14, 'triangle', 0.035, when, 1800, musicPadBus);
      }
    }

    if (chord && s % 2 === 0 && style !== 'synthwave') {
      const arp = [0, 1, 2, 1][((s / 2) | 0) % 4];
      const note = chord[arp];
      if (note != null) {
        tone(mtof(note + 12), null, stepDur * 0.9, 'square', 0.06, when, 3000, musicArpBus);
      }
    }

    const lead = trk.lead[step];
    if (lead && lead > 0 && lead !== -1) {
      const leadType = style === 'industrial' ? 'sawtooth' : 'square';
      const leadGain = style === 'synthwave' ? 0.10 : 0.075;
      const leadDur = lead === -1 ? stepDur * 1.8 : stepDur * 0.9;
      tone(mtof(lead), null, leadDur, leadType, leadGain, when, 3400, musicLeadBus);
    }

    const bass = trk.bass[s];
    if (bass != null && bass !== -99 && chord) {
      const bassNote = chord[0] + (bass === 0 ? 0 : bass) - 12;
      tone(mtof(bassNote), null, stepDur * 0.9, style === 'industrial' ? 'sawtooth' : 'square', 0.12, when, 420, musicBassBus);
    }
  }

  function schedulerTick() {
    if (!ctx) return;
    const trk = TRACKS[currentTrackIdx];
    const bpm = matrixSlow ? trk.slowBpm : trk.bpm;
    const stepDur = 60 / bpm / 4;
    if (nextStepTime < ctx.currentTime - 0.06) nextStepTime = ctx.currentTime + 0.04;
    let safety = 0;
    while (nextStepTime < ctx.currentTime + LOOKAHEAD && safety < 8) {
      scheduleStep(musicStep, nextStepTime, stepDur);
      nextStepTime += stepDur;
      musicStep = (musicStep + 1) % trk.lead.length;
      safety++;
    }
  }

  function startMusic() {
    if (!musicEnabled) return;
    const c = ensure();
    if (!c || musicPlaying) return;
    musicPlaying = true;
    nextStepTime = c.currentTime + 0.06;
    if (!musicTimer) musicTimer = setInterval(schedulerTick, 55);
    schedulerTick();
    updateMusicBusLevel();
  }

  function stopMusic() {
    musicPlaying = false;
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
  }

  function updateMusicBusLevel() {
    if (!ctx || !musicBus || !musicFilter) return;
    const now = ctx.currentTime;
    const gain = !musicEnabled ? 0 : (gameActive ? 0.34 : 0.16);
    const cutoff = matrixSlow ? 880 : (gameActive ? 14000 : 2600);
    musicBus.gain.setTargetAtTime(gain, now, 0.09);
    musicFilter.frequency.setTargetAtTime(cutoff, now, 0.1);
  }

  // --- Game SFX ------------------------------------------------------------
  function jump() {
    const c = ensure(); if (!c) return;
    tone(220, 660, 0.18, 'square', 0.10, c.currentTime, 2600);
    tone(330, 990, 0.14, 'triangle', 0.08, c.currentTime + 0.02);
  }

  function doubleJump() {
    const c = ensure(); if (!c) return;
    tone(420, 1080, 0.18, 'square', 0.10, c.currentTime, 3200);
    tone(630, 1420, 0.15, 'triangle', 0.07, c.currentTime + 0.02);
  }

  function coin() {
    const c = ensure(); if (!c) return;
    tone(988, 1318, 0.08, 'square', 0.07, c.currentTime, 3600);
    tone(1318, 1760, 0.10, 'sine', 0.06, c.currentTime + 0.04);
  }

  function gem() {
    const c = ensure(); if (!c) return;
    tone(659, 988, 0.12, 'square', 0.08, c.currentTime, 3200);
    tone(988, 1568, 0.18, 'triangle', 0.08, c.currentTime + 0.05);
  }

  function stomp() {
    const c = ensure(); if (!c) return;
    tone(180, 48, 0.12, 'square', 0.12, c.currentTime, 900);
    noise(0.08, 0.10, 900, 'lowpass', 180, c.currentTime);
  }

  function hurt() {
    const c = ensure(); if (!c) return;
    tone(160, 44, 0.22, 'sawtooth', 0.14, c.currentTime, 700);
    noise(0.12, 0.10, 700, 'lowpass', 160, c.currentTime);
  }

  function shoot() {
    const c = ensure(); if (!c) return;
    tone(880, 180, 0.075, 'square', 0.08, c.currentTime, 3000);
    noise(0.04, 0.05, 2400, 'bandpass', 600, c.currentTime);
  }

  function enemyShoot() {
    const c = ensure(); if (!c) return;
    tone(320, 90, 0.10, 'sawtooth', 0.07, c.currentTime, 1400);
  }

  function dash() {
    const c = ensure(); if (!c) return;
    noise(0.18, 0.10, 3200, 'bandpass', 300, c.currentTime);
    tone(180, 620, 0.18, 'triangle', 0.09, c.currentTime);
  }

  function land() {
    const c = ensure(); if (!c) return;
    noise(0.06, 0.05, 500, 'lowpass', 120, c.currentTime);
  }

  function checkpoint() {
    const c = ensure(); if (!c) return;
    [523, 659, 784, 1046].forEach(function (f, i) {
      tone(f, f, 0.12, 'square', 0.07, c.currentTime + i * 0.07, 2800);
    });
  }

  function win() {
    const c = ensure(); if (!c) return;
    [587, 698, 880, 1046, 1174, 1568].forEach(function (f, i) {
      tone(f, f, i === 5 ? 0.36 : 0.12, 'square', 0.08, c.currentTime + i * 0.08, 3000);
    });
  }

  function gameOver() {
    const c = ensure(); if (!c) return;
    [392, 330, 262, 196].forEach(function (f, i) {
      tone(f, f * 0.8, 0.24, 'square', 0.08, c.currentTime + i * 0.12, 1600);
    });
  }

  function click() {
    const c = ensure(); if (!c) return;
    tone(620, 440, 0.05, 'square', 0.05, c.currentTime, 2200);
  }

  return {
    unlock() {
      const c = ensure();
      if (c && musicEnabled && !musicPlaying) startMusic();
      return c;
    },
    ensure: ensure,
    setEnabled(v) {
      sfxEnabled = !!v;
      if (ctx && sfxBus) sfxBus.gain.setTargetAtTime(sfxEnabled ? 0.92 : 0, ctx.currentTime, 0.04);
    },
    isEnabled() { return sfxEnabled; },
    setMusicEnabled(v) {
      musicEnabled = !!v;
      if (musicEnabled) startMusic(); else stopMusic();
      updateMusicBusLevel();
    },
    isMusicEnabled() { return musicEnabled; },
    getTrackInfo() {
      const t = TRACKS[currentTrackIdx];
      return { index: currentTrackIdx, count: TRACKS.length, id: t.id, code: t.code, name: t.name, bpm: t.bpm, style: t.style };
    },
    setTrack(idx, silent) {
      const n = ((Math.floor(Number(idx) || 0) % TRACKS.length) + TRACKS.length) % TRACKS.length;
      currentTrackIdx = n;
      musicStep = 0;
      if (ctx) {
        nextStepTime = ctx.currentTime + 0.08;
        if (!silent) {
          noise(0.05, 0.06, 2800, 'bandpass', 900, ctx.currentTime);
          tone(740 + n * 160, 1180 + n * 180, 0.06, 'square', 0.045, ctx.currentTime + 0.02, 3200);
        }
        if (musicEnabled && !musicPlaying) startMusic();
        else if (musicPlaying) schedulerTick();
      }
      return this.getTrackInfo();
    },
    nextTrack() { return this.setTrack((currentTrackIdx + 1) % TRACKS.length, false); },
    setGameState(playing) {
      gameActive = !!playing;
      if (!gameActive) matrixSlow = false;
      if (gameActive && musicEnabled && ctx && !musicPlaying) startMusic();
      updateMusicBusLevel();
    },
    suspend() {
      if (ctx && ctx.state === 'running') {
        try { ctx.suspend(); } catch (e) { /* ignore */ }
      }
    },
    resume() {
      if (ctx && ctx.state === 'suspended') {
        try {
          ctx.resume();
          nextStepTime = ctx.currentTime + 0.04;
        } catch (e) { /* ignore */ }
      }
      updateMusicBusLevel();
    },
    matrix(on) {
      matrixSlow = !!on;
      updateMusicBusLevel();
      const c = ensure(); if (!c) return;
      if (on) {
        tone(440, 48, 0.34, 'sine', 0.15, c.currentTime);
        tone(880, 190, 0.24, 'triangle', 0.07, c.currentTime + 0.02);
        noise(0.22, 0.09, 2600, 'bandpass', 280, c.currentTime);
      } else {
        tone(62, 420, 0.22, 'sine', 0.11, c.currentTime);
        noise(0.14, 0.06, 400, 'bandpass', 2400, c.currentTime);
      }
    },
    isMatrix() { return matrixSlow; },
    jump: jump,
    doubleJump: doubleJump,
    coin: coin,
    gem: gem,
    stomp: stomp,
    hurt: hurt,
    shoot: shoot,
    enemyShoot: enemyShoot,
    dash: dash,
    land: land,
    checkpoint: checkpoint,
    win: win,
    gameOver: gameOver,
    click: click,
    // old aliases used by the previous build's tests/tools
    startMusic: startMusic,
    stopMusic: stopMusic,
    sfx(name) {
      const map = {
        coin: coin,
        gem: gem,
        jump: jump,
        slide: dash,
        crash: hurt,
        shield: function () { checkpoint(); },
        power: function () { checkpoint(); },
        click: click,
        // The dispensary speaks in the same vocabulary as the rest of the UI:
        // opening is a click, buying is a chime, refusing is a flat buzz.
        menu: click,
        select: function () { coin(); },
        buy: function () { gem(); checkpoint(); },
        deny: function () { tone(180, 90, 0.16, 'square', 0.09, 0); },
        start: function () { checkpoint(); }
      };
      if (map[name]) map[name]();
    }
  };
})();
