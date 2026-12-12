import { EhrService, EhrUnauthorizedError } from './ehrService'
import { MedtechScheduleStore, addDays, formatDate, todayStr } from './scheduleStore'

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
  admissionId: string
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
  arrivalSeq: number
  queueRank: number
  priority: string
  status: 'PENDING_CHECKIN' | 'WAITING' | 'IN_EXAM' | 'PASSED' | 'DONE'
}

export interface BlacklistRecord {
  patientId: string
  patientName: string
  genderAge: string
  noShowCount: number
  reason: string
  addedAt: string
  autoReleaseAt: string
  status: 'ACTIVE' | 'RELEASED'
}

export interface CenterBookingRecord {
  apptCode: string
  patientName: string
  patientId: string
  patientType: string
  item: string
  groupCode: string
  apptSlot: string
}

export interface BedRequest {
  id: string
  patientId: string
  patientName: string
  genderAge: string
  certNo: string
  targetWard: string
  targetWardCode: string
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
  wardCode: string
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

function nowTimeHMS(): string {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
}

function nowTimeHM(): string {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function inferGroupForOrder(orderName: string, schedule: MedtechScheduleStore): { groupCode: string; execOrg: string } {
  const name = orderName.toUpperCase()
  const groups = schedule.listGroups()
  if (name.includes('CT')) {
    const g = groups.find((x) => x.groupCode === 'MT-SG-CT')
    if (g) return { groupCode: g.groupCode, execOrg: g.execOrg }
  }
  if (name.includes('超声') || name.includes('彩超') || name.includes('B超')) {
    const g = groups.find((x) => x.groupCode === 'MT-SG-US')
    if (g) return { groupCode: g.groupCode, execOrg: g.execOrg }
  }
  if (name.includes('心电') || name.includes('ECG')) {
    const g = groups.find((x) => x.groupCode === 'MT-SG-ECG')
    if (g) return { groupCode: g.groupCode, execOrg: g.execOrg }
  }
  if (name.includes('肝功能') || name.includes('电解质') || name.includes('尿常规') || name.includes('采血') || name.includes('检验')) {
    const g = groups.find((x) => x.groupCode === 'MT-SG-LAB')
    if (g) return { groupCode: g.groupCode, execOrg: g.execOrg }
  }
  const fallback = groups[0]
  return { groupCode: fallback?.groupCode ?? 'MT-SG-CT', execOrg: fallback?.execOrg ?? '医技科室' }
}

function asArray(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data as Record<string, unknown>[]
  if (data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)) {
    return (data as { items: Record<string, unknown>[] }).items
  }
  return []
}

function firstText(obj: Record<string, unknown> | null | undefined, ...fields: string[]): string {
  if (!obj) return ''
  for (const f of fields) {
    const v = obj[f]
    if (v !== undefined && v !== null) {
      const s = String(v).trim()
      if (s) return s
    }
  }
  return ''
}

export class AppointmentStore {
  private nurseModifyLeadMinutes: number
  private opdOrderState = new Map<string, OpdOrder>()
  private ipdOrderState = new Map<string, IpdOrder>()
  private triageTickets: TriageTicket[] = []
  private blacklistRecords: BlacklistRecord[] = []
  private centerBookings: CenterBookingRecord[] = []
  private companionOrders: CompanionOrder[] = []
  private companionStaff: CompanionStaff[] = []

  private seq = 90300
  private triageSeq = 100
  private arrivalCounter = 1
  private companionSeq = 1000
  private sandboxSeeded = false

  constructor(
    private readonly schedule: MedtechScheduleStore,
    private readonly ehr: EhrService,
  ) {
    const envLead = Number(process.env.NURSE_MODIFY_LEAD_MINUTES ?? 60)
    this.nurseModifyLeadMinutes = Number.isFinite(envLead) && envLead >= 0 ? envLead : 60

    if (!this.ehr.isLive) {
      this.ensureSandboxSeeded()
    }
  }

  ensureSandboxSeeded() {
    if (this.sandboxSeeded || this.ehr.isLive) return
    this.sandboxSeeded = true
    this.seedSandboxOperationalState()
  }

  private seedSandboxOperationalState() {
    const today = todayStr()
    const validUntil = formatDate(addDays(new Date(), 365))

    // Seed compliant companion staff so dispatch workflow works out of the box
    this.companionStaff = [
      {
        id: 'STF-01',
        name: '林晓雯',
        level: '高级陪诊师',
        rating: '4.9',
        skills: '门诊全程导诊、影像检查陪同、老年慢病照护',
        shift: '08:00-17:00',
        status: 'IDLE',
        orgName: '院内健康服务部',
        certNo: 'PZ-2026-0081',
        healthValidUntil: validUntil,
        criminalCheckPassed: true,
        trainingHours: 64,
        compliant: true,
      },
      {
        id: 'STF-02',
        name: '陈宇航',
        level: '标准陪诊师',
        rating: '4.8',
        skills: '轮椅协助、检验报告代取、入院办理陪同',
        shift: '08:30-17:30',
        status: 'IDLE',
        orgName: '院内健康服务部',
        certNo: 'PZ-2026-0114',
        healthValidUntil: validUntil,
        criminalCheckPassed: true,
        trainingHours: 48,
        compliant: true,
      },
    ]

    // Ensure today's CT schedule exists and seed one initial booked IPD order + triage ticket
    const ctGroup = this.schedule.findGroup('MT-SG-CT')
    if (ctGroup) {
      this.schedule.ensureSchedule(ctGroup, today)
      const firstSlot = this.schedule.findSlots('MT-SG-CT', today)[0]
      if (firstSlot && this.schedule.reserve(firstSlot.slotCode, 'ipd-doctor')) {
        const apptCode = `APPT-${++this.seq}`
        const seededIpd: IpdOrder = {
          id: 'ORD-IPD-2001',
          patientId: 'IP20260101',
          patientName: '王德顺',
          bedNo: '呼吸内科一病区 12床',
          ward: '呼吸内科一病区',
          doctor: '刘主任',
          items: '胸部CT平扫复查',
          bodyPart: '胸部',
          groupCode: ctGroup.groupCode,
          execOrg: ctGroup.execOrg,
          priority: 'NORMAL',
          status: 'DOCTOR_BOOKED',
          appointmentCode: apptCode,
          appointmentDate: firstSlot.date,
          appointmentTime: `${firstSlot.startTime}-${firstSlot.endTime}`,
          transport: 'WHEELCHAIR',
          clinicalNote: '吸氧患者，请安排轮椅护送',
          nurseConfirmed: false,
          prepNotes: [],
          source: '住院医生',
          executed: false,
          minutesUntil: 180,
        }
        this.ipdOrderState.set(seededIpd.id, seededIpd)
        this.triageTickets.push({
          id: `TRG-${++this.triageSeq}`,
          queueNo: '—',
          patientName: seededIpd.patientName,
          patientType: `住院（${seededIpd.bedNo}）`,
          item: seededIpd.items,
          groupCode: ctGroup.groupCode,
          roomName: ctGroup.groupName,
          apptCode,
          apptSlot: `${firstSlot.date} ${firstSlot.startTime}-${firstSlot.endTime}`,
          checkinTime: '',
          arrivalSeq: 0,
          queueRank: 0,
          priority: 'NORMAL',
          status: 'PENDING_CHECKIN',
        })
      }
    }
  }

