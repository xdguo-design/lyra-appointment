<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PageTipButton from '../components/PageTipButton.vue'
import { appointmentApi, type CompanionOrder, type CompanionStaff } from '../api/appointment'

const todayStr = () => new Date().toISOString().slice(0, 10)

const orders = ref<CompanionOrder[]>([])
const staff = ref<CompanionStaff[]>([])
const selectedOrderId = ref('')
const selectedStaffId = ref('')
const showNewForm = ref(false)
const newPatient = ref('')
const newPkg = ref('半日全程陪诊（含取报告）')
const newSlot = ref(`${todayStr()} 09:00-12:00`)
const newLocation = ref('门诊一楼导诊台')
const message = ref('')
const error = ref('')

const selectedOrder = computed(() => orders.value.find((o) => o.id === selectedOrderId.value) ?? orders.value[0] ?? null)

const orderStatusMap: Record<string, { label: string; cls: string }> = {
  PENDING: { label: '待派单', cls: 'tag-cyan' },
  ASSIGNED: { label: '已派单', cls: 'tag-blue' },
  IN_SERVICE: { label: '陪诊中', cls: 'tag-amber' },
  DONE: { label: '已完成', cls: 'tag-green' },
}

const staffStatusMap: Record<string, string> = {
  IDLE: '空闲',
  BUSY: '忙碌',
}

async function loadData() {
  error.value = ''
  try {
    const res = await appointmentApi.getCompanionOverview()
    orders.value = res.orders
    staff.value = res.staff
    if (!orders.value.some((o) => o.id === selectedOrderId.value)) {
      selectedOrderId.value = orders.value[0]?.id ?? ''
    }
    if (!staff.value.some((s) => s.id === selectedStaffId.value)) {
      selectedStaffId.value = staff.value.find((s) => s.status === 'IDLE')?.id ?? staff.value[0]?.id ?? ''
    }
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '加载陪诊信息失败'
  }
}

async function createOrder() {
  error.value = ''
  try {
    const created = await appointmentApi.createCompanionOrder({
      patientName: newPatient.value,
      pkg: newPkg.value,
      timeSlot: newSlot.value,
      location: newLocation.value,
    })
    newPatient.value = ''
    showNewForm.value = false
    selectedOrderId.value = created.id
    message.value = `已创建陪诊预约单：${created.id}`
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '创建陪诊单失败'
  }
}

async function assign() {
  if (!selectedOrder.value || !selectedStaffId.value) return
  error.value = ''
  try {
    await appointmentApi.assignCompanion(selectedOrder.value.id, selectedStaffId.value)
    message.value = '派单成功'
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '派单失败'
  }
}

async function updateStatus(id: string, status: string) {
  error.value = ''
  try {
    await appointmentApi.updateCompanionStatus(id, status)
    message.value = '状态已更新'
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '更新状态失败'
  }
}

onMounted(loadData)
</script>

