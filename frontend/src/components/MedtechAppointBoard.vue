<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import PageTipButton from './PageTipButton.vue'
import {
  appointBoardApi,
  type BoardApply,
  type BoardAppointGroup,
  type BoardAppointResult,
  type BoardDeptGroup,
  type BoardPatient,
  type BoardPatientSummary,
  type BoardScope,
  type BoardScopePermissions,
  type BoardSlot,
  type BoardWeekDay,
} from '../api/appointBoard'

const props = withDefaults(
  defineProps<{
    scope: BoardScope
    initialPatientId?: string
    initialWorkgroup?: string
    embedded?: boolean
  }>(),
  {
    initialPatientId: '',
    initialWorkgroup: '',
    embedded: false,
  },
)

const SCOPE_META: Record<
  BoardScope,
  { title: string; badge: string; badgeCls: string; storageKey: string; tips: string[] }
> = {
  CENTER: {
    title: '医技集中预约工作站',
    badge: '全院患者 · 同设备多单合并 · 改约/加号/取消',
    badgeCls: 'tag-cyan',
    storageKey: 'medtech-board-center',
    tips: [
      '预约中心视角：可按身份证/就诊卡/住院号检索全院门诊与住院患者，查看该患者跨科室全部申请单。',
      '左侧区分「待预约」与「已预约」：待预约仅显示未约申请单并支持同设备多单合并预约；已预约仅显示已约记录并支持更改预约与取消预约。',
      '预约中心拥有加号、改约与取消回补权限：余号不足或已满时段可直接点选加号，改约/取消自动释放原号源并同步分诊台。',
    ],
  },
  OPD: {
    title: '门诊医生医技预约',
    badge: '仅当前接诊患者 · 已缴费未执行 · 支持改约与取消',
    badgeCls: 'tag-blue',
    storageKey: 'medtech-board-opd',
    tips: [
      '门诊医生视角：默认锁定当前接诊门诊患者（支持 HIS/EHR 传入 ?patientId=&workgroup=），仅可见本诊室门诊患者，不支持全院跨查。',
      '待预约仅展示未预约申请单，严格校验「已缴费」与「爽约黑名单」规则；已预约仅展示已约记录，未执行前可直接更改预约或取消预约。',
      '门诊诊间不支持超额加号；如需超额加号，请引导患者至预约中心办理。',
    ],
  },
  IPD: {
    title: '住院医生医技预约',
    badge: '仅本病区在院患者 · 临床交接参数 · 支持改约与取消',
    badgeCls: 'tag-green',
    storageKey: 'medtech-board-ipd',
    tips: [
      '住院医生视角：仅展示本病区管床在院患者（支持 HIS/EHR 传入 ?patientId=&ward=），顶部展示床号、病区、住院号与临床诊断。',
      '待预约支持同设备多张住院检查单合并预约，并在提交前填写检查优先级（普通/急诊/床旁）、转运方式及临床备注，急诊单将自动带急标进入分诊台。',
      '已预约记录在检查执行前支持直接更改预约（含调整时间/预约组/交接参数）或取消预约，系统自动回补号源。',
    ],
  },
}

const meta = computed(() => SCOPE_META[props.scope])

const searchType = ref('ID_CARD')
const searchKeyword = ref('')
const statusFilter = ref<'PENDING' | 'APPOINTED'>('PENDING')

const patients = ref<BoardPatientSummary[]>([])
const patient = ref<BoardPatient | null>(null)
const permissions = ref<BoardScopePermissions>({
  scope: props.scope,
  canSearchAll: props.scope === 'CENTER',
  canExtraBook: props.scope === 'CENTER',
  canCancel: true,
  canReschedule: true,
  requiresClinicalFields: props.scope === 'IPD',
  paidOnly: props.scope === 'OPD',
  blacklistBlocked: false,
  scopeLabel: '',
})
const weekDays = ref<BoardWeekDay[]>([])
const slots = ref<BoardSlot[]>([])

const collapsedDepts = reactive<Record<string, boolean>>({})
const deptActiveGroup = reactive<Record<string, string>>({})

const selectedDeptId = ref('')
const selectedGroupId = ref('')
const selectedApplyNos = ref<string[]>([])
const selectedDate = ref('')
const selectedSlotId = ref('')

const onlyAvailable = ref(true)
const periodFilter = ref<'ALL' | 'AM' | 'PM'>('ALL')

// IPD clinical handover fields
const ipdPriority = ref<'NORMAL' | 'URGENT' | 'BEDSIDE'>('NORMAL')
const ipdTransport = ref<'WALK' | 'WHEELCHAIR' | 'STRETCHER' | 'BED'>('WHEELCHAIR')
const ipdClinicalNote = ref('')
const IPD_NOTE_PRESETS = ['空腹4小时', '需吸氧', '行动不便需轮椅', '已备碘对比剂', '平车护送']
const PRIORITY_LABELS: Record<string, string> = { NORMAL: '普通', URGENT: '急诊', BEDSIDE: '床旁' }
const TRANSPORT_LABELS: Record<string, string> = {
  WALK: '步行',
  WHEELCHAIR: '轮椅',
  STRETCHER: '平车',
  BED: '床旁免转运',
}

const loadingBoard = ref(false)
const loadingSchedule = ref(false)
const submitting = ref(false)
const confirmingCancelId = ref('')
const reschedulingResult = ref<BoardAppointResult | null>(null)
const printPreviewList = ref<BoardAppointResult[] | null>(null)

const toastText = ref('')
const toastTone = ref<'info' | 'success' | 'danger'>('info')
let toastTimer: ReturnType<typeof setTimeout> | null = null

function showToast(msg: string, tone: 'info' | 'success' | 'danger' = 'info') {
  toastText.value = msg
  toastTone.value = tone
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastText.value = ''
  }, 2800)
}

onUnmounted(() => {
  if (toastTimer) clearTimeout(toastTimer)
})

function appendNotePreset(preset: string) {
  const cur = ipdClinicalNote.value.trim()
  if (cur.includes(preset)) return
  ipdClinicalNote.value = cur ? `${cur}；${preset}` : preset
}

function isApplySelectable(apply: BoardApply): boolean {
  if (apply.status !== 'PENDING') return false
  if (apply.executed) return false
  if (permissions.value.paidOnly && !apply.paid) return false
  if (permissions.value.blacklistBlocked) return false
  return true
}

// ---- Computed summaries ----
const applyCounts = computed(() => {
  let all = 0
  let pending = 0
  let appointed = 0
  for (const d of patient.value?.deptGroups ?? []) {
    for (const a of d.applies) {
      all++
      if (a.status === 'PENDING') pending++
      else appointed++
    }
  }
  return { all, pending, appointed }
})

const selectedDept = computed<BoardDeptGroup | null>(
  () => patient.value?.deptGroups.find((d) => d.deptId === selectedDeptId.value) ?? null,
)

const selectedGroup = computed<BoardAppointGroup | null>(
  () => selectedDept.value?.appointGroups.find((g) => g.groupId === selectedGroupId.value) ?? null,
)

const resultByApplyNo = computed(() => {
  const map = new Map<string, BoardAppointResult>()
  for (const r of patient.value?.results ?? []) {
    map.set(r.applyNo, r)
  }
  return map
})

const reschedulingApply = computed<BoardApply | null>(() => {
  const target = reschedulingResult.value
  if (!target || !patient.value) return null
  for (const d of patient.value.deptGroups) {
    const found = d.applies.find((a) => a.applyNo === target.applyNo)
    if (found) return found
  }
  return null
})

const selectedApplies = computed<BoardApply[]>(() => {
  if (reschedulingApply.value) return [reschedulingApply.value]
  if (!selectedDept.value || !selectedGroup.value) return []
  const gid = selectedGroup.value.groupId
  return selectedDept.value.applies.filter(
    (a) => selectedApplyNos.value.includes(a.applyNo) && a.compatibleGroups.includes(gid),
  )
})

const pendingSelectedApplies = computed(() => selectedApplies.value.filter((a) => isApplySelectable(a)))

function getApplySeats(ag: BoardAppointGroup | null, apply: BoardApply): number {
  if (!ag) return 1
  const sum = apply.items.reduce((acc, it) => acc + Math.max(1, it.seatNum || 1), 0)
  return Math.max(1, sum)
}

const requiredSeats = computed(() => {
  const ag = selectedGroup.value
  if (reschedulingApply.value && ag) {
    return getApplySeats(ag, reschedulingApply.value)
  }
  if (!ag || pendingSelectedApplies.value.length === 0) return 1
  return pendingSelectedApplies.value.reduce((sum, a) => sum + getApplySeats(ag, a), 0)
})

const selectedItemChips = computed(() => {
  const ag = selectedGroup.value
  if (!ag || selectedApplies.value.length === 0) return []
  const chips: { key: string; name: string }[] = []
  for (const a of selectedApplies.value) {
    for (const it of a.items) {
      chips.push({
        key: `${a.applyNo}_${it.itemCode}`,
        name: it.itemName,
      })
    }
  }
  return chips
})

const calendarMonthLabel = computed(() => {
  const d = selectedDate.value || weekDays.value[0]?.date || ''
  if (!d) return ''
  const [y, m] = d.split('-')
  return `${y}年${Number(m)}月`
})

const filteredSlots = computed(() =>
  slots.value.filter((s) => {
    if (onlyAvailable.value && !s.available) return false
    if (periodFilter.value !== 'ALL' && s.period !== periodFilter.value) return false
    return true
  }),
)

const selectedSlot = computed<BoardSlot | null>(
  () => slots.value.find((s) => s.id === selectedSlotId.value) ?? null,
)

function isOriginalRescheduleSlot(slot: BoardSlot): boolean {
  const res = reschedulingResult.value
  if (!res) return false
  if (res.groupId !== selectedGroupId.value || res.date !== selectedDate.value) return false
  return res.bookedSlotIds.includes(slot.id) || res.time === slot.time
}

const isRescheduleNoChange = computed(() => {
  const res = reschedulingResult.value
  if (!res || !selectedSlot.value) return false
  const sameSlot = isOriginalRescheduleSlot(selectedSlot.value)
  if (!sameSlot) return false
  if (props.scope === 'IPD') {
    const clinicalChanged =
      ipdPriority.value !== (res.priority || 'NORMAL') ||
      ipdTransport.value !== (res.transport || 'WHEELCHAIR') ||
      ipdClinicalNote.value.trim() !== (res.clinicalNote || '')
    if (clinicalChanged) return false
  }
  return true
})

