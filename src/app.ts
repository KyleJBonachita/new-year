import { AudioEngine } from './audio/engine.ts';
import { Music } from './audio/music.ts';
import { Sfx } from './audio/sfx.ts';
import { VoiceOver } from './audio/voice.ts';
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
  private readonly voice = new VoiceOver(this.audio, new URL('audio/voice/', document.baseURI).toString());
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
    void this.voice.prefetch();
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
    const say = (id: string) => (context: CueContext) => {
      if (this.audio.running && this.voice.has(id)) this.voice.play(id, exact(context), context.at - this.clock.now());
    };
    const cues: Cue[] = [
      { id: 'say-minute', offset: -60, lead: AUDIO_LEAD, run: say('one-minute') },
      { id: 'say-thirty', offset: -30, lead: AUDIO_LEAD, run: say('thirty-seconds') },
      { id: 'say-go', offset: -12.7, lead: AUDIO_LEAD, run: say('here-we-go') },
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
          say('happy-new-year')(context);
          if (!this.audio.running) return;
          const when = at(context);
          this.sfx.impact(when);
          this.sfx.applause(when + 0.25, 8);
          this.music.celebrate(when);
        },
      },
      { id: 'say-welcome', offset: 2.3, lead: AUDIO_LEAD, maxLate: 2, run: (c) => say(`welcome-${this.state.year}`)(c) },
      { id: 'say-cheers', offset: 12.5, lead: AUDIO_LEAD, maxLate: 3, run: say('cheers') },
    ];
    for (let n = 10; n >= 1; n--) {
      cues.push({
        id: `say-${n}`, offset: -n, lead: AUDIO_LEAD, maxLate: 0.3,
        run: (context) => {
          say(String(n))(context);
          if (this.audio.running) this.sfx.heartbeat(at(context), (11 - n) / 10);
        },
      });
    }
    for (let s = 60; s > 10; s--) {
      cues.push({ id: `tick-${s}`, offset: -s, lead: AUDIO_LEAD, maxLate: 0.2, run: (c) => this.sfx.tick(at(c), s % 10 === 0) });
    }
    return cues;
  }

  private sound(event: Parameters<FireworksEngine['onEvent']>[0]): void {
    if (!this.audio.running) return;
    const t = this.audio.time;
    const pan = event.x * 2 - 1;
    if (event.type === 'launch') {
      this.sfx.launch(t + 0.01, pan, event.whistle, event.flight);
      return;
    }
    const distance = Math.min(0.8, Math.max(0, (0.42 - event.y) * 1.4) + Math.random() * 0.15);
    const delay = event.pattern === 'salute' ? 0.03 : 0.05 + distance * 0.22;
    this.sfx.boom(t + delay, event.pattern === 'salute' ? 2 : event.size, pan, event.pattern === 'salute' ? 0 : distance);
    if (event.pattern === 'crackle') this.sfx.crackle(t + delay + 0.8, pan, 1);
    if (event.pattern === 'crossette') this.sfx.crackle(t + delay + 0.6, pan, 0.45);
    if (event.pattern === 'kamuro' || event.pattern === 'willow' || event.pattern === 'text') this.sfx.sizzle(t + delay + 0.25, pan, 2.6);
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
    if (withSound) await this.setSound(true);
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
      void this.voice.decode();
      if (this.phase !== 'final-ten') this.music.ambient(this.phase === 'celebration');
    } else {
      this.audio.setEnabled(false);
      this.audio.stopTracked();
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
    this.director.reset(now);
    this.confetti.clear();
    this.tick(now);
    if (this.soundOn) this.music.ambient(this.phase === 'celebration');
  }

  private bindUi(): void {
    $('#gate-sound').addEventListener('click', () => void this.enter(true));
    $('#gate-quiet').addEventListener('click', () => void this.enter(false));
    $('#btn-sound').addEventListener('click', () => void this.setSound(!this.soundOn));
    $('#btn-share').addEventListener('click', () => this.share.open());
    $('#btn-share-joy').addEventListener('click', () => this.share.open());
    $('#btn-embed').addEventListener('click', () => this.embed.open());
    $('#btn-replay').addEventListener('click', () => this.startPreview(13));
    $('#btn-exit-preview').addEventListener('click', () => this.endPreview());
    const menu = $('#preview-menu');
    menu.querySelectorAll<HTMLButtonElement>('[data-preview]').forEach((button) =>
      button.addEventListener('click', () => {
        menu.hidePopover?.();
        this.startPreview(Number(button.dataset.preview));
      }),
    );

    const fullscreen = $('#btn-fullscreen');
    fullscreen.hidden = !document.fullscreenEnabled;
    fullscreen.addEventListener('click', () => this.toggleFullscreen());
    $<HTMLAnchorElement>('#btn-open').href = buildShareUrl(new URL('./', location.href).toString(), {
      to: this.config.to, from: this.config.from, timeZone: this.config.zoneFromLink ? this.config.timeZone : undefined,
    });

    window.addEventListener('pointerdown', (event) => {
      if (!this.entered || event.button > 0) return;
      const target = event.target as HTMLElement;
      if (target.closest('button, a, input, textarea, label, dialog, [popover], .topbar, .world, .preview-bar, .gate, .hny-actions')) return;
      if (this.director.launchAt(event.clientX, event.clientY)) $('#hint').classList.remove('show');
    });

    window.addEventListener('keydown', (event) => {
      const target = event.target as HTMLElement;
      if (event.metaKey || event.ctrlKey || event.altKey || target.closest('input, textarea, dialog')) return;
      const key = event.key.toLowerCase();
      if (key === 'm') void this.setSound(!this.soundOn);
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
