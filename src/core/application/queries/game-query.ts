import type { GameState } from '../../domain/game-state';

export interface GameOverview {
  readonly gameId: string;
  readonly associationName: string;
  readonly year: number;
  readonly month: number;
  readonly randomDrawCount: number;
  readonly timePhase: string;
}

export const getGameOverview = (state: GameState): GameOverview => ({
  gameId: state.meta.id,
  associationName: state.association.name,
  year: state.time.year,
  month: state.time.month,
  timePhase: state.timeline.phase,
  randomDrawCount: state.rng.draws,
});
