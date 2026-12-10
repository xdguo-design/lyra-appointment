<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import PageTipButton from '../components/PageTipButton.vue'
import {
  medtechScheduleApi,
  type GenerateSource,
  type HolidayKind,
  type HolidayWarning,
  type ScheduleCalendar,
  type ScheduleDayRow,
  type ScheduleGroupRow,
  type ScheduleHolidayView,
  type ScheduleSlotRow,
  type ScheduleWorkspace,
} from '../api/medtechSchedule'

const loading = ref(false)
const busy = ref(false)
const error = ref('')
const message = ref('')

const workspace = ref<ScheduleWorkspace | null>(null)
const calendar = ref<ScheduleCalendar | null>(null)
const groupCode = ref('')
const selectedDate = ref('')
const viewMode = ref<'timeline' | 'table'>('timeline')
const weekStart = ref(startOfWeek(new Date()))

const groups = computed(() => workspace.value?.groups ?? [])
const currentGroup = computed(() => groups.value.find((g) => g.groupCode === groupCode.value) ?? null)
const days = computed<ScheduleDayRow[]>(() => calendar.value?.days ?? [])
const selectedDay = computed(() => days.value.find((d) => d.date === selectedDate.value) ?? days.value[0] ?? null)

function flash(text: string) {
  message.value = text
  error.value = ''
  window.setTimeout(() => { if (message.value === text) message.value = '' }, 3200)
}

async function run(action: () => Promise<void>) {
  error.value = ''
  try {
    await action()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '操作失败'
  }
}

// ---- 日期工具（周一为首日，与 EHR 排班页一致） ----

function startOfWeek(date: Date): string {
  const copy = new Date(date)
  const day = copy.getDay() || 7
  copy.setDate(copy.getDate() - (day - 1))
  return toIso(copy)
}

