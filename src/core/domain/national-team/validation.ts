import type { GameState } from '../game-state';
import type { NationalTeamCycle, NationalTeamState } from './types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};

const isDenseArray = (value: unknown): value is unknown[] =>
  Array.isArray(value) &&
  Reflect.ownKeys(value).length === value.length + 1 &&
  Object.keys(value).length === value.length &&
  Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(Boolean);

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;

const isGameTime = (value: unknown): value is { readonly year: number; readonly month: number } =>
  isRecord(value) && hasExactKeys(value, ['year', 'month']) &&
  Number.isSafeInteger(value.year) && Number(value.year) >= 1 &&
  Number.isSafeInteger(value.month) && Number(value.month) >= 1 && Number(value.month) <= 12;

const isUniqueStringArray = (value: unknown): value is string[] =>
  isDenseArray(value) && value.every((item) => typeof item === 'string' && item.trim().length > 0) &&
  new Set(value).size === value.length;

const isCycle = (value: unknown): value is NationalTeamCycle => {
  if (!isRecord(value) ||
      !hasExactKeys(value, ['id', 'seasonStartYear', 'noiContestInstanceId', 'noiReportId', 'trainingTeam', 'winterCamp', 'training', 'nationalTeam', 'ioi']) ||
      typeof value.id !== 'string' || value.id.trim().length === 0 ||
      !Number.isSafeInteger(value.seasonStartYear) || Number(value.seasonStartYear) < 1 ||
      typeof value.noiContestInstanceId !== 'string' || value.noiContestInstanceId.trim().length === 0 ||
      typeof value.noiReportId !== 'string' || value.noiReportId.trim().length === 0 ||
      !isRecord(value.trainingTeam) || !hasExactKeys(value.trainingTeam, ['members', 'selectedAt']) ||
      !isDenseArray(value.trainingTeam.members) ||
      (value.trainingTeam.selectedAt !== null && !isIsoTimestamp(value.trainingTeam.selectedAt)) ||
      !isRecord(value.winterCamp) || !hasExactKeys(value.winterCamp, ['scheduledAt', 'status', 'attendance', 'recordedAt']) ||
      !isGameTime(value.winterCamp.scheduledAt) ||
      value.winterCamp.scheduledAt.year !== Number(value.seasonStartYear) + 1 || value.winterCamp.scheduledAt.month !== 1 ||
      !['not-recorded', 'completed', 'not-held'].includes(String(value.winterCamp.status)) ||
      !isDenseArray(value.winterCamp.attendance) ||
      (value.winterCamp.recordedAt !== null && !isIsoTimestamp(value.winterCamp.recordedAt)) ||
      !isRecord(value.training) || !hasExactKeys(value.training, ['participantIds', 'completedAt']) ||
      !isUniqueStringArray(value.training.participantIds) ||
      (value.training.completedAt !== null && !isIsoTimestamp(value.training.completedAt)) ||
      !isRecord(value.nationalTeam) || !hasExactKeys(value.nationalTeam, ['participantIds', 'selectedAt']) ||
      !isUniqueStringArray(value.nationalTeam.participantIds) ||
      (value.nationalTeam.selectedAt !== null && !isIsoTimestamp(value.nationalTeam.selectedAt)) ||
      !isRecord(value.ioi) || !hasExactKeys(value.ioi, ['scheduledAt', 'participantIds', 'status', 'results', 'recordedAt']) ||
      (value.ioi.scheduledAt !== null && (!isGameTime(value.ioi.scheduledAt) ||
        value.ioi.scheduledAt.year !== Number(value.seasonStartYear) + 1 ||
        value.ioi.scheduledAt.month < 6 || value.ioi.scheduledAt.month > 8)) ||
      !isUniqueStringArray(value.ioi.participantIds) ||
      !['not-scheduled', 'planned', 'completed', 'not-held'].includes(String(value.ioi.status)) ||
      !isDenseArray(value.ioi.results) ||
      (value.ioi.recordedAt !== null && !isIsoTimestamp(value.ioi.recordedAt))) return false;

  const cycle = value as unknown as NationalTeamCycle;
  if (cycle.trainingTeam.members.some((member) => !isRecord(member) ||
        !hasExactKeys(member, ['participantId', 'noiRegistrationId', 'noiResultId']) ||
        typeof member.participantId !== 'string' || member.participantId.trim().length === 0 ||
        typeof member.noiRegistrationId !== 'string' || member.noiRegistrationId.trim().length === 0 ||
        typeof member.noiResultId !== 'string' || member.noiResultId.trim().length === 0) ||
      new Set(cycle.trainingTeam.members.map((member) => member.participantId)).size !== cycle.trainingTeam.members.length ||
      (cycle.trainingTeam.selectedAt === null && cycle.trainingTeam.members.length !== 0) ||
      (cycle.trainingTeam.selectedAt !== null && cycle.trainingTeam.members.length === 0)) return false;

  if (cycle.winterCamp.attendance.some((item) => !isRecord(item) ||
        !hasExactKeys(item, ['participantId', 'attendance']) ||
        typeof item.participantId !== 'string' || item.participantId.trim().length === 0 ||
        !['attended', 'absent'].includes(String(item.attendance))) ||
      new Set(cycle.winterCamp.attendance.map((item) => item.participantId)).size !== cycle.winterCamp.attendance.length) return false;

  if (cycle.winterCamp.status === 'not-recorded') {
    if (cycle.winterCamp.recordedAt !== null || cycle.winterCamp.attendance.length !== 0) return false;
  } else if (cycle.winterCamp.recordedAt === null ||
      (cycle.winterCamp.status === 'not-held' && cycle.winterCamp.attendance.length !== 0) ||
      (cycle.winterCamp.status === 'completed' &&
        (cycle.trainingTeam.selectedAt === null ||
          cycle.winterCamp.attendance.length !== cycle.trainingTeam.members.length ||
          cycle.trainingTeam.members.some((member) => !cycle.winterCamp.attendance.some((item) => item.participantId === member.participantId))))) {
    return false;
  }

  const attended = cycle.winterCamp.attendance.filter((item) => item.attendance === 'attended').map((item) => item.participantId);
  if (cycle.training.participantIds.some((id) => !attended.includes(id)) ||
      (cycle.training.completedAt === null && cycle.training.participantIds.length > 0) ||
      (cycle.training.completedAt !== null && (cycle.winterCamp.status !== 'completed' || cycle.training.participantIds.length === 0 ||
        Date.parse(cycle.training.completedAt) < Date.parse(cycle.winterCamp.recordedAt ?? '')))) return false;

  if (cycle.nationalTeam.participantIds.some((id) => !cycle.training.participantIds.includes(id)) ||
      (cycle.nationalTeam.selectedAt === null && cycle.nationalTeam.participantIds.length > 0) ||
      (cycle.nationalTeam.selectedAt !== null && (cycle.training.completedAt === null ||
        cycle.nationalTeam.participantIds.length === 0 ||
        Date.parse(cycle.nationalTeam.selectedAt) < Date.parse(cycle.training.completedAt)))) return false;

  if (cycle.ioi.status === 'not-scheduled') {
    if (cycle.ioi.scheduledAt !== null || cycle.ioi.recordedAt !== null || cycle.ioi.participantIds.length !== 0 || cycle.ioi.results.length !== 0) return false;
  } else if (cycle.ioi.scheduledAt === null || cycle.nationalTeam.selectedAt === null ||
      cycle.ioi.participantIds.length !== cycle.nationalTeam.participantIds.length ||
      cycle.nationalTeam.participantIds.some((id) => !cycle.ioi.participantIds.includes(id))) return false;

  if (cycle.ioi.status === 'planned') {
    if (cycle.ioi.recordedAt !== null || cycle.ioi.results.length !== 0) return false;
  } else if (cycle.ioi.status === 'completed') {
    if (cycle.ioi.recordedAt === null || cycle.nationalTeam.selectedAt === null ||
        Date.parse(cycle.ioi.recordedAt) < Date.parse(cycle.nationalTeam.selectedAt) ||
        cycle.ioi.results.length !== cycle.ioi.participantIds.length ||
        cycle.ioi.participantIds.some((id) => !cycle.ioi.results.some((result) => result.participantId === id))) return false;
  } else if (cycle.ioi.status === 'not-held') {
    if (cycle.ioi.recordedAt === null || cycle.nationalTeam.selectedAt === null ||
        Date.parse(cycle.ioi.recordedAt) < Date.parse(cycle.nationalTeam.selectedAt) || cycle.ioi.results.length !== 0) return false;
  }

  return cycle.ioi.results.every((result) => isRecord(result) &&
    hasExactKeys(result, ['participantId', 'award']) &&
    cycle.ioi.participantIds.includes(result.participantId) &&
    ['gold', 'silver', 'bronze', 'honorable-mention', 'no-award'].includes(String(result.award))) &&
    new Set(cycle.ioi.results.map((result) => result.participantId)).size === cycle.ioi.results.length;
};

