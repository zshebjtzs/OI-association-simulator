import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import { isValidGameTime, type GameTime } from '../shared/game-time';
import type { ResourceKind, ResourcesState } from './types';
import { getPersonnelResourceCapacity, getPersonnelResourceReservedUnits, hasPersonnelResourceSupplyShortfall, getResourcePoolCapacity } from './capacity';

export type ResourceError =
  | { readonly code: 'invalid-timestamp'; readonly message: string }
  | { readonly code: 'invalid-pool'; readonly message: string }
  | { readonly code: 'duplicate-pool'; readonly message: string }
  | { readonly code: 'pool-not-found'; readonly message: string }
  | { readonly code: 'contest-not-found'; readonly message: string }
  | { readonly code: 'contest-not-planned'; readonly message: string }
  | { readonly code: 'contest-date-passed'; readonly message: string }
  | { readonly code: 'invalid-reservation'; readonly message: string }
  | { readonly code: 'duplicate-reservation'; readonly message: string }
  | { readonly code: 'insufficient-capacity'; readonly message: string }
  | { readonly code: 'invalid-capacity-change'; readonly message: string }
  | { readonly code: 'capacity-change-in-past'; readonly message: string }
  | { readonly code: 'capacity-change-time-reversed'; readonly message: string }
  | { readonly code: 'reservation-not-found'; readonly message: string }
  | { readonly code: 'reservation-not-releasable'; readonly message: string }
  | { readonly code: 'invalid-personnel-supply-mode'; readonly message: string };

export interface CreateResourcePoolInput {
  readonly id: string;
  readonly kind: ResourceKind;
  readonly name: string;
  readonly capacityUnits: number;
}

export interface SetPersonnelSupplyModeInput { readonly mode: 'manual' | 'organization'; }

export interface SetMonthlyResourceCapacityInput {
  readonly resourcePoolId: string;
  readonly effectiveAt: GameTime;
  readonly capacityUnits: number;
}

export interface ReserveResourceInput {
  readonly reservationId: string;
  readonly resourcePoolId: string;
  readonly contestInstanceId: string;
  readonly units: number;
}

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const monthIndex = (time: { readonly year: number; readonly month: number }): number =>
  time.year * 12 + time.month;

export const createResourcePool = (
  state: GameState,
  input: CreateResourcePoolInput,
  occurredAt: string,
): Result<GameState, ResourceError> => {
  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }
  if (
    typeof input.id !== 'string' || input.id.trim().length === 0 ||
    typeof input.name !== 'string' || input.name.trim().length === 0 ||
    !['personnel', 'equipment', 'venue'].includes(input.kind) ||
    !Number.isSafeInteger(input.capacityUnits) || input.capacityUnits <= 0
  ) {
    return err({ code: 'invalid-pool', message: 'Resource pool requires an ID, name, supported kind, and positive safe-integer capacity.' });
  }
  const id = input.id.trim();
  if (state.resources.pools.some((pool) => pool.id === id)) {
    return err({ code: 'duplicate-pool', message: 'A resource pool with this ID already exists.' });
  }

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    resources: {
      ...state.resources,
      pools: [...state.resources.pools, {
        id,
        kind: input.kind,
        name: input.name.trim(),
        capacityUnits: input.capacityUnits,
        createdAt: occurredAt,
      }],
    },
  });
};

export const setPersonnelSupplyMode = (state: GameState, input: SetPersonnelSupplyModeInput, occurredAt: string): Result<GameState, ResourceError> => {
  if (!isIsoTimestamp(occurredAt)) return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  if (input.mode !== 'manual' && input.mode !== 'organization') return err({ code: 'invalid-personnel-supply-mode', message: 'Personnel supply mode must be manual or organization.' });
  const resources = { ...state.resources, personnelSupplyMode: input.mode };
  if (hasPersonnelResourceSupplyShortfall(resources, state.organization, state.contests, state.time)) {
    return err({ code: 'insufficient-capacity', message: 'Existing personnel reservations exceed organizational supply for at least one month.' });
  }
  return ok({ ...state, meta: { ...state.meta, updatedAt: occurredAt }, resources });
};

