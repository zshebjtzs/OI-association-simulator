import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import type { ContestSiteAssignment, ExamSite, ExamSiteRole, RegionalContestStage, SiteOperationalCondition, SiteStaffingReadiness, SitePartnershipStatus } from './regional-types';
import { getRegionalContestStage, REGIONAL_CONTEST_STAGES } from './regional-types';
import { getResourcePoolSiteOperationalCapacity } from './capacity';

export type RegionalError =
  | { readonly code: 'invalid-input'; readonly message: string }
  | { readonly code: 'duplicate-id'; readonly message: string }
  | { readonly code: 'province-not-found'; readonly message: string }
  | { readonly code: 'site-not-found'; readonly message: string }
  | { readonly code: 'contest-not-found'; readonly message: string }
  | { readonly code: 'province-inactive'; readonly message: string }
  | { readonly code: 'site-inactive'; readonly message: string }
  | { readonly code: 'unsupported-stage'; readonly message: string }
  | { readonly code: 'capacity-exceeded'; readonly message: string }
  | { readonly code: 'assignment-conflict'; readonly message: string }
  | { readonly code: 'contest-locked'; readonly message: string }
  | { readonly code: 'province-has-sites'; readonly message: string }
  | { readonly code: 'site-has-planned-assignments'; readonly message: string }
  | { readonly code: 'site-has-staffing-assignments'; readonly message: string }
  | { readonly code: 'site-has-resource-reservations'; readonly message: string };

const iso = (value: string): boolean => !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
const safeName = (value: string): boolean => typeof value === 'string' && value.trim().length > 0;
const validReliability = (value: number): boolean => Number.isSafeInteger(value) && value >= 0 && value <= 100;

export const createProvincialOrganization = (
  state: GameState,
  input: { id: string; name: string; commissionerName: string },
  occurredAt: string,
): Result<GameState, RegionalError> => {
  if (state.timeline.phase !== 'free') return err({ code: 'invalid-input', message: '省级组织只能在自由经营阶段创建。' });
  if (!safeName(input.id) || !safeName(input.name) || !safeName(input.commissionerName) || !iso(occurredAt)) return err({ code: 'invalid-input', message: '省级组织 ID、名称、省特派员姓名和时间均为必填项。' });
  if (state.resources.regional.provinces.some((item) => item.id === input.id.trim())) return err({ code: 'duplicate-id', message: '省级组织 ID 已存在。' });
  const province = { id: input.id.trim(), name: input.name.trim(), commissionerName: input.commissionerName.trim(), appointedAt: occurredAt, status: 'active' as const, createdAt: occurredAt };
  return ok({ ...state, meta: { ...state.meta, updatedAt: occurredAt }, resources: { ...state.resources, regional: { ...state.resources.regional, provinces: [...state.resources.regional.provinces, province] } } });
};

export const updateProvincialOrganization = (
  state: GameState,
  input: { provinceId: string; name: string; commissionerName: string; status: 'active' | 'inactive' },
  occurredAt: string,
): Result<GameState, RegionalError> => {
  if (state.timeline.phase !== 'free') return err({ code: 'invalid-input', message: '省级组织只能在自由经营阶段维护。' });
  if (!safeName(input.provinceId) || !safeName(input.name) || !safeName(input.commissionerName) || !['active', 'inactive'].includes(input.status) || !iso(occurredAt)) return err({ code: 'invalid-input', message: '省级组织更新参数无效。' });
  const province = state.resources.regional.provinces.find((item) => item.id === input.provinceId);
  if (!province) return err({ code: 'province-not-found', message: '省级组织不存在。' });
  if (Date.parse(occurredAt) < Date.parse(province.createdAt)) return err({ code: 'invalid-input', message: '省级组织更新时间不能早于创建时间。' });
  if (state.resources.regional.contestAssignments.some((assignment) => assignment.provinceId === province.id && state.contests.instances.some((contest) => contest.id === assignment.contestInstanceId && contest.status === 'planned'))) return err({ code: 'province-has-sites', message: '该省仍有未执行赛事分配，不能修改省级组织信息。' });
  if (input.status === 'inactive' && state.resources.regional.examSites.some((site) => site.provinceId === province.id && site.status === 'active')) return err({ code: 'province-has-sites', message: '请先停用该省所有启用考点，再停用省级组织。' });
  const updated = { ...province, name: input.name.trim(), commissionerName: input.commissionerName.trim(), appointedAt: input.commissionerName.trim() === province.commissionerName ? province.appointedAt : occurredAt, status: input.status };
  return ok({ ...state, meta: { ...state.meta, updatedAt: occurredAt }, resources: { ...state.resources, regional: { ...state.resources.regional, provinces: state.resources.regional.provinces.map((item) => item.id === province.id ? updated : item) } } });
};

