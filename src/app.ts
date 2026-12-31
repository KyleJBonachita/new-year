import { AudioEngine } from './audio/engine.ts';
import { Music } from './audio/music.ts';
import { Sfx } from './audio/sfx.ts';
import { ClipBank, type Loop } from './audio/voice.ts';
import { buildShareUrl, type AppConfig } from './config.ts';
import { ShowDirector } from './fireworks/director.ts';
import { FireworksEngine } from './fireworks/engine.ts';
import { createRenderer, type Renderer } from './fireworks/renderer.ts';
import { Clock } from './lib/clock.ts';
import { computeCountdown, type CountdownState, type Phase } from './lib/countdown.ts';
import { pad2 } from './lib/time.ts';
import { CueTimeline, type Cue, type CueContext } from './lib/timeline.ts';
import { CelebrationView } from './ui/celebration-view.ts';
import { Confetti } from './ui/confetti.ts';
import { CountdownView } from './ui/countdown-view.ts';
import { $, announce, play, toast } from './ui/dom.ts';
import { FinalView } from './ui/final-view.ts';
import { setupEmbed, setupShare } from './ui/share.ts';
import { WorldView } from './ui/world-view.ts';

const AUDIO_LEAD = 1.2;

export class App {
  private readonly config: AppConfig;
  private readonly root = $('#app');
  private readonly clock = new Clock();
  private readonly audio = new AudioEngine();
  private readonly sfx = new Sfx(this.audio);
  private readonly music = new Music(this.audio);
  private readonly announcer = new ClipBank(this.audio, new URL('audio/voice/', document.baseURI).toString());
  private readonly crowd = new ClipBank(this.audio, new URL('audio/crowd/', document.baseURI).toString());
  private readonly samples = new ClipBank(this.audio, new URL('audio/sfx/', document.baseURI).toString());
  private recentBursts: number[] = [];
  private bed: Loop | null = null;
  private userMuted = false;
  private readonly engine: FireworksEngine;
  private readonly director: ShowDirector;
  private readonly renderer: Renderer;
  private readonly confetti = new Confetti($<HTMLCanvasElement>('#confetti'));
  private readonly countdown: CountdownView;
  private readonly finalView: FinalView;
  private readonly celebration: CelebrationView;
  private readonly world: WorldView;
  private readonly timeline: CueTimeline;
  private readonly share: { open: () => void };
  private readonly embed: { open: () => void };
  private state: CountdownState;
  private phase: Phase | null = null;
  private second = -1;
  private lastFrame = 0;
  private dim = 0;
  private exposureKick = 0;
  private entered = false;
  private soundOn = false;
  private pixelRatio: number;
  private slow = 0;

