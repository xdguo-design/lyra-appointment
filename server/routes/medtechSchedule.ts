import express from 'express'
import {
  addDays,
  encodePeriods,
  formatDate,
  parseDate,
  parsePeriodsStrict,
  timeToMinutes,
  todayStr,
  weekdayLabel,
  type MedtechScheduleStore,
  type ServiceGroup,
} from '../scheduleStore'
import { HttpError, asInt, asStr, ok, paramStr } from '../http'

const APPOINT_TYPES = [
  { code: 'TIMESLOT', label: '时段（数量池）' },
  { code: 'REALTIME', label: '时长（占位池）' },
]
const APPOINT_MODES = [
  { code: 'APPLY', label: '申请单' },
  { code: 'ITEM', label: '项目' },
  { code: 'POSITION', label: '部位' },
  { code: 'METHOD', label: '方法' },
]

function parseDateOr400(raw: string): Date {
  try {
    return parseDate(raw)
  } catch (e: unknown) {
    throw new HttpError(400, 'VALIDATION_FAILED', e instanceof Error ? e.message : '日期格式错误')
  }
}

export function createMedtechScheduleRouter(scheduleStore: MedtechScheduleStore) {
  const router = express.Router()

  const requireGroup = (groupCode: string): ServiceGroup => {
    const group = scheduleStore.findGroup(groupCode)
    if (!group) throw new HttpError(404, 'NOT_FOUND', `服务组不存在：${groupCode}`)
    return group
  }

  router.get('/medtech-schedule/workspace', (_req, res) => {
    const today = todayStr()
    const groups = []
    let enabled = 0
    let todaySlots = 0
    let closedDays = 0
    for (const g of scheduleStore.listGroups()) {
      scheduleStore.ensureSchedule(g, today)
      const closed = scheduleStore.listClosedDays(g.groupCode)
      const slots = scheduleStore.findSlots(g.groupCode, today)
      if (g.enabled) enabled++
      todaySlots += slots.length
      closedDays += closed.length
      groups.push(scheduleStore.groupRow(g, today))
    }
    res.json(ok({
      counts: { groups: groups.length, enabled, todaySlots, closedDays },
      groups,
      today,
      appointTypes: APPOINT_TYPES,
      appointModes: APPOINT_MODES,
    }))
  })

  router.get('/medtech-schedule/groups/:groupCode', (req, res) => {
    const group = requireGroup(paramStr(req.params.groupCode))
    const row = scheduleStore.groupRow(group)
    res.json(ok({
      ...row,
      items: scheduleStore.listItems(group.groupCode).map((i) => ({
        itemCode: i.itemCode,
        itemName: i.itemName,
        seatNum: i.seatNum,
      })),
      closedDays: scheduleStore.listClosedDays(group.groupCode).map((d) => ({
        date: d.closedDate,
        reason: d.reason ?? '',
      })),
    }))
  })

  router.post('/medtech-schedule/groups', (req, res) => {
    const b = req.body ?? {}
    const groupCode = asStr(b.groupCode)
    if (!groupCode) throw new HttpError(400, 'VALIDATION_FAILED', '服务组编码不能为空')
    const slotMinutes = asInt(b.slotMinutes)
    const appointDays = asInt(b.appointDays)
    if (slotMinutes <= 0) throw new HttpError(400, 'VALIDATION_FAILED', '时段长度必须大于 0 分钟')
    if (appointDays <= 0 || appointDays > 90) throw new HttpError(400, 'VALIDATION_FAILED', '可约天数必须在 1-90 天之间')

    let periods
    try {
      periods = parsePeriodsStrict(b.periodDefs)
    } catch (e: unknown) {
      throw new HttpError(400, 'VALIDATION_FAILED', e instanceof Error ? e.message : '出诊时段格式错误')
    }

    let workStart: string
    let workEnd: string
    let restStart: string | null
    let restEnd: string | null
    try {
      if (periods.length === 0) {
        workStart = asStr(b.workStart)
        workEnd = asStr(b.workEnd)
        timeToMinutes(workStart)
        timeToMinutes(workEnd)
        restStart = asStr(b.restStart) || null
        restEnd = asStr(b.restEnd) || null
        if (restStart) timeToMinutes(restStart)
        if (restEnd) timeToMinutes(restEnd)
      } else {
        workStart = periods[0].start
        workEnd = periods[periods.length - 1].end
        restStart = periods.length >= 2 ? periods[0].end : null
        restEnd = periods.length >= 2 ? periods[1].start : null
      }
    } catch (e: unknown) {
      throw new HttpError(400, 'VALIDATION_FAILED', e instanceof Error ? e.message : '时间格式错误')
    }

    if (timeToMinutes(workStart) >= timeToMinutes(workEnd)) {
      throw new HttpError(400, 'VALIDATION_FAILED', '上班时间必须早于下班时间（当日 00:00–23:59 内）')
    }
    if (restStart && restEnd) {
      if (timeToMinutes(restStart) >= timeToMinutes(restEnd)) {
        throw new HttpError(400, 'VALIDATION_FAILED', '午休开始必须早于结束')
      }
      if (timeToMinutes(restStart) < timeToMinutes(workStart) || timeToMinutes(restEnd) > timeToMinutes(workEnd)) {
        throw new HttpError(400, 'VALIDATION_FAILED', `午休时段必须落在上班时间内（${workStart}–${workEnd}）`)
      }
    }

    const appointType = asStr(b.appointType)
    const appointMode = asStr(b.appointMode)
    const slotCapacity = asInt(b.slotCapacity)
    if (!['TIMESLOT', 'REALTIME'].includes(appointType)) {
      throw new HttpError(400, 'VALIDATION_FAILED', `号池类型只能是 TIMESLOT 或 REALTIME：${appointType}`)
    }
    if (!['APPLY', 'ITEM', 'POSITION', 'METHOD'].includes(appointMode)) {
      throw new HttpError(400, 'VALIDATION_FAILED', `预约模式只能是 APPLY/ITEM/POSITION/METHOD：${appointMode}`)
    }
    if (appointType === 'TIMESLOT' && slotCapacity <= 0) {
      throw new HttpError(400, 'VALIDATION_FAILED', '数量池的每段容量必须大于 0')
    }

    const autoSource = (asStr(b.autoSource) || 'TEMPLATE').toUpperCase()
    if (!['TEMPLATE', 'LAST_WEEK'].includes(autoSource)) {
      throw new HttpError(400, 'VALIDATION_FAILED', `自动排班来源只能是 TEMPLATE 或 LAST_WEEK：${autoSource}`)
    }

    const existing = scheduleStore.findGroup(groupCode) ?? {
      groupCode,
      groupName: asStr(b.groupName) || groupCode,
      execOrg: asStr(b.execOrg) || '医技科室',
      execWorkgroupCode: null,
      deviceType: null,
      address: null,
      appointType: 'TIMESLOT' as const,
      appointMode: 'APPLY' as const,
      seatNum: 1,
      appointDays: 7,
      delayAppointMinutes: 0,
      slotMinutes: 30,
      slotCapacity: 1,
      workStart: '08:00',
      workEnd: '17:00',
      restStart: null,
      restEnd: null,
      periodDefs: null,
      periods: [],
      enabled: true,
      autoEnabled: false,
      autoSource: 'TEMPLATE' as const,
      autoLeadDays: 7,
      matchRule: 'pass' as const,
      matchPriority: 1,
      opd: { bookable: true, centerBookable: true, doctorBookable: true, selfBookable: false, bookableDays: 7, delayMinutes: 0, releaseMinutes: 0 },
      ipd: { bookable: true, centerBookable: true, doctorBookable: true, selfBookable: false, bookableDays: 7, delayMinutes: 0, releaseMinutes: 0 },
      chk: { bookable: false, centerBookable: false, doctorBookable: false, selfBookable: false, bookableDays: 7, delayMinutes: 0, releaseMinutes: 0 },
    }

    const targetExecOrg = b.execOrg !== undefined ? asStr(b.execOrg) : existing.execOrg
    const targetWorkgroup =
      b.execWorkgroupCode !== undefined ? asStr(b.execWorkgroupCode) || null : existing.execWorkgroupCode
    const targetDeviceType =
      b.deviceType !== undefined ? asStr(b.deviceType) || null : existing.deviceType

    const modeConflicts = scheduleStore.conflictingAppointModeGroups(
      groupCode,
      targetWorkgroup,
      targetDeviceType,
      appointMode,
      targetExecOrg,
    )
    if (modeConflicts.length > 0) {
      const first = modeConflicts[0]
      const devName = (targetDeviceType && scheduleStore.findDeviceType(targetDeviceType)?.typeName) || targetDeviceType || ''
      throw new HttpError(
        400,
        'VALIDATION_FAILED',
        `同执行科室、同设备（${devName}）下的预约组占位类型必须一致：已有「${first.groupName}」（${first.groupCode}）使用「${scheduleStore.modeLabel(first.appointMode)}」，本组不能设置为「${scheduleStore.modeLabel(appointMode)}」`,
      )
    }

    existing.groupName = asStr(b.groupName) || existing.groupCode
    existing.execOrg = targetExecOrg
    existing.execWorkgroupCode = targetWorkgroup
    existing.deviceType = targetDeviceType
    existing.appointType = appointType as ServiceGroup['appointType']
    existing.appointMode = appointMode as ServiceGroup['appointMode']
    existing.seatNum = Math.max(asInt(b.seatNum, 1), 1)
    existing.appointDays = appointDays
    existing.delayAppointMinutes = Math.max(asInt(b.delayAppointMinutes, 0), 0)
    existing.slotMinutes = slotMinutes
    existing.slotCapacity = Math.max(slotCapacity, 0)
    existing.workStart = workStart
    existing.workEnd = workEnd
    existing.restStart = restStart
    existing.restEnd = restEnd
    existing.periods = periods
    existing.periodDefs = encodePeriods(periods)
    if (typeof b.enabled === 'boolean') existing.enabled = b.enabled
    existing.autoEnabled = Boolean(b.autoEnabled)
    existing.autoSource = autoSource as 'TEMPLATE' | 'LAST_WEEK'
    const leadDays = asInt(b.autoLeadDays, 0)
    existing.autoLeadDays = leadDays <= 0 ? Math.max(appointDays, 1) : Math.min(leadDays, 90)

    scheduleStore.saveGroup(existing)
    if (Array.isArray(b.items)) {
      scheduleStore.replaceItems(
        existing.groupCode,
        b.items
          .filter((i: { itemCode?: string }) => i && asStr(i.itemCode))
          .map((i: { itemCode: string; itemName?: string; seatNum?: number }) => ({
            itemCode: asStr(i.itemCode),
            itemName: asStr(i.itemName) || asStr(i.itemCode),
            positionCode: '',
            positionName: '',
            methodCode: '',
            methodName: '',
            seatNum: Math.max(asInt(i.seatNum, 1), 1),
            enabled: true,
          })),
      )
    }

    res.json(ok(scheduleStore.groupRow(existing)))
  })

  router.get('/medtech-schedule/calendar', (req, res) => {
    const groupCode = asStr(req.query.groupCode)
    const group = requireGroup(groupCode)
    const fromStr = asStr(req.query.from)
    const toStr = asStr(req.query.to)
    const start = fromStr ? parseDateOr400(fromStr) : parseDate(todayStr())
    const end = toStr ? parseDateOr400(toStr) : addDays(start, Math.max(group.appointDays, 1) - 1)
    if (end < start) throw new HttpError(400, 'VALIDATION_FAILED', '结束日期不能早于开始日期')

    const closedMap = new Map(scheduleStore.listClosedDays(groupCode).map((d) => [d.closedDate, d]))
    const days = []
    for (let cursor = new Date(start); cursor <= end; cursor = addDays(cursor, 1)) {
      const dateStr = formatDate(cursor)
      scheduleStore.ensureSchedule(group, dateStr)
      const slots = scheduleStore.findSlots(groupCode, dateStr)
      const closed = closedMap.get(dateStr)
      const hol = scheduleStore.holidayOf(groupCode, dateStr)
      days.push({
        date: dateStr,
        weekday: weekdayLabel(cursor),
        closed: Boolean(closed),
        closedReason: closed?.reason ?? null,
        holiday: hol?.holiday ?? null,
        holidayReason: hol?.reason ?? null,
        slotCount: slots.length,
        suspendedSlots: slots.filter((s) => s.slotStatus === 'SUSPENDED').length,
        capacity: slots.reduce((sum, s) => sum + s.canNum, 0),
        reserved: slots.reduce((sum, s) => sum + s.reservedNum, 0),
        occupied: slots.filter((s) => s.reservedFlag).length,
        slots: slots.map((s) => scheduleStore.slotRow(group, s)),
      })
    }
    res.json(ok({
      groupCode: group.groupCode,
      groupName: group.groupName,
      appointType: group.appointType,
      slotMinutes: group.slotMinutes,
      from: formatDate(start),
      to: formatDate(end),
      days,
    }))
  })

  router.get('/medtech-schedule/slots', (req, res) => {
    const groupCode = asStr(req.query.groupCode)
    const dateStr = asStr(req.query.date)
    const group = requireGroup(groupCode)
    parseDateOr400(dateStr)
    scheduleStore.ensureSchedule(group, dateStr)
    res.json(ok({
      groupCode: group.groupCode,
      groupName: group.groupName,
      date: dateStr,
      appointType: group.appointType,
      slotMinutes: group.slotMinutes,
      rows: scheduleStore.findSlots(groupCode, dateStr).map((s) => scheduleStore.slotRow(group, s)),
    }))
  })

  router.post('/medtech-schedule/generate', (req, res) => {
    const groupCode = asStr(req.body?.groupCode)
    const group = requireGroup(groupCode)
    const source = (asStr(req.body?.source) || 'TEMPLATE').toUpperCase()
    if (!['TEMPLATE', 'LAST_WEEK'].includes(source)) {
      throw new HttpError(400, 'VALIDATION_FAILED', `排班来源只能是 TEMPLATE 或 LAST_WEEK：${source}`)
    }
    const rawDays = asInt(req.body?.days, 0)
    const windowDays = rawDays <= 0 ? Math.max(group.appointDays, 1) : Math.min(rawDays, 90)
    const start = asStr(req.body?.from) ? parseDateOr400(asStr(req.body?.from)) : parseDate(todayStr())

    let created = 0
    let copied = 0
    let fallback = 0
    let skipped = 0
    const holidayHints: { date: string; weekday: string; holiday: string; note: string }[] = []

    for (let offset = 0; offset < windowDays; offset++) {
      const dt = addDays(start, offset)
      const dateStr = formatDate(dt)
      const hol = scheduleStore.holidayOf(groupCode, dateStr)
      if (hol && hol.holiday === 'HOLIDAY') {
        skipped++
        holidayHints.push({ date: dateStr, weekday: weekdayLabel(dt), holiday: hol.holiday, note: '节假日停诊，未生成排班' })
        continue
      }
      if (scheduleStore.isClosed(groupCode, dateStr) || scheduleStore.hasSchedule(groupCode, dateStr)) {
        skipped++
        continue
      }
      if (source === 'LAST_WEEK') {
        if (scheduleStore.copyLastWeekSlots(group, dateStr) > 0) {
          copied++
          continue
        }
        fallback++
      }
      scheduleStore.ensureSchedule(group, dateStr)
      created++
    }

    const end = addDays(start, windowDays - 1)
    res.json(ok({
      groupCode: group.groupCode,
      source,
      from: formatDate(start),
      window: windowDays,
      createdDays: created,
      copiedDays: copied,
      fallbackDays: fallback,
      skippedDays: skipped,
      holidayHints,
      warnings: scheduleStore.holidaySuggestions(groupCode, start, end),
      reply: source === 'LAST_WEEK'
        ? `已按上周同期复制 ${copied} 天排班（上周无排班的 ${fallback} 天按模板补齐），跳过 ${skipped} 天（已排班或停诊）。`
        : `已生成 ${created} 天排班，跳过 ${skipped} 天（已排班或停诊）。`,
    }))
  })

  router.post('/medtech-schedule/auto/run', (_req, res) => {
    const start = parseDate(todayStr())
    const groups = []
    let totalCreated = 0
    for (const g of scheduleStore.listGroups()) {
      if (!g.autoEnabled) continue
      const days = Math.max(g.autoLeadDays, 1)
      let created = 0
      let skipped = 0
      for (let i = 0; i < days; i++) {
        const dateStr = formatDate(addDays(start, i))
        const hol = scheduleStore.holidayOf(g.groupCode, dateStr)
        if ((hol && hol.holiday === 'HOLIDAY') || scheduleStore.isClosed(g.groupCode, dateStr) || scheduleStore.hasSchedule(g.groupCode, dateStr)) {
          skipped++
          continue
        }
        scheduleStore.ensureSchedule(g, dateStr)
        created++
      }
      totalCreated += created
      groups.push({
        groupCode: g.groupCode,
        groupName: g.groupName,
        autoSource: g.autoSource,
        autoLeadDays: g.autoLeadDays,
        createdDays: created,
        skippedDays: skipped,
      })
    }
    res.json(ok({
      groups,
      createdDays: totalCreated,
      reply: groups.length === 0
        ? '没有开启自动排班的服务组。'
        : `已按自动规则补齐 ${groups.length} 个服务组、共 ${totalCreated} 天排班。`,
    }))
  })

  router.post('/medtech-schedule/days/:groupCode/:date/close', (req, res) => {
    const groupCode = paramStr(req.params.groupCode)
    const date = paramStr(req.params.date)
    requireGroup(groupCode)
    parseDateOr400(date)
    const reason = asStr(req.body?.reason) || null
    const closed = scheduleStore.closeDayAndSuspend(groupCode, date, reason)
    res.json(ok({
      date,
      suspendedSlots: closed.suspendedSlots,
      reply: `${date} 已停诊${reason ? `（${reason}）。` : '。'}${closed.suspendedSlots > 0 ? `仍有 ${closed.suspendedSlots} 个已占用的时段被置为停用，请另行联系患者改约。` : ''}`,
    }))
  })

  router.post('/medtech-schedule/days/:groupCode/:date/reopen', (req, res) => {
    const groupCode = paramStr(req.params.groupCode)
    const date = paramStr(req.params.date)
    const group = requireGroup(groupCode)
    parseDateOr400(date)
    scheduleStore.reopenDay(groupCode, date)
    scheduleStore.removeHoliday(groupCode, date)
    scheduleStore.ensureSchedule(group, date)
    const slotCount = scheduleStore.findSlots(groupCode, date).length
    res.json(ok({ date, slotCount, reply: `${date} 已恢复出诊，当前 ${slotCount} 个时段。` }))
  })

  router.post('/medtech-schedule/days/:groupCode/:date/copy-last-week', (req, res) => {
    const groupCode = paramStr(req.params.groupCode)
    const date = paramStr(req.params.date)
    const group = requireGroup(groupCode)
    const target = parseDateOr400(date)
    const sourceDate = formatDate(addDays(target, -7))
    if (scheduleStore.findSlots(groupCode, sourceDate).length === 0) {
      throw new HttpError(409, 'CONFLICT', `上周同日（${sourceDate}）没有排班，无法复制。`)
    }
    if (scheduleStore.isClosed(groupCode, date)) {
      throw new HttpError(409, 'CONFLICT', `${date} 是停诊日，请先恢复出诊再复制。`)
    }
    if (scheduleStore.hasSchedule(groupCode, date)) {
      throw new HttpError(409, 'CONFLICT', `${date} 已有排班，如需重排请先停诊再恢复。`)
    }
    const slotCount = scheduleStore.copyLastWeekSlots(group, date)
    res.json(ok({
      date,
      sourceDate,
      slotCount,
      reply: `已按 ${sourceDate} 复制 ${slotCount} 个时段到 ${date}。`,
    }))
  })

  router.post('/medtech-schedule/slots/:slotCode/status', (req, res) => {
    const slotCode = paramStr(req.params.slotCode)
    if (!scheduleStore.findSlot(slotCode)) {
      throw new HttpError(404, 'NOT_FOUND', `号源时段不存在：${slotCode}`)
    }
    const target = scheduleStore.updateSlotStatus(slotCode, asStr(req.body?.status))
    res.json(ok({
      slotCode,
      slotStatus: target,
      reply: `${slotCode}${target === 'OPEN' ? ' 已恢复可约。' : ' 已停用。'}`,
    }))
  })

  router.post('/medtech-schedule/slots/:slotCode/capacity', (req, res) => {
    const slotCode = paramStr(req.params.slotCode)
    const slot = scheduleStore.findSlot(slotCode)
    if (!slot) throw new HttpError(404, 'NOT_FOUND', `号源时段不存在：${slotCode}`)
    const canNum = asInt(req.body?.canNum, 0)
    if (canNum < 0) throw new HttpError(400, 'VALIDATION_FAILED', '可约数不能为负数')
    if (canNum < slot.reservedNum) {
      throw new HttpError(409, 'CONFLICT', `可约数不能小于已约数（当前已约 ${slot.reservedNum}）。`)
    }
    scheduleStore.updateSlotCapacity(slotCode, canNum)
    res.json(ok({
      slotCode,
      canNum: slot.canNum,
      reservedNum: slot.reservedNum,
      reply: `${slotCode} 可约数已改为 ${slot.canNum}。`,
    }))
  })

  router.get('/medtech-schedule/holidays', (req, res) => {
    const groupCode = asStr(req.query.groupCode)
    const group = requireGroup(groupCode)
    const start = asStr(req.query.from) ? parseDateOr400(asStr(req.query.from)) : parseDate(todayStr())
    const end = asStr(req.query.to) ? parseDateOr400(asStr(req.query.to)) : addDays(start, Math.max(group.appointDays, 1) - 1)
    if (end < start) throw new HttpError(400, 'VALIDATION_FAILED', '结束日期不能早于开始日期')
    const rows = scheduleStore.listHolidays(groupCode)
      .filter((h) => {
        const d = parseDate(h.date)
        return d >= start && d <= end
      })
      .map((h) => ({
        date: h.date,
        weekday: weekdayLabel(parseDate(h.date)),
        holiday: h.holiday,
        reason: h.reason,
      }))
    res.json(ok({
      groupCode: group.groupCode,
      groupName: group.groupName,
      from: formatDate(start),
      to: formatDate(end),
      rows,
      warnings: scheduleStore.holidaySuggestions(groupCode, start, end),
    }))
  })

  router.post('/medtech-schedule/holidays', (req, res) => {
    const groupCode = asStr(req.body?.groupCode)
    const group = requireGroup(groupCode)
    const dateStr = asStr(req.body?.date)
    parseDateOr400(dateStr)
    const type = (asStr(req.body?.holiday) || 'HOLIDAY').toUpperCase()
    if (type !== 'HOLIDAY' && type !== 'MAKEUP_WORK') {
      throw new HttpError(400, 'VALIDATION_FAILED', `节假日类型只能是 HOLIDAY（法定节假日）或 MAKEUP_WORK（串休上班）：${type}`)
    }
    const reason = asStr(req.body?.reason) || (type === 'HOLIDAY' ? '法定节假日' : '串休调休上班')
    scheduleStore.saveHoliday(groupCode, dateStr, type, reason)
    if (type === 'MAKEUP_WORK') {
      scheduleStore.reopenDay(groupCode, dateStr)
      scheduleStore.ensureSchedule(group, dateStr)
      const slotCount = scheduleStore.findSlots(groupCode, dateStr).length
      res.json(ok({
        groupCode,
        date: dateStr,
        holiday: type,
        slotCount,
        reply: `${dateStr} 已登记为串休调休上班日，自动补齐后当前 ${slotCount} 个时段。`,
      }))
      return
    }
    scheduleStore.closeDayAndSuspend(groupCode, dateStr, reason)
    res.json(ok({
      groupCode,
      date: dateStr,
      holiday: type,
      reply: `${dateStr} 已登记为法定节假日（停诊），当日时段已撤。`,
    }))
  })

  router.delete('/medtech-schedule/holidays', (req, res) => {
    const groupCode = asStr(req.query.groupCode)
    const dateStr = asStr(req.query.date)
    const group = requireGroup(groupCode)
    parseDateOr400(dateStr)
    const had = Boolean(scheduleStore.holidayOf(groupCode, dateStr))
    scheduleStore.removeHoliday(groupCode, dateStr)
    if (had) {
      scheduleStore.reopenDay(groupCode, dateStr)
      scheduleStore.ensureSchedule(group, dateStr)
      const slotCount = scheduleStore.findSlots(groupCode, dateStr).length
      res.json(ok({
        groupCode,
        date: dateStr,
        removed: true,
        slotCount,
        reply: `${dateStr} 已取消节假日/串休登记，自动补齐后当前 ${slotCount} 个时段。`,
      }))
      return
    }
    res.json(ok({ groupCode, date: dateStr, removed: false, reply: `${dateStr} 本来就没有节假日登记。` }))
  })

  return router
}
