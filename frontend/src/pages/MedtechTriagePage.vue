<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PageTipButton from '../components/PageTipButton.vue'
import { appointmentApi, type ServiceGroup, type TriageTicket } from '../api/appointment'

const groups = ref<ServiceGroup[]>([])
const execOrg = ref('')
const selectedGroup = ref('')
const tickets = ref<TriageTicket[]>([])

const execOrgs = computed(() => [...new Set(groups.value.map((g) => g.execOrg).filter(Boolean))])
const deptGroups = computed(() => groups.value.filter((g) => g.execOrg === execOrg.value))
const tab = ref<'all' | 'waiting' | 'pending' | 'passed' | 'done'>('all')
const keyword = ref('')
const error = ref('')
const message = ref('')

const statusLabelMap: Record<string, { label: string; cls: string }> = {
  PENDING_CHECKIN: { label: '待到诊', cls: 'tag-cyan' },
  WAITING: { label: '候诊中', cls: 'tag-blue' },
  IN_EXAM: { label: '检查中', cls: 'tag-amber' },
  PASSED: { label: '已过号', cls: 'tag-red' },
  DONE: { label: '已完检', cls: 'tag-green' },
}

function statusMeta(status: string) {
  return statusLabelMap[status] ?? { label: status, cls: 'tag-gray' }
}

const filtered = computed(() =>
  tickets.value.filter((t) => {
    if (tab.value === 'waiting' && t.status !== 'WAITING') return false
    if (tab.value === 'pending' && t.status !== 'PENDING_CHECKIN') return false
    if (tab.value === 'passed' && t.status !== 'PASSED') return false
    if (tab.value === 'done' && t.status !== 'DONE') return false
    const kw = keyword.value.trim().toLowerCase()
    if (!kw) return true
    return t.patientName.toLowerCase().includes(kw) || t.apptCode.toLowerCase().includes(kw) || t.item.toLowerCase().includes(kw)
  })
)

async function loadData() {
  const gList = await appointmentApi.getGroups()
  groups.value = gList
  if (!execOrg.value || !gList.some((g) => g.execOrg === execOrg.value)) {
    execOrg.value = gList[0]?.execOrg ?? ''
    selectedGroup.value = ''
  }
  if (!execOrg.value) {
    tickets.value = []
    return
  }
  tickets.value = await appointmentApi.getTriageTickets(execOrg.value, selectedGroup.value)
}

async function onExecOrgChange() {
  selectedGroup.value = ''
  await loadData()
}

async function runAction(fn: () => Promise<unknown>, successText?: string) {
  error.value = ''
  message.value = ''
  try {
    await fn()
    if (successText) message.value = successText
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '操作失败'
  }
}

onMounted(loadData)
</script>

