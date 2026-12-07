import { api } from './api.ts'

export type ApiKeyRecord = {
  id: number
  label: string
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
}

export type CreatedApiKey = ApiKeyRecord & {
  key: string
}

export function listApiKeys(signal?: AbortSignal) {
  return api<ApiKeyRecord[]>('/api/v1/api-keys', { signal })
}

export function createApiKey(label: string) {
  return api<CreatedApiKey>('/api/v1/api-keys', {
    method: 'POST',
    body: JSON.stringify({ label }),
  })
}

export function revokeApiKey(keyId: number) {
  return api<void>(`/api/v1/api-keys/${keyId}`, { method: 'DELETE' })
}