  getGroups() {
    return this.schedule.listGroups().map((g) => this.schedule.groupRow(g))
  }

  getDates(): string[] {
    return this.schedule.upcomingDates()
  }

  getSlots(groupCode?: string, date?: string) {
    const defaultGroup = this.schedule.listGroups()[0]?.groupCode ?? 'MT-SG-CT'
    const code = groupCode && groupCode.trim() ? groupCode.trim() : defaultGroup
    const dayStr = date && date.trim() ? date.trim() : todayStr()
    const group = this.schedule.findGroup(code)
    if (group) this.schedule.ensureSchedule(group, dayStr)
    return this.schedule.findSlots(code, dayStr).map((s) => this.schedule.slotRow(group, s))
  }

  // ==================== OPD ====================
  private activeBlacklist(patientId: string): BlacklistRecord | undefined {
    return this.blacklistRecords.find((r) => r.patientId === patientId && r.status === 'ACTIVE')
  }

  private async fetchOpdPatients(token: string | null): Promise<OpdPatient[]> {
    if (this.ehr.isLive) {
      if (!token) throw new EhrUnauthorizedError('请先登录线上 EHR 平台')
      const data = await this.ehr.liveFetch('GET', '/api/v1/registrations', null, token)
      const map = new Map<string, OpdPatient>()
      for (const n of asArray(data)) {
        const pid = firstText(n, 'patientId', 'patientCode')
        if (!pid || map.has(pid)) continue
        const name = firstText(n, 'patientName', 'name')
        const gender = firstText(n, 'gender', 'patientGender')
        const age = firstText(n, 'age', 'patientAge')
        const genderAge = gender || age ? `${gender}${age ? ` · ${age}岁` : ''}`.trim() : pid
        const visitCode = firstText(n, 'registrationNo', 'visitCode', 'visitNo')
        const dept = firstText(n, 'departmentName', 'workgroupName', 'departmentCode')
        const bl = this.activeBlacklist(pid)
        map.set(pid, {
          patientId: pid,
          patientName: name || pid,
          genderAge,
          visitCode,
          workgroup: dept,
          blacklisted: Boolean(bl),
          blacklistAutoRelease: bl?.autoReleaseAt ?? '',
        })
      }
      return Array.from(map.values())
    }

    return this.ehr.registrations.map((r) => {
      const bl = this.activeBlacklist(r.patientId)
      return {
        patientId: r.patientId,
        patientName: r.patientName,
        genderAge: `${r.gender} · ${r.age}岁`,
        visitCode: r.registrationNo,
        workgroup: r.departmentName,
        blacklisted: Boolean(bl),
        blacklistAutoRelease: bl?.autoReleaseAt ?? '',
      }
    })
  }

  private async fetchOpdOrders(patient: OpdPatient, workgroup: string | undefined, token: string | null): Promise<OpdOrder[]> {
    if (!patient.visitCode) return []
    let rawItems: Record<string, unknown>[]
    if (this.ehr.isLive) {
      if (!token) throw new EhrUnauthorizedError('请先登录线上 EHR 平台')
      const data = await this.ehr.liveFetch(
        'GET',
        `/api/v1/outpatient-orders?registrationNo=${encodeURIComponent(patient.visitCode)}&status=SIGNED`,
        null,
        token,
      )
      rawItems = asArray(data)
    } else {
      rawItems = this.ehr.outpatientOrders
        .filter((o) => o.registrationNo === patient.visitCode)
        .map((o) => ({ ...o }))
    }

    const result: OpdOrder[] = []
    for (const n of rawItems) {
      const orderType = firstText(n, 'orderType', 'category')
      if (orderType && !orderType.toUpperCase().includes('EXAM') && orderType !== '03' && orderType !== '04') {
        if (orderType.toUpperCase().includes('DRUG') || orderType === '01' || orderType === '02') continue
      }
      const id = firstText(n, 'id', 'draftId', 'orderId')
      if (!id) continue
      const itemText = firstText(n, 'orderName', 'itemName', 'content') || '检查医嘱'
      const wg = firstText(n, 'orderingDepartment', 'departmentName') || patient.workgroup
      if (workgroup && workgroup.trim() && workgroup.trim() !== wg) continue

      const existing = this.opdOrderState.get(id)
      if (existing) {
        result.push(existing)
      } else {
        const inferred = inferGroupForOrder(itemText, this.schedule)
        const created: OpdOrder = {
          id,
          patientId: patient.patientId,
          patientName: patient.patientName,
          workgroup: wg,
          items: itemText,
          groupCode: inferred.groupCode,
          execOrg: inferred.execOrg,
          paid: true,
          executed: false,
          status: 'UNBOOKED',
          appointmentCode: '',
          appointmentDate: '',
          appointmentTime: '',
        }
        this.opdOrderState.set(id, created)
        result.push(created)
      }
    }
    return result
  }

