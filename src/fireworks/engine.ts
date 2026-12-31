import { textPoints } from './text.ts';

export type RGB = readonly [number, number, number];

/** Linear-light firework colours. Values above 1 drive the bloom. */
export const COLORS = {
  gold: [1.0, 0.6, 0.22],
  amber: [1.0, 0.4, 0.1],
  red: [1.0, 0.14, 0.12],
  rose: [1.0, 0.28, 0.52],
  magenta: [0.92, 0.2, 1.0],
  violet: [0.52, 0.32, 1.0],
  blue: [0.22, 0.4, 1.0],
  cyan: [0.26, 0.84, 1.0],
  green: [0.3, 1.0, 0.4],
  lime: [0.7, 1.0, 0.28],
  white: [1.0, 0.94, 0.86],
  silver: [0.84, 0.9, 1.0],
  champagne: [1.0, 0.82, 0.56],
} as const satisfies Record<string, RGB>;

export type ColorName = keyof typeof COLORS;

export type Pattern =
  | 'peony'
  | 'chrysanthemum'
  | 'willow'
  | 'kamuro'
  | 'palm'
  | 'ring'
  | 'crossette'
  | 'heart'
  | 'strobe'
  | 'crackle'
  | 'salute'
  | 'text';

export interface ShellSpec {
  pattern: Pattern;
  /** One colour, or several mixed through the burst. */
  colors: ColorName[];
  /** Pistil, second ring or the colour the stars change to. */
  accent?: ColorName;
  /** Burst size relative to the default (1). */
  size?: number;
  text?: string;
  whistle?: boolean;
}

export type EngineEvent =
  | { type: 'launch'; x: number; size: number; whistle: boolean; flight: number }
  | { type: 'burst'; x: number; y: number; size: number; pattern: Pattern };

export interface Flash {
  x: number;
  y: number;
  color: RGB;
  intensity: number;
  radius: number;
  age: number;
  life: number;
}

interface Shell {
  spec: ShellSpec;
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  gravity: number;
  age: number;
  flight: number;
  x: number;
  y: number;
  px: number;
  py: number;
  trail: number;
}

const STROBE = 1;
const GLITTER = 2;
const CRACKLE = 4;
const TRAIL = 8;
const FLICKER = 16;
const SPLIT = 32;
const HOLD = 64;
const SPARK = 128;
const SHIFT = 256;

/** Structure-of-arrays particle storage: fast to update and easy to stream to the GPU. */
class ParticlePool {
  readonly capacity: number;
  count = 0;
  readonly x: Float32Array; readonly y: Float32Array; readonly px: Float32Array; readonly py: Float32Array;
  readonly vx: Float32Array; readonly vy: Float32Array; readonly age: Float32Array; readonly life: Float32Array;
  readonly r: Float32Array; readonly g: Float32Array; readonly b: Float32Array;
  readonly r2: Float32Array; readonly g2: Float32Array; readonly b2: Float32Array; readonly shiftAt: Float32Array;
  readonly size: Float32Array; readonly drag: Float32Array; readonly grav: Float32Array;
  readonly emit: Float32Array; readonly rate: Float32Array; readonly seed: Float32Array; readonly bright: Float32Array;
  readonly flags: Uint16Array;
  private readonly fields: (Float32Array | Uint16Array)[];

  constructor(capacity: number) {
    this.capacity = capacity;
    const f = () => new Float32Array(capacity);
    this.x = f(); this.y = f(); this.px = f(); this.py = f(); this.vx = f(); this.vy = f();
    this.age = f(); this.life = f(); this.r = f(); this.g = f(); this.b = f();
    this.r2 = f(); this.g2 = f(); this.b2 = f(); this.shiftAt = f(); this.size = f();
    this.drag = f(); this.grav = f(); this.emit = f(); this.rate = f(); this.seed = f(); this.bright = f();
    this.flags = new Uint16Array(capacity);
    this.fields = [
      this.x, this.y, this.px, this.py, this.vx, this.vy, this.age, this.life, this.r, this.g, this.b,
      this.r2, this.g2, this.b2, this.shiftAt, this.size, this.drag, this.grav, this.emit, this.rate,
      this.seed, this.bright, this.flags,
    ];
  }

  spawn(): number {
    if (this.count >= this.capacity) return -1;
    const i = this.count++;
    this.age[i] = 0;
    this.emit[i] = 0;
    this.rate[i] = 0;
    this.flags[i] = 0;
    this.shiftAt[i] = 0;
    this.seed[i] = Math.random();
    return i;
  }

