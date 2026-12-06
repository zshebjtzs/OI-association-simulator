export const RNG_ALGORITHM = 'xorshift32-v1' as const;

export interface RngState {
  readonly algorithm: typeof RNG_ALGORITHM;
  readonly seed: number;
  readonly state: number;
  readonly draws: number;
}

export interface RandomResult {
  readonly value: number;
  readonly rng: RngState;
}

const UINT32_MAX = 0xffff_ffff;
const ZERO_SEED_FALLBACK = 0x6d2b79f5;

export const createRng = (seed: number): RngState => {
  if (!Number.isInteger(seed) || seed < 0 || seed > UINT32_MAX) {
    throw new RangeError('RNG seed must be an unsigned 32-bit integer.');
  }

  return {
    algorithm: RNG_ALGORITHM,
    seed,
    state: seed === 0 ? ZERO_SEED_FALLBACK : seed,
    draws: 0,
  };
};

export const isValidRngState = (value: unknown): value is RngState => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;

  const candidate = value as Record<string, unknown>;
  return (
    candidate.algorithm === RNG_ALGORITHM &&
    typeof candidate.seed === 'number' &&
    Number.isInteger(candidate.seed) &&
    candidate.seed >= 0 &&
    candidate.seed <= UINT32_MAX &&
    typeof candidate.state === 'number' &&
    Number.isInteger(candidate.state) &&
    candidate.state > 0 &&
    candidate.state <= UINT32_MAX &&
    typeof candidate.draws === 'number' &&
    Number.isSafeInteger(candidate.draws) &&
    candidate.draws >= 0
  );
};

export const nextUint32 = (rng: RngState): RandomResult => {
  let next = rng.state >>> 0;
  next ^= next << 13;
  next ^= next >>> 17;
  next ^= next << 5;
  next >>>= 0;

  return {
    value: next,
    rng: { ...rng, state: next, draws: rng.draws + 1 },
  };
};

export const nextFloat = (rng: RngState): RandomResult => {
  const result = nextUint32(rng);
  return { value: result.value / 0x1_0000_0000, rng: result.rng };
};
