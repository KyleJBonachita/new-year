import type { AudioEngine } from './engine.ts';

const mtof = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Small synth voices. Every note is a handful of oscillators routed into the current section. */
class Synth {
  private readonly audio: AudioEngine;
  constructor(audio: AudioEngine) {
    this.audio = audio;
  }

  private get ctx(): AudioContext {
    return this.audio.ctx!;
  }

  pad(out: AudioNode, when: number, midi: number, duration: number, level = 0.05, cutoff = 900): void {
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    filter.Q.value = 0.4;
    const gain = ctx.createGain();
    const attack = Math.min(2.4, duration * 0.4);
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(level, when + attack);
    gain.gain.setValueAtTime(level, when + duration);
    gain.gain.linearRampToValueAtTime(0, when + duration + 3);
    filter.connect(gain).connect(out);
    const end = when + duration + 3.1;
    for (const [type, detune, mult, amp] of [['sawtooth', -7, 1, 1], ['sawtooth', 7, 1, 1], ['triangle', 0, 0.5, 1.2]] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = mtof(midi) * mult;
      osc.detune.value = detune;
      const g = this.audio.gain(amp * 0.33, filter);
      osc.connect(g);
      osc.start(when);
      osc.stop(end);
    }
  }

  /** FM bell / celesta. */
  bell(out: AudioNode, when: number, midi: number, velocity = 0.3, ratio = 3.5): void {
    const ctx = this.ctx;
    const f = mtof(midi);
    const carrier = ctx.createOscillator();
    carrier.frequency.value = f;
    const mod = ctx.createOscillator();
    mod.frequency.value = f * ratio;
    const index = ctx.createGain();
    index.gain.setValueAtTime(f * 2.2 * velocity + f * 0.4, when);
    index.gain.exponentialRampToValueAtTime(f * 0.02, when + 1.4);
    mod.connect(index).connect(carrier.frequency);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(0.22 * velocity, when + 0.005);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 3);
    carrier.connect(amp).connect(out);
    for (const o of [carrier, mod]) {
      o.start(when);
      o.stop(when + 3.05);
    }
  }

  /** FM electric piano: warm, a little bell-like. */
  piano(out: AudioNode, when: number, midi: number, duration: number, velocity = 0.5): void {
    const ctx = this.ctx;
    const f = mtof(midi);
    const carrier = ctx.createOscillator();
    carrier.frequency.value = f;
    const mod = ctx.createOscillator();
    mod.frequency.value = f;
    const index = ctx.createGain();
    index.gain.setValueAtTime(f * (0.6 + velocity * 1.4), when);
    index.gain.exponentialRampToValueAtTime(f * 0.12, when + 0.9);
    mod.connect(index).connect(carrier.frequency);
    const shimmer = ctx.createOscillator();
    shimmer.frequency.value = f * 4.01;
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(0.03 * velocity, when);
    shimmerGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.4);
    const amp = ctx.createGain();
    const end = when + Math.max(0.25, duration) + 0.9;
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(0.26 * velocity, when + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.11 * velocity, when + 0.6);
    amp.gain.setTargetAtTime(0.0001, when + Math.max(0.25, duration), 0.25);
    carrier.connect(amp).connect(out);
    shimmer.connect(shimmerGain).connect(out);
    for (const o of [carrier, mod, shimmer]) {
      o.start(when);
      o.stop(end);
    }
  }

  strings(out: AudioNode, when: number, midi: number, duration: number, level = 0.035): void {
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2000;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(level, when + 0.7);
    gain.gain.setValueAtTime(level, when + duration);
    gain.gain.linearRampToValueAtTime(0, when + duration + 1.2);
    filter.connect(gain).connect(out);
    const vibrato = ctx.createOscillator();
    vibrato.frequency.value = 5.2;
    const depth = this.audio.gain(7);
    vibrato.connect(depth);
    const end = when + duration + 1.3;
    for (const detune of [-9, 0, 9]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = mtof(midi);
      osc.detune.value = detune;
      depth.connect(osc.detune);
      osc.connect(this.audio.gain(0.3, filter));
      osc.start(when);
      osc.stop(end);
    }
    vibrato.start(when);
    vibrato.stop(end);
  }

  bass(out: AudioNode, when: number, midi: number, duration: number, level = 0.22): void {
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(level, when + 0.015);
    gain.gain.exponentialRampToValueAtTime(level * 0.4, when + duration * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration + 0.3);
    filter.connect(gain).connect(out);
    for (const [type, mult, amp] of [['sine', 1, 1], ['triangle', 2, 0.25]] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = mtof(midi) * mult;
      osc.connect(this.audio.gain(amp, filter));
      osc.start(when);
      osc.stop(when + duration + 0.35);
    }
  }

  pluck(out: AudioNode, when: number, midi: number, level = 0.06): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = mtof(midi);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3200, when);
    filter.frequency.exponentialRampToValueAtTime(380, when + 0.3);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(level, when + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.45);
    osc.connect(filter).connect(gain).connect(out);
    osc.start(when);
    osc.stop(when + 0.5);
  }
}