export const setMonthlyResourceCapacity = (
  state: GameState,
  input: SetMonthlyResourceCapacityInput,
  occurredAt: string,
): Result<GameState, ResourceError> => {
  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }
  if (
    typeof input.resourcePoolId !== 'string' || input.resourcePoolId.trim().length === 0 ||
    !isValidGameTime(input.effectiveAt) ||
    !Number.isSafeInteger(input.capacityUnits) || input.capacityUnits < 0
  ) {
    return err({ code: 'invalid-capacity-change', message: 'A monthly capacity change requires a pool ID, valid month, and non-negative safe-integer capacity.' });
  }

  const pool = state.resources.pools.find((item) => item.id === input.resourcePoolId.trim());
  if (!pool) return err({ code: 'pool-not-found', message: 'The referenced resource pool does not exist.' });
  if (Date.parse(occurredAt) < Date.parse(pool.createdAt)) {
    return err({ code: 'invalid-capacity-change', message: 'A capacity change cannot predate its resource pool.' });
  }
  if (monthIndex(input.effectiveAt) < monthIndex(state.time)) {
    return err({ code: 'capacity-change-in-past', message: 'Monthly capacity cannot be changed for a past game month.' });
  }

  const existing = state.resources.capacityOverrides.find((item) =>
    item.resourcePoolId === pool.id &&
    item.year === input.effectiveAt.year &&
    item.month === input.effectiveAt.month,
  );
  if (existing && Date.parse(occurredAt) < Date.parse(existing.updatedAt)) {
    return err({ code: 'capacity-change-time-reversed', message: 'A monthly capacity update cannot move its recorded timestamp backwards.' });
  }

  const usedUnits = state.resources.reservations
    .filter((reservation) => {
      if (reservation.resourcePoolId !== pool.id || reservation.status === 'released') return false;
      const contest = state.contests.instances.find((item) => item.id === reservation.contestInstanceId);
      return contest?.scheduledAt.year === input.effectiveAt.year &&
        contest.scheduledAt.month === input.effectiveAt.month;
    })
    .reduce((total, reservation) => total + reservation.units, 0);
  if (input.capacityUnits < usedUnits) {
    return err({ code: 'insufficient-capacity', message: 'The new monthly capacity is lower than the capacity already reserved or fulfilled for that month.' });
  }

  const override = {
    resourcePoolId: pool.id,
    year: input.effectiveAt.year,
    month: input.effectiveAt.month,
    capacityUnits: input.capacityUnits,
    updatedAt: occurredAt,
  };
  const capacityOverrides = existing
    ? state.resources.capacityOverrides.map((item) => item === existing ? override : item)
    : [...state.resources.capacityOverrides, override];
  const nextResources = { ...state.resources, capacityOverrides };
  if (pool.kind === 'personnel' && nextResources.personnelSupplyMode === 'organization' &&
      getPersonnelResourceReservedUnits(nextResources, state.contests, input.effectiveAt) > getPersonnelResourceCapacity(nextResources, state.organization, input.effectiveAt)) {
    return err({ code: 'insufficient-capacity', message: 'The updated personnel pool capacity would put total personnel reservations above organizational supply.' });
  }

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    resources: nextResources,
  });
};