  async getOpdPatientContext(patientId: string | undefined, workgroup: string | undefined, token: string | null) {
    const patients = await this.fetchOpdPatients(token)
    let selected = patientId && patientId.trim()
      ? patients.find((p) => p.patientId === patientId.trim()) ?? null
      : null
    if (!selected && patients.length > 0) selected = patients[0]
    const orders = selected ? await this.fetchOpdOrders(selected, workgroup, token) : []
    return { patient: selected, orders, demoPatients: patients }
  }

  bookOpdOrder(orderId: string, slotId: string): OpdOrder {
    const order = this.opdOrderState.get(orderId)
    if (!order) throw new Error(`未找到检查医嘱：${orderId}`)
    if (this.activeBlacklist(order.patientId)) {
      throw new Error('患者处于爽约黑名单中，诊间禁止新建预约')
    }
    if (!order.paid || order.executed) {
      throw new Error('仅支持对已收费且未执行的检查医嘱进行预约')
    }
    if (order.status !== 'UNBOOKED') {
      throw new Error('该检查医嘱已预约，门诊医生端不支持重复预约或改约')
    }
    const slot = this.schedule.findSlot(slotId)
    if (!slot) throw new Error(`未找到时段：${slotId}`)
    if (slot.lockedBy && slot.lockedBy.trim()) {
      throw new Error('该时段已被预约中心内部锁定，暂不对外开放')
    }
    if (slot.canNum - slot.reservedNum <= 0) {
      throw new Error('所选时段号源已满')
    }
    if (!this.schedule.reserve(slotId, 'opd-doctor')) {
      throw new Error('所选时段已停用或已锁定')
    }
    const timeStr = `${slot.startTime}-${slot.endTime}`
    order.status = 'BOOKED'
    order.groupCode = slot.groupCode
    order.appointmentCode = `APPT-${++this.seq}`
    order.appointmentDate = slot.date
    order.appointmentTime = timeStr
    const roomName = this.schedule.findGroup(slot.groupCode)?.groupName ?? order.execOrg
    this.triageTickets.push({
      id: `TRG-${++this.triageSeq}`,
      queueNo: '—',
      patientName: order.patientName,
      patientType: '门诊',
      item: order.items,
      groupCode: slot.groupCode,
      roomName,
      apptCode: order.appointmentCode,
      apptSlot: `${slot.date} ${timeStr}`,
      checkinTime: '',
      arrivalSeq: 0,
      queueRank: 0,
      priority: 'NORMAL',
      status: 'PENDING_CHECKIN',
    })
    return order
  }

  // ==================== IPD ====================
  private async fetchIpdPatients(token: string | null): Promise<IpdPatient[]> {
    if (this.ehr.isLive) {
      if (!token) throw new EhrUnauthorizedError('请先登录线上 EHR 平台')
      const data = await this.ehr.liveFetch('GET', '/api/v1/admissions/overview?status=ADMITTED', null, token)
      const list: IpdPatient[] = []
      for (const n of asArray(data)) {
        const admissionId = firstText(n, 'id', 'admissionId')
        const pid = firstText(n, 'patientId', 'inpatientNumber')
        if (!pid) continue
        const name = firstText(n, 'patientName')
        const genderAge = firstText(n, 'genderAge') || firstText(n, 'inpatientNumber') || pid
        const ward = firstText(n, 'wardName', 'departmentName', 'wardCode')
        const bed = firstText(n, 'bedCode', 'bedNo')
        const doctor = firstText(n, 'attendingDoctorName', 'doctorName', 'createdBy')
        const diag = firstText(n, 'diagnosisName', 'admissionDiagnosis', 'reason')
        list.push({
          patientId: pid,
          patientName: name,
          genderAge,
          bedNo: `${ward} ${bed}`.trim(),
          ward,
          doctor,
          diagnosis: diag,
          admissionId,
        })
      }
      return list
    }

    return this.ehr.admissions.map((a) => ({
      patientId: a.patientId,
      patientName: a.patientName,
      genderAge: a.genderAge,
      bedNo: `${a.wardName} ${a.bedCode}`.trim(),
      ward: a.wardName,
      doctor: a.attendingDoctorName,
      diagnosis: a.diagnosisName,
      admissionId: a.id,
    }))
  }

  private mergeIpdOrders(rawItems: Record<string, unknown>[], byAdmission: Map<string, IpdPatient>): IpdOrder[] {
    const list: IpdOrder[] = []
    for (const n of rawItems) {
      const id = firstText(n, 'id')
      if (!id) continue
      const admissionId = firstText(n, 'admissionId')
      const p = byAdmission.get(admissionId)
      const pid = firstText(n, 'patientId') || p?.patientId || ''
      const pname = firstText(n, 'patientName') || p?.patientName || ''
      const ward = p?.ward || firstText(n, 'orderingDepartment')
      const bedNo = p?.bedNo || ward
      const doctor = p?.doctor || firstText(n, 'createdBy')
      const orderName = firstText(n, 'orderName', 'content') || '检查医嘱'
      const execStatus = firstText(n, 'executionStatus').toUpperCase()
      if (execStatus === 'EXECUTED' || execStatus === 'COMPLETED') continue

      const existing = this.ipdOrderState.get(id)
      if (existing) {
        list.push(existing)
      } else {
        const inferred = inferGroupForOrder(orderName, this.schedule)
        const created: IpdOrder = {
          id,
          patientId: pid,
          patientName: pname,
          bedNo,
          ward,
          doctor,
          items: orderName,
          bodyPart: '-',
          groupCode: inferred.groupCode,
          execOrg: inferred.execOrg,
          priority: 'NORMAL',
          status: 'UNBOOKED',
          appointmentCode: '',
          appointmentDate: '',
          appointmentTime: '',
          transport: 'WHEELCHAIR',
          clinicalNote: firstText(n, 'content'),
          nurseConfirmed: false,
          prepNotes: [],
          source: '',
          executed: false,
          minutesUntil: 1020,
        }
        this.ipdOrderState.set(id, created)
        list.push(created)
      }
    }
    return list
  }

