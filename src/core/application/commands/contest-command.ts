import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import { createContestInstance } from '../../domain/contest/engine';
import { assignPersonnelToContest, removePersonnelAssignmentFromContest, type ContestStaffingError } from '../../domain/contest/staffing';
import type { ContestInstanceInput } from '../../domain/contest/types';
import type { ContestError } from '../../domain/contest/engine';
import type { ContestPersonnelRole } from '../../domain/organization/types';
import { isValidContestDefinition, isValidContestDemandRules } from '../../domain/contest/validation';
import { noipContestDefinition } from '../../../data/competitions/noip';
import { cspContestDefinitions } from '../../../data/competitions/csp';
import { createProvincialSelectionContestDefinition } from '../../../data/competitions/provincial-selection';
import { noiContestDefinition, noiSummerCampContestDefinition } from '../../../data/competitions/noi';

export type ContestCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | ContestError
  | ContestStaffingError;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};

export const executeContestCommand = (
  state: GameState,
  input: unknown,
): Result<GameState, ContestCommandError> => {
  if (!isRecord(input) || typeof input.type !== 'string') {
    return err({ code: 'invalid-command', message: 'Contest command must be an object with a type.' });
  }
  if (input.type === 'contest.assign-personnel') {
    if (!(hasExactKeys(input, ['type', 'contestInstanceId', 'personnelId', 'role', 'units', 'occurredAt']) ||
          hasExactKeys(input, ['type', 'contestInstanceId', 'personnelId', 'role', 'units', 'examSiteId', 'occurredAt'])) ||
        typeof input.contestInstanceId !== 'string' || typeof input.personnelId !== 'string' ||
        typeof input.role !== 'string' || typeof input.units !== 'number' || typeof input.occurredAt !== 'string' ||
        (Object.hasOwn(input, 'examSiteId') && input.examSiteId !== null && typeof input.examSiteId !== 'string')) {
      return err({ code: 'invalid-command', message: 'contest.assign-personnel requires contestInstanceId, personnelId, role, units, and occurredAt.' });
    }
    return assignPersonnelToContest(state, {
      contestInstanceId: input.contestInstanceId,
      personnelId: input.personnelId,
      role: input.role as ContestPersonnelRole,
      units: input.units,
      examSiteId: input.examSiteId as string | null | undefined,
    }, input.occurredAt);
  }
  if (input.type === 'contest.remove-personnel-assignment') {
    if (!(hasExactKeys(input, ['type', 'contestInstanceId', 'personnelId', 'role', 'occurredAt']) ||
          hasExactKeys(input, ['type', 'contestInstanceId', 'personnelId', 'role', 'examSiteId', 'occurredAt'])) ||
        typeof input.contestInstanceId !== 'string' || typeof input.personnelId !== 'string' ||
        typeof input.role !== 'string' || typeof input.occurredAt !== 'string' ||
        (Object.hasOwn(input, 'examSiteId') && input.examSiteId !== null && typeof input.examSiteId !== 'string')) {
      return err({ code: 'invalid-command', message: 'contest.remove-personnel-assignment requires contestInstanceId, personnelId, role, and occurredAt.' });
    }
    return removePersonnelAssignmentFromContest(state, {
      contestInstanceId: input.contestInstanceId,
      personnelId: input.personnelId,
      role: input.role as ContestPersonnelRole,
      examSiteId: input.examSiteId as string | null | undefined,
    }, input.occurredAt);
  }
  if (input.type !== 'contest.create-instance' ||
      typeof input.definitionId !== 'string' ||
      typeof input.occurredAt !== 'string' ||
      !isRecord(input.instance) ||
      !(hasExactKeys(input.instance, ['id', 'seasonStartYear', 'problemSettingProjectId']) ||
        hasExactKeys(input.instance, ['id', 'seasonStartYear', 'problemSettingProjectId', 'demandRules'])) ||
      typeof input.instance.id !== 'string' ||
      typeof input.instance.seasonStartYear !== 'number' ||
      !Number.isSafeInteger(input.instance.seasonStartYear) ||
      typeof input.instance.problemSettingProjectId !== 'string') {
    return err({ code: 'invalid-command', message: 'contest.create-instance requires a definition ID, instance details, and occurredAt.' });
  }
  const staticDefinition = [noipContestDefinition, noiContestDefinition, noiSummerCampContestDefinition, ...cspContestDefinitions].find((item) => item.id === input.definitionId);
  const provinceId = input.definitionId.startsWith('provincial-selection-')
    ? input.definitionId.slice('provincial-selection-'.length)
    : null;
  const province = provinceId === null ? null : state.resources.regional.provinces.find((item) => item.id === provinceId && item.status === 'active');
  const definition = staticDefinition ?? (province ? createProvincialSelectionContestDefinition(province.id, province.name) : undefined);
  if (!definition || !isValidContestDefinition(definition)) {
    return err({ code: 'invalid-command', message: `Contest definition "${input.definitionId}" is not registered.` });
  }
  const hasDemandRules = Object.hasOwn(input.instance, 'demandRules');
  const requiresDemandRules = definition.id.startsWith('csp-') || definition.id.startsWith('provincial-selection-') || definition.id === 'noi' || definition.id === 'noi-summer-camp';
  if ((requiresDemandRules && (!hasDemandRules || !isValidContestDemandRules(input.instance.demandRules))) ||
      (!requiresDemandRules && hasDemandRules)) {
    return err({ code: 'invalid-command', message: 'CSP, provincial-selection, NOI and NOI summer-camp instances require an explicit valid demand forecast; other contest definitions do not accept overrides.' });
  }
  return createContestInstance(state, definition, input.instance as unknown as ContestInstanceInput, input.occurredAt);
};
