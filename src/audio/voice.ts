import type { AudioEngine } from './engine.ts';

interface Manifest {
  voice: string;
  clips: Record<string, { file: string; text: string; duration: number }>;
}

interface Clip {
  buffer: AudioBuffer;
  /** Seconds of near-silence before the word starts, skipped so words land on the beat. */
  onset: number;
}

/** The announcer: pre-rendered clips scheduled on the audio clock, with speech synthesis as a backup. */
export class VoiceOver {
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

  /** Downloads the clips early (small MP3s); decoding waits for the AudioContext. */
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
          /* undecodable clip: the speech fallback covers it */
        }
      }),
    ).then(() => undefined);
    return this.decoding;
  }

  has(id: string): boolean {
    return this.clips.has(id) || !!this.manifest?.clips[id];
  }

  /** Plays `id` so the spoken word starts at audio time `when`. */
  play(id: string, when: number, clockDelayMs: number): void {
    if (!this.audio.running) return;
    const clip = this.clips.get(id);
    if (!clip) {
      const text = this.manifest?.clips[id]?.text;
      if (text) this.speak(text, clockDelayMs);
      return;
    }
    const ctx = this.audio.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = clip.buffer;
    const gain = this.audio.gain(1, this.audio.voice);
    this.audio.wet(gain, 0.14);
    source.connect(gain);
    const start = Math.max(ctx.currentTime, when);
    const skip = clip.onset + Math.max(0, ctx.currentTime - when);
    if (skip >= clip.buffer.duration) return;
    source.start(start, skip);
    this.audio.track(source);
    this.audio.duck(start, clip.buffer.duration - skip);
  }

  private speak(text: string, delayMs: number): void {
    if (!('speechSynthesis' in window)) return;
    setTimeout(() => {
      const utterance = new SpeechSynthesisUtterance(text.replace('!', ''));
      const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
      utterance.voice = voices.find((v) => /natural|neural|google us|samantha|aria|jenny/i.test(v.name)) ?? voices[0] ?? null;
      utterance.rate = 1.05;
      speechSynthesis.speak(utterance);
    }, Math.max(0, delayMs - 60));
  }
}