interface Chord {
  bass: number;
  notes: number[];
}

const AMBIENT: Chord[] = [
  { bass: 41, notes: [60, 64, 67, 69] }, // Fmaj9
  { bass: 38, notes: [57, 60, 64, 65] }, // Dm9
  { bass: 34, notes: [62, 65, 69, 72] }, // B♭maj9
  { bass: 36, notes: [55, 62, 64, 69] }, // C6/9
];
const BRIGHT: Chord[] = [
  { bass: 41, notes: [60, 65, 67, 69] }, // F(add9)
  { bass: 40, notes: [60, 64, 67, 72] }, // C/E
  { bass: 38, notes: [57, 60, 65, 69] }, // Dm7
  { bass: 34, notes: [58, 62, 65, 69] }, // B♭maj7
];
const PENTATONIC = [72, 74, 77, 79, 81, 84, 86, 89, 91, 93];

/** Auld Lang Syne (traditional, public domain) in F: [midi, eighths]. */
const MELODY: [number, number][] = [
  [60, 2],
  [65, 3], [65, 1], [65, 2], [69, 2], [67, 3], [65, 1], [67, 2], [69, 2], [65, 3], [65, 1], [69, 2], [72, 2], [74, 6], [74, 2],
  [72, 3], [69, 1], [69, 2], [65, 2], [67, 3], [65, 1], [67, 2], [69, 2], [65, 3], [62, 1], [62, 2], [60, 2], [65, 6], [74, 2],
  [72, 3], [69, 1], [69, 2], [65, 2], [67, 3], [65, 1], [67, 2], [74, 2], [72, 3], [69, 1], [69, 2], [72, 2], [74, 6], [77, 2],
  [72, 3], [69, 1], [69, 2], [65, 2], [67, 3], [65, 1], [67, 2], [69, 2], [65, 3], [62, 1], [62, 2], [60, 2], [65, 8],
];
const CHORDS: Record<string, Chord> = {
  F: { bass: 41, notes: [53, 57, 60, 65] },
  F7: { bass: 41, notes: [53, 57, 60, 63] },
  C7: { bass: 36, notes: [52, 55, 58, 60] },
  Bb: { bass: 46, notes: [53, 58, 62, 65] },
  Dm: { bass: 38, notes: [50, 53, 57, 62] },
  Gm7: { bass: 43, notes: [53, 55, 58, 62] },
};
/** One chord per beat, 16 bars. */
const PROGRESSION = [
  'F F F F', 'C7 C7 C7 C7', 'F F F F7', 'Bb Bb Bb Bb', 'F F F F', 'C7 C7 C7 C7', 'Dm Dm Bb C7', 'F F F F',
  'F F F F', 'Gm7 Gm7 C7 C7', 'F F Dm Dm', 'Bb Bb Bb Bb', 'F F F F', 'C7 C7 C7 C7', 'Dm Dm Bb C7', 'F F F F',
].flatMap((bar) => bar.split(' '));

type Mode = 'off' | 'ambient' | 'final' | 'song' | 'bright';

/** Generative ambience before midnight, a held chord in the last ten seconds, Auld Lang Syne after. */
export class Music {
  private readonly audio: AudioEngine;
  private readonly synth: Synth;
  private mode: Mode = 'off';
  private section: GainNode | null = null;
  private timer = 0;
  private nextChord = 0;
  private chordIndex = 0;
  private nextBell = 0;
  private nextPulse = 0;
  private pulseIndex = 0;
  private intensity = 0;
  private songEnd = 0;

  constructor(audio: AudioEngine) {
    this.audio = audio;
    this.synth = new Synth(audio);
  }

  /** 0 (hours away) to 1 (the last minute): opens the filter and adds a pulse. */
  setIntensity(value: number): void {
    this.intensity = value;
  }

  private newSection(when: number): GainNode {
    const ctx = this.audio.ctx!;
    const old = this.section;
    if (old) {
      old.gain.setTargetAtTime(0, Math.max(ctx.currentTime, when - 0.2), 0.5);
      setTimeout(() => old.disconnect(), Math.max(0, (when - ctx.currentTime) * 1000) + 5000);
    }
    const section = this.audio.gain(1, this.audio.music);
    this.audio.wet(section, 0.55);
    this.section = section;
    return section;
  }

  private ensureTimer(): void {
    if (!this.timer) this.timer = window.setInterval(() => this.schedule(), 120);
  }

  /** Generative pads and bells; `bright` is the major-key version used after midnight. */
  ambient(bright = false): void {
    const mode = bright ? 'bright' : 'ambient';
    if (!this.audio.ctx || this.mode === mode) return;
    const now = this.audio.time;
    this.newSection(now);
    this.mode = mode;
    this.nextChord = now + 0.1;
    this.nextBell = now + 1.5;
    this.nextPulse = now + 0.5;
    this.ensureTimer();
  }