const canNormalBook = computed(() => {
  if (permissions.value.blacklistBlocked) return false
  if (!selectedSlot.value) return false
  if (reschedulingResult.value) {
    if (!permissions.value.canReschedule) return false
    if (isRescheduleNoChange.value) return false
    if (isOriginalRescheduleSlot(selectedSlot.value)) return true
    return selectedSlot.value.available && selectedSlot.value.fit
  }
  if (pendingSelectedApplies.value.length === 0) return false
  return selectedSlot.value.available && selectedSlot.value.fit
})

const isExtraOnlySlot = computed(() => {
  if (!selectedSlot.value) return false
  if (reschedulingResult.value && isOriginalRescheduleSlot(selectedSlot.value)) return false
  return !selectedSlot.value.available || selectedSlot.value.insufficient
})

function isSlotClickable(slot: BoardSlot): boolean {
  if (permissions.value.blacklistBlocked) return false
  if (reschedulingResult.value && isOriginalRescheduleSlot(slot)) return true
  if (permissions.value.canExtraBook) return true
  return slot.available && slot.fit
}

// ---- Helpers per department in left panel ----
function getDeptAppliesByStatus(dept: BoardDeptGroup): BoardApply[] {
  return dept.applies.filter((a) => a.status === statusFilter.value)
}

const visibleDeptGroups = computed<BoardDeptGroup[]>(() =>
  (patient.value?.deptGroups ?? []).filter((d) => getDeptAppliesByStatus(d).length > 0),
)

function getDeptActiveGroup(dept: BoardDeptGroup): BoardAppointGroup {
  const activeId = deptActiveGroup[dept.deptId]
  const current = dept.appointGroups.find((g) => g.groupId === activeId)
  if (current && getGroupMatchCount(dept, current.groupId) > 0) return current
  const firstWithMatches = dept.appointGroups.find((g) => getGroupMatchCount(dept, g.groupId) > 0)
  return firstWithMatches ?? current ?? dept.appointGroups[0]
}

function getGroupMatchCount(dept: BoardDeptGroup, groupId: string): number {
  return dept.applies.filter(
    (a) => a.compatibleGroups.includes(groupId) && a.status === statusFilter.value,
  ).length
}

function getDeptDeviceBuckets(dept: BoardDeptGroup) {
  const map = new Map<
    string,
    { deviceType: string; deviceTypeName: string; appointMode: 'APPLY' | 'ITEM'; groups: BoardAppointGroup[] }
  >()
  for (const ag of dept.appointGroups) {
    const dt = ag.deviceType || ag.groupId
    const existing = map.get(dt)
    if (existing) {
      existing.groups.push(ag)
    } else {
      map.set(dt, {
        deviceType: dt,
        deviceTypeName: ag.deviceTypeName || ag.deviceTag || dt,
        appointMode: ag.appointMode,
        groups: [ag],
      })
    }
  }
  return Array.from(map.values())
}

function getFilteredApplies(dept: BoardDeptGroup, group: BoardAppointGroup): BoardApply[] {
  return dept.applies.filter((a) => {
    if (!a.compatibleGroups.includes(group.groupId)) return false
    if (a.status !== statusFilter.value) return false
    return true
  })
}

function getSelectableNosInGroup(dept: BoardDeptGroup, group: BoardAppointGroup): string[] {
  if (statusFilter.value !== 'PENDING') return []
  return getFilteredApplies(dept, group)
    .filter((a) => isApplySelectable(a))
    .map((a) => a.applyNo)
}

function isAllPendingSelected(dept: BoardDeptGroup, group: BoardAppointGroup): boolean {
  const pending = getSelectableNosInGroup(dept, group)
  return (
    pending.length > 0 &&
    selectedGroupId.value === group.groupId &&
    pending.every((no) => selectedApplyNos.value.includes(no))
  )
}

function getGroupName(dept: BoardDeptGroup, gid: string): string {
  return dept.appointGroups.find((g) => g.groupId === gid)?.groupName ?? gid
}

// ---- Data Loading & Interactions ----
async function refreshPatientList() {
  try {
    patients.value = await appointBoardApi.listPatients(props.scope, props.initialWorkgroup || undefined)
  } catch {
    // non-fatal
  }
}

async function fetchSchedule(keepSelection = false) {
  if (!selectedGroup.value) {
    slots.value = []
    weekDays.value = []
    return
  }
  loadingSchedule.value = true
  try {
    const res = await appointBoardApi.getSchedule(
      selectedGroup.value.groupId,
      selectedDate.value,
      requiredSeats.value,
    )
    selectedDate.value = res.date
    weekDays.value = res.weekDays
    slots.value = res.slots
    if (!keepSelection || !res.slots.some((s) => s.id === selectedSlotId.value && isSlotClickable(s))) {
      const firstFit = res.slots.find(
        (s) => s.available && s.fit && (!reschedulingResult.value || !isOriginalRescheduleSlot(s)),
      )
      selectedSlotId.value = permissions.value.blacklistBlocked ? '' : (firstFit?.id ?? '')
    }
  } catch (e: unknown) {
    showToast(e instanceof Error ? e.message : '加载排班失败', 'danger')
  } finally {
    loadingSchedule.value = false
  }
}

function initPatientSelection(pat: BoardPatient, keepCurrentGroup = false) {
  for (const d of pat.deptGroups) {
    const firstPendingGroup = d.appointGroups.find((g) =>
      d.applies.some((a) => a.status === 'PENDING' && a.compatibleGroups.includes(g.groupId)),
    )
    if (!keepCurrentGroup || !deptActiveGroup[d.deptId]) {
      const pick = firstPendingGroup ?? d.appointGroups[0]
      if (pick) deptActiveGroup[d.deptId] = pick.groupId
    }
  }

  const pendingDepts = pat.deptGroups.filter((d) => d.applies.some((a) => a.status === 'PENDING'))
  const currentDept = keepCurrentGroup
    ? pat.deptGroups.find((d) => d.deptId === selectedDeptId.value)
    : undefined
  const targetDept =
    (currentDept && currentDept.applies.some((a) => a.status === 'PENDING') ? currentDept : undefined) ??
    pendingDepts[0] ??
    pat.deptGroups[0]

  if (!targetDept) {
    selectedDeptId.value = ''
    selectedGroupId.value = ''
    selectedApplyNos.value = []
    return
  }

  const currentGroup = keepCurrentGroup
    ? targetDept.appointGroups.find((g) => g.groupId === selectedGroupId.value)
    : undefined
  const firstGroupWithPending = targetDept.appointGroups.find((g) =>
    targetDept.applies.some((a) => a.status === 'PENDING' && a.compatibleGroups.includes(g.groupId)),
  )
  const targetGroup =
    (currentGroup &&
    targetDept.applies.some((a) => a.status === 'PENDING' && a.compatibleGroups.includes(currentGroup.groupId))
      ? currentGroup
      : undefined) ??
    firstGroupWithPending ??
    targetDept.appointGroups[0]

  selectedDeptId.value = targetDept.deptId
  selectedGroupId.value = targetGroup?.groupId ?? ''
  if (targetGroup) deptActiveGroup[targetDept.deptId] = targetGroup.groupId

  const selectable = targetGroup
    ? targetDept.applies.filter((a) => a.compatibleGroups.includes(targetGroup.groupId) && isApplySelectable(a))
    : []
  selectedApplyNos.value = selectable.length > 0 ? [selectable[0].applyNo] : []
}

async function switchStatusTab(tab: 'PENDING' | 'APPOINTED') {
  if (statusFilter.value === tab) return
  statusFilter.value = tab
  confirmingCancelId.value = ''
  if (tab === 'PENDING') {
    reschedulingResult.value = null
    if (patient.value) {
      initPatientSelection(patient.value, true)
      await fetchSchedule(false)
    }
  } else {
    for (const d of patient.value?.deptGroups ?? []) {
      collapsedDepts[d.deptId] = false
    }
  }
}

async function startReschedule(res: BoardAppointResult) {
  if (!patient.value) return
  if (!permissions.value.canReschedule) {
    showToast(
      permissions.value.blacklistBlocked
        ? '患者处于爽约黑名单中，诊间禁止改约'
        : '当前角色无更改预约权限',
      'danger',
    )
    return
  }
  confirmingCancelId.value = ''
  reschedulingResult.value = res
  collapsedDepts[res.deptId] = false
  deptActiveGroup[res.deptId] = res.groupId
  selectedDeptId.value = res.deptId
  selectedGroupId.value = res.groupId
  selectedApplyNos.value = [res.applyNo]
  selectedDate.value = res.date
  selectedSlotId.value = ''
  if (props.scope === 'IPD') {
    ipdPriority.value = res.priority || 'NORMAL'
    ipdTransport.value = res.transport || 'WHEELCHAIR'
    ipdClinicalNote.value = res.clinicalNote || ''
  }
  await fetchSchedule(false)
  showToast(`已进入改约模式：${res.applyNo}，请在中间栏选择新时段或预约组`, 'info')
}

async function cancelReschedule() {
  reschedulingResult.value = null
  if (patient.value && statusFilter.value === 'PENDING') {
    initPatientSelection(patient.value, true)
    await fetchSchedule(false)
  }
}

async function switchRescheduleGroup(groupId: string) {
  const res = reschedulingResult.value
  if (!res) return
  deptActiveGroup[res.deptId] = groupId
  selectedDeptId.value = res.deptId
  selectedGroupId.value = groupId
  selectedSlotId.value = ''
  await fetchSchedule(false)
}

async function loadPatientById(pid?: string, notify = false) {
  loadingBoard.value = true
  try {
    const res = await appointBoardApi.queryBoard({
      scope: props.scope,
      patientId: pid || undefined,
      workgroup: props.initialWorkgroup || undefined,
    })
    patient.value = res.patient
    permissions.value = res.permissions
    searchKeyword.value = res.patient.idCard || res.patient.cardNo
    if (!selectedDate.value && res.dates[0]) selectedDate.value = res.dates[0].date
    confirmingCancelId.value = ''
    reschedulingResult.value = null
    ipdPriority.value = 'NORMAL'
    ipdTransport.value = 'WHEELCHAIR'
    ipdClinicalNote.value = ''
    statusFilter.value = applyCounts.value.pending > 0 ? 'PENDING' : 'APPOINTED'
    initPatientSelection(res.patient, false)
    await fetchSchedule(false)
    await refreshPatientList()
    if (notify) showToast(`已切换患者：${res.patient.name}`, 'info')
  } catch (e: unknown) {
    showToast(e instanceof Error ? e.message : '加载患者看板失败', 'danger')
  } finally {
    loadingBoard.value = false
  }
}

