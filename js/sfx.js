'use strict';

const SFX_FILES = Object.freeze({
  stamp_lift: 'assets/sfx/stamp_lift.wav',
  stamp_pass_1: 'assets/sfx/stamp_pass_1.wav',
  stamp_pass_2: 'assets/sfx/stamp_pass_2.wav',
  stamp_deny_1: 'assets/sfx/stamp_deny_1.wav',
  stamp_deny_2: 'assets/sfx/stamp_deny_2.wav',
  stamp_edit_1: 'assets/sfx/stamp_edit_1.wav',
  stamp_edit_2: 'assets/sfx/stamp_edit_2.wav',
  stamp_release: 'assets/sfx/stamp_release.wav',
  bell_1: 'assets/sfx/bell_1.wav',
  bell_2: 'assets/sfx/bell_2.wav',
  env_slide: 'assets/sfx/env_slide.wav',
  env_open: 'assets/sfx/env_open.wav',
  paper_unfold: 'assets/sfx/paper_unfold.wav',
  paper_push: 'assets/sfx/paper_push.wav',
  bin_close: 'assets/sfx/bin_close.wav',
  uv_switch: 'assets/sfx/uv_switch.wav',
  uv_hum: 'assets/sfx/uv_hum.wav',
  clue_found: 'assets/sfx/clue_found.wav',
  rain_loop: 'assets/sfx/rain_loop.wav',
  queue_murmur: 'assets/sfx/queue_murmur.wav',
  note_slip: 'assets/sfx/note_slip.wav',
  magnifier_slide: 'assets/sfx/magnifier_slide.wav',
  stencil_place: 'assets/sfx/stencil_place.wav',
  handwriting_flip: 'assets/sfx/handwriting_flip.wav',
  candle_light: 'assets/sfx/candle_light.wav',
  candle_burn: 'assets/sfx/candle_burn.wav',
  slang_page: 'assets/sfx/slang_page.wav',
  ruler_slide: 'assets/sfx/ruler_slide.wav',
  ir_hum: 'assets/sfx/ir_hum.wav',
  inspector_steps: 'assets/sfx/inspector_steps.wav',
  backlight_switch: 'assets/sfx/backlight_switch.wav',
  pencil_rub: 'assets/sfx/pencil_rub.wav',
  paper_tear: 'assets/sfx/paper_tear.wav',
  luminol_spray: 'assets/sfx/luminol_spray.wav',
  lamp_off: 'assets/sfx/lamp_off.wav',
  mirror_place: 'assets/sfx/mirror_place.wav',
  scale_clink: 'assets/sfx/scale_clink.wav',
  steam_hiss: 'assets/sfx/steam_hiss.wav'
});

