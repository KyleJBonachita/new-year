import { buildShareUrl, cleanName, SITE_URL, type AppConfig } from '../config.ts';
import { formatOffset, zoneOffset } from '../lib/time.ts';
import { $, copyText, toast } from './dom.ts';

/** Where shared links point: the live site, or wherever this copy happens to be hosted. */
function baseUrl(): string {
  return location.protocol.startsWith('http') && !/^(localhost|127\.|192\.168\.)/.test(location.hostname) ? new URL('./', location.href).toString() : SITE_URL;
}

const TARGETS: Record<string, (url: string, text: string) => string> = {
  whatsapp: (url, text) => `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`,
  messenger: (url) => `fb-messenger://share/?link=${encodeURIComponent(url)}`,
  facebook: (url) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
  x: (url, text) => `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
  telegram: (url, text) => `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`,
  email: (url, text) => `mailto:?subject=${encodeURIComponent(text)}&body=${encodeURIComponent(`${text}\n\n${url}`)}`,
};

export function setupShare(config: AppConfig, year: () => number): { open: () => void } {
  const dialog = $<HTMLDialogElement>('#share-dialog');
  const to = $<HTMLInputElement>('#share-to');
  const from = $<HTMLInputElement>('#share-from');
  const fixed = $<HTMLInputElement>('#share-fixed');
  const link = $<HTMLInputElement>('#share-link');
  const native = $<HTMLButtonElement>('#share-native');
  const touch = matchMedia('(pointer: coarse)').matches;
  to.value = config.to;
  from.value = config.from;
  $('#share-zone').textContent = formatOffset(zoneOffset(Date.now(), config.timeZone));
  native.hidden = !navigator.share;

  const message = () => {
    const name = cleanName(to.value);
    return name ? `Happy New Year, ${name}! Let's count down to ${year()} together` : `Count down to ${year()} with me: live fireworks, voice and music`;
  };
  const refresh = () => {
    const url = buildShareUrl(baseUrl(), { to: to.value, from: from.value, timeZone: fixed.checked ? config.timeZone : undefined });
    link.value = url;
    dialog.querySelectorAll<HTMLAnchorElement>('a[data-target]').forEach((a) => {
      const target = a.dataset.target!;
      a.href = TARGETS[target](url, message());
      if (target === 'messenger') a.hidden = !touch;
    });
  };
  for (const input of [to, from, fixed]) input.addEventListener('input', refresh);
  $('#share-copy').addEventListener('click', async () => {
    toast((await copyText(link.value)) ? 'Link copied. Paste it anywhere.' : 'Copy the link from the box.');
  });
  native.addEventListener('click', () => {
    navigator.share?.({ title: `Countdown to ${year()}`, text: message(), url: link.value }).catch(() => {});
  });
  link.addEventListener('focus', () => link.select());

  return {
    open: () => {
      refresh();
      dialog.showModal();
    },
  };
}

export function setupEmbed(config: AppConfig, year: () => number): { open: () => void } {
  const dialog = $<HTMLDialogElement>('#embed-dialog');
  const code = $<HTMLTextAreaElement>('#embed-code');
  const fixed = $<HTMLInputElement>('#embed-fixed');
  $('#embed-zone').textContent = formatOffset(zoneOffset(Date.now(), config.timeZone));

  const refresh = () => {
    const size = dialog.querySelector<HTMLInputElement>('input[name="embed-size"]:checked')?.value ?? 'responsive';
    const src = buildShareUrl(baseUrl(), { embed: true, timeZone: fixed.checked ? config.timeZone : undefined });
    const title = `Countdown to ${year()}`;
    const attrs = `src="${src}" title="${title}" allow="autoplay; fullscreen" allowfullscreen loading="lazy"`;
    code.value =
      size === 'fixed'
        ? `<iframe ${attrs} width="800" height="450" style="border:0;border-radius:16px;max-width:100%"></iframe>`
        : `<div style="position:relative;width:100%;aspect-ratio:${size === 'square' ? '1/1' : '16/9'};border-radius:16px;overflow:hidden;background:#04050d"><iframe ${attrs} style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe></div>`;
    $<HTMLAnchorElement>('#embed-open').href = src;
  };
  dialog.addEventListener('change', refresh);
  $('#embed-copy').addEventListener('click', async () => {
    toast((await copyText(code.value)) ? 'Embed code copied.' : 'Copy the code from the box.');
  });
  code.addEventListener('focus', () => code.select());

  return {
    open: () => {
      refresh();
      dialog.showModal();
    },
  };
}