async function searchPatient() {
  if (!permissions.value.canSearchAll) return
  const kw = searchKeyword.value.trim()
  if (!kw) {
    showToast('请输入查询条件（身份证号 / 就诊卡号 / 姓名）', 'danger')
    return
  }
  loadingBoard.value = true
  try {
    const res = await appointBoardApi.queryBoard({
      scope: props.scope,
      cardType: searchType.value,
      keyword: kw,
    })
    patient.value = res.patient
    permissions.value = res.permissions
    if (!selectedDate.value && res.dates[0]) selectedDate.value = res.dates[0].date
    confirmingCancelId.value = ''
    reschedulingResult.value = null
    statusFilter.value = applyCounts.value.pending > 0 ? 'PENDING' : 'APPOINTED'
    initPatientSelection(res.patient, false)
    await fetchSchedule(false)
    if (res.matched) {
      showToast(`已定位患者：${res.patient.name}（待预约 ${applyCounts.value.pending} / 已预约 ${applyCounts.value.appointed}）`, 'success')
    } else {
      showToast('未找到精确匹配患者，已为您展示当前示例患者', 'info')
    }
  } catch (e: unknown) {
    showToast(e instanceof Error ? e.message : '查询患者失败', 'danger')
  } finally {
    loadingBoard.value = false
  }
}

async function simulateReadCard() {
  if (!patients.value.length) return
  const idx = patients.value.findIndex((p) => p.id === patient.value?.id)
  const next = patients.value[(idx + 1) % patients.value.length]
  showToast(`读卡成功，正在切换至 ${next.name}…`, 'info')
  await loadPatientById(next.id, false)
}

async function selectGroup(deptId: string, groupId: string, keepApplyNo?: string) {
  if (reschedulingResult.value) {
    if (reschedulingResult.value.deptId === deptId && reschedulingApply.value?.compatibleGroups.includes(groupId)) {
      await switchRescheduleGroup(groupId)
      return
    }
    reschedulingResult.value = null
  }
  deptActiveGroup[deptId] = groupId
  selectedDeptId.value = deptId
  selectedGroupId.value = groupId
  selectedSlotId.value = ''

  const dept = patient.value?.deptGroups.find((d) => d.deptId === deptId)
  if (keepApplyNo) {
    const target = dept?.applies.find((a) => a.applyNo === keepApplyNo && isApplySelectable(a))
    selectedApplyNos.value = target ? [target.applyNo] : []
  } else {
    const selectable = dept
      ? dept.applies.filter((a) => a.compatibleGroups.includes(groupId) && isApplySelectable(a))
      : []
    selectedApplyNos.value = selectable.length > 0 ? [selectable[0].applyNo] : []
  }
  await fetchSchedule(false)
}

async function toggleApplySelection(deptId: string, groupId: string, apply: BoardApply) {
  if (!isApplySelectable(apply)) {
    if (permissions.value.blacklistBlocked) {
      showToast('患者处于爽约黑名单中，门诊诊间禁止新建预约', 'danger')
    } else if (permissions.value.paidOnly && !apply.paid) {
      showToast('该检查申请单尚未缴费，门诊医生端仅支持对已收费检查预约', 'danger')
    }
    return
  }
  if (selectedGroupId.value !== groupId || selectedDeptId.value !== deptId) {
    deptActiveGroup[deptId] = groupId
    selectedDeptId.value = deptId
    selectedGroupId.value = groupId
    selectedApplyNos.value = [apply.applyNo]
  } else {
    if (selectedApplyNos.value.includes(apply.applyNo)) {
      selectedApplyNos.value = selectedApplyNos.value.filter((no) => no !== apply.applyNo)
    } else {
      selectedApplyNos.value = [...selectedApplyNos.value, apply.applyNo]
    }
  }
  await fetchSchedule(false)
}

async function toggleSelectAllInGroup(dept: BoardDeptGroup, group: BoardAppointGroup) {
  const pendingNos = getSelectableNosInGroup(dept, group)
  if (!pendingNos.length) return
  if (selectedGroupId.value !== group.groupId || selectedDeptId.value !== dept.deptId) {
    deptActiveGroup[dept.deptId] = group.groupId
    selectedDeptId.value = dept.deptId
    selectedGroupId.value = group.groupId
    selectedApplyNos.value = [...pendingNos]
  } else {
    const allChecked = pendingNos.every((no) => selectedApplyNos.value.includes(no))
    selectedApplyNos.value = allChecked ? [] : [...pendingNos]
  }
  await fetchSchedule(false)
}

async function selectDate(dateStr: string) {
  selectedDate.value = dateStr
  selectedSlotId.value = ''
  await fetchSchedule(false)
}

async function selectNearestDay() {
  const found = weekDays.value.find((d) => d.fitCount > 0)
  if (!found) {
    showToast(
      permissions.value.canExtraBook
        ? `未来 7 天暂无满足 ${requiredSeats.value} 号源条件的排班，可尝试单张预约或使用加号`
        : `未来 7 天暂无满足 ${requiredSeats.value} 号源条件的排班，可拆分单张预约或联系预约中心`,
      'danger',
    )
    return
  }
  await selectDate(found.date)
  showToast(`已定位最近可约日期：${found.date}（${found.fitCount} 段满足）`, 'success')
}

function selectSlot(slot: BoardSlot) {
  if (!isSlotClickable(slot)) return
  selectedSlotId.value = slot.id
}

async function confirmAppoint(isExtra: boolean) {
  if (!patient.value || !selectedDept.value || !selectedGroup.value) return
  if (permissions.value.blacklistBlocked) {
    showToast('患者处于爽约黑名单中，诊间禁止新建或更改预约', 'danger')
    return
  }
  if (isExtra && !permissions.value.canExtraBook) {
    showToast('当前角色不支持超额加号，请联系预约中心办理', 'danger')
    return
  }
  if (!selectedSlot.value) {
    showToast('请先在中间栏选择一个排班时段', 'danger')
    return
  }

  // ---- Reschedule mode ----
  if (reschedulingResult.value) {
    if (!permissions.value.canReschedule) {
      showToast('当前角色不支持更改预约', 'danger')
      return
    }
    if (!isExtra && !canNormalBook.value) {
      showToast(
        isRescheduleNoChange.value
          ? '所选时段与原预约一致，请选择其他日期或时段'
          : permissions.value.canExtraBook
            ? '所选时段余号不足，请选择绿色满足时段或点击「加号改约」'
            : '所选时段余号不足，请选择绿色满足时段',
        'danger',
      )
      return
    }
    const targetRes = reschedulingResult.value
    submitting.value = true
    try {
      const out = await appointBoardApi.rescheduleResult(targetRes.id, {
        scope: props.scope,
        patientId: patient.value.id,
        deptId: selectedDept.value.deptId,
        groupId: selectedGroup.value.groupId,
        date: selectedDate.value,
        slotId: selectedSlot.value.id,
        extraFlag: isExtra,
        ...(props.scope === 'IPD'
          ? {
              priority: ipdPriority.value,
              transport: ipdTransport.value,
              clinicalNote: ipdClinicalNote.value.trim(),
            }
          : {}),
      })
      reschedulingResult.value = null
      const refreshed = await appointBoardApi.queryBoard({
        scope: props.scope,
        patientId: patient.value.id,
        workgroup: props.initialWorkgroup || undefined,
      })
      patient.value = refreshed.patient
      permissions.value = refreshed.permissions
      if (statusFilter.value === 'PENDING') {
        initPatientSelection(refreshed.patient, true)
      }
      await fetchSchedule(false)
      await refreshPatientList()
      showToast(
        `改约成功：${out.result.applyNo} 已更改为 ${out.result.date} ${out.result.time}（${out.result.groupName}）`,
        'success',
      )
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : '更改预约失败', 'danger')
    } finally {
      submitting.value = false
    }
    return
  }

  // ---- Normal batch booking mode ----
  if (pendingSelectedApplies.value.length === 0) {
    showToast('请先在左侧勾选至少一张可预约的申请单', 'danger')
    return
  }
  if (!isExtra && !canNormalBook.value) {
    showToast(
      permissions.value.canExtraBook
        ? '所选时段余号不足，请选择绿色满足时段或点击「加号」'
        : '所选时段余号不足，请选择绿色满足时段',
      'danger',
    )
    return
  }

  submitting.value = true
  try {
    const resp = await appointBoardApi.batchAppoint({
      scope: props.scope,
      patientId: patient.value.id,
      deptId: selectedDept.value.deptId,
      groupId: selectedGroup.value.groupId,
      date: selectedDate.value,
      slotId: selectedSlot.value.id,
      applyNos: pendingSelectedApplies.value.map((a) => a.applyNo),
      extraFlag: isExtra,
      ...(props.scope === 'IPD'
        ? {
            priority: ipdPriority.value,
            transport: ipdTransport.value,
            clinicalNote: ipdClinicalNote.value.trim(),
          }
        : {}),
    })

    const refreshed = await appointBoardApi.queryBoard({
      scope: props.scope,
      patientId: patient.value.id,
      workgroup: props.initialWorkgroup || undefined,
    })
    patient.value = refreshed.patient
    permissions.value = refreshed.permissions
    initPatientSelection(refreshed.patient, true)
    await fetchSchedule(false)
    await refreshPatientList()

    const modeLabel = isExtra ? '加号成功' : resp.successCount > 1 ? '合并预约成功' : '预约成功'
    showToast(
      `${modeLabel}：共 ${resp.successCount} 张申请单（${selectedDate.value} ${resp.results[0]?.time ?? ''}）`,
      'success',
    )
  } catch (e: unknown) {
    showToast(e instanceof Error ? e.message : '预约失败', 'danger')
  } finally {
    submitting.value = false
  }
}

async function cancelResult(res: BoardAppointResult, quick = false) {
  if (!patient.value || !permissions.value.canCancel) return
  submitting.value = true
  try {
    const out = await appointBoardApi.cancelResult(res.id, patient.value.id, props.scope)
    confirmingCancelId.value = ''
    if (reschedulingResult.value?.id === res.id) {
      reschedulingResult.value = null
    }
    const refreshed = await appointBoardApi.queryBoard({
      scope: props.scope,
      patientId: patient.value.id,
      workgroup: props.initialWorkgroup || undefined,
    })
    patient.value = refreshed.patient
    permissions.value = refreshed.permissions
    initPatientSelection(refreshed.patient, true)
    await fetchSchedule(false)
    await refreshPatientList()
    const seatHint = out.restoredSeats > 0 ? `，已释放 ${out.restoredSeats} 个号源` : ''
    showToast(`${quick ? '已快速退号' : '已取消预约'}：${res.applyNo}${seatHint}，已退回「待预约」`, 'info')
  } catch (e: unknown) {
    showToast(e instanceof Error ? e.message : '退号失败', 'danger')
  } finally {
    submitting.value = false
  }
}

function openPrintPreview(items: BoardAppointResult[]) {
  if (!items.length) {
    showToast('当前没有可打印的预约凭条', 'info')
    return
  }
  printPreviewList.value = items
}

