import 'server-only'
import { createSupabaseServiceClient } from '@/lib/supabase/service'
import type { CreateTokenResult, ManageView } from '@/lib/supabase/types'
import { dailyEmailLimit, emailsLeftToday, sendEmail } from './send'
import { manageUrl, publicSignupUrl } from './siteUrl'
import { eventCancelledEmail, eventRescheduledEmail, reminderEmail } from './templates'

// Admin notices to everyone signed up for an event (spec §7): "has been
// cancelled" (sent before the event is deleted) and "has a new date/time"
// (sent after the event is saved and its spots moved). One email per person,
// listing all of their spots, to the volunteer record's email.

export type NoticeKind = 'cancelled' | 'rescheduled' | 'reminder'

type Person = { volunteerId: string; email: string | null }

type Audience = { signupId: string; eventTitle: string; people: Person[]; places: number }

async function getAudience(eventId: string): Promise<Audience | null> {
  const { data, error } = await createSupabaseServiceClient()
    .from('signups')
    .select('id, events(title), signup_registrations(volunteer_id, places, volunteers(email))')
    .eq('event_id', eventId)
    .maybeSingle()
  if (error) throw new Error(`notice audience read failed: ${error.message}`)
  if (!data) return null
  const regs = (data.signup_registrations ?? []) as unknown as {
    volunteer_id: string
    places: number
    volunteers: { email: string | null } | null
  }[]
  const byVolunteer = new Map<string, Person>()
  for (const r of regs) {
    if (!byVolunteer.has(r.volunteer_id)) {
      byVolunteer.set(r.volunteer_id, { volunteerId: r.volunteer_id, email: r.volunteers?.email ?? null })
    }
  }
  const ev = data.events as unknown as { title: string } | null
  return {
    signupId: data.id,
    eventTitle: ev?.title ?? '',
    people: [...byVolunteer.values()],
    places: regs.reduce((n, r) => n + (r.places ?? 0), 0),
  }
}

export type NoticeCounts = {
  places: number         // people signed up, counting places (spec §1)
  withEmail: number      // people who'll get the email
  withoutEmail: number   // people signed up with no email on file
  dailyLimit: number | null  // RESEND_DAILY_LIMIT; null = no daily limit
  emailsLeft: number | null  // estimate of today's remaining quota; null = no daily limit
}

export async function noticeCounts(eventId: string): Promise<NoticeCounts> {
  const a = await getAudience(eventId)
  const people = a?.people ?? []
  const withEmail = people.filter((p) => p.email).length
  return {
    places: a?.places ?? 0,
    withEmail,
    withoutEmail: people.length - withEmail,
    dailyLimit: dailyEmailLimit(),
    emailsLeft: withEmail > 0 ? await emailsLeftToday() : null,
  }
}

export type NoticeResult = { sent: number; failed: string[] }

// Two at a time: Resend's default rate limit is a few requests a second, and
// sendEmail() retries a 429 after the Retry-After it gets back.
const CONCURRENCY = 2

export async function sendEventNotices(opts: {
  kind: NoticeKind
  eventId: string
  message: string | null
  actionId: string           // unique per admin action: the idempotency keys' base
  volunteerIds?: ReadonlySet<string>  // only these people (automatic reminders, 042)
}): Promise<NoticeResult> {
  const a = await getAudience(opts.eventId)
  if (!a) return { sent: 0, failed: [] }
  const queue = a.people.filter((p): p is Person & { email: string } =>
    Boolean(p.email) && (!opts.volunteerIds || opts.volunteerIds.has(p.volunteerId)))
  const message = opts.message?.trim() || null
  const service = createSupabaseServiceClient()
  let sent = 0
  const failed: string[] = []

  async function sendOne(person: Person & { email: string }) {
    try {
      const { data, error } = await service.rpc('manage_view', {
        p_signup_id: a!.signupId,
        p_volunteer_id: person.volunteerId,
      })
      if (error) throw new Error(`manage_view failed: ${error.message}`)
      const view = data as ManageView | null
      if (!view || view.registrations.length === 0) return // cancelled meanwhile

      let email
      if (opts.kind === 'cancelled') {
        email = eventCancelledEmail(view, message)
      } else {
        const t = await service.rpc('create_manage_token', {
          p_signup_id: a!.signupId,
          p_volunteer_id: person.volunteerId,
        })
        if (t.error) throw new Error(`create_manage_token failed: ${t.error.message}`)
        const tok = t.data as CreateTokenResult
        if (tok.status !== 'ok') throw new Error(`create_manage_token: ${tok.status}`)
        const links = { manage: manageUrl(tok.token), publicPage: publicSignupUrl(view.event.slug) }
        email = opts.kind === 'reminder'
          ? reminderEmail(view, links, message)
          : eventRescheduledEmail(view, links, message)
      }

      const r = await sendEmail({
        type: opts.kind === 'cancelled' ? 'event_cancelled' : opts.kind === 'reminder' ? 'reminder' : 'event_rescheduled',
        to: person.email,
        ...email,
        idempotencyKey: `event_${opts.kind}:${opts.actionId}:${person.volunteerId}`,
        signupId: a!.signupId,
        eventTitle: view.event.title,
      })
      if (r.ok) sent++
      else failed.push(person.email)
    } catch (e) {
      console.error(`event ${opts.kind} notice failed`, e)
      failed.push(person.email)
    }
  }

  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
      while (next < queue.length) await sendOne(queue[next++])
    }),
  )
  return { sent, failed }
}

// "Send reminder" (spec §9) and the automatic reminders (042): one email per
// person with an email on file, listing all their spots.
//   - volunteerIds: only these people (default everyone signed up);
//   - recordSentAt: write reminder_sent_at (default true). The automatic run
//     passes false: reminder_sent_at means "last MANUAL reminder".
export async function sendSignupReminders(
  signupId: string,
  opts: { message?: string | null; actionId: string; volunteerIds?: ReadonlySet<string>; recordSentAt?: boolean },
): Promise<NoticeResult & { ok: boolean }> {
  const service = createSupabaseServiceClient()
  const { data, error } = await service.from('signups').select('event_id').eq('id', signupId).maybeSingle()
  if (error || !data) return { ok: false, sent: 0, failed: [] }
  const r = await sendEventNotices({
    kind: 'reminder',
    eventId: data.event_id as string,
    message: opts.message ?? null,
    actionId: opts.actionId,
    volunteerIds: opts.volunteerIds,
  })
  if (r.sent > 0 && opts.recordSentAt !== false) {
    const u = await service.from('signups').update({ reminder_sent_at: new Date().toISOString() }).eq('id', signupId)
    if (u.error) console.error('reminder_sent_at update failed', u.error.message)
  }
  return { ok: true, ...r }
}
