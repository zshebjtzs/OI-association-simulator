import type { GameTime } from './shared/game-time';
import type { RngState } from './shared/rng';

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
  readonly association: AssociationState;
  readonly rng: RngState;
}
