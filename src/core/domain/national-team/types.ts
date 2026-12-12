import type { GameTime } from '../shared/game-time';

export type NationalTeamIoiAward = 'gold' | 'silver' | 'bronze' | 'honorable-mention' | 'no-award';

export interface NationalTrainingTeamMember {
  readonly participantId: string;
  readonly noiRegistrationId: string;
  readonly noiResultId: string;
}

export interface WinterCampAttendance {
  readonly participantId: string;
  readonly attendance: 'attended' | 'absent';
}

export interface NationalTeamIoiResult {
  readonly participantId: string;
  readonly award: NationalTeamIoiAward;
}

export interface NationalTeamCycle {
  readonly id: string;
  readonly seasonStartYear: number;
  readonly noiContestInstanceId: string;
  readonly noiReportId: string;
  readonly trainingTeam: {
    readonly members: readonly NationalTrainingTeamMember[];
    readonly selectedAt: string | null;
  };
  readonly winterCamp: {
    readonly scheduledAt: GameTime;
    readonly status: 'not-recorded' | 'completed' | 'not-held';
    readonly attendance: readonly WinterCampAttendance[];
    readonly recordedAt: string | null;
  };
  readonly training: {
    readonly participantIds: readonly string[];
    readonly completedAt: string | null;
  };
  readonly nationalTeam: {
    readonly participantIds: readonly string[];
    readonly selectedAt: string | null;
  };
  readonly ioi: {
    readonly scheduledAt: GameTime | null;
    readonly participantIds: readonly string[];
    readonly status: 'not-scheduled' | 'planned' | 'completed' | 'not-held';
    readonly results: readonly NationalTeamIoiResult[];
    readonly recordedAt: string | null;
  };
}

export interface NationalTeamState {
  readonly cycles: readonly NationalTeamCycle[];
}

export const createInitialNationalTeamState = (): NationalTeamState => ({ cycles: [] });
