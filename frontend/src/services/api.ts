import type {
  CampaignResult,
  CreateCampaignRequest,
  EmailCounts,
  EmailDetail,
  EmailListResponse,
  EmailTab,
  Sender,
  ServerConfig,
  SlackStatus,
  User,
} from '../types'

/** Error thrown for non-2xx responses, carrying the backend's message. */
export class ApiError extends Error {
  status: number
  details?: { field: string; message: string }[]

  constructor(status: number, message: string, details?: { field: string; message: string }[]) {
    super(message)
    this.status = status
    this.details = details
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: 'include', // send the session cookie
    headers: { 'Content-Type': 'application/json', ...init.headers },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const message = data.details?.length
      ? data.details.map((d: { field: string; message: string }) => `${d.field}: ${d.message}`).join(', ')
      : (data.error ?? `Request failed (${res.status})`)
    throw new ApiError(res.status, message, data.details)
  }
  return data as T
}

export const api = {
  // Auth
  me: () => request<{ user: User }>('/api/auth/me'),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  authConfig: () => request<{ googleConfigured: boolean }>('/api/auth/config'),
  googleLoginUrl: '/api/auth/google',

  // Data
  senders: () => request<{ senders: Sender[] }>('/api/senders'),
  config: () => request<ServerConfig>('/api/config'),
  emails: (tab: EmailTab, q?: string) => {
    const params = new URLSearchParams({ tab, limit: '200' })
    if (q) params.set('q', q)
    return request<EmailListResponse>(`/api/emails?${params}`)
  },
  emailCounts: () => request<EmailCounts>('/api/emails/counts'),
  email: (id: string) => request<{ email: EmailDetail }>(`/api/emails/${id}`),
  createCampaign: (body: CreateCampaignRequest) =>
    request<{ campaign: CampaignResult }>('/api/campaigns', { method: 'POST', body: JSON.stringify(body) }),

  // Slack
  slackStatus: () => request<SlackStatus>('/api/integrations/slack'),
  slackConnectUrl: '/api/integrations/slack/connect',
  slackTest: () => request<{ ok: boolean }>('/api/integrations/slack/test', { method: 'POST' }),
  slackDisconnect: () => request<{ ok: boolean }>('/api/integrations/slack', { method: 'DELETE' }),
}
