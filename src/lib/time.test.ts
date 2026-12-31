import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityFromZone, formatOffset, formatSpan, newYearInstant, zoneOffset } from './time.ts';
import { computeCountdown, cityStatus } from './countdown.ts';
import { CueTimeline } from './timeline.ts';

const iso = (ms: number) => new Date(ms).toISOString();

test('midnight on 1 January 2027 in different zones', () => {
  assert.equal(iso(newYearInstant(2027, 'Asia/Manila')), '2026-12-31T16:00:00.000Z');
  assert.equal(iso(newYearInstant(2027, 'Pacific/Kiritimati')), '2026-12-31T10:00:00.000Z');
  assert.equal(iso(newYearInstant(2027, 'Australia/Sydney')), '2026-12-31T13:00:00.000Z');
  assert.equal(iso(newYearInstant(2027, 'Asia/Kolkata')), '2026-12-31T18:30:00.000Z');
  assert.equal(iso(newYearInstant(2027, 'Europe/London')), '2027-01-01T00:00:00.000Z');
  assert.equal(iso(newYearInstant(2027, 'America/New_York')), '2027-01-01T05:00:00.000Z');
  assert.equal(iso(newYearInstant(2027, 'Pacific/Honolulu')), '2027-01-01T10:00:00.000Z');
});

test('zone offsets and labels', () => {
  const t = Date.parse('2026-12-31T12:00:00Z');
  assert.equal(zoneOffset(t, 'Asia/Manila'), 8 * 3600e3);
  assert.equal(zoneOffset(t, 'America/Los_Angeles'), -8 * 3600e3);
  assert.equal(formatOffset(5.5 * 3600e3), 'UTC+05:30');
  assert.equal(formatOffset(-5 * 3600e3), 'UTC\u221205:00');
  assert.equal(cityFromZone('America/Los_Angeles'), 'Los Angeles');
  assert.equal(formatSpan(3 * 3600e3 + 12 * 60e3), '3h 12m');
  assert.equal(formatSpan(45 * 60e3), '45m');
});

test('countdown phases around midnight', () => {
  const zone = 'Asia/Manila';
  const midnight = newYearInstant(2027, zone);
  const at = (secondsBefore: number) => computeCountdown(midnight - secondsBefore * 1000, zone);

  const far = at(6 * 3600 + 5);
  assert.equal(far.phase, 'countdown');
  assert.equal(far.year, 2027);
  assert.deepEqual([far.days, far.hours, far.minutes, far.seconds], [0, 6, 0, 5]);

  assert.equal(at(61).phase, 'countdown');
  assert.equal(at(60).phase, 'final-minute');
  assert.equal(at(10.5).phase, 'final-minute');
  assert.equal(at(10).phase, 'final-ten');
  assert.equal(at(10).totalSeconds, 10);
  assert.equal(at(9.2).totalSeconds, 10);
  assert.equal(at(0.001).totalSeconds, 1);

  const after = at(-1);
  assert.equal(after.phase, 'celebration');
  assert.equal(after.year, 2027);
  assert.equal(after.midnight, midnight);

  const nextDay = computeCountdown(midnight + 24 * 3600e3 + 1000, zone);
  assert.equal(nextDay.phase, 'countdown');
  assert.equal(nextDay.year, 2028);
});

test('cities know whether they have celebrated', () => {
  const now = Date.parse('2026-12-31T14:00:00Z');
  assert.equal(cityStatus(now, 2027, 'Australia/Sydney').celebrated, true);
  assert.equal(cityStatus(now, 2027, 'Asia/Manila').celebrated, false);
  assert.equal(cityStatus(now, 2027, 'Asia/Manila').delta, 2 * 3600e3);
});

test('cue timeline fires once, skips stale cues and resets after a jump', () => {
  const fired: string[] = [];
  const timeline = new CueTimeline([
    { id: 'a', offset: -10, run: () => fired.push('a') },
    { id: 'b', offset: 0, lead: 1, run: () => fired.push('b') },
  ]);
  const midnight = 1_000_000;
  timeline.update(midnight - 10_100, midnight);
  timeline.update(midnight - 9_990, midnight);
  timeline.update(midnight - 9_900, midnight);
  assert.deepEqual(fired, ['a']);
  timeline.update(midnight - 1_000, midnight);
  assert.deepEqual(fired, ['a', 'b']);
  timeline.update(midnight + 3_000, midnight);
  assert.deepEqual(fired, ['a', 'b']);
  timeline.update(midnight - 20_000, midnight);
  timeline.update(midnight - 9_999, midnight);
  assert.deepEqual(fired, ['a', 'b', 'a']);
});
