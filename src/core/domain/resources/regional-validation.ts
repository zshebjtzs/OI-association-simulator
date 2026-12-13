import type { ContestState } from '../contest/types';
import type { RegionalNetworkState, ProvincialOrganization, ExamSite, ContestSiteAssignment, ExamSiteOperations, ExamSitePartnership, RegionalOperationRecord } from './regional-types';
import { REGIONAL_CONTEST_STAGES, getRegionalContestStage } from './regional-types';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};
const isDenseArray = (value: unknown): value is unknown[] => Array.isArray(value) &&
  Reflect.ownKeys(value).length === value.length + 1 && Object.keys(value).length === value.length &&
  Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(Boolean);
const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const timestamp = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
const integer = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

const isProvince = (value: unknown): value is ProvincialOrganization =>
  isRecord(value) && hasExactKeys(value, ['id', 'name', 'commissionerName', 'appointedAt', 'status', 'createdAt']) &&
  nonEmpty(value.id) && nonEmpty(value.name) && nonEmpty(value.commissionerName) &&
  timestamp(value.appointedAt) && timestamp(value.createdAt) && Date.parse(value.appointedAt) >= Date.parse(value.createdAt) &&
  (value.status === 'active' || value.status === 'inactive');

const isSite = (value: unknown): value is ExamSite =>
  isRecord(value) && hasExactKeys(value, ['id', 'provinceId', 'cityId', 'cityName', 'hostSchoolName', 'supportedStages', 'operationalCapacity', 'networkReliability', 'equipmentReliability', 'status', 'createdAt', 'updatedAt']) &&
  nonEmpty(value.id) && nonEmpty(value.provinceId) && nonEmpty(value.cityId) && nonEmpty(value.cityName) &&
  nonEmpty(value.hostSchoolName) && isDenseArray(value.supportedStages) &&
  value.supportedStages.length > 0 && value.supportedStages.every((stage) => REGIONAL_CONTEST_STAGES.includes(stage as (typeof REGIONAL_CONTEST_STAGES)[number])) &&
  new Set(value.supportedStages).size === value.supportedStages.length &&
  integer(value.operationalCapacity, 1, 1_000_000) && integer(value.networkReliability, 0, 100) &&
  integer(value.equipmentReliability, 0, 100) &&
  (value.status === 'active' || value.status === 'suspended') &&
  timestamp(value.createdAt) && timestamp(value.updatedAt) && Date.parse(value.updatedAt) >= Date.parse(value.createdAt);

const isAssignment = (value: unknown): value is ContestSiteAssignment =>
  isRecord(value) && hasExactKeys(value, ['id', 'contestInstanceId', 'examSiteId', 'provinceId', 'provinceName', 'commissionerName', 'cityId', 'cityName', 'hostSchoolName', 'supportedStage', 'expectedParticipants', 'allocatedCapacity', 'requiredStaffingUnits', 'requiredEquipmentUnits', 'requiredVenueUnits', 'siteCapacitySnapshot', 'networkReliabilitySnapshot', 'equipmentReliabilitySnapshot', 'siteAvailableCapacitySnapshot', 'siteOperationalConditionSnapshot', 'staffingReadinessSnapshot', 'partnershipStatusSnapshot', 'role', 'assignedAt']) &&
  nonEmpty(value.id) && nonEmpty(value.contestInstanceId) && nonEmpty(value.examSiteId) &&
  nonEmpty(value.provinceId) && nonEmpty(value.provinceName) && nonEmpty(value.commissionerName) &&
  nonEmpty(value.cityId) && nonEmpty(value.cityName) && nonEmpty(value.hostSchoolName) &&
  REGIONAL_CONTEST_STAGES.includes(value.supportedStage as (typeof REGIONAL_CONTEST_STAGES)[number]) &&
  integer(value.expectedParticipants, 0, 1_000_000) && integer(value.allocatedCapacity, 1, 1_000_000) &&
  value.expectedParticipants <= value.allocatedCapacity && integer(value.requiredStaffingUnits, 0, 1_000_000) && integer(value.requiredEquipmentUnits, 0, 1_000_000) && integer(value.requiredVenueUnits, 0, 1_000_000) && integer(value.siteCapacitySnapshot, 1, 1_000_000) &&
  value.allocatedCapacity <= value.siteCapacitySnapshot &&
  integer(value.networkReliabilitySnapshot, 0, 100) && integer(value.equipmentReliabilitySnapshot, 0, 100) &&
  integer(value.siteAvailableCapacitySnapshot, 0, 1_000_000) && value.allocatedCapacity <= value.siteAvailableCapacitySnapshot &&
  ['unassessed', 'ready', 'restricted', 'suspended'].includes(String(value.siteOperationalConditionSnapshot)) &&
  ['unknown', 'adequate', 'shortfall'].includes(String(value.staffingReadinessSnapshot)) &&
  ['active', 'paused', 'unconfirmed'].includes(String(value.partnershipStatusSnapshot)) &&
  (value.role === 'primary' || value.role === 'additional') && timestamp(value.assignedAt);


