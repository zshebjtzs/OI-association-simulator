<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { GameState } from '../core/domain/game-state';
import { executeRegionalCommand } from '../core/application/commands/regional-command';
import { executeContestCommand } from '../core/application/commands/contest-command';
import { executeResourceCommand } from '../core/application/commands/resource-command';
import { getContestSitePlan } from '../core/domain/resources/regional-engine';
import { getResourcePoolCapacity } from '../core/domain/resources/capacity';
import { getExamSiteHostingHistory, getRegionalNetworkOverview } from '../core/application/queries/regional-query';
import type { ProvincialOrganization, RegionalContestStage } from '../core/domain/resources/regional-types';
import type { ContestPersonnelRole } from '../core/domain/organization/types';

const props = defineProps<{ game: GameState }>();
const emit = defineEmits<{ commit: [state: GameState, message: string]; 'open-report': [reportId: string] }>();

const provinceId = ref('');
const provinceName = ref('');
const commissionerName = ref('');
const siteId = ref('');
const siteProvinceId = ref('');
const cityId = ref('');
const cityName = ref('');
const hostSchoolName = ref('');
const supportedStages = ref<RegionalContestStage[]>(['csp-preliminary']);
const operationalCapacity = ref(100);
const networkReliability = ref(90);
const equipmentReliability = ref(90);
const selectedContestId = ref('');
const selectedSiteId = ref('');
const allocatedCapacity = ref(100);
const expectedParticipants = ref(80);
const assignmentRole = ref<'primary' | 'additional'>('primary');
const requiredStaffingUnits = ref(1);
const requiredEquipmentUnits = ref(0);
const requiredVenueUnits = ref(0);
const selectedResourceSiteId = ref('');
const selectedResourcePoolId = ref('');
const resourceAllocationUnits = ref(1);
const selectedReservationSiteId = ref('');
const selectedReservationPoolId = ref('');
const resourceReservationUnits = ref(1);
const selectedStaffingSiteId = ref('');
const selectedStaffingPersonnelId = ref('');
const selectedStaffingRole = ref<ContestPersonnelRole>('judge');
const staffingUnits = ref(1);
const provinceDrafts = ref<Record<string, { name: string; commissionerName: string }>>({});
const operationDrafts = ref<Record<string, { condition: 'unassessed' | 'ready' | 'restricted' | 'suspended'; availableCapacity: number; staffingReadiness: 'unknown' | 'adequate' | 'shortfall'; note: string }>>({});
const feedback = ref('');
const error = ref(false);

const staffingRoles: readonly { value: ContestPersonnelRole; label: string }[] = [
  { value: 'event-coordinator', label: '赛事协调' },
  { value: 'judge', label: '裁判' },
  { value: 'technical-support', label: '技术支持' },
  { value: 'venue-support', label: '场地保障' },
];
const stages: readonly { value: RegionalContestStage; label: string }[] = [
  { value: 'csp-preliminary', label: 'CSP-J/S 初赛' },
  { value: 'csp-semifinal', label: 'CSP-J/S 复赛' },
  { value: 'noip', label: 'NOIP' },
  { value: 'provincial-selection', label: '省选' },
  { value: 'noi', label: 'NOI 正式赛' },
  { value: 'noi-summer-camp', label: 'NOI 夏令营体验赛' },
];
const plannedContests = computed(() => props.game.contests.instances.filter((item) => item.status === 'planned' && (['noip', 'noi', 'noi-summer-camp', 'csp-j-preliminary', 'csp-s-preliminary', 'csp-j-semifinal', 'csp-s-semifinal'].includes(item.definitionId) || item.definitionId.startsWith('provincial-selection-'))));
const selectedContest = computed(() => plannedContests.value.find((item) => item.id === selectedContestId.value) ?? plannedContests.value[0] ?? null);
watch(plannedContests, (items) => { if (!items.some((item) => item.id === selectedContestId.value)) selectedContestId.value = items[0]?.id ?? ''; }, { immediate: true });
watch(selectedContest, (contest) => { expectedParticipants.value = contest?.definitionSnapshot.demandRules.expectedParticipants ?? 0; }, { immediate: true });
const availableSites = computed(() => {
  const definitionId = selectedContest.value?.definitionId ?? '';
  const stage: RegionalContestStage = definitionId === 'noip' ? 'noip' :
    definitionId === 'noi' ? 'noi' : definitionId === 'noi-summer-camp' ? 'noi-summer-camp' :
    definitionId.startsWith('provincial-selection-') ? 'provincial-selection' :
      definitionId.endsWith('preliminary') ? 'csp-preliminary' : 'csp-semifinal';
  const requiredProvinceId = definitionId.startsWith('provincial-selection-')
    ? definitionId.slice('provincial-selection-'.length)
    : null;
  return props.game.resources.regional.examSites.filter((site) => {
    const operations = props.game.resources.regional.siteOperations.find((item) => item.siteId === site.id);
    const partnership = props.game.resources.regional.partnerships.find((item) => item.siteId === site.id);
    return site.status === 'active' && site.supportedStages.includes(stage) &&
      operations?.condition !== 'suspended' && operations?.staffingReadiness !== 'shortfall' &&
      partnership?.status !== 'paused' &&
      (requiredProvinceId === null || site.provinceId === requiredProvinceId);
  });
});
watch(availableSites, (items) => { if (!items.some((item) => item.id === selectedSiteId.value)) selectedSiteId.value = items[0]?.id ?? ''; }, { immediate: true });
const networkOverview = computed(() => getRegionalNetworkOverview(props.game));
const siteHostingHistories = computed(() => new Map(
  props.game.resources.regional.examSites.map((site) => [site.id, getExamSiteHostingHistory(props.game, site.id)] as const),
));
function getSiteHostingHistory(examSiteId: string) {
  return siteHostingHistories.value.get(examSiteId);
}
const assignmentRows = computed(() => networkOverview.value.assignments);
const physicalResourcePools = computed(() => props.game.resources.pools.filter((pool) => pool.kind === 'equipment' || pool.kind === 'venue'));
const siteResourceRows = computed(() => networkOverview.value.siteResources);
const resourcePoolSummaries = computed(() => physicalResourcePools.value.map((pool) => {
  const currentCapacity = getResourcePoolCapacity(props.game.resources, pool.id, props.game.time) ?? 0;
  const allocatedUnits = props.game.resources.siteAllocations.filter((item) => item.resourcePoolId === pool.id).reduce((sum, item) => sum + item.units, 0);
  const globalReservedUnits = props.game.resources.reservations.filter((item) => item.resourcePoolId === pool.id && item.examSiteId === null && item.status !== 'released' && props.game.contests.instances.find((contest) => contest.id === item.contestInstanceId)?.scheduledAt.year === props.game.time.year && props.game.contests.instances.find((contest) => contest.id === item.contestInstanceId)?.scheduledAt.month === props.game.time.month).reduce((sum, item) => sum + item.units, 0);
  const siteReservedUnits = props.game.resources.reservations.filter((item) => item.resourcePoolId === pool.id && item.examSiteId !== null && item.status !== 'released' && props.game.contests.instances.find((contest) => contest.id === item.contestInstanceId)?.scheduledAt.year === props.game.time.year && props.game.contests.instances.find((contest) => contest.id === item.contestInstanceId)?.scheduledAt.month === props.game.time.month).reduce((sum, item) => sum + item.units, 0);
  return { ...pool, currentCapacity, allocatedUnits, publicUnits: Math.max(0, currentCapacity - allocatedUnits), globalReservedUnits, siteReservedUnits };
}));
const currentMaintenance = computed(() => networkOverview.value.currentMaintenance);
watch(physicalResourcePools, (items) => { if (!items.some((item) => item.id === selectedResourcePoolId.value)) selectedResourcePoolId.value = items[0]?.id ?? ''; if (!items.some((item) => item.id === selectedReservationPoolId.value)) selectedReservationPoolId.value = items[0]?.id ?? ''; }, { immediate: true });
watch(() => props.game.resources.regional.examSites, (items) => { if (!items.some((item) => item.id === selectedResourceSiteId.value)) selectedResourceSiteId.value = items[0]?.id ?? ''; }, { immediate: true });
const plan = computed(() => selectedContest.value ? getContestSitePlan(props.game, selectedContest.value.id) : null);
const selectedContestSiteAssignments = computed(() => selectedContest.value
  ? props.game.resources.regional.contestAssignments.filter((item) => item.contestInstanceId === selectedContest.value?.id)
  : []);
