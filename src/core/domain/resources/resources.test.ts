import { describe, expect, it } from 'vitest';
import { executeResourceCommand } from '../../application/commands/resource-command';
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
    expect(isValidResourceState(otherMonth.value.resources, otherMonth.value.contests)).toBe(true);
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
    expect(isValidResourceState(completedResources, completedState.contests)).toBe(true);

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
    expect(isValidResourceState(degradedResources, degradedState.contests)).toBe(true);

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
    expect(isValidResourceState(notHeldResources, notHeldState.contests)).toBe(true);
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
