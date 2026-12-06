import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import { isValidGameTime, type GameTime } from '../shared/game-time';
import { CONTEST_PERSONNEL_ROLES, type ContestPersonnelRole, type OrganizationState } from './types';
import type { ContestState } from '../contest/types';

export type PersonnelCapacityError =
  | { readonly code: 'invalid-timestamp'; readonly message: string }
  | { readonly code: 'personnel-not-found'; readonly message: string }
  | { readonly code: 'invalid-capacity'; readonly message: string }
  | { readonly code: 'capacity-below-monthly-commitment'; readonly message: string }
  | { readonly code: 'capacity-in-past'; readonly message: string }
  | { readonly code: 'capacity-exceeds-base'; readonly message: string }
  | { readonly code: 'capacity-update-time-reversed'; readonly message: string }
  | { readonly code: 'invalid-roles'; readonly message: string }
  | { readonly code: 'role-in-use'; readonly message: string };

export interface SetPersonnelServiceCapacityInput {
  readonly personnelId: string;
  readonly capacityUnits: number;
}

export interface SetPersonnelMonthlyAvailabilityInput {
  readonly personnelId: string;
  readonly effectiveAt: GameTime;
  readonly capacityUnits: number;
}

export interface SetPersonnelContestRolesInput {
  readonly personnelId: string;
  readonly roles: readonly ContestPersonnelRole[];
}

export interface PersonnelCapacityBreakdown {
  readonly totalCapacityUnits: number;
  readonly members: readonly { readonly personnelId: string; readonly capacityUnits: number }[];
}

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;

const monthIndex = (time: GameTime): number => time.year * 12 + time.month;

const getBaseCapacity = (organization: OrganizationState, personnelId: string): number =>
  organization.personnelServiceProfiles.find((item) => item.personnelId === personnelId)?.contestSupportCapacityUnits ?? 0;

export const getPersonnelCapacityForMonth = (
  organization: OrganizationState,
  time: GameTime,
): PersonnelCapacityBreakdown => {
  const members = organization.personnel.map((person) => {
    const override = organization.personnelAvailabilityOverrides.find((item) =>
      item.personnelId === person.id && item.year === time.year && item.month === time.month,
    );
    return {
      personnelId: person.id,
      capacityUnits: override?.capacityUnits ?? getBaseCapacity(organization, person.id),
    };
  });
  return {
    totalCapacityUnits: members.reduce((sum, member) => sum + member.capacityUnits, 0),
    members,
  };
};

export const getPersonnelStaffingLoadForMonth = (
  contests: ContestState,
  personnelId: string,
  time: GameTime,
): number => contests.instances
  .filter((instance) => instance.status === 'planned' && monthIndex(instance.scheduledAt) === monthIndex(time))
  .flatMap((instance) => instance.staffingAssignments)
  .filter((assignment) => assignment.personnelId === personnelId)
  .reduce((sum, assignment) => sum + assignment.units, 0);

export const hasPersonnelStaffingShortfall = (
  contests: ContestState,
  organization: OrganizationState,
  time?: GameTime,
): boolean => {
  const months = time
    ? [time]
    : [...new Map(contests.instances
      .filter((instance) => instance.status === 'planned')
      .map((instance) => [monthIndex(instance.scheduledAt), instance.scheduledAt] as const)).values()];
  return months.some((month) => {
    const capacity = getPersonnelCapacityForMonth(organization, month);
    return capacity.members.some((member) =>
      getPersonnelStaffingLoadForMonth(contests, member.personnelId, month) > member.capacityUnits,
    );
  });
};

export const setPersonnelContestRoles = (
  state: GameState,
  input: SetPersonnelContestRolesInput,
  occurredAt: string,
): Result<GameState, PersonnelCapacityError> => {
  if (!isIsoTimestamp(occurredAt)) return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  if (typeof input.personnelId !== 'string' || input.personnelId.trim().length === 0 ||
      !Array.isArray(input.roles) || input.roles.some((role) => !CONTEST_PERSONNEL_ROLES.includes(role)) ||
      new Set(input.roles).size !== input.roles.length) {
    return err({ code: 'invalid-roles', message: 'Personnel contest roles must be a unique list of supported roles.' });
  }
  const personnelId = input.personnelId.trim();
  if (!state.organization.personnel.some((person) => person.id === personnelId)) {
    return err({ code: 'personnel-not-found', message: 'The referenced personnel member does not exist.' });
  }
  const nextRoles = new Set(input.roles);
  const incompatibleAssignment = state.contests.instances
    .filter((instance) => instance.status === 'planned')
    .some((instance) => instance.staffingAssignments.some((assignment) => assignment.personnelId === personnelId && !nextRoles.has(assignment.role)));
  if (incompatibleAssignment) return err({ code: 'role-in-use', message: 'A role cannot be removed while the member has a planned contest assignment using it.' });
  const personnelContestRoleProfiles = state.organization.personnelContestRoleProfiles.map((profile) =>
    profile.personnelId === personnelId ? { ...profile, roles: [...input.roles] } : profile,
  );
  return ok({ ...state, meta: { ...state.meta, updatedAt: occurredAt }, organization: { ...state.organization, personnelContestRoleProfiles } });
};

