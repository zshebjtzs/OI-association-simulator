import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import {
  completeNationalTraining,
  createNationalTeamCycle,
  recordIoiOutcome,
  recordWinterCamp,
  scheduleIoiDelegation,
  selectNationalTeam,
  setNationalTrainingTeam,
  type NationalTeamError,
} from '../../domain/national-team/engine';
import type { NationalTeamIoiAward, WinterCampAttendance } from '../../domain/national-team/types';

export type NationalTeamCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | NationalTeamError;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const isAttendanceArray = (value: unknown): value is WinterCampAttendance[] =>
  Array.isArray(value) && value.every((item) => isRecord(item) &&
    hasExactKeys(item, ['participantId', 'attendance']) &&
    typeof item.participantId === 'string' &&
    (item.attendance === 'attended' || item.attendance === 'absent'));

const isIoiResultArray = (value: unknown): value is { readonly participantId: string; readonly award: NationalTeamIoiAward }[] =>
  Array.isArray(value) && value.every((item) => isRecord(item) &&
    hasExactKeys(item, ['participantId', 'award']) &&
    typeof item.participantId === 'string' &&
    ['gold', 'silver', 'bronze', 'honorable-mention', 'no-award'].includes(String(item.award)));

export const executeNationalTeamCommand = (
  state: GameState,
  input: unknown,
): Result<GameState, NationalTeamCommandError> => {
  if (!isRecord(input) || typeof input.type !== 'string') {
    return err({ code: 'invalid-command', message: 'National-team command must be an object with a type.' });
  }

  if (input.type === 'national-team.create-cycle') {
    if (!hasExactKeys(input, ['type', 'id', 'noiContestInstanceId', 'occurredAt']) ||
        typeof input.id !== 'string' || typeof input.noiContestInstanceId !== 'string' ||
        typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'national-team.create-cycle requires id, noiContestInstanceId and occurredAt.' });
    }
    return createNationalTeamCycle(state, { id: input.id, noiContestInstanceId: input.noiContestInstanceId }, input.occurredAt);
  }

  if (input.type === 'national-team.set-training-team') {
    if (!hasExactKeys(input, ['type', 'cycleId', 'participantIds', 'occurredAt']) ||
        typeof input.cycleId !== 'string' || !isStringArray(input.participantIds) ||
        typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'national-team.set-training-team requires cycleId, participantIds and occurredAt.' });
    }
    return setNationalTrainingTeam(state, { cycleId: input.cycleId, participantIds: input.participantIds }, input.occurredAt);
  }

  if (input.type === 'national-team.record-winter-camp') {
    if (!hasExactKeys(input, ['type', 'cycleId', 'status', 'attendance', 'occurredAt']) ||
        typeof input.cycleId !== 'string' || (input.status !== 'completed' && input.status !== 'not-held') ||
        !isAttendanceArray(input.attendance) || typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'national-team.record-winter-camp requires cycleId, status, attendance and occurredAt.' });
    }
    return recordWinterCamp(state, {
      cycleId: input.cycleId, status: input.status, attendance: input.attendance,
    }, input.occurredAt);
  }

  if (input.type === 'national-team.complete-training') {
    if (!hasExactKeys(input, ['type', 'cycleId', 'participantIds', 'occurredAt']) ||
        typeof input.cycleId !== 'string' || !isStringArray(input.participantIds) ||
        typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'national-team.complete-training requires cycleId, participantIds and occurredAt.' });
    }
    return completeNationalTraining(state, { cycleId: input.cycleId, participantIds: input.participantIds }, input.occurredAt);
  }

  if (input.type === 'national-team.select-final-team') {
    if (!hasExactKeys(input, ['type', 'cycleId', 'participantIds', 'occurredAt']) ||
        typeof input.cycleId !== 'string' || !isStringArray(input.participantIds) ||
        typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'national-team.select-final-team requires cycleId, participantIds and occurredAt.' });
    }
    return selectNationalTeam(state, { cycleId: input.cycleId, participantIds: input.participantIds }, input.occurredAt);
  }

  if (input.type === 'national-team.schedule-ioi') {
    if (!hasExactKeys(input, ['type', 'cycleId', 'month', 'occurredAt']) ||
        typeof input.cycleId !== 'string' || typeof input.month !== 'number' ||
        typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'national-team.schedule-ioi requires cycleId, month and occurredAt.' });
    }
    return scheduleIoiDelegation(state, { cycleId: input.cycleId, month: input.month }, input.occurredAt);
  }

  if (input.type === 'national-team.record-ioi') {
    if (!hasExactKeys(input, ['type', 'cycleId', 'status', 'results', 'occurredAt']) ||
        typeof input.cycleId !== 'string' || (input.status !== 'completed' && input.status !== 'not-held') ||
        !isIoiResultArray(input.results) || typeof input.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'national-team.record-ioi requires cycleId, status, results and occurredAt.' });
    }
    return recordIoiOutcome(state, {
      cycleId: input.cycleId, status: input.status, results: input.results,
    }, input.occurredAt);
  }

  return err({ code: 'invalid-command', message: `Unknown national-team command: ${String(input.type)}` });
};
