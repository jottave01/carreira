/**
 * Procedural Web Audio synthesizer + Haptic feedback service.
 * Zero external MP3 dependencies; works offline in PWA with on/off toggle.
 */
class AudioHapticsService {
  private ctx: AudioContext | null = null;
  private soundEnabled = true;
  private vibrationEnabled = true;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const s = localStorage.getItem('br26_sound_on');
        const v = localStorage.getItem('br26_vibe_on');
        if (s !== null) this.soundEnabled = s === 'true';
        if (v !== null) this.vibrationEnabled = v === 'true';
      } catch {
        // ignore
      }
    }
  }

  private ensureContext(): AudioContext | null {
    if (!this.soundEnabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  isSoundEnabled() {
    return this.soundEnabled;
  }

  isVibrationEnabled() {
    return this.vibrationEnabled;
  }

  setSoundEnabled(on: boolean) {
    this.soundEnabled = on;
    try {
      localStorage.setItem('br26_sound_on', String(on));
    } catch {
      // ignore
    }
  }

  setVibrationEnabled(on: boolean) {
    this.vibrationEnabled = on;
    try {
      localStorage.setItem('br26_vibe_on', String(on));
    } catch {
      // ignore
    }
  }

  vibrate(pattern: number | number[]) {
    if (!this.vibrationEnabled || typeof navigator === 'undefined') return;
    try {
      navigator.vibrate?.(pattern);
    } catch {
      // ignore
    }
  }

  playClick() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(280, ctx.currentTime + 0.05);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.055);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.06);
  }

  playWhistle(long = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const dur = long ? 0.52 : 0.24;
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(2850, ctx.currentTime);
    lfo.frequency.setValueAtTime(34, ctx.currentTime);
    lfoGain.gain.setValueAtTime(110, ctx.currentTime);
    lfo.connect(lfoGain).connect(osc.frequency);

    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.09, ctx.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);

    osc.connect(gain).connect(ctx.destination);
    osc.start();
    lfo.start();
    osc.stop(ctx.currentTime + dur + 0.02);
    lfo.stop(ctx.currentTime + dur + 0.02);
    this.vibrate(long ? [40, 40, 90] : 30);
  }

  playKick() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(42, ctx.currentTime + 0.09);
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.11);
  }

  playGoalCelebration() {
    const ctx = this.ensureContext();
    this.vibrate([80, 45, 110, 45, 180]);
    if (!ctx) return;

    // 1. Stadium crowd roar (filtered noise swell)
    const bufferSize = ctx.sampleRate * 1.6;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.6;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(750, ctx.currentTime);
    filter.Q.setValueAtTime(0.8, ctx.currentTime);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, ctx.currentTime);
    nGain.gain.linearRampToValueAtTime(0.14, ctx.currentTime + 0.2);
    nGain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.55);
    noise.connect(filter).connect(nGain).connect(ctx.destination);
    noise.start();

    // 2. Celebratory brass triad fanfare
    const notes = [392, 493.88, 587.33, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      const t = ctx.currentTime + i * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.05, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }

  playBidSuccess() {
    const ctx = this.ensureContext();
    this.vibrate(35);
    if (!ctx) return;
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const t = ctx.currentTime + idx * 0.06;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.07, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }
}

export const audioService = new AudioHapticsService();
