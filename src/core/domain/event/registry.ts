import type { GameState } from '../game-state';
import type { Result } from '../../shared/result';
import type {
  EventDefinition,
  EventEffect,
  EventTrigger,
  GameInternalEventMap,
  InternalEventType,
  PlayerEvent,
} from './types';

export type EventEffectHandler = (
  state: GameState,
  config: EventEffect['config'],
  event: PlayerEvent,
) => Result<GameState, { readonly code: 'effect-failed'; readonly message: string }>;

export class EventRegistry {
  private readonly definitions = new Map<string, EventDefinition>();

  public register(definition: EventDefinition): void {
    if (!definition.id.trim() || this.definitions.has(definition.id)) {
      throw new Error('Event definition IDs must be non-empty and unique.');
    }
    this.definitions.set(definition.id, definition);
  }

  public get(id: string): EventDefinition | undefined {
    return this.definitions.get(id);
  }

  public getAll(): readonly EventDefinition[] {
    return [...this.definitions.values()];
  }

  public findByTrigger(predicate: (trigger: EventTrigger) => boolean): readonly EventDefinition[] {
    return this.getAll().filter((definition) => definition.triggers.some(predicate));
  }
}

export class EventEffectRegistry {
  private readonly handlers = new Map<string, EventEffectHandler>();

  public register(id: string, handler: EventEffectHandler): void {
    if (!id.trim() || this.handlers.has(id)) throw new Error('Event effect IDs must be non-empty and unique.');
    this.handlers.set(id, handler);
  }

  public get(id: string): EventEffectHandler | undefined {
    return this.handlers.get(id);
  }
}

type Listener<K extends InternalEventType> = (payload: GameInternalEventMap[K], eventId: string) => void;

export class InternalEventBus {
  private readonly listeners = new Map<InternalEventType, Set<(payload: never, eventId: string) => void>>();

  public subscribe<K extends InternalEventType>(type: K, listener: Listener<K>): () => void {
    const bucket = this.listeners.get(type) ?? new Set<(payload: never, eventId: string) => void>();
    bucket.add(listener as (payload: never, eventId: string) => void);
    this.listeners.set(type, bucket);
    return () => bucket.delete(listener as (payload: never, eventId: string) => void);
  }

  public publish<K extends InternalEventType>(type: K, payload: GameInternalEventMap[K], eventId: string): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(payload as never, eventId);
    }
  }
}

export const createEventRegistry = (definitions: readonly EventDefinition[]): EventRegistry => {
  const registry = new EventRegistry();
  for (const definition of definitions) registry.register(definition);
  return registry;
};
