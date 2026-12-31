export const FULLSCREEN_VS = /* glsl */ `#version 300 es
out vec2 v_uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Each particle is a capsule from its previous to its current position: smooth motion streaks. */
export const STREAK_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_seg;
layout(location = 2) in float a_radius;
layout(location = 3) in vec3 a_color;
uniform vec2 u_view;
uniform float u_glow;
uniform float u_minRadius;
out vec2 v_local;
out float v_len;
out float v_radius;
out vec3 v_color;
void main() {
  vec2 p0 = a_seg.xy;
  vec2 d = a_seg.zw - p0;
  float len = length(d);
  vec2 dir = len > 0.001 ? d / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float r = max(a_radius * u_glow, u_minRadius);
  float lx = a_corner.x < 0.0 ? -r : len + r;
  float ly = a_corner.y * r;
  vec2 pos = p0 + dir * lx + nrm * ly;
  v_local = vec2(lx, ly);
  v_len = len;
  v_radius = r;
  v_color = a_color;
  vec2 clip = pos / u_view * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

export const STREAK_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_local;
in float v_len;
in float v_radius;
in vec3 v_color;
out vec4 o;
void main() {
  float x = clamp(v_local.x, 0.0, v_len);
  float d = length(vec2(v_local.x - x, v_local.y)) / v_radius;
  float core = exp(-d * d * 11.0);
  float halo = exp(-d * d * 3.2) * 0.16;
  float a = (core + halo) * smoothstep(1.0, 0.78, d);
  float spread = mix(1.0, v_radius / (v_radius + v_len * 0.32), 0.7);
  o = vec4(v_color * a * spread, 1.0);
}`;

/** Light trails: the previous frame, slightly dimmer. */
export const FADE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_fade;
out vec4 o;
void main() {
  vec3 c = texture(u_tex, v_uv).rgb * u_fade;
  o = vec4(max(c - 0.0012, 0.0), 1.0);
}`;

/** 13-tap downsample (Jimenez, "Next Generation Post Processing in Call of Duty: Advanced Warfare"). */
export const DOWN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texel;
out vec4 o;
vec3 s(vec2 off) { return texture(u_tex, v_uv + u_texel * off).rgb; }
void main() {
  vec3 c = s(vec2(0.0)) * 0.125;
  c += (s(vec2(-2.0, 2.0)) + s(vec2(2.0, 2.0)) + s(vec2(-2.0, -2.0)) + s(vec2(2.0, -2.0))) * 0.03125;
  c += (s(vec2(0.0, 2.0)) + s(vec2(-2.0, 0.0)) + s(vec2(2.0, 0.0)) + s(vec2(0.0, -2.0))) * 0.0625;
  c += (s(vec2(-1.0, 1.0)) + s(vec2(1.0, 1.0)) + s(vec2(-1.0, -1.0)) + s(vec2(1.0, -1.0))) * 0.125;
  o = vec4(c, 1.0);
}`;

