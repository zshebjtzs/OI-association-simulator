import {
  COMPETITION_STAGES,
  SCHOOL_STAGES,
  type CompetitionResultRecord,
  type ParticipantContestRegistration,
  type ParticipantState,
} from './types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length &&
    actual.every((key) => typeof key === 'string' && keys.includes(key));
};

const isDenseArray = (value: unknown): value is unknown[] =>
  Array.isArray(value) &&
  Reflect.ownKeys(value).length === value.length + 1 &&
  Object.keys(value).length === value.length &&
  Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(Boolean);

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

const isSchoolStage = (value: unknown): boolean =>
  SCHOOL_STAGES.includes(value as (typeof SCHOOL_STAGES)[number]);

const isParticipant = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, ['id', 'name', 'schoolStage', 'registeredAt']) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.name === 'string' && value.name.trim().length > 0 &&
  isSchoolStage(value.schoolStage) &&
  isIsoTimestamp(value.registeredAt);

const isResultOutcomeValid = (value: Record<string, unknown>): boolean => {
  const stage = value.competitionStage;
  const outcome = value.outcome;
  const schoolStage = value.schoolStageAtTime;
  const participationType = value.participationType;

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
    return (stage === 'noip' || stage === 'provincial-selection') &&
      ((schoolStage === 'junior-high' && participationType === 'experience') ||
        (schoolStage === 'senior-high' && participationType === 'formal'));
  }
  return outcome === 'participated';
};

const isValidIdentityForStage = (value: Record<string, unknown>): boolean => {
  const stage = value.competitionStage;
  const schoolStage = value.schoolStageAtTime;
  const participationType = value.participationType;
  if (stage === 'csp-j-preliminary' || stage === 'csp-j-semifinal') {
    return schoolStage === 'junior-high' && participationType === 'formal';
  }
  if (stage === 'csp-s-preliminary' || stage === 'csp-s-semifinal') {
    return participationType === 'formal';
  }
  return (schoolStage === 'junior-high' && participationType === 'experience') ||
    (schoolStage === 'senior-high' && participationType === 'formal');
};

const isResult = (value: unknown): value is CompetitionResultRecord =>
  isRecord(value) &&
  isValidIdentityForStage(value) &&
  hasExactKeys(value, [
    'id', 'participantId', 'seasonStartYear', 'competitionStage', 'schoolStageAtTime',
    'participationType', 'outcome', 'recordedAt',
  ]) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.participantId === 'string' && value.participantId.trim().length > 0 &&
  typeof value.seasonStartYear === 'number' && Number.isSafeInteger(value.seasonStartYear) &&
  value.seasonStartYear >= 1 &&
  COMPETITION_STAGES.includes(value.competitionStage as (typeof COMPETITION_STAGES)[number]) &&
  isSchoolStage(value.schoolStageAtTime) &&
  (value.participationType === 'formal' || value.participationType === 'experience') &&
  isResultOutcomeValid(value) &&
  isIsoTimestamp(value.recordedAt);

const isRegistration = (value: unknown): value is ParticipantContestRegistration =>
  isRecord(value) &&
  hasExactKeys(value, [
    'id', 'participantId', 'contestInstanceId', 'competitionStage', 'seasonStartYear',
    'schoolStageAtRegistration', 'participationType', 'eligibilityEvidenceResultId', 'registeredAt',
  ]) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.participantId === 'string' && value.participantId.trim().length > 0 &&
  typeof value.contestInstanceId === 'string' && value.contestInstanceId.trim().length > 0 &&
  value.competitionStage === 'noip' &&
  typeof value.seasonStartYear === 'number' && Number.isSafeInteger(value.seasonStartYear) && value.seasonStartYear >= 1 &&
  isSchoolStage(value.schoolStageAtRegistration) &&
  (value.participationType === 'formal' || value.participationType === 'experience') &&
  typeof value.eligibilityEvidenceResultId === 'string' && value.eligibilityEvidenceResultId.trim().length > 0 &&
  isIsoTimestamp(value.registeredAt);

export const isValidParticipantState = (value: unknown): value is ParticipantState => {
  if (!isRecord(value) || !hasExactKeys(value, ['participants', 'results']) ||
      !isDenseArray(value.participants) || !value.participants.every(isParticipant) ||
      !isDenseArray(value.results) || !value.results.every(isResult) ||\n      !isDenseArray(value.registrations) || !value.registrations.every(isRegistration)) return false;

  const participants = value.participants as ParticipantState['participants'];
  const results = value.results as ParticipantState['results'];\n  const registrations = value.registrations as ParticipantState['registrations'];
  const participantIds = new Set(participants.map((participant) => participant.id));
  if (participantIds.size !== participants.length ||
      results.some((result) => {
        const participant = participants.find((item) => item.id === result.participantId);
        return !participant || Date.parse(result.recordedAt) < Date.parse(participant.registeredAt);
      })) return false;

  const contestIds = new Set(registrations.map((registration) => registration.contestInstanceId));\n  if (new Set(registrations.map((registration) => registration.id)).size !== registrations.length ||\n      new Set(registrations.map((registration) => `${registration.participantId}:${registration.contestInstanceId}`)).size !== registrations.length ||\n      registrations.some((registration) => {\n        const participant = participants.find((item) => item.id === registration.participantId);\n        const evidence = results.find((item) => item.id === registration.eligibilityEvidenceResultId);\n        return !participant || !evidence || evidence.participantId !== registration.participantId ||\n          evidence.seasonStartYear !== registration.seasonStartYear ||\n          evidence.competitionStage !== 'csp-s-semifinal' ||\n          evidence.schoolStageAtTime !== registration.schoolStageAtRegistration ||\n          evidence.participationType !== 'formal' ||\n          (registration.participationType === 'formal'\n            ? evidence.outcome !== 'formal-qualification' || registration.schoolStageAtRegistration !== 'senior-high'\n            : evidence.outcome !== 'first-prize' || registration.schoolStageAtRegistration !== 'junior-high') ||\n          Date.parse(registration.registeredAt) < Date.parse(evidence.recordedAt) ||\n          Date.parse(registration.registeredAt) < Date.parse(participant.registeredAt) ||\n          !contestIds.has(registration.contestInstanceId);\n      })) return false;\n\n  return new Set(results.map((result) => result.id)).size === results.length &&
    new Set(results.map((result) =>
      `${result.participantId}:${result.seasonStartYear}:${result.competitionStage}`,
    )).size === results.length;
};