export const reserveResourceForContest = (
  state: GameState,
  input: ReserveResourceInput,
  occurredAt: string,
): Result<GameState, ResourceError> => {
  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }
  if (
    typeof input.reservationId !== 'string' || input.reservationId.trim().length === 0 ||
    typeof input.resourcePoolId !== 'string' || input.resourcePoolId.trim().length === 0 ||
    typeof input.contestInstanceId !== 'string' || input.contestInstanceId.trim().length === 0 ||
    !Number.isSafeInteger(input.units) || input.units <= 0
  ) {
    return err({ code: 'invalid-reservation', message: 'A reservation requires valid IDs and a positive safe-integer unit count.' });
  }

  const pool = state.resources.pools.find((item) => item.id === input.resourcePoolId.trim());
  if (!pool) return err({ code: 'pool-not-found', message: 'The referenced resource pool does not exist.' });
  if (Date.parse(occurredAt) < Date.parse(pool.createdAt)) {
    return err({ code: 'invalid-reservation', message: 'A reservation cannot predate its resource pool.' });
  }

  const contest = state.contests.instances.find((item) => item.id === input.contestInstanceId.trim());
  if (!contest) return err({ code: 'contest-not-found', message: 'The referenced contest instance does not exist.' });
  if (contest.status !== 'planned') {
    return err({ code: 'contest-not-planned', message: 'Resources can only be reserved for a planned contest.' });
  }
  if (monthIndex(contest.scheduledAt) < monthIndex(state.time)) {
    return err({ code: 'contest-date-passed', message: 'The contest is scheduled before the current game month.' });
  }
  if (
    state.resources.reservations.some((item) =>
      item.id === input.reservationId.trim() ||
      (item.resourcePoolId === pool.id && item.contestInstanceId === contest.id),
    )
  ) {
    return err({ code: 'duplicate-reservation', message: 'A reservation ID or resource-pool/contest pair already exists.' });
  }

  const usedUnits = state.resources.reservations
    .filter((item) => {
      if (item.resourcePoolId !== pool.id || item.status === 'released') return false;
      const reservedContest = state.contests.instances.find((candidate) => candidate.id === item.contestInstanceId);
      return reservedContest !== undefined &&
        reservedContest.scheduledAt.year === contest.scheduledAt.year &&
        reservedContest.scheduledAt.month === contest.scheduledAt.month;
    })
    .reduce((sum, item) => sum + item.units, 0);

  const capacityUnits = getResourcePoolCapacity(state.resources, pool.id, contest.scheduledAt);
  if (capacityUnits === null || !Number.isSafeInteger(usedUnits + input.units) || usedUnits + input.units > capacityUnits) {
    return err({ code: 'insufficient-capacity', message: 'The requested reservation exceeds this pool’s capacity for the contest month.' });
  }

  if (pool.kind === 'personnel' && state.resources.personnelSupplyMode === 'organization' &&
      getPersonnelResourceReservedUnits(state.resources, state.contests, contest.scheduledAt) + input.units > getPersonnelResourceCapacity(state.resources, state.organization, contest.scheduledAt)) {
    return err({ code: 'insufficient-capacity', message: 'The requested reservation exceeds total organizational personnel supply for the contest month.' });
  }
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    resources: {
      ...state.resources,
      reservations: [...state.resources.reservations, {
        id: input.reservationId.trim(),
        resourcePoolId: pool.id,
        contestInstanceId: contest.id,
        units: input.units,
        reservedAt: occurredAt,
        status: 'reserved',
        resolvedAt: null,
      }],
    },
  });
};

export const releaseResourceReservation = (
  state: GameState,
  reservationId: string,
  occurredAt: string,
): Result<GameState, ResourceError> => {
  if (!isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  }
  if (typeof reservationId !== 'string' || reservationId.trim().length === 0) {
    return err({ code: 'reservation-not-found', message: 'A reservation ID is required.' });
  }

  const reservation = state.resources.reservations.find((item) => item.id === reservationId.trim());
  if (!reservation) {
    return err({ code: 'reservation-not-found', message: 'The resource reservation does not exist.' });
  }
  const contest = state.contests.instances.find((item) => item.id === reservation.contestInstanceId);
  if (
    reservation.status !== 'reserved' ||
    contest?.status !== 'planned' ||
    Date.parse(occurredAt) < Date.parse(reservation.reservedAt)
  ) {
    return err({ code: 'reservation-not-releasable', message: 'Only an active reservation for a planned contest can be released.' });
  }

  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    resources: {
      ...state.resources,
      reservations: state.resources.reservations.map((item) =>
        item.id === reservation.id
          ? { ...item, status: 'released' as const, resolvedAt: occurredAt }
          : item,
      ),
    },
  });
};

export const resolveContestResourceReservations = (
  resources: ResourcesState,
  contestInstanceId: string,
  outcome: 'completed' | 'degraded' | 'not-held',
  occurredAt: string,
): ResourcesState => ({
  ...resources,
  reservations: resources.reservations.map((reservation) =>
    reservation.contestInstanceId === contestInstanceId && reservation.status === 'reserved'
      ? {
          ...reservation,
          status: outcome === 'not-held' ? 'released' as const : 'fulfilled' as const,
          resolvedAt: occurredAt,
        }
      : reservation,
  ),
});
