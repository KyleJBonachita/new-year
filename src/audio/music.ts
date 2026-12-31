import type { AudioEngine } from './engine.ts';

const mtof = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Small synth voices. Every note is a handful of nodes routed into the current section. */
class Synth {
  private readonly audio: AudioEngine;
  constructor(audio: AudioEngine) {
    this.audio = audio;
  }

  private get ctx(): AudioContext {
    return this.audio.ctx!;
  }

  private env(param: AudioParam, when: number, peak: number, attack: number, decay: number): void {
    param.setValueAtTime(0.0001, when);
    param.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + attack);
    param.exponentialRampToValueAtTime(0.0001, when + attack + decay);
  }

  private noise(when: number, duration: number): AudioBufferSourceNode {
    const source = this.audio.noiseSource();
    source.start(when, Math.random() * 1.5);
    source.stop(when + duration);
    return source;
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
      osc.connect(this.audio.gain(amp * 0.33, filter));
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
    this.env(amp.gain, when, 0.22 * velocity, 0.005, 2.6);
    carrier.connect(amp).connect(out);
    for (const o of [carrier, mod]) {
      o.start(when);
      o.stop(when + 2.7);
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
    filter.frequency.setValueAtTime(900, when);
    filter.frequency.exponentialRampToValueAtTime(320, when + Math.min(0.3, duration));
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(level, when + 0.01);
    gain.gain.exponentialRampToValueAtTime(level * 0.5, when + duration * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration + 0.08);
    filter.connect(gain).connect(out);
    for (const [type, mult, amp] of [['sine', 1, 1], ['sawtooth', 1, 0.35], ['triangle', 2, 0.2]] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = mtof(midi) * mult;
      osc.connect(this.audio.gain(amp, filter));
      osc.start(when);
      osc.stop(when + duration + 0.1);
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
    this.env(gain.gain, when, level, 0.004, 0.42);
    osc.connect(filter).connect(gain).connect(out);
    osc.start(when);
    osc.stop(when + 0.5);
  }

  /** Bright, bouncy lead for the party hook. */
  lead(out: AudioNode, when: number, midi: number, duration: number, level = 0.1): void {
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2;
    filter.frequency.setValueAtTime(5200, when);
    filter.frequency.exponentialRampToValueAtTime(2000, when + 0.18);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(level, when + 0.008);
    gain.gain.setTargetAtTime(level * 0.6, when + 0.05, 0.1);
    gain.gain.setTargetAtTime(0.0001, when + duration, 0.05);
    filter.connect(gain).connect(out);
    const vibrato = ctx.createOscillator();
    vibrato.frequency.value = 5.6;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, when);
    depth.gain.linearRampToValueAtTime(10, when + Math.min(0.4, duration));
    vibrato.connect(depth);
    const end = when + duration + 0.35;
    for (const [type, detune, amp] of [['square', 0, 0.5], ['sawtooth', 8, 0.45], ['triangle', -1200, 0.5]] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = mtof(midi);
      osc.detune.value = detune;
      depth.connect(osc.detune);
      osc.connect(this.audio.gain(amp, filter));
      osc.start(when);
      osc.stop(end);
    }
    vibrato.start(when);
    vibrato.stop(end);
  }

  /** Short bright chord hit (goes through the pumping bus). */
  stab(out: AudioNode, when: number, notes: number[], level = 0.05): void {
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(4200, when);
    filter.frequency.exponentialRampToValueAtTime(1300, when + 0.16);
    const gain = ctx.createGain();
    this.env(gain.gain, when, level, 0.005, 0.2);
    filter.connect(gain).connect(out);
    for (const midi of notes) {
      for (const detune of [-11, 11]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = mtof(midi);
        osc.detune.value = detune;
        osc.connect(filter);
        osc.start(when);
        osc.stop(when + 0.25);
      }
    }
  }

  kick(out: AudioNode, when: number, level = 0.9): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(155, when);
    osc.frequency.exponentialRampToValueAtTime(46, when + 0.12);
    const gain = ctx.createGain();
    this.env(gain.gain, when, level, 0.003, 0.34);
    osc.connect(gain).connect(out);
    osc.start(when);
    osc.stop(when + 0.4);
    const click = ctx.createBiquadFilter();
    click.type = 'highpass';
    click.frequency.value = 2500;
    const clickGain = ctx.createGain();
    this.env(clickGain.gain, when, level * 0.25, 0.001, 0.012);
    this.noise(when, 0.03).connect(click).connect(clickGain).connect(out);
  }

  clap(out: AudioNode, when: number, level = 0.32): void {
    const ctx = this.ctx;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1300;
    band.Q.value = 0.9;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    for (const [offset, peak] of [[0, 1], [0.011, 0.8], [0.022, 0.9]] as const) {
      gain.gain.exponentialRampToValueAtTime(level * peak, when + offset + 0.002);
      gain.gain.exponentialRampToValueAtTime(level * 0.2, when + offset + 0.01);
    }
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.2);
    this.noise(when, 0.22).connect(band).connect(gain).connect(out);
  }

  hat(out: AudioNode, when: number, open: boolean, level = 0.08): void {
    const ctx = this.ctx;
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = open ? 6500 : 8000;
    const gain = ctx.createGain();
    this.env(gain.gain, when, level, 0.002, open ? 0.24 : 0.045);
    this.noise(when, open ? 0.3 : 0.07).connect(high).connect(gain).connect(out);
  }

  snare(out: AudioNode, when: number, level = 0.25): void {
    const ctx = this.ctx;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1900;
    band.Q.value = 0.7;
    const gain = ctx.createGain();
    this.env(gain.gain, when, level, 0.002, 0.15);
    this.noise(when, 0.2).connect(band).connect(gain).connect(out);
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(220, when);
    body.frequency.exponentialRampToValueAtTime(160, when + 0.08);
    const bodyGain = ctx.createGain();
    this.env(bodyGain.gain, when, level * 0.6, 0.002, 0.09);
    body.connect(bodyGain).connect(out);
    body.start(when);
    body.stop(when + 0.12);
  }

  crash(out: AudioNode, when: number, level = 0.16): void {
    const ctx = this.ctx;
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 4800;
    const gain = ctx.createGain();
    this.env(gain.gain, when, level, 0.003, 1.8);
    this.noise(when, 2).connect(high).connect(gain).connect(out);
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

const CHORDS: Record<string, Chord> = {
  F: { bass: 41, notes: [53, 57, 60, 65] },
  F7: { bass: 41, notes: [53, 57, 60, 63] },
  C: { bass: 36, notes: [52, 55, 60, 64] },
  C7: { bass: 36, notes: [52, 55, 58, 60] },
  Bb: { bass: 46, notes: [53, 58, 62, 65] },
  Dm: { bass: 38, notes: [50, 53, 57, 62] },
  Gm7: { bass: 43, notes: [53, 55, 58, 62] },
};

/** Auld Lang Syne (traditional, public domain) in F: [midi, eighths]. The first note is the pickup. */
const MELODY: [number, number][] = [
  [60, 2],
  [65, 3], [65, 1], [65, 2], [69, 2], [67, 3], [65, 1], [67, 2], [69, 2], [65, 3], [65, 1], [69, 2], [72, 2], [74, 6], [74, 2],
  [72, 3], [69, 1], [69, 2], [65, 2], [67, 3], [65, 1], [67, 2], [69, 2], [65, 3], [62, 1], [62, 2], [60, 2], [65, 6], [74, 2],
  [72, 3], [69, 1], [69, 2], [65, 2], [67, 3], [65, 1], [67, 2], [74, 2], [72, 3], [69, 1], [69, 2], [72, 2], [74, 6], [77, 2],
  [72, 3], [69, 1], [69, 2], [65, 2], [67, 3], [65, 1], [67, 2], [69, 2], [65, 3], [62, 1], [62, 2], [60, 2], [65, 8],
];
/** One chord per beat for the 16 bars of Auld Lang Syne. */
const PROGRESSION = [
  'F F F F', 'C7 C7 C7 C7', 'F F F F7', 'Bb Bb Bb Bb', 'F F F F', 'C7 C7 C7 C7', 'Dm Dm Bb C7', 'F F F F',
  'F F F F', 'Gm7 Gm7 C7 C7', 'F F Dm Dm', 'Bb Bb Bb Bb', 'F F F F', 'C7 C7 C7 C7', 'Dm Dm Bb C7', 'F F F F',
].flatMap((bar) => bar.split(' '));

/** The party hook over F – C – Dm – B♭: [sixteenth step, midi, length in sixteenths] per bar. */
const HOOK: [number, number, number][][] = [
  [[0, 72, 2], [2, 69, 1], [3, 72, 1], [4, 77, 3], [7, 76, 1], [8, 77, 2], [10, 79, 2], [12, 81, 4]],
  [[0, 79, 2], [2, 77, 2], [4, 76, 2], [6, 74, 2], [8, 72, 4], [12, 67, 2], [14, 72, 2]],
  [[0, 74, 2], [2, 72, 1], [3, 74, 1], [4, 77, 3], [7, 76, 1], [8, 74, 2], [10, 72, 2], [12, 69, 4]],
  [[0, 70, 2], [2, 72, 2], [4, 74, 2], [6, 77, 2], [8, 79, 6], [14, 77, 2]],
  [[0, 72, 2], [2, 69, 1], [3, 72, 1], [4, 77, 3], [7, 76, 1], [8, 77, 2], [10, 79, 2], [12, 81, 4]],
  [[0, 79, 2], [2, 77, 2], [4, 76, 2], [6, 77, 2], [8, 79, 2], [10, 81, 2], [12, 84, 4]],
  [[0, 81, 2], [2, 79, 2], [4, 77, 2], [6, 74, 2], [8, 72, 2], [10, 74, 2], [12, 77, 4]],
  [[0, 79, 4], [4, 77, 2], [6, 76, 2], [8, 77, 8]],
];
const HOOK_CHORDS = ['F', 'C', 'Dm', 'Bb'];

type Section = 'intro' | 'hook' | 'auld' | 'outro';
const PLAN: [Section, number][] = [['intro', 1], ['hook', 8], ['auld', 16], ['hook', 8], ['auld', 16], ['hook', 8], ['outro', 2]];
const BPM = 124;

interface Event {
  t: number;
  run: (t: number) => void;
}

type Mode = 'off' | 'ambient' | 'final' | 'party' | 'bright';

/** Generative ambience before midnight, a held chord in the last ten seconds, a party after. */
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
  private events: Event[] = [];
  private eventIndex = 0;
  private partyEnd = 0;

  constructor(audio: AudioEngine) {
    this.audio = audio;
    this.synth = new Synth(audio);
  }

  /** 0 (hours away) to 1 (the last minute): opens the filter and adds a pulse. */
  setIntensity(value: number): void {
    this.intensity = value;
  }

  private newSection(when: number, reverb = 0.55): GainNode {
    const ctx = this.audio.ctx!;
    const old = this.section;
    if (old) {
      old.gain.setTargetAtTime(0, Math.max(ctx.currentTime, when - 0.2), 0.5);
      setTimeout(() => old.disconnect(), Math.max(0, (when - ctx.currentTime) * 1000) + 5000);
    }
    const section = this.audio.gain(1, this.audio.music);
    this.audio.wet(section, reverb);
    this.section = section;
    this.events = [];
    this.eventIndex = 0;
    return section;
  }

  private ensureTimer(): void {
    if (!this.timer) this.timer = window.setInterval(() => this.schedule(), 100);
  }

  /** Generative pads and bells; `bright` is the major-key version used after the party. */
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
    for (const midi of [41, 53, 55, 58, 60, 65]) this.synth.strings(out, when, midi + 12, duration - 0.3, 0.02);
    this.synth.pad(out, when, 36, duration - 0.3, 0.07, 500);
  }

  /** Midnight: a big F major chord, then about two minutes of party music. */
  celebrate(when: number): void {
    if (!this.audio.ctx) return;
    const out = this.newSection(when, 0.22);
    out.gain.setValueAtTime(0.75, when);
    out.gain.linearRampToValueAtTime(1.4, when + 30);
    this.mode = 'party';
    for (const midi of [41, 53, 57, 60, 65, 69, 72]) this.synth.strings(out, when, midi + 12, 1.6, 0.026);
    [77, 81, 84, 89].forEach((midi, i) => this.synth.bell(out, when + 0.1 + i * 0.1, midi, 0.3));
    this.events = this.party(out, when + 5.5);
    this.eventIndex = 0;
    this.ensureTimer();
  }

  /** Builds the party arrangement as timed events, scheduled a little ahead by `schedule()`. */
  private party(out: GainNode, start: number): Event[] {
    const beat = 60 / BPM;
    const bar = beat * 4;
    const step = beat / 4;
    const s = this.synth;
    const drums = this.audio.gain(0.95, out);
    const pump = this.audio.gain(1, out);
    const leadBus = this.audio.gain(1, out);
    this.audio.wet(leadBus, 0.25);
    const events: Event[] = [];
    const at = (t: number, run: (t: number) => void) => events.push({ t, run });

    let barIndex = 0;
    for (const [section, bars] of PLAN) {
      for (let b = 0; b < bars; b++, barIndex++) {
        const t0 = start + barIndex * bar;
        const chordAt = (beatIndex: number): Chord =>
          section === 'auld' ? CHORDS[PROGRESSION[b * 4 + beatIndex]]
            : section === 'hook' ? CHORDS[HOOK_CHORDS[b % 4]]
              : section === 'intro' ? CHORDS.C7 : CHORDS.F;

        if (section === 'intro') {
          for (let i = 0; i < 16; i++) at(t0 + i * step, (t) => s.snare(drums, t, 0.05 + (i / 16) * 0.22));
          at(t0, (t) => chordAt(0).notes.forEach((m) => s.strings(out, t, m + 12, bar - 0.1, 0.018)));
          continue;
        }
        if (section === 'outro') {
          if (b === 0) {
            at(t0, (t) => {
              s.kick(drums, t);
              s.crash(drums, t, 0.2);
              CHORDS.F.notes.forEach((m) => s.strings(out, t, m + 12, bar * 1.5, 0.03));
              s.bass(out, t, CHORDS.F.bass, bar * 1.2, 0.2);
            });
            [77, 81, 84, 89, 93].forEach((m, i) => at(t0 + i * step * 2, (t) => s.bell(out, t, m, 0.28)));
          }
          continue;
        }

        if (b === 0) at(t0, (t) => s.crash(drums, t));
        for (let i = 0; i < 16; i++) {
          const t = t0 + i * step;
          const chord = chordAt(Math.floor(i / 4));
          if (i % 4 === 0) {
            at(t, (time) => {
              s.kick(drums, time);
              pump.gain.setValueAtTime(0.3, time);
              pump.gain.setTargetAtTime(1, time + 0.02, 0.08);
            });
          }
          if (i === 4 || i === 12) at(t, (time) => s.clap(drums, time));
          if (i % 4 === 2) at(t, (time) => s.hat(drums, time, true, 0.06));
          else if (i % 2 === 1) at(t, (time) => s.hat(drums, time, false, 0.045));
          if (i % 4 === 2) {
            at(t, (time) => {
              s.bass(out, time, chord.bass + 12, step * 1.6, 0.2);
              s.stab(pump, time, chord.notes.map((m) => m + 12), 0.035);
            });
          }
          if (i === 0) at(t, (time) => s.bass(out, time, chord.bass, step * 1.2, 0.17));
        }
        if (b === bars - 1 && section === 'hook') {
          for (let i = 12; i < 16; i++) at(t0 + i * step, (t) => s.snare(drums, t, 0.12 + (i - 12) * 0.04));
        }

        if (section === 'hook') {
          for (const [i, midi, length] of HOOK[b % 8]) {
            at(t0 + i * step, (t) => {
              s.lead(leadBus, t, midi, length * step * 0.92, 0.075);
              if (barIndex % 16 >= 8) s.bell(leadBus, t, midi + 12, 0.1, 2);
            });
          }
        }
      }

      if (section === 'auld') {
        const sectionStart = start + (barIndex - bars) * bar;
        let t = sectionStart - beat;
        for (const [midi, eighths] of MELODY) {
          const length = (eighths * beat) / 2;
          at(t, (time) => {
            s.lead(leadBus, time, midi + 12, length * 0.9, 0.07);
            s.bell(leadBus, time, midi + 24, 0.08, 2);
          });
          t += length;
        }
      }
    }
    this.partyEnd = start + barIndex * bar + 3;
    return events.sort((a, b) => a.t - b.t);
  }

  private schedule(): void {
    const ctx = this.audio.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const horizon = now + 0.6;
    if (this.mode === 'party') {
      while (this.eventIndex < this.events.length && this.events[this.eventIndex].t < horizon) {
        const event = this.events[this.eventIndex++];
        if (event.t >= now - 0.05) event.run(Math.max(now, event.t));
      }
      if (now > this.partyEnd) this.ambient(true);
      return;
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
      this.synth.bass(out, this.nextChord, chord.bass, length * 0.9, 0.1 + intensity * 0.05);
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
