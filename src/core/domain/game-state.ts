import type { CompetitionState } from './competition/problem-setting/types';
import type { FinanceState } from './finance/types';
import type { ResourcesState } from './resources/types';
import type { ContestState } from './contest/types';
import type { OrganizationState } from './organization/types';
import type { TimeEngineState } from './time/types';
import type { GameTime } from './shared/game-time';
import type { RngState } from './shared/rng';
import type { EventState } from './event/types';
import type { TutorialState } from './tutorial/types';
import type { ParticipantState } from './participants/types';
import type { NationalTeamState } from './national-team/types';

export interface GameMeta {
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AssociationState {
  readonly name: string;
}

export interface GameState {
  readonly meta: GameMeta;
  readonly time: GameTime;
  readonly timeline: TimeEngineState;
  readonly association: AssociationState;
  readonly finance: FinanceState;
  readonly resources: ResourcesState;
  readonly organization: OrganizationState;
  readonly competition: CompetitionState;
  readonly contests: ContestState;
  readonly rng: RngState;
  readonly events: EventState;
  readonly tutorial: TutorialState;
  readonly participants: ParticipantState;
  readonly nationalTeam: NationalTeamState;
}
