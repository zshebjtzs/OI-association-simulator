import type { GameTime } from '../shared/game-time';
import type {
  DefectSeverity,
  DefectStatus,
  DefectType,
  DifficultyDistribution,
  VerificationStatus,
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

export interface ContestDefinition {
  readonly id: string;
  readonly name: string;
  readonly calendarEntryId: string;
  readonly evaluationDimensions: readonly ContestEvaluationDimensionDefinition[];
}

export interface ContestInstanceInput {
  readonly id: string;
  readonly seasonStartYear: number;
  readonly problemSettingProjectId: string;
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

export interface ContestPostmortemReport {
  readonly id: string;
  readonly contestInstanceId: string;
  readonly definitionId: string;
  readonly generatedAt: string;
  readonly problemSettingProjectId: string;
  readonly problemSettingStatus: 'planned' | 'working' | 'awaiting-verification' | 'awaiting-corrections' | 'ready' | null;
  readonly problemSettingSnapshot: ProblemSettingSnapshot | null;
  readonly performance: ContestPerformance;
  readonly qualityAssessment: ContestQualityAssessment | null;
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
