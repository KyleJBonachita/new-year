export function $<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

let toastTimer = 0;

export function toast(message: string, ms = 2600): void {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => element.classList.remove('is-visible'), ms);
}

/** Screen-reader announcement for milestones (not every second). */
export function announce(message: string): void {
  const element = $('#announcer');
  element.textContent = '';
  requestAnimationFrame(() => (element.textContent = message));
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

/** Runs a Web Animation and resolves when it ends (or immediately if it is cancelled). */
export function play(element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Promise<void> {
  return new Promise((resolve) => {
    const animation = element.animate(keyframes, options);
    animation.onfinish = () => resolve();
    animation.oncancel = () => resolve();
  });
}
