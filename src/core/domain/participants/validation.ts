import {
  COMPETITION_STAGES,
  SCHOOL_STAGES,
  type CompetitionResultRecord,
  type CspCompetitionStage,
  type ParticipantContestRegistration,
  type ParticipantStageRegistration,
  type ParticipantProvincialRegistration,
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
  hasExactKeys(value, ['id', 'name', 'schoolStage', 'provinceId', 'registeredAt']) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.name === 'string' && value.name.trim().length > 0 &&
  isSchoolStage(value.schoolStage) &&
  (value.provinceId === null || (typeof value.provinceId === 'string' && value.provinceId.trim().length > 0)) &&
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
    return (stage === 'noip' &&
      ((schoolStage === 'junior-high' && participationType === 'experience') ||
        (schoolStage === 'senior-high' && participationType === 'formal'))) ||
      (stage === 'provincial-selection' && schoolStage === 'junior-high' && participationType === 'experience');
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
    'participationType', 'outcome', 'registrationId', 'contestInstanceId', 'recordedAt',
  ]) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.participantId === 'string' && value.participantId.trim().length > 0 &&
  typeof value.seasonStartYear === 'number' && Number.isSafeInteger(value.seasonStartYear) &&
  value.seasonStartYear >= 1 &&
  COMPETITION_STAGES.includes(value.competitionStage as (typeof COMPETITION_STAGES)[number]) &&
  isSchoolStage(value.schoolStageAtTime) &&
  (value.participationType === 'formal' || value.participationType === 'experience') &&
  isResultOutcomeValid(value) &&
  (value.registrationId === null || (typeof value.registrationId === 'string' && value.registrationId.trim().length > 0)) &&
  (value.contestInstanceId === null || (typeof value.contestInstanceId === 'string' && value.contestInstanceId.trim().length > 0)) &&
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
  ['noip', 'noi', 'noi-summer-camp'].includes(String(value.competitionStage)) &&
  typeof value.seasonStartYear === 'number' && Number.isSafeInteger(value.seasonStartYear) && value.seasonStartYear >= 1 &&
  isSchoolStage(value.schoolStageAtRegistration) &&
  (value.participationType === 'formal' || value.participationType === 'experience') &&
  typeof value.eligibilityEvidenceResultId === 'string' && value.eligibilityEvidenceResultId.trim().length > 0 &&
  isIsoTimestamp(value.registeredAt);

const CSP_STAGES: readonly CspCompetitionStage[] = [
  'csp-j-preliminary', 'csp-j-semifinal', 'csp-s-preliminary', 'csp-s-semifinal',
];

const isStageRegistration = (value: unknown): value is ParticipantStageRegistration =>
  isRecord(value) &&
  hasExactKeys(value, [
    'id', 'participantId', 'competitionStage', 'seasonStartYear',
    'schoolStageAtRegistration', 'participationType', 'eligibilityEvidenceResultId', 'registeredAt',
  ]) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.participantId === 'string' && value.participantId.trim().length > 0 &&
  CSP_STAGES.includes(value.competitionStage as CspCompetitionStage) &&
  typeof value.seasonStartYear === 'number' && Number.isSafeInteger(value.seasonStartYear) && value.seasonStartYear >= 1 &&
  isSchoolStage(value.schoolStageAtRegistration) &&
  value.participationType === 'formal' &&
  (value.competitionStage === 'csp-j-preliminary'
    ? value.schoolStageAtRegistration === 'junior-high' && value.eligibilityEvidenceResultId === null
    : value.competitionStage === 'csp-s-preliminary'
      ? value.eligibilityEvidenceResultId === null
      : typeof value.eligibilityEvidenceResultId === 'string' && value.eligibilityEvidenceResultId.trim().length > 0) &&
  isIsoTimestamp(value.registeredAt);


