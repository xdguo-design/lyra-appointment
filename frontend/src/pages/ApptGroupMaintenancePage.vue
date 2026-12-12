<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import PageTipButton from '../components/PageTipButton.vue'
import { medtechDictApi, type MedtechDictEntryRow } from '../api/medtechDict'

const apptGroupTips = [
  '左栏按执行工作组归组管理服务组，右栏维护预约控制、注意事项、检查项目与登记人员。',
  '停用渠道后其余参数与执行工作组名单将保留但不参与预约；名单与登记人员留空表示不限制。',
  '排班模板与时段划分请在「医技排班管理台」中维护。',
]
import { medtechApptGroupApi } from '../api/medtechApptGroup'
import type {
  MedtechExecWorkgroupOption,
  MedtechGroupChannelControl,
  MedtechGroupDetail,
  MedtechGroupItem,
  MedtechGroupMaintenancePayload,
  MedtechGroupNotice,
  MedtechGroupRow,
  MedtechStaffDirectoryRow,
} from '../api/medtechApptGroup'

type ChannelKey = 'opd' | 'ipd' | 'chk'

const groups = ref<MedtechGroupRow[]>([])
const selectedCode = ref('')
const detail = ref<MedtechGroupDetail | null>(null)
const loading = ref(false)
const busy = ref(false)
const activeTab = ref<'control' | 'notices' | 'items' | 'staff'>('control')
const error = ref('')
const message = ref('')

const deviceOptions = ref<{ label: string; value: string }[]>([])
const execGroups = ref<MedtechExecWorkgroupOption[]>([])
const staffDirectory = ref<MedtechStaffDirectoryRow[]>([])

const selected = computed(() => groups.value.find((g) => g.groupCode === selectedCode.value) ?? null)

function flash(text: string) {
  message.value = text
  error.value = ''
  window.setTimeout(() => { if (message.value === text) message.value = '' }, 2600)
}

async function run(action: () => Promise<void>) {
  error.value = ''
  try {
    await action()
  } catch (e: unknown) {
    error.value = e instanceof Error ? e.message : '操作失败'
  }
}

// ---- 左栏：按执行工作组分组 ----

const workgroupBuckets = computed(() => {
  const byCode = new Map<string, MedtechGroupRow[]>()
  const unbound: MedtechGroupRow[] = []
  for (const group of groups.value) {
    const code = group.execWorkgroupCode?.trim()
    if (code) {
      const bucket = byCode.get(code)
      if (bucket) bucket.push(group)
      else byCode.set(code, [group])
    } else {
      unbound.push(group)
    }
  }
  const buckets = execGroups.value.map((option) => ({
    key: option.workgroupCode,
    workgroupCode: option.workgroupCode,
    name: option.workgroupName,
    deptName: option.sourceDeptName || '',
    items: byCode.get(option.workgroupCode) ?? [],
  }))
  if (unbound.length) {
    buckets.push({ key: '__unbound__', workgroupCode: '', name: '未指定执行工作组', deptName: '', items: unbound })
  }
  return buckets
})

const togglingCode = ref('')

async function toggleEnabled(group: MedtechGroupRow, enabled: boolean) {
  if (togglingCode.value) return
  togglingCode.value = group.groupCode
  await run(async () => {
    await medtechApptGroupApi.setEnabled(group.groupCode, enabled)
    group.enabled = enabled
    if (detail.value?.group.groupCode === group.groupCode) {
      detail.value.group.enabled = enabled
      ctrlForm.enabled = enabled
    }
    flash(enabled ? `「${group.groupName}」已启用` : `「${group.groupName}」已停用`)
  }).finally(() => { togglingCode.value = '' })
}

// ---- 新增预约组 ----

const createModalOpen = ref(false)
const createWorkgroupCode = ref('')
const createBusy = ref(false)
const createForm = reactive({
  groupCode: '',
  groupName: '',
  appointType: 'TIMESLOT' as 'TIMESLOT' | 'REALTIME',
  appointMode: 'APPLY' as 'APPLY' | 'ITEM' | 'POSITION' | 'METHOD',
  appointDays: 7,
  slotMinutes: 30,
  workStart: '08:00',
  workEnd: '17:00',
  restStart: '12:00',
  restEnd: '13:30',
})

const createWorkgroupName = computed(
  () => execGroups.value.find((o) => o.workgroupCode === createWorkgroupCode.value)?.workgroupName ?? '',
)

function openCreateModal(workgroupCode: string) {
  createWorkgroupCode.value = workgroupCode
  createForm.groupCode = ''
  createForm.groupName = ''
  createForm.appointType = 'TIMESLOT'
  createForm.appointMode = 'APPLY'
  createForm.appointDays = 7
  createForm.slotMinutes = 30
  createForm.workStart = '08:00'
  createForm.workEnd = '17:00'
  createForm.restStart = '12:00'
  createForm.restEnd = '13:30'
  // 同执行工作组排班口径必须一致：静默继承同组已有取值，避免新建组默认值触发硬校验
  const peer = groups.value.find((g) => g.execWorkgroupCode === workgroupCode)
  if (peer) {
    createForm.appointType = peer.appointType
    createForm.appointMode = peer.appointMode
    createForm.appointDays = peer.appointDays
    createForm.slotMinutes = peer.slotMinutes
    createForm.workStart = peer.workStart
    createForm.workEnd = peer.workEnd
    createForm.restStart = peer.restStart ?? ''
    createForm.restEnd = peer.restEnd ?? ''
  }
  createModalOpen.value = true
}

async function submitCreate() {
  const code = createForm.groupCode.trim()
  const name = createForm.groupName.trim()
  if (!/^MT-SG-[A-Za-z0-9-]{1,26}$/.test(code)) {
    error.value = '预约组编码需以 MT-SG- 开头，只含字母数字与连字符（总长 ≤ 32）'
    return
  }
  if (!name) { error.value = '请填写预约组名称'; return }
  createBusy.value = true
  await run(async () => {
    await medtechScheduleApiSaveGroup({
      groupCode: code,
      groupName: name,
      execOrg: createWorkgroupName.value,
      execWorkgroupCode: createWorkgroupCode.value || null,
      appointType: createForm.appointType,
      appointMode: createForm.appointMode,
      seatNum: 1,
      appointDays: createForm.appointDays,
      delayAppointMinutes: 0,
      slotMinutes: createForm.slotMinutes,
      slotCapacity: 1,
      workStart: createForm.workStart,
      workEnd: createForm.workEnd,
      restStart: createForm.restStart || null,
      restEnd: createForm.restEnd || null,
      enabled: true,
      autoEnabled: false,
      autoSource: 'TEMPLATE',
      autoLeadDays: createForm.appointDays,
      items: [],
    })
    flash(`预约组「${name}」已创建`)
    createModalOpen.value = false
    await loadGroups()
    const created = groups.value.find((g) => g.groupCode === code)
    if (created) selectGroup(created)
  }).finally(() => { createBusy.value = false })
}

