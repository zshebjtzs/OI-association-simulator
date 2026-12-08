import { err, type Result } from '../../shared/result';
import type { GameState } from '../../domain/game-state';
import { archivePlayerEvent, markPlayerEventRead, resolvePlayerEvent, type EventEngineError } from '../../domain/event/engine';
import type { EventEffectRegistry, EventHandlerRegistry } from '../../domain/event/registry';

export type EventCommand =
  | { readonly type: 'event.mark-read'; readonly eventId: string }
  | { readonly type: 'event.archive'; readonly eventId: string }
  | { readonly type: 'event.resolve'; readonly eventId: string; readonly choiceId: string; readonly occurredAt: string };

export type EventCommandError = EventEngineError | { readonly code: 'invalid-command'; readonly message: string };

export const executeEventCommand = (
  state: GameState,
  input: unknown,
  effects?: EventEffectRegistry,
  handlers?: EventHandlerRegistry,
): Result<GameState, EventCommandError> => {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return err({ code: 'invalid-command', message: 'Event command must be an object.' });
  }
  const command = input as Record<string, unknown>;
  if (typeof command.eventId !== 'string' || !command.eventId.trim()) {
    return err({ code: 'invalid-command', message: 'Event command requires an eventId.' });
  }
  switch (command.type) {
    case 'event.mark-read':
      return markPlayerEventRead(state, command.eventId);
    case 'event.archive':
      return archivePlayerEvent(state, command.eventId);
    case 'event.resolve':
      if (typeof command.choiceId !== 'string' || typeof command.occurredAt !== 'string') {
        return err({ code: 'invalid-command', message: 'Event resolution requires choiceId and occurredAt.' });
      }
      return resolvePlayerEvent(state, command.eventId, command.choiceId, command.occurredAt, effects, handlers);
    default:
      return err({ code: 'invalid-command', message: 'Unknown event command.' });
  }
};
