export interface CueContext {
  /** Exact clock time of the cue (ms). */
  at: number;
  /** How far past the cue we are when it fires (ms, ≥ −lead). */
  late: number;
}

export interface Cue {
  id: string;
  /** Seconds relative to midnight (negative = before). */
  offset: number;
  /** Fire this many seconds early, so audio can be scheduled sample-accurately. */
  lead?: number;
  /** Skip the cue if we arrive more than this many seconds after it. */
  maxLate?: number;
  run: (context: CueContext) => void;
}

/**
 * Fires cues placed around midnight exactly once. Jumping in time (preview, sleeping laptop) resets it,
 * and cues that are long past are skipped instead of replayed.
 */
export class CueTimeline {
  private fired = new Set<string>();
  private midnight = Number.NaN;
  private lastNow = Number.NaN;
  private readonly cues: Cue[];

  constructor(cues: Cue[]) {
    this.cues = cues;
  }

  /** Returns true when the timeline was reset (new midnight or a jump in time); `onReset` runs before any cue. */
  update(now: number, midnight: number, onReset?: () => void): boolean {
    const jumped = Number.isFinite(this.lastNow) && (now < this.lastNow - 250 || now > this.lastNow + 5000);
    const reset = midnight !== this.midnight || jumped;
    if (reset) {
      this.fired.clear();
      this.midnight = midnight;
      onReset?.();
    }
    this.lastNow = now;
    for (const cue of this.cues) {
      if (this.fired.has(cue.id)) continue;
      const at = midnight + cue.offset * 1000;
      const lead = (cue.lead ?? 0) * 1000;
      if (now < at - lead) continue;
      this.fired.add(cue.id);
      const late = now - at;
      if (late > (cue.maxLate ?? 0.75) * 1000) continue;
      cue.run({ at, late });
    }
    return reset;
  }
}
