const cache = new Map<string, Float32Array>();

export const TEXT_FONT = '"Manrope Variable", "Manrope", system-ui, sans-serif';

/**
 * Samples the shape of `text` into points centred on (0, 0) and scaled so the text is 1 unit wide:
 * [x0, y0, x1, y1, ...]. `columns` sets the density across the width. Used by text shells to write words in the sky.
 */
export function textPoints(text: string, columns = 70): Float32Array {
  const key = `${text.toUpperCase()}|${columns}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const fontSize = 120;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const label = text.toUpperCase();
  ctx.font = `800 ${fontSize}px ${TEXT_FONT}`;
  const textWidth = Math.max(1, ctx.measureText(label).width);
  canvas.width = Math.ceil(textWidth + 24);
  canvas.height = Math.ceil(fontSize * 1.3);
  ctx.font = `800 ${fontSize}px ${TEXT_FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.fillText(label, canvas.width / 2, canvas.height / 2);

  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const step = Math.max(2, textWidth / columns);
  const points: number[] = [];
  for (let y = step / 2; y < height; y += step) {
    for (let x = step / 2; x < width; x += step) {
      const jx = x + (Math.random() - 0.5) * step * 0.5;
      const jy = y + (Math.random() - 0.5) * step * 0.5;
      const ix = Math.min(width - 1, Math.max(0, Math.round(jx)));
      const iy = Math.min(height - 1, Math.max(0, Math.round(jy)));
      if (data[(iy * width + ix) * 4 + 3] > 140) points.push((jx - width / 2) / textWidth, (jy - height / 2) / textWidth);
    }
  }
  const result = Float32Array.from(points);
  cache.set(key, result);
  return result;
}
