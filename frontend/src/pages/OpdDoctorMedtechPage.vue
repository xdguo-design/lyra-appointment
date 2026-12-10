<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import PageTipButton from '../components/PageTipButton.vue'
import { appointmentApi, type OpdOrder, type OpdPatient, type ServiceGroup, type SlotItem } from '../api/appointment'

const route = useRoute()
const patientId = ref(((route.query.patientId as string) || '').trim())
const workgroup = ref((route.query.workgroupId as string) || '')

const patient = ref<OpdPatient | null>(null)
const demoPatients = ref<OpdPatient[]>([])
const orders = ref<OpdOrder[]>([])
const selectedOrderId = ref('')
const groups = ref<ServiceGroup[]>([])
const dates = ref<string[]>([])
const slots = ref<SlotItem[]>([])

const selectedGroup = ref('MT-SG-CT')
const selectedDate = ref('')
const selectedSlotId = ref('')
const message = ref('')
const error = ref('')

const selectedOrder = computed(() => orders.value.find((o) => o.id === selectedOrderId.value) ?? orders.value[0] ?? null)
const canBook = computed(
  () =>
    !!patient.value &&
    !patient.value.blacklisted &&
    !!selectedOrder.value &&
    selectedOrder.value.status === 'UNBOOKED' &&
    !!selectedSlotId.value
)

async function loadContext() {
  error.value = ''
  const [ctx, gList, dList] = await Promise.all([
    appointmentApi.getOpdPatientOrders(patientId.value, workgroup.value),
    appointmentApi.getGroups(),
    appointmentApi.getDates(),
  ])
  patient.value = ctx.patient
  if (ctx.patient && !patientId.value) {
    patientId.value = ctx.patient.patientId
  }
  demoPatients.value = ctx.demoPatients
  orders.value = ctx.orders
  groups.value = gList
  dates.value = dList
  if (dList.length && !dList.includes(selectedDate.value)) {
    selectedDate.value = dList[0]
  }
  const firstUnbooked = ctx.orders.find((o) => o.status === 'UNBOOKED') ?? ctx.orders[0]
  if (firstUnbooked) {
    selectedOrderId.value = firstUnbooked.id
    selectedGroup.value = firstUnbooked.groupCode
  }
  await loadSlots()
}

async function loadSlots() {
  slots.value = await appointmentApi.getSlots(selectedGroup.value, selectedDate.value)
  selectedSlotId.value = ''
}

async function switchPatient(id: string) {
  patientId.value = id
  await loadContext()
}

async function pickOrder(order: OpdOrder) {
  selectedOrderId.value = order.id
  selectedGroup.value = order.groupCode
  await loadSlots()
}

async function submitBooking() {
  if (!selectedOrder.value || !selectedSlotId.value) return
  error.value = ''
  message.value = ''
  try {
    const updated = await appointmentApi.bookOpd(selectedOrder.value.id, selectedSlotId.value)
    message.value = `门诊诊间预约成功：${updated.patientName} · ${updated.appointmentDate} ${updated.appointmentTime}（${updated.appointmentCode}），已生成二次分诊待报到记录`
    await loadContext()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '预约失败'
  }
}

onMounted(loadContext)
</script>