export const isValidNationalTeamState = (value: unknown): value is NationalTeamState =>
  isRecord(value) && hasExactKeys(value, ['cycles']) && isDenseArray(value.cycles) &&
  value.cycles.every(isCycle) &&
  new Set(value.cycles.map((cycle) => cycle.id)).size === value.cycles.length &&
  new Set(value.cycles.map((cycle) => cycle.seasonStartYear)).size === value.cycles.length;

export const hasConsistentNationalTeamState = (state: GameState): boolean =>
  state.nationalTeam.cycles.every((cycle) => {
    const noi = state.contests.instances.find((item) => item.id === cycle.noiContestInstanceId);
    const report = state.contests.reports.find((item) => item.id === cycle.noiReportId);
    if (!noi || !report || noi.definitionId !== 'noi' || noi.seasonStartYear !== cycle.seasonStartYear - 1 ||
        noi.status !== 'completed' && noi.status !== 'degraded' ||
        noi.resultReportId !== report.id || report.contestInstanceId !== noi.id ||
        Date.parse(cycle.trainingTeam.selectedAt ?? report.generatedAt) < Date.parse(report.generatedAt)) return false;

    for (const member of cycle.trainingTeam.members) {
      const participant = state.participants.participants.find((item) => item.id === member.participantId);
      const registration = state.participants.registrations.find((item) => item.id === member.noiRegistrationId);
      const result = state.participants.results.find((item) => item.id === member.noiResultId);
      if (!participant || !registration || !result ||
          participant.schoolStage !== 'senior-high' ||
          registration.participantId !== participant.id || registration.contestInstanceId !== noi.id ||
          registration.competitionStage !== 'noi' || registration.seasonStartYear !== noi.seasonStartYear ||
          registration.participationType !== 'formal' || registration.schoolStageAtRegistration !== 'senior-high' ||
          result.participantId !== participant.id || result.registrationId !== registration.id ||
          result.contestInstanceId !== noi.id || result.competitionStage !== 'noi' ||
          result.seasonStartYear !== noi.seasonStartYear || result.schoolStageAtTime !== 'senior-high' ||
          result.participationType !== 'formal' || result.outcome !== 'participated') return false;
    }

    return cycle.winterCamp.attendance.every((item) => cycle.trainingTeam.members.some((member) => member.participantId === item.participantId)) &&
      cycle.training.participantIds.every((id) => cycle.trainingTeam.members.some((member) => member.participantId === id)) &&
      cycle.nationalTeam.participantIds.every((id) => cycle.training.participantIds.includes(id)) &&
      cycle.ioi.participantIds.length === cycle.nationalTeam.participantIds.length &&
      cycle.nationalTeam.participantIds.every((id) => cycle.ioi.participantIds.includes(id)) &&
      cycle.ioi.results.every((result) => cycle.ioi.participantIds.includes(result.participantId));
  });