export const createExamSite = (
  state: GameState,
  input: { id: string; provinceId: string; cityId: string; cityName: string; hostSchoolName: string; supportedStages: readonly RegionalContestStage[]; operationalCapacity: number; networkReliability: number; equipmentReliability: number },
  occurredAt: string,
): Result<GameState, RegionalError> => {
  if (state.timeline.phase !== 'free') return err({ code: 'invalid-input', message: '考点只能在自由经营阶段创建。' });
  if (!safeName(input.id) || !safeName(input.provinceId) || !safeName(input.cityId) || !safeName(input.cityName) || !safeName(input.hostSchoolName) ||
      !Array.isArray(input.supportedStages) || input.supportedStages.length === 0 || input.supportedStages.some((stage) => !REGIONAL_CONTEST_STAGES.includes(stage)) ||
      !Number.isSafeInteger(input.operationalCapacity) || input.operationalCapacity <= 0 ||
      !validReliability(input.networkReliability) || !validReliability(input.equipmentReliability) || !iso(occurredAt)) return err({ code: 'invalid-input', message: '考点资料无效；容量须为正整数，可靠性为 0—100。' });
  if (state.resources.regional.examSites.some((item) => item.id === input.id.trim())) return err({ code: 'duplicate-id', message: '考点 ID 已存在。' });
  const province = state.resources.regional.provinces.find((item) => item.id === input.provinceId);
  if (!province) return err({ code: 'province-not-found', message: '所属省级组织不存在。' });
  if (province.status !== 'active') return err({ code: 'province-inactive', message: '所属省级组织已停用。' });
  if (Date.parse(occurredAt) < Date.parse(province.createdAt)) return err({ code: 'invalid-input', message: '考点创建时间不能早于省级组织创建时间。' });
  const site: ExamSite = { id: input.id.trim(), provinceId: province.id, cityId: input.cityId.trim(), cityName: input.cityName.trim(), hostSchoolName: input.hostSchoolName.trim(), supportedStages: [...new Set(input.supportedStages)], operationalCapacity: input.operationalCapacity, networkReliability: input.networkReliability, equipmentReliability: input.equipmentReliability, status: 'active', createdAt: occurredAt, updatedAt: occurredAt };
  return ok({ ...state, meta: { ...state.meta, updatedAt: occurredAt }, resources: { ...state.resources, regional: {
    ...state.resources.regional, examSites: [...state.resources.regional.examSites, site],
    siteOperations: [...state.resources.regional.siteOperations, { siteId: site.id, condition: 'unassessed', availableCapacity: site.operationalCapacity, staffingReadiness: 'unknown', note: '', updatedAt: occurredAt }],
  } } });
};

