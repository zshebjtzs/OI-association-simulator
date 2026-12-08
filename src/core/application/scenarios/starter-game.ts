import { err, ok, type Result } from '../../shared/result';
import { createNewGame, type NewGameOptions } from '../../domain/new-game';
import type { GameState } from '../../domain/game-state';
import { executePersonnelCommand } from '../commands/personnel-command';
import { executeResourceCommand } from '../commands/resource-command';
import { noipContestDefinition } from '../../../data/competitions/noip';
import { evaluateDateTriggers } from '../../domain/event/engine';
import { coreEventDefinitions } from '../../../data/events/core';

export const STARTER_PERSONNEL = [
  { id: 'personnel-coordinator', name: '林知夏', problemSettingSkill: 82, stability: 86 },
  { id: 'personnel-judge', name: '周砚', problemSettingSkill: 76, stability: 90 },
  { id: 'personnel-technical', name: '许知远', problemSettingSkill: 70, stability: 92 },
] as const;

export const STARTER_INITIAL_FUNDS = 100_000;

/** Starter-scenario parameters are prototype content for exercising the first playable loop. */
export const STARTER_PROBLEM_SETTING_RULES = {
  quality: {
    skillWeight: 0.7,
    stabilityWeight: 0.3,
    leaderInfluence: 0.5,
    durationBonusPerMonth: 1,
    maxDurationBonusMonths: 2,
    randomAmplitude: 4,
  },
  difficulty: { easy: 30, medium: 50, hard: 20, randomShift: 5 },
  defects: {
    probability: { data: 0.12, statement: 0.1, difficulty: 0.12, quality: 0.08 },
    severityWeights: { low: 0.5, medium: 0.35, high: 0.15 },
    stabilityMitigation: 0.5,
  },
  verification: {
    detectionProbability: { low: 0.9, medium: 0.75, high: 0.55 },
    verificationCostUnits: 2,
    correctionCostUnits: 1,
  },
} as const;

export type StarterGameOptions = Pick<
  NewGameOptions,
  'id' | 'createdAt' | 'initialTime' | 'associationName' | 'rngSeed'
> & { readonly initialFunds?: number };

export type StarterGameError =
  | { readonly code: 'bootstrap-failed'; readonly message: string }
  | import('../../domain/new-game').NewGameError;

export const createStarterGame = (options: StarterGameOptions): Result<GameState, StarterGameError> => {
  const created = createNewGame({
    ...options,
    initialFunds: options.initialFunds ?? STARTER_INITIAL_FUNDS,
    initialPersonnel: STARTER_PERSONNEL,
  });
  if (!created.ok) return created;

  let state = created.value;
  const occurredAt = options.createdAt;

  const staffing = [
    { personnelId: 'personnel-coordinator', roles: ['event-coordinator'], capacityUnits: 2 },
    { personnelId: 'personnel-judge', roles: ['judge'], capacityUnits: 2 },
    { personnelId: 'personnel-technical', roles: ['technical-support', 'venue-support'], capacityUnits: 2 },
  ] as const;

  for (const person of staffing) {
    const roles = executePersonnelCommand(state, {
      type: 'personnel.set-contest-roles',
      personnelId: person.personnelId,
      roles: person.roles,
      occurredAt,
    });
    if (!roles.ok) return err({ code: 'bootstrap-failed', message: roles.error.message });
    const capacity = executePersonnelCommand(roles.value, {
      type: 'personnel.set-service-capacity',
      personnelId: person.personnelId,
      capacityUnits: person.capacityUnits,
      occurredAt,
    });
    if (!capacity.ok) return err({ code: 'bootstrap-failed', message: capacity.error.message });
    state = capacity.value;
  }

  for (const requirement of noipContestDefinition.resourceRequirements) {
    const pool = executeResourceCommand(state, {
      type: 'resource.create-pool',
      id: `starter-${requirement.kind}`,
      kind: requirement.kind,
      name: requirement.kind === 'personnel'
        ? '基础考务人员池'
        : requirement.kind === 'equipment'
          ? '基础评测设备池'
          : '基础竞赛场地池',
      capacityUnits: requirement.units,
      monthlyMaintenanceCostPerUnit: 0,
      occurredAt,
    });
    if (!pool.ok) return err({ code: 'bootstrap-failed', message: pool.error.message });
    state = pool.value;
  }

  return ok(evaluateDateTriggers(state, state.time, coreEventDefinitions, occurredAt));
};
