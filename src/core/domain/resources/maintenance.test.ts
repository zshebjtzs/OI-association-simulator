import { describe, expect, it } from 'vitest';
import { executeResourceCommand } from '../../application/commands/resource-command';
import { createNewGame } from '../new-game';
import type { GameState } from '../game-state';
import { calculateCashBalance } from '../finance/ledger';
import { getResourcePoolOperationalCapacity } from './capacity';
import { advanceMonth, resolveMonthlyDecision } from '../time/engine';
import type { TaskExecutor } from '../time/engine';
import { replaceFutureSchedule } from '../time/schedule';
import type { ScheduledTaskInput } from '../time/types';
import { createSaveFile, deserializeSaveFile } from '../../persistence/save-file';

const createState = (initialFunds = 0): GameState => {
  const result = createNewGame({
    id: 'resource-maintenance-test', createdAt: '2026-12-06T00:00:00.000Z',
    initialTime: { year: 2027, month: 9 }, associationName: '资源维护测试协会',
    rngSeed: 20261206, initialFunds,
  });
  if (!result.ok) throw new Error('Test fixture creation failed.');
  return result.value;
};

const createVenue = (state: GameState, costPerUnit: number) => executeResourceCommand(state, {
  type: 'resource.create-pool', id: 'main-venue', kind: 'venue', name: '主会场',
  capacityUnits: 4, monthlyMaintenanceCostPerUnit: costPerUnit,
  occurredAt: '2026-12-06T00:30:00.000Z',
});

const task: ScheduledTaskInput = {
  id: 'maintenance-decision', due: { year: 2027, month: 9 }, kind: 'test.maintenance-decision',
  priority: 0, dependencies: [], payload: {},
};
const decisionExecutor: TaskExecutor = (state, scheduledTask, context) => context.decision === null
  ? { kind: 'decision-required', decision: {
      id: 'maintenance-decision-request', taskId: scheduledTask.id, title: '继续月度结算',
      description: '确认继续执行本月任务', choices: [{ id: 'continue', label: '继续' }],
    } }
  : { kind: 'completed', nextState: state, message: '已继续' };
const complete: TaskExecutor = (state) => ({ kind: 'completed', nextState: state, message: '完成' });

describe('monthly resource maintenance', () => {
  it('partially pays maintenance and limits only new equipment/venue commitments', () => {
    const created = createVenue(createState(10), 5);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const result = advanceMonth(created.value, '2026-12-06T01:00:00.000Z', complete);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.resources.maintenanceAssessments[0]).toMatchObject({
      year: 2027, month: 9, totalDue: 20, paidAmount: 10, shortfall: 10,
      status: 'partial', capacityFactor: 0.75, transactionId: 'resource-maintenance:2027-09',
    });
    expect(result.value.finance.transactions).toHaveLength(1);
    expect(result.value.finance.transactions[0]).toMatchObject({ kind: 'resource-maintenance', amount: 10 });
    expect(calculateCashBalance(result.value.finance)).toBe(0);
    expect(getResourcePoolOperationalCapacity(result.value.resources, 'main-venue', { year: 2027, month: 9 }, 0)).toBe(3);
    expect(getResourcePoolOperationalCapacity(result.value.resources, 'main-venue', { year: 2027, month: 9 }, 4)).toBe(4);
    expect(result.value.timeline.monthlyReports[0]?.summary).toContain('已支付 10，未支付 10');
  });

  it('restores full capacity when the next month is fully maintained', () => {
    const created = createVenue(createState(100), 5);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const september = advanceMonth(created.value, '2026-12-06T01:00:00.000Z', complete);
    expect(september.ok).toBe(true);
    if (!september.ok) return;
    expect(calculateCashBalance(september.value.finance)).toBe(80);
    const october = advanceMonth(september.value, '2026-12-06T02:00:00.000Z', complete);
    expect(october.ok).toBe(true);
    if (!october.ok) return;
    expect(october.value.resources.maintenanceAssessments).toHaveLength(2);
    expect(october.value.resources.maintenanceAssessments[1]).toMatchObject({
      year: 2027, month: 10, totalDue: 20, paidAmount: 20, shortfall: 0, status: 'maintained', capacityFactor: 1,
    });
    expect(calculateCashBalance(october.value.finance)).toBe(60);
  });

  it('does not charge twice when a monthly resolution pauses, saves, and resumes', () => {
    const created = createVenue(createState(10), 5);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const planned = replaceFutureSchedule(created.value, [task], '2026-12-06T00:45:00.000Z');
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    const waiting = advanceMonth(planned.value, '2026-12-06T01:00:00.000Z', decisionExecutor);
    expect(waiting.ok).toBe(true);
    if (!waiting.ok) return;
    expect(waiting.value.timeline.phase).toBe('awaiting-decision');
    expect(waiting.value.resources.maintenanceAssessments).toHaveLength(1);
    const save = createSaveFile(waiting.value, '2026-12-06T01:01:00.000Z');
    expect(save.ok).toBe(true);
    if (!save.ok) return;
    const loaded = deserializeSaveFile(JSON.stringify(save.value));
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    const resumed = resolveMonthlyDecision(loaded.value.gameState, 'maintenance-decision-request', 'continue', '2026-12-06T01:02:00.000Z', decisionExecutor);
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;
    expect(resumed.value.resources.maintenanceAssessments).toHaveLength(1);
    expect(resumed.value.finance.transactions).toHaveLength(1);
    expect(calculateCashBalance(resumed.value.finance)).toBe(0);
  });

  it('keeps personnel service costs separate from recurring maintenance', () => {
    expect(executeResourceCommand(createState(), {
      type: 'resource.create-pool', id: 'staff', kind: 'personnel', name: '人员服务',
      capacityUnits: 4, monthlyMaintenanceCostPerUnit: 1, occurredAt: '2026-12-06T00:30:00.000Z',
    })).toMatchObject({ ok: false, error: { code: 'invalid-pool' } });
  });
});
