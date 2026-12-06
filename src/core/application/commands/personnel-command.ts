import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import {
  hasPersonnelStaffingShortfall,
  setPersonnelContestRoles,
  setPersonnelMonthlyAvailability,
  setPersonnelServiceCapacity,
  type PersonnelCapacityError,
} from '../../domain/organization/personnel-capacity';
import type { ContestPersonnelRole } from '../../domain/organization/types';
import type { GameTime } from '../../domain/shared/game-time';
import { hasPersonnelResourceSupplyShortfall } from '../../domain/resources/capacity';

export type PersonnelCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'resource-commitment-exceeded'; readonly message: string }
  | PersonnelCapacityError;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};

export const executePersonnelCommand = (
  state: GameState,
  input: unknown,
): Result<GameState, PersonnelCommandError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Personnel management commands are unavailable during monthly resolution.' });
  }
  if (!isRecord(input) || typeof input.type !== 'string') {
    return err({ code: 'invalid-command', message: 'Personnel command must be an object with a type.' });
  }
  if (input.type === 'personnel.set-contest-roles') {
    if (!hasExactKeys(input, ['type', 'personnelId', 'roles', 'occurredAt']) ||
        typeof input.personnelId !== 'string' || !Array.isArray(input.roles) ||
        !input.roles.every((role) => typeof role === 'string') || typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'personnel.set-contest-roles requires personnelId, roles, and occurredAt.' });
    }
    return setPersonnelContestRoles(state, {
      personnelId: input.personnelId,
      roles: input.roles as ContestPersonnelRole[],
    }, input.occurredAt);
  }
  if (input.type === 'personnel.set-service-capacity') {
    if (!hasExactKeys(input, ['type', 'personnelId', 'capacityUnits', 'occurredAt']) ||
        typeof input.personnelId !== 'string' || typeof input.capacityUnits !== 'number' ||
        typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'personnel.set-service-capacity requires personnelId, capacityUnits, and occurredAt.' });
    }
    const result = setPersonnelServiceCapacity(state, { personnelId: input.personnelId, capacityUnits: input.capacityUnits }, input.occurredAt);
    if (result.ok && (hasPersonnelResourceSupplyShortfall(result.value.resources, result.value.organization, result.value.contests, result.value.time) ||
        hasPersonnelStaffingShortfall(result.value.contests, result.value.organization, result.value.time))) {
      return err({ code: 'resource-commitment-exceeded', message: 'Personnel service capacity cannot be reduced below existing personnel resource reservations or contest staffing.' });
    }
    return result;
  }
  if (input.type === 'personnel.set-monthly-availability') {
    if (!hasExactKeys(input, ['type', 'personnelId', 'effectiveAt', 'capacityUnits', 'occurredAt']) ||
        typeof input.personnelId !== 'string' ||
        typeof input.effectiveAt !== 'object' || input.effectiveAt === null || Array.isArray(input.effectiveAt) ||
        !hasExactKeys(input.effectiveAt as Record<string, unknown>, ['year', 'month']) ||
        typeof input.capacityUnits !== 'number' || typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'personnel.set-monthly-availability requires personnelId, effectiveAt, capacityUnits, and occurredAt.' });
    }
    const result = setPersonnelMonthlyAvailability(state, { personnelId: input.personnelId, effectiveAt: input.effectiveAt as GameTime, capacityUnits: input.capacityUnits }, input.occurredAt);
    if (result.ok && (hasPersonnelResourceSupplyShortfall(result.value.resources, result.value.organization, result.value.contests, result.value.time) ||
        hasPersonnelStaffingShortfall(result.value.contests, result.value.organization, input.effectiveAt as GameTime))) {
      return err({ code: 'resource-commitment-exceeded', message: 'Monthly personnel availability cannot be reduced below existing personnel resource reservations or contest staffing.' });
    }
    return result;
  }
  return err({ code: 'invalid-command', message: 'Unknown personnel command: ' + input.type });
};