  async getIpdPatientContext(patientId: string | undefined, token: string | null) {
    const patients = await this.fetchIpdPatients(token)
    let selected = patientId && patientId.trim()
      ? patients.find((p) => p.patientId === patientId.trim()) ?? null
      : null
    if (!selected && patients.length > 0) selected = patients[0]

    let orders: IpdOrder[] = []
    if (selected?.admissionId) {
      let rawItems: Record<string, unknown>[]
      if (this.ehr.isLive) {
        const data = await this.ehr.liveFetch('GET', `/api/v1/orders?admissionId=${encodeURIComponent(selected.admissionId)}`, null, token)
        rawItems = asArray(data)
      } else {
        rawItems = this.ehr.inpatientOrders
          .filter((o) => o.admissionId === selected!.admissionId)
          .map((o) => ({ ...o }))
      }
      orders = this.mergeIpdOrders(rawItems, new Map([[selected.admissionId, selected]]))
    }
    return { patient: selected, orders, demoPatients: patients }
  }

  bookIpdOrder(orderId: string, slotId: string, priority?: string, transport?: string, clinicalNote?: string): IpdOrder {
    const order = this.ipdOrderState.get(orderId)
    if (!order) throw new Error(`未找到住院检查医嘱：${orderId}`)
    if (order.status !== 'UNBOOKED') throw new Error('该医嘱已存在预约记录')
    const slot = this.schedule.findSlot(slotId)
    if (!slot) throw new Error(`未找到时段：${slotId}`)
    if (slot.lockedBy && slot.lockedBy.trim()) {
      throw new Error('该时段已被预约中心内部锁定，暂不对外开放')
    }
    if (slot.canNum - slot.reservedNum <= 0) throw new Error('所选时段号源已满')
    if (!this.schedule.reserve(slotId, 'ipd-doctor')) {
      throw new Error('所选时段已停用或已锁定')
    }
    const timeStr = `${slot.startTime}-${slot.endTime}`
    order.status = 'DOCTOR_BOOKED'
    order.groupCode = slot.groupCode
    if (priority && priority.trim()) order.priority = priority.trim() as IpdOrder['priority']
    if (transport && transport.trim()) order.transport = transport.trim() as IpdOrder['transport']
    if (clinicalNote !== undefined) order.clinicalNote = clinicalNote
    order.appointmentCode = `APPT-${++this.seq}`
    order.appointmentDate = slot.date
    order.appointmentTime = timeStr
    order.nurseConfirmed = false
    order.source = '住院医生'
    order.minutesUntil = 1020
    const roomName = this.schedule.findGroup(slot.groupCode)?.groupName ?? order.execOrg
    this.triageTickets.push({
      id: `TRG-${++this.triageSeq}`,
      queueNo: '—',
      patientName: order.patientName,
      patientType: `住院（${order.bedNo}）`,
      item: order.items,
      groupCode: slot.groupCode,
      roomName,
      apptCode: order.appointmentCode,
      apptSlot: `${slot.date} ${timeStr}`,
      checkinTime: '',
      arrivalSeq: 0,
      queueRank: 0,
      priority: order.priority === 'URGENT' ? 'URGENT' : 'NORMAL',
      status: 'PENDING_CHECKIN',
    })
    return order
  }

  cancelIpdOrder(orderId: string, checkLeadTime: boolean): IpdOrder {
    const order = this.ipdOrderState.get(orderId)
    if (!order) throw new Error(`未找到住院检查医嘱：${orderId}`)
    if (order.status === 'UNBOOKED') throw new Error('该医嘱尚未预约')
    if (checkLeadTime && order.minutesUntil < this.nurseModifyLeadMinutes) {
      throw new Error(`距预约开始不足 ${this.nurseModifyLeadMinutes} 分钟，系统已锁定禁止取消`)
    }
    const oldApptCode = order.appointmentCode
    const oldSlot = this.schedule.findByWindow(order.groupCode, order.appointmentDate, order.appointmentTime)
    if (oldSlot) this.schedule.release(oldSlot.slotCode)
    if (oldApptCode) {
      this.triageTickets = this.triageTickets.filter((t) => t.apptCode !== oldApptCode)
    }
    order.status = 'UNBOOKED'
    order.appointmentCode = ''
    order.appointmentDate = ''
    order.appointmentTime = ''
    order.nurseConfirmed = false
    order.source = ''
    return order
  }

  // ==================== Nurse ====================
  async getNurseWorkgroupOrders(workgroup: string | undefined, token: string | null) {
    const patients = await this.fetchIpdPatients(token)
    const byAdmission = new Map<string, IpdPatient>()
    for (const p of patients) {
      if (p.admissionId && !byAdmission.has(p.admissionId)) byAdmission.set(p.admissionId, p)
    }
    if (byAdmission.size > 0) {
      let rawItems: Record<string, unknown>[]
      if (this.ehr.isLive) {
        const ids = Array.from(byAdmission.keys()).slice(0, 50).map(encodeURIComponent).join(',')
        const data = await this.ehr.liveFetch('GET', `/api/v1/orders?admissionIds=${ids}`, null, token)
        rawItems = asArray(data)
      } else {
        rawItems = this.ehr.inpatientOrders.map((o) => ({ ...o }))
      }
      this.mergeIpdOrders(rawItems, byAdmission)
    }

    const wards = Array.from(new Set(patients.map((p) => p.ward).filter(Boolean)))
    const leadMinutes = this.nurseModifyLeadMinutes
    const wg = (workgroup || 'ALL').trim()
    const items = Array.from(this.ipdOrderState.values())
      .filter((o) => o.status !== 'UNBOOKED' && !o.executed)
      .filter((o) => !wg || wg === 'ALL' || o.ward === wg)
      .map((order) => ({ order, locked: order.minutesUntil < leadMinutes }))

    return { leadMinutes, items, workgroups: wards }
  }

  updateLeadMinutes(minutes: number): number {
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) {
      throw new Error('提前修改时长需在 0~1440 分钟之间')
    }
    this.nurseModifyLeadMinutes = Math.round(minutes)
    return this.nurseModifyLeadMinutes
  }

