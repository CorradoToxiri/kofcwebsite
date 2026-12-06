import { TZ } from '@/lib/utils/dates'

// Display formatting for the public sign-up page. Everything is America/New_York.
// Narrow no-break spaces that some ICU versions emit before AM/PM are replaced
// with plain spaces so server- and browser-rendered text match exactly.

function fmt(iso: string, opts: Intl.DateTimeFormatOptions): string {
  return new Date(iso).toLocaleString('en-US', { ...opts, timeZone: TZ }).replace(/[  ]/g, ' ')
}

function sameLocalDay(a: string, b: string): boolean {
  const d = (iso: string) => fmt(iso, { year: 'numeric', month: '2-digit', day: '2-digit' })
  return d(a) === d(b)
}

// "10:00 AM–2:00 PM" or "7:30–9:00 AM" (shared AM/PM written once)
function timeRange(startIso: string, endIso: string): string {
  const t1 = fmt(startIso, { hour: 'numeric', minute: '2-digit' })
  const t2 = fmt(endIso, { hour: 'numeric', minute: '2-digit' })
  const [c1, p1] = t1.split(' ')
  const [, p2] = t2.split(' ')
  return p1 === p2 ? `${c1}–${t2}` : `${t1}–${t2}`
}

// Event header: "Saturday, January 16, 2027 · 10:00 AM–2:00 PM"
// Multi-day: "Saturday, January 16, 2027, 10:00 AM – Sunday, January 17, 2027, 2:00 PM"
export function formatEventWhen(startsAt: string, endsAt: string | null): string {
  const date = fmt(startsAt, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  const t1 = fmt(startsAt, { hour: 'numeric', minute: '2-digit' })
  if (!endsAt) return `${date} · ${t1}`
  if (sameLocalDay(startsAt, endsAt)) return `${date} · ${timeRange(startsAt, endsAt)}`
  const endDate = fmt(endsAt, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  const t2 = fmt(endsAt, { hour: 'numeric', minute: '2-digit' })
  return `${date}, ${t1} – ${endDate}, ${t2}`
}

// Public list grouping: heading "Friday, June 26" and time-only "5:30–6:00 PM" / "6:00 PM".
export function formatSpotDateHeading(startsAt: string): string {
  return fmt(startsAt, { weekday: 'long', month: 'long', day: 'numeric' })
}

// Day key (yyyy-mm-dd, America/New_York) used to detect when the date changes.
export function spotDayKey(startsAt: string): string {
  return fmt(startsAt, { year: 'numeric', month: '2-digit', day: '2-digit' })
}

export function formatSpotTime(startsAt: string, endsAt: string | null): string {
  if (endsAt && sameLocalDay(startsAt, endsAt)) return timeRange(startsAt, endsAt)
  return fmt(startsAt, { hour: 'numeric', minute: '2-digit' })
}

// Spot: "Fri, Jan 15 · 7:30–9:00 AM" / "Fri, Jan 15 · 7:30 AM"
export function formatSpotWhen(startsAt: string | null, endsAt: string | null): string | null {
  if (!startsAt) return null
  const date = fmt(startsAt, { weekday: 'short', month: 'short', day: 'numeric' })
  if (endsAt && sameLocalDay(startsAt, endsAt)) return `${date} · ${timeRange(startsAt, endsAt)}`
  return `${date} · ${fmt(startsAt, { hour: 'numeric', minute: '2-digit' })}`
}
