<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import PageTipButton from '../components/PageTipButton.vue'
import { appointmentApi, type NurseOrderRow, type ServiceGroup, type SlotItem } from '../api/appointment'

const route = useRoute()
const workgroup = ref(((route.query.workgroupId as string) || (route.query.workgroup as string) || 'ALL').trim())
const workgroups = ref<string[]>([])
const leadMinutes = ref(60)
const rows = ref<NurseOrderRow[]>([])
const filterTab = ref<'all' | 'editable' | 'locked'>('all')
const keyword = ref('')
const selectedOrderId = ref('')

const groups = ref<ServiceGroup[]>([])
const dates = ref<string[]>([])
const slots = ref<SlotItem[]>([])
const selectedGroup = ref('MT-SG-CT')
const selectedDate = ref('')
const selectedSlotId = ref('')
const transport = ref('WHEELCHAIR')
const reason = ref('')
const prepNotes = ref<string[]>(['空腹 6 小时'])
const message = ref('')
const error = ref('')

const filteredRows = computed(() =>
  rows.value.filter((r) => {
    if (filterTab.value === 'editable' && r.locked) return false
    if (filterTab.value === 'locked' && !r.locked) return false
    const kw = keyword.value.trim().toLowerCase()
    if (!kw) return true
    return (
      r.order.patientName.toLowerCase().includes(kw) ||
      r.order.bedNo.toLowerCase().includes(kw) ||
      r.order.items.toLowerCase().includes(kw)
    )
  })
)

const activeRow = computed(() => rows.value.find((r) => r.order.id === selectedOrderId.value) ?? filteredRows.value[0] ?? null)

async function loadData() {
  error.value = ''
  try {
    const [res, gList, dList] = await Promise.all([
      appointmentApi.getNurseBookedOrders(workgroup.value),
      appointmentApi.getGroups(),
      appointmentApi.getDates(),
    ])
    leadMinutes.value = res.leadMinutes
    rows.value = res.items
    if (Array.isArray(res.workgroups)) {
      workgroups.value = res.workgroups
    }
    groups.value = gList
    dates.value = dList
    if (dList.length && !dList.includes(selectedDate.value)) {
      selectedDate.value = dList[0]
    }
    const current = rows.value.find((r) => r.order.id === selectedOrderId.value) ?? rows.value[0]
    if (current) {
      selectedOrderId.value = current.order.id
      selectedGroup.value = current.order.groupCode
      transport.value = current.order.transport
      prepNotes.value = [...(current.order.prepNotes ?? [])]
    }
    await loadSlots()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '加载护士预约列表失败'
  }
}

async function loadSlots() {
  if (!selectedGroup.value || !selectedDate.value) {
    slots.value = []
    selectedSlotId.value = ''
    return
  }
  try {
    slots.value = await appointmentApi.getSlots(selectedGroup.value, selectedDate.value)
    selectedSlotId.value = ''
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '加载号源时段失败'
  }
}

async function changeLeadMinutes(mins: number) {
  error.value = ''
  try {
    await appointmentApi.updateLeadMinutes(mins)
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '更新锁定阈值失败'
  }
}

async function pickRow(r: NurseOrderRow) {
  selectedOrderId.value = r.order.id
  selectedGroup.value = r.order.groupCode
  transport.value = r.order.transport
  prepNotes.value = [...(r.order.prepNotes ?? [])]
  await loadSlots()
}

async function confirmPrep() {
  if (!activeRow.value) return
  error.value = ''
  message.value = ''
  try {
    await appointmentApi.confirmNursePrep(activeRow.value.order.id, prepNotes.value)
    message.value = `已核对 ${activeRow.value.order.patientName} 的检查前准备`
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '操作失败'
  }
}

