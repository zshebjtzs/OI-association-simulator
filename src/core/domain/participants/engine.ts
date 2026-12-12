import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import { getSeasonIdentity } from '../time/types';
import { isValidGameTime } from '../shared/game-time';
import { getParticipantEligibility } from './eligibility';
import {
  COMPETITION_STAGES,
  SCHOOL_STAGES,
  type CompetitionResultOutcome,
  type CompetitionStage,
  type CspCompetitionStage,
  getCspSeasonStartYear,
  type EligibilityTarget,
  type SchoolStage,
} from './types';
import type { ParticipantContestRegistration, ParticipantStageRegistration } from './types';

export type ParticipantError =
  | { readonly code: 'time-not-free'; readonly message: string }
  | { readonly code: 'invalid-input'; readonly message: string }
  | { readonly code: 'duplicate-participant'; readonly message: string }
  | { readonly code: 'participant-not-found'; readonly message: string }
  | { readonly code: 'duplicate-result'; readonly message: string }
  | { readonly code: 'not-eligible'; readonly message: string }
  | { readonly code: 'invalid-result'; readonly message: string }
  | { readonly code: 'competition-not-reached'; readonly message: string }
  | { readonly code: 'contest-not-found'; readonly message: string }
  | { readonly code: 'contest-not-open'; readonly message: string }
  | { readonly code: 'duplicate-registration'; readonly message: string }
  | { readonly code: 'stage-not-open'; readonly message: string }
  | { readonly code: 'not-registered'; readonly message: string };

export interface RegisterParticipantInput {
  readonly id: string;
  readonly name: string;
  readonly schoolStage: SchoolStage;
  readonly provinceId?: string | null;
}

export interface RecordCompetitionResultInput {
  readonly id: string;
  readonly participantId: string;
  readonly competitionStage: CompetitionStage;
  readonly outcome: CompetitionResultOutcome;
  readonly contestInstanceId?: string;
}

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const stageMonth = (stage: CompetitionStage, seasonStartYear: number): { year: number; month: number } => {
  switch (stage) {
    case 'csp-j-preliminary':
    case 'csp-s-preliminary':
      return { year: seasonStartYear, month: 9 };
    case 'csp-j-semifinal':
    case 'csp-s-semifinal':
      return { year: seasonStartYear, month: 10 };
    case 'noip':
      return { year: seasonStartYear, month: 11 };
    case 'provincial-selection':
      return { year: seasonStartYear + 1, month: 3 };
    case 'noi':
    case 'noi-summer-camp':
      return { year: seasonStartYear + 1, month: 7 };
  }
};

const isCspStage = (stage: CompetitionStage): stage is CspCompetitionStage =>
  stage === 'csp-j-preliminary' || stage === 'csp-j-semifinal' ||
  stage === 'csp-s-preliminary' || stage === 'csp-s-semifinal';

const isOutcomeAllowed = (
  stage: CompetitionStage,
  schoolStage: SchoolStage,
  participationType: 'formal' | 'experience',
  outcome: CompetitionResultOutcome,
): boolean => {
  if (outcome === 'formal-qualification') {
    if (participationType !== 'formal') return false;
    if (stage === 'csp-j-preliminary') return schoolStage === 'junior-high';
    if (stage === 'csp-j-semifinal') return false;
    if (stage === 'csp-s-preliminary') return true;
    return schoolStage === 'senior-high' &&
      (stage === 'csp-s-semifinal' || stage === 'noip' || stage === 'provincial-selection');
  }
  if (outcome === 'first-prize') {
    return stage === 'csp-s-semifinal' && schoolStage === 'junior-high' && participationType === 'formal';
  }
  if (outcome === 'strong-performance') {
    return (stage === 'noip' &&
      ((schoolStage === 'junior-high' && participationType === 'experience') ||
        (schoolStage === 'senior-high' && participationType === 'formal'))) ||
      (stage === 'provincial-selection' && schoolStage === 'junior-high' && participationType === 'experience');
  }
  return outcome === 'participated';
};