const isSiteOperations = (value: unknown): value is ExamSiteOperations => isRecord(value) && hasExactKeys(value, ['siteId', 'condition', 'availableCapacity', 'staffingReadiness', 'note', 'updatedAt']) && nonEmpty(value.siteId) && ['unassessed', 'ready', 'restricted', 'suspended'].includes(String(value.condition)) && integer(value.availableCapacity, 0, 1000000) && ['unknown', 'adequate', 'shortfall'].includes(String(value.staffingReadiness)) && typeof value.note === 'string' && value.note.length <= 240 && timestamp(value.updatedAt);

const isPartnership = (value: unknown): value is ExamSitePartnership => isRecord(value) && hasExactKeys(value, ['id', 'siteId', 'status', 'establishedAt', 'updatedAt']) && nonEmpty(value.id) && nonEmpty(value.siteId) && (value.status === 'active' || value.status === 'paused') && timestamp(value.establishedAt) && timestamp(value.updatedAt) && Date.parse(value.updatedAt) >= Date.parse(value.establishedAt);

const isOperationRecord = (value: unknown): value is RegionalOperationRecord => isRecord(value) && hasExactKeys(value, ['id', 'siteId', 'provinceId', 'kind', 'previousCondition', 'nextCondition', 'availableCapacity', 'note', 'occurredAt']) && nonEmpty(value.id) && nonEmpty(value.siteId) && nonEmpty(value.provinceId) && ['operations-updated', 'partnership-started', 'partnership-paused', 'partnership-restored'].includes(String(value.kind)) && (value.previousCondition === null || ['unassessed', 'ready', 'restricted', 'suspended'].includes(String(value.previousCondition))) && (value.nextCondition === null || ['unassessed', 'ready', 'restricted', 'suspended'].includes(String(value.nextCondition))) && integer(value.availableCapacity, 0, 1000000) && typeof value.note === 'string' && value.note.length <= 240 && timestamp(value.occurredAt);

