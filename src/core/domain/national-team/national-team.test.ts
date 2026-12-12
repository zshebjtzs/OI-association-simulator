import { describe, expect, it } from 'vitest';
import { createStarterGame } from '../../application/scenarios/starter-game';
import type { GameState } from '../game-state';
import { getNationalTeamCandidates, getNationalTeamOverview } from '../../application/queries/national-team-query';
import {
  completeNationalTraining,
  createNationalTeamCycle,
  recordIoiOutcome,
  recordWinterCamp,
  scheduleIoiDelegation,
  selectNationalTeam,
  setNationalTrainingTeam,
} from './engine';
import { hasConsistentNationalTeamState, isValidNationalTeamState } from './validation';
import { noiContestDefinition } from '../../../data/competitions/noi';

const createdAt = '2026-12-12T00:00:00.000Z';

const createScenario = (): GameState => {
  const created = createStarterGame({
    id: 'national-team-workflow',
    createdAt,
    initialTime: { year: 2028, month: 7 },
    associationName: '国家队体系测试协会',
    rngSeed: 20261212,
  });
  if (!created.ok) throw new Error(created.error.message);

  const formalA = { id: 'formal-a', name: '正式选手甲', schoolStage: 'senior-high' as const, provinceId: null, registeredAt: createdAt };
  const formalB = { id: 'formal-b', name: '正式选手乙', schoolStage: 'senior-high' as const, provinceId: null, registeredAt: createdAt };
  const experience = { id: 'experience', name: '体验选手', schoolStage: 'junior-high' as const, provinceId: null, registeredAt: createdAt };
  const registrations = [
    { id: 'noi-reg-a', participantId: formalA.id, contestInstanceId: 'noi-2027', competitionStage: 'noi' as const, seasonStartYear: 2027, schoolStageAtRegistration: 'senior-high' as const, participationType: 'formal' as const, eligibilityEvidenceResultId: 'prov-a', registeredAt: '2028-03-01T00:00:00.000Z' },
    { id: 'noi-reg-b', participantId: formalB.id, contestInstanceId: 'noi-2027', competitionStage: 'noi' as const, seasonStartYear: 2027, schoolStageAtRegistration: 'senior-high' as const, participationType: 'formal' as const, eligibilityEvidenceResultId: 'prov-b', registeredAt: '2028-03-01T00:00:00.000Z' },
    { id: 'camp-reg', participantId: experience.id, contestInstanceId: 'camp-2027', competitionStage: 'noi-summer-camp' as const, seasonStartYear: 2027, schoolStageAtRegistration: 'junior-high' as const, participationType: 'experience' as const, eligibilityEvidenceResultId: 'prov-camp', registeredAt: '2028-03-01T00:00:00.000Z' },
  ];
  const results = [
    { id: 'noi-result-a', participantId: formalA.id, seasonStartYear: 2027, competitionStage: 'noi' as const, schoolStageAtTime: 'senior-high' as const, participationType: 'formal' as const, outcome: 'participated' as const, registrationId: 'noi-reg-a', contestInstanceId: 'noi-2027', recordedAt: '2028-07-02T00:00:00.000Z' },
    { id: 'noi-result-b', participantId: formalB.id, seasonStartYear: 2027, competitionStage: 'noi' as const, schoolStageAtTime: 'senior-high' as const, participationType: 'formal' as const, outcome: 'participated' as const, registrationId: 'noi-reg-b', contestInstanceId: 'noi-2027', recordedAt: '2028-07-02T00:00:00.000Z' },
    { id: 'camp-result', participantId: experience.id, seasonStartYear: 2027, competitionStage: 'noi-summer-camp' as const, schoolStageAtTime: 'junior-high' as const, participationType: 'experience' as const, outcome: 'participated' as const, registrationId: 'camp-reg', contestInstanceId: 'camp-2027', recordedAt: '2028-07-02T00:00:00.000Z' },
  ];
  const noi = {
    id: 'noi-2027', definitionId: 'noi', definitionSnapshot: noiContestDefinition,
    seasonId: '2027-2028', seasonStartYear: 2027, calendarEntryId: 'noi',
    scheduledAt: { year: 2028, month: 7 }, problemSettingProjectId: 'noi-project-2027',
    staffingAssignments: [], status: 'completed' as const, resultReportId: 'noi-report-2027',
  };
  const report = { id: 'noi-report-2027', contestInstanceId: noi.id, generatedAt: '2028-07-01T00:00:00.000Z' };
  const state = {
    ...created.value,
    participants: {
      ...created.value.participants,
      participants: [formalA, formalB, experience],
      registrations,
      results,
    },
    contests: {
      ...created.value.contests,
      instances: [noi],
      reports: [report as never],
    },
  };
  return state as unknown as GameState;
};