export const registerParticipant = (
  state: GameState,
  input: RegisterParticipantInput,
  occurredAt: string,
): Result<GameState, ParticipantError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Participants can only be managed during free management.' });
  }
  if (!input || typeof input.id !== 'string' || input.id.trim().length === 0 ||
      typeof input.name !== 'string' || input.name.trim().length === 0 ||
      !SCHOOL_STAGES.includes(input.schoolStage) ||
      (input.provinceId !== undefined && input.provinceId !== null && (typeof input.provinceId !== 'string' || !state.resources.regional.provinces.some((item) => item.id === input.provinceId && item.status === 'active'))) ||
      !isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-input', message: 'A participant requires a non-empty ID, name, valid school stage, and ISO timestamp.' });
  }
  const participantId = input.id.trim();
  if (state.participants.participants.some((item) => item.id === participantId)) {
    return err({ code: 'duplicate-participant', message: `Participant "${participantId}" already exists.` });
  }
  const participant = {
    id: participantId,
    name: input.name.trim(),
    schoolStage: input.schoolStage,
    provinceId: input.provinceId ?? null,
    registeredAt: occurredAt,
  };
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    participants: {
      ...state.participants,
      participants: [...state.participants.participants, participant],
    },
  });
};

export interface SetParticipantProvinceInput {
  readonly participantId: string;
  readonly provinceId: string | null;
}

export const setParticipantProvince = (
  state: GameState,
  input: SetParticipantProvinceInput,
  occurredAt: string,
): Result<GameState, ParticipantError> => {
  if (state.timeline.phase !== 'free') return err({ code: 'time-not-free', message: '选手省份只能在自由经营阶段维护。' });
  if (!input || typeof input.participantId !== 'string' || input.participantId.trim().length === 0 ||
      (input.provinceId !== null && (typeof input.provinceId !== 'string' || input.provinceId.trim().length === 0)) ||
      !isIsoTimestamp(occurredAt)) return err({ code: 'invalid-input', message: '选手省份更新参数无效。' });
  const participant = state.participants.participants.find((item) => item.id === input.participantId.trim());
  if (!participant) return err({ code: 'participant-not-found', message: '选手档案不存在。' });
  if (input.provinceId !== null && !state.resources.regional.provinces.some((item) => item.id === input.provinceId && item.status === 'active')) {
    return err({ code: 'invalid-input', message: '目标省级组织不存在或已停用。' });
  }
  if (Date.parse(occurredAt) < Date.parse(participant.registeredAt)) return err({ code: 'invalid-input', message: '省份更新时间不能早于选手档案创建时间。' });
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    participants: {
      ...state.participants,
      participants: state.participants.participants.map((item) =>
        item.id === participant.id ? { ...item, provinceId: input.provinceId } : item,
      ),
    },
  });
};

export interface RegisterParticipantForStageInput {
  readonly id: string;
  readonly participantId: string;
  readonly competitionStage: CspCompetitionStage;
}

