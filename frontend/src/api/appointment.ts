import { http } from './client'

export interface ServiceGroup {
  code: string
  name: string
  poolType: string
  execOrg: string
  capacity: number
  cutoffMin: number
}

export interface SlotItem {
  id: string
  groupCode: string
  date: string
  time: string
  remain: number
  total: number
  locked?: boolean
  lockedBy?: string | null
}

export interface OpdPatient {
  patientId: string
  patientName: string
  genderAge: string
  visitCode: string
  workgroup: string
  blacklisted: boolean
  blacklistAutoRelease: string
}

export interface OpdOrder {
  id: string
  patientId: string
  patientName: string
  workgroup: string
  items: string
  groupCode: string
  execOrg: string
  paid: boolean
  executed: boolean
  status: 'UNBOOKED' | 'BOOKED'
  appointmentCode: string
  appointmentDate: string
  appointmentTime: string
}

export interface IpdPatient {
  patientId: string
  patientName: string
  genderAge: string
  bedNo: string
  ward: string
  doctor: string
  diagnosis: string
}

export interface IpdOrder {
  id: string
  patientId: string
  patientName: string
  bedNo: string
  ward: string
  doctor: string
  items: string
  bodyPart: string
  groupCode: string
  execOrg: string
  priority: 'NORMAL' | 'URGENT' | 'BEDSIDE'
  status: 'UNBOOKED' | 'DOCTOR_BOOKED' | 'NURSE_CONFIRMED'
  appointmentCode: string
  appointmentDate: string
  appointmentTime: string
  transport: 'WALK' | 'WHEELCHAIR' | 'STRETCHER' | 'BED'
  clinicalNote: string
  nurseConfirmed: boolean
  prepNotes: string[]
  source: string
  executed: boolean
  minutesUntil: number
}

export interface NurseOrderRow {
  order: IpdOrder
  locked: boolean
}

export interface TriageTicket {
  id: string
  queueNo: string
  patientName: string
  patientType: string
  item: string
  groupCode: string
  roomName: string
  apptCode: string
  apptSlot: string
  checkinTime: string
  priority: string
  status: 'PENDING_CHECKIN' | 'WAITING' | 'IN_EXAM' | 'PASSED' | 'DONE'
}

export interface BedRequest {
  id: string
  patientName: string
  genderAge: string
  certNo: string
  targetWard: string
  doctor: string
  expectedDate: string
  urgency: string
  bedPref: string
  status: 'PENDING' | 'RESERVED' | 'WAITLIST'
  reservedBedNo: string
  reserveNo: string
}

export interface WardBed {
  id: string
  ward: string
  bedNo: string
  room: string
  status: 'AVAILABLE' | 'RESERVED' | 'OCCUPIED' | 'BLOCKED'
  note: string
}

export interface CompanionOrder {
  id: string
  patientName: string
  patientTag: string
  pkg: string
  timeSlot: string
  location: string
  note: string
  status: 'PENDING' | 'ASSIGNED' | 'IN_SERVICE' | 'DONE' | 'CANCELLED'
  staffId: string
  staffName: string
}

export interface CompanionStaff {
  id: string
  name: string
  level: string
  rating: string
  skills: string
  shift: string
  status: 'IDLE' | 'BUSY'
  orgName: string
  certNo: string
  healthValidUntil: string
  criminalCheckPassed: boolean
  trainingHours: number
  compliant: boolean
}

export interface CenterRow {
  domain: string
  bizNo: string
  patient: string
  item: string
  time: string
  status: string
}

export interface BlacklistRecord {
  patientId: string
  patientName: string
  genderAge: string
  noShowCount: number
  reason: string
  addedAt: string
  autoReleaseAt: string
  status: string
}