watch(selectedContestSiteAssignments, (items) => {
  if (!items.some((item) => item.examSiteId === selectedStaffingSiteId.value)) selectedStaffingSiteId.value = items[0]?.examSiteId ?? '';
  if (!items.some((item) => item.examSiteId === selectedReservationSiteId.value)) selectedReservationSiteId.value = items[0]?.examSiteId ?? '';
}, { immediate: true });
const selectedContestResourceReservations = computed(() => selectedContest.value
  ? props.game.resources.reservations.filter((item) => item.contestInstanceId === selectedContest.value?.id && item.examSiteId !== null)
  : []);
const selectedContestStaffing = computed(() => selectedContest.value?.staffingAssignments.map((assignment) => ({
  ...assignment,
  personnelName: props.game.organization.personnel.find((person) => person.id === assignment.personnelId)?.name ?? '未知成员',
  roleLabel: staffingRoles.find((role) => role.value === assignment.role)?.label ?? assignment.role,
  siteName: assignment.examSiteId === null ? '赛事统筹' : props.game.resources.regional.examSites.find((site) => site.id === assignment.examSiteId)?.hostSchoolName ?? assignment.examSiteId,
})) ?? []);
const formatStage = (stage: RegionalContestStage) => stages.find((item) => item.value === stage)?.label ?? stage;

function commitCommand(command: unknown, successMessage: string): void {
  const result = executeRegionalCommand(props.game, command);
  if (!result.ok) {
    feedback.value = result.error.message;
    error.value = true;
    return;
  }
  feedback.value = successMessage;
  error.value = false;
  emit('commit', result.value, successMessage);
}

function getProvinceDraft(province: ProvincialOrganization): { name: string; commissionerName: string } {
  if (!provinceDrafts.value[province.id]) {
    provinceDrafts.value[province.id] = { name: province.name, commissionerName: province.commissionerName };
  }
  return provinceDrafts.value[province.id]!;
}

function saveProvince(province: ProvincialOrganization): void {
  const draft = getProvinceDraft(province);
  commitCommand({
    type: 'regional.update-province', provinceId: province.id, name: draft.name,
    commissionerName: draft.commissionerName, status: province.status,
    occurredAt: new Date().toISOString(),
  }, '省级组织资料已更新。');
}

function toggleProvince(province: ProvincialOrganization): void {
  commitCommand({
    type: 'regional.update-province', provinceId: province.id, name: province.name,
    commissionerName: province.commissionerName,
    status: province.status === 'active' ? 'inactive' : 'active',
    occurredAt: new Date().toISOString(),
  }, province.status === 'active' ? '省级组织已停用。' : '省级组织已恢复。');
}

function createProvince(): void {
  commitCommand({
    type: 'regional.create-province', id: provinceId.value, name: provinceName.value,
    commissionerName: commissionerName.value, occurredAt: new Date().toISOString(),
  }, '省级组织已建立。');
  if (!error.value) { provinceId.value = ''; provinceName.value = ''; commissionerName.value = ''; }
}

function createSite(): void {
  commitCommand({
    type: 'regional.create-site', id: siteId.value, provinceId: siteProvinceId.value,
    cityId: cityId.value, cityName: cityName.value, hostSchoolName: hostSchoolName.value,
    supportedStages: supportedStages.value, operationalCapacity: operationalCapacity.value,
    networkReliability: networkReliability.value, equipmentReliability: equipmentReliability.value,
    occurredAt: new Date().toISOString(),
  }, '考点档案已建立。');
  if (!error.value) { siteId.value = ''; cityId.value = ''; cityName.value = ''; hostSchoolName.value = ''; }
}

function assignSite(): void {
  if (!selectedContest.value) return;
  commitCommand({
    type: 'regional.assign-site', assignmentId: `site-assignment:${selectedContest.value.id}:${selectedSiteId.value}`,
    contestInstanceId: selectedContest.value.id, examSiteId: selectedSiteId.value,
    expectedParticipants: expectedParticipants.value, allocatedCapacity: allocatedCapacity.value,
    requiredStaffingUnits: requiredStaffingUnits.value, requiredEquipmentUnits: requiredEquipmentUnits.value,
    requiredVenueUnits: requiredVenueUnits.value, role: assignmentRole.value,
    occurredAt: new Date().toISOString(),
  }, '考点已分配至赛事。');
}

