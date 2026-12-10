import { http } from './client'

/** 预约服务组维护（左栏分摊组 + 预约控制 / 注意事项 / 检查项目 / 登记人员）。 */

export interface MedtechGroupRow {
  groupCode: string
  groupName: string
  execOrg: string
  execWorkgroupCode: string | null
  deviceType: string | null
  address: string | null
  appointType: 'TIMESLOT' | 'REALTIME'
  appointTypeLabel: string
  poolLabel: string
  appointMode: 'APPLY' | 'ITEM' | 'POSITION' | 'METHOD'
  appointModeLabel: string
  seatNum: number
  appointDays: number
  delayAppointMinutes: number
  slotMinutes: number
  slotCapacity: number
  workStart: string
  workEnd: string
  restStart: string | null
  restEnd: string | null
  workWindow: string
  restWindow: string
  enabled: boolean
  autoEnabled: boolean
  autoSource: string
  autoSourceLabel: string
  autoLeadDays: number
  matchRule: 'pass' | 'veto'
  matchPriority: number
  opdBookable: boolean
  opdCenterBookable: boolean
  opdDoctorBookable: boolean
  opdSelfBookable: boolean
  opdBookableDays: number
  opdDelayMinutes: number
  opdReleaseMinutes: number
  ipdBookable: boolean
  ipdCenterBookable: boolean
  ipdClinicalBookable: boolean
  ipdSelfBookable: boolean
  ipdBookableDays: number
  ipdDelayMinutes: number
  ipdReleaseMinutes: number
  chkBookable: boolean
  chkCenterBookable: boolean
  chkSelfBookable: boolean
  chkBookableDays: number
  chkDelayMinutes: number
  chkReleaseMinutes: number
  itemCount: number
  noticeCount: number
  staffCount: number
  itemNames: string
  closedDates: string[]
}

export interface MedtechGroupNotice {
  noticeCode: string
  noticeContent: string
  enabled: boolean
}

export interface MedtechGroupItem {
  itemCode: string
  itemName: string
  positionCode?: string
  positionName?: string
  methodCode?: string
  methodName?: string
  seatNum: number
  enabled: boolean
}

export interface MedtechGroupStaff {
  staffCode: string
  displayName: string | null
}

export interface MedtechStaffDirectoryRow {
  staffCode: string
  displayName: string | null
}

export interface MedtechExecWorkgroupOption {
  workgroupCode: string
  workgroupName: string
  sourceDeptCode?: string | null
  sourceDeptName?: string | null
}

export interface MedtechDeptScope {
  channel: 'OPD' | 'IPD'
  mode: 'WHITELIST' | 'BLACKLIST'
  deptCodes: string[]
}

export interface MedtechGroupChannelControl {
  bookable: boolean
  centerBookable: boolean
  doctorBookable: boolean
  selfBookable: boolean
  bookableDays: number
  delayMinutes: number
  releaseMinutes: number
}

export interface MedtechGroupDetail {
  group: MedtechGroupRow
  notices: MedtechGroupNotice[]
  items: MedtechGroupItem[]
  staff: MedtechGroupStaff[]
  deptScopes?: { opd?: MedtechDeptScope; ipd?: MedtechDeptScope }
}

export interface MedtechGroupMaintenancePayload {
  deviceType?: string | null
  address?: string | null
  execWorkgroupCode?: string | null
  appointMode?: 'APPLY' | 'ITEM' | 'POSITION' | 'METHOD'
  appointType?: 'TIMESLOT' | 'REALTIME'
  enabled?: boolean
  matchRule: 'pass' | 'veto'
  matchPriority: number
  opd: MedtechGroupChannelControl
  ipd: MedtechGroupChannelControl
  chk: MedtechGroupChannelControl
  deptScopes?: { opd?: Pick<MedtechDeptScope, 'mode' | 'deptCodes'>; ipd?: Pick<MedtechDeptScope, 'mode' | 'deptCodes'> }
}

const CHANNEL_FIELDS = [
  'bookable',
  'centerBookable',
  'doctorBookable',
  'selfBookable',
  'bookableDays',
  'delayMinutes',
  'releaseMinutes',
] as const

/** 后端是 opdXxx/ipdXxx/chkXxx 平铺字段；住院渠道是 ipdClinicalBookable（临床），体检无 doctor。 */
function flattenChannel(prefix: string, channel: MedtechGroupChannelControl): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  CHANNEL_FIELDS.forEach((field) => {
    const key =
      prefix === 'ipd' && field === 'doctorBookable'
        ? 'ipdClinicalBookable'
        : `${prefix}${field.charAt(0).toUpperCase()}${field.slice(1)}`
    out[key] = channel[field]
  })
  return out
}

