import { addDays, formatDate, todayStr, weekdayLabel } from './scheduleStore'

export type BoardScope = 'CENTER' | 'OPD' | 'IPD'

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
  deviceType?: string
  deviceTypeName?: string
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

export interface BoardSlot {
  id: string
  groupId: string
  date: string
  time: string
  period: 'AM' | 'PM'
  type: 'TIMESLOT' | 'REALTIME'
  cap: number
  remain: number
  available: boolean
  remainText: string
}

export interface BoardWeekDay {
  date: string
  label: string
  week: string
  availCount: number
  fitCount: number
  totalSlots: number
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

export interface BoardIntegrationHooks {
  onBook?: (ticket: {
    apptCode: string
    patientName: string
    patientType: string
    item: string
    groupCode: string
    roomName: string
    apptSlot: string
    priority?: string
  }) => void
  onCancel?: (apptCode: string) => void
  checkBlacklist?: (patientId: string) => { active: boolean; reason: string; autoReleaseAt: string }
}

const TIME_TEMPLATES: { time: string; period: 'AM' | 'PM'; cap: number }[] = [
  { time: '08:00-08:30', period: 'AM', cap: 5 },
  { time: '08:30-09:00', period: 'AM', cap: 5 },
  { time: '09:00-09:30', period: 'AM', cap: 5 },
  { time: '09:30-10:00', period: 'AM', cap: 4 },
  { time: '10:00-10:30', period: 'AM', cap: 4 },
  { time: '10:30-11:00', period: 'AM', cap: 4 },
  { time: '13:30-14:00', period: 'PM', cap: 4 },
  { time: '14:00-14:30', period: 'PM', cap: 4 },
  { time: '14:30-15:00', period: 'PM', cap: 3 },
  { time: '15:00-15:30', period: 'PM', cap: 3 },
]

const DAY_OFFSET_PROFILES: number[][] = [
  [3, 0, 4, 1, 2, 3, 4, 1, 1, 2],
  [1, 0, 1, 1, 1, 1, 1, 1, 0, 1],
  [3, 0, 2, 1, 1, 1, 1, 0, 1, 1],
  [2, 0, 2, 2, 1, 1, 2, 1, 1, 0],
  [4, 2, 5, 3, 3, 4, 4, 2, 3, 1],
  [3, 1, 3, 2, 2, 2, 3, 2, 1, 2],
  [4, 2, 4, 3, 2, 3, 3, 2, 2, 2],
]

function nowStamp(): string {
  const d = new Date()
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${todayStr()} ${hh}:${mm}:${ss}`
}

export function normalizeScope(raw?: string): BoardScope {
  const s = (raw || '').trim().toUpperCase()
  if (s === 'OPD' || s === 'IPD' || s === 'CENTER') return s
  return 'CENTER'
}

export function calcApplySeats(ag: BoardAppointGroup, apply: BoardApply, itemFilter?: string): number {
  const activeFilter = ag.appointMode === 'ITEM' ? (itemFilter || '').trim() : ''
  return apply.items.reduce((sum, it) => {
    if (activeFilter && it.itemCode !== activeFilter) return sum
    return sum + Math.max(1, it.seatNum || 1)
  }, 0)
}

export function slotSatisfies(slots: BoardSlot[], idx: number, seatsNeeded: number): boolean {
  const s = slots[idx]
  if (!s || !s.available) return false
  if (seatsNeeded <= 1) return true
  if (s.type === 'TIMESLOT') return s.remain >= seatsNeeded
  for (let k = 0; k < seatsNeeded; k++) {
    if (!slots[idx + k] || !slots[idx + k].available) return false
  }
  return true
}

export class PatientAppointBoardStore {
  private patients: BoardPatient[] = []
  private slotCache = new Map<string, BoardSlot[]>()
  private resultSeq = 200
  private batchSeq = 500
  private baseDateStr: string

  constructor(private readonly hooks?: BoardIntegrationHooks) {
    this.baseDateStr = todayStr()
    this.seedPatients()
    this.normalizeAndValidateDeviceModes()
  }

  private inferDeviceMeta(groupId: string): { deviceType: string; deviceTypeName: string } {
    const id = groupId.toUpperCase()
    if (id.includes('_MR')) return { deviceType: 'MR', deviceTypeName: '磁共振 (MR)' }
    if (id.includes('_CT')) return { deviceType: 'CT', deviceTypeName: '螺旋CT' }
    if (id.includes('_US')) return { deviceType: 'US', deviceTypeName: '彩色超声' }
    if (id.includes('_ECG')) return { deviceType: 'ECG', deviceTypeName: '心电设备' }
    return { deviceType: 'OTHER', deviceTypeName: '医技设备' }
  }

  private normalizeAndValidateDeviceModes() {
    const deptDeviceMode = new Map<string, { mode: 'APPLY' | 'ITEM'; groupName: string }>()
    for (const p of this.patients) {
      for (const d of p.deptGroups) {
        for (const g of d.appointGroups) {
          const meta = this.inferDeviceMeta(g.groupId)
          g.deviceType = g.deviceType || meta.deviceType
          g.deviceTypeName = g.deviceTypeName || meta.deviceTypeName
          const key = `${d.deptId}::${g.deviceType}`
          const seen = deptDeviceMode.get(key)
          if (seen && seen.mode !== g.appointMode) {
            throw new Error(
              `同执行科室（${d.deptName}）同设备（${g.deviceTypeName}）占位类型不一致：${seen.groupName}=${seen.mode}，${g.groupName}=${g.appointMode}`,
            )
          }
          if (!seen) {
            deptDeviceMode.set(key, { mode: g.appointMode, groupName: g.groupName })
          }
        }
      }
    }
  }

  private getDatesList(): { date: string; label: string; week: string; offset: number; isWeekend: boolean }[] {
    const base = new Date(`${this.baseDateStr}T00:00:00`)
    const list = []
    for (let i = 0; i < 7; i++) {
      const dt = addDays(base, i)
      const date = formatDate(dt)
      const dayOfWeek = dt.getDay()
      const suffix = i === 0 ? ' (今天)' : i === 1 ? ' (明天)' : ''
      list.push({
        date,
        label: date.slice(5),
        week: `${weekdayLabel(dt)}${suffix}`,
        offset: i,
        isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
      })
    }
    return list
  }

  private seedPatients() {
    const d0 = this.baseDateStr
    const base = new Date(`${d0}T00:00:00`)
    const dPrev = formatDate(addDays(base, -1))
    const dNext = formatDate(addDays(base, 1))
    const releaseAt = `${formatDate(addDays(base, 10))} 10:00`

    this.patients = [
      // ==================== OPD PATIENTS ====================
      {
        id: 'p1',
        externalPatientId: 'P20260001',
        name: '张明远',
        gender: '男',
        age: '48岁',
        idCard: '130208198805120319',
        cardNo: 'JZK-8802910',
        indexCard: 'MPI-202600018',
        inpatientCode: '',
        visitCode: 'OPD-20261209-881',
        visitCategory: 'OPD',
        visitType: '门诊 · 神经内科门诊',
        workgroup: '神经内科门诊',
        ward: '',
        bedNo: '',
        doctor: '张主任',
        diagnosis: '头晕待查 / 脑血管评估',
        summaryTag: '多科室/同设备合并/多方法',
        blacklisted: false,
        blacklistReason: '',
        blacklistAutoRelease: '',
        deptGroups: [
          {
            deptId: 'D_RAD',
            deptName: '放射科（医学影像中心）',
            appointGroups: [
              {
                groupId: 'AG_MR_3T',
                groupName: '3.0T 磁共振预约组',
                deviceTag: '西门子 3.0T',
                appointMode: 'APPLY',
                appointType: 'TIMESLOT',
                location: '医技楼1层 磁共振3.0T 1号机房',
                notice: '3.0T高场强检查：体内有金属植入物/起搏器者严禁进入；增强需空腹4小时。',
              },
              {
                groupId: 'AG_MR_15T',
                groupName: '1.5T / 2.0T 磁共振预约组',
                deviceTag: '常规磁共振',
                appointMode: 'APPLY',
                appointType: 'TIMESLOT',
                location: '医技楼1层 磁共振常规 2号机房',
                notice: '常规磁共振预约组：适合平扫及常规血管成像，可与同设备申请单合并预约。',
              },
              {
                groupId: 'AG_CT_ITEM',
                groupName: '螺旋CT分项目预约组',
                deviceTag: '双源CT',
                appointMode: 'ITEM',
                appointType: 'TIMESLOT',
                location: '医技楼1层 双源CT 3号机房',
                notice: '增强CT检查前请签署碘对比剂知情同意书，携带近期肾功能化验单。',
              },
            ],
            applies: [
              {
                applyNo: 'SQ20261209001',
                applyDate: d0,
                orderDept: '神经内科门诊',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '头颅MRI平扫 + MRA血管成像',
                compatibleGroups: ['AG_MR_3T', 'AG_MR_15T'],
                items: [
                  { itemCode: 'MR001', itemName: '头颅磁共振平扫', seatNum: 1 },
                  { itemCode: 'MR002', itemName: '颅脑MRA血管成像', seatNum: 1 },
                ],
              },
              {
                applyNo: 'SQ20261209002',
                applyDate: d0,
                orderDept: '肾内科门诊',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '双肾及肾上腺磁共振灌注+增强',
                compatibleGroups: ['AG_MR_3T'],
                items: [
                  { itemCode: 'MR005', itemName: '双肾磁共振灌注+增强', seatNum: 1 },
                ],
              },
              {
                applyNo: 'SQ20261209003',
                applyDate: d0,
                orderDept: '骨科门诊',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '腰椎MRI平扫（可约3.0T或1.5T）',
                compatibleGroups: ['AG_MR_3T', 'AG_MR_15T'],
                items: [
                  { itemCode: 'MR009', itemName: '腰椎磁共振平扫', seatNum: 1 },
                ],
              },
              {
                applyNo: 'SQ20261209008',
                applyDate: d0,
                orderDept: '呼吸与危重症科',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '胸部CT平扫 + 冠状动脉CTA',
                compatibleGroups: ['AG_CT_ITEM'],
                items: [
                  { itemCode: 'CT101', itemName: '胸部高分辨CT平扫', seatNum: 1 },
                  { itemCode: 'CT102', itemName: '冠状动脉CTA成像', seatNum: 2 },
                ],
              },
              {
                applyNo: 'SQ20261209011',
                applyDate: d0,
                orderDept: '胸外科门诊',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '胸部高分辨CT平扫（复查）',
                compatibleGroups: ['AG_CT_ITEM'],
                items: [
                  { itemCode: 'CT101', itemName: '胸部高分辨CT平扫', seatNum: 1 },
                ],
              },
            ],
          },
          {
            deptId: 'D_US',
            deptName: '超声医学科',
            appointGroups: [
              {
                groupId: 'AG_US_ITEM',
                groupName: '彩超分项目预约组（按项目）',
                deviceTag: '多普勒彩超',
                appointMode: 'ITEM',
                appointType: 'REALTIME',
                location: '门诊楼2层 超声医学科 6号诊室',
                notice: '肝胆胰脾彩超需空腹8小时以上；泌尿系/盆腔彩超需提前饮水憋尿。',
              },
            ],
            applies: [
              {
                applyNo: 'SQ20261209015',
                applyDate: d0,
                orderDept: '消化内科门诊',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '腹部彩超 + 心脏彩超（多项目）',
                compatibleGroups: ['AG_US_ITEM'],
                items: [
                  { itemCode: 'US201', itemName: '肝胆胰脾双肾彩超（空腹）', seatNum: 1 },
                  { itemCode: 'US202', itemName: '经胸超声心动图（心脏彩超）', seatNum: 1 },
                ],
              },
              {
                applyNo: 'SQ20261209019',
                applyDate: d0,
                orderDept: '心血管内科',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '颈动脉及心脏彩色多普勒超声',
                compatibleGroups: ['AG_US_ITEM'],
                items: [
                  { itemCode: 'US202', itemName: '经胸超声心动图（心脏彩超）', seatNum: 1 },
                  { itemCode: 'US203', itemName: '双侧颈动脉彩超', seatNum: 1 },
                ],
              },
            ],
          },
          {
            deptId: 'D_ECG',
            deptName: '心电功能科',
            appointGroups: [
              {
                groupId: 'AG_ECG_APPLY',
                groupName: '动态心电/血压预约组',
                deviceTag: 'Holter设备',
                appointMode: 'APPLY',
                appointType: 'TIMESLOT',
                location: '门诊楼3层 心电功能科 2号诊室',
                notice: '检查当日请穿宽松纯棉上衣，避免佩戴金属饰品。',
              },
            ],
            applies: [
              {
                applyNo: 'SQ20261209022',
                applyDate: dPrev,
                orderDept: '心血管内科',
                status: 'APPOINTED',
                paid: true,
                executed: false,
                title: '24小时动态心电图（Holter）',
                compatibleGroups: ['AG_ECG_APPLY'],
                items: [
                  { itemCode: 'EC01', itemName: '24小时动态心电图监测', seatNum: 1 },
                ],
              },
            ],
          },
        ],
        results: [
          {
            id: 'RES001',
            batchId: 'BAT-001',
            applyNo: 'SQ20261209022',
            deptId: 'D_ECG',
            deptName: '心电功能科',
            groupId: 'AG_ECG_APPLY',
            groupName: '动态心电/血压预约组',
            appointMode: 'APPLY',
            appointType: 'TIMESLOT',
            title: '24小时动态心电图（Holter）',
            itemsSummary: '24小时动态心电图监测',
            date: dNext,
            time: '08:30-09:00',
            location: '门诊楼3层 心电功能科 2号诊室',
            notice: '检查当日请穿宽松纯棉上衣，避免佩戴金属饰品。',
            isExtra: false,
            seatsUsed: 1,
            bookedSlotIds: [],
            createdAt: `${dPrev} 15:20:00`,
            bookedByScope: 'CENTER',
          },
        ],
      },
      {
        id: 'p4',
        externalPatientId: 'P20260002',
        name: '陈志明',
        gender: '男',
        age: '54岁',
        idCard: '320102197208141135',
        cardNo: 'JZK-8803125',
        indexCard: 'MPI-202600024',
        inpatientCode: '',
        visitCode: 'OPD-20261209-001',
        visitCategory: 'OPD',
        visitType: '门诊 · 呼吸内科门诊',
        workgroup: '呼吸内科门诊',
        ward: '',
        bedNo: '',
        doctor: '林主治',
        diagnosis: '慢性咳嗽 / 肺结节随访',
        summaryTag: '门诊含未缴费校验',
        blacklisted: false,
        blacklistReason: '',
        blacklistAutoRelease: '',
        deptGroups: [
          {
            deptId: 'D_RAD',
            deptName: '放射科（医学影像中心）',
            appointGroups: [
              {
                groupId: 'AG_CT_ITEM',
                groupName: '螺旋CT分项目预约组',
                deviceTag: '双源CT',
                appointMode: 'ITEM',
                appointType: 'TIMESLOT',
                location: '医技楼1层 双源CT 3号机房',
                notice: '肺部高分辨CT请去除上身金属饰物；增强扫描需空腹4小时。',
              },
            ],
            applies: [
              {
                applyNo: 'SQ20261209301',
                applyDate: d0,
                orderDept: '呼吸内科门诊',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '胸部高分辨CT平扫（肺结节复查）',
                compatibleGroups: ['AG_CT_ITEM'],
                items: [
                  { itemCode: 'CT101', itemName: '胸部高分辨CT平扫', seatNum: 1 },
                ],
              },
              {
                applyNo: 'SQ20261209302',
                applyDate: d0,
                orderDept: '呼吸内科门诊',
                status: 'PENDING',
                paid: false,
                executed: false,
                title: '鼻窦CT平扫（尚未缴费 · 门诊不可约）',
                compatibleGroups: ['AG_CT_ITEM'],
                items: [
                  { itemCode: 'CT109', itemName: '鼻窦CT三维重建', seatNum: 1 },
                ],
              },
            ],
          },
          {
            deptId: 'D_ECG',
            deptName: '心电功能科',
            appointGroups: [
              {
                groupId: 'AG_ECG_APPLY',
                groupName: '动态心电/血压预约组',
                deviceTag: '心电工作站',
                appointMode: 'APPLY',
                appointType: 'TIMESLOT',
                location: '门诊楼3层 心电功能科 1号诊室',
                notice: '请提前10分钟到达静坐休息后检查。',
              },
            ],
            applies: [
              {
                applyNo: 'SQ20261209305',
                applyDate: d0,
                orderDept: '呼吸内科门诊',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '常规十二导联心电图',
                compatibleGroups: ['AG_ECG_APPLY'],
                items: [
                  { itemCode: 'EC02', itemName: '常规十二导联心电图', seatNum: 1 },
                ],
              },
            ],
          },
        ],
        results: [],
      },
      {
        id: 'p5',
        externalPatientId: 'P20260003',
        name: '周建国',
        gender: '男',
        age: '67岁',
        idCard: '330106195911033417',
        cardNo: 'JZK-8805591',
        indexCard: 'MPI-202600031',
        inpatientCode: '',
        visitCode: 'OPD-20261209-003',
        visitCategory: 'OPD',
        visitType: '门诊 · 心血管内科门诊',
        workgroup: '心血管内科门诊',
        ward: '',
        bedNo: '',
        doctor: '周主任',
        diagnosis: '冠心病 心绞痛',
        summaryTag: '黑名单拦截示例',
        blacklisted: true,
        blacklistReason: '30天内累计爽约 3 次（门诊诊间禁止新建预约，可至预约中心人工核实处理）',
        blacklistAutoRelease: releaseAt,
        deptGroups: [
          {
            deptId: 'D_US',
            deptName: '超声医学科',
            appointGroups: [
              {
                groupId: 'AG_US_ITEM',
                groupName: '彩超分项目预约组（按项目）',
                deviceTag: '多普勒彩超',
                appointMode: 'ITEM',
                appointType: 'REALTIME',
                location: '门诊楼2层 超声医学科 6号诊室',
                notice: '心脏彩超检查请穿着宽松开衫衣物。',
              },
            ],
            applies: [
              {
                applyNo: 'SQ20261209401',
                applyDate: d0,
                orderDept: '心血管内科门诊',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '经胸超声心动图（心脏彩超）',
                compatibleGroups: ['AG_US_ITEM'],
                items: [
                  { itemCode: 'US202', itemName: '经胸超声心动图（心脏彩超）', seatNum: 1 },
                ],
              },
            ],
          },
        ],
        results: [],
      },

      // ==================== IPD PATIENTS ====================
      {
        id: 'p2',
        externalPatientId: 'IP20260104',
        name: '李雪梅',
        gender: '女',
        age: '35岁',
        idCard: '11010519910318224X',
        cardNo: 'JZK-7710293',
        indexCard: 'MPI-202600042',
        inpatientCode: 'ZY20260312',
        visitCode: 'IPD-20261209-102',
        visitCategory: 'IPD',
        visitType: '住院 · 妇科一病区 12床',
        workgroup: '妇科一病区',
        ward: '妇科一病区',
        bedNo: '妇科一病区 12床',
        doctor: '陈副高',
        diagnosis: '盆底功能障碍 / 乳腺结节待查',
        summaryTag: '妇科病区 · 超声+放射',
        blacklisted: false,
        blacklistReason: '',
        blacklistAutoRelease: '',
        deptGroups: [
          {
            deptId: 'D_US',
            deptName: '超声医学科',
            appointGroups: [
              {
                groupId: 'AG_US_PELVIC',
                groupName: '妇产及盆底超声预约组（按项目）',
                deviceTag: '三维彩超',
                appointMode: 'ITEM',
                appointType: 'REALTIME',
                location: '门诊楼2层 超声医学科 3号诊室',
                notice: '盆底三维超声检查前请排空大便、适度充盈膀胱。',
              },
            ],
            applies: [
              {
                applyNo: 'SQ20261209102',
                applyDate: d0,
                orderDept: '妇科一病区',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '盆底三维彩色多普勒超声 + 乳腺彩超',
                compatibleGroups: ['AG_US_PELVIC'],
                items: [
                  { itemCode: 'US301', itemName: '盆底三维彩色多普勒超声', seatNum: 1 },
                  { itemCode: 'US302', itemName: '双侧乳腺及腋窝淋巴结彩超', seatNum: 1 },
                ],
              },
            ],
          },
          {
            deptId: 'D_RAD',
            deptName: '放射科（医学影像中心）',
            appointGroups: [
              {
                groupId: 'AG_MR_BREAST',
                groupName: '3.0T 乳腺专用MRI预约组',
                deviceTag: '3.0T 磁共振',
                appointMode: 'APPLY',
                appointType: 'TIMESLOT',
                location: '医技楼1层 乳腺MRI专用机房',
                notice: '建议在月经周期第7-14天进行乳腺MRI增强检查。',
              },
            ],
            applies: [
              {
                applyNo: 'SQ20261209105',
                applyDate: d0,
                orderDept: '乳腺外科',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '乳房单侧磁共振弥散+灌注+增强',
                compatibleGroups: ['AG_MR_BREAST'],
                items: [
                  { itemCode: 'MR018', itemName: '乳房单侧磁共振弥散+灌注+增强', seatNum: 1 },
                ],
              },
            ],
          },
        ],
        results: [],
      },
      {
        id: 'p3',
        externalPatientId: 'IP20260101',
        name: '王德顺',
        gender: '男',
        age: '64岁',
        idCard: '310104196209154412',
        cardNo: 'JZK-6601189',
        indexCard: 'MPI-202600099',
        inpatientCode: 'ZY20260101',
        visitCode: 'IPD-20261209-019',
        visitCategory: 'IPD',
        visitType: '住院 · 呼吸内科一病区 12床',
        workgroup: '呼吸内科一病区',
        ward: '呼吸内科一病区',
        bedNo: '呼吸内科一病区 12床',
        doctor: '刘主任',
        diagnosis: '社区获得性肺炎（排查肺栓塞）',
        summaryTag: '呼吸病区 · 同设备多单合并',
        blacklisted: false,
        blacklistReason: '',
        blacklistAutoRelease: '',
        deptGroups: [
          {
            deptId: 'D_RAD',
            deptName: '放射科（医学影像中心）',
            appointGroups: [
              {
                groupId: 'AG_CT_ITEM',
                groupName: '螺旋CT分项目预约组',
                deviceTag: '双源CT',
                appointMode: 'ITEM',
                appointType: 'TIMESLOT',
                location: '医技楼1层 双源CT 3号机房',
                notice: '住院吸氧患者请通知病房备便携氧气袋及轮椅护送。',
              },
            ],
            applies: [
              {
                applyNo: 'SQ20261209201',
                applyDate: d0,
                orderDept: '呼吸内科一病区',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '胸部CT平扫复查',
                compatibleGroups: ['AG_CT_ITEM'],
                items: [
                  { itemCode: 'CT101', itemName: '胸部高分辨CT平扫', seatNum: 1 },
                ],
              },
              {
                applyNo: 'SQ20261209202',
                applyDate: d0,
                orderDept: '呼吸内科一病区',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '肺动脉CTA成像（排查肺栓塞）',
                compatibleGroups: ['AG_CT_ITEM'],
                items: [
                  { itemCode: 'CT105', itemName: '肺动脉CTA成像', seatNum: 1 },
                ],
              },
            ],
          },
          {
            deptId: 'D_US',
            deptName: '超声医学科',
            appointGroups: [
              {
                groupId: 'AG_US_ITEM',
                groupName: '彩超分项目预约组（按项目）',
                deviceTag: '多普勒彩超',
                appointMode: 'ITEM',
                appointType: 'REALTIME',
                location: '门诊楼2层 超声医学科 6号诊室',
                notice: '下肢深静脉彩超无需空腹，平车患者请提前通知分诊台。',
              },
            ],
            applies: [
              {
                applyNo: 'SQ20261209208',
                applyDate: d0,
                orderDept: '呼吸内科一病区',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '双下肢深静脉彩色多普勒超声',
                compatibleGroups: ['AG_US_ITEM'],
                items: [
                  { itemCode: 'US209', itemName: '双下肢深静脉彩超', seatNum: 1 },
                ],
              },
            ],
          },
        ],
        results: [],
      },
      {
        id: 'p6',
        externalPatientId: 'IP20260102',
        name: '赵桂芳',
        gender: '女',
        age: '71岁',
        idCard: '310105195506210824',
        cardNo: 'JZK-6601204',
        indexCard: 'MPI-202600105',
        inpatientCode: 'ZY20260102',
        visitCode: 'IPD-20261209-024',
        visitCategory: 'IPD',
        visitType: '住院 · 心血管内科病区 06床',
        workgroup: '心血管内科病区',
        ward: '心血管内科病区',
        bedNo: '心血管内科病区 06床',
        doctor: '周主治',
        diagnosis: '冠心病 心功能II级',
        summaryTag: '心内病区 · 彩超+CTA',
        blacklisted: false,
        blacklistReason: '',
        blacklistAutoRelease: '',
        deptGroups: [
          {
            deptId: 'D_US',
            deptName: '超声医学科',
            appointGroups: [
              {
                groupId: 'AG_US_ITEM',
                groupName: '彩超分项目预约组（按项目）',
                deviceTag: '多普勒彩超',
                appointMode: 'ITEM',
                appointType: 'REALTIME',
                location: '门诊楼2层 超声医学科 6号诊室',
                notice: '住院老年患者建议安排轮椅护送。',
              },
            ],
            applies: [
              {
                applyNo: 'SQ20261209501',
                applyDate: d0,
                orderDept: '心血管内科病区',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '经胸超声心动图（心脏彩超）',
                compatibleGroups: ['AG_US_ITEM'],
                items: [
                  { itemCode: 'US202', itemName: '经胸超声心动图（心脏彩超）', seatNum: 1 },
                ],
              },
              {
                applyNo: 'SQ20261209502',
                applyDate: d0,
                orderDept: '心血管内科病区',
                status: 'PENDING',
                paid: true,
                executed: false,
                title: '双侧颈动脉彩色多普勒超声',
                compatibleGroups: ['AG_US_ITEM'],
                items: [
                  { itemCode: 'US203', itemName: '双侧颈动脉彩超', seatNum: 1 },
                ],
              },
            ],
          },
        ],
        results: [],
      },
    ]
  }

  private resolveBlacklist(p: BoardPatient): { active: boolean; reason: string; autoReleaseAt: string } {
    const ext = this.hooks?.checkBlacklist?.(p.externalPatientId)
    if (ext?.active) return ext
    const extById = this.hooks?.checkBlacklist?.(p.id)
    if (extById?.active) return extById
    if (p.blacklisted) {
      return {
        active: true,
        reason: p.blacklistReason || '患者处于爽约黑名单中',
        autoReleaseAt: p.blacklistAutoRelease || '',
      }
    }
    return { active: false, reason: '', autoReleaseAt: '' }
  }

  private scopePatients(scope: BoardScope, workgroup?: string): BoardPatient[] {
    let list = this.patients
    if (scope === 'OPD') {
      list = list.filter((p) => p.visitCategory === 'OPD')
    } else if (scope === 'IPD') {
      list = list.filter((p) => p.visitCategory === 'IPD')
    }
    const wg = (workgroup || '').trim()
    if (wg && wg !== 'ALL') {
      const narrowed = list.filter((p) => p.workgroup === wg || p.ward === wg)
      if (narrowed.length > 0) return narrowed
    }
    return list
  }

  private buildPermissions(scope: BoardScope, blacklisted: boolean): BoardScopePermissions {
    if (scope === 'OPD') {
      return {
        scope,
        canSearchAll: false,
        canExtraBook: false,
        canCancel: true,
        canReschedule: !blacklisted,
        requiresClinicalFields: false,
        paidOnly: true,
        blacklistBlocked: blacklisted,
        scopeLabel: '仅当前接诊门诊患者 · 已缴费未执行 · 支持改约与取消',
      }
    }
    if (scope === 'IPD') {
      return {
        scope,
        canSearchAll: false,
        canExtraBook: false,
        canCancel: true,
        canReschedule: true,
        requiresClinicalFields: true,
        paidOnly: false,
        blacklistBlocked: false,
        scopeLabel: '仅本病区在院患者 · 支持临床交接参数、改约与取消',
      }
    }
    return {
      scope: 'CENTER',
      canSearchAll: true,
      canExtraBook: true,
      canCancel: true,
      canReschedule: true,
      requiresClinicalFields: false,
      paidOnly: false,
      blacklistBlocked: false,
      scopeLabel: '全院门诊/住院患者 · 支持跨院检索、加号、改约与取消',
    }
  }

  private findGroupDef(groupId: string): BoardAppointGroup | null {
    for (const p of this.patients) {
      for (const d of p.deptGroups) {
        const g = d.appointGroups.find((x) => x.groupId === groupId)
        if (g) return g
      }
    }
    return null
  }

  private getOrGenerateSlots(group: BoardAppointGroup, dateStr: string): BoardSlot[] {
    const key = `${group.groupId}::${dateStr}`
    const cached = this.slotCache.get(key)
    if (cached) return cached

    const dates = this.getDatesList()
    const meta = dates.find((d) => d.date === dateStr)
    const offset = meta?.offset ?? 0
    if (meta?.isWeekend && group.groupId === 'AG_MR_3T') {
      this.slotCache.set(key, [])
      return []
    }

    const profile = DAY_OFFSET_PROFILES[offset % DAY_OFFSET_PROFILES.length]
    const slots: BoardSlot[] = TIME_TEMPLATES.map((t, idx) => {
      const remain = profile[idx] ?? 2
      if (group.appointType === 'REALTIME') {
        const occupied = remain === 0 || (idx + offset) % 4 === 1
        return {
          id: `${group.groupId}_${dateStr}_${idx}`,
          groupId: group.groupId,
          date: dateStr,
          time: t.time,
          period: t.period,
          type: 'REALTIME',
          cap: 1,
          remain: occupied ? 0 : 1,
          available: !occupied,
          remainText: occupied ? '已被占位' : '空闲可占',
        }
      }
      return {
        id: `${group.groupId}_${dateStr}_${idx}`,
        groupId: group.groupId,
        date: dateStr,
        time: t.time,
        period: t.period,
        type: 'TIMESLOT',
        cap: t.cap,
        remain,
        available: remain > 0,
        remainText: remain > 0 ? `余 ${remain} / ${t.cap}` : '已约满',
      }
    })
    this.slotCache.set(key, slots)
    return slots
  }

  listPatients(scopeRaw?: string, workgroup?: string) {
    const scope = normalizeScope(scopeRaw)
    return this.scopePatients(scope, workgroup).map((p) => {
      let totalApplies = 0
      let pendingApplies = 0
      for (const d of p.deptGroups) {
        for (const a of d.applies) {
          totalApplies++
          if (a.status === 'PENDING') pendingApplies++
        }
      }
      const bl = this.resolveBlacklist(p)
      return {
        id: p.id,
        externalPatientId: p.externalPatientId,
        name: p.name,
        gender: p.gender,
        age: p.age,
        idCard: p.idCard,
        cardNo: p.cardNo,
        visitCategory: p.visitCategory,
        visitType: p.visitType,
        workgroup: p.workgroup,
        ward: p.ward,
        bedNo: p.bedNo,
        doctor: p.doctor,
        diagnosis: p.diagnosis,
        summaryTag: p.summaryTag,
        blacklisted: bl.active,
        totalApplies,
        pendingApplies,
      }
    })
  }

  queryBoard(params: { scope?: string; patientId?: string; cardType?: string; keyword?: string; workgroup?: string }) {
    const scope = normalizeScope(params.scope)
    const scopedPool = this.scopePatients(scope, params.workgroup)
    let patient: BoardPatient | undefined

    if (params.patientId) {
      const pid = params.patientId.trim()
      patient = scopedPool.find((p) => p.id === pid || p.externalPatientId === pid)
    }

    // Only CENTER is allowed to search arbitrarily by card/ID across patients
    if (!patient && params.keyword && scope === 'CENTER') {
      const kw = params.keyword.trim().toLowerCase()
      const ct = (params.cardType || '').toUpperCase()
      patient = scopedPool.find((p) => {
        if (ct === 'ID_CARD' && p.idCard.toLowerCase().includes(kw)) return true
        if (ct === 'VISIT_CARD' && p.cardNo.toLowerCase().includes(kw)) return true
        if (ct === 'INDEX_CARD' && p.indexCard.toLowerCase().includes(kw)) return true
        if (ct === 'INPATIENT_CODE' && p.inpatientCode.toLowerCase().includes(kw)) return true
        if (ct === 'VISIT_CODE' && p.visitCode.toLowerCase().includes(kw)) return true
        return (
          p.name.toLowerCase().includes(kw) ||
          p.idCard.toLowerCase().includes(kw) ||
          p.cardNo.toLowerCase().includes(kw) ||
          p.inpatientCode.toLowerCase().includes(kw) ||
          p.visitCode.toLowerCase().includes(kw)
        )
      })
    }

    const matched = Boolean(patient)
    if (!patient) {
      patient = scopedPool[0]
    }
    if (!patient) {
      throw new Error('当前角色范围内暂无可操作患者')
    }

    const bl = this.resolveBlacklist(patient)
    const enrichedPatient: BoardPatient = {
      ...patient,
      blacklisted: bl.active,
      blacklistReason: bl.reason,
      blacklistAutoRelease: bl.autoReleaseAt,
    }

    return {
      matched,
      scope,
      permissions: this.buildPermissions(scope, bl.active),
      patient: enrichedPatient,
      dates: this.getDatesList().map(({ date, label, week }) => ({ date, label, week })),
    }
  }

  getSchedule(groupId: string, dateStr: string, requiredSeats = 1) {
    const group = this.findGroupDef(groupId)
    if (!group) throw new Error(`未找到预约组：${groupId}`)
    const dates = this.getDatesList()
    const effectiveDate = dateStr && dates.some((d) => d.date === dateStr) ? dateStr : dates[0].date
    const seats = Math.max(1, requiredSeats)

    const weekDays: BoardWeekDay[] = dates.map((d) => {
      const daySlots = this.getOrGenerateSlots(group, d.date)
      const availCount = daySlots.filter((s) => s.available).length
      const fitCount = daySlots.filter((_, idx) => slotSatisfies(daySlots, idx, seats)).length
      return {
        date: d.date,
        label: d.label,
        week: d.week,
        availCount,
        fitCount,
        totalSlots: daySlots.length,
      }
    })

    const rawSlots = this.getOrGenerateSlots(group, effectiveDate)
    const slots = rawSlots.map((s, idx) => {
      const fit = slotSatisfies(rawSlots, idx, seats)
      let spanTime = s.time
      if (s.type === 'REALTIME' && seats > 1 && fit) {
        const last = rawSlots[idx + seats - 1]
        if (last) {
          spanTime = `${s.time.split('-')[0]}-${last.time.split('-')[1]}`
        }
      }
      return {
        ...s,
        fit,
        insufficient: seats > 1 && s.available && !fit,
        spanTime,
      }
    })

    return {
      groupId: group.groupId,
      groupName: group.groupName,
      appointType: group.appointType,
      date: effectiveDate,
      requiredSeats: seats,
      weekDays,
      slots,
    }
  }

  batchAppoint(payload: {
    scope?: string
    patientId: string
    deptId: string
    groupId: string
    date: string
    slotId: string
    applyNos: string[]
    itemFilter?: string
    extraFlag?: boolean
    priority?: string
    transport?: string
    clinicalNote?: string
  }) {
    const scope = normalizeScope(payload.scope)
    const patient = this.patients.find((p) => p.id === payload.patientId || p.externalPatientId === payload.patientId)
    if (!patient) throw new Error('未找到目标患者')

    // Scope isolation checks
    if (scope === 'OPD' && patient.visitCategory !== 'OPD') {
      throw new Error('门诊医生端仅支持对本科室门诊接诊患者发起医技预约')
    }
    if (scope === 'IPD' && patient.visitCategory !== 'IPD') {
      throw new Error('住院医生端仅支持对本病区在院患者发起医技预约')
    }

    const isExtra = Boolean(payload.extraFlag)
    if (isExtra && scope !== 'CENTER') {
      throw new Error(scope === 'OPD' ? '门诊医生诊间不支持超额加号，请引导患者至预约中心办理' : '住院医生端不支持超额加号，如需加号请联系预约中心')
    }

    if (scope === 'OPD') {
      const bl = this.resolveBlacklist(patient)
      if (bl.active) {
        throw new Error(`患者处于爽约黑名单中，诊间禁止新建预约（${bl.reason || '请联系预约中心'}）`)
      }
    }

    const dept = patient.deptGroups.find((d) => d.deptId === payload.deptId)
    if (!dept) throw new Error('未找到目标执行科室')
    const group = dept.appointGroups.find((g) => g.groupId === payload.groupId)
    if (!group) throw new Error('未找到目标预约组')

    const uniqueNos = Array.from(new Set(payload.applyNos || [])).filter(Boolean)
    if (uniqueNos.length === 0) throw new Error('请先在左侧勾选至少一张待预约的申请单')

    const applies: BoardApply[] = []
    for (const no of uniqueNos) {
      const ap = dept.applies.find((a) => a.applyNo === no)
      if (!ap) throw new Error(`未找到申请单：${no}`)
      if (ap.status !== 'PENDING') throw new Error(`申请单 ${no} 已预约，不能重复预约`)
      if (ap.executed) throw new Error(`申请单 ${no} 已执行，无法预约`)
      if (scope === 'OPD' && !ap.paid) {
        throw new Error(`申请单 ${no} 尚未缴费，门诊医生端仅支持对已收费检查医嘱预约`)
      }
      if (!ap.compatibleGroups.includes(group.groupId)) {
        throw new Error(`申请单 ${no} 不适用于预约组「${group.groupName}」`)
      }
      applies.push(ap)
    }

    const daySlots = this.getOrGenerateSlots(group, payload.date)
    const slotIdx = daySlots.findIndex((s) => s.id === payload.slotId)
    if (slotIdx < 0) throw new Error('未找到目标排班时段')
    const slot = daySlots[slotIdx]

    const perApplySeats = applies.map((ap) => Math.max(1, calcApplySeats(group, ap, payload.itemFilter)))
    const totalSeatsNeeded = perApplySeats.reduce((sum, n) => sum + n, 0)

    if (!isExtra) {
      if (group.appointType === 'TIMESLOT') {
        if (!slot.available || slot.remain < totalSeatsNeeded) {
          throw new Error(
            scope === 'CENTER'
              ? `该时段余号（${slot.remain}）不足本次预约所需号源（${totalSeatsNeeded}），请选择绿色满足时段或使用加号`
              : `该时段余号（${slot.remain}）不足本次预约所需号源（${totalSeatsNeeded}），请选择绿色满足时段`,
          )
        }
      } else {
        if (!slotSatisfies(daySlots, slotIdx, totalSeatsNeeded)) {
          throw new Error(`实时占位池需要连续 ${totalSeatsNeeded} 个空闲时段，当前位置不满足，请另选时段`)
        }
      }
    }

    const bookedSlotIds: string[] = []
    let displayTime = slot.time
    if (!isExtra) {
      if (group.appointType === 'TIMESLOT') {
        slot.remain = Math.max(0, slot.remain - totalSeatsNeeded)
        slot.available = slot.remain > 0
        slot.remainText = slot.remain > 0 ? `余 ${slot.remain} / ${slot.cap}` : '已约满'
        bookedSlotIds.push(slot.id)
      } else {
        for (let k = 0; k < totalSeatsNeeded; k++) {
          const target = daySlots[slotIdx + k]
          if (target) {
            target.remain = 0
            target.available = false
            target.remainText = '已被占位'
            bookedSlotIds.push(target.id)
          }
        }
        const last = daySlots[slotIdx + totalSeatsNeeded - 1]
        if (last && totalSeatsNeeded > 1) {
          displayTime = `${slot.time.split('-')[0]}-${last.time.split('-')[1]}`
        }
      }
    }

    const batchId = `BAT-${++this.batchSeq}`
    const createdResults: BoardAppointResult[] = []
    const activeFilter = group.appointMode === 'ITEM' ? (payload.itemFilter || '').trim() : ''
    const ipdPriority =
      scope === 'IPD' && ['NORMAL', 'URGENT', 'BEDSIDE'].includes((payload.priority || '').toUpperCase())
        ? ((payload.priority || 'NORMAL').toUpperCase() as 'NORMAL' | 'URGENT' | 'BEDSIDE')
        : undefined
    const ipdTransport =
      scope === 'IPD' && ['WALK', 'WHEELCHAIR', 'STRETCHER', 'BED'].includes((payload.transport || '').toUpperCase())
        ? ((payload.transport || 'WHEELCHAIR').toUpperCase() as 'WALK' | 'WHEELCHAIR' | 'STRETCHER' | 'BED')
        : undefined
    const ipdNote = scope === 'IPD' ? (payload.clinicalNote || '').trim() : undefined

    let cursor = 0
    applies.forEach((ap, i) => {
      ap.status = 'APPOINTED'
      const seatsUsed = perApplySeats[i]
      const assignedSlotIds = isExtra
        ? []
        : group.appointType === 'TIMESLOT'
          ? [slot.id]
          : bookedSlotIds.slice(cursor, cursor + seatsUsed)
      cursor += seatsUsed

      const matchedItems = activeFilter
        ? ap.items.filter((it) => it.itemCode === activeFilter)
        : ap.items
      const itemsSummary = (matchedItems.length ? matchedItems : ap.items).map((it) => it.itemName).join(' + ')

      const resRecord: BoardAppointResult = {
        id: `RES-${++this.resultSeq}`,
        batchId,
        applyNo: ap.applyNo,
        deptId: dept.deptId,
        deptName: dept.deptName,
        groupId: group.groupId,
        groupName: group.groupName,
        appointMode: group.appointMode,
        appointType: group.appointType,
        title: ap.title,
        itemsSummary,
        date: payload.date,
        time: displayTime,
        location: group.location || `${dept.deptName}（${group.deviceTag}）`,
        notice: group.notice,
        isExtra,
        seatsUsed,
        bookedSlotIds: assignedSlotIds,
        createdAt: nowStamp(),
        bookedByScope: scope,
        priority: ipdPriority,
        transport: ipdTransport,
        clinicalNote: ipdNote,
      }
      patient.results.unshift(resRecord)
      createdResults.push(resRecord)

      this.hooks?.onBook?.({
        apptCode: resRecord.id,
        patientName: patient.name,
        patientType: patient.visitType,
        item: resRecord.title,
        groupCode: this.mapBoardGroupToTriageGroup(group.groupId),
        roomName: group.groupName,
        apptSlot: `${resRecord.date} ${resRecord.time}`,
        priority: ipdPriority === 'URGENT' ? 'URGENT' : 'NORMAL',
      })
    })

    return {
      batchId,
      successCount: createdResults.length,
      seatsUsed: totalSeatsNeeded,
      isExtra,
      results: createdResults,
    }
  }

  private releaseBookedSlots(record: BoardAppointResult): (() => void) | null {
    if (record.isExtra || record.bookedSlotIds.length === 0) return null
    const key = `${record.groupId}::${record.date}`
    const daySlots = this.slotCache.get(key)
    if (!daySlots) return null

    if (record.appointType === 'TIMESLOT') {
      const target = daySlots.find((s) => s.id === record.bookedSlotIds[0])
      if (!target) return null
      const prev = { remain: target.remain, available: target.available, remainText: target.remainText }
      target.remain = Math.min(target.cap, target.remain + Math.max(1, record.seatsUsed))
      target.available = target.remain > 0
      target.remainText = target.remain > 0 ? `余 ${target.remain} / ${target.cap}` : '已约满'
      return () => {
        target.remain = prev.remain
        target.available = prev.available
        target.remainText = prev.remainText
      }
    }

    const snapshots: { target: BoardSlot; remain: number; available: boolean; remainText: string }[] = []
    for (const sid of record.bookedSlotIds) {
      const target = daySlots.find((s) => s.id === sid)
      if (target) {
        snapshots.push({
          target,
          remain: target.remain,
          available: target.available,
          remainText: target.remainText,
        })
        target.remain = 1
        target.available = true
        target.remainText = '空闲可占'
      }
    }
    if (!snapshots.length) return null
    return () => {
      for (const snap of snapshots) {
        snap.target.remain = snap.remain
        snap.target.available = snap.available
        snap.target.remainText = snap.remainText
      }
    }
  }

  cancelResult(patientId: string, resultId: string, scopeRaw?: string) {
    const scope = normalizeScope(scopeRaw)
    const patient = this.patients.find((p) => p.id === patientId || p.externalPatientId === patientId)
    if (!patient) throw new Error('未找到目标患者')
    if (scope === 'OPD' && patient.visitCategory !== 'OPD') {
      throw new Error('门诊医生端仅支持取消本科室门诊患者的预约')
    }
    if (scope === 'IPD' && patient.visitCategory !== 'IPD') {
      throw new Error('住院医生端仅支持取消本病区在院患者的预约')
    }

    const idx = patient.results.findIndex((r) => r.id === resultId)
    if (idx < 0) throw new Error(`未找到预约记录：${resultId}`)
    const existing = patient.results[idx]

    let targetApply: BoardApply | undefined
    for (const d of patient.deptGroups) {
      const ap = d.applies.find((a) => a.applyNo === existing.applyNo)
      if (ap) {
        targetApply = ap
        break
      }
    }
    if (targetApply?.executed) {
      throw new Error(`申请单 ${existing.applyNo} 已执行检查，无法取消预约`)
    }

    const [removed] = patient.results.splice(idx, 1)
    if (targetApply) {
      targetApply.status = 'PENDING'
    }
    this.releaseBookedSlots(removed)

    this.hooks?.onCancel?.(removed.id)
    return {
      cancelled: true,
      resultId: removed.id,
      applyNo: removed.applyNo,
      restoredSeats: removed.isExtra ? 0 : removed.seatsUsed,
    }
  }

  rescheduleResult(payload: {
    scope?: string
    patientId: string
    resultId: string
    deptId?: string
    groupId: string
    date: string
    slotId: string
    itemFilter?: string
    extraFlag?: boolean
    priority?: string
    transport?: string
    clinicalNote?: string
  }) {
    const scope = normalizeScope(payload.scope)
    const patient = this.patients.find((p) => p.id === payload.patientId || p.externalPatientId === payload.patientId)
    if (!patient) throw new Error('未找到目标患者')
    if (scope === 'OPD' && patient.visitCategory !== 'OPD') {
      throw new Error('门诊医生端仅支持更改本科室门诊患者的预约')
    }
    if (scope === 'IPD' && patient.visitCategory !== 'IPD') {
      throw new Error('住院医生端仅支持更改本病区在院患者的预约')
    }

    const isExtra = Boolean(payload.extraFlag)
    if (isExtra && scope !== 'CENTER') {
      throw new Error(scope === 'OPD' ? '门诊医生诊间不支持加号改约，请引导患者至预约中心办理' : '住院医生端不支持加号改约，如需加号请联系预约中心')
    }

    if (scope === 'OPD') {
      const bl = this.resolveBlacklist(patient)
      if (bl.active) {
        throw new Error(`患者处于爽约黑名单中，诊间禁止改约（${bl.reason || '请联系预约中心'}）`)
      }
    }

    const existing = patient.results.find((r) => r.id === payload.resultId)
    if (!existing) throw new Error(`未找到预约记录：${payload.resultId}`)

    const deptId = payload.deptId || existing.deptId
    const dept = patient.deptGroups.find((d) => d.deptId === deptId)
    if (!dept) throw new Error('未找到目标执行科室')
    const ap = dept.applies.find((a) => a.applyNo === existing.applyNo)
    if (!ap) throw new Error(`未找到对应申请单：${existing.applyNo}`)
    if (ap.executed) throw new Error(`申请单 ${ap.applyNo} 已执行检查，无法更改预约`)

    const group = dept.appointGroups.find((g) => g.groupId === payload.groupId)
    if (!group) throw new Error('未找到目标预约组')
    if (!ap.compatibleGroups.includes(group.groupId)) {
      throw new Error(`申请单 ${ap.applyNo} 不适用于预约组「${group.groupName}」`)
    }

    const newPriority =
      scope === 'IPD' && ['NORMAL', 'URGENT', 'BEDSIDE'].includes((payload.priority || '').toUpperCase())
        ? ((payload.priority || existing.priority || 'NORMAL').toUpperCase() as 'NORMAL' | 'URGENT' | 'BEDSIDE')
        : existing.priority
    const newTransport =
      scope === 'IPD' && ['WALK', 'WHEELCHAIR', 'STRETCHER', 'BED'].includes((payload.transport || '').toUpperCase())
        ? ((payload.transport || existing.transport || 'WHEELCHAIR').toUpperCase() as 'WALK' | 'WHEELCHAIR' | 'STRETCHER' | 'BED')
        : existing.transport
    const newNote = scope === 'IPD' && payload.clinicalNote !== undefined ? payload.clinicalNote.trim() : existing.clinicalNote

    const daySlots = this.getOrGenerateSlots(group, payload.date)
    const slotIdx = daySlots.findIndex((s) => s.id === payload.slotId)
    if (slotIdx < 0) throw new Error('未找到目标排班时段')
    const targetSlot = daySlots[slotIdx]

    const sameSlot =
      existing.groupId === group.groupId &&
      existing.date === payload.date &&
      (existing.bookedSlotIds[0] === targetSlot.id || existing.time === targetSlot.time) &&
      existing.isExtra === isExtra
    const clinicalChanged =
      scope === 'IPD' &&
      (newPriority !== existing.priority || newTransport !== existing.transport || newNote !== existing.clinicalNote)

    if (sameSlot && !clinicalChanged) {
      throw new Error('所选排班时段与原预约一致，请选择其他日期或时段')
    }

    const seatsNeeded = Math.max(1, calcApplySeats(group, ap, payload.itemFilter))
    const rollbackOldSlots = this.releaseBookedSlots(existing)

    const newBookedSlotIds: string[] = []
    let displayTime = targetSlot.time
    try {
      if (!isExtra) {
        if (group.appointType === 'TIMESLOT') {
          if (!targetSlot.available || targetSlot.remain < seatsNeeded) {
            throw new Error(
              scope === 'CENTER'
                ? `该时段余号（${targetSlot.remain}）不足本次改约所需号源（${seatsNeeded}），请另选时段或使用加号`
                : `该时段余号（${targetSlot.remain}）不足本次改约所需号源（${seatsNeeded}），请另选时段`,
            )
          }
          targetSlot.remain = Math.max(0, targetSlot.remain - seatsNeeded)
          targetSlot.available = targetSlot.remain > 0
          targetSlot.remainText = targetSlot.remain > 0 ? `余 ${targetSlot.remain} / ${targetSlot.cap}` : '已约满'
          newBookedSlotIds.push(targetSlot.id)
        } else {
          if (!slotSatisfies(daySlots, slotIdx, seatsNeeded)) {
            throw new Error(`实时占位池需要连续 ${seatsNeeded} 个空闲时段，当前位置不满足，请另选时段`)
          }
          for (let k = 0; k < seatsNeeded; k++) {
            const target = daySlots[slotIdx + k]
            if (target) {
              target.remain = 0
              target.available = false
              target.remainText = '已被占位'
              newBookedSlotIds.push(target.id)
            }
          }
          const last = daySlots[slotIdx + seatsNeeded - 1]
          if (last && seatsNeeded > 1) {
            displayTime = `${targetSlot.time.split('-')[0]}-${last.time.split('-')[1]}`
          }
        }
      }
    } catch (err) {
      rollbackOldSlots?.()
      throw err
    }

    const previous = {
      groupId: existing.groupId,
      groupName: existing.groupName,
      date: existing.date,
      time: existing.time,
    }

    const activeFilter = group.appointMode === 'ITEM' ? (payload.itemFilter || '').trim() : ''
    const matchedItems = activeFilter ? ap.items.filter((it) => it.itemCode === activeFilter) : ap.items
    const itemsSummary = (matchedItems.length ? matchedItems : ap.items).map((it) => it.itemName).join(' + ')

    existing.groupId = group.groupId
    existing.groupName = group.groupName
    existing.appointMode = group.appointMode
    existing.appointType = group.appointType
    existing.itemsSummary = itemsSummary
    existing.date = payload.date
    existing.time = displayTime
    existing.location = group.location || `${dept.deptName}（${group.deviceTag}）`
    existing.notice = group.notice
    existing.isExtra = isExtra
    existing.seatsUsed = seatsNeeded
    existing.bookedSlotIds = newBookedSlotIds
    existing.bookedByScope = scope
    existing.createdAt = nowStamp()
    existing.priority = newPriority
    existing.transport = newTransport
    existing.clinicalNote = newNote

    this.hooks?.onCancel?.(existing.id)
    this.hooks?.onBook?.({
      apptCode: existing.id,
      patientName: patient.name,
      patientType: patient.visitType,
      item: existing.title,
      groupCode: this.mapBoardGroupToTriageGroup(group.groupId),
      roomName: group.groupName,
      apptSlot: `${existing.date} ${existing.time}`,
      priority: existing.priority === 'URGENT' ? 'URGENT' : 'NORMAL',
    })

    return {
      rescheduled: true,
      result: existing,
      previous,
      seatsUsed: seatsNeeded,
    }
  }

  private mapBoardGroupToTriageGroup(groupId: string): string {
    if (groupId.includes('US')) return 'MT-SG-US'
    if (groupId.includes('ECG')) return 'MT-SG-ECG'
    return 'MT-SG-CT'
  }
}
