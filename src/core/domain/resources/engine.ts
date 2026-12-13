import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import { isValidGameTime, type GameTime } from '../shared/game-time';
import type { ResourceKind, ResourcesState } from './types';
import { getPersonnelResourceCapacity, getPersonnelResourceReservedUnits, hasPersonnelResourceSupplyShortfall, getResourcePoolCapacity, getResourcePoolOperationalCapacity, getResourcePoolSiteOperationalCapacity, getResourcePoolUnallocatedOperationalCapacity } from './capacity';
import { calculateCashBalance } from '../finance/ledger';
import type { ResourceMaintenanceAssessment, ResourceMaintenancePoolCost, ResourceMaintenanceSiteCost } from './types';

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
  | { readonly code: 'invalid-personnel-supply-mode'; readonly message: string }
  | { readonly code: 'invalid-maintenance-cost'; readonly message: string }
  | { readonly code: 'maintenance-already-assessed'; readonly message: string }
  | { readonly code: 'site-not-found'; readonly message: string }
  | { readonly code: 'invalid-site-allocation'; readonly message: string }
  | { readonly code: 'site-allocation-locked'; readonly message: string };

export interface CreateResourcePoolInput {
  readonly id: string;
  readonly kind: ResourceKind;
  readonly name: string;
  readonly capacityUnits: number;
  readonly monthlyMaintenanceCostPerUnit?: number;
}

export interface SetResourceMaintenanceRateInput { readonly resourcePoolId: string; readonly costPerUnit: number; }

export interface SetPersonnelSupplyModeInput { readonly mode: 'manual' | 'organization'; }

export interface SetMonthlyResourceCapacityInput {
  readonly resourcePoolId: string;
  readonly effectiveAt: GameTime;
  readonly capacityUnits: number;
}

export interface SetResourcePoolSiteAllocationInput { readonly resourcePoolId: string; readonly examSiteId: string; readonly units: number; }

export interface ReserveResourceInput {
  readonly reservationId: string;
  readonly resourcePoolId: string;
  readonly contestInstanceId: string;
  readonly examSiteId?: string | null;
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
  if (!isIsoTimestamp(occurredAt) || Date.parse(occurredAt) < Date.parse(state.meta.updatedAt)) {
    return err({ code: 'invalid-timestamp', message: 'Resource-pool creation must not predate the latest game update.' });
  }
  if (
    typeof input.id !== 'string' || input.id.trim().length === 0 ||
    typeof input.name !== 'string' || input.name.trim().length === 0 ||
    !['personnel', 'equipment', 'venue'].includes(input.kind) ||
    !Number.isSafeInteger(input.capacityUnits) || input.capacityUnits <= 0 ||
    !Number.isSafeInteger(input.monthlyMaintenanceCostPerUnit ?? 0) || (input.monthlyMaintenanceCostPerUnit ?? 0) < 0 ||
    (input.kind === 'personnel' && (input.monthlyMaintenanceCostPerUnit ?? 0) !== 0)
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
        monthlyMaintenanceCostPerUnit: input.monthlyMaintenanceCostPerUnit ?? 0,
        createdAt: occurredAt,
      }],
    },
  });
};


export const setResourceMaintenanceRate = (state: GameState, input: SetResourceMaintenanceRateInput, occurredAt: string): Result<GameState, ResourceError> => {
  if (!isIsoTimestamp(occurredAt) || Date.parse(occurredAt) < Date.parse(state.meta.updatedAt)) return err({ code: 'invalid-timestamp', message: 'Maintenance-rate updates must not predate the latest game update.' });
  if (typeof input.resourcePoolId !== 'string' || input.resourcePoolId.trim().length === 0 || !Number.isSafeInteger(input.costPerUnit) || input.costPerUnit < 0) {
    return err({ code: 'invalid-maintenance-cost', message: 'A maintenance rate requires a pool ID and a non-negative safe-integer cost per capacity unit.' });
  }
  const pool = state.resources.pools.find((item) => item.id === input.resourcePoolId.trim());
  if (!pool) return err({ code: 'pool-not-found', message: 'The referenced resource pool does not exist.' });
  if (pool.kind === 'personnel' && input.costPerUnit !== 0) return err({ code: 'invalid-maintenance-cost', message: 'Personnel service is charged through contest staffing, not recurring resource maintenance.' });
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    resources: { ...state.resources, pools: state.resources.pools.map((item) => item.id === pool.id ? { ...item, monthlyMaintenanceCostPerUnit: input.costPerUnit } : item) },
  });
};

