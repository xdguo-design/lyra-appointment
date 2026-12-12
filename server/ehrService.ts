import crypto from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import { addDays, formatDate } from './scheduleStore'

const DEFAULT_EHR_BASE_URL = 'https://119.3.216.103/ehr-console'

export interface EhrUser {
  username: string
  staffCode: string
  name: string
  roles: string[]
}

export interface SandboxRegistration {
  patientId: string
  patientName: string
  gender: string
  age: number
  registrationNo: string
  departmentName: string
}

export interface SandboxOpdOrderRaw {
  id: string
  registrationNo: string
  orderName: string
  orderType: string
  orderingDepartment: string
}

export interface SandboxAdmission {
  id: string
  patientId: string
  patientName: string
  genderAge: string
  wardName: string
  wardCode: string
  bedCode: string
  attendingDoctorName: string
  diagnosisName: string
}

export interface SandboxIpdOrderRaw {
  id: string
  admissionId: string
  patientId: string
  patientName: string
  orderingDepartment: string
  orderName: string
  content: string
  executionStatus: string
}

export interface SandboxBed {
  wardCode: string
  wardName: string
  bedCode: string
  status: 'AVAILABLE' | 'RESERVED' | 'OCCUPIED' | 'BLOCKED'
  patientName: string
  blockReason: string
}

export interface SandboxAdmissionApp {
  id: string
  patientId: string
  patientName: string
  sourceOrderDraftId: string
  departmentName: string
  departmentCode: string
  createdBy: string
  plannedAdmissionAt: string
  admissionType: string
  diagnosisName: string
  status: string
  reservedBedCode: string
  reserveNo: string
}

export class EhrUnauthorizedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EhrUnauthorizedError'
  }
}

/**
 * EHR integration client.
 * - When EHR_BASE_URL is configured, proxies live HTTP calls to that EHR server.
 * - When EHR_BASE_URL is unset (default in AI Studio), serves a realistic in-memory EHR sandbox
 *   so every module works immediately without external network credentials.
 */
export type EhrMode = 'live' | 'sandbox'

export class EhrService {
  private readonly liveBaseUrl: string
  private readonly insecureSsl: boolean
  private readonly timeoutMs: number
  private mode: EhrMode
  private readonly sessions = new Map<string, EhrUser>()

  // Built-in sandbox dataset
  readonly registrations: SandboxRegistration[]
  readonly outpatientOrders: SandboxOpdOrderRaw[]
  readonly admissions: SandboxAdmission[]
  readonly inpatientOrders: SandboxIpdOrderRaw[]
  readonly beds: SandboxBed[]
  readonly admissionApps: SandboxAdmissionApp[]
  private resSeq = 5000