/** 3×3 tent upsample, added on top of the next larger level. */
export const UP_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texel;
uniform float u_weight;
out vec4 o;
vec3 s(vec2 off) { return texture(u_tex, v_uv + u_texel * off).rgb; }
void main() {
  vec3 c = s(vec2(0.0)) * 4.0;
  c += (s(vec2(0.0, 1.0)) + s(vec2(-1.0, 0.0)) + s(vec2(1.0, 0.0)) + s(vec2(0.0, -1.0))) * 2.0;
  c += s(vec2(-1.0, 1.0)) + s(vec2(1.0, 1.0)) + s(vec2(-1.0, -1.0)) + s(vec2(1.0, -1.0));
  o = vec4(c / 16.0 * u_weight, 1.0);
}`;

export const MAX_FLASHES = 8;
export const MAX_BEACONS = 4;

/** Night sky, stars, sky lighting, skyline, water reflection, bloom and tone mapping in one pass. */
export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_trail;
uniform sampler2D u_bloom;
uniform sampler2D u_skyline;
uniform vec2 u_view;
uniform float u_time;
uniform float u_horizon;
uniform float u_skyTop;
uniform vec3 u_ambient;
uniform vec4 u_flash[${MAX_FLASHES}];
uniform vec3 u_flashColor[${MAX_FLASHES}];
uniform int u_flashCount;
uniform vec4 u_beacon[${MAX_BEACONS}];
uniform float u_bloomStrength;
uniform float u_exposure;
uniform float u_dim;
out vec4 o;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}

vec3 skyColor(float h) {
  vec3 col = mix(vec3(0.05, 0.03, 0.1), vec3(0.012, 0.016, 0.06), smoothstep(0.0, 0.4, h));
  col = mix(col, vec3(0.003, 0.004, 0.016), smoothstep(0.35, 1.0, h));
  return col + vec3(0.1, 0.05, 0.035) * exp(-h * 10.0);
}

float stars(vec2 p) {
  float s = 0.0;
  for (int layer = 0; layer < 2; layer++) {
    float density = layer == 0 ? 55.0 : 120.0;
    vec2 q = p * density;
    vec2 cell = floor(q);
    float h = hash12(cell + float(layer) * 31.7);
    float threshold = layer == 0 ? 0.962 : 0.935;
    if (h > threshold) {
      float d = length(fract(q) - hash22(cell + 3.1));
      float twinkle = 0.55 + 0.45 * sin(u_time * (0.7 + h * 2.4) + h * 61.0);
      float size = layer == 0 ? 0.12 : 0.08;
      s += smoothstep(size, 0.0, d) * twinkle * (layer == 0 ? 1.0 : 0.5) * (0.35 + 0.65 * (h - threshold) / (1.0 - threshold));
    }
  }
  return s;
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  float aspect = u_view.x / u_view.y;
  vec2 uv = v_uv;
  bool water = uv.y < u_horizon;
  float depth = 0.0;
  vec2 suv = uv;
  if (water) {
    depth = (u_horizon - uv.y) / u_horizon;
    float w1 = sin(uv.y * 540.0 + u_time * 1.6 + sin(uv.x * 8.0 + u_time * 0.5) * 1.6);
    float w2 = sin(uv.y * 230.0 - u_time * 1.1 + uv.x * 21.0);
    suv = vec2(uv.x + (w1 * 0.6 + w2 * 0.4) * (0.002 + 0.011 * depth), 2.0 * u_horizon - uv.y);
  }

  float h = clamp((suv.y - u_horizon) / (1.0 - u_horizon), 0.0, 1.0);
  vec2 sp = vec2(suv.x * aspect, suv.y);
  vec3 col = skyColor(h);
  col += vec3(0.85, 0.9, 1.0) * stars(sp) * smoothstep(0.08, 0.4, h) * (1.0 - u_dim * 0.6) * 0.55;

  float haze = fbm(sp * 2.3 + vec2(u_time * 0.012, 0.0));
  vec3 light = u_ambient;
  for (int i = 0; i < ${MAX_FLASHES}; i++) {
    if (i >= u_flashCount) break;
    vec2 d = (suv - u_flash[i].xy) * vec2(aspect, 1.0);
    float r = u_flash[i].z;
    light += u_flashColor[i] * u_flash[i].w * exp(-dot(d, d) / (r * r));
  }
  col += light * (0.06 + 0.42 * haze * haze);
  col *= 1.0 - u_dim * 0.45;

  vec3 scene = col + texture(u_trail, suv).rgb;

  float band = (suv.y - u_horizon) / (u_skyTop - u_horizon);
  if (band >= 0.0 && band <= 1.0) {
    vec4 sk = texture(u_skyline, vec2(suv.x, band));
    vec3 building = pow(sk.rgb, vec3(2.2)) * (1.0 - u_dim * 0.3) + light * 0.05;
    scene = mix(scene, building, sk.a);
  }

  for (int i = 0; i < ${MAX_BEACONS}; i++) {
    vec4 b = u_beacon[i];
    if (b.w <= 0.0) continue;
    vec2 d = (suv - b.xy) * vec2(aspect, 1.0) * u_view.y;
    float blink = smoothstep(0.0, 0.12, sin(u_time * 2.2 + b.z) - 0.72);
    float r2 = dot(d, d);
    scene += vec3(1.0, 0.1, 0.06) * blink * (exp(-r2 / 5.0) * 2.5 + exp(-r2 / 160.0) * 0.25);
  }

  scene += texture(u_bloom, suv).rgb * u_bloomStrength;

  if (water) {
    scene = scene * mix(0.6, 0.28, depth) + vec3(0.003, 0.005, 0.014);
    float glint = noise(vec2(uv.x * 260.0, uv.y * 30.0 + u_time * 0.6));
    scene += light * 0.06 * smoothstep(0.7, 1.0, glint) * (1.0 - depth);
  }

  vec3 mapped = pow(aces(scene * u_exposure), vec3(1.0 / 2.2));
  mapped += (hash12(gl_FragCoord.xy + fract(u_time) * 91.0) - 0.5) / 255.0;
  o = vec4(mapped, 1.0);
}`;