// 延迟导入避免循环依赖
async function medtechScheduleApiSaveGroup(payload: Parameters<typeof import('../api/medtechSchedule').medtechScheduleApi.saveGroup>[0]) {
  const { medtechScheduleApi } = await import('../api/medtechSchedule')
  return medtechScheduleApi.saveGroup(payload)
}

// ---- 加载 ----

async function loadGroups() {
  loading.value = true
  try {
    groups.value = (await medtechApptGroupApi.list()).rows
    if (selectedCode.value && !groups.value.some((g) => g.groupCode === selectedCode.value)) {
      selectedCode.value = ''
      detail.value = null
    }
  } finally {
    loading.value = false
  }
}

async function loadDetail(code: string) {
  const data = await medtechApptGroupApi.detail(code)
  detail.value = data
  fillCtrlForm(data.group)
  fillDeptScopes(data)
  staffSelected.value = data.staff.map((s) => s.staffCode)
}

function selectGroup(group: MedtechGroupRow) {
  selectedCode.value = group.groupCode
  void run(() => loadDetail(group.groupCode))
}

async function reload() {
  await run(async () => {
    await loadGroups()
    if (selectedCode.value) await loadDetail(selectedCode.value)
  })
}

async function loadDevices() {
  await run(async () => {
    const { rows } = await medtechDictApi.listTypes()
    deviceOptions.value = rows
      .filter((row) => row.enabled)
      .map((row) => ({ label: `${row.typeName}（${row.typeCode}）`, value: row.typeCode }))
  })
}

function deviceLabel(code: string | null | undefined): string {
  if (!code) return ''
  return deviceOptions.value.find((option) => option.value === code)?.label ?? code
}

// ---- 预约控制 ----

function emptyChannel(): MedtechGroupChannelControl {
  return { bookable: false, centerBookable: false, doctorBookable: false, selfBookable: false, bookableDays: 7, delayMinutes: 0, releaseMinutes: 0 }
}

const channelDefs = [
  { key: 'opd', label: '门诊预约' },
  { key: 'ipd', label: '住院预约' },
  { key: 'chk', label: '体检预约' },
] as const

const ctrlForm = reactive({
  execWorkgroupCode: null as string | null,
  deviceType: null as string | null,
  address: '',
  appointMode: 'APPLY' as 'APPLY' | 'ITEM' | 'POSITION' | 'METHOD',
  appointType: 'TIMESLOT' as 'TIMESLOT' | 'REALTIME',
  enabled: true,
  matchRule: 'pass' as 'pass' | 'veto',
  matchPriority: 1,
  opd: emptyChannel(),
  ipd: emptyChannel(),
  chk: emptyChannel(),
})

const scopeForm = reactive<Record<ChannelKey, { mode: 'WHITELIST' | 'BLACKLIST'; deptCodes: string[] }>>({
  opd: { mode: 'WHITELIST', deptCodes: [] },
  ipd: { mode: 'WHITELIST', deptCodes: [] },
  chk: { mode: 'WHITELIST', deptCodes: [] },
})

function fillCtrlForm(row: MedtechGroupRow) {
  ctrlForm.execWorkgroupCode = row.execWorkgroupCode ?? null
  ctrlForm.deviceType = row.deviceType ?? null
  ctrlForm.address = row.address ?? ''
  ctrlForm.appointMode = row.appointMode
  ctrlForm.appointType = row.appointType
  ctrlForm.enabled = row.enabled
  ctrlForm.matchRule = row.matchRule
  ctrlForm.matchPriority = row.matchPriority
  fillChannel('opd', row, 'opdBookable', 'opdCenterBookable', 'opdDoctorBookable', 'opdSelfBookable', 'opdBookableDays', 'opdDelayMinutes', 'opdReleaseMinutes')
  fillChannel('ipd', row, 'ipdBookable', 'ipdCenterBookable', 'ipdClinicalBookable', 'ipdSelfBookable', 'ipdBookableDays', 'ipdDelayMinutes', 'ipdReleaseMinutes')
  fillChannel('chk', row, 'chkBookable', 'chkCenterBookable', 'chkCenterBookable', 'chkSelfBookable', 'chkBookableDays', 'chkDelayMinutes', 'chkReleaseMinutes')
}

type RowField = Pick<MedtechGroupRow,
  'opdBookable' | 'opdCenterBookable' | 'opdDoctorBookable' | 'opdSelfBookable' | 'opdBookableDays' | 'opdDelayMinutes' | 'opdReleaseMinutes'>

function fillChannel(key: ChannelKey, row: RowField, b: string, c: string, d: string, s: string, days: string, delay: string, release: string) {
  const record = row as unknown as Record<string, unknown>
  ctrlForm[key].bookable = Boolean(record[b])
  ctrlForm[key].centerBookable = Boolean(record[c])
  ctrlForm[key].doctorBookable = Boolean(record[d])
  ctrlForm[key].selfBookable = Boolean(record[s])
  ctrlForm[key].bookableDays = Number(record[days] ?? 7)
  ctrlForm[key].delayMinutes = Number(record[delay] ?? 0)
  ctrlForm[key].releaseMinutes = Number(record[release] ?? 0)
}

function fillDeptScopes(data: MedtechGroupDetail) {
  ;(['opd', 'ipd'] as const).forEach((key) => {
    const scope = data.deptScopes?.[key]
    scopeForm[key].mode = scope?.mode === 'BLACKLIST' ? 'BLACKLIST' : 'WHITELIST'
    scopeForm[key].deptCodes = [...(scope?.deptCodes ?? [])]
  })
}

async function saveControl() {
  if (!selectedCode.value) return
  if (!ctrlForm.deviceType) { error.value = '当前维护的是检查服务组，设备类型为必填项'; return }
  busy.value = true
  await run(async () => {
    const payload: MedtechGroupMaintenancePayload = {
      execWorkgroupCode: ctrlForm.execWorkgroupCode,
      deviceType: ctrlForm.deviceType,
      address: ctrlForm.address.trim() || null,
      appointMode: ctrlForm.appointMode,
      appointType: ctrlForm.appointType,
      enabled: ctrlForm.enabled,
      matchRule: ctrlForm.matchRule,
      matchPriority: ctrlForm.matchPriority,
      opd: { ...ctrlForm.opd },
      ipd: { ...ctrlForm.ipd },
      chk: { ...ctrlForm.chk },
      deptScopes: {
        opd: { ...scopeForm.opd },
        ipd: { ...scopeForm.ipd },
      },
    }
    const result = await medtechApptGroupApi.saveMaintenance(selectedCode.value, payload)
    fillCtrlForm(result.group)
    fillDeptScopes(result)
    await loadGroups()
    flash('预约控制已保存')
  }).finally(() => { busy.value = false })
}

function resolveExecDeptKey(workgroupCode: string | null | undefined, execOrg?: string | null): string {
  const wgCode = workgroupCode?.trim()
  if (wgCode) {
    const wg = execGroups.value.find((o) => o.workgroupCode === wgCode)
    if (wg?.sourceDeptCode?.trim()) return `DEPT::${wg.sourceDeptCode.trim()}`
    return `WG::${wgCode}`
  }
  const org = execOrg?.trim()
  if (org) return `ORG::${org}`
  return ''
}

