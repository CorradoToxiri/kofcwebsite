import 'server-only'
import { createSupabaseServiceClient } from '@/lib/supabase/service'
import { addDays, longWeekdayDate, zonedDate, zonedDayRange } from '@/lib/utils/dates'
import { sendSignupReminders } from './eventNotices'
import { tickedCoordinators } from './notify'
import { sendSignupReport } from './report'

// Automatic reminders (spec §7 "Automatic reminders", 042). Called once each
// morning by the Vercel Cron job (/api/cron/reminders). For each built-in
// sign-up with auto_reminder on and at least one spot tomorrow (Eastern):
//   1. volunteers with an email booked on tomorrow's spots get the normal
//      reminder email with a fixed message — skipped if an admin sent a
//      manual reminder yesterday or today;
//   2. the ticked coordinators get the normal report with an intro line,
//      even if nobody is signed up.
// A sign-up is claimed for the day (signup_auto_runs row) before anything
// is sent, so a second call the same day sends nothing.

export const AUTO_REMINDER_MESSAGE = 'One of your sign-ups for this event is coming up tomorrow.'

export type AutoRunItem = {
  signupId: string
  eventTitle: string
  status: 'sent' | 'would_send' | 'already_ran' | 'error'
  reminders: number               // sent (or, dry run, would be sent)
  remindersFailed: number
  remindersSkippedManual: boolean
  volunteers?: string[]           // dry run only: who would get a reminder
  report: boolean                 // report sent (or would be sent)
  reportRecipients: number
  error?: string
}

export type AutoRunSummary = {
  tomorrow: string                // "YYYY-MM-DD"
  dryRun: boolean
  signups: AutoRunItem[]
}

type Candidate = {
  id: string
  auto_reminder: boolean
  reminder_sent_at: string | null
  events: { title: string; starts_at: string; signup_mode: string } | null
  signup_spots: { id: string; starts_at: string | null }[]
  signup_registrations: { volunteer_id: string; spot_id: string | null; volunteers: { email: string | null } | null }[]
}

// Sign-ups that may have a spot on `day`: a dated spot that day, or an
// event starting that day (undated spots / no spots use the event's date).
async function candidateIds(day: string): Promise<string[]> {
  const service = createSupabaseServiceClient()
  const { start, end } = zonedDayRange(day)
  const [spots, events] = await Promise.all([
    service.from('signup_spots').select('signup_id').gte('starts_at', start).lt('starts_at', end),
    service.from('events').select('signups(id)').eq('signup_mode', 'internal').gte('starts_at', start).lt('starts_at', end),
  ])
  if (spots.error) throw new Error(`spot read failed: ${spots.error.message}`)
  if (events.error) throw new Error(`event read failed: ${events.error.message}`)
  const ids = new Set<string>(spots.data.map((s) => s.signup_id as string))
  for (const e of events.data) {
    const s = e.signups as unknown as { id: string } | { id: string }[] | null
    for (const x of Array.isArray(s) ? s : s ? [s] : []) ids.add(x.id)
  }
  return [...ids]
}

