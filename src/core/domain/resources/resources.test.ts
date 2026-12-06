import { describe, expect, it } from 'vitest';
import { executeResourceCommand } from '../../application/commands/resource-command';
import { executePersonnelCommand } from '../../application/commands/personnel-command';
import { createNewGame } from '../new-game';
import type { GameState } from '../game-state';
import type { ContestInstance } from '../contest/types';
import { resolveContestResourceReservations } from './engine';
import { isValidResourceState } from './validation';

const createState = (): GameState => {
  const result = createNewGame({
    id: 'resource-test',
    createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
    associationName: '资源测试协会',
    rngSeed: 20261206,
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};

const createContest = (id: string, year = 2027, month = 11, status: ContestInstance['status'] = 'planned') =>
  ({
    id,
    scheduledAt: { year, month },
    status,
  }) as ContestInstance;

const withContests = (...instances: ContestInstance[]): GameState => ({
  ...createState(),
  contests: { instances, reports: [] },
});

const createPool = (state: GameState, capacityUnits = 3): GameState => {
  const result = executeResourceCommand(state, {
    type: 'resource.create-pool',
    id: 'main-venue',
    kind: 'venue',
    name: '主会场容量',
    capacityUnits,
    occurredAt: '2026-12-06T01:00:00.000Z',
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const setMonthlyCapacity = (
  state: GameState,
  year: number,
  month: number,
  capacityUnits: number,
  occurredAt = '2026-12-06T02:30:00.000Z',
) => executeResourceCommand(state, {
  type: 'resource.set-monthly-capacity',
  resourcePoolId: 'main-venue',
  effectiveAt: { year, month },
  capacityUnits,
  occurredAt,
});

const reserve = (state: GameState, reservationId: string, contestInstanceId: string, units: number) =>
  executeResourceCommand(state, {
    type: 'resource.reserve-for-contest',
    reservationId,
    resourcePoolId: 'main-venue',
    contestInstanceId,
    units,
    occurredAt: '2026-12-06T02:00:00.000Z',
  });

describe('non-cash resource ledger', () => {
  it('creates typed resource pools and rejects invalid capacities', () => {
    const state = createState();
    const created = executeResourceCommand(state, {
      type: 'resource.create-pool',
      id: 'staff-pool',
      kind: 'personnel',
      name: '监考人员服务容量',
      capacityUnits: 12,
      occurredAt: '2026-12-06T01:00:00.000Z',
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.resources.pools[0]).toMatchObject({
      id: 'staff-pool',
      kind: 'personnel',
      capacityUnits: 12,
    });

    expect(executeResourceCommand(created.value, {
      type: 'resource.create-pool',
      id: 'staff-pool',
      kind: 'personnel',
      name: '重复人员容量',
      capacityUnits: 1,
      occurredAt: '2026-12-06T01:01:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'duplicate-pool' } });

    expect(executeResourceCommand(state, {
      type: 'resource.create-pool',
      id: 'invalid-kind',
      kind: 'spaceship' as never,
      name: '无效类别',
      capacityUnits: 1,
      occurredAt: '2026-12-06T01:00:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'invalid-pool' } });
    expect(executeResourceCommand(state, {
      type: 'resource.create-pool',
      id: 'bad-pool',
      kind: 'equipment',
      name: '无效设备容量',
      capacityUnits: 0,
      occurredAt: '2026-12-06T01:00:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'invalid-pool' } });
  });

  it('reserves capacity against the contest scheduled month', () => {
    const state = createPool(withContests(
      createContest('contest-a'),
      createContest('contest-b'),
      createContest('contest-next-year', 2028, 1),
    ));

    const first = reserve(state, 'reservation-a', 'contest-a', 2);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    expect(reserve(first.value, 'reservation-b', 'contest-b', 2)).toMatchObject({
      ok: false,
      error: { code: 'insufficient-capacity' },
    });

    const otherMonth = reserve(first.value, 'reservation-c', 'contest-next-year', 2);
    expect(otherMonth.ok).toBe(true);
    if (!otherMonth.ok) return;
    expect(isValidResourceState(otherMonth.value.resources, otherMonth.value.contests, otherMonth.value.organization, otherMonth.value.time)).toBe(true);
  });

  it('rejects duplicate pool-contest reservations and releases capacity exactly once', () => {
    const state = createPool(withContests(createContest('contest-a'), createContest('contest-b')));
    const first = reserve(state, 'reservation-a', 'contest-a', 3);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    expect(reserve(first.value, 'reservation-a-duplicate', 'contest-a', 1)).toMatchObject({
      ok: false,
      error: { code: 'duplicate-reservation' },
    });

    const released = executeResourceCommand(first.value, {
      type: 'resource.release-reservation',
      reservationId: 'reservation-a',
      occurredAt: '2026-12-06T03:00:00.000Z',
    });
    expect(released.ok).toBe(true);
    if (!released.ok) return;
    expect(released.value.resources.reservations[0]).toMatchObject({ status: 'released' });

    expect(reserve(released.value, 'reservation-b', 'contest-b', 3).ok).toBe(true);
    expect(executeResourceCommand(released.value, {
      type: 'resource.release-reservation',
      reservationId: 'reservation-a',
      occurredAt: '2026-12-06T04:00:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'reservation-not-releasable' } });
  });

  it('rejects reservations for missing, executed, or past contests', () => {
    const state = createPool(withContests(
      createContest('completed-contest', 2027, 11, 'completed'),
      createContest('past-contest', 2027, 8),
    ));

    expect(reserve(state, 'missing', 'missing-contest', 1)).toMatchObject({
      ok: false, error: { code: 'contest-not-found' },
    });
    expect(reserve(state, 'completed', 'completed-contest', 1)).toMatchObject({
      ok: false, error: { code: 'contest-not-planned' },
    });
    expect(reserve(state, 'past', 'past-contest', 1)).toMatchObject({
      ok: false, error: { code: 'contest-date-passed' },
    });
  });

  it('fulfills used reservations and releases reservations when a contest is not held', () => {
    const state = createPool(withContests(createContest('completed'), createContest('not-held')));
    const first = reserve(state, 'reservation-completed', 'completed', 1);
    const second = first.ok ? reserve(first.value, 'reservation-not-held', 'not-held', 1) : first;
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    const completedResources = resolveContestResourceReservations(
      second.value.resources,
      'completed',
      'completed',
      '2027-11-20T00:00:00.000Z',
    );
    const completedState = {
      ...second.value,
      resources: completedResources,
      contests: {
        ...second.value.contests,
        instances: second.value.contests.instances.map((item) =>
          item.id === 'completed' ? { ...item, status: 'completed' as const } : item,
        ),
      },
    };
    expect(completedResources.reservations.find((item) => item.contestInstanceId === 'completed'))
      .toMatchObject({ status: 'fulfilled' });
    expect(isValidResourceState(completedResources, completedState.contests, completedState.organization, completedState.time)).toBe(true);

    const degradedResources = resolveContestResourceReservations(
      second.value.resources,
      'completed',
      'degraded',
      '2027-11-20T00:00:00.000Z',
    );
    const degradedState = {
      ...second.value,
      resources: degradedResources,
      contests: {
        ...second.value.contests,
        instances: second.value.contests.instances.map((item) =>
          item.id === 'completed' ? { ...item, status: 'degraded' as const } : item,
        ),
      },
    };
    expect(degradedResources.reservations.find((item) => item.contestInstanceId === 'completed'))
      .toMatchObject({ status: 'fulfilled' });
    expect(isValidResourceState(degradedResources, degradedState.contests, degradedState.organization, degradedState.time)).toBe(true);

    const notHeldResources = resolveContestResourceReservations(
      second.value.resources,
      'not-held',
      'not-held',
      '2027-11-20T00:00:00.000Z',
    );
    const notHeldState = {
      ...second.value,
      resources: notHeldResources,
      contests: {
        ...second.value.contests,
        instances: second.value.contests.instances.map((item) =>
          item.id === 'not-held' ? { ...item, status: 'not-held' as const } : item,
        ),
      },
    };
    expect(notHeldResources.reservations.find((item) => item.contestInstanceId === 'not-held'))
      .toMatchObject({ status: 'released' });
    expect(isValidResourceState(notHeldResources, notHeldState.contests, notHeldState.organization, notHeldState.time)).toBe(true);
  });

  it('uses monthly capacity overrides without changing other months', () => {
    const state = createPool(withContests(
      createContest('november'),
      createContest('december', 2027, 12),
      createContest('january', 2028, 1),
    ));
    const november = setMonthlyCapacity(state, 2027, 11, 1);
    expect(november.ok).toBe(true);
    if (!november.ok) return;
    const january = setMonthlyCapacity(november.value, 2028, 1, 0, '2026-12-06T02:31:00.000Z');
    expect(january.ok).toBe(true);
    if (!january.ok) return;

    expect(january.value.resources.capacityOverrides).toHaveLength(2);
    expect(reserve(january.value, 'november-too-large', 'november', 2)).toMatchObject({
      ok: false, error: { code: 'insufficient-capacity' },
    });
    expect(reserve(january.value, 'december-default', 'december', 3).ok).toBe(true);
    expect(reserve(january.value, 'january-closed', 'january', 1)).toMatchObject({
      ok: false, error: { code: 'insufficient-capacity' },
    });
    expect(isValidResourceState(january.value.resources, january.value.contests, january.value.organization, january.value.time)).toBe(true);
  });

  it('updates a monthly override but never reduces capacity below existing usage', () => {
    const state = createPool(withContests(createContest('contest-a')));
    const reserved = reserve(state, 'reservation-a', 'contest-a', 2);
    expect(reserved.ok).toBe(true);
    if (!reserved.ok) return;

    expect(setMonthlyCapacity(reserved.value, 2027, 11, 1)).toMatchObject({
      ok: false, error: { code: 'insufficient-capacity' },
    });
    const exact = setMonthlyCapacity(reserved.value, 2027, 11, 2);
    expect(exact.ok).toBe(true);
    if (!exact.ok) return;
    const increased = setMonthlyCapacity(exact.value, 2027, 11, 4, '2026-12-06T02:31:00.000Z');
    expect(increased.ok).toBe(true);
    if (!increased.ok) return;
    expect(increased.value.resources.capacityOverrides).toEqual([{
      resourcePoolId: 'main-venue', year: 2027, month: 11,
      capacityUnits: 4, updatedAt: '2026-12-06T02:31:00.000Z',
    }]);
    expect(isValidResourceState(increased.value.resources, increased.value.contests, increased.value.organization, increased.value.time)).toBe(true);
  });

  it('does not count released reservations against monthly supply', () => {
    const state = createPool(withContests(createContest('contest-a'), createContest('contest-b')));
    const reserved = reserve(state, 'reservation-a', 'contest-a', 3);
    expect(reserved.ok).toBe(true);
    if (!reserved.ok) return;
    const released = executeResourceCommand(reserved.value, {
      type: 'resource.release-reservation', reservationId: 'reservation-a',
      occurredAt: '2026-12-06T03:00:00.000Z',
    });
    expect(released.ok).toBe(true);
    if (!released.ok) return;
    const closed = setMonthlyCapacity(released.value, 2027, 11, 0);
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(isValidResourceState(closed.value.resources, closed.value.contests, closed.value.organization, closed.value.time)).toBe(true);
  });

  it('rejects past months, invalid capacity, missing pools, and reversed update timestamps', () => {
    const state = createPool(withContests(createContest('contest-a')));
    expect(executeResourceCommand(state, {
      type: 'resource.set-monthly-capacity', resourcePoolId: 'main-venue',
      effectiveAt: { year: 2027, month: 8 }, capacityUnits: 1,
      occurredAt: '2026-12-06T02:00:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'capacity-change-in-past' } });
    expect(setMonthlyCapacity(state, 2027, 11, -1)).toMatchObject({
      ok: false, error: { code: 'invalid-capacity-change' },
    });
    expect(executeResourceCommand(state, {
      type: 'resource.set-monthly-capacity', resourcePoolId: 'missing',
      effectiveAt: { year: 2027, month: 11 }, capacityUnits: 1,
      occurredAt: '2026-12-06T02:00:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'pool-not-found' } });
    const first = setMonthlyCapacity(state, 2027, 11, 1, '2026-12-06T02:30:00.000Z');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(setMonthlyCapacity(first.value, 2027, 11, 2, '2026-12-06T02:29:00.000Z')).toMatchObject({
      ok: false, error: { code: 'capacity-change-time-reversed' },
    });
  });


  it('keeps manual personnel pools independent from organization service capacity by default', () => {
    const state = withContests(createContest('manual-a'), createContest('manual-b'));
    const pool = executeResourceCommand(state, { type: 'resource.create-pool', id: 'staff', kind: 'personnel', name: '人员池', capacityUnits: 4, occurredAt: '2026-12-06T01:00:00.000Z' });
    expect(pool.ok).toBe(true);
    if (!pool.ok) return;
    const reserved = executeResourceCommand(pool.value, { type: 'resource.reserve-for-contest', reservationId: 'manual-r', resourcePoolId: 'staff', contestInstanceId: 'manual-a', units: 4, occurredAt: '2026-12-06T02:00:00.000Z' });
    expect(reserved.ok).toBe(true);
    expect(pool.value.resources.personnelSupplyMode).toBe('manual');
  });

  it('limits cross-pool personnel reservations by organization supply but leaves equipment independent', () => {
    const state = withContests(createContest('staff-a'), createContest('staff-b'), createContest('equipment'));
    const configured = { ...state, organization: { ...state.organization, personnel: [
      { id: 'member-a', name: '成员 A', problemSettingSkill: 90, stability: 80 },
      { id: 'member-b', name: '成员 B', problemSettingSkill: 40, stability: 50 },
    ], personnelServiceProfiles: [
      { personnelId: 'member-a', contestSupportCapacityUnits: 5 },
      { personnelId: 'member-b', contestSupportCapacityUnits: 0 },
    ] } };
    const a = executeResourceCommand(configured, { type: 'resource.create-pool', id: 'staff-a', kind: 'personnel', name: '人员池 A', capacityUnits: 4, occurredAt: '2026-12-06T01:00:00.000Z' });
    expect(a.ok).toBe(true); if (!a.ok) return;
    const b = executeResourceCommand(a.value, { type: 'resource.create-pool', id: 'staff-b', kind: 'personnel', name: '人员池 B', capacityUnits: 4, occurredAt: '2026-12-06T01:01:00.000Z' });
    expect(b.ok).toBe(true); if (!b.ok) return;
    const e = executeResourceCommand(b.value, { type: 'resource.create-pool', id: 'equipment', kind: 'equipment', name: '设备池', capacityUnits: 3, occurredAt: '2026-12-06T01:02:00.000Z' });
    expect(e.ok).toBe(true); if (!e.ok) return;
    const mode = executeResourceCommand(e.value, { type: 'resource.set-personnel-supply-mode', mode: 'organization', occurredAt: '2026-12-06T01:03:00.000Z' });
    expect(mode.ok).toBe(true); if (!mode.ok) return;
    const first = executeResourceCommand(mode.value, { type: 'resource.reserve-for-contest', reservationId: 'staff-r1', resourcePoolId: 'staff-a', contestInstanceId: 'staff-a', units: 3, occurredAt: '2026-12-06T02:00:00.000Z' });
    expect(first.ok).toBe(true); if (!first.ok) return;
    const second = executeResourceCommand(first.value, { type: 'resource.reserve-for-contest', reservationId: 'staff-r2', resourcePoolId: 'staff-b', contestInstanceId: 'staff-b', units: 2, occurredAt: '2026-12-06T02:01:00.000Z' });
    expect(second.ok).toBe(true); if (!second.ok) return;
    expect(executeResourceCommand(second.value, { type: 'resource.reserve-for-contest', reservationId: 'staff-r3', resourcePoolId: 'staff-b', contestInstanceId: 'equipment', units: 1, occurredAt: '2026-12-06T02:02:00.000Z' })).toMatchObject({ ok: false, error: { code: 'insufficient-capacity' } });
    const equipmentReservation = executeResourceCommand(second.value, { type: 'resource.reserve-for-contest', reservationId: 'equipment-r', resourcePoolId: 'equipment', contestInstanceId: 'equipment', units: 3, occurredAt: '2026-12-06T02:03:00.000Z' });
    expect(equipmentReservation.ok).toBe(true); if (!equipmentReservation.ok) return;
    expect(isValidResourceState(equipmentReservation.value.resources, equipmentReservation.value.contests, equipmentReservation.value.organization, equipmentReservation.value.time)).toBe(true);
  });

  it('rejects organization mode when it would invalidate existing personnel reservations', () => {
    const state = withContests(createContest('reserved-contest'));
    const pool = executeResourceCommand(state, { type: 'resource.create-pool', id: 'staff', kind: 'personnel', name: '人员池', capacityUnits: 4, occurredAt: '2026-12-06T01:00:00.000Z' });
    expect(pool.ok).toBe(true); if (!pool.ok) return;
    const reserved = executeResourceCommand(pool.value, { type: 'resource.reserve-for-contest', reservationId: 'staff-r', resourcePoolId: 'staff', contestInstanceId: 'reserved-contest', units: 3, occurredAt: '2026-12-06T02:00:00.000Z' });
    expect(reserved.ok).toBe(true); if (!reserved.ok) return;
    expect(executeResourceCommand(reserved.value, { type: 'resource.set-personnel-supply-mode', mode: 'organization', occurredAt: '2026-12-06T03:00:00.000Z' })).toMatchObject({ ok: false, error: { code: 'insufficient-capacity' } });
  });

  it('rejects player resource commands while the monthly engine is resolving', () => {
    const state = createState();
    const locked = {
      ...state,
      timeline: { ...state.timeline, phase: 'resolving' },
    } as GameState;

    expect(executeResourceCommand(locked, {
      type: 'resource.create-pool',
      id: 'pool',
      kind: 'equipment',
      name: '设备',
      capacityUnits: 1,
      occurredAt: '2026-12-06T01:00:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'time-not-free' } });
  });
});