const sameDeptDevicePeer = computed(() => {
  if (!selectedCode.value || !ctrlForm.deviceType) return null
  const currentDeptKey = resolveExecDeptKey(ctrlForm.execWorkgroupCode, selected.value?.execOrg)
  return (
    groups.value.find((g) => {
      if (g.groupCode === selectedCode.value) return false
      if (g.deviceType !== ctrlForm.deviceType) return false
      if (currentDeptKey) {
        return resolveExecDeptKey(g.execWorkgroupCode, g.execOrg) === currentDeptKey
      }
      return true
    }) ?? null
  )
})

// 同执行科室、同设备下的预约组占位类型必须一致：切换执行工作组或设备类型时自动同步
watch(
  () => [ctrlForm.execWorkgroupCode, ctrlForm.deviceType] as const,
  ([, deviceType]) => {
    if (!deviceType || !selectedCode.value) return
    const peer = sameDeptDevicePeer.value
    if (peer && peer.appointMode !== ctrlForm.appointMode) {
      ctrlForm.appointMode = peer.appointMode
      flash(
        `同执行科室、同设备「${deviceLabel(deviceType)}」下已有「${peer.groupName}」使用「${peer.appointModeLabel}」，占位类型已自动同步`,
      )
    }
  },
)

// ---- 名单弹窗 ----

const scopeModalOpen = ref(false)
const scopeModalChannel = ref<ChannelKey>('opd')
const scopeModalMode = ref<'WHITELIST' | 'BLACKLIST'>('WHITELIST')
const scopeModalCodes = ref<string[]>([])
const scopeSearch = ref('')

const scopeModalChannelLabel = computed(
  () => channelDefs.find((ch) => ch.key === scopeModalChannel.value)?.label ?? '',
)

const filteredScopeOptions = computed(() => {
  const keyword = scopeSearch.value.trim().toLowerCase()
  if (!keyword) return execGroups.value
  return execGroups.value.filter((row) =>
    [row.workgroupName, row.workgroupCode, row.sourceDeptName].some((value) =>
      (value ?? '').toLowerCase().includes(keyword),
    ),
  )
})

function openScopeModal(key: ChannelKey) {
  scopeModalChannel.value = key
  scopeModalMode.value = scopeForm[key].mode
  scopeModalCodes.value = [...scopeForm[key].deptCodes]
  scopeSearch.value = ''
  scopeModalOpen.value = true
}

function toggleScopeChoice(code: string, checked: boolean) {
  scopeModalCodes.value = checked
    ? [...scopeModalCodes.value.filter((item) => item !== code), code]
    : scopeModalCodes.value.filter((item) => item !== code)
}

function applyScopeModal() {
  const key = scopeModalChannel.value
  scopeForm[key].mode = scopeModalMode.value
  scopeForm[key].deptCodes = [...scopeModalCodes.value]
  scopeModalOpen.value = false
}

function scopeSummary(key: ChannelKey) {
  const codes = scopeForm[key].deptCodes
  if (!codes.length) return '未选择 · 不限制执行工作组'
  const names = codes.map((code) => execGroups.value.find((opt) => opt.workgroupCode === code)?.workgroupName ?? code)
  const head = names.slice(0, 3).join('、')
  return names.length > 3 ? `已选 ${names.length} 个 · ${head} 等` : `已选 ${names.length} 个 · ${head}`
}

// ---- 注意事项 ----

const noticeModalOpen = ref(false)
const noticeEditing = ref(false)
const noticeForm = reactive({ noticeCode: '', noticeContent: '', enabled: true })

function openNoticeModal(item: MedtechGroupNotice | null) {
  noticeEditing.value = item != null
  noticeForm.noticeCode = item?.noticeCode ?? nextNoticeCode()
  noticeForm.noticeContent = item?.noticeContent ?? ''
  noticeForm.enabled = item?.enabled ?? true
  noticeModalOpen.value = true
}

function nextNoticeCode(): string {
  const nums = (detail.value?.notices ?? [])
    .map((n) => Number(n.noticeCode.replace(/^N-/, '')))
    .filter((n) => !Number.isNaN(n))
  let n = 1
  while (nums.includes(n)) n++
  return `N-${String(n).padStart(3, '0')}`
}

async function toggleNotice(code: string, content: string, enabled: boolean) {
  if (!selectedCode.value) return
  await run(async () => {
    await medtechApptGroupApi.saveNotice(selectedCode.value, { noticeCode: code, noticeContent: content, enabled })
    await loadDetail(selectedCode.value)
    flash('已保存')
  })
}

async function submitNotice() {
  if (!selectedCode.value) return
  if (!noticeForm.noticeCode.trim() || !noticeForm.noticeContent.trim()) { error.value = '请填写编码与内容'; return }
  busy.value = true
  await run(async () => {
    await medtechApptGroupApi.saveNotice(selectedCode.value, {
      noticeCode: noticeForm.noticeCode.trim(),
      noticeContent: noticeForm.noticeContent.trim(),
      enabled: noticeForm.enabled,
    })
    flash(noticeEditing.value ? '注意事项已更新' : '注意事项已添加')
    noticeModalOpen.value = false
    await loadDetail(selectedCode.value)
    await loadGroups()
  }).finally(() => { busy.value = false })
}

async function removeNotice(code: string) {
  if (!selectedCode.value) return
  await run(async () => {
    await medtechApptGroupApi.deleteNotice(selectedCode.value, code)
    await loadDetail(selectedCode.value)
    await loadGroups()
    flash('已删除')
  })
}

// ---- 检查项目 ----

const itemModalOpen = ref(false)
const itemEditing = ref(false)
const itemForm = reactive({
  itemCode: '',
  itemName: '',
  positionCode: '',
  positionName: '',
  methodCode: '',
  methodName: '',
  seatNum: 1,
})
const devicePositions = ref<MedtechDictEntryRow[]>([])
const deviceMethods = ref<MedtechDictEntryRow[]>([])

async function openItemModal(item: MedtechGroupItem | null) {
  itemEditing.value = item != null
  itemForm.itemCode = item?.itemCode ?? ''
  itemForm.itemName = item?.itemName ?? ''
  itemForm.positionCode = item?.positionCode ?? ''
  itemForm.positionName = item?.positionName ?? ''
  itemForm.methodCode = item?.methodCode ?? ''
  itemForm.methodName = item?.methodName ?? ''
  itemForm.seatNum = item?.seatNum ?? 1
  itemModalOpen.value = true
  devicePositions.value = []
  deviceMethods.value = []
  if (ctrlForm.deviceType) {
    try {
      const detailRes = await medtechDictApi.detail(ctrlForm.deviceType)
      devicePositions.value = detailRes.positions.filter((p) => p.enabled)
      deviceMethods.value = detailRes.methods.filter((m) => m.enabled)
    } catch {
      // ignore if device has no dict entries
    }
  }
}