export const SFX = {
  ctx: null,
  muted: false,
  sfxGain: null,
  ambienceGain: null,
  sfxVolume: 0.9,
  ambienceVolume: 0.65,
  _ambDucked: false,
  _buffers: Object.create(null),
  _loading: Object.create(null),
  _variantIdx: Object.create(null),
  _amb: null,
  _ambTimer: null,
  _rainSrc: null,
  _uvHumSrc: null,
  _irHumSrc: null,

  ensure() {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (!this.ctx) return null;
    if (!this.sfxGain) {
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.setValueAtTime(this.sfxVolume, this.ctx.currentTime);
      this.sfxGain.connect(this.ctx.destination);
    }
    if (!this.ambienceGain) {
      this.ambienceGain = this.ctx.createGain();
      const target = this._ambDucked ? this.ambienceVolume * 0.42 : this.ambienceVolume;
      this.ambienceGain.gain.setValueAtTime(target, this.ctx.currentTime);
      this.ambienceGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  },

  _loadBuffer(key) {
    const url = SFX_FILES[key];
    if (!url || typeof window === 'undefined' || typeof fetch === 'undefined') return Promise.resolve(null);
    if (this._buffers[key]) return Promise.resolve(this._buffers[key]);
    if (this._loading[key]) return this._loading[key];
    const ctx = this.ensure();
    if (!ctx) return Promise.resolve(null);
    this._loading[key] = fetch(url)
      .then(r => (r.ok ? r.arrayBuffer() : null))
      .then(ab => (ab ? ctx.decodeAudioData(ab) : null))
      .then(buf => { if (buf) this._buffers[key] = buf; return buf; })
      .catch(() => null);
    return this._loading[key];
  },

  preloadStage1() {
    if (typeof window === 'undefined' || this.muted) return;
    Object.keys(SFX_FILES).forEach(k => { void this._loadBuffer(k); });
  },
  preloadStage2() {
    this.preloadStage1();
  },
  preloadStage3() {
    this.preloadStage1();
  },

  _nextVariant(group, keys) {
    const cur = this._variantIdx[group] || 0;
    this._variantIdx[group] = (cur + 1) % keys.length;
    return keys[cur];
  },

  _playSample(key, vol = 0.75, { channel = 'sfx', fallback } = {}) {
    if (this.muted || typeof window === 'undefined') return false;
    const ctx = this.ensure();
    if (!ctx) return false;
    const dest = channel === 'ambience' ? this.ambienceGain : this.sfxGain;
    const buf = this._buffers[key];
    if (buf) {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      gain.gain.setValueAtTime(vol, ctx.currentTime);
      src.connect(gain);
      gain.connect(dest || ctx.destination);
      src.start();
      return true;
    }
    void this._loadBuffer(key);
    if (typeof fallback === 'function') fallback();
    return false;
  },

  _duckAmbienceBrief(durSec = 0.2) {
    if (!this.ambienceGain || !this.ctx) return;
    const base = this._ambDucked ? this.ambienceVolume * 0.42 : this.ambienceVolume;
    const g = this.ambienceGain.gain;
    const now = this.ctx.currentTime;
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.0001, g.value), now);
      g.linearRampToValueAtTime(base * 0.55, now + 0.02);
      g.linearRampToValueAtTime(base, now + durSec);
    } catch {}
  },

  setVolumes(sfxVol, ambVol) {
    const clamp = v => Math.max(0, Math.min(1, Number.isFinite(Number(v)) ? Number(v) : 0));
    if (sfxVol !== undefined && sfxVol !== null) this.sfxVolume = clamp(sfxVol);
    if (ambVol !== undefined && ambVol !== null) this.ambienceVolume = clamp(ambVol);
    if (!this.ctx) return;
    try {
      if (this.sfxGain) this.sfxGain.gain.setValueAtTime(this.sfxVolume, this.ctx.currentTime);
      if (this.ambienceGain) {
        const target = this._ambDucked ? this.ambienceVolume * 0.42 : this.ambienceVolume;
        this.ambienceGain.gain.setValueAtTime(target, this.ctx.currentTime);
      }
    } catch {}
  },

  setAmbienceDucked(on) {
    this._ambDucked = !!on;
    if (!this.ambienceGain || !this.ctx) return;
    const target = this._ambDucked ? this.ambienceVolume * 0.42 : this.ambienceVolume;
    try {
      this.ambienceGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.ambienceGain.gain.linearRampToValueAtTime(target, this.ctx.currentTime + 0.35);
    } catch {}
  },

  tone(freq, dur, type = 'sine', vol = 0.08, delay = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.sfxGain || ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  },

  bell() {
    const key = this._nextVariant('bell', ['bell_1', 'bell_2']);
    this._playSample(key, 0.55, {
      fallback: () => { this.tone(880, 0.35, 'triangle', 0.1); this.tone(1320, 0.25, 'sine', 0.05, 0.03); }
    });
  },
  paper() {
    this._playSample('env_slide', 0.35, {
      fallback: () => { this.tone(240, 0.08, 'triangle', 0.04); this.tone(310, 0.06, 'sine', 0.03, 0.04); }
    });
  },
  stampLift() {
    this._playSample('stamp_lift', 0.65, { fallback: () => this.tone(340, 0.06, 'triangle', 0.05) });
  },
  stampRelease() {
    this._playSample('stamp_release', 0.45, { fallback: () => this.tone(920, 0.04, 'sine', 0.03) });
  },
  stamp(kind) {
    this._duckAmbienceBrief(0.2);
    if (kind === 'pass') {
      const key = this._nextVariant('stamp_pass', ['stamp_pass_1', 'stamp_pass_2']);
      this._playSample(key, 0.78, { fallback: () => { this.tone(125, 0.14, 'triangle', 0.14); this.tone(90, 0.12, 'sine', 0.1, 0.04); } });
    } else if (kind === 'deny') {
      const key = this._nextVariant('stamp_deny', ['stamp_deny_1', 'stamp_deny_2']);
      this._playSample(key, 0.85, { fallback: () => { this.tone(220, 0.1, 'sawtooth', 0.09); this.tone(140, 0.16, 'square', 0.07, 0.04); } });
    } else {
      const key = this._nextVariant('stamp_edit', ['stamp_edit_1', 'stamp_edit_2']);
      this._playSample(key, 0.72, { fallback: () => { this.tone(420, 0.09, 'sine', 0.08); this.tone(540, 0.09, 'triangle', 0.06, 0.04); } });
    }
  },
  stampSlam(kind) {
    this.stamp(kind);
    if (typeof window !== 'undefined' && !this.muted) {
      setTimeout(() => this.stampRelease(), 130);
    }
  },
  envelopeSlide() {
    this._playSample('env_slide', 0.52, { fallback: () => this.paper() });
  },
  envelopeOpen() {
    this._playSample('env_open', 0.58, { fallback: () => this.paper() });
  },
  paperUnfold() {
    this._playSample('paper_unfold', 0.58, { fallback: () => this.paper() });
  },
  paperPush() {
    this._playSample('paper_push', 0.54, { fallback: () => this.paper() });
  },
  binClose() {
    this._playSample('bin_close', 0.62, { fallback: () => this.tone(150, 0.14, 'square', 0.06) });
  },
  uvSwitch() {
    this._playSample('uv_switch', 0.62, { fallback: () => this.tone(1200, 0.05, 'square', 0.04) });
  },
  uvHum(on) {
    if (!on || this.muted || typeof window === 'undefined') {
      if (this._uvHumSrc) {
        try { this._uvHumSrc.stop(); } catch {}
        this._uvHumSrc = null;
      }
      return;
    }
    const ctx = this.ensure();
    if (!ctx || this._uvHumSrc) return;
    const startLoop = (buf) => {
      if (!buf || this.muted || this._uvHumSrc) return;
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      src.loop = true;
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      src.connect(gain);
      gain.connect(this.sfxGain || ctx.destination);
      src.start();
      this._uvHumSrc = src;
    };
    if (this._buffers.uv_hum) startLoop(this._buffers.uv_hum);
    else void this._loadBuffer('uv_hum').then(startLoop);
  },
  clueFound() {
    this._playSample('clue_found', 0.68, { fallback: () => this.motif(false) });
  },
  queueMurmur() {
    this._playSample('queue_murmur', 0.36, { channel: 'ambience', fallback: () => {} });
  },
  noteSlip() {
    this._playSample('note_slip', 0.62, { fallback: () => this.paper() });
  },
  magnifierSlide() {
    this._playSample('magnifier_slide', 0.50, { fallback: () => this.tone(740, 0.06, 'sine', 0.03) });
  },
  stencilPlace() {
    this._playSample('stencil_place', 0.62, { fallback: () => this.tone(260, 0.08, 'triangle', 0.05) });
  },
  handwritingFlip() {
    this._playSample('handwriting_flip', 0.58, { fallback: () => this.paper() });
  },
  candleLight() {
    this._playSample('candle_light', 0.56, { fallback: () => this.tone(320, 0.09, 'sawtooth', 0.03) });
  },
  candleBurn() {
    this._playSample('candle_burn', 0.72, { fallback: () => this.warn() });
  },
  slangPage() {
    this._playSample('slang_page', 0.56, { fallback: () => this.paper() });
  },
  rulerSlide() {
    this._playSample('ruler_slide', 0.54, { fallback: () => this.tone(430, 0.06, 'triangle', 0.035) });
  },
  irHum(on) {
    if (!on || this.muted || typeof window === 'undefined') {
      if (this._irHumSrc) {
        try { this._irHumSrc.stop(); } catch {}
        this._irHumSrc = null;
      }
      return;
    }
    const ctx = this.ensure();
    if (!ctx || this._irHumSrc) return;
    const startLoop = (buf) => {
      if (!buf || this.muted || this._irHumSrc) return;
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      src.loop = true;
      gain.gain.setValueAtTime(0.09, ctx.currentTime);
      src.connect(gain);
      gain.connect(this.sfxGain || ctx.destination);
      src.start();
      this._irHumSrc = src;
    };
    if (this._buffers.ir_hum) startLoop(this._buffers.ir_hum);
    else void this._loadBuffer('ir_hum').then(startLoop);
  },
  inspectorSteps() {
    this._playSample('inspector_steps', 0.65, { channel: 'ambience', fallback: () => this.tone(110, 0.14, 'triangle', 0.05) });
  },
  backlightSwitch() {
    this._playSample('backlight_switch', 0.62, { fallback: () => this.tone(540, 0.08, 'triangle', 0.05) });
  },
  pencilRub() {
    this._playSample('pencil_rub', 0.62, { fallback: () => this.paper() });
  },
  paperTear() {
    this._playSample('paper_tear', 0.72, { fallback: () => this.warn() });
  },
  luminolSpray() {
    this._playSample('luminol_spray', 0.64, { fallback: () => this.tone(860, 0.09, 'sine', 0.03) });
  },
  lampOff() {
    this._playSample('lamp_off', 0.62, { fallback: () => this.tone(240, 0.08, 'triangle', 0.04) });
  },
  mirrorPlace() {
    this._playSample('mirror_place', 0.60, { fallback: () => this.tone(1280, 0.08, 'sine', 0.035) });
  },
  scaleClink() {
    this._playSample('scale_clink', 0.60, { fallback: () => this.tone(1480, 0.09, 'triangle', 0.04) });
  },
  steamHiss() {
    this._playSample('steam_hiss', 0.56, { fallback: () => this.tone(420, 0.12, 'sawtooth', 0.025) });
  },
  meterResult(displayedVal) {
    this.tone(110, 0.16, 'sawtooth', 0.03);
    const pitch = 240 + Math.max(0, Math.min(100, displayedVal)) * 5.2;
    this.tone(pitch, 0.22, 'sine', 0.09, 0.16);
  },
  nullBeep() { this.tone(620, 0.05, 'square', 0.035); },
  warn() { this.tone(190, 0.18, 'sawtooth', 0.09); this.tone(150, 0.22, 'sawtooth', 0.09, 0.16); },
  motif(isMetaphor) {
    const mult = isMetaphor ? 0.5 : 1;
    [523.25, 659.25, 783.99, 987.77].forEach((n, i) => this.tone(n * mult, 0.65, 'triangle', 0.09, i * 0.24));
  },
  eveningChord(restoredTotal) {
    if (restoredTotal <= 0) return;
    const layer1 = [261.63, 329.63, 392.00];
    const layer2 = [493.88, 587.33];
    const layer3 = [130.81, 659.25, 783.99];
    layer1.forEach((n, i) => this.tone(n, 1.1, 'triangle', 0.055, i * 0.22));
    if (restoredTotal >= 3) layer2.forEach((n, i) => this.tone(n, 1.2, 'sine', 0.045, 0.55 + i * 0.22));
    if (restoredTotal >= 8) layer3.forEach((n, i) => this.tone(n, 1.4, 'triangle', 0.04, 0.95 + i * 0.2));
  },
  _noiseBuf(ctx) {
    if (this._noiseBufCache) return this._noiseBufCache;
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.0;
    }
    this._noiseBufCache = buf;
    return buf;
  },
  rainAmbience() {
    if (this.muted || typeof window === 'undefined') return;
    const ctx = this.ensure();
    if (!ctx || this._rainSrc) return;
    const startRain = (buf) => {
      if (!buf || this.muted || this._rainSrc) return;
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      src.loop = true;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 1.2);
      src.connect(gain);
      gain.connect(this.ambienceGain || ctx.destination);
      src.start();
      this._rainSrc = { src, gain };
    };
    if (this._buffers.rain_loop) startRain(this._buffers.rain_loop);
    else void this._loadBuffer('rain_loop').then(startRain);
  },
  officeAmbience() {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx || this._amb) return;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf(ctx);
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, ctx.currentTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.028, ctx.currentTime + 2);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambienceGain || ctx.destination);
    src.start();
    this._amb = { src, gain };
    const tick = () => {
      if (!this._amb) return;
      this.paper();
      this._ambTimer = setTimeout(tick, 2500 + Math.random() * 3500);
    };
    this._ambTimer = setTimeout(tick, 3000);
  },
  eveningPad(restoredTotal) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx) return;
    const base = [130.81, 196.00, 261.63, 329.63];
    base.forEach((n, i) => this.tone(n, 5.0, 'sine', 0.022, i * 1.1));
    if (restoredTotal >= 3) {
      [392.00, 493.88].forEach((n, i) => this.tone(n, 4.0, 'triangle', 0.018, 2.2 + i * 1.3));
    }
  },
  stopAmbience() {
    if (this._ambTimer) { clearTimeout(this._ambTimer); this._ambTimer = null; }
    if (this._amb) {
      try {
        this._amb.gain.gain.setValueAtTime(this._amb.gain.gain.value, this._amb.src.context.currentTime);
        this._amb.gain.gain.exponentialRampToValueAtTime(0.0001, this._amb.src.context.currentTime + 0.4);
        const src = this._amb.src;
        setTimeout(() => { try { src.stop(); } catch {} }, 500);
      } catch {}
      this._amb = null;
    }
    if (this._rainSrc) {
      try {
        this._rainSrc.gain.gain.setValueAtTime(this._rainSrc.gain.gain.value, this._rainSrc.src.context.currentTime);
        this._rainSrc.gain.gain.exponentialRampToValueAtTime(0.0001, this._rainSrc.src.context.currentTime + 0.4);
        const src = this._rainSrc.src;
        setTimeout(() => { try { src.stop(); } catch {} }, 500);
      } catch {}
      this._rainSrc = null;
    }
    this.uvHum(false);
    this.irHum(false);
    this._ambDucked = false;
  }
};
