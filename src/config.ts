import { isValidTimeZone, localTimeZone } from './lib/time.ts';

export const SITE_URL = 'https://new-year.siquijor.workers.dev/';

export interface AppConfig {
  /** IANA zone whose midnight is counted down to. */
  timeZone: string;
  /** True when the link fixes the zone (`?tz=`), false when it follows the viewer. */
  zoneFromLink: boolean;
  /** Compact layout for iframes (`?embed=1`, or detected automatically when framed). */
  embed: boolean;
  /** Start this many seconds before midnight (`?preview=15`). */
  preview: number | null;
  /** Personal greeting (`?to=Maria&from=Kyle`). */
  to: string;
  from: string;
  /** Start without sound (`?sound=0`). */
  muted: boolean;
  reducedMotion: boolean;
}

/** Trims, strips control characters and caps a name from the URL. Always rendered as text. */
export function cleanName(value: string | null, max = 28): string {
  if (!value) return '';
  const cleaned = Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f<>]/g, '').replace(/\s+/g, ' ').trim());
  return cleaned.slice(0, max).join('');
}

function framed(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function readConfig(search: string = location.search): AppConfig {
  const params = new URLSearchParams(search);
  const tz = params.get('tz');
  const zoneFromLink = !!tz && isValidTimeZone(tz);
  const previewParam = params.get('preview') ?? params.get('demo');
  const preview = previewParam === null ? null : Math.min(600, Math.max(3, Number(previewParam) || 15));
  const embedParam = params.get('embed');

  return {
    timeZone: zoneFromLink ? tz! : localTimeZone(),
    zoneFromLink,
    embed: embedParam === null ? framed() : embedParam !== '0',
    preview,
    to: cleanName(params.get('to')),
    from: cleanName(params.get('from')),
    muted: params.get('sound') === '0',
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
}

/** Builds a share link that keeps the personal greeting and, optionally, a fixed time zone. */
export function buildShareUrl(base: string, options: { to?: string; from?: string; timeZone?: string; embed?: boolean; preview?: number }): string {
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  const to = cleanName(options.to ?? '');
  const from = cleanName(options.from ?? '');
  if (to) url.searchParams.set('to', to);
  if (from) url.searchParams.set('from', from);
  if (options.timeZone) url.searchParams.set('tz', options.timeZone);
  if (options.embed) url.searchParams.set('embed', '1');
  if (options.preview) url.searchParams.set('preview', String(options.preview));
  return url.toString();
}

export interface City {
  name: string;
  zone: string;
}

/** Ordered roughly east to west: the order midnight reaches them. */
export const CITIES: City[] = [
  { name: 'Kiritimati', zone: 'Pacific/Kiritimati' },
  { name: 'Auckland', zone: 'Pacific/Auckland' },
  { name: 'Sydney', zone: 'Australia/Sydney' },
  { name: 'Tokyo', zone: 'Asia/Tokyo' },
  { name: 'Manila', zone: 'Asia/Manila' },
  { name: 'New Delhi', zone: 'Asia/Kolkata' },
  { name: 'Dubai', zone: 'Asia/Dubai' },
  { name: 'Paris', zone: 'Europe/Paris' },
  { name: 'London', zone: 'Europe/London' },
  { name: 'Rio de Janeiro', zone: 'America/Sao_Paulo' },
  { name: 'New York', zone: 'America/New_York' },
  { name: 'Los Angeles', zone: 'America/Los_Angeles' },
  { name: 'Honolulu', zone: 'Pacific/Honolulu' },
];

export const GREETINGS: { text: string; lang: string }[] = [
  { text: 'Manigong Bagong Taon', lang: 'fil' },
  { text: 'Malipayong Bag-ong Tuig', lang: 'ceb' },
  { text: 'Bonne année', lang: 'fr' },
  { text: 'Feliz Año Nuevo', lang: 'es' },
  { text: 'Frohes neues Jahr', lang: 'de' },
  { text: '新年快乐', lang: 'zh' },
  { text: 'あけましておめでとう', lang: 'ja' },
  { text: '새해 복 많이 받으세요', lang: 'ko' },
  { text: 'Felice anno nuovo', lang: 'it' },
  { text: 'Feliz Ano Novo', lang: 'pt' },
  { text: 'Selamat Tahun Baru', lang: 'id' },
  { text: 'Chúc mừng năm mới', lang: 'vi' },
  { text: 'С Новым годом', lang: 'ru' },
  { text: 'Gelukkig nieuwjaar', lang: 'nl' },
  { text: 'नया साल मुबारक', lang: 'hi' },
  { text: 'سنة جديدة سعيدة', lang: 'ar' },
];