function saveSiteResourceAllocation(): void {
  if (!selectedResourceSiteId.value || !selectedResourcePoolId.value) return;
  const result = executeResourceCommand(props.game, {
    type: 'resource.set-site-allocation', resourcePoolId: selectedResourcePoolId.value,
    examSiteId: selectedResourceSiteId.value, units: resourceAllocationUnits.value,
    occurredAt: new Date().toISOString(),
  });
  if (!result.ok) { feedback.value = result.error.message; error.value = true; return; }
  feedback.value = resourceAllocationUnits.value === 0 ? '考点资源分配已解除。' : '考点资源分配已更新。';
  error.value = false;
  emit('commit', result.value, feedback.value);
}

function reserveSiteResource(): void {
  if (!selectedContest.value || !selectedReservationSiteId.value || !selectedReservationPoolId.value) return;
  const pool = physicalResourcePools.value.find((item) => item.id === selectedReservationPoolId.value);
  if (!pool) return;
  const result = executeResourceCommand(props.game, {
    type: 'resource.reserve-for-contest',
    reservationId: `site-reservation:${selectedContest.value.id}:${selectedReservationSiteId.value}:${pool.id}`,
    resourcePoolId: pool.id, contestInstanceId: selectedContest.value.id,
    examSiteId: selectedReservationSiteId.value, units: resourceReservationUnits.value,
    occurredAt: new Date().toISOString(),
  });
  if (!result.ok) { feedback.value = result.error.message; error.value = true; return; }
  feedback.value = '考点设备/场地资源已预留。';
  error.value = false;
  emit('commit', result.value, feedback.value);
}

function releaseSiteResourceReservation(reservationId: string): void {
  const result = executeResourceCommand(props.game, {
    type: 'resource.release-reservation', reservationId, occurredAt: new Date().toISOString(),
  });
  if (!result.ok) { feedback.value = result.error.message; error.value = true; return; }
  feedback.value = '考点资源预留已释放。';
  error.value = false;
  emit('commit', result.value, feedback.value);
}

function assignStaffing(): void {
  if (!selectedContest.value || !selectedStaffingSiteId.value || !selectedStaffingPersonnelId.value) return;
  const result = executeContestCommand(props.game, {
    type: 'contest.assign-personnel', contestInstanceId: selectedContest.value.id,
    personnelId: selectedStaffingPersonnelId.value, role: selectedStaffingRole.value,
    units: staffingUnits.value, examSiteId: selectedStaffingSiteId.value,
    occurredAt: new Date().toISOString(),
  });
  if (!result.ok) { feedback.value = result.error.message; error.value = true; return; }
  feedback.value = '考点人员排班已更新。';
  error.value = false;
  emit('commit', result.value, feedback.value);
}

function removeStaffing(assignment: { personnelId: string; role: ContestPersonnelRole; examSiteId: string | null }): void {
  if (!selectedContest.value) return;
  const result = executeContestCommand(props.game, {
    type: 'contest.remove-personnel-assignment', contestInstanceId: selectedContest.value.id,
    personnelId: assignment.personnelId, role: assignment.role, examSiteId: assignment.examSiteId,
    occurredAt: new Date().toISOString(),
  });
  if (!result.ok) { feedback.value = result.error.message; error.value = true; return; }
  feedback.value = '人员排班已移除。';
  error.value = false;
  emit('commit', result.value, feedback.value);
}

function removeAssignment(contestInstanceId: string, examSiteId: string): void {
  commitCommand({
    type: 'regional.remove-site-assignment', contestInstanceId, examSiteId,
    occurredAt: new Date().toISOString(),
  }, '赛事考点分配已移除。');
}


function getOperationDraft(site: { id: string; operationalCapacity: number }) {
  if (!operationDrafts.value[site.id]) {
    const current = props.game.resources.regional.siteOperations.find((item) => item.siteId === site.id);
    operationDrafts.value[site.id] = {
      condition: current?.condition ?? 'unassessed',
      availableCapacity: current?.availableCapacity ?? site.operationalCapacity,
      staffingReadiness: current?.staffingReadiness ?? 'unknown',
      note: current?.note ?? '',
    };
  }
  return operationDrafts.value[site.id]!;
}

function saveSiteOperations(siteIdValue: string): void {
  const draft = operationDrafts.value[siteIdValue];
  if (!draft) return;
  commitCommand({
    type: 'regional.update-site-operations', siteId: siteIdValue, condition: draft.condition,
    availableCapacity: draft.availableCapacity, staffingReadiness: draft.staffingReadiness,
    note: draft.note, occurredAt: new Date().toISOString(),
  }, '考点运营状态已更新，变更已写入运营记录。');
}

function togglePartnership(siteIdValue: string): void {
  const current = props.game.resources.regional.partnerships.find((item) => item.siteId === siteIdValue);
  const status = current?.status === 'active' ? 'paused' : 'active';
  const note = !current ? '建立正式合作关系。' : status === 'paused' ? '暂停正式合作关系。' : '恢复正式合作关系。';
  commitCommand({
    type: 'regional.update-site-partnership', siteId: siteIdValue, status, note,
    occurredAt: new Date().toISOString(),
  }, !current ? '已建立正式合作关系。' : status === 'paused' ? '合作关系已暂停。' : '合作关系已恢复。');
}

function toggleSite(siteIdValue: string): void {
  const site = props.game.resources.regional.examSites.find((item) => item.id === siteIdValue);
  if (!site) return;
  commitCommand({
    type: 'regional.update-site', siteId: site.id, hostSchoolName: site.hostSchoolName,
    operationalCapacity: site.operationalCapacity, networkReliability: site.networkReliability,
    equipmentReliability: site.equipmentReliability, status: site.status === 'active' ? 'suspended' : 'active',
    occurredAt: new Date().toISOString(),
  }, site.status === 'active' ? '考点已停用。' : '考点已恢复启用。');
}
</script>

