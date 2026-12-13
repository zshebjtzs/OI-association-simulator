import type { ContestState } from '../contest/types';
import { isValidGameTime, type GameTime } from '../shared/game-time';
import type { ResourceCapacityOverride, ResourceMaintenanceAssessment, ResourceMaintenancePoolCost, ResourceMaintenanceSiteCost, ResourcePool, ResourcePoolSiteAllocation, ResourcePoolSiteAllocationChange, ResourcesState, ResourceReservation } from './types';
import { getPersonnelResourceCapacity, getPersonnelResourceReservedUnits, getResourcePoolCapacity } from './capacity';
import type { OrganizationState } from '../organization/types';
import { isValidRegionalNetworkState } from './regional-validation';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};
const isDenseArray = (value: unknown): value is unknown[] => Array.isArray(value) &&
  Reflect.ownKeys(value).length === value.length + 1 && Object.keys(value).length === value.length &&
  Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(Boolean);
const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const isIsoTimestamp = (value: unknown): value is string => typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;

const isResourcePool = (value: unknown): value is ResourcePool =>
  isRecord(value) && hasExactKeys(value, ['id', 'kind', 'name', 'capacityUnits', 'monthlyMaintenanceCostPerUnit', 'createdAt']) &&
  isNonEmptyString(value.id) && (value.kind === 'personnel' || value.kind === 'equipment' || value.kind === 'venue') &&
  isNonEmptyString(value.name) && typeof value.capacityUnits === 'number' && Number.isSafeInteger(value.capacityUnits) && value.capacityUnits > 0 &&
  typeof value.monthlyMaintenanceCostPerUnit === 'number' && Number.isSafeInteger(value.monthlyMaintenanceCostPerUnit) && value.monthlyMaintenanceCostPerUnit >= 0 &&
  (value.kind !== 'personnel' || value.monthlyMaintenanceCostPerUnit === 0) && isIsoTimestamp(value.createdAt);

const isResourceCapacityOverride = (value: unknown): value is ResourceCapacityOverride =>
  isRecord(value) && hasExactKeys(value, ['resourcePoolId', 'year', 'month', 'capacityUnits', 'updatedAt']) &&
  isNonEmptyString(value.resourcePoolId) && isValidGameTime({ year: value.year, month: value.month }) &&
  typeof value.capacityUnits === 'number' && Number.isSafeInteger(value.capacityUnits) && value.capacityUnits >= 0 && isIsoTimestamp(value.updatedAt);

const isResourceReservation = (value: unknown): value is ResourceReservation =>
  isRecord(value) && hasExactKeys(value, ['id', 'resourcePoolId', 'contestInstanceId', 'examSiteId', 'units', 'reservedAt', 'status', 'resolvedAt']) &&
  isNonEmptyString(value.id) && isNonEmptyString(value.resourcePoolId) && isNonEmptyString(value.contestInstanceId) &&
  (value.examSiteId === null || isNonEmptyString(value.examSiteId)) &&
  typeof value.units === 'number' && Number.isSafeInteger(value.units) && value.units > 0 && isIsoTimestamp(value.reservedAt) &&
  (value.status === 'reserved' || value.status === 'released' || value.status === 'fulfilled') &&
  (value.status === 'reserved' ? value.resolvedAt === null : isIsoTimestamp(value.resolvedAt) && Date.parse(value.resolvedAt) >= Date.parse(value.reservedAt));

const isResourceMaintenancePoolCost = (value: unknown): value is ResourceMaintenancePoolCost =>
  isRecord(value) && hasExactKeys(value, ['resourcePoolId', 'capacityUnits', 'costPerUnit', 'amount']) &&
  isNonEmptyString(value.resourcePoolId) &&
  typeof value.capacityUnits === 'number' && Number.isSafeInteger(value.capacityUnits) && value.capacityUnits >= 0 &&
  typeof value.costPerUnit === 'number' && Number.isSafeInteger(value.costPerUnit) && value.costPerUnit >= 0 &&
  typeof value.amount === 'number' && Number.isSafeInteger(value.amount) && value.amount >= 0 &&
  Number.isSafeInteger(value.capacityUnits * value.costPerUnit) && value.amount === value.capacityUnits * value.costPerUnit;

