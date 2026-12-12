import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import type { GameTime } from '../shared/game-time';
import type { NationalTeamCycle, NationalTeamIoiAward, WinterCampAttendance } from './types';

export type NationalTeamError =
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'invalid-input'; readonly message: string }
  | { readonly code: 'noi-not-ready'; readonly message: string }
  | { readonly code: 'cycle-exists'; readonly message: string }
  | { readonly code: 'cycle-not-found'; readonly message: string }
  | { readonly code: 'invalid-candidate'; readonly message: string }
  | { readonly code: 'stage-not-ready'; readonly message: string }
  | { readonly code: 'duplicate-record'; readonly message: string }
  | { readonly code: 'invalid-schedule'; readonly message: string };

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;

const uniqueIds = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.length > 0 &&
  value.every((item) => typeof item === 'string' && item.trim().length > 0) &&
  new Set(value).size === value.length;

const isFree = (state: GameState): boolean => state.timeline.phase === 'free';

const withCycle = (
  state: GameState,
  cycle: NationalTeamCycle,
  occurredAt: string,
): GameState => ({
  ...state,
  meta: { ...state.meta, updatedAt: occurredAt },
  nationalTeam: {
    ...state.nationalTeam,
    cycles: [...state.nationalTeam.cycles.filter((item) => item.id !== cycle.id), cycle],
  },
});

export const createNationalTeamCycle = (
  state: GameState,
  input: { readonly id: string; readonly noiContestInstanceId: string },
  occurredAt: string,
): Result<GameState, NationalTeamError> => {
  if (!isFree(state)) return err({ code: 'time-not-free', message: '国家队体系只能在自由经营阶段维护。' });
  if (!input || typeof input.id !== 'string' || input.id.trim().length === 0 ||
      typeof input.noiContestInstanceId !== 'string' || input.noiContestInstanceId.trim().length === 0 ||
      !isIsoTimestamp(occurredAt)) return err({ code: 'invalid-input', message: '国家队周期参数无效。' });
  const noi = state.contests.instances.find((item) => item.id === input.noiContestInstanceId.trim());
  if (!noi || noi.definitionId !== 'noi' || (noi.status !== 'completed' && noi.status !== 'degraded') || !noi.resultReportId) {
    return err({ code: 'noi-not-ready', message: '必须先完成同赛季 NOI 正式赛并生成赛后报告。' });
  }
  const report = state.contests.reports.find((item) => item.id === noi.resultReportId);
  if (!report || report.contestInstanceId !== noi.id || Date.parse(occurredAt) < Date.parse(report.generatedAt)) {
    return err({ code: 'noi-not-ready', message: 'NOI 正式赛缺少匹配的赛后报告。' });
  }
  if (state.nationalTeam.cycles.some((item) => item.seasonStartYear === noi.seasonStartYear || item.id === input.id.trim())) {
    return err({ code: 'cycle-exists', message: '该 OI 赛季已建立国家队培养周期，或周期 ID 已使用。' });
  }
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    nationalTeam: {
      ...state.nationalTeam,
      cycles: [...state.nationalTeam.cycles, {
        id: input.id.trim(),
        seasonStartYear: noi.seasonStartYear + 1,
        noiContestInstanceId: noi.id,
        noiReportId: report.id,
        trainingTeam: { members: [], selectedAt: null },
        winterCamp: { scheduledAt: { year: noi.seasonStartYear + 2, month: 1 }, status: 'not-recorded', attendance: [], recordedAt: null },
        training: { participantIds: [], completedAt: null },
        nationalTeam: { participantIds: [], selectedAt: null },
        ioi: { scheduledAt: null, status: 'not-scheduled', results: [], recordedAt: null },
      }],
    },
  });
};

