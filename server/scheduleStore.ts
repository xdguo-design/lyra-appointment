export interface Period {
  name: string
  start: string // HH:mm
  end: string   // HH:mm
}

export interface ChannelControl {
  bookable: boolean
  centerBookable: boolean
  doctorBookable: boolean
  selfBookable: boolean
  bookableDays: number
  delayMinutes: number
  releaseMinutes: number
}

export interface GroupItem {
  itemCode: string
  itemName: string
  positionCode: string
  positionName: string
  methodCode: string
  methodName: string
  seatNum: number
  enabled: boolean
}

export interface Notice {
  noticeCode: string
  noticeContent: string
  enabled: boolean
}

export interface DeptScope {
  channel: 'OPD' | 'IPD'
  mode: 'WHITELIST' | 'BLACKLIST'
  deptCodes: string[]
}

export interface ServiceGroup {
  groupCode: string
  groupName: string
  execOrg: string
  execWorkgroupCode: string | null
  deviceType: string | null
  address: string | null
  appointType: 'TIMESLOT' | 'REALTIME'
  appointMode: 'APPLY' | 'ITEM' | 'POSITION' | 'METHOD'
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
  periods: Period[]
  enabled: boolean
  autoEnabled: boolean
  autoSource: 'TEMPLATE' | 'LAST_WEEK'
  autoLeadDays: number
  matchRule: 'pass' | 'veto'
  matchPriority: number
  opd: ChannelControl
  ipd: ChannelControl
  chk: ChannelControl
}

export interface ScheduleSlot {
  slotCode: string
  groupCode: string
  date: string
  startTime: string
  endTime: string
  canNum: number
  reservedNum: number
  reservedFlag: boolean
  slotStatus: 'OPEN' | 'SUSPENDED'
  lockedBy: string | null
}

export interface ClosedDay {
  groupCode: string
  closedDate: string
  reason: string | null
}

export interface HolidayRecord {
  groupCode: string
  date: string
  holiday: 'HOLIDAY' | 'MAKEUP_WORK'
  reason: string
}

export interface DeviceType {
  typeCode: string
  typeName: string
  enabled: boolean
  sortNo: number
}

export interface DictEntry {
  deviceCode: string
  code: string
  name: string
  enabled: boolean
  sortNo: number
}

export interface ExecWorkgroup {
  workgroupCode: string
  workgroupName: string
  sourceDeptCode: string | null
  sourceDeptName: string | null
}

export interface StaffDirectoryRow {
  staffCode: string
  displayName: string | null
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

export function formatDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function todayStr(): string {
  return formatDate(new Date())
}

export function parseDate(text: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw new Error(`日期格式应为 yyyy-MM-dd：${text}`)
  }
  const [y, m, d] = text.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    throw new Error(`无效日期：${text}`)
  }
  return dt
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime())
  copy.setDate(copy.getDate() + days)
  return copy
}

export function daysBetween(a: Date, b: Date): number {
  const msPerDay = 24 * 60 * 60 * 1000
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())
  return Math.round((utcB - utcA) / msPerDay)
}

export function weekdayLabel(date: Date): string {
  return WEEKDAYS[date.getDay()]
}

export function isWeekend(date: Date): boolean {
  const day = date.getDay()
  return day === 0 || day === 6
}

export function timeToMinutes(hhmm: string): number {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim())
  if (!m) throw new Error(`时间格式应为 HH:mm：${hhmm}`)
  const h = Number(m[1])
  const min = Number(m[2])
  if (h < 0 || h > 23 || min < 0 || min > 59) {
    throw new Error(`时间格式应为 HH:mm：${hhmm}`)
  }
  return h * 60 + min
}

export function minutesToTime(total: number): string {
  const h = Math.floor(total / 60)
  const m = total % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function decodePeriods(defs: string | null | undefined): Period[] {
  if (!defs || !defs.trim()) return []
  const periods: Period[] = []
  for (const chunk of defs.split(';')) {
    const item = chunk.trim()
    if (!item) continue
    let name = ''
    let windowText = item
    const bar = item.indexOf('|')
    if (bar >= 0) {
      name = item.slice(0, bar).trim()
      windowText = item.slice(bar + 1).trim()
    }
    const dash = windowText.indexOf('-')
    if (dash <= 0 || dash === windowText.length - 1) continue
    try {
      const start = minutesToTime(timeToMinutes(windowText.slice(0, dash).trim()))
      const end = minutesToTime(timeToMinutes(windowText.slice(dash + 1).trim()))
      periods.push({ name, start, end })
    } catch {
      // ignore invalid segment
    }
  }
  periods.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start))
  return periods
}

