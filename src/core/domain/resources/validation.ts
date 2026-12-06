import type { ContestState } from '../contest/types';
import { isValidGameTime, type GameTime } from '../shared/game-time';
import type { ResourceCapacityOverride, ResourcePool, ResourcesState, ResourceReservation } from './types';
import { getPersonnelResourceCapacity, getPersonnelResourceReservedUnits, getResourcePoolCapacity } from './capacity';
import type { OrganizationState } from '../organization/types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length &&
    actual.every((key) => typeof key === 'string' && keys.includes(key));
};

const isDenseArray = (value: unknown): value is unknown[] =>
  Array.isArray(value) &&
  Reflect.ownKeys(value).length === value.length + 1 &&
  Object.keys(value).length === value.length &&
  Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(Boolean);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const isResourcePool = (value: unknown): value is ResourcePool =>
  isRecord(value) &&
  hasExactKeys(value, ['id', 'kind', 'name', 'capacityUnits', 'createdAt']) &&
  isNonEmptyString(value.id) &&
  (value.kind === 'personnel' || value.kind === 'equipment' || value.kind === 'venue') &&
  isNonEmptyString(value.name) &&
  typeof value.capacityUnits === 'number' &&
  Number.isSafeInteger(value.capacityUnits) &&
  value.capacityUnits > 0 &&
  isIsoTimestamp(value.createdAt);

const isResourceCapacityOverride = (value: unknown): value is ResourceCapacityOverride =>
  isRecord(value) &&
  hasExactKeys(value, ['resourcePoolId', 'year', 'month', 'capacityUnits', 'updatedAt']) &&
  isNonEmptyString(value.resourcePoolId) &&
  isValidGameTime({ year: value.year, month: value.month }) &&
  typeof value.capacityUnits === 'number' &&
  Number.isSafeInteger(value.capacityUnits) &&
  value.capacityUnits >= 0 &&
  isIsoTimestamp(value.updatedAt);

const isResourceReservation = (value: unknown): value is ResourceReservation =>
  isRecord(value) &&
  hasExactKeys(value, [
    'id', 'resourcePoolId', 'contestInstanceId', 'units', 'reservedAt', 'status', 'resolvedAt',
  ]) &&
  isNonEmptyString(value.id) &&
  isNonEmptyString(value.resourcePoolId) &&
  isNonEmptyString(value.contestInstanceId) &&
  typeof value.units === 'number' &&
  Number.isSafeInteger(value.units) &&
  value.units > 0 &&
  isIsoTimestamp(value.reservedAt) &&
  (value.status === 'reserved' || value.status === 'released' || value.status === 'fulfilled') &&
  (value.status === 'reserved'
    ? value.resolvedAt === null
    : isIsoTimestamp(value.resolvedAt) && Date.parse(value.resolvedAt) >= Date.parse(value.reservedAt));

export const isValidResourceState = (
  value: unknown,
  contests: ContestState,
  organization?: OrganizationState,
  currentTime?: GameTime,
): value is ResourcesState => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['personnelSupplyMode', 'pools', 'reservations', 'capacityOverrides']) ||
    (value.personnelSupplyMode !== 'manual' && value.personnelSupplyMode !== 'organization') ||
    !isDenseArray(value.pools) ||
    !value.pools.every(isResourcePool) ||
    !isDenseArray(value.reservations) ||
    !value.reservations.every(isResourceReservation) ||
    !isDenseArray(value.capacityOverrides) ||
    !value.capacityOverrides.every(isResourceCapacityOverride)
  ) {
    return false;
  }

  const pools = value.pools as readonly ResourcePool[];
  const reservations = value.reservations as readonly ResourceReservation[];
  const capacityOverrides = value.capacityOverrides as readonly ResourceCapacityOverride[];
  if (new Set(pools.map((pool) => pool.id)).size !== pools.length) return false;
  if (new Set(reservations.map((reservation) => reservation.id)).size !== reservations.length) return false;
  if (new Set(capacityOverrides.map((item) => `${item.resourcePoolId}:${item.year}-${item.month}`)).size !== capacityOverrides.length) return false;
  for (const override of capacityOverrides) {
    const pool = pools.find((item) => item.id === override.resourcePoolId);
    if (!pool || Date.parse(override.updatedAt) < Date.parse(pool.createdAt)) return false;
  }
  if (new Set(reservations.map((reservation) =>
    `${reservation.resourcePoolId}:${reservation.contestInstanceId}`,
  )).size !== reservations.length) return false;

  const usageByPoolMonth = new Map<string, number>();
  for (const reservation of reservations) {
    const pool = pools.find((item) => item.id === reservation.resourcePoolId);
    const contest = contests.instances.find((item) => item.id === reservation.contestInstanceId);
    if (!pool || !contest || Date.parse(reservation.reservedAt) < Date.parse(pool.createdAt)) return false;

    if (
      (reservation.status === 'reserved' && contest.status !== 'planned') ||
      (reservation.status === 'fulfilled' && contest.status !== 'completed' && contest.status !== 'degraded') ||
      (reservation.status === 'fulfilled' && contest.status === 'not-held')
    ) {
      return false;
    }

    const monthKey = `${pool.id}:${contest.scheduledAt.year}-${contest.scheduledAt.month}`;
    if (reservation.status !== 'released') {
      const used = (usageByPoolMonth.get(monthKey) ?? 0) + reservation.units;
      const capacity = getResourcePoolCapacity(value as unknown as ResourcesState, pool.id, contest.scheduledAt);
      if (capacity === null || !Number.isSafeInteger(used) || used > capacity) return false;
      usageByPoolMonth.set(monthKey, used);
    }
  }

  if (value.personnelSupplyMode === 'organization' && organization !== undefined) {
    const months = new Map<string, { readonly year: number; readonly month: number }>();
    for (const reservation of reservations) {
      if (reservation.status === 'released') continue;
      const pool = pools.find((item) => item.id === reservation.resourcePoolId);
      if (pool?.kind !== 'personnel') continue;
      const contest = contests.instances.find((item) => item.id === reservation.contestInstanceId);
      if (contest && (currentTime === undefined || contest.scheduledAt.year * 12 + contest.scheduledAt.month >= currentTime.year * 12 + currentTime.month)) months.set(`${contest.scheduledAt.year}-${contest.scheduledAt.month}`, contest.scheduledAt);
    }
    for (const time of months.values()) {
      if (getPersonnelResourceReservedUnits(value as unknown as ResourcesState, contests, time) > getPersonnelResourceCapacity(value as unknown as ResourcesState, organization, time)) return false;
    }
  }
  return true;
};
