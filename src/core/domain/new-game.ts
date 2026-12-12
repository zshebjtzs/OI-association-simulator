import { err, ok, type Result } from '../shared/result';
import type { GameState } from './game-state';
import { createInitialFinanceState } from './finance/types';
import { createInitialResourcesState } from './resources/types';
import { createInitialTimeEngineState } from './time/types';
import { createInitialEventState } from './event/types';
import { createInitialTutorialState } from './tutorial/types';
import { createInitialParticipantState } from './participants/types';
import { createInitialNationalTeamState } from './national-team/types';
import { createInitialOrganizationState, type PersonnelMember } from './organization/types';
import { isValidOrganizationState } from './organization/validation';
import { createInitialCompetitionState } from './competition/problem-setting/types';
import { createInitialContestState } from './contest/types';
import { isValidGameTime, type GameTime } from './shared/game-time';
import { createRng, type RngState } from './shared/rng';

export interface NewGameOptions {
  readonly id: string;
  readonly createdAt: string;
  readonly initialTime: GameTime;
  readonly associationName: string;
  readonly rngSeed: number;
  readonly initialPersonnel?: readonly PersonnelMember[];
  readonly initialFunds?: number;
}

export type NewGameError =
  | { readonly code: 'invalid-id'; readonly message: string }
  | { readonly code: 'invalid-date'; readonly message: string }
  | { readonly code: 'invalid-time'; readonly message: string }
  | { readonly code: 'invalid-association-name'; readonly message: string }
  | { readonly code: 'invalid-rng-seed'; readonly message: string }
  | { readonly code: 'invalid-initial-personnel'; readonly message: string }
  | { readonly code: 'invalid-initial-funds'; readonly message: string };

export const createNewGame = (options: NewGameOptions): Result<GameState, NewGameError> => {
  if (options.id.trim().length === 0) {
    return err({ code: 'invalid-id', message: 'Game ID must not be empty.' });
  }

  if (Number.isNaN(Date.parse(options.createdAt))) {
    return err({ code: 'invalid-date', message: 'createdAt must be a valid date string.' });
  }

  if (!isValidGameTime(options.initialTime)) {
    return err({ code: 'invalid-time', message: 'Initial game time must contain a valid year and month.' });
  }

  if (options.initialPersonnel !== undefined && !Array.isArray(options.initialPersonnel)) {
    return err({ code: 'invalid-initial-personnel', message: 'Initial personnel data must be an array.' });
  }

  const initialOrganization = createInitialOrganizationState(options.initialPersonnel ?? []);
  if (!isValidOrganizationState(initialOrganization)) {
    return err({ code: 'invalid-initial-personnel', message: 'Initial personnel data is invalid.' });
  }

  const initialFunds = options.initialFunds ?? 0;
  if (!Number.isSafeInteger(initialFunds) || initialFunds < 0) {
    return err({ code: 'invalid-initial-funds', message: 'Initial funds must be a non-negative safe integer.' });
  }

  const associationName = options.associationName.trim();
  if (associationName.length === 0) {
    return err({
      code: 'invalid-association-name',
      message: 'Association name must not be empty.',
    });
  }

  let rng: RngState;
  try {
    rng = createRng(options.rngSeed);
  } catch {
    return err({ code: 'invalid-rng-seed', message: 'RNG seed must be an unsigned 32-bit integer.' });
  }

  return ok({
    meta: {
      id: options.id,
      createdAt: new Date(options.createdAt).toISOString(),
      updatedAt: new Date(options.createdAt).toISOString(),
    },
    time: { ...options.initialTime },
    timeline: createInitialTimeEngineState(),
    association: { name: associationName },
    finance: createInitialFinanceState(initialFunds),
    resources: createInitialResourcesState(),
    organization: initialOrganization,
    competition: createInitialCompetitionState(),
    contests: createInitialContestState(),
    rng,
    events: createInitialEventState(),
    tutorial: createInitialTutorialState(),
    participants: createInitialParticipantState(),
    nationalTeam: createInitialNationalTeamState(),
  });
};
