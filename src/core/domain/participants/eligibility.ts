import type { GameState } from '../game-state';
import {
  getParticipantSeason,
  type CompetitionParticipant,
  type CompetitionResultRecord,
  type EligibilityTarget,
  type ParticipationType,
} from './types';

export type EligibilityStatus = ParticipationType | 'ineligible';

export interface ParticipantEligibility {
  readonly participantId: string;
  readonly target: EligibilityTarget;
  readonly seasonStartYear: number;
  readonly status: EligibilityStatus;
  readonly reason: string;
  readonly evidenceResultId: string | null;
}

const resultFor = (
  results: readonly CompetitionResultRecord[],
  participantId: string,
  seasonStartYear: number,
  stage: CompetitionResultRecord['competitionStage'],
): CompetitionResultRecord | undefined =>
  results.find((result) =>
    result.participantId === participantId &&
    result.seasonStartYear === seasonStartYear &&
    result.competitionStage === stage,
  );

const eligible = (
  participant: CompetitionParticipant,
  target: EligibilityTarget,
  seasonStartYear: number,
  status: ParticipationType,
  reason: string,
  evidenceResultId: string | null = null,
): ParticipantEligibility => ({
  participantId: participant.id,
  target,
  seasonStartYear,
  status,
  reason,
  evidenceResultId,
});

const denied = (
  participant: CompetitionParticipant,
  target: EligibilityTarget,
  seasonStartYear: number,
  reason: string,
  evidenceResultId: string | null = null,
): ParticipantEligibility => eligible(
  participant, target, seasonStartYear, 'formal', reason, evidenceResultId,
) && {
  participantId: participant.id,
  target,
  seasonStartYear,
  status: 'ineligible',
  reason,
  evidenceResultId,
};

export const getParticipantEligibility = (
  state: GameState,
  participantId: string,
  target: EligibilityTarget,
  seasonStartYear = getParticipantSeason(state.time),
): ParticipantEligibility | null => {
  const participant = state.participants.participants.find((item) => item.id === participantId);
  if (!participant) return null;

  const results = state.participants.results;
  const prior = (
    stage: CompetitionResultRecord['competitionStage'],
    outcome: CompetitionResultRecord['outcome'],
    participationType: ParticipationType,
  ): CompetitionResultRecord | undefined => {
    const result = resultFor(results, participantId, seasonStartYear, stage);
    return result?.outcome === outcome && result.participationType === participationType
      ? result
      : undefined;
  };

  if (target === 'csp-j-preliminary') {
    return participant.schoolStage === 'junior-high'
      ? eligible(participant, target, seasonStartYear, 'formal', '初中阶段选手可参加 CSP-J 初赛。')
      : denied(participant, target, seasonStartYear, '高中阶段选手不具备 CSP-J 参赛资格。');
  }
  if (target === 'csp-s-preliminary') {
    return eligible(participant, target, seasonStartYear, 'formal', '初中和高中阶段选手均可参加 CSP-S 初赛。');
  }
  if (target === 'csp-j-semifinal') {
    if (participant.schoolStage !== 'junior-high') {
      return denied(participant, target, seasonStartYear, 'CSP-J 仅面向初中阶段选手。');
    }
    const evidence = prior('csp-j-preliminary', 'formal-qualification', 'formal');
    return evidence
      ? eligible(participant, target, seasonStartYear, 'formal', '已取得 CSP-J 初赛晋级资格。', evidence.id)
      : denied(participant, target, seasonStartYear, '尚无本赛季 CSP-J 初赛晋级记录。');
  }
  if (target === 'csp-s-semifinal') {
    const evidence = prior('csp-s-preliminary', 'formal-qualification', 'formal');
    return evidence
      ? eligible(participant, target, seasonStartYear, 'formal', '已取得 CSP-S 初赛晋级资格。', evidence.id)
      : denied(participant, target, seasonStartYear, '尚无本赛季 CSP-S 初赛晋级记录。');
  }
  if (target === 'noip') {
    if (participant.schoolStage === 'junior-high') {
      const evidence = prior('csp-s-semifinal', 'first-prize', 'formal');
      return evidence
        ? eligible(participant, target, seasonStartYear, 'experience', 'CSP-S 复赛一等奖初中生，可获得 NOIP 体验资格。', evidence.id)
        : denied(participant, target, seasonStartYear, '初中生须取得 CSP-S 复赛一等奖，方可获得 NOIP 体验资格。');
    }
    const evidence = prior('csp-s-semifinal', 'formal-qualification', 'formal');
    return evidence
      ? eligible(participant, target, seasonStartYear, 'formal', '已取得 CSP-S 复赛正式晋级资格。', evidence.id)
      : denied(participant, target, seasonStartYear, '尚无 CSP-S 复赛正式晋级记录。');
  }
  if (target === 'provincial-selection') {
    if (participant.schoolStage === 'junior-high') {
      const evidence = prior('noip', 'strong-performance', 'experience');
      return evidence
        ? eligible(participant, target, seasonStartYear, 'experience', 'NOIP 体验参赛表现达到组织认定标准，可获得省选体验资格。', evidence.id)
        : denied(participant, target, seasonStartYear, '尚无 NOIP 体验参赛的强表现记录。');
    }
    const evidence = prior('noip', 'formal-qualification', 'formal');
    return evidence
      ? eligible(participant, target, seasonStartYear, 'formal', '已取得 NOIP 正式晋级省选的资格记录。', evidence.id)
      : denied(participant, target, seasonStartYear, '尚无 NOIP 正式晋级记录。');
  }
  if (target === 'noi-summer-camp') {
    if (participant.schoolStage !== 'junior-high') {
      return denied(participant, target, seasonStartYear, '本体验通道面向符合条件的初中阶段选手。');
    }
    const evidence = prior('provincial-selection', 'strong-performance', 'experience');
    return evidence
      ? eligible(participant, target, seasonStartYear, 'experience', '省选体验表现达到组织认定标准，可获得 NOI 夏令营体验资格。', evidence.id)
      : denied(participant, target, seasonStartYear, '尚无省选体验的强表现记录。');
  }

  if (participant.schoolStage !== 'senior-high') {
    return denied(participant, target, seasonStartYear, '当前正式晋级路径不包含初中阶段选手。');
  }
  const evidence = prior('provincial-selection', 'formal-qualification', 'formal');
  return evidence
    ? eligible(participant, target, seasonStartYear, 'formal', '已取得省选正式晋级资格。', evidence.id)
    : denied(participant, target, seasonStartYear, '尚无省选正式晋级记录。');
};
