import type { ContestDefinition } from '../../core/domain/contest/types';
import { noipContestDefinition } from './noip';

/**
 * NOI and the NOI summer camp share the same problem-setting project and
 * calendar window, but remain independent operational contest instances.
 * Demand is an explicit player forecast on each instance.
 */
export const noiContestDefinition: ContestDefinition = {
  ...noipContestDefinition,
  id: 'noi',
  name: '全国青少年信息学奥林匹克竞赛（NOI）',
  calendarEntryId: 'noi',
  demandRules: { expectedParticipants: 0, maxDeviation: 0 },
};

export const noiSummerCampContestDefinition: ContestDefinition = {
  ...noipContestDefinition,
  id: 'noi-summer-camp',
  name: 'NOI 夏令营体验赛',
  calendarEntryId: 'noi-summer-camp',
  demandRules: { expectedParticipants: 0, maxDeviation: 0 },
};