export const setNationalTrainingTeam = (
  state: GameState,
  input: { readonly cycleId: string; readonly participantIds: readonly string[] },
  occurredAt: string,
): Result<GameState, NationalTeamError> => {
  if (!isFree(state)) return err({ code: 'time-not-free', message: '国家集训队名单只能在自由经营阶段维护。' });
  if (!input || typeof input.cycleId !== 'string' || input.cycleId.trim().length === 0 ||
      !uniqueIds(input.participantIds) || !isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-input', message: '国家集训队名单必须包含不重复的选手 ID。' });
  }
  const cycle = state.nationalTeam.cycles.find((item) => item.id === input.cycleId.trim());
  if (!cycle) return err({ code: 'cycle-not-found', message: '国家队培养周期不存在。' });
  if (cycle.trainingTeam.selectedAt !== null || cycle.winterCamp.status !== 'not-recorded' ||
      state.time.year > cycle.winterCamp.scheduledAt.year ||
      (state.time.year === cycle.winterCamp.scheduledAt.year && state.time.month > 1)) {
    return err({ code: 'duplicate-record', message: '国家集训队名单已确认，或冬令营已经开始记录。' });
  }
  const members = input.participantIds.map((participantId) => {
    const registration = state.participants.registrations.find((item) =>
      item.participantId === participantId && item.contestInstanceId === cycle.noiContestInstanceId &&
      item.competitionStage === 'noi' && item.participationType === 'formal' &&
      item.schoolStageAtRegistration === 'senior-high');
    const result = state.participants.results.find((item) =>
      item.participantId === participantId && item.contestInstanceId === cycle.noiContestInstanceId &&
      item.registrationId === registration?.id && item.competitionStage === 'noi' &&
      item.participationType === 'formal' && item.schoolStageAtTime === 'senior-high' &&
      item.outcome === 'participated');
    const participant = state.participants.participants.find((item) => item.id === participantId);
    if (!registration || !result || !participant || participant.schoolStage !== 'senior-high') return null;
    return { participantId, noiRegistrationId: registration.id, noiResultId: result.id };
  });
  if (members.some((item) => item === null)) {
    return err({ code: 'invalid-candidate', message: '集训队成员必须是本周期 NOI 正式报名且已录入参赛结果的高中选手。' });
  }
  const report = state.contests.reports.find((item) => item.id === cycle.noiReportId);
  if (!report || Date.parse(occurredAt) < Date.parse(report.generatedAt)) {
    return err({ code: 'stage-not-ready', message: '集训队名单不能早于 NOI 赛后报告。' });
  }
  return ok(withCycle(state, {
    ...cycle,
    trainingTeam: { members: members as NonNullable<(typeof members)[number]>[], selectedAt: occurredAt },
  }, occurredAt));
};

export const recordWinterCamp = (
  state: GameState,
  input: { readonly cycleId: string; readonly status: 'completed' | 'not-held'; readonly attendance?: readonly WinterCampAttendance[] },
  occurredAt: string,
): Result<GameState, NationalTeamError> => {
  if (!isFree(state)) return err({ code: 'time-not-free', message: '冬令营结果只能在自由经营阶段记录。' });
  if (!input || typeof input.cycleId !== 'string' || input.cycleId.trim().length === 0 ||
      (input.status !== 'completed' && input.status !== 'not-held') ||
      !isIsoTimestamp(occurredAt) || !Array.isArray(input.attendance)) {
    return err({ code: 'invalid-input', message: '冬令营记录参数无效。' });
  }
  const cycle = state.nationalTeam.cycles.find((item) => item.id === input.cycleId.trim());
  if (!cycle) return err({ code: 'cycle-not-found', message: '国家队培养周期不存在。' });
  if (cycle.trainingTeam.selectedAt === null || cycle.winterCamp.status !== 'not-recorded') {
    return err({ code: 'stage-not-ready', message: '必须先确认国家集训队名单，且冬令营尚未记录。' });
  }
  if (state.time.year !== cycle.winterCamp.scheduledAt.year || state.time.month !== 1 ||
      new Date(occurredAt).getUTCFullYear() !== cycle.winterCamp.scheduledAt.year ||
      new Date(occurredAt).getUTCMonth() !== 0 ||
      Date.parse(occurredAt) < Date.parse(cycle.trainingTeam.selectedAt)) {
    return err({ code: 'invalid-schedule', message: 'WC 只能在赛季次年 1 月记录。' });
  }
  const attendance = input.attendance ?? [];
  if (attendance.some((item) => !item || typeof item.participantId !== 'string' || item.participantId.trim().length === 0 ||
      (item.attendance !== 'attended' && item.attendance !== 'absent'))) {
    return err({ code: 'invalid-input', message: '冬令营出席记录包含无效成员或状态。' });
  }
  if (input.status === 'not-held' && attendance.length !== 0) {
    return err({ code: 'invalid-input', message: '未举办的冬令营不能记录出席名单。' });
  }
  if (input.status === 'completed') {
    const ids = attendance.map((item) => item.participantId);
    if (ids.length !== cycle.trainingTeam.members.length ||
        new Set(ids).size !== ids.length ||
        cycle.trainingTeam.members.some((member) => !ids.includes(member.participantId)) ||
        attendance.some((item) => item.attendance !== 'attended' && item.attendance !== 'absent')) {
      return err({ code: 'invalid-input', message: '冬令营必须逐一记录全部集训队成员的出席情况。' });
    }
  }
  return ok(withCycle(state, {
    ...cycle,
    winterCamp: { ...cycle.winterCamp, status: input.status, attendance, recordedAt: occurredAt },
  }, occurredAt));
};