export const updateExamSite = (
  state: GameState,
  input: { siteId: string; hostSchoolName: string; operationalCapacity: number; networkReliability: number; equipmentReliability: number; status: 'active' | 'suspended' },
  occurredAt: string,
): Result<GameState, RegionalError> => {
  if (state.timeline.phase !== 'free') return err({ code: 'invalid-input', message: '考点只能在自由经营阶段维护。' });
  if (!safeName(input.siteId) || !safeName(input.hostSchoolName) || !Number.isSafeInteger(input.operationalCapacity) || input.operationalCapacity <= 0 ||
      !validReliability(input.networkReliability) || !validReliability(input.equipmentReliability) ||
      !['active', 'suspended'].includes(input.status) || !iso(occurredAt)) return err({ code: 'invalid-input', message: '考点更新参数无效。' });
  const site = state.resources.regional.examSites.find((item) => item.id === input.siteId);
  if (!site) return err({ code: 'site-not-found', message: '考点不存在。' });
  if (Date.parse(occurredAt) < Date.parse(site.updatedAt)) return err({ code: 'invalid-input', message: '考点更新时间不能早于最近一次维护时间。' });
  const planned = state.resources.regional.contestAssignments.some((assignment) =>
    assignment.examSiteId === site.id && state.contests.instances.some((contest) => contest.id === assignment.contestInstanceId && contest.status === 'planned'));
  if (planned) return err({ code: 'site-has-planned-assignments', message: '考点仍承担未执行赛事，不能修改容量或状态；请先调整赛事分配。' });
  const province = state.resources.regional.provinces.find((item) => item.id === site.provinceId);
  if (input.status === 'active' && province?.status !== 'active') return err({ code: 'province-inactive', message: '省级组织已停用，不能单独恢复考点。' });
  const updated: ExamSite = { ...site, hostSchoolName: input.hostSchoolName.trim(), operationalCapacity: input.operationalCapacity, networkReliability: input.networkReliability, equipmentReliability: input.equipmentReliability, status: input.status, updatedAt: occurredAt };
  const regional = state.resources.regional;
  return ok({ ...state, meta: { ...state.meta, updatedAt: occurredAt }, resources: { ...state.resources, regional: {
    ...regional,
    examSites: regional.examSites.map((item) => item.id === site.id ? updated : item),
    siteOperations: regional.siteOperations.map((item) => item.siteId === site.id
      ? { ...item, availableCapacity: Math.min(item.availableCapacity, input.operationalCapacity), updatedAt: occurredAt }
      : item),
  } } });
};


export const updateExamSiteOperations = (
  state: GameState,
  input: { siteId: string; condition: SiteOperationalCondition; availableCapacity: number; staffingReadiness: SiteStaffingReadiness; note: string },
  occurredAt: string,
): Result<GameState, RegionalError> => {
  if (state.timeline.phase !== 'free' || !iso(occurredAt)) return err({ code: 'invalid-input', message: '考点运营状态只能在自由经营阶段维护。' });
  if (!safeName(input.siteId) || !['unassessed', 'ready', 'restricted', 'suspended'].includes(input.condition) ||
      !Number.isSafeInteger(input.availableCapacity) || input.availableCapacity < 0 ||
      !['unknown', 'adequate', 'shortfall'].includes(input.staffingReadiness) ||
      typeof input.note !== 'string' || input.note.trim().length > 240) {
    return err({ code: 'invalid-input', message: '考点运营状态、可用容量、考务保障或备注无效。' });
  }
  const site = state.resources.regional.examSites.find((item) => item.id === input.siteId);
  if (!site) return err({ code: 'site-not-found', message: '考点不存在。' });
  const current = state.resources.regional.siteOperations.find((item) => item.siteId === site.id);
  if (!current) return err({ code: 'invalid-input', message: '考点运营档案缺失，请先重新载入存档。' });
  if (Date.parse(occurredAt) < Date.parse(current.updatedAt)) return err({ code: 'invalid-input', message: '运营记录时间不能早于最近一次维护。' });
  if (input.availableCapacity > site.operationalCapacity) return err({ code: 'capacity-exceeded', message: '当前可用容量不能超过考点申报机位容量。' });
  if (state.resources.regional.contestAssignments.some((assignment) => assignment.examSiteId === site.id &&
      state.contests.instances.some((contest) => contest.id === assignment.contestInstanceId && contest.status === 'planned'))) {
    return err({ code: 'site-has-planned-assignments', message: '该考点仍承担未执行赛事；请先调整赛事分配，再维护运营状态。' });
  }
  const updated = { siteId: site.id, condition: input.condition, availableCapacity: input.availableCapacity,
    staffingReadiness: input.staffingReadiness, note: input.note.trim(), updatedAt: occurredAt };
  const record = {
    id: 'regional-operation:' + site.id + ':' + occurredAt + ':' + state.resources.regional.operationHistory.length, siteId: site.id, provinceId: site.provinceId,
    kind: 'operations-updated' as const, previousCondition: current.condition, nextCondition: input.condition,
    availableCapacity: input.availableCapacity, note: input.note.trim(), occurredAt,
  };
  const regional = state.resources.regional;
  return ok({ ...state, meta: { ...state.meta, updatedAt: occurredAt }, resources: { ...state.resources, regional: {
    ...regional, siteOperations: regional.siteOperations.map((item) => item.siteId === site.id ? updated : item),
    operationHistory: [...regional.operationHistory, record],
  } } });
};

