import type { EventState, PlayerEvent } from './types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const exact = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const actual = Reflect.ownKeys(value);
  return actual.length === keys.length && actual.every((key) => typeof key === 'string' && keys.includes(key));
};
const string = (value: unknown): value is string => typeof value === 'string';
const iso = (value: unknown): value is string =>
  string(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
const categories = ['major', 'notification', 'warning', 'operation', 'report'];
const priorities = ['critical', 'high', 'normal', 'low'];
const statuses = ['pending', 'active', 'resolved', 'archived', 'cancelled', 'expired'];

const isPlayerEvent = (value: unknown): value is PlayerEvent => {
  if (!isRecord(value) || !exact(value, [
    'id', 'definitionId', 'handlerId', 'title', 'category', 'priority', 'interruptPolicy', 'summary',
    'details', 'choices', 'createdAt', 'gameTime', 'status', 'sourceInternalEventId',
    'selectedChoiceId', 'resolvedAt', 'isRead',
  ])) return false;
  if (
    !string(value.id) || !value.id.trim() ||
    !string(value.definitionId) || !value.definitionId.trim() ||
    !(value.handlerId === null || (string(value.handlerId) && value.handlerId.trim().length > 0)) ||
    !string(value.title) || !value.title.trim() ||
    !categories.includes(String(value.category)) ||
    !priorities.includes(String(value.priority)) ||
    (value.interruptPolicy !== 'none' && value.interruptPolicy !== 'after-current-task') ||
    !string(value.summary) || !string(value.details) ||
    !Array.isArray(value.choices) ||
    !iso(value.createdAt) ||
    !isRecord(value.gameTime) ||
    !Number.isSafeInteger(value.gameTime.year) ||
    !Number.isSafeInteger(value.gameTime.month) ||
    Number(value.gameTime.month) < 1 || Number(value.gameTime.month) > 12 ||
    !statuses.includes(String(value.status)) ||
    !(value.sourceInternalEventId === null || (string(value.sourceInternalEventId) && value.sourceInternalEventId.length > 0)) ||
    !(value.selectedChoiceId === null || (string(value.selectedChoiceId) && value.selectedChoiceId.length > 0)) ||
    !(value.resolvedAt === null || iso(value.resolvedAt)) ||
    typeof value.isRead !== 'boolean'
  ) return false;

  const choiceIds = new Set<string>();
  for (const choice of value.choices) {
    if (!isRecord(choice) || !exact(choice, ['id', 'label', 'description', 'effects']) && !exact(choice, ['id', 'label', 'effects'])) return false;
    if (!string(choice.id) || !choice.id.trim() || choiceIds.has(choice.id) || !string(choice.label) || !choice.label.trim() || !Array.isArray(choice.effects)) return false;
    choiceIds.add(choice.id);
    if (choice.description !== undefined && !string(choice.description)) return false;
    for (const effect of choice.effects) {
      if (!isRecord(effect) || !exact(effect, ['type', 'config']) || !string(effect.type) || !effect.type.trim() || !isRecord(effect.config)) return false;
      if (Object.values(effect.config).some((item) =>
        item !== null && typeof item !== 'string' && typeof item !== 'boolean' &&
        !(typeof item === 'number' && Number.isFinite(item)),
      )) return false;
    }
  }

  if (value.status === 'resolved' || value.status === 'archived') {
    if (!string(value.selectedChoiceId) || !iso(value.resolvedAt)) return false;
    if (!choiceIds.has(value.selectedChoiceId)) return false;
  } else if (value.selectedChoiceId !== null || value.resolvedAt !== null) return false;
  return true;
};

export const isValidEventState = (value: unknown): value is EventState => {
  if (
    !isRecord(value) ||
    !exact(value, ['instances', 'activeEventId', 'processedTriggerKeys']) ||
    !Array.isArray(value.instances) ||
    !value.instances.every(isPlayerEvent) ||
    !Array.isArray(value.processedTriggerKeys) ||
    !value.processedTriggerKeys.every((item) => string(item) && item.length > 0) ||
    new Set(value.processedTriggerKeys).size !== value.processedTriggerKeys.length ||
    new Set(value.instances.map((event) => event.id)).size !== value.instances.length ||
    !(value.activeEventId === null || (string(value.activeEventId) && value.instances.some((event) => event.id === value.activeEventId && event.status === 'active')))
  ) return false;

  const activeEvents = value.instances.filter((event) => event.status === 'active');
  return activeEvents.length === (value.activeEventId === null ? 0 : 1);
};
