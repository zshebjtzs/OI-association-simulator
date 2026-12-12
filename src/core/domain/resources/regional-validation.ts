import type { ContestState } from '../contest/types';
import type { RegionalNetworkState, ProvincialOrganization, ExamSite, ContestSiteAssignment } from './regional-types';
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
  isRecord(value) && hasExactKeys(value, ['id', 'contestInstanceId', 'examSiteId', 'provinceId', 'provinceName', 'commissionerName', 'cityId', 'cityName', 'hostSchoolName', 'supportedStage', 'expectedParticipants', 'allocatedCapacity', 'siteCapacitySnapshot', 'networkReliabilitySnapshot', 'equipmentReliabilitySnapshot', 'role', 'assignedAt']) &&
  nonEmpty(value.id) && nonEmpty(value.contestInstanceId) && nonEmpty(value.examSiteId) &&
  nonEmpty(value.provinceId) && nonEmpty(value.provinceName) && nonEmpty(value.commissionerName) &&
  nonEmpty(value.cityId) && nonEmpty(value.cityName) && nonEmpty(value.hostSchoolName) &&
  REGIONAL_CONTEST_STAGES.includes(value.supportedStage as (typeof REGIONAL_CONTEST_STAGES)[number]) &&
  integer(value.expectedParticipants, 0, 1_000_000) && integer(value.allocatedCapacity, 1, 1_000_000) &&
  value.expectedParticipants <= value.allocatedCapacity && integer(value.siteCapacitySnapshot, 1, 1_000_000) &&
  value.allocatedCapacity <= value.siteCapacitySnapshot &&
  integer(value.networkReliabilitySnapshot, 0, 100) && integer(value.equipmentReliabilitySnapshot, 0, 100) &&
  (value.role === 'primary' || value.role === 'additional') && timestamp(value.assignedAt);

export const isValidRegionalNetworkState = (value: unknown, contests: ContestState): value is RegionalNetworkState => {
  if (!isRecord(value) || !hasExactKeys(value, ['provinces', 'examSites', 'contestAssignments']) ||
      !isDenseArray(value.provinces) || !value.provinces.every(isProvince) ||
      !isDenseArray(value.examSites) || !value.examSites.every(isSite) ||
      !isDenseArray(value.contestAssignments) || !value.contestAssignments.every(isAssignment)) return false;

  const provinces = value.provinces as readonly ProvincialOrganization[];
  const sites = value.examSites as readonly ExamSite[];
  const assignments = value.contestAssignments as readonly ContestSiteAssignment[];
  if (new Set(provinces.map((item) => item.id)).size !== provinces.length ||
      new Set(sites.map((item) => item.id)).size !== sites.length ||
      new Set(assignments.map((item) => item.id)).size !== assignments.length ||
      new Set(assignments.map((item) => `${item.contestInstanceId}:${item.examSiteId}`)).size !== assignments.length) return false;

  if (sites.some((site) => !provinces.some((province) => province.id === site.provinceId))) return false;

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
          assignment.provinceName !== province.name ||
          assignment.commissionerName !== province.commissionerName ||
          assignment.cityId !== site.cityId || assignment.cityName !== site.cityName ||
          assignment.hostSchoolName !== site.hostSchoolName))) return false;
    if (contest.status === 'not-held') continue;
    const key = `${site.id}:${contest.scheduledAt.year}-${contest.scheduledAt.month}`;
    const next = (monthlyLoads.get(key) ?? 0) + assignment.allocatedCapacity;
    if (!Number.isSafeInteger(next) || next > assignment.siteCapacitySnapshot) return false;
    monthlyLoads.set(key, next);
  }

  for (const contest of contests.instances) {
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
