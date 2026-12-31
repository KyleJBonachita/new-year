// Builds the crowd and fireworks audio from real recordings only:
// - countdown: a real crowd counting 10 → 1 ("countdownandcheer_01" by xtrgamr, CC BY 4.0) with two real
//   voices (Mixkit 925, 341) underneath for clarity, as one continuous take that ends on midnight;
// - midnight: real crowd cheers and screams, party horns (torotot), motorcycles revving, car horns,
//   a firecracker string and people yelling with noisemakers on a real New Year's Eve (Lenguaverde, CC0; TRP, CC0);
// - fireworks one-shots: booms, whistles and pops cut from real firework recordings.
// Usage: node real-crowd.mjs <recordings-dir> <public-audio-dir> <playwright-module-url> [hny-file:start:end]
import { Mp3Encoder } from '@breezystack/lamejs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [srcDir, publicDir, playwrightUrl, hnySpec] = process.argv.slice(2);
const RATE = 44100;
let seed = 2027;
const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const rand = (a, b) => a + random() * (b - a);
const pick = (items) => items[Math.floor(random() * items.length)];

async function decodeAll(files) {
  const { chromium } = await import(playwrightUrl);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<p>decode</p>');
  const out = {};
  for (const file of files) {
    const b64 = readFileSync(join(resolve(srcDir), file)).toString('base64');
    const channels = await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const buffer = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(bytes.buffer);
      return [0, Math.min(1, buffer.numberOfChannels - 1)].map((c) => {
        const u8 = new Uint8Array(buffer.getChannelData(c).buffer);
        let s = '';
        for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768));
        return btoa(s);
      });
    }, b64);
    out[file] = channels.map((b) => new Float32Array(Uint8Array.from(Buffer.from(b, 'base64')).buffer));
  }
  await browser.close();
  return out;
}

const peakOf = (chs) => chs.reduce((p, ch) => ch.reduce((q, v) => Math.max(q, Math.abs(v)), p), 0) || 1;
const scale = (chs, g) => chs.forEach((ch) => { for (let i = 0; i < ch.length; i++) ch[i] *= g; });
const slice = (chs, from, to) => chs.map((ch) => ch.slice(Math.max(0, Math.round(from * RATE)), Math.min(ch.length, Math.round(to * RATE))));
const stereo = (n) => [new Float32Array(Math.round(n * RATE)), new Float32Array(Math.round(n * RATE))];

function fade(chs, fadeIn, fadeOut) {
  const n = chs[0].length;
  const fi = Math.round(fadeIn * RATE), fo = Math.round(fadeOut * RATE);
  for (const ch of chs) {
    for (let i = 0; i < fi && i < n; i++) ch[i] *= i / fi;
    for (let i = 0; i < fo && i < n; i++) ch[n - 1 - i] *= i / fo;
  }
  return chs;
}

/** Resamples by `factor` (> 1 = higher and shorter). */
function pitch(chs, factor) {
  return chs.map((ch) => {
    const out = new Float32Array(Math.floor(ch.length / factor));
    for (let i = 0; i < out.length; i++) {
      const x = i * factor, i0 = Math.floor(x), t = x - i0;
      out[i] = (ch[i0] ?? 0) * (1 - t) + (ch[i0 + 1] ?? 0) * t;
    }
    return out;
  });
}

/** One-pole low-pass for distant sources. */
function distant(chs, amount) {
  const k = 1 - amount;
  return chs.map((ch) => {
    const out = new Float32Array(ch.length);
    let y = 0;
    for (let i = 0; i < ch.length; i++) out[i] = y += (ch[i] - y) * k;
    return out;
  });
}

/** Mixes `src` into `bus` at `at` seconds with gain and equal-power pan. */
function place(bus, src, at, gain = 1, pan = 0) {
  const offset = Math.round(at * RATE);
  const lg = Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2, rg = Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
  const norm = gain / peakOf(src);
  for (let i = 0; i < src[0].length && offset + i < bus[0].length; i++) {
    if (offset + i < 0) continue;
    bus[0][offset + i] += src[0][i] * norm * lg;
    bus[1][offset + i] += (src[1] ?? src[0])[i] * norm * rg;
  }
}

