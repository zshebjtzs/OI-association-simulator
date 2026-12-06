import { isValidGameTime } from '../shared/game-time';
import { CONTEST_PERSONNEL_ROLES, type OrganizationState, type PersonnelAvailabilityOverride, type PersonnelContestRoleProfile, type PersonnelMember, type PersonnelServiceProfile } from './types';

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

export const isValidPersonnelMember = (value: unknown): value is PersonnelMember =>
  isRecord(value) &&
  hasExactKeys(value, ['id', 'name', 'problemSettingSkill', 'stability']) &&
  typeof value.id === 'string' &&
  value.id.trim().length > 0 &&
  typeof value.name === 'string' &&
  value.name.trim().length > 0 &&
  typeof value.problemSettingSkill === 'number' &&
  Number.isFinite(value.problemSettingSkill) &&
  value.problemSettingSkill >= 0 &&
  value.problemSettingSkill <= 100 &&
  typeof value.stability === 'number' &&
  Number.isFinite(value.stability) &&
  value.stability >= 0 &&
  value.stability <= 100;

const isPersonnelServiceProfile = (value: unknown): value is PersonnelServiceProfile =>
  isRecord(value) && hasExactKeys(value, ['personnelId', 'contestSupportCapacityUnits']) &&
  typeof value.personnelId === 'string' && value.personnelId.trim().length > 0 &&
  typeof value.contestSupportCapacityUnits === 'number' &&
  Number.isSafeInteger(value.contestSupportCapacityUnits) && value.contestSupportCapacityUnits >= 0;

const isPersonnelContestRoleProfile = (value: unknown): value is PersonnelContestRoleProfile =>
  isRecord(value) && hasExactKeys(value, ['personnelId', 'roles']) &&
  typeof value.personnelId === 'string' && value.personnelId.trim().length > 0 &&
  isDenseArray(value.roles) && value.roles.every((role) => CONTEST_PERSONNEL_ROLES.includes(role as (typeof CONTEST_PERSONNEL_ROLES)[number])) &&
  new Set(value.roles).size === value.roles.length;

const isPersonnelAvailabilityOverride = (value: unknown): value is PersonnelAvailabilityOverride =>
  isRecord(value) && hasExactKeys(value, ['personnelId', 'year', 'month', 'capacityUnits', 'updatedAt']) &&
  typeof value.personnelId === 'string' && value.personnelId.trim().length > 0 &&
  isValidGameTime({ year: value.year, month: value.month }) &&
  typeof value.capacityUnits === 'number' && Number.isSafeInteger(value.capacityUnits) && value.capacityUnits >= 0 &&
  typeof value.updatedAt === 'string' && !Number.isNaN(Date.parse(value.updatedAt)) &&
  new Date(value.updatedAt).toISOString() === value.updatedAt;

const isExperienceRecordV5 = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, [
    'id', 'contestInstanceId', 'reportId', 'awardedAt', 'units',
    'qualityScore', 'scale', 'complexity', 'outcome',
  ]) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.contestInstanceId === 'string' && value.contestInstanceId.trim().length > 0 &&
  typeof value.reportId === 'string' && value.reportId.trim().length > 0 &&
  typeof value.awardedAt === 'string' &&
  !Number.isNaN(Date.parse(value.awardedAt)) &&
  new Date(value.awardedAt).toISOString() === value.awardedAt &&
  typeof value.units === 'number' && Number.isSafeInteger(value.units) && value.units > 0 &&
  typeof value.qualityScore === 'number' && Number.isFinite(value.qualityScore) && value.qualityScore >= 0 && value.qualityScore <= 100 &&
  typeof value.scale === 'number' && Number.isFinite(value.scale) && value.scale >= 1 && value.scale <= 10 &&
  typeof value.complexity === 'number' && Number.isFinite(value.complexity) && value.complexity >= 0 && value.complexity <= 1 &&
  (value.outcome === 'completed' || value.outcome === 'degraded');

export const isValidOrganizationStateV4 = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, ['personnel']) &&
  isDenseArray(value.personnel) &&
  value.personnel.every(isValidPersonnelMember) &&
  new Set(value.personnel.map((person) => (person as PersonnelMember).id)).size === value.personnel.length;

