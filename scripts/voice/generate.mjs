// Renders the announcer clips with Kokoro-82M (open weights, Apache-2.0) and saves them as small MP3s.
// Usage: node generate.mjs <output-dir>
import { KokoroTTS } from 'kokoro-js';
import { Mp3Encoder } from '@breezystack/lamejs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const OUT = resolve(process.argv[2] ?? '../../public/audio/voice');
const VOICE = process.env.VOICE ?? 'af_heart';
const DTYPE = process.env.DTYPE ?? 'fp32';
const KBPS = 64;

const NUMBERS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const YEARS = { 2027: 'twenty twenty-seven', 2028: 'twenty twenty-eight', 2029: 'twenty twenty-nine', 2030: 'twenty thirty' };

const CLIPS = [
  ...NUMBERS.map((word, i) => ({ id: String(i + 1), text: `${word}!`, speed: 1 })),
  { id: 'happy-new-year', text: 'Happy New Year!', speed: 0.95 },
  ...Object.entries(YEARS).map(([year, words]) => ({ id: `welcome-${year}`, text: `Welcome to ${words}!`, speed: 0.95 })),
  { id: 'one-minute', text: 'One minute to go!', speed: 1 },
  { id: 'thirty-seconds', text: 'Thirty seconds!', speed: 1 },
  { id: 'here-we-go', text: 'Here we go!', speed: 1 },
  { id: 'cheers', text: 'Cheers to new beginnings!', speed: 0.95 },
];

/** Cuts leading/trailing silence, adds short fades and peak-normalizes to -1 dBFS. */
function polish(samples, rate) {
  const open = 0.012, close = 0.006;
  let start = samples.findIndex((s) => Math.abs(s) > open);
  let end = samples.length - 1;
  while (end > 0 && Math.abs(samples[end]) < close) end--;
  if (start < 0) start = 0;
  start = Math.max(0, start - Math.round(rate * 0.012));
  end = Math.min(samples.length, end + Math.round(rate * 0.07));
  const out = samples.slice(start, end);
  let peak = 0;
  for (const s of out) peak = Math.max(peak, Math.abs(s));
  const gain = peak > 0 ? 0.89 / peak : 1;
  const fadeIn = Math.round(rate * 0.004), fadeOut = Math.round(rate * 0.035);
  for (let i = 0; i < out.length; i++) {
    let g = gain;
    if (i < fadeIn) g *= i / fadeIn;
    if (i > out.length - fadeOut) g *= (out.length - i) / fadeOut;
    out[i] *= g;
  }
  return out;
}

function toMp3(samples, rate) {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) pcm[i] = Math.max(-1, Math.min(1, samples[i])) * 32767;
  const encoder = new Mp3Encoder(1, rate, KBPS);
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152) parts.push(encoder.encodeBuffer(pcm.subarray(i, i + 1152)));
  parts.push(encoder.flush());
  return Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
}

mkdirSync(OUT, { recursive: true });
console.log(`Loading Kokoro (${DTYPE})...`);
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: DTYPE, device: 'cpu' });

const manifest = { voice: VOICE, model: 'Kokoro-82M v1.0', license: 'Apache-2.0', clips: {} };
for (const clip of CLIPS) {
  const audio = await tts.generate(clip.text, { voice: VOICE, speed: clip.speed });
  const rate = audio.sampling_rate;
  const samples = polish(Float32Array.from(audio.audio), rate);
  const file = `${clip.id}.mp3`;
  writeFileSync(join(OUT, file), toMp3(samples, rate));
  manifest.clips[clip.id] = { file, text: clip.text, duration: +(samples.length / rate).toFixed(3) };
  console.log(`${clip.id.padEnd(16)} ${(samples.length / rate).toFixed(2)}s  "${clip.text}"`);
}
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Done: ${CLIPS.length} clips in ${OUT}`);