export const registerParticipantForStage = (
  state: GameState,
  input: RegisterParticipantForStageInput,
  occurredAt: string,
): Result<GameState, ParticipantError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'CSP registrations can only be managed during free management.' });
  }
  if (!input || typeof input.id !== 'string' || input.id.trim().length === 0 ||
      typeof input.participantId !== 'string' || input.participantId.trim().length === 0 ||
      !isCspStage(input.competitionStage) || !isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-input', message: 'A CSP registration requires IDs, a CSP-J/S stage, and a valid timestamp.' });
  }
  const participant = state.participants.participants.find((item) => item.id === input.participantId.trim());
  if (!participant) return err({ code: 'participant-not-found', message: 'The participant does not exist.' });

  const seasonStartYear = getCspSeasonStartYear(state.time, input.competitionStage);
  const scheduledAt = stageMonth(input.competitionStage, seasonStartYear);
  const contestInstance = state.contests.instances.find((item) =>
    item.definitionId === input.competitionStage && item.seasonStartYear === seasonStartYear,
  );
  if (!contestInstance || contestInstance.status !== 'planned' ||
      contestInstance.scheduledAt.year !== scheduledAt.year || contestInstance.scheduledAt.month !== scheduledAt.month) {
    return err({ code: 'stage-not-open', message: 'Create the corresponding CSP contest instance before opening its participant registration.' });
  }
  if (state.time.year * 12 + state.time.month >= scheduledAt.year * 12 + scheduledAt.month) {
    return err({ code: 'stage-not-open', message: 'Registration is closed after the scheduled CSP stage month.' });
  }
  if (state.participants.results.some((item) =>
    item.participantId === participant.id &&
    item.seasonStartYear === seasonStartYear &&
    item.competitionStage === input.competitionStage,
  )) {
    return err({ code: 'stage-not-open', message: 'A result has already been recorded for this participant and stage.' });
  }

  const eligibility = getParticipantEligibility(state, participant.id, input.competitionStage, seasonStartYear);
  if (!eligibility || eligibility.status !== 'formal') {
    return err({ code: 'not-eligible', message: eligibility?.reason ?? 'The participant is not eligible for this CSP stage.' });
  }
  if (
    state.participants.registrations.some((item) => item.id === input.id.trim()) ||
    state.participants.stageRegistrations.some((item) =>
      item.id === input.id.trim() ||
      (item.participantId === participant.id &&
        item.seasonStartYear === seasonStartYear &&
        item.competitionStage === input.competitionStage),
    )
  ) {
    return err({ code: 'duplicate-registration', message: 'This participant is already registered for the CSP stage, or the registration ID is already used.' });
  }

  const registration: ParticipantStageRegistration = {
    id: input.id.trim(),
    participantId: participant.id,
    competitionStage: input.competitionStage,
    seasonStartYear,
    schoolStageAtRegistration: participant.schoolStage,
    participationType: 'formal',
    eligibilityEvidenceResultId: eligibility.evidenceResultId,
    registeredAt: occurredAt,
  };
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    participants: {
      ...state.participants,
      stageRegistrations: [...state.participants.stageRegistrations, registration],
    },
  });
};

