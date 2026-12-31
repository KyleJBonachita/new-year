import type { FireworksEngine } from './engine.ts';
import { COMPOSITE_FS, DOWN_FS, FADE_FS, FULLSCREEN_VS, MAX_BEACONS, MAX_FLASHES, STREAK_FS, STREAK_VS, UP_FS } from './shaders.ts';
import { drawSkyline, sceneLayout, type SceneLayout, type Skyline } from './skyline.ts';

export interface FrameInfo {
  time: number;
  dt: number;
  /** 0–1: darkens the sky so the final numbers stand out. */
  dim: number;
  /** Overall brightness; briefly raised for the midnight flash. */
  exposure: number;
}

export interface Renderer {
  readonly kind: 'webgl2' | 'canvas2d';
  readonly layout: SceneLayout;
  resize(width: number, height: number, pixelRatio: number): void;
  render(engine: FireworksEngine, frame: FrameInfo): void;
}

export function createRenderer(canvas: HTMLCanvasElement, maxInstances: number): Renderer {
  try {
    return new WebGLRenderer(canvas, maxInstances);
  } catch (error) {
    console.info('WebGL2 unavailable, using the 2D renderer.', error);
    return new Canvas2DRenderer(canvas, maxInstances);
  }
}

interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
}

type Program = { program: WebGLProgram; uniforms: Map<string, WebGLUniformLocation | null> };

