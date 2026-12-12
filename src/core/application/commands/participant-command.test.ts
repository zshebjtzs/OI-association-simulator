import { describe, expect, it } from 'vitest';
import { executeParticipantCommand } from './participant-command';
import { createStarterGame } from '../scenarios/starter-game';
import { cspContestDefinitions } from '../../../data/competitions/csp';

const createState = () => {
  const result = createStarterGame({
    id: 'participant-command-test',
    createdAt: '2026-12-12T00:00:00.000Z',
    initialTime: { year: 2027, month: 7 },
    associationName: '选手命令测试协会',
    rngSeed: 20261212,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe('participant application commands', () => {
  it('registers participants through a strict command contract', () => {
    const result = executeParticipantCommand(createState(), {
      type: 'participant.register',
      id: 'participant-1',
      name: '选手一',
      schoolStage: 'junior-high',
      occurredAt: '2027-07-01T00:00:00.000Z',
    });
    expect(result).toMatchObject({
      ok: true,
      value: { participants: { participants: [{ id: 'participant-1', name: '选手一', schoolStage: 'junior-high' }] } },
    });
    expect(executeParticipantCommand(createState(), {
      type: 'participant.register',
      id: 'participant-1',
      name: '选手一',
      schoolStage: 'junior-high',
      occurredAt: '2027-07-01T00:00:00.000Z',
      unexpected: true,
    })).toMatchObject({ ok: false, error: { code: 'invalid-command' } });
  });

  it('rejects duplicate participant IDs after normalization', () => {
    const first = executeParticipantCommand(createState(), {
      type: 'participant.register', id: 'p1', name: '选手一',
      schoolStage: 'junior-high', occurredAt: '2027-07-01T00:00:00.000Z',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(executeParticipantCommand(first.value, {
      type: 'participant.register', id: ' p1 ', name: '重复选手',
      schoolStage: 'senior-high', occurredAt: '2027-09-01T00:02:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'duplicate-participant' } });
  });

  it('records adjudicated results and rejects unknown commands', () => {
    const registered = executeParticipantCommand(createState(), {
      type: 'participant.register', id: 'p1', name: '选手一',
      schoolStage: 'senior-high', occurredAt: '2027-07-01T00:00:00.000Z',
    });
    expect(registered.ok).toBe(true);
    if (!registered.ok) return;
    const definition = cspContestDefinitions.find((item) => item.id === 'csp-s-preliminary');
    if (!definition) throw new Error('CSP definition missing');
    const contestId = 'csp-s-preliminary-2027';
    const plannedInstance = {
      id: contestId, definitionId: 'csp-s-preliminary',
      definitionSnapshot: { ...definition, demandRules: { expectedParticipants: 100, maxDeviation: 10 } },
      seasonId: '2027-2028', seasonStartYear: 2027,
      calendarEntryId: definition.calendarEntryId, scheduledAt: { year: 2027, month: 9 },
      problemSettingProjectId: 'csp-s-preliminary-project', staffingAssignments: [],
      status: 'planned', resultReportId: null,
    } as never;
    const withContest = {
      ...registered.value,
      contests: { ...registered.value.contests, instances: [...registered.value.contests.instances, plannedInstance] },
    };
    const stageRegistration = executeParticipantCommand(withContest, {
      type: 'participant.register-for-stage',
      id: 'registration-1',
      participantId: 'p1',
      competitionStage: 'csp-s-preliminary',
      occurredAt: '2027-07-20T00:00:30.000Z',
    });
    expect(stageRegistration.ok).toBe(true);
    if (!stageRegistration.ok) return;
    const reportId = 'report-csp-s-preliminary-2027';
    const completedState = {
      ...stageRegistration.value,
      time: { year: 2027, month: 9 },
      contests: {
        ...stageRegistration.value.contests,
        instances: stageRegistration.value.contests.instances.map((item) => item.id === contestId
          ? { ...item, status: 'completed', resultReportId: reportId }
          : item),
        reports: [...stageRegistration.value.contests.reports, {
          id: reportId, contestInstanceId: contestId, generatedAt: '2027-09-01T00:00:00.000Z',
        } as never],
      },
    } as ReturnType<typeof createState>;
    const result = executeParticipantCommand(completedState, {
      type: 'participant.record-result',
      id: 'r1',
      participantId: 'p1',
      competitionStage: 'csp-s-preliminary',
      outcome: 'formal-qualification',
      contestInstanceId: contestId,
      occurredAt: '2027-09-02T00:02:00.000Z',
    });
    expect(result).toMatchObject({ ok: true, value: { participants: { results: [{ id: 'r1', participationType: 'formal' }] } } });
    expect(executeParticipantCommand(registered.value, { type: 'participant.unknown' }))
      .toMatchObject({ ok: false, error: { code: 'invalid-command' } });
  });
});
