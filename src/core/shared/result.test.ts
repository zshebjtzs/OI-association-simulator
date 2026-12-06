import { describe, expect, it, vi } from 'vitest';
import { err, mapResult, ok } from './result';

describe('Result helpers', () => {
  it('maps a successful value', () => {
    expect(mapResult(ok(4), (value) => value * 2)).toEqual({ ok: true, value: 8 });
  });

  it('preserves failures without executing the mapper', () => {
    const mapper = vi.fn((value: number) => value * 2);
    expect(mapResult(err('invalid-command'), mapper)).toEqual({
      ok: false,
      error: 'invalid-command',
    });
    expect(mapper).not.toHaveBeenCalled();
  });
});
