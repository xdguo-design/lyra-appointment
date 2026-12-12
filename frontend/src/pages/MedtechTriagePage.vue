<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PageTipButton from '../components/PageTipButton.vue'
import { appointmentApi, type ServiceGroup, type TriageTicket } from '../api/appointment'

const groups = ref<ServiceGroup[]>([])
const execOrg = ref('')
const groupFilter = ref('')
const tickets = ref<TriageTicket[]>([])
const statusFilter = ref<'ALL' | 'WAITING' | 'PENDING_CHECKIN' | 'IN_EXAM' | 'PASSED' | 'DONE'>('ALL')
const message = ref('')
const error = ref('')
const busy = ref(false)

const execOrgs = computed(() => {
  const seen = new Set<string>()
  const out: string[] = []
  for (const g of groups.value) {
    if (g.execOrg && !seen.has(g.execOrg)) {
      seen.add(g.execOrg)
      out.push(g.execOrg)
    }
  }
  return out
})

const filteredGroups = computed(() =>
  execOrg.value ? groups.value.filter((g) => g.execOrg === execOrg.value) : groups.value,
)

const statusCounts = computed(() => {
  const counts = { ALL: tickets.value.length, WAITING: 0, PENDING_CHECKIN: 0, IN_EXAM: 0, PASSED: 0, DONE: 0 }
  for (const t of tickets.value) {
    if (t.status in counts) counts[t.status as keyof typeof counts]++
  }
  return counts
})

const nextWaitingTicket = computed(() => tickets.value.find((t) => t.status === 'WAITING') ?? null)

const visibleTickets = computed(() =>
  statusFilter.value === 'ALL' ? tickets.value : tickets.value.filter((t) => t.status === statusFilter.value),
)

const waitingIds = computed(() => tickets.value.filter((t) => t.status === 'WAITING').map((t) => t.id))

const statusLabelMap: Record<string, { label: string; cls: string }> = {
  PENDING_CHECKIN: { label: '待到诊', cls: 'tag-gray' },
  WAITING: { label: '候诊中', cls: 'tag-amber' },
  IN_EXAM: { label: '检查中', cls: 'tag-blue' },
  PASSED: { label: '已过号', cls: 'tag-red' },
  DONE: { label: '已完检', cls: 'tag-green' },
}

async function loadData() {
  error.value = ''
  try {
    if (!groups.value.length) {
      groups.value = await appointmentApi.getGroups()
      if (!execOrg.value && execOrgs.value.length) {
        execOrg.value = execOrgs.value[0]
      }
    }
    tickets.value = await appointmentApi.getTriageTickets(execOrg.value, groupFilter.value || undefined)
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '加载分诊队列失败'
  }
}

async function onExecOrgChange() {
  groupFilter.value = ''
  await loadData()
}

