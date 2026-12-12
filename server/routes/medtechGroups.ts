import express from 'express'
import type { ChannelControl, MedtechScheduleStore, ServiceGroup } from '../scheduleStore'
import { HttpError, asInt, asStr, asStringList, ok, paramStr } from '../http'

function applyChannel(target: ChannelControl, fields: Record<string, unknown>, prefix: 'opd' | 'ipd' | 'chk') {
  const bKey = `${prefix}Bookable`
  if (typeof fields[bKey] === 'boolean') target.bookable = fields[bKey] as boolean
  const cKey = `${prefix}CenterBookable`
  if (typeof fields[cKey] === 'boolean') target.centerBookable = fields[cKey] as boolean
  const dKey = prefix === 'ipd' ? 'ipdClinicalBookable' : `${prefix}DoctorBookable`
  if (typeof fields[dKey] === 'boolean') target.doctorBookable = fields[dKey] as boolean
  const sKey = `${prefix}SelfBookable`
  if (typeof fields[sKey] === 'boolean') target.selfBookable = fields[sKey] as boolean
  const daysKey = `${prefix}BookableDays`
  if (fields[daysKey] !== undefined && fields[daysKey] !== null) target.bookableDays = asInt(fields[daysKey], target.bookableDays)
  const delayKey = `${prefix}DelayMinutes`
  if (fields[delayKey] !== undefined && fields[delayKey] !== null) target.delayMinutes = asInt(fields[delayKey], target.delayMinutes)
  const relKey = `${prefix}ReleaseMinutes`
  if (fields[relKey] !== undefined && fields[relKey] !== null) target.releaseMinutes = asInt(fields[relKey], target.releaseMinutes)
}