export function parsePeriodsStrict(defs: string | null | undefined): Period[] {
  if (!defs || !defs.trim()) return []
  const periods: Period[] = []
  for (const chunk of defs.split(';')) {
    const item = chunk.trim()
    if (!item) continue
    let name = ''
    let windowText = item
    const bar = item.indexOf('|')
    if (bar >= 0) {
      name = item.slice(0, bar).trim()
      windowText = item.slice(bar + 1).trim()
    }
    const dash = windowText.indexOf('-')
    if (dash <= 0 || dash === windowText.length - 1) {
      throw new Error(`出诊时段格式应为 名称|HH:mm-HH:mm：${item}`)
    }
    const startMin = timeToMinutes(windowText.slice(0, dash).trim())
    const endMin = timeToMinutes(windowText.slice(dash + 1).trim())
    if (startMin >= endMin) {
      throw new Error(`出诊时段开始必须早于结束：${windowText}`)
    }
    periods.push({ name, start: minutesToTime(startMin), end: minutesToTime(endMin) })
  }
  let prevEnd: number | null = null
  for (const p of periods) {
    const s = timeToMinutes(p.start)
    if (prevEnd !== null && prevEnd >= s) {
      throw new Error(`出诊时段需按时间先后排列且不能重叠，请检查 ${p.start}-${p.end}`)
    }
    prevEnd = timeToMinutes(p.end)
  }
  return periods
}

export function encodePeriods(periods: Period[]): string | null {
  if (!periods.length) return null
  return periods
    .map((p) => {
      const cleanName = p.name.replace(/[|;]/g, '').trim()
      return cleanName ? `${cleanName}|${p.start}-${p.end}` : `${p.start}-${p.end}`
    })
    .join(';')
}

function defaultChannel(partial?: Partial<ChannelControl>): ChannelControl {
  return {
    bookable: false,
    centerBookable: false,
    doctorBookable: false,
    selfBookable: false,
    bookableDays: 7,
    delayMinutes: 0,
    releaseMinutes: 0,
    ...partial,
  }
}

export class MedtechScheduleStore {
  private deviceTypes = new Map<string, DeviceType>()
  private positions = new Map<string, DictEntry>() // key: `${deviceCode}::${code}`
  private methods = new Map<string, DictEntry>()   // key: `${deviceCode}::${code}`
  private groups = new Map<string, ServiceGroup>()
  private groupItems = new Map<string, Map<string, GroupItem>>()
  private groupNotices = new Map<string, Map<string, Notice>>()
  private groupStaff = new Map<string, Set<string>>()
  private groupDeptScopes = new Map<string, Map<'OPD' | 'IPD', DeptScope>>()
  private closedDays = new Map<string, ClosedDay>() // key: `${groupCode}::${closedDate}`
  private holidays = new Map<string, HolidayRecord>() // key: `${groupCode}::${date}`
  private slots = new Map<string, ScheduleSlot>() // key: slotCode
  private execWorkgroups = new Map<string, ExecWorkgroup>()
  private staffDir = new Map<string, StaffDirectoryRow>()

  constructor() {
    this.seedInitialData()
  }

