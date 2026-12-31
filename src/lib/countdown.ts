import { midnightInstant, newYearInstant, zonedParts } from './time.ts';

export type Phase = 'countdown' | 'final-minute' | 'final-ten' | 'celebration';

export interface CountdownState {
  phase: Phase;
  /** The year being counted down to, or celebrated on New Year's Day. */
  year: number;
  /** Midnight that starts `year` in the chosen zone. */
  midnight: number;
  /** Milliseconds until midnight (negative once it has passed). */
  remaining: number;
  /** Whole seconds left, rounded up: "10" shows from T−10.000 to T−9.001. */
  totalSeconds: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  /** Share of the current year that has passed (0–1). */
  yearProgress: number;
}

export const FINAL_MINUTE = 60;
export const FINAL_TEN = 10;

/**
 * The New Year state at `now` in `timeZone`. New Year's Day itself (local) is the celebration;
 * every other day counts down to the next 1 January.
 */
export function computeCountdown(now: number, timeZone: string): CountdownState {
  const wall = zonedParts(now, timeZone);
  const celebrating = wall.month === 1 && wall.day === 1;
  const year = celebrating ? wall.year : wall.year + 1;
  const midnight = newYearInstant(year, timeZone);
  const remaining = midnight - now;
  const totalSeconds = Math.max(0, Math.ceil(remaining / 1000));

  const yearStart = celebrating ? midnight : newYearInstant(year - 1, timeZone);
  const yearEnd = celebrating ? newYearInstant(year + 1, timeZone) : midnight;
  const yearProgress = Math.min(1, Math.max(0, (now - yearStart) / (yearEnd - yearStart)));

  let phase: Phase = 'countdown';
  if (celebrating || remaining <= 0) phase = 'celebration';
  else if (totalSeconds <= FINAL_TEN) phase = 'final-ten';
  else if (totalSeconds <= FINAL_MINUTE) phase = 'final-minute';

  return {
    phase,
    year,
    midnight,
    remaining,
    totalSeconds,
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    yearProgress,
  };
}

export interface CityStatus {
  midnight: number;
  /** True once this city has reached 1 January of `year`. */
  celebrated: boolean;
  /** Milliseconds until (positive) or since (negative) the city's midnight. */
  delta: number;
}

/** Where a city stands relative to midnight of `year` (its own local midnight). */
export function cityStatus(now: number, year: number, timeZone: string): CityStatus {
  const midnight = newYearInstant(year, timeZone);
  const delta = midnight - now;
  return { midnight, celebrated: delta <= 0, delta };
}

/** The end of New Year's Day (local), after which the countdown to the next year begins. */
export const newYearsDayEnd = (year: number, timeZone: string) => midnightInstant(year, 1, 2, timeZone);