export const completeNationalTraining = (
  state: GameState,
  input: { readonly cycleId: string; readonly participantIds: readonly string[] },
  occurredAt: string,
): Result<GameState, NationalTeamError> => {
  if (!isFree(state)) return err({ code: 'time-not-free', message: '国家队训练记录只能在自由经营阶段维护。' });
  if (!input || typeof input.cycleId !== 'string' || input.cycleId.trim().length === 0 ||
      !uniqueIds(input.participantIds) || !isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-input', message: '训练完成名单必须包含不重复的选手 ID。' });
  }
  const cycle = state.nationalTeam.cycles.find((item) => item.id === input.cycleId.trim());
  if (!cycle) return err({ code: 'cycle-not-found', message: '国家队培养周期不存在。' });
  if (cycle.winterCamp.status !== 'completed' || cycle.training.completedAt !== null ||
      state.time.year !== cycle.seasonStartYear + 1 || state.time.month < 2 || state.time.month > 8 ||
      Date.parse(occurredAt) < Date.parse(cycle.winterCamp.recordedAt ?? '')) {
    return err({ code: 'stage-not-ready', message: '训练阶段必须在冬令营完成后记录，且不能重复完成。' });
  }
  const attended = cycle.winterCamp.attendance.filter((item) => item.attendance === 'attended').map((item) => item.participantId);
  if (input.participantIds.some((id) => !attended.includes(id))) {
    return err({ code: 'invalid-candidate', message: '只有实际参加 WC 的集训队成员可以进入后续训练完成名单。' });
  }
  return ok(withCycle(state, {
    ...cycle,
    training: { participantIds: [...input.participantIds], completedAt: occurredAt },
  }, occurredAt));
};

export const selectNationalTeam = (
  state: GameState,
  input: { readonly cycleId: string; readonly participantIds: readonly string[] },
  occurredAt: string,
): Result<GameState, NationalTeamError> => {
  if (!isFree(state)) return err({ code: 'time-not-free', message: '国家队名单只能在自由经营阶段确认。' });
  if (!input || typeof input.cycleId !== 'string' || input.cycleId.trim().length === 0 ||
      !uniqueIds(input.participantIds) || !isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-input', message: '国家队名单必须包含不重复的选手 ID。' });
  }
  const cycle = state.nationalTeam.cycles.find((item) => item.id === input.cycleId.trim());
  if (!cycle) return err({ code: 'cycle-not-found', message: '国家队培养周期不存在。' });
  if (cycle.training.completedAt === null || cycle.nationalTeam.selectedAt !== null ||
      state.time.year !== cycle.seasonStartYear + 1 || state.time.month < 2 || state.time.month > 8 ||
      Date.parse(occurredAt) < Date.parse(cycle.training.completedAt)) {
    return err({ code: 'stage-not-ready', message: '国家队选拔必须在训练阶段完成后进行，且不能重复选拔。' });
  }
  if (input.participantIds.some((id) => !cycle.training.participantIds.includes(id))) {
    return err({ code: 'invalid-candidate', message: '最终国家队成员必须来自完成训练的集训队成员。' });
  }
  return ok(withCycle(state, {
    ...cycle,
    nationalTeam: { participantIds: [...input.participantIds], selectedAt: occurredAt },
  }, occurredAt));
};

