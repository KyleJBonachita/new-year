/**
 * The app's single time source. `now()` is the device clock, corrected by the server's clock when the
 * device is noticeably off, and shifted while previewing the final countdown.
 */
export class Clock {
  private correction = 0;
  private shift = 0;

  now(): number {
    return Date.now() + this.correction + this.shift;
  }

  get previewing(): boolean {
    return this.shift !== 0;
  }

  get correctionMs(): number {
    return this.correction;
  }

  /** Jump so that `target` is `secondsBefore` seconds away. */
  preview(target: number, secondsBefore: number): void {
    this.shift = 0;
    this.shift = target - secondsBefore * 1000 - this.now();
  }

  endPreview(): void {
    this.shift = 0;
  }

  /**
   * Reads the `Date` header from the hosting server. The header has one-second resolution, so the
   * correction is only applied when the device is off by more than two seconds.
   */
  async sync(url: string = location.href): Promise<number> {
    try {
      const probe = new URL(url);
      probe.searchParams.set('clock', String(Date.now()));
      const sent = performance.now();
      const response = await fetch(probe, { method: 'HEAD', cache: 'no-store' });
      const received = performance.now();
      const header = response.headers.get('date');
      if (!header) return 0;
      const server = Date.parse(header) + 500;
      const local = Date.now() - (received - sent) / 2;
      const offset = server - local;
      if (Number.isFinite(offset) && Math.abs(offset) > 2000) this.correction = offset;
      return this.correction;
    } catch {
      return 0;
    }
  }
}
