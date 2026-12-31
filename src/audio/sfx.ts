import type { AudioEngine } from './engine.ts';

const rand = (min: number, max: number) => min + Math.random() * (max - min);

/** Firework and countdown sounds, synthesised on the fly (no audio files). */
export class Sfx {
  private readonly audio: AudioEngine;
  private crackleBuffers: AudioBuffer[] = [];
  private applauseBuffer: AudioBuffer | null = null;
  private recent: number[] = [];

  constructor(audio: AudioEngine) {
    this.audio = audio;
  }

  private get ctx(): AudioContext {
    return this.audio.ctx!;
  }

  /** Many simultaneous explosions get quieter each, so the finale stays clean. */
  private crowd(when: number): number {
    this.recent = this.recent.filter((t) => when - t < 0.25);
    this.recent.push(when);
    return 1 / Math.sqrt(this.recent.length);
  }

  private envelope(param: AudioParam, when: number, peak: number, attack: number, decay: number): void {
    param.setValueAtTime(0.0001, when);
    param.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + attack);
    param.exponentialRampToValueAtTime(0.0001, when + attack + decay);
  }

  boom(when: number, size: number, pan: number, distance: number): void {
    if (!this.audio.running) return;
    const ctx = this.ctx;
    const volume = Math.min(1.2, 0.55 + size * 0.35) * (1 - distance * 0.35) * this.crowd(when);
    const out = this.audio.panner(pan * 0.8, this.audio.sfx);
    this.audio.wet(out, 0.3 + distance * 0.35);
    const decay = 1.2 + size * 0.7 + distance * 0.6;

    const noise = this.audio.noiseSource();
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.Q.value = 0.6;
    low.frequency.setValueAtTime(2600 - distance * 1500, when);
    low.frequency.exponentialRampToValueAtTime(120, when + decay);
    const body = ctx.createGain();
    this.envelope(body.gain, when, 0.9 * volume, 0.006, decay);
    noise.connect(low).connect(body).connect(out);
    noise.start(when, Math.random() * 1.5);
    noise.stop(when + decay + 0.1);

    const thump = ctx.createOscillator();
    thump.frequency.setValueAtTime(120, when);
    thump.frequency.exponentialRampToValueAtTime(34, when + 0.4);
    const thumpGain = ctx.createGain();
    this.envelope(thumpGain.gain, when, 0.85 * volume, 0.005, 0.7);
    thump.connect(thumpGain).connect(out);
    thump.start(when);
    thump.stop(when + 0.8);

    const crack = this.audio.noiseSource();
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 1800;
    const crackGain = ctx.createGain();
    this.envelope(crackGain.gain, when, 0.5 * volume * (1 - distance * 0.6), 0.002, 0.05);
    crack.connect(high).connect(crackGain).connect(out);
    crack.start(when, Math.random());
    crack.stop(when + 0.1);
  }

  /** Thousands of tiny pops rendered into a buffer once, then replayed with variation. */
  private crackleBuffer(): AudioBuffer {
    if (this.crackleBuffers.length < 3) {
      const ctx = this.ctx;
      const seconds = 1.6;
      const buffer = ctx.createBuffer(2, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
      for (let channel = 0; channel < 2; channel++) {
        const data = buffer.getChannelData(channel);
        const pops = 140;
        for (let p = 0; p < pops; p++) {
          const start = Math.floor(Math.random() ** 1.4 * (data.length - 2000));
          const length = Math.floor(rand(0.002, 0.009) * ctx.sampleRate);
          const amp = rand(0.15, 1) * (1 - start / data.length) ** 0.5;
          for (let i = 0; i < length; i++) data[start + i] += (Math.random() * 2 - 1) * amp * (1 - i / length) ** 2;
        }
      }
      this.crackleBuffers.push(buffer);
      return buffer;
    }
    return this.crackleBuffers[Math.floor(Math.random() * this.crackleBuffers.length)];
  }

  crackle(when: number, pan: number, amount = 1): void {
    if (!this.audio.running) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.crackleBuffer();
    source.playbackRate.value = rand(0.85, 1.15);
    const high = this.ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 1400;
    const gain = this.audio.gain(0.4 * amount);
    const out = this.audio.panner(pan * 0.8, this.audio.sfx);
    this.audio.wet(out, 0.35);
    source.connect(high).connect(gain).connect(out);
    source.start(when);
  }

  /** Soft fizz of glittering stars. */
  sizzle(when: number, pan: number, duration: number): void {
    if (!this.audio.running) return;
    const noise = this.audio.noiseSource();
    const high = this.ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 6500;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(0.06, when + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    noise.connect(high).connect(gain).connect(this.audio.panner(pan, this.audio.sfx));
    noise.start(when, Math.random());
    noise.stop(when + duration + 0.05);
  }

  launch(when: number, pan: number, whistle: boolean, flight: number): void {
    if (!this.audio.running) return;
    const ctx = this.ctx;
    const out = this.audio.panner(pan * 0.8, this.audio.sfx);
    const crowd = this.crowd(when) ** 0.5;
    const noise = this.audio.noiseSource();
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 1.4;
    band.frequency.setValueAtTime(450, when);
    band.frequency.exponentialRampToValueAtTime(1900, when + 0.35);
    const gain = ctx.createGain();
    this.envelope(gain.gain, when, 0.14 * crowd, 0.02, 0.5);
    noise.connect(band).connect(gain).connect(out);
    noise.start(when, Math.random());
    noise.stop(when + 0.6);

    if (whistle) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(rand(900, 1200), when);
      osc.frequency.exponentialRampToValueAtTime(rand(2200, 2900), when + flight * 0.95);
      const vibrato = ctx.createOscillator();
      vibrato.frequency.value = rand(14, 22);
      const depth = this.audio.gain(40);
      vibrato.connect(depth).connect(osc.frequency);
      const whistleGain = ctx.createGain();
      whistleGain.gain.setValueAtTime(0.0001, when);
      whistleGain.gain.exponentialRampToValueAtTime(0.035 * crowd, when + 0.1);
      whistleGain.gain.exponentialRampToValueAtTime(0.0001, when + flight);
      osc.connect(whistleGain).connect(out);
      this.audio.wet(whistleGain, 0.25);
      for (const o of [osc, vibrato]) {
        o.start(when);
        o.stop(when + flight + 0.05);
      }
    }
  }

  /** Clock tick for the final minute. */
  tick(when: number, accent = false): void {
    if (!this.audio.running) return;
    const ctx = this.ctx;
    for (const [freq, level] of [[1500, 0.07], [2900, 0.025]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = accent ? freq * 1.25 : freq;
      const gain = ctx.createGain();
      this.envelope(gain.gain, when, level * (accent ? 1.4 : 1), 0.002, 0.07);
      osc.connect(gain).connect(this.audio.sfx);
      this.audio.wet(gain, 0.15);
      osc.start(when);
      osc.stop(when + 0.1);
      this.audio.track(osc);
    }
  }

  /** A deep double beat under each of the last ten numbers, growing stronger. */
  heartbeat(when: number, strength: number): void {
    if (!this.audio.running) return;
    const ctx = this.ctx;
    [[0, 1], [0.2, 0.6]].forEach(([offset, level]) => {
      const t = when + offset;
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(70, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.22);
      const gain = ctx.createGain();
      this.envelope(gain.gain, t, (0.5 + strength * 0.6) * level, 0.008, 0.32);
      osc.connect(gain).connect(this.audio.sfx);
      this.audio.wet(gain, 0.2);
      osc.start(t);
      osc.stop(t + 0.4);
      this.audio.track(osc);
    });
  }

  /** Rising noise sweep and tone across the last ten seconds. */
  riser(when: number, duration: number): void {
    if (!this.audio.running) return;
    const ctx = this.ctx;
    const end = when + duration;
    const noise = this.audio.noiseSource();
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 3;
    band.frequency.setValueAtTime(260, when);
    band.frequency.exponentialRampToValueAtTime(7000, end);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.11, end - 0.05);
    gain.gain.linearRampToValueAtTime(0, end);
    noise.connect(band).connect(gain).connect(this.audio.sfx);
    this.audio.wet(gain, 0.3);
    noise.start(when);
    noise.stop(end);
    this.audio.track(noise);

    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(110, when);
    saw.frequency.exponentialRampToValueAtTime(880, end);
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.setValueAtTime(500, when);
    low.frequency.exponentialRampToValueAtTime(5000, end);
    const sawGain = ctx.createGain();
    sawGain.gain.setValueAtTime(0.0001, when);
    sawGain.gain.exponentialRampToValueAtTime(0.025, end - 0.05);
    sawGain.gain.linearRampToValueAtTime(0, end);
    saw.connect(low).connect(sawGain).connect(this.audio.sfx);
    saw.start(when);
    saw.stop(end);
    this.audio.track(saw);
  }

  /** Midnight: a huge boom, a sub drop and a long cymbal wash. */
  impact(when: number): void {
    if (!this.audio.running) return;
    const ctx = this.ctx;
    this.boom(when, 2.2, 0, 0);
    const sub = ctx.createOscillator();
    sub.frequency.setValueAtTime(58, when);
    sub.frequency.exponentialRampToValueAtTime(28, when + 2.5);
    const subGain = ctx.createGain();
    this.envelope(subGain.gain, when, 0.9, 0.01, 3);
    sub.connect(subGain).connect(this.audio.sfx);
    sub.start(when);
    sub.stop(when + 3.2);

    const crash = this.audio.noiseSource();
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 4200;
    const crashGain = ctx.createGain();
    this.envelope(crashGain.gain, when, 0.3, 0.004, 3.6);
    crash.connect(high).connect(crashGain).connect(this.audio.sfx);
    this.audio.wet(crashGain, 0.6);
    crash.start(when);
    crash.stop(when + 3.8);
  }

  /** A crowd clapping and cheering, built from thousands of filtered noise claps. */
  applause(when: number, duration = 7): void {
    if (!this.audio.running) return;
    const ctx = this.ctx;
    if (!this.applauseBuffer) {
      const seconds = 4;
      const buffer = ctx.createBuffer(2, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
      for (let channel = 0; channel < 2; channel++) {
        const data = buffer.getChannelData(channel);
        for (let c = 0; c < 2600; c++) {
          const start = Math.floor(Math.random() * (data.length - 1200));
          const length = Math.floor(rand(0.004, 0.012) * ctx.sampleRate);
          const amp = rand(0.1, 0.6);
          for (let i = 0; i < length; i++) data[start + i] += (Math.random() * 2 - 1) * amp * Math.exp((-i / length) * 5);
        }
      }
      this.applauseBuffer = buffer;
    }
    const source = ctx.createBufferSource();
    source.buffer = this.applauseBuffer;
    source.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1500;
    band.Q.value = 0.5;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.42, when + 0.9);
    gain.gain.setValueAtTime(0.42, when + duration * 0.45);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    source.connect(band).connect(gain).connect(this.audio.sfx);
    this.audio.wet(gain, 0.4);
    source.start(when);
    source.stop(when + duration + 0.1);

    const roar = this.audio.noiseSource();
    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.Q.value = 1.2;
    formant.frequency.setValueAtTime(600, when);
    formant.frequency.linearRampToValueAtTime(900, when + 1.2);
    formant.frequency.linearRampToValueAtTime(700, when + duration);
    const roarGain = ctx.createGain();
    roarGain.gain.setValueAtTime(0.0001, when);
    roarGain.gain.exponentialRampToValueAtTime(0.12, when + 0.6);
    roarGain.gain.exponentialRampToValueAtTime(0.0001, when + duration * 0.8);
    roar.connect(formant).connect(roarGain).connect(this.audio.sfx);
    this.audio.wet(roarGain, 0.5);
    roar.start(when, Math.random());
    roar.stop(when + duration);
  }
}