  private seedInitialData() {
    // Seed device types (matching backend/src/main/resources/data.sql)
    const initialTypes: DeviceType[] = [
      { typeCode: '1', typeName: '螺旋CT', enabled: true, sortNo: 1 },
      { typeCode: '2', typeName: '磁共振', enabled: true, sortNo: 2 },
      { typeCode: '4', typeName: '普通放射', enabled: true, sortNo: 4 },
      { typeCode: '8', typeName: '核医学', enabled: true, sortNo: 8 },
      { typeCode: '16', typeName: '彩色超声', enabled: true, sortNo: 16 },
      { typeCode: '32', typeName: '内窥镜', enabled: true, sortNo: 32 },
      { typeCode: '41', typeName: '乳腺钼靶', enabled: true, sortNo: 41 },
      { typeCode: '128', typeName: '介入', enabled: true, sortNo: 128 },
    ]
    for (const t of initialTypes) this.deviceTypes.set(t.typeCode, t)

    // Seed positions
    const initialPositions: DictEntry[] = [
      { deviceCode: '1', code: 'POS-ABDOMEN', name: '腹部', enabled: true, sortNo: 1 },
      { deviceCode: '1', code: 'POS-CHEST', name: '胸部', enabled: true, sortNo: 2 },
      { deviceCode: '1', code: 'POS-HEAD', name: '头部', enabled: true, sortNo: 3 },
    ]
    for (const p of initialPositions) this.positions.set(`${p.deviceCode}::${p.code}`, p)

    // Seed methods
    const initialMethods: DictEntry[] = [
      { deviceCode: '1', code: 'MTH-ENHANCED', name: '增强', enabled: true, sortNo: 1 },
      { deviceCode: '1', code: 'MTH-PLAIN', name: '平扫', enabled: true, sortNo: 2 },
    ]
    for (const m of initialMethods) this.methods.set(`${m.deviceCode}::${m.code}`, m)

    // Seed service groups
    const initialGroups: ServiceGroup[] = [
      {
        groupCode: 'MT-SG-CT',
        groupName: 'CT 检查预约',
        execOrg: '放射科',
        execWorkgroupCode: 'WG-MEDTECH-CT',
        deviceType: '1',
        address: '医技楼 1 层 CT 候诊区',
        appointType: 'TIMESLOT',
        appointMode: 'POSITION',
        seatNum: 1,
        appointDays: 14,
        delayAppointMinutes: 60,
        slotMinutes: 30,
        slotCapacity: 4,
        workStart: '08:00',
        workEnd: '17:00',
        restStart: '12:00',
        restEnd: '13:30',
        periodDefs: null,
        periods: [],
        enabled: true,
        autoEnabled: false,
        autoSource: 'TEMPLATE',
        autoLeadDays: 14,
        matchRule: 'pass',
        matchPriority: 1,
        opd: defaultChannel({ bookable: true, centerBookable: true, doctorBookable: true, selfBookable: false }),
        ipd: defaultChannel({ bookable: true, centerBookable: true, doctorBookable: true, selfBookable: false }),
        chk: defaultChannel(),
      },
      {
        groupCode: 'MT-SG-ECG',
        groupName: '心电检查预约',
        execOrg: '功能科',
        execWorkgroupCode: null,
        deviceType: null,
        address: '门诊楼 2 层功能检查区',
        appointType: 'REALTIME',
        appointMode: 'APPLY',
        seatNum: 1,
        appointDays: 3,
        delayAppointMinutes: 15,
        slotMinutes: 30,
        slotCapacity: 0,
        workStart: '08:00',
        workEnd: '17:00',
        restStart: '12:00',
        restEnd: '13:30',
        periodDefs: null,
        periods: [],
        enabled: true,
        autoEnabled: false,
        autoSource: 'TEMPLATE',
        autoLeadDays: 3,
        matchRule: 'pass',
        matchPriority: 0,
        opd: defaultChannel({ bookable: true, centerBookable: true, doctorBookable: true, selfBookable: false }),
        ipd: defaultChannel({ bookable: true, centerBookable: true, doctorBookable: true, selfBookable: false }),
        chk: defaultChannel(),
      },
      {
        groupCode: 'MT-SG-LAB',
        groupName: '检验采血预约',
        execOrg: '检验科',
        execWorkgroupCode: null,
        deviceType: null,
        address: '门诊楼 1 层采血中心',
        appointType: 'TIMESLOT',
        appointMode: 'ITEM',
        seatNum: 1,
        appointDays: 7,
        delayAppointMinutes: 0,
        slotMinutes: 15,
        slotCapacity: 6,
        workStart: '07:30',
        workEnd: '11:30',
        restStart: null,
        restEnd: null,
        periodDefs: null,
        periods: [],
        enabled: true,
        autoEnabled: false,
        autoSource: 'TEMPLATE',
        autoLeadDays: 7,
        matchRule: 'pass',
        matchPriority: 1,
        opd: defaultChannel({ bookable: true, centerBookable: true, doctorBookable: true, selfBookable: false }),
        ipd: defaultChannel({ bookable: true, centerBookable: true, doctorBookable: true, selfBookable: false }),
        chk: defaultChannel(),
      },
      {
        groupCode: 'MT-SG-US',
        groupName: '超声检查预约',
        execOrg: '超声科',
        execWorkgroupCode: 'WG-MEDTECH-US',
        deviceType: '16',
        address: '医技楼 2 层超声医学科',
        appointType: 'TIMESLOT',
        appointMode: 'ITEM',
        seatNum: 1,
        appointDays: 7,
        delayAppointMinutes: 30,
        slotMinutes: 20,
        slotCapacity: 3,
        workStart: '08:00',
        workEnd: '16:00',
        restStart: '12:00',
        restEnd: '13:30',
        periodDefs: null,
        periods: [],
        enabled: true,
        autoEnabled: false,
        autoSource: 'TEMPLATE',
        autoLeadDays: 7,
        matchRule: 'pass',
        matchPriority: 1,
        opd: defaultChannel({ bookable: true, centerBookable: true, doctorBookable: true, selfBookable: false }),
        ipd: defaultChannel({ bookable: true, centerBookable: true, doctorBookable: true, selfBookable: false }),
        chk: defaultChannel(),
      },
    ]
    for (const g of initialGroups) this.groups.set(g.groupCode, g)

    // Seed group items
    this.saveItem('MT-SG-CT', { itemCode: 'ITEM-CT-CHEST', itemName: '胸部CT平扫', positionCode: 'POS-CHEST', positionName: '胸部', methodCode: 'MTH-PLAIN', methodName: '平扫', seatNum: 1, enabled: true })
    this.saveItem('MT-SG-LAB', { itemCode: 'ITEM-ELYTE', itemName: '电解质四项', positionCode: '', positionName: '', methodCode: '', methodName: '', seatNum: 1, enabled: true })
    this.saveItem('MT-SG-LAB', { itemCode: 'ITEM-LIVER', itemName: '肝功能', positionCode: '', positionName: '', methodCode: '', methodName: '', seatNum: 1, enabled: true })
    this.saveItem('MT-SG-LAB', { itemCode: 'ITEM-URINE', itemName: '尿常规', positionCode: '', positionName: '', methodCode: '', methodName: '', seatNum: 1, enabled: true })

    // Seed notices
    this.saveNotice('MT-SG-CT', { noticeCode: 'NTC-CT-01', noticeContent: '增强CT检查前需禁食 4 小时，请携带肾功能化验单及既往影像资料。', enabled: true })
    this.saveNotice('MT-SG-US', { noticeCode: 'NTC-US-01', noticeContent: '肝胆胰脾超声需空腹 8 小时以上；泌尿系/妇科超声请提前憋尿。', enabled: true })

    // Seed exec workgroups
    const initialWgs: ExecWorkgroup[] = [
      { workgroupCode: 'WG-MEDTECH-CT', workgroupName: 'CT技师组', sourceDeptCode: 'DEPT-RAD', sourceDeptName: '医学影像科' },
      { workgroupCode: 'WG-MEDTECH-MR', workgroupName: '核磁技师组', sourceDeptCode: 'DEPT-RAD', sourceDeptName: '医学影像科' },
      { workgroupCode: 'WG-MEDTECH-US', workgroupName: '超声技师组', sourceDeptCode: 'DEPT-US', sourceDeptName: '超声医学科' },
    ]
    for (const w of initialWgs) this.execWorkgroups.set(w.workgroupCode, w)

    // Seed staff directory
    const initialStaff: StaffDirectoryRow[] = [
      { staffCode: 'tech.zhang', displayName: '张技师' },
      { staffCode: 'tech.li', displayName: '李技师' },
      { staffCode: 'tech.wang', displayName: '王技师' },
      { staffCode: 'nurse.zhao', displayName: '赵护士长' },
    ]
    for (const s of initialStaff) this.staffDir.set(s.staffCode, s)

    this.replaceStaff('MT-SG-CT', ['tech.zhang', 'tech.li'])
    this.replaceStaff('MT-SG-US', ['tech.wang'])
  }