function onPositionChange(code: string) {
  itemForm.positionCode = code
  itemForm.positionName = devicePositions.value.find((p) => p.positionCode === code)?.positionName ?? ''
}

function onMethodChange(code: string) {
  itemForm.methodCode = code
  itemForm.methodName = deviceMethods.value.find((m) => m.methodCode === code)?.methodName ?? ''
}

async function submitItem() {
  if (!selectedCode.value) return
  if (!itemForm.itemCode.trim() || !itemForm.itemName.trim()) { error.value = '请填写项目编码与名称'; return }
  busy.value = true
  await run(async () => {
    await medtechApptGroupApi.saveItem(selectedCode.value, {
      itemCode: itemForm.itemCode.trim(),
      itemName: itemForm.itemName.trim(),
      positionCode: itemForm.positionCode.trim(),
      positionName: itemForm.positionName.trim(),
      methodCode: itemForm.methodCode.trim(),
      methodName: itemForm.methodName.trim(),
      seatNum: itemForm.seatNum,
    })
    flash(itemEditing.value ? '检查项目已更新' : '检查项目已添加')
    itemModalOpen.value = false
    await loadDetail(selectedCode.value)
    await loadGroups()
  }).finally(() => { busy.value = false })
}

async function removeItem(code: string) {
  if (!selectedCode.value) return
  await run(async () => {
    await medtechApptGroupApi.deleteItem(selectedCode.value, code)
    await loadDetail(selectedCode.value)
    await loadGroups()
    flash('已删除')
  })
}

// ---- 登记人员 ----

const staffSelected = ref<string[]>([])
const staffModalOpen = ref(false)
const staffModalCodes = ref<string[]>([])
const staffSearch = ref('')

const filteredStaffOptions = computed(() => {
  const keyword = staffSearch.value.trim().toLowerCase()
  if (!keyword) return staffDirectory.value
  return staffDirectory.value.filter(
    (item) =>
      (item.displayName ?? '').toLowerCase().includes(keyword) || item.staffCode.toLowerCase().includes(keyword),
  )
})

const staffSelectedRows = computed(() =>
  staffSelected.value.map((code) => {
    const hit = staffDirectory.value.find((item) => item.staffCode === code)
    return hit ?? { staffCode: code, displayName: code }
  }),
)

function openStaffModal() {
  staffModalCodes.value = [...staffSelected.value]
  staffSearch.value = ''
  staffModalOpen.value = true
}

function toggleStaffChoice(code: string, checked: boolean) {
  staffModalCodes.value = checked
    ? [...staffModalCodes.value.filter((item) => item !== code), code]
    : staffModalCodes.value.filter((item) => item !== code)
}

function applyStaffModal() {
  staffSelected.value = [...staffModalCodes.value]
  staffModalOpen.value = false
}

function removeStaffTag(code: string) {
  staffSelected.value = staffSelected.value.filter((item) => item !== code)
}

async function saveStaffSelection() {
  if (!selectedCode.value) return
  busy.value = true
  await run(async () => {
    await medtechApptGroupApi.saveStaff(selectedCode.value, staffSelected.value)
    await loadDetail(selectedCode.value)
    await loadGroups()
    flash('登记人员已保存')
  }).finally(() => { busy.value = false })
}

onMounted(() => {
  void loadDevices()
  void run(async () => {
    execGroups.value = (await medtechApptGroupApi.execWorkgroups()).rows
    staffDirectory.value = (await medtechApptGroupApi.staffDirectory()).rows
  })
  void run(loadGroups)
})
</script>