const isExperienceRecord = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, [
    'id', 'contestInstanceId', 'definitionId', 'reportId', 'awardedAt', 'units',
    'qualityScore', 'scale', 'complexity', 'outcome',
  ]) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.contestInstanceId === 'string' && value.contestInstanceId.trim().length > 0 &&
  typeof value.definitionId === 'string' && value.definitionId.trim().length > 0 &&
  typeof value.reportId === 'string' && value.reportId.trim().length > 0 &&
  typeof value.awardedAt === 'string' && !Number.isNaN(Date.parse(value.awardedAt)) &&
  new Date(value.awardedAt).toISOString() === value.awardedAt &&
  typeof value.units === 'number' && Number.isSafeInteger(value.units) && value.units > 0 &&
  typeof value.qualityScore === 'number' && Number.isFinite(value.qualityScore) && value.qualityScore >= 0 && value.qualityScore <= 100 &&
  typeof value.scale === 'number' && Number.isFinite(value.scale) && value.scale >= 1 && value.scale <= 10 &&
  typeof value.complexity === 'number' && Number.isFinite(value.complexity) && value.complexity >= 0 && value.complexity <= 1 &&
  (value.outcome === 'completed' || value.outcome === 'degraded');

export const isValidOrganizationStateV5 = (value: unknown): boolean =>
  isRecord(value) && hasExactKeys(value, ['personnel', 'experienceUnits', 'experienceHistory']) &&
  isDenseArray(value.personnel) && value.personnel.every(isValidPersonnelMember) &&
  new Set(value.personnel.map((person) => (person as PersonnelMember).id)).size === value.personnel.length &&
  typeof value.experienceUnits === 'number' && Number.isSafeInteger(value.experienceUnits) && value.experienceUnits >= 0 &&
  isDenseArray(value.experienceHistory) && value.experienceHistory.every(isExperienceRecordV5) &&
  new Set(value.experienceHistory.map((record) => (record as { id: string }).id)).size === value.experienceHistory.length &&
  new Set(value.experienceHistory.map((record) => (record as { contestInstanceId: string }).contestInstanceId)).size === value.experienceHistory.length &&
  value.experienceHistory.reduce<number>((sum, record) => sum + (record as { units: number }).units, 0) === value.experienceUnits;

const isValidOrganizationStateBase = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, ['personnel', 'experienceUnits', 'experienceHistory']) &&
  isDenseArray(value.personnel) &&
  value.personnel.every(isValidPersonnelMember) &&
  new Set(value.personnel.map((person) => person.id)).size === value.personnel.length &&
  typeof value.experienceUnits === 'number' &&
  Number.isSafeInteger(value.experienceUnits) &&
  value.experienceUnits >= 0 &&
  isDenseArray(value.experienceHistory) &&
  value.experienceHistory.every(isExperienceRecord) &&
  new Set(value.experienceHistory.map((record) => (record as { id: string }).id)).size === value.experienceHistory.length &&
  new Set(value.experienceHistory.map((record) => (record as { contestInstanceId: string }).contestInstanceId)).size === value.experienceHistory.length &&
  value.experienceHistory.reduce<number>((sum, record) => sum + (record as { units: number }).units, 0) === value.experienceUnits;


const isExternalRecognitionRecord = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, ['id', 'contestInstanceId', 'definitionId', 'reportId', 'awardedAt', 'value', 'qualityScore', 'incidentImpact', 'outcome']) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.contestInstanceId === 'string' && value.contestInstanceId.trim().length > 0 &&
  typeof value.definitionId === 'string' && value.definitionId.trim().length > 0 &&
  typeof value.reportId === 'string' && value.reportId.trim().length > 0 &&
  typeof value.awardedAt === 'string' && !Number.isNaN(Date.parse(value.awardedAt)) && new Date(value.awardedAt).toISOString() === value.awardedAt &&
  typeof value.value === 'number' && Number.isSafeInteger(value.value) && value.value >= -10 && value.value <= 10 &&
  (value.qualityScore === null || (typeof value.qualityScore === 'number' && Number.isFinite(value.qualityScore) && value.qualityScore >= 0 && value.qualityScore <= 100)) &&
  typeof value.incidentImpact === 'number' && Number.isFinite(value.incidentImpact) && value.incidentImpact >= 0 &&
  ['completed', 'degraded', 'not-held'].includes(String(value.outcome));

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;

const isCooperationOpportunityV7 = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, ['id', 'recognitionRecordId', 'contestInstanceId', 'reportId', 'createdAt', 'category', 'recognitionValue', 'status']) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.recognitionRecordId === 'string' && value.recognitionRecordId.trim().length > 0 &&
  typeof value.contestInstanceId === 'string' && value.contestInstanceId.trim().length > 0 &&
  typeof value.reportId === 'string' && value.reportId.trim().length > 0 &&
  isIsoTimestamp(value.createdAt) &&
  value.category === 'general' &&
  typeof value.recognitionValue === 'number' && Number.isSafeInteger(value.recognitionValue) && value.recognitionValue > 0 && value.recognitionValue <= 10 &&
  value.status === 'available';