export const updateExamSitePartnership = (
  state: GameState,
  input: { siteId: string; status: SitePartnershipStatus; note: string },
  occurredAt: string,
): Result<GameState, RegionalError> => {
  if (state.timeline.phase !== 'free' || !iso(occurredAt)) return err({ code: 'invalid-input', message: '考点合作关系只能在自由经营阶段维护。' });
  if (!safeName(input.siteId) || !['active', 'paused'].includes(input.status) ||
      typeof input.note !== 'string' || input.note.trim().length > 240) return err({ code: 'invalid-input', message: '合作关系状态或备注无效。' });
  const site = state.resources.regional.examSites.find((item) => item.id === input.siteId);
  if (!site) return err({ code: 'site-not-found', message: '考点不存在。' });
  const regional = state.resources.regional;
  const current = regional.partnerships.find((item) => item.siteId === site.id);
  if (Date.parse(occurredAt) < Date.parse(site.createdAt)) return err({ code: 'invalid-input', message: '合作关系不能早于考点创建时间。' });
  if (current && Date.parse(occurredAt) < Date.parse(current.updatedAt)) return err({ code: 'invalid-input', message: '合作关系更新时间不能早于最近一次变更。' });
  if (regional.contestAssignments.some((assignment) => assignment.examSiteId === site.id &&
      state.contests.instances.some((contest) => contest.id === assignment.contestInstanceId && contest.status === 'planned'))) {
    return err({ code: 'site-has-planned-assignments', message: '该考点仍承担未执行赛事；请先调整赛事分配，再变更合作关系。' });
  }
  if (!current && input.status === 'paused') return err({ code: 'invalid-input', message: '尚未建立正式合作，不能暂停合作关系。' });
  if (current?.status === input.status) return err({ code: 'invalid-input', message: '合作关系已经处于目标状态。' });
  const partnership = current
    ? { ...current, status: input.status, updatedAt: occurredAt }
    : { id: 'site-partnership:' + site.id, siteId: site.id, status: 'active' as const, establishedAt: occurredAt, updatedAt: occurredAt };
  const kind = !current ? 'partnership-started' as const : input.status === 'paused' ? 'partnership-paused' as const : 'partnership-restored' as const;
  const operation = regional.siteOperations.find((item) => item.siteId === site.id);
  const record = {
    id: 'regional-operation:' + site.id + ':' + occurredAt + ':' + state.resources.regional.operationHistory.length, siteId: site.id, provinceId: site.provinceId, kind,
    previousCondition: operation?.condition ?? null, nextCondition: operation?.condition ?? null,
    availableCapacity: operation?.availableCapacity ?? site.operationalCapacity, note: input.note.trim(), occurredAt,
  };
  return ok({ ...state, meta: { ...state.meta, updatedAt: occurredAt }, resources: { ...state.resources, regional: {
    ...regional, partnerships: current
      ? regional.partnerships.map((item) => item.siteId === site.id ? partnership : item)
      : [...regional.partnerships, partnership],
    operationHistory: [...regional.operationHistory, record],
  } } });
};

