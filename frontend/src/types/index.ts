// Shapes of the data returned by the backend API.

export interface User {
  id: string
  email: string
  name: string
  avatarUrl: string | null
}

export interface Sender {
  id: string
  name: string
  email: string
}

export type EmailStatus = 'SCHEDULED' | 'SENDING' | 'SENT' | 'FAILED'
export type EmailTab = 'scheduled' | 'sent'

export interface EmailListItem {
  id: string
  toEmail: string
  subject: string
  body: string
  status: EmailStatus
  scheduledAt: string
  sentAt: string | null
  updatedAt: string
  lastError: string | null
  sender: { name: string; email: string }
}

export interface EmailDetail extends EmailListItem {
  attempts: number
  messageId: string | null
  previewUrl: string | null
  createdAt: string
}

export interface EmailListResponse {
  items: EmailListItem[]
  searchEngine: 'elasticsearch' | 'database-fallback' | null
}

export interface EmailCounts {
  scheduled: number
  sent: number
  failed: number
}

export interface CreateCampaignRequest {
  senderId: string
  subject: string
  body: string
  recipients: string[]
  startAt: string // ISO date
  delaySeconds: number
  hourlyLimit: number
}

export interface CampaignResult {
  id: string
  totalEmails: number
  duplicatesRemoved: number
  startAt: string
  delayMs: number
  hourlyLimit: number
  lastScheduledAt: string
}

export interface SlackStatus {
  configured: boolean
  connected: boolean
  integration: { teamName: string; channelName: string; createdAt: string } | null
}

export interface ServerConfig {
  maxEmailsPerHourPerSender: number
  minDelayBetweenSendsMs: number
}