function envelope(ch, hop = 441) {
  const env = [];
  for (let i = 0; i < ch.length; i += hop) {
    let s = 0;
    for (let j = i; j < Math.min(ch.length, i + hop); j++) s += ch[j] * ch[j];
    env.push(Math.sqrt(s / hop));
  }
  return env;
}

/** Word segments (start, end in seconds) split by silences. */
function segments(ch) {
  const env = envelope(ch);
  const sorted = [...env].sort((a, b) => a - b);
  const noise = sorted[Math.floor(sorted.length * 0.2)], peak = sorted[Math.floor(sorted.length * 0.98)];
  const th = noise + (peak - noise) * 0.12;
  const out = [];
  let start = -1, quiet = 0;
  env.forEach((v, i) => {
    if (v > th) { if (start < 0) start = i; quiet = 0; } else if (start >= 0 && ++quiet > 12) { out.push([start / 100, (i - quiet) / 100]); start = -1; quiet = 0; }
  });
  if (start >= 0) out.push([start / 100, env.length / 100]);
  return out.filter(([a, b]) => b - a > 0.08);
}

/** Strong onsets (seconds), at least `gap` apart. */
function onsets(ch, gap = 0.8, count = 6) {
  const env = envelope(ch);
  const found = [];
  for (let i = 3; i < env.length - 3; i++) {
    const rise = env[i] - Math.min(env[i - 3], env[i - 2]);
    if (rise > 0 && env[i] >= env[i - 1] && env[i] >= env[i + 1]) found.push([i / 100, env[i], rise]);
  }
  found.sort((a, b) => b[2] - a[2]);
  const chosen = [];
  for (const [t, , rise] of found) {
    if (chosen.every((c) => Math.abs(c[0] - t) > gap)) chosen.push([t, rise]);
    if (chosen.length >= count) break;
  }
  return chosen.map(([t]) => t).sort((a, b) => a - b);
}

function encode(chs, kbps, mono = false) {
  const encoder = new Mp3Encoder(mono ? 1 : 2, RATE, kbps);
  const pcm = (ch) => Int16Array.from(ch, (v) => Math.max(-1, Math.min(1, v)) * 32767);
  const l = pcm(mono ? chs[0].map((v, i) => (v + (chs[1] ?? chs[0])[i]) / 2) : chs[0]);
  const r = mono ? null : pcm(chs[1]);
  const parts = [];
  for (let i = 0; i < l.length; i += 1152) parts.push(mono ? encoder.encodeBuffer(l.subarray(i, i + 1152)) : encoder.encodeBuffer(l.subarray(i, i + 1152), r.subarray(i, i + 1152)));
  parts.push(encoder.flush());
  return Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
}

const files = [
  'mx-917.mp3', 'mx-341.mp3', 'mx-924.mp3', 'mx-925.mp3',
  'mx-462.mp3', 'mx-975.mp3', 'mx-531.mp3', 'mx-515.mp3', 'mx-610.mp3', 'mx-3022.mp3', 'mx-459.mp3', 'mx-360.mp3',
  'mx-526.mp3', 'mx-977.mp3', 'mx-978.mp3', 'mx-979.mp3', 'mx-980.mp3',
  'mx-2724.mp3', 'mx-2728.mp3', 'mx-2723.mp3', 'mx-2731.mp3',
  'mx-718.mp3', 'mx-719.mp3', 'mx-1565.mp3', 'mx-720.mp3',
  'mx-2994.mp3', 'mx-2993.mp3', 'mx-2989.mp3', 'mx-2990.mp3', 'mx-2991.mp3', 'mx-1689.mp3', 'mx-3104.mp3', 'mx-3103.mp3', 'mx-3105.mp3', 'mx-3106.mp3',
  'fs-239496_4157918.mp3', 'fs-573624_97550.mp3', 'fs-380157_1441734.mp3',
];
const hny = hnySpec ? hnySpec.split(':') : null;
if (hny) files.push(hny[0]);
const audio = await decodeAll(files);
console.log('Decoded', files.length, 'recordings');

