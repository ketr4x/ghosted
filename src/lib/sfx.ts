const MUTED_STORAGE_KEY = "ghosted_sfx_muted";
const VOLUME_STORAGE_KEY = "ghosted_sfx_volume";

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function readStoredMuted(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(MUTED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function readStoredVolume(): number {
  try {
    if (typeof window === "undefined") return 0.72;
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    if (!raw) return 0.72;
    const parsed = Number.parseFloat(raw);
    return Number.isFinite(parsed) ? Math.max(0, Math.min(1, parsed)) : 0.72;
  } catch {
    return 0.72;
  }
}

class ProceduralSfxEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean = readStoredMuted();
  private volume: number = readStoredVolume();
  private listenersBound = false;

  constructor() {
    this.bindUnlockListeners();
  }

  private bindUnlockListeners(): void {
    if (this.listenersBound || typeof window === "undefined") return;
    this.listenersBound = true;

    const handleGesture = () => {
      this.unlock();
      if (this.ctx && this.ctx.state === "running") {
        window.removeEventListener("pointerdown", handleGesture);
        window.removeEventListener("keydown", handleGesture);
      }
    };

    window.addEventListener("pointerdown", handleGesture, { passive: true });
    window.addEventListener("keydown", handleGesture, { passive: true });
  }

  public unlock(): void {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return;
    try {
      if (!this.ctx) {
        this.ctx = new Ctor();
      }
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // Ignore audio errors in restricted / headless browsers
    }
  }

  private getReadyContext(): AudioContext | null {
    if (this.muted || this.volume <= 0.001) return null;
    if (!this.ctx) {
      this.unlock();
    }
    if (!this.ctx) return null;
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    if (this.ctx.state !== "running") return null;
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.12);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private playTone(opts: {
    type?: OscillatorType;
    freqStart: number;
    freqEnd?: number;
    gain: number;
    duration: number;
    delay?: number;
    attack?: number;
    filterFreq?: number;
  }): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;

    const now = ctx.currentTime + (opts.delay ?? 0);
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = opts.type ?? "triangle";
    osc.frequency.setValueAtTime(opts.freqStart, now);
    if (opts.freqEnd && opts.freqEnd !== opts.freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), now + opts.duration);
    }

    const peak = Math.max(0.0001, opts.gain * this.volume);
    const attack = opts.attack ?? 0.006;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);

    if (opts.filterFreq) {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(opts.filterFreq, now);
      osc.connect(filter);
      filter.connect(env);
    } else {
      osc.connect(env);
    }

    env.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + opts.duration + 0.02);
  }

  private playNoiseBurst(opts: {
    gain: number;
    duration: number;
    delay?: number;
    filterFreq: number;
    q?: number;
  }): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;

    const now = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(opts.filterFreq, now);
    filter.Q.setValueAtTime(opts.q ?? 2.2, now);

    const env = ctx.createGain();
    const peak = Math.max(0.0001, opts.gain * this.volume);
    env.gain.setValueAtTime(peak, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(ctx.destination);
    src.start(now);
    src.stop(now + opts.duration + 0.01);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      window.localStorage.setItem(MUTED_STORAGE_KEY, muted ? "1" : "0");
    } catch {
      // ignore storage failure
    }
    if (!muted) {
      this.unlock();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    try {
      window.localStorage.setItem(VOLUME_STORAGE_KEY, String(this.volume));
    } catch {
      // ignore storage failure
    }
  }

  public hoverTick(): void {
    this.playTone({
      type: "sine",
      freqStart: 1680,
      freqEnd: 1120,
      gain: 0.045,
      duration: 0.022,
      attack: 0.002,
    });
  }

  public letterLock(fragmentLength = 1): void {
    const step = Math.max(0, Math.min(12, fragmentLength - 1));
    const scaleSemitones = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];
    const semi = scaleSemitones[step] ?? step;
    const baseFreq = 261.63 * Math.pow(2, semi / 12);

    // Tactile switch thock
    this.playNoiseBurst({
      gain: 0.14,
      duration: 0.028,
      filterFreq: 1900,
      q: 1.6,
    });
    // Sub impact
    this.playTone({
      type: "sine",
      freqStart: 150,
      freqEnd: 72,
      gain: 0.18,
      duration: 0.065,
      attack: 0.003,
    });
    // Rising neon chime
    this.playTone({
      type: "triangle",
      freqStart: baseFreq,
      freqEnd: baseFreq * 1.02,
      gain: 0.16,
      duration: 0.16,
      attack: 0.005,
      filterFreq: 2800,
    });
  }

  public heartbeat(urgency = 0.5): void {
    const clamped = Math.max(0, Math.min(1, urgency));
    const gain = 0.16 + clamped * 0.16;
    const pitchBoost = 1 + clamped * 0.18;

    this.playTone({
      type: "sine",
      freqStart: 78 * pitchBoost,
      freqEnd: 42,
      gain,
      duration: 0.11,
      attack: 0.005,
    });
    this.playTone({
      type: "sine",
      freqStart: 68 * pitchBoost,
      freqEnd: 38,
      gain: gain * 0.72,
      duration: 0.12,
      delay: 0.13,
      attack: 0.005,
    });
  }

  public challengeSiren(): void {
    this.playTone({
      type: "sawtooth",
      freqStart: 420,
      freqEnd: 880,
      gain: 0.15,
      duration: 0.22,
      filterFreq: 2200,
    });
    this.playTone({
      type: "sawtooth",
      freqStart: 860,
      freqEnd: 520,
      gain: 0.14,
      duration: 0.22,
      delay: 0.2,
      filterFreq: 1800,
    });
    this.playTone({
      type: "triangle",
      freqStart: 220,
      freqEnd: 110,
      gain: 0.2,
      duration: 0.36,
      delay: 0.04,
    });
  }

  public keyClack(): void {
    this.playNoiseBurst({
      gain: 0.13,
      duration: 0.022,
      filterFreq: 2400 + Math.random() * 500,
      q: 2.4,
    });
    this.playTone({
      type: "square",
      freqStart: 620 + Math.random() * 90,
      freqEnd: 280,
      gain: 0.045,
      duration: 0.024,
      attack: 0.002,
      filterFreq: 1800,
    });
  }

  public rejectBuzz(): void {
    this.playTone({
      type: "sawtooth",
      freqStart: 158,
      freqEnd: 146,
      gain: 0.14,
      duration: 0.12,
      filterFreq: 850,
    });
    this.playTone({
      type: "sawtooth",
      freqStart: 146,
      freqEnd: 122,
      gain: 0.14,
      duration: 0.16,
      delay: 0.11,
      filterFreq: 760,
    });
  }

  public wordCompletedBuzz(): void {
    this.playTone({
      type: "sawtooth",
      freqStart: 310,
      freqEnd: 125,
      gain: 0.17,
      duration: 0.34,
      filterFreq: 1150,
    });
    this.playTone({
      type: "square",
      freqStart: 294,
      freqEnd: 118,
      gain: 0.09,
      duration: 0.32,
      delay: 0.03,
      filterFreq: 900,
    });
  }

  public bluffCaughtBuzz(): void {
    const notes = [415.3, 349.23, 277.18, 174.61];
    notes.forEach((freq, idx) => {
      this.playTone({
        type: "sawtooth",
        freqStart: freq,
        freqEnd: freq * 0.94,
        gain: 0.13,
        duration: 0.15,
        delay: idx * 0.095,
        filterFreq: 1450,
      });
    });
  }

  public bluffSurvivedFanfare(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playTone({
        type: "triangle",
        freqStart: freq,
        gain: 0.15,
        duration: idx === notes.length - 1 ? 0.36 : 0.13,
        delay: idx * 0.075,
        filterFreq: 3400,
      });
    });
  }

  public ghostChime(): void {
    // Eerie spectral fifth with subtle detune shimmer
    this.playTone({
      type: "sine",
      freqStart: 659.25,
      freqEnd: 622.25,
      gain: 0.14,
      duration: 0.65,
      attack: 0.04,
    });
    this.playTone({
      type: "triangle",
      freqStart: 987.77,
      freqEnd: 932.33,
      gain: 0.09,
      duration: 0.72,
      delay: 0.06,
      attack: 0.05,
      filterFreq: 2100,
    });
    this.playTone({
      type: "sine",
      freqStart: 329.63,
      freqEnd: 293.66,
      gain: 0.12,
      duration: 0.55,
      delay: 0.1,
      attack: 0.04,
    });
  }

  public emotePop(): void {
    this.playTone({
      type: "sine",
      freqStart: 360,
      freqEnd: 760,
      gain: 0.09,
      duration: 0.085,
      attack: 0.004,
    });
  }

  public roundStartChime(): void {
    this.playTone({
      type: "triangle",
      freqStart: 440,
      gain: 0.13,
      duration: 0.12,
    });
    this.playTone({
      type: "triangle",
      freqStart: 659.25,
      gain: 0.16,
      duration: 0.24,
      delay: 0.1,
    });
  }

  public victoryFanfare(): void {
    const chord = [523.25, 659.25, 783.99, 987.77, 1046.5];
    chord.forEach((freq, idx) => {
      this.playTone({
        type: idx % 2 === 0 ? "triangle" : "sine",
        freqStart: freq,
        gain: 0.14,
        duration: idx === chord.length - 1 ? 0.65 : 0.22,
        delay: idx * 0.085,
        filterFreq: 3800,
      });
    });
  }

  public playerJoinBlip(): void {
    this.playTone({
      type: "sine",
      freqStart: 520,
      freqEnd: 740,
      gain: 0.09,
      duration: 0.09,
      attack: 0.004,
    });
  }
}

export const sfx = new ProceduralSfxEngine();
