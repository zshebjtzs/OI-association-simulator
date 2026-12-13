import type { ContestState } from '../contest/types';

export const REGIONAL_CONTEST_STAGES = ['csp-preliminary', 'csp-semifinal', 'noip', 'provincial-selection', 'noi', 'noi-summer-camp'] as const;
export type RegionalContestStage = (typeof REGIONAL_CONTEST_STAGES)[number];
export type RegionalUnitStatus = 'active' | 'inactive';
export type ExamSiteStatus = 'active' | 'suspended';
export type ExamSiteRole = 'primary' | 'additional';
export type SiteOperationalCondition = 'unassessed' | 'ready' | 'restricted' | 'suspended';
export type SiteStaffingReadiness = 'unknown' | 'adequate' | 'shortfall';
export type SitePartnershipStatus = 'active' | 'paused';

export interface ExamSiteOperations {
  readonly siteId: string;
  readonly condition: SiteOperationalCondition;
  readonly availableCapacity: number;
  readonly staffingReadiness: SiteStaffingReadiness;
  readonly note: string;
  readonly updatedAt: string;
}

export interface ExamSitePartnership {
  readonly id: string;
  readonly siteId: string;
  readonly status: SitePartnershipStatus;
  readonly establishedAt: string;
  readonly updatedAt: string;
}

export interface RegionalOperationRecord {
  readonly id: string;
  readonly siteId: string;
  readonly provinceId: string;
  readonly kind: 'operations-updated' | 'partnership-started' | 'partnership-paused' | 'partnership-restored';
  readonly previousCondition: SiteOperationalCondition | null;
  readonly nextCondition: SiteOperationalCondition | null;
  readonly availableCapacity: number;
  readonly note: string;
  readonly occurredAt: string;
}

export interface ProvincialOrganization {
  readonly id: string;
  readonly name: string;
  readonly commissionerName: string;
  readonly appointedAt: string;
  readonly status: RegionalUnitStatus;
  readonly createdAt: string;
}

export interface ExamSite {
  readonly id: string;
  readonly provinceId: string;
  readonly cityId: string;
  readonly cityName: string;
  readonly hostSchoolName: string;
  readonly supportedStages: readonly RegionalContestStage[];
  readonly operationalCapacity: number;
  readonly networkReliability: number;
  readonly equipmentReliability: number;
  readonly status: ExamSiteStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ContestSiteAssignment {
  readonly id: string;
  readonly contestInstanceId: string;
  readonly examSiteId: string;
  readonly provinceId: string;
  readonly provinceName: string;
  readonly commissionerName: string;
  readonly cityId: string;
  readonly cityName: string;
  readonly hostSchoolName: string;
  readonly supportedStage: RegionalContestStage;
  readonly expectedParticipants: number;
  readonly allocatedCapacity: number;
  readonly requiredStaffingUnits: number;
  readonly requiredEquipmentUnits: number;
  readonly requiredVenueUnits: number;
  readonly siteCapacitySnapshot: number;
  readonly networkReliabilitySnapshot: number;
  readonly equipmentReliabilitySnapshot: number;
  readonly siteAvailableCapacitySnapshot: number;
  readonly siteOperationalConditionSnapshot: SiteOperationalCondition;
  readonly staffingReadinessSnapshot: SiteStaffingReadiness;
  readonly partnershipStatusSnapshot: SitePartnershipStatus | 'unconfirmed';
  readonly role: ExamSiteRole;
  readonly assignedAt: string;
}

export interface RegionalNetworkState {
  readonly provinces: readonly ProvincialOrganization[];
  readonly examSites: readonly ExamSite[];
  readonly contestAssignments: readonly ContestSiteAssignment[];
  readonly siteOperations: readonly ExamSiteOperations[];
  readonly partnerships: readonly ExamSitePartnership[];
  readonly operationHistory: readonly RegionalOperationRecord[];
}

export const createInitialRegionalNetworkState = (): RegionalNetworkState => ({
  provinces: [],
  examSites: [],
  contestAssignments: [],
  siteOperations: [],
  partnerships: [],
  operationHistory: [],
});

export const getRegionalContestStage = (definitionId: string): RegionalContestStage | null => {
  if (typeof definitionId !== 'string') return null;
  if (definitionId === 'noip') return 'noip';
  if (definitionId === 'noi') return 'noi';
  if (definitionId === 'noi-summer-camp') return 'noi-summer-camp';
  if (definitionId.startsWith('provincial-selection-')) return 'provincial-selection';
  if (definitionId === 'csp-j-preliminary' || definitionId === 'csp-s-preliminary') return 'csp-preliminary';
  if (definitionId === 'csp-j-semifinal' || definitionId === 'csp-s-semifinal') return 'csp-semifinal';
  return null;
};

export const getContestDemandMaximum = (contests: ContestState, contestInstanceId: string): number | null => {
  const instance = contests.instances.find((item) => item.id === contestInstanceId);
  return instance ? instance.definitionSnapshot.demandRules.expectedParticipants + instance.definitionSnapshot.demandRules.maxDeviation : null;
};