<template>
  <section class="page-header">
    <div>
      <div class="page-kicker">独立预约平台 · 陪诊预约与派单</div>
      <h1 class="page-title">陪诊预约与派单 <span class="tag tag-green">独立运行</span></h1>
    </div>
    <div class="header-meta">
      <PageTipButton
        storage-key="companion-booking"
        :tips="['可新建陪诊预约单并为预约单指派陪诊员，管理院内接送与服务闭环。']"
      />
      <button type="button" class="btn btn-primary" @click="showNewForm = !showNewForm">+ 新建陪诊预约</button>
    </div>
  </section>

  <section v-if="showNewForm" class="pane" style="margin-bottom: 12px">
    <header class="pane-head"><b>新建陪诊预约单</b></header>
    <div class="pane-body">
      <div class="form-grid" style="grid-template-columns: repeat(4, 1fr)">
        <div class="field"><label>患者姓名</label><input v-model="newPatient" class="input" style="width: 100%" placeholder="患者姓名" /></div>
        <div class="field"><label>陪诊套餐</label><input v-model="newPkg" class="input" style="width: 100%" /></div>
        <div class="field"><label>预约时段</label><input v-model="newSlot" class="input" style="width: 100%" /></div>
        <div class="field"><label>接送地点</label><input v-model="newLocation" class="input" style="width: 100%" /></div>
      </div>
      <div style="margin-top: 10px; text-align: right">
        <button type="button" class="btn btn-primary btn-sm" @click="createOrder">提交陪诊预约</button>
      </div>
    </div>
  </section>

  <div v-if="error" class="banner banner-danger"><span>{{ error }}</span></div>
  <div v-if="message" class="banner banner-info"><span>{{ message }}</span></div>

  <div class="split-grid compact-split-grid">
    <section class="pane">
      <header class="pane-head"><b>陪诊预约单（{{ orders.length }}）</b></header>
      <div class="app-list">
        <div v-if="!orders.length" class="empty-tip">暂无陪诊预约单</div>
        <button
          v-for="o in orders"
          :key="o.id"
          type="button"
          class="app-card"
          :class="{ active: selectedOrder?.id === o.id }"
          @click="selectedOrderId = o.id"
        >
          <div class="app-card-top">
            <b>{{ o.patientName }}</b>
            <span class="tag tag-gray">{{ o.patientTag }}</span>
            <span class="tag" :class="orderStatusMap[o.status]?.cls ?? 'tag-blue'">{{ orderStatusMap[o.status]?.label ?? o.status }}</span>
          </div>
          <div class="app-card-items">{{ o.pkg }}</div>
          <div class="app-card-sub"><span>{{ o.timeSlot }}</span><span>{{ o.location }}</span></div>
          <div v-if="o.staffName" class="app-card-note note-booked">陪诊员：{{ o.staffName }} · {{ o.id }}</div>
        </button>
      </div>
    </section>

    <section class="pane">
      <header class="pane-head"><b>陪诊员排班与派单操作</b></header>
      <div class="pane-body">
        <div v-if="selectedOrder" class="form-box" style="display: flex; justify-content: space-between; align-items: center">
          <div>
            <b>{{ selectedOrder.id }}</b> · {{ selectedOrder.patientName }}（{{ selectedOrder.pkg }}）
          </div>
          <div style="display: flex; gap: 6px">
            <button v-if="selectedOrder.status === 'ASSIGNED'" type="button" class="btn btn-primary btn-sm" @click="updateStatus(selectedOrder.id, 'IN_SERVICE')">
              开始陪诊
            </button>
            <button v-if="selectedOrder.status === 'IN_SERVICE'" type="button" class="btn btn-primary btn-sm" @click="updateStatus(selectedOrder.id, 'DONE')">
              完成服务
            </button>
          </div>
        </div>

        <div class="slot-grid staff-grid">
          <div v-if="!staff.length" class="empty-tip">暂无排班陪诊员</div>
          <button
            v-for="s in staff"
            :key="s.id"
            type="button"
            class="app-card"
            :class="{ active: selectedStaffId === s.id }"
            @click="selectedStaffId = s.id"
          >
            <div class="app-card-top">
              <b>{{ s.name }}</b>
              <span class="tag tag-blue">{{ s.level }}</span>
              <span class="tag" :class="s.status === 'IDLE' ? 'tag-green' : 'tag-amber'">{{ staffStatusMap[s.status] ?? s.status }}</span>
            </div>
            <div class="app-card-sub"><span>{{ s.shift }}</span><span>⭐ {{ s.rating }}</span></div>
            <div class="staff-skills">{{ s.skills }}</div>
          </button>
        </div>

        <div class="action-bar">
          <span class="action-hint">选择待派单预约与陪诊员后确认派单</span>
          <button type="button" class="btn btn-primary" :disabled="!selectedOrder || selectedOrder.status !== 'PENDING' || !selectedStaffId" @click="assign">
            确认派单
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.compact-split-grid { grid-template-columns: 340px 1fr; }
.staff-grid { grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
.staff-skills { font-size: 11.5px; color: var(--ehr-text-secondary); margin-top: 2px; }
.action-hint { font-size: 12px; color: var(--ehr-text-muted); }
.empty-tip { grid-column: 1 / -1; text-align: center; color: var(--ehr-text-muted); padding: 28px 12px; font-size: 12px; }
@media (max-width: 1100px) { .compact-split-grid { grid-template-columns: 1fr; } }
</style>
