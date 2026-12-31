// Builds the crowd audio: every countdown number and "Happy New Year!" shouted by all 28 Kokoro voices
// at once (each slightly early or late, higher or lower, left or right, near or far), mixed over real
// crowd recordings from Mixkit (free license). Mixkit MP3s are decoded with Playwright Chromium.
// Usage: node crowd.mjs <mixkit-dir> <output-dir> <playwright-module-url>
import { KokoroTTS } from 'kokoro-js';
import { Mp3Encoder } from '@breezystack/lamejs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [mixkitDir, outDir, playwrightUrl] = process.argv.slice(2).map((p, i) => (i < 2 ? resolve(p) : p));
const RATE = 44100;
const VOICES = [
  'af_heart', 'af_alloy', 'af_aoede', 'af_bella', 'af_jessica', 'af_kore', 'af_nicole', 'af_nova', 'af_river', 'af_sarah', 'af_sky',
  'am_adam', 'am_echo', 'am_eric', 'am_fenrir', 'am_liam', 'am_michael', 'am_onyx', 'am_puck', 'am_santa',
  'bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily', 'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis',
];
const NUMBERS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

let seed = 2027;
const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const rand = (a, b) => a + random() * (b - a);

function trim(samples, threshold = 0.02) {
  let start = 0;
  while (start < samples.length && Math.abs(samples[start]) < threshold) start++;
  let end = samples.length - 1;
  while (end > start && Math.abs(samples[end]) < threshold * 0.5) end--;
  return samples.subarray(Math.max(0, start - 60), Math.min(samples.length, end + 1200));
}

/** Linear resampling from `from` Hz to RATE, with `factor` > 1 raising pitch and shortening. */
function resample(samples, from, factor) {
  const step = (from / RATE) * factor;
  const out = new Float32Array(Math.floor(samples.length / step));
  for (let i = 0; i < out.length; i++) {
    const x = i * step;
    const i0 = Math.floor(x);
    const t = x - i0;
    out[i] = (samples[i0] ?? 0) * (1 - t) + (samples[i0 + 1] ?? 0) * t;
  }
  return out;
}

function peakOf(...channels) {
  let peak = 0;
  for (const ch of channels) for (const v of ch) peak = Math.max(peak, Math.abs(v));
  return peak || 1;
}

function scale(gain, ...channels) {
  for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i] *= gain;
}

function fade(channels, fadeIn, fadeOut) {
  const n = channels[0].length;
  const fi = Math.round(fadeIn * RATE), fo = Math.round(fadeOut * RATE);
  for (const ch of channels) {
    for (let i = 0; i < fi && i < n; i++) ch[i] *= i / fi;
    for (let i = 0; i < fo && i < n; i++) ch[n - 1 - i] *= i / fo;
  }
}

function encode([left, right], kbps) {
  const encoder = new Mp3Encoder(2, RATE, kbps);
  const toPcm = (ch) => Int16Array.from(ch, (v) => Math.max(-1, Math.min(1, v)) * 32767);
  const l = toPcm(left), r = toPcm(right);
  const parts = [];
  for (let i = 0; i < l.length; i += 1152) parts.push(encoder.encodeBuffer(l.subarray(i, i + 1152), r.subarray(i, i + 1152)));
  parts.push(encoder.flush());
  return Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
}

/** Mixes `source` into the stereo bus at `at` seconds. */
function place(bus, source, at, gain = 1) {
  const offset = Math.round(at * RATE);
  for (let c = 0; c < 2; c++) {
    const src = source[Math.min(c, source.length - 1)];
    const dst = bus[c];
    for (let i = 0; i < src.length && offset + i < dst.length; i++) if (offset + i >= 0) dst[offset + i] += src[i] * gain;
  }
}

async function decodeMixkit(files) {
  const { chromium } = await import(playwrightUrl);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<p>decode</p>');
  const decoded = {};
  for (const file of files) {
    const b64 = readFileSync(join(mixkitDir, file)).toString('base64');
    const channels = await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const buffer = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(bytes.buffer);
      return [0, Math.min(1, buffer.numberOfChannels - 1)].map((c) => {
        const data = buffer.getChannelData(c);
        let s = '';
        const u8 = new Uint8Array(data.buffer);
        for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768));
        return btoa(s);
      });
    }, b64);
    decoded[file] = channels.map((b) => {
      const bytes = Buffer.from(b, 'base64');
      return new Float32Array(Uint8Array.from(bytes).buffer);
    });
  }
  await browser.close();
  return decoded;
}