function toIso(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function addDays(iso: string, offset: number): string {
  const date = new Date(`${iso}T00:00:00`)
  date.setDate(date.getDate() + offset)
  return toIso(date)
}

function shiftWeek(offset: number) {
  weekStart.value = offset === 0 ? startOfWeek(new Date()) : addDays(weekStart.value, offset * 7)
  void loadCalendar()
}

const weekDays = computed(() => {
  const start = weekStart.value
  return Array.from({ length: 7 }, (_, index) => start ? addDays(start, index) : '')
})

const weekLabel = computed(() => {
  const start = weekStart.value
  if (!start) return ''
  return `${start} ~ ${addDays(start, 6)}`
})

const weekIsCurrent = computed(() => weekStart.value === startOfWeek(new Date()))

const windowSummary = computed(() => {
  const rows = days.value
  const scheduled = rows.filter((day) => day.slotCount > 0 && !day.closed && day.holiday !== 'HOLIDAY').length
  const full = rows.filter(dayIsFull)
  const idle = rows.filter((day) => day.closed || day.holiday === 'HOLIDAY').length
  return {
    scheduled,
    idle,
    full,
    fullText: full.length ? `已约满 ${full.length} 天（${full.map((d) => d.date.slice(5)).join('、')}）` : '无约满日',
  }
})

// ---- 加载 ----

async function loadWorkspace() {
  loading.value = true
  try {
    workspace.value = await medtechScheduleApi.workspace()
    if (!groupCode.value && groups.value.length) {
      groupCode.value = groups.value[0].groupCode
    }
  } finally {
    loading.value = false
  }
}

async function loadCalendar() {
  if (!groupCode.value) return
  const from = weekStart.value || toIso(new Date())
  const to = addDays(from, 6)
  await run(async () => {
    calendar.value = await medtechScheduleApi.calendar(groupCode.value, from, to)
    if (!selectedDate.value || !calendar.value.days.some((d) => d.date === selectedDate.value)) {
      selectedDate.value = calendar.value.days[0]?.date ?? from
    }
  })
}

async function reload() {
  await run(async () => {
    await loadWorkspace()
    await loadCalendar()
  })
}

async function onGroupChange(code: string) {
  groupCode.value = code
  selectedDate.value = ''
  await loadCalendar()
}

function pickDate(day: ScheduleDayRow) {
  selectedDate.value = day.date
}

// ---- 号源渲染 ----

function dayRemaining(day: ScheduleDayRow): number {
  return day.slots.reduce((sum, slot) => sum + slot.remaining, 0)
}

function dayIsFull(day: ScheduleDayRow): boolean {
  if (!day.slots.length || day.closed || day.holiday === 'HOLIDAY') return false
  return day.slots.every((slot) => !slot.open || slot.remaining <= 0)
}

function poolRatio(slot: ScheduleSlotRow): number {
  if (!slot.canNum) return 0
  return slot.remaining / slot.canNum
}

function poolTone(slot: ScheduleSlotRow): string {
  if (!slot.open || slot.remaining <= 0) return 'off'
  const ratio = poolRatio(slot)
  if (ratio >= 0.7) return 'full'
  if (ratio >= 0.3) return 'mid'
  return 'low'
}

function poolTitle(slot: ScheduleSlotRow): string {
  if (!slot.quantityPool) return slot.reservedFlag ? '已占用' : '空位'
  return `余 ${slot.remaining} / ${slot.canNum}`
}

function poolRatioText(slot: ScheduleSlotRow): string {
  return `${Math.round(poolRatio(slot) * 100)}%`
}

const slotRows = computed(() => selectedDay.value?.slots ?? [])

// ---- 停诊 / 恢复 / 复制上周 ----

const closeModalOpen = ref(false)
const closeReason = ref('')

function openClose() {
  closeReason.value = ''
  closeModalOpen.value = true
}

async function confirmClose() {
  if (!selectedDay.value) return
  busy.value = true
  await run(async () => {
    const result = await medtechScheduleApi.closeDay(groupCode.value, selectedDay.value!.date, closeReason.value.trim() || null)
    flash(result.reply)
    closeModalOpen.value = false
    await reload()
  }).finally(() => { busy.value = false })
}

async function doReopen() {
  if (!selectedDay.value) return
  busy.value = true
  await run(async () => {
    const result = await medtechScheduleApi.reopenDay(groupCode.value, selectedDay.value!.date)
    flash(result.reply)
    await reload()
  }).finally(() => { busy.value = false })
}

async function doCopyLastWeek() {
  if (!selectedDay.value) return
  busy.value = true
  await run(async () => {
    const result = await medtechScheduleApi.copyLastWeek(groupCode.value, selectedDay.value!.date)
    flash(result.reply)
    await reload()
  }).finally(() => { busy.value = false })
}

async function toggleSlot(slot: ScheduleSlotRow, open: boolean) {
  busy.value = true
  await run(async () => {
    const result = await medtechScheduleApi.updateSlotStatus(slot.slotCode, open ? 'OPEN' : 'SUSPENDED')
    flash(result.reply)
    await loadCalendar()
  }).finally(() => { busy.value = false })
}

// ---- 容量调整 ----

const capacityOpen = ref(false)
const capacitySlot = ref<ScheduleSlotRow | null>(null)
const capacityValue = ref(0)

function editCapacity(slot: ScheduleSlotRow) {
  if (!slot.quantityPool) return
  capacitySlot.value = slot
  capacityValue.value = slot.canNum
  capacityOpen.value = true
}

async function confirmCapacity() {
  if (!capacitySlot.value) return
  busy.value = true
  await run(async () => {
    const result = await medtechScheduleApi.updateSlotCapacity(capacitySlot.value!.slotCode, capacityValue.value)
    flash(result.reply)
    capacityOpen.value = false
    await loadCalendar()
  }).finally(() => { busy.value = false })
}

// ---- 生成排班 ----

const generateOpen = ref(false)
const generateSource = ref<GenerateSource>('TEMPLATE')
const generateDays = ref(7)
const generateFrom = ref('')
const generateWarnings = ref<HolidayWarning[]>([])
const generateHints = ref<{ date: string; weekday: string; note: string }[]>([])

function openGenerate() {
  if (!currentGroup.value) return
  generateSource.value = 'TEMPLATE'
  generateDays.value = currentGroup.value.appointDays
  generateFrom.value = ''
  generateWarnings.value = []
  generateHints.value = []
  generateOpen.value = true
}

async function confirmGenerate() {
  if (!currentGroup.value) return
  busy.value = true
  await run(async () => {
    const result = await medtechScheduleApi.generate(
      groupCode.value,
      generateDays.value,
      generateSource.value,
      generateFrom.value || undefined,
    )
    generateWarnings.value = result.warnings ?? []
    generateHints.value = result.holidayHints ?? []
    flash(result.reply)
    await reload()
    if (!generateWarnings.value.length && !generateHints.value.length) generateOpen.value = false
  }).finally(() => { busy.value = false })
}

// ---- 模板抽屉 ----

interface PeriodDraft { name: string; start: string; end: string }

const templateOpen = ref(false)
const templateForm = reactive({
  slotMinutes: 30,
  periods: [] as PeriodDraft[],
  appointDays: 7,
  autoLeadDays: 14,
})

const templateFacts = ref<ScheduleGroupRow | null>(null)

function openTemplate() {
  if (!currentGroup.value) return
  const group = currentGroup.value
  templateFacts.value = group
  templateForm.slotMinutes = group.slotMinutes
  templateForm.appointDays = group.appointDays
  templateForm.autoLeadDays = group.autoLeadDays
  const periods = group.periods ?? []
  templateForm.periods = periods.length
    ? periods.map((p) => ({ name: p.name, start: p.start, end: p.end }))
    : [{ name: '上午', start: group.workStart, end: group.restStart ?? group.workEnd },
       ...(group.restEnd ? [{ name: '下午', start: group.restEnd, end: group.workEnd }] : [])]
  templateOpen.value = true
}

function addPeriod() {
  templateForm.periods.push({ name: '', start: '18:30', end: '21:00' })
}

function removePeriod(index: number) {
  if (templateForm.periods.length <= 1) return
  templateForm.periods.splice(index, 1)
}

const periodWarnings = computed(() => {
  const warnings: string[] = []
  let previousEnd = ''
  for (const period of templateForm.periods) {
    if (!period.start || !period.end) continue
    if (period.start >= period.end) warnings.push(`时段「${period.name || period.start}」开始时间必须早于结束时间`)
    if (previousEnd && previousEnd > period.start) warnings.push(`时段「${period.name || period.start}」与上一段重叠`)
    previousEnd = period.end
  }
  return warnings
})

async function saveTemplate() {
  if (!currentGroup.value) return
  if (periodWarnings.value.length) { error.value = '出诊时段存在重叠或起止错误，请先修正'; return }
  busy.value = true
  const group = currentGroup.value
  await run(async () => {
    const periodDefs = templateForm.periods
      .filter((p) => p.start && p.end)
      .map((p) => `${p.name ? p.name + '|' : ''}${p.start}-${p.end}`)
      .join(';')
    const first = templateForm.periods[0]
    const last = templateForm.periods[templateForm.periods.length - 1]
    await medtechScheduleApi.saveGroup({
      groupCode: group.groupCode,
      groupName: group.groupName,
      execOrg: group.execOrg,
      appointType: group.appointType,
      appointMode: group.appointMode,
      seatNum: group.seatNum,
      appointDays: templateForm.appointDays,
      delayAppointMinutes: group.delayAppointMinutes,
      slotMinutes: templateForm.slotMinutes,
      slotCapacity: group.slotCapacity,
      workStart: first.start,
      workEnd: last.end,
      restStart: templateForm.periods.length >= 2 ? first.end : null,
      restEnd: templateForm.periods.length >= 2 ? templateForm.periods[1].start : null,
      periodDefs,
      enabled: group.enabled,
      autoEnabled: group.autoEnabled,
      autoSource: group.autoSource as GenerateSource,
      autoLeadDays: templateForm.autoLeadDays,
    })
    flash('排班模板已保存')
    templateOpen.value = false
    await reload()
  }).finally(() => { busy.value = false })
}

// ---- 自动排班 ----

const autoOpen = ref(false)
const autoForm = reactive({ autoEnabled: false, autoSource: 'TEMPLATE' as GenerateSource, autoLeadDays: 14 })

function openAuto() {
  if (!currentGroup.value) return
  autoForm.autoEnabled = currentGroup.value.autoEnabled
  autoForm.autoSource = currentGroup.value.autoSource as GenerateSource
  autoForm.autoLeadDays = currentGroup.value.autoLeadDays || currentGroup.value.appointDays
  autoOpen.value = true
}

async function saveAuto() {
  if (!currentGroup.value) return
  busy.value = true
  const group = currentGroup.value
  await run(async () => {
    await medtechScheduleApi.saveGroup({
      groupCode: group.groupCode,
      groupName: group.groupName,
      execOrg: group.execOrg,
      appointType: group.appointType,
      appointMode: group.appointMode,
      seatNum: group.seatNum,
      appointDays: group.appointDays,
      delayAppointMinutes: group.delayAppointMinutes,
      slotMinutes: group.slotMinutes,
      slotCapacity: group.slotCapacity,
      workStart: group.workStart,
      workEnd: group.workEnd,
      restStart: group.restStart,
      restEnd: group.restEnd,
      periodDefs: group.periodDefs ?? undefined,
      enabled: group.enabled,
      autoEnabled: autoForm.autoEnabled,
      autoSource: autoForm.autoSource,
      autoLeadDays: autoForm.autoLeadDays,
    })
    flash('自动排班设置已保存')
    autoOpen.value = false
    await reload()
  }).finally(() => { busy.value = false })
}

async function runAutoNow() {
  busy.value = true
  await run(async () => {
    const result = await medtechScheduleApi.runAuto()
    flash(result.reply)
    await reload()
  }).finally(() => { busy.value = false })
}

// ---- 节假日 ----

const holidayOpen = ref(false)
const holidayView = ref<ScheduleHolidayView | null>(null)
const holidayDate = ref('')
const holidayKind = ref<HolidayKind>('HOLIDAY')
const holidayReason = ref('')

async function openHoliday() {
  holidayOpen.value = true
  holidayDate.value = selectedDay.value?.date ?? addDays(weekStart.value, 0)
  holidayKind.value = 'HOLIDAY'
  holidayReason.value = ''
  await loadHolidays()
}

async function loadHolidays() {
  if (!groupCode.value) return
  const from = weekStart.value
  await run(async () => {
    holidayView.value = await medtechScheduleApi.holidays(groupCode.value, from, addDays(from, 6))
  })
}

async function confirmHoliday() {
  if (!holidayDate.value) return
  busy.value = true
  await run(async () => {
    const result = await medtechScheduleApi.saveHoliday(
      groupCode.value,
      holidayDate.value,
      holidayKind.value,
      holidayReason.value.trim() || null,
    )
    flash(result.reply)
    await loadHolidays()
    await reload()
  }).finally(() => { busy.value = false })
}

async function removeHolidayRow(date: string) {
  busy.value = true
  await run(async () => {
    const result = await medtechScheduleApi.removeHoliday(groupCode.value, date)
    flash(result.reply)
    await loadHolidays()
    await reload()
  }).finally(() => { busy.value = false })
}

async function quickRegister(date: string, kind: HolidayKind) {
  holidayDate.value = date
  holidayKind.value = kind
  await confirmHoliday()
}

onMounted(() => {
  void run(async () => {
    await loadWorkspace()
    await loadCalendar()
  })
})
</script>

<template>
  <section class="page-header">
    <div>
      <div class="page-kicker">独立预约平台 · 医技排班</div>
      <h1 class="page-title">医技排班管理台 <span class="tag tag-blue">模板 / 周视图 / 节假日 / 停诊</span></h1>
    </div>
    <div class="header-meta">
      <PageTipButton
        storage-key="medtech-schedule"
        :tips="[
          '在周视图中点击色块可调整该时段容量，点击行头日期可选中对应日期进行停诊、节假日设置或复制上周。',
          '生成排班与自动排班会自动跳过已排班日和停诊日，不会覆盖已有号源。',
        ]"
      />
      <button class="btn" :disabled="loading" @click="reload">{{ loading ? '刷新中…' : '刷新' }}</button>
    </div>
  </section>

  <div v-if="error" class="banner banner-danger"><span>{{ error }}</span></div>
  <div v-if="message" class="banner banner-info"><span>{{ message }}</span></div>

  <div class="statbar">
    <div class="stat-card"><span class="stat-label">服务组</span><span class="stat-val">{{ workspace?.counts.groups ?? 0 }}</span></div>
    <div class="stat-card"><span class="stat-label">已启用</span><span class="stat-val">{{ workspace?.counts.enabled ?? 0 }}</span></div>
    <div class="stat-card"><span class="stat-label">今日时段</span><span class="stat-val">{{ workspace?.counts.todaySlots ?? 0 }}</span></div>
    <div class="stat-card"><span class="stat-label">停诊日</span><span class="stat-val">{{ workspace?.counts.closedDays ?? 0 }}</span></div>
  </div>

  <div class="ms-bar">
    <div class="ms-bar-left">
      <button class="btn btn-primary btn-sm" :disabled="!currentGroup" @click="openGenerate">生成排班</button>
      <button class="btn btn-sm" :disabled="!currentGroup" @click="openTemplate">编辑模板</button>
      <button class="btn btn-sm" :disabled="!currentGroup" @click="openAuto">自动排班</button>
    </div>
    <div class="ms-bar-right">
      <div class="seg">
        <button type="button" class="seg-btn" :class="{ active: viewMode === 'timeline' }" @click="viewMode = 'timeline'">时间轴</button>
        <button type="button" class="seg-btn" :class="{ active: viewMode === 'table' }" @click="viewMode = 'table'">列表</button>
      </div>
    </div>
  </div>

  <div class="ms-layout">
    <section class="pane ms-main">
      <div v-if="!groupCode" class="ms-empty">请从右侧选择一个服务组，再维护它的排班。</div>

      <template v-else>
        <div v-if="currentGroup" class="ms-banner">
          <div class="ms-banner-title">
            <b>{{ currentGroup.groupName }}</b>
            <span class="mono">{{ currentGroup.groupCode }}</span>
            <span class="tag" :class="currentGroup.enabled ? 'tag-green' : 'tag-gray'">
              {{ currentGroup.enabled ? '启用中' : '已停用' }}
            </span>
            <span v-if="currentGroup.autoEnabled" class="tag tag-blue">自动排班</span>
          </div>
          <div class="ms-banner-meta">
            {{ currentGroup.poolLabel }} · {{ currentGroup.appointModeLabel }} · 每段 {{ currentGroup.slotMinutes }} 分钟
            · 容量 {{ currentGroup.slotCapacity }} · {{ currentGroup.workWindow }} · 提前 {{ currentGroup.delayAppointMinutes }} 分钟截单
          </div>
        </div>

        <div v-if="selectedDay" class="ms-panel">
          <header class="ms-panel-head">
            <div class="ms-panel-title">
              <b>{{ selectedDay.date }} {{ selectedDay.weekday }}</b>
              <span v-if="selectedDay.holiday === 'HOLIDAY'" class="tag tag-red">节假日停诊</span>
              <span v-else-if="selectedDay.holiday === 'MAKEUP_WORK'" class="tag tag-cyan">串休上班</span>
              <span v-else-if="selectedDay.closed" class="tag tag-red">停诊</span>
              <span v-if="dayIsFull(selectedDay)" class="tag tag-amber">当日已约满</span>
              <span class="ms-panel-sub">
                时段 {{ selectedDay.slotCount }} · 停用 {{ selectedDay.suspendedSlots }} · 容量 {{ selectedDay.capacity }} · 已约 {{ selectedDay.reserved }}
              </span>
            </div>
            <div class="ms-panel-actions">
              <button class="btn btn-sm" @click="openHoliday">节假日 / 串休</button>
              <button v-if="!selectedDay.closed && selectedDay.holiday !== 'HOLIDAY'" class="btn btn-sm" @click="openClose">停诊</button>
              <button v-if="selectedDay.closed || selectedDay.holiday === 'HOLIDAY'" class="btn btn-sm" @click="doReopen">恢复出诊</button>
              <button class="btn btn-sm" :disabled="busy" @click="doCopyLastWeek">复制上周</button>
            </div>
          </header>

          <div v-if="selectedDay.holiday === 'HOLIDAY'" class="ms-closed-hint">
            {{ selectedDay.holidayReason || '该日已登记为法定节假日，不会生成排班时段。' }}
          </div>
          <div v-else-if="selectedDay.closed" class="ms-closed-hint">
            {{ selectedDay.closedReason || '该日已停诊，停诊日不会生成时段。' }}
          </div>

          <!-- 周视图：一周 7 行，每行一天时间轴 -->
          <div v-else-if="viewMode === 'timeline'" class="ms-week">
            <div class="ms-week-nav">
              <button class="btn btn-sm" @click="shiftWeek(-1)">上一周</button>
              <button class="btn btn-sm" :disabled="weekIsCurrent" @click="shiftWeek(0)">本周</button>
              <button class="btn btn-sm" @click="shiftWeek(1)">下一周</button>
              <b class="ms-week-title">{{ weekLabel }}</b>
              <span class="ms-week-summary">
                已排 {{ windowSummary.scheduled }} 天 · {{ windowSummary.fullText }}
                <template v-if="windowSummary.idle"> · 停诊/节假日 {{ windowSummary.idle }} 天</template>
              </span>
            </div>
            <div class="ms-week-grid">
              <div
                v-for="day in days"
                :key="day.date"
                class="ms-week-row"
                :class="{ active: day.date === selectedDate, closed: day.closed, holiday: day.holiday === 'HOLIDAY', makeup: day.holiday === 'MAKEUP_WORK' }"
              >
                <button type="button" class="ms-week-day" @click="pickDate(day)">
                  <span class="ms-week-date">
                    {{ day.date.slice(5) }}
                    <em class="ms-week-weekday">{{ day.weekday }}</em>
                  </span>
                  <span class="ms-week-meta">
                    <template v-if="day.holiday === 'HOLIDAY'">节假日</template>
                    <template v-else-if="day.holiday === 'MAKEUP_WORK'">串休</template>
                    <template v-else-if="day.closed">停诊</template>
                    <template v-else-if="day.slotCount === 0">未排班</template>
                    <template v-else-if="dayIsFull(day)"><span class="is-full">已约满</span></template>
                    <template v-else>{{ day.slotCount }} 段 · 余 {{ dayRemaining(day) }}</template>
                  </span>
                </button>
                <div class="ms-week-timeline">
                  <div class="ms-week-track" :class="{ 'is-empty': day.slotCount === 0 }">
                    <div
                      v-for="slot in day.slots"
                      :key="slot.slotCode"
                      class="ms-block"
                      :class="['tone-' + poolTone(slot), { off: !slot.open }]"
                      :title="`${day.date} ${slot.startTime}-${slot.endTime} · ${poolTitle(slot)} · ${slot.statusText}`"
                      @click="pickDate(day); editCapacity(slot)"
                    >
                      <span class="ms-block-time">{{ slot.startTime }}</span>
                      <span class="ms-block-num">{{ slot.quantityPool ? `余${slot.remaining}` : slot.reservedFlag ? '占用' : '空位' }}</span>
                    </div>
                    <span v-if="day.closed || day.holiday === 'HOLIDAY'" class="ms-track-note">停诊</span>
                    <span v-else-if="day.slotCount === 0" class="ms-track-note">未排班</span>
                  </div>
                </div>
              </div>
            </div>
            <div class="ms-legend">
              <span><i class="legend-dot full" />宽松（余号 ≥70%）</span>
              <span><i class="legend-dot mid" />偏紧（30–70%）</span>
              <span><i class="legend-dot low" />告急（&lt;30%）</span>
              <span><i class="legend-dot off" />停用/满号</span>
            </div>
          </div>

          <!-- 列表视图（单日） -->
          <div v-else class="tbl-wrap ms-body">
            <table>
              <thead>
                <tr>
                  <th style="width: 150px">时段</th>
                  <th>号池</th>
                  <th style="width: 110px">状态</th>
                  <th style="width: 190px">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="slot in slotRows" :key="slot.slotCode">
                  <td>{{ slot.startTime }}-{{ slot.endTime }}</td>
                  <td>
                    <div class="ms-pool">
                      <span class="ms-pool-bar">
                        <i class="ms-pool-fill" :class="poolTone(slot)" :style="{ width: poolRatioText(slot) }" />
                      </span>
                      <span>{{ poolTitle(slot) }}</span>
                    </div>
                  </td>
                  <td><span class="tag" :class="slot.open ? 'tag-green' : 'tag-gray'">{{ slot.statusText }}</span></td>
                  <td class="op-cell">
                    <a v-if="slot.open" class="link" @click="toggleSlot(slot, false)">停用</a>
                    <a v-else class="link" @click="toggleSlot(slot, true)">启用</a>
                    <a v-if="slot.quantityPool" class="link" @click="editCapacity(slot)">改容量</a>
                  </td>
                </tr>
                <tr v-if="!slotRows.length">
                  <td colspan="4" class="ms-empty">当日无时段。</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </template>
    </section>

    <aside class="pane ms-groups">
      <header class="pane-head"><b>服务组</b></header>
      <div class="ms-group-list">
        <button
          v-for="group in groups"
          :key="group.groupCode"
          type="button"
          class="ms-group-item"
          :class="{ active: group.groupCode === groupCode }"
          @click="onGroupChange(group.groupCode)"
        >
          <span class="ms-group-top">
            <b>{{ group.groupName }}</b>
            <span v-if="group.autoEnabled" class="tag tag-blue">自动</span>
          </span>
          <span class="ms-group-code">{{ group.groupCode }} · {{ group.execOrg }}</span>
          <span class="ms-group-meta">{{ group.poolLabel }} · {{ group.slotMinutes }} 分钟 · 容量 {{ group.slotCapacity }}</span>
          <span class="ms-group-foot">
            <span :class="group.enabled ? 'ms-on' : 'ms-off'">{{ group.enabled ? '启用中' : '已停用' }}</span>
            <span>今日 {{ group.todaySlots }} 段 · 余 {{ group.todayCapacity - group.todayBooked }}</span>
          </span>
        </button>
        <div v-if="!groups.length" class="ms-empty">暂无服务组</div>
      </div>
    </aside>
  </div>

  <!-- 生成排班 -->
  <div v-if="generateOpen" class="modal-mask" @click.self="generateOpen = false">
    <div class="modal">
      <header class="modal-head"><b>生成排班</b><button class="modal-x" @click="generateOpen = false">×</button></header>
      <div class="modal-body">
        <p class="ms-hint">选择排班来源；已排班日与停诊日会自动跳过，不会覆盖已有号源。</p>
        <label class="radio-card" :class="{ checked: generateSource === 'TEMPLATE' }">
          <input v-model="generateSource" type="radio" value="TEMPLATE" />
          <span>
            <b>使用服务组模板</b>
            <em>按当前模板的工作时段 / 时段长度 / 容量切段生成</em>
          </span>
        </label>
        <label class="radio-card" :class="{ checked: generateSource === 'LAST_WEEK' }">
          <input v-model="generateSource" type="radio" value="LAST_WEEK" />
          <span>
            <b>按照上周</b>
            <em>逐日复制上周同日时段与容量，号源清零；上周无排班的日期回退到模板</em>
          </span>
        </label>
        <div class="field">
          <label>生成天数</label>
          <input v-model.number="generateDays" class="input" type="number" min="1" max="90" />
        </div>
        <div class="field">
          <label>起始日期（留空从今天开始）</label>
          <input v-model="generateFrom" class="input" type="date" />
        </div>
        <div v-if="generateWarnings.length" class="banner banner-warn">
          <div>
            <b>节假日智能提醒</b>
            <ul class="ms-warn-list">
              <li v-for="item in generateWarnings" :key="item.type + item.date">{{ item.message }}</li>
            </ul>
          </div>
        </div>
        <div v-if="generateHints.length" class="banner banner-info">
          <div>
            <b>已按节假日跳过</b>
            <ul class="ms-warn-list">
              <li v-for="item in generateHints" :key="item.date">{{ item.date }}（{{ item.weekday }}）：{{ item.note }}</li>
            </ul>
          </div>
        </div>
      </div>
      <footer class="modal-foot">
        <button class="btn" @click="generateOpen = false">关闭</button>
        <button class="btn btn-primary" :disabled="busy" @click="confirmGenerate">开始生成</button>
      </footer>
    </div>
  </div>

  <!-- 停诊 -->
  <div v-if="closeModalOpen" class="modal-mask" @click.self="closeModalOpen = false">
    <div class="modal">
      <header class="modal-head"><b>停诊整天</b><button class="modal-x" @click="closeModalOpen = false">×</button></header>
      <div class="modal-body">
        <p class="ms-hint">停诊会撤掉当天未预约的时段；已被预约的时段会保留并置为「已停用」，需要另外联系患者改约。</p>
        <div class="field">
          <label>停诊原因</label>
          <input v-model="closeReason" class="input" placeholder="例如：设备检修（可留空）" />
        </div>
      </div>
      <footer class="modal-foot">
        <button class="btn" @click="closeModalOpen = false">取消</button>
        <button class="btn btn-danger" :disabled="busy" @click="confirmClose">确认停诊</button>
      </footer>
    </div>
  </div>

  <!-- 改容量 -->
  <div v-if="capacityOpen" class="modal-mask" @click.self="capacityOpen = false">
    <div class="modal">
      <header class="modal-head">
        <b>{{ capacitySlot ? `调整 ${capacitySlot.startTime}-${capacitySlot.endTime} 的可约数` : '调整可约数' }}</b>
        <button class="modal-x" @click="capacityOpen = false">×</button>
      </header>
      <div class="modal-body">
        <p class="ms-hint">可约数不能小于已约数（当前已约 {{ capacitySlot?.reservedNum ?? 0 }}）。</p>
        <input v-model.number="capacityValue" class="input" type="number" min="0" max="99" />
      </div>
      <footer class="modal-foot">
        <button class="btn" @click="capacityOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="busy" @click="confirmCapacity">保存</button>
      </footer>
    </div>
  </div>

  <!-- 模板抽屉 -->
  <div v-if="templateOpen" class="drawer-mask" @click.self="templateOpen = false">
    <aside class="drawer">
      <header class="drawer-head"><b>服务组模板</b><button class="modal-x" @click="templateOpen = false">×</button></header>
      <div class="drawer-body">
        <div v-if="templateFacts" class="facts">
          <div class="fact"><span class="fact-label">服务组</span><span>{{ templateFacts.groupCode }} · {{ templateFacts.groupName }}</span></div>
          <div class="fact"><span class="fact-label">执行科室</span><span>{{ templateFacts.execOrg }}</span></div>
          <div class="fact"><span class="fact-label">池型</span><span>{{ templateFacts.appointTypeLabel }}</span></div>
          <div class="fact"><span class="fact-label">预约模式</span><span>{{ templateFacts.appointModeLabel }}</span></div>
          <div class="fact"><span class="fact-label">每段容量</span><span>{{ templateFacts.slotCapacity }}</span></div>
          <div class="fact"><span class="fact-label">提前截单</span><span>{{ templateFacts.delayAppointMinutes }} 分钟</span></div>
        </div>

        <div class="field">
          <label>时段长度（分钟）</label>
          <input v-model.number="templateForm.slotMinutes" class="input" type="number" min="5" max="240" />
        </div>

        <div class="field">
          <label>出诊时段<i class="req">*</i></label>
          <div class="periods">
            <div v-for="(period, index) in templateForm.periods" :key="index" class="period-row">
              <input v-model="period.name" class="input period-name" placeholder="时段名，如 上午 / 晚间" />
              <input v-model="period.start" class="input period-time" type="time" step="300" />
              <span class="period-sep">至</span>
              <input v-model="period.end" class="input period-time" type="time" step="300" />
              <a class="link danger" :class="{ disabled: templateForm.periods.length <= 1 }" @click="removePeriod(index)">删除</a>
            </div>
            <button class="btn btn-sm" @click="addPeriod">+ 添加时段</button>
          </div>
          <div v-if="periodWarnings.length" class="ms-period-warn">
            <div v-for="(warning, index) in periodWarnings" :key="index">{{ warning }}</div>
          </div>
        </div>

        <div class="field">
          <label>可约天数</label>
          <input v-model.number="templateForm.appointDays" class="input" type="number" min="1" max="90" />
        </div>

        <div class="field">
          <label>可约项目</label>
          <div class="ms-items">
            <div v-if="!templateFacts?.itemCount" class="ms-hint">该项目清单为空，请到「预约服务组维护 → 检查项目管理」里维护。</div>
            <div v-else class="ms-hint">{{ templateFacts.itemNames }}</div>
          </div>
        </div>
      </div>
      <footer class="drawer-foot">
        <button class="btn" @click="templateOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="busy" @click="saveTemplate">保存模板</button>
      </footer>
    </aside>
  </div>

  <!-- 自动排班 -->
  <div v-if="autoOpen" class="drawer-mask" @click.self="autoOpen = false">
    <aside class="drawer narrow">
      <header class="drawer-head"><b>自动排班</b><button class="modal-x" @click="autoOpen = false">×</button></header>
      <div class="drawer-body">
        <p class="ms-hint">开启后点击「立即执行」时，服务组会按规则滚动补齐到未来 N 天；已排班日和停诊日不会改动。</p>
        <div class="field">
          <label>启用自动排班</label>
          <label class="switch-inline"><input v-model="autoForm.autoEnabled" type="checkbox" /><span>{{ autoForm.autoEnabled ? '已开启' : '未开启' }}</span></label>
        </div>
        <div class="field">
          <label>排班来源</label>
          <select v-model="autoForm.autoSource" class="select">
            <option value="TEMPLATE">使用服务组模板</option>
            <option value="LAST_WEEK">按上周同期</option>
          </select>
        </div>
        <div class="field">
          <label>滚动补齐天数</label>
          <input v-model.number="autoForm.autoLeadDays" class="input" type="number" min="1" max="90" />
          <span class="ms-hint">从今天起补齐到未来 N 天（含当天）</span>
        </div>
      </div>
      <footer class="drawer-foot">
        <button class="btn" :disabled="busy" @click="runAutoNow">立即执行全部</button>
        <button class="btn btn-primary" :disabled="busy" @click="saveAuto">保存设置</button>
      </footer>
    </aside>
  </div>

  <!-- 节假日 / 串休 -->
  <div v-if="holidayOpen" class="drawer-mask" @click.self="holidayOpen = false">
    <aside class="drawer">
      <header class="drawer-head"><b>节假日 / 串休</b><button class="modal-x" @click="holidayOpen = false">×</button></header>
      <div class="drawer-body">
        <p class="ms-hint">
          「法定节假日」当天不排班（登记即撤当日时段）；「串休上班」仅指国务院公布的调休上班日，登记后自动补齐当日时段。
        </p>

        <div v-if="holidayView?.warnings.length" class="banner banner-warn">
          <div>
            <b>智能提醒</b>
            <ul class="ms-warn-list">
              <li v-for="item in holidayView.warnings" :key="item.type + item.date">
                {{ item.message }}
                <a v-if="item.type === 'HOLIDAY_NEIGHBOUR'" class="link" @click="quickRegister(item.date, 'HOLIDAY')">登记节假日</a>
                <a v-else class="link" @click="removeHolidayRow(item.date)">取消串休登记</a>
              </li>
            </ul>
          </div>
        </div>

        <div class="holiday-form">
          <div class="field">
            <label>日期</label>
            <input v-model="holidayDate" class="input" type="date" />
          </div>
          <div class="field">
            <label>类型</label>
            <div class="holiday-kind">
              <label class="switch-inline"><input v-model="holidayKind" type="radio" value="HOLIDAY" /><span>法定节假日</span></label>
              <label class="switch-inline"><input v-model="holidayKind" type="radio" value="MAKEUP_WORK" /><span>串休上班</span></label>
            </div>
          </div>
          <div class="field">
            <label>说明</label>
            <input v-model="holidayReason" class="input" placeholder="例如：国庆节 / 串休调休" />
          </div>
          <button class="btn btn-primary btn-sm" :disabled="busy || !holidayDate" @click="confirmHoliday">登记</button>
        </div>

        <div class="tbl-wrap">
          <table>
            <thead>
              <tr><th style="width: 130px">日期</th><th style="width: 80px">星期</th><th style="width: 120px">类型</th><th>说明</th><th style="width: 100px">操作</th></tr>
            </thead>
            <tbody>
              <tr v-for="row in holidayView?.rows ?? []" :key="row.date">
                <td class="mono">{{ row.date }}</td>
                <td>{{ row.weekday }}</td>
                <td>
                  <span class="tag" :class="row.holiday === 'HOLIDAY' ? 'tag-red' : 'tag-cyan'">
                    {{ row.holiday === 'HOLIDAY' ? '法定节假日' : '串休上班' }}
                  </span>
                </td>
                <td>{{ row.reason }}</td>
                <td><a class="link danger" @click="removeHolidayRow(row.date)">取消登记</a></td>
              </tr>
              <tr v-if="!(holidayView?.rows ?? []).length">
                <td colspan="5" class="ms-empty">本周暂无节假日/串休登记</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <footer class="drawer-foot"><button class="btn" @click="holidayOpen = false">关闭</button></footer>
    </aside>
  </div>
