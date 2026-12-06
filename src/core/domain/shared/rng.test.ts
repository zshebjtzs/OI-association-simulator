import { describe, expect, it } from 'vitest';
import { createRng, isValidRngState, nextFloat, nextUint32 } from './rng';

describe('deterministic RNG', () => {
  it('produces the same sequence from the same seed', () => {
    let first = createRng(42);
    let second = createRng(42);

    for (let index = 0; index < 20; index += 1) {
      const a = nextUint32(first);
      const b = nextUint32(second);
      expect(a.value).toBe(b.value);
      first = a.rng;
      second = b.rng;
    }
  });

  it('continues the same sequence after serializing its state', () => {
    let rng = createRng(987654321);
    for (let index = 0; index < 7; index += 1) rng = nextUint32(rng).rng;

    const restored = JSON.parse(JSON.stringify(rng)) as unknown;
    expect(isValidRngState(restored)).toBe(true);
    if (!isValidRngState(restored)) return;

    expect(nextFloat(restored)).toEqual(nextFloat(rng));
  });

  it('supports zero seed without entering a zero-state cycle', () => {
    const result = nextUint32(createRng(0));
    expect(result.value).not.toBe(0);
  });
});
