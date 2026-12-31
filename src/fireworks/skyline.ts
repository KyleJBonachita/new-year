export interface SceneLayout {
  /** Water line, in CSS px from the top. Shells launch from here, behind the buildings. */
  horizon: number;
  /** Top of the skyline band, in CSS px from the top. */
  skyTop: number;
}

export function sceneLayout(width: number, height: number): SceneLayout {
  const portrait = height > width * 1.1;
  const horizon = Math.round(height * (portrait ? 0.84 : 0.83));
  const band = Math.round(Math.min(height * (portrait ? 0.17 : 0.2), width * 0.3));
  return { horizon, skyTop: horizon - band };
}

export interface Skyline {
  canvas: HTMLCanvasElement;
  /** Aviation beacons on the tallest towers, in CSS px. */
  beacons: { x: number; y: number }[];
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Paints the city on the water line into a canvas the height of the skyline band. RGB is the building
 * colour with lit windows, alpha is the silhouette. Seeded, so the city looks the same on every visit.
 */
export function drawSkyline(width: number, layout: SceneLayout, pixelRatio: number): Skyline {
  const band = layout.horizon - layout.skyTop;
  const canvas = document.createElement('canvas');
  const ratio = Math.min(pixelRatio, 1.5);
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(band * ratio));
  const ctx = canvas.getContext('2d')!;
  ctx.scale(ratio, ratio);
  const rnd = mulberry32(2027);
  const unit = Math.max(0.7, Math.min(1.4, width / 1400));
  const beacons: { x: number; y: number }[] = [];

  const windows = (x: number, top: number, w: number, lit: number, warm: boolean, dim: number) => {
    const cw = 6.5 * unit, ch = 8.5 * unit;
    for (let wy = top + 6 * unit; wy < band - 4 * unit; wy += ch) {
      for (let wx = x + 4 * unit; wx < x + w - 5 * unit; wx += cw) {
        if (rnd() > lit) continue;
        const k = 0.55 + rnd() * 0.45;
        const cool = !warm || rnd() < 0.18;
        ctx.fillStyle = cool
          ? `rgba(${Math.round(150 * k * dim)}, ${Math.round(190 * k * dim)}, ${Math.round(255 * k * dim)}, 1)`
          : `rgba(${Math.round(255 * k * dim)}, ${Math.round(196 * k * dim)}, ${Math.round(120 * k * dim)}, 1)`;
        ctx.fillRect(wx, wy, 2.2 * unit, 3.2 * unit);
      }
    }
  };

  const building = (x: number, w: number, h: number, color: string, lit: number, warm: boolean, dim: number) => {
    const top = band - h;
    ctx.fillStyle = color;
    const style = rnd();
    ctx.beginPath();
    if (style < 0.18) {
      const step = w * 0.22;
      ctx.rect(x, top + 10 * unit, w, h);
      ctx.rect(x + step, top, w - step * 2, 12 * unit);
    } else if (style < 0.3) {
      ctx.moveTo(x, band);
      ctx.lineTo(x, top + w * 0.35);
      ctx.lineTo(x + w, top);
      ctx.lineTo(x + w, band);
    } else {
      ctx.rect(x, top, w, h);
      if (rnd() < 0.35) ctx.rect(x + w * 0.3, top - 6 * unit, w * 0.25, 6 * unit);
    }
    ctx.fill();
    windows(x, top, w, lit, warm, dim);
  };

  // Far layer: hazy, low and dense.
  for (let x = -20; x < width + 20; ) {
    const w = (26 + rnd() * 46) * unit;
    building(x, w, band * (0.16 + rnd() * 0.32), '#0d1024', 0.12, rnd() < 0.5, 0.55);
    x += w + rnd() * 6 * unit;
  }

  // Landmark towers with spires and beacons.
  const towers = width < 700 ? [0.72] : [0.18, 0.63, 0.82];
  for (const at of towers) {
    const x = width * at + (rnd() - 0.5) * 60 * unit;
    const w = (30 + rnd() * 14) * unit;
    const h = band * (0.72 + rnd() * 0.16);
    const top = band - h;
    ctx.fillStyle = '#05060f';
    ctx.beginPath();
    ctx.rect(x, top + 22 * unit, w, h);
    ctx.rect(x + w * 0.15, top + 8 * unit, w * 0.7, 16 * unit);
    ctx.rect(x + w * 0.32, top - 4 * unit, w * 0.36, 14 * unit);
    ctx.fill();
    ctx.fillRect(x + w / 2 - 1.1 * unit, top - 40 * unit, 2.2 * unit, 38 * unit);
    windows(x, top + 22 * unit, w, 0.32, true, 0.9);
    beacons.push({ x: x + w / 2, y: layout.skyTop + top - 40 * unit });
  }

  // Near layer: darker, taller, more lights.
  for (let x = -30; x < width + 30; ) {
    const w = (34 + rnd() * 62) * unit;
    const tall = rnd() < 0.16;
    building(x, w, band * (tall ? 0.46 + rnd() * 0.2 : 0.12 + rnd() * 0.3), '#05060f', 0.2 + rnd() * 0.18, true, 1);
    x += w + (rnd() < 0.2 ? rnd() * 40 * unit : 0);
  }

  // A suspension bridge with deck lights on one side of the harbour.
  if (width > 520) {
    const left = width * 0.02, right = width * 0.34;
    const deck = band - band * 0.09;
    ctx.strokeStyle = '#05060f';
    ctx.fillStyle = '#05060f';
    ctx.lineWidth = 3 * unit;
    ctx.fillRect(left, deck, right - left, 4 * unit);
    const towerX = [left + (right - left) * 0.28, left + (right - left) * 0.72];
    const towerTop = band - band * 0.42;
    for (const tx of towerX) ctx.fillRect(tx - 3 * unit, towerTop, 6 * unit, band - towerTop);
    ctx.lineWidth = 1.2 * unit;
    ctx.beginPath();
    ctx.moveTo(left, deck);
    ctx.quadraticCurveTo((left + towerX[0]) / 2, deck - 6 * unit, towerX[0], towerTop);
    ctx.quadraticCurveTo((towerX[0] + towerX[1]) / 2, deck + 4 * unit, towerX[1], towerTop);
    ctx.quadraticCurveTo((towerX[1] + right) / 2, deck - 6 * unit, right, deck);
    ctx.stroke();
    for (let x = left + 4; x < right; x += 11 * unit) {
      ctx.fillStyle = 'rgba(255, 214, 150, 1)';
      ctx.fillRect(x, deck - 1.5 * unit, 2 * unit, 2 * unit);
    }
    for (const tx of towerX) beacons.push({ x: tx, y: layout.skyTop + towerTop - 2 });
  }

  return { canvas, beacons: beacons.slice(0, 4) };
}