  confirmNursePrep(orderId: string, prepNotes?: string[]): IpdOrder {
    const order = this.ipdOrderState.get(orderId)
    if (!order) throw new Error(`未找到住院检查医嘱：${orderId}`)
    if (order.status === 'UNBOOKED') throw new Error('护士端不对未预约医嘱做操作')
    order.status = 'NURSE_CONFIRMED'
    order.nurseConfirmed = true
    order.prepNotes = Array.isArray(prepNotes) ? [...prepNotes] : []
    return order
  }

  rescheduleByNurse(orderId: string, newSlotId: string, transport: string | undefined, reason: string | undefined): IpdOrder {
    const order = this.ipdOrderState.get(orderId)
    if (!order) throw new Error(`未找到住院检查医嘱：${orderId}`)
    if (order.status === 'UNBOOKED' || order.executed) {
      throw new Error('护士端仅支持修改已预约且未执行的医嘱')
    }
    if (order.minutesUntil < this.nurseModifyLeadMinutes) {
      throw new Error(`距预约开始仅剩 ${order.minutesUntil} 分钟，小于医院设定的最小提前修改时长（${this.nurseModifyLeadMinutes} 分钟），禁止修改`)
    }
    if (!reason || !reason.trim()) throw new Error('改约必须填写改约原因')
    const newSlot = this.schedule.findSlot(newSlotId)
    if (!newSlot) throw new Error(`未找到目标时段：${newSlotId}`)
    if (newSlot.canNum - newSlot.reservedNum <= 0) throw new Error('目标时段号源已满')
    if (!this.schedule.reserve(newSlotId, 'nurse')) throw new Error('目标时段已停用或已锁定')

    const oldApptCode = order.appointmentCode
    const oldSlot = this.schedule.findByWindow(order.groupCode, order.appointmentDate, order.appointmentTime)
    if (oldSlot) this.schedule.release(oldSlot.slotCode)

    const timeStr = `${newSlot.startTime}-${newSlot.endTime}`
    order.groupCode = newSlot.groupCode
    order.appointmentDate = newSlot.date
    order.appointmentTime = timeStr
    order.appointmentCode = `APPT-${++this.seq}`
    if (transport && transport.trim()) order.transport = transport.trim() as IpdOrder['transport']
    order.status = 'NURSE_CONFIRMED'
    order.nurseConfirmed = true
    order.source = '护士站(改约)'
    order.minutesUntil = 1020

    const newRoomName = this.schedule.findGroup(newSlot.groupCode)?.groupName ?? order.execOrg
    for (const t of this.triageTickets) {
      if (oldApptCode && t.apptCode === oldApptCode) {
        t.apptCode = order.appointmentCode
        t.groupCode = newSlot.groupCode
        t.roomName = newRoomName
        t.apptSlot = `${newSlot.date} ${timeStr}`
      }
    }
    return order
  }

  // ==================== Triage ====================
  getTriageTickets(execOrg?: string, groupCode?: string): TriageTicket[] {
    const orgGroups = execOrg && execOrg.trim()
      ? new Set(this.schedule.listGroups().filter((g) => g.execOrg === execOrg.trim()).map((g) => g.groupCode))
      : null

    return this.triageTickets
      .filter((t) => !orgGroups || orgGroups.has(t.groupCode))
      .filter((t) => !groupCode || !groupCode.trim() || t.groupCode === groupCode.trim())
      .sort((a, b) => {
        const ra = a.status === 'WAITING' && a.queueRank > 0 ? a.queueRank : Number.MAX_SAFE_INTEGER
        const rb = b.status === 'WAITING' && b.queueRank > 0 ? b.queueRank : Number.MAX_SAFE_INTEGER
        if (ra !== rb) return ra - rb
        const sa = a.apptSlot || ''
        const sb = b.apptSlot || ''
        if (sa !== sb) return sa.localeCompare(sb)
        const aa = a.arrivalSeq > 0 ? 0 : 1
        const ab = b.arrivalSeq > 0 ? 0 : 1
        if (aa !== ab) return aa - ab
        if (a.arrivalSeq !== b.arrivalSeq) return a.arrivalSeq - b.arrivalSeq
        return (a.apptCode || '').localeCompare(b.apptCode || '')
      })
  }

  private findTicket(id: string): TriageTicket {
    const t = this.triageTickets.find((x) => x.id === id)
    if (!t) throw new Error(`未找到分诊记录：${id}`)
    return t
  }

  checkInTriage(id: string): TriageTicket {
    const t = this.findTicket(id)
    const parts = t.groupCode.split('-')
    const prefix = parts[parts.length - 1] || 'MT'
    t.queueNo = `${prefix}-${String(++this.triageSeq).padStart(3, '0')}`
    t.checkinTime = nowTimeHMS()
    t.arrivalSeq = ++this.arrivalCounter
    t.queueRank = 0
    t.status = 'WAITING'
    return t
  }

  moveTriage(id: string, direction: string): TriageTicket[] {
    const target = this.findTicket(id)
    const execOrg = this.schedule.findGroup(target.groupCode)?.execOrg ?? ''
    const waiting = this.getTriageTickets(execOrg || undefined, undefined).filter((t) => t.status === 'WAITING')
    const idx = waiting.findIndex((t) => t.id === id)
    if (idx >= 0) {
      const dir = (direction || '').toUpperCase()
      if (dir === 'UP' && idx > 0) {
        ;[waiting[idx - 1], waiting[idx]] = [waiting[idx], waiting[idx - 1]]
      } else if (dir === 'DOWN' && idx < waiting.length - 1) {
        ;[waiting[idx], waiting[idx + 1]] = [waiting[idx + 1], waiting[idx]]
      } else if (dir === 'TOP' && idx > 0) {
        const [moved] = waiting.splice(idx, 1)
        waiting.unshift(moved)
      }
      waiting.forEach((w, i) => { w.queueRank = i + 1 })
    }
    return this.getTriageTickets(execOrg || undefined, undefined)
  }

  callTriage(id: string): TriageTicket {
    const target = this.findTicket(id)
    for (const x of this.triageTickets) {
      if (x.groupCode === target.groupCode && x.status === 'IN_EXAM') x.status = 'DONE'
    }
    target.status = 'IN_EXAM'
    return target
  }

  passTriage(id: string): TriageTicket {
    const t = this.findTicket(id)
    t.status = 'PASSED'
    return t
  }

