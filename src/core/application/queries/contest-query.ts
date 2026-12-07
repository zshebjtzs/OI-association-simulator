import type { GameState } from '../../domain/game-state';
import type { ContestPostmortemReport } from '../../domain/contest/types';
import type { ContestPersonnelRole } from '../../domain/organization/types';
import type { ResourceKind } from '../../domain/resources/types';
import type { ContestSettlementTransaction } from '../../domain/finance/types';

export type ContestFeedbackSignalKind = 'strength' | 'bottleneck' | 'observation';

export interface ContestFeedbackSignal {
  readonly kind: ContestFeedbackSignalKind;
  readonly code: string;
  readonly title: string;
  readonly detail: string;
}

export interface ContestBusinessFeedback {
  readonly reportId: string;
  readonly contestInstanceId: string;
  readonly definitionId: string;
  readonly contestName: string;
  readonly generatedAt: string;
  readonly outcome: ContestPostmortemReport['performance']['status'];
  readonly quality: ContestPostmortemReport['qualityAssessment'];
  readonly participation: {
    readonly expected: number;
    readonly minimum: number;
    readonly maximum: number;
    readonly actual: number | null;
    readonly variance: number | null;
    readonly fulfillmentRate: number | null;
  };
  readonly operations: {
    readonly resourceCoverage: readonly {
      readonly kind: ResourceKind;
      readonly requiredUnits: number;
      readonly reservedUnits: number;
      readonly shortfallUnits: number;
      readonly surplusUnits: number;
      readonly coverageRate: number | null;
    }[] | null;
    readonly staffing: {
      readonly assignmentCount: number;
      readonly personnelCount: number;
      readonly serviceUnits: number;
      readonly unitsByRole: Readonly<Record<ContestPersonnelRole, number>>;
    };
    readonly risk: {
      readonly incidentCount: number;
      readonly totalImpact: number;
      readonly potentialDefectCount: number;
      readonly latentDefectCount: number;
    };
    readonly issueCodes: readonly string[];
  };
  readonly finance: {
    readonly contestSettlement: {
      readonly status: 'settled' | 'unsettled';
      readonly revenue: number | null;
      readonly directCosts: number | null;
      readonly netCashFlow: number | null;
      readonly settlementId: string | null;
    };
    readonly monthlyMaintenance: {
      readonly status: 'maintained' | 'partial' | 'deferred';
      readonly totalDue: number;
      readonly paidAmount: number;
      readonly shortfall: number;
      readonly capacityFactor: number;
    } | null;
  };
  readonly longTermImpacts: ContestPostmortemReport['longTermImpacts'];
  readonly notes: ContestPostmortemReport['notes'];
  readonly signals: readonly ContestFeedbackSignal[];
}