export const recordCompetitionResult = (
  state: GameState,
  input: RecordCompetitionResultInput,
  occurredAt: string,
): Result<GameState, ParticipantError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Competition results can only be recorded during free management.' });
  }
  if (!input || typeof input.id !== 'string' || input.id.trim().length === 0 ||
      typeof input.participantId !== 'string' || !COMPETITION_STAGES.includes(input.competitionStage) ||
      !isOutcomeAllowed(input.competitionStage, 'junior-high', 'formal', input.outcome) &&
      !isOutcomeAllowed(input.competitionStage, 'senior-high', 'formal', input.outcome) &&
      !isOutcomeAllowed(input.competitionStage, 'junior-high', 'experience', input.outcome) ||
      !isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-input', message: 'Competition result input is invalid.' });
  }
  const participant = state.participants.participants.find((item) => item.id === input.participantId);
  if (!participant) return err({ code: 'participant-not-found', message: 'The participant does not exist.' });
  const cspContest = isCspStage(input.competitionStage)
    ? state.contests.instances.find((item) =>
      item.id === input.contestInstanceId && item.definitionId === input.competitionStage,
    )
    : undefined;
  const provincialContest = input.competitionStage === 'provincial-selection'
    ? state.contests.instances.find((item) => item.id === input.contestInstanceId && item.definitionId.startsWith('provincial-selection-'))
    : undefined;
  const nationalContest = input.competitionStage === 'noi' || input.competitionStage === 'noi-summer-camp'
    ? state.contests.instances.find((item) => item.id === input.contestInstanceId && item.definitionId === input.competitionStage)
    : undefined;
  const seasonStartYear = cspContest?.seasonStartYear ?? provincialContest?.seasonStartYear ?? nationalContest?.seasonStartYear ?? getSeasonIdentity(state.time).startYear;
  const eligibility = getParticipantEligibility(state, participant.id, input.competitionStage, seasonStartYear);
  if (!eligibility || eligibility.status === 'ineligible') {
    return err({ code: 'not-eligible', message: eligibility?.reason ?? 'The participant is not eligible for this competition.' });
  }
  if (!isOutcomeAllowed(input.competitionStage, participant.schoolStage, eligibility.status, input.outcome)) {
    return err({ code: 'invalid-result', message: 'This result classification is not valid for the participant identity and participation type.' });
  }
  const eventTime = stageMonth(input.competitionStage, seasonStartYear);
  if (!isValidGameTime(eventTime) || state.time.year * 12 + state.time.month < eventTime.year * 12 + eventTime.month) {
    return err({ code: 'competition-not-reached', message: 'The scheduled competition month has not been reached.' });
  }
  if (state.participants.results.some((item) => item.id === input.id.trim())) {
    return err({ code: 'duplicate-result', message: `Result ID "${input.id.trim()}" already exists.` });
  }
  if (state.participants.results.some((item) =>
    item.participantId === participant.id &&
    item.seasonStartYear === seasonStartYear &&
    item.competitionStage === input.competitionStage,
  )) {
    return err({ code: 'duplicate-result', message: 'A result for this participant, season, and competition stage already exists.' });
  }
  const stageRegistration = isCspStage(input.competitionStage)
    ? state.participants.stageRegistrations.find((item) =>
      item.participantId === participant.id &&
      item.seasonStartYear === seasonStartYear &&
      item.competitionStage === input.competitionStage,
    )
    : undefined;
  const provincialRegistration = input.competitionStage === 'provincial-selection'
    ? state.participants.provincialRegistrations.find((item) =>
      item.participantId === participant.id && item.contestInstanceId === provincialContest?.id && item.seasonStartYear === seasonStartYear,
    )
    : undefined;
  const contestRegistration = nationalContest
    ? state.participants.registrations.find((item) => item.participantId === participant.id && item.contestInstanceId === nationalContest.id && item.seasonStartYear === seasonStartYear)
    : undefined;
  if (isCspStage(input.competitionStage) && !stageRegistration) {
    return err({ code: 'not-registered', message: 'A CSP-J/S result can only be recorded for a participant registered in the corresponding group and stage.' });
  }
  if (input.competitionStage === 'provincial-selection' && !provincialRegistration) {
    return err({ code: 'not-registered', message: '省选结果必须对应已登记的省选报名。' });
  }
  if ((input.competitionStage === 'noi' || input.competitionStage === 'noi-summer-camp') && !contestRegistration) {
    return err({ code: 'not-registered', message: 'NOI 与夏令营结果必须对应本场赛事的有效报名。' });
  }
  if (isCspStage(input.competitionStage)) {
    if (typeof input.contestInstanceId !== 'string' || input.contestInstanceId.trim().length === 0 ||
        !cspContest || (cspContest.status !== 'completed' && cspContest.status !== 'degraded') ||
        !cspContest.resultReportId ||
        !state.contests.reports.some((report) => report.id === cspContest.resultReportId) ||
        Date.parse(occurredAt) < Date.parse(state.contests.reports.find((report) => report.id === cspContest.resultReportId)?.generatedAt ?? '')) {
      return err({ code: 'competition-not-reached', message: 'A CSP result can only be recorded after its matching contest instance has completed and produced a report.' });
    }
  } else if (input.competitionStage === 'provincial-selection') {
    const report = provincialContest?.resultReportId
      ? state.contests.reports.find((item) => item.id === provincialContest.resultReportId)
      : undefined;
    if (typeof input.contestInstanceId !== 'string' || !provincialContest ||
        (provincialContest.status !== 'completed' && provincialContest.status !== 'degraded') ||
        !report || Date.parse(occurredAt) < Date.parse(report.generatedAt)) {
      return err({ code: 'competition-not-reached', message: '省选结果只能在对应省选实例完成并生成赛后报告后录入。' });
    }
  } else if (input.competitionStage === 'noi' || input.competitionStage === 'noi-summer-camp') {
    const report = nationalContest?.resultReportId
      ? state.contests.reports.find((item) => item.id === nationalContest.resultReportId)
      : undefined;
    if (typeof input.contestInstanceId !== 'string' || !nationalContest ||
        (nationalContest.status !== 'completed' && nationalContest.status !== 'degraded') ||
        !report || Date.parse(occurredAt) < Date.parse(report.generatedAt)) {
      return err({ code: 'competition-not-reached', message: 'NOI / 夏令营结果只能在对应实例完成并生成赛后报告后录入。' });
    }
  } else if (input.contestInstanceId !== undefined) {
    return err({ code: 'invalid-result', message: 'Only contest-backed result records accept a contest instance binding in this workflow.' });
  }
  if (stageRegistration && Date.parse(occurredAt) < Date.parse(stageRegistration.registeredAt)) {
    return err({ code: 'invalid-result', message: 'A competition result cannot predate the participant stage registration.' });
  }
  if (provincialRegistration && Date.parse(occurredAt) < Date.parse(provincialRegistration.registeredAt)) {
    return err({ code: 'invalid-result', message: '省选结果不能早于对应报名时间。' });
  }
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    participants: {
      ...state.participants,
      results: [...state.participants.results, {
        id: input.id.trim(),
        participantId: participant.id,
        seasonStartYear,
        competitionStage: input.competitionStage,
        schoolStageAtTime: participant.schoolStage,
        participationType: eligibility.status,
        outcome: input.outcome,
        registrationId: stageRegistration?.id ?? provincialRegistration?.id ?? contestRegistration?.id ?? null,
        contestInstanceId: cspContest?.id ?? provincialContest?.id ?? nationalContest?.id ?? null,
        recordedAt: occurredAt,
      }],
    },
  });
};


