import express, { type Request, type Response } from 'express'
import type { MedtechScheduleStore } from '../scheduleStore'
import { HttpError, asStr, ok, paramStr } from '../http'

export function createMedtechDictRouter(scheduleStore: MedtechScheduleStore) {
  const router = express.Router()

  router.get('/medtech-dict/device-types', (_req, res) => {
    const rows = scheduleStore.listDeviceTypes().map((t) => ({
      typeCode: t.typeCode,
      typeName: t.typeName,
      enabled: t.enabled,
    }))
    res.json(ok({ rows }))
  })

  router.get('/medtech-dict/device-types/:typeCode', (req, res) => {
    const typeCode = paramStr(req.params.typeCode)
    const type = scheduleStore.findDeviceType(typeCode)
    if (!type) throw new HttpError(404, 'NOT_FOUND', `设备类型不存在：${typeCode}`)
    res.json(ok({
      type: { typeCode: type.typeCode, typeName: type.typeName, enabled: type.enabled },
      positions: scheduleStore.listPositions(type.typeCode).map((e) => ({
        deviceCode: '',
        positionCode: e.code,
        positionName: e.name,
        enabled: e.enabled,
      })),
      methods: scheduleStore.listMethods(type.typeCode).map((e) => ({
        deviceCode: '',
        methodCode: e.code,
        methodName: e.name,
        enabled: e.enabled,
      })),
    }))
  })

  router.post('/medtech-dict/device-types', (req, res) => {
    const code = asStr(req.body?.typeCode)
    const name = asStr(req.body?.typeName)
    if (!code) throw new HttpError(400, 'VALIDATION_FAILED', '设备类型编码不能为空')
    if (code.length > 32) throw new HttpError(400, 'VALIDATION_FAILED', '设备类型编码最长 32 字符')
    if (!name) throw new HttpError(400, 'VALIDATION_FAILED', '设备类型名称不能为空')
    if (name.length > 64) throw new HttpError(400, 'VALIDATION_FAILED', '设备类型名称最长 64 字符')
    const saved = scheduleStore.saveDeviceType(code, name, req.body?.enabled)
    res.json(ok({ typeCode: saved.typeCode, typeName: saved.typeName, enabled: saved.enabled }))
  })

  const saveEntry = (isPosition: boolean) => (req: Request, res: Response) => {
    const typeCode = paramStr(req.params.typeCode)
    if (!scheduleStore.findDeviceType(typeCode)) {
      throw new HttpError(404, 'NOT_FOUND', `设备类型不存在：${typeCode}`)
    }
    const label = isPosition ? '部位' : '方法'
    const code = asStr(req.body?.entryCode)
    const name = asStr(req.body?.entryName)
    if (!code) throw new HttpError(400, 'VALIDATION_FAILED', `${label}编码不能为空`)
    if (code.length > 32) throw new HttpError(400, 'VALIDATION_FAILED', `${label}编码最长 32 字符`)
    if (!name) throw new HttpError(400, 'VALIDATION_FAILED', `${label}名称不能为空`)
    if (name.length > 64) throw new HttpError(400, 'VALIDATION_FAILED', `${label}名称最长 64 字符`)
    const saved = scheduleStore.saveEntry(isPosition, typeCode, code, name, req.body?.enabled)
    res.json(ok(isPosition
      ? { deviceCode: '', positionCode: saved.code, positionName: saved.name, enabled: saved.enabled }
      : { deviceCode: '', methodCode: saved.code, methodName: saved.name, enabled: saved.enabled }))
  }

  const deleteEntry = (isPosition: boolean) => (req: Request, res: Response) => {
    const typeCode = paramStr(req.params.typeCode)
    const entryCode = paramStr(isPosition ? req.params.positionCode : req.params.methodCode)
    if (!scheduleStore.findDeviceType(typeCode)) {
      throw new HttpError(404, 'NOT_FOUND', `设备类型不存在：${typeCode}`)
    }
    if (!scheduleStore.deleteEntry(isPosition, typeCode, entryCode)) {
      throw new HttpError(404, 'NOT_FOUND', `${isPosition ? '部位' : '方法'}不存在：${entryCode}`)
    }
    res.json(ok({ removed: true, reply: `已删除${isPosition ? '部位 ' : '方法 '}${entryCode}。` }))
  }

  router.post('/medtech-dict/device-types/:typeCode/positions', saveEntry(true))
  router.post('/medtech-dict/device-types/:typeCode/methods', saveEntry(false))
  router.delete('/medtech-dict/device-types/:typeCode/positions/:positionCode', deleteEntry(true))
  router.delete('/medtech-dict/device-types/:typeCode/methods/:methodCode', deleteEntry(false))

  return router
}
