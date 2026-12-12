import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import { recordCompetitionResult, registerParticipant, registerParticipantForContest, registerParticipantForStage, registerParticipantForProvincialSelection, setParticipantProvince, type ParticipantError } from '../../domain/participants/engine';

export type ParticipantCommandError =
  | { readonly code: 'invalid-command'; readonly message: string }
  | ParticipantError;

export const executeParticipantCommand = (
  state: GameState,
  input: unknown,
): Result<GameState, ParticipantCommandError> => {
  if (typeof input !== 'object' || input === null || Array.isArray(input) ||
      typeof (input as Record<string, unknown>).type !== 'string') {
    return err({ code: 'invalid-command', message: 'Participant command must be an object with a type.' });
  }
  const command = input as Record<string, unknown>;
  if (command.type === 'participant.register') {
    if ((Object.keys(command).length !== 5 && Object.keys(command).length !== 6) ||
        !Object.keys(command).every((key) => ['type', 'id', 'name', 'schoolStage', 'provinceId', 'occurredAt'].includes(key)) ||
        typeof command.id !== 'string' || typeof command.name !== 'string' ||
        (command.schoolStage !== 'junior-high' && command.schoolStage !== 'senior-high') ||
        (command.provinceId !== undefined && command.provinceId !== null && typeof command.provinceId !== 'string') ||
        typeof command.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'participant.register requires id, name, schoolStage, and occurredAt.' });
    }
    return registerParticipant(state, {
      id: command.id,
      name: command.name,
      schoolStage: command.schoolStage,
      ...(command.provinceId === null || typeof command.provinceId === 'string' ? { provinceId: command.provinceId } : {}),
    }, command.occurredAt);
  }

  if (command.type === 'participant.set-province') {
    if (Object.keys(command).length !== 4 || typeof command.participantId !== 'string' ||
        (command.provinceId !== null && typeof command.provinceId !== 'string') ||
        typeof command.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'participant.set-province requires participantId, provinceId, and occurredAt.' });
    }
    return setParticipantProvince(state, {
      participantId: command.participantId,
      provinceId: command.provinceId,
    }, command.occurredAt);
  }
  if (command.type === 'participant.register-for-provincial-selection') {
    if (Object.keys(command).length !== 5 || typeof command.id !== 'string' ||
        typeof command.participantId !== 'string' || typeof command.contestInstanceId !== 'string' ||
        typeof command.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'participant.register-for-provincial-selection requires id, participantId, contestInstanceId, and occurredAt.' });
    }
    return registerParticipantForProvincialSelection(state, {
      id: command.id,
      participantId: command.participantId,
      contestInstanceId: command.contestInstanceId,
    }, command.occurredAt);
  }
  if (command.type === 'participant.register-for-contest') {
    if (Object.keys(command).length !== 5 || typeof command.id !== 'string' ||
        typeof command.participantId !== 'string' || typeof command.contestInstanceId !== 'string' ||
        typeof command.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'participant.register-for-contest requires an existing NOIP, NOI or NOI summer-camp instance, participantId, and occurredAt.' });
    }
    return registerParticipantForContest(state, {
      id: command.id,
      participantId: command.participantId,
      contestInstanceId: command.contestInstanceId,
    }, command.occurredAt);
  }
  if (command.type === 'participant.register-for-stage') {
    if (Object.keys(command).length !== 5 || typeof command.id !== 'string' ||
        typeof command.participantId !== 'string' || typeof command.competitionStage !== 'string' ||
        typeof command.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'participant.register-for-stage requires id, participantId, competitionStage, and occurredAt.' });
    }
    return registerParticipantForStage(state, {
      id: command.id,
      participantId: command.participantId,
      competitionStage: command.competitionStage as never,
    }, command.occurredAt);
  }
  if (command.type === 'participant.record-result') {
    if ((Object.keys(command).length !== 6 && Object.keys(command).length !== 7) ||
        typeof command.id !== 'string' || typeof command.participantId !== 'string' ||
        typeof command.competitionStage !== 'string' || typeof command.outcome !== 'string' ||
        (command.contestInstanceId !== undefined && typeof command.contestInstanceId !== 'string') ||
        typeof command.occurredAt !== 'string') {
      return err({ code: 'invalid-command', message: 'participant.record-result requires id, participantId, competitionStage, outcome, and occurredAt.' });
    }
    return recordCompetitionResult(state, {
      id: command.id,
      participantId: command.participantId,
      competitionStage: command.competitionStage as never,
      outcome: command.outcome as never,
      ...(typeof command.contestInstanceId === 'string' ? { contestInstanceId: command.contestInstanceId } : {}),
    }, command.occurredAt);
  }
  return err({ code: 'invalid-command', message: `Unknown participant command: ${String(command.type)}` });
};
