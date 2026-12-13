import type { GameTime } from '../shared/game-time';
import type { ContestState } from '../contest/types';
import { getPersonnelCapacityForMonth } from '../organization/personnel-capacity';
import type { OrganizationState } from '../organization/types';
import type { ResourcesState, ResourceKind } from './types';

export const getResourcePoolCapacity = (resources: ResourcesState, resourcePoolId: string, time: GameTime): number | null => {
  const pool = resources.pools.find((item) => item.id === resourcePoolId);
  if (!pool) return null;
  const override = resources.capacityOverrides.find((item) =>
    item.resourcePoolId === resourcePoolId && item.year === time.year && item.month === time.month,
  );
  return override?.capacityUnits ?? pool.capacityUnits;
};

export const getResourcePoolMaintenanceFactor = (resources: ResourcesState, resourcePoolId: string, time: GameTime): number => {
  const pool = resources.pools.find((item) => item.id === resourcePoolId);
  if (!pool || pool.kind === 'personnel') return 1;
  return resources.maintenanceAssessments.find((item) =>
    item.year === time.year && item.month === time.month,
  )?.capacityFactor ?? 1;
};

/** Existing commitments are grandfathered; the reduced capacity limits only new reservations. */
export const getResourcePoolOperationalCapacity = (
  resources: ResourcesState,
  resourcePoolId: string,
  time: GameTime,
  committedUnits = 0,
): number | null => {
  const configuredCapacity = getResourcePoolCapacity(resources, resourcePoolId, time);
  if (configuredCapacity === null) return null;
  return Math.max(committedUnits, Math.ceil(configuredCapacity * getResourcePoolMaintenanceFactor(resources, resourcePoolId, time)));
};


export const getResourcePoolSiteAllocationUnits = (resources: ResourcesState, resourcePoolId: string, examSiteId: string): number =>
  resources.siteAllocations.find((item) => item.resourcePoolId === resourcePoolId && item.examSiteId === examSiteId)?.units ?? 0;

export const getResourcePoolSiteOperationalCapacity = (
  resources: ResourcesState,
  resourcePoolId: string,
  examSiteId: string,
  time: GameTime,
  committedUnits = 0,
): number => {
  const allocation = getResourcePoolSiteAllocationUnits(resources, resourcePoolId, examSiteId);
  const factor = getResourcePoolMaintenanceFactor(resources, resourcePoolId, time);
  return Math.max(committedUnits, Math.floor(allocation * factor));
};

export const getResourcePoolUnallocatedOperationalCapacity = (
  resources: ResourcesState,
  resourcePoolId: string,
  time: GameTime,
  committedUnits = 0,
): number => {
  const configured = getResourcePoolCapacity(resources, resourcePoolId, time);
  if (configured === null) return 0;
  const allocated = resources.siteAllocations
    .filter((item) => item.resourcePoolId === resourcePoolId)
    .reduce((sum, item) => sum + item.units, 0);
  const factor = getResourcePoolMaintenanceFactor(resources, resourcePoolId, time);
  return Math.max(committedUnits, Math.floor(Math.max(0, configured - allocated) * factor));
};

export const getConfiguredResourceKindCapacity = (resources: ResourcesState, kind: ResourceKind, time: GameTime): number =>
  resources.pools.filter((pool) => pool.kind === kind)
    .reduce((total, pool) => total + (getResourcePoolCapacity(resources, pool.id, time) ?? 0), 0);

export const getPersonnelResourceCapacity = (resources: ResourcesState, organization: OrganizationState, time: GameTime): number => {
  const configuredCapacity = getConfiguredResourceKindCapacity(resources, 'personnel', time);
  if (!Number.isSafeInteger(configuredCapacity)) return 0;
  if (resources.personnelSupplyMode === 'manual') return configuredCapacity;
  return Math.min(configuredCapacity, getPersonnelCapacityForMonth(organization, time).totalCapacityUnits);
};

export const getPersonnelResourceReservedUnits = (resources: ResourcesState, contests: ContestState, time: GameTime): number =>
  resources.reservations.filter((reservation) => {
    if (reservation.status === 'released') return false;
    const pool = resources.pools.find((item) => item.id === reservation.resourcePoolId);
    if (pool?.kind !== 'personnel') return false;
    const contest = contests.instances.find((item) => item.id === reservation.contestInstanceId);
    return contest?.scheduledAt.year === time.year && contest.scheduledAt.month === time.month;
  }).reduce((total, reservation) => total + reservation.units, 0);

export const hasPersonnelResourceSupplyShortfall = (resources: ResourcesState, organization: OrganizationState, contests: ContestState, currentTime: GameTime): boolean => {
  if (resources.personnelSupplyMode !== 'organization') return false;
  const months = new Map<string, GameTime>();
  for (const reservation of resources.reservations) {
    if (reservation.status === 'released') continue;
    const pool = resources.pools.find((item) => item.id === reservation.resourcePoolId);
    if (pool?.kind !== 'personnel') continue;
    const contest = contests.instances.find((item) => item.id === reservation.contestInstanceId);
    if (contest && contest.scheduledAt.year * 12 + contest.scheduledAt.month >= currentTime.year * 12 + currentTime.month) months.set(`${contest.scheduledAt.year}-${contest.scheduledAt.month}`, contest.scheduledAt);
  }
  return [...months.values()].some((time) =>
    getPersonnelResourceReservedUnits(resources, contests, time) > getPersonnelResourceCapacity(resources, organization, time),
  );
};