<template>
  <section class="page-header">
    <div>
      <div class="page-kicker">独立预约平台 · 医技二次分诊台</div>
      <h1 class="page-title">医技二次分诊台 <span class="tag tag-blue">到诊 / 排号 / 顺位调整</span></h1>
    </div>
    <div class="header-meta">
      <PageTipButton
        storage-key="medtech-triage"
        :tips="['按执行科室查看对应设备队列；患者到诊后按「预约时段 → 到诊顺序」排号，可通过上移、下移、置顶或过号重排进行二次顺位调整。']"
      />
      <span class="ctx-chip">
        执行科室：
        <select v-model="execOrg" class="select" @change="onExecOrgChange">
          <option v-for="org in execOrgs" :key="org" :value="org">{{ org }}</option>
        </select>
      </span>
      <span v-if="deptGroups.length" class="ctx-chip">
        对应设备：
        <select v-model="selectedGroup" class="select" @change="loadData">
          <option value="">本科室全部设备 ({{ deptGroups.length }})</option>
          <option v-for="g in deptGroups" :key="g.code" :value="g.code">{{ g.name }}</option>
        </select>
      </span>
      <button type="button" class="btn" @click="loadData">刷新</button>
    </div>
  </section>

  <div v-if="error" class="banner banner-danger"><span>{{ error }}</span></div>
  <div v-if="message" class="banner banner-info"><span>{{ message }}</span></div>

  <section class="pane">
    <div class="subtabs">
      <button type="button" class="subtab" :class="{ active: tab === 'all' }" @click="tab = 'all'">全部 ({{ tickets.length }})</button>
      <button type="button" class="subtab" :class="{ active: tab === 'waiting' }" @click="tab = 'waiting'">候诊中</button>
      <button type="button" class="subtab" :class="{ active: tab === 'pending' }" @click="tab = 'pending'">待到诊</button>
      <button type="button" class="subtab" :class="{ active: tab === 'passed' }" @click="tab = 'passed'">已过号</button>
      <button type="button" class="subtab" :class="{ active: tab === 'done' }" @click="tab = 'done'">已完检</button>
    </div>
    <div class="filter-row">
      <input v-model="keyword" class="input" style="width: 260px" placeholder="预约单号 / 患者姓名 / 项目" />
    </div>
    <div class="tbl-wrap">
      <table>
        <thead>
          <tr><th>排队号</th><th>预约单号</th><th>患者</th><th>来源</th><th>检查项目</th><th>设备/诊室</th><th>预约时段</th><th>到诊时间</th><th>状态</th><th>操作</th></tr>
        </thead>
        <tbody>
          <tr v-if="!filtered.length">
            <td colspan="10" style="text-align: center; color: var(--ehr-text-muted); padding: 24px">暂无分诊记录</td>
          </tr>
          <tr v-for="t in filtered" :key="t.id">
            <td class="nowrap"><b>{{ t.queueNo }}</b></td>
            <td class="nowrap"><code>{{ t.apptCode }}</code></td>
            <td class="nowrap">
              <b>{{ t.patientName }}</b>
              <span v-if="t.priority === 'URGENT'" class="tag tag-red" style="margin-left: 6px">加急</span>
            </td>
            <td class="nowrap">{{ t.patientType }}</td>
            <td>{{ t.item }}</td>
            <td class="nowrap">{{ t.roomName }}</td>
            <td class="nowrap">{{ t.apptSlot }}</td>
            <td class="mono nowrap">{{ t.checkinTime || '—' }}</td>
            <td class="nowrap"><span class="tag" :class="statusMeta(t.status).cls">{{ statusMeta(t.status).label }}</span></td>
            <td>
              <div class="triage-ops">
                <button v-if="t.status === 'PENDING_CHECKIN'" type="button" class="btn btn-primary btn-sm" @click="runAction(() => appointmentApi.checkinTriage(t.id), `${t.patientName} 已到诊`)">到诊</button>
                <button v-if="t.status === 'WAITING'" type="button" class="btn btn-sm" @click="runAction(() => appointmentApi.moveTriage(t.id, 'UP'), `已上移：${t.patientName}`)">上移</button>
                <button v-if="t.status === 'WAITING'" type="button" class="btn btn-sm" @click="runAction(() => appointmentApi.moveTriage(t.id, 'DOWN'), `已下移：${t.patientName}`)">下移</button>
                <button v-if="t.status === 'WAITING'" type="button" class="btn btn-sm" @click="runAction(() => appointmentApi.moveTriage(t.id, 'TOP'), `已置顶优先：${t.patientName}`)">置顶</button>
                <button v-if="t.status === 'WAITING'" type="button" class="btn btn-sm" @click="runAction(() => appointmentApi.toggleUrgentTriage(t.id))">{{ t.priority === 'URGENT' ? '取消加急' : '加急' }}</button>
                <button v-if="t.status === 'WAITING'" type="button" class="btn btn-danger btn-sm" @click="runAction(() => appointmentApi.passTriage(t.id), `已过号：${t.patientName}`)">过号</button>
                <button v-if="t.status === 'PASSED'" type="button" class="btn btn-sm" @click="runAction(() => appointmentApi.recallTriage(t.id), `已重排：${t.patientName}`)">过号重排</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.nowrap { white-space: nowrap; }
.triage-ops { display: flex; gap: 5px; flex-wrap: nowrap; white-space: nowrap; }
.triage-ops .btn { white-space: nowrap; }
</style>
