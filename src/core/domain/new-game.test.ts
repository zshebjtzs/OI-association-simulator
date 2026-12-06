import { describe, expect, it } from 'vitest';
import { createNewGame } from './new-game';

const validOptions = {
  id: 'game-001',
  createdAt: '2026-12-06T00:00:00.000Z',
  initialTime: { year: 2027, month: 9 },
  associationName: '新 OI 协会',
  rngSeed: 123456,
} as const;

describe('createNewGame', () => {
  it('creates a minimal platform-independent game state', () => {
    const result = createNewGame(validOptions);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.meta.id).toBe('game-001');
    expect(result.value.time).toEqual({ year: 2027, month: 9 });
    expect(result.value.association.name).toBe('新 OI 协会');
    expect(result.value.rng.seed).toBe(123456);
    expect(result.value.timeline.phase).toBe('free');
  });

  it('rejects invalid initial time and empty association names', () => {
    expect(createNewGame({ ...validOptions, initialTime: { year: 2027, month: 13 } }).ok).toBe(false);
    expect(createNewGame({ ...validOptions, associationName: '   ' }).ok).toBe(false);
  });
});