export async function runAutoReminders(opts: { tomorrow: string; dryRun: boolean }): Promise<AutoRunSummary> {
  const { tomorrow, dryRun } = opts
  const today = addDays(tomorrow, -1)
  const yesterday = addDays(tomorrow, -2)
  const service = createSupabaseServiceClient()
  const summary: AutoRunSummary = { tomorrow, dryRun, signups: [] }

  const ids = await candidateIds(tomorrow)
  if (ids.length === 0) return summary
  const { data, error } = await service
    .from('signups')
    .select(`id, auto_reminder, reminder_sent_at,
      events(title, starts_at, signup_mode),
      signup_spots(id, starts_at),
      signup_registrations(volunteer_id, spot_id, volunteers(email))`)
    .in('id', ids)
    .eq('auto_reminder', true)
  if (error) throw new Error(`sign-up read failed: ${error.message}`)

  for (const s of (data ?? []) as unknown as Candidate[]) {
    const ev = s.events
    if (!ev || ev.signup_mode !== 'internal') continue
    const eventDay = zonedDate(ev.starts_at)

    // Tomorrow's spots (undated spot = event date); no spots = the event.
    let regs: Candidate['signup_registrations']
    if (s.signup_spots.length > 0) {
      const spotIds = new Set(s.signup_spots
        .filter((sp) => (sp.starts_at ? zonedDate(sp.starts_at) : eventDay) === tomorrow)
        .map((sp) => sp.id))
      if (spotIds.size === 0) continue
      regs = s.signup_registrations.filter((r) => r.spot_id && spotIds.has(r.spot_id))
    } else {
      if (eventDay !== tomorrow) continue
      regs = s.signup_registrations
    }

    const item: AutoRunItem = {
      signupId: s.id,
      eventTitle: ev.title,
      status: dryRun ? 'would_send' : 'sent',
      reminders: 0,
      remindersFailed: 0,
      remindersSkippedManual: false,
      report: false,
      reportRecipients: 0,
    }
    summary.signups.push(item)

    try {
      const manualDay = s.reminder_sent_at ? zonedDate(s.reminder_sent_at) : null
      item.remindersSkippedManual = manualDay === today || manualDay === yesterday
      const volunteerIds = new Set(regs.filter((r) => r.volunteers?.email).map((r) => r.volunteer_id))
      const coordinators = await tickedCoordinators(s.id)
      item.reportRecipients = coordinators.length

      if (dryRun) {
        const existing = await service.from('signup_auto_runs').select('signup_id')
          .eq('signup_id', s.id).eq('run_date', tomorrow).maybeSingle()
        if (existing.error) throw new Error(`run read failed: ${existing.error.message}`)
        if (existing.data) item.status = 'already_ran'
        if (!item.remindersSkippedManual) {
          item.reminders = volunteerIds.size
          const emails = new Map(regs.map((r) => [r.volunteer_id, r.volunteers?.email ?? '']))
          item.volunteers = [...volunteerIds].map((v) => emails.get(v)!)
        }
        item.report = coordinators.length > 0
        continue
      }

      // Claim the day. No row back = another call already handled it.
      const claim = await service.from('signup_auto_runs')
        .upsert(
          { signup_id: s.id, run_date: tomorrow, reminders_skipped_manual: item.remindersSkippedManual },
          { onConflict: 'signup_id,run_date', ignoreDuplicates: true },
        )
        .select('signup_id')
      if (claim.error) throw new Error(`claim failed: ${claim.error.message}`)
      if (claim.data.length === 0) {
        item.status = 'already_ran'
        continue
      }

      // Deterministic action id (per sign-up and day): Resend's idempotency
      // keys back up the claim.
      const actionId = `auto:${tomorrow}:${s.id}`
      if (!item.remindersSkippedManual && volunteerIds.size > 0) {
        try {
          const r = await sendSignupReminders(s.id, {
            message: AUTO_REMINDER_MESSAGE,
            actionId,
            volunteerIds,
            recordSentAt: false,
          })
          item.reminders = r.sent
          item.remindersFailed = r.failed.length
        } catch (e) {
          item.status = 'error'
          item.error = `reminders: ${e instanceof Error ? e.message : String(e)}`
        }
      }

      if (coordinators.length > 0) {
        try {
          const r = await sendSignupReport(s.id, actionId, {
            intro: `Sent automatically — spots coming up tomorrow, ${longWeekdayDate(tomorrow)}.`,
          })
          item.report = r.ok && r.sent.length > 0
          if (!r.ok) throw new Error(r.error)
        } catch (e) {
          item.status = 'error'
          item.error = [item.error, `report: ${e instanceof Error ? e.message : String(e)}`].filter(Boolean).join('; ')
        }
      }

      const u = await service.from('signup_auto_runs')
        .update({ reminders_sent: item.reminders, reminders_failed: item.remindersFailed, report_sent: item.report })
        .eq('signup_id', s.id).eq('run_date', tomorrow)
      if (u.error) console.error('signup_auto_runs update failed', u.error.message)
    } catch (e) {
      item.status = 'error'
      item.error = e instanceof Error ? e.message : String(e)
      console.error(`automatic reminders failed for sign-up ${s.id}`, e)
    }
  }
  return summary
}
