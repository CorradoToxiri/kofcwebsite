import 'server-only'
import { createSupabaseServiceClient } from '@/lib/supabase/service'
import { sortSpots } from '@/lib/signups/spotOrder'
import { countPlaces, filledLabel, peopleLabel } from '@/lib/signups/counts'
import { formatSpotWhen } from '@/lib/signups/format'
import { TZ } from '@/lib/utils/dates'
import { tickedCoordinators } from './notify'
import { sendEmail } from './send'
import { reportEmail, type ReportGroup, type ReportInput, type ReportRow } from './templates'

// "Send report" (spec §8, §9): the volunteer list for one sign-up, as an
// HTML email plus a CSV attachment, to the sign-up's ticked coordinators.

type Spot = { id: string; name: string | null; starts_at: string | null; ends_at: string | null; capacity: number | null; sort_order: number }
type Reg = {
  spot_id: string | null; full_name: string; places: number; other_names: string | null; note: string | null
  source: 'public' | 'admin'; created_at: string
  volunteers: { email: string | null; phone: string | null } | null
}

export type ReportData = {
  input: ReportInput
  csv: Buffer
  filename: string
  signupId: string
  eventTitle: string
}

// "2026-12-05 14:30" in New York time (sorts and reads well in Excel).
function csvDateTime(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso))
  const g = (t: string) => parts.find((x) => x.type === t)?.value ?? ''
  return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')}`
}

// A phone written with separators ("+1 201 555 0199"): Excel shows it as
// text as-is. Without separators ("+12015550199") Excel turns it into 1.2E+10.
const SEPARATED_PHONE = /^[+-]?[\d().\s-]*\d[().\s-][\d().\s-]*$/

// One CSV field. Quotes when needed; a text value Excel could read as a
// formula (starting with = @, or + - other than a separated phone) gets a
// leading apostrophe so it's shown as text.
function csvField(v: string | number | null | undefined): string {
  if (typeof v === 'number') return String(v)
  let s = v ?? ''
  if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !SEPARATED_PHONE.test(s))) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export async function buildReport(signupId: string): Promise<ReportData | null> {
  const { data, error } = await createSupabaseServiceClient()
    .from('signups')
    .select(`id, capacity,
      events(title, slug, starts_at, ends_at, location_name, location_address),
      signup_spots(id, name, starts_at, ends_at, capacity, sort_order),
      signup_registrations(spot_id, full_name, places, other_names, note, source, created_at, volunteers(email, phone))`)
    .eq('id', signupId)
    .maybeSingle()
  if (error) throw new Error(`report read failed: ${error.message}`)
  if (!data) return null

  const ev = data.events as unknown as {
    title: string; slug: string; starts_at: string; ends_at: string | null
    location_name: string | null; location_address: string | null
  }
  const spots = sortSpots((data.signup_spots ?? []) as Spot[])
  const regs = ((data.signup_registrations ?? []) as unknown as Reg[])
    .slice()
    .sort((a, b) => a.created_at.localeCompare(b.created_at))

  const row = (r: Reg): ReportRow => ({
    name: r.full_name,
    places: r.places,
    otherNames: r.other_names,
    email: r.volunteers?.email ?? null,
    phone: r.volunteers?.phone ?? null,
    note: r.note,
  })

  let groups: ReportGroup[]
  let total: string
  if (spots.length > 0) {
    groups = spots.map((s) => {
      const mine = regs.filter((r) => r.spot_id === s.id)
      return {
        title: s.name,
        when: formatSpotWhen(s.starts_at, s.ends_at),
        count: filledLabel(countPlaces(mine), s.capacity),
        rows: mine.map(row),
      }
    })
    const places = countPlaces(regs)
    const caps = spots.map((s) => s.capacity)
    const allLimited = caps.every((c) => c != null)
    total = allLimited
      ? `${places} of ${caps.reduce((n, c) => n! + c!, 0)} places filled`
      : `${peopleLabel(places)} signed up`
  } else {
    const places = countPlaces(regs)
    groups = [{ title: null, when: null, count: filledLabel(places, data.capacity), rows: regs.map(row) }]
    total = data.capacity != null ? `${places} of ${data.capacity} places filled` : `${peopleLabel(places)} signed up`
  }

  // CSV: one row per registration.
  const spotById = new Map(spots.map((s) => [s.id, s]))
  const header = ['Spot', 'Spot date/time', 'Name', 'People', 'Other names', 'Email', 'Phone', 'Note', 'Source', 'Signed up at']
  const ordered = spots.length > 0 ? spots.flatMap((s) => regs.filter((r) => r.spot_id === s.id)) : regs
  const lines = [header, ...ordered.map((r) => {
    const s = r.spot_id ? spotById.get(r.spot_id) : null
    return [
      s ? s.name ?? '' : ev.title,
      s ? formatSpotWhen(s.starts_at, s.ends_at) ?? '' : '',
      r.full_name,
      r.places,
      r.other_names ?? '',
      r.volunteers?.email ?? '',
      r.volunteers?.phone ?? '',
      r.note ?? '',
      r.source === 'admin' ? 'Admin' : 'Public',
      csvDateTime(r.created_at),
    ]
  })]
  // UTF-8 with BOM and CRLF line ends, so Excel opens it with accents intact.
  const csv = Buffer.from('﻿' + lines.map((l) => l.map(csvField).join(',')).join('\r\n') + '\r\n', 'utf8')
  const filename = `signup-${ev.slug}-${csvDateTime(new Date().toISOString()).slice(0, 10)}.csv`

  return {
    input: {
      event: { title: ev.title, starts_at: ev.starts_at, ends_at: ev.ends_at, location_name: ev.location_name, location_address: ev.location_address },
      groups,
      total,
    },
    csv,
    filename,
    signupId,
    eventTitle: ev.title,
  }
}

export type ReportResult =
  | { ok: true; sent: string[]; failed: string[] }
  | { ok: false; error: string }

// One email per recipient (each sees only their own address); Reply-To is
// the council address (send.ts default). Records report_sent_at (also for
// the automatic run, which passes an intro line).
export async function sendSignupReport(
  signupId: string,
  actionId: string,
  opts: { intro?: string | null } = {},
): Promise<ReportResult> {
  const report = await buildReport(signupId)
  if (!report) return { ok: false, error: 'This sign-up no longer exists.' }
  const recipients = await tickedCoordinators(signupId)
  if (recipients.length === 0) return { ok: false, error: 'Tick at least one recipient.' }

  const email = reportEmail(report.input, opts.intro)
  const sent: string[] = []
  const failed: string[] = []
  for (const c of recipients) {
    const r = await sendEmail({
      type: 'report',
      to: c.email,
      ...email,
      idempotencyKey: `report:${actionId}:${c.id}`,
      signupId,
      eventTitle: report.eventTitle,
      attachments: [{ filename: report.filename, content: report.csv, contentType: 'text/csv; charset=utf-8' }],
    })
    ;(r.ok ? sent : failed).push(c.email)
  }
  if (sent.length > 0) {
    const u = await createSupabaseServiceClient()
      .from('signups').update({ report_sent_at: new Date().toISOString() }).eq('id', signupId)
    if (u.error) console.error('report_sent_at update failed', u.error.message)
  }
  return { ok: true, sent, failed }
}
