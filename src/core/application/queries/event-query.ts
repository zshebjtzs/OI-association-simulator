import type { GameState } from '../../domain/game-state';
import type { EventCategory, EventPriority, EventStatus, PlayerEvent } from '../../domain/event/types';

export interface EventCenterSnapshot {
  readonly pending: readonly PlayerEvent[];
  readonly history: readonly PlayerEvent[];
  readonly unreadCount: number;
  readonly warningCount: number;
  readonly criticalCount: number;
}

const priorityRank: Record<EventPriority, number> = { critical: 0, high: 1, normal: 2, low: 3 };
const categoryRank: Record<EventCategory, number> = { major: 0, warning: 1, notification: 2, operation: 3, report: 4 };

const sortEvents = (events: readonly PlayerEvent[]): PlayerEvent[] =>
  [...events].sort((left, right) =>
    priorityRank[left.priority] - priorityRank[right.priority] ||
    categoryRank[left.category] - categoryRank[right.category] ||
    Date.parse(right.createdAt) - Date.parse(left.createdAt),
  );

export const getEventCenterSnapshot = (state: GameState): EventCenterSnapshot => {
  const pending = sortEvents(state.events.instances.filter((event) => event.status === 'pending' || event.status === 'active'));
  const history = sortEvents(state.events.instances.filter((event) => event.status !== 'pending' && event.status !== 'active'));
  return {
    pending,
    history,
    unreadCount: state.events.instances.filter((event) => !event.isRead && event.status !== 'archived').length,
    warningCount: pending.filter((event) => event.category === 'warning').length,
    criticalCount: pending.filter((event) => event.priority === 'critical' || event.priority === 'high').length,
  };
};
