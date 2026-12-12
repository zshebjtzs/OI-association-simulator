import { describe, expect, it } from 'vitest';
import { executeParticipantCommand } from './participant-command';
import { createStarterGame } from '../scenarios/starter-game';

const createState = () => {
  const result = createStarterGame({
    id: 'participant-command-test',
    createdAt: '2026-12-12T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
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
      occurredAt: '2028-08-01T00:00:00.000Z',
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
      occurredAt: '2028-08-01T00:00:00.000Z',
      unexpected: true,
    })).toMatchObject({ ok: false, error: { code: 'invalid-command' } });
  });

  it('rejects duplicate participant IDs after normalization', () => {
    const first = executeParticipantCommand(createState(), {
      type: 'participant.register', id: 'p1', name: '选手一',
      schoolStage: 'junior-high', occurredAt: '2028-08-01T00:00:00.000Z',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(executeParticipantCommand(first.value, {
      type: 'participant.register', id: ' p1 ', name: '重复选手',
      schoolStage: 'senior-high', occurredAt: '2028-08-01T00:01:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'duplicate-participant' } });
  });

  it('records adjudicated results and rejects unknown commands', () => {
    const registered = executeParticipantCommand(createState(), {
      type: 'participant.register', id: 'p1', name: '选手一',
      schoolStage: 'senior-high', occurredAt: '2028-08-01T00:00:00.000Z',
    });
    expect(registered.ok).toBe(true);
    if (!registered.ok) return;
    const stageRegistration = executeParticipantCommand(registered.value, {
      type: 'participant.register-for-stage',
      id: 'registration-1',
      participantId: 'p1',
      competitionStage: 'csp-s-preliminary',
      occurredAt: '2027-09-01T00:00:30.000Z',
    });
    expect(stageRegistration.ok).toBe(true);
    if (!stageRegistration.ok) return;
    const result = executeParticipantCommand(stageRegistration.value, {\n      type: 'participant.record-result',
      id: 'r1',
      participantId: 'p1',
      competitionStage: 'csp-s-preliminary',
      outcome: 'formal-qualification',
      occurredAt: '2028-08-01T00:01:00.000Z',
    });
    expect(result).toMatchObject({ ok: true, value: { participants: { results: [{ id: 'r1', participationType: 'formal' }] } } });
    expect(executeParticipantCommand(registered.value, { type: 'participant.unknown' }))
      .toMatchObject({ ok: false, error: { code: 'invalid-command' } });
  });
});