  // ---- Service Groups ----
  listGroups(): ServiceGroup[] {
    return Array.from(this.groups.values()).sort((a, b) => a.groupCode.localeCompare(b.groupCode))
  }

  findGroup(groupCode: string): ServiceGroup | undefined {
    return this.groups.get(groupCode)
  }

  requireGroup(groupCode: string): ServiceGroup {
    const g = this.groups.get(groupCode)
    if (!g) throw new Error(`服务组不存在：${groupCode}`)
    return g
  }

  saveGroup(group: ServiceGroup): void {
    this.groups.set(group.groupCode, group)
  }

  // ---- Items / Notices / Staff / Dept Scopes ----
  listItems(groupCode: string): GroupItem[] {
    const map = this.groupItems.get(groupCode)
    if (!map) return []
    return Array.from(map.values()).sort((a, b) => a.itemCode.localeCompare(b.itemCode))
  }

  replaceItems(groupCode: string, items: GroupItem[]): void {
    const map = new Map<string, GroupItem>()
    for (const item of items) map.set(item.itemCode, item)
    this.groupItems.set(groupCode, map)
  }

  saveItem(groupCode: string, item: GroupItem): void {
    let map = this.groupItems.get(groupCode)
    if (!map) {
      map = new Map()
      this.groupItems.set(groupCode, map)
    }
    map.set(item.itemCode, item)
  }

  deleteItem(groupCode: string, itemCode: string): boolean {
    return this.groupItems.get(groupCode)?.delete(itemCode) ?? false
  }

  listNotices(groupCode: string): Notice[] {
    const map = this.groupNotices.get(groupCode)
    if (!map) return []
    return Array.from(map.values()).sort((a, b) => a.noticeCode.localeCompare(b.noticeCode))
  }

  saveNotice(groupCode: string, notice: Notice): void {
    let map = this.groupNotices.get(groupCode)
    if (!map) {
      map = new Map()
      this.groupNotices.set(groupCode, map)
    }
    map.set(notice.noticeCode, notice)
  }

  deleteNotice(groupCode: string, noticeCode: string): boolean {
    return this.groupNotices.get(groupCode)?.delete(noticeCode) ?? false
  }

  listStaff(groupCode: string): StaffDirectoryRow[] {
    const set = this.groupStaff.get(groupCode)
    if (!set) return []
    return Array.from(set)
      .sort()
      .map((staffCode) => ({
        staffCode,
        displayName: this.staffDir.get(staffCode)?.displayName ?? null,
      }))
  }

  staffDirectory(): StaffDirectoryRow[] {
    return Array.from(this.staffDir.values()).sort((a, b) => a.staffCode.localeCompare(b.staffCode))
  }

  replaceStaff(groupCode: string, staffCodes: string[]): void {
    this.groupStaff.set(groupCode, new Set(staffCodes))
  }

  getDeptScope(groupCode: string, channel: 'OPD' | 'IPD'): DeptScope {
    const existing = this.groupDeptScopes.get(groupCode)?.get(channel)
    if (existing) return { channel, mode: existing.mode, deptCodes: [...existing.deptCodes] }
    return { channel, mode: 'WHITELIST', deptCodes: [] }
  }

  replaceDeptScope(groupCode: string, channel: 'OPD' | 'IPD', mode: 'WHITELIST' | 'BLACKLIST', deptCodes: string[]): void {
    let map = this.groupDeptScopes.get(groupCode)
    if (!map) {
      map = new Map()
      this.groupDeptScopes.set(groupCode, map)
    }
    map.set(channel, { channel, mode, deptCodes: [...deptCodes] })
  }

  // ---- Slots ----
  private slotCodeOf(groupCode: string, dateStr: string, startTime: string): string {
    return `${groupCode}-${dateStr.replace(/-/g, '')}-${startTime.replace(':', '')}`
  }

