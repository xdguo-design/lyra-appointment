import { http } from './client'

/** 医技排班管理：工作台 / 模板 / 日历 / 号源 / 节假日 / 生成。 */

export interface ScheduleGroupItem {
  itemCode: string
  itemName: string
  seatNum: number
}

export interface SchedulePeriod {
  name: string
  start: string
  end: string
  window: string
}

export interface ScheduleGroupRow {
  groupCode: string
  groupName: string
  execOrg: string
  allocWorkgroupCode?: string | null
  execWorkgroupCode: string | null
  deviceType: string | null
  appointType: string
  appointTypeLabel: string
  poolLabel: string
  appointMode: string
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
  periodDefs: string | null
  periods?: SchedulePeriod[]
  workWindow: string
  restWindow: string
  enabled: boolean
  autoEnabled: boolean
  autoSource: string
  autoSourceLabel: string
  autoLeadDays: number
  itemCount: number
  itemNames: string
  todaySlots: number
  todayCapacity: number
  todayBooked: number
  closedDates: string[]
}

export interface ScheduleWorkspace {
  counts: { groups: number; enabled: number; todaySlots: number; closedDays: number }
  groups: ScheduleGroupRow[]
  today: string
  appointTypes: { code: string; label: string }[]
  appointModes: { code: string; label: string }[]
}

export interface ScheduleSlotRow {
  slotCode: string
  startTime: string
  endTime: string
  canNum: number
  reservedNum: number
  remaining: number
  reservedFlag: boolean
  slotStatus: string
  statusText: string
  open: boolean
  quantityPool: boolean
}

export interface ScheduleDayRow {
  date: string
  weekday: string
  slotCount: number
  suspendedSlots: number
  capacity: number
  reserved: number
  occupied: number
  closed: boolean
  closedReason: string | null
  holiday: 'HOLIDAY' | 'MAKEUP_WORK' | null
  holidayReason: string | null
  slots: ScheduleSlotRow[]
}

export interface ScheduleCalendar {
  groupCode: string
  groupName: string
  appointType: string
  slotMinutes: number
  from: string
  to: string
  days: ScheduleDayRow[]
}

export interface ScheduleGroupDetail {
  group: ScheduleGroupRow
  items: ScheduleGroupItem[]
  closedDays: { date: string; reason: string | null }[]
}

export type GenerateSource = 'TEMPLATE' | 'LAST_WEEK'
export type HolidayKind = 'HOLIDAY' | 'MAKEUP_WORK'

export interface HolidayRow {
  date: string
  weekday: string
  holiday: HolidayKind
  reason: string
}

export interface HolidayWarning {
  date: string
  weekday: string
  type: 'HOLIDAY_NEIGHBOUR' | 'MAKEUP_ISOLATED'
  message: string
}

export interface ScheduleHolidayView {
  groupCode: string
  groupName: string
  from: string
  to: string
  rows: HolidayRow[]
  warnings: HolidayWarning[]
}

export interface GroupPayload {
  groupCode: string
  groupName: string
  execOrg: string
  execWorkgroupCode?: string | null
  appointType: string
  appointMode: string
  seatNum: number
  appointDays: number
  delayAppointMinutes: number
  slotMinutes: number
  slotCapacity: number
  workStart: string
  workEnd: string
  restStart: string | null
  restEnd: string | null
  periodDefs?: string | null
  enabled: boolean
  autoEnabled: boolean
  autoSource: GenerateSource
  autoLeadDays: number
  items?: ScheduleGroupItem[]
}

export const medtechScheduleApi = {
  workspace: () => http.get<ScheduleWorkspace>('/api/v1/medtech-schedule/workspace'),

  groupDetail: (groupCode: string) =>
    http.get<ScheduleGroupRow & { items: ScheduleGroupItem[]; closedDays: { date: string; reason: string | null }[] }>(
      `/api/v1/medtech-schedule/groups/${encodeURIComponent(groupCode)}`,
    ),

  saveGroup: (payload: GroupPayload) =>
    http.post<ScheduleGroupRow>('/api/v1/medtech-schedule/groups', payload),

  calendar: (groupCode: string, from?: string, to?: string) => {
    const params = new URLSearchParams({ groupCode })
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    return http.get<ScheduleCalendar>(`/api/v1/medtech-schedule/calendar?${params.toString()}`)
  },

  slots: (groupCode: string, date: string) => {
    const params = new URLSearchParams({ groupCode, date })
    return http.get<{ rows: ScheduleSlotRow[] }>(`/api/v1/medtech-schedule/slots?${params.toString()}`)
  },

  generate: (groupCode: string, days: number, source: GenerateSource = 'TEMPLATE', from?: string) =>
    http.post<{
      createdDays: number
      copiedDays: number
      fallbackDays: number
      skippedDays: number
      holidayHints: { date: string; weekday: string; note: string }[]
      warnings: HolidayWarning[]
      reply: string
    }>('/api/v1/medtech-schedule/generate', { groupCode, days, source, from }),

  runAuto: () =>
    http.post<{ createdDays: number; reply: string }>('/api/v1/medtech-schedule/auto/run', {}),

  closeDay: (groupCode: string, date: string, reason: string | null) =>
    http.post<{ suspendedSlots: number; reply: string }>(
      `/api/v1/medtech-schedule/days/${encodeURIComponent(groupCode)}/${date}/close`,
      { reason },
    ),

  reopenDay: (groupCode: string, date: string) =>
    http.post<{ slotCount: number; reply: string }>(
      `/api/v1/medtech-schedule/days/${encodeURIComponent(groupCode)}/${date}/reopen`,
      {},
    ),

  copyLastWeek: (groupCode: string, date: string) =>
    http.post<{ sourceDate: string; slotCount: number; reply: string }>(
      `/api/v1/medtech-schedule/days/${encodeURIComponent(groupCode)}/${date}/copy-last-week`,
      {},
    ),

  updateSlotStatus: (slotCode: string, status: 'OPEN' | 'SUSPENDED') =>
    http.post<{ slotStatus: string; reply: string }>(
      `/api/v1/medtech-schedule/slots/${encodeURIComponent(slotCode)}/status`,
      { status },
    ),

  updateSlotCapacity: (slotCode: string, canNum: number) =>
    http.post<{ canNum: number; reservedNum: number; reply: string }>(
      `/api/v1/medtech-schedule/slots/${encodeURIComponent(slotCode)}/capacity`,
      { canNum },
    ),

  holidays: (groupCode: string, from?: string, to?: string) => {
    const params = new URLSearchParams({ groupCode })
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    return http.get<ScheduleHolidayView>(`/api/v1/medtech-schedule/holidays?${params.toString()}`)
  },

  saveHoliday: (groupCode: string, date: string, holiday: HolidayKind, reason?: string | null) =>
    http.post<{ slotCount?: number; reply: string }>('/api/v1/medtech-schedule/holidays', {
      groupCode,
      date,
      holiday,
      reason: reason ?? null,
    }),

  removeHoliday: (groupCode: string, date: string) =>
    http.del<{ removed: boolean; slotCount?: number; reply: string }>(
      `/api/v1/medtech-schedule/holidays?groupCode=${encodeURIComponent(groupCode)}&date=${encodeURIComponent(date)}`,
    ),
}
