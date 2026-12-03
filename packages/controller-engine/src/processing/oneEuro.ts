/**
 * One Euro filter (Casiez et al., CHI 2012).
 *
 * Adaptive low-pass: heavy smoothing while the phone is nearly still (kills hand tremor and
 * sensor noise), almost no smoothing while it moves fast (no lag on a quick lean).
 * A fixed exponential filter has to choose between jitter and lag; this one does not.
 */
export class OneEuroFilter {
  private x: number | null = null;
  private dx = 0;
  private lastT: number | null = null;

  constructor(
    private readonly minCutoff = 1.2,
    private readonly beta = 0.025,
    private readonly dCutoff = 1.0,
  ) {}

  private static alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  /** `t` in milliseconds. */
  push(value: number, t: number): number {
    if (this.x === null || this.lastT === null || !Number.isFinite(this.x)) {
      this.x = value;
      this.lastT = t;
      this.dx = 0;
      return value;
    }
    const dt = Math.max(0.001, (t - this.lastT) / 1000);
    this.lastT = t;
    const rawDx = (value - this.x) / dt;
    this.dx += OneEuroFilter.alpha(this.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuroFilter.alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }

  value(): number {
    return this.x ?? 0;
  }

  reset(): void {
    this.x = null;
    this.lastT = null;
    this.dx = 0;
  }
}
