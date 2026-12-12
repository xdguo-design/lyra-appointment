import { http } from './client'

export type BoardScope = 'CENTER' | 'OPD' | 'IPD'

export interface BoardPatientSummary {
  id: string
  externalPatientId: string
  name: string
  gender: string
  age: string
  idCard: string
  cardNo: string
  visitCategory: 'OPD' | 'IPD'
  visitType: string
  workgroup: string
  ward: string
  bedNo: string
  doctor: string
  diagnosis: string
  summaryTag: string
  blacklisted: boolean
  totalApplies: number
  pendingApplies: number
}

export interface BoardApplyItem {
  itemCode: string
  itemName: string
  seatNum: number
}

export interface BoardApply {
  applyNo: string
  applyDate: string
  orderDept: string
  status: 'PENDING' | 'APPOINTED'
  paid: boolean
  executed: boolean
  title: string
  compatibleGroups: string[]
  items: BoardApplyItem[]
}

export interface BoardAppointGroup {
  groupId: string
  groupName: string
  deviceType: string
  deviceTypeName: string
  deviceTag: string
  appointMode: 'APPLY' | 'ITEM'
  appointType: 'TIMESLOT' | 'REALTIME'
  notice: string
  location: string
}

export interface BoardDeptGroup {
  deptId: string
  deptName: string
  appointGroups: BoardAppointGroup[]
  applies: BoardApply[]
}

export interface BoardAppointResult {
  id: string
  batchId: string
  applyNo: string
  deptId: string
  deptName: string
  groupId: string
  groupName: string
  appointMode: 'APPLY' | 'ITEM'
  appointType: 'TIMESLOT' | 'REALTIME'
  title: string
  itemsSummary: string
  date: string
  time: string
  location: string
  notice: string
  isExtra: boolean
  seatsUsed: number
  bookedSlotIds: string[]
  createdAt: string
  bookedByScope: BoardScope
  priority?: 'NORMAL' | 'URGENT' | 'BEDSIDE'
  transport?: 'WALK' | 'WHEELCHAIR' | 'STRETCHER' | 'BED'
  clinicalNote?: string
}

export interface BoardPatient {
  id: string
  externalPatientId: string
  name: string
  gender: string
  age: string
  idCard: string
  cardNo: string
  indexCard: string
  inpatientCode: string
  visitCode: string
  visitCategory: 'OPD' | 'IPD'
  visitType: string
  workgroup: string
  ward: string
  bedNo: string
  doctor: string
  diagnosis: string
  summaryTag: string
  blacklisted: boolean
  blacklistReason: string
  blacklistAutoRelease: string
  deptGroups: BoardDeptGroup[]
  results: BoardAppointResult[]
}

export interface BoardScopePermissions {
  scope: BoardScope
  canSearchAll: boolean
  canExtraBook: boolean
  canCancel: boolean
  canReschedule: boolean
  requiresClinicalFields: boolean
  paidOnly: boolean
  blacklistBlocked: boolean
  scopeLabel: string
}

export interface BoardWeekDay {
  date: string
  label: string
  week: string
  availCount: number
  fitCount: number
  totalSlots: number
}

export interface BoardSlot {
  id: string
  groupId: string
  date: string
  time: string
  spanTime: string
  period: 'AM' | 'PM'
  type: 'TIMESLOT' | 'REALTIME'
  cap: number
  remain: number
  available: boolean
  remainText: string
  fit: boolean
  insufficient: boolean
}

export interface BoardQueryResponse {
  matched: boolean
  scope: BoardScope
  permissions: BoardScopePermissions
  patient: BoardPatient
  dates: { date: string; label: string; week: string }[]
}

export interface BoardScheduleResponse {
  groupId: string
  groupName: string
  appointType: 'TIMESLOT' | 'REALTIME'
  date: string
  requiredSeats: number
  weekDays: BoardWeekDay[]
  slots: BoardSlot[]
}

export interface BoardBatchAppointResponse {
  batchId: string
  successCount: number
  seatsUsed: number
  isExtra: boolean
  results: BoardAppointResult[]
}

export interface BoardCancelResponse {
  cancelled: boolean
  resultId: string
  applyNo: string
  restoredSeats: number
}

export interface BoardRescheduleResponse {
  rescheduled: boolean
  result: BoardAppointResult
  previous: {
    groupId: string
    groupName: string
    date: string
    time: string
  }
  seatsUsed: number
}

export const appointBoardApi = {
  listPatients: (scope: BoardScope = 'CENTER', workgroup?: string) => {
    const q = new URLSearchParams({ scope })
    if (workgroup) q.set('workgroup', workgroup)
    return http.get<BoardPatientSummary[]>(`/api/v1/medtech/appoint-board/patients?${q.toString()}`)
  },
  queryBoard: (params: { scope?: BoardScope; patientId?: string; cardType?: string; keyword?: string; workgroup?: string }) => {
    const q = new URLSearchParams()
    if (params.scope) q.set('scope', params.scope)
    if (params.patientId) q.set('patientId', params.patientId)
    if (params.cardType) q.set('cardType', params.cardType)
    if (params.keyword) q.set('keyword', params.keyword)
    if (params.workgroup) q.set('workgroup', params.workgroup)
    const qs = q.toString()
    return http.get<BoardQueryResponse>(`/api/v1/medtech/appoint-board/board${qs ? `?${qs}` : ''}`)
  },
  getSchedule: (groupId: string, date: string, requiredSeats: number) => {
    const q = new URLSearchParams({
      groupId,
      date,
      requiredSeats: String(Math.max(1, requiredSeats)),
    })
    return http.get<BoardScheduleResponse>(`/api/v1/medtech/appoint-board/schedule?${q.toString()}`)
  },
  batchAppoint: (payload: {
    scope: BoardScope
    patientId: string
    deptId: string
    groupId: string
    date: string
    slotId: string
    applyNos: string[]
    itemFilter?: string
    extraFlag?: boolean
    priority?: 'NORMAL' | 'URGENT' | 'BEDSIDE'
    transport?: 'WALK' | 'WHEELCHAIR' | 'STRETCHER' | 'BED'
    clinicalNote?: string
  }) => http.post<BoardBatchAppointResponse>('/api/v1/medtech/appoint-board/batch-appoint', payload),
  cancelResult: (resultId: string, patientId: string, scope: BoardScope) =>
    http.post<BoardCancelResponse>(`/api/v1/medtech/appoint-board/results/${encodeURIComponent(resultId)}/cancel`, {
      patientId,
      scope,
    }),
  rescheduleResult: (
    resultId: string,
    payload: {
      scope: BoardScope
      patientId: string
      deptId?: string
      groupId: string
      date: string
      slotId: string
      itemFilter?: string
      extraFlag?: boolean
      priority?: 'NORMAL' | 'URGENT' | 'BEDSIDE'
      transport?: 'WALK' | 'WHEELCHAIR' | 'STRETCHER' | 'BED'
      clinicalNote?: string
    },
  ) =>
    http.post<BoardRescheduleResponse>(
      `/api/v1/medtech/appoint-board/results/${encodeURIComponent(resultId)}/reschedule`,
      payload,
    ),
}
