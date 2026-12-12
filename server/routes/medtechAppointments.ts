import express from 'express'
import type { AppointmentStore } from '../appointmentStore'
import { HttpError, asInt, asStr, asyncHandler, getToken, guardAction, ok, paramStr } from '../http'

export function createMedtechAppointmentsRouter(apptStore: AppointmentStore) {
  const router = express.Router()

  router.get('/medtech/groups', (_req, res) => {
    res.json(ok(apptStore.getGroups()))
  })

  router.get('/medtech/dates', (_req, res) => {
    res.json(ok(apptStore.getDates()))
  })

  router.get('/medtech/slots', (req, res) => {
    res.json(ok(apptStore.getSlots(asStr(req.query.groupCode), asStr(req.query.date))))
  })

  // OPD
  router.get('/medtech/opd/patient-orders', asyncHandler(async (req, res) => {
    const data = await apptStore.getOpdPatientContext(asStr(req.query.patientId), asStr(req.query.workgroup), getToken(req))
    res.json(ok(data))
  }))

  router.post('/medtech/opd/book', (req, res) => {
    res.json(ok(guardAction('OPD_BOOK_ERROR', () => apptStore.bookOpdOrder(asStr(req.body?.orderId), asStr(req.body?.slotId)), '预约失败')))
  })

  // IPD
  router.get('/medtech/ipd/patient-orders', asyncHandler(async (req, res) => {
    const data = await apptStore.getIpdPatientContext(asStr(req.query.patientId), getToken(req))
    res.json(ok(data))
  }))

  router.post('/medtech/ipd/book', (req, res) => {
    res.json(ok(guardAction('IPD_BOOK_ERROR', () => apptStore.bookIpdOrder(
      asStr(req.body?.orderId),
      asStr(req.body?.slotId),
      asStr(req.body?.priority),
      asStr(req.body?.transport),
      req.body?.clinicalNote,
    ), '预约失败')))
  })

  router.post('/medtech/ipd/cancel', (req, res) => {
    res.json(ok(guardAction('IPD_CANCEL_ERROR', () => apptStore.cancelIpdOrder(asStr(req.body?.orderId), false), '取消失败')))
  })

  // Nurse
  router.get('/medtech/nurse/booked-orders', asyncHandler(async (req, res) => {
    const data = await apptStore.getNurseWorkgroupOrders(asStr(req.query.workgroup) || 'ALL', getToken(req))
    res.json(ok(data))
  }))

  router.put('/medtech/nurse/lead-minutes', (req, res) => {
    res.json(ok(guardAction('INVALID_PARAM', () => apptStore.updateLeadMinutes(asInt(req.body?.leadMinutes, -1)), '参数无效')))
  })

  router.post('/medtech/nurse/confirm-prep', (req, res) => {
    res.json(ok(guardAction('NURSE_PREP_ERROR', () => apptStore.confirmNursePrep(asStr(req.body?.orderId), req.body?.prepNotes), '确认失败')))
  })

  router.post('/medtech/nurse/reschedule', (req, res) => {
    res.json(ok(guardAction('LEAD_TIME_LOCKED', () => apptStore.rescheduleByNurse(
      asStr(req.body?.orderId),
      asStr(req.body?.newSlotId),
      asStr(req.body?.transport),
      asStr(req.body?.reason),
    ), '改约失败')))
  })

  router.post('/medtech/nurse/cancel', (req, res) => {
    res.json(ok(guardAction('LEAD_TIME_LOCKED', () => apptStore.cancelIpdOrder(asStr(req.body?.orderId), true), '取消失败')))
  })

  // Blacklist
  router.get('/medtech/blacklist', asyncHandler(async (req, res) => {
    res.json(ok(await apptStore.getBlacklistOverview(getToken(req))))
  }))

  router.post('/medtech/blacklist', asyncHandler(async (req, res) => {
    try {
      const rec = await apptStore.addBlacklist(asStr(req.body?.patientId), req.body?.reason, req.body?.autoReleaseAt, getToken(req))
      res.json(ok(rec))
    } catch (e: unknown) {
      if (e instanceof HttpError) throw e
      throw new HttpError(400, 'BLACKLIST_ERROR', e instanceof Error ? e.message : '添加失败')
    }
  }))

  router.post('/medtech/blacklist/:patientId/release', (req, res) => {
    res.json(ok(guardAction('BLACKLIST_ERROR', () => apptStore.releaseBlacklist(paramStr(req.params.patientId)), '解除失败')))
  })

  return router
}