const isCooperationOpportunityV8 = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, ['id', 'recognitionRecordId', 'contestInstanceId', 'reportId', 'createdAt', 'category', 'recognitionValue', 'status', 'decidedAt']) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.recognitionRecordId === 'string' && value.recognitionRecordId.trim().length > 0 &&
  typeof value.contestInstanceId === 'string' && value.contestInstanceId.trim().length > 0 &&
  typeof value.reportId === 'string' && value.reportId.trim().length > 0 &&
  isIsoTimestamp(value.createdAt) &&
  value.category === 'general' &&
  typeof value.recognitionValue === 'number' && Number.isSafeInteger(value.recognitionValue) && value.recognitionValue > 0 && value.recognitionValue <= 10 &&
  ((value.status === 'available' && value.decidedAt === null) ||
    ((value.status === 'pursuing' || value.status === 'declined') && isIsoTimestamp(value.decidedAt) &&
      Date.parse(value.decidedAt) >= Date.parse(value.createdAt)));

const isCooperationOpportunity = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, ['id', 'recognitionRecordId', 'contestInstanceId', 'reportId', 'createdAt', 'category', 'recognitionValue', 'status', 'decidedAt', 'resolvedAt']) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.recognitionRecordId === 'string' && value.recognitionRecordId.trim().length > 0 &&
  typeof value.contestInstanceId === 'string' && value.contestInstanceId.trim().length > 0 &&
  typeof value.reportId === 'string' && value.reportId.trim().length > 0 &&
  isIsoTimestamp(value.createdAt) &&
  value.category === 'general' &&
  typeof value.recognitionValue === 'number' && Number.isSafeInteger(value.recognitionValue) && value.recognitionValue > 0 && value.recognitionValue <= 10 &&
  ((value.status === 'available' && value.decidedAt === null && value.resolvedAt === null) ||
    ((value.status === 'pursuing' || value.status === 'declined') && isIsoTimestamp(value.decidedAt) &&
      Date.parse(value.decidedAt) >= Date.parse(value.createdAt) && value.resolvedAt === null) ||
    ((value.status === 'established' || value.status === 'unsuccessful') && isIsoTimestamp(value.decidedAt) &&
      isIsoTimestamp(value.resolvedAt) && Date.parse(value.decidedAt) >= Date.parse(value.createdAt) &&
      Date.parse(value.resolvedAt) >= Date.parse(value.decidedAt)));

const isCooperationPartnership = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, ['id', 'opportunityId', 'recognitionRecordId', 'contestInstanceId', 'reportId', 'category', 'formedAt', 'status']) &&
  typeof value.id === 'string' && value.id.trim().length > 0 &&
  typeof value.opportunityId === 'string' && value.opportunityId.trim().length > 0 &&
  typeof value.recognitionRecordId === 'string' && value.recognitionRecordId.trim().length > 0 &&
  typeof value.contestInstanceId === 'string' && value.contestInstanceId.trim().length > 0 &&
  typeof value.reportId === 'string' && value.reportId.trim().length > 0 &&
  value.category === 'general' &&
  isIsoTimestamp(value.formedAt) &&
  value.status === 'active';

/** Validate the v6 organization shape before the external-influence ledger was added. */
export const isValidOrganizationStateV6 = isValidOrganizationStateBase;

/** Validate the v7 organization shape before cooperation opportunities gained decisions. */
export const isValidOrganizationStateV7 = (value: unknown): boolean => {
  if (!isRecord(value) || !hasExactKeys(value, ['personnel', 'experienceUnits', 'experienceHistory', 'externalRecognitionHistory', 'cooperationOpportunities']) ||
      !isDenseArray(value.cooperationOpportunities) || !value.cooperationOpportunities.every(isCooperationOpportunityV7)) return false;
  return isValidOrganizationState({
    ...value,
    personnelServiceProfiles: isDenseArray(value.personnel) ? value.personnel.map((person) => ({ personnelId: (person as PersonnelMember).id, contestSupportCapacityUnits: 0 })) : [],
    personnelAvailabilityOverrides: [],
    personnelContestRoleProfiles: isDenseArray(value.personnel) ? value.personnel.map((person) => ({ personnelId: (person as PersonnelMember).id, roles: [] })) : [],
    cooperationOpportunities: value.cooperationOpportunities.map((item) =>
      isRecord(item) ? { ...item, decidedAt: null, resolvedAt: null } : item,
    ),
    partnerships: [],
  });
};

