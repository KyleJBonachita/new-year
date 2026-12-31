import type { CountdownState } from '../lib/countdown.ts';
import type { ColorName, FireworksEngine, Pattern, ShellSpec } from './engine.ts';

const PALETTES: ColorName[][] = [
  ['gold'], ['champagne'], ['red', 'gold'], ['blue', 'silver'], ['rose', 'champagne'], ['green', 'gold'],
  ['violet', 'cyan'], ['magenta'], ['cyan'], ['lime', 'violet'], ['amber'], ['rose', 'violet'], ['white'],
  ['red'], ['blue', 'cyan'], ['rose', 'gold'],
];

const WEIGHTS: [Pattern, number][] = [
  ['peony', 30], ['chrysanthemum', 18], ['willow', 7], ['kamuro', 6], ['palm', 7], ['ring', 9],
  ['crossette', 7], ['heart', 2], ['strobe', 5], ['crackle', 6],
];
const TOTAL = WEIGHTS.reduce((sum, [, w]) => sum + w, 0);

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];
const ACCENTS: ColorName[] = ['white', 'gold', 'cyan', 'rose', 'silver', 'green', 'violet'];

export function randomShell(pattern?: Pattern): ShellSpec {
  let chosen = pattern;
  if (!chosen) {
    let roll = Math.random() * TOTAL;
    for (const [p, w] of WEIGHTS) {
      if ((roll -= w) <= 0) {
        chosen = p;
        break;
      }
    }
  }
  chosen ??= 'peony';
  const colors = chosen === 'heart' ? pick<ColorName[]>([['rose'], ['red'], ['magenta']]) : pick(PALETTES);
  const accentChance = chosen === 'peony' ? 0.4 : chosen === 'ring' ? 0.35 : chosen === 'chrysanthemum' ? 0.3 : 0;
  return {
    pattern: chosen,
    colors,
    accent: Math.random() < accentChance ? pick(ACCENTS) : undefined,
    size: rand(0.8, 1.2),
    whistle: Math.random() < 0.22,
  };
}

interface Scheduled {
  /** Clock time of the burst (ms). */
  at: number;
  spec: ShellSpec;
  /** Burst position as a share of the viewport. */
  x: number;
  y: number;
}

/** Decides what goes up and when: a calm sky far from midnight, a hush before it, a finale after. */
export class ShowDirector {
  private queue: Scheduled[] = [];
  private nextAmbient = 0;
  private readonly engine: FireworksEngine;
  calm = 1;

  constructor(engine: FireworksEngine) {
    this.engine = engine;
  }

  reset(now: number): void {
    this.queue = [];
    this.engine.clearShells();
    this.nextAmbient = now + 800;
  }

  /** Shells per second for the ambient show. */
  private rate(state: CountdownState): number {
    const left = state.remaining / 1000;
    let rate: number;
    if (state.phase === 'celebration') {
      const since = -left;
      rate = since < 33 ? 0 : since < 600 ? 0.75 : 0.42;
    } else if (left > 3600) rate = 0.17;
    else if (left > 600) rate = 0.3;
    else if (left > 60) rate = 0.48;
    else if (left > 21) rate = 0.32;
    else rate = 0;
    return rate * this.calm;
  }

  update(now: number, state: CountdownState): void {
    const { width, height } = this.engine;
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const shot = this.queue[i];
      const y = shot.y * height;
      const flight = this.engine.flightTime(y);
      if (now < shot.at - flight * 1000) continue;
      this.queue.splice(i, 1);
      if (now - shot.at > 400) continue;
      this.engine.launch(shot.spec, shot.x * width, y, (shot.at - now) / 1000);
    }

