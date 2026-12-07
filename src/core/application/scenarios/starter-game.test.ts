import { describe, expect, it } from 'vitest';
import { isValidGameState } from '../../persistence/save-file';
import { createStarterGame } from './starter-game';

describe('starter association scenario', () => {
  it('creates a valid association with staffed personnel and contest resource pools', () => {
    const result = createStarterGame({
      id: 'starter-scenario-test',
      createdAt: '2026-12-07T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '新生协会测试',
      rngSeed: 20261207,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const state = result.value;
    expect(isValidGameState(state)).toBe(true);
    expect(state.finance.openingBalance).toBe(100_000);
    expect(state.organization.personnel).toHaveLength(3);
    expect(state.resources.pools.map((pool) => pool.kind).sort()).toEqual(['equipment', 'personnel', 'venue']);
    expect(state.organization.personnelServiceProfiles.every((profile) => profile.contestSupportCapacityUnits === 2)).toBe(true);
    expect(state.organization.personnelContestRoleProfiles.map((profile) => profile.roles.length)).toEqual([1, 1, 2]);
  });

  it('accepts a player-provided starting balance', () => {
    const result = createStarterGame({
      id: 'starter-scenario-custom-funds',
      createdAt: '2026-12-07T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '自定义资金协会',
      rngSeed: 42,
      initialFunds: 250_000,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.finance.openingBalance).toBe(250_000);
  });
});
