/** Owns the AudioContext and the mix: music, effects and voice buses, a shared reverb, a limiter. */
export class AudioEngine {
  ctx: AudioContext | null = null;
  music!: GainNode;
  sfx!: GainNode;
  voice!: GainNode;
  reverb!: ConvolverNode;
  noise!: AudioBuffer;
  enabled = false;
  private master!: GainNode;
  private musicDuck!: GainNode;
  private sfxDuck!: GainNode;
  private readonly live = new Set<AudioScheduledSourceNode>();

  get running(): boolean {
    return !!this.ctx && this.ctx.state === 'running' && this.enabled;
  }

  get time(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Call from a user gesture: browsers only allow audio after one. */
  async unlock(): Promise<boolean> {
    if (!this.ctx) this.create();
    try {
      if (this.ctx!.state !== 'running') await this.ctx!.resume();
    } catch {
      return false;
    }
    return this.ctx!.state === 'running';
  }

  private create(): void {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 10;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.22;
    limiter.connect(ctx.destination);

    this.master = this.gain(0, limiter);
    this.musicDuck = this.gain(1, this.master);
    this.sfxDuck = this.gain(1, this.master);
    this.music = this.gain(0.5, this.musicDuck);
    this.sfx = this.gain(0.72, this.sfxDuck);
    this.voice = this.gain(1, this.master);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(3.4, 2.8);
    this.reverb.connect(this.gain(0.55, this.master));

    const length = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  }

  gain(value: number, destination?: AudioNode): GainNode {
    const node = this.ctx!.createGain();
    node.gain.value = value;
    if (destination) node.connect(destination);
    return node;
  }

  /** Stereo decaying noise, darker as it fades: a soft hall. */
  private impulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      let low = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        low += (Math.random() * 2 - 1 - low) * (0.55 - 0.4 * t);
        data[i] = low * (1 - t) ** decay * (i < ctx.sampleRate * 0.012 ? 0 : 1);
      }
    }
    return buffer;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!this.ctx) return;
    const g = this.master.gain;
    g.cancelScheduledValues(this.ctx.currentTime);
    g.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, on ? 0.25 : 0.08);
  }

  /** Lowers music and effects while the announcer speaks. */
  duck(when: number, duration: number): void {
    if (!this.ctx) return;
    for (const [node, depth] of [[this.musicDuck, 0.35], [this.sfxDuck, 0.5]] as const) {
      node.gain.setTargetAtTime(depth, Math.max(this.ctx.currentTime, when - 0.08), 0.04);
      node.gain.setTargetAtTime(1, when + duration, 0.25);
    }
  }

  /** Registers a source so a jump in time can silence it. */
  track(source: AudioScheduledSourceNode): void {
    this.live.add(source);
    source.addEventListener('ended', () => this.live.delete(source));
  }

  stopTracked(): void {
    for (const source of this.live) {
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
    }
    this.live.clear();
  }

  /** Sends `node` to the reverb at `amount`. */
  wet(node: AudioNode, amount: number): void {
    node.connect(this.gain(amount, this.reverb));
  }

  panner(pan: number, destination: AudioNode): StereoPannerNode {
    const node = this.ctx!.createStereoPanner();
    node.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(destination);
    return node;
  }

  noiseSource(): AudioBufferSourceNode {
    const source = this.ctx!.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    return source;
  }
}
