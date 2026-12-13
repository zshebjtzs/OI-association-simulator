import type { GameTime } from '../shared/game-time';
import type { RegionalContestStage } from '../resources/regional-types';
import type {
  DefectSeverity,
  DefectStatus,
  DefectType,
  DifficultyDistribution,
  VerificationStatus,
  ProblemSettingStatus,
} from '../competition/problem-setting/types';

export type ContestOutcomeStatus = 'completed' | 'degraded' | 'not-held';
export type ContestInstanceStatus = 'planned' | ContestOutcomeStatus;

export type ContestEvaluationSource =
  | 'problem-setting-quality'
  | 'verification-status'
  | 'defect-exposure';

export interface ContestEvaluationDimensionDefinition {
  readonly id: string;
  readonly label: string;
  readonly source: ContestEvaluationSource;
}

export interface ContestRiskRules {
  readonly probabilityBySeverity: Readonly<Record<DefectSeverity, number>>;
  readonly verifiedMultiplier: number;
  readonly skippedMultiplier: number;
  readonly impactBySeverity: Readonly<Record<DefectSeverity, number>>;
}

export interface ContestExternalImpactRules {
  readonly qualityBaseline: number;
  readonly qualityWeight: number;
  readonly completedBonus: number;
  readonly degradedPenalty: number;
  readonly notHeldPenalty: number;
  readonly incidentPenaltyPerImpact: number;
  readonly maxChange: number;
  readonly cooperationOpportunityThreshold: number;
}

export interface ContestExternalImpact {
  readonly recognitionValue: number;
  readonly opportunityGenerated: boolean;
}

export interface ContestExperienceRules {
  readonly baseUnits: number;
  readonly scale: number;
  readonly scaleWeight: number;
  readonly complexityWeight: number;
  readonly qualityWeight: number;
  readonly completedMultiplier: number;
  readonly degradedMultiplier: number;
  readonly riskReductionPerUnit: number;
  readonly maxRiskReduction: number;
}

export interface ContestResourceRequirement {
  readonly kind: 'personnel' | 'equipment' | 'venue';
  readonly units: number;
}

export interface ContestDemandRules {
  readonly expectedParticipants: number;
  readonly maxDeviation: number;
}

export interface ContestOperatingCostRules {
  readonly fixedCost: number;
  readonly costPerParticipant: number;
  readonly personnelServiceCostPerUnit: number;
  readonly equipmentReservationCostPerUnit: number;
  readonly venueReservationCostPerUnit: number;
}

export interface ContestResourceUsageAssessment {
  readonly source: 'simulated' | 'historical-unavailable';
  readonly participants: number | null;
  readonly reservationUnits: Readonly<Record<'personnel' | 'equipment' | 'venue', number>>;
  readonly staffingServiceUnits: number;
  readonly costBreakdown: Readonly<{
    fixed: number;
    participation: number;
    personnel: number;
    equipment: number;
    venue: number;
    total: number;
  }>;
}

export interface ContestStaffingAssignment {
  readonly personnelId: string;
  /** null means contest-wide coordination, not coverage for a specific exam site. */
  readonly examSiteId: string | null;
  readonly role: import('../organization/types').ContestPersonnelRole;
  readonly units: number;
  readonly assignedAt: string;
}

export interface ContestDefinition {
  readonly id: string;
  readonly name: string;
  readonly calendarEntryId: string;
  readonly resourceRequirements: readonly ContestResourceRequirement[];
  readonly demandRules: ContestDemandRules;
  readonly operatingCostRules: ContestOperatingCostRules;
  readonly evaluationDimensions: readonly ContestEvaluationDimensionDefinition[];
  readonly riskRules: ContestRiskRules;
  readonly experienceRules: ContestExperienceRules;
  readonly externalImpactRules: ContestExternalImpactRules;
}

export interface ContestInstanceInput {
  readonly id: string;
  readonly seasonStartYear: number;
  readonly problemSettingProjectId: string;
  readonly demandRules?: ContestDemandRules;
}

export interface ContestInstance {
  readonly id: string;
  readonly definitionId: string;
  readonly definitionSnapshot: ContestDefinition;
  readonly seasonId: string;
  readonly seasonStartYear: number;
  readonly calendarEntryId: string;
  readonly scheduledAt: GameTime;
  readonly problemSettingProjectId: string;
  readonly staffingAssignments: readonly ContestStaffingAssignment[];
  readonly status: ContestInstanceStatus;
  readonly resultReportId: string | null;
}

export interface ProblemSettingSnapshot {
  readonly projectId: string;
  readonly qualityScore: number;
  readonly difficultyDistribution: DifficultyDistribution;
  readonly defects: readonly {
    readonly id: string;
    readonly type: DefectType;
    readonly severity: DefectSeverity;
    readonly status: DefectStatus;
  }[];
  readonly verificationStatus: VerificationStatus;
  readonly resourceCostUnits: number;
}

export type ContestEvaluationEvidence =
  | { readonly kind: 'score'; readonly value: number }
  | { readonly kind: 'status'; readonly value: string }
  | {
      readonly kind: 'defect-counts';
      readonly latent: number;
      readonly discovered: number;
      readonly fixed: number;
    };