class WebGLRenderer implements Renderer {
  readonly kind = 'webgl2';
  layout: SceneLayout = { horizon: 1, skyTop: 0 };
  private readonly gl: WebGL2RenderingContext;
  private readonly instances: Float32Array;
  private readonly instanceBuffer: WebGLBuffer;
  private readonly streakVao: WebGLVertexArrayObject;
  private readonly emptyVao: WebGLVertexArrayObject;
  private readonly programs: Record<'streak' | 'fade' | 'down' | 'up' | 'composite', Program>;
  private readonly format: { internal: number; type: number };
  private trails: [Target, Target] | null = null;
  private bloom: Target[] = [];
  private skylineTex: WebGLTexture | null = null;
  private skyline: Skyline | null = null;
  private width = 1;
  private height = 1;
  private ratio = 1;
  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, maxInstances: number) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('No WebGL2 context');
    this.gl = gl;
    const floatTargets = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    this.format = floatTargets ? { internal: gl.RGBA16F, type: gl.HALF_FLOAT } : { internal: gl.RGBA8, type: gl.UNSIGNED_BYTE };

    this.programs = {
      streak: this.program(STREAK_VS, STREAK_FS),
      fade: this.program(FULLSCREEN_VS, FADE_FS),
      down: this.program(FULLSCREEN_VS, DOWN_FS),
      up: this.program(FULLSCREEN_VS, UP_FS),
      composite: this.program(FULLSCREEN_VS, COMPOSITE_FS),
    };

    this.instances = new Float32Array(maxInstances * 8);
    this.streakVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.streakVao);
    const corners = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.instanceBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.instances.byteLength, gl.DYNAMIC_DRAW);
    const attrs: [number, number, number][] = [[1, 4, 0], [2, 1, 16], [3, 3, 20]];
    for (const [loc, size, offset] of attrs) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 32, offset);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
    this.emptyVao = gl.createVertexArray()!;

    canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => location.reload());
  }

  private program(vs: string, fs: string): Program {
    const gl = this.gl;
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader error');
      return shader;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link error');
    return { program, uniforms: new Map() };
  }

  private use(p: Program): (name: string) => WebGLUniformLocation | null {
    this.gl.useProgram(p.program);
    return (name) => {
      if (!p.uniforms.has(name)) p.uniforms.set(name, this.gl.getUniformLocation(p.program, name));
      return p.uniforms.get(name)!;
    };
  }

  private target(w: number, h: number, old?: Target): Target {
    const gl = this.gl;
    if (old) {
      gl.deleteTexture(old.tex);
      gl.deleteFramebuffer(old.fbo);
    }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, this.format.internal, w, h, 0, gl.RGBA, this.format.type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h };
  }

  resize(width: number, height: number, pixelRatio: number): void {
    const gl = this.gl;
    this.width = width;
    this.height = height;
    this.ratio = pixelRatio;
    this.layout = sceneLayout(width, height);
    const w = Math.max(1, Math.round(width * pixelRatio));
    const h = Math.max(1, Math.round(height * pixelRatio));
    this.canvas.width = w;
    this.canvas.height = h;
    this.trails = [this.target(w, h, this.trails?.[0]), this.target(w, h, this.trails?.[1])];
    const levels = Math.max(3, Math.min(6, Math.floor(Math.log2(Math.min(w, h))) - 3));
    const old = this.bloom;
    this.bloom = [];
    for (let i = 0; i < levels; i++) {
      this.bloom.push(this.target(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)), old[i]));
    }
    for (let i = levels; i < old.length; i++) {
      gl.deleteTexture(old[i].tex);
      gl.deleteFramebuffer(old[i].fbo);
    }

    this.skyline = drawSkyline(width, this.layout, pixelRatio);
    if (!this.skylineTex) this.skylineTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.skylineTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.skyline.canvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private fullscreen(target: Target | null): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : this.canvas.width, target ? target.h : this.canvas.height);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  render(engine: FireworksEngine, frame: FrameInfo): void {
    const gl = this.gl;
    if (!this.trails || gl.isContextLost()) return;
    const [prev, next] = this.trails;
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);

    let u = this.use(this.programs.fade);
    gl.bindTexture(gl.TEXTURE_2D, prev.tex);
    gl.uniform1i(u('u_tex'), 0);
    gl.uniform1f(u('u_fade'), Math.exp(-frame.dt / 0.075));
    this.fullscreen(next);

    const count = engine.writeInstances(this.instances);
    if (count > 0) {
      u = this.use(this.programs.streak);
      gl.uniform2f(u('u_view'), this.width, this.height);
      gl.uniform1f(u('u_glow'), 3.2);
      gl.uniform1f(u('u_minRadius'), 1.6 / this.ratio);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.instances, 0, count * 8);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, next.fbo);
      gl.viewport(0, 0, next.w, next.h);
      gl.bindVertexArray(this.streakVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      gl.disable(gl.BLEND);
    }
    this.trails = [next, prev];

    u = this.use(this.programs.down);
    gl.uniform1i(u('u_tex'), 0);
    let source: Target = next;
    for (const level of this.bloom) {
      gl.bindTexture(gl.TEXTURE_2D, source.tex);
      gl.uniform2f(u('u_texel'), 1 / source.w, 1 / source.h);
      this.fullscreen(level);
      source = level;
    }
    u = this.use(this.programs.up);
    gl.uniform1i(u('u_tex'), 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.bloom.length - 1; i > 0; i--) {
      const from = this.bloom[i];
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.uniform2f(u('u_texel'), 1 / from.w, 1 / from.h);
      gl.uniform1f(u('u_weight'), 0.75);
      this.fullscreen(this.bloom[i - 1]);
    }
    gl.disable(gl.BLEND);

    u = this.use(this.programs.composite);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, next.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bloom[0].tex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.skylineTex);
    gl.uniform1i(u('u_trail'), 0);
    gl.uniform1i(u('u_bloom'), 1);
    gl.uniform1i(u('u_skyline'), 2);
    gl.uniform2f(u('u_view'), this.width, this.height);
    gl.uniform1f(u('u_time'), frame.time % 3600);
    gl.uniform1f(u('u_horizon'), 1 - this.layout.horizon / this.height);
    gl.uniform1f(u('u_skyTop'), 1 - this.layout.skyTop / this.height);
    gl.uniform1f(u('u_bloomStrength'), 0.62);
    gl.uniform1f(u('u_exposure'), frame.exposure);
    gl.uniform1f(u('u_dim'), frame.dim);

    const flashes = [...engine.flashes]
      .map((f) => ({ f, k: f.intensity * (1 - f.age / f.life) ** 2 }))
      .sort((a, b) => b.k - a.k)
      .slice(0, MAX_FLASHES);
    const flashData = new Float32Array(MAX_FLASHES * 4);
    const flashColor = new Float32Array(MAX_FLASHES * 3);
    const ambient = [0, 0, 0];
    flashes.forEach(({ f, k }, i) => {
      flashData.set([f.x / this.width, 1 - f.y / this.height, f.radius / this.height, k], i * 4);
      flashColor.set(f.color, i * 3);
      for (let c = 0; c < 3; c++) ambient[c] += f.color[c] * k * 0.03;
    });
    gl.uniform4fv(u('u_flash'), flashData);
    gl.uniform3fv(u('u_flashColor'), flashColor);
    gl.uniform1i(u('u_flashCount'), flashes.length);
    gl.uniform3f(u('u_ambient'), ambient[0], ambient[1], ambient[2]);

    const beacons = new Float32Array(MAX_BEACONS * 4);
    this.skyline?.beacons.forEach((b, i) => beacons.set([b.x / this.width, 1 - b.y / this.height, i * 1.7, 1], i * 4));
    gl.uniform4fv(u('u_beacon'), beacons);
    this.fullscreen(null);
    gl.activeTexture(gl.TEXTURE0);
  }
}

