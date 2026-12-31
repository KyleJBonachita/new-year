import { GREETINGS, type AppConfig } from '../config.ts';
import { $, play } from './dom.ts';

/** Midnight: the year rolls over on an odometer, "Happy New Year" writes itself in, greetings rotate. */
export class CelebrationView {
  private readonly config: AppConfig;
  private timers: number[] = [];
  private langIndex = 0;
  private running = false;

  constructor(config: AppConfig) {
    this.config = config;
    const hny = $('#hny');
    hny.textContent = '';
    for (const [i, word] of ['Happy', 'New', 'Year'].entries()) {
      const span = document.createElement('span');
      span.className = 'word';
      for (const char of word) {
        const letter = document.createElement('span');
        letter.className = 'letter';
        letter.textContent = char;
        span.append(letter);
      }
      hny.append(span);
      if (i < 2) hny.append(' ');
    }
  }

  private later(ms: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, ms));
  }

  /** `lateMs`: how long after midnight we got here. Arriving late skips the intro animation. */
  start(year: number, lateMs: number): void {
    this.stop();
    this.running = true;
    const view = $('#view-celebrate');
    const intro = lateMs < 4000 && !this.config.reducedMotion;
    view.classList.toggle('intro', intro);
    view.classList.remove('settled');

    const yearEl = $('#hny-year');
    yearEl.setAttribute('aria-label', String(year));
    yearEl.textContent = '';
    const from = String(year - 1);
    const to = String(year);
    for (let i = 0; i < to.length; i++) {
      const cell = document.createElement('span');
      cell.className = 'ycell';
      if (from[i] === to[i]) {
        cell.textContent = to[i];
      } else {
        const reel = document.createElement('span');
        reel.className = 'reel';
        const digits = [from[i], to[i]];
        for (const d of digits) {
          const span = document.createElement('span');
          span.textContent = d;
          reel.append(span);
        }
        reel.style.setProperty('--steps', String(digits.length - 1));
        cell.append(reel);
        if (intro) this.later(650, () => reel.classList.add('roll'));
        else reel.classList.add('done');
      }
      yearEl.append(cell);
    }

    const personal = $('#hny-personal');
    const { to: name, from: sender } = this.config;
    personal.hidden = !name && !sender;
    personal.textContent = name && sender ? `To ${name}, with love from ${sender}` : name ? `To ${name}, with love` : sender ? `With love from ${sender}` : '';

    if (intro) {
      $('#hny').querySelectorAll<HTMLElement>('.letter').forEach((letter, i) => {
        letter.animate([
          { transform: 'translateY(.5em) rotate(8deg)', opacity: 0, filter: 'blur(10px)' },
          { transform: 'translateY(0) rotate(0)', opacity: 1, filter: 'blur(0)' },
        ], { duration: 900, delay: 250 + i * 55, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
      });
      play(yearEl, [
        { transform: 'translateY(30px) scale(.86)', opacity: 0, filter: 'blur(16px)' },
        { transform: 'translateY(0) scale(1)', opacity: 1, filter: 'blur(0)' },
      ], { duration: 1200, easing: 'cubic-bezier(.16,1,.3,1)' });
      this.later(3800, () => view.classList.add('settled'));
    } else {
      view.classList.add('settled');
    }
    this.rotateGreeting(intro ? 2600 : 0);
  }

  private rotateGreeting(delay: number): void {
    const element = $('#hny-lang');
    const show = () => {
      if (!this.running) return;
      const greeting = GREETINGS[this.langIndex++ % GREETINGS.length];
      element.lang = greeting.lang;
      element.textContent = greeting.text;
      if (!this.config.reducedMotion) {
        element.animate([
          { opacity: 0, transform: 'translateY(8px)', filter: 'blur(4px)' },
          { opacity: 1, transform: 'translateY(0)', filter: 'blur(0)' },
        ], { duration: 700, easing: 'cubic-bezier(.16,1,.3,1)' });
      }
      this.later(2800, show);
    };
    this.later(delay, show);
  }

  stop(): void {
    this.running = false;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }
}
