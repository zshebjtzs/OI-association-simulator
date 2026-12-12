import { describe, expect, it } from 'vitest';
import { createStarterGame } from '../../application/scenarios/starter-game';
import { registerParticipant, registerParticipantForContest, recordCompetitionResult } from './engine';
import { getParticipantEligibility } from './eligibility';
import { noiContestDefinition, noiSummerCampContestDefinition } from '../../../data/competitions/noi';

const timestamp = '2026-12-12T00:00:00.000Z';

const createNationalScenario = (
  definitionId: 'noi' | 'noi-summer-camp',
  schoolStage: 'junior-high' | 'senior-high',
  participationType: 'formal' | 'experience',
  evidenceOutcome: 'formal-qualification' | 'strong-performance',
) => {
  const created = createStarterGame({
    id: `national-${definitionId}-test`,
    createdAt: timestamp,
    initialTime: { year: 2027, month: 7 },
    associationName: '全国赛事测试协会',
    rngSeed: 20261212,
  });
  if (!created.ok) throw new Error(created.error.message);
  const participantId = `participant-${definitionId}`;
  const registered = registerParticipant(created.value, {
    id: participantId,
    name: '测试选手',
    schoolStage,
  }, timestamp);
  if (!registered.ok) throw new Error(registered.error.message);

  const evidenceId = `provincial-evidence-${definitionId}`;
  const evidence = {
    id: evidenceId,
    participantId,
    seasonStartYear: 2027,
    competitionStage: 'provincial-selection' as const,
    schoolStageAtTime: schoolStage,
    participationType,
    outcome: evidenceOutcome,
    registrationId: null,
    contestInstanceId: 'provincial-selection-test',
    recordedAt: '2028-03-02T00:00:00.000Z',
  };
  const definition = definitionId === 'noi' ? noiContestDefinition : noiSummerCampContestDefinition;
  const contestId = `${definitionId}-2027`;
  const reportId = `report-${contestId}`;
  const instance = {
    id: contestId,
    definitionId,
    definitionSnapshot: { ...definition, demandRules: { expectedParticipants: 100, maxDeviation: 10 } },
    seasonId: '2027-2028',
    seasonStartYear: 2027,
    calendarEntryId: definition.calendarEntryId,
    scheduledAt: { year: 2028, month: 7 },
    problemSettingProjectId: 'noi-project-2027',
    staffingAssignments: [],
    status: 'planned' as const,
    resultReportId: null,
  };
  const state = {
    ...registered.value,
    participants: {
      ...registered.value.participants,
      results: [...registered.value.participants.results, evidence],
    },
    contests: {
      ...registered.value.contests,
      instances: [...registered.value.contests.instances, instance],
    },
  };
  return { state, participantId, contestId, reportId, evidenceId, participationType };
};

describe('NOI national contest registration and result provenance', () => {
  it('registers formal NOI participants from provincial formal qualification and binds results to the report', () => {
    const scenario = createNationalScenario('noi', 'senior-high', 'formal', 'formal-qualification');
    expect(getParticipantEligibility(scenario.state, scenario.participantId, 'noi', 2027)?.status).toBe('formal');

    const registration = registerParticipantForContest(scenario.state, {
      id: 'noi-registration-1',
      participantId: scenario.participantId,
      contestInstanceId: scenario.contestId,
    }, '2028-03-03T00:00:00.000Z');
    expect(registration.ok).toBe(true);
    if (!registration.ok) return;
    expect(registration.value.participants.registrations[0]).toMatchObject({
      id: 'noi-registration-1',
      competitionStage: 'noi',
      participationType: 'formal',
      eligibilityEvidenceResultId: scenario.evidenceId,
    });

    const completed = {
      ...registration.value,
      time: { year: 2028, month: 7 },
      contests: {
        ...registration.value.contests,
        instances: registration.value.contests.instances.map((item) => item.id === scenario.contestId
          ? { ...item, status: 'completed' as const, resultReportId: scenario.reportId }
          : item),
        reports: [...registration.value.contests.reports, {
          id: scenario.reportId,
          contestInstanceId: scenario.contestId,
          generatedAt: '2028-07-01T00:00:00.000Z',
        } as never],
      },
    };
    const result = recordCompetitionResult(completed, {
      id: 'noi-result-1',
      participantId: scenario.participantId,
      competitionStage: 'noi',
      outcome: 'participated',
      contestInstanceId: scenario.contestId,
    }, '2028-07-02T00:00:00.000Z');
    expect(result).toMatchObject({
      ok: true,
      value: { participants: { results: expect.arrayContaining([expect.objectContaining({
        id: 'noi-result-1',
        registrationId: 'noi-registration-1',
        contestInstanceId: scenario.contestId,
        outcome: 'participated',
      })]) } },
    });
  });

  it('keeps the summer-camp experience route separate and does not allow it to create formal NOI qualification', () => {
    const scenario = createNationalScenario('noi-summer-camp', 'junior-high', 'experience', 'strong-performance');
    expect(getParticipantEligibility(scenario.state, scenario.participantId, 'noi-summer-camp', 2027)?.status).toBe('experience');
    expect(getParticipantEligibility(scenario.state, scenario.participantId, 'noi', 2027)?.status).toBe('ineligible');

    const registration = registerParticipantForContest(scenario.state, {
      id: 'camp-registration-1',
      participantId: scenario.participantId,
      contestInstanceId: scenario.contestId,
    }, '2028-03-03T00:00:00.000Z');
    expect(registration).toMatchObject({
      ok: true,
      value: { participants: { registrations: [expect.objectContaining({
        competitionStage: 'noi-summer-camp',
        participationType: 'experience',
        eligibilityEvidenceResultId: scenario.evidenceId,
      })] } },
    });
    if (!registration.ok) return;

    const completed = {
      ...registration.value,
      time: { year: 2028, month: 7 },
      contests: {
        ...registration.value.contests,
        instances: registration.value.contests.instances.map((item) => item.id === scenario.contestId
          ? { ...item, status: 'completed' as const, resultReportId: scenario.reportId }
          : item),
        reports: [...registration.value.contests.reports, {
          id: scenario.reportId,
          contestInstanceId: scenario.contestId,
          generatedAt: '2028-07-01T00:00:00.000Z',
        } as never],
      },
    };
    expect(recordCompetitionResult(completed, {
      id: 'camp-formal-result',
      participantId: scenario.participantId,
      competitionStage: 'noi-summer-camp',
      outcome: 'formal-qualification',
      contestInstanceId: scenario.contestId,
    }, '2028-07-02T00:00:00.000Z')).toMatchObject({
      ok: false,
      error: { code: 'invalid-input' },
    });
    expect(recordCompetitionResult(completed, {
      id: 'camp-result',
      participantId: scenario.participantId,
      competitionStage: 'noi-summer-camp',
      outcome: 'participated',
      contestInstanceId: scenario.contestId,
    }, '2028-07-02T00:00:00.000Z')).toMatchObject({ ok: true });
  });
});
