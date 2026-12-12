import express, { type NextFunction, type Request, type Response } from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MedtechScheduleStore } from './server/scheduleStore'
import { EhrService, EhrUnauthorizedError } from './server/ehrService'
import { AppointmentStore } from './server/appointmentStore'
import { PatientAppointBoardStore } from './server/boardStore'
import { HttpError, fail } from './server/http'
import { createEhrRouter } from './server/routes/ehr'
import { createMedtechDictRouter } from './server/routes/medtechDict'
import { createMedtechGroupsRouter } from './server/routes/medtechGroups'
import { createMedtechScheduleRouter } from './server/routes/medtechSchedule'
import { createMedtechAppointmentsRouter } from './server/routes/medtechAppointments'
import { createOperationsRouter } from './server/routes/operations'
import { createAppointBoardRouter } from './server/routes/appointBoard'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT || 3000)
const IS_PROD = process.env.NODE_ENV === 'production'

const scheduleStore = new MedtechScheduleStore()
const ehrService = new EhrService()
const apptStore = new AppointmentStore(scheduleStore, ehrService)
const boardStore = new PatientAppointBoardStore({
  onBook: (ticket) => apptStore.registerExternalTriageTicket(ticket),
  onCancel: (apptCode) => apptStore.removeExternalTriageTicket(apptCode),
  checkBlacklist: (patientId) => apptStore.getBlacklistStatus(patientId),
})

function createApiRouter() {
  const api = express.Router()
  api.use(createEhrRouter(ehrService, scheduleStore, apptStore))
  api.use(createMedtechDictRouter(scheduleStore))
  api.use(createMedtechGroupsRouter(scheduleStore))
  api.use(createMedtechScheduleRouter(scheduleStore))
  api.use(createMedtechAppointmentsRouter(apptStore))
  api.use(createOperationsRouter(apptStore))
  api.use(createAppointBoardRouter(boardStore))
  return api
}

async function startServer() {
  const app = express()
  app.use(express.json())

  app.use('/api/v1', createApiRouter())

  // Unified API error handler
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof EhrUnauthorizedError) {
      res.status(401).json(fail('EHR_AUTH_REQUIRED', err.message))
      return
    }
    if (err instanceof HttpError) {
      res.status(err.status).json(fail(err.code, err.message))
      return
    }
    const message = err instanceof Error ? err.message : '服务端处理失败'
    res.status(400).json(fail('REQUEST_ERROR', message))
  })

  const frontendRoot = path.resolve(__dirname, 'frontend')

  if (IS_PROD) {
    const distDir = path.join(frontendRoot, 'dist')
    app.use(express.static(distDir))
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'))
    })
  } else {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      root: frontendRoot,
      configFile: path.join(frontendRoot, 'vite.config.ts'),
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[appointment-platform] listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'dev'})`)
  })
}

startServer().catch((err) => {
  console.error('[appointment-platform] failed to start:', err)
  process.exit(1)
})
