import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import type { ContestPersonnelRole } from '../organization/types';
import { getPersonnelCapacityForMonth, getPersonnelStaffingLoadForMonth } from '../organization/personnel-capacity';

export interface AssignPersonnelInput {
  readonly contestInstanceId: string;
  readonly personnelId: string;
  readonly role: ContestPersonnelRole;
  readonly units: number;
  readonly examSiteId?: string | null;
}

export interface RemovePersonnelAssignmentInput {
  readonly contestInstanceId: string;
  readonly personnelId: string;
  readonly role: ContestPersonnelRole;
  readonly examSiteId?: string | null;
}

export type ContestStaffingError =
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'invalid-timestamp'; readonly message: string }
  | { readonly code: 'invalid-assignment'; readonly message: string }
  | { readonly code: 'contest-not-found'; readonly message: string }
  | { readonly code: 'contest-not-planned'; readonly message: string }
  | { readonly code: 'personnel-not-found'; readonly message: string }
  | { readonly code: 'role-not-qualified'; readonly message: string }
  | { readonly code: 'staffing-capacity-exceeded'; readonly message: string }
  | { readonly code: 'assignment-not-found'; readonly message: string }
  | { readonly code: 'site-assignment-not-found'; readonly message: string };

const isIsoTimestamp = (value: string): boolean =>
  !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;

export const assignPersonnelToContest = (
  state: GameState,
  input: AssignPersonnelInput,
  occurredAt: string,
): Result<GameState, ContestStaffingError> => {
  if (state.timeline.phase !== 'free') return err({ code: 'time-not-free', message: 'Contest staffing can only be changed during free management.' });
  if (!isIsoTimestamp(occurredAt)) return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  if (typeof input.contestInstanceId !== 'string' || input.contestInstanceId.trim().length === 0 ||
      typeof input.personnelId !== 'string' || input.personnelId.trim().length === 0 ||
      !Number.isSafeInteger(input.units) || input.units <= 0) {
    return err({ code: 'invalid-assignment', message: 'A staffing assignment requires contest, personnel, and positive safe-integer units.' });
  }
  const instance = state.contests.instances.find((item) => item.id === input.contestInstanceId);
  if (!instance) return err({ code: 'contest-not-found', message: 'The referenced contest instance does not exist.' });
  if (instance.status !== 'planned') return err({ code: 'contest-not-planned', message: 'Only planned contests can receive staffing assignments.' });
  const examSiteId = input.examSiteId ?? null;
  if (examSiteId !== null && (typeof examSiteId !== 'string' || !state.resources.regional.contestAssignments.some((item) => item.contestInstanceId === instance.id && item.examSiteId === examSiteId))) {
    return err({ code: 'site-assignment-not-found', message: 'The staffing assignment must reference an exam site already assigned to this contest.' });
  }
  if (!state.organization.personnel.some((person) => person.id === input.personnelId)) {
    return err({ code: 'personnel-not-found', message: 'The referenced personnel member does not exist.' });
  }
  const profile = state.organization.personnelContestRoleProfiles.find((item) => item.personnelId === input.personnelId);
  if (!profile?.roles.includes(input.role)) return err({ code: 'role-not-qualified', message: 'The personnel member is not qualified for the requested contest role.' });

  const previous = instance.staffingAssignments.find((item) => item.personnelId === input.personnelId && item.role === input.role && item.examSiteId === examSiteId);
  const otherLoad = getPersonnelStaffingLoadForMonth(state.contests, input.personnelId, instance.scheduledAt) - (previous?.units ?? 0);
  const capacity = getPersonnelCapacityForMonth(state.organization, instance.scheduledAt).members
    .find((item) => item.personnelId === input.personnelId)?.capacityUnits ?? 0;
  if (otherLoad + input.units > capacity) {
    return err({ code: 'staffing-capacity-exceeded', message: 'The assignment would exceed this member’s monthly contest-service capacity.' });
  }

  const assignment = { personnelId: input.personnelId, examSiteId, role: input.role, units: input.units, assignedAt: occurredAt };
  const staffingAssignments = previous
    ? instance.staffingAssignments.map((item) => item === previous ? assignment : item)
    : [...instance.staffingAssignments, assignment];
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    contests: {
      ...state.contests,
      instances: state.contests.instances.map((item) => item.id === instance.id ? { ...item, staffingAssignments } : item),
    },
  });
};

export const removePersonnelAssignmentFromContest = (
  state: GameState,
  input: RemovePersonnelAssignmentInput,
  occurredAt: string,
): Result<GameState, ContestStaffingError> => {
  if (state.timeline.phase !== 'free') return err({ code: 'time-not-free', message: 'Contest staffing can only be changed during free management.' });
  if (!isIsoTimestamp(occurredAt)) return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  const instance = state.contests.instances.find((item) => item.id === input.contestInstanceId);
  if (!instance) return err({ code: 'contest-not-found', message: 'The referenced contest instance does not exist.' });
  if (instance.status !== 'planned') return err({ code: 'contest-not-planned', message: 'Only planned contests can change staffing assignments.' });
  const examSiteId = input.examSiteId ?? null;
  const assignment = instance.staffingAssignments.find((item) => item.personnelId === input.personnelId && item.role === input.role && item.examSiteId === examSiteId);
  if (!assignment) return err({ code: 'assignment-not-found', message: 'The requested staffing assignment does not exist.' });
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    contests: {
      ...state.contests,
      instances: state.contests.instances.map((item) => item.id === instance.id
        ? { ...item, staffingAssignments: item.staffingAssignments.filter((item) => item !== assignment) }
        : item),
    },
  });
};