<template>
  <section class="page-header">
    <div>
      <div class="page-kicker">独立预约平台 · 门诊医生协同端</div>
      <h1 class="page-title">门诊医生医技预约 <span class="tag tag-blue">单患者诊间预约</span></h1>
    </div>
    <div class="header-meta">
      <PageTipButton
        storage-key="opd-medtech"
        :tips="['仅展示当前接诊患者已收费且未执行的检查医嘱，选择日期与时段即可完成诊间预约。']"
      />
      <span v-if="demoPatients.length" class="ctx-chip">
        切换传入患者：
        <select class="select" :value="patientId" @change="switchPatient(($event.target as HTMLSelectElement).value)">
          <option v-for="p in demoPatients" :key="p.patientId" :value="p.patientId">
            {{ p.patientName }}（{{ p.blacklisted ? '黑名单示例' : p.visitCode }}）
          </option>
        </select>
      </span>
    </div>
  </section>

  <section v-if="!patientId" class="pane">
    <div class="pane-body" style="padding: 36px 16px; text-align: center; color: var(--ehr-text-muted)">
      未传入患者参数（<code>patientId</code>），暂不展示患者与检查医嘱信息。
    </div>
  </section>

  <template v-else>
  <section v-if="patient" class="pane" style="margin-bottom: 12px">
    <div class="pane-body" style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px">
      <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
        <b style="font-size: 15px">{{ patient.patientName }}</b>
        <span class="tag tag-gray">{{ patient.genderAge }}</span>
        <span class="tag tag-blue">{{ patient.workgroup }}</span>
        <span>就诊号：<b>{{ patient.visitCode }}</b></span>
        <span>患者号：<b>{{ patient.patientId }}</b></span>
      </div>
      <span v-if="patient.blacklisted" class="tag tag-red">爽约黑名单（自动移出：{{ patient.blacklistAutoRelease }}）</span>
      <span v-else class="tag tag-green">预约信用正常</span>
    </div>
  </section>

  <div v-if="patient?.blacklisted" class="banner banner-danger">
    <span><b>该患者处于爽约黑名单中：</b>系统已阻断诊间新建预约。</span>
  </div>
  <div v-if="error" class="banner banner-danger"><span>{{ error }}</span></div>
  <div v-if="message" class="banner banner-info"><span>{{ message }}</span></div>

  <div class="split-grid doctor-split-grid">
    <section class="pane">
      <header class="pane-head"><b>该患者已收费且未执行的检查医嘱（{{ orders.length }}）</b></header>
      <div class="app-list">
        <div v-if="!orders.length" style="padding: 20px; text-align: center; color: var(--ehr-text-muted)">暂无已收费且未执行的检查医嘱</div>
        <button
          v-for="o in orders"
          :key="o.id"
          type="button"
          class="app-card"
          :class="{ active: selectedOrder?.id === o.id }"
          @click="pickOrder(o)"
        >
          <div class="app-card-top">
            <span class="tag tag-green">已收费</span>
            <span class="tag tag-blue">未执行</span>
            <span class="tag" :class="o.status === 'BOOKED' ? 'tag-green' : 'tag-cyan'">
              {{ o.status === 'BOOKED' ? '已预约' : '待预约' }}
            </span>
          </div>
          <div class="app-card-items">{{ o.items }}</div>
          <div class="app-card-sub"><span>{{ o.id }}</span><span>{{ o.execOrg }}</span></div>
          <div v-if="o.status === 'BOOKED'" class="app-card-note note-booked">
            已约：{{ o.appointmentDate }} {{ o.appointmentTime }} · {{ o.appointmentCode }}
          </div>
        </button>
      </div>
    </section>

    <section class="pane">
      <header class="pane-head">
        <b>选择检查时段{{ selectedOrder ? `（${selectedOrder.items}）` : '' }}</b>
        <select v-model="selectedGroup" class="select" @change="loadSlots">
          <option v-for="g in groups" :key="g.code" :value="g.code">{{ g.name }}（{{ g.poolType }}）</option>
        </select>
      </header>
      <div class="pane-body">
        <div class="day-strip">
          <button
            v-for="d in dates"
            :key="d"
            type="button"
            class="day-pill"
            :class="{ active: selectedDate === d }"
            @click="selectedDate = d; loadSlots()"
          >
            <b>{{ d }}</b>
          </button>
        </div>

        <div class="slot-grid">
          <div v-if="!slots.length" style="grid-column: 1 / -1; padding: 18px; text-align: center; color: var(--ehr-text-muted)">当日暂无可用号源时段</div>
          <button
            v-for="s in slots"
            :key="s.id"
            type="button"
            class="slot-btn"
            :class="{ active: selectedSlotId === s.id }"
            :disabled="s.locked || s.remain <= 0"
            @click="selectedSlotId = s.id"
          >
            <div class="slot-time">{{ s.time }}</div>
            <div class="slot-meta"><span>余 {{ s.remain }} / {{ s.total }}</span><span>{{ s.locked ? '内部锁定' : s.remain > 0 ? '可约' : '已满' }}</span></div>
          </button>
        </div>

        <div class="action-bar">
          <span style="color: var(--ehr-text-muted); font-size: 12px">
            {{ selectedOrder ? `当前预约：${patient?.patientName} · ${selectedOrder.items}` : '请选择检查医嘱' }}
          </span>
          <button type="button" class="btn btn-primary" :disabled="!canBook" @click="submitBooking">
            确认诊间预约
          </button>
        </div>
      </div>
    </section>
  </div>
  </template>
</template>

<style scoped>
.doctor-split-grid {
  grid-template-columns: 300px 1fr;
}

@media (max-width: 1100px) {
  .doctor-split-grid {
    grid-template-columns: 1fr;
  }
}
</style>
