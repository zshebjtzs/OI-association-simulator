import { describe, expect, it } from 'vitest';
import { ok } from '../../shared/result';
import { createNewGame } from '../new-game';
import { evaluateConditionTriggers, evaluateDateTriggers, publishInternalGameEvent, resolvePlayerEvent } from './engine';
import { EventEffectRegistry, EventHandlerRegistry } from './registry';
import type { EventDefinition, InternalGameEventMap } from './types';
import { TriggerRegistry } from './registry';
import { isValidEventState } from './validation';

const createState = () => {
  const result = createNewGame({
    id: 'event-test',
    createdAt: '2026-12-08T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
    associationName: '事件测试协会',
    rngSeed: 20261208,
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};

const notification: EventDefinition = {
  id: 'test.notification',
  title: '测试通知',
  category: 'notification',
  priority: 'normal',
  interruptPolicy: 'none',
  triggers: [{ type: 'internal-event', eventType: 'contest.completed' }],
  summary: '测试摘要',
  details: '测试详情',
  choices: [{ id: 'ack', label: '确认', effects: [] }],
  repeatPolicy: 'each-occurrence',
};

describe('unified event engine', () => {
  it('creates one player event for a typed internal event and deduplicates repeated delivery', () => {
    const state = createState();
    const payload: InternalGameEventMap['contest.completed'] = {
      contestInstanceId: 'noip-2027',
      reportId: 'report-noip-2027',
    };
    const event = {
      id: 'report-noip-2027',
      type: 'contest.completed' as const,
      payload,
      occurredAt: '2027-12-08T00:00:00.000Z',
      gameTime: state.time,
    };
    const first = publishInternalGameEvent(state, event, [notification]);
    const second = publishInternalGameEvent(first, event, [notification]);

    expect(first.events.instances).toHaveLength(1);
    expect(second.events.instances).toHaveLength(1);
    expect(second.events.instances[0]).toMatchObject({
      id: 'event:test.notification:report-noip-2027',
      status: 'pending',
      sourceInternalEventId: 'report-noip-2027',
    });
    expect(isValidEventState(second.events)).toBe(true);
  });

  it('evaluates date triggers with once and each-occurrence policies', () => {
    const state = createState();
    const once: EventDefinition = {
      ...notification,
      id: 'test.once',
      triggers: [{ type: 'date', month: 9 }],
      repeatPolicy: 'once',
    };
    const recurring: EventDefinition = {
      ...notification,
      id: 'test.recurring',
      triggers: [{ type: 'date', month: 9 }],
      repeatPolicy: 'each-occurrence',
    };

    const first = evaluateDateTriggers(state, { year: 2027, month: 9 }, [once, recurring], '2027-09-01T00:00:00.000Z');
    const second = evaluateDateTriggers(first, { year: 2028, month: 9 }, [once, recurring], '2028-09-01T00:00:00.000Z');

    expect(first.events.instances).toHaveLength(2);
    expect(second.events.instances).toHaveLength(3);
    expect(second.events.instances.map((event) => event.definitionId).sort()).toEqual([
      'test.once',
      'test.recurring',
      'test.recurring',
    ]);
  });


  it('evaluates registered condition triggers without hard-coding business conditions in the engine', () => {
    const state = createState();
    const definition: EventDefinition = {
      ...notification,
      id: 'test.condition',
      triggers: [{ type: 'condition', conditionId: 'funds-low', config: { threshold: 50000 } }],
    };
    const triggers = new TriggerRegistry();
    triggers.registerCondition('funds-low', (current, config) =>
      current.finance.openingBalance < Number(config.threshold),
    );
    const evaluated = evaluateConditionTriggers(
      state,
      [definition],
      triggers,
      '2027-09-01T00:00:00.000Z',
    );
    expect(evaluated.events.instances).toHaveLength(1);
    expect(evaluated.events.instances[0]?.definitionId).toBe('test.condition');
  });

  it('applies registered effects atomically and records the selected choice', () => {
    const state = createState();
    const pending = publishInternalGameEvent(state, {
      id: 'effect-test',
      type: 'contest.completed',
      payload: { contestInstanceId: 'contest-1', reportId: 'report-1' },
      occurredAt: '2027-11-01T00:00:00.000Z',
      gameTime: state.time,
    }, [{
      ...notification,
      choices: [{
        id: 'rename',
        label: '更新协会名称',
        effects: [{ type: 'test.rename', config: { name: '更新后的协会' } }],
      }],
    }]);
    const effects = new EventEffectRegistry();
    effects.register('test.rename', (current, config) =>
      ok({ ...current, association: { name: String(config.name) } }),
    );

    const resolved = resolvePlayerEvent(pending, 'event:test.notification:effect-test', 'rename', '2027-11-01T01:00:00.000Z', effects);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.value.association.name).toBe('更新后的协会');
    expect(resolved.value.events.instances[0]).toMatchObject({
      status: 'resolved',
      selectedChoiceId: 'rename',
      isRead: true,
    });
    expect(isValidEventState(resolved.value.events)).toBe(true);
  });


  it('dispatches specialized event handlers through the same resolver', () => {
    const state = createState();
    const definition: EventDefinition = {
      ...notification,
      id: 'test.special-handler',
      handler: 'test.special',
    };
    const pending = publishInternalGameEvent(state, {
      id: 'special-handler',
      type: 'contest.completed',
      payload: { contestInstanceId: 'contest-1', reportId: 'report-1' },
      occurredAt: '2027-11-01T00:00:00.000Z',
      gameTime: state.time,
    }, [definition]);
    const handlers = new EventHandlerRegistry();
    handlers.register('test.special', (current, _event, choiceId) =>
      ok({ ...current, association: { name: 'handled:' + choiceId } }),
    );

    const resolved = resolvePlayerEvent(
      pending,
      'event:test.special-handler:special-handler',
      'ack',
      '2027-11-01T01:00:00.000Z',
      new EventEffectRegistry(),
      handlers,
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.value.association.name).toBe('handled:ack');
    expect(resolved.value.events.instances[0]?.status).toBe('resolved');
  });

  it('rejects unknown effects without committing a partial event resolution', () => {
    const state = createState();
    const pending = publishInternalGameEvent(state, {
      id: 'unknown-effect',
      type: 'contest.completed',
      payload: { contestInstanceId: 'contest-1', reportId: 'report-1' },
      occurredAt: '2027-11-01T00:00:00.000Z',
      gameTime: state.time,
    }, [{
      ...notification,
      choices: [{
        id: 'bad',
        label: '无效效果',
        effects: [{ type: 'missing.effect', config: {} }],
      }],
    }]);
    const result = resolvePlayerEvent(pending, 'event:test.notification:unknown-effect', 'bad', '2027-11-01T01:00:00.000Z');
    expect(result).toMatchObject({ ok: false, error: { code: 'unknown-effect' } });
    expect(pending.events.instances[0]?.status).toBe('pending');
  });
});
