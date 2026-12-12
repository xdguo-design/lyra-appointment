import express from 'express'
import type { PatientAppointBoardStore } from '../boardStore'
import { asInt, asStr, asStringList, guardAction, ok, paramStr } from '../http'

export function createAppointBoardRouter(boardStore: PatientAppointBoardStore) {
  const router = express.Router()

  router.get('/medtech/appoint-board/patients', (req, res) => {
    res.json(ok(boardStore.listPatients(asStr(req.query.scope), asStr(req.query.workgroup))))
  })

  router.get('/medtech/appoint-board/board', (req, res) => {
    const data = guardAction(
      'BOARD_QUERY_ERROR',
      () => boardStore.queryBoard({
        scope: asStr(req.query.scope),
        patientId: asStr(req.query.patientId),
        cardType: asStr(req.query.cardType),
        keyword: asStr(req.query.keyword),
        workgroup: asStr(req.query.workgroup),
      }),
      '查询预约看板失败',
    )
    res.json(ok(data))
  })

  router.get('/medtech/appoint-board/schedule', (req, res) => {
    const data = guardAction(
      'BOARD_SCHEDULE_ERROR',
      () => boardStore.getSchedule(
        asStr(req.query.groupId),
        asStr(req.query.date),
        asInt(req.query.requiredSeats, 1),
      ),
      '查询排班失败',
    )
    res.json(ok(data))
  })

  router.post('/medtech/appoint-board/batch-appoint', (req, res) => {
    const b = req.body ?? {}
    const data = guardAction(
      'BOARD_APPOINT_ERROR',
      () => boardStore.batchAppoint({
        scope: asStr(b.scope),
        patientId: asStr(b.patientId),
        deptId: asStr(b.deptId),
        groupId: asStr(b.groupId),
        date: asStr(b.date),
        slotId: asStr(b.slotId),
        applyNos: asStringList(b.applyNos),
        itemFilter: asStr(b.itemFilter) || undefined,
        extraFlag: Boolean(b.extraFlag),
        priority: asStr(b.priority) || undefined,
        transport: asStr(b.transport) || undefined,
        clinicalNote: typeof b.clinicalNote === 'string' ? b.clinicalNote : undefined,
      }),
      '预约失败',
    )
    res.json(ok(data))
  })

  router.post('/medtech/appoint-board/results/:resultId/cancel', (req, res) => {
    const resultId = paramStr(req.params.resultId)
    const patientId = asStr(req.body?.patientId)
    const scope = asStr(req.body?.scope)
    const data = guardAction(
      'BOARD_CANCEL_ERROR',
      () => boardStore.cancelResult(patientId, resultId, scope),
      '取消预约失败',
    )
    res.json(ok(data))
  })

  router.post('/medtech/appoint-board/results/:resultId/reschedule', (req, res) => {
    const resultId = paramStr(req.params.resultId)
    const b = req.body ?? {}
    const data = guardAction(
      'BOARD_RESCHEDULE_ERROR',
      () => boardStore.rescheduleResult({
        scope: asStr(b.scope),
        patientId: asStr(b.patientId),
        resultId,
        deptId: asStr(b.deptId) || undefined,
        groupId: asStr(b.groupId),
        date: asStr(b.date),
        slotId: asStr(b.slotId),
        itemFilter: asStr(b.itemFilter) || undefined,
        extraFlag: Boolean(b.extraFlag),
        priority: asStr(b.priority) || undefined,
        transport: asStr(b.transport) || undefined,
        clinicalNote: typeof b.clinicalNote === 'string' ? b.clinicalNote : undefined,
      }),
      '更改预约失败',
    )
    res.json(ok(data))
  })

  return router
}