  kill(i: number): void {
    const last = --this.count;
    if (i === last) return;
    for (const field of this.fields) field[i] = field[last];
  }
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Evenly spread directions on a randomly rotated sphere, projected to 2D (z kept for shading). */
function sphere(n: number): Float32Array {
  const out = new Float32Array(n * 3);
  const [a, b, c] = [rand(0, Math.PI * 2), rand(0, Math.PI * 2), rand(0, Math.PI * 2)];
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    const t = i * GOLDEN_ANGLE;
    let px = Math.cos(t) * r, py = y, pz = Math.sin(t) * r;
    [py, pz] = [py * ca - pz * sa, py * sa + pz * ca];
    [px, pz] = [px * cb + pz * sb, -px * sb + pz * cb];
    [px, py] = [px * cc - py * sc, px * sc + py * cc];
    out[i * 3] = px; out[i * 3 + 1] = py; out[i * 3 + 2] = pz;
  }
  return out;
}

export class FireworksEngine {
  private readonly pool: ParticlePool;
  private shells: Shell[] = [];
  readonly flashes: Flash[] = [];
  width = 1;
  height = 1;
  /** Size of the scene relative to a ~1100 px reference, so bursts suit phones and 4K alike. */
  scale = 1;
  horizon = 1;
  quality = 1;
  reducedMotion = false;
  time = 0;
  onEvent: (event: EngineEvent) => void = () => {};
  private gravity = 200;

  constructor(capacity: number) {
    this.pool = new ParticlePool(capacity);
  }

  get particleCount(): number {
    return this.pool.count + this.shells.length;
  }

  get capacity(): number {
    return this.pool.capacity;
  }

  resize(width: number, height: number, horizon: number): void {
    this.width = width;
    this.height = height;
    this.horizon = horizon;
    this.scale = Math.min(1.6, Math.max(0.45, Math.sqrt(width * height) / 1100));
    this.gravity = 200 * this.scale;
  }

  private get shellGravity(): number {
    return this.gravity * 2.2;
  }

  /** Seconds a shell takes to climb from the skyline to `y`. */
  flightTime(y: number): number {
    return Math.sqrt((2 * Math.max(40, this.horizon - y)) / this.shellGravity);
  }

  /** Launches a shell that bursts at (x, y) after `flight` seconds (default: a natural arc). */
  launch(spec: ShellSpec, x: number, y: number, flight = this.flightTime(y)): void {
    const x0 = x + rand(-0.06, 0.06) * Math.min(this.width, 900);
    const y0 = this.horizon + 4;
    const T = Math.max(0.35, flight);
    const g = this.shellGravity;
    this.shells.push({
      spec, x0, y0, gravity: g, age: 0, flight: T,
      vx: (x - x0) / T,
      vy: (y - y0 - 0.5 * g * T * T) / T,
      x: x0, y: y0, px: x0, py: y0, trail: 0,
    });
    this.onEvent({ type: 'launch', x: x0 / this.width, size: spec.size ?? 1, whistle: !!spec.whistle, flight: T });
  }

  clearShells(): void {
    this.shells = [];
  }