<template>
  <section class="page-header">
    <div>
      <div class="page-kicker">独立预约平台 · 医技主数据</div>
      <h1 class="page-title">预约服务组维护 <span class="tag tag-blue">预约控制 / 注意事项 / 检查项目 / 登记人员</span></h1>
    </div>
    <div class="header-meta">
      <PageTipButton storage-key="appt-groups" :tips="apptGroupTips" />
      <button class="btn" :disabled="loading" @click="reload">{{ loading ? '刷新中…' : '刷新' }}</button>
    </div>
  </section>

  <div v-if="error" class="banner banner-danger"><span>{{ error }}</span></div>
  <div v-if="message" class="banner banner-info"><span>{{ message }}</span></div>

  <div class="split-grid ag-grid">
    <!-- 左：服务组列表 -->
    <section class="pane">
      <header class="pane-head"><b>服务组</b><span class="ag-count">{{ groups.length }} 个</span></header>
      <div class="ag-list">
        <div v-if="!groups.length" class="ag-empty">暂无服务组，请在执行工作组下「＋ 新增预约组」。</div>
        <div v-for="org in workgroupBuckets" :key="org.key" class="ag-org">
          <div class="ag-org-head">
            <span class="ag-org-main">
              <span class="ag-org-name">{{ org.name }}</span>
              <span class="ag-org-dept">{{ org.deptName }}</span>
            </span>
            <span class="ag-org-right">
              <span class="ag-org-count">{{ org.items.length }} 个</span>
              <button class="btn btn-sm" @click="openCreateModal(org.workgroupCode)">＋ 新增预约组</button>
            </span>
          </div>
          <div
            v-for="item in org.items"
            :key="item.groupCode"
            role="button"
            tabindex="0"
            class="ag-item"
            :class="{ active: item.groupCode === selectedCode }"
            @click="selectGroup(item)"
            @keyup.enter="selectGroup(item)"
          >
            <span class="ag-item-main">
              <span class="ag-item-name">{{ item.groupName }}</span>
              <span class="ag-item-code">{{ item.groupCode }}</span>
              <span class="ag-item-badges">
                {{ deviceLabel(item.deviceType) || '设备未设置' }} · 项目 {{ item.itemCount }} · 注意 {{ item.noticeCount }} · 人员 {{ item.staffCount }}
              </span>
            </span>
            <label class="switch-inline" @click.stop>
              <input
                type="checkbox"
                :checked="item.enabled"
                :disabled="togglingCode === item.groupCode"
                @change="toggleEnabled(item, ($event.target as HTMLInputElement).checked)"
              />
              <span>{{ item.enabled ? '有效' : '停用' }}</span>
            </label>
          </div>
        </div>
      </div>
    </section>

    <!-- 右：维护 -->
    <section class="pane">
      <header class="pane-head">
        <div v-if="selected" class="ag-panel-title">
          <b>{{ selected.groupName }}</b>
          <span class="ag-item-code">{{ selected.groupCode }}</span>
          <span class="ag-panel-org">执行机构 {{ selected.execOrg }}</span>
          <span class="tag" :class="selected.enabled ? 'tag-green' : 'tag-gray'">{{ selected.enabled ? '有效' : '停用' }}</span>
        </div>
        <span v-else>请在左侧选择服务组</span>
        <button v-if="selected && activeTab === 'control'" class="btn btn-primary btn-sm" :disabled="busy" @click="saveControl">
          保存预约控制
        </button>
      </header>

      <div v-if="!selected" class="ag-empty big">左侧选择服务组后维护预约控制、注意事项、检查项目与登记人员。</div>

      <template v-else>
        <div class="subtabs">
          <button type="button" class="subtab" :class="{ active: activeTab === 'control' }" @click="activeTab = 'control'">预约控制</button>
          <button type="button" class="subtab" :class="{ active: activeTab === 'notices' }" @click="activeTab = 'notices'">注意事项（{{ detail?.notices.length ?? 0 }}）</button>
          <button type="button" class="subtab" :class="{ active: activeTab === 'items' }" @click="activeTab = 'items'">检查项目管理（{{ detail?.items.length ?? 0 }}）</button>
          <button type="button" class="subtab" :class="{ active: activeTab === 'staff' }" @click="activeTab = 'staff'">登记人员（{{ staffSelected.length }}）</button>
        </div>

        <div class="pane-body">
          <!-- ① 预约控制 -->
          <div v-if="activeTab === 'control'">
            <div class="ag-param-grid">
              <label class="field">
                <label>所属执行工作组</label>
                <select v-model="ctrlForm.execWorkgroupCode" class="select">
                  <option :value="null">未挂接（列表归入未指定执行工作组）</option>
                  <option v-for="opt in execGroups" :key="opt.workgroupCode" :value="opt.workgroupCode">
                    {{ opt.workgroupName }}{{ opt.sourceDeptName ? `（${opt.sourceDeptName}）` : '' }}
                  </option>
                </select>
              </label>
              <label class="field">
                <label>设备类型<i class="req">*</i></label>
                <select v-model="ctrlForm.deviceType" class="select">
                  <option :value="null">选择设备类型</option>
                  <option v-for="opt in deviceOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
              </label>
              <label class="field">
                <label>占位内容<i class="req">*</i></label>
                <select v-model="ctrlForm.appointMode" class="select" :disabled="Boolean(sameDeptDevicePeer)">
                  <option value="APPLY">申请单</option>
                  <option value="ITEM">项目</option>
                  <option value="POSITION">部位</option>
                  <option value="METHOD">方法</option>
                </select>
                <span v-if="sameDeptDevicePeer" class="ag-lock-hint">
                  同科室同设备已有「{{ sameDeptDevicePeer.groupName }}」使用「{{ sameDeptDevicePeer.appointModeLabel }}」，须保持一致
                </span>
              </label>
              <label class="field">
                <label>占位方式<i class="req">*</i></label>
                <select v-model="ctrlForm.appointType" class="select">
                  <option value="TIMESLOT">时段（数量池）</option>
                  <option value="REALTIME">时长（占位池）</option>
                </select>
              </label>
              <label v-if="ctrlForm.appointMode === 'ITEM'" class="field">
                <label>匹配规则<i class="req">*</i></label>
                <select v-model="ctrlForm.matchRule" class="select">
                  <option value="pass">一票通过（符合项目编码即可）</option>
                  <option value="veto">一票否决（须同时满足部位与方法）</option>
                </select>
              </label>
              <label v-if="ctrlForm.appointMode === 'ITEM'" class="field">
                <label>匹配优先级<i class="req">*</i></label>
                <input v-model.number="ctrlForm.matchPriority" class="input" type="number" min="0" max="999" />
              </label>
              <label class="field">
                <label>是否有效</label>
                <label class="switch-inline ag-switch-row">
                  <input v-model="ctrlForm.enabled" type="checkbox" />
                  <span>{{ ctrlForm.enabled ? '有效' : '停用' }}</span>
                </label>
              </label>
              <label class="field ag-field-wide">
                <label>检查地址</label>
                <input v-model="ctrlForm.address" class="input" maxlength="128" placeholder="如 1号楼地下一层 CT 室" />
              </label>
            </div>

            <div
              v-for="ch in channelDefs"
              :key="ch.key"
              class="ag-channel"
              :class="{ 'ag-channel-off': !ctrlForm[ch.key].bookable }"
            >
              <div class="ag-ch-head">
                <span class="ag-ch-id">
                  <input v-model="ctrlForm[ch.key].bookable" type="checkbox" />
                  <span class="ag-ch-name">{{ ch.label }}</span>
                  <span class="tag" :class="ctrlForm[ch.key].bookable ? 'tag-green' : 'tag-gray'">
                    {{ ctrlForm[ch.key].bookable ? '启用中' : '已停用' }}
                  </span>
                </span>
                <span class="ag-ch-sources">
                  <label class="switch-inline">
                    <input v-model="ctrlForm[ch.key].centerBookable" type="checkbox" :disabled="!ctrlForm[ch.key].bookable" />
                    <span>预约中心</span>
                  </label>
                  <label class="switch-inline">
                    <input
                      v-model="ctrlForm[ch.key].doctorBookable"
                      type="checkbox"
                      :disabled="ch.key === 'chk' || !ctrlForm[ch.key].bookable"
                    />
                    <span>{{ ch.key === 'ipd' ? '临床' : '医生' }}</span>
                  </label>
                  <label class="switch-inline">
                    <input v-model="ctrlForm[ch.key].selfBookable" type="checkbox" :disabled="!ctrlForm[ch.key].bookable" />
                    <span>自助</span>
                  </label>
                </span>
              </div>
              <div class="ag-ch-metrics">
                <label class="field">
                  <label>可约天数</label>
                  <input v-model.number="ctrlForm[ch.key].bookableDays" class="input" type="number" min="1" max="90" :disabled="!ctrlForm[ch.key].bookable" />
                </label>
                <label class="field">
                  <label>{{ ch.key === 'opd' ? '非医技延时(分)' : '延时(分)' }}</label>
                  <input v-model.number="ctrlForm[ch.key].delayMinutes" class="input" type="number" min="0" max="10080" :disabled="!ctrlForm[ch.key].bookable" />
                </label>
                <label class="field">
                  <label>释放延时(分)</label>
                  <input v-model.number="ctrlForm[ch.key].releaseMinutes" class="input" type="number" min="0" max="10080" :disabled="!ctrlForm[ch.key].bookable" />
                </label>
              </div>
              <div v-if="ch.key !== 'chk'" class="ag-ch-scope">
                <span class="ag-ch-scope-label">执行工作组范围</span>
                <span class="tag" :class="scopeForm[ch.key].mode === 'WHITELIST' ? 'tag-blue' : 'tag-amber'">
                  {{ scopeForm[ch.key].mode === 'WHITELIST' ? '白名单' : '黑名单' }}
                </span>
                <span class="ag-ch-scope-val">{{ scopeSummary(ch.key) }}</span>
                <button class="btn btn-sm" :disabled="!ctrlForm[ch.key].bookable" @click="openScopeModal(ch.key)">配置名单</button>
              </div>
            </div>
          </div>

          <!-- ② 注意事项 -->
          <div v-else-if="activeTab === 'notices'">
            <div class="ag-toolbar">
              <button class="btn btn-primary btn-sm" @click="openNoticeModal(null)">+ 添加</button>
            </div>
            <div class="tbl-wrap">
              <table>
                <thead>
                  <tr>
                    <th style="width: 120px">编码</th>
                    <th>内容</th>
                    <th style="width: 100px">有效</th>
                    <th style="width: 130px">操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in detail?.notices ?? []" :key="row.noticeCode">
                    <td class="mono">{{ row.noticeCode }}</td>
                    <td>{{ row.noticeContent }}</td>
                    <td>
                      <input type="checkbox" :checked="row.enabled" @change="toggleNotice(row.noticeCode, row.noticeContent, ($event.target as HTMLInputElement).checked)" />
                    </td>
                    <td class="op-cell">
                      <a class="link" @click="openNoticeModal(row)">编辑</a>
                      <a class="link danger" @click="removeNotice(row.noticeCode)">删除</a>
                    </td>
                  </tr>
                  <tr v-if="!(detail?.notices ?? []).length">
                    <td colspan="4" class="ag-empty">暂无注意事项。</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- ③ 检查项目 -->
          <div v-else-if="activeTab === 'items'">
            <div class="ag-toolbar">
              <button v-if="ctrlForm.appointMode === 'ITEM'" class="btn btn-primary btn-sm" @click="openItemModal(null)">+ 添加</button>
              <span v-if="ctrlForm.appointMode !== 'ITEM'" class="ag-toolbar-hint">
                当前占位内容不是「项目」，无需维护项目清单。
              </span>
            </div>
            <div class="tbl-wrap" :class="{ 'ag-readonly': ctrlForm.appointMode !== 'ITEM' }">
              <table>
                <thead>
                  <tr>
                    <th style="width: 170px">项目编码</th>
                    <th>项目名称</th>
                    <th style="width: 120px">检查部位</th>
                    <th style="width: 120px">检查方法</th>
                    <th style="width: 90px">占位数量</th>
                    <th v-if="ctrlForm.appointMode === 'ITEM'" style="width: 120px">操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in detail?.items ?? []" :key="row.itemCode">
                    <td class="mono">{{ row.itemCode }}</td>
                    <td>{{ row.itemName }}</td>
                    <td>{{ row.positionName || row.positionCode || '—' }}</td>
                    <td>{{ row.methodName || row.methodCode || '—' }}</td>
                    <td>{{ row.seatNum }}</td>
                    <td v-if="ctrlForm.appointMode === 'ITEM'">
                      <div class="op-cell">
                        <a class="link" @click="openItemModal(row)">编辑</a>
                        <a class="link danger" @click="removeItem(row.itemCode)">删除</a>
                      </div>
                    </td>
                  </tr>
                  <tr v-if="!(detail?.items ?? []).length">
                    <td :colspan="ctrlForm.appointMode === 'ITEM' ? 6 : 5" class="ag-empty">暂无检查项目。</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <!-- ④ 登记人员 -->
          <div v-else>
            <div class="ag-toolbar">
              <button class="btn btn-sm" @click="openStaffModal">配置登记人员</button>
              <button class="btn btn-primary btn-sm" :disabled="busy" @click="saveStaffSelection">保存登记人员</button>
            </div>
            <div class="ag-staff-tags">
              <span v-for="item in staffSelectedRows" :key="item.staffCode" class="tag tag-blue">
                {{ item.displayName || item.staffCode }}
                <a class="tag-x" @click="removeStaffTag(item.staffCode)">×</a>
              </span>
              <span v-if="!staffSelectedRows.length" class="ag-hint">未选择 · 所有人均可登记</span>
            </div>
          </div>
        </div>
      </template>
    </section>
  </div>

  <!-- 执行工作组名单弹窗 -->
  <div v-if="scopeModalOpen" class="modal-mask" @click.self="scopeModalOpen = false">
    <div class="modal wide">
      <header class="modal-head">
        <b>执行工作组名单 · {{ scopeModalChannelLabel }}</b>
        <button class="modal-x" @click="scopeModalOpen = false">×</button>
      </header>
      <div class="modal-body">
        <div class="choice-mode">
          <label class="switch-inline">
            <input v-model="scopeModalMode" type="radio" value="WHITELIST" /> <span>白名单</span>
          </label>
          <label class="switch-inline">
            <input v-model="scopeModalMode" type="radio" value="BLACKLIST" /> <span>黑名单</span>
          </label>
        </div>
        <p class="ag-hint">
          {{ scopeModalMode === 'WHITELIST'
            ? '仅名单内执行工作组可预约该渠道；名单为空表示不限制。'
            : '名单内执行工作组不可预约该渠道，其余默认可用。' }}
        </p>
        <input v-model="scopeSearch" class="input" placeholder="搜索执行工作组名称、编码或所属科室" />
        <div class="choice-list">
          <div v-if="!filteredScopeOptions.length" class="ag-empty">没有匹配的执行工作组</div>
          <label
            v-for="opt in filteredScopeOptions"
            :key="opt.workgroupCode"
            class="choice"
            :class="{ selected: scopeModalCodes.includes(opt.workgroupCode) }"
          >
            <input
              type="checkbox"
              :checked="scopeModalCodes.includes(opt.workgroupCode)"
              @change="toggleScopeChoice(opt.workgroupCode, ($event.target as HTMLInputElement).checked)"
            />
            <span class="choice-copy">
              <strong>{{ opt.workgroupName }}</strong>
              <span class="choice-meta">
                {{ opt.workgroupCode }}<template v-if="opt.sourceDeptName"> · 所属科室 {{ opt.sourceDeptName }}</template>
              </span>
            </span>
          </label>
        </div>
        <div class="choice-foot">
          <span>{{ scopeModalCodes.length ? `已选 ${scopeModalCodes.length} 个执行工作组` : '尚未选择执行工作组' }}</span>
          <a v-if="scopeModalCodes.length" class="link" @click="scopeModalCodes = []">清空</a>
        </div>
      </div>
      <footer class="modal-foot">
        <button class="btn" @click="scopeModalOpen = false">取消</button>
        <button class="btn btn-primary" @click="applyScopeModal">应用</button>
      </footer>
    </div>
  </div>

  <!-- 登记人员弹窗 -->
  <div v-if="staffModalOpen" class="modal-mask" @click.self="staffModalOpen = false">
    <div class="modal wide">
      <header class="modal-head">
        <b>配置登记人员</b>
        <button class="modal-x" @click="staffModalOpen = false">×</button>
      </header>
      <div class="modal-body">
        <p class="ag-hint">未选任何人 = 所有人均可登记；此处只改草稿，点「应用」后仍需保存。</p>
        <input v-model="staffSearch" class="input" placeholder="搜索姓名或工号" />
        <div class="choice-list">
          <div v-if="!filteredStaffOptions.length" class="ag-empty">没有匹配的人员</div>
          <label
            v-for="opt in filteredStaffOptions"
            :key="opt.staffCode"
            class="choice"
            :class="{ selected: staffModalCodes.includes(opt.staffCode) }"
          >
            <input
              type="checkbox"
              :checked="staffModalCodes.includes(opt.staffCode)"
              @change="toggleStaffChoice(opt.staffCode, ($event.target as HTMLInputElement).checked)"
            />
            <span class="choice-copy">
              <span>{{ opt.displayName || opt.staffCode }}</span>
              <span class="choice-meta">{{ opt.staffCode }}</span>
            </span>
          </label>
        </div>
        <div class="choice-foot">
          <span>{{ staffModalCodes.length ? `已选 ${staffModalCodes.length} 人` : '尚未选择人员' }}</span>
          <a v-if="staffModalCodes.length" class="link" @click="staffModalCodes = []">清空</a>
        </div>
      </div>
      <footer class="modal-foot">
        <button class="btn" @click="staffModalOpen = false">取消</button>
        <button class="btn btn-primary" @click="applyStaffModal">应用</button>
      </footer>
    </div>
  </div>

  <!-- 注意事项弹窗 -->
  <div v-if="noticeModalOpen" class="modal-mask" @click.self="noticeModalOpen = false">
    <div class="modal">
      <header class="modal-head">
        <b>{{ noticeEditing ? '编辑注意事项' : '添加注意事项' }}</b>
        <button class="modal-x" @click="noticeModalOpen = false">×</button>
      </header>
      <div class="modal-body">
        <div class="field">
          <label>编码<i class="req">*</i></label>
          <input v-model="noticeForm.noticeCode" class="input" :disabled="noticeEditing" maxlength="32" placeholder="如 N-001" />
        </div>
        <div class="field">
          <label>内容<i class="req">*</i></label>
          <textarea v-model="noticeForm.noticeContent" class="input" maxlength="256" rows="3" placeholder="如 检查前需禁食4小时" />
        </div>
        <div class="field">
          <label>状态</label>
          <label class="switch-inline">
            <input v-model="noticeForm.enabled" type="checkbox" />
            <span>{{ noticeForm.enabled ? '有效' : '无效' }}</span>
          </label>
        </div>
      </div>
      <footer class="modal-foot">
        <button class="btn" @click="noticeModalOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="busy" @click="submitNotice">确定</button>
      </footer>
    </div>
  </div>

  <!-- 检查项目弹窗 -->
  <div v-if="itemModalOpen" class="modal-mask" @click.self="itemModalOpen = false">
    <div class="modal">
      <header class="modal-head">
        <b>{{ itemEditing ? '编辑检查项目' : '添加检查项目' }}</b>
        <button class="modal-x" @click="itemModalOpen = false">×</button>
      </header>
      <div class="modal-body">
        <div class="field">
          <label>项目编码<i class="req">*</i></label>
          <input v-model="itemForm.itemCode" class="input" :disabled="itemEditing" maxlength="32" placeholder="如 ITEM-CT-CHEST" />
        </div>
        <div class="field">
          <label>项目名称<i class="req">*</i></label>
          <input v-model="itemForm.itemName" class="input" maxlength="120" placeholder="如 胸部CT平扫" />
        </div>
        <div class="field">
          <label>检查部位（可选，默认不维护）</label>
          <select
            v-if="devicePositions.length"
            :value="itemForm.positionCode"
            class="select"
            @change="onPositionChange(($event.target as HTMLSelectElement).value)"
          >
            <option value="">不维护（不限）</option>
            <option v-for="p in devicePositions" :key="p.positionCode" :value="p.positionCode">
              {{ p.positionName }}（{{ p.positionCode }}）
            </option>
          </select>
          <input v-else v-model="itemForm.positionName" class="input" maxlength="64" placeholder="不维护可留空" />
        </div>
        <div class="field">
          <label>检查方法（可选，默认不维护）</label>
          <select
            v-if="deviceMethods.length"
            :value="itemForm.methodCode"
            class="select"
            @change="onMethodChange(($event.target as HTMLSelectElement).value)"
          >
            <option value="">不维护（不限）</option>
            <option v-for="m in deviceMethods" :key="m.methodCode" :value="m.methodCode">
              {{ m.methodName }}（{{ m.methodCode }}）
            </option>
          </select>
          <input v-else v-model="itemForm.methodName" class="input" maxlength="64" placeholder="不维护可留空" />
        </div>
        <div class="field">
          <label>占位数量<i class="req">*</i></label>
          <input v-model.number="itemForm.seatNum" class="input" type="number" min="1" max="99" />
        </div>
      </div>
      <footer class="modal-foot">
        <button class="btn" @click="itemModalOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="busy" @click="submitItem">确定</button>
      </footer>
    </div>
  </div>

  <!-- 新增预约组弹窗 -->
  <div v-if="createModalOpen" class="modal-mask" @click.self="createModalOpen = false">
    <div class="modal">
      <header class="modal-head">
        <b>{{ createWorkgroupName ? `在「${createWorkgroupName}」下新增预约组` : '新增预约组' }}</b>
        <button class="modal-x" @click="createModalOpen = false">×</button>
      </header>
      <div class="modal-body">
        <div class="field">
          <label>所属执行工作组</label>
          <input class="input" :value="createWorkgroupName || '未指定执行工作组'" disabled />
        </div>
        <div class="field">
          <label>预约组编码<i class="req">*</i></label>
          <input v-model="createForm.groupCode" class="input" maxlength="32" placeholder="MT-SG-XXX（前缀已约定，后缀自拟）" />
        </div>
        <div class="field">
          <label>预约组名称<i class="req">*</i></label>
          <input v-model="createForm.groupName" class="input" maxlength="64" placeholder="如 MRI 检查预约" />
        </div>
        <div class="field">
          <label>占位方式</label>
          <select v-model="createForm.appointType" class="select">
            <option value="TIMESLOT">时段（数量池）</option>
            <option value="REALTIME">时长（占位池）</option>
          </select>
        </div>
        <div class="field">
          <label>占位内容</label>
          <select v-model="createForm.appointMode" class="select">
            <option value="APPLY">申请单</option>
            <option value="ITEM">项目</option>
            <option value="POSITION">部位</option>
            <option value="METHOD">方法</option>
          </select>
        </div>
        <div class="field">
          <label>可约天数</label>
          <input v-model.number="createForm.appointDays" class="input" type="number" min="1" max="90" />
        </div>
        <p class="ag-hint">
          时段长度与上下班/午休取自同执行工作组已有的排班模板，如需调整请到「医技排班 → 编辑模板」修改；
          创建后可在右侧「预约控制」补充设备类型、地址与各渠道可约设置。
        </p>
      </div>
      <footer class="modal-foot">
        <button class="btn" @click="createModalOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="createBusy" @click="submitCreate">创建</button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.ag-grid { grid-template-columns: 340px 1fr; }
