// DRIFT v0.3 — Gentle Procedural Web Audio Soundscape (zero external files)
// Layers: LFO-swelled ocean surf, coastal wind/rain, proximity campfire crackle, occasional seabird/cricket.

export class DriftSoundscape {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = true; // Browser-safe default until user unlocks / unmutes
    this.unlocked = false;
    this.surfGain = null;
    this.windGain = null;
    this.windFilter = null;
    this.fireGain = null;
    this.cricketGain = null;
    this.lastBirdSec = 0;
  }

  _makeNoiseBuffer(ctx, seconds = 2.0, pink = true) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const out = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (pink) {
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.950 * b2 + w * 0.048;
        out[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.14) * 1.4));
      } else {
        out[i] = w;
      }
    }
    return buf;
  }

  _initGraph() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);

    // 1. Ocean surf (pink noise -> slow LFO lowpass & gentle swell)
    const pink = this._makeNoiseBuffer(ctx, 3.0, true);
    const surfSrc = ctx.createBufferSource();
    surfSrc.buffer = pink;
    surfSrc.loop = true;
    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 340;
    const surfGain = ctx.createGain();
    surfGain.gain.value = 0.16;

    const surfLfo = ctx.createOscillator();
    surfLfo.frequency.value = 0.11;
    const surfLfoGain = ctx.createGain();
    surfLfoGain.gain.value = 0.09;
    surfLfo.connect(surfLfoGain).connect(surfGain.gain);
    surfSrc.connect(surfFilter).connect(surfGain).connect(master);
    surfSrc.start();
    surfLfo.start();

    // 2. Island breeze / rain patter
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = pink;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 520;
    windFilter.Q.value = 0.7;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.04;
    windSrc.connect(windFilter).connect(windGain).connect(master);
    windSrc.start();

    // 3. Campfire hearth crackle (high-band crisp noise burst texture)
    const fireSrc = ctx.createBufferSource();
    fireSrc.buffer = this._makeNoiseBuffer(ctx, 2.5, false);
    fireSrc.loop = true;
    const fireFilter = ctx.createBiquadFilter();
    fireFilter.type = 'bandpass';
    fireFilter.frequency.value = 1850;
    fireFilter.Q.value = 1.6;
    const fireLfo = ctx.createOscillator();
    fireLfo.type = 'triangle';
    fireLfo.frequency.value = 5.3;
    const fireMod = ctx.createGain();
    fireMod.gain.value = 0.04;
    const fireGain = ctx.createGain();
    fireGain.gain.value = 0.0;
    fireLfo.connect(fireMod).connect(fireGain.gain);
    fireSrc.connect(fireFilter).connect(fireGain).connect(master);
    fireSrc.start();
    fireLfo.start();

    // 4. Night cricket gentle shimmer
    const cOsc = ctx.createOscillator();
    cOsc.type = 'sine';
    cOsc.frequency.value = 4120;
    const cLfo = ctx.createOscillator();
    cLfo.frequency.value = 14.0;
    const cDepth = ctx.createGain();
    cDepth.gain.value = 0.008;
    const cricketGain = ctx.createGain();
    cricketGain.gain.value = 0.0;
    cLfo.connect(cDepth).connect(cricketGain.gain);
    cOsc.connect(cricketGain).connect(master);
    cOsc.start();
    cLfo.start();

    this.ctx = ctx;
    this.master = master;
    this.surfGain = surfGain;
    this.windGain = windGain;
    this.windFilter = windFilter;
    this.fireGain = fireGain;
    this.cricketGain = cricketGain;
  }

  _playSeabird() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1680 + Math.random() * 240, t);
    osc.frequency.exponentialRampToValueAtTime(1120, t + 0.32);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.018, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.46);
  }

  unlock(enable = true) {
    this._initGraph();
    if (!this.ctx) return false;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    this.muted = !enable;
    this.master.gain.setTargetAtTime(this.muted ? 0.0001 : 0.24, this.ctx.currentTime, 0.45);
    return !this.muted;
  }

  toggleMute() {
    if (!this.unlocked) {
      return this.unlock(true);
    }
    this.muted = !this.muted;
    if (this.ctx && this.master) {
      if (!this.muted && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.master.gain.setTargetAtTime(this.muted ? 0.0001 : 0.24, this.ctx.currentTime, 0.28);
    }
    return !this.muted;
  }

  update(telemetry, nearFireDist = 999, isOverview = false, timeSec = 0) {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const weather = Math.round(Number(telemetry[13]) || 0);
    const night = Number(telemetry[15]) || 0;

    // Surf louder in overview / breeze
    const targetSurf = (isOverview ? 0.22 : 0.14) + (weather === 3 ? 0.12 : weather === 2 ? 0.05 : 0);
    this.surfGain.gain.setTargetAtTime(targetSurf, now, 0.8);

    // Wind / rain
    const isRain = weather === 2 || weather === 3;
    this.windFilter.frequency.setTargetAtTime(isRain ? 1350 : 520, now, 0.8);
    this.windGain.gain.setTargetAtTime(isRain ? (weather === 3 ? 0.18 : 0.10) : (weather === 4 ? 0.09 : 0.035), now, 0.8);

    // Campfire crackle only when close to a lit fire
    const fireProx = isOverview ? 0 : Math.max(0, 1 - nearFireDist / 16.0);
    this.fireGain.gain.setTargetAtTime(fireProx * fireProx * 0.12, now, 0.45);

    // Subtle night cricket hum
    const cLvl = isOverview ? 0 : Math.max(0, night - 0.55) * (isRain ? 0.002 : 0.012);
    this.cricketGain.gain.setTargetAtTime(cLvl, now, 1.0);

    // Occasional gentle daytime seabird cry
    if (night < 0.35 && weather < 2 && timeSec - this.lastBirdSec > 18 + Math.random() * 14) {
      this.lastBirdSec = timeSec;
      if (Math.random() < 0.55) this._playSeabird();
    }
  }
}