export interface RegisterParticipantForProvincialSelectionInput {
  readonly id: string;
  readonly participantId: string;
  readonly contestInstanceId: string;
}

export const registerParticipantForProvincialSelection = (
  state: GameState,
  input: RegisterParticipantForProvincialSelectionInput,
  occurredAt: string,
): Result<GameState, ParticipantError> => {
  if (state.timeline.phase !== 'free') return err({ code: 'time-not-free', message: '省选报名只能在自由经营阶段办理。' });
  if (!input || typeof input.id !== 'string' || input.id.trim().length === 0 ||
      typeof input.participantId !== 'string' || input.participantId.trim().length === 0 ||
      typeof input.contestInstanceId !== 'string' || input.contestInstanceId.trim().length === 0 ||
      !isIsoTimestamp(occurredAt)) return err({ code: 'invalid-input', message: '省选报名参数无效。' });
  const participant = state.participants.participants.find((item) => item.id === input.participantId.trim());
  if (!participant) return err({ code: 'participant-not-found', message: '选手档案不存在。' });
  const contest = state.contests.instances.find((item) => item.id === input.contestInstanceId.trim() && item.definitionId.startsWith('provincial-selection-'));
  if (!contest) return err({ code: 'contest-not-found', message: '对应省份的省选实例不存在。' });
  const provinceId = contest.definitionId.slice('provincial-selection-'.length);
  const province = state.resources.regional.provinces.find((item) => item.id === provinceId && item.status === 'active');
  if (!province) return err({ code: 'contest-not-found', message: '省选所属省级组织不存在或已停用。' });
  if (participant.provinceId !== province.id) return err({ code: 'not-eligible', message: '选手所属省份与目标省选实例不一致。' });
  if (contest.status !== 'planned' ||
      state.time.year * 12 + state.time.month >= contest.scheduledAt.year * 12 + contest.scheduledAt.month ||
      Date.parse(occurredAt) >= Date.UTC(contest.scheduledAt.year, contest.scheduledAt.month - 1, 1)) {
    return err({ code: 'contest-not-open', message: '省选报名在赛事月份开始前截止，且只对筹备中的实例开放。' });
  }
  const eligibility = getParticipantEligibility(state, participant.id, 'provincial-selection', contest.seasonStartYear);
  if (!eligibility || eligibility.status === 'ineligible' || !eligibility.evidenceResultId) {
    return err({ code: 'not-eligible', message: eligibility?.reason ?? '选手不具备该赛季省选资格。' });
  }
  if (state.participants.provincialRegistrations.some((item) =>
    item.id === input.id.trim() ||
    (item.participantId === participant.id && item.seasonStartYear === contest.seasonStartYear)
  )) return err({ code: 'duplicate-registration', message: '该选手本赛季已经登记省选，或报名 ID 已被使用。' });
  const registration = {
    id: input.id.trim(),
    participantId: participant.id,
    contestInstanceId: contest.id,
    competitionStage: 'provincial-selection' as const,
    seasonStartYear: contest.seasonStartYear,
    provinceId: province.id,
    provinceName: province.name,
    schoolStageAtRegistration: participant.schoolStage,
    participationType: eligibility.status,
    eligibilityEvidenceResultId: eligibility.evidenceResultId,
    registeredAt: occurredAt,
  };
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    participants: {
      ...state.participants,
      provincialRegistrations: [...state.participants.provincialRegistrations, registration],
    },
  });
};