export const setPersonnelServiceCapacity = (
  state: GameState,
  input: SetPersonnelServiceCapacityInput,
  occurredAt: string,
): Result<GameState, PersonnelCapacityError> => {
  if (!isIsoTimestamp(occurredAt)) return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  if (typeof input.personnelId !== 'string' || input.personnelId.trim().length === 0 ||
      !Number.isSafeInteger(input.capacityUnits) || input.capacityUnits < 0) {
    return err({ code: 'invalid-capacity', message: 'Personnel service capacity requires a member ID and non-negative safe-integer units.' });
  }
  const personnelId = input.personnelId.trim();
  if (!state.organization.personnel.some((person) => person.id === personnelId)) {
    return err({ code: 'personnel-not-found', message: 'The referenced personnel member does not exist.' });
  }
  if (state.organization.personnelAvailabilityOverrides.some((item) =>
    item.personnelId === personnelId && item.capacityUnits > input.capacityUnits,
  )) {
    return err({ code: 'capacity-below-monthly-commitment', message: 'Base capacity cannot be lower than an existing monthly availability override.' });
  }
  const profiles = state.organization.personnelServiceProfiles.map((item) =>
    item.personnelId === personnelId ? { ...item, contestSupportCapacityUnits: input.capacityUnits } : item,
  );
  const totalBaseCapacity = profiles.reduce((sum, item) => sum + item.contestSupportCapacityUnits, 0);
  if (!Number.isSafeInteger(totalBaseCapacity)) {
    return err({ code: 'invalid-capacity', message: 'Total personnel service capacity must remain a safe integer.' });
  }
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    organization: { ...state.organization, personnelServiceProfiles: profiles },
  });
};

export const setPersonnelMonthlyAvailability = (
  state: GameState,
  input: SetPersonnelMonthlyAvailabilityInput,
  occurredAt: string,
): Result<GameState, PersonnelCapacityError> => {
  if (!isIsoTimestamp(occurredAt)) return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  if (typeof input.personnelId !== 'string' || input.personnelId.trim().length === 0 ||
      !isValidGameTime(input.effectiveAt) || !Number.isSafeInteger(input.capacityUnits) || input.capacityUnits < 0) {
    return err({ code: 'invalid-capacity', message: 'Monthly availability requires a member ID, valid month, and non-negative safe-integer units.' });
  }
  const personnelId = input.personnelId.trim();
  if (!state.organization.personnel.some((person) => person.id === personnelId)) {
    return err({ code: 'personnel-not-found', message: 'The referenced personnel member does not exist.' });
  }
  if (monthIndex(input.effectiveAt) < monthIndex(state.time)) {
    return err({ code: 'capacity-in-past', message: 'Personnel availability cannot be changed for a past game month.' });
  }
  const baseCapacity = getBaseCapacity(state.organization, personnelId);
  if (input.capacityUnits > baseCapacity) {
    return err({ code: 'capacity-exceeds-base', message: 'Monthly availability cannot exceed the member base service capacity.' });
  }
  const existing = state.organization.personnelAvailabilityOverrides.find((item) =>
    item.personnelId === personnelId && item.year === input.effectiveAt.year && item.month === input.effectiveAt.month,
  );
  if (existing && Date.parse(occurredAt) < Date.parse(existing.updatedAt)) {
    return err({ code: 'capacity-update-time-reversed', message: 'A monthly availability update cannot move its recorded timestamp backwards.' });
  }
  const override = {
    personnelId,
    year: input.effectiveAt.year,
    month: input.effectiveAt.month,
    capacityUnits: input.capacityUnits,
    updatedAt: occurredAt,
  };
  const personnelAvailabilityOverrides = existing
    ? state.organization.personnelAvailabilityOverrides.map((item) => item === existing ? override : item)
    : [...state.organization.personnelAvailabilityOverrides, override];
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    organization: { ...state.organization, personnelAvailabilityOverrides },
  });
};
