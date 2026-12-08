import type { GameTime } from '../shared/game-time';

export type EventCategory = 'major' | 'notification' | 'warning' | 'operation' | 'report';
export type EventPriority = 'critical' | 'high' | 'normal' | 'low';
export type EventStatus = 'pending' | 'active' | 'resolved' | 'archived' | 'cancelled' | 'expired';
export type InterruptPolicy = 'none' | 'after-current-task';

export type EventTrigger =
  | { readonly type: 'date'; readonly month: number; readonly year?: number }
  | { readonly type: 'internal-event'; readonly eventType: InternalEventType }
  | { readonly type: 'condition'; readonly conditionId: string; readonly config: Readonly<Record<string, string | number | boolean | null>> };

export interface EventEffect {
  readonly type: string;
  readonly config: Readonly<Record<string, string | number | boolean | null>>;
}

export interface EventChoice {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly effects: readonly EventEffect[];
}

export interface EventDefinition {
  readonly id: string;
  readonly title: string;
  readonly category: EventCategory;
  readonly priority: EventPriority;
  readonly interruptPolicy: InterruptPolicy;
  readonly triggers: readonly EventTrigger[];
  readonly summary: string;
  readonly details: string;
  readonly choices: readonly EventChoice[];
  readonly repeatPolicy: 'once' | 'each-occurrence';
  readonly handler?: string;
}

export interface PlayerEvent {
  readonly id: string;
  readonly definitionId: string;
  readonly handlerId: string | null;
  readonly title: string;
  readonly category: EventCategory;
  readonly priority: EventPriority;
  readonly interruptPolicy: InterruptPolicy;
  readonly summary: string;
  readonly details: string;
  readonly choices: readonly EventChoice[];
  readonly createdAt: string;
  readonly gameTime: GameTime;
  readonly status: EventStatus;
  readonly sourceInternalEventId: string | null;
  readonly selectedChoiceId: string | null;
  readonly resolvedAt: string | null;
  readonly isRead: boolean;
}

export interface EventState {
  readonly instances: readonly PlayerEvent[];
  readonly activeEventId: string | null;
  readonly processedTriggerKeys: readonly string[];
}

export interface GameInternalEventMap {
  'problem-setting.completed': { readonly projectId: string };
  'contest.completed': { readonly contestInstanceId: string; readonly reportId: string };
  'contest.not-held': { readonly contestInstanceId: string; readonly reportId: string };
  'resource.maintenance.shortfall': { readonly year: number; readonly month: number; readonly shortfall: number };
}

export type InternalEventType = keyof GameInternalEventMap;

export interface InternalGameEvent<K extends InternalEventType = InternalEventType> {
  readonly id: string;
  readonly type: K;
  readonly payload: GameInternalEventMap[K];
  readonly occurredAt: string;
  readonly gameTime: GameTime;
}

export const createInitialEventState = (): EventState => ({
  instances: [],
  activeEventId: null,
  processedTriggerKeys: [],
});
