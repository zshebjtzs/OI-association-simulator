import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import {
  createResourcePool,
  releaseResourceReservation,
  reserveResourceForContest,
  setMonthlyResourceCapacity,
  setPersonnelSupplyMode,
  setResourceMaintenanceRate,
  setResourcePoolSiteAllocation,
  type ResourceError,
} from '../../domain/resources/engine';
import type { ResourceKind } from '../../domain/resources/types';
import type { GameTime } from '../../domain/shared/game-time';

export type ResourceCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | { readonly code: 'time-not-free'; readonly message: string }
  | ResourceError;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};

export const executeResourceCommand = (state: GameState, input: unknown): Result<GameState, ResourceCommandError> => {
  if (state.timeline.phase !== 'free') return err({ code: 'time-not-free', message: 'Resource management commands are unavailable during monthly resolution.' });
  if (!isRecord(input) || typeof input.type !== 'string') return err({ code: 'invalid-command', message: 'Resource command must be an object with a type.' });

  if (input.type === 'resource.create-pool') {
    if (
      !(hasExactKeys(input, ['type', 'id', 'kind', 'name', 'capacityUnits', 'occurredAt']) ||
        hasExactKeys(input, ['type', 'id', 'kind', 'name', 'capacityUnits', 'monthlyMaintenanceCostPerUnit', 'occurredAt'])) ||
      typeof input.id !== 'string' || typeof input.kind !== 'string' || typeof input.name !== 'string' ||
      typeof input.capacityUnits !== 'number' ||
      (input.monthlyMaintenanceCostPerUnit !== undefined && typeof input.monthlyMaintenanceCostPerUnit !== 'number') ||
      typeof input.occurredAt !== 'string'
    ) return err({ code: 'invalid-command', message: 'resource.create-pool requires id, kind, name, capacityUnits, and occurredAt.' });
    return createResourcePool(state, {
      id: input.id,
      kind: input.kind as ResourceKind,
      name: input.name,
      capacityUnits: input.capacityUnits,
      monthlyMaintenanceCostPerUnit: input.monthlyMaintenanceCostPerUnit as number | undefined,
    }, input.occurredAt);
  }

  if (input.type === 'resource.set-monthly-maintenance-rate') {
    if (!hasExactKeys(input, ['type', 'resourcePoolId', 'costPerUnit', 'occurredAt']) ||
        typeof input.resourcePoolId !== 'string' || typeof input.costPerUnit !== 'number' || typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'resource.set-monthly-maintenance-rate requires resourcePoolId, costPerUnit, and occurredAt.' });
    }
    return setResourceMaintenanceRate(state, { resourcePoolId: input.resourcePoolId, costPerUnit: input.costPerUnit }, input.occurredAt);
  }

  if (input.type === 'resource.set-personnel-supply-mode') {
    if (!hasExactKeys(input, ['type', 'mode', 'occurredAt']) || (input.mode !== 'manual' && input.mode !== 'organization') || typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'resource.set-personnel-supply-mode requires mode and occurredAt.' });
    }
    return setPersonnelSupplyMode(state, { mode: input.mode }, input.occurredAt);
  }

  if (input.type === 'resource.set-monthly-capacity') {
    if (!hasExactKeys(input, ['type', 'resourcePoolId', 'effectiveAt', 'capacityUnits', 'occurredAt']) ||
        typeof input.resourcePoolId !== 'string' || typeof input.effectiveAt !== 'object' || input.effectiveAt === null ||
        Array.isArray(input.effectiveAt) || !hasExactKeys(input.effectiveAt as Record<string, unknown>, ['year', 'month']) ||
        typeof input.capacityUnits !== 'number' || typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'resource.set-monthly-capacity requires resourcePoolId, effectiveAt, capacityUnits, and occurredAt.' });
    }
    return setMonthlyResourceCapacity(state, { resourcePoolId: input.resourcePoolId, effectiveAt: input.effectiveAt as GameTime, capacityUnits: input.capacityUnits }, input.occurredAt);
  }

  if (input.type === 'resource.set-site-allocation') {
    if (!hasExactKeys(input, ['type', 'resourcePoolId', 'examSiteId', 'units', 'occurredAt']) ||
        typeof input.resourcePoolId !== 'string' || typeof input.examSiteId !== 'string' ||
        typeof input.units !== 'number' || typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'resource.set-site-allocation requires resourcePoolId, examSiteId, units, and occurredAt.' });
    }
    return setResourcePoolSiteAllocation(state, {
      resourcePoolId: input.resourcePoolId, examSiteId: input.examSiteId, units: input.units,
    }, input.occurredAt);
  }

  if (input.type === 'resource.reserve-for-contest') {
    if (!(hasExactKeys(input, ['type', 'reservationId', 'resourcePoolId', 'contestInstanceId', 'units', 'occurredAt']) ||
          hasExactKeys(input, ['type', 'reservationId', 'resourcePoolId', 'contestInstanceId', 'examSiteId', 'units', 'occurredAt'])) ||
        typeof input.reservationId !== 'string' || typeof input.resourcePoolId !== 'string' ||
        typeof input.contestInstanceId !== 'string' ||
        (input.examSiteId !== undefined && input.examSiteId !== null && typeof input.examSiteId !== 'string') ||
        typeof input.units !== 'number' || typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'resource.reserve-for-contest requires reservationId, resourcePoolId, contestInstanceId, optional examSiteId, units, and occurredAt.' });
    }
    return reserveResourceForContest(state, {
      reservationId: input.reservationId, resourcePoolId: input.resourcePoolId,
      contestInstanceId: input.contestInstanceId, examSiteId: input.examSiteId as string | null | undefined, units: input.units,
    }, input.occurredAt);
  }

  if (input.type === 'resource.release-reservation') {
    if (!hasExactKeys(input, ['type', 'reservationId', 'occurredAt']) || typeof input.reservationId !== 'string' || typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'resource.release-reservation requires reservationId and occurredAt.' });
    }
    return releaseResourceReservation(state, input.reservationId, input.occurredAt);
  }

  return err({ code: 'invalid-command', message: `Unknown resource command: ${input.type}` });
};
