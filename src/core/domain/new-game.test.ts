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
    expect(result.value.finance).toEqual({ openingBalance: 0, transactions: [] });
    expect(result.value.rng.seed).toBe(123456);
    expect(result.value.timeline.phase).toBe('free');
    expect(result.value.organization.personnel).toEqual([]);
    expect(result.value.competition.problemSettingProjects).toEqual([]);
    expect(result.value.contests).toEqual({ instances: [], reports: [] });
    expect(result.value.tutorial).toEqual({ onboardingStatus: 'not-started', completedStepIds: [] });
    expect(result.value.participants).toEqual({ participants: [], results: [], registrations: [], stageRegistrations: [], provincialRegistrations: [] });
  });

  it('accepts scenario-provided personnel and rejects malformed initial rosters', () => {
    const withPersonnel = createNewGame({
      ...validOptions,
      initialPersonnel: [{
        id: 'setter-1',
        name: '出题人',
        problemSettingSkill: 75,
        stability: 82,
      }],
    });
    expect(withPersonnel.ok).toBe(true);
    if (withPersonnel.ok) expect(withPersonnel.value.organization.personnel).toHaveLength(1);

    expect(createNewGame({
      ...validOptions,
      initialPersonnel: [{
        id: 'invalid',
        name: '无效人员',
        problemSettingSkill: 120,
        stability: 50,
      }],
    }).ok).toBe(false);
  });

  it('accepts explicit initial funds and rejects invalid amounts', () => {
    const funded = createNewGame({ ...validOptions, initialFunds: 12500 });
    expect(funded).toMatchObject({ ok: true, value: { finance: { openingBalance: 12500, transactions: [] } } });
    expect(createNewGame({ ...validOptions, initialFunds: -1 })).toMatchObject({ ok: false, error: { code: 'invalid-initial-funds' } });
    expect(createNewGame({ ...validOptions, initialFunds: 1.5 })).toMatchObject({ ok: false, error: { code: 'invalid-initial-funds' } });
    expect(createNewGame({ ...validOptions, initialFunds: Number.MAX_SAFE_INTEGER + 1 })).toMatchObject({ ok: false, error: { code: 'invalid-initial-funds' } });
  });

  it('rejects invalid initial time and empty association names', () => {
    expect(createNewGame({ ...validOptions, initialTime: { year: 2027, month: 13 } }).ok).toBe(false);
    expect(createNewGame({ ...validOptions, associationName: '   ' }).ok).toBe(false);
  });
});
