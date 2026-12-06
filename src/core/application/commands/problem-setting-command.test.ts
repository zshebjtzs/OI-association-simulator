import { describe, expect, it } from 'vitest';
import { createNewGame } from '../../domain/new-game';
import type { GameState } from '../../domain/game-state';
import { executeProblemSettingCommand } from './problem-setting-command';

const rules = {
  quality: {
    skillWeight: 0.6,
    stabilityWeight: 0.4,
    leaderInfluence: 0.3,
    durationBonusPerMonth: 0,
    maxDurationBonusMonths: 2,
    randomAmplitude: 2,
  },
  difficulty: { easy: 30, medium: 50, hard: 20, randomShift: 3 },
  defects: {
    probability: { data: 0.2, statement: 0.2, difficulty: 0.2, quality: 0.2 },
    severityWeights: { low: 0.5, medium: 0.3, high: 0.2 },
    stabilityMitigation: 0.5,
  },
  verification: {
    detectionProbability: { low: 0.4, medium: 0.7, high: 0.95 },
    verificationCostUnits: 2,
    correctionCostUnits: 1,
  },
} as const;

const createState = (): GameState => {
  const result = createNewGame({
    id: 'problem-setting-command-test',
    createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 },
    associationName: '命题命令测试协会',
    rngSeed: 123,
    initialPersonnel: [
      { id: 'person-1', name: '出题人 1', problemSettingSkill: 75, stability: 80 },
    ],
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};

describe('problem-setting application commands', () => {
  it('creates and starts a problem-setting project through typed commands', () => {
    const state = createState();
    const created = executeProblemSettingCommand(state, {
      type: 'problem-setting.create',
      project: {
        id: 'project-1',
        competitionId: 'contest-1',
        title: '命题项目',
        teamMemberIds: ['person-1'],
        leaderId: 'person-1',
        durationMonths: 1,
        rules,
      },
      occurredAt: '2026-12-06T01:00:00.000Z',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const started = executeProblemSettingCommand(created.value, {
      type: 'problem-setting.start',
      projectId: 'project-1',
      occurredAt: '2026-12-06T01:01:00.000Z',
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    expect(started.value.competition.problemSettingProjects[0]?.status).toBe('working');
    expect(started.value.timeline.scheduledTasks[0]?.kind).toBe('system.problem-setting.complete');
    expect(state.competition.problemSettingProjects).toHaveLength(0);
  });

  it('rejects malformed project commands at the application boundary', () => {
    const state = createState();
    const result = executeProblemSettingCommand(state, {
      type: 'problem-setting.create',
      project: { id: 'broken', teamMemberIds: [null] },
      occurredAt: '2026-12-06T01:00:00.000Z',
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'invalid-command' },
    });
    expect(state.competition.problemSettingProjects).toHaveLength(0);
  });
});