  recallTriage(id: string): TriageTicket {
    const t = this.findTicket(id)
    t.status = 'WAITING'
    return t
  }

  toggleUrgentTriage(id: string): TriageTicket {
    const t = this.findTicket(id)
    t.priority = t.priority === 'URGENT' ? 'NORMAL' : 'URGENT'
    return t
  }

  finishTriage(id: string): TriageTicket {
    const t = this.findTicket(id)
    t.status = 'DONE'
    return t
  }

  // ==================== Blacklist ====================
  async getBlacklistOverview(token: string | null) {
    const patients = await this.fetchOpdPatients(token)
    return { records: [...this.blacklistRecords], patients }
  }

  async addBlacklist(patientId: string, reason: string | undefined, autoReleaseAt: string | undefined, token: string | null): Promise<BlacklistRecord> {
    if (!patientId || !patientId.trim()) throw new Error('请选择或输入患者号')
    const pid = patientId.trim()
    let patients: OpdPatient[] = []
    try {
      patients = await this.fetchOpdPatients(token)
    } catch {
      // fallback if offline
    }
    const p = patients.find((x) => x.patientId === pid) ?? {
      patientId: pid,
      patientName: pid,
      genderAge: '-',
      visitCode: '',
      workgroup: '',
      blacklisted: true,
      blacklistAutoRelease: '',
    }
    const release = autoReleaseAt && autoReleaseAt.trim()
      ? autoReleaseAt.trim()
      : `${formatDate(addDays(new Date(), 14))} 10:00`
    const why = reason && reason.trim() ? reason.trim() : '爽约达到医院限制阈值'

    this.blacklistRecords = this.blacklistRecords.filter((r) => !(r.patientId === pid && r.status === 'ACTIVE'))
    const rec: BlacklistRecord = {
      patientId: p.patientId,
      patientName: p.patientName,
      genderAge: p.genderAge,
      noShowCount: 3,
      reason: why,
      addedAt: `${todayStr()} ${nowTimeHM()}`,
      autoReleaseAt: release,
      status: 'ACTIVE',
    }
    this.blacklistRecords.unshift(rec)
    return rec
  }

  releaseBlacklist(patientId: string): BlacklistRecord {
    const active = this.blacklistRecords.find((r) => r.patientId === patientId && r.status === 'ACTIVE')
    if (!active) throw new Error(`未找到生效中的黑名单记录：${patientId}`)
    active.status = 'RELEASED'
    return active
  }

  // ==================== Bed Reservations ====================
  async loadBedRequests(token: string | null): Promise<BedRequest[]> {
    if (this.ehr.isLive) {
      if (!token) throw new EhrUnauthorizedError('请先登录线上 EHR 平台')
      let appsData: unknown
      try {
        appsData = await this.ehr.liveFetch('GET', '/api/v1/bed-reservations/pending-applications', null, token)
      } catch {
        appsData = await this.ehr.liveFetch('GET', '/api/v1/admission-applications', null, token)
      }
      let activeResData: unknown = []
      try {
        activeResData = await this.ehr.liveFetch('GET', '/api/v1/bed-reservations', null, token)
      } catch {
        // optional
      }
      const resByApp = new Map<string, Record<string, unknown>>()
      for (const r of asArray(activeResData)) {
        const st = firstText(r, 'status').toUpperCase()
        if (st === 'ACTIVE' || st === 'RESERVED') {
          resByApp.set(firstText(r, 'applicationId'), r)
        }
      }
      const list: BedRequest[] = []
      for (const app of asArray(appsData)) {
        const st = firstText(app, 'status').toUpperCase()
        if (st === 'CANCELLED' || st === 'ADMITTED') continue
        const id = firstText(app, 'id')
        const patientId = firstText(app, 'patientId')
        const deptName = firstText(app, 'departmentName')
        const deptCode = firstText(app, 'departmentCode')
        let planned = firstText(app, 'plannedAdmissionAt')
        if (planned.length >= 10) planned = planned.slice(0, 10)
        const res = resByApp.get(id)
        list.push({
          id,
          patientId,
          patientName: firstText(app, 'patientName'),
          genderAge: patientId,
          certNo: firstText(app, 'sourceOrderDraftId') || id,
          targetWard: deptName || deptCode,
          targetWardCode: deptCode,
          doctor: firstText(app, 'createdBy'),
          expectedDate: planned || '-',
          urgency: firstText(app, 'admissionType') || 'ELECTIVE',
          bedPref: firstText(app, 'diagnosisName') || firstText(app, 'reason') || '入院申请',
          status: res ? 'RESERVED' : 'PENDING',
          reservedBedNo: res ? firstText(res, 'bedCode') : '',
          reserveNo: res ? firstText(res, 'id') : '',
        })
      }
      return list
    }

    return this.ehr.admissionApps.map((a) => ({
      id: a.id,
      patientId: a.patientId,
      patientName: a.patientName,
      genderAge: a.patientId,
      certNo: a.sourceOrderDraftId,
      targetWard: a.departmentName,
      targetWardCode: a.departmentCode,
      doctor: a.createdBy,
      expectedDate: a.plannedAdmissionAt,
      urgency: a.admissionType,
      bedPref: a.diagnosisName,
      status: (a.status as BedRequest['status']) || 'PENDING',
      reservedBedNo: a.reservedBedCode,
      reserveNo: a.reserveNo,
    }))
  }

