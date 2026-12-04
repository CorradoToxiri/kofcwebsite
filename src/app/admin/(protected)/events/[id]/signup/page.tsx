import Link from 'next/link'
import { notFound } from 'next/navigation'
import { headers } from 'next/headers'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import type { Coordinator, Event, Signup, SignupSpot } from '@/lib/supabase/types'
import { sortSpots } from '@/lib/signups/spotOrder'
import { countPlaces } from '@/lib/signups/counts'
import { TZ } from '@/lib/utils/dates'
import ShareLink from './_components/ShareLink'
import SignupEditor, { type CopySource, type SpotWithCount } from './_components/SignupEditor'

export const metadata = { title: 'Sign-up · Admin' }

// "Sat, Jan 16, 2027 · 10:00 AM" — monthly events share titles, the date tells them apart.
function headingDate(iso: string): string {
  const d = new Date(iso)
  const date = d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ })
  const time = d.toLocaleString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ })
  return `${date} · ${time}`
}

// Base URL of the site as this request reached it: https://www.kofc6033.org in
// production, http://localhost:3000 locally, the preview URL on Vercel previews.
async function siteOrigin(): Promise<string> {
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'www.kofc6033.org'
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
  const proto = h.get('x-forwarded-proto')?.split(',')[0]?.trim() ?? (isLocal ? 'http' : 'https')
  return `${proto}://${host}`
}

const BANNER: Record<string, string> = {
  saved: 'Sign-up saved.',
  copied: 'Sign-up copied. Check the spot dates and times, then save any changes.',
}

export default async function EventSignupPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ done?: string }>
}) {
  const [{ id }, { done }] = await Promise.all([params, searchParams])
  const supabase = await createSupabaseServerClient()

  const { data: eventData } = await supabase.from('events').select('*').eq('id', id).maybeSingle()
  if (!eventData) notFound()
  const event = eventData as Event

  const header = (
    <div className="evp-head">
      <div>
        <span className="evp-eyebrow">Council calendar</span>
        <h1 className="evp-title">Sign-up: {event.title} — {headingDate(event.starts_at)}</h1>
        <Link href={`/admin/events/${id}/edit`} className="evp-back">← Back to event</Link>
      </div>
    </div>
  )

  if (event.signup_mode !== 'internal') {
    return (
      <div className="evp">
        {header}
        <div className="evp-notice">
          This event doesn&apos;t use the built-in sign-up. To set one up, open the event,
          choose <strong>Built-in sign-up</strong> under Sign-up, and click <strong>Set up sign-up →</strong>.
        </div>
        <PageStyles />
      </div>
    )
  }

  // The event editor creates the sign-up record when Built-in is chosen; make
  // sure it exists in case that step was interrupted.
  let { data: signupData } = await supabase.from('signups').select('*').eq('event_id', id).maybeSingle()
  if (!signupData) {
    await supabase.from('signups').upsert({ event_id: id }, { onConflict: 'event_id', ignoreDuplicates: true })
    ;({ data: signupData } = await supabase.from('signups').select('*').eq('event_id', id).maybeSingle())
  }
  if (!signupData) {
    return (
      <div className="evp">
        {header}
        <div className="evp-notice">Couldn&apos;t load this sign-up. Please reload the page.</div>
        <PageStyles />
      </div>
    )
  }
  const signup = signupData as Signup

  const [spotsRes, regsRes, coordsRes, ticksRes, sourcesRes] = await Promise.all([
    supabase.from('signup_spots').select('*').eq('signup_id', signup.id)
      .order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
    supabase.from('signup_registrations').select('spot_id, places').eq('signup_id', signup.id),
    supabase.from('coordinators').select('*').order('full_name', { ascending: true }),
    supabase.from('signup_coordinators').select('coordinator_id').eq('signup_id', signup.id),
    supabase.from('events').select('id, title, starts_at, signups!inner(id, email_required, phone_required)')
      .eq('signup_mode', 'internal').neq('id', id)
      .order('starts_at', { ascending: false }),
  ])

  // Counts are PLACES, not registrations (spec §1).
  const regs = (regsRes.data ?? []) as { spot_id: string | null; places: number }[]
  const placesCount = countPlaces(regs)
  const wholeEventPlaces = countPlaces(regs.filter((r) => r.spot_id == null))
  const perSpot = new Map<string, number>()
  for (const r of regs) if (r.spot_id) perSpot.set(r.spot_id, (perSpot.get(r.spot_id) ?? 0) + r.places)

  const spots: SpotWithCount[] = sortSpots((spotsRes.data ?? []) as SignupSpot[]).map((s) => ({
    ...s,
    placesCount: perSpot.get(s.id) ?? 0,
  }))
  const coordinators = (coordsRes.data ?? []) as Coordinator[]
  const tickedIds = ((ticksRes.data ?? []) as { coordinator_id: string }[]).map((t) => t.coordinator_id)
  type SourceRow = {
    id: string; title: string; starts_at: string
    signups: { email_required: boolean; phone_required: boolean } | { email_required: boolean; phone_required: boolean }[]
  }
  const copySources = ((sourcesRes.data ?? []) as SourceRow[]).map((row): CopySource => {
    const su = Array.isArray(row.signups) ? row.signups[0] : row.signups
    return {
      id: row.id, title: row.title, startsAt: row.starts_at,
      emailRequired: Boolean(su?.email_required), phoneRequired: Boolean(su?.phone_required),
    }
  })

  // Remount the editor whenever the saved data changes (after Save or Copy),
  // so its local form state always starts from what's in the database.
  const editorKey = [
    signup.updated_at,
    ...spots.map((s) => `${s.id}:${s.updated_at}`),
    ...tickedIds.slice().sort(),
    coordinators.length,
  ].join('|')

  const banner = done ? BANNER[done] : null

  return (
    <div className="evp">
      {header}
      {banner && <div className="evp-success" role="status">{banner}</div>}
      <ShareLink url={`${await siteOrigin()}/volunteer/${event.slug}`} isPublished={event.is_published} />
      <SignupEditor
        key={editorKey}
        eventId={id}
        eventStartsAt={event.starts_at}
        signup={signup}
        spots={spots}
        placesCount={placesCount}
        wholeEventPlaces={wholeEventPlaces}
        coordinators={coordinators}
        tickedIds={tickedIds}
        copySources={copySources}
      />
      <PageStyles />
    </div>
  )
}

function PageStyles() {
  return (
    <style>{`
      .evp-eyebrow { font-family: var(--font-sans); font-size: 12px; font-weight: 700;
        letter-spacing: .16em; text-transform: uppercase; color: var(--color-gold-dark); }
      .evp-title { font-size: 30px; margin: 8px 0 6px; color: var(--color-navy); }
      .evp-back { display: inline-block; font-size: 13.5px; font-weight: 600; color: var(--color-navy);
        margin-bottom: 22px; }
      .evp-notice { max-width: 720px; background: #fff; border: 1px solid var(--color-border);
        border-radius: 12px; padding: 24px 26px; font-size: 15px; line-height: 1.55; color: var(--color-ink); }
      .evp-success { max-width: 760px; background: #E4F5E9; border: 1px solid #B9E3C6; color: #1F7A3D;
        border-radius: 8px; padding: 12px 16px; font-size: 14px; margin-bottom: 20px; }
    `}</style>
  )
}