  /** The last ten seconds: a suspended chord that swells until midnight. */
  final(when: number, duration: number): void {
    if (!this.audio.ctx) return;
    const out = this.newSection(when);
    this.mode = 'final';
    const notes = [41, 53, 55, 58, 60, 65];
    for (const midi of notes) this.synth.strings(out, when, midi + 12, duration - 0.3, 0.022);
    this.synth.pad(out, when, 36, duration - 0.3, 0.08, 500);
  }

  /** Midnight: resolve to F, then Auld Lang Syne twice, then a bright ambience. */
  celebrate(when: number): void {
    if (!this.audio.ctx) return;
    const out = this.newSection(when);
    this.mode = 'song';
    for (const midi of [41, 53, 57, 60, 65, 69, 72]) this.synth.strings(out, when, midi + 12, 2.6, 0.03);
    [77, 81, 84, 89].forEach((midi, i) => this.synth.bell(out, when + 0.15 + i * 0.12, midi, 0.35));
    const beat = 60 / 84;
    const start = when + 3.2;
    const passLength = (MELODY.reduce((sum, [, e]) => sum + e, 0) / 2) * beat;
    for (let pass = 0; pass < 2; pass++) this.song(out, start + pass * passLength, beat, pass === 1);
    const end = start + passLength * 2;
    for (const midi of [41, 53, 57, 60, 65]) this.synth.strings(out, end, midi + 12, 4, 0.028);
    [65, 69, 72, 77, 81].forEach((midi, i) => this.synth.bell(out, end + i * 0.18, midi + 12, 0.3));
    this.songEnd = end + 6;
    this.ensureTimer();
  }

  private song(out: AudioNode, start: number, beat: number, second: boolean): void {
    const eighth = beat / 2;
    let t = start;
    for (const [midi, length] of MELODY) {
      this.synth.piano(out, t, midi + 12, length * eighth * 0.92, second ? 0.62 : 0.52);
      if (second) this.synth.bell(out, t, midi + 24, 0.12, 2);
      t += length * eighth;
    }
    const bars = start + beat;
    let previous = '';
    let held = 0;
    PROGRESSION.forEach((name, i) => {
      const at = bars + i * beat;
      const chord = CHORDS[name];
      if (i % 2 === 0) this.synth.bass(out, at, chord.bass, beat * 1.8);
      if (name !== previous) {
        held = PROGRESSION.slice(i).findIndex((n) => n !== name);
        const span = (held < 0 ? PROGRESSION.length - i : held) * beat;
        for (const midi of chord.notes) {
          if (second) this.synth.strings(out, at, midi + 12, span - 0.1, 0.016);
          this.synth.pad(out, at, midi, span - 0.1, 0.028, 1300);
        }
        previous = name;
      }
    });
  }

  private schedule(): void {
    const ctx = this.audio.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const horizon = now + 0.7;
    if (this.mode === 'song' && now > this.songEnd) {
      this.newSection(now);
      this.mode = 'bright';
      this.nextChord = now + 0.1;
      this.nextBell = now + 1;
      this.nextPulse = now + 0.5;
    }
    if ((this.mode !== 'ambient' && this.mode !== 'bright') || !this.section) return;
    const out = this.section;
    const bright = this.mode === 'bright';
    const chords = bright ? BRIGHT : AMBIENT;
    const length = bright ? 6 : 8;
    const intensity = bright ? 0.35 : this.intensity;

    while (this.nextChord < horizon) {
      const chord = chords[this.chordIndex++ % chords.length];
      const cutoff = 700 + intensity * 1500;
      for (const midi of chord.notes) this.synth.pad(out, this.nextChord, midi, length + 0.5, 0.034, cutoff);
      this.synth.bass(out, this.nextChord, chord.bass, length * 0.9, 0.12 + intensity * 0.06);
      this.nextChord += length;
    }
    while (this.nextBell < horizon) {
      if (Math.random() < 0.3 + intensity * 0.2) {
        const midi = PENTATONIC[Math.floor(Math.random() * PENTATONIC.length)];
        this.synth.bell(out, this.nextBell, midi, 0.12 + Math.random() * 0.14);
      }
      this.nextBell += 0.5;
    }
    if (intensity > 0.45) {
      const step = 60 / 96 / 2;
      while (this.nextPulse < horizon) {
        const chord = chords[(this.chordIndex + chords.length - 1) % chords.length];
        const tones = [...chord.notes, chord.notes[1] + 12];
        const midi = tones[this.pulseIndex++ % tones.length];
        this.synth.pluck(out, this.nextPulse, midi, 0.025 + (intensity - 0.45) * 0.07);
        this.nextPulse += step;
      }
    } else {
      this.nextPulse = horizon;
    }
  }

  stop(): void {
    if (this.audio.ctx) this.newSection(this.audio.time);
    this.mode = 'off';
  }
}