function triggerPrint() {
  window.print()
}

onMounted(async () => {
  await refreshPatientList()
  await loadPatientById(props.initialPatientId || undefined, false)
})

watch(
  () => [props.scope, props.initialPatientId, props.initialWorkgroup],
  async () => {
    await refreshPatientList()
    await loadPatientById(props.initialPatientId || undefined, false)
  },
)
</script>

<template>
  <section class="page-header">
    <div>
      <h1 class="page-title">
        {{ meta.title }}
        <span class="tag" :class="meta.badgeCls">{{ meta.badge }}</span>
      </h1>
    </div>
    <div class="header-meta">
      <PageTipButton :storage-key="meta.storageKey" :tips="meta.tips" />

      <!-- 集中预约：全院示例患者快速切换胶囊 -->
      <div v-if="scope === 'CENTER'" class="demo-switcher">
        <span class="demo-label">全院示例：</span>
        <button
          v-for="p in patients.slice(0, 4)"
          :key="p.id"
          type="button"
          class="demo-pill"
          :class="{ active: patient?.id === p.id }"
          @click="loadPatientById(p.id, true)"
        >
          {{ p.name }}（{{ p.visitCategory === 'OPD' ? '门诊' : '住院' }}）
        </button>
      </div>

      <!-- 门诊医生 / 住院医生：仅切换本诊室/本病区范围患者（嵌入 HIS/EHR 时锁定为传入患者） -->
      <span v-else-if="!embedded" class="ctx-chip">
        {{ scope === 'OPD' ? '本诊室接诊患者：' : '本病区管床患者：' }}
        <select
          :value="patient?.id"
          class="select"
          @change="loadPatientById(($event.target as HTMLSelectElement).value, true)"
        >
          <option v-for="p in patients" :key="p.id" :value="p.id">
            {{
              scope === 'OPD'
                ? `${p.name} · ${p.workgroup}${p.blacklisted ? ' [黑名单]' : ''}（待约${p.pendingApplies}）`
                : `${p.name} · ${p.bedNo}（待约${p.pendingApplies}）`
            }}
          </option>
        </select>
      </span>
    </div>
  </section>

  <!-- 1. 顶部患者栏：按角色区分（CENTER=全院检索栏；OPD=诊间当前患者条；IPD=在院管床患者条） -->
  <section class="pane patient-bar">
    <!-- CENTER 专属：跨院卡号查询 + 读卡 -->
    <form v-if="permissions.canSearchAll" class="search-group" @submit.prevent="searchPatient">
      <select v-model="searchType" class="select">
        <option value="ID_CARD">身份证号</option>
        <option value="VISIT_CARD">就诊卡号</option>
        <option value="INDEX_CARD">主索引号</option>
        <option value="INPATIENT_CODE">住院号</option>
        <option value="VISIT_CODE">就诊流水号</option>
      </select>
      <input
        v-model="searchKeyword"
        type="text"
        class="input search-box"
        placeholder="输入身份证号 / 卡号 / 住院号 / 姓名…"
      />
      <button type="submit" class="btn btn-primary" :disabled="loadingBoard">
        {{ loadingBoard ? '查询中…' : '查询患者' }}
      </button>
      <button type="button" class="btn" :disabled="loadingBoard" @click="simulateReadCard">读卡</button>
    </form>

    <!-- 患者核心上下文 -->
    <div v-if="patient" class="patient-info">
      <div class="patient-avatar" :class="`avatar-${scope.toLowerCase()}`">{{ patient.name.slice(0, 1) }}</div>
      <div class="patient-meta">
        <span class="patient-name">{{ patient.name }}</span>
        <span class="meta-item"><b>{{ patient.gender }}</b> / {{ patient.age }}</span>
        <span class="tag" :class="patient.visitCategory === 'OPD' ? 'tag-blue' : 'tag-green'">
          {{ patient.visitType }}
        </span>
        <template v-if="scope === 'OPD'">
          <span class="meta-item mono">流水号：<b>{{ patient.visitCode }}</b></span>
          <span class="meta-item">接诊医生：<b>{{ patient.doctor }}</b></span>
          <span class="meta-item">诊断：<b>{{ patient.diagnosis }}</b></span>
        </template>
        <template v-else-if="scope === 'IPD'">
          <span class="meta-item mono">住院号：<b>{{ patient.inpatientCode }}</b></span>
          <span class="meta-item">主管医生：<b>{{ patient.doctor }}</b></span>
          <span class="meta-item">临床诊断：<b>{{ patient.diagnosis }}</b></span>
        </template>
        <template v-else>
          <span class="meta-item mono">身份证：<b>{{ patient.idCard }}</b></span>
        </template>
        <span v-if="patient.blacklisted" class="tag tag-red">爽约黑名单</span>
        <span class="meta-item tabular">
          申请单：<b>{{ applyCounts.all }}</b> 份（待约 <b class="warn-num">{{ applyCounts.pending }}</b> 份）
        </span>
      </div>
    </div>

    <div v-if="permissions.scopeLabel" class="scope-pill">
      {{ permissions.scopeLabel }}
    </div>
  </section>

  <!-- 黑名单横幅：OPD 严格拦截；CENTER 仅作风险提醒 -->
  <div v-if="patient?.blacklisted && scope === 'OPD'" class="banner banner-danger">
    <span>
      <b>诊间预约已拦截：</b>{{ patient.blacklistReason }}
      <template v-if="patient.blacklistAutoRelease">（预计自动解禁：{{ patient.blacklistAutoRelease }}）</template>
    </span>
    <span class="tag tag-red">请引导至预约中心核实</span>
  </div>
  <div v-else-if="patient?.blacklisted && scope === 'CENTER'" class="banner banner-warn">
    <span>
      <b>黑名单风险提醒：</b>{{ patient.blacklistReason }}（预约中心具备人工核实与特批预约权限）
    </span>
  </div>

  <!-- 2. 三栏预约主体 -->
  <div class="board-grid" :class="{ 'has-banner': patient?.blacklisted }">
    <!-- 左栏：待预约（按执行科室->预约组->多选申请单） / 已预约（按执行科室->改约与取消） -->
    <section class="pane board-col">
      <header class="pane-head">
        <div class="col-title">
          <span class="title-bar" />
          <b>{{ scope === 'OPD' ? '本次门诊检查申请单' : scope === 'IPD' ? '本次住院检查申请单' : '患者申请单（按执行科室分组）' }}</b>
          <span class="tag" :class="statusFilter === 'PENDING' ? 'tag-blue' : 'tag-green'">
            {{ statusFilter === 'PENDING' ? applyCounts.pending : applyCounts.appointed }}
          </span>
        </div>
        <span class="col-hint">
          {{ statusFilter === 'PENDING' ? '同设备可多选一起约' : '已预约单可更改或取消' }}
        </span>
      </header>

      <div class="left-toolbar">
        <div class="status-tabs">
          <button
            type="button"
            class="status-tab"
            :class="{ active: statusFilter === 'PENDING' }"
            @click="switchStatusTab('PENDING')"
          >
            待预约 ({{ applyCounts.pending }})
          </button>
          <button
            type="button"
            class="status-tab"
            :class="{ active: statusFilter === 'APPOINTED' }"
            @click="switchStatusTab('APPOINTED')"
          >
            已预约 ({{ applyCounts.appointed }})
          </button>
        </div>
      </div>

      <div class="col-scroll">
        <div v-if="!visibleDeptGroups.length" class="empty-box">
          {{
            statusFilter === 'PENDING'
              ? '暂无待预约申请单，可切换至「已预约」查看或更改预约'
              : '暂无已预约记录，请在「待预约」中选择申请单并预约'
          }}
        </div>

        <div
          v-for="dept in visibleDeptGroups"
          :key="dept.deptId"
          class="dept-group"
          :class="{ collapsed: collapsedDepts[dept.deptId] }"
        >
          <button type="button" class="dept-header" @click="collapsedDepts[dept.deptId] = !collapsedDepts[dept.deptId]">
            <span class="dept-title-wrap">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <polyline :points="collapsedDepts[dept.deptId] ? '9 18 15 12 9 6' : '6 9 12 15 18 9'" />
              </svg>
              <span>执行科室：{{ dept.deptName }}</span>
            </span>
            <span class="tag" :class="statusFilter === 'PENDING' ? 'tag-blue' : 'tag-green'">
              {{ getDeptAppliesByStatus(dept).length }} 单
            </span>
          </button>

          <!-- 待预约视图：按执行科室 -> 同设备（统一占位类型）-> 预约组 -->
          <div v-if="!collapsedDepts[dept.deptId] && statusFilter === 'PENDING'" class="dept-body">
            <div class="group-selector-wrap">
              <div class="group-selector-title">选择预约组 / 设备方法（同科室同设备占位类型统一）：</div>
              <div
                v-for="bucket in getDeptDeviceBuckets(dept)"
                :key="bucket.deviceType"
                class="device-bucket"
              >
                <div class="device-bucket-head">
                  <span class="device-bucket-name">{{ bucket.deviceTypeName }}</span>
                  <span class="tag" :class="bucket.appointMode === 'APPLY' ? 'tag-blue' : 'tag-purple'">
                    统一：{{ bucket.appointMode === 'APPLY' ? '按申请单' : '按项目' }}
                  </span>
                </div>
                <div class="group-pills">
                  <button
                    v-for="ag in bucket.groups"
                    :key="ag.groupId"
                    type="button"
                    class="group-pill"
                    :class="{
                      active: getDeptActiveGroup(dept).groupId === ag.groupId,
                      focused: selectedDeptId === dept.deptId && selectedGroupId === ag.groupId,
                    }"
                    @click="selectGroup(dept.deptId, ag.groupId)"
                  >
                    <div class="gp-top">
                      <span>{{ ag.groupName }}</span>
                      <span
                        class="tag"
                        :class="selectedDeptId === dept.deptId && selectedGroupId === ag.groupId ? 'tag-cyan' : 'tag-gray'"
                      >
                        {{ getGroupMatchCount(dept, ag.groupId) }}单
                      </span>
                    </div>
                    <div class="gp-sub">
                      <span>{{ ag.deviceTag }}</span>
                      <span class="pool-dot">{{ ag.appointType === 'REALTIME' ? '占位池' : '数量池' }}</span>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            <template v-for="activeGrp in [getDeptActiveGroup(dept)]" :key="activeGrp.groupId">

              <div v-if="getSelectableNosInGroup(dept, activeGrp).length > 1" class="batch-bar">
                <span>同设备可多选一起约（共 {{ getSelectableNosInGroup(dept, activeGrp).length }} 单可约）</span>
                <button type="button" class="btn btn-sm" @click="toggleSelectAllInGroup(dept, activeGrp)">
                  {{ isAllPendingSelected(dept, activeGrp) ? '取消全选' : '全选待约一起约' }}
                </button>
              </div>

              <div class="apply-list">
                <div v-if="!getFilteredApplies(dept, activeGrp).length" class="empty-box compact">
                  当前预约组下暂无待预约申请单
                </div>

                <div
                  v-for="ap in getFilteredApplies(dept, activeGrp)"
                  :key="ap.applyNo"
                  class="apply-card"
                  :class="{
                    selected: !reschedulingResult && selectedGroupId === activeGrp.groupId && selectedApplyNos.includes(ap.applyNo),
                    locked: !isApplySelectable(ap),
                  }"
                  @click="toggleApplySelection(dept.deptId, activeGrp.groupId, ap)"
                >
                  <input
                    type="checkbox"
                    class="apply-chk"
                    :checked="!reschedulingResult && selectedGroupId === activeGrp.groupId && selectedApplyNos.includes(ap.applyNo)"
                    :disabled="!isApplySelectable(ap)"
                    @click.stop="toggleApplySelection(dept.deptId, activeGrp.groupId, ap)"
                  />
                  <div class="apply-content">
                    <div class="apply-top">
                      <span class="apply-title">{{ ap.title }}</span>
                      <div class="status-badges">
                        <span v-if="permissions.paidOnly && !ap.paid" class="tag tag-red">未缴费</span>
                        <span class="tag tag-amber">待预约</span>
                      </div>
                    </div>
                    <div class="apply-meta tabular">
                      <span>单号：{{ ap.applyNo }}</span>
                      <span>开单：{{ ap.orderDept }}</span>
                      <span class="seat-emph">共占 {{ getApplySeats(activeGrp, ap) }} 号</span>
                    </div>
                    <div class="compat-methods">
                      <span>可选预约组/方法：</span>
                      <button
                        v-for="gid in ap.compatibleGroups"
                        :key="gid"
                        type="button"
                        class="method-tag"
                        :class="{ current: gid === activeGrp.groupId }"
                        @click.stop="selectGroup(dept.deptId, gid, isApplySelectable(ap) ? ap.applyNo : undefined)"
                      >
                        {{ getGroupName(dept, gid) }}
                      </button>
                    </div>
                    <div class="apply-items-sub">
                      <div
                        v-for="it in ap.items"
                        :key="it.itemCode"
                        class="sub-item-row"
                      >
                        <span>• {{ it.itemName }}</span>
                        <span class="sub-seat tabular">占 {{ it.seatNum }} 号</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </template>
          </div>

          <!-- 已预约视图：仅展示已预约申请单，直接支持更改预约与取消预约 -->
          <div v-else-if="!collapsedDepts[dept.deptId] && statusFilter === 'APPOINTED'" class="dept-body">
            <div class="apply-list">
              <div
                v-for="ap in getDeptAppliesByStatus(dept)"
                :key="ap.applyNo"
                class="apply-card appointed-card"
                :class="{ rescheduling: reschedulingResult?.applyNo === ap.applyNo }"
              >
                <div class="apply-content">
                  <div class="apply-top">
                    <span class="apply-title">{{ ap.title }}</span>
                    <div class="status-badges">
                      <span v-if="resultByApplyNo.get(ap.applyNo)?.priority === 'URGENT'" class="tag tag-red">急诊</span>
                      <span v-else-if="resultByApplyNo.get(ap.applyNo)?.priority === 'BEDSIDE'" class="tag tag-purple">床旁</span>
                      <span
                        class="tag"
                        :class="resultByApplyNo.get(ap.applyNo)?.isExtra ? 'tag-amber' : 'tag-green'"
                      >
                        {{ resultByApplyNo.get(ap.applyNo)?.isExtra ? '加号成功' : '已预约' }}
                      </span>
                    </div>
                  </div>
                  <div class="apply-meta tabular">
                    <span>单号：{{ ap.applyNo }}</span>
                    <span>开单：{{ ap.orderDept }}</span>
                    <span v-if="resultByApplyNo.get(ap.applyNo)" class="seat-emph">
                      占 {{ resultByApplyNo.get(ap.applyNo)?.seatsUsed }} 号
                    </span>
                  </div>

                  <div v-if="resultByApplyNo.get(ap.applyNo)" class="booked-info-box tabular">
                    <div class="booked-time-line">
                      <span>已约时间：</span>
                      <b>{{ resultByApplyNo.get(ap.applyNo)?.date }} {{ resultByApplyNo.get(ap.applyNo)?.time }}</b>
                    </div>
                    <div class="booked-sub-line">
                      预约组：{{ resultByApplyNo.get(ap.applyNo)?.groupName }} · {{ resultByApplyNo.get(ap.applyNo)?.location }}
                    </div>
                  </div>

                  <template v-for="res in [resultByApplyNo.get(ap.applyNo)]" :key="ap.applyNo">
                    <div v-if="res && confirmingCancelId === res.id" class="inline-confirm">
                      <span>确认取消预约并回补号源？</span>
                      <div class="inline-confirm-btns">
                        <button type="button" class="btn btn-sm" :disabled="submitting" @click="confirmingCancelId = ''">返回</button>
                        <button type="button" class="btn btn-danger btn-sm" :disabled="submitting" @click="cancelResult(res)">
                          确认取消
                        </button>
                      </div>
                    </div>
                    <div v-else-if="res" class="appointed-actions">
                      <button type="button" class="btn btn-sm" @click="openPrintPreview([res])">打印</button>
                      <button
                        v-if="permissions.canReschedule && !ap.executed"
                        type="button"
                        class="btn btn-sm"
                        :class="reschedulingResult?.id === res.id ? 'btn-primary' : 'btn-reschedule'"
                        :disabled="submitting"
                        @click="reschedulingResult?.id === res.id ? cancelReschedule() : startReschedule(res)"
                      >
                        {{ reschedulingResult?.id === res.id ? '退出改约' : '更改预约' }}
                      </button>
                      <button
                        v-if="permissions.canCancel && !ap.executed"
                        type="button"
                        class="btn btn-danger btn-sm"
                        :disabled="submitting"
                        @click="confirmingCancelId = res.id"
                      >
                        取消预约
                      </button>
                    </div>
                  </template>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 中栏：排班号源与时段预约 -->
    <section class="pane board-col">
      <header class="pane-head">
        <div class="col-title">
          <span class="title-bar" />
          <b>{{ reschedulingResult ? '更改预约 · 重选排班时段' : '排班号源与时段预约' }}</b>
          <span class="tag" :class="reschedulingResult ? 'tag-amber' : 'tag-cyan'">
            {{ selectedGroup?.groupName ?? '未选择预约组' }}
          </span>
        </div>
        <span class="col-hint">
          <template v-if="reschedulingResult">
            原预约：{{ reschedulingResult.date }} {{ reschedulingResult.time }}
          </template>
          <template v-else>
            {{
              pendingSelectedApplies.length > 1
                ? `已勾选 ${pendingSelectedApplies.length} 张同设备申请单，将合并预约同一时段`
                : '勾选左侧多张同设备申请单可一起合并预约'
            }}
          </template>
        </span>
      </header>

      <div class="col-scroll center-body">
        <!-- 改约模式提示横幅 -->
        <div v-if="reschedulingResult" class="reschedule-banner">
          <div class="reschedule-banner-main">
            <div>
              <span class="tag tag-amber mr4">改约模式</span>
              <b>{{ reschedulingResult.title }}</b>（{{ reschedulingResult.applyNo }}）
            </div>
            <div class="reschedule-banner-sub tabular">
              原预约：<b>{{ reschedulingResult.date }} {{ reschedulingResult.time }}</b> · {{ reschedulingResult.groupName }}
            </div>
            <div
              v-if="selectedDept && reschedulingApply && reschedulingApply.compatibleGroups.length > 1"
              class="reschedule-groups"
            >
              <span>可更换预约组：</span>
              <button
                v-for="gid in reschedulingApply.compatibleGroups"
                :key="gid"
                type="button"
                class="method-tag"
                :class="{ current: gid === selectedGroupId }"
                @click="switchRescheduleGroup(gid)"
              >
                {{ getGroupName(selectedDept, gid) }}
              </button>
            </div>
          </div>
          <button type="button" class="btn btn-sm" @click="cancelReschedule">退出改约</button>
        </div>

        <div class="context-grid">
          <div class="ctx-label">执行科室</div>
          <div class="ctx-val">{{ selectedDept?.deptName ?? '-' }}</div>
          <div class="ctx-label">预约组/设备</div>
          <div class="ctx-val">
            {{ selectedGroup ? `${selectedGroup.groupName}（${selectedGroup.deviceTag}）` : '-' }}
          </div>
          <div class="ctx-label">{{ reschedulingResult ? '改约申请单' : '已选申请单' }}</div>
          <div class="ctx-val">
            <template v-if="selectedApplies.length">
              <span
                v-for="a in selectedApplies"
                :key="a.applyNo"
                class="tag mr4"
                :class="reschedulingResult ? 'tag-amber' : 'tag-blue'"
              >
                {{ a.applyNo }}
              </span>
            </template>
            <span v-else class="muted-txt">未勾选可预约申请单</span>
          </div>
          <div class="ctx-label">分单模式</div>
          <div class="ctx-val">
            <span v-if="selectedGroup" class="tag" :class="selectedGroup.appointMode === 'APPLY' ? 'tag-blue' : 'tag-purple'">
              {{ selectedGroup.appointMode === 'APPLY' ? '按申请单 (APPLY)' : '按项目 (ITEM)' }}
            </span>
            <span v-else>-</span>
          </div>
          <div class="ctx-label">待约项目</div>
          <div class="ctx-val ctx-span">
            <template v-if="selectedItemChips.length">
              <span
                v-for="ch in selectedItemChips"
                :key="ch.key"
                class="tag tag-cyan mr4 mb2"
              >
                {{ ch.name }}
              </span>
            </template>
            <span v-else>-</span>
          </div>
          <div class="ctx-label">注意事项</div>
          <div class="ctx-val ctx-span notice-val">{{ selectedGroup?.notice ?? '-' }}</div>
        </div>

        <div class="calendar-bar">
          <span class="calendar-month tabular">{{ calendarMonthLabel }}</span>
          <button type="button" class="btn btn-sm" :disabled="loadingSchedule" @click="selectNearestDay">
            « 最近可约 »
          </button>
        </div>

        <div class="week-strip">
          <button
            v-for="d in weekDays"
            :key="d.date"
            type="button"
            class="day-cell"
            :class="{ active: selectedDate === d.date }"
            @click="selectDate(d.date)"
          >
            <div class="day-date tabular">{{ d.label }}</div>
            <div class="day-sub">{{ d.week }}</div>
            <div
              class="day-cap tabular"
              :class="{
                empty: d.availCount === 0,
                warn: d.availCount > 0 && requiredSeats > 1 && d.fitCount === 0,
              }"
            >
              <template v-if="d.availCount === 0">无排班</template>
              <template v-else-if="requiredSeats > 1">
                {{ d.fitCount > 0 ? `✓ ${d.fitCount}段满足(${requiredSeats}空)` : `有号·不足${requiredSeats}空` }}
              </template>
              <template v-else>可约 {{ d.availCount }} 段</template>
            </div>
          </button>
        </div>

        <div class="slot-toolbar">
          <div class="slot-filters">
            <label class="chk-label">
              <input v-model="onlyAvailable" type="checkbox" />
              <span>仅显示可约时段</span>
            </label>
            <select v-model="periodFilter" class="select select-sm">
              <option value="ALL">全天时段</option>
              <option value="AM">上午 (08:00-12:00)</option>
              <option value="PM">下午 (13:30-17:30)</option>
            </select>
          </div>
          <span class="rule-hint tabular">
            {{ selectedGroup?.appointType === 'REALTIME' ? '实时型占位池' : '时段型数量池' }} · 本次需占
            <b>{{ requiredSeats }}</b> 个号源
          </span>
        </div>

        <div v-if="loadingSchedule" class="empty-box">正在加载排班号源…</div>
        <div v-else-if="!filteredSlots.length" class="empty-box">
          当前筛选条件下暂无可约时段（可点击「最近可约」定位最早满足日期）
        </div>
        <div v-else class="slots-grid">
          <button
            v-for="s in filteredSlots"
            :key="s.id"
            type="button"
            class="slot-card"
            :class="{
              selected: selectedSlotId === s.id,
              'orig-slot': isOriginalRescheduleSlot(s),
              'batch-fit': requiredSeats > 1 && s.fit,
              insufficient: s.insufficient,
              disabled: !s.available && !isOriginalRescheduleSlot(s),
              unclickable: !isSlotClickable(s),
            }"
            :disabled="!isSlotClickable(s)"
            @click="selectSlot(s)"
          >
            <div class="slot-time-row tabular">
              <span>{{ s.time }}</span>
              <span v-if="isOriginalRescheduleSlot(s)" class="slot-orig-tag">原预约</span>
              <span v-else-if="requiredSeats > 1 && s.fit" class="slot-fit-tag">✓ 满足{{ requiredSeats }}号</span>
              <span v-else-if="s.insufficient" class="slot-insuff-tag">余号不足</span>
              <span v-else-if="!s.available && permissions.canExtraBook" class="slot-full-tag">仅可加号</span>
              <span v-else-if="!s.available" class="slot-full-tag">已满</span>
            </div>
            <div class="slot-status-row tabular">
              <span>{{ s.period === 'AM' ? '上午' : '下午' }}</span>
              <span
                class="slot-remain"
                :class="{
                  full: !s.available,
                  warn: s.insufficient,
                  ok: s.available && !s.insufficient,
                }"
              >
                {{ s.remainText }}
              </span>
            </div>
            <div v-if="s.type === 'REALTIME' && requiredSeats > 1 && s.fit" class="slot-span-hint tabular">
              连续占 {{ s.spanTime }}
            </div>
          </button>
        </div>

        <!-- IPD 专属：住院临床交接参数区 -->
        <div v-if="permissions.requiresClinicalFields" class="ipd-clinical-box">
          <div class="ipd-clinical-head">
            <b>住院检查交接信息（同步至护士站与医技分诊台）</b>
            <div class="preset-chips">
              <button
                v-for="preset in IPD_NOTE_PRESETS"
                :key="preset"
                type="button"
                class="preset-chip"
                @click="appendNotePreset(preset)"
              >
                + {{ preset }}
              </button>
            </div>
          </div>
          <div class="ipd-fields">
            <div class="field">
              <label>检查优先级</label>
              <select v-model="ipdPriority" class="select" style="width: 100%">
                <option value="NORMAL">普通</option>
                <option value="URGENT">急诊优先</option>
                <option value="BEDSIDE">床旁检查</option>
              </select>
            </div>
            <div class="field">
              <label>患者转运方式</label>
              <select v-model="ipdTransport" class="select" style="width: 100%">
                <option value="WALK">步行</option>
                <option value="WHEELCHAIR">轮椅护送</option>
                <option value="STRETCHER">平车转运</option>
                <option value="BED">床旁免转运</option>
              </select>
            </div>
            <div class="field ipd-note-field">
              <label>临床备注 / 特殊交代</label>
              <input
                v-model="ipdClinicalNote"
                class="input"
                style="width: 100%"
                placeholder="如：吸氧患者、需备碘对比剂、空腹要求等…"
              />
            </div>
          </div>
        </div>
      </div>

      <!-- 底部确认栏 -->
      <footer class="col-footer">
        <div class="selected-summary tabular">
          <template v-if="permissions.blacklistBlocked">
            <span class="danger-txt">该患者处于爽约黑名单中，门诊诊间禁止新建或更改预约</span>
          </template>
          <template v-else-if="reschedulingResult">
            <template v-if="selectedSlot">
              改约变更：<b>{{ reschedulingResult.date }} {{ reschedulingResult.time }}</b> →
              <b class="resched-target">{{ selectedDate }} {{ selectedSlot.type === 'REALTIME' && requiredSeats > 1 && selectedSlot.fit ? selectedSlot.spanTime : selectedSlot.time }}</b>
              （{{ selectedGroup?.groupName }}<span v-if="isRescheduleNoChange" class="extra-only-hint"> · 与原预约一致，请另选时段</span><span v-else-if="isExtraOnlySlot && permissions.canExtraBook" class="extra-only-hint"> · 仅支持加号改约</span>）
            </template>
            <template v-else>
              正在改约 <b>{{ reschedulingResult.applyNo }}</b>，请在上方选择一个新排班时段
            </template>
          </template>
          <template v-else-if="selectedDept && selectedGroup && selectedSlot && pendingSelectedApplies.length">
            预约信息：<b>{{ selectedDept.deptName }}</b> · {{ selectedGroup.groupName }} ·
            <b>{{ selectedDate }} {{ selectedSlot.type === 'REALTIME' && requiredSeats > 1 && selectedSlot.fit ? selectedSlot.spanTime : selectedSlot.time }}</b>
            （共 <b>{{ pendingSelectedApplies.length }}</b> 单 / 占 <b>{{ requiredSeats }}</b> 号<span v-if="isExtraOnlySlot && permissions.canExtraBook" class="extra-only-hint"> · 仅支持加号</span>）
          </template>
          <template v-else-if="pendingSelectedApplies.length">
            已选 <b>{{ pendingSelectedApplies.length }}</b> 张申请单（{{ selectedGroup?.groupName }}），请选择预约时段
          </template>
          <template v-else>预约信息：请在左侧「待预约」勾选申请单，或在「已预约」点击更改预约</template>
        </div>
        <div class="footer-btns">
          <button
            v-if="reschedulingResult"
            type="button"
            class="btn"
            :disabled="submitting"
            @click="cancelReschedule"
          >
            退出改约
          </button>
          <button
            v-if="permissions.canExtraBook"
            type="button"
            class="btn"
            :class="{
              'btn-amber-emph': isExtraOnlySlot && (Boolean(reschedulingResult) || pendingSelectedApplies.length > 0),
            }"
            :disabled="submitting || !selectedSlot || (!reschedulingResult && !pendingSelectedApplies.length)"
            @click="confirmAppoint(true)"
          >
            {{ submitting ? '处理中…' : reschedulingResult ? '加号改约' : '加号' }}
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="submitting || !canNormalBook"
            @click="confirmAppoint(false)"
          >
            {{
              submitting
                ? '提交中…'
                : reschedulingResult
                  ? '确认更改预约'
                  : pendingSelectedApplies.length > 1
                    ? `合并预约 (${pendingSelectedApplies.length}单)`
                    : '确认预约'
            }}
          </button>
        </div>
      </footer>
    </section>

    <!-- 右栏：预约结果 -->
    <section class="pane board-col">
      <header class="pane-head">
        <div class="col-title">
          <span class="title-bar" />
          <b>预约结果</b>
          <span class="tag tag-green">{{ patient?.results.length ?? 0 }}</span>
        </div>
        <button
          type="button"
          class="btn btn-sm"
          :disabled="!patient?.results.length"
          @click="openPrintPreview(patient?.results ?? [])"
        >
          打印全部
        </button>
      </header>

      <div class="col-scroll">
        <div v-if="!patient?.results.length" class="empty-box">
          暂无预约结果<br />请在左侧「待预约」勾选申请单并挑选时段
        </div>

        <div
          v-for="r in patient?.results ?? []"
          :key="r.id"
          class="result-card"
          :class="{ rescheduling: reschedulingResult?.id === r.id }"
        >
          <div class="result-header">
            <span class="result-title">{{ r.title }}</span>
            <div class="status-badges">
              <span v-if="r.priority === 'URGENT'" class="tag tag-red">急诊</span>
              <span v-else-if="r.priority === 'BEDSIDE'" class="tag tag-purple">床旁</span>
              <span class="tag" :class="r.isExtra ? 'tag-amber' : 'tag-green'">
                {{ r.isExtra ? '加号成功' : '已预约' }}
              </span>
            </div>
          </div>
          <div class="result-row">执行科室：<b>{{ r.deptName }}</b></div>
          <div class="result-row">
            预约组：{{ r.groupName }}（{{ r.appointMode === 'APPLY' ? '按申请单' : '按项目' }}）
          </div>
          <div class="result-row tabular">申请单号：{{ r.applyNo }} · 占 {{ r.seatsUsed }} 号</div>
          <div class="result-time tabular">预约时间：{{ r.date }} {{ r.time }}</div>
          <div class="result-row">检查地点：{{ r.location }}</div>
          <div v-if="r.transport || r.clinicalNote" class="result-clinical">
            <span v-if="r.transport">转运：{{ TRANSPORT_LABELS[r.transport] ?? r.transport }}</span>
            <span v-if="r.priority">优先级：{{ PRIORITY_LABELS[r.priority] ?? r.priority }}</span>
            <div v-if="r.clinicalNote" class="result-note">备注：{{ r.clinicalNote }}</div>
          </div>

          <div class="result-actions">
            <button type="button" class="btn btn-sm" @click="openPrintPreview([r])">打印</button>
            <button
              v-if="permissions.canCancel"
              type="button"
              class="btn btn-danger btn-sm"
              :disabled="submitting"
              @click="cancelResult(r, true)"
            >
              快速退号
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>

  <!-- 浮动反馈提示 -->
  <div v-if="toastText" class="board-toast" :class="`tone-${toastTone}`">{{ toastText }}</div>

  <!-- 预约凭条打印预览弹窗 -->
  <div v-if="printPreviewList" class="slip-mask" @click.self="printPreviewList = null">
    <div class="slip-modal">
      <header class="slip-head">
        <div>
          <b>医技检查预约凭条预览</b>
          <div class="slip-sub">患者：{{ patient?.name }}（{{ patient?.gender }} / {{ patient?.age }} · {{ patient?.visitType }}）</div>
        </div>
        <button type="button" class="slip-close" @click="printPreviewList = null">×</button>
      </header>
      <div class="slip-body">
        <div v-for="item in printPreviewList" :key="item.id" class="slip-card">
          <div class="slip-card-top">
            <b>{{ item.title }}</b>
            <span class="tag" :class="item.isExtra ? 'tag-amber' : 'tag-green'">
              {{ item.isExtra ? '加号凭条' : '预约凭条' }}
            </span>
          </div>
          <div class="slip-grid tabular">
            <div><span>预约号：</span><b>{{ item.id }}</b></div>
            <div><span>申请单：</span><b>{{ item.applyNo }}</b></div>
            <div><span>执行科室：</span><b>{{ item.deptName }}</b></div>
            <div><span>预约组：</span><b>{{ item.groupName }}</b></div>
            <div><span>检查时间：</span><b class="slip-time">{{ item.date }} {{ item.time }}</b></div>
            <div><span>报到地点：</span><b>{{ item.location }}</b></div>
            <div v-if="item.transport"><span>转运方式：</span><b>{{ TRANSPORT_LABELS[item.transport] ?? item.transport }}</b></div>
            <div v-if="item.clinicalNote"><span>临床备注：</span><b>{{ item.clinicalNote }}</b></div>
          </div>
          <div class="slip-notice">注意事项：{{ item.notice }}</div>
        </div>
      </div>
      <footer class="slip-foot">
        <button type="button" class="btn" @click="printPreviewList = null">关闭</button>
        <button type="button" class="btn btn-primary" @click="triggerPrint">打印凭条</button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.tabular { font-variant-numeric: tabular-nums; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.mr4 { margin-right: 4px; }
.mb2 { margin-bottom: 2px; }
.muted-txt { color: var(--ehr-text-muted); }
.warn-num { color: var(--ehr-warn); }
.danger-txt { color: var(--ehr-danger); font-weight: 600; }

.demo-switcher { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.demo-label { font-size: 12px; color: var(--ehr-text-muted); }
.demo-pill {
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--ehr-border-strong);
  background: rgba(255, 255, 255, 0.78);
  color: var(--ehr-text-secondary);
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.15s ease;
}
.demo-pill:hover { border-color: var(--ehr-primary); color: var(--ehr-primary); }
.demo-pill.active {
  background: var(--ehr-primary-bg);
  border-color: var(--ehr-primary);
  color: var(--ehr-primary);
  font-weight: 600;
}

/* 患者栏 */
.patient-bar {
  padding: 10px 14px;
  margin-bottom: 10px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.search-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.search-box { width: 205px; }
.patient-info { display: flex; align-items: center; gap: 12px; flex: 1; min-width: 280px; }
.patient-avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: var(--ehr-primary);
  color: #fff;
  font-weight: 700;
  font-size: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.patient-avatar.avatar-ipd { background: #15803d; }
.patient-avatar.avatar-opd { background: #1d4ed8; }
.patient-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.patient-name { font-size: 15px; font-weight: 700; }
.meta-item { font-size: 12px; color: var(--ehr-text-secondary); }
.scope-pill {
  font-size: 11px;
  color: var(--ehr-text-muted);
  background: rgba(241, 245, 249, 0.85);
  border: 1px solid var(--ehr-border);
  border-radius: 8px;
  padding: 4px 9px;
}

/* 三栏主体 */
.board-grid {
  display: grid;
  grid-template-columns: 430px minmax(0, 1fr) 295px;
  gap: 10px;
  align-items: stretch;
  height: calc(100vh - 148px);
  min-height: 580px;
}
.board-grid.has-banner {
  height: calc(100vh - 196px);
}
.board-col { display: flex; flex-direction: column; min-height: 0; }
.col-title { display: flex; align-items: center; gap: 7px; font-size: 13.5px; }
.title-bar { width: 3px; height: 14px; border-radius: 2px; background: var(--ehr-primary); flex-shrink: 0; }
.col-hint { font-size: 11.5px; color: var(--ehr-text-muted); }
.col-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 10px; }

/* 左栏筛选 */
.left-toolbar {
  padding: 8px 10px;
  border-bottom: 1px solid var(--ehr-border);
  background: rgba(255, 255, 255, 0.55);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.status-tabs { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
.status-tab {
  padding: 5px 6px;
  font-size: 12px;
  border-radius: 7px;
  background: rgba(241, 245, 249, 0.9);
  color: var(--ehr-text-secondary);
  border: 1px solid transparent;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
  transition: all 0.15s ease;
}
.status-tab:hover { color: var(--ehr-text); }
.status-tab.active {
  background: var(--ehr-primary-bg);
  color: var(--ehr-primary);
  border-color: #bfdbfe;
  font-weight: 600;
}

/* 执行科室折叠组 */
.dept-group {
  border: 1px solid var(--ehr-border);
  border-radius: 10px;
  margin-bottom: 10px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.88);
}
.dept-header {
  width: 100%;
  padding: 8px 11px;
  background: #f4f7fb;
  border: none;
  border-bottom: 1px solid var(--ehr-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  color: #133878;
  font-weight: 600;
  font-size: 12.5px;
  text-align: left;
}
.dept-group.collapsed .dept-header { border-bottom: none; }
.dept-header:hover { background: #eaf1fb; }
.dept-title-wrap { display: flex; align-items: center; gap: 6px; }
.dept-body { padding: 8px; display: flex; flex-direction: column; gap: 8px; }

/* 预约组选择器 */
.group-selector-wrap {
  background: #f8fafc;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid var(--ehr-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.group-selector-title { font-size: 11px; color: var(--ehr-text-muted); font-weight: 600; }
.device-bucket {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 4px;
}
.device-bucket + .device-bucket {
  margin-top: 4px;
  padding-top: 7px;
  border-top: 1px dashed var(--ehr-border);
}
.device-bucket-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.device-bucket-name { font-size: 11.5px; font-weight: 600; color: var(--ehr-text-secondary); }
.group-pills { display: flex; flex-wrap: wrap; gap: 6px; }
.group-pill {
  flex: 1;
  min-width: 130px;
  border: 1px solid var(--ehr-border-strong);
  background: #fff;
  border-radius: 8px;
  padding: 6px 8px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
  transition: all 0.15s ease;
}
.group-pill:hover { border-color: var(--ehr-primary); }
.group-pill.active { border-color: #0d9488; background: #f0fdfa; }
.group-pill.focused { box-shadow: 0 0 0 2px rgba(13, 148, 136, 0.18); }
.gp-top { display: flex; align-items: center; justify-content: space-between; gap: 4px; font-weight: 600; font-size: 12px; color: var(--ehr-text); }
.gp-sub { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; font-size: 11px; color: var(--ehr-text-muted); }
.pool-dot { font-size: 10.5px; color: var(--ehr-text-secondary); }

.batch-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--ehr-text-secondary);
  padding: 2px 2px;
}

/* 申请单卡片 */
.apply-list { display: flex; flex-direction: column; gap: 6px; }
.apply-card {
  border: 1px solid var(--ehr-border-strong);
  border-radius: 8px;
  padding: 8px 10px;
  background: #fff;
  cursor: pointer;
  display: flex;
  gap: 8px;
  align-items: flex-start;
  transition: all 0.15s ease;
}
.apply-card:hover { border-color: #93c5fd; background: #f8fbff; }
.apply-card.selected {
  border-color: #0d9488;
  background: #f0fdfa;
  box-shadow: inset 3px 0 0 #0d9488;
}
.apply-card.locked { opacity: 0.72; background: #f8fafc; cursor: default; }
.apply-card.appointed-card {
  cursor: default;
  border-left: 3px solid #16a34a;
  background: #fff;
}
.apply-card.appointed-card:hover { border-color: var(--ehr-border-strong); border-left-color: #16a34a; background: #fff; }
.apply-card.appointed-card.rescheduling {
  border-color: #f59e0b;
  border-left-color: #d97706;
  background: #fffbeb;
  box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.16);
}
.booked-info-box {
  margin-top: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #f0fdf4;
  border: 1px solid #dcfce7;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.booked-time-line { font-size: 12px; color: #166534; }
.booked-time-line b { color: #15803d; }
.booked-sub-line { font-size: 11px; color: var(--ehr-text-secondary); }
.appointed-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px dashed var(--ehr-border);
}
.btn-reschedule {
  background: #eff6ff;
  border-color: #93c5fd;
  color: #1d4ed8;
  font-weight: 500;
}
.btn-reschedule:hover:not(:disabled) { background: #dbeafe; border-color: #60a5fa; color: #1e40af; }
.apply-chk { margin-top: 3px; width: 15px; height: 15px; accent-color: #0d9488; cursor: pointer; flex-shrink: 0; }
.apply-content { flex: 1; min-width: 0; }
.apply-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 6px; margin-bottom: 4px; }
.apply-title { font-weight: 600; font-size: 12.5px; color: var(--ehr-text); }
.status-badges { display: flex; gap: 4px; flex-shrink: 0; }
.apply-meta { display: flex; flex-wrap: wrap; gap: 8px; font-size: 11.5px; color: var(--ehr-text-muted); }
.seat-emph { color: var(--ehr-primary); font-weight: 600; }

.compat-methods {
  margin-top: 5px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--ehr-text-muted);
}
.method-tag {
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--ehr-border-strong);
  background: #f8fafc;
  color: var(--ehr-text-secondary);
  font-size: 11px;
  cursor: pointer;
}
.method-tag:hover { border-color: var(--ehr-primary); color: var(--ehr-primary); }
.method-tag.current {
  border-color: #0d9488;
  background: #ccfbf1;
  color: #0f766e;
  font-weight: 600;
}

.apply-items-sub {
  margin-top: 6px;
  padding-top: 5px;
  border-top: 1px dashed var(--ehr-border);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.sub-item-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  padding: 3px 6px;
  border-radius: 5px;
  background: #f8fafc;
}
.sub-item-row.matched { background: #f3e8ff; color: #5b21b6; font-weight: 600; }
.sub-seat { color: var(--ehr-text-muted); font-size: 11px; }

/* 中栏 */
.center-body { display: flex; flex-direction: column; }
.context-grid {
  display: grid;
  grid-template-columns: 90px 1fr 90px 1fr;
  border: 1px solid var(--ehr-border);
  border-radius: 8px;
  overflow: hidden;
  margin-bottom: 11px;
  font-size: 12px;
  background: #fff;
  flex-shrink: 0;
}
.ctx-label {
  background: #f8fafc;
  color: var(--ehr-text-muted);
  padding: 6px 9px;
  border-bottom: 1px solid var(--ehr-border);
  border-right: 1px solid var(--ehr-border);
  font-weight: 600;
}
.ctx-val {
  padding: 6px 9px;
  border-bottom: 1px solid var(--ehr-border);
  border-right: 1px solid var(--ehr-border);
  color: var(--ehr-text);
  font-weight: 500;
}
.ctx-val:nth-child(4n) { border-right: none; }
.ctx-span { grid-column: span 3; border-right: none; }
.notice-val { color: var(--ehr-warn); background: rgba(255, 251, 235, 0.55); }

.calendar-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 7px;
  flex-shrink: 0;
}
.calendar-month { font-weight: 700; font-size: 13px; }
.week-strip {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px;
  margin-bottom: 11px;
  flex-shrink: 0;
}
.day-cell {
  border: 1px solid var(--ehr-border-strong);
  border-radius: 9px;
  padding: 7px 4px;
  text-align: center;
  cursor: pointer;
  background: #fff;
  transition: all 0.15s ease;
}
.day-cell:hover { border-color: var(--ehr-primary); }
.day-cell.active { background: var(--ehr-primary); border-color: var(--ehr-primary); color: #fff; }
.day-cell.active .day-sub { color: rgba(255, 255, 255, 0.85); }
.day-date { font-size: 13px; font-weight: 700; }
.day-sub { font-size: 10.5px; color: var(--ehr-text-muted); margin-top: 2px; }
.day-cap {
  margin-top: 4px;
  font-size: 10px;
  display: inline-block;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--ehr-success-bg);
  color: var(--ehr-success);
  font-weight: 600;
}
.day-cell.active .day-cap { background: rgba(255, 255, 255, 0.22); color: #fff; }
.day-cap.empty { background: #f1f5f9; color: var(--ehr-text-muted); }
.day-cap.warn { background: var(--ehr-warn-bg); color: var(--ehr-warn); }
.day-cell.active .day-cap.warn { background: rgba(245, 158, 11, 0.3); color: #fef3c7; }

.slot-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 9px;
  padding-bottom: 7px;
  border-bottom: 1px solid var(--ehr-border);
  flex-shrink: 0;
}
.slot-filters { display: flex; align-items: center; gap: 10px; }
.chk-label { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; cursor: pointer; }
.select-sm { height: 26px; font-size: 12px; }
.rule-hint { font-size: 12px; color: var(--ehr-text-secondary); }

.slots-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px;
}
.slot-card {
  border: 1px solid var(--ehr-border-strong);
  border-radius: 9px;
  padding: 9px 10px;
  cursor: pointer;
  background: #fff;
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
  transition: all 0.15s ease;
}
.slot-card:hover:not(:disabled) { border-color: #0d9488; background: #f0fdfa; }
.slot-card.batch-fit {
  border: 1.5px solid #16a34a;
  background: linear-gradient(135deg, #f0fdf4 0%, #ffffff 100%);
  box-shadow: 0 2px 6px rgba(22, 163, 74, 0.1);
}
.slot-card.insufficient { border: 1px dashed #f59e0b; background: #fffbeb; }
.slot-card.disabled { border: 1px dashed #cbd5e1; background: #f8fafc; color: var(--ehr-text-muted); }
.slot-card.unclickable { cursor: not-allowed; opacity: 0.65; }
.slot-card.selected {
  border-color: #0d9488;
  border-style: solid;
  background: #ccfbf1;
  box-shadow: 0 0 0 2px rgba(13, 148, 136, 0.22);
}
.slot-time-row { display: flex; align-items: center; justify-content: space-between; gap: 4px; font-weight: 700; font-size: 12.5px; }
.reschedule-banner {
  margin-bottom: 10px;
  padding: 9px 12px;
  border-radius: 9px;
  background: #fffbeb;
  border: 1px solid #fcd34d;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  flex-shrink: 0;
}
.reschedule-banner-main { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #78350f; }
.reschedule-banner-sub { font-size: 11.5px; color: #92400e; }
.reschedule-groups { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; margin-top: 2px; font-size: 11px; }
.resched-target { color: #0f766e; }
.slot-card.orig-slot { border: 1.5px dashed #d97706; background: #fffbeb; }
.slot-orig-tag { font-size: 10px; padding: 1px 6px; border-radius: 999px; background: #f59e0b; color: #fff; font-weight: 600; white-space: nowrap; }
.slot-fit-tag { font-size: 10px; padding: 1px 6px; border-radius: 999px; background: #16a34a; color: #fff; font-weight: 600; white-space: nowrap; }
.slot-insuff-tag { font-size: 10px; padding: 1px 6px; border-radius: 999px; background: #fef3c7; color: #b45309; font-weight: 600; white-space: nowrap; }
.slot-full-tag { font-size: 10px; padding: 1px 6px; border-radius: 999px; background: #e2e8f0; color: #475569; font-weight: 600; white-space: nowrap; }
.slot-status-row { display: flex; align-items: center; justify-content: space-between; font-size: 11.5px; color: var(--ehr-text-muted); }
.slot-remain { font-weight: 600; }
.slot-remain.ok { color: var(--ehr-success); }
.slot-remain.warn { color: var(--ehr-warn); }
.slot-remain.full { color: var(--ehr-danger); }
.slot-span-hint { font-size: 10.5px; color: #0f766e; font-weight: 600; }

/* IPD 临床交接信息 */
.ipd-clinical-box {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(240, 253, 244, 0.7);
  border: 1px solid #bbf7d0;
  flex-shrink: 0;
}
.ipd-clinical-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
  font-size: 12px;
  color: #166534;
}
.preset-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.preset-chip {
  border: 1px solid #86efac;
  background: #fff;
  color: #15803d;
  border-radius: 999px;
  padding: 1px 8px;
  font-size: 11px;
  cursor: pointer;
}
.preset-chip:hover { background: #dcfce7; }
.ipd-fields { display: grid; grid-template-columns: 140px 150px 1fr; gap: 8px; }

.col-footer {
  padding: 10px 14px;
  border-top: 1px solid var(--ehr-border);
  background: rgba(248, 250, 252, 0.8);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.selected-summary { font-size: 12px; color: var(--ehr-text-secondary); flex: 1; min-width: 220px; }
.extra-only-hint { color: var(--ehr-warn); font-weight: 600; }
.footer-btns { display: flex; gap: 8px; flex-shrink: 0; }
.btn-amber-emph {
  background: #fffbeb;
  border-color: #f59e0b;
  color: #b45309;
  font-weight: 600;
}
.btn-amber-emph:hover:not(:disabled) { background: #fef3c7; border-color: #d97706; color: #92400e; }

/* 右栏结果 */
.result-card {
  border: 1px solid var(--ehr-border-strong);
  border-left: 3px solid #16a34a;
  border-radius: 9px;
  padding: 10px;
  margin-bottom: 8px;
  background: #fff;
}
.result-card.rescheduling {
  border-color: #f59e0b;
  border-left-color: #d97706;
  background: #fffbeb;
  box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.16);
}
.result-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 6px; margin-bottom: 5px; }
.result-title { font-weight: 600; font-size: 12.5px; }
.result-row { font-size: 11.5px; color: var(--ehr-text-secondary); margin-top: 3px; }
.result-time { font-size: 12px; color: var(--ehr-primary); font-weight: 700; margin-top: 5px; }
.result-clinical {
  margin-top: 6px;
  padding: 5px 7px;
  border-radius: 6px;
  background: #f0fdf4;
  border: 1px solid #dcfce7;
  font-size: 11px;
  color: #166534;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.result-note { width: 100%; color: var(--ehr-text-secondary); }
.result-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px dashed var(--ehr-border);
}
.opd-no-cancel-hint { margin-right: auto; font-size: 11px; color: var(--ehr-text-muted); }
.inline-confirm {
  margin-top: 8px;
  padding: 6px 8px;
  border-radius: 7px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11.5px;
  color: #991b1b;
}
.inline-confirm-btns { display: flex; gap: 5px; }

.empty-box { text-align: center; padding: 28px 14px; color: var(--ehr-text-muted); font-size: 12px; line-height: 1.6; }
.empty-box.compact { padding: 14px 10px; }

.board-toast {
  position: fixed;
  top: 16px;
  right: 20px;
  z-index: 95;
  padding: 9px 15px;
  border-radius: 10px;
  font-size: 12.5px;
  font-weight: 500;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.18);
  color: #fff;
  background: #0f172a;
}
.board-toast.tone-success { background: #15803d; }
.board-toast.tone-danger { background: #dc2626; }

/* 凭条打印弹窗 */
.slip-mask {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(15, 23, 42, 0.42);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.slip-modal {
  width: 560px;
  max-width: 100%;
  max-height: 85vh;
  background: #fff;
  border-radius: 14px;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.24);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.slip-head {
  padding: 12px 16px;
  border-bottom: 1px solid var(--ehr-border);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
}
.slip-sub { font-size: 12px; color: var(--ehr-text-muted); margin-top: 2px; }
.slip-close { border: none; background: transparent; font-size: 20px; color: var(--ehr-text-muted); cursor: pointer; }
.slip-body { padding: 14px 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.slip-card { border: 1px solid var(--ehr-border-strong); border-radius: 10px; padding: 12px; background: #fafbfd; }
.slip-card-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.slip-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 12px; font-size: 12px; }
.slip-grid span { color: var(--ehr-text-muted); }
.slip-time { color: var(--ehr-primary); }
.slip-notice {
  margin-top: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #fffbeb;
  border: 1px solid #fde68a;
  font-size: 11.5px;
  color: #92400e;
}
.slip-foot { padding: 10px 16px; border-top: 1px solid var(--ehr-border); display: flex; justify-content: flex-end; gap: 8px; }

@media (max-width: 1280px) {
  .board-grid,
  .board-grid.has-banner {
    grid-template-columns: 380px minmax(0, 1fr);
    height: auto;
  }
  .ipd-fields { grid-template-columns: 1fr 1fr; }
  .ipd-note-field { grid-column: span 2; }
}
@media (max-width: 960px) {
  .board-grid,
  .board-grid.has-banner {
    grid-template-columns: 1fr;
    height: auto;
  }
}
</style>
