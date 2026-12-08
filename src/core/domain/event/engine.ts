import { err, ok, type Result } from '../../shared/result';
import type { GameState } from '../game-state';
import type { GameTime } from '../shared/game-time';
import type {
  EventDefinition,
  InternalGameEvent,
  InternalEventType,
  PlayerEvent,
} from './types';
import { EventEffectRegistry as EffectRegistry, EventHandlerRegistry, TriggerRegistry } from './registry';
import type { EventEffectRegistry } from './registry';

export type EventEngineError =
  | { readonly code: 'event-not-found'; readonly message: string }
  | { readonly code: 'event-not-pending'; readonly message: string }
  | { readonly code: 'invalid-choice'; readonly message: string }
  | { readonly code: 'unknown-effect'; readonly message: string }
  | { readonly code: 'effect-failed'; readonly message: string }
  | { readonly code: 'invalid-timestamp'; readonly message: string };

const priorityRank = { critical: 0, high: 1, normal: 2, low: 3 } as const;
const isIsoTimestamp = (value: string): boolean =>
  !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;

const makeInstance = (
  state: GameState,
  definition: EventDefinition,
  id: string,
  occurredAt: string,
  sourceInternalEventId: string | null,
  gameTime: GameTime = state.time,
): PlayerEvent => ({
  id,
  definitionId: definition.id,
  handlerId: definition.handler ?? null,
  title: definition.title,
  category: definition.category,
  priority: definition.priority,
  interruptPolicy: definition.interruptPolicy,
  summary: definition.summary,
  details: definition.details,
  choices: definition.choices.map((choice) => ({
    ...choice,
    effects: choice.effects.map((effect) => ({ ...effect, config: { ...effect.config } })),
  })),
  createdAt: occurredAt,
  gameTime: { ...gameTime },
  status: 'pending',
  sourceInternalEventId,
  selectedChoiceId: null,
  resolvedAt: null,
  isRead: false,
});

const appendEvent = (state: GameState, event: PlayerEvent, triggerKey: string): GameState => {
  if (state.events.instances.some((item) => item.id === event.id)) return state;
  return {
    ...state,
    events: {
      ...state.events,
      instances: [...state.events.instances, event],
      processedTriggerKeys: state.events.processedTriggerKeys.includes(triggerKey)
        ? state.events.processedTriggerKeys
        : [...state.events.processedTriggerKeys, triggerKey],
    },
  };
};

export const publishInternalGameEvent = (
  state: GameState,
  event: InternalGameEvent,
  definitions: readonly EventDefinition[],
): GameState => {
  let next = state;
  for (const definition of definitions) {
    const matches = definition.triggers.some(
      (trigger) => trigger.type === 'internal-event' && trigger.eventType === event.type,
    );
    if (!matches) continue;
    const triggerKey = definition.repeatPolicy === 'once'
      ? 'once:' + definition.id
      : 'internal:' + definition.id + ':' + event.id;
    if (next.events.processedTriggerKeys.includes(triggerKey)) continue;
    next = appendEvent(
      next,
      makeInstance(next, definition, 'event:' + definition.id + ':' + event.id, event.occurredAt, event.id, event.gameTime),
      triggerKey,
    );
  }
  return next;
};

export const evaluateDateTriggers = (
  state: GameState,
  time: GameTime,
  definitions: readonly EventDefinition[],
  occurredAt: string,
): GameState => {
  let next = state;
  for (const definition of definitions) {
    for (const trigger of definition.triggers) {
      if (
        trigger.type !== 'date' ||
        trigger.month !== time.month ||
        (trigger.year !== undefined && trigger.year !== time.year)
      ) continue;
      const occurrence = time.year + '-' + String(time.month).padStart(2, '0');
      const triggerKey = definition.repeatPolicy === 'once'
        ? 'once:' + definition.id
        : 'date:' + definition.id + ':' + occurrence;
      if (next.events.processedTriggerKeys.includes(triggerKey)) continue;
      next = appendEvent(
        next,
        makeInstance(next, definition, 'event:' + definition.id + ':' + occurrence, occurredAt, null),
        triggerKey,
      );
    }
  }
  return next;
};

export const evaluateConditionTriggers = (
  state: GameState,
  definitions: readonly EventDefinition[],
  triggers: TriggerRegistry,
  occurredAt: string,
): GameState => {
  let next = state;
  for (const definition of definitions) {
    for (const trigger of definition.triggers) {
      if (trigger.type !== 'condition' || !triggers.evaluateCondition(next, trigger)) continue;
      const occurrence = next.time.year + '-' + String(next.time.month).padStart(2, '0');
      const triggerKey = definition.repeatPolicy === 'once'
        ? 'once:' + definition.id
        : 'condition:' + definition.id + ':' + occurrence;
      if (next.events.processedTriggerKeys.includes(triggerKey)) continue;
      next = appendEvent(
        next,
        makeInstance(next, definition, 'event:' + definition.id + ':' + occurrence, occurredAt, null),
        triggerKey,
      );
    }
  }
  return next;
};

