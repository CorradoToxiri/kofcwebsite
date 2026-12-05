import 'server-only'
import { Resend } from 'resend'
import { createSupabaseServiceClient } from '@/lib/supabase/service'
import type { EmailType } from '@/lib/supabase/types'

// The one way the site sends email (spec §7).
//
// - The Resend SDK doesn't throw for API errors: it returns { data, error }.
//   Network failures come back as an error with statusCode null.
// - Retries network errors, 429 (not quota) and 5xx with backoff, honouring
//   Retry-After; never retries other 4xx.
// - Every attempt carries the same idempotency key, so a retry after a lost
//   response can't produce a second email (Resend keeps keys for 24 hours).
// - Every attempt is written to email_log.
// - Never throws: callers treat email as best-effort, so a failure never
//   fails the sign-up, edit or cancellation that triggered it.

const MAX_ATTEMPTS = 3
const MAX_RETRY_WAIT_MS = 10_000

export type SendEmailInput = {
  type: EmailType
  to: string
  subject: string
  html: string
  text: string
  idempotencyKey: string        // one per logical email
  replyTo?: string              // default MAIL_REPLY_TO
  signupId?: string | null
  registrationId?: string | null
  eventTitle?: string | null    // kept in the log even after the event is deleted
  attachments?: { filename: string; content: Buffer; contentType?: string }[]
}

export type SendEmailResult =
  | { ok: true; id: string }
  | { ok: false; error: string }

type ApiError = { name: string; message: string; statusCode: number | null }

let client: { key: string; resend: Resend } | null = null

function getClient(key: string): Resend {
  if (client?.key !== key) client = { key, resend: new Resend(key) }
  return client.resend
}

function isRetryable(e: ApiError): boolean {
  if (e.statusCode == null) return e.name === 'application_error' // network / unreadable response
  if (e.statusCode === 429) return e.name !== 'daily_quota_exceeded' && e.name !== 'monthly_quota_exceeded'
  if (e.statusCode === 409) return e.name === 'concurrent_idempotent_requests'
  return e.statusCode >= 500
}

function retryDelay(attempt: number, headers: Record<string, string> | null): number {
  const ra = headers?.['retry-after']
  if (ra) {
    const secs = Number(ra)
    if (Number.isFinite(secs) && secs >= 0) return Math.min(secs * 1000, MAX_RETRY_WAIT_MS)
    const at = Date.parse(ra)
    if (!Number.isNaN(at)) return Math.min(Math.max(at - Date.now(), 0), MAX_RETRY_WAIT_MS)
  }
  return 500 * 3 ** (attempt - 1) + Math.floor(Math.random() * 250) // ~0.5s, ~1.5s
}

async function logAttempt(
  input: SendEmailInput,
  attempt: number,
  outcome: { resendId: string } | { error: string },
) {
  try {
    const { error } = await createSupabaseServiceClient().from('email_log').insert({
      type: input.type,
      recipient: input.to,
      subject: input.subject,
      signup_id: input.signupId ?? null,
      registration_id: input.registrationId ?? null,
      event_title: input.eventTitle ?? null,
      resend_id: 'resendId' in outcome ? outcome.resendId : null,
      status: 'resendId' in outcome ? 'sent' : 'failed',
      error: 'error' in outcome ? outcome.error.slice(0, 2000) : null,
      idempotency_key: input.idempotencyKey,
      attempt,
    })
    if (error) console.error('email_log insert failed', error.message)
  } catch (e) {
    console.error('email_log insert failed', e)
  }
}

// A "skipped" row: e.g. a coordinator alert with no coordinators ticked.
export async function logSkippedEmail(entry: {
  type: EmailType
  subject: string
  reason: string
  signupId?: string | null
  registrationId?: string | null
}) {
  try {
    await createSupabaseServiceClient().from('email_log').insert({
      type: entry.type,
      recipient: null,
      subject: entry.subject,
      signup_id: entry.signupId ?? null,
      registration_id: entry.registrationId ?? null,
      status: 'skipped',
      error: entry.reason,
    })
  } catch (e) {
    console.error('email_log insert failed', e)
  }
}

// Daily sending limit of the Resend plan, from RESEND_DAILY_LIMIT:
//   unset / empty     -> 100 (the free plan)
//   a positive number -> that number
//   0 or "none"       -> no daily limit (paid plans): no warning at all
// Only used to warn the admin before a large send; nothing is ever blocked.
const DEFAULT_DAILY_LIMIT = 100

export function dailyEmailLimit(): number | null {
  const raw = process.env.RESEND_DAILY_LIMIT?.trim().toLowerCase()
  if (!raw) return DEFAULT_DAILY_LIMIT
  if (raw === 'none' || raw === '0') return null
  const n = Number(raw)
  if (Number.isInteger(n) && n > 0) return n
  console.error(`RESEND_DAILY_LIMIT="${raw}" isn't a whole number or "none"; using ${DEFAULT_DAILY_LIMIT}.`)
  return DEFAULT_DAILY_LIMIT
}

// Estimate of what's left today, from our own log: successful sends in the
// last 24 hours (a rolling window, so the estimate errs on the safe side).
// null = no daily limit.
export async function emailsLeftToday(): Promise<number | null> {
  const limit = dailyEmailLimit()
  if (limit == null) return null
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const { count, error } = await createSupabaseServiceClient()
    .from('email_log')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'sent')
    .gte('created_at', since)
  if (error) throw new Error(`email_log count failed: ${error.message}`)
  return Math.max(0, limit - (count ?? 0))
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const key = process.env.RESEND_API_KEY
  const from = process.env.MAIL_FROM
  if (!key || !from) {
    const error = `${!key ? 'RESEND_API_KEY' : 'MAIL_FROM'} is not set.`
    await logAttempt(input, 1, { error })
    return { ok: false, error }
  }

  for (let attempt = 1; ; attempt++) {
    let error: ApiError
    let headers: Record<string, string> | null = null
    try {
      const res = await getClient(key).emails.send(
        {
          from,
          to: input.to,
          subject: input.subject,
          html: input.html,
          text: input.text,
          replyTo: input.replyTo ?? process.env.MAIL_REPLY_TO,
          ...(input.attachments?.length ? { attachments: input.attachments } : {}),
        },
        { idempotencyKey: input.idempotencyKey },
      )
      if (!res.error) {
        await logAttempt(input, attempt, { resendId: res.data.id })
        return { ok: true, id: res.data.id }
      }
      error = res.error
      headers = res.headers
    } catch (e) {
      error = { name: 'application_error', message: e instanceof Error ? e.message : String(e), statusCode: null }
    }

    const text = `${error.name}${error.statusCode ? ` (${error.statusCode})` : ''}: ${error.message}`
    await logAttempt(input, attempt, { error: text })
    if (!isRetryable(error) || attempt >= MAX_ATTEMPTS) {
      console.error(`Email "${input.subject}" failed after ${attempt} attempt(s): ${text}`)
      return { ok: false, error: text }
    }
    await sleep(retryDelay(attempt, headers))
  }
}
