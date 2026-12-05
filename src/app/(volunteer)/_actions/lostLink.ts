'use server'

import { randomUUID } from 'node:crypto'
import { after } from 'next/server'
import { createSupabaseServiceClient } from '@/lib/supabase/service'
import { clientRateKey, emailRateKey } from '@/lib/signups/rateKey'
import { sendVolunteerEmail } from '@/lib/email/notify'
import type { RequestManageLinkResult } from '@/lib/supabase/types'

export type LostLinkInput = {
  slug: string | null   // null: from an invalid manage link (event unknown)
  email: string
  website: string       // honeypot
}

// Always the same answer, so the form never reveals who is signed up.
export type LostLinkResult = { status: 'sent' }

const SENT: LostLinkResult = { status: 'sent' }
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_EVENTS = 5

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : ''
}

// "Lost your link?" — public, unauthenticated. Rate-limited per IP (5 / 10 min)
// and per email (3 / hour). The email goes out after the response (after()),
// so the answer and its timing are the same whether or not anything is sent.
export async function requestLostLink(raw: LostLinkInput): Promise<LostLinkResult> {
  const slug = raw?.slug == null ? null : str(raw.slug, 200)
  const email = str(raw?.email, 300).trim()
  if (str(raw?.website, 200).trim()) return SENT // honeypot
  if (!EMAIL.test(email) || email.length > 254) return SENT

  try {
    const ipKey = await clientRateKey()
    const emailKey = emailRateKey(email)
    const supabase = createSupabaseServiceClient()

    if (slug) {
      const { data, error } = await supabase.rpc('request_manage_link', {
        p_slug: slug,
        p_email: email,
        p_ip_key: ipKey,
        p_email_key: emailKey,
      })
      if (error) {
        console.error('request_manage_link failed', error.message)
        return SENT
      }
      const r = data as RequestManageLinkResult
      if (r.status === 'ok') {
        after(() =>
          sendVolunteerEmail({
            kind: 'manage_link',
            signupId: r.signup_id,
            volunteerId: r.volunteer_id,
            token: r.token,
            idempotencyKey: `manage_link:${randomUUID()}`,
          }),
        )
      }
      return SENT
    }

    // No event known: same limits, then a link for each upcoming event this
    // email is signed up for.
    for (const [key, action, max, window] of [
      [ipKey, 'lost_link_ip', 5, '10 minutes'],
      [emailKey, 'lost_link_email', 3, '1 hour'],
    ] as const) {
      const { data: allowed, error } = await supabase.rpc('check_rate_limit', {
        p_key_hash: key, p_action: action, p_max: max, p_window: window,
      })
      if (error || !allowed) return SENT
    }

    after(async () => {
      try {
        const targets = await upcomingSignupsFor(email)
        await Promise.all(
          targets.slice(0, MAX_EVENTS).map((t) =>
            sendVolunteerEmail({
              kind: 'manage_link',
              signupId: t.signupId,
              volunteerId: t.volunteerId,
              idempotencyKey: `manage_link:${randomUUID()}`,
            }),
          ),
        )
      } catch (e) {
        console.error('lost link (any event) failed', e)
      }
    })
  } catch (e) {
    console.error('requestLostLink failed', e)
  }
  return SENT
}

// The volunteer with this email (case-insensitive), and the sign-ups of
// events that haven't started where they have registrations.
async function upcomingSignupsFor(email: string): Promise<{ signupId: string; volunteerId: string }[]> {
  const supabase = createSupabaseServiceClient()
  const pattern = email.replace(/[\\%_]/g, (c) => `\\${c}`)
  const { data: vols, error } = await supabase.from('volunteers').select('id, email').ilike('email', pattern)
  if (error) throw new Error(error.message)
  const vol = (vols ?? []).find((v) => v.email?.toLowerCase() === email.toLowerCase())
  if (!vol) return []

  const { data: regs, error: regErr } = await supabase
    .from('signup_registrations')
    .select('signup_id, signups!inner(events!inner(starts_at, is_published, signup_mode))')
    .eq('volunteer_id', vol.id)
  if (regErr) throw new Error(regErr.message)

  const now = Date.now()
  const ids = new Set<string>()
  for (const r of regs ?? []) {
    const ev = (r.signups as unknown as { events: { starts_at: string; is_published: boolean; signup_mode: string } }).events
    if (ev.is_published && ev.signup_mode === 'internal' && new Date(ev.starts_at).getTime() > now) {
      ids.add(r.signup_id as string)
    }
  }
  return [...ids].map((signupId) => ({ signupId, volunteerId: vol.id as string }))
}
