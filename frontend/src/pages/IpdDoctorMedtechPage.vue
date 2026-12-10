<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import PageTipButton from '../components/PageTipButton.vue'
import { appointmentApi, type IpdOrder, type IpdPatient, type ServiceGroup, type SlotItem } from '../api/appointment'

const route = useRoute()
const patientId = ref(((route.query.patientId as string) || '').trim())

const patient = ref<IpdPatient | null>(null)
const demoPatients = ref<IpdPatient[]>([])
const orders = ref<IpdOrder[]>([])
const selectedOrderId = ref('')
const groups = ref<ServiceGroup[]>([])
const dates = ref<string[]>([])
const slots = ref<SlotItem[]>([])

const selectedGroup = ref('MT-SG-CT')
const selectedDate = ref('')
const selectedSlotId = ref('')
const priority = ref('NORMAL')
const transport = ref('WHEELCHAIR')
const clinicalNote = ref('')
const message = ref('')
const error = ref('')

const selectedOrder = computed(() => orders.value.find((o) => o.id === selectedOrderId.value) ?? orders.value[0] ?? null)
const canBook = computed(() => !!selectedOrder.value && selectedOrder.value.status === 'UNBOOKED' && !!selectedSlotId.value)

async function loadContext() {
  error.value = ''
  const [ctx, gList, dList] = await Promise.all([
    appointmentApi.getIpdPatientOrders(patientId.value),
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
  const first = ctx.orders.find((o) => o.status === 'UNBOOKED') ?? ctx.orders[0]
  if (first) {
    await pickOrder(first)
  } else {
    await loadSlots()
  }
}

async function loadSlots() {
  slots.value = await appointmentApi.getSlots(selectedGroup.value, selectedDate.value)
  selectedSlotId.value = ''
}

async function pickOrder(o: IpdOrder) {
  selectedOrderId.value = o.id
  selectedGroup.value = o.groupCode
  priority.value = o.priority
  transport.value = o.transport
  clinicalNote.value = o.clinicalNote
  await loadSlots()
}

async function switchPatient(id: string) {
  patientId.value = id
  await loadContext()
}

async function submitBooking() {
  if (!selectedOrder.value || !selectedSlotId.value) return
  error.value = ''
  message.value = ''
  try {
    const updated = await appointmentApi.bookIpd({
      orderId: selectedOrder.value.id,
      slotId: selectedSlotId.value,
      priority: priority.value,
      transport: transport.value,
      clinicalNote: clinicalNote.value,
    })
    message.value = `住院医生预约成功：${updated.patientName}（${updated.appointmentCode}），已同步至护士站并生成二次分诊`
    await loadContext()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '预约失败'
  }
}

async function cancelBooking(orderId: string) {
  error.value = ''
  message.value = ''
  try {
    await appointmentApi.cancelIpd(orderId)
    message.value = '已撤回预约并回补号源'
    await loadContext()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '撤回失败'
  }
}

onMounted(loadContext)
</script>

<template>
  <section class="page-header">
    <div>
      <div class="page-kicker">独立预约平台 · 住院医生协同端</div>
      <h1 class="page-title">住院医生医技预约 <span class="tag tag-green">单患者 · 医护协同</span></h1>
    </div>
    <div class="header-meta">
      <PageTipButton
        storage-key="ipd-medtech"
        :tips="['展示当前住院患者的检查医嘱，锁定检查时段并标注优先级、转运方式与注意事项后将实时同步至护士工作台。']"
      />
      <span v-if="demoPatients.length" class="ctx-chip">
        切换传入患者：
        <select class="select" :value="patientId" @change="switchPatient(($event.target as HTMLSelectElement).value)">
          <option v-for="p in demoPatients" :key="p.patientId" :value="p.patientId">{{ p.patientName }}（{{ p.bedNo }}）</option>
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
    <div class="pane-body" style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
      <b style="font-size: 15px">{{ patient.patientName }}</b>
      <span class="tag tag-gray">{{ patient.genderAge }}</span>
      <span class="tag tag-blue">{{ patient.bedNo }}</span>
      <span>住院号：<b>{{ patient.patientId }}</b></span>
      <span>主管医生：<b>{{ patient.doctor }}</b></span>
      <span>诊断：<b>{{ patient.diagnosis }}</b></span>
    </div>
  </section>

  <div v-if="error" class="banner banner-danger"><span>{{ error }}</span></div>
  <div v-if="message" class="banner banner-info"><span>{{ message }}</span></div>

  <div class="split-grid doctor-split-grid">
    <section class="pane">
      <header class="pane-head"><b>该患者检查医嘱（{{ orders.length }}）</b></header>
      <div class="app-list">
        <div v-if="!orders.length" style="padding: 20px; text-align: center; color: var(--ehr-text-muted)">暂无检查医嘱</div>
        <button
          v-for="o in orders"
          :key="o.id"
          type="button"
          class="app-card"
          :class="{ active: selectedOrder?.id === o.id }"
          @click="pickOrder(o)"
        >
          <div class="app-card-top">
            <span class="tag" :class="o.priority === 'URGENT' ? 'tag-red' : o.priority === 'BEDSIDE' ? 'tag-amber' : 'tag-gray'">
              {{ o.priority === 'URGENT' ? '加急' : o.priority === 'BEDSIDE' ? '床旁' : '普通' }}
            </span>
            <span class="tag" :class="o.status === 'UNBOOKED' ? 'tag-cyan' : o.status === 'DOCTOR_BOOKED' ? 'tag-amber' : 'tag-green'">
              {{ o.status === 'UNBOOKED' ? '待预约' : o.status === 'DOCTOR_BOOKED' ? '医生已约·待护士核对' : '护士已确认' }}
            </span>
          </div>
          <div class="app-card-items">{{ o.items }}</div>
          <div class="app-card-sub"><span>{{ o.id }}</span><span>部位：{{ o.bodyPart }}</span></div>
          <div v-if="o.status !== 'UNBOOKED'" class="app-card-note note-booked">
            已约：{{ o.appointmentDate }} {{ o.appointmentTime }} · {{ o.appointmentCode }}
          </div>
        </button>
      </div>
    </section>

    <section class="pane">
      <header class="pane-head">
        <b>选择检查时段与医护协同信息</b>
        <select v-model="selectedGroup" class="select" @change="loadSlots">
          <option v-for="g in groups" :key="g.code" :value="g.code">{{ g.name }}</option>
        </select>
      </header>
      <div class="pane-body">
        <div v-if="selectedOrder && selectedOrder.status !== 'UNBOOKED'" class="banner banner-info">
          <span>该医嘱已预约（{{ selectedOrder.appointmentDate }} {{ selectedOrder.appointmentTime }}）。</span>
          <button type="button" class="btn btn-danger btn-sm" @click="cancelBooking(selectedOrder.id)">撤回预约</button>
        </div>

        <div class="day-strip">
          <button v-for="d in dates" :key="d" type="button" class="day-pill" :class="{ active: selectedDate === d }" @click="selectedDate = d; loadSlots()">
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

        <div class="form-box">
          <div class="form-grid">
            <div class="field">
              <label>检查优先级</label>
              <select v-model="priority" class="select" style="width: 100%">
                <option value="NORMAL">普通预约</option>
                <option value="URGENT">加急检查</option>
                <option value="BEDSIDE">床旁检查</option>
              </select>
            </div>
            <div class="field">
              <label>患者转运方式</label>
              <select v-model="transport" class="select" style="width: 100%">
                <option value="WALK">步行</option>
                <option value="WHEELCHAIR">轮椅</option>
                <option value="STRETCHER">平车</option>
                <option value="BED">床旁免转运</option>
              </select>
            </div>
          </div>
          <div class="field" style="margin-top: 10px">
            <label>临床注意事项 / 禁忌提醒</label>
            <input v-model="clinicalNote" class="input" style="width: 100%" placeholder="同步至护士站与医技执行端" />
          </div>
        </div>

        <div class="action-bar">
          <span style="color: var(--ehr-text-muted); font-size: 12px">提交后同步至护士医技预约修改列表</span>
          <button type="button" class="btn btn-primary" :disabled="!canBook" @click="submitBooking">确认住院医生预约</button>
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