  constructor(config: AppConfig) {
    this.config = config;
    const mobile = matchMedia('(pointer: coarse)').matches;
    const capacity = mobile ? 9000 : 16000;
    this.engine = new FireworksEngine(capacity);
    this.engine.reducedMotion = config.reducedMotion;
    this.engine.quality = (mobile || navigator.hardwareConcurrency <= 4 ? 0.75 : 1) * (config.reducedMotion ? 0.7 : 1);
    this.director = new ShowDirector(this.engine);
    this.director.calm = (config.embed ? 0.75 : 1) * (config.reducedMotion ? 0.5 : 1);
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75);
    this.renderer = createRenderer($<HTMLCanvasElement>('#sky'), capacity + 200);
    this.countdown = new CountdownView(config);
    this.finalView = new FinalView(config.reducedMotion);
    this.celebration = new CelebrationView(config);
    this.world = new WorldView(config.timeZone);
    this.state = computeCountdown(this.clock.now(), config.timeZone);
    this.timeline = new CueTimeline(this.cues());
    this.share = setupShare(config, () => this.state.year);
    this.embed = setupEmbed(config, () => this.state.year);
    this.engine.onEvent = (event) => this.sound(event);
  }

  start(): void {
    this.root.classList.toggle('is-embed', this.config.embed);
    this.root.classList.toggle('reduced-motion', this.config.reducedMotion);
    this.root.dataset.renderer = this.renderer.kind;
    this.resize();
    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => this.resize(), 120);
    });
    this.bindUi();
    void document.fonts.load('800 120px "Manrope Variable"');
    void this.announcer.prefetch();
    void this.crowd.prefetch();
    void this.samples.prefetch();
    void this.clock.sync().then((offset) => {
      if (Math.abs(offset) > 2000) toast(`Clock synced: this device is ${Math.round(Math.abs(offset) / 1000)}s ${offset < 0 ? 'fast' : 'slow'}`, 4200);
    });

    $('#gate-year').textContent = String(this.state.year);
    if (this.config.preview) $('#gate-kicker').textContent = `Preview · midnight in ${this.config.preview} seconds`;
    if (this.config.embed || this.config.muted) this.enter(false);

    this.tick(this.clock.now());
    requestAnimationFrame(this.frame);
    window.setInterval(() => this.tick(this.clock.now()), 250);
  }

  /** Everything that happens at a set moment around midnight. */
  private cues(): Cue[] {
    const exact = (context: CueContext) => this.audio.time + (context.at - this.clock.now()) / 1000;
    const at = (context: CueContext) => Math.max(this.audio.time, exact(context));
    const announce = (id: string) => (context: CueContext) => {
      if (!this.announcer.play(id, exact(context))) this.announcer.speak(id, context.at - this.clock.now());
    };
    const cues: Cue[] = [
      { id: 'say-minute', offset: -60, lead: AUDIO_LEAD, run: announce('one-minute') },
      { id: 'say-thirty', offset: -30, lead: AUDIO_LEAD, run: announce('thirty-seconds') },
      { id: 'crowd-bed', offset: -60, lead: AUDIO_LEAD, maxLate: 58, run: (c) => this.startBed(at(c)) },
      { id: 'crowd-30', offset: -30, lead: AUDIO_LEAD, maxLate: 18, run: (c) => this.bed?.gain.gain.setTargetAtTime(0.4, at(c), 1.5) },
      { id: 'crowd-12', offset: -12.5, lead: AUDIO_LEAD, maxLate: 2, run: (c) => {
        this.bed?.gain.gain.setTargetAtTime(0.55, at(c), 0.8);
        this.crowd.play('woo', exact(c), { gain: 0.5, wet: 0.3, duck: 0 });
      } },
      { id: 'crowd-countdown', offset: -10, lead: AUDIO_LEAD, maxLate: 9, run: (c) => this.crowd.play('countdown', exact(c), { gain: 1, wet: 0.2, duck: 10 }) },
      {
        id: 'final-music', offset: -10, lead: AUDIO_LEAD, maxLate: 4,
        run: (context) => {
          if (!this.audio.running) return;
          const start = at(context);
          const midnight = this.audio.time + (this.state.midnight - this.clock.now()) / 1000;
          this.music.final(start, midnight - start);
          this.sfx.riser(start, midnight - start);
        },
      },
      { id: 'finale', offset: -4.5, maxLate: 6, run: () => this.director.scheduleFinale(this.state.midnight, this.state.year, this.config.to) },
      {
        id: 'midnight', offset: 0, lead: AUDIO_LEAD, maxLate: 1.5,
        run: (context) => {
          if (!this.audio.running) return;
          const when = at(context);
          if (!this.crowd.play('midnight', exact(context), { gain: 1, wet: 0.22, duck: 1.6 })) {
            announce('happy-new-year')(context);
            this.sfx.applause(when + 0.25, 8);
          }
          const booms = this.samples.ids('boom-');
          if (booms.length) {
            this.samples.play(booms[0], exact(context), { gain: 1, rate: 0.82, bus: 'sfx', duck: 0, wet: 0.35 });
            this.samples.play(booms[booms.length - 1], exact(context) + 0.06, { gain: 0.8, rate: 0.9, pan: 0.4, bus: 'sfx', duck: 0, wet: 0.35 });
          } else {
            this.sfx.impact(when);
          }
          this.music.celebrate(when);
          if (this.bed) {
            this.bed.gain.gain.setTargetAtTime(0.3, when, 0.3);
            this.bed.stop(when + 10, 24);
            this.bed = null;
          }
        },
      },
    ];
    for (let n = 10; n >= 1; n--) {
      cues.push({
        id: `count-${n}`, offset: -n, lead: AUDIO_LEAD, maxLate: 0.3,
        run: (context) => {
          if (!this.audio.running || this.crowd.ready('countdown')) return;
          announce(String(n))(context);
        },
      });
    }
    for (let s = 60; s > 10; s--) {
      cues.push({ id: `tick-${s}`, offset: -s, lead: AUDIO_LEAD, maxLate: 0.2, run: (c) => this.sfx.tick(at(c), s % 10 === 0) });
    }
    return cues;
  }

  /** A real party crowd under the final minute, getting louder towards midnight. */
  private startBed(when: number): void {
    const left = this.state.remaining / 1000;
    if (this.bed || !this.audio.running || left <= 0 || left > 61) return;
    this.bed = this.crowd.loop('bed', when, left > 30 ? 0.3 : left > 12 ? 0.4 : 0.55, left > 50 ? 6 : 2);
  }

  private sound(event: Parameters<FireworksEngine['onEvent']>[0]): void {
    if (!this.audio.running) return;
    const t = this.audio.time;
    const pan = event.x * 2 - 1;
    const pick = (ids: string[]) => ids[Math.floor(Math.random() * ids.length)];
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    if (event.type === 'launch') {
      const whistles = this.samples.ids('whistle-');
      if (event.whistle && whistles.length) {
        this.samples.play(pick(whistles), t + 0.02, { gain: 0.22, pan: pan * 0.8, rate: rand(0.9, 1.15), lowpass: 7000, bus: 'sfx', duck: 0, wet: 0.25 });
      } else {
        this.sfx.launch(t + 0.01, pan, false, event.flight);
      }
      return;
    }
    const distance = Math.min(0.8, Math.max(0, (0.42 - event.y) * 1.4) + Math.random() * 0.15);
    const delay = event.pattern === 'salute' ? 0.03 : 0.05 + distance * 0.25;
    const booms = this.samples.ids('boom-');
    if (!booms.length) {
      this.sfx.boom(t + delay, event.pattern === 'salute' ? 2 : event.size, pan, event.pattern === 'salute' ? 0 : distance);
      if (event.pattern === 'crackle') this.sfx.crackle(t + delay + 0.8, pan, 1);
      return;
    }
    this.recentBursts = this.recentBursts.filter((time) => t - time < 0.3);
    this.recentBursts.push(t);
    const crowd = 1 / Math.sqrt(this.recentBursts.length);
    const big = event.pattern === 'salute' || event.size > 1.2;
    this.samples.play(pick(booms), t + delay, {
      gain: Math.min(1, 0.5 + event.size * 0.35) * (1 - distance * 0.45) * crowd,
      pan: pan * 0.85,
      rate: rand(0.86, 1.1) * (big ? 0.88 : 1),
      lowpass: 11000 - distance * 7500,
      bus: 'sfx', duck: 0, wet: 0.25 + distance * 0.35,
    });
    const pops = this.samples.ids('pop-');
    if ((event.pattern === 'crackle' || event.pattern === 'crossette') && pops.length) {
      this.samples.play(pick(pops), t + delay + 0.7, { gain: 0.45 * crowd, pan: pan * 0.8, rate: rand(0.9, 1.2), lowpass: 9000, bus: 'sfx', duck: 0, wet: 0.3 });
    }
    if (event.pattern === 'kamuro' || event.pattern === 'willow') this.sfx.sizzle(t + delay + 0.25, pan, 2.6);
  }

  private frame = (time: number): void => {
    requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, Math.max(0.001, (time - this.lastFrame) / 1000 || 0.016));
    this.lastFrame = time;
    const now = this.clock.now();
    this.tick(now);
    this.director.update(now, this.state);
    this.engine.update(dt);
    const target = this.phase === 'final-ten' ? 0.9 : this.phase === 'final-minute' ? 0.4 : 0;
    this.dim += (target - this.dim) * Math.min(1, dt * (target > this.dim ? 1.4 : 5));
    this.exposureKick *= Math.exp(-dt * 2.2);
    this.renderer.render(this.engine, { time: time / 1000, dt, dim: this.dim, exposure: 1 + this.exposureKick });
    if (this.phase === 'final-minute' || this.phase === 'final-ten') this.finalView.frame(this.state.remaining);
    this.adapt(dt);
  };

  private tick(now: number): void {
    const state = computeCountdown(now, this.config.timeZone);
    this.state = state;
    if (state.phase !== this.phase) this.enterPhase(state);
    const second = Math.floor(now / 1000);
    if (second !== this.second) {
      this.second = second;
      this.everySecond(state, now);
    }
    this.timeline.update(now, state.midnight, () => {
      this.audio.stopTracked();
      this.bed = null;
      this.director.reset(now);
    });
  }

  private enterPhase(state: CountdownState): void {
    const previous = this.phase;
    this.phase = state.phase;
    this.root.dataset.phase = state.phase;
    const final = state.phase === 'final-minute' || state.phase === 'final-ten';
    $('#view-countdown').setAttribute('aria-hidden', String(state.phase !== 'countdown'));
    $('#view-final').setAttribute('aria-hidden', String(!final));
    $('#view-celebrate').setAttribute('aria-hidden', String(state.phase !== 'celebration'));
    this.finalView.setMode(state.phase === 'final-ten' ? 'ten' : state.phase === 'final-minute' ? 'minute' : null, state.year);

    if (state.phase === 'celebration') {
      const late = -state.remaining;
      this.celebration.start(state.year, late);
      if (late < 3000) this.midnight();
      announce(`Happy New Year! Welcome to ${state.year}.`);
    } else {
      this.celebration.stop();
      if (state.phase === 'final-minute' && previous === 'countdown') announce(`One minute until ${state.year}`);
      if (state.phase === 'final-ten') announce('Ten seconds');
    }
  }

  private midnight(): void {
    this.exposureKick = this.config.reducedMotion ? 0.15 : 0.45;
    if (!this.config.reducedMotion) {
      play($('#flash'), [{ opacity: 0 }, { opacity: 0.6, offset: 0.1 }, { opacity: 0 }], { duration: 1500, easing: 'ease-out' });
    }
    this.confetti.cannons(this.config.embed ? 90 : 180);
    setTimeout(() => this.confetti.rain(this.config.embed ? 50 : 110), 1600);
  }

  private everySecond(state: CountdownState, now: number): void {
    if (state.phase === 'countdown') this.countdown.update(state, now);
    if (state.phase === 'final-minute' || state.phase === 'final-ten') this.finalView.setSeconds(state.totalSeconds);
    if (!this.config.embed) this.world.update(now, state.year);

    const left = state.remaining / 1000;
    this.music.setIntensity(left > 3600 ? 0.1 : left > 600 ? 0.3 : left > 60 ? 0.5 : 0.8);
    const clock = `${state.days ? `${state.days}d ` : ''}${pad2(state.hours)}:${pad2(state.minutes)}:${pad2(state.seconds)}`;
    document.title =
      state.phase === 'celebration' ? `Happy New Year ${state.year}!`
        : state.phase === 'countdown' ? `${clock} · Countdown to ${state.year}`
          : `${state.totalSeconds}… · Countdown to ${state.year}`;

    if (this.clock.previewing) {
      $('#preview-left').textContent = state.phase === 'celebration' ? 'it’s midnight' : `${Math.floor(state.totalSeconds / 60)}:${pad2(state.totalSeconds % 60)}`;
    }
  }

  private resize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.resize(width, height, this.pixelRatio);
    this.engine.resize(width, height, this.renderer.layout.horizon);
    this.confetti.resize(width, height, window.devicePixelRatio || 1);
    this.root.style.setProperty('--horizon', `${this.renderer.layout.horizon}px`);
  }

  /** Lowers the resolution and particle count if frames keep running long. */
  private adapt(dt: number): void {
    if (dt > 0.045 || document.hidden) return;
    this.slow = dt > 0.024 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    if (this.slow > 90 && this.pixelRatio > 0.6) {
      this.slow = 0;
      this.pixelRatio = Math.max(0.6, this.pixelRatio - 0.25);
      this.engine.quality = Math.max(0.45, this.engine.quality - 0.15);
      this.resize();
    }
  }

  private async enter(withSound: boolean): Promise<void> {
    if (this.entered) return;
    this.entered = true;
    this.root.classList.add('entered');
    const gate = $('#gate');
    if (!this.config.embed) {
      gate.classList.add('leaving');
      setTimeout(() => gate.remove(), 900);
    } else {
      gate.remove();
    }
    if (withSound && !this.config.muted) await this.setSound(true);
    if (this.config.preview) this.startPreview(this.config.preview);
    const hint = $('#hint');
    hint.classList.add('show');
    setTimeout(() => hint.classList.remove('show'), 14000);
  }

  private async setSound(on: boolean): Promise<void> {
    if (on) {
      const ok = await this.audio.unlock();
      if (!ok) {
        toast('The browser blocked sound. Tap the speaker to try again.');
        return;
      }
      this.audio.setEnabled(true);
      await Promise.all([this.announcer.decode(), this.crowd.decode(), this.samples.decode()]);
      if (this.phase !== 'final-ten') this.music.ambient(this.phase === 'celebration');
      this.startBed(this.audio.time);
    } else {
      this.audio.setEnabled(false);
      this.audio.stopTracked();
      this.bed = null;
      this.music.stop();
    }
    this.soundOn = on;
    const button = $('#btn-sound');
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on');
    this.root.classList.toggle('sound-on', on);
  }

  private startPreview(seconds: number): void {
    const midnight = this.state.midnight;
    this.clock.preview(midnight, seconds);
    this.afterJump();
    $('#preview-bar').hidden = false;
    $('#live-text').textContent = 'Preview';
    this.root.classList.add('is-preview');
  }

  private endPreview(): void {
    this.clock.endPreview();
    this.afterJump();
    $('#preview-bar').hidden = true;
    $('#live-text').textContent = 'Live';
    this.root.classList.remove('is-preview');
  }

  private afterJump(): void {
    const now = this.clock.now();
    this.phase = null;
    this.second = -1;
    this.audio.stopTracked();
    this.bed = null;
    this.director.reset(now);
    this.confetti.clear();
    this.tick(now);
    if (this.soundOn) {
      this.music.ambient(this.phase === 'celebration');
      this.startBed(this.audio.time);
    }
  }

  private bindUi(): void {
    $('#gate-enter').addEventListener('click', () => void this.enter(true));
    $('#btn-sound').addEventListener('click', () => {
      this.userMuted = this.soundOn;
      void this.setSound(!this.soundOn);
    });
    $('#btn-share').addEventListener('click', () => this.share.open());
    $('#btn-share-joy').addEventListener('click', () => this.share.open());
    $('#btn-embed').addEventListener('click', () => this.embed.open());
    $('#btn-exit-preview').addEventListener('click', () => this.endPreview());

    const fullscreen = $('#btn-fullscreen');
    fullscreen.hidden = !document.fullscreenEnabled;
    fullscreen.addEventListener('click', () => this.toggleFullscreen());
    $<HTMLAnchorElement>('#btn-open').href = buildShareUrl(new URL('./', location.href).toString(), {
      to: this.config.to, from: this.config.from, timeZone: this.config.zoneFromLink ? this.config.timeZone : undefined,
    });

    const firstGesture = () => {
      if (this.entered && !this.soundOn && !this.userMuted && !this.config.muted) void this.setSound(true);
    };
    window.addEventListener('keydown', firstGesture);
    window.addEventListener('pointerdown', (event) => {
      firstGesture();
      if (!this.entered || event.button > 0) return;
      const target = event.target as HTMLElement;
      if (target.closest('button, a, input, textarea, label, dialog, [popover], .topbar, .world, .preview-bar, .gate, .hny-actions')) return;
      if (this.director.launchAt(event.clientX, event.clientY)) $('#hint').classList.remove('show');
    });

    window.addEventListener('keydown', (event) => {
      const target = event.target as HTMLElement;
      if (event.metaKey || event.ctrlKey || event.altKey || target.closest('input, textarea, dialog')) return;
      const key = event.key.toLowerCase();
      if (key === 'm') {
        this.userMuted = this.soundOn;
        void this.setSound(!this.soundOn);
      }
      else if (key === 'f') this.toggleFullscreen();
      else if (key === ' ' && this.entered && !target.closest('button, a')) {
        event.preventDefault();
        this.director.launchAt(window.innerWidth * (0.15 + Math.random() * 0.7), window.innerHeight * (0.15 + Math.random() * 0.3));
      }
    });
  }

  private toggleFullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => toast('Full screen isn’t available here.'));
  }
}