async function submitReschedule() {
  if (!activeRow.value || !selectedSlotId.value) return
  error.value = ''
  message.value = ''
  try {
    const updated = await appointmentApi.rescheduleByNurse({
      orderId: activeRow.value.order.id,
      newSlotId: selectedSlotId.value,
      transport: transport.value,
      reason: reason.value,
    })
    reason.value = ''
    message.value = `改约成功：${updated.patientName} -> ${updated.appointmentDate} ${updated.appointmentTime}`
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '改约失败'
  }
}

async function cancelOrder(orderId: string) {
  error.value = ''
  message.value = ''
  try {
    await appointmentApi.cancelByNurse(orderId)
    message.value = '已取消预约并回补号源'
    await loadData()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '取消失败'
  }
}

onMounted(loadData)
</script>

<template>
  <section class="page-header">
    <div>
      <div class="page-kicker">独立预约平台 · 住院护士工作组协同端</div>
      <h1 class="page-title">护士医技预约修改 <span class="tag tag-amber">已约未执行 · 时间窗锁定</span></h1>
    </div>
    <div class="header-meta">
      <PageTipButton
        storage-key="nurse-medtech-modify"
        :tips="[
          '仅展示住院护士工作组下已预约且未执行的医嘱。',
          `仅允许对距预约开始 ≥ ${leadMinutes} 分钟的医嘱修改预约时间。`,
        ]"
      />
      <span class="ctx-chip">
        工作组：
        <select v-model="workgroup" class="select" @change="loadData">
          <option value="ALL">全部护理工作组</option>
          <option v-for="wg in workgroups" :key="wg" :value="wg">{{ wg }}</option>
        </select>
      </span>
      <span class="ctx-chip">
        锁定阈值：
        <select :value="leadMinutes" class="select" @change="changeLeadMinutes(Number(($event.target as HTMLSelectElement).value))">
          <option :value="30">30 分钟内不可改</option>
          <option :value="60">60 分钟内不可改</option>
          <option :value="120">120 分钟内不可改</option>
        </select>
      </span>
    </div>
  </section>

  <div v-if="error" class="banner banner-danger"><span>{{ error }}</span></div>
  <div v-if="message" class="banner banner-info"><span>{{ message }}</span></div>

  <div class="split-grid nurse-split-grid">
    <section class="pane">
      <div class="subtabs">
        <button type="button" class="subtab" :class="{ active: filterTab === 'all' }" @click="filterTab = 'all'">
          全部已约未执行 ({{ rows.length }})
        </button>
        <button type="button" class="subtab" :class="{ active: filterTab === 'editable' }" @click="filterTab = 'editable'">
          可修改 ({{ rows.filter((r) => !r.locked).length }})
        </button>
        <button type="button" class="subtab" :class="{ active: filterTab === 'locked' }" @click="filterTab = 'locked'">
          临近锁定 ({{ rows.filter((r) => r.locked).length }})
        </button>
      </div>
      <div class="filter-row">
        <input v-model="keyword" class="input" style="flex: 1" placeholder="患者姓名 / 床号 / 项目" />
      </div>
      <div class="app-list">
        <div v-if="!filteredRows.length" style="padding: 20px; text-align: center; color: var(--ehr-text-muted)">暂无符合条件的已预约医嘱</div>
        <div
          v-for="r in filteredRows"
          :key="r.order.id"
          class="app-card"
          :class="{ active: activeRow?.order.id === r.order.id }"
          @click="pickRow(r)"
        >
          <div class="app-card-top">
            <b>{{ r.order.patientName }}</b>
            <span class="tag tag-gray">{{ r.order.bedNo }}</span>
            <span class="tag tag-blue">未执行</span>
            <span class="tag" :class="r.locked ? 'tag-red' : 'tag-green'">
              {{ r.locked ? `距预约 ${r.order.minutesUntil}分 · 锁定` : '可修改' }}
            </span>
          </div>
          <div class="app-card-items">{{ r.order.items }}</div>
          <div class="app-card-sub">
            <span>{{ r.order.appointmentDate }} {{ r.order.appointmentTime }}</span>
            <span>距开始：{{ r.order.minutesUntil }} 分钟</span>
          </div>
          <div class="app-card-note" :class="r.locked ? 'note-warn' : 'note-booked'" style="display: flex; justify-content: space-between; align-items: center">
            <span>{{ r.order.source }} · {{ r.order.appointmentCode }}</span>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              :disabled="r.locked"
              @click.stop="cancelOrder(r.order.id)"
            >
              取消预约
            </button>
          </div>
        </div>
      </div>
    </section>

    <section class="pane">
      <header class="pane-head">
        <b>已预约未执行医嘱 · 时间修改与核对区</b>
        <select v-model="selectedGroup" class="select" :disabled="activeRow?.locked" @change="loadSlots">
          <option v-for="g in groups" :key="g.code" :value="g.code">{{ g.name }}</option>
        </select>
      </header>
      <div class="pane-body">
        <div v-if="activeRow?.locked" class="banner banner-danger">
          <span>
            <b>医院规则拦截：</b>该预约距开始仅剩 <b>{{ activeRow.order.minutesUntil }} 分钟</b>，小于医院设定的最小提前修改时长（<b>{{ leadMinutes }} 分钟</b>），已锁定时间修改与取消。
          </span>
        </div>

        <div v-if="activeRow && activeRow.order.status === 'DOCTOR_BOOKED'" class="form-box" style="background: #fffbeb; border-color: #fde68a">
          <div style="font-weight: 700; margin-bottom: 6px">住院医生已预约，请核对检查前准备</div>
          <div style="display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 10px">
            <label v-for="item in ['空腹 6 小时', '去除金属物品', '留置静脉通道', '携带病历与过敏卡']" :key="item">
              <input v-model="prepNotes" type="checkbox" :value="item" /> {{ item }}
            </label>
          </div>
          <button type="button" class="btn btn-primary btn-sm" @click="confirmPrep">确认准备就绪</button>
        </div>

        <div class="day-strip">
          <button
            v-for="d in dates"
            :key="d"
            type="button"
            class="day-pill"
            :class="{ active: selectedDate === d }"
            :disabled="activeRow?.locked"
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
            :disabled="s.locked || s.remain <= 0 || activeRow?.locked"
            @click="selectedSlotId = s.id"
          >
            <div class="slot-time">{{ s.time }}</div>
            <div class="slot-meta"><span>余 {{ s.remain }} / {{ s.total }}</span><span>{{ s.locked ? '内部锁定' : s.remain > 0 ? '可约' : '已满' }}</span></div>
          </button>
        </div>

        <div class="form-box">
          <div class="form-grid">
            <div class="field">
              <label>修改转运方式</label>
              <select v-model="transport" class="select" style="width: 100%" :disabled="activeRow?.locked">
                <option value="WALK">步行</option>
                <option value="WHEELCHAIR">轮椅</option>
                <option value="STRETCHER">平车</option>
                <option value="BED">床旁免转运</option>
              </select>
            </div>
            <div class="field">
              <label>改约原因（必填留痕）</label>
              <input v-model="reason" class="input" style="width: 100%" :disabled="activeRow?.locked" placeholder="如：与手术冲突 / 患者状态调整" />
            </div>
          </div>
        </div>

        <div class="action-bar">
          <span style="color: var(--ehr-text-muted); font-size: 12px">
            {{ activeRow ? `当前编辑：${activeRow.order.patientName}（${activeRow.order.appointmentCode}）` : '请选择记录' }}
          </span>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="!activeRow || activeRow.locked || !selectedSlotId"
            @click="submitReschedule"
          >
            确认修改预约时间
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.nurse-split-grid {
  grid-template-columns: 356px 1fr;
}

.nurse-split-grid :deep(.subtab) {
  padding: 9px 8px;
  font-size: 12px;
  white-space: nowrap;
}

:deep(.page-title) {
  white-space: nowrap;
}

@media (max-width: 1100px) {
  .nurse-split-grid {
    grid-template-columns: 1fr;
  }
}
</style>