const isResourceMaintenanceSiteCost = (value: unknown): value is ResourceMaintenanceSiteCost =>
  isRecord(value) && hasExactKeys(value, ['resourcePoolId', 'examSiteId', 'capacityUnits', 'costPerUnit', 'amount']) &&
  isNonEmptyString(value.resourcePoolId) && isNonEmptyString(value.examSiteId) &&
  typeof value.capacityUnits === 'number' && Number.isSafeInteger(value.capacityUnits) && value.capacityUnits >= 0 &&
  typeof value.costPerUnit === 'number' && Number.isSafeInteger(value.costPerUnit) && value.costPerUnit >= 0 &&
  typeof value.amount === 'number' && Number.isSafeInteger(value.amount) && Number.isSafeInteger(value.capacityUnits * value.costPerUnit) && value.amount === value.capacityUnits * value.costPerUnit;

const isResourcePoolSiteAllocationChange = (value: unknown): value is ResourcePoolSiteAllocationChange =>
  isRecord(value) && hasExactKeys(value, ['id', 'resourcePoolId', 'examSiteId', 'previousUnits', 'nextUnits', 'occurredAt']) &&
  isNonEmptyString(value.id) && isNonEmptyString(value.resourcePoolId) && isNonEmptyString(value.examSiteId) &&
  typeof value.previousUnits === 'number' && Number.isSafeInteger(value.previousUnits) && value.previousUnits >= 0 &&
  typeof value.nextUnits === 'number' && Number.isSafeInteger(value.nextUnits) && value.nextUnits >= 0 &&
  value.previousUnits !== value.nextUnits && isIsoTimestamp(value.occurredAt);

const isResourcePoolSiteAllocation = (value: unknown): value is ResourcePoolSiteAllocation =>
  isRecord(value) && hasExactKeys(value, ['resourcePoolId', 'examSiteId', 'units', 'createdAt', 'updatedAt']) &&
  isNonEmptyString(value.resourcePoolId) && isNonEmptyString(value.examSiteId) &&
  typeof value.units === 'number' && Number.isSafeInteger(value.units) && value.units > 0 &&
  isIsoTimestamp(value.createdAt) && isIsoTimestamp(value.updatedAt) && Date.parse(value.updatedAt) >= Date.parse(value.createdAt);

