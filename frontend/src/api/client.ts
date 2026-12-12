import { reactive } from 'vue'

export interface ApiResult<T> {
  success: boolean
  data: T
  code: string
  message: string | null
}

export interface EhrUser {
  username: string
  staffCode: string
  name: string
  roles: string[]
}

const TOKEN_KEY = 'ehr_auth_token'
const API_BASE = import.meta.env.BASE_URL.replace(/\/$/, '')

function initToken(): string {
  try {
    const params = new URLSearchParams(window.location.search)
    const fromQuery = params.get('token')?.trim()
    if (fromQuery) {
      localStorage.setItem(TOKEN_KEY, fromQuery)
      return fromQuery
    }
    return localStorage.getItem(TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

export const ehrAuthState = reactive<{
  token: string
  user: EhrUser | null
  baseUrl: string
  liveBaseUrl: string
  mode: 'live' | 'sandbox'
  loginOpen: boolean
  checking: boolean
}>({
  token: initToken(),
  user: null,
  baseUrl: '',
  liveBaseUrl: '',
  mode: 'live',
  loginOpen: false,
  checking: false,
})

export function setEhrToken(token: string) {
  ehrAuthState.token = token
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token)
    } else {
      localStorage.removeItem(TOKEN_KEY)
    }
  } catch {
    // ignore
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) ?? {}),
  }
  if (ehrAuthState.token && !headers['X-Auth-Token']) {
    headers['X-Auth-Token'] = ehrAuthState.token
  }

  const resp = await fetch(`${API_BASE}${url}`, {
    ...init,
    headers,
  })
  const raw = await resp.text()
  if (!raw.trim()) {
    if (!resp.ok) {
      throw new Error(`请求失败 (${resp.status})`)
    }
    return undefined as T
  }
  let json: ApiResult<T>
  try {
    json = JSON.parse(raw) as ApiResult<T>
  } catch {
    throw new Error(resp.ok ? '服务端返回了非 JSON 响应' : `请求失败 (${resp.status})`)
  }
  if (resp.status === 401 || json.code === 'EHR_AUTH_REQUIRED') {
    ehrAuthState.user = null
    ehrAuthState.loginOpen = true
    throw new Error(json.message || '请先登录线上 EHR 平台')
  }
  if (!resp.ok || !json.success) {
    throw new Error(json.message || `请求失败 (${resp.status})`)
  }
  return json.data
}

export const http = {
  get: <T>(url: string) => request<T>(url),
  post: <T>(url: string, body?: unknown) =>
    request<T>(url, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  put: <T>(url: string, body?: unknown) =>
    request<T>(url, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) }),
  del: <T>(url: string) => request<T>(url, { method: 'DELETE' }),
}

export const ehrAuthApi = {
  getConfig: () => http.get<{ baseUrl: string; liveBaseUrl?: string; mode?: 'live' | 'sandbox' }>('/api/v1/ehr/config'),
  setMode: async (mode: 'live' | 'sandbox') => {
    const res = await http.post<{
      baseUrl: string
      liveBaseUrl: string
      mode: 'live' | 'sandbox'
      session: (EhrUser & { token: string }) | null
    }>('/api/v1/ehr/mode', { mode })
    ehrAuthState.mode = res.mode
    ehrAuthState.baseUrl = res.baseUrl
    ehrAuthState.liveBaseUrl = res.liveBaseUrl
    if (res.session) {
      setEhrToken(res.session.token)
      ehrAuthState.user = {
        username: res.session.username,
        staffCode: res.session.staffCode,
        name: res.session.name,
        roles: res.session.roles ?? [],
      }
      ehrAuthState.loginOpen = false
    } else {
      setEhrToken('')
      ehrAuthState.user = null
    }
    return res
  },
  login: async (username: string, password: string, rememberMe = true) => {
    const res = await http.post<EhrUser & { token: string }>('/api/v1/ehr/auth/login', {
      username,
      password,
      rememberMe,
    })
    setEhrToken(res.token)
    ehrAuthState.user = {
      username: res.username,
      staffCode: res.staffCode,
      name: res.name,
      roles: res.roles ?? [],
    }
    ehrAuthState.loginOpen = false
    return res
  },
  refreshMe: async () => {
    try {
      const cfg = await ehrAuthApi.getConfig()
      ehrAuthState.baseUrl = cfg.baseUrl
      ehrAuthState.liveBaseUrl = cfg.liveBaseUrl || cfg.baseUrl
      ehrAuthState.mode = cfg.mode || (cfg.baseUrl.startsWith('local-sandbox') ? 'sandbox' : 'live')
    } catch {
      // ignore
    }
    if (!ehrAuthState.token) {
      ehrAuthState.user = null
      return null
    }
    ehrAuthState.checking = true
    try {
      const user = await http.get<EhrUser>('/api/v1/ehr/auth/me')
      ehrAuthState.user = user
      return user
    } catch {
      setEhrToken('')
      ehrAuthState.user = null
      return null
    } finally {
      ehrAuthState.checking = false
    }
  },
  logout: async () => {
    try {
      await http.post<void>('/api/v1/ehr/auth/logout')
    } catch {
      // ignore
    }
    setEhrToken('')
    ehrAuthState.user = null
  },
}