export const assignExamSiteToContest = (
  state: GameState,
  input: { assignmentId: string; contestInstanceId: string; examSiteId: string; expectedParticipants: number; allocatedCapacity: number; requiredStaffingUnits?: number; requiredEquipmentUnits?: number; requiredVenueUnits?: number; role: ExamSiteRole },
  occurredAt: string,
): Result<GameState, RegionalError> => {
  if (state.timeline.phase !== 'free') return err({ code: 'invalid-input', message: '赛事考点分配只能在自由经营阶段进行。' });
  if (!safeName(input.assignmentId) || !safeName(input.contestInstanceId) || !safeName(input.examSiteId) ||
      !Number.isSafeInteger(input.expectedParticipants) || input.expectedParticipants < 0 ||
      !Number.isSafeInteger(input.allocatedCapacity) || input.allocatedCapacity <= 0 || input.expectedParticipants > input.allocatedCapacity ||
      !Number.isSafeInteger(input.requiredStaffingUnits ?? 0) || (input.requiredStaffingUnits ?? 0) < 0 ||
      !Number.isSafeInteger(input.requiredEquipmentUnits ?? 0) || (input.requiredEquipmentUnits ?? 0) < 0 ||
      !Number.isSafeInteger(input.requiredVenueUnits ?? 0) || (input.requiredVenueUnits ?? 0) < 0 ||
      (input.role !== 'primary' && input.role !== 'additional') || !iso(occurredAt)) return err({ code: 'invalid-input', message: '赛事考点分配参数无效。' });
  const contest = state.contests.instances.find((item) => item.id === input.contestInstanceId);
  if (!contest) return err({ code: 'contest-not-found', message: '赛事实例不存在。' });
  if (contest.status !== 'planned') return err({ code: 'contest-locked', message: '已执行赛事的考点分配不可修改。' });
  const stage = getRegionalContestStage(contest.definitionId);
  if (!stage) return err({ code: 'unsupported-stage', message: '该赛事暂不支持省级考点网络。' });
  const site = state.resources.regional.examSites.find((item) => item.id === input.examSiteId);
  if (!site) return err({ code: 'site-not-found', message: '考点不存在。' });
  const province = state.resources.regional.provinces.find((item) => item.id === site.provinceId);
  if (!province) return err({ code: 'province-not-found', message: '考点所属省级组织不存在。' });
  if (province.status !== 'active') return err({ code: 'province-inactive', message: '省级组织已停用。' });
  const requiredProvinceId = contest.definitionId.startsWith('provincial-selection-')
    ? contest.definitionId.slice('provincial-selection-'.length)
    : null;
  if (requiredProvinceId !== null && site.provinceId !== requiredProvinceId) {
    return err({ code: 'unsupported-stage', message: '省选考点必须属于当前省选实例对应的省级组织。' });
  }
  if (site.status !== 'active') return err({ code: 'site-inactive', message: '考点已停用。' });
  if (Date.parse(occurredAt) < Date.parse(site.createdAt) || Date.parse(occurredAt) < Date.parse(province.createdAt)) return err({ code: 'invalid-input', message: '考点分配时间不能早于组织或考点创建时间。' });
  if (!site.supportedStages.includes(stage)) return err({ code: 'unsupported-stage', message: '该考点不具备承办当前赛事阶段的能力。' });
  const operations = state.resources.regional.siteOperations.find((item) => item.siteId === site.id);
  const partnership = state.resources.regional.partnerships.find((item) => item.siteId === site.id);
  if (!operations) return err({ code: 'invalid-input', message: '考点运营档案缺失。' });
  if (operations.condition === 'suspended') return err({ code: 'site-inactive', message: '考点运营状态为暂停承办，不能分配新赛事。' });
  if (operations.staffingReadiness === 'shortfall') return err({ code: 'capacity-exceeded', message: '考点考务保障存在明确缺口，暂不能承接新赛事。' });
  if (partnership?.status === 'paused') return err({ code: 'site-inactive', message: '考点合作关系已暂停，不能分配新赛事。' });
  if (input.allocatedCapacity > site.operationalCapacity || input.allocatedCapacity > operations.availableCapacity) return err({ code: 'capacity-exceeded', message: '分配容量超过考点当前可用机位容量。' });

  const existing = state.resources.regional.contestAssignments.find((item) => item.contestInstanceId === contest.id && item.examSiteId === site.id);
  const otherLoads = state.resources.regional.contestAssignments.filter((item) => {
    if (item.examSiteId !== site.id || item.id === existing?.id) return false;
    const otherContest = state.contests.instances.find((candidate) => candidate.id === item.contestInstanceId);
    return otherContest && otherContest.status !== 'not-held' && otherContest.scheduledAt.year === contest.scheduledAt.year && otherContest.scheduledAt.month === contest.scheduledAt.month;
  }).reduce((sum, item) => sum + item.allocatedCapacity, 0);
  if (otherLoads + input.allocatedCapacity > operations.availableCapacity) return err({ code: 'capacity-exceeded', message: '该考点同月已有其他赛事占用容量，分配后将超过当前可用机位。' });

  const provinceAssignments = state.resources.regional.contestAssignments.filter((item) => item.contestInstanceId === contest.id && item.provinceId === province.id && item.id !== existing?.id);
  if (input.role === 'primary' && provinceAssignments.some((item) => item.role === 'primary')) return err({ code: 'assignment-conflict', message: '同一省份在同一场赛事中只能设置一个主考点。' });
  if (!existing && state.resources.regional.contestAssignments.some((item) => item.id === input.assignmentId.trim())) return err({ code: 'duplicate-id', message: '赛事考点分配 ID 已存在。' });
  if (input.role === 'additional' && !provinceAssignments.some((item) => item.role === 'primary')) return err({ code: 'assignment-conflict', message: '请先为该省份设置主考点，再添加附加考点。' });

  const assignment: ContestSiteAssignment = {
    id: existing?.id ?? input.assignmentId.trim(), contestInstanceId: contest.id, examSiteId: site.id,
    provinceId: province.id, provinceName: province.name, commissionerName: province.commissionerName,
    cityId: site.cityId, cityName: site.cityName, hostSchoolName: site.hostSchoolName, supportedStage: stage,
    expectedParticipants: input.expectedParticipants, allocatedCapacity: input.allocatedCapacity,
    requiredStaffingUnits: input.requiredStaffingUnits ?? 0,
    requiredEquipmentUnits: input.requiredEquipmentUnits ?? 0, requiredVenueUnits: input.requiredVenueUnits ?? 0,
    siteCapacitySnapshot: site.operationalCapacity,
    networkReliabilitySnapshot: site.networkReliability, equipmentReliabilitySnapshot: site.equipmentReliability,
    siteAvailableCapacitySnapshot: operations.availableCapacity, siteOperationalConditionSnapshot: operations.condition,
    staffingReadinessSnapshot: operations.staffingReadiness, partnershipStatusSnapshot: partnership?.status ?? 'unconfirmed',
    role: input.role, assignedAt: occurredAt,
  };
  const assignments = existing
    ? state.resources.regional.contestAssignments.map((item) => item.id === existing.id ? assignment : item)
    : [...state.resources.regional.contestAssignments, assignment];
  return ok({ ...state, meta: { ...state.meta, updatedAt: occurredAt }, resources: { ...state.resources, regional: { ...state.resources.regional, contestAssignments: assignments } } });
};

