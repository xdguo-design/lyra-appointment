import type { NextFunction, Request, Response } from 'express'

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

export function ok<T>(data: T) {
  return { success: true, data, code: 'OK', message: null }
}

export function fail(code: string, message: string) {
  return { success: false, data: null, code, message }
}

export function getToken(req: Request): string | null {
  const val = req.header('X-Auth-Token')
  return val && val.trim() ? val.trim() : null
}

export function asStr(v: unknown): string {
  return v === undefined || v === null ? '' : String(v).trim()
}

export function paramStr(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? '') : (v ?? '')
}

export function asInt(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v)
  if (v === undefined || v === null || v === '') return fallback
  const n = Number.parseInt(String(v).trim(), 10)
  return Number.isFinite(n) ? n : fallback
}

export function asStringList(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  for (const item of v) {
    const s = asStr(item)
    if (s && !out.includes(s)) out.push(s)
  }
  return out
}

export function asyncHandler(fn: (req: Request, res: Response) => Promise<void> | void) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next)
  }
}

export function guardAction<T>(code: string, fn: () => T, fallbackMsg: string): T {
  try {
    return fn()
  } catch (e: unknown) {
    if (e instanceof HttpError) throw e
    throw new HttpError(400, code, e instanceof Error ? e.message : fallbackMsg)
  }
}