const isResourceMaintenanceAssessment = (value: unknown): value is ResourceMaintenanceAssessment => {
  if (!isRecord(value) || !hasExactKeys(value, ['id', 'year', 'month', 'poolBreakdown', 'siteBreakdown', 'totalDue', 'paidAmount', 'shortfall', 'status', 'capacityFactor', 'transactionId', 'assessedAt']) ||
      !isValidGameTime({ year: value.year, month: value.month }) || !isDenseArray(value.poolBreakdown) || !value.poolBreakdown.every(isResourceMaintenancePoolCost) ||
      !isDenseArray(value.siteBreakdown) || !value.siteBreakdown.every(isResourceMaintenanceSiteCost) ||
      typeof value.totalDue !== 'number' || !Number.isSafeInteger(value.totalDue) || value.totalDue < 0 ||
      typeof value.paidAmount !== 'number' || !Number.isSafeInteger(value.paidAmount) || value.paidAmount < 0 ||
      typeof value.shortfall !== 'number' || !Number.isSafeInteger(value.shortfall) || value.shortfall < 0 ||
      (value.status !== 'maintained' && value.status !== 'partial' && value.status !== 'deferred') ||
      typeof value.capacityFactor !== 'number' || !Number.isFinite(value.capacityFactor) ||
      (value.transactionId !== null && !isNonEmptyString(value.transactionId)) || !isIsoTimestamp(value.assessedAt)) return false;
  const breakdown = value.poolBreakdown as readonly ResourceMaintenancePoolCost[];
  const siteBreakdown = value.siteBreakdown as readonly ResourceMaintenanceSiteCost[];
  const total = breakdown.reduce((sum, item) => sum + item.amount, 0);
  const expectedStatus = value.totalDue === 0 || value.paidAmount === value.totalDue ? 'maintained' : value.paidAmount === 0 ? 'deferred' : 'partial';
  const expectedFactor = value.totalDue === 0 || value.paidAmount === value.totalDue ? 1 : Math.max(0.5, 0.5 + 0.5 * value.paidAmount / value.totalDue);
  return value.id === `resource-maintenance:${value.year}-${String(value.month).padStart(2, '0')}` &&
    new Set(breakdown.map((item) => item.resourcePoolId)).size === breakdown.length &&
    new Set(siteBreakdown.map((item) => JSON.stringify([item.resourcePoolId, item.examSiteId]))).size === siteBreakdown.length &&
    siteBreakdown.every((item) => breakdown.some((pool) => pool.resourcePoolId === item.resourcePoolId && item.costPerUnit === pool.costPerUnit)) &&
    breakdown.every((pool) => {
      const attributed = siteBreakdown.filter((item) => item.resourcePoolId === pool.resourcePoolId);
      return attributed.reduce((sum, item) => sum + item.capacityUnits, 0) <= pool.capacityUnits &&
        attributed.reduce((sum, item) => sum + item.amount, 0) <= pool.amount;
    }) &&
    Number.isSafeInteger(total) && total === value.totalDue && value.paidAmount <= value.totalDue &&
    value.shortfall === value.totalDue - value.paidAmount && value.status === expectedStatus &&
    value.capacityFactor === expectedFactor && value.transactionId === (value.paidAmount > 0 ? value.id : null);
};