export const scheduleIoiDelegation = (
  state: GameState,
  input: { readonly cycleId: string; readonly month: number },
  occurredAt: string,
): Result<GameState, NationalTeamError> => {
  if (!isFree(state)) return err({ code: 'time-not-free', message: 'IOI 派队只能在自由经营阶段安排。' });
  if (!input || typeof input.cycleId !== 'string' || input.cycleId.trim().length === 0 ||
      !Number.isSafeInteger(input.month) || input.month < 6 || input.month > 8 || !isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-input', message: 'IOI 比赛月份必须位于赛季次年 6—8 月。' });
  }
  const cycle = state.nationalTeam.cycles.find((item) => item.id === input.cycleId.trim());
  if (!cycle) return err({ code: 'cycle-not-found', message: '国家队培养周期不存在。' });
  if (cycle.nationalTeam.selectedAt === null || cycle.ioi.status !== 'not-scheduled') {
    return err({ code: 'stage-not-ready', message: '必须先完成国家队选拔，且 IOI 尚未安排。' });
  }
  const scheduledAt: GameTime = { year: cycle.seasonStartYear + 1, month: input.month };
  const currentIndex = state.time.year * 12 + state.time.month;
  const scheduledIndex = scheduledAt.year * 12 + scheduledAt.month;
  if (currentIndex >= scheduledIndex || Date.parse(occurredAt) < Date.parse(cycle.nationalTeam.selectedAt)) {
    return err({ code: 'invalid-schedule', message: 'IOI 派队必须在所选比赛月份开始前完成。' });
  }
  return ok(withCycle(state, {
    ...cycle,
    ioi: { scheduledAt, status: 'planned', results: [], recordedAt: null },
  }, occurredAt));
};

export const recordIoiOutcome = (
  state: GameState,
  input: { readonly cycleId: string; readonly status: 'completed' | 'not-held'; readonly results?: readonly { readonly participantId: string; readonly award: NationalTeamIoiAward }[] },
  occurredAt: string,
): Result<GameState, NationalTeamError> => {
  if (!isFree(state)) return err({ code: 'time-not-free', message: 'IOI 结果只能在自由经营阶段录入。' });
  if (!input || typeof input.cycleId !== 'string' || input.cycleId.trim().length === 0 ||
      (input.status !== 'completed' && input.status !== 'not-held') || !isIsoTimestamp(occurredAt) ||
      !Array.isArray(input.results)) {
    return err({ code: 'invalid-input', message: 'IOI 结果记录参数无效。' });
  }
  const cycle = state.nationalTeam.cycles.find((item) => item.id === input.cycleId.trim());
  if (!cycle) return err({ code: 'cycle-not-found', message: '国家队培养周期不存在。' });
  if (cycle.ioi.status !== 'planned' || cycle.ioi.scheduledAt === null) {
    return err({ code: 'stage-not-ready', message: '必须先完成 IOI 派队安排，且该周期尚未归档。' });
  }
  if (state.time.year !== cycle.ioi.scheduledAt.year || state.time.month !== cycle.ioi.scheduledAt.month ||
      Date.parse(occurredAt) < Date.UTC(cycle.ioi.scheduledAt.year, cycle.ioi.scheduledAt.month - 1, 1)) {
    return err({ code: 'invalid-schedule', message: 'IOI 结果只能在计划举办月份录入。' });
  }
  const results = input.results ?? [];
  if (results.some((item) => !item || typeof item.participantId !== 'string' || item.participantId.trim().length === 0 ||
      !['gold', 'silver', 'bronze', 'honorable-mention', 'no-award'].includes(item.award))) {
    return err({ code: 'invalid-input', message: 'IOI 结果包含无效选手或奖项。' });
  }
  if (input.status === 'not-held' && results.length !== 0) {
    return err({ code: 'invalid-input', message: '未举办的 IOI 不能录入奖项结果。' });
  }
  if (input.status === 'completed') {
    const ids = results.map((item) => item.participantId);
    if (ids.length !== cycle.nationalTeam.participantIds.length ||
        new Set(ids).size !== ids.length ||
        cycle.nationalTeam.participantIds.some((id) => !ids.includes(id)) ||
        results.some((item) => !['gold', 'silver', 'bronze', 'honorable-mention', 'no-award'].includes(item.award))) {
      return err({ code: 'invalid-input', message: '必须逐一录入全部 IOI 派队成员的有效奖项结果。' });
    }
  }
  return ok(withCycle(state, {
    ...cycle,
    ioi: { ...cycle.ioi, status: input.status, results, recordedAt: occurredAt },
  }, occurredAt));
};
