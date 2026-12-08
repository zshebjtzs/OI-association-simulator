import type { EventDefinition } from '../../core/domain/event/types';

const acknowledgeChoice = [{ id: 'acknowledge', label: '确认', effects: [] }] as const;

export const coreEventDefinitions: readonly EventDefinition[] = [
  {
    id: 'problem-setting.completed',
    title: '命题项目完成',
    category: 'notification',
    priority: 'normal',
    interruptPolicy: 'none',
    triggers: [{ type: 'internal-event', eventType: 'problem-setting.completed' }],
    summary: '命题项目已经完成，可以查看项目状态并继续后续验题工作。',
    details: '命题项目已由月度任务执行完成。此通知仅记录业务状态变化，不会自动替玩家作出验题决定。',
    choices: acknowledgeChoice,
    repeatPolicy: 'each-occurrence',
  },
  {
    id: 'contest.completed',
    title: '赛事执行报告已生成',
    category: 'report',
    priority: 'normal',
    interruptPolicy: 'none',
    triggers: [{ type: 'internal-event', eventType: 'contest.completed' }],
    summary: '赛事执行完成，赛后报告已经归档。',
    details: '可以前往历史档案查看赛事质量、执行表现、资源使用和经营反馈。',
    choices: [],
    repeatPolicy: 'each-occurrence',
  },
  {
    id: 'contest.not-held',
    title: '赛事未能正常举办',
    category: 'warning',
    priority: 'high',
    interruptPolicy: 'none',
    triggers: [{ type: 'internal-event', eventType: 'contest.not-held' }],
    summary: '赛事未能正常举办，系统已保留业务失败结果和赛后记录。',
    details: '请检查赛事报告中的资源缺口、准备情况和业务原因。该通知不会把正常业务失败当作程序错误。',
    choices: [],
    repeatPolicy: 'each-occurrence',
  },
  {
    id: 'season.opening',
    title: '新赛季经营窗口',
    category: 'notification',
    priority: 'low',
    interruptPolicy: 'none',
    triggers: [{ type: 'date', month: 9 }],
    summary: '新赛季已经开始，可以规划本赛季的竞赛与协会经营安排。',
    details: '时间不会自动推进。你可以在当前月份自由安排事务，并在准备完成后主动推进时间。',
    choices: [],
    repeatPolicy: 'each-occurrence',
  },
];
