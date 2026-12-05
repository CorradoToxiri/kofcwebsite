import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { formatSpotWhen } from '@/lib/signups/format'
import { TZ } from '@/lib/utils/dates'
import type { Volunteer } from '@/lib/supabase/types'
import VolunteerDetail, { type VolunteerSignup } from '../_components/VolunteerDetail'

export const metadata = { title: 'Volunteer · Admin' }

type Raw = {
  id: string; places: number; full_name: string; created_at: string
  signup_spots: { name: string | null; starts_at: string | null; ends_at: string | null } | null
  signups: { event_id: string; events: { title: string; starts_at: string } | null } | null
}

export default async function AdminVolunteerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const supabase = await createSupabaseServerClient()
  const [vRes, rRes] = await Promise.all([
    supabase.from('volunteers').select('*').eq('id', id).maybeSingle(),
    supabase.from('signup_registrations')
      .select('id, places, full_name, created_at, signup_spots(name, starts_at, ends_at), signups(event_id, events(title, starts_at))')
      .eq('volunteer_id', id),
  ])
  if (!vRes.data) notFound()
  const volunteer = vRes.data as Volunteer

  const signups: VolunteerSignup[] = ((rRes.data ?? []) as unknown as Raw[])
    .map((r) => {
      const ev = r.signups?.events
      const spot = r.signup_spots
      return {
        id: r.id,
        eventId: r.signups?.event_id ?? '',
        eventTitle: ev?.title ?? '(deleted event)',
        eventStartsAt: ev?.starts_at ?? '',
        eventDate: ev ? new Date(ev.starts_at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ }) : '',
        spot: spot ? (spot.name?.trim() || formatSpotWhen(spot.starts_at, spot.ends_at) || 'Spot') : null,
        places: r.places,
        nameOnSignup: r.full_name,
      }
    })
    .sort((a, b) => b.eventStartsAt.localeCompare(a.eventStartsAt))

  return (
    <div className="evp">
      <span className="evp-eyebrow">Volunteer</span>
      <h1 className="evp-title">{volunteer.full_name}</h1>
      <Link href="/admin/volunteers" className="evp-back">← All volunteers</Link>
      <VolunteerDetail volunteer={volunteer} signups={signups} />
      <style>{`
        .evp-eyebrow { font-family: var(--font-sans); font-size: 12px; font-weight: 700;
          letter-spacing: .16em; text-transform: uppercase; color: var(--color-gold-dark); }
        .evp-title { font-size: 30px; margin: 8px 0 6px; color: var(--color-navy); overflow-wrap: anywhere; }
        .evp-back { display: inline-block; font-size: 13.5px; font-weight: 600; color: var(--color-navy); margin-bottom: 22px; }
      `}</style>
    </div>
  )
}
