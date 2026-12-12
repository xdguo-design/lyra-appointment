import express from 'express'
import { EhrUnauthorizedError, type EhrMode, type EhrService } from '../ehrService'
import type { MedtechScheduleStore } from '../scheduleStore'
import type { AppointmentStore } from '../appointmentStore'
import { HttpError, asStr, asyncHandler, getToken, ok } from '../http'

export function createEhrRouter(
  ehrService: EhrService,
  scheduleStore: MedtechScheduleStore,
  apptStore: AppointmentStore,
) {
  const router = express.Router()

  router.get('/ehr/config', (_req, res) => {
    res.json(ok(ehrService.getConfig()))
  })

  router.post('/ehr/mode', asyncHandler(async (req, res) => {
    const raw = asStr(req.body?.mode).toLowerCase()
    if (raw !== 'live' && raw !== 'sandbox') {
      throw new HttpError(400, 'VALIDATION_FAILED', '模式仅支持 live（线上 EHR）或 sandbox（本地演示数据）')
    }
    const mode = raw as EhrMode
    ehrService.setMode(mode)
    if (mode === 'sandbox') {
      apptStore.ensureSandboxSeeded()
      const session = await ehrService.login('demo.doctor', 'demo', true)
      res.json(ok({ ...ehrService.getConfig(), session }))
      return
    }
    res.json(ok({ ...ehrService.getConfig(), session: null }))
  }))

  router.post('/ehr/auth/login', asyncHandler(async (req, res) => {
    const { username = '', password = '', rememberMe = true } = req.body ?? {}
    const data = await ehrService.login(String(username), String(password), Boolean(rememberMe))
    res.json(ok(data))
  }))

  router.get('/ehr/auth/me', asyncHandler(async (req, res) => {
    const token = getToken(req)
    if (!token) throw new EhrUnauthorizedError('未提供 EHR 访问令牌')
    const user = await ehrService.me(token)
    res.json(ok(user))
  }))

  router.post('/ehr/auth/logout', asyncHandler(async (req, res) => {
    await ehrService.logout(getToken(req))
    res.json(ok(null))
  }))

  router.get('/ehr/workgroups', (_req, res) => {
    res.json(ok(scheduleStore.listExecWorkgroups()))
  })

  return router
}
