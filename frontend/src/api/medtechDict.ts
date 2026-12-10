import { http } from './client'

/** 预约功能维护：设备类型 → 检查部位 / 检查方法 三级字典。 */
export interface MedtechDeviceTypeRow {
  typeCode: string
  typeName: string
  enabled: boolean
}

export interface MedtechDictEntryRow {
  deviceCode?: string
  positionCode?: string
  methodCode?: string
  positionName?: string
  methodName?: string
  enabled: boolean
}

export interface MedtechDeviceDetail {
  type: MedtechDeviceTypeRow
  positions: MedtechDictEntryRow[]
  methods: MedtechDictEntryRow[]
}

export interface MedtechDictEntryPayload {
  entryCode: string
  entryName: string
  enabled?: boolean
}

export const medtechDictApi = {
  listTypes: () => http.get<{ rows: MedtechDeviceTypeRow[] }>('/api/v1/medtech-dict/device-types'),
  detail: (typeCode: string) =>
    http.get<MedtechDeviceDetail>(`/api/v1/medtech-dict/device-types/${encodeURIComponent(typeCode)}`),
  saveType: (payload: { typeCode: string; typeName: string; enabled?: boolean }) =>
    http.post<MedtechDeviceTypeRow>('/api/v1/medtech-dict/device-types', payload),
  savePosition: (typeCode: string, payload: MedtechDictEntryPayload) =>
    http.post<MedtechDictEntryRow>(
      `/api/v1/medtech-dict/device-types/${encodeURIComponent(typeCode)}/positions`,
      payload,
    ),
  deletePosition: (typeCode: string, positionCode: string) =>
    http.del<{ removed: boolean }>(
      `/api/v1/medtech-dict/device-types/${encodeURIComponent(typeCode)}/positions/${encodeURIComponent(positionCode)}`,
    ),
  saveMethod: (typeCode: string, payload: MedtechDictEntryPayload) =>
    http.post<MedtechDictEntryRow>(
      `/api/v1/medtech-dict/device-types/${encodeURIComponent(typeCode)}/methods`,
      payload,
    ),
  deleteMethod: (typeCode: string, methodCode: string) =>
    http.del<{ removed: boolean }>(
      `/api/v1/medtech-dict/device-types/${encodeURIComponent(typeCode)}/methods/${encodeURIComponent(methodCode)}`,
    ),
}