  constructor() {
    const envRaw = (process.env.EHR_BASE_URL ?? '').trim().replace(/\/+$/, '')
    const startInSandbox = envRaw.toLowerCase() === 'sandbox'
    this.liveBaseUrl = startInSandbox ? DEFAULT_EHR_BASE_URL : (envRaw || DEFAULT_EHR_BASE_URL)
    this.mode = startInSandbox ? 'sandbox' : 'live'
    this.insecureSsl = (process.env.EHR_INSECURE_SSL ?? 'true').trim().toLowerCase() !== 'false'
    this.timeoutMs = Number(process.env.EHR_TIMEOUT_MS || 10000)

    const tomorrow = formatDate(addDays(new Date(), 1))
    const dayAfter = formatDate(addDays(new Date(), 2))

    this.registrations = [
      { patientId: 'P20260001', patientName: '陈志明', gender: '男', age: 54, registrationNo: 'OPD-20261209-001', departmentName: '呼吸内科门诊' },
      { patientId: 'P20260002', patientName: '林婉清', gender: '女', age: 38, registrationNo: 'OPD-20261209-002', departmentName: '消化内科门诊' },
      { patientId: 'P20260003', patientName: '周建国', gender: '男', age: 67, registrationNo: 'OPD-20261209-003', departmentName: '心血管内科门诊' },
      { patientId: 'P20260004', patientName: '苏雨桐', gender: '女', age: 29, registrationNo: 'OPD-20261209-004', departmentName: '普外科门诊' },
    ]

    this.outpatientOrders = [
      { id: 'ORD-OPD-1001', registrationNo: 'OPD-20261209-001', orderName: '胸部CT平扫（高分辨）', orderType: 'EXAM', orderingDepartment: '呼吸内科门诊' },
      { id: 'ORD-OPD-1002', registrationNo: 'OPD-20261209-001', orderName: '肝功能 + 电解质四项', orderType: 'EXAM', orderingDepartment: '呼吸内科门诊' },
      { id: 'ORD-OPD-1003', registrationNo: 'OPD-20261209-002', orderName: '上腹部彩色超声检查', orderType: 'EXAM', orderingDepartment: '消化内科门诊' },
      { id: 'ORD-OPD-1004', registrationNo: 'OPD-20261209-003', orderName: '常规十二导联心电图', orderType: 'EXAM', orderingDepartment: '心血管内科门诊' },
      { id: 'ORD-OPD-1005', registrationNo: 'OPD-20261209-003', orderName: '胸部CT增强扫描', orderType: 'EXAM', orderingDepartment: '心血管内科门诊' },
      { id: 'ORD-OPD-1006', registrationNo: 'OPD-20261209-004', orderName: '甲状腺及颈部淋巴结彩超', orderType: 'EXAM', orderingDepartment: '普外科门诊' },
    ]

    this.admissions = [
      { id: 'ADM-9001', patientId: 'IP20260101', patientName: '王德顺', genderAge: '男 · 64岁', wardName: '呼吸内科一病区', wardCode: 'WARD-RESP-1', bedCode: '12床', attendingDoctorName: '刘主任', diagnosisName: '社区获得性肺炎' },
      { id: 'ADM-9002', patientId: 'IP20260102', patientName: '赵桂芳', genderAge: '女 · 71岁', wardName: '心血管内科病区', wardCode: 'WARD-CARD-1', bedCode: '06床', attendingDoctorName: '周主治', diagnosisName: '冠心病 心功能II级' },
      { id: 'ADM-9003', patientId: 'IP20260103', patientName: '孙浩然', genderAge: '男 · 45岁', wardName: '普外科二病区', wardCode: 'WARD-SURG-2', bedCode: '19床', attendingDoctorName: '陈副高', diagnosisName: '胆囊结石伴急性胆囊炎' },
    ]

    this.inpatientOrders = [
      { id: 'ORD-IPD-2001', admissionId: 'ADM-9001', patientId: 'IP20260101', patientName: '王德顺', orderingDepartment: '呼吸内科一病区', orderName: '胸部CT平扫复查', content: '吸氧患者，请安排轮椅护送', executionStatus: 'PENDING' },
      { id: 'ORD-IPD-2002', admissionId: 'ADM-9001', patientId: 'IP20260101', patientName: '王德顺', orderingDepartment: '呼吸内科一病区', orderName: '床旁/常规心电图', content: '评估心律变化', executionStatus: 'PENDING' },
      { id: 'ORD-IPD-2003', admissionId: 'ADM-9002', patientId: 'IP20260102', patientName: '赵桂芳', orderingDepartment: '心血管内科病区', orderName: '心脏彩色多普勒超声', content: '行动不便需轮椅', executionStatus: 'PENDING' },
      { id: 'ORD-IPD-2004', admissionId: 'ADM-9003', patientId: 'IP20260103', patientName: '孙浩然', orderingDepartment: '普外科二病区', orderName: '腹部增强CT扫描', content: '空腹4小时，已备碘对比剂', executionStatus: 'PENDING' },
    ]

    this.beds = [
      { wardCode: 'WARD-RESP-1', wardName: '呼吸内科一病区', bedCode: '01床', status: 'AVAILABLE', patientName: '', blockReason: '' },
      { wardCode: 'WARD-RESP-1', wardName: '呼吸内科一病区', bedCode: '02床', status: 'OCCUPIED', patientName: '王德顺', blockReason: '' },
      { wardCode: 'WARD-RESP-1', wardName: '呼吸内科一病区', bedCode: '03床', status: 'AVAILABLE', patientName: '', blockReason: '' },
      { wardCode: 'WARD-CARD-1', wardName: '心血管内科病区', bedCode: '05床', status: 'AVAILABLE', patientName: '', blockReason: '' },
      { wardCode: 'WARD-CARD-1', wardName: '心血管内科病区', bedCode: '06床', status: 'OCCUPIED', patientName: '赵桂芳', blockReason: '' },
      { wardCode: 'WARD-CARD-1', wardName: '心血管内科病区', bedCode: '07床', status: 'BLOCKED', patientName: '', blockReason: '终末消毒中' },
      { wardCode: 'WARD-SURG-2', wardName: '普外科二病区', bedCode: '18床', status: 'AVAILABLE', patientName: '', blockReason: '' },
      { wardCode: 'WARD-SURG-2', wardName: '普外科二病区', bedCode: '19床', status: 'OCCUPIED', patientName: '孙浩然', blockReason: '' },
    ]

    this.admissionApps = [
      {
        id: 'APP-3001',
        patientId: 'P20260011',
        patientName: '吴明华',
        sourceOrderDraftId: 'CERT-20261209-01',
        departmentName: '呼吸内科一病区',
        departmentCode: 'WARD-RESP-1',
        createdBy: '刘主任',
        plannedAdmissionAt: tomorrow,
        admissionType: 'URGENT',
        diagnosisName: '支气管扩张伴感染',
        status: 'PENDING',
        reservedBedCode: '',
        reserveNo: '',
      },
      {
        id: 'APP-3002',
        patientId: 'P20260012',
        patientName: '钱淑芬',
        sourceOrderDraftId: 'CERT-20261209-02',
        departmentName: '心血管内科病区',
        departmentCode: 'WARD-CARD-1',
        createdBy: '周主治',
        plannedAdmissionAt: tomorrow,
        admissionType: 'ELECTIVE',
        diagnosisName: '阵发性心房颤动',
        status: 'PENDING',
        reservedBedCode: '',
        reserveNo: '',
      },
      {
        id: 'APP-3003',
        patientId: 'P20260013',
        patientName: '郑伟强',
        sourceOrderDraftId: 'CERT-20261209-03',
        departmentName: '普外科二病区',
        departmentCode: 'WARD-SURG-2',
        createdBy: '陈副高',
        plannedAdmissionAt: dayAfter,
        admissionType: 'ELECTIVE',
        diagnosisName: '右侧腹股沟斜疝',
        status: 'PENDING',
        reservedBedCode: '',
        reserveNo: '',
      },
    ]
  }