async function runAction(fn: () => Promise<unknown>, okMsg: string) {
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    await fn()
    message.value = okMsg
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '操作失败'
  } finally {
    busy.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <section class="page-header">
    <div>
      <div class="page-kicker">独立预约平台 · 医技执行科室二次分诊</div>
      <h1 class="page-title">医技二次分诊台 <span class="tag tag-cyan">到诊 · 叫号 · 完检 · 调序</span></h1>
    </div>
    <div class="header-meta">
      <PageTipButton
        storage-key="medtech-triage"
        :tips="[
          '按执行科室维度聚合其下所有服务组，默认按预约时段和到诊顺序排队。',
          '完整分诊闭环：待到诊 -> [到诊] -> 候诊中 -> [叫号] -> 检查中 -> [完检] -> 已完检；支持一键「叫下一位」与上下调序。',
        ]"
      />
      <span class="ctx-chip">
        执行科室：
        <select v-model="execOrg" class="select" @change="onExecOrgChange">
          <option value="">全部执行科室</option>
          <option v-for="org in execOrgs" :key="org" :value="org">{{ org }}</option>
        </select>
      </span>
      <span class="ctx-chip">
        服务组：
        <select v-model="groupFilter" class="select" @change="loadData">
          <option value="">全部服务组</option>
          <option v-for="g in filteredGroups" :key="g.code" :value="g.code">{{ g.name }}</option>
        </select>
      </span>
      <button
        type="button"
        class="btn btn-primary"
        :disabled="busy || !nextWaitingTicket"
        @click="nextWaitingTicket && runAction(() => appointmentApi.callTriage(nextWaitingTicket!.id), `已叫号：${nextWaitingTicket.patientName}（${nextWaitingTicket.queueNo}）`)"
      >
        {{ nextWaitingTicket ? `叫下一位（${nextWaitingTicket.patientName}）` : '暂无候诊患者' }}
      </button>
    </div>
  </section>

  <div v-if="error" class="banner banner-danger"><span>{{ error }}</span></div>
  <div v-if="message" class="banner banner-info"><span>{{ message }}</span></div>

  <section class="pane">
    <div class="subtabs">
      <button type="button" class="subtab" :class="{ active: statusFilter === 'ALL' }" @click="statusFilter = 'ALL'">
        全部 ({{ statusCounts.ALL }})
      </button>
      <button type="button" class="subtab" :class="{ active: statusFilter === 'WAITING' }" @click="statusFilter = 'WAITING'">
        候诊中 ({{ statusCounts.WAITING }})
      </button>
      <button type="button" class="subtab" :class="{ active: statusFilter === 'IN_EXAM' }" @click="statusFilter = 'IN_EXAM'">
        检查中 ({{ statusCounts.IN_EXAM }})
      </button>
      <button type="button" class="subtab" :class="{ active: statusFilter === 'PENDING_CHECKIN' }" @click="statusFilter = 'PENDING_CHECKIN'">
        待到诊 ({{ statusCounts.PENDING_CHECKIN }})
      </button>
      <button type="button" class="subtab" :class="{ active: statusFilter === 'PASSED' }" @click="statusFilter = 'PASSED'">
        已过号 ({{ statusCounts.PASSED }})
      </button>
      <button type="button" class="subtab" :class="{ active: statusFilter === 'DONE' }" @click="statusFilter = 'DONE'">
        已完检 ({{ statusCounts.DONE }})
      </button>
    </div>

    <div class="tbl-wrap">
      <table>
        <thead>
          <tr>
            <th>排队号</th>
            <th>患者</th>
            <th>检查项目 / 预约单</th>
            <th>服务组 / 诊室</th>
            <th>预约时段</th>
            <th>到诊时间</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!visibleTickets.length">
            <td colspan="8" style="text-align: center; color: var(--ehr-text-muted); padding: 24px">暂无分诊队列记录</td>
          </tr>
          <tr v-for="t in visibleTickets" :key="t.id">
            <td>
              <b>{{ t.queueNo }}</b>
              <span v-if="t.priority === 'URGENT'" class="tag tag-red" style="margin-left: 4px">急</span>
            </td>
            <td>
              <div><b>{{ t.patientName }}</b></div>
              <div style="font-size: 11px; color: var(--ehr-text-muted)">{{ t.patientType }}</div>
            </td>
            <td>
              <div>{{ t.item }}</div>
              <div style="font-size: 11px; color: var(--ehr-text-muted)">{{ t.apptCode }}</div>
            </td>
            <td>{{ t.roomName }}</td>
            <td>{{ t.apptSlot }}</td>
            <td>{{ t.checkinTime || '—' }}</td>
            <td>
              <span class="tag" :class="statusLabelMap[t.status]?.cls ?? 'tag-gray'">
                {{ statusLabelMap[t.status]?.label ?? t.status }}
              </span>
            </td>
            <td>
              <div style="display: flex; gap: 6px; flex-wrap: wrap">
                <button
                  v-if="t.status === 'PENDING_CHECKIN'"
                  type="button"
                  class="btn btn-primary btn-sm"
                  :disabled="busy"
                  @click="runAction(() => appointmentApi.checkinTriage(t.id), `${t.patientName} 已到诊签到`)"
                >
                  到诊
                </button>
                <button
                  v-if="t.status === 'WAITING'"
                  type="button"
                  class="btn btn-primary btn-sm"
                  :disabled="busy"
                  @click="runAction(() => appointmentApi.callTriage(t.id), `已叫号：${t.patientName} 进入检查`)"
                >
                  叫号
                </button>
                <button
                  v-if="t.status === 'IN_EXAM'"
                  type="button"
                  class="btn btn-primary btn-sm"
                  :disabled="busy"
                  @click="runAction(() => appointmentApi.finishTriage(t.id), `${t.patientName} 已完成检查`)"
                >
                  完检
                </button>
                <template v-if="t.status === 'WAITING'">
                  <button
                    type="button"
                    class="btn btn-sm"
                    :disabled="busy || waitingIds.indexOf(t.id) <= 0"
                    @click="runAction(() => appointmentApi.moveTriage(t.id, 'UP'), `已上移 ${t.patientName}`)"
                  >
                    上移
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    :disabled="busy || waitingIds.indexOf(t.id) === waitingIds.length - 1"
                    @click="runAction(() => appointmentApi.moveTriage(t.id, 'DOWN'), `已下移 ${t.patientName}`)"
                  >
                    下移
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    :disabled="busy || waitingIds.indexOf(t.id) <= 0"
                    @click="runAction(() => appointmentApi.moveTriage(t.id, 'TOP'), `已置顶 ${t.patientName}`)"
                  >
                    置顶
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    :disabled="busy"
                    @click="runAction(() => appointmentApi.passTriage(t.id), `${t.patientName} 已标记过号`)"
                  >
                    过号
                  </button>
                </template>
                <button
                  v-if="t.status === 'PASSED'"
                  type="button"
                  class="btn btn-sm"
                  :disabled="busy"
                  @click="runAction(() => appointmentApi.recallTriage(t.id), `${t.patientName} 已过号重排`)"
                >
                  过号重排
                </button>
                <button
                  v-if="t.status !== 'DONE'"
                  type="button"
                  class="btn btn-sm"
                  :disabled="busy"
                  @click="runAction(() => appointmentApi.toggleUrgentTriage(t.id), `已更新 ${t.patientName} 优先级`)"
                >
                  {{ t.priority === 'URGENT' ? '取消加急' : '加急' }}
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
