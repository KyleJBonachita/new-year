import type { AudioEngine } from './engine.ts';

interface Manifest {
  clips: Record<string, { file: string; text?: string; duration: number }>;
}

interface Clip {
  buffer: AudioBuffer;
  /** Seconds of near-silence before the sound starts, skipped so words land on the beat. */
  onset: number;
}

export interface PlayOptions {
  gain?: number;
  /** Reverb send. */
  wet?: number;
  /** Seconds to lower music and effects (0 = no ducking). Defaults to the clip length. */
  duck?: number;
  /** Playback rate (pitch and speed). */
  rate?: number;
  /** Stereo position, −1 (left) to 1 (right). */
  pan?: number;
  /** Low-pass cutoff in Hz, for distant sounds. */
  lowpass?: number;
  bus?: 'voice' | 'sfx';
}

export interface Loop {
  gain: GainNode;
  stop: (when: number, fade: number) => void;
}

/** A set of pre-rendered clips (announcer or crowd), decoded once and scheduled on the audio clock. */
export class ClipBank {
  private readonly audio: AudioEngine;
  private readonly base: string;
  private manifest: Manifest | null = null;
  private readonly files = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly clips = new Map<string, Clip>();
  private decoding: Promise<void> | null = null;

  constructor(audio: AudioEngine, base: string) {
    this.audio = audio;
    this.base = base;
  }

  /** Downloads the clips early; decoding waits for the AudioContext. */
  async prefetch(): Promise<void> {
    try {
      const response = await fetch(new URL('manifest.json', this.base));
      if (!response.ok) return;
      this.manifest = (await response.json()) as Manifest;
      for (const [id, clip] of Object.entries(this.manifest.clips)) {
        this.files.set(id, fetch(new URL(clip.file, this.base)).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null));
      }
    } catch {
      this.manifest = null;
    }
  }

  decode(): Promise<void> {
    const ctx = this.audio.ctx;
    if (!ctx) return Promise.resolve();
    this.decoding ??= Promise.all(
      [...this.files.entries()].map(async ([id, file]) => {
        const data = await file;
        if (!data) return;
        try {
          const buffer = await ctx.decodeAudioData(data.slice(0));
          const samples = buffer.getChannelData(0);
          let first = 0;
          while (first < samples.length && Math.abs(samples[first]) < 0.02) first++;
          this.clips.set(id, { buffer, onset: Math.max(0, first / buffer.sampleRate - 0.006) });
        } catch {
          /* undecodable clip: callers fall back */
        }
      }),
    ).then(() => undefined);
    return this.decoding;
  }

  /** True when the clip exists (decoded, or listed and still loading). */
  has(id: string): boolean {
    return this.clips.has(id) || !!this.manifest?.clips[id];
  }

  ready(id: string): boolean {
    return this.clips.has(id);
  }

  /** Decoded clip ids starting with `prefix` (e.g. every "boom-"). */
  ids(prefix: string): string[] {
    return [...this.clips.keys()].filter((id) => id.startsWith(prefix));
  }

  /** Plays `id` so the sound starts at audio time `when` (skipping ahead if `when` has passed). */
  play(id: string, when: number, options: PlayOptions = {}): boolean {
    const clip = this.clips.get(id);
    if (!this.audio.running || !clip) return false;
    const ctx = this.audio.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = clip.buffer;
    const rate = options.rate ?? 1;
    source.playbackRate.value = rate;
    const bus = options.bus === 'sfx' ? this.audio.sfx : this.audio.voice;
    const gain = this.audio.gain(options.gain ?? 1, options.pan ? this.audio.panner(options.pan, bus) : bus);
    this.audio.wet(gain, options.wet ?? 0.14);
    if (options.lowpass) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = options.lowpass;
      source.connect(filter).connect(gain);
    } else {
      source.connect(gain);
    }
    const start = Math.max(ctx.currentTime, when);
    const skip = clip.onset + Math.max(0, ctx.currentTime - when) * rate;
    if (skip >= clip.buffer.duration) return false;
    source.start(start, skip);
    this.audio.track(source);
    const duck = options.duck ?? (clip.buffer.duration - skip) / rate;
    if (duck > 0) this.audio.duck(start, duck);
    return true;
  }

  /** Starts a seamless loop that fades in to `level`. */
  loop(id: string, when: number, level: number, fadeIn: number): Loop | null {
    const clip = this.clips.get(id);
    if (!this.audio.running || !clip) return null;
    const ctx = this.audio.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = clip.buffer;
    source.loop = true;
    source.loopStart = clip.onset;
    source.loopEnd = Math.max(clip.onset + 1, clip.buffer.duration - 0.04);
    const gain = this.audio.gain(0, this.audio.voice);
    this.audio.wet(gain, 0.2);
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(level, when + fadeIn);
    source.connect(gain);
    source.start(when, Math.random() * clip.buffer.duration * 0.5);
    this.audio.track(source);
    return {
      gain,
      stop: (at, fade) => {
        gain.gain.cancelScheduledValues(at);
        gain.gain.setTargetAtTime(0, at, fade / 4);
        try {
          source.stop(at + fade + 0.1);
        } catch {
          /* already stopped */
        }
      },
    };
  }

  /** Spoken fallback for the announcer when a clip is missing. */
  speak(id: string, delayMs: number): void {
    const text = this.manifest?.clips[id]?.text;
    if (!text || !('speechSynthesis' in window) || !this.audio.running) return;
    setTimeout(() => {
      const utterance = new SpeechSynthesisUtterance(text.replace('!', ''));
      const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
      utterance.voice = voices.find((v) => /natural|neural|google us|samantha|aria|jenny/i.test(v.name)) ?? voices[0] ?? null;
      utterance.rate = 1.05;
      speechSynthesis.speak(utterance);
    }, Math.max(0, delayMs - 60));
  }
}