  get isLive(): boolean {
    return this.mode === 'live'
  }

  getMode(): EhrMode {
    return this.mode
  }

  setMode(mode: EhrMode): void {
    this.mode = mode
  }

  baseUrl(): string {
    return this.isLive ? this.liveBaseUrl : 'local-sandbox://ehr'
  }

  getConfig() {
    return {
      baseUrl: this.baseUrl(),
      liveBaseUrl: this.liveBaseUrl,
      mode: this.mode,
    }
  }

  async login(username: string, password: string, rememberMe: boolean): Promise<EhrUser & { token: string }> {
    if (this.isLive) {
      const data = await this.liveFetch('POST', '/api/v1/auth/login', { username, password, rememberMe }, null)
      return data as EhrUser & { token: string }
    }
    const clean = username.trim() || 'demo.doctor'
    const token = `sandbox-${crypto.randomUUID()}`
    const user: EhrUser = {
      username: clean,
      staffCode: clean,
      name: clean === 'admin' ? '系统管理员' : `${clean}（演示账号）`,
      roles: ['ADMIN', 'DOCTOR', 'NURSE'],
    }
    this.sessions.set(token, user)
    return { ...user, token }
  }

  async me(token: string): Promise<EhrUser> {
    if (this.isLive) {
      return (await this.liveFetch('GET', '/api/v1/auth/me', null, token)) as EhrUser
    }
    const user = this.sessions.get(token)
    if (!user) {
      throw new EhrUnauthorizedError('本地演示会话已过期，请重新登录')
    }
    return user
  }

  async logout(token?: string | null): Promise<void> {
    if (!token) return
    if (this.isLive) {
      try {
        await this.liveFetch('POST', '/api/v1/auth/logout', null, token)
      } catch {
        // ignore
      }
      return
    }
    this.sessions.delete(token)
  }

