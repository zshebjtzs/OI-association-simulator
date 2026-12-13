import { describe, expect, it } from 'vitest';
import { createStarterGame } from '../scenarios/starter-game';
import { getCurrentPlayerGuidance } from './player-guidance';
import type { GameState } from '../../domain/game-state';

const createState = (month = 9): GameState => {
  const result = createStarterGame({
    id: 'player-guidance-test',
    createdAt: '2026-12-12T00:00:00.000Z',
    initialTime: { year: 2027, month },
    associationName: '指引测试协会',
    rngSeed: 20261212,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe('getCurrentPlayerGuidance', () => {
  it('guides a new association to start NOIP preparation in September', () => {
    const result = getCurrentPlayerGuidance(createState(9));
    expect(result.code).toBe('plan-noip');
    expect(result.section).toBe('contests');
  });

  it('plans the next NOIP season after the current year preparation window has passed', () => {
    const result = getCurrentPlayerGuidance(createState(11));
    expect(result.code).toBe('plan-noip');
    expect(result.title).toContain('2028 赛季 NOIP');
    expect(result.section).toBe('contests');
  });

  it('prioritizes an interrupting event over normal business guidance', () => {
    const state = createState();
    const event = {
      id: 'event:critical:test',
      definitionId: 'critical-test',
      handlerId: null,
      title: '需要立即处理的事件',
      category: 'major' as const,
      priority: 'critical' as const,
      interruptPolicy: 'after-current-task' as const,
      summary: '事件要求玩家作出决策。',
      details: '测试事件。',
      choices: [{ id: 'confirm', label: '确认', effects: [] }],
      createdAt: '2026-12-12T00:00:00.000Z',
      gameTime: state.time,
      status: 'pending' as const,
      sourceInternalEventId: null,
      selectedChoiceId: null,
      resolvedAt: null,
      isRead: false,
    };
    const withEvent = {
      ...state,
      events: { ...state.events, instances: [...state.events.instances, event] },
    };
    const result = getCurrentPlayerGuidance(withEvent);
    expect(result.code).toBe('resolve-blocking-event');
    expect(result.section).toBe('events');
    expect(result.priority).toBe('urgent');
  });

  it('guides a working project toward its scheduled monthly task', () => {
    const state = createState();
    const result = getCurrentPlayerGuidance({
      ...state,
      competition: {
        problemSettingProjects: [{
          id: 'noip-project-2027',
          competitionId: 'noip',
          title: '2027 NOIP',
          teamMemberIds: ['personnel-coordinator'],
          leaderId: 'personnel-coordinator',
          durationMonths: 1,
          rules: {} as never,
          status: 'working',
          startedAt: { year: 2027, month: 9 },
          dueAt: { year: 2027, month: 10 },
          result: null,
          verificationStatus: 'not-started',
          resourceCostUnits: 0,
        }],
      },
    });
    expect(result.code).toBe('advance-problem-setting');
    expect(result.section).toBe('overview');
  });

  it('guides a generated problem set to verification', () => {
    const state = createState(10);
    const result = getCurrentPlayerGuidance({
      ...state,
      competition: {
        problemSettingProjects: [{
          id: 'noip-project-2027',
          competitionId: 'noip',
          title: '2027 NOIP',
          teamMemberIds: ['personnel-coordinator'],
          leaderId: 'personnel-coordinator',
          durationMonths: 1,
          rules: {} as never,
          status: 'awaiting-verification',
          startedAt: { year: 2027, month: 9 },
          dueAt: { year: 2027, month: 10 },
          result: { defects: [] } as never,
          verificationStatus: 'not-started',
          resourceCostUnits: 0,
        }],
      },
    });
    expect(result.code).toBe('verify-problem-set');
    expect(result.section).toBe('contests');
  });

  it('guides discovered defects to correction before contest execution', () => {
    const state = createState(10);
    const result = getCurrentPlayerGuidance({
      ...state,
      competition: {
        problemSettingProjects: [{
          id: 'noip-project-2027',
          competitionId: 'noip',
          title: '2027 NOIP',
          teamMemberIds: ['personnel-coordinator'],
          leaderId: 'personnel-coordinator',
          durationMonths: 1,
          rules: {} as never,
          status: 'awaiting-corrections',
          startedAt: { year: 2027, month: 9 },
          dueAt: { year: 2027, month: 10 },
          result: { defects: [{ id: 'defect-1', status: 'discovered' }] } as never,
          verificationStatus: 'completed',
          resourceCostUnits: 0,
        }],
      },
    });
    expect(result.code).toBe('correct-problem-defects');
    expect(result.description).toContain('1 项缺陷');
  });

  it('does not suggest repeating a settled contest', () => {
    const state = createState();
    const settledState = {
      ...state,
      competition: {
        problemSettingProjects: [{
          id: 'noip-project-2027',
          competitionId: 'noip',
          title: '2027 NOIP',
          teamMemberIds: ['personnel-coordinator'],
          leaderId: 'personnel-coordinator',
          durationMonths: 1,
          rules: {} as never,
          status: 'ready',
          startedAt: { year: 2027, month: 9 },
          dueAt: { year: 2027, month: 10 },
          result: null,
          verificationStatus: 'completed',
          resourceCostUnits: 0,
        }],
      },
      contests: {
        ...state.contests,
        instances: [{
          id: 'noip-2027',
          definitionId: 'noip',
          definitionSnapshot: {} as never,
          seasonId: '2027-2028',
          seasonStartYear: 2027,
          calendarEntryId: 'noip',
          scheduledAt: { year: 2027, month: 11 },
          problemSettingProjectId: 'noip-project-2027',
          staffingAssignments: [],
          status: 'completed',
          resultReportId: 'report-2027',
        }],
        reports: [{
          id: 'report-2027',
          contestInstanceId: 'noip-2027',
          definitionId: 'noip',
          generatedAt: '2026-12-12T00:00:00.000Z',
          problemSettingProjectId: 'noip-project-2027',
          problemSettingStatus: 'ready',
          problemSettingSnapshot: null,
          siteReadinessSnapshot: [],
          performance: {
            status: 'completed',
            scheduledAt: { year: 2027, month: 11 },
            completedAt: { year: 2027, month: 11 },
            issueCodes: [],
          },
          participation: {
            source: 'historical-unavailable',
            expectedDemand: 0,
            minimumDemand: 0,
            maximumDemand: 0,
            registeredParticipants: null,
          },
          resourceUsage: null,
          qualityAssessment: null,
          riskAssessment: null,
          experienceImpact: null,
          externalImpact: null,
          financialSettlementId: 'settlement-2027',
          longTermImpacts: [],
          notes: [],
        }],
      },
    } as GameState;
    const result = getCurrentPlayerGuidance(settledState);
    expect(result.code).toBe('review-contest-report');
    expect(result.section).toBe('archive');
  });
});