/** All 28 voices at once: the crowd shout. */
async function shout(tts, text, maxSeconds) {
  const length = Math.round((maxSeconds + 0.4) * RATE);
  const bus = [new Float32Array(length), new Float32Array(length)];
  for (const voice of VOICES) {
    const audio = await tts.generate(text, { voice, speed: rand(1.02, 1.18) });
    let pcm = trim(Float32Array.from(audio.audio));
    pcm = resample(pcm, audio.sampling_rate, rand(0.95, 1.06));
    const far = random() < 0.35;
    if (far) {
      let low = 0;
      for (let i = 0; i < pcm.length; i++) pcm[i] = low += (pcm[i] - low) * 0.32;
    }
    const gain = (rand(0.55, 1) * (far ? 0.65 : 1)) / peakOf(pcm);
    const pan = rand(-0.85, 0.85);
    const left = Float32Array.from(pcm, (v) => v * gain * Math.cos(((pan + 1) * Math.PI) / 4));
    const right = Float32Array.from(pcm, (v) => v * gain * Math.sin(((pan + 1) * Math.PI) / 4));
    const late = random() < 0.2 ? rand(0.03, 0.09) : 0;
    place(bus, [left, right], rand(0, 0.06) + late);
  }
  scale(0.9 / peakOf(...bus), ...bus);
  const drive = 1.8;
  for (const ch of bus) for (let i = 0; i < ch.length; i++) ch[i] = Math.tanh(ch[i] * drive) / Math.tanh(drive);
  const keep = Math.round(maxSeconds * RATE);
  const out = bus.map((ch) => ch.slice(0, keep));
  fade(out, 0.004, 0.07);
  scale(0.92 / peakOf(...out), ...out);
  return out;
}

mkdirSync(outDir, { recursive: true });
const mixkit = await decodeMixkit(['mx-360.mp3', 'mx-459.mp3', 'mx-462.mp3', 'mx-975.mp3', 'mx-531.mp3', 'mx-515.mp3', 'mx-610.mp3', 'mx-3022.mp3', 'mx-980.mp3', 'mx-977.mp3', 'mx-979.mp3']);
console.log('Decoded Mixkit recordings');

const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: process.env.DTYPE ?? 'q8', device: 'cpu' });
const manifest = { clips: {}, credits: 'Crowd voices: Kokoro-82M (Apache-2.0). Cheers, crowd and party horns: Mixkit (Mixkit Sound Effects Free License).' };
const save = (id, channels, kbps = 112) => {
  writeFileSync(join(outDir, `${id}.mp3`), encode(channels, kbps));
  manifest.clips[id] = { file: `${id}.mp3`, duration: +(channels[0].length / RATE).toFixed(3) };
  console.log(`${id.padEnd(10)} ${(channels[0].length / RATE).toFixed(2)}s`);
};

for (let n = 10; n >= 1; n--) save(String(n), await shout(tts, `${NUMBERS[n - 1]}!`, 0.92));

// Midnight: the crowd shouts "Happy New Year!", then the roar, screams, horns and whistles take over.
const hny = await shout(tts, 'Happy New Year!', 1.6);
const midnight = [new Float32Array(17 * RATE), new Float32Array(17 * RATE)];
place(midnight, hny, 0, 1);
const layers = [['mx-462.mp3', 0.28, 0.9], ['mx-975.mp3', 0.4, 0.7], ['mx-531.mp3', 0.6, 0.6], ['mx-515.mp3', 0.8, 0.8], ['mx-980.mp3', 1.1, 0.5], ['mx-977.mp3', 2.6, 0.45], ['mx-979.mp3', 4.1, 0.4], ['mx-610.mp3', 5.2, 1.1], ['mx-3022.mp3', 7.4, 0.8]];
for (const [file, at, gain] of layers) place(midnight, mixkit[file], at, gain / peakOf(...mixkit[file]) * 0.8);
scale(0.95 / peakOf(...midnight), ...midnight);
fade(midnight, 0.003, 4);
save('midnight', midnight, 128);

// Excited crowd before the numbers.
const woo = mixkit['mx-459.mp3'].map((ch) => ch.slice());
scale(0.9 / peakOf(...woo), ...woo);
fade(woo, 0.02, 0.6);
save('woo', woo, 96);

// A seamless party-crowd loop under the final minute.
const loopLength = 24 * RATE, cross = 2 * RATE;
const raw = mixkit['mx-360.mp3'];
const bed = raw.map((ch) => {
  const out = new Float32Array(loopLength);
  for (let i = 0; i < loopLength; i++) out[i] = ch[i + RATE];
  for (let i = 0; i < cross; i++) {
    const t = i / cross;
    out[i] = ch[i + RATE] * Math.sqrt(t) + ch[i + RATE + loopLength] * Math.sqrt(1 - t);
  }
  return out;
});
scale(0.9 / peakOf(...bed), ...bed);
save('bed', bed, 96);

writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Done');