<template>
  <section class="regional-workspace">
    <header class="heading">
      <div><span class="eyebrow">PROVINCIAL ORGANIZATION / EXAM SITE NETWORK</span><h1>省级组织与考点网络</h1><p>建立省级组织、维护长期合作考点，并为具体赛事实例分配机位容量。</p></div>
      <span class="schema">SAVE V33</span>
    </header>

    <p v-if="feedback" :class="['feedback', { error }]">{{ feedback }}</p>

    <div class="grid">
      <article class="panel">
        <div class="panel-heading"><div><span class="eyebrow">PROVINCIAL UNIT</span><h2>建立省级组织</h2></div><span class="index">01</span></div>
        <label>省级组织 ID<input v-model="provinceId" placeholder="例如 province-east" /></label>
        <label>省份名称<input v-model="provinceName" placeholder="输入省级组织名称" /></label>
        <label>省特派员<input v-model="commissionerName" placeholder="输入省特派员姓名" /></label>
        <button class="primary" :disabled="!provinceId.trim() || !provinceName.trim() || !commissionerName.trim()" @click="createProvince">建立省级组织</button>
      </article>

      <article class="panel">
        <div class="panel-heading"><div><span class="eyebrow">LONG-TERM EXAM SITE</span><h2>登记承办考点</h2></div><span class="index">02</span></div>
        <label>考点 ID<input v-model="siteId" placeholder="例如 site-city-school" /></label>
        <label>所属省级组织<select v-model="siteProvinceId"><option value="" disabled>选择省份</option><option v-for="province in game.resources.regional.provinces.filter((item) => item.status === 'active')" :key="province.id" :value="province.id">{{ province.name }} · {{ province.commissionerName }}</option></select></label>
        <div class="two"><label>地市 ID<input v-model="cityId" placeholder="city-id" /></label><label>地市名称<input v-model="cityName" placeholder="地市名称" /></label></div>
        <label>承办学校<input v-model="hostSchoolName" placeholder="承办学校名称" /></label>
        <label>可承办赛事阶段</label>
        <div class="checks"><label v-for="stage in stages" :key="stage.value"><input v-model="supportedStages" type="checkbox" :value="stage.value" />{{ stage.label }}</label></div>
        <div class="two"><label>申报机位容量<input v-model.number="operationalCapacity" type="number" min="1" step="1" /></label><label>网络可靠性档案<input v-model.number="networkReliability" type="number" min="0" max="100" /> </label></div>
        <label>设备可靠性档案<input v-model.number="equipmentReliability" type="number" min="0" max="100" /></label>
        <button class="primary" :disabled="!siteId.trim() || !siteProvinceId || !cityId.trim() || !cityName.trim() || !hostSchoolName.trim() || !supportedStages.length" @click="createSite">登记考点</button>
      </article>
    </div>

    <article class="panel">
      <div class="panel-heading"><div><span class="eyebrow">PROVINCIAL NETWORK</span><h2>省级组织与考点档案</h2></div><span class="index">{{ game.resources.regional.provinces.length }} 个省级单位</span></div>
      <div v-if="game.resources.regional.provinces.length" class="province-list">
        <section v-for="province in networkOverview.provinces" :key="province.id" class="province">
          <div class="province-head"><div><strong>{{ province.name }}</strong><small>{{ province.id }} · 省特派员：{{ province.commissionerName }}</small><small>已承办 {{ province.experience.hostedContests }} 场 · 完成 {{ province.experience.successfulContests }} 场 · 降级 {{ province.experience.degradedContests }} 场 · 多考点协调 {{ province.experience.multiSiteCoordination }} 次 · 有人员排班 {{ province.experience.staffedContests }} 场</small></div><span :class="['status', province.status]">{{ province.status === 'active' ? '运行中' : '已停用' }}</span></div>
          <div class="province-edit">
            <label>省级组织名称<input v-model="getProvinceDraft(province).name" /></label>
            <label>省特派员<input v-model="getProvinceDraft(province).commissionerName" /></label>
            <button class="secondary" @click="saveProvince(province)">保存组织资料</button>
            <button class="secondary" :disabled="province.status === 'active' && game.resources.regional.examSites.some((site) => site.provinceId === province.id && site.status === 'active')" @click="toggleProvince(province)">{{ province.status === 'active' ? '停用省级组织' : '恢复省级组织' }}</button>
          </div>
          <div v-if="game.resources.regional.examSites.some((site) => site.provinceId === province.id)" class="site-list">
            <div v-for="site in game.resources.regional.examSites.filter((item) => item.provinceId === province.id)" :key="site.id" class="site-row">
              <div class="site-main">
                <strong>{{ site.cityName }} · {{ site.hostSchoolName }}</strong>
                <small>{{ site.cityId }} · 申报 {{ site.operationalCapacity }} 机位 · {{ site.supportedStages.map(formatStage).join(' / ') }}</small>
                <small>网络 {{ site.networkReliability }}/100 · 设备 {{ site.equipmentReliability }}/100</small>
                <small>运营：{{ getOperationDraft(site).condition }} · 可用 {{ getOperationDraft(site).availableCapacity }} 机位 · 考务：{{ getOperationDraft(site).staffingReadiness }} · 合作：{{ game.resources.regional.partnerships.find((item) => item.siteId === site.id)?.status ?? '未建立' }}</small>
              </div>
              <div class="site-controls">
                <label>运营状态<select v-model="getOperationDraft(site).condition"><option value="unassessed">未评估</option><option value="ready">正常</option><option value="restricted">受限</option><option value="suspended">暂停承办</option></select></label>
                <label>当前可用机位<input v-model.number="getOperationDraft(site).availableCapacity" type="number" min="0" :max="site.operationalCapacity" /></label>
                <label>考务保障<select v-model="getOperationDraft(site).staffingReadiness"><option value="unknown">未评估</option><option value="adequate">满足</option><option value="shortfall">存在缺口</option></select></label>
                <label>运营记录备注<input v-model="getOperationDraft(site).note" maxlength="240" placeholder="检查、维护或保障说明" /></label>
                <div class="flex-actions">
                  <button class="secondary" @click="saveSiteOperations(site.id)">保存运营状态</button>
                  <button class="secondary" @click="togglePartnership(site.id)">{{ game.resources.regional.partnerships.find((item) => item.siteId === site.id)?.status === 'active' ? '暂停合作' : game.resources.regional.partnerships.find((item) => item.siteId === site.id)?.status === 'paused' ? '恢复合作' : '建立合作' }}</button>
                  <button class="secondary" @click="toggleSite(site.id)">{{ site.status === 'active' ? '停用考点' : '恢复考点' }}</button>
                </div>
              </div>
              <details class="site-history">
                <summary>承办历史 · {{ getSiteHostingHistory(site.id)?.summary.reportCount ?? 0 }} 份报告</summary>
                <template v-if="getSiteHostingHistory(site.id)?.entries.length">
                  <div class="history-summary">
                    <span>已承办 {{ getSiteHostingHistory(site.id)?.summary.hostedContestCount ?? 0 }} 场</span>
                    <span>正常完成 {{ getSiteHostingHistory(site.id)?.summary.completedContestCount ?? 0 }} 场</span>
                    <span>降级完成 {{ getSiteHostingHistory(site.id)?.summary.degradedContestCount ?? 0 }} 场</span>
                    <span>未能举办 {{ getSiteHostingHistory(site.id)?.summary.notHeldContestCount ?? 0 }} 场</span>
                    <span>需复盘 {{ getSiteHostingHistory(site.id)?.summary.anomalyContestCount ?? 0 }} 场（降级 / 未举办）</span>
                    <span>筹备预计参赛 {{ getSiteHostingHistory(site.id)?.summary.plannedExpectedParticipants ?? 0 }} 人次</span>
                  </div>
                  <div class="history-coverage">
                    <span>人员保障：{{ getSiteHostingHistory(site.id)?.summary.staffingCoverage.assignedUnits ?? 0 }} / {{ getSiteHostingHistory(site.id)?.summary.staffingCoverage.requiredUnits ?? 0 }} 单位，缺口 {{ getSiteHostingHistory(site.id)?.summary.staffingCoverage.shortfallUnits ?? 0 }}</span>
                    <span>设备保障：需求 {{ getSiteHostingHistory(site.id)?.summary.equipmentCoverage.requiredUnits ?? 0 }} · 映射 {{ getSiteHostingHistory(site.id)?.summary.equipmentCoverage.allocatedUnits ?? 0 }} · 可用 {{ getSiteHostingHistory(site.id)?.summary.equipmentCoverage.availableUnits ?? 0 }} · 预留 {{ getSiteHostingHistory(site.id)?.summary.equipmentCoverage.reservedUnits ?? 0 }} · 缺口 {{ getSiteHostingHistory(site.id)?.summary.equipmentCoverage.shortfallUnits ?? 0 }}</span>
                    <span>场地保障：需求 {{ getSiteHostingHistory(site.id)?.summary.venueCoverage.requiredUnits ?? 0 }} · 映射 {{ getSiteHostingHistory(site.id)?.summary.venueCoverage.allocatedUnits ?? 0 }} · 可用 {{ getSiteHostingHistory(site.id)?.summary.venueCoverage.availableUnits ?? 0 }} · 预留 {{ getSiteHostingHistory(site.id)?.summary.venueCoverage.reservedUnits ?? 0 }} · 缺口 {{ getSiteHostingHistory(site.id)?.summary.venueCoverage.shortfallUnits ?? 0 }}</span>
                    <small>“需复盘”仅统计降级完成与未能举办，不等同于实际事故数量。</small>
                  </div>
                  <div class="history-entry-list">
                    <article v-for="entry in getSiteHostingHistory(site.id)?.entries.slice(0, 5) ?? []" :key="entry.reportId" class="history-entry">
                      <div class="history-entry-heading">
                        <div><strong>{{ entry.contestName }}</strong><small>{{ entry.scheduledAt.year }} 年 {{ entry.scheduledAt.month }} 月 · 预计 {{ entry.expectedParticipants }} 人</small></div>
                        <span :class="['history-status', entry.status]">{{ entry.status === 'completed' ? '正常完成' : entry.status === 'degraded' ? '降级完成' : '未能举办' }}</span>
                      </div>
                      <p>筹备快照 · 运营 {{ entry.preparationSnapshot.siteOperationalConditionSnapshot }} · 合作 {{ entry.preparationSnapshot.partnershipStatusSnapshot }} · 可用机位 {{ entry.preparationSnapshot.siteAvailableCapacitySnapshot }}/{{ entry.preparationSnapshot.siteCapacitySnapshot }} · 网络 {{ entry.preparationSnapshot.networkReliabilitySnapshot }}/100 · 设备可靠性 {{ entry.preparationSnapshot.equipmentReliabilitySnapshot }}/100</p>
                      <p>人员 {{ entry.preparationSnapshot.staffingCoverage.assignedUnits }}/{{ entry.preparationSnapshot.staffingCoverage.requiredUnits }} · 设备映射 {{ entry.preparationSnapshot.equipmentCoverage.allocatedUnits }} / 可用 {{ entry.preparationSnapshot.equipmentCoverage.availableUnits }} / 预留 {{ entry.preparationSnapshot.equipmentCoverage.reservedUnits }}（需求 {{ entry.preparationSnapshot.equipmentCoverage.requiredUnits }}） · 场地映射 {{ entry.preparationSnapshot.venueCoverage.allocatedUnits }} / 可用 {{ entry.preparationSnapshot.venueCoverage.availableUnits }} / 预留 {{ entry.preparationSnapshot.venueCoverage.reservedUnits }}（需求 {{ entry.preparationSnapshot.venueCoverage.requiredUnits }}）</p>
                      <button class="history-report-link" @click="emit('open-report', entry.reportId)">查看赛事报告 →</button>
                    </article>
                  </div>
                  <p v-if="(getSiteHostingHistory(site.id)?.entries.length ?? 0) > 5" class="history-more">仅展示最近 5 份报告；汇总统计包含全部历史。</p>
                </template>
                <p v-else class="empty">暂无包含该考点准备快照的赛事报告。</p>
              </details>
            </div>
          </div>
          <p v-else class="empty">尚未登记承办考点。</p>
        </section>
      </div>
      <p v-else class="empty">尚未建立省级组织。省特派员与承办学校是不同实体；请先建立省级组织，再登记所属考点。</p>
    </article>

    <article class="panel">
      <div class="panel-heading"><div><span class="eyebrow">SITE RESOURCE MAPPING</span><h2>考点设备 / 场地资源池分配</h2></div><span class="index">{{ siteResourceRows.length }} 条映射</span></div>
      <p class="footnote">只映射设备与场地资源池；分配单位是抽象资源容量，不代表电脑、座位或机位数量。每个资源池的考点分配总量与未分配公共容量共同受资源池月度容量约束。</p>
      <div class="allocation-form" v-if="game.resources.regional.examSites.length && physicalResourcePools.length">
        <div class="two">
          <label>考点<select v-model="selectedResourceSiteId"><option v-for="site in game.resources.regional.examSites" :key="site.id" :value="site.id">{{ site.cityName }} · {{ site.hostSchoolName }}</option></select></label>
          <label>资源池<select v-model="selectedResourcePoolId"><option v-for="pool in physicalResourcePools" :key="pool.id" :value="pool.id">{{ pool.kind === 'equipment' ? '设备' : '场地' }} · {{ pool.name }}（总容量 {{ pool.capacityUnits }}）</option></select></label>
        </div>
        <label>分配抽象单位<input v-model.number="resourceAllocationUnits" type="number" min="0" step="1" /></label>
        <button class="primary" :disabled="!selectedResourceSiteId || !selectedResourcePoolId || resourceAllocationUnits < 0" @click="saveSiteResourceAllocation">保存资源分配（0 表示解除）</button>
      </div>
      <p v-else class="empty">需要先建立考点和设备/场地资源池，才能建立映射。人员池不参与该映射。</p>
      <div v-if="resourcePoolSummaries.length" class="assignment-list">
        <div v-for="pool in resourcePoolSummaries" :key="pool.id" class="assignment-row">
          <div><strong>{{ pool.name }} · {{ pool.kind === 'equipment' ? '设备池' : '场地池' }}</strong><small>本月配置容量 {{ pool.currentCapacity }} · 考点已分配 {{ pool.allocatedUnits }} · 公共剩余 {{ pool.publicUnits }}</small><small>本月站点预留 {{ pool.siteReservedUnits }} · 公共预留 {{ pool.globalReservedUnits }} · 维护单价 {{ pool.monthlyMaintenanceCostPerUnit }} / 单位</small></div>
        </div>
      </div>
      <div v-if="siteResourceRows.length" class="assignment-list">
        <div v-for="item in siteResourceRows" :key="item.resourcePoolId + ':' + item.examSiteId" class="assignment-row">
          <div><strong>{{ game.resources.regional.examSites.find((site) => site.id === item.examSiteId)?.hostSchoolName ?? item.examSiteId }} · {{ item.poolName }}</strong><small>{{ item.kind === 'equipment' ? '设备池' : '场地池' }} · 分配 {{ item.units }} 单位 · 本月维护后可用 {{ item.operationalUnits }} 单位</small><small>按当前分配估算维护成本：{{ item.monthlyMaintenanceAttribution }} / 月（单价 {{ item.costPerUnit }}）</small></div>
        </div>
      </div>
      <p v-else class="empty">尚无考点资源映射。未分配部分仍保留为资源池公共容量。</p>
      <div v-if="networkOverview.siteAllocationHistory.length" class="assignment-list">
        <div v-for="change in networkOverview.siteAllocationHistory" :key="change.id" class="assignment-row">
          <div><strong>{{ game.resources.pools.find((pool) => pool.id === change.resourcePoolId)?.name ?? change.resourcePoolId }} · {{ game.resources.regional.examSites.find((site) => site.id === change.examSiteId)?.hostSchoolName ?? change.examSiteId }}</strong><small>{{ change.occurredAt }} · {{ change.previousUnits }} → {{ change.nextUnits }} 单位</small></div>
        </div>
      </div>
      <div v-if="currentMaintenance" class="plan-status">
        <strong>本月维护评估：{{ currentMaintenance.status === 'maintained' ? '已足额维护' : currentMaintenance.status === 'partial' ? '部分支付' : '未支付' }}</strong>
        <span>总应付 {{ currentMaintenance.totalDue }} · 实付 {{ currentMaintenance.paidAmount }} · 缺口 {{ currentMaintenance.shortfall }} · 全局容量系数 {{ Math.round(currentMaintenance.capacityFactor * 100) }}%</span>
        <span v-for="item in currentMaintenance.siteBreakdown" :key="item.resourcePoolId + ':' + item.examSiteId">{{ game.resources.regional.examSites.find((site) => site.id === item.examSiteId)?.hostSchoolName ?? item.examSiteId }}：维护成本归属 {{ item.amount }}</span>
        <span>站点归属是同一维护账单的成本分析，不会额外扣款；当前维护系数仍为全局系数。</span>
      </div>
    </article>

    <article class="panel">
      <div class="panel-heading"><div><span class="eyebrow">CONTEST SITE ALLOCATION</span><h2>赛事考点分配</h2></div><span class="index">{{ assignmentRows.length }} 条分配 · {{ networkOverview.unassignedPlannedContests.length }} 场待完善</span></div>
      <div v-if="plannedContests.length" class="allocation-form">
        <label>待筹备赛事<select v-model="selectedContestId"><option v-for="contest in plannedContests" :key="contest.id" :value="contest.id">{{ contest.definitionSnapshot.name }} · {{ contest.scheduledAt.year }} 年 {{ contest.scheduledAt.month }} 月</option></select></label>
        <div v-if="selectedContest && plan" class="plan-status"><strong>地区预计人数：{{ plan.expectedParticipants }} / {{ plan.requiredParticipants }}</strong><span>机位容量：{{ plan.allocatedCapacity }} / {{ plan.requiredCapacity }}</span><span>{{ plan.sufficient ? '机位、人员、设备/场地保障与省级主考点规则已满足' : plan.reasons.join('；') }}</span><span v-for="coverage in plan.staffingCoverage" :key="coverage.examSiteId">{{ coverage.hostSchoolName }}：人员保障 {{ coverage.assignedUnits }} / {{ coverage.requiredUnits }} 单位，缺口 {{ coverage.shortfall }}</span><span v-for="coverage in plan.resourceCoverage" :key="coverage.examSiteId + ':' + coverage.kind">{{ coverage.hostSchoolName }}：{{ coverage.kind === 'equipment' ? '设备' : '场地' }}预留 {{ coverage.reservedUnits }} / {{ coverage.requiredUnits }} 单位；映射 {{ coverage.allocatedUnits }}，维护后容量 {{ coverage.availableUnits }}，缺口 {{ coverage.shortfall }}</span></div>
        <div class="two"><label>可用考点<select v-model="selectedSiteId"><option value="" disabled>选择考点</option><option v-for="site in availableSites" :key="site.id" :value="site.id">{{ game.resources.regional.provinces.find((item) => item.id === site.provinceId)?.name }} · {{ site.cityName }} · {{ site.hostSchoolName }}（{{ site.operationalCapacity }}）</option></select></label><label>地区预计参赛人数<input v-model.number="expectedParticipants" type="number" min="0" step="1" /></label>
        <label>分配机位<input v-model.number="allocatedCapacity" type="number" min="1" step="1" /></label>
        <label>所需现场保障单位<input v-model.number="requiredStaffingUnits" type="number" min="0" step="1" /></label><label>所需设备资源单位<input v-model.number="requiredEquipmentUnits" type="number" min="0" step="1" /></label><label>所需场地资源单位<input v-model.number="requiredVenueUnits" type="number" min="0" step="1" /></label></div>
        <label>考点角色<select v-model="assignmentRole"><option value="primary">主考点</option><option value="additional">附加考点</option></select></label>
        <button class="primary" :disabled="!selectedContest || !selectedSiteId || allocatedCapacity <= 0 || expectedParticipants < 0 || expectedParticipants > allocatedCapacity" @click="assignSite">分配考点</button>
      </div>
      <p v-else class="empty">当前没有待分配考点的 CSP-J/S 或 NOIP 筹备实例。</p>
      <div v-if="assignmentRows.length" class="assignment-list">
        <div v-for="assignment in assignmentRows" :key="assignment.id" class="assignment-row">
          <div><strong>{{ assignment.contestName }}</strong><small>{{ assignment.provinceName }} · {{ assignment.cityName }} · {{ assignment.hostSchoolName }}</small><small>{{ assignment.role === 'primary' ? '主考点' : '附加考点' }} · 预计 {{ assignment.expectedParticipants }} 人 · {{ assignment.allocatedCapacity }} 机位</small><small>现场人员 {{ assignment.staffing.assignedUnits }} / {{ assignment.staffing.requiredUnits }} 单位 · 缺口 {{ assignment.staffing.shortfall }}</small><small v-for="coverage in assignment.resourceCoverage" :key="coverage.kind">{{ coverage.kind === 'equipment' ? '设备' : '场地' }}资源：{{ coverage.reservedUnits }} / {{ coverage.requiredUnits }} 单位</small></div>
          <button v-if="game.contests.instances.find((item) => item.id === assignment.contestInstanceId)?.status === 'planned'" class="secondary" @click="removeAssignment(assignment.contestInstanceId, assignment.examSiteId)">移除分配</button>
          <span v-else class="status locked">历史快照</span>
        </div>
      </div>
      <p v-else class="empty">赛事创建后，在这里为对应赛季实例分配一个或多个考点。CSP-J/S 两组可共享考点档案，但容量分配彼此独立。</p>
    </article>
    <article class="panel">
      <div class="panel-heading"><div><span class="eyebrow">SITE STAFFING</span><h2>考点现场人员保障</h2></div><span class="index">{{ selectedContestStaffing.length }} 条排班</span></div>
      <p class="footnote">每个考点的保障目标由玩家按服务单位设置；赛事统筹排班不会自动计入任何考点。人员月度容量仍按人员跨赛事、跨考点合并计算。</p>
      <div v-if="selectedContest && selectedContestSiteAssignments.length" class="allocation-form">
        <label>选择考点<select v-model="selectedStaffingSiteId"><option v-for="assignment in selectedContestSiteAssignments" :key="assignment.examSiteId" :value="assignment.examSiteId">{{ assignment.hostSchoolName }} · 目标 {{ assignment.requiredStaffingUnits }} 单位</option></select></label>
        <div class="two"><label>人员<select v-model="selectedStaffingPersonnelId"><option value="" disabled>选择人员</option><option v-for="person in game.organization.personnel" :key="person.id" :value="person.id">{{ person.name }}</option></select></label><label>岗位<select v-model="selectedStaffingRole"><option v-for="role in staffingRoles" :key="role.value" :value="role.value">{{ role.label }}</option></select></label></div>
        <label>服务单位<input v-model.number="staffingUnits" type="number" min="1" step="1" /></label>
        <button class="primary" :disabled="!selectedStaffingSiteId || !selectedStaffingPersonnelId || staffingUnits < 1" @click="assignStaffing">安排至所选考点</button>
      </div>
      <p v-else class="empty">请先为赛事分配考点，再安排该考点的现场人员。</p>
      <div v-if="selectedContestStaffing.length" class="assignment-list">
        <div v-for="assignment in selectedContestStaffing" :key="`${assignment.personnelId}:${assignment.role}:${assignment.examSiteId ?? 'global'}`" class="assignment-row">
          <div><strong>{{ assignment.personnelName }} · {{ assignment.roleLabel }}</strong><small>{{ assignment.siteName }} · {{ assignment.units }} 服务单位</small></div>
          <button v-if="selectedContest?.status === 'planned'" class="secondary" @click="removeStaffing(assignment)">移除排班</button>
          <span v-else class="status locked">历史排班</span>
        </div>
      </div>
      <p v-else class="empty">尚无人员排班。赛事创建时的统筹人员排班也会显示在此。</p>
    </article>
    <article class="panel">
      <div class="panel-heading"><div><span class="eyebrow">SITE RESOURCE RESERVATIONS</span><h2>赛事考点设备 / 场地预留</h2></div><span class="index">{{ selectedContestResourceReservations.length }} 条站点预留</span></div>
      <p class="footnote">赛事总资源需求仍按原有资源类别汇总。站点预留会计入同一赛事总资源覆盖，同时受对应考点分配额度限制；赛事统筹预留只能使用未分配给考点的公共容量。</p>
      <div v-if="selectedContest && selectedContestSiteAssignments.length && physicalResourcePools.length" class="allocation-form">
        <div class="two">
          <label>赛事考点<select v-model="selectedReservationSiteId"><option v-for="assignment in selectedContestSiteAssignments" :key="assignment.examSiteId" :value="assignment.examSiteId">{{ assignment.hostSchoolName }}</option></select></label>
          <label>资源池<select v-model="selectedReservationPoolId"><option v-for="pool in physicalResourcePools" :key="pool.id" :value="pool.id">{{ pool.kind === 'equipment' ? '设备' : '场地' }} · {{ pool.name }}</option></select></label>
        </div>
        <label>预留单位<input v-model.number="resourceReservationUnits" type="number" min="1" step="1" /></label>
        <button class="primary" :disabled="!selectedReservationSiteId || !selectedReservationPoolId || resourceReservationUnits < 1" @click="reserveSiteResource">为所选考点预留资源</button>
      </div>
      <p v-else class="empty">请先选择待筹备赛事、分配考点，并建立对应资源池的考点容量映射。</p>
      <div v-if="selectedContestResourceReservations.length" class="assignment-list">
        <div v-for="reservation in selectedContestResourceReservations" :key="reservation.id" class="assignment-row">
          <div><strong>{{ game.resources.pools.find((pool) => pool.id === reservation.resourcePoolId)?.name ?? reservation.resourcePoolId }}</strong><small>{{ game.resources.regional.examSites.find((site) => site.id === reservation.examSiteId)?.hostSchoolName ?? reservation.examSiteId }} · {{ reservation.units }} 单位 · {{ reservation.status === 'reserved' ? '已预留' : reservation.status === 'fulfilled' ? '已履约' : '已释放' }}</small></div>
          <button v-if="selectedContest?.status === 'planned' && reservation.status === 'reserved' " class="secondary" @click="releaseSiteResourceReservation(reservation.id)">释放</button>
        </div>
      </div>
      <p v-else class="empty">当前赛事尚无考点级设备/场地预留。</p>
    </article>

    <article class="panel">
      <div class="panel-heading"><div><span class="eyebrow">REGIONAL OPERATION LOG</span><h2>近期运营与合作记录</h2></div><span class="index">{{ networkOverview.operationHistory.length }} 条记录</span></div>
      <div v-if="networkOverview.operationHistory.length" class="assignment-list">
        <div v-for="record in networkOverview.operationHistory" :key="record.id" class="assignment-row">
          <div><strong>{{ game.resources.regional.examSites.find((site) => site.id === record.siteId)?.hostSchoolName ?? record.siteId }} · {{ record.kind === 'operations-updated' ? '运营状态更新' : record.kind === 'partnership-started' ? '建立合作' : record.kind === 'partnership-paused' ? '暂停合作' : '恢复合作' }}</strong><small>{{ record.occurredAt }} · 可用机位 {{ record.availableCapacity }} · {{ record.note || '无备注' }}</small></div>
          <span class="status locked">{{ record.previousCondition ?? '—' }} → {{ record.nextCondition ?? '—' }}</span>
        </div>
      </div>
      <p v-else class="empty">尚无运营或合作变更记录。首次评估、维护和合作变更会从发生时开始留档。</p>
    </article>
    <p class="footnote">申报机位与当前可用机位分别管理。运营状态、考务保障和正式合作关系会在赛事分配时冻结快照；未建立合作或未评估保障不会被伪装成既有能力。省级经验仅统计真实完成的赛事、跨考点协调和人员排班记录，不折算为单一等级。</p>
  </section>
