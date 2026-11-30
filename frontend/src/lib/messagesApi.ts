import { api } from './api.ts'

export type PrivateMessage = {
  id: number
  sender_id: number
  recipient_id: number
  body: string
  created_at: string
}

export type ConversationPage = {
  participant: {
    id: number
    display_name: string
    avatar_url: string | null
  }
  can_send: boolean
  messages: PrivateMessage[]
  next_before_id: number | null
}

export function getConversation(peerId: number, beforeId?: number) {
  const query = new URLSearchParams({ limit: '50' })
  if (beforeId !== undefined) query.set('before_id', String(beforeId))
  return api<ConversationPage>(`/api/v1/messages/${peerId}?${query}`, { cache: 'no-store' })
}

export function sendMessage(peerId: number, body: string) {
  return api<PrivateMessage>(`/api/v1/messages/${peerId}`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  })
}

export function mergeMessages(current: PrivateMessage[], incoming: PrivateMessage[]) {
  const byId = new Map(current.map((message) => [message.id, message]))
  for (const message of incoming) byId.set(message.id, message)
  return [...byId.values()].sort((a, b) => {
    const time = a.created_at.localeCompare(b.created_at)
    return time || a.id - b.id
  })
}