export const isValidRegionalNetworkState = (value: unknown, contests: ContestState): value is RegionalNetworkState => {
  if (!isRecord(value) || !hasExactKeys(value, ['provinces', 'examSites', 'contestAssignments', 'siteOperations', 'partnerships', 'operationHistory']) ||
      !isDenseArray(value.provinces) || !value.provinces.every(isProvince) ||
      !isDenseArray(value.examSites) || !value.examSites.every(isSite) ||
      !isDenseArray(value.contestAssignments) || !value.contestAssignments.every(isAssignment) ||
      !isDenseArray(value.siteOperations) || !value.siteOperations.every(isSiteOperations) ||
      !isDenseArray(value.partnerships) || !value.partnerships.every(isPartnership) ||
      !isDenseArray(value.operationHistory) || !value.operationHistory.every(isOperationRecord)) return false;

  const provinces = value.provinces as readonly ProvincialOrganization[];
  const sites = value.examSites as readonly ExamSite[];
  const assignments = value.contestAssignments as readonly ContestSiteAssignment[];
  const operations = value.siteOperations as readonly ExamSiteOperations[];
  const partnerships = value.partnerships as readonly ExamSitePartnership[];
  const history = value.operationHistory as readonly RegionalOperationRecord[];
  if (new Set(provinces.map((item) => item.id)).size !== provinces.length ||
      new Set(sites.map((item) => item.id)).size !== sites.length ||
      new Set(assignments.map((item) => item.id)).size !== assignments.length ||
      new Set(operations.map((item) => item.siteId)).size !== operations.length ||
      new Set(partnerships.map((item) => item.siteId)).size !== partnerships.length ||
      new Set(history.map((item) => item.id)).size !== history.length ||
      new Set(assignments.map((item) => `${item.contestInstanceId}:${item.examSiteId}`)).size !== assignments.length) return false;

  if (sites.some((site) => !provinces.some((province) => province.id === site.provinceId))) return false;
  if (sites.some((site) => { const operation = operations.find((item) => item.siteId === site.id); return !operation || operation.availableCapacity > site.operationalCapacity || Date.parse(operation.updatedAt) < Date.parse(site.updatedAt); })) return false;
  if (operations.some((item) => !sites.some((site) => site.id === item.siteId)) || partnerships.some((item) => !sites.some((site) => site.id === item.siteId && Date.parse(item.establishedAt) >= Date.parse(site.createdAt))) || history.some((item) => !sites.some((site) => site.id === item.siteId && site.provinceId === item.provinceId && Date.parse(item.occurredAt) >= Date.parse(site.createdAt)))) return false;

  const monthlyLoads = new Map<string, number>();
  for (const assignment of assignments) {
    const contest = contests.instances.find((item) => item.id === assignment.contestInstanceId);
    const site = sites.find((item) => item.id === assignment.examSiteId);
    const province = provinces.find((item) => item.id === assignment.provinceId);
    const expectedStage = contest ? getRegionalContestStage(contest.definitionId) : null;
    const requiredProvinceId = typeof contest?.definitionId === 'string' && contest.definitionId.startsWith('provincial-selection-')
      ? contest.definitionId.slice('provincial-selection-'.length)
      : null;
    if (!contest || !site || !province || expectedStage === null ||
        (requiredProvinceId !== null && assignment.provinceId !== requiredProvinceId) ||
        assignment.provinceId !== site.provinceId || assignment.provinceId !== province.id ||
        assignment.supportedStage !== expectedStage ||
        !site.supportedStages.includes(expectedStage) ||
        Date.parse(assignment.assignedAt) < Date.parse(site.createdAt) ||
        (contest.status === 'planned' && (site.status !== 'active' || province.status !== 'active' ||
          assignment.siteCapacitySnapshot !== site.operationalCapacity ||
          assignment.networkReliabilitySnapshot !== site.networkReliability ||
          assignment.equipmentReliabilitySnapshot !== site.equipmentReliability ||
          assignment.siteAvailableCapacitySnapshot !== operations.find((item) => item.siteId === site.id)?.availableCapacity ||
          assignment.siteOperationalConditionSnapshot !== operations.find((item) => item.siteId === site.id)?.condition ||
          assignment.staffingReadinessSnapshot !== operations.find((item) => item.siteId === site.id)?.staffingReadiness ||
          assignment.partnershipStatusSnapshot !== (partnerships.find((item) => item.siteId === site.id)?.status ?? 'unconfirmed') ||
          assignment.provinceName !== province.name ||
          assignment.commissionerName !== province.commissionerName ||
          assignment.cityId !== site.cityId || assignment.cityName !== site.cityName ||
          assignment.hostSchoolName !== site.hostSchoolName))) return false;
    if (contest.status === 'not-held') continue;
    const key = `${site.id}:${contest.scheduledAt.year}-${contest.scheduledAt.month}`;
    const next = (monthlyLoads.get(key) ?? 0) + assignment.allocatedCapacity;
    if (!Number.isSafeInteger(next) || next > assignment.siteAvailableCapacitySnapshot) return false;
    monthlyLoads.set(key, next);
  }

  for (const contest of contests.instances) {
    const staffingAssignments = Array.isArray(contest.staffingAssignments) ? contest.staffingAssignments : [];
    if (staffingAssignments.some((staffing) => staffing.examSiteId !== null && !assignments.some((assignment) => assignment.contestInstanceId === contest.id && assignment.examSiteId === staffing.examSiteId))) return false;
    const stage = getRegionalContestStage(contest.definitionId);
    if (stage === null) continue;
    const related = assignments.filter((item) => item.contestInstanceId === contest.id);
    const requiredProvinceId = typeof contest.definitionId === 'string' && contest.definitionId.startsWith('provincial-selection-')
      ? contest.definitionId.slice('provincial-selection-'.length)
      : null;
    if (requiredProvinceId !== null && related.some((item) => item.provinceId !== requiredProvinceId)) return false;
    if (contest.status === 'planned' && related.some((item) => !sites.find((site) => site.id === item.examSiteId)?.supportedStages.includes(stage))) return false;
    const provinceIds = new Set(related.map((item) => item.provinceId));
    for (const provinceId of provinceIds) {
      const primaryCount = related.filter((item) => item.provinceId === provinceId && item.role === 'primary').length;
      if (primaryCount !== 1) return false;
    }
    if (related.length > 0 && (contest.status === 'completed' || contest.status === 'degraded') &&
        related.reduce((sum, item) => sum + item.expectedParticipants, 0) !== contest.definitionSnapshot.demandRules.expectedParticipants) return false;
  }
  return true;
};