const crowdDir = join(resolve(publicDir), 'crowd');
const sfxDir = join(resolve(publicDir), 'sfx');
mkdirSync(crowdDir, { recursive: true });
mkdirSync(sfxDir, { recursive: true });
const manifests = { crowd: { clips: {} }, sfx: { clips: {} } };
const save = (bank, id, chs, kbps, mono = false) => {
  const dir = bank === 'crowd' ? crowdDir : sfxDir;
  writeFileSync(join(dir, `${id}.mp3`), encode(chs, kbps, mono));
  manifests[bank].clips[id] = { file: `${id}.mp3`, duration: +(chs[0].length / RATE).toFixed(3) };
  console.log(`${bank}/${id}`.padEnd(18), (chs[0].length / RATE).toFixed(2) + 's');
};

// 1. Countdown: the real crowd take, aligned so its cheer lands on midnight (t = 10 s in this file).
const CHEER = 10.12;
const crowdTake = audio['fs-239496_4157918.mp3'];
const countdown = stereo(10);
place(countdown, slice(crowdTake, 0, CHEER - 0.02), 10 - CHEER + 0.04, 1, 0);
const voices = [['mx-925.mp3', 0.3, -0.35], ['mx-341.mp3', 0.26, 0.35]];
voices.forEach(([file, gain, pan]) => {
  const words = segments(audio[file][0]);
  for (let k = 0; k < 10; k++) {
    const [w0, w1] = words[k];
    const next = words[k + 1]?.[0] ?? w1 + 0.4;
    place(countdown, fade(slice(audio[file], w0 - 0.01, Math.min(w1 + 0.25, next - 0.04)), 0.003, 0.05), k + 0.02, gain, pan);
  }
});
scale(countdown, 0.95 / peakOf(countdown));
save('crowd', 'countdown', fade(countdown, 0.01, 0.03), 128);

// 2. Midnight in a Philippine-style neighbourhood: cheering, screaming, torotot, motorbikes, horns, firecrackers.
const midnight = stereo(32);
place(midnight, slice(crowdTake, CHEER - 0.02, crowdTake[0].length / RATE), 0, 1.0, 0);
place(midnight, fade(slice(audio['fs-573624_97550.mp3'], 60.6, 86), 0.05, 3), 0.15, 0.75, 0.15);
if (hny) place(midnight, slice(audio[hny[0]], Number(hny[1]), Number(hny[2])), Number(hny[3] ?? 0.3), 0.8, 0);
place(midnight, audio['mx-462.mp3'], 0.1, 0.85, 0);
place(midnight, audio['mx-975.mp3'], 0.15, 0.8, -0.3);
place(midnight, audio['mx-531.mp3'], 0.3, 0.7, 0.35);
place(midnight, audio['mx-515.mp3'], 0.45, 0.75, -0.1);
const horns = ['mx-526.mp3', 'mx-977.mp3', 'mx-978.mp3', 'mx-979.mp3', 'mx-980.mp3'];
[0.5, 0.95, 1.4, 1.9, 2.5, 3.2, 3.8, 4.7, 5.3, 6.6, 7.5, 8.9, 10.6, 12.1, 14.6, 17.2, 20.6, 24.1, 27.5].forEach((t, i) => {
  const far = random() < 0.4;
  let src = pitch(audio[pick(horns)], rand(0.9, 1.1));
  if (far) src = distant(src, 0.75);
  place(midnight, src, t + rand(-0.15, 0.15), (far ? 0.3 : 0.55) * (1 - i / 30), rand(-0.9, 0.9));
});
[['mx-2724.mp3', 1.4, 5.4, 1.3, -0.6, 0.45], ['mx-2728.mp3', 6.0, 9.5, 5.6, 0.7, 0.4], ['mx-2723.mp3', 2.3, 6.5, 11.2, -0.25, 0.35], ['mx-2731.mp3', 0.3, 5.9, 18.5, 0.5, 0.3]].forEach(([file, a, b, at, pan, gain]) => {
  place(midnight, fade(distant(slice(audio[file], a, b), 0.55), 0.3, 0.8), at, gain, pan);
});
[['mx-719.mp3', 2.1, 0.8], ['mx-718.mp3', 3.4, -0.7], ['mx-1565.mp3', 6.9, 0.3], ['mx-720.mp3', 9.6, -0.5], ['mx-719.mp3', 13.2, 0.6], ['mx-718.mp3', 16.7, -0.2], ['mx-1565.mp3', 22.4, 0.75]].forEach(([file, at, pan]) => {
  place(midnight, distant(audio[file], 0.6), at, 0.28, pan);
});
const crackers = audio['fs-380157_1441734.mp3'];
const bangs = onsets(crackers[0], 0.9, 8);
bangs.forEach((t, i) => {
  const at = [0.9, 2.8, 4.3, 7.1, 9.9, 13.6, 16.1, 21.2][i];
  if (at !== undefined) place(midnight, fade(slice(crackers, t - 0.05, t + 2.2), 0.005, 0.6), at, rand(0.45, 0.75), rand(-0.8, 0.8));
});
const string = audio['fs-380157_1441734.mp3'];
place(midnight, fade(distant(slice(string, 2, 12), 0.35), 0.2, 2), 3.2, 0.5, -0.65);
place(midnight, fade(distant(slice(string, 18, 30), 0.55), 0.3, 3), 14.5, 0.38, 0.7);
place(midnight, audio['mx-610.mp3'], 6.2, 0.85, 0.2);
place(midnight, audio['mx-3022.mp3'], 9.3, 0.75, -0.2);
scale(midnight, 0.95 / peakOf(midnight));
save('crowd', 'midnight', fade(midnight, 0.003, 7), 128);

