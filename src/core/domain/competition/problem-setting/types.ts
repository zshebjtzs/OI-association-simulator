import type { GameTime } from '../../shared/game-time';
import type { PersonnelMember } from '../../organization/types';

export type DefectType = 'data' | 'statement' | 'difficulty' | 'quality';
export type DefectSeverity = 'low' | 'medium' | 'high';
export type DefectStatus = 'latent' | 'discovered' | 'fixed';

export interface ProblemSettingRules {
  readonly quality: {
    readonly skillWeight: number;
    readonly stabilityWeight: number;
    readonly leaderInfluence: number;
    readonly durationBonusPerMonth: number;
    readonly maxDurationBonusMonths: number;
    readonly randomAmplitude: number;
  };
  readonly difficulty: {
    readonly easy: number;
    readonly medium: number;
    readonly hard: number;
    readonly randomShift: number;
  };
  readonly defects: {
    readonly probability: Readonly<Record<DefectType, number>>;
    readonly severityWeights: Readonly<Record<DefectSeverity, number>>;
    readonly stabilityMitigation: number;
  };
  readonly verification: {
    readonly detectionProbability: Readonly<Record<DefectSeverity, number>>;
    readonly verificationCostUnits: number;
    readonly correctionCostUnits: number;
  };
}

export interface DifficultyDistribution {
  readonly easy: number;
  readonly medium: number;
  readonly hard: number;
}

export interface ProblemSetDefect {
  readonly id: string;
  readonly type: DefectType;
  readonly severity: DefectSeverity;
  readonly status: DefectStatus;
}

export interface ProblemSetResult {
  readonly qualityScore: number;
  readonly difficultyDistribution: DifficultyDistribution;
  readonly defects: readonly ProblemSetDefect[];
}

export type ProblemSettingStatus =
  | 'planned'
  | 'working'
  | 'awaiting-verification'
  | 'awaiting-corrections'
  | 'ready';

export type VerificationStatus = 'not-started' | 'completed' | 'skipped';

export interface ProblemSettingProject {
  readonly id: string;
  readonly competitionId: string;
  readonly title: string;
  readonly teamMemberIds: readonly string[];
  readonly leaderId: string;
  readonly durationMonths: number;
  readonly rules: ProblemSettingRules;
  readonly status: ProblemSettingStatus;
  readonly startedAt: GameTime | null;
  readonly dueAt: GameTime | null;
  readonly result: ProblemSetResult | null;
  readonly verificationStatus: VerificationStatus;
  readonly resourceCostUnits: number;
}

export interface ProblemSettingProjectInput {
  readonly id: string;
  readonly competitionId: string;
  readonly title: string;
  readonly teamMemberIds: readonly string[];
  readonly leaderId: string;
  readonly durationMonths: number;
  readonly rules: ProblemSettingRules;
}

export interface CompetitionState {
  readonly problemSettingProjects: readonly ProblemSettingProject[];
}

export const createInitialCompetitionState = (): CompetitionState => ({
  problemSettingProjects: [],
});

export interface ProblemSettingTeamSnapshot {
  readonly members: readonly PersonnelMember[];
  readonly leader: PersonnelMember;
}