  private async loadWardBeds(token: string | null): Promise<WardBed[]> {
    if (this.ehr.isLive) {
      if (!token) throw new EhrUnauthorizedError('请先登录线上 EHR 平台')
      const data = await this.ehr.liveFetch('GET', '/api/v1/beds', null, token)
      return asArray(data).map((b) => {
        const wardCode = firstText(b, 'wardCode')
        const wardName = firstText(b, 'wardName') || wardCode
        const bedCode = firstText(b, 'bedCode')
        const rawStatus = firstText(b, 'status').toUpperCase() || 'AVAILABLE'
        let status: WardBed['status'] = 'OCCUPIED'
        if (['VACANT', 'AVAILABLE', 'FREE'].includes(rawStatus)) status = 'AVAILABLE'
        else if (rawStatus === 'RESERVED') status = 'RESERVED'
        else if (rawStatus === 'BLOCKED') status = 'BLOCKED'
        const pName = firstText(b, 'patientName')
        const blockReason = firstText(b, 'blockReason')
        const note = pName ? `在院患者：${pName}` : blockReason || (status === 'AVAILABLE' ? '空床可约' : rawStatus)
        return { id: `${wardCode}::${bedCode}`, ward: wardName, wardCode, bedNo: bedCode, room: wardName, status, note }
      })
    }

    return this.ehr.beds.map((b) => ({
      id: `${b.wardCode}::${b.bedCode}`,
      ward: b.wardName,
      wardCode: b.wardCode,
      bedNo: b.bedCode,
      room: b.wardName,
      status: b.status,
      note: b.patientName ? `在院患者：${b.patientName}` : b.blockReason || (b.status === 'AVAILABLE' ? '空床可约' : b.status === 'RESERVED' ? '已预留' : b.status),
    }))
  }

  async getBedOverview(ward: string | undefined, token: string | null) {
    const allReqs = await this.loadBedRequests(token)
    const allBeds = await this.loadWardBeds(token)
    const wards = Array.from(new Set([
      ...allBeds.map((b) => b.ward).filter(Boolean),
      ...allReqs.map((r) => r.targetWard).filter(Boolean),
    ]))
    const effectiveWard = ward && ward.trim() ? ward.trim() : 'ALL'
    const requests = effectiveWard === 'ALL'
      ? allReqs
      : allReqs.filter((r) => r.targetWard === effectiveWard || r.targetWardCode === effectiveWard)
    const beds = effectiveWard === 'ALL'
      ? allBeds
      : allBeds.filter((b) => b.ward === effectiveWard || b.wardCode === effectiveWard)
    return { requests, beds, wards, ward: effectiveWard }
  }

  async reserveBed(reqId: string, bedId: string, token: string | null): Promise<BedRequest> {
    if (this.ehr.isLive) {
      const reqs = await this.loadBedRequests(token)
      const req = reqs.find((r) => r.id === reqId)
      if (!req) throw new Error('未找到对应入院申请')
      const beds = await this.loadWardBeds(token)
      const bed = beds.find((b) => b.id === bedId)
      if (!bed) throw new Error('未找到对应床位')
      if (bed.status !== 'AVAILABLE') throw new Error('所选床位当前不可预留')
      const created = (await this.ehr.liveFetch(
        'POST',
        '/api/v1/bed-reservations',
        { applicationId: req.id, patientId: req.patientId, wardCode: bed.wardCode, bedCode: bed.bedNo },
        token,
      )) as Record<string, unknown>
      req.status = 'RESERVED'
      req.reservedBedNo = firstText(created, 'bedCode') || bed.bedNo
      req.reserveNo = firstText(created, 'id')
      return req
    }
    this.ehr.reserveSandboxBed(reqId, bedId)
    const updated = (await this.loadBedRequests(token)).find((r) => r.id === reqId)!
    return updated
  }

  async releaseBed(reqId: string, token: string | null): Promise<BedRequest> {
    if (this.ehr.isLive) {
      const reqs = await this.loadBedRequests(token)
      const req = reqs.find((r) => r.id === reqId)
      if (!req) throw new Error('未找到对应入院申请')
      if (req.reserveNo) {
        await this.ehr.liveFetch('POST', `/api/v1/bed-reservations/${encodeURIComponent(req.reserveNo)}/cancel`, null, token)
      }
      req.status = 'PENDING'
      req.reservedBedNo = ''
      req.reserveNo = ''
      return req
    }
    this.ehr.releaseSandboxBed(reqId)
    return (await this.loadBedRequests(token)).find((r) => r.id === reqId)!
  }

  async waitlistBed(reqId: string, token: string | null): Promise<BedRequest> {
    if (this.ehr.isLive) {
      throw new Error('请直接在线上 EHR 床位队列中操作候床，或选择空床进行预留')
    }
    this.ehr.waitlistSandboxBed(reqId)
    return (await this.loadBedRequests(token)).find((r) => r.id === reqId)!
  }

  // ==================== Companion ====================
  getCompanionOverview() {
    return { orders: [...this.companionOrders], staff: [...this.companionStaff] }
  }

  createCompanionOrder(payload: { patientName?: string; pkg?: string; timeSlot?: string; location?: string }): CompanionOrder {
    const id = `CMP-${++this.companionSeq}`
    const name = payload.patientName?.trim() || '新患者'
    const order: CompanionOrder = {
      id,
      patientName: name,
      patientTag: '门诊预约',
      pkg: payload.pkg || '半日全程陪诊',
      timeSlot: payload.timeSlot || `${todayStr()} 09:00-12:00`,
      location: payload.location || '门诊一楼导诊台',
      note: '前台新建陪诊预约单',
      status: 'PENDING',
      staffId: '',
      staffName: '',
    }
    this.companionOrders.unshift(order)
    return order
  }

  assignCompanion(orderId: string, staffId: string): CompanionOrder {
    const order = this.companionOrders.find((o) => o.id === orderId)
    if (!order) throw new Error('未找到陪诊单')
    const staff = this.companionStaff.find((s) => s.id === staffId)
    if (!staff) throw new Error('未找到陪诊员')
    if (!staff.compliant) {
      throw new Error(`陪诊员 ${staff.name} 资质未完备（须具备培训合格证/健康证/无犯罪证明/培训≥40学时），禁止派单`)
    }
    order.staffId = staff.id
    order.staffName = staff.name
    order.status = 'ASSIGNED'
    staff.status = 'BUSY'
    return order
  }

  updateCompanionStatus(orderId: string, status: string): CompanionOrder {
    const order = this.companionOrders.find((o) => o.id === orderId)
    if (!order) throw new Error('未找到陪诊单')
    order.status = status as CompanionOrder['status']
    if (status === 'DONE' || status === 'CANCELLED') {
      const staff = this.companionStaff.find((s) => s.id === order.staffId)
      if (staff) staff.status = 'IDLE'
    }
    return order
  }