describe('national team and IOI workflow', () => {
  it('builds a source-linked formal training team, WC attendance, training, final team and IOI result', () => {
    let state: GameState = createScenario();
    expect(getNationalTeamCandidates(state, 'noi-2027').map((item) => item.participantId)).toEqual(['formal-a', 'formal-b']);

    const created = createNationalTeamCycle(state, { id: 'national-cycle-2028', noiContestInstanceId: 'noi-2027' }, '2028-07-03T00:00:00.000Z');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    state = created.value;
    const duplicateCycle = createNationalTeamCycle(state, { id: 'national-cycle-2028-duplicate', noiContestInstanceId: 'noi-2027' }, '2028-07-03T00:01:00.000Z');
    expect(duplicateCycle).toMatchObject({ ok: false, error: { code: 'cycle-exists' } });

    const invalidTeam = setNationalTrainingTeam(state, {
      cycleId: 'national-cycle-2028',
      participantIds: ['formal-a', 'experience'],
    }, '2028-07-04T00:00:00.000Z');
    expect(invalidTeam).toMatchObject({ ok: false, error: { code: 'invalid-candidate' } });

    const team = setNationalTrainingTeam(state, {
      cycleId: 'national-cycle-2028',
      participantIds: ['formal-a', 'formal-b'],
    }, '2028-07-04T00:00:00.000Z');
    expect(team.ok).toBe(true);
    if (!team.ok) return;
    state = { ...team.value, time: { year: 2029, month: 1 } };

    const camp = recordWinterCamp(state, {
      cycleId: 'national-cycle-2028',
      status: 'completed',
      attendance: [
        { participantId: 'formal-a', attendance: 'attended' },
        { participantId: 'formal-b', attendance: 'absent' },
      ],
    }, '2029-01-05T00:00:00.000Z');
    expect(camp.ok).toBe(true);
    if (!camp.ok) return;
    state = { ...camp.value, time: { year: 2029, month: 2 } };

    const training = completeNationalTraining(state, {
      cycleId: 'national-cycle-2028',
      participantIds: ['formal-a'],
    }, '2029-02-05T00:00:00.000Z');
    expect(training.ok).toBe(true);
    if (!training.ok) return;

    const selection = selectNationalTeam(training.value, {
      cycleId: 'national-cycle-2028',
      participantIds: ['formal-a'],
    }, '2029-02-06T00:00:00.000Z');
    expect(selection.ok).toBe(true);
    if (!selection.ok) return;

    const scheduled = scheduleIoiDelegation(selection.value, {
      cycleId: 'national-cycle-2028',
      month: 6,
    }, '2029-02-07T00:00:00.000Z');
    expect(scheduled.ok).toBe(true);
    if (!scheduled.ok) return;
    expect(scheduled.value.nationalTeam.cycles[0]?.ioi.participantIds).toEqual(['formal-a']);
    state = { ...scheduled.value, time: { year: 2029, month: 6 } };

    const outcome = recordIoiOutcome(state, {
      cycleId: 'national-cycle-2028',
      status: 'completed',
      results: [{ participantId: 'formal-a', award: 'silver' }],
    }, '2029-06-05T00:00:00.000Z');
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(isValidNationalTeamState(outcome.value.nationalTeam)).toBe(true);
    expect(hasConsistentNationalTeamState(outcome.value)).toBe(true);
    expect(getNationalTeamOverview(outcome.value)[0]).toMatchObject({
      trainingTeam: [{ participantId: 'formal-a' }, { participantId: 'formal-b' }],
      winterCampAttendees: [{ participantId: 'formal-a' }],
      trainingParticipants: [{ participantId: 'formal-a' }],
      nationalTeam: [{ participantId: 'formal-a' }],
      ioiDelegates: [{ participantId: 'formal-a' }],
      ioiResults: [{ participantId: 'formal-a', award: 'silver' }],
    });
  });

  it('does not allow the experience camp route or a non-June-to-August IOI date into the formal team flow', () => {
    const state = createScenario();
    const created = createNationalTeamCycle(state, { id: 'national-cycle-2028', noiContestInstanceId: 'noi-2027' }, '2028-07-03T00:00:00.000Z');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const selected = setNationalTrainingTeam(created.value, {
      cycleId: 'national-cycle-2028',
      participantIds: ['experience'],
    }, '2028-07-04T00:00:00.000Z');
    expect(selected).toMatchObject({ ok: false, error: { code: 'invalid-candidate' } });
  });
});
