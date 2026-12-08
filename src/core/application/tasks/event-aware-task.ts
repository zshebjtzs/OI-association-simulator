import type { TaskExecutor, TaskExecutionResult } from '../../domain/time/engine';
import { evaluateConditionTriggers, publishInternalGameEvent, resolvePlayerEvent } from '../../domain/event/engine';
import { createEventRegistry, EventEffectRegistry, EventHandlerRegistry, InternalEventBus, TriggerRegistry } from '../../domain/event/registry';
import { coreEventDefinitions } from '../../../data/events/core';
import type { InternalEventType } from '../../domain/event/types';

const coreEventRegistry = createEventRegistry(coreEventDefinitions);
const registeredCoreEvents = coreEventRegistry.getAll();

const eventTypes: readonly InternalEventType[] = [
  'problem-setting.completed',
  'contest.completed',
  'contest.not-held',
  'resource.maintenance.shortfall',
];

export const createEventAwareTaskExecutor = (
  executor: TaskExecutor,
  occurredAt?: () => string,
  effects: EventEffectRegistry = new EventEffectRegistry(),
  handlers: EventHandlerRegistry = new EventHandlerRegistry(),
  triggers: TriggerRegistry = new TriggerRegistry(),
): TaskExecutor => (state, task, context): TaskExecutionResult => {
  const timestamp = occurredAt?.() ?? state.meta.updatedAt;
  const preparedState = evaluateConditionTriggers(state, registeredCoreEvents, triggers, timestamp);
  const activeEventId = preparedState.events.activeEventId;
  const eventChoice = context.decision && activeEventId && context.decision.decisionId === activeEventId
    ? { eventId: activeEventId, choiceId: context.decision.choiceId }
    : null;

  const result = executor(preparedState, task, eventChoice ? { ...context, decision: null } : context);
  if (result.kind === 'decision-required') {
    if (eventChoice) throw new Error('A task cannot request a second decision while an event decision is being resolved.');
    return result;
  }

  let nextState = evaluateConditionTriggers(result.nextState, coreEventDefinitions, triggers, timestamp);
  if (eventChoice) {
    const resolved = resolvePlayerEvent(nextState, eventChoice.eventId, eventChoice.choiceId, timestamp, effects, handlers);
    if (!resolved.ok) throw new Error(resolved.error.message);
    nextState = resolved.value;
  }

  const bus = new InternalEventBus();
  for (const type of eventTypes) {
    bus.subscribe(type, (payload, eventId) => {
      nextState = publishInternalGameEvent(nextState, {
        id: eventId,
        type,
        payload,
        occurredAt: timestamp,
        gameTime: nextState.time,
      } as never, coreEventDefinitions);
    });
  }

  for (const project of nextState.competition.problemSettingProjects) {
    const before = state.competition.problemSettingProjects.find((item) => item.id === project.id);
    if (project.status === 'awaiting-verification' && before?.status !== 'awaiting-verification') {
      bus.publish('problem-setting.completed', { projectId: project.id }, 'problem-setting:' + project.id + ':completed');
    }
  }

  for (const report of nextState.contests.reports) {
    if (state.contests.reports.some((item) => item.id === report.id)) continue;
    if (report.performance.status === 'not-held') {
      bus.publish('contest.not-held', {
        contestInstanceId: report.contestInstanceId,
        reportId: report.id,
      }, report.id);
    } else {
      bus.publish('contest.completed', {
        contestInstanceId: report.contestInstanceId,
        reportId: report.id,
      }, report.id);
    }
  }

  const assessment = nextState.resources.maintenanceAssessments.find(
    (item) => item.year === nextState.time.year && item.month === nextState.time.month && item.shortfall > 0,
  );
  if (assessment) {
    bus.publish('resource.maintenance.shortfall', {
      year: assessment.year,
      month: assessment.month,
      shortfall: assessment.shortfall,
    }, 'maintenance:' + assessment.year + '-' + assessment.month);
  }

  return { ...result, nextState };
};
