import type { GameState } from '../../domain/game-state';
import type { TaskExecutor, TaskExecutionResult } from '../../domain/time/engine';
import { InternalEventBus } from '../../domain/event/registry';
import { publishInternalGameEvent } from '../../domain/event/engine';
import { coreEventDefinitions } from '../../../data/events/core';
import type { InternalEventType } from '../../domain/event/types';

const eventTypes: readonly InternalEventType[] = [
  'problem-setting.completed',
  'contest.completed',
  'contest.not-held',
  'resource.maintenance.shortfall',
];

const emitDetectedBusinessEvents = (
  previous: GameState,
  next: GameState,
  bus: InternalEventBus,
): GameState => {
  let state = next;
  const publish = <K extends InternalEventType>(
    type: K,
    payload: Parameters<InternalEventBus['publish']>[1],
    id: string,
  ): void => bus.publish(type, payload as never, id);

  for (const project of next.competition.problemSettingProjects) {
    const previousProject = previous.competition.problemSettingProjects.find((item) => item.id === project.id);
    if (project.status === 'ready' && previousProject?.status !== 'ready') {
      publish('problem-setting.completed', { projectId: project.id }, 'problem-setting:' + project.id + ':completed');
    }
  }

  for (const report of next.contests.reports) {
    if (previous.contests.reports.some((item) => item.id === report.id)) continue;
    if (report.performance.status === 'not-held') {
      publish('contest.not-held', { contestInstanceId: report.contestInstanceId, reportId: report.id }, report.id);
    } else {
      publish('contest.completed', { contestInstanceId: report.contestInstanceId, reportId: report.id }, report.id);
    }
  }

  const assessment = next.resources.maintenanceAssessments.find(
    (item) => item.year === next.time.year && item.month === next.time.month && item.shortfall > 0,
  );
  if (assessment && !next.events.instances.some((event) => event.id === 'event:resource.maintenance.shortfall:' + assessment.year + '-' + assessment.month)) {
    publish(
      'resource.maintenance.shortfall',
      { year: assessment.year, month: assessment.month, shortfall: assessment.shortfall },
      'maintenance:' + assessment.year + '-' + assessment.month,
    );
  }

  return state;
};

export const createEventAwareTaskExecutor = (
  executor: TaskExecutor,
  occurredAt?: () => string,
): TaskExecutor => {
  const bus = new InternalEventBus();
  const listeners = new Map<InternalEventType, (state: GameState, payload: never, eventId: string) => GameState>();
  for (const type of eventTypes) {
    listeners.set(type, (state, payload, eventId) => publishInternalGameEvent(state, {
      id: eventId,
      type,
      payload,
      occurredAt: occurredAt?.() ?? state.meta.updatedAt,
      gameTime: state.time,
    } as never, coreEventDefinitions));
  }

  return (state, task, context): TaskExecutionResult => {
    const activeEventId = state.events.activeEventId;
    let executionState = state;
    let eventChoice: { readonly eventId: string; readonly choiceId: string } | null = null;
    if (context.decision && activeEventId && context.decision.decisionId === activeEventId) {
      eventChoice = { eventId: activeEventId, choiceId: context.decision.choiceId };
    }

    const result = executor(executionState, task, eventChoice ? { ...context, decision: null } : context);
    if (result.kind === 'decision-required') return result;

    if (eventChoice) {
      const event = executionState.events.instances.find((item) => item.id === eventChoice?.eventId);
      const choice = event?.choices.find((item) => item.id === eventChoice?.choiceId);
      if (!event || !choice) throw new Error('The active event decision could not be restored.');
      let nextState = result.nextState;
      for (const effect of choice.effects) {
        throw new Error('Event effects must be registered before this event can be resolved: ' + effect.type);
      }
      nextState = {
        ...nextState,
        events: {
          ...nextState.events,
          activeEventId: null,
          instances: nextState.events.instances.map((item) => item.id === event.id
            ? { ...item, status: 'resolved', selectedChoiceId: choice.id, resolvedAt: occurredAt?.() ?? state.meta.updatedAt, isRead: true }
            : item),
        },
      };
      return { ...result, nextState };
    }

    if (!result.nextState) return result;
    let nextState = emitDetectedBusinessEvents(state, result.nextState, bus);
    for (const type of eventTypes) {
      const handler = listeners.get(type);
      if (!handler) continue;
      bus.subscribe(type, (payload, eventId) => {
        nextState = handler(nextState, payload as never, eventId);
      });
    }
    // Publish only events represented by actual transitions in the committed business result.
    for (const project of result.nextState.competition.problemSettingProjects) {
      const before = state.competition.problemSettingProjects.find((item) => item.id === project.id);
      if (project.status === 'ready' && before?.status !== 'ready') {
        bus.publish('problem-setting.completed', { projectId: project.id }, 'problem-setting:' + project.id + ':completed');
      }
    }
    for (const report of result.nextState.contests.reports) {
      if (state.contests.reports.some((item) => item.id === report.id)) continue;
      bus.publish(
        report.performance.status === 'not-held' ? 'contest.not-held' : 'contest.completed',
        { contestInstanceId: report.contestInstanceId, reportId: report.id },
        report.id,
      );
    }
    return { ...result, nextState };
  };
};
