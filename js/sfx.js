'use strict';

export const SFX = {
  ctx: null,
  muted: false,
  ensure() {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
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
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  },
  bell() { this.tone(880, 0.35, 'triangle', 0.1); this.tone(1320, 0.25, 'sine', 0.05, 0.03); },
  paper() { this.tone(240, 0.08, 'triangle', 0.04); this.tone(310, 0.06, 'sine', 0.03, 0.04); },
  stamp(kind) {
    if (kind === 'pass') { this.tone(125, 0.14, 'triangle', 0.14); this.tone(90, 0.12, 'sine', 0.1, 0.04); }
    else if (kind === 'deny') { this.tone(220, 0.1, 'sawtooth', 0.09); this.tone(140, 0.16, 'square', 0.07, 0.04); }
    else { this.tone(420, 0.09, 'sine', 0.08); this.tone(540, 0.09, 'triangle', 0.06, 0.04); }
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
  // 14차 P2-8: 앰비언스 — 외부 파일 없이 WebAudio 신스만으로.
  // 사무실 소음 루프(필터링된 잡음 + 가끔 종이 소리), 저녁 패드(느린 아르페지오).
  // 음소거 토글을 존중한다 — muted면 시작하지 않고, 음소거 켜지면 즉시 멈춘다.
  _amb: null,
  _ambTimer: null,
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
    gain.connect(ctx.destination);
    src.start();
    this._amb = { src, gain };
    // 가끔 종이 넘기는 소리 (2.5~6초 간격, 낮은 볼륨).
    const tick = () => {
      if (!this._amb) return;
      this.paper();
      this._ambTimer = setTimeout(tick, 2500 + Math.random() * 3500);
    };
    this._ambTimer = setTimeout(tick, 3000);
  },
  eveningPad(restoredTotal) {
    // 저녁 패드 — eveningChord 위에 느리게 깔리는 낮은 아르페지오(한 번만 연주).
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
        setTimeout(() => { try { src.stop(); } catch (e) {} }, 500);
      } catch (e) {}
      this._amb = null;
    }
  }
};
