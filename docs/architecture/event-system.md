# Unified Event System

## Responsibilities

The event system has two separate channels:

- **Internal events** are typed, synchronous runtime messages emitted by business systems. They are not persisted as player-facing messages and do not automatically open UI.
- **Player events** are durable GameState.events records. They have presentation, priority, lifecycle, optional choices, and history.

The internal bus is deliberately transient. Business state remains the source of truth; player events are generated from observable business transitions and deterministic trigger keys.

## Event lifecycle

pending → active → resolved → archived

Alternative terminal states are cancelled and expired. Only one event may be active at a time. Notifications with no interruption policy remain in the inbox and never pause monthly resolution.

## Trigger types

- date: exact month, optionally restricted to a year.
- internal-event: reacts to a typed event from GameInternalEventMap.
- condition: delegates a named condition to TriggerRegistry; the engine does not embed business-specific condition logic.

Repeat policies:

- once: one instance per definition.
- each-occurrence: one instance per distinct source event or calendar occurrence.

Trigger keys and event IDs are deterministic so repeated delivery cannot create duplicate player events.

## Extensions

- EventRegistry: definitions and lookup.
- TriggerRegistry: registered condition predicates.
- EventEffectRegistry: pure state-transforming choice effects.
- EventHandlerRegistry: specialized TypeScript handlers for exceptional interactions.
- InternalEventBus: typed publish/subscribe for runtime business coordination.
- Player Event Orchestrator: converts registered triggers into persisted player events.

Handlers and effects must return a new state or an explicit error. They must not mutate the input state or perform external side effects. An event is marked resolved only after all its effects succeed.

## Monthly time integration

A task executor may emit internal events after returning a completed or business-failed result. The time engine commits that task result, then checks for a pending event with after-current-task interruption policy.

When another task remains, the event becomes active and the existing monthly resolution enters awaiting-decision. The pending decision points to the next task. After the player chooses, the event-aware executor resolves the event before executing that next task. The completed task is not replayed.

If the event occurs after the final task, it remains pending in the event center. The player must resolve it before advancing another month. Ordinary notifications never block time.

Do not add a second time state machine or a parallel monthly task cursor.

## Persistence

SaveFile v21 adds GameState.events. The v20 → v21 migration creates an empty event state. It does not infer historical notifications, decisions, or event outcomes. SaveFile v22 adds tutorial state separately; the tutorial system does not depend on the event system.

The active event ID must agree with the active monthly decision. A save containing an inconsistent active event is rejected rather than silently repaired.

## Adding a data-driven event

Example definition:

    import type { EventDefinition } from '../../core/domain/event/types';

    export const exampleEvent: EventDefinition = {
      id: 'example.business-update',
      title: '业务状态更新',
      category: 'notification',
      priority: 'normal',
      interruptPolicy: 'none',
      triggers: [
        { type: 'internal-event', eventType: 'contest.completed' },
      ],
      summary: '一项业务已经完成。',
      details: '查看关联对象，了解业务结果。',
      choices: [
        { id: 'acknowledge', label: '确认', effects: [] },
      ],
      repeatPolicy: 'each-occurrence',
    };

For a condition trigger, register its predicate with TriggerRegistry. For a new effect, register a pure handler with EventEffectRegistry. For exceptional interaction logic, declare a handler ID and register it with EventHandlerRegistry.

## Testing requirements

For every new event family, cover:

1. Trigger match and non-match.
2. Duplicate delivery and repeat policy.
3. Invalid choice and unknown handler/effect.
4. Effect failure without partial state commit.
5. Persistence and restore of pending/active state.
6. Time interruption and resume, including proof that completed tasks are not replayed.
