import type { GameState } from '../../domain/game-state';
import { isBlockingEventPending } from '../../domain/event/engine';
import { getContestSitePlan } from '../../domain/resources/regional-engine';

export type PlayerGuidanceSection = 'overview' | 'contests' | 'regions' | 'people' | 'finance' | 'events' | 'archive';

export interface PlayerGuidance {
  readonly code: string;
  readonly title: string;
  readonly description: string;
  readonly reason: string;
  readonly section: PlayerGuidanceSection;
  readonly actionLabel: string;
  readonly priority: 'urgent' | 'next' | 'maintenance';
}

const guidance = (
  code: string,
  title: string,
  description: string,
  reason: string,
  section: PlayerGuidanceSection,
  actionLabel: string,
  priority: PlayerGuidance['priority'] = 'next',
): PlayerGuidance => ({ code, title, description, reason, section, actionLabel, priority });

/**
 * Derives one actionable next step from persisted game facts.
 * This query is advisory only: it never changes state or restricts player freedom.
 */
export const getCurrentPlayerGuidance = (state: GameState): PlayerGuidance => {
  const interruptingEvent = state.events.instances.find((event) =>
    event.status === 'pending' &&
    event.interruptPolicy !== 'none' &&
    event.choices.length > 0,
  );

  if (interruptingEvent || isBlockingEventPending(state)) {
    return guidance(
      'resolve-blocking-event',
      interruptingEvent?.title ?? '处理待决重大事件',
      interruptingEvent?.summary ?? '有一项需要处理的重大事件，完成决策后才能继续月度结算。',
      '重大事件具有中断时间推进的权限，应先处理它，再继续原有经营安排。',
      'events',
      '前往事件中心',
      'urgent',
    );
  }

  if (state.timeline.phase === 'error-paused') {
    return guidance(
      'recover-monthly-resolution',
      '恢复暂停的月度结算',
      state.timeline.resolution?.error?.message ?? '月度结算因系统错误暂停，可以在总览中查看并重试。',
      '未完成的结算任务仍保留在当前结算上下文中；恢复前不要假定本月已经结算完成。',
      'overview',
      '查看结算状态',
      'urgent',
    );
  }

  if (state.timeline.phase === 'resolving') {
    return guidance(
      'continue-monthly-resolution',
      '完成本月结算',
      '当前月份仍在处理已安排的任务。结算完成后，系统才会进入下一个月份。',
      '月度结算按任务依赖顺序执行，已完成任务不会因恢复而重复执行。',
      'overview',
      '查看结算状态',
      'urgent',
    );
  }

  if (state.timeline.phase === 'awaiting-decision') {
    const decision = state.timeline.resolution?.pendingDecision;
    return guidance(
      'resolve-monthly-decision',
      decision?.title ?? '处理月度决策',
      decision?.description ?? '月度结算正在等待玩家选择。',
      '当前结算流程已暂停，处理决策后才能继续。',
      'overview',
      '查看待处理决策',
      'urgent',
    );
  }

  const currentYearNoip = state.contests.instances.find((item) =>
    item.definitionId === 'noip' && item.seasonStartYear === state.time.year,
  );
  const noipSeasonStartYear = state.time.month >= 11 && !currentYearNoip
    ? state.time.year + 1
    : state.time.year;
  const projectId = `noip-project-${noipSeasonStartYear}`;
  const contestId = `noip-${noipSeasonStartYear}`;
  const project = state.competition.problemSettingProjects.find((item) => item.id === projectId);
  const contest = state.contests.instances.find((item) => item.id === contestId);

  if (!project && !contest) {
    const currentIndex = state.time.year * 12 + state.time.month;
    const noipIndex = noipSeasonStartYear * 12 + 11;
    if (currentIndex < noipIndex) {
      return guidance(
        'plan-noip',
        `启动 ${noipSeasonStartYear} 赛季 NOIP 筹备`,
        '选择命题团队、负责人和赛事岗位，创建本年度的命题项目与赛事实例。',
        'NOIP 固定在 11 月举行；只要尚未进入赛事月份，就可以提前建立筹备项目。',
        'contests',
        '进入赛事管理',
      );
    }

    return guidance(
      'prepare-organization',
      '检查协会人员与资源',
      `当前没有进行中的 ${noipSeasonStartYear} 赛季 NOIP 筹备项目。可以检查人员岗位资格、月度服务容量和设备/场地维护配置。`,
      '本年度 NOIP 筹备窗口已过；可以先改善组织供给，并在下一年度赛事前重新规划。',
      'people',
      '检查人员与资源',
      'maintenance',
    );
  }

  if (project?.status === 'working') {
    const due = project.dueAt
      ? `${project.dueAt.year} 年 ${String(project.dueAt.month).padStart(2, '0')} 月`
      : '计划完成月份';
    return guidance(
      'advance-problem-setting',
      '推进命题任务',
      `命题团队正在工作，预计于 ${due} 完成。推进月份以执行已安排的命题任务。`,
      '命题完成由月度任务调度器触发；仅等待不会自动流逝游戏时间。',
      'overview',
      '查看并推进时间',
    );
  }

  if (project?.status === 'awaiting-verification') {
    return guidance(
      'verify-problem-set',
      '对命题结果进行验题',
      '命题结果已经生成。你可以执行验题以发现部分潜在缺陷，也可以选择跳过并承担未处理风险。',
      '验题状态会进入赛事质量与风险评估；跳过验题不会被视为已经完成质量检查。',
      'contests',
      '进入赛事管理',
    );
  }

  if (project?.status === 'awaiting-corrections') {
    const discovered = project.result?.defects.filter((defect) => defect.status === 'discovered').length ?? 0;
    return guidance(
      'correct-problem-defects',
      '修正已发现的命题缺陷',
      `验题已发现 ${discovered} 项缺陷。完成修正后，命题项目才能进入就绪状态。`,
      '当前赛事实例依赖命题项目就绪；未完成修正会阻止赛事正常执行。',
      'contests',
      '进入赛事管理',
    );
  }

  if (project?.status === 'ready' && contest?.status === 'planned') {
    const sitePlan = getContestSitePlan(state, contest.id);
    if (sitePlan && !sitePlan.sufficient) {
      return guidance(
        'allocate-provincial-exam-sites',
        '配置省级考点网络',
        `赛事计划需求上限为 ${sitePlan.requiredCapacity} 个机位，当前已分配 ${sitePlan.allocatedCapacity} 个。请为参与省份配置主考点并补足容量。`,
        sitePlan.reasons.join('；'),
        'regions',
        '管理省级考点',
      );
    }
    const scheduled = `${contest.scheduledAt.year} 年 ${String(contest.scheduledAt.month).padStart(2, '0')} 月`;
    return guidance(
      'advance-contest-execution',
      '推进至赛事执行',
      `命题已经就绪，赛事计划于 ${scheduled} 举办。推进月份以触发赛事执行并生成赛后报告。`,
      '赛事执行任务已安排在计划月份，并依赖命题项目成功完成。',
      'overview',
      '查看并推进时间',
    );
  }

  const report = contest?.resultReportId
    ? state.contests.reports.find((item) => item.id === contest.resultReportId)
    : undefined;

  if (report && report.financialSettlementId === null) {
    return guidance(
      'settle-contest-finances',
      '核对并结算赛事财务',
      '赛事报告已经生成。录入实际赛事收入，系统将使用报告中的直接成本核算结果写入财务账本。',
      report.performance.status === 'not-held'
        ? '本场赛事未能举办；不要推断实际报名或资源消耗，按真实发生情况录入收入。'
        : '财务结算读取实际收入与报告核算的直接成本；财务结果与赛事质量分别评价。',
      'finance',
      '进入财务经营',
    );
  }

  if (report) {
    return guidance(
      'review-contest-report',
      '复盘赛事结果并调整经营',
      '赛事报告和财务结算已经形成。查看质量、报名、资源、人员、风险与现金流等独立维度，再决定后续经营安排。',
      '赛后反馈是多维事实，不应将报名人数、赛事质量或净现金流压缩成单一分数。',
      'archive',
      '查看历史档案',
    );
  }

  return guidance(
    'review-contest-preparation',
    '检查赛事筹备状态',
    '当前赛季已有筹备记录，但尚未形成可供复盘的赛事报告。进入赛事管理检查项目和赛事状态。',
    '赛事执行依赖命题、资源和人员安排全部满足对应条件。',
    'contests',
    '检查赛事管理',
  );
};