export const medtechApptGroupApi = {
  list: () => http.get<{ rows: MedtechGroupRow[] }>('/api/v1/medtech-appt-groups'),

  detail: (groupCode: string) =>
    http.get<MedtechGroupDetail>(`/api/v1/medtech-appt-groups/${encodeURIComponent(groupCode)}`),

  execWorkgroups: () =>
    http.get<{ rows: MedtechExecWorkgroupOption[] }>('/api/v1/medtech-appt-groups/exec-workgroups'),

  staffDirectory: async () => {
    const data = await http.get<{ rows: { staffCode?: string; displayName?: string | null }[] }>(
      '/api/v1/medtech-appt-groups/staff-directory',
    )
    return {
      rows: (data.rows ?? []).map((raw) => ({
        staffCode: String(raw.staffCode ?? ''),
        displayName: (raw.displayName ?? null) as string | null,
      })),
    }
  },

  /** 卡片级启停：只翻转 enabled，不走维护面全量校验。 */
  setEnabled: (groupCode: string, enabled: boolean) =>
    http.post<{ group: MedtechGroupRow; reply: string }>(
      `/api/v1/medtech-appt-groups/${encodeURIComponent(groupCode)}/enabled`,
      { enabled },
    ),

  saveMaintenance: (groupCode: string, payload: MedtechGroupMaintenancePayload) => {
    const body: Record<string, unknown> = {
      deviceType: payload.deviceType ?? null,
      address: payload.address ?? null,
      matchRule: payload.matchRule,
      matchPriority: payload.matchPriority,
      ...flattenChannel('opd', payload.opd),
      ...flattenChannel('ipd', payload.ipd),
      ...flattenChannel('chk', payload.chk),
    }
    // execWorkgroupCode 走「传了才改」语义：不传保持原挂接，传 null 才解除挂接
    if (payload.execWorkgroupCode !== undefined) body.execWorkgroupCode = payload.execWorkgroupCode
    if (payload.appointMode !== undefined) body.appointMode = payload.appointMode
    if (payload.appointType !== undefined) body.appointType = payload.appointType
    if (payload.enabled !== undefined) body.enabled = payload.enabled
    if (payload.deptScopes) body.deptScopes = payload.deptScopes
    return http.post<MedtechGroupDetail>(
      `/api/v1/medtech-appt-groups/${encodeURIComponent(groupCode)}/maintenance`,
      body,
    )
  },

  saveNotice: (groupCode: string, payload: { noticeCode: string; noticeContent: string; enabled?: boolean }) =>
    http.post<{ notice: MedtechGroupNotice }>(
      `/api/v1/medtech-appt-groups/${encodeURIComponent(groupCode)}/notices`,
      payload,
    ),
  deleteNotice: (groupCode: string, noticeCode: string) =>
    http.del<{ removed: boolean }>(
      `/api/v1/medtech-appt-groups/${encodeURIComponent(groupCode)}/notices/${encodeURIComponent(noticeCode)}`,
    ),

  saveItem: (
    groupCode: string,
    payload: {
      itemCode: string
      itemName: string
      positionCode?: string
      positionName?: string
      methodCode?: string
      methodName?: string
      seatNum?: number
    },
  ) =>
    http.post<{ item: MedtechGroupItem }>(
      `/api/v1/medtech-appt-groups/${encodeURIComponent(groupCode)}/items`,
      payload,
    ),
  deleteItem: (groupCode: string, itemCode: string) =>
    http.del<{ removed: boolean }>(
      `/api/v1/medtech-appt-groups/${encodeURIComponent(groupCode)}/items/${encodeURIComponent(itemCode)}`,
    ),

  saveStaff: (groupCode: string, staffCodes: string[]) =>
    http.post<{ rows: MedtechGroupStaff[] }>(
      `/api/v1/medtech-appt-groups/${encodeURIComponent(groupCode)}/staff`,
      { staffCodes },
    ),

  saveDeptScope: (groupCode: string, payload: Pick<MedtechDeptScope, 'channel' | 'mode' | 'deptCodes'>) =>
    http.post<MedtechDeptScope>(
      `/api/v1/medtech-appt-groups/${encodeURIComponent(groupCode)}/dept-scopes`,
      payload,
    ),
}