    const rate = this.rate(state);
    if (rate <= 0) {
      this.nextAmbient = Math.max(this.nextAmbient, now + 600);
      return;
    }
    if (now < this.nextAmbient) return;
    this.nextAmbient = now + (-Math.log(1 - Math.random()) / rate) * 1000 + 250;
    const portrait = height > width;
    const x = rand(0.1, 0.9);
    const y = portrait ? rand(0.1, 0.36) : rand(0.1, 0.42);
    const spec = randomShell();
    this.engine.launch(spec, x * width, y * height);
    if (Math.random() < 0.18 * this.calm) {
      const mirror = 1 - x + rand(-0.04, 0.04);
      this.engine.launch({ ...spec }, mirror * width, (y + rand(-0.04, 0.04)) * height);
    }
  }

  /** User taps: send a shell to that spot. */
  launchAt(x: number, y: number): boolean {
    if (this.engine.particleCount > this.engine.capacity * 0.92) return false;
    this.engine.launch(randomShell(), x, Math.min(y, this.engine.horizon - 60));
    return true;
  }

  private add(midnight: number, t: number, spec: ShellSpec, x: number, y: number): void {
    this.queue.push({ at: midnight + t * 1000, spec, x, y });
  }

  /** Queues the midnight finale. The first shells are already in the air before midnight. */
  scheduleFinale(midnight: number, year: number, name: string): void {
    const add = (t: number, spec: ShellSpec, x: number, y: number) => this.add(midnight, t, spec, x, y);
    const fanX = [0.1, 0.24, 0.38, 0.5, 0.62, 0.76, 0.9];
    const fanY = [0.36, 0.27, 0.2, 0.15, 0.2, 0.27, 0.36];
    const fanColors: ColorName[][] = [['rose'], ['cyan'], ['gold'], ['champagne'], ['gold'], ['cyan'], ['rose']];
    fanX.forEach((x, i) => add(0, { pattern: i === 3 ? 'kamuro' : i % 2 ? 'peony' : 'chrysanthemum', colors: fanColors[i], accent: i % 2 ? 'white' : undefined, size: i === 3 ? 1.35 : 1.05 }, x, fanY[i]));
    add(0, { pattern: 'salute', colors: ['white'], size: 1.5 }, 0.5, 0.3);
    add(0.55, { pattern: 'ring', colors: ['violet'], accent: 'gold', size: 1.1 }, 0.28, 0.3);
    add(0.55, { pattern: 'ring', colors: ['green'], accent: 'gold', size: 1.1 }, 0.72, 0.3);
    add(1.3, { pattern: 'chrysanthemum', colors: ['blue', 'silver'], size: 1.1 }, 0.18, 0.22);
    add(1.3, { pattern: 'chrysanthemum', colors: ['red', 'gold'], size: 1.1 }, 0.82, 0.22);
    add(2.0, { pattern: 'palm', colors: ['gold'], size: 1.2 }, 0.5, 0.24);
    add(2.7, { pattern: 'heart', colors: ['rose'], size: 1 }, 0.26, 0.3);
    add(2.7, { pattern: 'heart', colors: ['red'], size: 1 }, 0.74, 0.3);
    add(3.4, { pattern: 'crossette', colors: ['champagne'], size: 1 }, 0.12, 0.3);
    add(3.4, { pattern: 'crossette', colors: ['cyan'], size: 1 }, 0.88, 0.3);
    add(4.3, { pattern: 'text', colors: ['gold'], accent: 'white', text: String(year), size: 0.7 }, 0.5, 0.235);
    for (let t = 4.6; t < 7.4; t += 0.55) add(t, randomShell(pick(['peony', 'chrysanthemum'])), pick([rand(0.06, 0.16), rand(0.84, 0.94)]), rand(0.22, 0.4));
    [0.25, 0.5, 0.75].forEach((x) => add(7.8, { pattern: 'willow', colors: ['gold'], size: 1.15 }, x, 0.18));
    add(9.2, { pattern: 'strobe', colors: ['silver'] }, 0.35, 0.26);
    add(9.2, { pattern: 'strobe', colors: ['silver'] }, 0.65, 0.26);
    add(9.6, { pattern: 'crackle', colors: ['gold'], size: 1.1 }, 0.5, 0.22);
    for (let t = 10.2; t < 14.6; t += rand(0.25, 0.45)) add(t, randomShell(), rand(0.1, 0.9), rand(0.14, 0.4));
    if (name && name.length <= 10) add(16, { pattern: 'text', colors: ['rose'], accent: 'gold', text: name, size: 0.7 }, 0.5, 0.235);
    else add(16, { pattern: 'heart', colors: ['rose'], size: 1.45 }, 0.5, 0.24);
    for (let t = 19.4; t < 25; t += rand(0.18, 0.32)) add(t, randomShell(pick(['peony', 'crackle', 'chrysanthemum', 'ring', 'peony'])), rand(0.08, 0.92), rand(0.12, 0.4));
    for (let i = 0; i < 6; i++) add(25.4 + i * 0.12, { pattern: 'willow', colors: ['gold'], size: 1.1 }, 0.1 + i * 0.16, 0.17);
    [0.15, 0.32, 0.5, 0.68, 0.85].forEach((x, i) => add(27 + i * 0.15, { pattern: 'kamuro', colors: ['gold'], size: 1.3 }, x, 0.2));
    for (let i = 0; i < 6; i++) add(29.5 + i * 0.08, { pattern: i % 2 ? 'crackle' : 'strobe', colors: ['silver'], size: 1.1 }, 0.12 + i * 0.15, rand(0.16, 0.3));
    for (let i = 0; i < 3; i++) add(30.1 + i * 0.35, { pattern: 'salute', colors: ['white'], size: 1.3 }, 0.3 + i * 0.2, 0.25);
  }
}
