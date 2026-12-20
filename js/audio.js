/**
 * Procedural Web Audio API sound engine tailored to Hill Climb Racing.
 * Produces distinctive vehicle engine puttering/revving, coin chimes,
 * fuel glugs, low-fuel alarms, trick fanfares, impacts, and neck-snap SFX.
 */
(function (HCR) {
  'use strict';

  class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineActive = false;
    this.engineNodes = null;
    this.vehicleType = 'jeep';
    this.coinComboCount = 0;
    this.lastCoinTime = 0;
    this.lowFuelBeepTimer = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.engineNodes && this.engineNodes.masterGain && this.ctx) {
      this.engineNodes.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.14,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  startEngine(vehicleType = 'jeep') {
    this.init();
    if (!this.ctx) return;
    this.stopEngine();
    this.vehicleType = vehicleType;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Master engine gain
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(this.muted ? 0.0001 : 0.13, now + 0.15);

    // Warm bandpass/lowpass filter to shape cartoonish engine buzz
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(360, now);
    filter.Q.setValueAtTime(3.2, now);

    // Primary combustion oscillator (sawtooth)
    const osc1 = ctx.createOscillator();
    osc1.type = vehicleType === 'bike' ? 'sawtooth' : 'sawtooth';

    // Sub harmonic rumble (square / triangle)
    const osc2 = ctx.createOscillator();
    osc2.type = vehicleType === 'monster' ? 'square' : 'triangle';

    // Chug / putter amplitude modulation LFO (signature HCR lawnmower/jeep chug!)
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(0.35, now);

    const chugGain = ctx.createGain();
    chugGain.gain.setValueAtTime(0.65, now);

    const osc1Gain = ctx.createGain();
    osc1Gain.gain.setValueAtTime(0.55, now);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(vehicleType === 'monster' ? 0.55 : 0.35, now);

    lfo.connect(lfoGain);
    lfoGain.connect(chugGain.gain);

    osc1.connect(osc1Gain);
    osc2.connect(osc2Gain);
    osc1Gain.connect(chugGain);
    osc2Gain.connect(chugGain);
    chugGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    lfo.start(now);

    this.engineNodes = {
      osc1,
      osc2,
      lfo,
      lfoGain,
      filter,
      masterGain,
      chugGain,
    };
    this.engineActive = true;
    this.updateEngine(0.1, false, true);
  }

  updateEngine(rpmNorm, throttle, hasFuel) {
    if (!this.engineActive || !this.engineNodes || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const n = this.engineNodes;

    if (!hasFuel || this.muted) {
      n.masterGain.gain.setTargetAtTime(0.0001, now, 0.08);
      return;
    }

    const r = Math.max(0, Math.min(1.25, rpmNorm));
    let baseFreq = 46;
    let maxFreq = 165;
    let lfoBase = 11;
    let lfoMax = 38;
    let filterBase = 240;
    let filterMax = 1150;

    if (this.vehicleType === 'bike') {
      baseFreq = 72;
      maxFreq = 265;
      lfoBase = 16;
      lfoMax = 55;
      filterBase = 360;
      filterMax = 1850;
    } else if (this.vehicleType === 'monster') {
      baseFreq = 34;
      maxFreq = 115;
      lfoBase = 8;
      lfoMax = 28;
      filterBase = 180;
      filterMax = 760;
    }

    const freq = baseFreq + (maxFreq - baseFreq) * Math.pow(r, 0.9);
    const lfoFreq = lfoBase + (lfoMax - lfoBase) * r;
    const cutoff = filterBase + (filterMax - filterBase) * (r * 0.75 + (throttle ? 0.35 : 0));
    const vol = (throttle ? 0.145 : 0.085) * (0.82 + 0.3 * r);

    n.osc1.frequency.setTargetAtTime(freq, now, 0.04);
    n.osc2.frequency.setTargetAtTime(freq * 0.5, now, 0.04);
    n.lfo.frequency.setTargetAtTime(lfoFreq, now, 0.04);
    n.filter.frequency.setTargetAtTime(cutoff, now, 0.05);
    n.masterGain.gain.setTargetAtTime(vol, now, 0.05);
  }

  stopEngine() {
    if (!this.engineNodes) return;
    const n = this.engineNodes;
    try {
      n.osc1.stop();
      n.osc2.stop();
      n.lfo.stop();
      n.masterGain.disconnect();
    } catch (_) {}
    this.engineNodes = null;
    this.engineActive = false;
  }

  playCoin(value = 5) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (now - this.lastCoinTime < 0.65) {
      this.coinComboCount = Math.min(10, this.coinComboCount + 1);
    } else {
      this.coinComboCount = 0;
    }
    this.lastCoinTime = now;

    const pitchBoost = 1 + this.coinComboCount * 0.045 + (value >= 100 ? 0.12 : 0);
    const f1 = 987.77 * pitchBoost; // B5
    const f2 = 1318.51 * pitchBoost; // E6

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f1, now);
    osc.frequency.setValueAtTime(f2, now + 0.055);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playFuel() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Two bubbly rising glugs + bright chime
    const notes = [330, 440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.065;
      osc.frequency.setValueAtTime(freq * 0.88, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.05, t + 0.08);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  playLowFuelBeep() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(840, now);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playTrickBonus() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Classic arcade triumphant triad arpeggio
    const freqs = [523.25, 659.25, 783.99, 1046.5];
    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.055;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.15, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  playThud(intensity = 0.5) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const clamped = Math.max(0.15, Math.min(1, intensity));

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115 * (0.8 + clamped * 0.4), now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.13);

    gain.gain.setValueAtTime(0.18 * clamped, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playNeckSnap() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Crisp dry noise crack + downward comedic slide
    const bufferSize = Math.floor(ctx.sampleRate * 0.09);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.22));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400, now);
    bp.Q.setValueAtTime(1.5, now);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.45, now);
    nGain.gain.exponentialRampToValueAtTime(0.01, now + 0.09);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);

    // Comedic descending "aww" whistle
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(135, now + 0.45);
    g.gain.setValueAtTime(0.12, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.47);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now + 0.06);
    osc.stop(now + 0.48);
  }

  playUpgrade() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Metallic ratchet + bright cha-ching
    const notes = [660, 880, 1108.73, 1318.51];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx < 2 ? 'square' : 'triangle';
      const t = now + idx * 0.05;
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(idx < 2 ? 0.08 : 0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  playClick() {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(580, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.055);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }
}

  HCR.SoundEngine = SoundEngine;
})(window.HCR = window.HCR || {});