</template>

<style scoped>
.statbar { grid-template-columns: repeat(4, 1fr); }
.ms-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
.ms-bar-left { display: flex; align-items: center; gap: 8px; }
.seg {
  display: inline-flex;
  padding: 2px;
  gap: 2px;
  background: rgba(255, 255, 255, 0.65);
  border: 1px solid var(--ehr-border-strong);
  border-radius: 9px;
}
.seg-btn {
  border: none;
  background: transparent;
  padding: 4px 12px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  color: var(--ehr-text-secondary);
  transition: background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
}
.seg-btn:hover { color: var(--ehr-text); }
.seg-btn.active {
  background: var(--ehr-primary);
  color: #fff;
  font-weight: 600;
  box-shadow: 0 2px 6px rgba(22, 119, 255, 0.28);
}

.ms-layout { display: grid; grid-template-columns: 1fr 250px; gap: 12px; align-items: start; }
.ms-main { min-height: 460px; }
.ms-empty { color: var(--ehr-text-muted); padding: 40px 12px; text-align: center; font-size: 12px; }
.ms-banner { padding: 12px 14px; border-bottom: 1px solid var(--ehr-border); background: rgba(248, 250, 252, 0.55); }
.ms-banner-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ms-banner-meta { margin-top: 4px; font-size: 12px; color: var(--ehr-text-muted); }
.mono { font-family: ui-monospace, Menlo, monospace; font-size: 12px; }