export const removeExamSiteAssignment = (
  state: GameState,
  contestInstanceId: string,
  examSiteId: string,
  occurredAt: string,
): Result<GameState, RegionalError> => {
  if (state.timeline.phase !== 'free' || !iso(occurredAt)) return err({ code: 'invalid-input', message: '当前不能调整赛事考点分配。' });
  const contest = state.contests.instances.find((item) => item.id === contestInstanceId);
  if (!contest) return err({ code: 'contest-not-found', message: '赛事实例不存在。' });
  if (contest.status !== 'planned') return err({ code: 'contest-locked', message: '已执行赛事的考点分配不可删除。' });
  const assignment = state.resources.regional.contestAssignments.find((item) => item.contestInstanceId === contestInstanceId && item.examSiteId === examSiteId);
  if (!assignment) return err({ code: 'site-not-found', message: '该赛事没有此考点分配。' });
  if (contest.staffingAssignments.some((item) => item.examSiteId === examSiteId)) return err({ code: 'site-has-staffing-assignments', message: '请先移除该考点的人员排班，再移除考点分配。' });
  if (state.resources.reservations.some((item) => item.contestInstanceId === contestInstanceId && item.examSiteId === examSiteId && item.status === 'reserved')) return err({ code: 'site-has-resource-reservations', message: '请先释放该考点的设备/场地资源预留，再移除考点分配。' });
  if (assignment.role === 'primary' && state.resources.regional.contestAssignments.some((item) => item.contestInstanceId === contestInstanceId && item.provinceId === assignment.provinceId && item.role === 'additional')) return err({ code: 'assignment-conflict', message: '请先移除该省份的附加考点，再移除主考点。' });
  return ok({ ...state, meta: { ...state.meta, updatedAt: occurredAt }, resources: { ...state.resources, regional: { ...state.resources.regional, contestAssignments: state.resources.regional.contestAssignments.filter((item) => item.id !== assignment.id) } } });
};