  // ==================== Appointment Center ====================
  async getCenterRows(token: string | null) {
    const list: { domain: string; bizNo: string; patient: string; item: string; time: string; status: string }[] = []
    for (const o of this.opdOrderState.values()) {
      if (o.status === 'BOOKED') {
        list.push({
          domain: '医技检查(门诊)',
          bizNo: o.appointmentCode,
          patient: o.patientName,
          item: o.items,
          time: `${o.appointmentDate} ${o.appointmentTime}`,
          status: '已预约',
        })
      }
    }
    for (const o of this.ipdOrderState.values()) {
      if (o.status !== 'UNBOOKED' && !o.executed) {
        list.push({
          domain: '医技检查(住院)',
          bizNo: o.appointmentCode,
          patient: `${o.patientName} (${o.bedNo})`,
          item: o.items,
          time: `${o.appointmentDate} ${o.appointmentTime}`,
          status: o.nurseConfirmed ? '护士已确认' : '待护士核对',
        })
      }
    }
    try {
      if (!this.ehr.isLive || token) {
        const beds = await this.loadBedRequests(token)
        for (const b of beds) {
          list.push({
            domain: '住院床位',
            bizNo: b.reserveNo || b.certNo,
            patient: b.patientName,
            item: `${b.targetWard} · ${b.reservedBedNo || b.bedPref}`,
            time: `${b.expectedDate} 拟入院`,
            status: b.status === 'RESERVED' ? '已预留' : b.status === 'WAITLIST' ? '候床中' : '待预留',
          })
        }
      }
    } catch {
      // ignore if EHR offline
    }
    for (const cb of this.centerBookings) {
      list.push({
        domain: `中心预占(${cb.patientType})`,
        bizNo: cb.apptCode,
        patient: cb.patientName,
        item: cb.item,
        time: cb.apptSlot,
        status: '已预占时段',
      })
    }
    for (const c of this.companionOrders) {
      const st = c.status === 'ASSIGNED' ? '已派单' : c.status === 'IN_SERVICE' ? '陪诊中' : c.status === 'DONE' ? '已完成' : '待派单'
      list.push({ domain: '陪诊服务', bizNo: c.id, patient: c.patientName, item: c.pkg, time: c.timeSlot, status: st })
    }
    return list
  }

  lockSlotForCenter(slotCode: string) {
    this.schedule.requireSlot(slotCode)
    this.schedule.lockSlot(slotCode, 'APPOINTMENT_CENTER')
    const slot = this.schedule.requireSlot(slotCode)
    return this.schedule.slotRow(this.schedule.findGroup(slot.groupCode), slot)
  }

  unlockSlotForCenter(slotCode: string) {
    this.schedule.requireSlot(slotCode)
    this.schedule.unlockSlot(slotCode)
    const slot = this.schedule.requireSlot(slotCode)
    return this.schedule.slotRow(this.schedule.findGroup(slot.groupCode), slot)
  }

  bookFromCenter(payload: { patientName?: string; patientId?: string; patientType?: string; item?: string; slotId?: string }): CenterBookingRecord {
    const name = payload.patientName?.trim()
    if (!name) throw new Error('请填写患者姓名')
    const slotId = payload.slotId?.trim()
    if (!slotId) throw new Error('请选择目标预约时段')
    const slot = this.schedule.findSlot(slotId)
    if (!slot) throw new Error(`未找到时段：${slotId}`)
    if (slot.canNum - slot.reservedNum <= 0) throw new Error('所选时段号源已满')
    if (!this.schedule.reserve(slotId, 'APPOINTMENT_CENTER')) {
      throw new Error('该时段已被其他渠道锁定或停用，无法插入')
    }
    const apptCode = `APPT-${++this.seq}`
    const source = payload.patientType?.trim() || '门诊'
    const itemName = payload.item?.trim() || '待开检查（中心预占）'
    const slotText = `${slot.date} ${slot.startTime}-${slot.endTime}`
    const record: CenterBookingRecord = {
      apptCode,
      patientName: name,
      patientId: payload.patientId?.trim() || '',
      patientType: source,
      item: itemName,
      groupCode: slot.groupCode,
      apptSlot: slotText,
    }
    this.centerBookings.unshift(record)
    const roomName = this.schedule.findGroup(slot.groupCode)?.groupName ?? '预约中心预占'
    this.triageTickets.push({
      id: `TRG-${++this.triageSeq}`,
      queueNo: '—',
      patientName: record.patientName,
      patientType: source,
      item: itemName,
      groupCode: slot.groupCode,
      roomName,
      apptCode,
      apptSlot: slotText,
      checkinTime: '',
      arrivalSeq: 0,
      queueRank: 0,
      priority: 'NORMAL',
      status: 'PENDING_CHECKIN',
    })
    return record
  }

  getBlacklistStatus(patientId: string): { active: boolean; reason: string; autoReleaseAt: string } {
    const rec = this.blacklistRecords.find((r) => r.patientId === patientId && r.status === 'ACTIVE')
    return rec
      ? { active: true, reason: rec.reason, autoReleaseAt: rec.autoReleaseAt }
      : { active: false, reason: '', autoReleaseAt: '' }
  }

  registerExternalTriageTicket(ticket: {
    apptCode: string
    patientName: string
    patientType: string
    item: string
    groupCode: string
    roomName: string
    apptSlot: string
    priority?: string
  }) {
    this.triageTickets.push({
      id: `TRG-${++this.triageSeq}`,
      queueNo: '—',
      patientName: ticket.patientName,
      patientType: ticket.patientType,
      item: ticket.item,
      groupCode: ticket.groupCode,
      roomName: ticket.roomName,
      apptCode: ticket.apptCode,
      apptSlot: ticket.apptSlot,
      checkinTime: '',
      arrivalSeq: 0,
      queueRank: 0,
      priority: ticket.priority === 'URGENT' ? 'URGENT' : 'NORMAL',
      status: 'PENDING_CHECKIN',
    })
  }

  removeExternalTriageTicket(apptCode: string) {
    this.triageTickets = this.triageTickets.filter((t) => !(t.apptCode === apptCode && t.status === 'PENDING_CHECKIN'))
  }
}