</template>

<style scoped>
.regional-workspace{display:grid;gap:22px}.heading{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;margin-bottom:4px}.heading h1{margin:8px 0;font-size:28px}.heading p{margin:0;color:var(--muted,#8b96a8)}.eyebrow{font-size:10px;letter-spacing:.14em;color:var(--accent,#62c9d8);font-weight:700}.schema,.index{font-size:11px;color:var(--muted,#8b96a8);white-space:nowrap}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}.panel{background:var(--panel,#111b2a);border:1px solid var(--line,#263449);border-radius:14px;padding:20px}.panel-heading{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px}.panel-heading h2{margin:6px 0 0;font-size:18px}.panel label{display:grid;gap:7px;margin:12px 0;font-size:12px;color:var(--muted,#aab5c4)}.panel input,.panel select{width:100%;box-sizing:border-box;background:var(--surface,#0b1422);color:var(--text,#edf2f8);border:1px solid var(--line,#2a3a50);border-radius:8px;padding:10px;font:inherit}.two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.checks{display:flex;flex-wrap:wrap;gap:12px}.checks label{display:flex;align-items:center;gap:6px;margin:0}.checks input{width:auto}.primary,.secondary{border-radius:8px;padding:9px 13px;font:inherit;cursor:pointer}.primary{background:var(--accent,#62c9d8);color:#07131c;border:0;font-weight:700;margin-top:8px}.primary:disabled{opacity:.4;cursor:not-allowed}.secondary{background:transparent;border:1px solid var(--line,#34465e);color:var(--text,#edf2f8);white-space:nowrap}.province-list,.site-list,.assignment-list{display:grid;gap:12px}.province{border-top:1px solid var(--line,#263449);padding-top:14px}.province-edit{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:10px 0 14px}.province-edit label{margin:0}.province-edit button{align-self:end}.province-head,.site-row,.assignment-row{display:flex;justify-content:space-between;align-items:center;gap:12px}.province-head strong,.site-row strong,.assignment-row strong{display:block}.province-head small,.site-row small,.assignment-row small{display:block;color:var(--muted,#8b96a8);font-size:11px;margin-top:4px}.site-list{padding:12px 0 0 16px}.site-row,.assignment-row{padding:12px 0;border-top:1px solid var(--line,#263449)}
.site-row{display:grid;grid-template-columns:minmax(180px,1fr) minmax(260px,1.2fr);align-items:start}
.site-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px}
.site-controls label{margin:4px 0}.site-history{grid-column:1/-1;border-top:1px solid var(--line,#263449);padding-top:10px;color:var(--text,#edf2f8)}.site-history summary{cursor:pointer;font-size:12px;font-weight:700;color:var(--accent,#62c9d8)}.history-summary,.history-coverage{display:flex;flex-wrap:wrap;gap:8px 16px;padding:10px 0;color:var(--muted,#aab5c4);font-size:11px}.history-entry-list{display:grid;gap:8px}.history-entry{padding:10px 12px;border:1px solid var(--line,#263449);border-radius:8px;background:var(--surface,#0b1422)}.history-entry-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}.history-entry strong{display:block;font-size:12px}.history-entry small{display:block;margin-top:4px;color:var(--muted,#8b96a8);font-size:10px}.history-entry p,.history-more{margin:8px 0;color:var(--muted,#aab5c4);font-size:10px;line-height:1.6}.history-status{font-size:10px;white-space:nowrap}.history-status.completed{color:#72d5ad}.history-status.degraded{color:#e2b36b}.history-status.not-held{color:#e58d8d}.history-report-link{padding:0;border:0;background:none;color:var(--accent,#62c9d8);font:inherit;font-size:11px;cursor:pointer}.flex-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:end}.flex-actions button{font-size:11px;padding:7px 9px}.status{font-size:11px;color:#72d5ad}.status.inactive,.status.suspended{color:#e2a66b}.status.locked{color:var(--muted,#8b96a8)}.empty{color:var(--muted,#8b96a8);font-size:12px}.allocation-form{display:grid;gap:10px}.plan-status{display:grid;gap:5px;padding:12px;border-radius:8px;background:var(--surface,#0b1422);font-size:12px}.plan-status span{color:var(--muted,#aab5c4)}.feedback{padding:10px 12px;border-radius:8px;background:#15382f;color:#8be0ba;font-size:12px}.feedback.error{background:#3b2225;color:#ffb4b4}.footnote{color:var(--muted,#8b96a8);font-size:11px;line-height:1.7}@media(max-width:850px){.grid{grid-template-columns:1fr}.heading{display:block}.two{grid-template-columns:1fr}.site-row{grid-template-columns:1fr}.site-controls{grid-template-columns:1fr 1fr}}
</style>
