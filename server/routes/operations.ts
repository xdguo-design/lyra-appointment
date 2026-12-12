import express from 'express'
import type { AppointmentStore } from '../appointmentStore'
import { HttpError, asStr, asyncHandler, getToken, guardAction, ok, paramStr } from '../http'

export function createOperationsRouter(apptStore: AppointmentStore) {
  const router = express.Router()

  // ==================== Triage ====================
  router.get('/triage/tickets', (req, res) => {
    res.json(ok(apptStore.getTriageTickets(asStr(req.query.execOrg), asStr(req.query.groupCode))))
  })
  router.post('/triage/tickets/:id/checkin', (req, res) => {
    res.json(ok(apptStore.checkInTriage(paramStr(req.params.id))))
  })
  router.post('/triage/tickets/:id/move', (req, res) => {
    res.json(ok(apptStore.moveTriage(paramStr(req.params.id), asStr(req.body?.direction))))
  })
  router.post('/triage/tickets/:id/call', (req, res) => {
    res.json(ok(apptStore.callTriage(paramStr(req.params.id))))
  })
  router.post('/triage/tickets/:id/pass', (req, res) => {
    res.json(ok(apptStore.passTriage(paramStr(req.params.id))))
  })
  router.post('/triage/tickets/:id/recall', (req, res) => {
    res.json(ok(apptStore.recallTriage(paramStr(req.params.id))))
  })
  router.post('/triage/tickets/:id/toggle-urgent', (req, res) => {
    res.json(ok(apptStore.toggleUrgentTriage(paramStr(req.params.id))))
  })
  router.post('/triage/tickets/:id/finish', (req, res) => {
    res.json(ok(apptStore.finishTriage(paramStr(req.params.id))))
  })

  // ==================== Bed Reservations ====================
  router.get('/bed-reservations/overview', asyncHandler(async (req, res) => {
    res.json(ok(await apptStore.getBedOverview(asStr(req.query.ward) || 'ALL', getToken(req))))
  }))
  router.post('/bed-reservations/reserve', asyncHandler(async (req, res) => {
    try {
      res.json(ok(await apptStore.reserveBed(asStr(req.body?.reqId), asStr(req.body?.bedId), getToken(req))))
    } catch (e: unknown) {
      if (e instanceof HttpError) throw e
      throw new HttpError(400, 'BED_UNAVAILABLE', e instanceof Error ? e.message : '床位预留失败')
    }
  }))
  router.post('/bed-reservations/:reqId/release', asyncHandler(async (req, res) => {
    res.json(ok(await apptStore.releaseBed(paramStr(req.params.reqId), getToken(req))))
  }))
  router.post('/bed-reservations/:reqId/waitlist', asyncHandler(async (req, res) => {
    res.json(ok(await apptStore.waitlistBed(paramStr(req.params.reqId), getToken(req))))
  }))

  // ==================== Companion ====================
  router.get('/companion/overview', (_req, res) => {
    res.json(ok(apptStore.getCompanionOverview()))
  })
  router.post('/companion/orders', (req, res) => {
    res.json(ok(apptStore.createCompanionOrder(req.body ?? {})))
  })
  router.post('/companion/orders/:id/assign', (req, res) => {
    res.json(ok(guardAction('COMPANION_NOT_COMPLIANT', () => apptStore.assignCompanion(paramStr(req.params.id), asStr(req.body?.staffId)), '派单失败')))
  })
  router.post('/companion/orders/:id/status', (req, res) => {
    res.json(ok(apptStore.updateCompanionStatus(paramStr(req.params.id), asStr(req.body?.status))))
  })

  // ==================== Appointment Center ====================
  router.get('/appointment-center/rows', asyncHandler(async (req, res) => {
    res.json(ok(await apptStore.getCenterRows(getToken(req))))
  }))
  router.post('/appointment-center/slots/:slotCode/lock', (req, res) => {
    res.json(ok(guardAction('LOCK_ERROR', () => apptStore.lockSlotForCenter(paramStr(req.params.slotCode)), '锁号失败')))
  })
  router.post('/appointment-center/slots/:slotCode/unlock', (req, res) => {
    res.json(ok(guardAction('UNLOCK_ERROR', () => apptStore.unlockSlotForCenter(paramStr(req.params.slotCode)), '解锁失败')))
  })
  router.post('/appointment-center/center-book', (req, res) => {
    res.json(ok(guardAction('CENTER_BOOK_ERROR', () => apptStore.bookFromCenter(req.body ?? {}), '登记失败')))
  })

  return router
}