export const getNextInterruptingEvent = (state: GameState): PlayerEvent | null =>
  [...state.events.instances]
    .filter((event) =>
      event.status === 'pending' &&
      event.interruptPolicy === 'after-current-task' &&
      event.choices.length > 0,
    )
    .sort((left, right) =>
      priorityRank[left.priority] - priorityRank[right.priority] ||
      Date.parse(left.createdAt) - Date.parse(right.createdAt) ||
      left.id.localeCompare(right.id),
    )[0] ?? null;

export const markPlayerEventRead = (state: GameState, eventId: string): Result<GameState, EventEngineError> => {
  const event = state.events.instances.find((item) => item.id === eventId);
  if (!event) return err({ code: 'event-not-found', message: 'The requested event does not exist.' });
  return ok({
    ...state,
    events: {
      ...state.events,
      instances: state.events.instances.map((item) => item.id === eventId ? { ...item, isRead: true } : item),
    },
  });
};

export const archivePlayerEvent = (state: GameState, eventId: string): Result<GameState, EventEngineError> => {
  const event = state.events.instances.find((item) => item.id === eventId);
  if (!event) return err({ code: 'event-not-found', message: 'The requested event does not exist.' });
  if (event.status !== 'resolved' && event.status !== 'cancelled' && event.status !== 'expired') {
    return err({ code: 'event-not-pending', message: 'Only completed events can be archived.' });
  }
  return ok({
    ...state,
    events: {
      ...state.events,
      instances: state.events.instances.map((item) => item.id === eventId ? { ...item, status: 'archived' } : item),
    },
  });
};

export const resolvePlayerEvent = (
  state: GameState,
  eventId: string,
  choiceId: string,
  occurredAt: string,
  effects: EventEffectRegistry = new EffectRegistry(),
  handlers: EventHandlerRegistry = new EventHandlerRegistry(),
): Result<GameState, EventEngineError> => {
  if (!isIsoTimestamp(occurredAt)) return err({ code: 'invalid-timestamp', message: 'occurredAt must be an ISO timestamp.' });
  const event = state.events.instances.find((item) => item.id === eventId);
  if (!event) return err({ code: 'event-not-found', message: 'The requested event does not exist.' });
  if (event.status !== 'pending' && event.status !== 'active') {
    return err({ code: 'event-not-pending', message: 'The event is no longer awaiting a decision.' });
  }
  const choice = event.choices.find((item) => item.id === choiceId);
  if (!choice) return err({ code: 'invalid-choice', message: 'The selected choice is not available.' });

  let next = state;
  if (event.handlerId) {
    const handler = handlers.get(event.handlerId);
    if (!handler) return err({ code: 'unknown-effect', message: 'No specialized event handler is registered for "' + event.handlerId + '".' });
    const handled = handler(next, event, choiceId, occurredAt);
    if (!handled.ok) return err({ code: 'effect-failed', message: handled.error.message });
    next = handled.value;
  }
  for (const effect of choice.effects) {
    const handler = effects.get(effect.type);
    if (!handler) return err({ code: 'unknown-effect', message: 'No event effect handler is registered for "' + effect.type + '".' });
    const result = handler(next, effect.config, event);
    if (!result.ok) return err({ code: 'effect-failed', message: result.error.message });
    next = result.value;
  }

  return ok({
    ...next,
    events: {
      ...next.events,
      activeEventId: next.events.activeEventId === eventId ? null : next.events.activeEventId,
      instances: next.events.instances.map((item) => item.id === eventId
        ? { ...item, status: 'resolved', selectedChoiceId: choiceId, resolvedAt: occurredAt, isRead: true }
        : item),
    },
  });
};

export const getEventCategoryLabel = (category: PlayerEvent['category']): string => ({
  major: '重大事件',
  notification: '普通通知',
  warning: '风险预警',
  operation: '经营日志',
  report: '历史报告',
})[category];

export const isBlockingEventPending = (state: GameState): boolean =>
  state.events.instances.some((event) =>
    event.status === 'pending' && event.interruptPolicy !== 'none' && event.choices.length > 0,
  );

export const getEventTriggerTypes = (definitions: readonly EventDefinition[]): readonly InternalEventType[] =>
  [...new Set(definitions.flatMap((definition) =>
    definition.triggers.flatMap((trigger) => trigger.type === 'internal-event' ? [trigger.eventType] : []),
  ))];
