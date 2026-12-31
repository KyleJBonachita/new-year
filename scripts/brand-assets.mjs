// Renders the app icons and the link-preview image (public/og.jpg) with Playwright Chromium.
// The preview image is a real frame from the fireworks renderer, composed at 1200×630.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const root = join(import.meta.dirname, '..');
const pub = join(root, 'public');
const gpu = process.platform === 'win32' ? ['--use-angle=d3d11', '--ignore-gpu-blocklist'] : ['--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ args: gpu });

const svg = readFileSync(join(pub, 'favicon.svg'), 'utf8');
for (const [file, size] of [['favicon-32.png', 32], ['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>html,body{margin:0;background:#04050d}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: join(pub, file) });
  await page.close();
  console.log(`public/${file}`);
}

const server = await createServer({ root, logLevel: 'error', server: { port: 5199, strictPort: false } });
await server.listen();
const url = server.resolvedUrls.local[0];
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(`${url}?sound=0`);
await page.waitForFunction(() => 'app' in window);
await page.evaluate(async () => {
  await document.fonts.ready;
  document.head.insertAdjacentHTML('beforeend', `<style>
    .topbar, .world, .hint, .preview-bar, .stage, .gate { display: none !important; }
    .og { position: absolute; inset: 0; z-index: 9; display: grid; place-content: center; text-align: center; padding-bottom: 70px; }
    .og h1 { margin: .5rem 0 .9rem; font-family: var(--font-display); font-weight: 300; font-size: 104px; line-height: .95; color: #fffaf0;
      font-variation-settings: 'opsz' 144, 'SOFT' 50; text-shadow: 0 2px 30px rgb(0 0 0 / .6); }
    .og h1 .year { font-size: 1em; padding: 0 .06em; animation: none; background-position: 30% 0; }
    .og p.sub { margin: 0; font-size: 22px; font-weight: 600; color: rgb(251 246 236 / .82); letter-spacing: .02em; text-shadow: 0 1px 16px rgb(0 0 0 / .8); }
    .og .eyebrow { font-size: 15px; }
    .og::before { content: ''; position: absolute; inset: 16% 10% 24%; z-index: -1; background: radial-gradient(closest-side, rgb(4 5 13 / .74), rgb(4 5 13 / .35) 65%, transparent); }
  </style>`);
  document.getElementById('app').insertAdjacentHTML('beforeend', `<div class="og">
    <p class="eyebrow"><span>✦</span> New Year's Eve, live <span>✦</span></p>
    <h1>Countdown to <span class="year gold-text">2027</span></h1>
    <p class="sub">Real-time fireworks · a voiced final ten seconds · music</p>
  </div>`);
  const { director, engine } = window.app;
  director.calm = 0;
  director.reset(0);
  const W = innerWidth, H = innerHeight;
  const fire = (shots) => { for (const [spec, x, y] of shots) engine.burst(spec, x * W, y * H); };
  fire([
    [{ pattern: 'kamuro', colors: ['gold'], size: 1.35 }, 0.14, 0.26],
    [{ pattern: 'willow', colors: ['gold'], size: 1.2 }, 0.86, 0.24],
  ]);
  await new Promise((r) => setTimeout(r, 750));
  fire([
    [{ pattern: 'peony', colors: ['rose'], accent: 'white', size: 1.15 }, 0.7, 0.17],
    [{ pattern: 'chrysanthemum', colors: ['cyan'], size: 1.05 }, 0.33, 0.13],
    [{ pattern: 'ring', colors: ['violet'], accent: 'gold', size: 0.8 }, 0.52, 0.07],
  ]);
});
await page.waitForTimeout(1250);
await page.screenshot({ path: join(pub, 'og.jpg'), type: 'jpeg', quality: 86 });
console.log('public/og.jpg');

await browser.close();
await server.close();