.ag-count { font-size: 12px; color: var(--ehr-text-muted); }
/* ===== 服务组列表 · 父子层级（父=分组头，子=从属玻璃行） ===== */
.ag-list { max-height: 700px; overflow-y: auto; padding: 10px 10px 14px; }
.ag-org { position: relative; }
.ag-org + .ag-org { margin-top: 18px; }

/* 父级（执行机构 / 技师组）：主色竖条 + 渐变玻璃底 + 14px 加粗标题 */
.ag-org-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 9px 10px 9px 13px;
  margin-bottom: 8px;
  background: linear-gradient(100deg, rgb(22 119 255 / 10%), rgb(255 255 255 / 72%) 42%);
  border: 1px solid rgb(22 119 255 / 18%);
  border-left: 3px solid var(--ehr-primary);
  border-radius: 10px;
  box-shadow: 0 2px 10px rgb(15 23 42 / 6%);
}
.ag-org-main { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.ag-org-name {
  font-size: 14px; font-weight: 700; color: var(--ehr-text);
  letter-spacing: -0.01em; line-height: 1.3;
}
.ag-org-dept { font-size: 11px; color: var(--ehr-text-muted); }
.ag-org-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.ag-org-count {
  font-family: ui-monospace, Menlo, monospace;
  font-size: 11px; font-weight: 700; color: var(--ehr-primary);
  background: rgb(255 255 255 / 85%);
  border: 1px solid rgb(22 119 255 / 25%);
  padding: 2px 9px; border-radius: 999px;
}
.ag-org-head .btn { font-size: 11px; padding: 4px 10px; border-radius: 999px; }

/* 子级（预约组）：缩进 18px + 淡蓝从属边线 + 更轻的玻璃层 */
.ag-item {
  position: relative;
  display: flex; justify-content: space-between; align-items: center; gap: 8px;
  width: calc(100% - 18px);
  margin-left: 18px;
  padding: 9px 11px 9px 12px;
  cursor: pointer; text-align: left;
  border: 1px solid rgb(15 23 42 / 6%);
  border-left: 2px solid rgb(22 119 255 / 22%);
  border-radius: 9px;
  background: rgb(255 255 255 / 55%);
  transition: background 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease, transform 0.16s ease;
}
.ag-item + .ag-item { margin-top: 6px; }
.ag-item:hover {
  background: rgb(255 255 255 / 80%);
  border-left-color: var(--ehr-primary);
  box-shadow: 0 3px 10px rgb(15 23 42 / 8%);
  transform: translateX(1px);
}
.ag-item.active {
  background: linear-gradient(100deg, rgb(22 119 255 / 14%), rgb(255 255 255 / 82%));
  border-color: rgb(22 119 255 / 35%);
  border-left-color: var(--ehr-primary);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 70%), 0 3px 12px rgb(22 119 255 / 16%);
}
.ag-item-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ag-item-name { font-size: 12.5px; font-weight: 600; color: var(--ehr-text); }
.ag-item-code { font-size: 10.5px; color: var(--ehr-text-muted); font-family: ui-monospace, Menlo, monospace; }
.ag-item-badges { font-size: 10.5px; color: #94a3b8; line-height: 1.4; }
.ag-panel-title { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; min-width: 0; }
.ag-panel-org { font-size: 12px; color: var(--ehr-text-muted); }
.ag-empty { color: var(--ehr-text-muted); padding: 20px 8px; text-align: center; font-size: 12px; }
.ag-empty.big { padding: 48px 8px; }
.ag-hint { margin: 8px 0 10px; font-size: 12px; line-height: 1.7; color: var(--ehr-text-muted); }
.ag-param-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 16px; margin-bottom: 16px; }
.ag-param-grid .input, .ag-param-grid .select { width: 100%; }
.ag-lock-hint { display: block; margin-top: 4px; font-size: 11px; line-height: 1.45; color: var(--ehr-warn); }
.ag-field-wide { grid-column: 1 / -1; }
.ag-switch-row { height: 30px; }
.req { font-style: normal; color: var(--ehr-danger); margin-left: 2px; }
.ag-channel {
  border: 1px solid var(--ehr-border);
  border-radius: 12px;
  padding: 12px 14px;
  margin-bottom: 12px;
  background: rgba(255, 255, 255, 0.62);
  transition: border-color 0.16s ease, background 0.16s ease;
}
.ag-channel-off { background: rgba(248, 250, 252, 0.55); border-style: dashed; }
.ag-channel-off .ag-ch-sources, .ag-channel-off .ag-ch-metrics, .ag-channel-off .ag-ch-scope { opacity: 0.6; }
.ag-ch-head { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.ag-ch-id { display: flex; align-items: center; gap: 8px; min-width: 160px; }
.ag-ch-name { font-size: 13px; font-weight: 600; }
.ag-ch-sources { display: flex; align-items: center; gap: 14px; }
.ag-ch-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 150px)); gap: 12px; margin-top: 10px; }
.ag-ch-scope { display: flex; align-items: center; gap: 8px; margin-top: 10px; padding-top: 10px; border-top: 1px dashed var(--ehr-border); font-size: 12px; }
.ag-ch-scope-label { font-weight: 600; color: var(--ehr-text-secondary); }
.ag-ch-scope-val { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ehr-text-muted); }
.ag-ch-scope .btn { margin-left: auto; flex-shrink: 0; }
.ag-staff-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 14px; }
.tag-x { margin-left: 4px; cursor: pointer; opacity: 0.7; }
.tag-x:hover { opacity: 1; }
.ag-toolbar { display: flex; align-items: center; gap: 12px; margin: 12px 0 8px; }
.ag-toolbar-hint { font-size: 12px; color: var(--ehr-text-muted); }
.ag-readonly td { color: #94a3b8; }
.mono { font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
.op-cell { display: flex; gap: 10px; }
.link { color: var(--ehr-primary); cursor: pointer; font-size: 12px; }
.link.danger { color: var(--ehr-danger); }
.link:hover { text-decoration: underline; }
.switch-inline { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ehr-text-secondary); cursor: pointer; }
.choice-mode { display: flex; gap: 16px; margin-bottom: 4px; }
.choice-list { display: flex; flex-direction: column; gap: 6px; max-height: 300px; overflow-y: auto; margin-top: 10px; }
.choice {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--ehr-border);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.72);
  cursor: pointer;
  transition: border-color 0.16s ease, background 0.16s ease;
}
.choice:hover { background: #fff; border-color: rgba(22, 119, 255, 0.35); }
.choice.selected { border-color: #91caff; background: var(--ehr-primary-bg); }
.choice-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.choice-meta { font-size: 12px; color: var(--ehr-text-muted); }
.choice-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 10px; font-size: 12px; color: var(--ehr-text-muted); }

.modal-mask { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.32); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; z-index: 60; }
.modal {
  width: 480px;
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
.modal.wide { width: 700px; }
.modal-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px; border-bottom: 1px solid var(--ehr-border); }
.modal-x { border: none; background: transparent; font-size: 20px; line-height: 1; color: var(--ehr-text-muted); cursor: pointer; }
.modal-body { padding: 14px 18px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
.modal-body .field > label { display: block; font-size: 12px; font-weight: 600; color: var(--ehr-text-secondary); margin-bottom: 4px; }
.modal-body .input, .modal-body .select { width: 100%; }
.modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--ehr-border); }

@media (max-width: 1280px) {
  .ag-param-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 1100px) {
  .ag-grid { grid-template-columns: 1fr; }
}
</style>