export interface ContestQualityDimension {
  readonly id: string;
  readonly label: string;
  readonly evidence: ContestEvaluationEvidence;
}

export interface ContestQualityAssessment {
  readonly dimensions: readonly ContestQualityDimension[];
  readonly overview: string;
}

export type ContestRiskOutcome = 'prevented' | 'occurred' | 'not-occurred';

export interface ContestRiskEvaluation {
  readonly defectId: string;
  readonly defectType: DefectType;
  readonly severity: DefectSeverity;
  readonly sourceStatus: DefectStatus;
  readonly probability: number;
  readonly outcome: ContestRiskOutcome;
}

export interface ContestRiskIncident {
  readonly id: string;
  readonly defectId: string;
  readonly defectType: DefectType;
  readonly severity: DefectSeverity;
  readonly impact: number;
}

export interface ContestRiskAssessment {
  readonly evaluations: readonly ContestRiskEvaluation[];
  readonly actualIncidents: readonly ContestRiskIncident[];
  readonly potentialDefectCount: number;
  readonly unexposedDefectCount: number;
  readonly applicableExperienceUnits: number;
  readonly experienceRiskMultiplier: number;
  readonly totalImpact: number;
}

export interface ContestExperienceImpact {
  readonly units: number;
  readonly qualityScore: number;
  readonly scale: number;
  readonly complexity: number;
  readonly outcomeMultiplier: number;
}

export interface ContestPerformance {
  readonly status: ContestOutcomeStatus;
  readonly scheduledAt: GameTime;
  readonly completedAt: GameTime;
  readonly issueCodes: readonly string[];
}

export interface ContestLongTermImpact {
  readonly id: string;
  readonly category: 'organizational-experience' | 'external-recognition' | 'cooperation-opportunity';
  readonly description: string;
  readonly value: number;
}

export interface ContestReportNote {
  readonly kind: 'fact' | 'assessment' | 'inference';
  readonly text: string;
}

export interface ContestParticipationResult {
  readonly source: 'simulated' | 'historical-unavailable';
  readonly expectedDemand: number;
  readonly minimumDemand: number;
  readonly maximumDemand: number;
  readonly registeredParticipants: number | null;
}

export interface ContestSiteStaffingCoverageSnapshot {
  readonly requiredUnits: number;
  readonly assignedUnits: number;
  readonly shortfall: number;
}

export interface ContestSiteResourceCoverageSnapshot {
  readonly requiredUnits: number;
  readonly allocatedUnits: number;
  readonly availableUnits: number;
  readonly reservedUnits: number;
  readonly shortfall: number;
}

export interface ContestSiteReadinessSnapshot {
  readonly assignmentId: string;
  readonly examSiteId: string;
  readonly provinceId: string;
  readonly provinceName: string;
  readonly cityId: string;
  readonly cityName: string;
  readonly hostSchoolName: string;
  readonly role: 'primary' | 'additional';
  readonly supportedStage: RegionalContestStage;
  readonly expectedParticipants: number;
  readonly allocatedCapacity: number;
  readonly siteCapacitySnapshot: number;
  readonly siteAvailableCapacitySnapshot: number;
  readonly siteOperationalConditionSnapshot: 'unassessed' | 'ready' | 'restricted' | 'suspended';
  readonly staffingReadinessSnapshot: 'unknown' | 'adequate' | 'shortfall';
  readonly partnershipStatusSnapshot: 'active' | 'paused' | 'unconfirmed';
  readonly networkReliabilitySnapshot: number;
  readonly equipmentReliabilitySnapshot: number;
  readonly staffingCoverage: ContestSiteStaffingCoverageSnapshot;
  readonly equipmentCoverage: ContestSiteResourceCoverageSnapshot;
  readonly venueCoverage: ContestSiteResourceCoverageSnapshot;
}

export interface ContestPostmortemReport {
  readonly id: string;
  readonly contestInstanceId: string;
  readonly definitionId: string;
  readonly generatedAt: string;
  readonly problemSettingProjectId: string;
  readonly problemSettingStatus: ProblemSettingStatus;
  readonly problemSettingSnapshot: ProblemSettingSnapshot | null;
  readonly performance: ContestPerformance;
  readonly participation: ContestParticipationResult;
  readonly resourceUsage: ContestResourceUsageAssessment | null;
  readonly siteReadinessSnapshot: readonly ContestSiteReadinessSnapshot[];
  readonly qualityAssessment: ContestQualityAssessment | null;
  readonly riskAssessment: ContestRiskAssessment | null;
  readonly experienceImpact: ContestExperienceImpact | null;
  readonly externalImpact: ContestExternalImpact | null;
  readonly financialSettlementId: string | null;
  readonly longTermImpacts: readonly ContestLongTermImpact[];
  readonly notes: readonly ContestReportNote[];
}

export interface ContestState {
  readonly instances: readonly ContestInstance[];
  readonly reports: readonly ContestPostmortemReport[];
}

export const createInitialContestState = (): ContestState => ({
  instances: [],
  reports: [],
});
