import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import {
  correctProblemDefect,
  createProblemSettingProject,
  startProblemSettingProject,
  verifyProblemSettingProject,
} from '../../domain/competition/problem-setting/engine';
import type { ProblemSettingError } from '../../domain/competition/problem-setting/engine';
import type { ProblemSettingProjectInput } from '../../domain/competition/problem-setting/types';
import { isValidProblemSettingRules } from '../../domain/competition/problem-setting/validation';

export type ProblemSettingCommand =
  | {
      readonly type: 'problem-setting.create';
      readonly project: ProblemSettingProjectInput;
      readonly occurredAt: string;
    }
  | {
      readonly type: 'problem-setting.start';
      readonly projectId: string;
      readonly occurredAt: string;
    }
  | {
      readonly type: 'problem-setting.verify';
      readonly projectId: string;
      readonly shouldVerify: boolean;
      readonly occurredAt: string;
    }
  | {
      readonly type: 'problem-setting.correct-defect';
      readonly projectId: string;
      readonly defectId: string;
      readonly occurredAt: string;
    };

export type ProblemSettingCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | ProblemSettingError;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const executeProblemSettingCommand = (
  state: GameState,
  input: unknown,
): Result<GameState, ProblemSettingCommandError> => {
  if (!isRecord(input) || typeof input.type !== 'string') {
    return err({ code: 'invalid-command', message: 'Problem-setting command must have a string type.' });
  }

  switch (input.type) {
    case 'problem-setting.create': {
      if (
        !isRecord(input.project) ||
        typeof input.project.id !== 'string' ||
        typeof input.project.competitionId !== 'string' ||
        typeof input.project.title !== 'string' ||
        !Array.isArray(input.project.teamMemberIds) ||
        !input.project.teamMemberIds.every((id) => typeof id === 'string') ||
        typeof input.project.leaderId !== 'string' ||
        typeof input.project.durationMonths !== 'number' ||
        !Number.isSafeInteger(input.project.durationMonths) ||
        !isValidProblemSettingRules(input.project.rules) ||
        typeof input.occurredAt !== 'string'
      ) {
        return err({
          code: 'invalid-command',
          message: 'problem-setting.create requires a project, team member list, and occurredAt.',
        });
      }
      return createProblemSettingProject(
        state,
        input.project as unknown as ProblemSettingProjectInput,
        input.occurredAt,
      );
    }

    case 'problem-setting.start':
      if (typeof input.projectId !== 'string' || typeof input.occurredAt !== 'string') {
        return err({ code: 'invalid-command', message: 'problem-setting.start requires projectId and occurredAt.' });
      }
      return startProblemSettingProject(state, input.projectId, input.occurredAt);

    case 'problem-setting.verify':
      if (
        typeof input.projectId !== 'string' ||
        typeof input.shouldVerify !== 'boolean' ||
        typeof input.occurredAt !== 'string'
      ) {
        return err({
          code: 'invalid-command',
          message: 'problem-setting.verify requires projectId, shouldVerify, and occurredAt.',
        });
      }
      return verifyProblemSettingProject(state, input.projectId, input.shouldVerify, input.occurredAt);

    case 'problem-setting.correct-defect':
      if (
        typeof input.projectId !== 'string' ||
        typeof input.defectId !== 'string' ||
        typeof input.occurredAt !== 'string'
      ) {
        return err({
          code: 'invalid-command',
          message: 'problem-setting.correct-defect requires projectId, defectId, and occurredAt.',
        });
      }
      return correctProblemDefect(state, input.projectId, input.defectId, input.occurredAt);

    default:
      return err({
        code: 'invalid-command',
        message: `Unknown problem-setting command: ${input.type}`,
      });
  }
};