.ms-panel-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--ehr-border); flex-wrap: wrap; }
.ms-panel-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ms-panel-sub { font-size: 12px; color: var(--ehr-text-muted); }
.ms-panel-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.ms-closed-hint { margin: 12px 14px; padding: 10px 12px; border-radius: 6px; background: var(--ehr-danger-bg); border: 1px solid #fecaca; color: #991b1b; font-size: 12.5px; }

/* 周视图 */
.ms-week { padding: 10px 14px 14px; }
.ms-week-nav { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.ms-week-title { font-size: 13px; }
.ms-week-summary { font-size: 12px; color: var(--ehr-text-muted); }
.ms-week-summary .is-full { color: var(--ehr-danger); font-style: normal; }
.ms-week-tip { margin-left: auto; font-size: 11.5px; color: #94a3b8; }
.ms-week-grid { display: flex; flex-direction: column; gap: 6px; }
.ms-week-row { display: grid; grid-template-columns: 116px 1fr; gap: 10px; align-items: center; border: 1px solid transparent; border-radius: 7px; padding: 4px 6px; }
.ms-week-row.active { background: var(--ehr-primary-bg); border-color: #bfdbfe; }
.ms-week-row.holiday .ms-week-day, .ms-week-row.closed .ms-week-day { color: var(--ehr-danger); }
.ms-week-row.makeup .ms-week-day { color: #1d4ed8; }
.ms-week-day { border: none; background: transparent; text-align: left; cursor: pointer; display: flex; flex-direction: column; gap: 1px; padding: 2px 4px; }
.ms-week-date { font-weight: 700; font-size: 12.5px; display: flex; align-items: baseline; gap: 5px; }
.ms-week-weekday { font-style: normal; font-size: 11px; color: var(--ehr-text-muted); }
.ms-week-meta { font-size: 11px; color: var(--ehr-text-muted); }
.ms-week-meta .is-full { color: var(--ehr-danger); font-style: normal; }
.ms-week-timeline { position: relative; }
.ms-week-track {
  position: relative;
  min-height: 34px;
  background: #f8fafc;
  border: 1px solid var(--ehr-border);
  border-radius: 6px;
  padding: 5px 6px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}
.ms-week-track.is-empty { background: repeating-linear-gradient(45deg, #f8fafc, #f8fafc 6px, #f1f5f9 6px, #f1f5f9 12px); border-color: transparent; }
.ms-track-note { width: 100%; text-align: center; font-size: 11px; color: var(--ehr-text-muted); }
.ms-block {
  border-radius: 5px;
  padding: 4px 8px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
  color: #fff;
  transition: transform 0.12s ease, filter 0.12s ease;
}
.ms-block:hover { transform: translateY(-1px); filter: brightness(0.95); }
.tone-full { background: #16a34a; }
.tone-mid { background: #d97706; }
.tone-low { background: #dc2626; }
.tone-off { background: #94a3b8; }
.ms-block.off { background: #cbd5e1; color: #475569; }
.ms-block-time { font-weight: 700; }
.ms-block-num { opacity: 0.92; }
.ms-legend { display: flex; gap: 16px; flex-wrap: wrap; margin-top: 12px; font-size: 11.5px; color: var(--ehr-text-muted); }
.legend-dot { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 4px; }
.legend-dot.full { background: #16a34a; }
.legend-dot.mid { background: #d97706; }
.legend-dot.low { background: #dc2626; }
.legend-dot.off { background: #cbd5e1; }

/* 列表视图 */
.ms-body { padding: 0 14px 10px; }
.ms-pool { display: flex; align-items: center; gap: 8px; }
.ms-pool-bar { width: 90px; height: 7px; background: #e2e8f0; border-radius: 4px; overflow: hidden; display: inline-block; }
.ms-pool-fill { display: block; height: 100%; }
.ms-pool-fill.full { background: #16a34a; }
.ms-pool-fill.mid { background: #d97706; }
.ms-pool-fill.low { background: #dc2626; }
.ms-pool-fill.off { background: #cbd5e1; }
.op-cell { display: flex; gap: 10px; }
.link { color: var(--ehr-primary); cursor: pointer; font-size: 12px; }
.link.danger { color: var(--ehr-danger); }
.link.disabled { color: #cbd5e1; pointer-events: none; }
.link:hover { text-decoration: underline; }

/* 右栏服务组 */
.ms-groups { position: sticky; top: 12px; }
.ms-group-list { max-height: 660px; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.ms-group-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  border: 1px solid var(--ehr-border);
  border-radius: 10px;
  padding: 9px 10px;
  background: rgba(255, 255, 255, 0.78);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.16s ease, background 0.16s ease, box-shadow 0.16s ease;
}
.ms-group-item:hover { border-color: rgba(22, 119, 255, 0.35); background: #fff; }
.ms-group-item.active { border-color: var(--ehr-primary); background: #f5f9ff; box-shadow: 0 0 0 2px rgba(22, 119, 255, 0.14); }
.ms-group-top { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.ms-group-code { font-size: 11px; color: var(--ehr-text-muted); }
.ms-group-meta { font-size: 11px; color: #94a3b8; }
.ms-group-foot { display: flex; justify-content: space-between; font-size: 11px; color: var(--ehr-text-muted); margin-top: 2px; }
.ms-on { color: var(--ehr-success); font-weight: 600; }
.ms-off { color: var(--ehr-text-muted); }

.ms-hint { margin: 6px 0; font-size: 12px; line-height: 1.7; color: var(--ehr-text-muted); }
.ms-warn-list { margin: 4px 0 0; padding-left: 16px; font-size: 12px; line-height: 1.7; }
.ms-period-warn { margin-top: 6px; font-size: 12px; color: var(--ehr-danger); }

/* 弹窗 / 抽屉 */
.modal-mask { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.32); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; z-index: 60; }
.modal {
  width: 500px;
  max-height: 88vh;
  display: flex;
  flex-direction: column;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(18px) saturate(150%);
  -webkit-backdrop-filter: blur(18px) saturate(150%);
  border: 1px solid rgba(255, 255, 255, 0.9);
  border-radius: 16px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 24px 60px rgba(15, 23, 42, 0.18);
}
.modal-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px; border-bottom: 1px solid var(--ehr-border); }
.modal-x { border: none; background: transparent; font-size: 20px; line-height: 1; color: var(--ehr-text-muted); cursor: pointer; }
.modal-body { padding: 14px 18px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
.modal-body .field > label, .drawer-body .field > label { display: block; font-size: 12px; font-weight: 600; color: var(--ehr-text-secondary); margin-bottom: 4px; }
.modal-body .input, .modal-body .select, .drawer-body .input, .drawer-body .select { width: 100%; }
.modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--ehr-border); }
.radio-card { display: flex; align-items: flex-start; gap: 10px; border: 1px solid var(--ehr-border); border-radius: 10px; background: rgba(255, 255, 255, 0.72); padding: 10px 12px; cursor: pointer; transition: border-color 0.16s ease, background 0.16s ease; }
.radio-card.checked { border-color: #91caff; background: var(--ehr-primary-bg); }
.radio-card span { display: flex; flex-direction: column; gap: 2px; }
.radio-card em { font-style: normal; font-size: 12px; color: var(--ehr-text-muted); }
.req { font-style: normal; color: var(--ehr-danger); margin-left: 2px; }

.drawer-mask { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.32); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); display: flex; justify-content: flex-end; z-index: 60; }
.drawer {
  width: 560px;
  max-width: 92vw;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(18px) saturate(150%);
  -webkit-backdrop-filter: blur(18px) saturate(150%);
  border-left: 1px solid rgba(255, 255, 255, 0.9);
  display: flex;
  flex-direction: column;
  box-shadow: -12px 0 36px rgba(15, 23, 42, 0.16);
}
.drawer.narrow { width: 460px; }
.drawer-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px; border-bottom: 1px solid var(--ehr-border); }
.drawer-body { padding: 14px 18px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; flex: 1; }
.drawer-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--ehr-border); }

.facts { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px 14px; background: rgba(248, 250, 252, 0.72); border: 1px solid var(--ehr-border); border-radius: 10px; padding: 10px 12px; }
.fact { display: flex; flex-direction: column; font-size: 12px; }
.fact-label { color: var(--ehr-text-muted); font-size: 11px; }

.periods { display: flex; flex-direction: column; gap: 8px; }
.period-row { display: grid; grid-template-columns: 1fr 104px 22px 104px 40px; gap: 6px; align-items: center; }
.period-name { min-width: 0; }
.period-time { min-width: 0; }
.period-sep { text-align: center; font-size: 11px; color: var(--ehr-text-muted); }
.ms-items { display: flex; flex-direction: column; gap: 4px; }
.holiday-form { display: grid; grid-template-columns: repeat(4, auto); gap: 8px; align-items: end; }
.holiday-kind { display: flex; gap: 12px; align-items: center; height: 28px; }

@media (max-width: 960px) {
  .ms-layout { grid-template-columns: 1fr; }
  .ms-groups { position: static; }
  .holiday-form { grid-template-columns: 1fr; }
}
</style>