export type { EligibilityTarget };


export interface RegisterParticipantForContestInput {
  readonly id: string;
  readonly participantId: string;
  readonly contestInstanceId: string;
}

export const registerParticipantForContest = (
  state: GameState,
  input: RegisterParticipantForContestInput,
  occurredAt: string,
): Result<GameState, ParticipantError> => {
  if (state.timeline.phase !== 'free') {
    return err({ code: 'time-not-free', message: 'Contest registrations can only be managed during free management.' });
  }
  if (!input || typeof input.id !== 'string' || input.id.trim().length === 0 ||
      typeof input.participantId !== 'string' || input.participantId.trim().length === 0 ||
      typeof input.contestInstanceId !== 'string' || input.contestInstanceId.trim().length === 0 ||
      !isIsoTimestamp(occurredAt)) {
    return err({ code: 'invalid-input', message: 'A contest registration requires IDs and a valid timestamp.' });
  }
  const participant = state.participants.participants.find((item) => item.id === input.participantId.trim());
  if (!participant) return err({ code: 'participant-not-found', message: 'The participant does not exist.' });
  const contest = state.contests.instances.find((item) => item.id === input.contestInstanceId.trim());
  if (!contest || !['noip', 'noi', 'noi-summer-camp'].includes(contest.definitionId)) {
    return err({ code: 'contest-not-found', message: 'The target NOIP / NOI contest instance does not exist.' });
  }
  const competitionStage = contest.definitionId as 'noip' | 'noi' | 'noi-summer-camp';
  if (contest.status !== 'planned' ||
      state.time.year * 12 + state.time.month >= contest.scheduledAt.year * 12 + contest.scheduledAt.month ||
      Date.parse(occurredAt) >= Date.UTC(contest.scheduledAt.year, contest.scheduledAt.month - 1, 1)) {
    return err({ code: 'contest-not-open', message: 'Registration is closed once the contest reaches its scheduled month or is no longer planned.' });
  }
  const eligibilityTarget: EligibilityTarget = competitionStage === 'noi-summer-camp' ? 'noi-summer-camp' : competitionStage;
  const eligibility = getParticipantEligibility(state, participant.id, eligibilityTarget, contest.seasonStartYear);
  if (!eligibility || eligibility.status === 'ineligible' || !eligibility.evidenceResultId) {
    return err({ code: 'not-eligible', message: eligibility?.reason ?? 'The participant is not eligible for this NOIP instance.' });
  }
  if (
    state.participants.stageRegistrations.some((item) => item.id === input.id.trim()) ||
    state.participants.provincialRegistrations.some((item) => item.id === input.id.trim()) ||
    state.participants.registrations.some((item) =>
      item.id === input.id.trim() ||
      (item.participantId === participant.id && item.contestInstanceId === contest.id),
    )
  ) {
    return err({ code: 'duplicate-registration', message: 'This participant is already registered for the contest, or the registration ID is already used.' });
  }
  const registration: ParticipantContestRegistration = {
    id: input.id.trim(),
    participantId: participant.id,
    contestInstanceId: contest.id,
    competitionStage,
    seasonStartYear: contest.seasonStartYear,
    schoolStageAtRegistration: participant.schoolStage,
    participationType: eligibility.status,
    eligibilityEvidenceResultId: eligibility.evidenceResultId,
    registeredAt: occurredAt,
  };
  return ok({
    ...state,
    meta: { ...state.meta, updatedAt: occurredAt },
    participants: {
      ...state.participants,
      registrations: [...state.participants.registrations, registration],
    },
  });
};