  private inRest(group: ServiceGroup, startMin: number, endMin: number): boolean {
    if (!group.restStart || !group.restEnd) return false
    const rs = timeToMinutes(group.restStart)
    const re = timeToMinutes(group.restEnd)
    return startMin < re && rs < endMin
  }

  private appendSlots(out: ScheduleSlot[], group: ServiceGroup, dateStr: string, from: string, to: string, step: number) {
    let cursor = timeToMinutes(from)
    const endLimit = timeToMinutes(to)
    while (cursor + step <= endLimit) {
      const next = cursor + step
      if (!this.inRest(group, cursor, next)) {
        const startTime = minutesToTime(cursor)
        const endTime = minutesToTime(next)
        const capacity = group.appointType === 'TIMESLOT' ? Math.max(group.slotCapacity, 0) : 1
        out.push({
          slotCode: this.slotCodeOf(group.groupCode, dateStr, startTime),
          groupCode: group.groupCode,
          date: dateStr,
          startTime,
          endTime,
          canNum: capacity,
          reservedNum: 0,
          reservedFlag: false,
          slotStatus: 'OPEN',
          lockedBy: null,
        })
      }
      cursor = next
    }
  }

  private planSlots(group: ServiceGroup, dateStr: string): ScheduleSlot[] {
    const planned: ScheduleSlot[] = []
    const step = Math.max(group.slotMinutes, 5)
    if (group.periods.length > 0) {
      for (const period of group.periods) {
        this.appendSlots(planned, group, dateStr, period.start, period.end, step)
      }
    } else {
      this.appendSlots(planned, group, dateStr, group.workStart, group.workEnd, step)
    }
    return planned
  }

  hasSchedule(groupCode: string, dateStr: string): boolean {
    for (const s of this.slots.values()) {
      if (s.groupCode === groupCode && s.date === dateStr) return true
    }
    return false
  }

  ensureSchedule(group: ServiceGroup, dateStr: string): void {
    if (this.isClosed(group.groupCode, dateStr)) return
    const hol = this.holidayOf(group.groupCode, dateStr)
    if (hol && hol.holiday === 'HOLIDAY') return

    for (const slot of this.planSlots(group, dateStr)) {
      if (!this.slots.has(slot.slotCode)) {
        this.slots.set(slot.slotCode, slot)
      }
    }
  }

  findSlots(groupCode: string, dateStr: string): ScheduleSlot[] {
    const out: ScheduleSlot[] = []
    for (const s of this.slots.values()) {
      if (s.groupCode === groupCode && s.date === dateStr) out.push(s)
    }
    return out.sort((a, b) => a.startTime.localeCompare(b.startTime))
  }

  findSlot(slotCode: string): ScheduleSlot | undefined {
    return this.slots.get(slotCode)
  }

  requireSlot(slotCode: string): ScheduleSlot {
    const s = this.slots.get(slotCode)
    if (!s) throw new Error(`号源时段不存在：${slotCode}`)
    return s
  }

  reserve(slotCode: string, operator: string): boolean {
    const slot = this.slots.get(slotCode)
    if (!slot) return false
    if (slot.slotStatus !== 'OPEN') return false
    if (slot.lockedBy && slot.lockedBy !== operator) return false
    if (slot.reservedNum >= slot.canNum) return false
    slot.reservedNum += 1
    slot.reservedFlag = slot.reservedNum >= slot.canNum
    return true
  }

  release(slotCode: string): void {
    const slot = this.slots.get(slotCode)
    if (!slot) return
    slot.reservedNum = Math.max(slot.reservedNum - 1, 0)
    slot.reservedFlag = slot.reservedNum >= slot.canNum
  }

  findByWindow(groupCode: string, dateStr: string, windowText: string): ScheduleSlot | undefined {
    return this.findSlots(groupCode, dateStr).find((s) => `${s.startTime}-${s.endTime}` === windowText)
  }

  // ---- Closed Days & Holidays ----
  isClosed(groupCode: string, dateStr: string): boolean {
    return this.closedDays.has(`${groupCode}::${dateStr}`)
  }

  listClosedDays(groupCode: string): ClosedDay[] {
    return Array.from(this.closedDays.values())
      .filter((d) => d.groupCode === groupCode)
      .sort((a, b) => a.closedDate.localeCompare(b.closedDate))
  }

  closeDay(groupCode: string, dateStr: string, reason: string | null): void {
    this.closedDays.set(`${groupCode}::${dateStr}`, {
      groupCode,
      closedDate: dateStr,
      reason: reason && reason.trim() ? reason.trim() : null,
    })
  }

  reopenDay(groupCode: string, dateStr: string): void {
    this.closedDays.delete(`${groupCode}::${dateStr}`)
  }

  listHolidays(groupCode: string): HolidayRecord[] {
    return Array.from(this.holidays.values())
      .filter((h) => h.groupCode === groupCode)
      .sort((a, b) => a.date.localeCompare(b.date))
  }

  holidayOf(groupCode: string, dateStr: string): HolidayRecord | undefined {
    return this.holidays.get(`${groupCode}::${dateStr}`)
  }

