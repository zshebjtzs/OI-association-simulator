<script setup lang="ts">
import { computed, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { createStarterGame, STARTER_INITIAL_FUNDS, STARTER_PERSONNEL, STARTER_PROBLEM_SETTING_RULES } from './core/application/scenarios/starter-game';
import { executeContestCommand } from './core/application/commands/contest-command';
import { executeContestFinancialSettlementCommand } from './core/application/commands/contest-finance-command';
import { executePersonnelCommand } from './core/application/commands/personnel-command';
import { executeParticipantCommand } from './core/application/commands/participant-command';
import { executeNationalTeamCommand } from './core/application/commands/national-team-command';
import { getNationalTeamCandidates, getNationalTeamOverview } from './core/application/queries/national-team-query';
import type { NationalTeamCycle, NationalTeamIoiAward } from './core/domain/national-team/types';
import { executeProblemSettingCommand } from './core/application/commands/problem-setting-command';
import { executeResourceCommand } from './core/application/commands/resource-command';
import { executeTimeCommand } from './core/application/commands/time-command';
import { createContestTaskExecutor } from './core/application/tasks/contest-task';
import { createProblemSettingTaskExecutor } from './core/application/tasks/problem-setting-task';
import { createEventAwareTaskExecutor } from './core/application/tasks/event-aware-task';
import { executeEventCommand } from './core/application/commands/event-command';
import { getEventCenterSnapshot } from './core/application/queries/event-query';
import { getEventCategoryLabel, isBlockingEventPending } from './core/domain/event/engine';
import { getContestBusinessFeedback, getContestBusinessFeedbackHistory } from './core/application/queries/contest-query';
import { getCurrentPlayerGuidance } from './core/application/queries/player-guidance';
import { getParticipantOverview, getContestRegistrationOverview, getCspStageRegistrationOverview } from './core/application/queries/participant-query';
import { getParticipantEligibility } from './core/domain/participants/eligibility';
import { getCspSeasonStartYear } from './core/domain/participants/types';
import type { CompetitionStage, CspCompetitionStage, CompetitionResultOutcome, EligibilityTarget } from './core/domain/participants/types';
import { getSeasonCalendar, type ContestSimulationStatus, type SeasonCalendarPeriod } from './core/application/queries/season-calendar-query';
import { completeOnboardingStep, dismissOnboarding, startOnboarding } from './core/domain/tutorial/commands';
import type { GameState } from './core/domain/game-state';
import type { ContestPersonnelRole } from './core/domain/organization/types';
import type { ResourceKind } from './core/domain/resources/types';
import { calculateCashBalance } from './core/domain/finance/ledger';
import { noipContestDefinition } from './data/competitions/noip';
import { cspContestDefinitions } from './data/competitions/csp';
import { createProvincialSelectionContestDefinition } from './data/competitions/provincial-selection';
import { noiContestDefinition, noiSummerCampContestDefinition } from './data/competitions/noi';
import { createSaveFile } from './core/persistence/save-file';
import { LocalStorageSaveRepository } from './adapters/web/local-storage-save-repository';
import HelpCenter from './components/HelpCenter.vue';
import RegionalManagement from './components/RegionalManagement.vue';

type Section = 'overview' | 'calendar' | 'national-team' | 'participants' | 'contests' | 'regions' | 'people' | 'finance' | 'events' | 'archive';
const SAVE_SLOT = 'autosave';
const repository = new LocalStorageSaveRepository(window.localStorage);
const game = shallowRef<GameState | null>(null);
const loading = ref(true);
const showOpeningStory = ref(false);
const showHelpCenter = ref(false);
const loadError = ref(false);
const section = ref<Section>('overview');
const lastWorkSection = ref<Section>('overview');
const saveState = ref('尚未读取存档');
const feedbackMessage = ref('');
const feedbackError = ref(false);
const associationName = ref('新生 OI 协会');
const initialFunds = ref(STARTER_INITIAL_FUNDS);
const selectedTeam = ref<string[]>(STARTER_PERSONNEL.map((person) => person.id));
const selectedLeader = ref(STARTER_PERSONNEL[0]?.id ?? '');
const coordinatorId = ref<string>(STARTER_PERSONNEL[0]?.id ?? '');
const judgeId = ref<string>(STARTER_PERSONNEL[1]?.id ?? '');
const revenueInput = ref(0);
const selectedReportId = ref('');
const personnelCapacityDraft = reactive<Record<string, number>>({});
const maintenanceDraft = reactive<Record<string, number>>({});
const participantName = ref('');
const participantSchoolStage = ref<'junior-high' | 'senior-high'>('junior-high');
const participantProvinceId = ref('');
const selectedParticipantProvinceId = ref<string | null>(null);
const selectedProvincialRegistrationContestId = ref('');
const selectedParticipantId = ref('');
const selectedCompetitionStage = ref<CompetitionStage>('csp-s-preliminary');
const selectedResultOutcome = ref<CompetitionResultOutcome>('formal-qualification');
const selectedNoipContestId = ref('');
const selectedNationalRegistrationContestId = ref('');
const selectedNationalTeamCycleId = ref('');
const selectedNationalTeamNoiInstanceId = ref('');
const trainingTeamSelection = ref<string[]>([]);
const winterCampAttendanceSelection = ref<string[]>([]);
const trainingCompletionSelection = ref<string[]>([]);
const finalNationalTeamSelection = ref<string[]>([]);
const selectedIoiMonth = ref(6);
const ioiAwardDraft = reactive<Record<string, NationalTeamIoiAward>>({});
const noiExpectedParticipants = ref(0);
const noiDemandDeviation = ref(0);
const noiSummerCampExpectedParticipants = ref(0);
const noiSummerCampDemandDeviation = ref(0);
const selectedCspRegistrationStage = ref<CspCompetitionStage>('csp-s-preliminary');
const selectedCspContestStage = ref<CspCompetitionStage>('csp-j-preliminary');
const cspExpectedParticipants = ref(0);
const cspDemandDeviation = ref(0);
const cspTeam = ref<string[]>(STARTER_PERSONNEL.map((person) => person.id));
const cspLeader = ref<string>(STARTER_PERSONNEL[0]?.id ?? '');
const cspCoordinator = ref<string>(STARTER_PERSONNEL[0]?.id ?? '');
const cspJudge = ref<string>(STARTER_PERSONNEL[1]?.id ?? '');
const selectedProvincialProvinceId = ref('');
const provincialExpectedParticipants = ref(0);
const provincialDemandDeviation = ref(0);

const roleOptions: readonly { value: ContestPersonnelRole; label: string }[] = [
  { value: 'event-coordinator', label: '赛事协调' },
  { value: 'judge', label: '评测/裁判' },
  { value: 'technical-support', label: '技术支持' },
  { value: 'venue-support', label: '场地支持' },
];
const sections: readonly { id: Section; label: string; en: string }[] = [
  { id: 'overview', label: '经营总览', en: 'OVERVIEW' },
  { id: 'calendar', label: '赛季日历', en: 'SEASON CALENDAR' },
  { id: 'national-team', label: '国家队体系', en: 'NATIONAL TEAM' },
  { id: 'participants', label: '选手与资格', en: 'PARTICIPANTS' },
  { id: 'contests', label: '赛事管理', en: 'COMPETITIONS' },
  { id: 'regions', label: '省级组织与考点', en: 'PROVINCIAL NETWORK' },
  { id: 'people', label: '人员与资源', en: 'ORGANIZATION' },
  { id: 'finance', label: '财务经营', en: 'FINANCE' },
  { id: 'events', label: '事件中心', en: 'EVENT CENTER' },
  { id: 'archive', label: '历史档案', en: 'ARCHIVE' },
];

const now = (): string => {
  const current = Date.now();
  const previous = game.value ? Date.parse(game.value.meta.updatedAt) : 0;
  return new Date(Math.max(current, previous + 1)).toISOString();
};

function createTaskExecutor() {
  return createEventAwareTaskExecutor(
    createProblemSettingTaskExecutor(createContestTaskExecutor()),
    now,
  );
}

function navigateToSection(nextSection: Section): void {
  if (nextSection !== 'events') lastWorkSection.value = nextSection;
  section.value = nextSection;
  if (nextSection === 'contests' && onboardingStep.value === 'workspace-overview') {
    completeTutorialStep('workspace-overview');
  }
}
function completeTutorialStep(stepId: 'workspace-overview' | 'create-first-contest'): void {
  if (!game.value) return;
  const tutorial = completeOnboardingStep(game.value.tutorial, stepId);
  if (tutorial === game.value.tutorial) return;
  commit({ ...game.value, tutorial });
  if (tutorial.onboardingStatus === 'completed') showMessage('基础引导已完成。现在可以自由安排协会经营。');
}
function stopOnboarding(): void {
  if (!game.value) return;
  const tutorial = dismissOnboarding(game.value.tutorial);
  if (tutorial === game.value.tutorial) return;
  commit({ ...game.value, tutorial }, '已中止新手引导；本存档后续不会自动再次启动这套引导。');
}
function returnToWorkSection(): void {
  section.value = lastWorkSection.value;
}
const formatMoney = (value: number): string => new Intl.NumberFormat('zh-CN', {
  style: 'currency', currency: 'CNY', maximumFractionDigits: 0,
}).format(value);
const formatMonth = (time: { year: number; month: number }): string => `${time.year} 年 ${String(time.month).padStart(2, '0')} 月`;
function calendarPeriodLabel(period: SeasonCalendarPeriod): string {
  return period === 'past' ? '已过去' : period === 'current' ? '当前月份' : '即将到来';
}
function calendarSimulationLabel(status: ContestSimulationStatus): string {
  const labels: Record<ContestSimulationStatus, string> = {
    'calendar-only': '仅有赛历安排',
    'not-created': '尚未建立经营实例',
    planned: '筹备中',
    completed: '已完成',
    degraded: '降级完成',
    'not-held': '未能举办',
    partial: '部分阶段已建立 / 执行',
  };
  return labels[status];
}
const currentBalance = computed(() => game.value ? calculateCashBalance(game.value.finance) : 0);
const eventSnapshot = computed(() => game.value ? getEventCenterSnapshot(game.value) : null);
const currentSeasonStartYear = computed(() => {
  if (!game.value) return 2027;
  return game.value.time.month >= 9 ? game.value.time.year : game.value.time.year - 1;
});
const seasonId = computed(() => `${currentSeasonStartYear.value}-${currentSeasonStartYear.value + 1}`);
const noipPlanSeasonStartYear = computed(() => {
  if (!game.value) return 2027;
  const currentYearInstance = game.value.contests.instances.some((item) =>
    item.definitionId === 'noip' && item.seasonStartYear === game.value?.time.year,
  );
  return game.value.time.month >= 11 && !currentYearInstance
    ? game.value.time.year + 1
    : game.value.time.year;
});
const currentProject = computed(() => game.value?.competition.problemSettingProjects.find(
  (project) => project.id === `noip-project-${noipPlanSeasonStartYear.value}`,
) ?? null);
const currentContest = computed(() => game.value?.contests.instances.find(
  (contest) => contest.id === `noip-${noipPlanSeasonStartYear.value}`,
) ?? null);
const currentReport = computed(() => {
  if (!game.value || !currentContest.value?.resultReportId) return null;
  return game.value.contests.reports.find((report) => report.id === currentContest.value?.resultReportId) ?? null;
});
const currentFeedback = computed(() => game.value && currentReport.value
  ? getContestBusinessFeedback(game.value, currentReport.value.id)
  : null);
const playerGuidance = computed(() => game.value ? getCurrentPlayerGuidance(game.value) : null);
const seasonCalendar = computed(() => game.value ? getSeasonCalendar(game.value) : null);
const calendarSections = computed(() => {
  if (!seasonCalendar.value) return [];
  return [
    { ...seasonCalendar.value, isNext: false },
    ...(seasonCalendar.value.nextSeason ? [{ ...seasonCalendar.value.nextSeason, isNext: true }] : []),
  ];
});
const participantOverview = computed(() => game.value ? getParticipantOverview(game.value) : []);
const noipContests = computed(() => game.value?.contests.instances.filter((contest) => contest.definitionId === 'noip') ?? []);
const noiPlanSeasonStartYear = computed(() => game.value ? (game.value.time.month < 7 ? game.value.time.year - 1 : game.value.time.year) : 2027);
const noiScheduledAt = computed(() => ({ year: noiPlanSeasonStartYear.value + 1, month: 7 }));
const noiMonthsAvailable = computed(() => game.value ? (noiScheduledAt.value.year - game.value.time.year) * 12 + noiScheduledAt.value.month - game.value.time.month : 0);
const noiContestId = computed(() => `noi-${noiPlanSeasonStartYear.value}`);
const noiSummerCampContestId = computed(() => `noi-summer-camp-${noiPlanSeasonStartYear.value}`);
const noiPlanExists = computed(() => Boolean(game.value?.contests.instances.some((item) => item.definitionId === 'noi' && item.seasonStartYear === noiPlanSeasonStartYear.value)));
const noiSummerCampPlanExists = computed(() => Boolean(game.value?.contests.instances.some((item) => item.definitionId === 'noi-summer-camp' && item.seasonStartYear === noiPlanSeasonStartYear.value)));
const canCreateNoiPlans = computed(() => Boolean(game.value && game.value.timeline.phase === 'free' && !noiPlanExists.value && !noiSummerCampPlanExists.value && noiMonthsAvailable.value >= 1 && cspTeam.value.length > 0 && cspTeam.value.includes(cspLeader.value) && cspCoordinator.value !== cspJudge.value && Number.isSafeInteger(noiExpectedParticipants.value) && noiExpectedParticipants.value > 0 && Number.isSafeInteger(noiDemandDeviation.value) && noiDemandDeviation.value >= 0 && noiExpectedParticipants.value + noiDemandDeviation.value <= 1_000_000 && Number.isSafeInteger(noiSummerCampExpectedParticipants.value) && noiSummerCampExpectedParticipants.value > 0 && Number.isSafeInteger(noiSummerCampDemandDeviation.value) && noiSummerCampDemandDeviation.value >= 0 && noiSummerCampExpectedParticipants.value + noiSummerCampDemandDeviation.value <= 1_000_000));
const nationalContests = computed(() => game.value?.contests.instances.filter((contest) => contest.definitionId === 'noi' || contest.definitionId === 'noi-summer-camp').sort((a, b) => a.scheduledAt.year - b.scheduledAt.year || a.definitionId.localeCompare(b.definitionId)) ?? []);
const completedNoiInstances = computed(() => game.value?.contests.instances.filter((contest) =>
  contest.definitionId === 'noi' && (contest.status === 'completed' || contest.status === 'degraded') && contest.resultReportId,
).sort((a, b) => b.scheduledAt.year - a.scheduledAt.year || b.scheduledAt.month - a.scheduledAt.month) ?? []);
const nationalTeamCycles = computed(() => game.value ? getNationalTeamOverview(game.value) : []);
const selectedNationalTeamCycle = computed(() => nationalTeamCycles.value.find((item) => item.cycle.id === selectedNationalTeamCycleId.value) ?? nationalTeamCycles.value[0] ?? null);
const canRecordIoiResults = computed(() => Boolean(selectedNationalTeamCycle.value && selectedNationalTeamCycle.value.nationalTeam.length > 0 && selectedNationalTeamCycle.value.nationalTeam.every((member) => Boolean(ioiAwardDraft[member.participantId]))));
const canScheduleIoi = computed(() => Boolean(game.value && selectedNationalTeamCycle.value &&
  game.value.time.year * 12 + game.value.time.month < (selectedNationalTeamCycle.value.cycle.seasonStartYear + 1) * 12 + selectedIoiMonth.value));
const availableNationalTeamCandidates = computed(() => game.value && selectedNationalTeamCycle.value
  ? getNationalTeamCandidates(game.value, selectedNationalTeamCycle.value.cycle.noiContestInstanceId)
  : game.value && selectedNationalTeamNoiInstanceId.value
    ? getNationalTeamCandidates(game.value, selectedNationalTeamNoiInstanceId.value)
    : []);
const unprocessedNoiInstances = computed(() => completedNoiInstances.value.filter((contest) =>
  !game.value?.nationalTeam.cycles.some((cycle) => cycle.noiContestInstanceId === contest.id),
));
const canCreateNationalTeamCycle = computed(() => Boolean(game.value && game.value.timeline.phase === 'free' && selectedNationalTeamNoiInstanceId.value && unprocessedNoiInstances.value.some((contest) => contest.id === selectedNationalTeamNoiInstanceId.value)));
watch(unprocessedNoiInstances, (items) => {
  if (!items.some((item) => item.id === selectedNationalTeamNoiInstanceId.value)) selectedNationalTeamNoiInstanceId.value = items[0]?.id ?? '';
}, { immediate: true });
watch(nationalTeamCycles, (items) => {
  if (!items.some((item) => item.cycle.id === selectedNationalTeamCycleId.value)) selectedNationalTeamCycleId.value = items[0]?.cycle.id ?? '';
}, { immediate: true });
watch(selectedNationalTeamCycle, (item) => {
  trainingTeamSelection.value = item?.cycle.trainingTeam.members.map((member) => member.participantId) ?? [];
  winterCampAttendanceSelection.value = item?.winterCampAttendees.map((member) => member.participantId) ?? item?.trainingTeam.map((member) => member.participantId) ?? [];
  trainingCompletionSelection.value = item?.trainingParticipants.map((member) => member.participantId) ?? [];
  finalNationalTeamSelection.value = item?.nationalTeam.map((member) => member.participantId) ?? [];
  for (const result of item?.ioiResults ?? []) ioiAwardDraft[result.participantId] = result.award as NationalTeamIoiAward;
}, { immediate: true });

watch(nationalContests, (items) => { if (!items.some((item) => item.id === selectedNationalRegistrationContestId.value)) selectedNationalRegistrationContestId.value = items[0]?.id ?? ''; }, { immediate: true });
const selectedNationalRegistrationContest = computed(() => nationalContests.value.find((contest) => contest.id === selectedNationalRegistrationContestId.value) ?? nationalContests.value[0] ?? null);
const selectedNationalEligibilityTarget = computed<EligibilityTarget | null>(() => selectedNationalRegistrationContest.value?.definitionId === 'noi' ? 'noi' : selectedNationalRegistrationContest.value?.definitionId === 'noi-summer-camp' ? 'noi-summer-camp' : null);
const selectedNationalEligibility = computed(() => game.value && selectedParticipant.value && selectedNationalEligibilityTarget.value && selectedNationalRegistrationContest.value ? getParticipantEligibility(game.value, selectedParticipant.value.id, selectedNationalEligibilityTarget.value, selectedNationalRegistrationContest.value.seasonStartYear) : null);
const nationalRegistrationRoster = computed(() => game.value && selectedNationalRegistrationContest.value ? getContestRegistrationOverview(game.value, selectedNationalRegistrationContest.value.id) : []);
const canRegisterForNationalContest = computed(() => Boolean(game.value && selectedParticipant.value && selectedNationalRegistrationContest.value && selectedNationalEligibility.value?.status !== 'ineligible' && selectedNationalEligibility.value?.evidenceResultId && selectedNationalRegistrationContest.value.status === 'planned' && game.value.time.year * 12 + game.value.time.month < selectedNationalRegistrationContest.value.scheduledAt.year * 12 + selectedNationalRegistrationContest.value.scheduledAt.month && !nationalRegistrationRoster.value.some((item) => item.participantId === selectedParticipant.value?.id)));
const selectedNationalResultContest = computed(() => game.value && selectedParticipant.value && (selectedCompetitionStage.value === 'noi' || selectedCompetitionStage.value === 'noi-summer-camp') ? game.value.contests.instances.find((contest) => contest.definitionId === selectedCompetitionStage.value && contest.seasonStartYear === selectedResultSeasonStartYear.value && game.value?.participants.registrations.some((registration) => registration.participantId === selectedParticipant.value?.id && registration.contestInstanceId === contest.id && registration.competitionStage === selectedCompetitionStage.value)) ?? null : null);
const openNoipContests = computed(() => noipContests.value.filter((contest) =>
  contest.status === 'planned' && game.value &&
  game.value.time.year * 12 + game.value.time.month < contest.scheduledAt.year * 12 + contest.scheduledAt.month,
));
const provincialSelectionContests = computed(() => game.value?.contests.instances.filter((contest) =>
  contest.definitionId.startsWith('provincial-selection-'),
).sort((a, b) => a.scheduledAt.year - b.scheduledAt.year || a.definitionId.localeCompare(b.definitionId)) ?? []);
const openProvincialSelectionContests = computed(() => provincialSelectionContests.value.filter((contest) =>
  contest.status === 'planned' && game.value &&
  game.value.time.year * 12 + game.value.time.month < contest.scheduledAt.year * 12 + contest.scheduledAt.month,
));
const selectedProvincialRegistrationContest = computed(() =>
  provincialSelectionContests.value.find((contest) => contest.id === selectedProvincialRegistrationContestId.value) ??
  openProvincialSelectionContests.value[0] ?? null);
watch(openProvincialSelectionContests, (items) => {
  if (!items.some((item) => item.id === selectedProvincialRegistrationContestId.value)) selectedProvincialRegistrationContestId.value = items[0]?.id ?? '';
}, { immediate: true });

const selectedNoipContest = computed(() => noipContests.value.find((contest) => contest.id === selectedNoipContestId.value) ?? openNoipContests.value[0] ?? noipContests.value[0] ?? null);
const canRegisterForSelectedNoip = computed(() => Boolean(selectedNoipContest.value && openNoipContests.value.some((contest) => contest.id === selectedNoipContest.value?.id)));
const selectedNoipEligibility = computed(() => game.value && selectedParticipant.value && selectedNoipContest.value
  ? getParticipantEligibility(game.value, selectedParticipant.value.id, 'noip', selectedNoipContest.value.seasonStartYear)
  : null);
const noipRegistrationRoster = computed(() => game.value && selectedNoipContest.value
  ? getContestRegistrationOverview(game.value, selectedNoipContest.value.id)
  : []);
const cspPlanMonth = computed(() => selectedCspContestStage.value.endsWith('preliminary') ? 9 : 10);
const cspPlanSeasonStartYear = computed(() => !game.value
  ? 2027
  : game.value.time.month < cspPlanMonth.value ? game.value.time.year : game.value.time.year + 1);
const cspPlanScheduledAt = computed(() => ({ year: cspPlanSeasonStartYear.value, month: cspPlanMonth.value }));
const cspPlanMonthsAvailable = computed(() => game.value
  ? (cspPlanScheduledAt.value.year - game.value.time.year) * 12 + cspPlanScheduledAt.value.month - game.value.time.month
  : 0);
const selectedCspContestDefinition = computed(() => cspContestDefinitions.find((item) => item.id === selectedCspContestStage.value) ?? null);
const activeProvinces = computed(() => game.value?.resources.regional.provinces.filter((item) => item.status === 'active') ?? []);
const selectedProvincialProvince = computed(() => activeProvinces.value.find((item) => item.id === selectedProvincialProvinceId.value) ?? activeProvinces.value[0] ?? null);
watch(activeProvinces, (items) => {
  if (!items.some((item) => item.id === selectedProvincialProvinceId.value)) selectedProvincialProvinceId.value = items[0]?.id ?? '';
}, { immediate: true });
const provincialSeasonStartYear = computed(() => game.value
  ? (game.value.time.month < 3 ? game.value.time.year - 1 : game.value.time.year)
  : 2027);
const provincialScheduledAt = computed(() => ({ year: provincialSeasonStartYear.value + 1, month: 3 }));
const provincialMonthsAvailable = computed(() => game.value
  ? (provincialScheduledAt.value.year - game.value.time.year) * 12 + provincialScheduledAt.value.month - game.value.time.month
  : 0);
const selectedProvincialDefinition = computed(() => selectedProvincialProvince.value
  ? createProvincialSelectionContestDefinition(selectedProvincialProvince.value.id, selectedProvincialProvince.value.name)
  : null);
const selectedProvincialContestId = computed(() => selectedProvincialDefinition.value
  ? `${selectedProvincialDefinition.value.id}-${provincialSeasonStartYear.value}`
  : '');
const selectedProvincialContest = computed(() => game.value && selectedProvincialDefinition.value
  ? game.value.contests.instances.find((item) => item.definitionId === selectedProvincialDefinition.value?.id && item.seasonStartYear === provincialSeasonStartYear.value) ?? null
  : null);
const selectedProvincialProject = computed(() => game.value && selectedProvincialDefinition.value
  ? game.value.competition.problemSettingProjects.find((item) => item.id === `${selectedProvincialContestId.value}-project`) ?? null
  : null);
const canCreateProvincialPlan = computed(() => Boolean(
  game.value && game.value.timeline.phase === 'free' && selectedProvincialProvince.value &&
  !selectedProvincialContest.value && provincialMonthsAvailable.value >= 1 &&
  Number.isSafeInteger(provincialExpectedParticipants.value) && provincialExpectedParticipants.value > 0 &&
  Number.isSafeInteger(provincialDemandDeviation.value) && provincialDemandDeviation.value >= 0 &&
  provincialExpectedParticipants.value + provincialDemandDeviation.value <= 1_000_000
));
const selectedCspContest = computed(() => game.value
  ? game.value.contests.instances.find((item) =>
    item.definitionId === selectedCspContestStage.value &&
    item.seasonStartYear === cspPlanSeasonStartYear.value,
  ) ?? null
  : null);
const selectedCspContestProject = computed(() => game.value
  ? game.value.competition.problemSettingProjects.find((item) =>
    item.id === `${selectedCspContestStage.value}-project-${cspPlanSeasonStartYear.value}`,
  ) ?? null
  : null);
const canCreateCspPlan = computed(() => Boolean(
  game.value &&
  game.value.timeline.phase === 'free' &&
  !selectedCspContest.value &&
  cspPlanMonthsAvailable.value >= 1 &&
  Number.isSafeInteger(cspExpectedParticipants.value) &&
  cspExpectedParticipants.value > 0 &&
  Number.isSafeInteger(cspDemandDeviation.value) &&
  cspDemandDeviation.value >= 0 &&
  cspExpectedParticipants.value + cspDemandDeviation.value <= 1_000_000
));
const cspContests = computed(() => game.value
  ? game.value.contests.instances.filter((item) => item.definitionId.startsWith('csp-')).sort((a, b) =>
    a.scheduledAt.year - b.scheduledAt.year || a.scheduledAt.month - b.scheduledAt.month || a.definitionId.localeCompare(b.definitionId),
  )
  : []);
const selectedCspRegistrationSeasonStartYear = computed(() => {
  if (!game.value) return 2027;
  const currentInstance = game.value.contests.instances.find((item) =>
    item.definitionId === selectedCspRegistrationStage.value &&
    item.seasonStartYear === currentSeasonStartYear.value,
  );
  return currentInstance
    ? currentSeasonStartYear.value
    : getCspSeasonStartYear(game.value.time, selectedCspRegistrationStage.value);
});
const selectedCspRegistrationContest = computed(() => game.value
  ? game.value.contests.instances.find((item) =>
    item.definitionId === selectedCspRegistrationStage.value &&
    item.seasonStartYear === selectedCspRegistrationSeasonStartYear.value,
  ) ?? null
  : null);
const cspStageRegistrationRoster = computed(() => game.value
  ? getCspStageRegistrationOverview(game.value, selectedCspRegistrationSeasonStartYear.value)
  : []);
const selectedCspStageEligibility = computed(() => game.value && selectedParticipant.value
  ? getParticipantEligibility(game.value, selectedParticipant.value.id, selectedCspRegistrationStage.value, selectedCspRegistrationSeasonStartYear.value)
  : null);
const selectedCspStageRegistration = computed(() => game.value && selectedParticipant.value
  ? game.value.participants.stageRegistrations.find((item) =>
    item.participantId === selectedParticipant.value?.id &&
    item.seasonStartYear === selectedCspRegistrationSeasonStartYear.value &&
    item.competitionStage === selectedCspRegistrationStage.value,
  ) ?? null
  : null);
const canRegisterForCspStage = computed(() => Boolean(
  selectedCspRegistrationContest.value?.status === 'planned' &&
  game.value &&
  game.value.time.year * 12 + game.value.time.month < selectedCspRegistrationContest.value.scheduledAt.year * 12 + selectedCspRegistrationContest.value.scheduledAt.month &&
  selectedCspStageEligibility.value?.status === 'formal' &&
  !selectedCspStageRegistration.value &&
  !game.value.participants.results.some((item) =>
    item.participantId === selectedParticipant.value?.id &&
    item.seasonStartYear === selectedCspRegistrationSeasonStartYear.value &&
    item.competitionStage === selectedCspRegistrationStage.value,
  ),
));
const selectedCspResultContest = computed(() => game.value
  ? game.value.contests.instances.find((item) =>
    item.definitionId === selectedCompetitionStage.value &&
    item.seasonStartYear === currentSeasonStartYear.value,
  ) ?? null
  : null);
const selectedParticipant = computed(() => game.value?.participants.participants.find((item) => item.id === selectedParticipantId.value) ?? null);
watch(selectedParticipant, (participant) => {
  selectedParticipantProvinceId.value = participant?.provinceId ?? null;
}, { immediate: true });
const selectedProvincialRegistration = computed(() => game.value && selectedParticipant.value && selectedProvincialRegistrationContest.value
  ? game.value.participants.provincialRegistrations.find((item) => item.participantId === selectedParticipant.value?.id && item.contestInstanceId === selectedProvincialRegistrationContest.value?.id) ?? null
  : null);
const selectedProvincialEligibility = computed(() => game.value && selectedParticipant.value && selectedProvincialRegistrationContest.value
  ? getParticipantEligibility(game.value, selectedParticipant.value.id, 'provincial-selection', selectedProvincialRegistrationContest.value.seasonStartYear)
  : null);
const canRegisterForProvincialSelection = computed(() => {
  const participant = selectedParticipant.value;
  const contest = selectedProvincialRegistrationContest.value;
  const eligibility = selectedProvincialEligibility.value;
  return Boolean(
    game.value && participant && contest?.status === 'planned' &&
    game.value.time.year * 12 + game.value.time.month < contest.scheduledAt.year * 12 + contest.scheduledAt.month &&
    eligibility && eligibility.status !== 'ineligible' && eligibility.evidenceResultId &&
    !selectedProvincialRegistration.value &&
    participant.provinceId === contest.definitionId.slice('provincial-selection-'.length),
  );
});
const selectedProvincialResultRegistration = computed(() => {
  if (!game.value || !selectedParticipant.value || selectedCompetitionStage.value !== 'provincial-selection') return null;
  const candidates = game.value.participants.provincialRegistrations
    .filter((item) => item.participantId === selectedParticipant.value?.id &&
      !game.value?.participants.results.some((result) => result.registrationId === item.id))
    .sort((a, b) => b.seasonStartYear - a.seasonStartYear);
  return candidates.find((registration) => {
    const contest = game.value?.contests.instances.find((item) => item.id === registration.contestInstanceId);
    return contest && (contest.status === 'completed' || contest.status === 'degraded') && contest.resultReportId;
  }) ?? candidates[0] ?? null;
});
const selectedResultSeasonStartYear = computed(() => selectedCompetitionStage.value === 'provincial-selection'
  ? selectedProvincialResultRegistration.value?.seasonStartYear ?? currentSeasonStartYear.value
  : currentSeasonStartYear.value);
const selectedProvincialResultContest = computed(() => game.value && selectedProvincialResultRegistration.value
  ? game.value.contests.instances.find((item) => item.id === selectedProvincialResultRegistration.value?.contestInstanceId) ?? null
  : null);
const selectedParticipantEligibility = computed(() => game.value && selectedParticipant.value
  ? getParticipantEligibility(game.value, selectedParticipant.value.id, selectedCompetitionStage.value, selectedResultSeasonStartYear.value)
  : null);
const selectedCspResultRegistration = computed(() => game.value && selectedParticipant.value &&
  selectedCompetitionStage.value.startsWith('csp-')
  ? game.value.participants.stageRegistrations.find((item) =>
    item.participantId === selectedParticipant.value?.id &&
    item.seasonStartYear === selectedResultSeasonStartYear.value &&
    item.competitionStage === selectedCompetitionStage.value,
  ) ?? null
  : null);
const participantResultOptions = computed<readonly { value: CompetitionResultOutcome; label: string }[]>(() => {
  const participant = selectedParticipant.value;
  const eligibility = selectedParticipantEligibility.value;
  if (!participant || !eligibility || eligibility.status === 'ineligible') return [];
  if (selectedCompetitionStage.value.startsWith('csp-') && (!selectedCspResultRegistration.value ||
      !selectedCspResultContest.value || (selectedCspResultContest.value.status !== 'completed' && selectedCspResultContest.value.status !== 'degraded') ||
      !selectedCspResultContest.value.resultReportId)) return [];
  if (selectedCompetitionStage.value === 'provincial-selection' && (!selectedProvincialResultRegistration.value ||
      !selectedProvincialResultContest.value || (selectedProvincialResultContest.value.status !== 'completed' && selectedProvincialResultContest.value.status !== 'degraded') ||
      !selectedProvincialResultContest.value.resultReportId)) return [];
  if ((selectedCompetitionStage.value === 'noi' || selectedCompetitionStage.value === 'noi-summer-camp') && (!selectedNationalResultContest.value || (selectedNationalResultContest.value.status !== 'completed' && selectedNationalResultContest.value.status !== 'degraded') || !selectedNationalResultContest.value.resultReportId)) return [];
  if (game.value?.participants.results.some((item) =>
    item.participantId === participant.id &&
    item.seasonStartYear === selectedResultSeasonStartYear.value &&
    item.competitionStage === selectedCompetitionStage.value,
  )) return [];
  if (selectedCompetitionStage.value === 'noi' || selectedCompetitionStage.value === 'noi-summer-camp') return [
    { value: 'participated', label: '已参赛' },
  ];
  if (eligibility.status === 'experience') return [
    { value: 'strong-performance', label: '组织认定：表现较好' },
    { value: 'participated', label: '已参赛，未达到后续条件' },
  ];
  if (selectedCompetitionStage.value === 'provincial-selection') return [
    { value: 'formal-qualification', label: '正式晋级' },
    { value: 'participated', label: '已参赛，未晋级' },
  ];
  if (selectedCompetitionStage.value === 'csp-j-semifinal') return [
    { value: 'participated', label: '已完成 CSP-J 复赛' },
  ];
  if (selectedCompetitionStage.value === 'csp-s-semifinal' && participant.schoolStage === 'junior-high') return [
    { value: 'first-prize', label: '一等奖' },
    { value: 'participated', label: '已参赛，未获得体验资格' },
  ];
  if (selectedCompetitionStage.value === 'noip') return [
    { value: 'formal-qualification', label: '正式晋级' },
    { value: 'strong-performance', label: '组织认定：表现较好' },
    { value: 'participated', label: '已参赛，未晋级' },
  ];
  return [
    { value: 'formal-qualification', label: '正式晋级' },
    { value: 'participated', label: '已参赛，未晋级' },
  ];
});
watch(participantResultOptions, (options) => {
  if (options.length > 0 && !options.some((option) => option.value === selectedResultOutcome.value)) {
    selectedResultOutcome.value = options[0]?.value ?? 'participated';
  }
}, { immediate: true });
const onboardingStep = computed(() => {
  const tutorial = game.value?.tutorial;
  if (tutorial?.onboardingStatus !== 'in-progress') return null;
  return tutorial.completedStepIds.includes('workspace-overview') ? 'create-first-contest' : 'workspace-overview';
});
const currentProjectLeaderName = computed(() => {
  const state = game.value;
  const project = currentProject.value;
  return state && project
    ? state.organization.personnel.find((person) => person.id === project.leaderId)?.name ?? '未知成员'
    : '';
});
const currentContestResourceCoverage = computed(() => {
  const state = game.value;
  const contest = currentContest.value;
  if (!state || !contest) return [];
  return contest.definitionSnapshot.resourceRequirements.map((requirement) => ({
    ...requirement,
    reservedUnits: state.resources.reservations
      .filter((reservation) =>
        reservation.contestInstanceId === contest.id &&
        reservation.status !== 'released' &&
        state.resources.pools.find((pool) => pool.id === reservation.resourcePoolId)?.kind === requirement.kind,
      )
      .reduce((sum, reservation) => sum + reservation.units, 0),
  }));
});
const currentContestStaffing = computed(() => {
  const state = game.value;
  const contest = currentContest.value;
  if (!state || !contest) return [];
  return contest.staffingAssignments.map((assignment) => ({
    ...assignment,
    personnelName: state.organization.personnel.find((person) => person.id === assignment.personnelId)?.name ?? '未知成员',
    roleLabel: roleOptions.find((role) => role.value === assignment.role)?.label ?? assignment.role,
    siteName: assignment.examSiteId === null ? '赛事统筹' : state.resources.regional.examSites.find((site) => site.id === assignment.examSiteId)?.hostSchoolName ?? assignment.examSiteId,
  }));
});
const reportHistory = computed(() => game.value ? getContestBusinessFeedbackHistory(game.value) : []);
const selectedReport = computed(() => game.value
  ? game.value.contests.reports.find((report) => report.id === selectedReportId.value) ?? null
  : null);
const selectedFeedback = computed(() => game.value && selectedReport.value
  ? getContestBusinessFeedback(game.value, selectedReport.value.id)
  : null);
const canAdvanceMonth = computed(() => {
  if (!game.value || game.value.timeline.phase !== 'free' || isBlockingEventPending(game.value)) return false;
  const dueContests = game.value.contests.instances.filter((contest) =>
    contest.status === 'planned' &&
    contest.scheduledAt.year === game.value?.time.year &&
    contest.scheduledAt.month === game.value?.time.month,
  );
  return dueContests.every((contest) =>
    game.value?.competition.problemSettingProjects.find((project) => project.id === contest.problemSettingProjectId)?.status === 'ready',
  );
});
const canStartNoip = computed(() => Boolean(
  game.value &&
  game.value.time.year * 12 + game.value.time.month < noipPlanSeasonStartYear.value * 12 + 11 &&
  !currentContest.value &&
  !currentProject.value,
));
const latestMonthlyReport = computed(() => game.value?.timeline.monthlyReports.at(-1) ?? null);
const resourceLabel: Record<ResourceKind, string> = {
  personnel: '考务人员',
  equipment: '评测设备',
  venue: '竞赛场地',
};

function showMessage(message: string, isError = false): void {
  feedbackMessage.value = message;
  feedbackError.value = isError;
}
async function persist(): Promise<void> {
  if (!game.value) return;
  const save = createSaveFile(game.value, new Date().toISOString());
  if (!save.ok) {
    saveState.value = `保存失败：${save.error.message}`;
    return;
  }
  const result = await repository.save(SAVE_SLOT, save.value);
  saveState.value = result.ok
    ? `已自动保存 · ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`
    : `保存失败：${result.error.message}`;
}
function syncDrafts(next: GameState): void {
  for (const person of next.organization.personnel) {
    personnelCapacityDraft[person.id] = next.organization.personnelServiceProfiles.find((profile) => profile.personnelId === person.id)?.contestSupportCapacityUnits ?? 0;
  }
  const personnelIds = next.organization.personnel.map((person) => person.id);
  cspTeam.value = cspTeam.value.filter((id) => personnelIds.includes(id));
  if (!cspTeam.value.length) cspTeam.value = personnelIds.slice(0, 2);
  if (!cspTeam.value.includes(cspLeader.value)) cspLeader.value = cspTeam.value[0] ?? '';
  if (!personnelIds.includes(cspCoordinator.value)) cspCoordinator.value = personnelIds[0] ?? '';
  if (!personnelIds.includes(cspJudge.value) || cspJudge.value === cspCoordinator.value) {
    cspJudge.value = personnelIds.find((id) => id !== cspCoordinator.value) ?? cspCoordinator.value;
  }
  for (const pool of next.resources.pools) maintenanceDraft[pool.id] = pool.monthlyMaintenanceCostPerUnit;
}
function commit(next: GameState, message?: string): void {
  game.value = next;
  syncDrafts(next);
  if (message) showMessage(message);
  void persist();
}
function applyResult<T extends { readonly ok: boolean }>(result: T, successMessage: string): boolean {
  if (!result.ok) {
    const failure = result as T & { readonly error?: { readonly message?: string } };
    showMessage(failure.error?.message ?? '操作失败，请检查当前状态。', true);
    return false;
  }
  const success = result as T & { readonly value: GameState };
  commit(success.value, successMessage);
  return true;
}
async function loadGame(): Promise<boolean> {
  const result = await repository.load(SAVE_SLOT);
  if (!result.ok) {
    loadError.value = true;
    saveState.value = `存档读取失败：${result.error.message}`;
    return false;
  }
  loadError.value = false;
  if (result.value) {
    game.value = result.value.gameState;
    syncDrafts(result.value.gameState);
    saveState.value = `已读取存档 · ${formatMonth(result.value.gameState.time)}`;
    return true;
  }
  game.value = null;
  saveState.value = '尚无存档';
  return false;
}
function startNewGame(): void {
  if ((game.value || loadError.value) && !window.confirm('开始新游戏会覆盖当前自动存档。若原存档损坏，原始数据将无法由游戏恢复。确定继续吗？')) return;
  showOpeningStory.value = true;
}
function beginNewGame(): void {
  const createdAt = new Date().toISOString();
  const result = createStarterGame({
    id: `association-${crypto.randomUUID()}`,
    createdAt,
    initialTime: { year: 2027, month: 7 },
    associationName: associationName.value.trim(),
    rngSeed: crypto.getRandomValues(new Uint32Array(1))[0] ?? 20261207,
    initialFunds: Math.max(0, Math.floor(initialFunds.value)),
  });
  if (!result.ok) {
    showMessage(result.error.message, true);
    showOpeningStory.value = false;
    return;
  }
  showOpeningStory.value = false;
  section.value = 'overview';
  selectedReportId.value = '';
  const initialState = { ...result.value, tutorial: startOnboarding(result.value.tutorial) };
  commit(initialState, '协会已成立。当前是 2027 年 7 月，可以提前筹备 9 月 CSP-J/S 初赛与 11 月 NOIP。');
}
async function manualSave(): Promise<void> {
  await persist();
  showMessage(saveState.value);
}
async function reloadSave(): Promise<void> {
  if (!window.confirm('重新读取自动存档将丢弃当前尚未保存的内存状态。继续吗？')) return;
  const loaded = await loadGame();
  showMessage(loaded ? '已从自动存档恢复。' : saveState.value, !loaded);
}
function createCspPlan(): void {
  if (!game.value || !selectedCspContestDefinition.value || !canCreateCspPlan.value) return;
  if (cspTeam.value.length === 0 || !cspTeam.value.includes(cspLeader.value)) {
    showMessage('命题团队至少需要一名成员，负责人必须属于该团队。', true);
    return;
  }
  if (cspCoordinator.value === cspJudge.value) {
    showMessage('赛事协调与裁判岗位请选择不同人员。', true);
    return;
  }
  const timestamp = now();
  const stage = selectedCspContestStage.value;
  const seasonYear = cspPlanSeasonStartYear.value;
  const projectId = `${stage}-project-${seasonYear}`;
  const contestId = `${stage}-${seasonYear}`;
  const durationMonths = Math.min(2, cspPlanMonthsAvailable.value);
  let next = game.value;
  const created = executeProblemSettingCommand(next, {
    type: 'problem-setting.create',
    project: {
      id: projectId,
      competitionId: stage,
      title: `${seasonYear} 赛季 ${selectedCspContestDefinition.value.name} 命题项目`,
      teamMemberIds: cspTeam.value,
      leaderId: cspLeader.value,
      durationMonths,
      rules: STARTER_PROBLEM_SETTING_RULES,
    },
    occurredAt: timestamp,
  });
  if (!created.ok) { showMessage(created.error.message, true); return; }
  const started = executeProblemSettingCommand(created.value, {
    type: 'problem-setting.start', projectId, occurredAt: timestamp,
  });
  if (!started.ok) { showMessage(started.error.message, true); return; }
  const instance = executeContestCommand(started.value, {
    type: 'contest.create-instance',
    definitionId: stage,
    instance: {
      id: contestId,
      seasonStartYear: seasonYear,
      problemSettingProjectId: projectId,
      demandRules: {
        expectedParticipants: cspExpectedParticipants.value,
        maxDeviation: cspDemandDeviation.value,
      },
    },
    occurredAt: timestamp,
  });
  if (!instance.ok) { showMessage(instance.error.message, true); return; }
  next = instance.value;
  for (const requirement of selectedCspContestDefinition.value.resourceRequirements) {
    const pool = next.resources.pools.find((item) => item.kind === requirement.kind);
    if (!pool) { showMessage(`缺少${resourceLabel[requirement.kind]}资源池。`, true); return; }
    const reserved = executeResourceCommand(next, {
      type: 'resource.reserve-for-contest',
      reservationId: `${contestId}-${requirement.kind}`,
      resourcePoolId: pool.id,
      contestInstanceId: contestId,
      units: requirement.units,
      occurredAt: timestamp,
    });
    if (!reserved.ok) { showMessage(reserved.error.message, true); return; }
    next = reserved.value;
  }
  for (const assignment of [
    { personnelId: cspCoordinator.value, role: 'event-coordinator' as const },
    { personnelId: cspJudge.value, role: 'judge' as const },
  ]) {
    const assigned = executeContestCommand(next, {
      type: 'contest.assign-personnel',
      contestInstanceId: contestId,
      personnelId: assignment.personnelId,
      role: assignment.role,
      units: 1,
      occurredAt: timestamp,
    });
    if (!assigned.ok) { showMessage(assigned.error.message, true); return; }
    next = assigned.value;
  }
  commit(next, `${seasonYear} 赛季 ${selectedCspContestDefinition.value.name} 已进入筹备，需求预测 ${cspExpectedParticipants.value} 人（±${cspDemandDeviation.value}）。`);
  completeTutorialStep('create-first-contest');
}

function createNoiPlans(): void {
  if (!game.value || !canCreateNoiPlans.value) return;
  const timestamp = now();
  const seasonYear = noiPlanSeasonStartYear.value;
  const projectId = `noi-project-${seasonYear}`;
  let next = game.value;
  const project = executeProblemSettingCommand(next, {
    type: 'problem-setting.create',
    project: { id: projectId, competitionId: 'noi', title: `${seasonYear} 赛季 NOI / 夏令营共用命题项目`, teamMemberIds: cspTeam.value, leaderId: cspLeader.value, durationMonths: Math.min(2, noiMonthsAvailable.value), rules: STARTER_PROBLEM_SETTING_RULES },
    occurredAt: timestamp,
  });
  if (!project.ok) { showMessage(project.error.message, true); return; }
  const started = executeProblemSettingCommand(project.value, { type: 'problem-setting.start', projectId, occurredAt: timestamp });
  if (!started.ok) { showMessage(started.error.message, true); return; }
  next = started.value;
  for (const item of [
    { definition: noiContestDefinition, id: noiContestId.value, expected: noiExpectedParticipants.value, deviation: noiDemandDeviation.value },
    { definition: noiSummerCampContestDefinition, id: noiSummerCampContestId.value, expected: noiSummerCampExpectedParticipants.value, deviation: noiSummerCampDemandDeviation.value },
  ]) {
    const created = executeContestCommand(next, { type: 'contest.create-instance', definitionId: item.definition.id, instance: { id: item.id, seasonStartYear: seasonYear, problemSettingProjectId: projectId, demandRules: { expectedParticipants: item.expected, maxDeviation: item.deviation } }, occurredAt: timestamp });
    if (!created.ok) { showMessage(created.error.message, true); return; }
    next = created.value;
    if (item.definition.id === 'noi') {
      for (const requirement of item.definition.resourceRequirements) {
        const pool = next.resources.pools.find((resource) => resource.kind === requirement.kind);
        if (!pool) { showMessage(`缺少${resourceLabel[requirement.kind]}资源池。`, true); return; }
        const reserved = executeResourceCommand(next, { type: 'resource.reserve-for-contest', reservationId: `${item.id}-${requirement.kind}`, resourcePoolId: pool.id, contestInstanceId: item.id, units: requirement.units, occurredAt: timestamp });
        if (!reserved.ok) { showMessage(reserved.error.message, true); return; }
        next = reserved.value;
      }
    }
    for (const assignment of [
      { personnelId: cspCoordinator.value, role: 'event-coordinator' as const },
      { personnelId: cspJudge.value, role: 'judge' as const },
    ]) {
      const assigned = executeContestCommand(next, { type: 'contest.assign-personnel', contestInstanceId: item.id, personnelId: assignment.personnelId, role: assignment.role, units: 1, occurredAt: timestamp });
      if (!assigned.ok) { showMessage(assigned.error.message, true); return; }
      next = assigned.value;
    }
  }
  commit(next, `${seasonYear} 赛季 NOI 正式赛与夏令营体验赛已分别建立独立实例，共用同一命题项目；请继续配置两场赛事各自的考点与执行安排。`);
}

function registerParticipantForNationalContest(): void {
  if (!game.value || !selectedParticipant.value || !selectedNationalRegistrationContest.value || !canRegisterForNationalContest.value) return;
  const result = executeParticipantCommand(game.value, { type: 'participant.register-for-contest', id: `national-registration-${crypto.randomUUID()}`, participantId: selectedParticipant.value.id, contestInstanceId: selectedNationalRegistrationContest.value.id, occurredAt: now() });
  applyResult(result, 'NOI / 夏令营报名已登记，参赛身份与省选资格证据已冻结。');
}

function createProvincialSelectionPlan(): void {
  if (!game.value || !selectedProvincialProvince.value || !selectedProvincialDefinition.value || !canCreateProvincialPlan.value) return;
  if (cspTeam.value.length === 0 || !cspTeam.value.includes(cspLeader.value)) {
    showMessage('命题团队至少需要一名成员，负责人必须属于该团队。', true);
    return;
  }
  if (cspCoordinator.value === cspJudge.value) {
    showMessage('赛事协调与裁判岗位请选择不同人员。', true);
    return;
  }
  const timestamp = now();
  const definition = selectedProvincialDefinition.value;
  const seasonYear = provincialSeasonStartYear.value;
  const contestId = selectedProvincialContestId.value;
  const projectId = `${contestId}-project`;
  const durationMonths = Math.min(2, provincialMonthsAvailable.value);
  let next = game.value;
  const created = executeProblemSettingCommand(next, {
    type: 'problem-setting.create',
    project: {
      id: projectId,
      competitionId: definition.id,
      title: `${seasonYear} 赛季 ${selectedProvincialProvince.value.name} 省选命题项目`,
      teamMemberIds: cspTeam.value,
      leaderId: cspLeader.value,
      durationMonths,
      rules: STARTER_PROBLEM_SETTING_RULES,
    },
    occurredAt: timestamp,
  });
  if (!created.ok) { showMessage(created.error.message, true); return; }
  const started = executeProblemSettingCommand(created.value, {
    type: 'problem-setting.start', projectId, occurredAt: timestamp,
  });
  if (!started.ok) { showMessage(started.error.message, true); return; }
  const instance = executeContestCommand(started.value, {
    type: 'contest.create-instance',
    definitionId: definition.id,
    instance: {
      id: contestId,
      seasonStartYear: seasonYear,
      problemSettingProjectId: projectId,
      demandRules: {
        expectedParticipants: provincialExpectedParticipants.value,
        maxDeviation: provincialDemandDeviation.value,
      },
    },
    occurredAt: timestamp,
  });
  if (!instance.ok) { showMessage(instance.error.message, true); return; }
  next = instance.value;
  for (const requirement of definition.resourceRequirements) {
    const pool = next.resources.pools.find((item) => item.kind === requirement.kind);
    if (!pool) { showMessage(`缺少${resourceLabel[requirement.kind]}资源池。`, true); return; }
    const reserved = executeResourceCommand(next, {
      type: 'resource.reserve-for-contest',
      reservationId: `${contestId}-${requirement.kind}`,
      resourcePoolId: pool.id,
      contestInstanceId: contestId,
      units: requirement.units,
      occurredAt: timestamp,
    });
    if (!reserved.ok) { showMessage(reserved.error.message, true); return; }
    next = reserved.value;
  }
  for (const assignment of [
    { personnelId: cspCoordinator.value, role: 'event-coordinator' as const },
    { personnelId: cspJudge.value, role: 'judge' as const },
  ]) {
    const assigned = executeContestCommand(next, {
      type: 'contest.assign-personnel',
      contestInstanceId: contestId,
      personnelId: assignment.personnelId,
      role: assignment.role,
      units: 1,
      occurredAt: timestamp,
    });
    if (!assigned.ok) { showMessage(assigned.error.message, true); return; }
    next = assigned.value;
  }
  commit(next, `${selectedProvincialProvince.value.name} ${seasonYear} 赛季省选已进入筹备，需求预测 ${provincialExpectedParticipants.value} 人（±${provincialDemandDeviation.value}）。`);
}
function createNoipPlan(): void {
  if (!game.value || !canStartNoip.value) return;
  if (selectedTeam.value.length === 0 || !selectedTeam.value.includes(selectedLeader.value)) {
    showMessage('命题团队至少需要一名成员，负责人必须属于该团队。', true);
    return;
  }
  if (coordinatorId.value === judgeId.value) {
    showMessage('赛事协调与裁判岗位请选择不同人员。', true);
    return;
  }
  const timestamp = now();
  const year = noipPlanSeasonStartYear.value;
  const projectId = `noip-project-${year}`;
  const contestId = `noip-${year}`;
  let next = game.value;
  const created = executeProblemSettingCommand(next, {
    type: 'problem-setting.create',
    project: {
      id: projectId,
      competitionId: 'noip',
      title: `${year} 赛季 NOIP 命题项目`,
      teamMemberIds: selectedTeam.value,
      leaderId: selectedLeader.value,
      durationMonths: 1,
      rules: STARTER_PROBLEM_SETTING_RULES,
    },
    occurredAt: timestamp,
  });
  if (!created.ok) {
    showMessage(created.error.message, true);
    return;
  }
  const started = executeProblemSettingCommand(created.value, {
    type: 'problem-setting.start', projectId, occurredAt: timestamp,
  });
  if (!started.ok) {
    showMessage(started.error.message, true);
    return;
  }
  const instance = executeContestCommand(started.value, {
    type: 'contest.create-instance',
    definitionId: 'noip',
    instance: { id: contestId, seasonStartYear: year, problemSettingProjectId: projectId },
    occurredAt: timestamp,
  });
  if (!instance.ok) {
    showMessage(instance.error.message, true);
    return;
  }
  next = instance.value;
  for (const requirement of noipContestDefinition.resourceRequirements) {
    const pool = next.resources.pools.find((item) => item.kind === requirement.kind);
    if (!pool) {
      showMessage(`缺少${resourceLabel[requirement.kind]}资源池。请检查开局配置。`, true);
      return;
    }
    const reserved = executeResourceCommand(next, {
      type: 'resource.reserve-for-contest',
      reservationId: `${contestId}-${requirement.kind}`,
      resourcePoolId: pool.id,
      contestInstanceId: contestId,
      units: requirement.units,
      occurredAt: timestamp,
    });
    if (!reserved.ok) {
      showMessage(reserved.error.message, true);
      return;
    }
    next = reserved.value;
  }
  for (const assignment of [
    { personnelId: coordinatorId.value, role: 'event-coordinator' as const },
    { personnelId: judgeId.value, role: 'judge' as const },
  ]) {
    const assigned = executeContestCommand(next, {
      type: 'contest.assign-personnel',
      contestInstanceId: contestId,
      personnelId: assignment.personnelId,
      role: assignment.role,
      units: 1,
      occurredAt: timestamp,
    });
    if (!assigned.ok) {
      showMessage(assigned.error.message, true);
      return;
    }
    next = assigned.value;
  }
  commit(next, `${year} 赛季 NOIP 已进入筹备：命题计划将在 ${formatMonth({ year: game.value.time.year, month: game.value.time.month + 1 > 12 ? 12 : game.value.time.month + 1 })} 完成，赛事计划于 11 月执行。`);
  completeTutorialStep('create-first-contest');
}
function verifyProject(shouldVerify: boolean, projectId = currentProject.value?.id): void {
  if (!game.value || !projectId) return;
  const result = executeProblemSettingCommand(game.value, {
    type: 'problem-setting.verify',
    projectId,
    shouldVerify,
    occurredAt: now(),
  });
  applyResult(result, shouldVerify ? '验题完成。请检查发现的缺陷并决定修正。' : '已跳过验题，命题项目可以进入赛事执行。');
}
function correctDiscoveredDefects(projectId = currentProject.value?.id): void {
  const project = game.value?.competition.problemSettingProjects.find((item) => item.id === projectId);
  if (!game.value || !project?.result) return;
  let next = game.value;
  const discovered = project.result.defects.filter((defect) => defect.status === 'discovered');
  for (const defect of discovered) {
    const corrected = executeProblemSettingCommand(next, {
      type: 'problem-setting.correct-defect',
      projectId: project.id,
      defectId: defect.id,
      occurredAt: now(),
    });
    if (!corrected.ok) {
      showMessage(corrected.error.message, true);
      return;
    }
    next = corrected.value;
  }
  commit(next, `已完成 ${discovered.length} 项缺陷修正。`);
}
function verifySelectedCspProject(shouldVerify: boolean): void {
  const project = selectedCspContestProject.value;
  if (project) verifyProject(shouldVerify, project.id);
}
function correctSelectedCspProject(): void {
  const project = selectedCspContestProject.value;
  if (project) correctDiscoveredDefects(project.id);
}
function advanceMonth(): void {
  if (!game.value || !canAdvanceMonth.value) {
    showMessage('请先完成本月赛事所需的验题与缺陷修正，再推进时间。', true);
    return;
  }
  const result = executeTimeCommand(game.value, {
    type: 'time.advance-month', occurredAt: now(),
  }, createTaskExecutor());
  if (applyResult(result, '月度结算完成。')) {
    const next = game.value;
    if (next?.timeline.phase === 'error-paused') {
      showMessage(next.timeline.resolution?.error?.message ?? '月度结算暂停，需要恢复处理。', true);
    } else if (next?.timeline.phase === 'awaiting-decision') {
      showMessage('月度结算等待一项重要决策。');
    } else if (next) {
      showMessage(`月度结算完成，当前时间：${formatMonth(next.time)}。`);
    }
  }
}
function retryResolution(): void {
  if (!game.value) return;
  const result = executeTimeCommand(game.value, {
    type: 'time.retry-paused-resolution', occurredAt: now(),
  }, createTaskExecutor());
  applyResult(result, '已重新执行暂停的月度结算。');
}
function resolveDecision(choiceId: string): void {
  if (!game.value?.timeline.resolution?.pendingDecision) return;
  const decision = game.value.timeline.resolution.pendingDecision;
  const result = executeTimeCommand(game.value, {
    type: 'time.resolve-decision',
    decisionId: decision.id,
    choiceId,
    occurredAt: now(),
  }, createTaskExecutor());
  applyResult(result, '已处理月度决策。');
}
function markEventRead(eventId: string): void {
  if (!game.value) return;
  const result = executeEventCommand(game.value, { type: 'event.mark-read', eventId });
  applyResult(result, '事件已标记为已读。');
}
function archiveEvent(eventId: string): void {
  if (!game.value) return;
  const result = executeEventCommand(game.value, { type: 'event.archive', eventId });
  applyResult(result, '事件已归档。');
}
function resolveEventFromCenter(eventId: string, choiceId: string): void {
  if (!game.value) return;
  if (game.value.timeline.phase === 'awaiting-decision' && game.value.timeline.resolution?.pendingDecision?.id === eventId) {
    resolveDecision(choiceId);
    return;
  }
  const result = executeEventCommand(game.value, {
    type: 'event.resolve', eventId, choiceId, occurredAt: now(),
  });
  applyResult(result, '事件已处理。');
}

function settleContest(reportId: string, revenue: number): void {
  if (!game.value) return;
  const report = game.value.contests.reports.find((item) => item.id === reportId);
  if (!report) return;
  const directCosts = report.resourceUsage?.costBreakdown.total ?? 0;
  const result = executeContestFinancialSettlementCommand(game.value, {
    type: 'contest.settle-finances',
    reportId,
    revenue: Math.max(0, Math.floor(revenue)),
    directCosts,
    occurredAt: now(),
  });
  applyResult(result, '赛事财务已结算并写入账本。');
}
function savePersonnelCapacity(personnelId: string): void {
  if (!game.value) return;
  const result = executePersonnelCommand(game.value, {
    type: 'personnel.set-service-capacity',
    personnelId,
    capacityUnits: Math.max(0, Math.floor(personnelCapacityDraft[personnelId] ?? 0)),
    occurredAt: now(),
  });
  applyResult(result, '人员月度服务容量已更新。');
}
function togglePersonnelRole(personnelId: string, role: ContestPersonnelRole, enabled: boolean): void {
  if (!game.value) return;
  const profile = game.value.organization.personnelContestRoleProfiles.find((item) => item.personnelId === personnelId);
  const roles = new Set(profile?.roles ?? []);
  if (enabled) roles.add(role);
  else roles.delete(role);
  const result = executePersonnelCommand(game.value, {
    type: 'personnel.set-contest-roles',
    personnelId,
    roles: [...roles],
    occurredAt: now(),
  });
  applyResult(result, '人员岗位资格已更新。');
}
function registerCompetitionParticipant(): void {
  if (!game.value) return;
  const id = `participant-${crypto.randomUUID()}`;
  const result = executeParticipantCommand(game.value, {
    type: 'participant.register', id, name: participantName.value,
    schoolStage: participantSchoolStage.value, provinceId: participantProvinceId.value || null, occurredAt: now(),
  });
  if (applyResult(result, '选手档案已建立。')) {
    participantName.value = '';
    selectedParticipantId.value = id;
  }
}
function registerParticipantForCspStage(): void {
  if (!game.value || !selectedParticipant.value || !canRegisterForCspStage.value) return;
  const result = executeParticipantCommand(game.value, {
    type: 'participant.register-for-stage',
    id: `csp-stage-registration-${crypto.randomUUID()}`,
    participantId: selectedParticipant.value.id,
    competitionStage: selectedCspRegistrationStage.value,
    occurredAt: now(),
  });
  applyResult(result, `${eligibilityTargetLabel(selectedCspRegistrationStage.value)}报名已登记，学段与资格证据已冻结。`);
}
function saveSelectedParticipantProvince(): void {
  if (!game.value || !selectedParticipant.value) return;
  const result = executeParticipantCommand(game.value, {
    type: 'participant.set-province', participantId: selectedParticipant.value.id,
    provinceId: selectedParticipantProvinceId.value, occurredAt: now(),
  });
  applyResult(result, '选手省份归属已更新；已登记的历史报名快照保持不变。');
}
function registerParticipantForProvincialSelection(): void {
  if (!game.value || !selectedParticipant.value || !selectedProvincialRegistrationContest.value || !canRegisterForProvincialSelection.value) return;
  const result = executeParticipantCommand(game.value, {
    type: 'participant.register-for-provincial-selection',
    id: `provincial-selection-registration-${crypto.randomUUID()}`,
    participantId: selectedParticipant.value.id,
    contestInstanceId: selectedProvincialRegistrationContest.value.id,
    occurredAt: now(),
  });
  applyResult(result, '省选报名已登记，省份、正式/体验身份与资格证据已冻结。');
}
function registerParticipantForNoip(): void {
  if (!game.value || !selectedParticipant.value || !selectedNoipContest.value ||
      !selectedNoipEligibility.value || selectedNoipEligibility.value.status === 'ineligible') return;
  const result = executeParticipantCommand(game.value, {
    type: 'participant.register-for-contest',
    id: `noip-registration-${crypto.randomUUID()}`,
    participantId: selectedParticipant.value.id,
    contestInstanceId: selectedNoipContest.value.id,
    occurredAt: now(),
  });
  applyResult(result, 'NOIP 报名已登记，正式/体验身份与资格证据已冻结。');
}
function recordParticipantCompetitionResult(): void {
  if (!game.value || !selectedParticipant.value || !selectedParticipantEligibility.value ||
      selectedParticipantEligibility.value.status === 'ineligible') return;
  const result = executeParticipantCommand(game.value, {
    type: 'participant.record-result',
    id: `participant-result-${crypto.randomUUID()}`,
    participantId: selectedParticipant.value.id,
    competitionStage: selectedCompetitionStage.value,
    outcome: selectedResultOutcome.value,
    ...(selectedCompetitionStage.value.startsWith('csp-') && selectedCspResultContest.value
      ? { contestInstanceId: selectedCspResultContest.value.id }
      : selectedCompetitionStage.value === 'provincial-selection' && selectedProvincialResultContest.value
        ? { contestInstanceId: selectedProvincialResultContest.value.id }
        : (selectedCompetitionStage.value === 'noi' || selectedCompetitionStage.value === 'noi-summer-camp') && selectedNationalResultContest.value
          ? { contestInstanceId: selectedNationalResultContest.value.id }
          : {}),
    occurredAt: now(),
  });
  applyResult(result, '赛事结果已记录，相关资格已重新计算。');
}

function runNationalTeamCommand(command: Record<string, unknown>, successMessage: string): void {
  if (!game.value) return;
  const result = executeNationalTeamCommand(game.value, { ...command, occurredAt: now() });
  applyResult(result, successMessage);
}
function createNationalTeamCycle(): void {
  if (!game.value || !canCreateNationalTeamCycle.value) return;
  const noi = completedNoiInstances.value.find((item) => item.id === selectedNationalTeamNoiInstanceId.value);
  if (!noi) return;
  runNationalTeamCommand({
    type: 'national-team.create-cycle',
    id: `national-team-cycle-${noi.seasonStartYear + 1}`,
    noiContestInstanceId: noi.id,
  }, '国家队培养周期已建立，来源绑定到上一赛季 NOI 正式赛。');
}
function saveNationalTrainingTeam(): void {
  if (!selectedNationalTeamCycle.value) return;
  runNationalTeamCommand({
    type: 'national-team.set-training-team',
    cycleId: selectedNationalTeamCycle.value.cycle.id,
    participantIds: trainingTeamSelection.value,
  }, '国家集训队名单已确认；成员来源均保留 NOI 正式报名和结果记录。');
}
function saveWinterCamp(): void {
  if (!selectedNationalTeamCycle.value) return;
  const members = selectedNationalTeamCycle.value.trainingTeam;
  const attendance = members.map((member) => ({
    participantId: member.participantId,
    attendance: winterCampAttendanceSelection.value.includes(member.participantId) ? 'attended' : 'absent',
  }));
  runNationalTeamCommand({
    type: 'national-team.record-winter-camp',
    cycleId: selectedNationalTeamCycle.value.cycle.id,
    status: 'completed',
    attendance,
  }, 'WC 冬令营出席记录已保存。');
}
function markWinterCampNotHeld(): void {
  if (!selectedNationalTeamCycle.value) return;
  runNationalTeamCommand({
    type: 'national-team.record-winter-camp',
    cycleId: selectedNationalTeamCycle.value.cycle.id,
    status: 'not-held',
    attendance: [],
  }, 'WC 冬令营已记录为未能举办。');
}
function saveNationalTrainingCompletion(): void {
  if (!selectedNationalTeamCycle.value) return;
  runNationalTeamCommand({
    type: 'national-team.complete-training',
    cycleId: selectedNationalTeamCycle.value.cycle.id,
    participantIds: trainingCompletionSelection.value,
  }, '国家队训练阶段已记录完成。');
}
function saveFinalNationalTeam(): void {
  if (!selectedNationalTeamCycle.value) return;
  runNationalTeamCommand({
    type: 'national-team.select-final-team',
    cycleId: selectedNationalTeamCycle.value.cycle.id,
    participantIds: finalNationalTeamSelection.value,
  }, '最终国家队名单已确认。');
}
function scheduleIoi(): void {
  if (!selectedNationalTeamCycle.value) return;
  runNationalTeamCommand({
    type: 'national-team.schedule-ioi',
    cycleId: selectedNationalTeamCycle.value.cycle.id,
    month: selectedIoiMonth.value,
  }, 'IOI 派队已安排，比赛月份位于既定 6—8 月窗口。');
}
function recordIoiResults(): void {
  if (!selectedNationalTeamCycle.value) return;
  if (!canRecordIoiResults.value) { showMessage('请逐名选择每位 IOI 队员的实际奖项，不能用默认值代替未确认结果。', true); return; }
  const results = selectedNationalTeamCycle.value.nationalTeam.map((member) => ({
    participantId: member.participantId,
    award: ioiAwardDraft[member.participantId] as NationalTeamIoiAward,
  }));
  runNationalTeamCommand({
    type: 'national-team.record-ioi',
    cycleId: selectedNationalTeamCycle.value.cycle.id,
    status: 'completed',
    results,
  }, 'IOI 奖项结果已逐名归档。');
}
function markIoiNotHeld(): void {
  if (!selectedNationalTeamCycle.value) return;
  runNationalTeamCommand({
    type: 'national-team.record-ioi',
    cycleId: selectedNationalTeamCycle.value.cycle.id,
    status: 'not-held',
    results: [],
  }, 'IOI 已记录为未能参赛，周期归档。');
}
function nationalTeamStageLabel(cycle: NationalTeamCycle): string {
  if (cycle.ioi.status === 'completed' || cycle.ioi.status === 'not-held') return '已归档';
  if (cycle.ioi.status === 'planned') return 'IOI 派队已安排';
  if (cycle.nationalTeam.selectedAt) return '最终国家队已选拔';
  if (cycle.training.completedAt) return '训练已完成';
  if (cycle.winterCamp.status === 'completed') return '冬令营已完成';
  if (cycle.winterCamp.status === 'not-held') return '冬令营未能举办';
  if (cycle.trainingTeam.selectedAt) return '国家集训队已确认';
  return '待建立集训队';
}
function nationalTeamAwardLabel(award: NationalTeamIoiAward): string {
  const labels: Record<NationalTeamIoiAward, string> = {
    gold: '金牌', silver: '银牌', bronze: '铜牌',
    'honorable-mention': '荣誉奖', 'no-award': '未获奖',
  };
  return labels[award];
}

function participantStageLabel(stage: 'junior-high' | 'senior-high'): string {
  return stage === 'junior-high' ? '初中' : '高中';
}
function eligibilityTargetLabel(target: EligibilityTarget): string {
  const labels: Record<EligibilityTarget, string> = {
    'csp-j-preliminary': 'CSP-J 初赛',
    'csp-j-semifinal': 'CSP-J 复赛',
    'csp-s-preliminary': 'CSP-S 初赛',
    'csp-s-semifinal': 'CSP-S 复赛',
    noip: 'NOIP',
    'provincial-selection': '省选',
    'noi-summer-camp': 'NOI 夏令营',
    noi: 'NOI 正式参赛',
  };
  return labels[target];
}
function resultOutcomeLabel(outcome: CompetitionResultOutcome): string {
  const labels: Record<CompetitionResultOutcome, string> = {
    'formal-qualification': '正式晋级',
    'first-prize': '一等奖',
    'strong-performance': '表现较好',
    participated: '已参赛',
  };
  return labels[outcome];
}
function eligibilityStatusLabel(status: 'formal' | 'experience' | 'ineligible'): string {
  return status === 'formal' ? '正式资格' : status === 'experience' ? '体验资格' : '暂不具备';
}
function saveMaintenanceRate(poolId: string): void {
  if (!game.value) return;
  const result = executeResourceCommand(game.value, {
    type: 'resource.set-monthly-maintenance-rate',
    resourcePoolId: poolId,
    costPerUnit: Math.max(0, Math.floor(maintenanceDraft[poolId] ?? 0)),
    occurredAt: now(),
  });
  applyResult(result, '资源池月度维护费率已更新。');
}
function openReport(reportId: string): void {
  selectedReportId.value = reportId;
  section.value = 'archive';
}
function evidenceText(evidence: NonNullable<NonNullable<typeof selectedReport.value>['qualityAssessment']>['dimensions'][number]['evidence']): string {
  if (evidence.kind === 'score') return `${evidence.value} 分`;
  if (evidence.kind === 'status') return evidence.value;
  return `潜在 ${evidence.latent} / 已发现 ${evidence.discovered} / 已修复 ${evidence.fixed}`;
}

onMounted(async () => {
  await loadGame();
  loading.value = false;
});
</script>

<template>
  <main class="app-frame">
    <div class="ambient ambient-a" aria-hidden="true"></div>
    <div class="ambient ambient-b" aria-hidden="true"></div>

    <section v-if="loading" class="loading-screen">
      <div class="brand-symbol">OI</div>
      <p>正在恢复协会运行状态…</p>
    </section>

    <section v-else-if="showOpeningStory" class="story-screen">
      <header class="welcome-top">
        <div class="brand-lockup"><span class="brand-symbol">OI</span><span>ASSOCIATION SIMULATOR</span></div>
        <span class="build-tag"><i></i> THE NEW ERA</span>
      </header>
      <article class="story-card">
        <div class="eyebrow">A NEW CHAPTER · 2027</div>
        <h1>旧体系落幕，<br /><em>新的竞赛生态等待重建。</em></h1>
        <div class="story-copy">
          <p>后 CCF 时代，旧有的 OI 竞赛组织体系已经崩塌。曾经熟悉的竞赛路径不再完整，赛事组织、人才培养与长期协作都需要重新建立。</p>
          <p>一个新的 OI 协会在这样的背景下成立。你将作为协会的最高决策者，接手最初的人员、资金与资源，组织赛事、建设团队，并通过每一次经营决策，逐步恢复持续运转的竞赛生态。</p>
          <p>这不是一场预先写好结局的旅程。协会将如何发展，取决于你如何安排资源、组织人员，以及如何面对每一场赛事的结果。</p>
        </div>
        <div class="story-actions">
          <button class="button button-primary" @click="beginNewGame">进入协会 <span>→</span></button>
          <button class="text-button" @click="beginNewGame">跳过背景介绍</button>
        </div>
      </article>
      <footer class="welcome-footer"><span>OI ASSOCIATION SIMULATOR</span><span>THE STORY CAN BE SKIPPED</span></footer>
    </section>
    <section v-else-if="!game" class="welcome-screen">
      <header class="welcome-top">
        <div class="brand-lockup"><span class="brand-symbol">OI</span><span>ASSOCIATION SIMULATOR</span></div>
        <span class="build-tag"><i></i> PLAYABLE PROTOTYPE</span>
      </header>
      <div class="welcome-hero">
        <div class="eyebrow">REBUILD THE ECOSYSTEM · 01</div>
        <h1>重建竞赛生态，<br /><em>从这里开始。</em></h1>
        <p>你将接手一个刚刚成立的 OI 协会。配置命题团队、组织竞赛、调度资源，并通过每一场赛事的结果决定协会的发展方向。</p>
      </div>
      <div class="setup-panel">
        <div class="setup-heading"><span>NEW ASSOCIATION</span><span>STARTER SCENARIO</span></div>
        <label class="field-label">协会名称</label>
        <input v-model="associationName" maxlength="30" placeholder="输入协会名称" />
        <label class="field-label">开局资金</label>
        <div class="money-input"><span>¥</span><input v-model.number="initialFunds" type="number" min="0" step="1000" /></div>
        <div class="starter-summary">
          <div><strong>2027.09</strong><span>初始时间</span></div>
          <div><strong>03</strong><span>初始人员</span></div>
          <div><strong>03</strong><span>基础资源池</span></div>
        </div>
        <button class="button button-primary button-wide" @click="startNewGame">成立协会 <span>→</span></button>
        <p class="fine-print">开局人员、资源容量和命题规则为首发原型场景参数，后续将通过实际游玩测试校准。</p>
      </div>
      <footer class="welcome-footer"><span>OI ASSOCIATION SIMULATOR</span><span>OFFLINE FIRST · SAVE V22</span></footer>
    </section>

    <template v-else>
      <header class="global-header">
        <div class="brand-lockup"><span class="brand-symbol">OI</span><div><strong>{{ game.association.name }}</strong><small>ASSOCIATION MANAGEMENT</small></div></div>
        <div class="global-status">
          <div class="date-block"><span>当前时间</span><strong>{{ formatMonth(game.time) }}</strong></div>
          <div class="status-divider"></div>
          <div class="cash-block"><span>可用资金</span><strong>{{ formatMoney(currentBalance) }}</strong></div>
          <button class="button button-primary global-advance" :disabled="!canAdvanceMonth" @click="advanceMonth">下个月 <span>→</span></button>
          <div class="status-divider"></div>
          <div class="save-block"><span class="save-indicator"></span><small>{{ saveState }}</small></div>
          <button class="icon-button" title="手动保存" @click="manualSave">保存</button>
          <button class="icon-button" title="重新读取自动存档" @click="reloadSave">读取</button>
        </div>
      </header>

      <div class="workspace">
        <aside class="sidebar">
          <div class="sidebar-label">WORKSPACE</div>
          <nav class="primary-nav" aria-label="主导航">
            <button v-for="item in sections" :key="item.id" :class="['nav-item', { active: section === item.id }]" @click="navigateToSection(item.id)">
              <span class="nav-marker"></span><span>{{ item.label }}</span><small>{{ item.en }}</small>
            </button>
            <button class="nav-item help-nav-item" type="button" @click="showHelpCenter = true">
              <span class="nav-marker"></span><span>帮助中心</span><small>HELP CENTER</small>
            </button>
          </nav>
          <div class="sidebar-bottom">
            <div class="season-chip"><span>当前赛季</span><strong>{{ seasonId }}</strong></div>
            <button class="text-button" @click="startNewGame">＋ 新建协会</button>
          </div>
        </aside>

        <section class="main-column">
          <div v-if="feedbackMessage" :class="['notice', feedbackError ? 'notice-error' : '']">
            <span>{{ feedbackError ? '!' : '•' }}</span>{{ feedbackMessage }}
            <button @click="feedbackMessage = ''" aria-label="关闭提示">×</button>
          </div>

          <article v-if="onboardingStep" class="panel onboarding-panel" role="region" aria-label="新手引导">
            <div class="panel-heading">
              <div><span class="eyebrow">FIRST-RUN ORIENTATION · {{ onboardingStep === 'workspace-overview' ? '01 / 02' : '02 / 02' }}</span><h2>{{ onboardingStep === 'workspace-overview' ? '认识协会经营工作台' : '创建第一项赛事筹备' }}</h2></div>
              <button class="text-button onboarding-dismiss" @click="stopOnboarding">中止引导 ×</button>
            </div>
            <p v-if="onboardingStep === 'workspace-overview'">顶部状态栏显示当前年月与可用资金；左侧导航切换经营领域；中间工作区展示当前模块的业务信息与操作。经营总览中的「当前经营目标」会根据真实进度提示下一步。当前为 7 月，先进入赛事管理，了解 9 月 CSP-J/S 初赛的筹备安排。</p>
            <p v-else-if="game.contests.instances.length === 0">赛事管理负责具体赛事的筹备、执行与复盘。当前是 7 月。9 月 CSP-J/S 初赛与 11 月 NOIP 都需要提前筹备；请先创建命题项目并安排团队、考务岗位和资源。请在下方配置并点击「启动命题并创建赛事」。</p>
            <p v-else>首个核心赛事筹备项目已经创建。后续命题会随月份推进完成，之后可以验题、修正缺陷并推进赛事执行。你可以继续探索其他模块；系统会在经营总览中提示当前下一步。</p>
            <div class="onboarding-actions">
              <span>{{ onboardingStep === 'workspace-overview' ? '完成一次真实导航操作以继续' : game.contests.instances.length > 0 ? '已检测到赛事筹备项目' : '完成创建后自动结束引导' }}</span>
              <button v-if="onboardingStep === 'workspace-overview'" class="button button-secondary" @click="navigateToSection('contests')">进入赛事管理 <span>→</span></button>
              <button v-else-if="!currentContest" class="button button-secondary" @click="navigateToSection('contests')">前往赛事管理 <span>→</span></button>
            </div>
          </article>
          <section v-if="game.timeline.phase !== 'free'" class="resolution-banner">
            <div>
              <span class="eyebrow">MONTHLY RESOLUTION</span>
              <h3>{{ game.timeline.phase === 'resolving' ? '月度结算进行中' : game.timeline.phase === 'awaiting-decision' ? '等待玩家决策' : '结算暂停，需要恢复' }}</h3>
              <p v-if="game.timeline.resolution?.error">{{ game.timeline.resolution.error.message }}</p>
              <p v-else-if="game.timeline.resolution?.pendingDecision">{{ game.timeline.resolution.pendingDecision.description }}</p>
              <p v-else>系统正在处理本月已安排的任务。</p>
            </div>
            <button v-if="game.timeline.phase === 'error-paused'" class="button button-secondary" @click="retryResolution">重试结算</button>
            <div v-else-if="game.timeline.phase === 'awaiting-decision'" class="decision-actions">
              <button v-for="choice in game.timeline.resolution?.pendingDecision?.choices ?? []" :key="choice.id" class="button button-secondary" @click="resolveDecision(choice.id)">{{ choice.label }}</button>
            </div>
          </section>

          <section v-if="section === 'overview'" class="view">
            <div class="view-heading">
              <div><div class="eyebrow">ASSOCIATION / DASHBOARD</div><h1>经营总览</h1><p>掌握协会当前状态，安排下一步经营行动。</p></div>
            </div>
            <div class="metric-grid">
              <article class="metric-card"><span>可用资金</span><strong>{{ formatMoney(currentBalance) }}</strong><small>财务账本实时余额</small></article>
              <article class="metric-card"><span>组织人员</span><strong>{{ game.organization.personnel.length }} <i>人</i></strong><small>具备岗位资格的人员可参与赛事</small></article>
              <article class="metric-card"><span>资源容量</span><strong>{{ game.resources.pools.reduce((sum, pool) => sum + pool.capacityUnits, 0) }} <i>单位</i></strong><small>人员、设备与场地</small></article>
              <article class="metric-card"><span>组织经验</span><strong>{{ game.organization.experienceUnits }} <i>点</i></strong><small>来自已完成赛事的经验积累</small></article>
            </div>
            <article v-if="playerGuidance" class="panel guidance-panel">
              <div class="panel-heading">
                <div><span class="eyebrow">RECOMMENDED NEXT STEP</span><h2>当前经营目标</h2></div>
                <span :class="['state-pill', 'guidance-' + playerGuidance.priority]">{{ playerGuidance.priority === 'urgent' ? '优先处理' : playerGuidance.priority === 'maintenance' ? '可选维护' : '下一步' }}</span>
              </div>
              <div class="guidance-content">
                <div>
                  <strong>{{ playerGuidance.title }}</strong>
                  <p>{{ playerGuidance.description }}</p>
                  <small><b>建议原因</b> · {{ playerGuidance.reason }}</small>
                </div>
                <button class="button button-secondary" @click="navigateToSection(playerGuidance.section)">{{ playerGuidance.actionLabel }} <span>→</span></button>
              </div>
            </article>
            <div class="dashboard-grid">
              <article class="panel panel-large">
                <div class="panel-heading"><div><span class="eyebrow">CURRENT OBJECTIVE</span><h2>本赛季经营重点</h2></div><span class="panel-index">01</span></div>
                <div v-if="!currentContest" class="objective-content">
                  <div class="objective-icon">N</div><div><strong>筹备 {{ noipPlanSeasonStartYear }} 赛季 NOIP</strong><p>{{ canStartNoip ? '建立命题团队、安排考务岗位并锁定基础资源。' : '本赛季 NOIP 筹备窗口已过，可在下一赛季重新安排。' }}</p></div>
                  <button class="inline-link" @click="navigateToSection('contests')">进入赛事管理 →</button>
                </div>
                <div v-else class="objective-content">
                  <div class="objective-icon">N</div><div><strong>{{ currentContest.definitionSnapshot.name }}</strong><p>状态：{{ currentContest.status }} · 计划举办：{{ formatMonth(currentContest.scheduledAt) }}</p></div>
                  <button class="inline-link" @click="navigateToSection('contests')">查看筹备 →</button>
                </div>
              </article>
              <article class="panel">
                <div class="panel-heading"><div><span class="eyebrow">LATEST REPORT</span><h2>最近月报</h2></div><span class="panel-index">02</span></div>
                <div v-if="latestMonthlyReport" class="report-preview"><strong>{{ formatMonth(latestMonthlyReport) }}</strong><p>{{ latestMonthlyReport.summary }}</p></div>
                <div v-else class="empty-state">尚未完成第一个月度结算。</div>
              </article>
              <article class="panel panel-wide">
                <div class="panel-heading"><div><span class="eyebrow">OPERATION PIPELINE</span><h2>赛事经营链路</h2></div><span class="panel-index">03</span></div>
                <div class="pipeline">
                  <div :class="{ complete: Boolean(currentProject) }"><b>01</b><span>命题筹备</span><small>{{ currentProject?.status ?? '未启动' }}</small></div>
                  <i></i>
                  <div :class="{ complete: Boolean(currentContest) }"><b>02</b><span>资源与排班</span><small>{{ currentContest ? '已安排' : '待安排' }}</small></div>
                  <i></i>
                  <div :class="{ complete: Boolean(currentReport) }"><b>03</b><span>赛事执行</span><small>{{ currentReport?.performance.status ?? '待执行' }}</small></div>
                  <i></i>
                  <div :class="{ complete: Boolean(currentFeedback?.finance.contestSettlement.status === 'settled') }"><b>04</b><span>经营复盘</span><small>{{ currentFeedback?.finance.contestSettlement.status === 'settled' ? '已结算' : '待复盘' }}</small></div>
                </div>
              </article>
              <article class="panel panel-wide">
                <div class="panel-heading"><div><span class="eyebrow">RECENT ACTIVITY</span><h2>近期动态</h2></div><span class="panel-index">04</span></div>
                <div v-if="game.timeline.monthlyReports.length" class="activity-list">
                  <div v-for="report in [...game.timeline.monthlyReports].reverse().slice(0, 4)" :key="report.id"><span class="activity-dot"></span><strong>{{ formatMonth(report) }}</strong><p>{{ report.summary }}</p></div>
                </div>
                <div v-else class="empty-state">协会刚刚成立，尚无经营记录。</div>
              </article>
            </div>
          </section>

          <section v-else-if="section === 'calendar'" class="view">
            <div class="view-heading">
              <div><div class="eyebrow">CORE OI COMPETITION CYCLE</div><h1>赛季日历</h1><p>按赛季查看核心 OI 赛事的固定时间位置与当前经营进度。</p></div>
              <span class="view-tag">SEASON {{ seasonCalendar?.seasonId }}</span>
            </div>
            <article class="panel calendar-intro-panel">
              <div class="panel-heading"><div><span class="eyebrow">SEASON STRUCTURE</span><h2>{{ seasonCalendar?.startYear }}.09 — {{ seasonCalendar?.endYear }}.08</h2></div><span class="panel-index">09 → 08</span></div>
              <p>一个 OI 赛季从当年 9 月开始，至次年 8 月结束。日历展示已定义的赛事时间安排；只有已接入实际经营流程的赛事才会显示经营实例状态。</p>
            </article>
            <section v-for="calendarSection in calendarSections" :key="calendarSection.seasonId" class="calendar-season-section">
              <div v-if="calendarSection.isNext" class="calendar-next-season-heading"><span class="eyebrow">UPCOMING SEASON</span><h2>下一赛季预览 · {{ calendarSection.seasonId }}</h2><p>当前处于 9 月前的筹备窗口；下一赛季的 CSP-J/S 与 NOIP 实例可提前建立。</p></div>
              <div class="season-calendar-list">
                <article v-for="entry in calendarSection.entries" :key="entry.id" :class="['panel', 'season-calendar-item', 'period-' + entry.period]">
                  <div class="calendar-date-block"><strong>{{ entry.timeLabel }}</strong><span>{{ calendarPeriodLabel(entry.period) }}</span></div>
                  <div class="calendar-entry-main"><h2>{{ entry.label }}</h2><p v-if="entry.isSimulationSupported">当前版本已接入该日历节点对应赛事的筹备、执行和赛后报告流程。</p><p v-else>这是已定义的赛历安排；当前版本尚未接入该赛事的完整经营模拟。</p></div>
                  <div class="calendar-entry-status">
                    <span :class="['state-pill', 'calendar-period-pill', 'period-' + entry.period]">{{ calendarPeriodLabel(entry.period) }}</span>
                    <span :class="['calendar-simulation-status', entry.isSimulationSupported ? 'supported' : 'reference']">{{ calendarSimulationLabel(entry.simulationStatus) }}</span>
                    <div v-if="entry.simulationInstances.length" class="calendar-instance-list"><span v-for="instance in entry.simulationInstances" :key="instance.id">{{ instance.label }} · {{ calendarSimulationLabel(instance.status) }}</span></div>
                    <button v-if="entry.isSimulationSupported" class="inline-link" @click="navigateToSection('contests')">进入赛事管理 →</button>
                  </div>
                </article>
              </div>
            </section>
            <p class="calendar-footnote">说明：CSP-J/S 四个阶段与 NOIP 已接入经营实例；省级组织与考点网络可独立维护并分配至赛事。省选已接入按省份独立的经营实例；WC 冬令营与 IOI 派队已接入国家队培养周期；NOI 正式赛与夏令营体验赛独立运行。</p>
          </section>

          <section v-else-if="section === 'national-team'" class="view">
            <div class="view-heading">
              <div><div class="eyebrow">NATIONAL TEAM & IOI PIPELINE</div><h1>国家队体系</h1><p>从上一赛季 NOI 正式赛结果建立国家集训队，经 WC、后续训练与最终选拔形成 IOI 派队。</p></div>
              <span class="view-tag">IOI SEASON {{ seasonId }}</span>
            </div>
            <article class="panel plan-panel">
              <div class="panel-heading"><div><span class="eyebrow">SOURCE NOI</span><h2>建立国家队培养周期</h2></div><span class="panel-index">01</span></div>
              <p class="panel-description">国家队周期绑定上一 OI 赛季已完成的 NOI 正式赛与赛后报告。仅正式报名且已录入正式参赛结果的高中选手可进入国家集训队名单；NOI 夏令营体验路线不参与此流程。</p>
              <div v-if="unprocessedNoiInstances.length" class="dashboard-grid participant-workspace-grid">
                <div class="form-field"><label for="national-team-source-noi">来源 NOI 正式赛</label><select id="national-team-source-noi" v-model="selectedNationalTeamNoiInstanceId"><option v-for="contest in unprocessedNoiInstances" :key="contest.id" :value="contest.id">{{ contest.seasonId }} · {{ formatMonth(contest.scheduledAt) }} · {{ contest.definitionSnapshot.name }}</option></select></div>
                <div class="eligibility-explanation"><strong>符合来源条件的选手：{{ availableNationalTeamCandidates.length }} 人</strong><span>候选列表来自实际 NOI 正式报名与结果台账，不按成绩自动排序或截取人数。</span></div>
                <div class="plan-footer"><span>培养周期属于来源 NOI 之后的下一 OI 赛季。</span><button class="button button-primary" :disabled="!canCreateNationalTeamCycle" @click="createNationalTeamCycle">建立培养周期</button></div>
              </div>
              <div v-else class="empty-state">没有待建立周期的已完成 NOI 正式赛。请先完成 NOI 执行并录入参赛结果。</div>
            </article>

            <article class="panel plan-panel">
              <div class="panel-heading"><div><span class="eyebrow">NATIONAL TRAINING PIPELINE</span><h2>国家队培养与 IOI 派队</h2></div><span class="panel-index">{{ nationalTeamCycles.length }} 个周期</span></div>
              <div v-if="nationalTeamCycles.length" class="form-field">
                <label for="national-team-cycle">培养周期</label>
                <select id="national-team-cycle" v-model="selectedNationalTeamCycleId">
                  <option v-for="item in nationalTeamCycles" :key="item.cycle.id" :value="item.cycle.id">{{ item.cycle.seasonStartYear }}—{{ item.cycle.seasonStartYear + 1 }} IOI 赛季 · {{ nationalTeamStageLabel(item.cycle) }}</option>
                </select>
              </div>
              <template v-if="selectedNationalTeamCycle">
                <div class="participant-result-list">
                  <div class="participant-result-row"><strong>来源赛事</strong><span>{{ selectedNationalTeamCycle.noiContestName }}</span><small>实例 {{ selectedNationalTeamCycle.cycle.noiContestInstanceId }} · 报告 {{ selectedNationalTeamCycle.cycle.noiReportId }}</small></div>
                  <div class="participant-result-row"><strong>国家集训队</strong><span>{{ selectedNationalTeamCycle.trainingTeam.length }} 人 · {{ selectedNationalTeamCycle.cycle.trainingTeam.selectedAt ? '已确认' : '待确认' }}</span><small>WC：{{ formatMonth(selectedNationalTeamCycle.cycle.winterCamp.scheduledAt) }}</small></div>
                  <div class="participant-result-row"><strong>最终国家队</strong><span>{{ selectedNationalTeamCycle.nationalTeam.length }} 人 · {{ selectedNationalTeamCycle.cycle.nationalTeam.selectedAt ? '已选拔' : '待选拔' }}</span><small>训练完成人数：{{ selectedNationalTeamCycle.trainingParticipants.length }}</small></div>
                  <div class="participant-result-row"><strong>IOI</strong><span>{{ selectedNationalTeamCycle.cycle.ioi.scheduledAt ? formatMonth(selectedNationalTeamCycle.cycle.ioi.scheduledAt) : '尚未安排' }} · {{ selectedNationalTeamCycle.cycle.ioi.status }}</span><small>派队 {{ selectedNationalTeamCycle.ioiDelegates.length }} 人 · 结果记录 {{ selectedNationalTeamCycle.ioiResults.length }} 人</small></div>
                </div>

                <div v-if="!selectedNationalTeamCycle.cycle.trainingTeam.selectedAt" class="national-team-stage">
                  <h3>02 · 确认国家集训队名单</h3>
                  <p>从来源 NOI 正式参赛选手中由玩家明确选择。人数不设硬编码上限，也不按未定义的分数线或排名自动筛选。</p>
                  <div class="check-list">
                    <label v-for="candidate in availableNationalTeamCandidates" :key="candidate.participantId" class="check-row"><input v-model="trainingTeamSelection" type="checkbox" :value="candidate.participantId" /><span>{{ candidate.name }}</span><small>NOI 正式报名 {{ candidate.registrationId }} · 结果 {{ candidate.resultId }}</small></label>
                  </div>
                  <div class="plan-footer"><span>已选 {{ trainingTeamSelection.length }} 人</span><button class="button button-primary" :disabled="!trainingTeamSelection.length" @click="saveNationalTrainingTeam">确认集训队</button></div>
                </div>
                <div v-else class="national-team-stage">
                  <h3>国家集训队名单 · {{ selectedNationalTeamCycle.trainingTeam.length }} 人</h3>
                  <div class="participant-result-list"><div v-for="member in selectedNationalTeamCycle.trainingTeam" :key="member.participantId" class="participant-result-row"><strong>{{ member.name }}</strong><span>高中 · NOI 正式参赛</span></div></div>
                </div>

                <div v-if="selectedNationalTeamCycle.cycle.winterCamp.status === 'not-recorded'" class="national-team-stage">
                  <h3>03 · WC 冬令营</h3>
                  <p>冬令营固定在该 IOI 赛季次年 1 月。请逐一记录集训队成员的出席情况。</p>
                  <div v-if="game.time.year === selectedNationalTeamCycle.cycle.winterCamp.scheduledAt.year && game.time.month === 1" class="check-list">
                    <label v-for="member in selectedNationalTeamCycle.trainingTeam" :key="member.participantId" class="check-row"><input v-model="winterCampAttendanceSelection" type="checkbox" :value="member.participantId" /><span>{{ member.name }}</span><small>{{ winterCampAttendanceSelection.includes(member.participantId) ? '出席' : '缺席' }}</small></label>
                  </div>
                  <div v-else class="eligibility-explanation"><strong>计划时间：{{ formatMonth(selectedNationalTeamCycle.cycle.winterCamp.scheduledAt) }}</strong><span>请在模拟时间推进至该月份后记录。当前：{{ formatMonth(game.time) }}</span></div>
                  <div class="plan-footer"><span>已标记出席 {{ winterCampAttendanceSelection.length }} / {{ selectedNationalTeamCycle.trainingTeam.length }} 人</span><div><button class="button button-secondary" :disabled="game.time.year !== selectedNationalTeamCycle.cycle.winterCamp.scheduledAt.year || game.time.month !== 1 || !selectedNationalTeamCycle.cycle.trainingTeam.selectedAt" @click="markWinterCampNotHeld">未能举办</button> <button class="button button-primary" :disabled="game.time.year !== selectedNationalTeamCycle.cycle.winterCamp.scheduledAt.year || game.time.month !== 1 || !selectedNationalTeamCycle.cycle.trainingTeam.selectedAt" @click="saveWinterCamp">保存出席记录</button></div></div>
                </div>
                <div v-else class="national-team-stage">
                  <h3>WC 冬令营 · {{ selectedNationalTeamCycle.cycle.winterCamp.status === 'completed' ? '已完成' : '未能举办' }}</h3>
                  <p>{{ selectedNationalTeamCycle.winterCampAttendees.map((member) => member.name).join('、') || '无出席成员' }}</p>
                </div>

                <div v-if="selectedNationalTeamCycle.cycle.winterCamp.status === 'completed' && !selectedNationalTeamCycle.cycle.training.completedAt" class="national-team-stage">
                  <h3>04 · 记录后续训练完成情况</h3>
                  <p>只有实际参加 WC 的集训队成员可以进入训练完成名单。</p>
                  <div class="check-list"><label v-for="member in selectedNationalTeamCycle.winterCampAttendees" :key="member.participantId" class="check-row"><input v-model="trainingCompletionSelection" type="checkbox" :value="member.participantId" /><span>{{ member.name }}</span><small>WC 已出席</small></label></div>
                  <div class="plan-footer"><span>训练完成 {{ trainingCompletionSelection.length }} 人</span><button class="button button-primary" :disabled="!trainingCompletionSelection.length || game.time.year !== selectedNationalTeamCycle.cycle.seasonStartYear + 1 || game.time.month < 2 || game.time.month > 7" @click="saveNationalTrainingCompletion">确认训练完成</button></div>
                </div>
                <div v-else-if="selectedNationalTeamCycle.cycle.training.completedAt" class="national-team-stage">
                  <h3>后续训练 · 已完成</h3><p>{{ selectedNationalTeamCycle.trainingParticipants.map((member) => member.name).join('、') }}</p>
                </div>

                <div v-if="selectedNationalTeamCycle.cycle.training.completedAt && !selectedNationalTeamCycle.cycle.nationalTeam.selectedAt" class="national-team-stage">
                  <h3>05 · 国家队最终选拔</h3>
                  <p>从完成训练的成员中由玩家明确确认最终国家队名单；需在次年 2—7 月完成，不硬编码 4 人名额。</p>
                  <div class="check-list"><label v-for="member in selectedNationalTeamCycle.trainingParticipants" :key="member.participantId" class="check-row"><input v-model="finalNationalTeamSelection" type="checkbox" :value="member.participantId" /><span>{{ member.name }}</span><small>已完成训练</small></label></div>
                  <div class="plan-footer"><span>最终名单 {{ finalNationalTeamSelection.length }} 人</span><button class="button button-primary" :disabled="!finalNationalTeamSelection.length || game.time.year !== selectedNationalTeamCycle.cycle.seasonStartYear + 1 || game.time.month < 2 || game.time.month > 7" @click="saveFinalNationalTeam">确认国家队</button></div>
                </div>
                <div v-else-if="selectedNationalTeamCycle.cycle.nationalTeam.selectedAt" class="national-team-stage">
                  <h3>最终国家队 · {{ selectedNationalTeamCycle.nationalTeam.length }} 人</h3>
                  <p>{{ selectedNationalTeamCycle.nationalTeam.map((member) => member.name).join('、') }}</p>
                </div>

                <div v-if="selectedNationalTeamCycle.cycle.nationalTeam.selectedAt && selectedNationalTeamCycle.cycle.ioi.status === 'not-scheduled'" class="national-team-stage">
                  <h3>06 · IOI 派队安排</h3>
                  <p>IOI 比赛月份在赛季次年 6—8 月窗口中选择，派队成员固定为最终国家队名单。</p>
                  <div class="form-field"><label for="ioi-month">IOI 举办月份</label><select id="ioi-month" v-model.number="selectedIoiMonth"><option :value="6">6 月</option><option :value="7">7 月</option><option :value="8">8 月</option></select></div>
                  <div class="plan-footer"><span>计划时间：{{ formatMonth({ year: selectedNationalTeamCycle.cycle.seasonStartYear + 1, month: selectedIoiMonth }) }}</span><button class="button button-primary" :disabled="!canScheduleIoi" @click="scheduleIoi">确认 IOI 派队</button></div>
                </div>
                <div v-if="selectedNationalTeamCycle.cycle.ioi.status === 'planned'" class="national-team-stage">
                  <h3>07 · IOI 结果归档 · {{ formatMonth(selectedNationalTeamCycle.cycle.ioi.scheduledAt ?? { year: selectedNationalTeamCycle.cycle.seasonStartYear + 1, month: 6 }) }}</h3>
                  <p>派队名单在安排时冻结为最终国家队名单。请在计划比赛月份逐名录入外部确认的奖项结果；此处不推导分数、奖牌概率或未录入成绩。</p>
                  <div class="participant-result-list"><div v-for="member in selectedNationalTeamCycle.ioiDelegates" :key="member.participantId" class="participant-result-row"><strong>{{ member.name }}</strong><span>已列入 IOI 派队</span></div></div>
                  <div v-if="game.time.year === selectedNationalTeamCycle.cycle.ioi.scheduledAt?.year && game.time.month === selectedNationalTeamCycle.cycle.ioi.scheduledAt?.month" class="participant-result-list">
                    <div v-for="member in selectedNationalTeamCycle.nationalTeam" :key="member.participantId" class="participant-result-row"><strong>{{ member.name }}</strong><select v-model="ioiAwardDraft[member.participantId]"><option disabled value="">选择奖项</option><option value="gold">金牌</option><option value="silver">银牌</option><option value="bronze">铜牌</option><option value="honorable-mention">荣誉奖</option><option value="no-award">未获奖</option></select></div>
                  </div>
                  <div v-else class="eligibility-explanation"><strong>计划时间：{{ formatMonth(selectedNationalTeamCycle.cycle.ioi.scheduledAt ?? { year: selectedNationalTeamCycle.cycle.seasonStartYear + 1, month: 6 }) }}</strong><span>请在模拟时间推进至该月份后录入结果。当前：{{ formatMonth(game.time) }}</span></div>
                  <div class="plan-footer"><span>派队人数 {{ selectedNationalTeamCycle.nationalTeam.length }} 人</span><div><button class="button button-secondary" :disabled="game.time.year !== selectedNationalTeamCycle.cycle.ioi.scheduledAt?.year || game.time.month !== selectedNationalTeamCycle.cycle.ioi.scheduledAt?.month" @click="markIoiNotHeld">未能参赛</button> <button class="button button-primary"  :disabled="game.time.year !== selectedNationalTeamCycle.cycle.ioi.scheduledAt?.year || game.time.month !== selectedNationalTeamCycle.cycle.ioi.scheduledAt?.month || !canRecordIoiResults" @click="recordIoiResults">归档 IOI 结果</button></div></div>
                </div>
                <div v-if="selectedNationalTeamCycle.cycle.ioi.status === 'completed'" class="national-team-stage">
                  <h3>IOI 结果 · 已归档</h3>
                  <div class="participant-result-list"><div v-for="result in selectedNationalTeamCycle.ioiResults" :key="result.participantId" class="participant-result-row"><strong>{{ result.name }}</strong><span>{{ nationalTeamAwardLabel(result.award as NationalTeamIoiAward) }}</span></div></div>
                </div>
                <div v-else-if="selectedNationalTeamCycle.cycle.ioi.status === 'not-held'" class="national-team-stage"><h3>IOI · 未能参赛</h3><p>本周期已归档，不能重复修改。</p></div>
              </template>
              <div v-else class="empty-state">尚无国家队培养周期。先选择一场已完成的 NOI 正式赛建立来源周期。</div>
            </article>
            <p class="calendar-footnote">本阶段不自动排名或选出“约 50 人 / 通常 4 人”，也不建立未经确认的分数线、积分或选拔权重。IOI 奖项仅记录实际输入事实；赛事质量、训练质量对 IOI 表现的影响模型留待后续设计。</p>
          </section>

          <section v-else-if="section === 'participants'" class="view">
            <div class="view-heading"><div><div class="eyebrow">PARTICIPANT REGISTRY & ELIGIBILITY</div><h1>选手与参赛资格</h1><p>维护选手学段与赛事结果事实，系统据此判定正式资格和体验资格。</p></div><span class="view-tag">SEASON {{ seasonId }}</span></div>
            <div class="dashboard-grid participant-workspace-grid">
              <article class="panel">
                <div class="panel-heading"><div><span class="eyebrow">NEW PARTICIPANT</span><h2>建立选手档案</h2></div><span class="panel-index">01</span></div>
                <div class="form-field"><label for="participant-name">选手姓名</label><input id="participant-name" v-model="participantName" type="text" maxlength="40" placeholder="输入选手姓名" /></div>
                <div class="form-field"><label for="participant-stage">当前学段</label><select id="participant-stage" v-model="participantSchoolStage"><option value="junior-high">初中</option><option value="senior-high">高中</option></select></div>
                <div class="form-field"><label for="participant-province">所属省级组织</label><select id="participant-province" v-model="participantProvinceId"><option value="">暂不指定</option><option v-for="province in activeProvinces" :key="province.id" :value="province.id">{{ province.name }}</option></select></div>
                <div class="plan-footer"><span>档案仅记录身份与学段，不模拟选手能力。</span><button class="button button-primary" :disabled="!participantName.trim()" @click="registerCompetitionParticipant">建立档案 <span>→</span></button></div>
              </article>
              <article class="panel">
                <div class="panel-heading"><div><span class="eyebrow">RESULT REGISTRATION</span><h2>记录赛事结果</h2></div><span class="panel-index">02</span></div>
                <div class="form-field"><label for="result-participant">选手</label><select id="result-participant" v-model="selectedParticipantId"><option value="" disabled>选择选手</option><option v-for="person in game.participants.participants" :key="person.id" :value="person.id">{{ person.name }} · {{ participantStageLabel(person.schoolStage) }}</option></select></div>
                <div class="form-field"><label for="result-participant-province">选手省份归属</label><select id="result-participant-province" v-model="selectedParticipantProvinceId"><option :value="null">暂不指定</option><option v-for="province in activeProvinces" :key="province.id" :value="province.id">{{ province.name }}</option></select><button class="button button-secondary" :disabled="!selectedParticipant || selectedParticipantProvinceId === selectedParticipant.provinceId" @click="saveSelectedParticipantProvince">保存省份归属</button></div>
                <div class="form-field"><label for="result-stage">赛事节点</label><select id="result-stage" v-model="selectedCompetitionStage"><option value="csp-j-preliminary">CSP-J 初赛</option><option value="csp-j-semifinal">CSP-J 复赛</option><option value="csp-s-preliminary">CSP-S 初赛</option><option value="csp-s-semifinal">CSP-S 复赛</option><option value="noip">NOIP</option><option value="provincial-selection">省选</option><option value="noi">NOI 正式赛</option><option value="noi-summer-camp">NOI 夏令营体验赛</option></select></div>
                <div v-if="selectedParticipantEligibility" class="eligibility-explanation"><strong>{{ eligibilityStatusLabel(selectedParticipantEligibility.status) }}</strong><span>{{ selectedParticipantEligibility.reason }}</span></div>
                <div v-if="selectedCompetitionStage === 'provincial-selection' && !selectedProvincialResultRegistration" class="eligibility-explanation"><strong>尚未报名</strong><span>请先在省选分省报名台账中完成对应省份的报名。</span></div>
                <div v-if="(selectedCompetitionStage === 'noi' || selectedCompetitionStage === 'noi-summer-camp') && !selectedNationalResultContest" class="eligibility-explanation"><strong>尚未报名或实例未完成</strong><span>请先在 NOI / 夏令营报名台账中登记，并等待对应赛事完成执行和报告生成。</span></div>
                <div v-else-if="selectedCompetitionStage === 'provincial-selection' && (!selectedProvincialResultContest || (selectedProvincialResultContest.status !== 'completed' && selectedProvincialResultContest.status !== 'degraded') || !selectedProvincialResultContest.resultReportId)" class="eligibility-explanation"><strong>省选尚未完成</strong><span>对应省选实例必须完成执行并生成赛后报告后，才能录入结果。</span></div>
                <div v-if="selectedCompetitionStage.startsWith('csp-') && !selectedCspResultRegistration" class="eligibility-explanation"><strong>尚未报名</strong><span>请先在上方 CSP-J/S 分组报名中完成对应组别和轮次的报名。</span></div>
                <div v-else-if="selectedCompetitionStage.startsWith('csp-') && game.participants.results.some((item) => item.participantId === selectedParticipant?.id && item.seasonStartYear === currentSeasonStartYear && item.competitionStage === selectedCompetitionStage)" class="eligibility-explanation"><strong>结果已录入</strong><span>该选手本赛季该组别和轮次已有结果，不能重复录入。</span></div>
                <div v-else-if="selectedCompetitionStage.startsWith('csp-') && (!selectedCspResultContest || (selectedCspResultContest.status !== 'completed' && selectedCspResultContest.status !== 'degraded') || !selectedCspResultContest.resultReportId)" class="eligibility-explanation"><strong>赛事尚未完成</strong><span>对应 CSP-J/S 经营实例必须完成执行并生成赛后报告，之后才能录入参赛结果。</span></div>
                <div v-if="participantResultOptions.length" class="form-field"><label for="result-outcome">赛事组织确认的结果</label><select id="result-outcome" v-model="selectedResultOutcome"><option v-for="option in participantResultOptions" :key="option.value" :value="option.value">{{ option.label }}</option></select></div>
                <div class="plan-footer"><span>仅在赛事月份到达且资格成立后可记录。</span><button class="button button-primary" :disabled="!participantResultOptions.length" @click="recordParticipantCompetitionResult">保存赛事结果</button></div>
              </article>
            </div>
            <article class="panel">
              <div class="panel-heading"><div><span class="eyebrow">CURRENT SEASON ELIGIBILITY</span><h2>本赛季选手资格</h2></div><span class="panel-index">{{ game.participants.participants.length }} 人</span></div>
              <div v-if="participantOverview.length" class="participant-list">
                <article v-for="person in participantOverview" :key="person.participantId" class="participant-card">
                  <div class="participant-card-heading"><div><strong>{{ person.name }}</strong><span>{{ participantStageLabel(person.schoolStage) }}阶段</span></div><button class="text-button" @click="selectedParticipantId = person.participantId">记录结果</button></div>
                  <div class="participant-eligibility-list">
                    <div v-for="eligibility in person.currentSeasonEligibility.filter((item) => item.status !== 'ineligible')" :key="eligibility.target" :class="['participant-eligibility-row', eligibility.status]">
                      <strong>{{ eligibilityTargetLabel(eligibility.target) }}</strong><span>{{ eligibilityStatusLabel(eligibility.status) }}</span><small>{{ eligibility.reason }}</small>
                    </div>
                    <p v-if="!person.currentSeasonEligibility.some((item) => item.status !== 'ineligible')" class="empty-state">当前尚未取得后续赛事资格。</p>
                  </div>
                </article>
              </div>
              <div v-else class="empty-state">尚未建立选手档案。建立档案后，系统会根据学段和本赛季赛事结果展示可参加的赛事。</div>
            </article>
            <article class="panel">
              <div class="panel-heading"><div><span class="eyebrow">CSP-J/S STAGE REGISTRATION</span><h2>CSP-J/S 分组报名</h2></div><span class="panel-index">{{ game.participants.stageRegistrations.length }} 人次</span></div>
              <div class="dashboard-grid participant-workspace-grid">
                <div class="form-field"><label for="csp-registration-stage">赛事组别与轮次</label><select id="csp-registration-stage" v-model="selectedCspRegistrationStage"><option value="csp-j-preliminary">CSP-J 初赛</option><option value="csp-j-semifinal">CSP-J 复赛</option><option value="csp-s-preliminary">CSP-S 初赛</option><option value="csp-s-semifinal">CSP-S 复赛</option></select></div>
                <div class="form-field"><label for="csp-registration-participant">选手</label><select id="csp-registration-participant" v-model="selectedParticipantId"><option value="" disabled>选择选手</option><option v-for="person in game.participants.participants" :key="person.id" :value="person.id">{{ person.name }} · {{ participantStageLabel(person.schoolStage) }}</option></select></div>
                <div v-if="selectedCspStageEligibility" class="eligibility-explanation"><strong>{{ eligibilityStatusLabel(selectedCspStageEligibility.status) }}</strong><span>{{ selectedCspStageEligibility.reason }}</span></div>
                <div v-if="selectedCspRegistrationContest" class="eligibility-explanation"><strong>{{ selectedCspRegistrationContest.definitionSnapshot.name }} · {{ selectedCspRegistrationContest.seasonId }}</strong><span>{{ selectedCspRegistrationContest.status === 'planned' ? '实例已建立；报名须在赛事月份开始前完成。' : '该实例已进入执行或结束状态，不能继续报名。' }}</span></div>
                <div v-else class="eligibility-explanation"><strong>尚未创建对应赛事</strong><span>请先在「赛事管理」中创建该组别与轮次的 CSP 经营实例。</span></div>
                <div class="plan-footer"><span>报名在赛事月份开始前关闭；复赛报名需要同赛季、同组别初赛正式晋级记录。</span><button class="button button-primary" :disabled="!canRegisterForCspStage" @click="registerParticipantForCspStage">确认报名</button></div>
              </div>
              <div class="participant-result-list">
                <div v-for="registration in cspStageRegistrationRoster.filter((item) => item.competitionStage === selectedCspRegistrationStage)" :key="registration.registrationId" class="participant-result-row">
                  <strong>{{ registration.participantName }}</strong>
                  <span>{{ participantStageLabel(registration.schoolStage) }} · 正式报名</span>
                  <small>资格依据：{{ registration.eligibilityEvidenceResultId ?? '初赛学段资格' }}</small>
                  <small>报名时间：{{ registration.registeredAt }}</small>
                </div>
                <div v-if="!cspStageRegistrationRoster.some((item) => item.competitionStage === selectedCspRegistrationStage)" class="empty-state">该组别和轮次尚无报名记录。</div>
              </div>
            </article>
            <article class="panel">
              <div class="panel-heading"><div><span class="eyebrow">NOIP INSTANCE REGISTRATION</span><h2>NOIP 赛事实例报名</h2></div><span class="panel-index">{{ game.participants.registrations.length }} 人次</span></div>
              <div v-if="noipContests.length" class="dashboard-grid participant-workspace-grid">
                <div class="form-field"><label for="noip-registration-instance">NOIP 赛事实例</label><select id="noip-registration-instance" v-model="selectedNoipContestId"><option v-for="contest in noipContests" :key="contest.id" :value="contest.id">{{ contest.seasonId }} · {{ formatMonth(contest.scheduledAt) }}</option></select></div>
                <div class="form-field"><label for="noip-registration-participant">选手</label><select id="noip-registration-participant" v-model="selectedParticipantId"><option value="" disabled>选择选手</option><option v-for="person in game.participants.participants" :key="person.id" :value="person.id">{{ person.name }} · {{ participantStageLabel(person.schoolStage) }}</option></select></div>
                <div v-if="selectedNoipEligibility" class="eligibility-explanation"><strong>{{ eligibilityStatusLabel(selectedNoipEligibility.status) }}</strong><span>{{ selectedNoipEligibility.reason }}</span></div>
                <div class="plan-footer"><span>报名截止于 NOIP 计划举办月份开始前；报名不改变模拟总报名规模。</span><button class="button button-primary" :disabled="!canRegisterForSelectedNoip || !selectedParticipant || !selectedNoipEligibility || selectedNoipEligibility.status === 'ineligible' || !selectedNoipEligibility.evidenceResultId || noipRegistrationRoster.some((item) => item.participantId === selectedParticipant?.id)" @click="registerParticipantForNoip">确认报名</button></div>
              </div>
              <div v-else class="empty-state">当前尚无 NOIP 赛事实例。请先在赛事管理中创建 NOIP 筹备计划。</div>
              <div v-if="selectedNoipContest && !canRegisterForSelectedNoip" class="empty-state">该实例已关闭报名；历史报名名单仍可查看。</div>
              <div class="participant-result-list">
                <div v-for="registration in noipRegistrationRoster" :key="registration.registrationId" class="participant-result-row">
                  <strong>{{ registration.participantName }}</strong>
                  <span>{{ participantStageLabel(registration.schoolStage) }} · {{ registration.participationType === 'formal' ? '正式报名' : '体验报名' }}</span>
                  <small>资格依据：{{ registration.eligibilityEvidenceResultId }}</small>
                  <small>报名时间：{{ registration.registeredAt }}</small>
                </div>
                <div v-if="selectedNoipContest && !noipRegistrationRoster.length" class="empty-state">该 NOIP 实例尚无追踪报名记录。</div>
              </div>
            </article>

            <article class="panel">
              <div class="panel-heading"><div><span class="eyebrow">PROVINCIAL SELECTION REGISTRATION</span><h2>省选分省报名</h2></div><span class="panel-index">{{ game.participants.provincialRegistrations.length }} 人次</span></div>
              <div v-if="provincialSelectionContests.length" class="dashboard-grid participant-workspace-grid">
                <div class="form-field"><label for="provincial-registration-instance">省选赛事实例</label><select id="provincial-registration-instance" v-model="selectedProvincialRegistrationContestId"><option v-for="contest in provincialSelectionContests" :key="contest.id" :value="contest.id">{{ contest.definitionSnapshot.name }} · {{ contest.seasonId }}</option></select></div>
                <div class="form-field"><label for="provincial-registration-participant">选手</label><select id="provincial-registration-participant" v-model="selectedParticipantId"><option value="" disabled>选择选手</option><option v-for="person in game.participants.participants" :key="person.id" :value="person.id">{{ person.name }} · {{ participantStageLabel(person.schoolStage) }}</option></select></div>
                <div v-if="selectedProvincialEligibility" class="eligibility-explanation"><strong>{{ eligibilityStatusLabel(selectedProvincialEligibility.status) }}</strong><span>{{ selectedProvincialEligibility.reason }}</span></div>
                <div v-if="selectedParticipant && selectedProvincialRegistrationContest" class="eligibility-explanation"><strong>选手省份：{{ activeProvinces.find((item) => item.id === selectedParticipant?.provinceId)?.name ?? '未指定 / 已停用' }}</strong><span>目标省份：{{ selectedProvincialRegistrationContest.definitionSnapshot.name }}。选手必须归属该实例对应的省级组织。</span></div>
                <div class="plan-footer"><span>正式选手须有 NOIP 正式晋级记录；初中生体验选手须有 NOIP 体验强表现记录。</span><button class="button button-primary" :disabled="!canRegisterForProvincialSelection" @click="registerParticipantForProvincialSelection">确认省选报名</button></div>
              </div>
              <div v-else class="empty-state">尚无省选筹备实例。请先在赛事管理中按省份创建省选。</div>
              <div class="participant-result-list">
                <div v-for="registration in game.participants.provincialRegistrations" :key="registration.id" class="participant-result-row">
                  <strong>{{ game.participants.participants.find((person) => person.id === registration.participantId)?.name ?? registration.participantId }}</strong>
                  <span>{{ registration.provinceName }} · {{ registration.participationType === 'formal' ? '正式报名' : '体验报名' }}</span>
                  <small>{{ registration.seasonStartYear }}—{{ registration.seasonStartYear + 1 }} · 资格依据 {{ registration.eligibilityEvidenceResultId }}</small>
                  <small>实例：{{ registration.contestInstanceId }}</small>
                </div>
                <div v-if="!game.participants.provincialRegistrations.length" class="empty-state">尚无省选报名记录。</div>
              </div>
            </article>
            <article class="panel">
              <div class="panel-heading"><div><span class="eyebrow">NOI / SUMMER CAMP REGISTRATION</span><h2>NOI 正式赛与夏令营体验报名</h2></div><span class="panel-index">{{ nationalContests.length }} 场</span></div>
              <div v-if="nationalContests.length" class="dashboard-grid participant-workspace-grid">
                <div class="form-field"><label for="national-registration-instance">赛事实例</label><select id="national-registration-instance" v-model="selectedNationalRegistrationContestId"><option v-for="contest in nationalContests" :key="contest.id" :value="contest.id">{{ contest.definitionSnapshot.name }} · {{ contest.seasonId }}</option></select></div>
                <div class="form-field"><label for="national-registration-participant">选手</label><select id="national-registration-participant" v-model="selectedParticipantId"><option value="" disabled>选择选手</option><option v-for="person in game.participants.participants" :key="person.id" :value="person.id">{{ person.name }} · {{ participantStageLabel(person.schoolStage) }}</option></select></div>
                <div v-if="selectedNationalEligibility" class="eligibility-explanation"><strong>{{ eligibilityStatusLabel(selectedNationalEligibility.status) }}</strong><span>{{ selectedNationalEligibility.reason }}</span></div>
                <div class="plan-footer"><span>正式 NOI 仅接受省选正式资格；夏令营仅接受省选体验强表现资格。</span><button class="button button-primary" :disabled="!canRegisterForNationalContest" @click="registerParticipantForNationalContest">确认报名</button></div>
              </div>
              <div v-else class="empty-state">尚无 NOI / 夏令营实例。请先在赛事管理中创建两场赛事。</div>
              <div class="participant-result-list">
                <div v-for="registration in nationalRegistrationRoster" :key="registration.registrationId" class="participant-result-row"><strong>{{ registration.participantName }}</strong><span>{{ participantStageLabel(registration.schoolStage) }} · {{ registration.participationType === 'formal' ? '正式报名' : '体验报名' }}</span><small>资格依据：{{ registration.eligibilityEvidenceResultId }}</small><small>报名时间：{{ registration.registeredAt }}</small></div>
                <div v-if="selectedNationalRegistrationContest && !nationalRegistrationRoster.length" class="empty-state">该赛事实例尚无报名记录。</div>
              </div>
            </article>
            <article class="panel">
              <div class="panel-heading"><div><span class="eyebrow">RESULT HISTORY</span><h2>赛事结果记录</h2></div><span class="panel-index">{{ game.participants.results.length }} 条</span></div>
              <div v-if="game.participants.results.length" class="participant-result-list">
                <div v-for="result in [...game.participants.results].reverse()" :key="result.id" class="participant-result-row"><strong>{{ game.participants.participants.find((person) => person.id === result.participantId)?.name ?? result.participantId }}</strong><span>{{ eligibilityTargetLabel(result.competitionStage) }}</span><span>{{ participantStageLabel(result.schoolStageAtTime) }} · {{ result.participationType === 'formal' ? '正式参赛' : '体验参赛' }}</span><small>{{ resultOutcomeLabel(result.outcome) }} · {{ result.seasonStartYear }}—{{ result.seasonStartYear + 1 }}</small></div>
              </div>
              <div v-else class="empty-state">赛事组织确认的结果会保存在这里，作为后续资格判定依据。</div>
            </article>
            <p class="calendar-footnote">资格规则说明：CSP-J 与 CSP-S 独立；CSP-J 复赛后不连接 NOIP。初中生 CSP-S 复赛一等奖可获 NOIP 体验资格，后续体验资格仍需独立结果认定。当前“正式晋级”“表现较好”是赛事结果标记，不代表系统已实现分数线、排名或名额竞争。</p>
          </section>

          <section v-else-if="section === 'contests'" class="view">
            <div class="view-heading"><div><div class="eyebrow">COMPETITION MANAGEMENT</div><h1>赛事管理</h1><p>管理具体赛事的命题、资源、人员安排和赛后结果。</p></div><span class="view-tag">OI SEASON {{ seasonId }}</span></div>
            <article class="panel plan-panel">
              <div class="panel-heading"><div><span class="eyebrow">NATIONAL CONTEST PLANNING</span><h2>NOI 正式赛与夏令营体验赛</h2></div><span class="panel-index">00</span></div>
              <p class="panel-description">两场赛事固定在赛季次年 7 月同期举行，使用同一 NOI 命题项目，但拥有独立报名、需求预测、资源、考点、执行与报告。请分别输入总需求预测。</p>
              <div class="form-grid">
                <div class="form-field">
                  <label>NOI 正式赛 · 需求预测</label><input v-model.number="noiExpectedParticipants" type="number" min="1" max="1000000" step="1" />
                  <label class="sub-label">NOI 波动范围（±人）</label><input v-model.number="noiDemandDeviation" type="number" min="0" max="250000" step="1" />
                  <label class="sub-label">夏令营体验赛 · 需求预测</label><input v-model.number="noiSummerCampExpectedParticipants" type="number" min="1" max="1000000" step="1" />
                  <label class="sub-label">夏令营波动范围（±人）</label><input v-model.number="noiSummerCampDemandDeviation" type="number" min="0" max="250000" step="1" />
                </div>
                <div class="form-field">
                  <label>共用命题团队</label>
                  <div class="check-list"><label v-for="person in game.organization.personnel" :key="person.id" class="check-row"><input v-model="cspTeam" type="checkbox" :value="person.id" /><span>{{ person.name }}</span><small>命题 {{ person.problemSettingSkill }} · 稳定 {{ person.stability }}</small></label></div>
                  <label class="sub-label">命题负责人</label><select v-model="cspLeader"><option v-for="person in game.organization.personnel.filter((item) => cspTeam.includes(item.id))" :key="person.id" :value="person.id">{{ person.name }}</option></select>
                  <label class="sub-label">两场赛事共用的岗位人员</label>
                  <select v-model="cspCoordinator"><option v-for="person in game.organization.personnel" :key="person.id" :value="person.id">赛事协调：{{ person.name }}</option></select>
                  <select v-model="cspJudge"><option v-for="person in game.organization.personnel" :key="person.id" :value="person.id">评测 / 裁判：{{ person.name }}</option></select>
                </div>
              </div>
              <div class="plan-footer"><span>举办时间：{{ formatMonth(noiScheduledAt) }} · 可筹备 {{ noiMonthsAvailable }} 个月</span><button class="button button-primary" :disabled="!canCreateNoiPlans" @click="createNoiPlans">共用命题并创建两场赛事 <span>→</span></button></div>
              <div class="participant-result-list">
                <div v-for="contest in nationalContests" :key="contest.id" class="participant-result-row"><strong>{{ contest.definitionSnapshot.name }}</strong><span>{{ contest.seasonId }} · {{ formatMonth(contest.scheduledAt) }} · {{ contest.status }}</span><small>需求预测：{{ contest.definitionSnapshot.demandRules.expectedParticipants }}（±{{ contest.definitionSnapshot.demandRules.maxDeviation }}）</small><small>{{ contest.resultReportId ? '赛后报告：' + contest.resultReportId : '尚未执行' }}</small><button v-if="contest.resultReportId" class="inline-link" @click="openReport(contest.resultReportId)">查看报告 →</button></div>
                <div v-if="!nationalContests.length" class="empty-state">尚无 NOI 或夏令营赛事实例。</div>
              </div>
            </article>
            <article class="panel plan-panel">
              <div class="panel-heading"><div><span class="eyebrow">CSP-J/S CONTEST PLANNING</span><h2>CSP-J/S 分组赛事筹备</h2></div><span class="panel-index">01</span></div>
              <p class="panel-description">四个阶段分别建立经营实例。初赛共享 9 月赛历节点，复赛共享 10 月节点；需求预测由玩家录入并冻结，不从追踪选手名单推算总人数。</p>
              <div class="form-grid">
                <div class="form-field">
                  <label for="csp-contest-stage">赛事阶段</label>
                  <select id="csp-contest-stage" v-model="selectedCspContestStage">
                    <option value="csp-j-preliminary">CSP-J 初赛</option><option value="csp-j-semifinal">CSP-J 复赛</option>
                    <option value="csp-s-preliminary">CSP-S 初赛</option><option value="csp-s-semifinal">CSP-S 复赛</option>
                  </select>
                  <label class="sub-label" for="csp-demand-expected">总报名需求预测</label>
                  <input id="csp-demand-expected" v-model.number="cspExpectedParticipants" type="number" min="1" max="1000000" step="1" />
                  <label class="sub-label" for="csp-demand-deviation">需求波动范围（±人）</label>
                  <input id="csp-demand-deviation" v-model.number="cspDemandDeviation" type="number" min="0" max="250000" step="1" />
                </div>
                <div class="form-field">
                  <label>命题团队</label>
                  <div class="check-list">
                    <label v-for="person in game.organization.personnel" :key="person.id" class="check-row"><input v-model="cspTeam" type="checkbox" :value="person.id" /><span>{{ person.name }}</span><small>命题 {{ person.problemSettingSkill }} · 稳定 {{ person.stability }}</small></label>
                  </div>
                  <label class="sub-label">命题负责人</label><select v-model="cspLeader"><option v-for="person in game.organization.personnel.filter((item) => cspTeam.includes(item.id))" :key="person.id" :value="person.id">{{ person.name }}</option></select>
                  <label class="sub-label">赛事协调</label><select v-model="cspCoordinator"><option v-for="person in game.organization.personnel" :key="person.id" :value="person.id">{{ person.name }}</option></select>
                  <label class="sub-label">评测 / 裁判</label><select v-model="cspJudge"><option v-for="person in game.organization.personnel" :key="person.id" :value="person.id">{{ person.name }}</option></select>
                </div>
              </div>
              <div class="plan-footer"><span>计划举办：{{ formatMonth(cspPlanScheduledAt) }} · 可筹备 {{ cspPlanMonthsAvailable }} 个月 · 预测 {{ cspExpectedParticipants }} 人（±{{ cspDemandDeviation }}）</span><button class="button button-primary" :disabled="!canCreateCspPlan" @click="createCspPlan">启动命题并创建 CSP 实例 <span>→</span></button></div>
            <article v-if="selectedCspContestProject" class="panel">
              <div class="panel-heading"><div><span class="eyebrow">CSP PROBLEM SETTING</span><h2>{{ selectedCspContestProject.title }}</h2></div><span :class="['state-pill', selectedCspContestProject.status]">{{ selectedCspContestProject.status }}</span></div>
              <div class="project-meta"><span>团队：{{ selectedCspContestProject.teamMemberIds.length }} 人</span><span>计划完成：{{ selectedCspContestProject.dueAt ? formatMonth(selectedCspContestProject.dueAt) : '尚未开始' }}</span><span>赛事：{{ selectedCspContestDefinition?.name }}</span></div>
              <div v-if="selectedCspContestProject.status === 'awaiting-verification'" class="action-callout">
                <div><strong>命题结果已生成，需要质量控制决策。</strong><p>验题可以发现潜在缺陷；跳过验题会保留未处理风险。</p></div>
                <div class="action-buttons"><button class="button button-primary" @click="() => verifySelectedCspProject(true)">执行验题</button><button class="button button-secondary" @click="() => verifySelectedCspProject(false)">跳过验题</button></div>
              </div>
              <div v-if="selectedCspContestProject.result" class="result-grid">
                <div class="result-stat"><span>命题质量</span><strong>{{ selectedCspContestProject.result.qualityScore }}<small>/100</small></strong></div>
                <div class="result-stat"><span>简单题</span><strong>{{ selectedCspContestProject.result.difficultyDistribution.easy }}%</strong></div>
                <div class="result-stat"><span>中等题</span><strong>{{ selectedCspContestProject.result.difficultyDistribution.medium }}%</strong></div>
                <div class="result-stat"><span>困难题</span><strong>{{ selectedCspContestProject.result.difficultyDistribution.hard }}%</strong></div>
              </div>
              <div v-if="selectedCspContestProject.status === 'awaiting-corrections'" class="action-callout">
                <div><strong>验题发现 {{ selectedCspContestProject.result?.defects.filter((defect) => defect.status === 'discovered').length }} 项缺陷。</strong><p>完成修正后，赛事才能进入执行阶段。</p></div>
                <button class="button button-primary" @click="correctSelectedCspProject">修正已发现缺陷</button>
              </div>
              <div v-if="selectedCspContestProject.status === 'ready'" class="success-line"><span>✓</span> 命题已就绪，赛事计划于 {{ selectedCspContest ? formatMonth(selectedCspContest.scheduledAt) : '预定月份' }} 执行。</div>
            </article>
              <div class="participant-result-list">
                <div v-for="contest in cspContests" :key="contest.id" class="participant-result-row">
                  <strong>{{ contest.definitionSnapshot.name }}</strong>
                  <span>{{ contest.seasonId }} · {{ formatMonth(contest.scheduledAt) }} · {{ contest.status }}</span>
                  <small>需求预测：{{ contest.definitionSnapshot.demandRules.expectedParticipants }}（±{{ contest.definitionSnapshot.demandRules.maxDeviation }}）</small>
                  <small>{{ contest.resultReportId ? '已生成赛后报告：' + contest.resultReportId : '尚未执行' }}</small><button v-if="contest.resultReportId" class="inline-link" @click="openReport(contest.resultReportId)">查看报告 →</button>
                </div>
                <div v-if="!cspContests.length" class="empty-state">尚无 CSP-J/S 经营实例。创建实例后，才能开放对应阶段的选手报名。</div>
              </div>
            </article>
            
            <article class="panel plan-panel">
              <div class="panel-heading"><div><span class="eyebrow">PROVINCIAL SELECTION</span><h2>省选分省筹备</h2></div><span class="panel-index">03</span></div>
              <p class="panel-description">每个省份独立建立省选实例，固定安排在对应 OI 赛季次年 3 月。总需求由玩家输入，选手追踪名单不替代总报名规模。</p>
              <div class="form-grid">
                <div class="form-field">
                  <label for="provincial-province">省级组织</label>
                  <select id="provincial-province" v-model="selectedProvincialProvinceId">
                    <option value="" disabled>选择省级组织</option>
                    <option v-for="province in activeProvinces" :key="province.id" :value="province.id">{{ province.name }} · {{ province.commissionerName }}</option>
                  </select>
                  <label class="sub-label" for="provincial-demand-expected">总报名需求预测</label>
                  <input id="provincial-demand-expected" v-model.number="provincialExpectedParticipants" type="number" min="1" max="1000000" step="1" />
                  <label class="sub-label" for="provincial-demand-deviation">需求波动范围（±人）</label>
                  <input id="provincial-demand-deviation" v-model.number="provincialDemandDeviation" type="number" min="0" max="250000" step="1" />
                </div>
                <div class="form-field">
                  <label>命题团队</label>
                  <div class="check-list">
                    <label v-for="person in game.organization.personnel" :key="person.id" class="check-row"><input v-model="cspTeam" type="checkbox" :value="person.id" /><span>{{ person.name }}</span><small>命题 {{ person.problemSettingSkill }} · 稳定 {{ person.stability }}</small></label>
                  </div>
                  <label class="sub-label">命题负责人</label><select v-model="cspLeader"><option v-for="person in game.organization.personnel.filter((item) => cspTeam.includes(item.id))" :key="person.id" :value="person.id">{{ person.name }}</option></select>
                  <label class="sub-label">赛事协调</label><select v-model="cspCoordinator"><option v-for="person in game.organization.personnel" :key="person.id" :value="person.id">{{ person.name }}</option></select>
                  <label class="sub-label">评测 / 裁判</label><select v-model="cspJudge"><option v-for="person in game.organization.personnel" :key="person.id" :value="person.id">{{ person.name }}</option></select>
                </div>
              </div>
              <div class="plan-footer">
                <span>计划举办：{{ formatMonth(provincialScheduledAt) }} · 可筹备 {{ provincialMonthsAvailable }} 个月 · 预测 {{ provincialExpectedParticipants }} 人（±{{ provincialDemandDeviation }}）</span>
                <button class="button button-primary" :disabled="!canCreateProvincialPlan" @click="createProvincialSelectionPlan">启动省选命题并创建实例 <span>→</span></button>
              </div>
              <div v-if="selectedProvincialContest" class="project-meta">
                <span>{{ selectedProvincialContest.definitionSnapshot.name }}</span>
                <span>{{ selectedProvincialContest.status }}</span>
                <span>{{ selectedProvincialContest.resultReportId ? '已生成赛后报告' : '等待赛事执行' }}</span>
              </div>
              <div v-if="selectedProvincialProject" class="action-callout">
                <div><strong>命题项目：{{ selectedProvincialProject.status }}</strong><p>命题完成后按现有流程验题或修正缺陷。</p></div>
                <div class="action-buttons">
                  <button v-if="selectedProvincialProject.status === 'awaiting-verification'" class="button button-primary" @click="verifyProject(true, selectedProvincialProject.id)">执行验题</button>
                  <button v-if="selectedProvincialProject.status === 'awaiting-verification'" class="button button-secondary" @click="verifyProject(false, selectedProvincialProject.id)">跳过验题</button>
                  <button v-if="selectedProvincialProject.status === 'awaiting-corrections'" class="button button-primary" @click="correctDiscoveredDefects(selectedProvincialProject.id)">修正已发现缺陷</button>
                </div>
              </div>
            </article>
<article v-if="canStartNoip" class="panel plan-panel">
              <div class="panel-heading"><div><span class="eyebrow">NEW CONTEST PLAN</span><h2>创建 {{ noipPlanSeasonStartYear }} 赛季 NOIP 筹备方案</h2></div><span class="panel-index">01</span></div>
              <p class="panel-description">赛事固定安排在 11 月。命题工作需要提前一个月启动，完成后再进行验题和赛事执行。</p>
              <div class="form-grid">
                <div class="form-field"><label>命题团队</label><div class="check-list">
                  <label v-for="person in game.organization.personnel" :key="person.id" class="check-row"><input v-model="selectedTeam" type="checkbox" :value="person.id" /><span>{{ person.name }}</span><small>命题 {{ person.problemSettingSkill }} · 稳定 {{ person.stability }}</small></label>
                </div></div>
                <div class="form-field"><label>命题负责人</label><select v-model="selectedLeader"><option v-for="person in game.organization.personnel.filter((item) => selectedTeam.includes(item.id))" :key="person.id" :value="person.id">{{ person.name }}</option></select>
                  <label class="sub-label">赛事协调</label><select v-model="coordinatorId"><option v-for="person in game.organization.personnel" :key="person.id" :value="person.id">{{ person.name }}</option></select>
                  <label class="sub-label">评测 / 裁判</label><select v-model="judgeId"><option v-for="person in game.organization.personnel" :key="person.id" :value="person.id">{{ person.name }}</option></select>
                </div>
              </div>
              <div class="plan-footer"><span>自动预留：考务人员 2 · 评测设备 1 · 竞赛场地 1</span><button class="button button-primary" @click="createNoipPlan">启动命题并创建赛事 <span>→</span></button></div>
            </article>

            <article v-if="currentProject" class="panel">
              <div class="panel-heading"><div><span class="eyebrow">PROBLEM SETTING</span><h2>{{ currentProject.title }}</h2></div><span :class="['state-pill', currentProject.status]">{{ currentProject.status }}</span></div>
              <div class="project-meta"><span>团队：{{ currentProject.teamMemberIds.length }} 人</span><span>负责人：{{ currentProjectLeaderName }}</span><span>计划完成：{{ currentProject.dueAt ? formatMonth(currentProject.dueAt) : '尚未开始' }}</span></div>
              <div v-if="currentProject.status === 'awaiting-verification'" class="action-callout">
                <div><strong>命题结果已生成，需要质量控制决策。</strong><p>验题可以发现潜在缺陷；跳过验题会保留未处理风险。</p></div>
                <div class="action-buttons"><button class="button button-primary" @click="verifyProject(true)">执行验题</button><button class="button button-secondary" @click="verifyProject(false)">跳过验题</button></div>
              </div>
              <div v-if="currentProject.result" class="result-grid">
                <div class="result-stat"><span>命题质量</span><strong>{{ currentProject.result.qualityScore }}<small>/100</small></strong></div>
                <div class="result-stat"><span>简单题</span><strong>{{ currentProject.result.difficultyDistribution.easy }}%</strong></div>
                <div class="result-stat"><span>中等题</span><strong>{{ currentProject.result.difficultyDistribution.medium }}%</strong></div>
                <div class="result-stat"><span>困难题</span><strong>{{ currentProject.result.difficultyDistribution.hard }}%</strong></div>
              </div>
              <div v-if="currentProject.status === 'awaiting-corrections'" class="action-callout">
                <div><strong>验题发现 {{ currentProject.result?.defects.filter((d) => d.status === 'discovered').length }} 项缺陷。</strong><p>完成修正后，命题项目才能进入正式赛事。</p></div>
                <button class="button button-primary" @click="() => correctDiscoveredDefects()">修正已发现缺陷</button>
              </div>
              <div v-if="currentProject.result?.defects.length" class="defect-list">
                <div v-for="defect in currentProject.result.defects" :key="defect.id"><span>{{ defect.type }}</span><strong>{{ defect.severity }}</strong><small>{{ defect.status }}</small></div>
              </div>
              <div v-if="currentProject.status === 'ready'" class="success-line"><span>✓</span> 命题已就绪，赛事将在 {{ currentContest ? formatMonth(currentContest.scheduledAt) : '预定月份' }} 执行。</div>
            </article>

            <article v-if="currentContest" class="panel">
              <div class="panel-heading"><div><span class="eyebrow">CONTEST INSTANCE</span><h2>{{ currentContest.definitionSnapshot.name }}</h2></div><span :class="['state-pill', currentContest.status]">{{ currentContest.status }}</span></div>
              <div class="project-meta"><span>赛季：{{ currentContest.seasonId }}</span><span>举办月份：{{ formatMonth(currentContest.scheduledAt) }}</span><span>赛事编号：{{ currentContest.id }}</span></div>
              <div class="resource-checks">
                <div v-for="requirement in currentContestResourceCoverage" :key="requirement.kind"><span>{{ resourceLabel[requirement.kind] }}</span><strong>{{ requirement.reservedUnits }} / {{ requirement.units }}</strong><small>已预留 / 需求</small></div>
              </div>
              <div class="staffing-list"><div v-for="assignment in currentContestStaffing" :key="`${assignment.personnelId}-${assignment.role}-${assignment.examSiteId ?? 'global'}`"><strong>{{ assignment.personnelName }}</strong><span>{{ assignment.roleLabel }} · {{ assignment.siteName }}</span><small>{{ assignment.units }} 服务单位</small></div></div>
              <div v-if="currentReport" class="success-line"><span>✓</span> 赛事报告已生成：{{ currentReport.performance.status }}。<button class="inline-link" @click="openReport(currentReport.id)">查看赛后报告 →</button></div>
              <div v-else class="waiting-line">等待命题就绪并推进至 {{ formatMonth(currentContest.scheduledAt) }} 执行。</div>
            </article>

            <article v-if="!canStartNoip && !currentProject && !currentContest" class="panel empty-panel"><div class="empty-icon">—</div><h2>当前规划周期尚无 NOIP 筹备计划</h2><p>NOIP 固定在每年 11 月。命题需要提前安排；若本年度窗口已过，可在下一年度重新规划。</p></article>
          </section>

          <RegionalManagement v-else-if="section === 'regions' && game" :game="game" @commit="commit" @open-report="openReport" />

          <section v-else-if="section === 'people'" class="view">
            <div class="view-heading"><div><div class="eyebrow">ORGANIZATION & RESOURCES</div><h1>人员与资源</h1><p>维护组织成员的岗位资格、服务容量，以及赛事所需的基础资源池。</p></div></div>
            <div class="people-grid">
              <article v-for="person in game.organization.personnel" :key="person.id" class="panel person-card">
                <div class="person-heading"><div class="avatar">{{ person.name.slice(0, 1) }}</div><div><h2>{{ person.name }}</h2><span>命题能力 {{ person.problemSettingSkill }} · 稳定性 {{ person.stability }}</span></div></div>
                <div class="capacity-control"><label>月度赛事服务容量</label><div><input v-model.number="personnelCapacityDraft[person.id]" type="number" min="0" max="100" @change="savePersonnelCapacity(person.id)" /><span>单位</span></div></div>
                <div class="role-editor"><label>岗位资格</label><label v-for="role in roleOptions" :key="role.value" class="role-check"><input type="checkbox" :checked="game.organization.personnelContestRoleProfiles.find((p) => p.personnelId === person.id)?.roles.includes(role.value) ?? false" @change="togglePersonnelRole(person.id, role.value, ($event.target as HTMLInputElement).checked)" /><span>{{ role.label }}</span></label></div>
              </article>
            </div>
            <article class="panel">
              <div class="panel-heading"><div><span class="eyebrow">RESOURCE POOLS</span><h2>基础资源池</h2></div><span class="panel-index">02</span></div>
              <div class="pool-list">
                <div v-for="pool in game.resources.pools" :key="pool.id" class="pool-row">
                  <div class="pool-symbol">{{ pool.kind === 'personnel' ? 'P' : pool.kind === 'equipment' ? 'E' : 'V' }}</div>
                  <div class="pool-info"><strong>{{ pool.name }}</strong><span>{{ resourceLabel[pool.kind] }} · {{ pool.capacityUnits }} 单位容量</span></div>
                  <label class="rate-control"><span>月维护费 / 单位</span><div><input v-model.number="maintenanceDraft[pool.id]" type="number" min="0" step="100" @change="saveMaintenanceRate(pool.id)" /><small>¥</small></div></label>
                </div>
              </div>
              <p class="panel-footnote">人员服务费用按赛事排班单位核算；人员资源池仅提供容量保障，不重复收费。设备与场地维护费率当前为 0，可在此调整。</p>
            </article>
          </section>

          <section v-else-if="section === 'finance'" class="view">
            <div class="view-heading"><div><div class="eyebrow">FINANCIAL OPERATIONS</div><h1>财务经营</h1><p>所有余额均由财务流水推导。赛事收入需要在实际发生后录入，不自动估算。</p></div></div>
            <div class="finance-summary">
              <article class="metric-card"><span>当前余额</span><strong>{{ formatMoney(currentBalance) }}</strong><small>包含期初资金与全部现金流水</small></article>
              <article class="metric-card"><span>赛事结算</span><strong>{{ game.finance.transactions.filter((t) => 'kind' in t && t.kind === 'contest-settlement').length }}</strong><small>已结算赛事数量</small></article>
              <article class="metric-card"><span>维护支出</span><strong>{{ formatMoney(game.finance.transactions.filter((t) => 'kind' in t && t.kind === 'resource-maintenance').reduce((sum, t) => sum + t.amount, 0)) }}</strong><small>资源池月度维护累计</small></article>
            </div>
            <article v-if="currentReport && currentFeedback?.finance.contestSettlement.status === 'unsettled'" class="panel settlement-panel">
              <div class="panel-heading"><div><span class="eyebrow">PENDING SETTLEMENT</span><h2>结算 {{ currentContest?.definitionSnapshot.name }}</h2></div><span class="state-pill pending">待结算</span></div>
              <div class="settlement-breakdown"><div><span>资源运营成本核算</span><strong>{{ formatMoney(currentReport.resourceUsage?.costBreakdown.total ?? 0) }}</strong></div><div><span>赛事收入</span><strong>由玩家录入实际收入</strong></div><div><span>净现金流</span><strong>结算后计算</strong></div></div>
              <label class="field-label">实际赛事收入</label><div class="money-input"><span>¥</span><input v-model.number="revenueInput" type="number" min="0" step="1000" placeholder="录入实际收入" /></div>
              <button class="button button-primary" @click="settleContest(currentReport.id, revenueInput)">确认赛事结算</button>
            </article>
            <article v-if="currentFeedback" class="panel">
              <div class="panel-heading"><div><span class="eyebrow">BUSINESS FEEDBACK</span><h2>赛事经营反馈</h2></div><span class="panel-index">02</span></div>
              <div class="signal-list"><div v-for="signal in currentFeedback.signals" :key="signal.code" :class="['signal-row', signal.kind]"><span>{{ signal.kind === 'strength' ? '+' : signal.kind === 'bottleneck' ? '!' : 'i' }}</span><div><strong>{{ signal.title }}</strong><p>{{ signal.detail }}</p></div></div></div>
            </article>
            <article class="panel">
              <div class="panel-heading"><div><span class="eyebrow">LEDGER</span><h2>财务流水</h2></div><span class="panel-index">03</span></div>
              <div v-if="game.finance.transactions.length" class="ledger-list">
                <div v-for="transaction in [...game.finance.transactions].reverse()" :key="transaction.id">
                  <div><strong>{{ 'kind' in transaction ? transaction.kind === 'contest-settlement' ? '赛事结算' : '资源维护' : transaction.direction === 'inflow' ? '合作收入' : '合作支出' }}</strong><small>{{ transaction.occurredAt }}</small></div>
                  <strong :class="['ledger-amount', 'kind' in transaction && transaction.kind === 'contest-settlement' ? (transaction.revenue - transaction.directCosts >= 0 ? 'positive' : 'negative') : '']">{{ 'kind' in transaction && transaction.kind === 'contest-settlement' ? formatMoney(transaction.revenue - transaction.directCosts) : 'kind' in transaction ? `-${formatMoney(transaction.amount)}` : `${transaction.direction === 'inflow' ? '+' : '-'}${formatMoney(transaction.amount)}` }}</strong>
                </div>
              </div>
              <div v-else class="empty-state">尚无财务流水。</div>
            </article>
          </section>

          <section v-else-if="section === 'events'" class="view">
            <div class="view-heading">
              <div><div class="eyebrow">EVENTS / INBOX</div><h1>事件中心</h1><p>集中查看经营通知、风险预警、重大决策与历史记录。</p></div>
              <button class="button button-secondary" @click="returnToWorkSection">返回上一个工作区</button>
            </div>
            <div class="metric-grid">
              <article class="metric-card"><span>待处理事件</span><strong>{{ eventSnapshot?.pending.length ?? 0 }}</strong><small>尚未完成处理的事件</small></article>
              <article class="metric-card"><span>未读事件</span><strong>{{ eventSnapshot?.unreadCount ?? 0 }}</strong><small>需要查看的新消息</small></article>
              <article class="metric-card"><span>风险预警</span><strong>{{ eventSnapshot?.warningCount ?? 0 }}</strong><small>待关注的经营问题</small></article>
              <article class="metric-card"><span>重要事件</span><strong>{{ eventSnapshot?.criticalCount ?? 0 }}</strong><small>高优先级待处理事项</small></article>
            </div>
            <div class="event-center-layout">
              <article class="panel">
                <div class="panel-heading"><div><span class="eyebrow">INBOX</span><h2>待处理</h2></div><span class="panel-index">{{ eventSnapshot?.pending.length ?? 0 }}</span></div>
                <div v-if="eventSnapshot?.pending.length" class="event-list">
                  <article v-for="event in eventSnapshot.pending" :key="event.id" class="event-card">
                    <div class="event-card-top">
                      <span :class="['event-category', 'event-' + event.category]">{{ getEventCategoryLabel(event.category) }}</span>
                      <span class="event-date">{{ formatMonth(event.gameTime) }}</span>
                    </div>
                    <h3>{{ event.title }}</h3>
                    <p>{{ event.summary }}</p>
                    <details class="event-details"><summary>查看详情</summary><p>{{ event.details }}</p></details>
                    <div class="event-actions">
                      <button v-if="!event.isRead" class="button button-secondary" @click="markEventRead(event.id)">标记已读</button>
                      <button v-for="choice in event.choices" :key="choice.id" class="button button-secondary" :disabled="event.status === 'active' && game.timeline.phase !== 'awaiting-decision'" @click="resolveEventFromCenter(event.id, choice.id)">{{ choice.label }}</button>
                    </div>
                  </article>
                </div>
                <div v-else class="empty-state">当前没有待处理事件。经营系统产生的新消息会自动进入这里。</div>
              </article>
              <article class="panel">
                <div class="panel-heading"><div><span class="eyebrow">EVENT HISTORY</span><h2>处理记录</h2></div><span class="panel-index">{{ eventSnapshot?.history.length ?? 0 }}</span></div>
                <div v-if="eventSnapshot?.history.length" class="event-history">
                  <div v-for="event in eventSnapshot.history" :key="event.id" class="event-history-row">
                    <div><strong>{{ event.title }}</strong><small>{{ formatMonth(event.gameTime) }} · {{ event.status === 'archived' ? '已归档' : '已处理' }}</small></div>
                    <button v-if="event.status === 'resolved'" class="text-button" @click="archiveEvent(event.id)">归档</button>
                  </div>
                </div>
                <div v-else class="empty-state">事件处理后会保留在历史记录中。</div>
              </article>
            </div>
          </section>

          <section v-else class="view">
            <div class="view-heading"><div><div class="eyebrow">HISTORY & POSTMORTEM</div><h1>历史档案</h1><p>按赛事回看质量、执行、资源、人员与经营结果。</p></div></div>
            <div v-if="reportHistory.length" class="archive-layout">
              <div class="archive-list">
                <button v-for="item in reportHistory" :key="item.reportId" :class="['archive-item', { active: selectedReportId === item.reportId }]" @click="selectedReportId = item.reportId">
                  <span>{{ item.contestName }}</span><strong>{{ formatMonth(item.longTermImpacts.length ? (game.contests.reports.find((r) => r.id === item.reportId)?.performance.completedAt ?? game.time) : (game.contests.reports.find((r) => r.id === item.reportId)?.performance.completedAt ?? game.time)) }}</strong><small>{{ item.outcome }} · {{ item.reportId }}</small>
                </button>
              </div>
              <article v-if="selectedFeedback && selectedReport" class="panel archive-detail">
                <div class="panel-heading"><div><span class="eyebrow">POSTMORTEM REPORT</span><h2>{{ selectedFeedback.contestName }}</h2></div><span :class="['state-pill', selectedFeedback.outcome]">{{ selectedFeedback.outcome }}</span></div>
                <p class="panel-description">{{ selectedReport.qualityAssessment?.overview ?? '本场赛事未形成可评价的命题结果。' }}</p>
                <div v-if="selectedFeedback.quality" class="quality-list"><div v-for="dimension in selectedFeedback.quality.dimensions" :key="dimension.id"><span>{{ dimension.label }}</span><strong>{{ evidenceText(dimension.evidence) }}</strong></div></div>
                <div class="report-facts">
                  <div><span>预期报名</span><strong>{{ selectedFeedback.participation.expected }}</strong></div>
                  <div><span>实际报名</span><strong>{{ selectedFeedback.participation.actual ?? '—' }}</strong></div>
                  <div><span>资源成本</span><strong>{{ formatMoney(selectedReport.resourceUsage?.costBreakdown.total ?? 0) }}</strong></div>
                  <div><span>净现金流</span><strong>{{ selectedFeedback.finance.contestSettlement.netCashFlow === null ? '待结算' : formatMoney(selectedFeedback.finance.contestSettlement.netCashFlow) }}</strong></div>
                </div>
                <div class="signal-list"><div v-for="signal in selectedFeedback.signals" :key="signal.code" :class="['signal-row', signal.kind]"><span>{{ signal.kind === 'strength' ? '+' : signal.kind === 'bottleneck' ? '!' : 'i' }}</span><div><strong>{{ signal.title }}</strong><p>{{ signal.detail }}</p></div></div></div>
                <div class="report-notes"><h3>报告记录</h3><p v-for="(note, index) in selectedReport.notes" :key="index">{{ note.text }}</p></div>
              </article>
            </div>
            <div v-else class="panel empty-panel"><div class="empty-icon">⌁</div><h2>尚无赛事历史</h2><p>完成第一场赛事后，赛后报告和经营反馈会自动归档到这里。</p><button class="inline-link" @click="navigateToSection('contests')">前往赛事管理 →</button></div>
          </section>

          <footer class="main-footer"><span>OI ASSOCIATION SIMULATOR · OFFLINE FIRST</span><span>CORE SAVE SCHEMA V33</span></footer>
        </section>
      </div>
      <HelpCenter v-if="showHelpCenter" @close="showHelpCenter = false" @navigate="navigateToSection" />
    </template>
  </main>
</template>