  private sendHttp(
    urlString: string,
    method: 'GET' | 'POST',
    headers: Record<string, string>,
    payload?: string,
  ): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const target = new URL(urlString)
      const isHttps = target.protocol === 'https:'
      const transport = isHttps ? https : http
      const reqHeaders: Record<string, string> = { ...headers }
      if (payload !== undefined) {
        reqHeaders['Content-Length'] = String(Buffer.byteLength(payload, 'utf8'))
      }
      const req = transport.request(
        {
          protocol: target.protocol,
          hostname: target.hostname,
          port: target.port || (isHttps ? 443 : 80),
          path: `${target.pathname}${target.search}`,
          method,
          headers: reqHeaders,
          timeout: this.timeoutMs,
          ...(isHttps ? { rejectUnauthorized: !this.insecureSsl } : {}),
        },
        (res) => {
          const chunks: Buffer[] = []
          res.on('data', (chunk: Buffer) => chunks.push(chunk))
          res.on('end', () => {
            resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })
          })
        },
      )
      req.on('timeout', () => {
        req.destroy(new Error(`连接线上 EHR 平台超时 (${this.timeoutMs}ms)`))
      })
      req.on('error', (err) => {
        reject(new Error(`连接线上 EHR 平台失败 (${this.liveBaseUrl}): ${err.message}`))
      })
      if (payload !== undefined) req.write(payload)
      req.end()
    })
  }

  async liveFetch(method: 'GET' | 'POST', path: string, body: unknown, token: string | null): Promise<unknown> {
    if (!this.isLive) {
      throw new Error('EHR_BASE_URL not configured')
    }
    const normPath = path.startsWith('/') ? path : `/${path}`
    const url = `${this.liveBaseUrl}${normPath}`
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }
    if (token) headers['X-Auth-Token'] = token
    if (method === 'POST') headers['Idempotency-Key'] = `appt-${crypto.randomUUID()}`

    const payload = method === 'POST' ? JSON.stringify(body ?? {}) : undefined
    const { status, body: raw } = await this.sendHttp(url, method, headers, payload)

    if (status === 401) {
      throw new EhrUnauthorizedError('线上 EHR 登录已过期或未授权，请重新登录')
    }

    let parsed: Record<string, unknown> | null = null
    if (raw.trim()) {
      try {
        parsed = JSON.parse(raw) as Record<string, unknown>
      } catch {
        if (status === 403) {
          throw new Error(`线上 EHR 平台 (${this.liveBaseUrl}) 返回 403 Forbidden，可能是目标服务器 nginx IP 白名单未放行当前云端出口 IP`)
        }
        throw new Error(`线上 EHR 接口 ${normPath} 返回非 JSON 响应 (HTTP ${status})`)
      }
    }

    if (status >= 400) {
      const msg = (parsed && typeof parsed.message === 'string' && parsed.message) || `请求失败 (${status})`
      throw new Error(`线上 EHR 接口 ${normPath} 失败：${msg}`)
    }
    if (parsed && typeof parsed === 'object' && 'success' in parsed) {
      if (!parsed.success) {
        const msg = typeof parsed.message === 'string' && parsed.message ? parsed.message : '线上 EHR 返回错误'
        const code = typeof parsed.code === 'string' ? parsed.code : ''
        if (code.toUpperCase() === 'UNAUTHORIZED') {
          throw new EhrUnauthorizedError(msg)
        }
        throw new Error(`线上 EHR (${normPath})：${msg}`)
      }
      return parsed.data
    }
    return parsed
  }

  reserveSandboxBed(appId: string, bedId: string): { bedCode: string; reserveNo: string } {
    const app = this.admissionApps.find((a) => a.id === appId)
    if (!app) throw new Error('未找到对应入院申请')
    const bed = this.beds.find((b) => `${b.wardCode}::${b.bedCode}` === bedId)
    if (!bed) throw new Error('未找到对应床位')
    if (bed.status !== 'AVAILABLE') throw new Error('所选床位当前不可预留')
    bed.status = 'RESERVED'
    const reserveNo = `BED-RES-${++this.resSeq}`
    app.status = 'RESERVED'
    app.reservedBedCode = bed.bedCode
    app.reserveNo = reserveNo
    return { bedCode: bed.bedCode, reserveNo }
  }

  releaseSandboxBed(appId: string): void {
    const app = this.admissionApps.find((a) => a.id === appId)
    if (!app) throw new Error('未找到对应入院申请')
    if (app.reservedBedCode) {
      const bed = this.beds.find((b) => b.wardCode === app.departmentCode && b.bedCode === app.reservedBedCode)
      if (bed && bed.status === 'RESERVED') bed.status = 'AVAILABLE'
    }
    app.status = 'PENDING'
    app.reservedBedCode = ''
    app.reserveNo = ''
  }

  waitlistSandboxBed(appId: string): void {
    const app = this.admissionApps.find((a) => a.id === appId)
    if (!app) throw new Error('未找到对应入院申请')
    if (app.reservedBedCode) {
      this.releaseSandboxBed(appId)
    }
    app.status = 'WAITLIST'
  }
}