export const setResourcePoolSiteAllocation = (
  state: GameState,
  input: SetResourcePoolSiteAllocationInput,
  occurredAt: string,
): Result<GameState, ResourceError> => {
  if (!isIsoTimestamp(occurredAt) || Date.parse(occurredAt) < Date.parse(state.meta.updatedAt)) return err({ code: 'invalid-timestamp', message: 'Site resource allocation updates must not predate the latest game update.' });
  if (typeof input.resourcePoolId !== 'string' || !input.resourcePoolId.trim() ||
      typeof input.examSiteId !== 'string' || !input.examSiteId.trim() ||
      !Number.isSafeInteger(input.units) || input.units < 0) return err({ code: 'invalid-site-allocation', message: 'A site allocation requires pool/site IDs and a non-negative integer unit count.' });
  const pool = state.resources.pools.find((item) => item.id === input.resourcePoolId.trim());
  if (!pool) return err({ code: 'pool-not-found', message: 'The referenced resource pool does not exist.' });
  if (pool.kind === 'personnel') return err({ code: 'invalid-site-allocation', message: 'Personnel pools are managed through personnel staffing, not physical site allocation.' });
  const site = state.resources.regional.examSites.find((item) => item.id === input.examSiteId.trim());
  if (!site) return err({ code: 'site-not-found', message: 'The referenced exam site does not exist.' });
  if (Date.parse(occurredAt) < Date.parse(site.createdAt) || Date.parse(occurredAt) < Date.parse(pool.createdAt)) return err({ code: 'invalid-site-allocation', message: 'A site allocation cannot predate its pool or exam site.' });

  const existing = state.resources.siteAllocations.find((item) => item.resourcePoolId === pool.id && item.examSiteId === site.id);
  const locked = state.resources.reservations.some((reservation) => {
    if (reservation.resourcePoolId !== pool.id || reservation.examSiteId !== site.id || reservation.status !== 'reserved') return false;
    return state.contests.instances.find((contest) => contest.id === reservation.contestInstanceId)?.status === 'planned';
  });
  if (locked) return err({ code: 'site-allocation-locked', message: 'This site allocation is referenced by a planned contest reservation; release or complete that reservation before changing it.' });

  const allocations = state.resources.siteAllocations.filter((item) => !(item.resourcePoolId === pool.id && item.examSiteId === site.id));
  if (input.units > 0) allocations.push({
    resourcePoolId: pool.id, examSiteId: site.id, units: input.units,
    createdAt: existing?.createdAt ?? occurredAt, updatedAt: occurredAt,
  });

  const relevantMonths = new Map<string, GameTime>();
  relevantMonths.set('base', state.time);
  for (const override of state.resources.capacityOverrides.filter((item) => item.resourcePoolId === pool.id && item.year * 12 + item.month >= state.time.year * 12 + state.time.month)) {
    relevantMonths.set(`${override.year}-${override.month}`, { year: override.year, month: override.month });
  }
  for (const contest of state.contests.instances) {
    if (contest.status === 'planned' && state.resources.reservations.some((item) => item.resourcePoolId === pool.id && item.contestInstanceId === contest.id && item.status === 'reserved')) {
      relevantMonths.set(`${contest.scheduledAt.year}-${contest.scheduledAt.month}`, contest.scheduledAt);
    }
  }
  for (const time of relevantMonths.values()) {
    const capacity = getResourcePoolCapacity(state.resources, pool.id, time);
    const allocated = allocations.filter((item) => item.resourcePoolId === pool.id).reduce((sum, item) => sum + item.units, 0);
    if (capacity === null || allocated > capacity) return err({ code: 'insufficient-capacity', message: 'Site allocations exceed the resource pool capacity for at least one configured month.' });
    const globalUsed = state.resources.reservations.filter((item) => {
      if (item.resourcePoolId !== pool.id || item.examSiteId !== null || item.status !== 'reserved') return false;
      const contest = state.contests.instances.find((candidate) => candidate.id === item.contestInstanceId);
      return contest?.status === 'planned' && contest.scheduledAt.year === time.year && contest.scheduledAt.month === time.month;
    }).reduce((sum, item) => sum + item.units, 0);
    if (globalUsed > capacity - allocated) return err({ code: 'insufficient-capacity', message: 'The new site allocation would consume capacity already committed by global contest reservations.' });
    for (const allocation of allocations.filter((item) => item.resourcePoolId === pool.id)) {
      const used = state.resources.reservations.filter((item) => {
        if (item.resourcePoolId !== pool.id || item.examSiteId !== allocation.examSiteId || item.status !== 'reserved') return false;
        const contest = state.contests.instances.find((candidate) => candidate.id === item.contestInstanceId);
        return contest?.status === 'planned' && contest.scheduledAt.year === time.year && contest.scheduledAt.month === time.month;
      }).reduce((sum, item) => sum + item.units, 0);
      if (used > allocation.units) return err({ code: 'insufficient-capacity', message: 'A site allocation cannot be reduced below its existing monthly reservations.' });
    }
  }
  const previousUnits = existing?.units ?? 0;
  const siteAllocationHistory = previousUnits === input.units ? state.resources.siteAllocationHistory : [...state.resources.siteAllocationHistory, {
    id: `site-allocation:${pool.id}:${site.id}:${occurredAt}:${state.resources.siteAllocationHistory.length + 1}`,
    resourcePoolId: pool.id, examSiteId: site.id, previousUnits, nextUnits: input.units, occurredAt,
  }];
  return ok({ ...state, meta: { ...state.meta, updatedAt: occurredAt }, resources: { ...state.resources, siteAllocations: allocations, siteAllocationHistory } });
};

