import { describe, expect, it } from 'vitest';
import { createStarterGame } from '../scenarios/starter-game';
import { registerParticipant, registerParticipantForStage, recordCompetitionResult } from '../../domain/participants/engine';
import { getCspStageRegistrationOverview, getParticipantOverview } from './participant-query';

describe('participant overview query', () => {
  it('summarizes current-season eligibility without mutating game state', () => {
    const created = createStarterGame({
      id: 'participant-query-test',
      createdAt: '2026-12-12T00:00:00.000Z',
      initialTime: { year: 2027, month: 9 },
      associationName: '选手查询测试协会',
      rngSeed: 20261212,
    });
    if (!created.ok) throw new Error(created.error.message);
    const registered = registerParticipant(created.value, {
      id: 'junior-1', name: '初中选手', schoolStage: 'junior-high',
    }, '2028-08-01T00:00:00.000Z');
    if (!registered.ok) throw new Error(registered.error.message);
    const stageRegistration = registerParticipantForStage(registered.value, {
      id: 'registration-1', participantId: 'junior-1', competitionStage: 'csp-s-preliminary',
    }, '2027-09-01T00:00:30.000Z');
    if (!stageRegistration.ok) throw new Error(stageRegistration.error.message);
    const preliminary = recordCompetitionResult(stageRegistration.value, {
      id: 'result-1', participantId: 'junior-1',
      competitionStage: 'csp-s-preliminary', outcome: 'formal-qualification',
    }, '2027-09-01T00:01:00.000Z');
    if (!preliminary.ok) throw new Error(preliminary.error.message);
    const before = JSON.stringify(preliminary.value);
    const overview = getParticipantOverview(preliminary.value);
    expect(overview[0]?.currentSeasonEligibility.find((item) => item.target === 'csp-s-semifinal')?.status).toBe('formal');
    expect(overview[0]?.currentSeasonEligibility.find((item) => item.target === 'noip')?.status).toBe('ineligible');
    expect(getCspStageRegistrationOverview(preliminary.value)).toMatchObject([{ registrationId: 'registration-1', participantName: '初中选手', competitionStage: 'csp-s-preliminary' }]);\n    expect(JSON.stringify(preliminary.value)).toBe(before);
  });
});