export const appointmentApi = {
  getGroups: () => http.get<ServiceGroup[]>('/api/v1/medtech/groups'),
  getDates: () => http.get<string[]>('/api/v1/medtech/dates'),
  getSlots: (groupCode?: string, date?: string) => {
    const q = new URLSearchParams()
    if (groupCode) q.set('groupCode', groupCode)
    if (date) q.set('date', date)
    return http.get<SlotItem[]>(`/api/v1/medtech/slots?${q.toString()}`)
  },
  getOpdPatientOrders: (patientId?: string, workgroup?: string) => {
    const q = new URLSearchParams()
    if (patientId) q.set('patientId', patientId)
    if (workgroup) q.set('workgroup', workgroup)
    const qs = q.toString()
    return http.get<{ patient: OpdPatient | null; orders: OpdOrder[]; demoPatients: OpdPatient[] }>(
      `/api/v1/medtech/opd/patient-orders${qs ? `?${qs}` : ''}`
    )
  },
  bookOpd: (orderId: string, slotId: string) =>
    http.post<OpdOrder>('/api/v1/medtech/opd/book', { orderId, slotId }),

  getIpdPatientOrders: (patientId?: string) =>
    http.get<{ patient: IpdPatient | null; orders: IpdOrder[]; demoPatients: IpdPatient[] }>(
      `/api/v1/medtech/ipd/patient-orders${patientId ? `?patientId=${encodeURIComponent(patientId)}` : ''}`
    ),
  bookIpd: (payload: { orderId: string; slotId: string; priority: string; transport: string; clinicalNote: string }) =>
    http.post<IpdOrder>('/api/v1/medtech/ipd/book', payload),
  cancelIpd: (orderId: string) => http.post<IpdOrder>('/api/v1/medtech/ipd/cancel', { orderId }),

  getNurseBookedOrders: (workgroup: string) =>
    http.get<{ leadMinutes: number; items: NurseOrderRow[]; workgroups?: string[] }>(
      `/api/v1/medtech/nurse/booked-orders?workgroup=${encodeURIComponent(workgroup)}`
    ),
  updateLeadMinutes: (leadMinutes: number) =>
    http.put<number>('/api/v1/medtech/nurse/lead-minutes', { leadMinutes }),
  confirmNursePrep: (orderId: string, prepNotes: string[]) =>
    http.post<IpdOrder>('/api/v1/medtech/nurse/confirm-prep', { orderId, prepNotes }),
  rescheduleByNurse: (payload: { orderId: string; newSlotId: string; transport: string; reason: string }) =>
    http.post<IpdOrder>('/api/v1/medtech/nurse/reschedule', payload),
  cancelByNurse: (orderId: string) => http.post<IpdOrder>('/api/v1/medtech/nurse/cancel', { orderId }),

  getTriageTickets: (execOrg: string, groupCode?: string) => {
    const params = new URLSearchParams()
    if (execOrg) params.set('execOrg', execOrg)
    if (groupCode) params.set('groupCode', groupCode)
    const qs = params.toString()
    return http.get<TriageTicket[]>(`/api/v1/triage/tickets${qs ? `?${qs}` : ''}`)
  },
  checkinTriage: (id: string) => http.post<TriageTicket>(`/api/v1/triage/tickets/${id}/checkin`),
  moveTriage: (id: string, direction: 'UP' | 'DOWN' | 'TOP') =>
    http.post<TriageTicket[]>(`/api/v1/triage/tickets/${id}/move`, { direction }),
  callTriage: (id: string) => http.post<TriageTicket>(`/api/v1/triage/tickets/${id}/call`),
  passTriage: (id: string) => http.post<TriageTicket>(`/api/v1/triage/tickets/${id}/pass`),
  recallTriage: (id: string) => http.post<TriageTicket>(`/api/v1/triage/tickets/${id}/recall`),
  toggleUrgentTriage: (id: string) => http.post<TriageTicket>(`/api/v1/triage/tickets/${id}/toggle-urgent`),
  finishTriage: (id: string) => http.post<TriageTicket>(`/api/v1/triage/tickets/${id}/finish`),

  getBedOverview: (ward: string) =>
    http.get<{ requests: BedRequest[]; beds: WardBed[]; wards?: string[]; ward: string }>(
      `/api/v1/bed-reservations/overview?ward=${encodeURIComponent(ward)}`
    ),
  reserveBed: (reqId: string, bedId: string) =>
    http.post<BedRequest>('/api/v1/bed-reservations/reserve', { reqId, bedId }),
  releaseBed: (reqId: string) => http.post<BedRequest>(`/api/v1/bed-reservations/${reqId}/release`),
  waitlistBed: (reqId: string) => http.post<BedRequest>(`/api/v1/bed-reservations/${reqId}/waitlist`),

  getCompanionOverview: () =>
    http.get<{ orders: CompanionOrder[]; staff: CompanionStaff[] }>('/api/v1/companion/overview'),
  createCompanionOrder: (payload: { patientName: string; pkg: string; timeSlot: string; location: string }) =>
    http.post<CompanionOrder>('/api/v1/companion/orders', payload),
  assignCompanion: (orderId: string, staffId: string) =>
    http.post<CompanionOrder>(`/api/v1/companion/orders/${orderId}/assign`, { staffId }),
  updateCompanionStatus: (orderId: string, status: string) =>
    http.post<CompanionOrder>(`/api/v1/companion/orders/${orderId}/status`, { status }),

  getCenterRows: () => http.get<CenterRow[]>('/api/v1/appointment-center/rows'),
  lockCenterSlot: (slotCode: string) => http.post<SlotItem>(`/api/v1/appointment-center/slots/${encodeURIComponent(slotCode)}/lock`),
  unlockCenterSlot: (slotCode: string) => http.post<SlotItem>(`/api/v1/appointment-center/slots/${encodeURIComponent(slotCode)}/unlock`),
  centerBook: (payload: { patientName: string; patientId?: string; patientType?: string; item?: string; slotId: string }) =>
    http.post<{ apptCode: string; patientName: string; apptSlot: string; item: string }>('/api/v1/appointment-center/center-book', payload),

  getBlacklist: () => http.get<{ records: BlacklistRecord[]; patients: OpdPatient[] }>('/api/v1/medtech/blacklist'),
  addBlacklist: (payload: { patientId: string; reason: string; autoReleaseAt: string }) =>
    http.post<BlacklistRecord>('/api/v1/medtech/blacklist', payload),
  releaseBlacklist: (patientId: string) =>
    http.post<BlacklistRecord>(`/api/v1/medtech/blacklist/${encodeURIComponent(patientId)}/release`),
}
