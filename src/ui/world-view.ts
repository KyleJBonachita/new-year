import { CITIES } from '../config.ts';
import { cityStatus } from '../lib/countdown.ts';
import { formatSpan } from '../lib/time.ts';
import { $ } from './dom.ts';

interface Row {
  name: string;
  zone: string;
  you: boolean;
  item: HTMLLIElement;
  time: HTMLElement;
  status: HTMLElement;
  format: Intl.DateTimeFormat;
}

/** The wave of midnights sweeping west: which cities have welcomed the new year, which are next. */
export class WorldView {
  private readonly rows: Row[] = [];
  private nextName = '';
  private userScrolled = 0;

  constructor(userZone: string) {
    const list = $('#world-list');
    const entries = [...CITIES.map((c) => ({ ...c, you: false }))];
    if (!CITIES.some((c) => c.zone === userZone)) entries.push({ name: 'You', zone: userZone, you: true });
    for (const entry of entries) {
      const item = document.createElement('li');
      item.className = 'city';
      item.classList.toggle('you', entry.you || entry.zone === userZone);
      const dot = document.createElement('span');
      dot.className = 'city-dot';
      const name = document.createElement('span');
      name.className = 'city-name';
      name.textContent = entry.name;
      const time = document.createElement('span');
      time.className = 'city-time';
      const status = document.createElement('span');
      status.className = 'city-status';
      item.append(dot, name, time, status);
      list.append(item);
      this.rows.push({
        ...entry, item, time, status,
        format: new Intl.DateTimeFormat(undefined, { timeZone: entry.zone, hour: 'numeric', minute: '2-digit' }),
      });
    }
    list.addEventListener('scroll', () => (this.userScrolled = performance.now()), { passive: true });
  }

  update(now: number, year: number): void {
    const statuses = this.rows.map((row) => ({ row, ...cityStatus(now, year, row.zone) }));
    statuses.sort((a, b) => a.midnight - b.midnight);
    const list = $('#world-list');
    statuses.forEach(({ row }, i) => {
      if (list.children[i] !== row.item) list.insertBefore(row.item, list.children[i] ?? null);
    });

    let next: (typeof statuses)[number] | undefined;
    for (const s of statuses) {
      s.row.time.textContent = s.row.format.format(now);
      if (s.celebrated) {
        s.row.status.textContent = -s.delta < 3600e3 ? 'Celebrating now' : `${formatSpan(-s.delta)} into ${year}`;
      } else {
        next ??= s;
        s.row.status.textContent = `in ${formatSpan(s.delta)}`;
      }
      s.row.item.dataset.state = s.celebrated ? 'past' : s === next ? 'next' : 'future';
    }

    const cities = statuses.filter((s) => !s.row.you);
    const done = cities.filter((s) => s.celebrated).length;
    const status = $('#world-status');
    if (done === 0 && next) status.textContent = `${next.row.name} welcomes ${year} first, in ${formatSpan(next.delta)}`;
    else if (next) status.textContent = `${done} of ${cities.length} cities are in ${year} · next: ${next.row.name}`;
    else status.textContent = `Every city has welcomed ${year}`;

    const front = (Date.UTC(year, 0, 1) - now) / 3600e3;
    $('#world-wave').style.transform = `scaleX(${Math.max(0, Math.min(1, (14 - front) / 26))})`;

    if (next && next.row.name !== this.nextName && performance.now() - this.userScrolled > 8000) {
      this.nextName = next.row.name;
      const item = next.row.item;
      list.scrollTo({ left: item.offsetLeft - list.clientWidth / 2 + item.offsetWidth / 2, behavior: 'smooth' });
    }
  }
}