  saveHoliday(groupCode: string, dateStr: string, holiday: 'HOLIDAY' | 'MAKEUP_WORK', reason: string): void {
    this.holidays.set(`${groupCode}::${dateStr}`, { groupCode, date: dateStr, holiday, reason })
  }

  removeHoliday(groupCode: string, dateStr: string): boolean {
    return this.holidays.delete(`${groupCode}::${dateStr}`)
  }

  closeDayAndSuspend(groupCode: string, dateStr: string, reason: string | null): { date: string; suspendedSlots: number } {
    this.closeDay(groupCode, dateStr, reason)
    let suspended = 0
    for (const [code, slot] of Array.from(this.slots.entries())) {
      if (slot.groupCode === groupCode && slot.date === dateStr) {
        if (slot.reservedNum > 0) {
          slot.slotStatus = 'SUSPENDED'
          suspended += 1
        } else {
          this.slots.delete(code)
        }
      }
    }
    return { date: dateStr, suspendedSlots: suspended }
  }

  updateSlotStatus(slotCode: string, status: string): 'OPEN' | 'SUSPENDED' {
    const slot = this.requireSlot(slotCode)
    const target: 'OPEN' | 'SUSPENDED' = status.toUpperCase() === 'SUSPENDED' ? 'SUSPENDED' : 'OPEN'
    slot.slotStatus = target
    return target
  }

  updateSlotCapacity(slotCode: string, canNum: number): void {
    const slot = this.requireSlot(slotCode)
    slot.canNum = canNum
    slot.reservedFlag = slot.reservedNum >= canNum
  }

  lockSlot(slotCode: string, operator: string): void {
    const slot = this.requireSlot(slotCode)
    slot.lockedBy = operator
  }

  unlockSlot(slotCode: string): void {
    const slot = this.requireSlot(slotCode)
    slot.lockedBy = null
  }

  copyLastWeekSlots(group: ServiceGroup, targetStr: string): number {
    if (this.isClosed(group.groupCode, targetStr) || this.hasSchedule(group.groupCode, targetStr)) return 0
    const hol = this.holidayOf(group.groupCode, targetStr)
    if (hol && hol.holiday === 'HOLIDAY') return 0
    const targetDate = parseDate(targetStr)
    const sourceDate = addDays(targetDate, -7)
    const sourceStr = formatDate(sourceDate)
    const sourceSlots = this.findSlots(group.groupCode, sourceStr)
    if (!sourceSlots.length) return 0
    const sourceStamp = sourceStr.replace(/-/g, '')
    const targetStamp = targetStr.replace(/-/g, '')
    for (const s of sourceSlots) {
      const code = s.slotCode.replace(sourceStamp, targetStamp)
      this.slots.set(code, {
        slotCode: code,
        groupCode: group.groupCode,
        date: targetStr,
        startTime: s.startTime,
        endTime: s.endTime,
        canNum: s.canNum,
        reservedNum: 0,
        reservedFlag: false,
        slotStatus: 'OPEN',
        lockedBy: null,
      })
    }
    return sourceSlots.length
  }

  // ---- Device Dict ----
  listDeviceTypes(): DeviceType[] {
    return Array.from(this.deviceTypes.values()).sort((a, b) => a.sortNo - b.sortNo || a.typeCode.localeCompare(b.typeCode))
  }

  findDeviceType(typeCode: string): DeviceType | undefined {
    return this.deviceTypes.get(typeCode)
  }

  saveDeviceType(typeCode: string, typeName: string, enabled?: boolean): DeviceType {
    const existing = this.deviceTypes.get(typeCode)
    const effectiveEnabled = enabled === undefined || enabled === null ? (existing ? existing.enabled : true) : Boolean(enabled)
    const parsed = Number.parseInt(typeCode, 10)
    const sortNo = existing ? existing.sortNo : (Number.isFinite(parsed) ? parsed : 0)
    const saved: DeviceType = { typeCode, typeName, enabled: effectiveEnabled, sortNo }
    this.deviceTypes.set(typeCode, saved)
    return saved
  }

  listPositions(typeCode: string): DictEntry[] {
    return Array.from(this.positions.values())
      .filter((e) => e.deviceCode === typeCode)
      .sort((a, b) => a.sortNo - b.sortNo || a.code.localeCompare(b.code))
  }

  listMethods(typeCode: string): DictEntry[] {
    return Array.from(this.methods.values())
      .filter((e) => e.deviceCode === typeCode)
      .sort((a, b) => a.sortNo - b.sortNo || a.code.localeCompare(b.code))
  }

  saveEntry(isPosition: boolean, typeCode: string, code: string, name: string, enabled?: boolean): DictEntry {
    const map = isPosition ? this.positions : this.methods
    const key = `${typeCode}::${code}`
    const existing = map.get(key)
    const effectiveEnabled = enabled === undefined || enabled === null ? (existing ? existing.enabled : true) : Boolean(enabled)
    const entry: DictEntry = {
      deviceCode: typeCode,
      code,
      name,
      enabled: effectiveEnabled,
      sortNo: existing ? existing.sortNo : 0,
    }
    map.set(key, entry)
    return entry
  }

  deleteEntry(isPosition: boolean, typeCode: string, code: string): boolean {
    const map = isPosition ? this.positions : this.methods
    return map.delete(`${typeCode}::${code}`)
  }

