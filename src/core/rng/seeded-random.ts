/**
 * Seeded pseudo-random number generator (Mulberry32).
 *
 * `Math.random()` is banned project-wide by the linter: it produces a different
 * sequence per run, which would break replay and determinism verification.
 * Every stochastic element in the simulation draws from an instance of this
 * class seeded from the scenario/save file.
 */

/** 2^32 — the divisor that maps the internal uint32 into [0, 1). */
const UINT32_RANGE = 4294967296;

export class SeededRandom {
  private state: number;
  private readonly initialSeed: number;
  /** How many values have been drawn — useful for assertions and debugging. */
  private drawCount = 0;

  constructor(seed: number) {
    if (!Number.isFinite(seed)) {
      throw new RangeError(`SeededRandom: seed must be a finite number, got ${seed}`);
    }
    // Coerce to an unsigned 32-bit integer so seeds like -1 or 2^53 behave sanely.
    this.state = seed >>> 0;
    this.initialSeed = this.state;
  }

  /** The seed this generator was constructed with (unsigned 32-bit form). */
  getSeed(): number {
    return this.initialSeed;
  }

  /** Number of values drawn so far. */
  getDrawCount(): number {
    return this.drawCount;
  }

  /** A float in [0, 1). */
  next(): number {
    this.drawCount++;
    // Math.imul keeps the multiply in 32-bit integer space; the rest is bit twiddling.
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / UINT32_RANGE;
  }

  /** An integer in [min, max], inclusive. */
  nextInt(min: number, max: number): number {
    if (max < min) throw new RangeError(`nextInt: max (${max}) must be >= min (${min})`);
    return Math.floor(this.next() * (max - min + 1)) + min;
  }

  /** A float in [min, max). */
  nextFloat(min: number, max: number): number {
    return this.next() * (max - min) + min;
  }

  /** A boolean with the given probability of being true (default 50%). */
  nextBool(probabilityTrue = 0.5): boolean {
    return this.next() < probabilityTrue;
  }

  /** Pick a uniformly random element. Returns undefined for an empty array. */
  pick<T>(items: readonly T[]): T | undefined {
    if (items.length === 0) return undefined;
    return items[this.nextInt(0, items.length - 1)];
  }

  /**
   * Fisher–Yates shuffle using this generator. Returns a new array; the input
   * is not mutated.
   */
  shuffle<T>(items: readonly T[]): T[] {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = this.nextInt(0, i);
      const tmp = result[i] as T;
      result[i] = result[j] as T;
      result[j] = tmp;
    }
    return result;
  }

  /**
   * A value drawn from a normal distribution with the given mean and standard
   * deviation, via the Box–Muller transform. Used for things like per-aircraft
   * performance variation and wind gusts — never for physics or thresholds.
   */
  nextNormal(mean = 0, standardDeviation = 1): number {
    // Two uniforms are needed; guard against log(0).
    let u1 = this.next();
    while (u1 === 0) u1 = this.next();
    const u2 = this.next();

    const radius = Math.sqrt(-2 * Math.log(u1));
    const theta = 2 * Math.PI * u2;
    return mean + standardDeviation * radius * Math.cos(theta);
  }

  /** Reset the generator to its initial state, as if freshly constructed. */
  reset(): void {
    this.state = this.initialSeed;
    this.drawCount = 0;
  }

  /** A snapshot of the internal state, for save files and determinism tests. */
  getState(): number {
    return this.state;
  }

  /** Restore a state previously captured with `getState`. */
  setState(state: number): void {
    this.state = state >>> 0;
  }
}

/** Create a generator from a seed. Syntactic sugar for `new SeededRandom(seed)`. */
export function createSeededRandom(seed: number): SeededRandom {
  return new SeededRandom(seed);
}