export const assessMonthlyResourceMaintenance = (state: GameState, targetTime: GameTime, occurredAt: string): Result<GameState, ResourceError> => {
  if (state.timeline.phase !== 'free') return err({ code: 'invalid-timestamp', message: 'Maintenance is assessed before monthly resolution starts.' });
  if (!isIsoTimestamp(occurredAt) || Date.parse(occurredAt) < Date.parse(state.meta.updatedAt)) return err({ code: 'invalid-timestamp', message: 'Maintenance assessment timestamp must not predate the latest game update.' });
  if (!isValidGameTime(targetTime) || targetTime.year !== state.time.year || targetTime.month !== state.time.month) return err({ code: 'invalid-timestamp', message: 'Maintenance can only be assessed for the current game month.' });
  if (state.resources.maintenanceAssessments.some((item) => item.year === targetTime.year && item.month === targetTime.month)) return err({ code: 'maintenance-already-assessed', message: 'Resource maintenance has already been assessed for this month.' });

  const poolBreakdown: ResourceMaintenancePoolCost[] = [];
  for (const pool of state.resources.pools) {
    if (pool.kind === 'personnel') continue;
    const capacityUnits = getResourcePoolCapacity(state.resources, pool.id, targetTime);
    if (capacityUnits === null) return err({ code: 'invalid-maintenance-cost', message: 'A resource pool could not be resolved during maintenance assessment.' });
    const amount = capacityUnits * pool.monthlyMaintenanceCostPerUnit;
    if (!Number.isSafeInteger(amount)) return err({ code: 'invalid-maintenance-cost', message: 'A resource pool maintenance cost exceeds the safe integer range.' });
    poolBreakdown.push({ resourcePoolId: pool.id, capacityUnits, costPerUnit: pool.monthlyMaintenanceCostPerUnit, amount });
  }
  const siteBreakdown: ResourceMaintenanceSiteCost[] = poolBreakdown.flatMap((poolCost) => state.resources.siteAllocations
    .filter((allocation) => allocation.resourcePoolId === poolCost.resourcePoolId)
    .map((allocation) => ({
      resourcePoolId: poolCost.resourcePoolId, examSiteId: allocation.examSiteId,
      capacityUnits: allocation.units, costPerUnit: poolCost.costPerUnit,
      amount: allocation.units * poolCost.costPerUnit,
    })));
  const totalDue = poolBreakdown.reduce((sum, item) => sum + item.amount, 0);
  if (!Number.isSafeInteger(totalDue)) return err({ code: 'invalid-maintenance-cost', message: 'Total monthly resource maintenance cost exceeds the safe integer range.' });
  const availableCash = calculateCashBalance(state.finance);
  if (!Number.isSafeInteger(availableCash) || availableCash < 0) return err({ code: 'invalid-maintenance-cost', message: 'The finance ledger does not contain a valid non-negative cash balance.' });

  const paidAmount = Math.min(availableCash, totalDue);
  const shortfall = totalDue - paidAmount;
  const capacityFactor = totalDue === 0 || shortfall === 0 ? 1 : Math.max(0.5, 0.5 + 0.5 * paidAmount / totalDue);
  const id = `resource-maintenance:${targetTime.year}-${String(targetTime.month).padStart(2, '0')}`;
  const status: ResourceMaintenanceAssessment['status'] = shortfall === 0 ? 'maintained' : paidAmount === 0 ? 'deferred' : 'partial';
  const assessment: ResourceMaintenanceAssessment = {
    id, year: targetTime.year, month: targetTime.month, poolBreakdown, siteBreakdown, totalDue, paidAmount, shortfall,
    status, capacityFactor, transactionId: paidAmount > 0 ? id : null, assessedAt: occurredAt,
  };
  if (state.finance.transactions.some((item) => item.id === id)) return err({ code: 'maintenance-already-assessed', message: 'A maintenance transaction already exists for this month.' });
  const finance = paidAmount > 0 ? {
    ...state.finance,
    transactions: [...state.finance.transactions, {
      kind: 'resource-maintenance' as const, id, assessmentId: id,
      year: targetTime.year, month: targetTime.month, amount: paidAmount, occurredAt,
    }],
  } : state.finance;
  return ok({
    ...state, meta: { ...state.meta, updatedAt: occurredAt }, finance,
    resources: { ...state.resources, maintenanceAssessments: [...state.resources.maintenanceAssessments, assessment] },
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

  const allocatedUnits = state.resources.siteAllocations.filter((item) => item.resourcePoolId === pool.id).reduce((sum, item) => sum + item.units, 0);
  if (allocatedUnits > input.capacityUnits) return err({ code: 'insufficient-capacity', message: 'The new monthly capacity is lower than the units already allocated to exam sites.' });

  const usedUnits = state.resources.reservations
    .filter((reservation) => {
      if (reservation.resourcePoolId !== pool.id || reservation.status === 'released') return false;
      const contest = state.contests.instances.find((item) => item.id === reservation.contestInstanceId);
      return contest?.scheduledAt.year === input.effectiveAt.year &&
        contest.scheduledAt.month === input.effectiveAt.month;
    })
    .reduce((total, reservation) => total + reservation.units, 0);
  const globalUsedUnits = state.resources.reservations.filter((reservation) => {
    if (reservation.resourcePoolId !== pool.id || reservation.examSiteId !== null || reservation.status === 'released') return false;
    const contest = state.contests.instances.find((item) => item.id === reservation.contestInstanceId);
    return contest?.scheduledAt.year === input.effectiveAt.year && contest.scheduledAt.month === input.effectiveAt.month;
  }).reduce((sum, reservation) => sum + reservation.units, 0);
  if (input.capacityUnits < usedUnits || globalUsedUnits > input.capacityUnits - allocatedUnits) {
    return err({ code: 'insufficient-capacity', message: 'The new monthly capacity would invalidate existing site allocations or contest reservations.' });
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
    (input.examSiteId !== undefined && input.examSiteId !== null && (typeof input.examSiteId !== 'string' || input.examSiteId.trim().length === 0)) ||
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
      (item.resourcePoolId === pool.id && item.contestInstanceId === contest.id && item.examSiteId === (input.examSiteId ?? null)),
    )
  ) {
    return err({ code: 'duplicate-reservation', message: 'A reservation ID or resource-pool/contest pair already exists.' });
  }

  const examSiteId = input.examSiteId?.trim() ?? null;
  if (examSiteId !== null) {
    if (pool.kind === 'personnel') return err({ code: 'invalid-reservation', message: 'Personnel reservations remain organization-wide; site-level staffing uses M3.17 assignments.' });
    const assigned = state.resources.regional.contestAssignments.some((item) => item.contestInstanceId === contest.id && item.examSiteId === examSiteId);
    const allocation = state.resources.siteAllocations.find((item) => item.resourcePoolId === pool.id && item.examSiteId === examSiteId);
    if (!assigned || !allocation) return err({ code: 'invalid-reservation', message: 'A site-scoped reservation requires both an assigned contest site and an explicit pool-to-site allocation.' });
  }

  const reservationsInMonth = state.resources.reservations.filter((item) => {
    if (item.resourcePoolId !== pool.id || item.status === 'released') return false;
    const reservedContest = state.contests.instances.find((candidate) => candidate.id === item.contestInstanceId);
    return reservedContest !== undefined && reservedContest.scheduledAt.year === contest.scheduledAt.year && reservedContest.scheduledAt.month === contest.scheduledAt.month;
  });
  const usedUnits = reservationsInMonth.reduce((sum, item) => sum + item.units, 0);
  const scopedUsedUnits = reservationsInMonth.filter((item) => item.examSiteId === examSiteId).reduce((sum, item) => sum + item.units, 0);
  const scopedCapacity = examSiteId === null
    ? getResourcePoolUnallocatedOperationalCapacity(state.resources, pool.id, contest.scheduledAt, scopedUsedUnits)
    : getResourcePoolSiteOperationalCapacity(state.resources, pool.id, examSiteId, contest.scheduledAt, scopedUsedUnits);
  const totalCapacity = getResourcePoolOperationalCapacity(state.resources, pool.id, contest.scheduledAt, usedUnits);
  if (!Number.isSafeInteger(scopedUsedUnits + input.units) || scopedUsedUnits + input.units > scopedCapacity ||
      totalCapacity === null || !Number.isSafeInteger(usedUnits + input.units) || usedUnits + input.units > totalCapacity) {
    return err({ code: 'insufficient-capacity', message: examSiteId === null
      ? 'The requested global reservation exceeds the pool capacity not allocated to exam sites.'
      : 'The requested site reservation exceeds the capacity allocated to this exam site for the contest month.' });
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
        examSiteId,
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