/** Fallback for browsers without WebGL2: same simulation, simpler light. */
class Canvas2DRenderer implements Renderer {
  readonly kind = 'canvas2d';
  layout: SceneLayout = { horizon: 1, skyTop: 0 };
  private readonly ctx: CanvasRenderingContext2D;
  private readonly trail = document.createElement('canvas');
  private readonly trailCtx: CanvasRenderingContext2D;
  private readonly instances: Float32Array;
  private sky: HTMLCanvasElement | null = null;
  private skyline: Skyline | null = null;
  private ratio = 1;
  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, maxInstances: number) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.trailCtx = this.trail.getContext('2d')!;
    this.instances = new Float32Array(Math.min(maxInstances, 6000) * 8);
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.ratio = Math.min(pixelRatio, 1.5);
    this.layout = sceneLayout(width, height);
    for (const c of [this.canvas, this.trail]) {
      c.width = Math.round(width * this.ratio);
      c.height = Math.round(height * this.ratio);
    }
    const sky = document.createElement('canvas');
    sky.width = this.canvas.width;
    sky.height = this.canvas.height;
    const s = sky.getContext('2d')!;
    const gradient = s.createLinearGradient(0, 0, 0, sky.height);
    gradient.addColorStop(0, '#020309');
    gradient.addColorStop(0.55, '#0a0d2c');
    gradient.addColorStop(this.layout.horizon / height, '#2a1838');
    gradient.addColorStop(1, '#05060f');
    s.fillStyle = gradient;
    s.fillRect(0, 0, sky.width, sky.height);
    for (let i = 0; i < 260; i++) {
      s.fillStyle = `rgba(230, 235, 255, ${Math.random() * 0.7})`;
      s.fillRect(Math.random() * sky.width, Math.random() * sky.height * 0.75, this.ratio, this.ratio);
    }
    this.sky = sky;
    this.skyline = drawSkyline(width, this.layout, this.ratio);
  }

  render(engine: FireworksEngine, frame: FrameInfo): void {
    const { ctx, trailCtx: t, ratio } = this;
    t.setTransform(1, 0, 0, 1, 0, 0);
    t.globalCompositeOperation = 'destination-out';
    t.fillStyle = `rgba(0, 0, 0, ${Math.min(1, frame.dt * 14)})`;
    t.fillRect(0, 0, this.trail.width, this.trail.height);
    t.globalCompositeOperation = 'lighter';
    t.setTransform(ratio, 0, 0, ratio, 0, 0);
    t.lineCap = 'round';
    const count = engine.writeInstances(this.instances);
    const d = this.instances;
    for (let i = 0; i < count; i++) {
      const o = i * 8;
      const peak = Math.max(d[o + 5], d[o + 6], d[o + 7], 0.001);
      const scale = 255 / peak;
      t.strokeStyle = `rgba(${(d[o + 5] * scale) | 0}, ${(d[o + 6] * scale) | 0}, ${(d[o + 7] * scale) | 0}, ${Math.min(1, peak / 2)})`;
      t.lineWidth = d[o + 4] * 1.6;
      t.beginPath();
      t.moveTo(d[o], d[o + 1]);
      t.lineTo(d[o + 2] + 0.01, d[o + 3]);
      t.stroke();
    }

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if (this.sky) ctx.drawImage(this.sky, 0, 0);
    if (frame.dim > 0) {
      ctx.fillStyle = `rgba(0, 0, 0, ${frame.dim * 0.4})`;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.trail, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    const horizon = this.layout.horizon * ratio;
    if (this.skyline) ctx.drawImage(this.skyline.canvas, 0, this.layout.skyTop * ratio, this.canvas.width, horizon - this.layout.skyTop * ratio);
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.translate(0, horizon * 2);
    ctx.scale(1, -1);
    ctx.drawImage(this.canvas, 0, horizon - (this.canvas.height - horizon), this.canvas.width, this.canvas.height - horizon, 0, horizon - (this.canvas.height - horizon), this.canvas.width, this.canvas.height - horizon);
    ctx.restore();
  }
}
