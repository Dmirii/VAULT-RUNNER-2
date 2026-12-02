(function (global) {
  'use strict';

  var MUTE_KEY = 'vaultRunner.muted.v1';

  function AudioEngine() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.noiseBuffer = null;
    this.musicTimer = null;
    this.nextNoteTime = 0;
    this.step = 0;
    this.intensity = 0;
    this.muted = false;
    try {
      this.muted = global.localStorage.getItem(MUTE_KEY) === '1';
    } catch (e) { /* private mode */ }
  }

  AudioEngine.prototype.ensure = function () {
    if (!this.ctx) {
      var AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return false;
      try {
        var ctx = this.ctx = new AC();
        this.master = ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.75;
        this.master.connect(ctx.destination);

        this.sfxGain = ctx.createGain();
        this.sfxGain.gain.value = 0.9;
        this.sfxGain.connect(this.master);

        this.musicGain = ctx.createGain();
        this.musicGain.gain.value = 0.34;
        this.musicGain.connect(this.master);

        var length = Math.floor(ctx.sampleRate * 1);
        this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
        var data = this.noiseBuffer.getChannelData(0);
        for (var i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      } catch (e2) {
        this.ctx = null;
        return false;
      }
    }
    if (this.ctx.state === 'suspended') {
      try {
        var p = this.ctx.resume();
        if (p && p.catch) p.catch(function () {});
      } catch (e3) { /* ignore */ }
    }
    return true;
  };

  AudioEngine.prototype.setMuted = function (muted) {
    this.muted = !!muted;
    try {
      global.localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch (e) { /* ignore */ }
    if (this.master && this.ctx) {
      var t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.75, t, 0.015);
    }
  };

  AudioEngine.prototype.toggle = function () {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.ensure();
      this.sfx('click');
    }
    return this.muted;
  };

  AudioEngine.prototype.tone = function (o) {
    if (!this.ensure()) return;
    var ctx = this.ctx;
    var t = o.when != null ? o.when : ctx.currentTime;
    var d = o.d || 0.15;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(Math.max(20, o.f || 440), t);
    if (o.f2) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t + d);
    }
    var v = o.v != null ? o.v : 0.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    osc.connect(g);
    g.connect(o.bus || this.sfxGain);
    osc.start(t);
    osc.stop(t + d + 0.03);
  };

  AudioEngine.prototype.noise = function (o) {
    if (!this.ensure() || !this.noiseBuffer) return;
    var ctx = this.ctx;
    var t = o.when != null ? o.when : ctx.currentTime;
    var d = o.d || 0.2;
    var src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    var filter = ctx.createBiquadFilter();
    filter.type = o.type || 'lowpass';
    filter.frequency.value = o.f || 1200;
    var g = ctx.createGain();
    var v = o.v != null ? o.v : 0.25;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    src.connect(filter);
    filter.connect(g);
    g.connect(o.bus || this.sfxGain);
    src.start(t);
    src.stop(t + d + 0.03);
  };

  AudioEngine.prototype.sfx = function (name) {
    if (!this.ensure()) return;
    var now = this.ctx.currentTime;
    switch (name) {
      case 'coin':
        this.tone({ f: 880, f2: 1320, d: 0.09, type: 'square', v: 0.16, when: now });
        this.tone({ f: 1320, f2: 1760, d: 0.08, type: 'square', v: 0.1, when: now + 0.045 });
        break;
      case 'gem':
        this.tone({ f: 660, f2: 990, d: 0.16, type: 'sine', v: 0.24, when: now });
        this.tone({ f: 990, f2: 1560, d: 0.18, type: 'triangle', v: 0.16, when: now + 0.05 });
        break;
      case 'jump':
        this.tone({ f: 240, f2: 640, d: 0.2, type: 'triangle', v: 0.24, when: now });
        break;
      case 'slide':
        this.noise({ d: 0.22, v: 0.16, f: 900, when: now });
        this.tone({ f: 180, f2: 70, d: 0.18, type: 'sawtooth', v: 0.08, when: now });
        break;
      case 'crash':
        this.noise({ d: 0.5, v: 0.42, f: 700, when: now });
        this.tone({ f: 130, f2: 32, d: 0.55, type: 'sawtooth', v: 0.34, when: now });
        break;
      case 'shield':
        this.noise({ d: 0.3, v: 0.24, f: 1800, type: 'highpass', when: now });
        this.tone({ f: 320, f2: 80, d: 0.32, type: 'square', v: 0.18, when: now });
        break;
      case 'power':
        this.tone({ f: 440, f2: 880, d: 0.24, type: 'sine', v: 0.24, when: now });
        this.tone({ f: 660, f2: 1320, d: 0.24, type: 'triangle', v: 0.14, when: now + 0.06 });
        break;
      case 'click':
        this.tone({ f: 520, d: 0.05, type: 'square', v: 0.1, when: now });
        break;
      case 'start':
        this.tone({ f: 330, f2: 660, d: 0.16, type: 'triangle', v: 0.2, when: now });
        this.tone({ f: 495, f2: 990, d: 0.2, type: 'triangle', v: 0.18, when: now + 0.1 });
        break;
      default:
        break;
    }
  };

  AudioEngine.prototype.setIntensity = function (value) {
    this.intensity = Math.max(0, Math.min(1, value));
  };

  AudioEngine.prototype.startMusic = function () {
    if (!this.ensure() || this.musicTimer) return;
    this.step = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.08;
    var self = this;
    this.musicTimer = global.setInterval(function () { self._schedule(); }, 60);
  };

  AudioEngine.prototype.stopMusic = function () {
    if (this.musicTimer) {
      global.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  };

  AudioEngine.prototype._schedule = function () {
    if (!this.ctx) return;
    var stepDur = 60 / 126 / 2; // eighth notes at 126 BPM
    while (this.nextNoteTime < this.ctx.currentTime + 0.18) {
      this._scheduleStep(this.step, this.nextNoteTime, stepDur);
      this.nextNoteTime += stepDur;
      this.step = (this.step + 1) % 64;
    }
  };

  AudioEngine.prototype._scheduleStep = function (step, when, stepDur) {
    var s = step % 16;
    var bar = Math.floor(step / 16) % 4;
    var bassRoots = [55.0, 55.0, 65.41, 49.0];
    var root = bassRoots[bar];
    var lead = [440, 523.25, 659.25, 523.25, 392, 523.25, 587.33, 659.25];
    var bus = this.musicGain;

    if (s % 4 === 0) {
      this.tone({ f: root, f2: root * 0.98, d: stepDur * 3.4, type: 'triangle', v: 0.5, when: when, bus: bus });
    }
    if (s === 0 || s === 8) {
      this.tone({ f: 120, f2: 38, d: 0.18, type: 'sine', v: 0.55, when: when, bus: bus });
    }
    if (s % 2 === 0) {
      this.noise({ d: 0.035, v: 0.07, f: 6500, type: 'highpass', when: when, bus: bus });
    } else if (this.intensity > 0.2) {
      this.noise({ d: 0.025, v: 0.035, f: 8000, type: 'highpass', when: when, bus: bus });
    }
    if (this.intensity > 0.15 && s % 2 === 1) {
      var idx = ((s - 1) / 2 + bar * 2) % lead.length;
      this.tone({
        f: lead[idx],
        d: stepDur * 0.8,
        type: 'square',
        v: 0.035 + this.intensity * 0.025,
        when: when,
        bus: bus
      });
    }
    if (this.intensity > 0.55 && s === 14) {
      this.tone({ f: root * 4, d: stepDur, type: 'triangle', v: 0.06, when: when, bus: bus });
    }
  };

  global.VRAudio = new AudioEngine();
})(typeof window !== 'undefined' ? window : this);
