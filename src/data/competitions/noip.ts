import type { ContestDefinition } from '../../core/domain/contest/types';

/**
 * First concrete contest template. Evaluation dimensions expose evidence only;
 * they intentionally do not lock a final metric set, weighting, or aggregate score.
 */
export const noipContestDefinition: ContestDefinition = {
  id: 'noip',
  name: '全国青少年信息学奥林匹克联赛（NOIP）',
  calendarEntryId: 'noip',
  evaluationDimensions: [
    { id: 'problem-setting-quality', label: '命题质量', source: 'problem-setting-quality' },
    { id: 'verification-status', label: '质量控制', source: 'verification-status' },
    { id: 'defect-exposure', label: '缺陷状态', source: 'defect-exposure' },
  ],
};