export interface ContestSitePlan {
  readonly stage: RegionalContestStage;
  readonly assignments: readonly ContestSiteAssignment[];
  readonly expectedParticipants: number;
  readonly requiredParticipants: number;
  readonly allocatedCapacity: number;
  readonly requiredCapacity: number;
  readonly staffingCoverage: readonly { readonly examSiteId: string; readonly hostSchoolName: string; readonly requiredUnits: number; readonly assignedUnits: number; readonly shortfall: number }[];
  readonly resourceCoverage: readonly { readonly examSiteId: string; readonly hostSchoolName: string; readonly kind: 'equipment' | 'venue'; readonly requiredUnits: number; readonly allocatedUnits: number; readonly availableUnits: number; readonly reservedUnits: number; readonly shortfall: number }[];
  readonly sufficient: boolean;
  readonly reasons: readonly string[];
}

export const getContestSitePlan = (state: GameState, contestInstanceId: string): ContestSitePlan | null => {
  const contest = state.contests.instances.find((item) => item.id === contestInstanceId);
  if (!contest) return null;
  const stage = getRegionalContestStage(contest.definitionId);
  if (!stage) return null;
  const assignments = state.resources.regional.contestAssignments.filter((item) => item.contestInstanceId === contest.id);
  const expectedParticipants = assignments.reduce((sum, item) => sum + item.expectedParticipants, 0);
  const requiredParticipants = contest.definitionSnapshot.demandRules.expectedParticipants;
  const allocatedCapacity = assignments.reduce((sum, item) => sum + item.allocatedCapacity, 0);
  const requiredCapacity = contest.definitionSnapshot.demandRules.expectedParticipants + contest.definitionSnapshot.demandRules.maxDeviation;
  const staffingCoverage = assignments.map((assignment) => {
    const assignedUnits = contest.staffingAssignments.filter((item) => item.examSiteId === assignment.examSiteId).reduce((sum, item) => sum + item.units, 0);
    return { examSiteId: assignment.examSiteId, hostSchoolName: assignment.hostSchoolName, requiredUnits: assignment.requiredStaffingUnits, assignedUnits, shortfall: Math.max(0, assignment.requiredStaffingUnits - assignedUnits) };
  });
  const resourceCoverage = assignments.flatMap((assignment) => (['equipment', 'venue'] as const).map((kind) => {
    const requiredUnits = kind === 'equipment' ? assignment.requiredEquipmentUnits : assignment.requiredVenueUnits;
    const allocations = state.resources.siteAllocations.filter((item) => item.examSiteId === assignment.examSiteId &&
      state.resources.pools.find((pool) => pool.id === item.resourcePoolId)?.kind === kind);
    const allocatedUnits = allocations.reduce((sum, item) => sum + item.units, 0);
    const availableUnits = allocations.reduce((sum, allocation) => sum + getResourcePoolSiteOperationalCapacity(
      state.resources, allocation.resourcePoolId, assignment.examSiteId, contest.scheduledAt,
      state.resources.reservations.filter((reservation) => reservation.resourcePoolId === allocation.resourcePoolId &&
        reservation.examSiteId === assignment.examSiteId && reservation.status !== 'released' &&
        state.contests.instances.find((candidate) => candidate.id === reservation.contestInstanceId)?.scheduledAt.year === contest.scheduledAt.year &&
        state.contests.instances.find((candidate) => candidate.id === reservation.contestInstanceId)?.scheduledAt.month === contest.scheduledAt.month,
      ).reduce((total, reservation) => total + reservation.units, 0),
    ), 0);
    const reservedUnits = state.resources.reservations.filter((reservation) => reservation.examSiteId === assignment.examSiteId &&
      reservation.status !== 'released' && state.resources.pools.find((pool) => pool.id === reservation.resourcePoolId)?.kind === kind &&
      state.contests.instances.find((candidate) => candidate.id === reservation.contestInstanceId)?.id === contest.id)
      .reduce((sum, reservation) => sum + reservation.units, 0);
    return { examSiteId: assignment.examSiteId, hostSchoolName: assignment.hostSchoolName, kind, requiredUnits, allocatedUnits, availableUnits, reservedUnits, shortfall: Math.max(0, requiredUnits - reservedUnits) };
  }));
  const reasons: string[] = [];
  if (assignments.length === 0) reasons.push('尚未分配考点。');
  for (const assignment of assignments) {
    if (assignment.siteOperationalConditionSnapshot === 'suspended') reasons.push(assignment.hostSchoolName + ' 的运营状态为暂停承办。');
    if (assignment.staffingReadinessSnapshot === 'shortfall') reasons.push(assignment.hostSchoolName + ' 的考务保障存在缺口。');
    if (assignment.partnershipStatusSnapshot === 'paused') reasons.push(assignment.hostSchoolName + ' 的合作关系已暂停。');
    if (assignment.allocatedCapacity > assignment.siteAvailableCapacitySnapshot) reasons.push(assignment.hostSchoolName + ' 的分配容量超过当前可用机位。');
  }
  if (expectedParticipants !== requiredParticipants) reasons.push(`地区预计参赛人数合计 ${expectedParticipants}，必须与赛事总需求预测 ${requiredParticipants} 一致。`);
  if (allocatedCapacity < requiredCapacity) reasons.push(`考点容量合计 ${allocatedCapacity}，低于最大需求 ${requiredCapacity}。`);
  for (const coverage of staffingCoverage) if (coverage.shortfall > 0) reasons.push(`${coverage.hostSchoolName} 的考务人员保障缺少 ${coverage.shortfall} 服务单位。`);
  for (const coverage of resourceCoverage) {
    if (coverage.allocatedUnits < coverage.requiredUnits) reasons.push(`${coverage.hostSchoolName} 的${coverage.kind === 'equipment' ? '评测设备' : '场地'}资源映射不足：已分配 ${coverage.allocatedUnits} / 需求 ${coverage.requiredUnits} 单位。`);
    if (coverage.shortfall > 0) reasons.push(`${coverage.hostSchoolName} 的${coverage.kind === 'equipment' ? '评测设备' : '场地'}预留缺少 ${coverage.shortfall} 单位。`);
    if (coverage.reservedUnits > coverage.availableUnits) reasons.push(`${coverage.hostSchoolName} 的${coverage.kind === 'equipment' ? '评测设备' : '场地'}预留超过维护影响后的可用资源容量。`);
  }
  const provinceIds = new Set(assignments.map((item) => item.provinceId));
  const requiredProvinceId = contest.definitionId.startsWith('provincial-selection-')
    ? contest.definitionId.slice('provincial-selection-'.length)
    : null;
  if (requiredProvinceId !== null && provinceIds.size > 0 && (provinceIds.size !== 1 || !provinceIds.has(requiredProvinceId))) {
    reasons.push('省选实例只能使用所属省份的考点。');
  }
  for (const provinceId of provinceIds) {
    const primaryCount = assignments.filter((item) => item.provinceId === provinceId && item.role === 'primary').length;
    if (primaryCount !== 1) reasons.push(`省份 ${provinceId} 必须且只能设置一个主考点。`);
  }
  return { stage, assignments, expectedParticipants, requiredParticipants, allocatedCapacity, requiredCapacity, staffingCoverage, resourceCoverage, sufficient: reasons.length === 0, reasons };
};
