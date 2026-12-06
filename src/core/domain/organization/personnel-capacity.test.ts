import { describe, expect, it } from 'vitest';
import { executePersonnelCommand } from '../../application/commands/personnel-command';
import { createNewGame } from '../new-game';
import type { GameState } from '../game-state';
import { getPersonnelCapacityForMonth } from './personnel-capacity';
import { executeResourceCommand } from '../../application/commands/resource-command';
import type { ContestInstance } from '../contest/types';

const createState = (): GameState => {
  const result = createNewGame({
    id: 'personnel-capacity-test',
    createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
    associationName: '人员供给测试协会',
    rngSeed: 20261206,
    initialPersonnel: [
      { id: 'member-a', name: '成员 A', problemSettingSkill: 90, stability: 80 },
      { id: 'member-b', name: '成员 B', problemSettingSkill: 40, stability: 50 },
    ],
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};

const setBase = (state: GameState, personnelId: string, capacityUnits: number, occurredAt = '2026-12-06T01:00:00.000Z') =>
  executePersonnelCommand(state, {
    type: 'personnel.set-service-capacity', personnelId, capacityUnits, occurredAt,
  });

const setMonth = (state: GameState, personnelId: string, year: number, month: number, capacityUnits: number, occurredAt = '2026-12-06T02:00:00.000Z') =>
  executePersonnelCommand(state, {
    type: 'personnel.set-monthly-availability', personnelId,
    effectiveAt: { year, month }, capacityUnits, occurredAt,
  });

describe('personnel service capacity', () => {
  it('initializes independent zero-capacity profiles for existing personnel', () => {
    const state = createState();
    expect(state.organization.personnelServiceProfiles).toEqual([
      { personnelId: 'member-a', contestSupportCapacityUnits: 0 },
      { personnelId: 'member-b', contestSupportCapacityUnits: 0 },
    ]);
    expect(getPersonnelCapacityForMonth(state.organization, { year: 2027, month: 9 })).toEqual({
      totalCapacityUnits: 0,
      members: [
        { personnelId: 'member-a', capacityUnits: 0 },
        { personnelId: 'member-b', capacityUnits: 0 },
      ],
    });
  });

  it('calculates monthly supply from service capacity, not problem-setting skill or headcount', () => {
    const state = createState();
    const first = setBase(state, 'member-a', 4);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = setBase(first.value, 'member-b', 2);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(getPersonnelCapacityForMonth(second.value.organization, { year: 2027, month: 9 })).toEqual({
      totalCapacityUnits: 6,
      members: [
        { personnelId: 'member-a', capacityUnits: 4 },
        { personnelId: 'member-b', capacityUnits: 2 },
      ],
    });
  });

  it('supports per-member monthly overrides with base-capacity fallback and zero availability', () => {
    const first = setBase(createState(), 'member-a', 5);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = setBase(first.value, 'member-b', 3);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    const november = setMonth(second.value, 'member-a', 2027, 11, 2);
    expect(november.ok).toBe(true);
    if (!november.ok) return;
    const december = setMonth(november.value, 'member-a', 2027, 12, 0, '2026-12-06T02:01:00.000Z');
    expect(december.ok).toBe(true);
    if (!december.ok) return;

    expect(getPersonnelCapacityForMonth(december.value.organization, { year: 2027, month: 10 }).totalCapacityUnits).toBe(8);
    expect(getPersonnelCapacityForMonth(december.value.organization, { year: 2027, month: 11 })).toEqual({
      totalCapacityUnits: 5,
      members: [
        { personnelId: 'member-a', capacityUnits: 2 },
        { personnelId: 'member-b', capacityUnits: 3 },
      ],
    });
    expect(getPersonnelCapacityForMonth(december.value.organization, { year: 2027, month: 12 }).totalCapacityUnits).toBe(3);
  });

  it('updates base capacity but protects existing monthly availability', () => {
    const first = setBase(createState(), 'member-a', 4);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const override = setMonth(first.value, 'member-a', 2027, 11, 3);
    expect(override.ok).toBe(true);
    if (!override.ok) return;
    expect(setBase(override.value, 'member-a', 2)).toMatchObject({
      ok: false, error: { code: 'capacity-below-monthly-commitment' },
    });
    const increased = setBase(override.value, 'member-a', 5, '2026-12-06T03:00:00.000Z');
    expect(increased.ok).toBe(true);
    if (!increased.ok) return;
    expect(increased.value.organization.personnelServiceProfiles[0]?.contestSupportCapacityUnits).toBe(5);
  });

  it('rejects missing members, invalid capacities, past months, over-capacity overrides and reversed timestamps', () => {
    const state = createState();
    expect(setBase(state, 'missing', 1)).toMatchObject({ ok: false, error: { code: 'personnel-not-found' } });
    expect(setBase(state, 'member-a', -1)).toMatchObject({ ok: false, error: { code: 'invalid-capacity' } });
    const base = setBase(state, 'member-a', 3);
    expect(base.ok).toBe(true);
    if (!base.ok) return;
    expect(setMonth(base.value, 'member-a', 2027, 8, 1)).toMatchObject({
      ok: false, error: { code: 'capacity-in-past' },
    });
    expect(setMonth(base.value, 'member-a', 2027, 11, 4)).toMatchObject({
      ok: false, error: { code: 'capacity-exceeds-base' },
    });
    const first = setMonth(base.value, 'member-a', 2027, 11, 2, '2026-12-06T02:00:00.000Z');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(setMonth(first.value, 'member-a', 2027, 11, 1, '2026-12-06T01:59:00.000Z')).toMatchObject({
      ok: false, error: { code: 'capacity-update-time-reversed' },
    });
  });


  it('prevents lowering organizational supply below existing personnel resource commitments', () => {
    const state = createState();
    const configured = setBase(state, 'member-a', 4);
    expect(configured.ok).toBe(true); if (!configured.ok) return;
    const pool = executeResourceCommand(configured.value, { type: 'resource.create-pool', id: 'staff', kind: 'personnel', name: '人员池', capacityUnits: 4, occurredAt: '2026-12-06T01:30:00.000Z' });
    expect(pool.ok).toBe(true); if (!pool.ok) return;
    const mode = executeResourceCommand(pool.value, { type: 'resource.set-personnel-supply-mode', mode: 'organization', occurredAt: '2026-12-06T01:40:00.000Z' });
    expect(mode.ok).toBe(true); if (!mode.ok) return;
    const contest = { id: 'staff-contest', scheduledAt: { year: 2027, month: 11 }, status: 'planned' } as ContestInstance;
    const withContest = { ...mode.value, contests: { instances: [contest], reports: [] } };
    const reserved = executeResourceCommand(withContest, { type: 'resource.reserve-for-contest', reservationId: 'staff-commitment', resourcePoolId: 'staff', contestInstanceId: 'staff-contest', units: 3, occurredAt: '2026-12-06T02:00:00.000Z' });
    expect(reserved.ok).toBe(true); if (!reserved.ok) return;
    expect(setBase(reserved.value, 'member-a', 2, '2026-12-06T03:00:00.000Z')).toMatchObject({ ok: false, error: { code: 'resource-commitment-exceeded' } });
    expect(setMonth(reserved.value, 'member-a', 2027, 11, 2, '2026-12-06T03:01:00.000Z')).toMatchObject({ ok: false, error: { code: 'resource-commitment-exceeded' } });
  });

  it('blocks personnel changes during monthly resolution', () => {
    const state = createState();
    const locked = { ...state, timeline: { ...state.timeline, phase: 'resolving' } } as GameState;
    expect(setBase(locked, 'member-a', 3)).toMatchObject({
      ok: false, error: { code: 'time-not-free' },
    });
  });
});
