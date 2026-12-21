/**
 * Hiệu ứng âm thanh tổng hợp bằng WebAudio — không cần file asset, không gọi mạng.
 * Mọi lời gọi đều an toàn khi AudioContext không tồn tại (SSR, trình duyệt cũ, headless).
 */

type AudioCtor = typeof AudioContext;

class SoundFx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted = false;

  get isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.5, this.ctx.currentTime, 0.02);
    }
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const Ctor: AudioCtor | undefined =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      return this.ctx;
    } catch {
      this.ctx = null;
      return null;
    }
  }

  private tone(
    freq: number,
    duration: number,
    opts: { type?: OscillatorType; gain?: number; delay?: number; slideTo?: number } = {}
  ): void {
    const ctx = this.ensureContext();
    const master = this.master;
    if (!ctx || !master || this.muted) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const start = ctx.currentTime + (opts.delay ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, start);
    if (opts.slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), start + duration);
    }
    const peak = opts.gain ?? 0.22;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(start + duration + 0.04);
  }

  private noise(duration: number, gainValue = 0.16, delay = 0): void {
    const ctx = this.ensureContext();
    const master = this.master;
    if (!ctx || !master || this.muted) return;
    const start = ctx.currentTime + delay;
    const frames = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames) ** 2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.9;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainValue, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(start);
  }

  playClick(): void {
    this.tone(520, 0.06, { type: 'triangle', gain: 0.12 });
  }

  playDiceLand(): void {
    this.noise(0.12, 0.18, 0);
    this.noise(0.08, 0.1, 0.07);
    this.tone(180, 0.1, { type: 'square', gain: 0.08, slideTo: 90 });
  }

  playMascotChime(): void {
    this.tone(880, 0.16, { type: 'sine', gain: 0.16 });
    this.tone(1320, 0.22, { type: 'sine', gain: 0.12, delay: 0.07 });
  }

  playMove(): void {
    this.tone(440, 0.08, { type: 'triangle', gain: 0.1, slideTo: 620 });
  }

  playCapture(): void {
    this.tone(320, 0.16, { type: 'sawtooth', gain: 0.12, slideTo: 110 });
    this.noise(0.1, 0.12, 0.02);
  }

  playDeploy(): void {
    this.tone(300, 0.1, { type: 'triangle', gain: 0.14, slideTo: 520 });
  }

  playFinish(): void {
    this.tone(660, 0.14, { type: 'sine', gain: 0.16 });
    this.tone(880, 0.16, { type: 'sine', gain: 0.14, delay: 0.09 });
    this.tone(1180, 0.24, { type: 'sine', gain: 0.14, delay: 0.18 });
  }

  playVictory(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.tone(freq, 0.3, { type: 'triangle', gain: 0.16, delay: i * 0.12 });
    });
    this.tone(1318.5, 0.5, { type: 'sine', gain: 0.12, delay: 0.5 });
  }
}

export const soundFx = new SoundFx();