const createSignals = (
  feedback: Omit<ContestBusinessFeedback, 'signals'>,
): readonly ContestFeedbackSignal[] => {
  const signals: ContestFeedbackSignal[] = [];

  if (feedback.outcome === 'completed') {
    signals.push({
      kind: 'strength',
      code: 'contest-completed',
      title: '赛事按计划完成',
      detail: '赛事执行状态为 completed；这不代表其他质量维度或财务结果必然优秀。',
    });
  } else if (feedback.outcome === 'degraded') {
    signals.push({
      kind: 'bottleneck',
      code: 'contest-degraded',
      title: '赛事降级完成',
      detail: '赛事发生了影响执行结果的问题，应结合质量评价与风险记录复盘。',
    });
  } else {
    signals.push({
      kind: 'bottleneck',
      code: 'contest-not-held',
      title: '赛事未能举办',
      detail: '赛事未进入正常执行；报告中的资源或命题准备事实可用于定位阻塞原因。',
    });
  }

  if (feedback.outcome === 'not-held' && feedback.operations.issueCodes.includes('resources-not-ready')) {
    signals.push({
      kind: 'bottleneck',
      code: 'resource-shortfall',
      title: '赛事资源未满足要求',
      detail: '至少一类资源未达到赛事定义要求，资源缺口阻止了赛事举办。',
    });
  }

  if (feedback.operations.risk.incidentCount > 0) {
    signals.push({
      kind: 'bottleneck',
      code: 'risk-incidents',
      title: '执行中发生质量事故',
      detail: `记录到 ${feedback.operations.risk.incidentCount} 起事故，累计影响值 ${feedback.operations.risk.totalImpact}；请结合事故类型和严重程度复盘。`,
    });
  } else if (feedback.operations.risk.latentDefectCount > 0 && feedback.outcome !== 'not-held') {
    signals.push({
      kind: 'observation',
      code: 'latent-risk-without-incident',
      title: '存在潜在缺陷，但未抽中实际事故',
      detail: '本次没有发生实际事故不等于潜在缺陷已经消失，仍应保留质量控制记录。',
    });
  }

  const actual = feedback.participation.actual;
  const variance = feedback.participation.variance;
  if (actual !== null && variance !== null) {
    signals.push({
      kind: 'observation',
      code: 'participation-variance',
      title: variance === 0 ? '报名规模符合预期' : variance > 0 ? '报名人数高于预期' : '报名人数低于预期',
      detail: `实际报名 ${actual} 人，相对预期 ${feedback.participation.expected} 人，差值 ${variance > 0 ? '+' : ''}${variance} 人。报名规模是经营表现，不直接等同于赛事质量。`,
    });
  } else {
    signals.push({
      kind: 'observation',
      code: 'participation-unavailable',
      title: '没有实际报名人数',
      detail: '赛事未正常举办或历史数据不可用，因此不推断实际报名规模。',
    });
  }

  if (feedback.operations.staffing.assignmentCount === 0) {
    signals.push({
      kind: 'observation',
      code: 'staffing-not-recorded',
      title: '未记录赛事岗位排班',
      detail: '本报告没有人员岗位安排记录；由于当前赛事定义未声明岗位最低配置，不将其直接判定为执行失败。',
    });
  }

  const maintenance = feedback.finance.monthlyMaintenance;
  if (maintenance && maintenance.status !== 'maintained') {
    signals.push({
      kind: 'bottleneck',
      code: 'monthly-maintenance-shortfall',
      title: '当月资源维护资金不足',
      detail: `当月维护应付 ${maintenance.totalDue}，实付 ${maintenance.paidAmount}，缺口 ${maintenance.shortfall}；设备与场地容量系数为 ${Math.round(maintenance.capacityFactor * 100)}%。`,
    });
  }

  if (feedback.finance.contestSettlement.status === 'unsettled') {
    signals.push({
      kind: 'observation',
      code: 'finance-pending',
      title: '赛事财务尚未结算',
      detail: '尚未录入该赛事的实际收入和直接支出，当前不能判断其净现金流。',
    });
  } else if (feedback.finance.contestSettlement.netCashFlow !== null) {
    const netCashFlow = feedback.finance.contestSettlement.netCashFlow;
    const revenue = feedback.finance.contestSettlement.revenue;
    const directCosts = feedback.finance.contestSettlement.directCosts;
    signals.push({
      kind: netCashFlow > 0 ? 'strength' : netCashFlow < 0 ? 'bottleneck' : 'observation',
      code: 'financial-result',
      title: netCashFlow > 0 ? '赛事形成正净现金流' : netCashFlow < 0 ? '赛事形成负净现金流' : '赛事净现金流持平',
      detail: `实际收入 ${revenue}，直接支出 ${directCosts}，净现金流 ${netCashFlow > 0 ? '+' : ''}${netCashFlow}。财务结果与赛事质量分别评价。`,
    });
  }

  return signals;
};

/**
 * Builds an explainable read model from persisted contest, resource, staffing and finance facts.
 * It deliberately derives feedback instead of storing duplicate snapshots or inventing new balance rules.
 */