/** Validate the v8 organization shape before negotiation outcomes and partnerships were added. */
export const isValidOrganizationStateV8 = (value: unknown): boolean => {
  if (!isRecord(value) ||
      !hasExactKeys(value, ['personnel', 'experienceUnits', 'experienceHistory', 'externalRecognitionHistory', 'cooperationOpportunities']) ||
      !isDenseArray(value.cooperationOpportunities) || !value.cooperationOpportunities.every(isCooperationOpportunityV8)) return false;
  return isValidOrganizationState({
    ...value,
    personnelServiceProfiles: isDenseArray(value.personnel) ? value.personnel.map((person) => ({ personnelId: (person as PersonnelMember).id, contestSupportCapacityUnits: 0 })) : [],
    personnelAvailabilityOverrides: [],
    personnelContestRoleProfiles: isDenseArray(value.personnel) ? value.personnel.map((person) => ({ personnelId: (person as PersonnelMember).id, roles: [] })) : [],
    cooperationOpportunities: value.cooperationOpportunities.map((item) =>
      isRecord(item) ? { ...item, resolvedAt: null } : item,
    ),
    partnerships: [],
  });
};

export const isValidOrganizationStateV14 = (value: unknown): boolean =>
  isRecord(value) &&
  hasExactKeys(value, ['personnel', 'experienceUnits', 'experienceHistory', 'externalRecognitionHistory', 'cooperationOpportunities', 'partnerships']) &&
  isValidOrganizationStateBase({ personnel: value.personnel, experienceUnits: value.experienceUnits, experienceHistory: value.experienceHistory }) &&
  isDenseArray(value.externalRecognitionHistory) && value.externalRecognitionHistory.every(isExternalRecognitionRecord) &&
  new Set(value.externalRecognitionHistory.map((record) => (record as { id: string }).id)).size === value.externalRecognitionHistory.length &&
  new Set(value.externalRecognitionHistory.map((record) => (record as { contestInstanceId: string }).contestInstanceId)).size === value.externalRecognitionHistory.length &&
  isDenseArray(value.cooperationOpportunities) && value.cooperationOpportunities.every(isCooperationOpportunity) &&
  new Set(value.cooperationOpportunities.map((item) => (item as { id: string }).id)).size === value.cooperationOpportunities.length &&
  new Set(value.cooperationOpportunities.map((item) => (item as { contestInstanceId: string }).contestInstanceId)).size === value.cooperationOpportunities.length &&
  isDenseArray(value.partnerships) && value.partnerships.every(isCooperationPartnership) &&
  new Set(value.partnerships.map((item) => (item as { id: string }).id)).size === value.partnerships.length &&
  new Set(value.partnerships.map((item) => (item as { opportunityId: string }).opportunityId)).size === value.partnerships.length;

export const isValidOrganizationState = (value: unknown): value is OrganizationState => {
  if (!isRecord(value) || !hasExactKeys(value, [
    'personnel', 'personnelServiceProfiles', 'personnelAvailabilityOverrides', 'personnelContestRoleProfiles',
    'experienceUnits', 'experienceHistory', 'externalRecognitionHistory',
    'cooperationOpportunities', 'partnerships',
  ])) return false;
  const { personnelServiceProfiles, personnelAvailabilityOverrides, personnelContestRoleProfiles, ...legacy } = value;
  if (!isValidOrganizationStateV14(legacy) ||
      !isDenseArray(personnelServiceProfiles) || !personnelServiceProfiles.every(isPersonnelServiceProfile) ||
      !isDenseArray(personnelAvailabilityOverrides) || !personnelAvailabilityOverrides.every(isPersonnelAvailabilityOverride) ||
      !isDenseArray(personnelContestRoleProfiles) || !personnelContestRoleProfiles.every(isPersonnelContestRoleProfile)) return false;
  const personnelIds = new Set((legacy.personnel as PersonnelMember[]).map((person) => person.id));
  if (personnelContestRoleProfiles.length !== personnelIds.size ||
      new Set(personnelContestRoleProfiles.map((item) => item.personnelId)).size !== personnelContestRoleProfiles.length ||
      personnelContestRoleProfiles.some((item) => !personnelIds.has(item.personnelId))) return false;
  if (personnelServiceProfiles.length !== personnelIds.size ||
      new Set(personnelServiceProfiles.map((item) => item.personnelId)).size !== personnelServiceProfiles.length ||
      personnelServiceProfiles.some((item) => !personnelIds.has(item.personnelId))) return false;
  if (new Set(personnelAvailabilityOverrides.map((item) => item.personnelId + ':' + item.year + '-' + item.month)).size !== personnelAvailabilityOverrides.length) return false;
  const totalBaseCapacity = personnelServiceProfiles.reduce((sum, item) => sum + item.contestSupportCapacityUnits, 0);
  if (!Number.isSafeInteger(totalBaseCapacity)) return false;
  const profileById = new Map(personnelServiceProfiles.map((item) => [item.personnelId, item.contestSupportCapacityUnits]));
  return personnelAvailabilityOverrides.every((item) =>
    personnelIds.has(item.personnelId) && item.capacityUnits <= (profileById.get(item.personnelId) ?? -1),
  );
};