export function createMedtechGroupsRouter(scheduleStore: MedtechScheduleStore) {
  const router = express.Router()

  const requireGroup = (groupCode: string): ServiceGroup => {
    const group = scheduleStore.findGroup(groupCode)
    if (!group) throw new HttpError(404, 'NOT_FOUND', `服务组不存在：${groupCode}`)
    return group
  }

  router.get('/medtech-appt-groups', (_req, res) => {
    res.json(ok({ rows: scheduleStore.listGroups().map((g) => scheduleStore.groupRow(g)) }))
  })

  router.get('/medtech-appt-groups/exec-workgroups', (_req, res) => {
    res.json(ok({ rows: scheduleStore.listExecWorkgroups() }))
  })

  router.get('/medtech-appt-groups/staff-directory', (_req, res) => {
    res.json(ok({ rows: scheduleStore.staffDirectory() }))
  })

  router.get('/medtech-appt-groups/:groupCode', (req, res) => {
    const group = requireGroup(paramStr(req.params.groupCode))
    res.json(ok({
      group: scheduleStore.groupRow(group),
      notices: scheduleStore.listNotices(group.groupCode),
      items: scheduleStore.listItems(group.groupCode),
      staff: scheduleStore.listStaff(group.groupCode),
      deptScopes: {
        opd: scheduleStore.getDeptScope(group.groupCode, 'OPD'),
        ipd: scheduleStore.getDeptScope(group.groupCode, 'IPD'),
      },
    }))
  })

  router.post('/medtech-appt-groups/:groupCode/enabled', (req, res) => {
    const group = requireGroup(paramStr(req.params.groupCode))
    group.enabled = Boolean(req.body?.enabled)
    scheduleStore.saveGroup(group)
    res.json(ok({
      group: scheduleStore.groupRow(group),
      reply: group.enabled ? '服务组已启用。' : '服务组已停用。',
    }))
  })

  router.post('/medtech-appt-groups/:groupCode/maintenance', (req, res) => {
    const groupCode = paramStr(req.params.groupCode)
    const group = requireGroup(groupCode)
    const fields = (req.body ?? {}) as Record<string, unknown>

    const deviceType = asStr(fields.deviceType)
    if (!deviceType) throw new HttpError(400, 'VALIDATION_FAILED', '设备类型为必填项')

    let matchRule = (asStr(fields.matchRule) || 'pass') as 'pass' | 'veto'
    if (matchRule !== 'pass' && matchRule !== 'veto') {
      throw new HttpError(400, 'VALIDATION_FAILED', '匹配规则只能是 pass（一票通过）或 veto（一票否决）')
    }
    let priority = asInt(fields.matchPriority, 1)
    if (priority < 0 || priority > 999) {
      throw new HttpError(400, 'VALIDATION_FAILED', '匹配优先级须在 0-999 之间')
    }

    const appointModeRaw = asStr(fields.appointMode)
    if (appointModeRaw && !['APPLY', 'ITEM', 'POSITION', 'METHOD'].includes(appointModeRaw)) {
      throw new HttpError(400, 'VALIDATION_FAILED', `占位内容只能是 APPLY/ITEM/POSITION/METHOD：${appointModeRaw}`)
    }
    const appointTypeRaw = asStr(fields.appointType)
    if (appointTypeRaw && !['TIMESLOT', 'REALTIME'].includes(appointTypeRaw)) {
      throw new HttpError(400, 'VALIDATION_FAILED', `占位方式只能是 TIMESLOT/REALTIME：${appointTypeRaw}`)
    }

    for (const key of ['opdBookableDays', 'ipdBookableDays', 'chkBookableDays']) {
      const days = asInt(fields[key], 7)
      if (days < 1 || days > 90) {
        throw new HttpError(400, 'VALIDATION_FAILED', `可预约天数必须在 1-90 天之间（${key}）`)
      }
    }
    for (const key of ['opdDelayMinutes', 'ipdDelayMinutes', 'chkDelayMinutes', 'opdReleaseMinutes', 'ipdReleaseMinutes', 'chkReleaseMinutes']) {
      const mins = asInt(fields[key], 0)
      if (mins < 0 || mins > 10080) {
        throw new HttpError(400, 'VALIDATION_FAILED', `延时分钟须在 0-10080 之间（${key}）`)
      }
    }

    const effectiveMode = (appointModeRaw || group.appointMode) as ServiceGroup['appointMode']
    const effectiveType = (appointTypeRaw || group.appointType) as ServiceGroup['appointType']
    if (effectiveMode === 'APPLY') {
      matchRule = 'pass'
      priority = 0
    }

    const effectiveWorkgroup =
      fields.execWorkgroupCode !== undefined
        ? asStr(fields.execWorkgroupCode) || null
        : group.execWorkgroupCode

    const modeConflicts = scheduleStore.conflictingAppointModeGroups(
      groupCode,
      effectiveWorkgroup,
      deviceType,
      effectiveMode,
      group.execOrg,
    )
    if (modeConflicts.length > 0) {
      const first = modeConflicts[0]
      const devName = scheduleStore.findDeviceType(deviceType)?.typeName || deviceType
      throw new HttpError(
        400,
        'VALIDATION_FAILED',
        `同执行科室、同设备（${devName}）下的预约组占位类型必须一致：已有「${first.groupName}」（${first.groupCode}）使用「${scheduleStore.modeLabel(first.appointMode)}」，本组不能改为「${scheduleStore.modeLabel(effectiveMode)}」`,
      )
    }

    const schedConflicts = scheduleStore.conflictingScheduleGroups(
      groupCode,
      effectiveWorkgroup,
      effectiveType,
      effectiveMode,
      deviceType,
    )
    if (schedConflicts.length > 0) {
      const first = schedConflicts[0]
      throw new HttpError(
        400,
        'VALIDATION_FAILED',
        `排班口径必须一致：执行工作组下已有「${first.groupName}」（${first.groupCode}）的${first.difference}与本组不同，请保持一致或把本组挂到其它执行工作组`,
      )
    }

    group.deviceType = deviceType
    group.address = asStr(fields.address) || null
    group.matchRule = matchRule
    group.matchPriority = priority
    group.appointMode = effectiveMode
    group.appointType = effectiveType
    if (fields.execWorkgroupCode !== undefined) {
      group.execWorkgroupCode = asStr(fields.execWorkgroupCode) || null
    }
    if (typeof fields.enabled === 'boolean') group.enabled = fields.enabled
    applyChannel(group.opd, fields, 'opd')
    applyChannel(group.ipd, fields, 'ipd')
    applyChannel(group.chk, fields, 'chk')

    const scopes = fields.deptScopes as Record<string, { mode?: string; deptCodes?: unknown }> | undefined
    if (scopes && typeof scopes === 'object') {
      for (const ch of ['opd', 'ipd'] as const) {
        const raw = scopes[ch] ?? scopes[ch.toUpperCase()]
        if (!raw || typeof raw !== 'object') continue
        const mode = (asStr(raw.mode) || 'WHITELIST').toUpperCase()
        if (mode !== 'WHITELIST' && mode !== 'BLACKLIST') {
          throw new HttpError(400, 'VALIDATION_FAILED', '科室范围模式只能是 WHITELIST（白名单）或 BLACKLIST（黑名单）')
        }
        scheduleStore.replaceDeptScope(groupCode, ch.toUpperCase() as 'OPD' | 'IPD', mode, asStringList(raw.deptCodes))
      }
    }

    scheduleStore.saveGroup(group)
    res.json(ok({
      group: scheduleStore.groupRow(group),
      notices: scheduleStore.listNotices(groupCode),
      items: scheduleStore.listItems(groupCode),
      staff: scheduleStore.listStaff(groupCode),
      deptScopes: {
        opd: scheduleStore.getDeptScope(groupCode, 'OPD'),
        ipd: scheduleStore.getDeptScope(groupCode, 'IPD'),
      },
      reply: '服务组维护信息已保存。',
    }))
  })

  router.post('/medtech-appt-groups/:groupCode/notices', (req, res) => {
    const group = requireGroup(paramStr(req.params.groupCode))
    const code = asStr(req.body?.noticeCode)
    const content = asStr(req.body?.noticeContent)
    if (!code) throw new HttpError(400, 'VALIDATION_FAILED', '注意事项编码不能为空')
    if (code.length > 32) throw new HttpError(400, 'VALIDATION_FAILED', '注意事项编码最长 32 字符')
    if (!content) throw new HttpError(400, 'VALIDATION_FAILED', '注意事项内容不能为空')
    if (content.length > 256) throw new HttpError(400, 'VALIDATION_FAILED', '注意事项内容最长 256 字符')
    const enabled = typeof req.body?.enabled === 'boolean' ? req.body.enabled : true
    const notice = { noticeCode: code, noticeContent: content, enabled }
    scheduleStore.saveNotice(group.groupCode, notice)
    res.json(ok({ notice }))
  })

  router.delete('/medtech-appt-groups/:groupCode/notices/:noticeCode', (req, res) => {
    const group = requireGroup(paramStr(req.params.groupCode))
    const noticeCode = paramStr(req.params.noticeCode)
    if (!scheduleStore.deleteNotice(group.groupCode, noticeCode)) {
      throw new HttpError(404, 'NOT_FOUND', `注意事项不存在：${noticeCode}`)
    }
    res.json(ok({ removed: true, reply: `已删除注意事项 ${noticeCode}。` }))
  })

  router.post('/medtech-appt-groups/:groupCode/items', (req, res) => {
    const group = requireGroup(paramStr(req.params.groupCode))
    if (group.appointMode === 'APPLY') {
      throw new HttpError(400, 'VALIDATION_FAILED', '占位内容为申请单（整单占号）的服务组不维护检查项目；请先把占位内容改为「项目」')
    }
    const code = asStr(req.body?.itemCode)
    const name = asStr(req.body?.itemName)
    const seatNum = req.body?.seatNum === undefined ? 1 : asInt(req.body?.seatNum, 1)
    if (!code) throw new HttpError(400, 'VALIDATION_FAILED', '检查项目编码不能为空')
    if (code.length > 32) throw new HttpError(400, 'VALIDATION_FAILED', '检查项目编码最长 32 字符')
    if (!name) throw new HttpError(400, 'VALIDATION_FAILED', '检查项目名称不能为空')
    if (name.length > 120) throw new HttpError(400, 'VALIDATION_FAILED', '检查项目名称最长 120 字符')
    if (seatNum < 1 || seatNum > 99) throw new HttpError(400, 'VALIDATION_FAILED', '占位数量须在 1-99 之间')
    const item = {
      itemCode: code,
      itemName: name,
      positionCode: asStr(req.body?.positionCode),
      positionName: asStr(req.body?.positionName),
      methodCode: asStr(req.body?.methodCode),
      methodName: asStr(req.body?.methodName),
      seatNum,
      enabled: true,
    }
    scheduleStore.saveItem(group.groupCode, item)
    res.json(ok({ item }))
  })

  router.delete('/medtech-appt-groups/:groupCode/items/:itemCode', (req, res) => {
    const group = requireGroup(paramStr(req.params.groupCode))
    const itemCode = paramStr(req.params.itemCode)
    if (group.appointMode === 'APPLY') {
      throw new HttpError(400, 'VALIDATION_FAILED', '占位内容为申请单（整单占号）的服务组不维护检查项目；请先把占位内容改为「项目」')
    }
    if (!scheduleStore.deleteItem(group.groupCode, itemCode)) {
      throw new HttpError(404, 'NOT_FOUND', `检查项目不存在：${itemCode}`)
    }
    res.json(ok({ removed: true, reply: `已移除检查项目 ${itemCode}。` }))
  })

  router.post('/medtech-appt-groups/:groupCode/staff', (req, res) => {
    const group = requireGroup(paramStr(req.params.groupCode))
    scheduleStore.replaceStaff(group.groupCode, asStringList(req.body?.staffCodes))
    res.json(ok({ rows: scheduleStore.listStaff(group.groupCode), reply: '登记人员名单已保存。' }))
  })

  router.post('/medtech-appt-groups/:groupCode/dept-scopes', (req, res) => {
    const group = requireGroup(paramStr(req.params.groupCode))
    const channel = asStr(req.body?.channel).toUpperCase()
    if (channel !== 'OPD' && channel !== 'IPD') {
      throw new HttpError(400, 'VALIDATION_FAILED', '科室范围渠道只能是 OPD（门诊）或 IPD（住院）')
    }
    const mode = asStr(req.body?.mode).toUpperCase()
    if (mode !== 'WHITELIST' && mode !== 'BLACKLIST') {
      throw new HttpError(400, 'VALIDATION_FAILED', '科室范围模式只能是 WHITELIST（白名单）或 BLACKLIST（黑名单）')
    }
    scheduleStore.replaceDeptScope(group.groupCode, channel, mode, asStringList(req.body?.deptCodes))
    res.json(ok({ ...scheduleStore.getDeptScope(group.groupCode, channel), reply: `${channel} 科室范围已保存。` }))
  })

  return router
}
