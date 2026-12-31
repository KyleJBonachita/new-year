import { $, play } from './dom.ts';

type Mode = 'minute' | 'ten';

/** The last minute: a clock dial that empties, then ten huge numbers that hit like drums. */
export class FinalView {
  private readonly reduced: boolean;
  private readonly ticks: SVGLineElement[] = [];
  private readonly number = $('#final-number');
  private readonly fill = $('#dial-fill') as unknown as SVGCircleElement;
  private mode: Mode | null = null;
  private shown = -1;

  constructor(reduced: boolean) {
    this.reduced = reduced;
    const group = $('#dial-ticks') as unknown as SVGGElement;
    for (let i = 0; i < 60; i++) {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', '100');
      line.setAttribute('x2', '100');
      line.setAttribute('y1', i % 5 === 0 ? '3' : '6');
      line.setAttribute('y2', '13');
      line.setAttribute('transform', `rotate(${i * 6} 100 100)`);
      line.classList.toggle('major', i % 6 === 0);
      group.append(line);
      this.ticks.push(line);
    }
  }

  setMode(mode: Mode | null, year: number): void {
    if (mode === this.mode) return;
    this.mode = mode;
    const view = $('#view-final');
    view.dataset.mode = mode ?? '';
    $('#final-caption').textContent = mode === 'ten' ? `to ${year}` : `seconds to ${year}`;
    this.shown = -1;
  }

  setSeconds(seconds: number): void {
    if (seconds === this.shown || !this.mode) return;
    const first = this.shown === -1;
    this.shown = seconds;
    this.ticks.forEach((tick, i) => {
      const visible = this.mode === 'minute' || i % 6 === 0;
      tick.classList.toggle('hidden', !visible);
      tick.classList.toggle('on', this.mode === 'minute' ? i < seconds : i / 6 < seconds);
    });

    const old = this.number.querySelector<HTMLElement>('.num:not(.out)');
    const next = document.createElement('span');
    next.className = 'num';
    next.textContent = String(seconds);
    this.number.append(next);
    if (!old) return;
    old.classList.add('out');
    if (this.reduced || first || document.hidden) {
      old.remove();
      return;
    }
    if (this.mode === 'ten') {
      play(old, [
        { transform: 'scale(1)', opacity: 1, filter: 'blur(0)' },
        { transform: 'scale(.55)', opacity: 0, filter: 'blur(14px)' },
      ], { duration: 320, easing: 'cubic-bezier(.4,0,1,1)' }).then(() => old.remove());
      next.animate([
        { transform: 'scale(1.9)', opacity: 0, filter: 'blur(22px)' },
        { transform: 'scale(.96)', opacity: 1, filter: 'blur(0)', offset: 0.7 },
        { transform: 'scale(1)', opacity: 1, filter: 'blur(0)' },
      ], { duration: 520, easing: 'cubic-bezier(.16,1,.3,1)' });
      this.shockwave();
      const stage = $('#stage');
      stage.classList.remove('shake');
      void stage.offsetWidth;
      stage.classList.add('shake');
    } else {
      play(old, [
        { transform: 'translateY(0)', opacity: 1 },
        { transform: 'translateY(-28%)', opacity: 0, filter: 'blur(6px)' },
      ], { duration: 300, easing: 'cubic-bezier(.5,0,.75,0)' }).then(() => old.remove());
      next.animate([
        { transform: 'translateY(28%)', opacity: 0, filter: 'blur(6px)' },
        { transform: 'translateY(0)', opacity: 1, filter: 'blur(0)' },
      ], { duration: 520, delay: 170, easing: 'cubic-bezier(.2,.9,.3,1.2)', fill: 'backwards' });
    }
  }

  private shockwave(): void {
    const wave = document.createElement('span');
    wave.className = 'wave';
    $('.final-dial').append(wave);
    play(wave, [
      { transform: 'translate(-50%, -50%) scale(.55)', opacity: 0.9 },
      { transform: 'translate(-50%, -50%) scale(1.7)', opacity: 0 },
    ], { duration: 900, easing: 'cubic-bezier(.16,1,.3,1)' }).then(() => wave.remove());
  }

  /** Smooth ring: the whole minute, or each single second in the last ten. */
  frame(remainingMs: number): void {
    if (!this.mode) return;
    const fraction = this.mode === 'minute' ? remainingMs / 60000 : (remainingMs % 1000) / 1000 || 1;
    this.fill.style.strokeDashoffset = String(1 - Math.max(0, Math.min(1, fraction)));
  }
}