  // ---- Exec Workgroups & Conflicts ----
  listExecWorkgroups(): ExecWorkgroup[] {
    return Array.from(this.execWorkgroups.values()).sort((a, b) => a.workgroupCode.localeCompare(b.workgroupCode))
  }

  resolveExecDeptKey(execWorkgroupCode: string | null | undefined, execOrg?: string | null): string {
    const wgCode = execWorkgroupCode?.trim()
    if (wgCode) {
      const wg = this.execWorkgroups.get(wgCode)
      if (wg?.sourceDeptCode?.trim()) return `DEPT::${wg.sourceDeptCode.trim()}`
      return `WG::${wgCode}`
    }
    const org = execOrg?.trim()
    if (org) return `ORG::${org}`
    return ''
  }

  conflictingAppointModeGroups(
    groupCode: string,
    execWorkgroupCode: string | null | undefined,
    deviceType: string | null | undefined,
    appointMode: string,
    execOrg?: string | null,
  ): ServiceGroup[] {
    const dev = deviceType?.trim()
    if (!dev) return []
    const deptKey = this.resolveExecDeptKey(execWorkgroupCode, execOrg)
    return this.listGroups().filter((g) => {
      if (g.groupCode === groupCode) return false
      if (g.deviceType?.trim() !== dev) return false
      if (g.appointMode === appointMode) return false
      if (deptKey) {
        return this.resolveExecDeptKey(g.execWorkgroupCode, g.execOrg) === deptKey
      }
      return true
    })
  }

  conflictingScheduleGroups(
    groupCode: string,
    workgroupCode: string | null,
    appointType: string,
    appointMode: string,
    deviceType?: string | null,
  ): { groupCode: string; groupName: string; difference: string }[] {
    if (!workgroupCode || !workgroupCode.trim()) return []
    const self = this.findGroup(groupCode)
    const dev = deviceType?.trim() || self?.deviceType?.trim() || ''
    const conflicts: { groupCode: string; groupName: string; difference: string }[] = []
    for (const other of this.listGroups()) {
      if (other.groupCode === groupCode) continue
      if (other.execWorkgroupCode !== workgroupCode) continue
      let diff: string | null = null
      if (appointType !== other.appointType) diff = '占位方式'
      else if (dev && other.deviceType?.trim() === dev && appointMode !== other.appointMode) diff = '同设备占位类型'
      else if (self && self.appointDays !== other.appointDays) diff = '可约天数'
      else if (self && self.slotMinutes !== other.slotMinutes) diff = '时段长度'
      else if (self && (self.workStart !== other.workStart || self.workEnd !== other.workEnd)) diff = '上下班时间'
      else if (self && (self.restStart !== other.restStart || self.restEnd !== other.restEnd)) diff = '午休时间'
      if (diff) {
        conflicts.push({ groupCode: other.groupCode, groupName: other.groupName, difference: diff })
      }
    }
    return conflicts
  }

  holidaySuggestions(groupCode: string, start: Date, end: Date) {
    const registered = this.listHolidays(groupCode)
    const byDate = new Map(registered.map((h) => [h.date, h]))
    const holidayDates = registered
      .filter((h) => h.holiday === 'HOLIDAY')
      .map((h) => parseDate(h.date))
      .sort((a, b) => a.getTime() - b.getTime())

    const warnings: { date: string; weekday: string; type: 'HOLIDAY_NEIGHBOUR' | 'MAKEUP_ISOLATED'; message: string }[] = []

    for (const hd of holidayDates) {
      for (const neighbour of [addDays(hd, -1), addDays(hd, 1)]) {
        if (neighbour < start || neighbour > end) continue
        const nStr = formatDate(neighbour)
        if (byDate.has(nStr) || isWeekend(neighbour)) continue
        const wd = weekdayLabel(neighbour)
        warnings.push({
          date: nStr,
          weekday: wd,
          type: 'HOLIDAY_NEIGHBOUR',
          message: `${nStr}（${wd}）与已登记的 ${formatDate(hd)} 假期相邻，如国务院通知连休，请补充登记为法定节假日。`,
        })
      }
    }

    for (const h of registered) {
      if (h.holiday !== 'MAKEUP_WORK') continue
      const makeup = parseDate(h.date)
      const nearHoliday = holidayDates.some((hd) => Math.abs(daysBetween(hd, makeup)) <= 7)
      if (nearHoliday) continue
      const wd = weekdayLabel(makeup)
      warnings.push({
        date: h.date,
        weekday: wd,
        type: 'MAKEUP_ISOLATED',
        message: `${h.date}（${wd}）登记为串休上班，但附近没有法定节假日。串休只指国务院公布的调休上班日，普通周末出诊不需要登记串休。`,
      })
    }

    warnings.sort((a, b) => a.date.localeCompare(b.date))
    return warnings
  }

  upcomingDates(): string[] {
    const base = new Date()
    return Array.from({ length: 7 }, (_, i) => formatDate(addDays(base, i)))
  }