// 3. The real party crowd under the final minute and the cheer just before the numbers.
const woo = audio['mx-459.mp3'].map((ch) => ch.slice());
scale(woo, 0.9 / peakOf(woo));
save('crowd', 'woo', fade(woo, 0.02, 0.6), 96);
const loop = 24 * RATE, cross = 2 * RATE;
const bed = audio['mx-360.mp3'].map((ch) => {
  const out = new Float32Array(loop);
  for (let i = 0; i < loop; i++) out[i] = ch[i + RATE];
  for (let i = 0; i < cross; i++) { const t = i / cross; out[i] = ch[i + RATE] * Math.sqrt(t) + ch[i + RATE + loop] * Math.sqrt(1 - t); }
  return out;
});
scale(bed, 0.9 / peakOf(bed));
save('crowd', 'bed', bed, 96);

// 4. Fireworks one-shots from real recordings.
let booms = 0;
for (const file of ['mx-2994.mp3', 'mx-2993.mp3', 'mx-2989.mp3', 'mx-2990.mp3', 'mx-2991.mp3', 'mx-1689.mp3', 'mx-3104.mp3']) {
  for (const t of onsets(audio[file][0], 1.6, 3)) {
    const shot = fade(slice(audio[file], t - 0.02, t + 2.6), 0.003, 1.2);
    if (shot[0].length < RATE) continue;
    scale(shot, 0.95 / peakOf(shot));
    save('sfx', `boom-${++booms}`, shot, 96, true);
    if (booms >= 12) break;
  }
  if (booms >= 12) break;
}
let whistles = 0;
for (const file of ['mx-3103.mp3', 'mx-3106.mp3', 'mx-3105.mp3']) {
  const shot = slice(audio[file], 0, Math.min(3.2, audio[file][0].length / RATE));
  scale(shot, 0.9 / peakOf(shot));
  save('sfx', `whistle-${++whistles}`, fade(shot, 0.01, 0.4), 96, true);
}
let pops = 0;
for (const t of bangs.slice(0, 5)) {
  const shot = fade(slice(crackers, t - 0.03, t + 1.6), 0.003, 0.7);
  scale(shot, 0.9 / peakOf(shot));
  save('sfx', `pop-${++pops}`, shot, 96, true);
}

manifests.crowd.credits = 'Real recordings: countdownandcheer_01 by xtrgamr (freesound.org/s/239496, CC BY 4.0); New Years yelling, noisemakers by TRP (freesound.org/s/573624, CC0); Chinese Firecrackers by Lenguaverde (freesound.org/s/380157, CC0); Mixkit (Mixkit Sound Effects Free License).';
manifests.sfx.credits = manifests.crowd.credits;
writeFileSync(join(crowdDir, 'manifest.json'), JSON.stringify(manifests.crowd, null, 2) + '\n');
writeFileSync(join(sfxDir, 'manifest.json'), JSON.stringify(manifests.sfx, null, 2) + '\n');
console.log('Done');
