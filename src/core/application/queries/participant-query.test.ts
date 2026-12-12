import { describe, expect, it } from 'vitest';
import { createStarterGame } from '../scenarios/starter-game';
import { registerParticipant, registerParticipantForStage, recordCompetitionResult } from '../../domain/participants/engine';
import { getCspStageRegistrationOverview, getParticipantOverview } from './participant-query';
import { cspContestDefinitions } from '../../../data/competitions/csp';
import type { GameState } from '../../domain/game-state';

describe('participant overview query', () => {
  it('summarizes current-season eligibility without mutating game state', () => {
    const created = createStarterGame({
      id: 'participant-query-test',
      createdAt: '2026-12-12T00:00:00.000Z',
      initialTime: { year: 2027, month: 7 },
      associationName: '选手查询测试协会',
      rngSeed: 20261212,
    });
    if (!created.ok) throw new Error(created.error.message);
    const registered = registerParticipant(created.value, {
      id: 'junior-1', name: '初中选手', schoolStage: 'junior-high',
    }, '2027-07-01T00:00:00.000Z');
    if (!registered.ok) throw new Error(registered.error.message);
    const definition = cspContestDefinitions.find((item) => item.id === 'csp-s-preliminary');
    if (!definition) throw new Error('CSP definition missing');
    const contestId = 'csp-s-preliminary-2027';
    const planned = {
      id: contestId, definitionId: 'csp-s-preliminary',
      definitionSnapshot: { ...definition, demandRules: { expectedParticipants: 120, maxDeviation: 10 } },
      seasonId: '2027-2028', seasonStartYear: 2027,
      calendarEntryId: definition.calendarEntryId, scheduledAt: { year: 2027, month: 9 },
      problemSettingProjectId: 'csp-s-preliminary-project', staffingAssignments: [],
      status: 'planned', resultReportId: null,
    } as never;
    const withContest = {
      ...registered.value,
      contests: { ...registered.value.contests, instances: [...registered.value.contests.instances, planned] },
    };
    const stageRegistration = registerParticipantForStage(withContest, {
      id: 'registration-1', participantId: 'junior-1', competitionStage: 'csp-s-preliminary',
    }, '2027-07-20T00:00:30.000Z');
    if (!stageRegistration.ok) throw new Error(stageRegistration.error.message);
    const reportId = 'report-csp-s-preliminary-2027';
    const completed = {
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
    } as GameState;
    const preliminary = recordCompetitionResult(completed, {
      id: 'result-1', participantId: 'junior-1',
      competitionStage: 'csp-s-preliminary', outcome: 'formal-qualification',
      contestInstanceId: contestId,
    }, '2027-09-02T00:01:00.000Z');
    if (!preliminary.ok) throw new Error(preliminary.error.message);
    const before = JSON.stringify(preliminary.value);
    const overview = getParticipantOverview(preliminary.value);
    expect(overview[0]?.currentSeasonEligibility.find((item) => item.target === 'csp-s-semifinal')?.status).toBe('formal');
    expect(overview[0]?.currentSeasonEligibility.find((item) => item.target === 'noip')?.status).toBe('ineligible');
    expect(getCspStageRegistrationOverview(preliminary.value)).toMatchObject([{ registrationId: 'registration-1', participantName: '初中选手', competitionStage: 'csp-s-preliminary' }]);
    expect(JSON.stringify(preliminary.value)).toBe(before);
  });
});
