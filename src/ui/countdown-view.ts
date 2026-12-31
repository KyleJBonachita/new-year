import type { AppConfig } from '../config.ts';
import type { CountdownState } from '../lib/countdown.ts';
import { cityFromZone, formatOffset, pad2, zoneOffset } from '../lib/time.ts';
import { DigitRoller } from './digits.ts';
import { $ } from './dom.ts';

/** Days, hours, minutes and seconds, the year, the "until midnight in…" line and the year bar. */
export class CountdownView {
  private readonly rollers: Record<'days' | 'hours' | 'minutes' | 'seconds', DigitRoller>;
  private readonly config: AppConfig;
  private readonly dateFormat: Intl.DateTimeFormat;
  private shownYear = 0;

  constructor(config: AppConfig) {
    this.config = config;
    const roller = (unit: string) => new DigitRoller($(`.unit[data-unit="${unit}"] [data-digits]`), config.reducedMotion);
    this.rollers = { days: roller('days'), hours: roller('hours'), minutes: roller('minutes'), seconds: roller('seconds') };
    this.dateFormat = new Intl.DateTimeFormat(undefined, { timeZone: config.timeZone, weekday: 'long', hour: 'numeric', minute: '2-digit' });
    if (config.to || config.from) {
      const personal = $('#personal');
      personal.hidden = false;
      personal.textContent = config.to && config.from ? `${config.from} is counting down with you, ${config.to}` : config.to ? `For ${config.to}` : `From ${config.from}`;
    }
  }

  update(state: CountdownState, now: number): void {
    const timer = $('#timer');
    const showDays = state.days > 0;
    timer.classList.toggle('has-days', showDays);
    if (showDays) this.rollers.days.set(String(state.days).padStart(2, '0'));
    this.rollers.hours.set(pad2(state.hours));
    this.rollers.minutes.set(pad2(state.minutes));
    this.rollers.seconds.set(pad2(state.seconds));
    timer.dataset.tick = String(state.totalSeconds % 2);
    timer.setAttribute(
      'aria-label',
      `${showDays ? `${state.days} days, ` : ''}${state.hours} hours, ${state.minutes} minutes and ${state.seconds} seconds until ${state.year}`,
    );

    if (state.year !== this.shownYear) {
      this.shownYear = state.year;
      $('#year').textContent = String(state.year);
      $('#progress-year').textContent = String(state.year - 1);
    }
    const percent = state.yearProgress * 100;
    $('#progress-bar').style.width = `${(state.yearProgress * 100).toFixed(3)}%`;
    $('#progress-value').textContent = `${percent >= 99.9 ? percent.toFixed(3) : percent.toFixed(1)}% complete`;

    const offset = formatOffset(zoneOffset(now, this.config.timeZone));
    const place = this.config.zoneFromLink ? `in ${cityFromZone(this.config.timeZone)}` : 'your time';
    $('#where').textContent = `until midnight ${place} (${offset}) · ${this.dateFormat.format(now)}`;
  }
}