  // ---- Serialization Helpers ----
  modeLabel(mode: string): string {
    switch (mode) {
      case 'APPLY': return '申请单'
      case 'ITEM': return '项目'
      case 'POSITION': return '部位'
      case 'METHOD': return '方法'
      default: return mode
    }
  }

  groupRow(group: ServiceGroup, today = todayStr()) {
    const items = this.listItems(group.groupCode)
    const notices = this.listNotices(group.groupCode)
    const staff = this.listStaff(group.groupCode)
    const todaySlots = this.findSlots(group.groupCode, today)
    const isQuantity = group.appointType === 'TIMESLOT'

    return {
      // Compat fields for appointment pages
      code: group.groupCode,
      name: group.groupName,
      poolType: isQuantity ? '数量池' : '占位池',
      capacity: group.slotCapacity,
      cutoffMin: group.delayAppointMinutes,
      // Standard schedule/maintenance fields
      groupCode: group.groupCode,
      groupName: group.groupName,
      execOrg: group.execOrg,
      execWorkgroupCode: group.execWorkgroupCode,
      deviceType: group.deviceType,
      address: group.address,
      appointType: group.appointType,
      appointTypeLabel: isQuantity ? '时段（数量池）' : '时长（占位池）',
      poolLabel: isQuantity ? '数量池' : '占位池',
      appointMode: group.appointMode,
      appointModeLabel: this.modeLabel(group.appointMode),
      seatNum: group.seatNum,
      appointDays: group.appointDays,
      delayAppointMinutes: group.delayAppointMinutes,
      slotMinutes: group.slotMinutes,
      slotCapacity: group.slotCapacity,
      workStart: group.workStart,
      workEnd: group.workEnd,
      restStart: group.restStart,
      restEnd: group.restEnd,
      periodDefs: group.periodDefs,
      periods: group.periods.map((p) => ({
        name: p.name,
        start: p.start,
        end: p.end,
        window: `${p.start}-${p.end}`,
      })),
      workWindow: `${group.workStart}-${group.workEnd}`,
      restWindow: group.restStart && group.restEnd ? `${group.restStart}-${group.restEnd}` : '',
      enabled: group.enabled,
      autoEnabled: group.autoEnabled,
      autoSource: group.autoSource,
      autoSourceLabel: group.autoSource === 'LAST_WEEK' ? '按上周同期' : '使用服务组模板',
      autoLeadDays: group.autoLeadDays,
      itemCount: items.length,
      noticeCount: notices.length,
      staffCount: staff.length,
      itemNames: items.map((i) => i.itemName).join('、'),
      matchRule: group.matchRule,
      matchPriority: group.matchPriority,
      // OPD channel
      opdBookable: group.opd.bookable,
      opdCenterBookable: group.opd.centerBookable,
      opdDoctorBookable: group.opd.doctorBookable,
      opdSelfBookable: group.opd.selfBookable,
      opdBookableDays: group.opd.bookableDays,
      opdDelayMinutes: group.opd.delayMinutes,
      opdReleaseMinutes: group.opd.releaseMinutes,
      // IPD channel
      ipdBookable: group.ipd.bookable,
      ipdCenterBookable: group.ipd.centerBookable,
      ipdClinicalBookable: group.ipd.doctorBookable,
      ipdSelfBookable: group.ipd.selfBookable,
      ipdBookableDays: group.ipd.bookableDays,
      ipdDelayMinutes: group.ipd.delayMinutes,
      ipdReleaseMinutes: group.ipd.releaseMinutes,
      // CHK channel
      chkBookable: group.chk.bookable,
      chkCenterBookable: group.chk.centerBookable,
      chkSelfBookable: group.chk.selfBookable,
      chkBookableDays: group.chk.bookableDays,
      chkDelayMinutes: group.chk.delayMinutes,
      chkReleaseMinutes: group.chk.releaseMinutes,
      // Today summary
      todaySlots: todaySlots.length,
      todayCapacity: todaySlots.reduce((sum, s) => sum + s.canNum, 0),
      todayBooked: todaySlots.reduce((sum, s) => sum + s.reservedNum, 0),
      closedDates: this.listClosedDays(group.groupCode).map((d) => d.closedDate),
    }
  }

  slotRow(group: ServiceGroup | undefined, slot: ScheduleSlot) {
    const locked = Boolean(slot.lockedBy && slot.lockedBy.trim())
    const open = slot.slotStatus !== 'SUSPENDED'
    const remain = Math.max(slot.canNum - slot.reservedNum, 0)
    return {
      // Compat fields for appointment pages
      id: slot.slotCode,
      groupCode: slot.groupCode,
      date: slot.date,
      time: `${slot.startTime}-${slot.endTime}`,
      remain,
      total: slot.canNum,
      locked,
      // Schedule fields
      slotCode: slot.slotCode,
      startTime: slot.startTime,
      endTime: slot.endTime,
      canNum: slot.canNum,
      reservedNum: slot.reservedNum,
      remaining: remain,
      reservedFlag: slot.reservedFlag,
      slotStatus: slot.slotStatus,
      open,
      lockedBy: slot.lockedBy,
      quantityPool: group ? group.appointType === 'TIMESLOT' : true,
      statusText: locked ? '已锁定' : open ? '可约' : '已停用',
    }
  }
}
