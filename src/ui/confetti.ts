const COLORS = ['#f9dc97', '#e9b65a', '#fff4cf', '#ff8db3', '#8fd8ff', '#c7b6ff', '#ffffff', '#f2c66d'];

interface Piece {
  x: number; y: number; vx: number; vy: number;
  rot: number; spin: number; flip: number; flipSpeed: number;
  w: number; h: number; color: string; round: boolean; life: number; age: number;
}

/** Party-popper confetti and a gentle golden rain, drawn on its own canvas. */
export class Confetti {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private pieces: Piece[] = [];
  private running = false;
  private last = 0;
  private width = 1;
  private height = 1;
  private ratio = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  resize(width: number, height: number, ratio: number): void {
    this.width = width;
    this.height = height;
    this.ratio = Math.min(ratio, 2);
    this.canvas.width = Math.round(width * this.ratio);
    this.canvas.height = Math.round(height * this.ratio);
  }

  private add(x: number, y: number, vx: number, vy: number, life: number): void {
    const s = Math.min(1.2, Math.max(0.7, this.width / 1200));
    this.pieces.push({
      x, y, vx, vy,
      rot: Math.random() * Math.PI * 2, spin: (Math.random() - 0.5) * 12,
      flip: Math.random() * Math.PI * 2, flipSpeed: 6 + Math.random() * 8,
      w: (7 + Math.random() * 7) * s, h: (4 + Math.random() * 5) * s,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      round: Math.random() < 0.22, life, age: 0,
    });
  }

  /** Two cannons from the bottom corners. */
  cannons(count = 160): void {
    for (const side of [0, 1]) {
      const x = side ? this.width + 10 : -10;
      const dir = side ? -1 : 1;
      for (let i = 0; i < count / 2; i++) {
        const a = 0.22 + Math.random() * 0.62;
        const speed = (0.75 + Math.random() * 0.55) * Math.min(1700, this.height * 1.9);
        this.add(x, this.height + 10, Math.sin(a) * speed * dir, -Math.cos(a) * speed, 4 + Math.random() * 2.5);
      }
    }
    this.start();
  }

  rain(count = 120): void {
    for (let i = 0; i < count; i++) {
      this.add(Math.random() * this.width, -20 - Math.random() * this.height * 0.8, (Math.random() - 0.5) * 60, 40 + Math.random() * 80, 7 + Math.random() * 3);
    }
    this.start();
  }

  clear(): void {
    this.pieces = [];
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  private frame(time: number): void {
    const dt = Math.min(0.05, (time - this.last) / 1000);
    this.last = time;
    const ctx = this.ctx;
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    const drag = Math.exp(-dt * 1.6);
    this.pieces = this.pieces.filter((p) => {
      p.age += dt;
      p.vx = p.vx * drag + Math.sin(p.flip * 0.5) * 18 * dt;
      p.vy = p.vy * drag + 420 * dt;
      p.vy = Math.min(p.vy, 170);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      p.flip += p.flipSpeed * dt;
      const fade = Math.min(1, (p.life - p.age) / 1);
      if (fade <= 0 || p.y > this.height + 40) return false;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, Math.cos(p.flip));
      ctx.fillStyle = p.color;
      if (p.round) {
        ctx.beginPath();
        ctx.arc(0, 0, p.h * 0.6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.restore();
      return true;
    });
    if (this.pieces.length) requestAnimationFrame((t) => this.frame(t));
    else {
      this.running = false;
      ctx.clearRect(0, 0, this.width, this.height);
    }
  }
}