export const getContestBusinessFeedback = (
  state: GameState,
  reportId: string,
): ContestBusinessFeedback | null => {
  const report = state.contests.reports.find((item) => item.id === reportId);
  if (!report) return null;

  const instance = state.contests.instances.find((item) => item.id === report.contestInstanceId);
  if (!instance) return null;

  const assignmentUnits: Record<ContestPersonnelRole, number> = {
    'event-coordinator': 0,
    judge: 0,
    'technical-support': 0,
    'venue-support': 0,
  };
  for (const assignment of instance.staffingAssignments) {
    assignmentUnits[assignment.role] += assignment.units;
  }

  const usage = report.resourceUsage?.source === 'simulated' ? report.resourceUsage : null;
  const resourceCoverage = usage
    ? instance.definitionSnapshot.resourceRequirements.map((requirement) => {
      const reservedUnits = usage.reservationUnits[requirement.kind];
      return {
        kind: requirement.kind,
        requiredUnits: requirement.units,
        reservedUnits,
        shortfallUnits: Math.max(0, requirement.units - reservedUnits),
        surplusUnits: Math.max(0, reservedUnits - requirement.units),
        coverageRate: requirement.units === 0 ? null : reservedUnits / requirement.units,
      };
    })
    : null;

  const actual = report.participation.registeredParticipants;
  const variance = actual === null ? null : actual - report.participation.expectedDemand;
  const settlement = state.finance.transactions.find((transaction): transaction is ContestSettlementTransaction =>
    'kind' in transaction &&
    transaction.kind === 'contest-settlement' &&
    transaction.reportId === report.id,
  );
  const staffing = {
    assignmentCount: instance.staffingAssignments.length,
    personnelCount: new Set(instance.staffingAssignments.map((assignment) => assignment.personnelId)).size,
    serviceUnits: instance.staffingAssignments.reduce((sum, assignment) => sum + assignment.units, 0),
    unitsByRole: assignmentUnits,
  };

  const maintenance = state.resources.maintenanceAssessments.find((assessment) =>
    assessment.year === report.performance.completedAt.year &&
    assessment.month === report.performance.completedAt.month,
  );

  const partial: Omit<ContestBusinessFeedback, 'signals'> = {
    reportId: report.id,
    contestInstanceId: instance.id,
    definitionId: instance.definitionId,
    contestName: instance.definitionSnapshot.name,
    generatedAt: report.generatedAt,
    outcome: report.performance.status,
    quality: report.qualityAssessment,
    participation: {
      expected: report.participation.expectedDemand,
      minimum: report.participation.minimumDemand,
      maximum: report.participation.maximumDemand,
      actual,
      variance,
      fulfillmentRate: actual === null || report.participation.expectedDemand === 0
        ? null
        : actual / report.participation.expectedDemand,
    },
    operations: {
      resourceCoverage,
      staffing,
      risk: {
        incidentCount: report.riskAssessment?.actualIncidents.length ?? 0,
        totalImpact: report.riskAssessment?.totalImpact ?? 0,
        potentialDefectCount: report.riskAssessment?.potentialDefectCount ?? 0,
        latentDefectCount: report.riskAssessment?.evaluations.filter((evaluation) => evaluation.sourceStatus === 'latent').length ?? 0,
      },
      issueCodes: [...report.performance.issueCodes],
    },
    finance: {
      contestSettlement: settlement
        ? {
          status: 'settled',
          revenue: settlement.revenue,
          directCosts: settlement.directCosts,
          netCashFlow: settlement.revenue - settlement.directCosts,
          settlementId: settlement.id,
        }
        : {
          status: 'unsettled',
          revenue: null,
          directCosts: null,
          netCashFlow: null,
          settlementId: null,
        },
      monthlyMaintenance: maintenance ? {
        status: maintenance.status,
        totalDue: maintenance.totalDue,
        paidAmount: maintenance.paidAmount,
        shortfall: maintenance.shortfall,
        capacityFactor: maintenance.capacityFactor,
      } : null,
    },
    longTermImpacts: report.longTermImpacts.map((impact) => ({ ...impact })),
    notes: report.notes.map((note) => ({ ...note })),
  };

  return { ...partial, signals: createSignals(partial) };
};

/** Returns a newest-first feedback history, optionally restricted to one contest definition. */
export const getContestBusinessFeedbackHistory = (
  state: GameState,
  definitionId?: string,
): readonly ContestBusinessFeedback[] =>
  state.contests.reports
    .filter((report) => definitionId === undefined || report.definitionId === definitionId)
    .map((report) => getContestBusinessFeedback(state, report.id))
    .filter((feedback): feedback is ContestBusinessFeedback => feedback !== null)
    .sort((left, right) =>
      Date.parse(right.generatedAt) - Date.parse(left.generatedAt) ||
      left.reportId.localeCompare(right.reportId),
    );