  update(dt: number): void {
    this.time += dt;
    this.updateShells(dt);
    this.updateParticles(dt);
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const flash = this.flashes[i];
      flash.age += dt;
      if (flash.age >= flash.life) this.flashes.splice(i, 1);
    }
  }

  private updateShells(dt: number): void {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.age = Math.min(s.flight, s.age + dt);
      s.px = s.x;
      s.py = s.y;
      s.x = s.x0 + s.vx * s.age;
      s.y = s.y0 + s.vy * s.age + 0.5 * s.gravity * s.age * s.age;
      const heavy = s.spec.pattern === 'palm' || s.spec.pattern === 'willow';
      s.trail += dt * (heavy ? 150 : 80) * this.quality;
      while (s.trail >= 1) {
        s.trail -= 1;
        const t = Math.random();
        this.spark(s.px + (s.x - s.px) * t, s.py + (s.y - s.py) * t, COLORS.champagne, heavy ? 1.6 : 1.1, rand(0.3, heavy ? 0.9 : 0.6), 18);
      }
      if (s.age >= s.flight) {
        this.shells.splice(i, 1);
        this.burst(s.spec, s.x, s.y);
      }
    }
  }

  private updateParticles(dt: number): void {
    const p = this.pool;
    const g = this.gravity;
    for (let i = p.count - 1; i >= 0; i--) {
      p.age[i] += dt;
      const flags = p.flags[i];
      if (p.age[i] >= p.life[i]) {
        if (flags & CRACKLE) this.crackle(p.x[i], p.y[i]);
        if (flags & SPLIT) this.split(i);
        p.kill(i);
        continue;
      }
      p.px[i] = p.x[i];
      p.py[i] = p.y[i];
      const damp = Math.exp(-p.drag[i] * dt);
      p.vx[i] *= damp;
      p.vy[i] = p.vy[i] * damp + g * p.grav[i] * dt;
      p.x[i] += p.vx[i] * dt;
      p.y[i] += p.vy[i] * dt;

      if (flags & (TRAIL | GLITTER)) {
        const room = 1 - p.count / p.capacity;
        p.emit[i] += p.rate[i] * dt * this.quality * room * room;
        while (p.emit[i] >= 1) {
          p.emit[i] -= 1;
          if (flags & GLITTER) {
            this.spark(p.x[i], p.y[i], COLORS.white, 1.0, rand(0.15, 0.45), 40, 3.2, FLICKER);
          } else {
            const c: RGB = [p.r[i] * 0.5 + 0.5, p.g[i] * 0.5 + 0.4, p.b[i] * 0.5 + 0.25];
            const willow = p.life[i] > 3;
            this.spark(p.x[i], p.y[i], c, willow ? 1.3 : 1.1, willow ? rand(0.9, 1.6) : rand(0.3, 0.6), 12, willow ? 1.2 : 1.6);
          }
        }
      }
    }
  }

  /** Short-lived ember with no children: shell trails, glitter, crackle. */
  private spark(x: number, y: number, color: RGB, size: number, life: number, speed: number, bright = 1.4, flags = 0): void {
    const p = this.pool;
    const i = p.spawn();
    if (i < 0) return;
    const a = Math.random() * Math.PI * 2;
    const v = Math.random() * speed * this.scale;
    p.x[i] = p.px[i] = x;
    p.y[i] = p.py[i] = y;
    p.vx[i] = Math.cos(a) * v;
    p.vy[i] = Math.sin(a) * v;
    p.life[i] = life;
    p.r[i] = color[0]; p.g[i] = color[1]; p.b[i] = color[2];
    p.size[i] = size * this.scale;
    p.drag[i] = 2.4;
    p.grav[i] = 0.35;
    p.bright[i] = bright;
    p.flags[i] = SPARK | flags;
  }

  private star(x: number, y: number, vx: number, vy: number, color: RGB, o: {
    life: number; size?: number; drag?: number; grav?: number; bright?: number; flags?: number; rate?: number; accent?: RGB; shiftAt?: number;
  }): number {
    const p = this.pool;
    const i = p.spawn();
    if (i < 0) return -1;
    p.x[i] = p.px[i] = x;
    p.y[i] = p.py[i] = y;
    p.vx[i] = vx;
    p.vy[i] = vy;
    p.life[i] = o.life;
    p.r[i] = color[0]; p.g[i] = color[1]; p.b[i] = color[2];
    const accent = o.accent ?? color;
    p.r2[i] = accent[0]; p.g2[i] = accent[1]; p.b2[i] = accent[2];
    p.shiftAt[i] = o.shiftAt ?? 0;
    p.size[i] = (o.size ?? 2.3) * this.scale;
    p.drag[i] = o.drag ?? 2.1;
    p.grav[i] = o.grav ?? 1;
    p.bright[i] = o.bright ?? 2.3;
    p.flags[i] = (o.flags ?? 0) | (o.shiftAt ? SHIFT : 0);
    p.rate[i] = o.rate ?? 0;
    return i;
  }

  private crackle(x: number, y: number): void {
    const n = 4 + Math.floor(Math.random() * 4);
    for (let k = 0; k < n; k++) this.spark(x, y, COLORS.white, 1.0, rand(0.08, 0.25), 150, 3.6);
  }

  private split(i: number): void {
    const p = this.pool;
    const base = Math.atan2(p.vy[i], p.vx[i]) + Math.PI / 4;
    const speed = 120 * this.scale;
    const color: RGB = [p.r[i], p.g[i], p.b[i]];
    for (let k = 0; k < 4; k++) {
      const a = base + (k * Math.PI) / 2;
      this.star(p.x[i], p.y[i], Math.cos(a) * speed, Math.sin(a) * speed, color, {
        life: rand(0.8, 1.1), size: 1.9, drag: 1.8, grav: 0.8, flags: TRAIL, rate: 20,
      });
    }
  }

  /** Detonates a shell at (x, y). */
  burst(spec: ShellSpec, x: number, y: number): void {
    const size = spec.size ?? 1;
    const R = 230 * this.scale * size;
    const q = this.quality;
    const palette = spec.colors.map((c) => COLORS[c]);
    const color = () => pick(palette);
    const accent = spec.accent ? COLORS[spec.accent] : undefined;
    const strobe = this.reducedMotion ? 0 : STROBE;

    const sphereBurst = (n: number, speed: number, o: Parameters<FireworksEngine['star']>[5], colorFn: (ux: number) => RGB = color) => {
      const dirs = sphere(Math.max(6, Math.round(n)));
      for (let k = 0; k < dirs.length; k += 3) {
        const jitter = rand(0.92, 1.05) * speed;
        const depth = 0.85 + 0.15 * dirs[k + 2];
        this.star(x, y, dirs[k] * jitter, dirs[k + 1] * jitter, colorFn(dirs[k]), {
          ...o, life: o.life * rand(0.88, 1.08), bright: (o.bright ?? 2.3) * depth,
        });
      }
    };

    switch (spec.pattern) {
      case 'peony': {
        const split = palette.length === 2 && Math.random() < 0.5;
        sphereBurst(120 * q * Math.sqrt(size), R * 2.1, { life: 1.75 }, split ? (ux) => (ux < 0 ? palette[0] : palette[1]) : color);
        if (accent) sphereBurst(40 * q, R * 2.1 * 0.42, { life: 1.4, bright: 3.4 }, () => accent);
        break;
      }
      case 'chrysanthemum':
        sphereBurst(100 * q * Math.sqrt(size), R * 2.0, { life: 2.0, flags: TRAIL, rate: 26, accent, shiftAt: accent ? 1.0 : 0 });
        break;
      case 'willow':
        sphereBurst(70 * q, R * 2.0, { life: 3.9, drag: 2.4, grav: 0.55, bright: 1.7, flags: TRAIL, rate: 36, size: 2.1 });
        break;
      case 'kamuro':
        sphereBurst(85 * q, R * 2.2, { life: 3.2, drag: 2.3, grav: 0.6, bright: 2.2, flags: GLITTER | TRAIL, rate: 16 }, () => COLORS.gold);
        break;
      case 'palm': {
        const n = 10;
        const turn = rand(0, Math.PI * 2);
        for (let k = 0; k < n; k++) {
          const a = turn + (k / n) * Math.PI * 2;
          const v = R * 1.7 * rand(0.9, 1.05);
          this.star(x, y, Math.cos(a) * v, Math.sin(a) * v - R * 0.25, color(), { life: 2.1, size: 4, drag: 1.6, grav: 0.9, bright: 3.4, flags: TRAIL, rate: 70 });
        }
        break;
      }
      case 'ring': {
        const rings = accent ? 2 : 1;
        for (let ring = 0; ring < rings; ring++) {
          const tilt = rand(0.1, 1.2) + ring * 1.2;
          const spin = rand(0, Math.PI * 2);
          const n = Math.round(64 * q);
          const ringColor = ring === 0 ? color() : accent!;
          for (let k = 0; k < n; k++) {
            const t = (k / n) * Math.PI * 2;
            let ux = Math.cos(t), uy = Math.sin(t) * Math.cos(tilt);
            [ux, uy] = [ux * Math.cos(spin) - uy * Math.sin(spin), ux * Math.sin(spin) + uy * Math.cos(spin)];
            const v = R * 2.1;
            this.star(x, y, ux * v, uy * v, ringColor, { life: 1.8, bright: 3.2 });
          }
        }
        sphereBurst(18 * q, R * 0.5, { life: 1.2, bright: 2.6 }, () => COLORS.white);
        break;
      }
      case 'crossette':
        sphereBurst(24 * q, R * 1.7, { life: rand(0.62, 0.78), size: 2.4, drag: 1.5, flags: SPLIT | TRAIL, rate: 30 });
        break;
      case 'heart': {
        const n = Math.round(90 * q);
        const v = R * 0.135 * 2.3;
        for (let k = 0; k < n; k++) {
          const t = (k / n) * Math.PI * 2;
          const hx = 16 * Math.sin(t) ** 3;
          const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
          this.star(x, y, hx * v, -hy * v, color(), { life: 2.4, drag: 2.3, grav: 0.22, bright: 3.4, flags: HOLD });
        }
        break;
      }
      case 'strobe':
        sphereBurst(70 * q, R * 2.0, { life: 2.6, drag: 2.3, grav: 0.7, bright: 3.4, flags: strobe, size: 2.1 }, () => COLORS.silver);
        break;
      case 'crackle':
        sphereBurst(56 * q, R * 1.9, { life: 0.95, drag: 2.6, bright: 2.6, flags: CRACKLE, size: 2.0 }, () => COLORS.gold);
        break;
      case 'salute':
        sphereBurst(36, R * 1.4, { life: 0.3, bright: 5, size: 2.4, drag: 3 }, () => COLORS.white);
        break;
      case 'text': {
        const width = Math.min(this.width * 0.72, 820 * this.scale) * size;
        const spacing = Math.max(5, 7.5 * this.scale);
        const points = textPoints(spec.text ?? '', Math.round(Math.min(78, Math.max(26, width / spacing))));
        const drag = 3.6;
        const arrive = 0.9;
        const reach = drag / (1 - Math.exp(-drag * arrive));
        for (let k = 0; k < points.length; k += 2) {
          const ox = points[k] * width;
          const oy = points[k + 1] * width;
          this.star(x, y, ox * reach, oy * reach, color(), {
            life: rand(3.1, 3.5), drag, grav: 0.05, bright: 1.75, size: 1.75, flags: HOLD | GLITTER, rate: 1.4, accent, shiftAt: accent ? 1.8 : 0,
          });
        }
        break;
      }
    }

    const tint: RGB = palette.reduce<RGB>((sum, c) => [sum[0] + c[0] / palette.length, sum[1] + c[1] / palette.length, sum[2] + c[2] / palette.length], [0, 0, 0]);
    const salute = spec.pattern === 'salute';
    this.flashes.push({
      x, y,
      color: salute ? COLORS.white : tint,
      intensity: (salute ? 0.8 : 0.28) * Math.min(1.4, size) * (this.reducedMotion ? 0.5 : 1),
      radius: R * (salute ? 2.6 : 2.0),
      age: 0,
      life: salute ? 0.35 : 0.6,
    });
    this.onEvent({ type: 'burst', x: x / this.width, y: y / this.height, size, pattern: spec.pattern });
  }

  /**
   * Writes every visible particle as a streak (from its last position to its current one) into `out`:
   * [x0, y0, x1, y1, radius, r, g, b] per instance. Returns the instance count.
   */
  writeInstances(out: Float32Array): number {
    let n = 0;
    const max = out.length / 8;
    for (const s of this.shells) {
      if (n >= max) break;
      const o = n++ * 8;
      out[o] = s.px; out[o + 1] = s.py; out[o + 2] = s.x; out[o + 3] = s.y;
      out[o + 4] = 2.2 * this.scale;
      out[o + 5] = 2.6; out[o + 6] = 2.1; out[o + 7] = 1.5;
    }
    const p = this.pool;
    const time = this.time;
    for (let i = 0; i < p.count && n < max; i++) {
      const t = p.age[i] / p.life[i];
      const flags = p.flags[i];
      let a: number;
      if (flags & SPARK) a = (1 - t) ** 1.6;
      else if (flags & HOLD) a = t < 0.72 ? 1 : ((1 - t) / 0.28) ** 2;
      else a = t < 0.55 ? 1 : ((1 - t) / 0.45) ** 1.5;
      a *= 1 + 0.9 * Math.max(0, 1 - p.age[i] / 0.1);
      if (flags & STROBE && t > 0.25) a *= ((time * 7 + p.seed[i] * 7) % 1) < 0.45 ? 1.6 : 0.04;
      if (flags & FLICKER) a *= 0.45 + Math.random() * 0.75;
      a *= p.bright[i];
      if (a < 0.01) continue;
      let r = p.r[i], g = p.g[i], b = p.b[i];
      if (flags & SHIFT && p.age[i] > p.shiftAt[i]) {
        const m = Math.min(1, (p.age[i] - p.shiftAt[i]) / 0.15);
        r += (p.r2[i] - r) * m; g += (p.g2[i] - g) * m; b += (p.b2[i] - b) * m;
      }
      const o = n++ * 8;
      out[o] = p.px[i]; out[o + 1] = p.py[i]; out[o + 2] = p.x[i]; out[o + 3] = p.y[i];
      out[o + 4] = p.size[i] * (0.6 + 0.4 * Math.min(1, a / p.bright[i]));
      out[o + 5] = r * a; out[o + 6] = g * a; out[o + 7] = b * a;
    }
    return n;
  }
}