const isProvincialRegistration = (value: unknown): value is ParticipantProvincialRegistration =>
  isRecord(value) &&
  hasExactKeys(value, [
    'id', 'participantId', 'contestInstanceId', 'competitionStage', 'seasonStartYear',
    'provinceId', 'provinceName', 'schoolStageAtRegistration', 'participationType',
    'eligibilityEvidenceResultId', 'registeredAt',
  ]) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.participantId === 'string' && value.participantId.trim().length > 0 &&
  typeof value.contestInstanceId === 'string' && value.contestInstanceId.trim().length > 0 &&
  value.competitionStage === 'provincial-selection' &&
  typeof value.seasonStartYear === 'number' && Number.isSafeInteger(value.seasonStartYear) && value.seasonStartYear >= 1 &&
  typeof value.provinceId === 'string' && value.provinceId.trim().length > 0 &&
  typeof value.provinceName === 'string' && value.provinceName.trim().length > 0 &&
  isSchoolStage(value.schoolStageAtRegistration) &&
  (value.participationType === 'formal' || value.participationType === 'experience') &&
  typeof value.eligibilityEvidenceResultId === 'string' && value.eligibilityEvidenceResultId.trim().length > 0 &&
  isIsoTimestamp(value.registeredAt);

export const isValidParticipantState = (value: unknown): value is ParticipantState => {
  if (!isRecord(value) || !hasExactKeys(value, ['participants', 'results', 'registrations', 'stageRegistrations', 'provincialRegistrations']) ||
      !isDenseArray(value.participants) || !value.participants.every(isParticipant) ||
      !isDenseArray(value.results) || !value.results.every(isResult) ||
      !isDenseArray(value.registrations) || !value.registrations.every(isRegistration) ||
      !isDenseArray(value.stageRegistrations) || !value.stageRegistrations.every(isStageRegistration) ||
      !isDenseArray(value.provincialRegistrations) || !value.provincialRegistrations.every(isProvincialRegistration)) return false;

  const participants = value.participants as ParticipantState['participants'];
  const results = value.results as ParticipantState['results'];
  const registrations = value.registrations as ParticipantState['registrations'];
  const stageRegistrations = value.stageRegistrations as ParticipantState['stageRegistrations'];
  const provincialRegistrations = value.provincialRegistrations as ParticipantState['provincialRegistrations'];
  const participantIds = new Set(participants.map((participant) => participant.id));
  if (participantIds.size !== participants.length ||
      results.some((result) => {
        const participant = participants.find((item) => item.id === result.participantId);
        return !participant || Date.parse(result.recordedAt) < Date.parse(participant.registeredAt);
      })) return false;

  if (new Set(registrations.map((registration) => registration.id)).size !== registrations.length ||
      new Set(registrations.map((registration) => `${registration.participantId}:${registration.contestInstanceId}`)).size !== registrations.length ||
      registrations.some((registration) => {
        const participant = participants.find((item) => item.id === registration.participantId);
        const evidence = results.find((item) => item.id === registration.eligibilityEvidenceResultId);
        return !participant || !evidence || evidence.participantId !== registration.participantId ||
          evidence.seasonStartYear !== registration.seasonStartYear ||
          evidence.competitionStage !== (registration.competitionStage === 'noip' ? 'csp-s-semifinal' : 'provincial-selection') ||
          evidence.schoolStageAtTime !== registration.schoolStageAtRegistration ||
          (registration.competitionStage === 'noip' ? evidence.participationType !== 'formal' : evidence.participationType !== registration.participationType) ||
          (registration.competitionStage === 'noip'
            ? (registration.participationType === 'formal'
              ? evidence.outcome !== 'formal-qualification' || registration.schoolStageAtRegistration !== 'senior-high'
              : evidence.outcome !== 'first-prize' || registration.schoolStageAtRegistration !== 'junior-high')
            : (registration.participationType === 'formal'
              ? evidence.outcome !== 'formal-qualification' || registration.schoolStageAtRegistration !== 'senior-high'
              : evidence.outcome !== 'strong-performance' || registration.schoolStageAtRegistration !== 'junior-high')) ||
          Date.parse(registration.registeredAt) < Date.parse(evidence.recordedAt) ||
          Date.parse(registration.registeredAt) < Date.parse(participant.registeredAt);
      })) return false;

  const allRegistrationIds = [...registrations, ...stageRegistrations, ...provincialRegistrations].map((registration) => registration.id);
  if (new Set(allRegistrationIds).size !== allRegistrationIds.length ||
      new Set(stageRegistrations.map((registration) => registration.id)).size !== stageRegistrations.length ||
      new Set(provincialRegistrations.map((registration) => registration.id)).size !== provincialRegistrations.length ||
      new Set(provincialRegistrations.map((registration) => `${registration.participantId}:${registration.seasonStartYear}`)).size !== provincialRegistrations.length ||
      new Set(stageRegistrations.map((registration) =>
        `${registration.participantId}:${registration.seasonStartYear}:${registration.competitionStage}`,
      )).size !== stageRegistrations.length ||
      stageRegistrations.some((registration) => {
        const participant = participants.find((item) => item.id === registration.participantId);
        const evidence = registration.eligibilityEvidenceResultId === null
          ? null
          : results.find((item) => item.id === registration.eligibilityEvidenceResultId) ?? null;
        const expectedPreliminary = registration.competitionStage === 'csp-j-semifinal'
          ? 'csp-j-preliminary'
          : 'csp-s-preliminary';
        return !participant || participant.schoolStage !== registration.schoolStageAtRegistration ||
          Date.parse(registration.registeredAt) < Date.parse(participant.registeredAt) ||
          (registration.competitionStage === 'csp-j-preliminary' && participant.schoolStage !== 'junior-high') ||
          (registration.competitionStage === 'csp-j-semifinal' && registration.schoolStageAtRegistration !== 'junior-high') ||
          (registration.competitionStage === 'csp-s-semifinal' && !evidence) ||
          (registration.competitionStage === 'csp-j-semifinal' && !evidence) ||
          (registration.competitionStage === 'csp-s-preliminary' && registration.eligibilityEvidenceResultId !== null) ||
          (evidence !== null && (
            evidence.participantId !== registration.participantId ||
            evidence.seasonStartYear !== registration.seasonStartYear ||
            evidence.competitionStage !== expectedPreliminary ||
            evidence.schoolStageAtTime !== registration.schoolStageAtRegistration ||
            evidence.participationType !== 'formal' ||
            evidence.outcome !== 'formal-qualification' ||
            Date.parse(registration.registeredAt) < Date.parse(evidence.recordedAt)
          ));
      }) ||
      provincialRegistrations.some((registration) => {
        const participant = participants.find((item) => item.id === registration.participantId);
        const evidence = results.find((item) => item.id === registration.eligibilityEvidenceResultId);
        return !participant || !evidence || evidence.participantId !== registration.participantId ||
          evidence.seasonStartYear !== registration.seasonStartYear || evidence.competitionStage !== 'noip' ||
          evidence.schoolStageAtTime !== registration.schoolStageAtRegistration ||
          evidence.participationType !== registration.participationType ||
          (registration.participationType === 'formal'
            ? registration.schoolStageAtRegistration !== 'senior-high' || evidence.outcome !== 'formal-qualification'
            : registration.schoolStageAtRegistration !== 'junior-high' || evidence.outcome !== 'strong-performance') ||
          Date.parse(registration.registeredAt) < Date.parse(evidence.recordedAt) ||
          Date.parse(registration.registeredAt) < Date.parse(participant.registeredAt);
      }) ||
      results.some((result) => {
        if (result.registrationId === null) return false;
        const stageRegistration = stageRegistrations.find((item) => item.id === result.registrationId);
        const provincialRegistration = provincialRegistrations.find((item) => item.id === result.registrationId);
        const contestRegistration = registrations.find((item) => item.id === result.registrationId);
        const registration = stageRegistration ?? provincialRegistration ?? contestRegistration;
        return !registration || registration.participantId !== result.participantId ||
          registration.seasonStartYear !== result.seasonStartYear ||
          registration.competitionStage !== result.competitionStage ||
          registration.schoolStageAtRegistration !== result.schoolStageAtTime ||
          registration.participationType !== result.participationType ||
          Date.parse(result.recordedAt) < Date.parse(registration.registeredAt) ||
          ((provincialRegistration !== undefined || contestRegistration !== undefined) &&
            (provincialRegistration?.contestInstanceId ?? contestRegistration?.contestInstanceId) !== result.contestInstanceId);
      })) return false;

  return new Set(results.map((result) => result.id)).size === results.length &&
    new Set(results.map((result) =>
      `${result.participantId}:${result.seasonStartYear}:${result.competitionStage}`,
    )).size === results.length;
};
