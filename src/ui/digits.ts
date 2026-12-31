import { play } from './dom.ts';

/** A row of odometer digits: each changed digit rolls up and out while the new one springs in. */
export class DigitRoller {
  private readonly root: HTMLElement;
  private readonly reduced: boolean;
  private cells: HTMLElement[] = [];
  private value = '';

  constructor(root: HTMLElement, reduced: boolean) {
    this.root = root;
    this.reduced = reduced;
  }

  set(text: string): void {
    if (text === this.value) return;
    const first = this.value === '';
    while (this.cells.length < text.length) {
      const cell = document.createElement('span');
      cell.className = 'cell';
      this.root.prepend(cell);
      this.cells.unshift(cell);
    }
    while (this.cells.length > text.length) this.cells.shift()!.remove();
    const previous = this.value.padStart(text.length, ' ');
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== previous[i]) this.roll(this.cells[i], text[i], first);
    }
    this.value = text;
  }

  private roll(cell: HTMLElement, char: string, instant: boolean): void {
    const old = cell.querySelector<HTMLElement>('.glyph:not(.out)');
    const next = document.createElement('span');
    next.className = 'glyph';
    next.textContent = char;
    cell.append(next);
    if (!old) return;
    if (instant || this.reduced || document.hidden) {
      old.remove();
      return;
    }
    old.classList.add('out');
    play(old, [
      { transform: 'translateY(0) scale(1)', opacity: 1, filter: 'blur(0)' },
      { transform: 'translateY(-100%) scale(.92)', opacity: 0, filter: 'blur(4px)' },
    ], { duration: 520, easing: 'cubic-bezier(.55,0,.6,.2)' }).then(() => old.remove());
    next.animate([
      { transform: 'translateY(100%) scale(.92)', opacity: 0, filter: 'blur(4px)' },
      { transform: 'translateY(0) scale(1)', opacity: 1, filter: 'blur(0)' },
    ], { duration: 680, delay: 40, easing: 'cubic-bezier(.2,.85,.25,1.15)', fill: 'backwards' });
  }
}