export const isValidResourceState = (value: unknown, contests: ContestState, organization: OrganizationState, currentTime: GameTime): value is ResourcesState => {
  if (!isRecord(value) || !hasExactKeys(value, ['personnelSupplyMode', 'pools', 'reservations', 'siteAllocations', 'siteAllocationHistory', 'capacityOverrides', 'maintenanceAssessments', 'regional']) ||
      (value.personnelSupplyMode !== 'manual' && value.personnelSupplyMode !== 'organization') ||
      !isDenseArray(value.pools) || !value.pools.every(isResourcePool) ||
      !isDenseArray(value.reservations) || !value.reservations.every(isResourceReservation) ||
      !isDenseArray(value.siteAllocations) || !value.siteAllocations.every(isResourcePoolSiteAllocation) ||
      !isDenseArray(value.siteAllocationHistory) || !value.siteAllocationHistory.every(isResourcePoolSiteAllocationChange) ||
      !isDenseArray(value.capacityOverrides) || !value.capacityOverrides.every(isResourceCapacityOverride) ||
      !isDenseArray(value.maintenanceAssessments) || !value.maintenanceAssessments.every(isResourceMaintenanceAssessment) ||
      !isValidRegionalNetworkState(value.regional, contests)) return false;

  const pools = value.pools as readonly ResourcePool[];
  const reservations = value.reservations as readonly ResourceReservation[];
  const siteAllocations = value.siteAllocations as readonly ResourcePoolSiteAllocation[];
  const siteAllocationHistory = value.siteAllocationHistory as readonly ResourcePoolSiteAllocationChange[];
  const overrides = value.capacityOverrides as readonly ResourceCapacityOverride[];
  const assessments = value.maintenanceAssessments as readonly ResourceMaintenanceAssessment[];
  const regional = (value as unknown as ResourcesState).regional;
  if (new Set(pools.map((pool) => pool.id)).size !== pools.length ||
      new Set(reservations.map((item) => item.id)).size !== reservations.length ||
      new Set(reservations.map((item) => JSON.stringify([item.resourcePoolId, item.contestInstanceId, item.examSiteId]))).size !== reservations.length ||
      new Set(siteAllocations.map((item) => JSON.stringify([item.resourcePoolId, item.examSiteId]))).size !== siteAllocations.length ||
      new Set(siteAllocationHistory.map((item) => item.id)).size !== siteAllocationHistory.length ||
      new Set(overrides.map((item) => `${item.resourcePoolId}:${item.year}-${item.month}`)).size !== overrides.length ||
      new Set(assessments.map((item) => item.id)).size !== assessments.length ||
      new Set(assessments.map((item) => `${item.year}-${item.month}`)).size !== assessments.length) return false;

  for (const change of siteAllocationHistory) {
    const pool = pools.find((item) => item.id === change.resourcePoolId);
    const site = regional.examSites.find((item) => item.id === change.examSiteId);
    if (!pool || pool.kind === 'personnel' || !site || Date.parse(change.occurredAt) < Date.parse(pool.createdAt) ||
        Date.parse(change.occurredAt) < Date.parse(site.createdAt) ||
        !change.id.startsWith('site-allocation:')) return false;
  }
  for (const allocation of siteAllocations) {
    const pool = pools.find((item) => item.id === allocation.resourcePoolId);
    const site = regional.examSites.find((item) => item.id === allocation.examSiteId);
    if (!pool || pool.kind === 'personnel' || !site || Date.parse(allocation.createdAt) < Date.parse(pool.createdAt) ||
        Date.parse(allocation.createdAt) < Date.parse(site.createdAt)) return false;
  }
  const allocationTotals = new Map<string, number>();
  for (const allocation of siteAllocations) allocationTotals.set(allocation.resourcePoolId, (allocationTotals.get(allocation.resourcePoolId) ?? 0) + allocation.units);
  for (const pool of pools) {
    if ((allocationTotals.get(pool.id) ?? 0) > pool.capacityUnits) return false;
    for (const override of overrides.filter((item) => item.resourcePoolId === pool.id && item.year * 12 + item.month >= currentTime.year * 12 + currentTime.month)) {
      if ((allocationTotals.get(pool.id) ?? 0) > override.capacityUnits) return false;
    }
  }
  for (const override of overrides) {
    const pool = pools.find((item) => item.id === override.resourcePoolId);
    if (!pool || Date.parse(override.updatedAt) < Date.parse(pool.createdAt)) return false;
  }
  for (const assessment of assessments) {
    const time = { year: assessment.year, month: assessment.month };
    const included = new Set<string>();
    for (const item of assessment.poolBreakdown) {
      const pool = pools.find((candidate) => candidate.id === item.resourcePoolId);
      if (!pool || pool.kind === 'personnel' || Date.parse(pool.createdAt) > Date.parse(assessment.assessedAt) ||
          getResourcePoolCapacity(value as unknown as ResourcesState, pool.id, time) !== item.capacityUnits) return false;
      included.add(pool.id);
    }
    const expected = pools.filter((pool) => pool.kind !== 'personnel' && Date.parse(pool.createdAt) < Date.parse(assessment.assessedAt)).map((pool) => pool.id);
    if (expected.some((id) => !included.has(id))) return false;
  }

  const usageByPoolMonth = new Map<string, number>();
  for (const reservation of reservations) {
    const pool = pools.find((item) => item.id === reservation.resourcePoolId);
    const contest = contests.instances.find((item) => item.id === reservation.contestInstanceId);
    if (!pool || !contest || Date.parse(reservation.reservedAt) < Date.parse(pool.createdAt)) return false;
    if ((reservation.status === 'reserved' && contest.status !== 'planned') ||
        (reservation.status === 'fulfilled' && contest.status !== 'completed' && contest.status !== 'degraded') ||
        (reservation.status === 'fulfilled' && contest.status === 'not-held')) return false;
    if (reservation.examSiteId !== null) {
      if (pool.kind === 'personnel' || !regional.examSites.some((site) => site.id === reservation.examSiteId) ||
          (reservation.status !== 'released' && !regional.contestAssignments.some((assignment) => assignment.contestInstanceId === contest.id && assignment.examSiteId === reservation.examSiteId))) return false;
      if (contest.status === 'planned' && !siteAllocations.some((allocation) => allocation.resourcePoolId === pool.id && allocation.examSiteId === reservation.examSiteId)) return false;
    }
    const key = `${pool.id}:${contest.scheduledAt.year}-${contest.scheduledAt.month}`;
    if (reservation.status !== 'released') {
      const used = (usageByPoolMonth.get(key) ?? 0) + reservation.units;
      const capacity = getResourcePoolCapacity(value as unknown as ResourcesState, pool.id, contest.scheduledAt);
      if (capacity === null || !Number.isSafeInteger(used) || used > capacity) return false;
      usageByPoolMonth.set(key, used);
    }
  }
  const scopedUsage = new Map<string, { poolId: string; year: number; month: number; examSiteId: string | null; used: number }>();
  for (const reservation of reservations) {
    if (reservation.status === 'released') continue;
    const contest = contests.instances.find((item) => item.id === reservation.contestInstanceId);
    const pool = pools.find((item) => item.id === reservation.resourcePoolId);
    if (!contest || !pool || contest.status !== 'planned') continue;
    const key = JSON.stringify([pool.id, contest.scheduledAt.year, contest.scheduledAt.month, reservation.examSiteId]);
    const existing = scopedUsage.get(key);
    scopedUsage.set(key, {
      poolId: pool.id, year: contest.scheduledAt.year, month: contest.scheduledAt.month,
      examSiteId: reservation.examSiteId, used: (existing?.used ?? 0) + reservation.units,
    });
  }
  for (const item of scopedUsage.values()) {
    const pool = pools.find((candidate) => candidate.id === item.poolId);
    if (!pool) return false;
    const capacity = getResourcePoolCapacity(value as unknown as ResourcesState, pool.id, { year: item.year, month: item.month });
    if (capacity === null) return false;
    const allocationUnits = item.examSiteId === null
      ? Math.max(0, capacity - siteAllocations.filter((allocation) => allocation.resourcePoolId === pool.id).reduce((sum, allocation) => sum + allocation.units, 0))
      : siteAllocations.find((allocation) => allocation.resourcePoolId === pool.id && allocation.examSiteId === item.examSiteId)?.units ?? 0;
    if (item.used > allocationUnits) return false;
  }
  for (const assessment of assessments) {
    for (const item of assessment.siteBreakdown) {
      if (!pools.some((pool) => pool.id === item.resourcePoolId && pool.kind !== 'personnel') ||
          !value.regional.examSites.some((site) => site.id === item.examSiteId)) return false;
    }
  }

  if (value.personnelSupplyMode === 'organization' && organization !== undefined) {
    const months = new Map<string, { readonly year: number; readonly month: number }>();
    for (const reservation of reservations) {
      if (reservation.status === 'released') continue;
      const pool = pools.find((item) => item.id === reservation.resourcePoolId);
      if (pool?.kind !== 'personnel') continue;
      const contest = contests.instances.find((item) => item.id === reservation.contestInstanceId);
      if (contest && contest.scheduledAt.year * 12 + contest.scheduledAt.month >= currentTime.year * 12 + currentTime.month) months.set(`${contest.scheduledAt.year}-${contest.scheduledAt.month}`, contest.scheduledAt);
    }
    for (const time of months.values()) {
      if (getPersonnelResourceReservedUnits(value as unknown as ResourcesState, contests, time) > getPersonnelResourceCapacity(value as unknown as ResourcesState, organization, time)) return false;
    }
  }
  return true;
};
