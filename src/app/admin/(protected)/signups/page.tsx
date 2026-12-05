import Link from 'next/link'
import { connection } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { sortSpots } from '@/lib/signups/spotOrder'
import { countPlaces, peopleLabel } from '@/lib/signups/counts'
import { formatSpotWhen } from '@/lib/signups/format'
import { TZ } from '@/lib/utils/dates'
import AdminListStyles from '../_components/AdminListStyles'

export const metadata = { title: 'Sign-ups · Admin' }

type Raw = {
  id: string; title: string; starts_at: string; signup_deadline: string | null
  signups: {
    id: string; capacity: number | null
    signup_spots: { id: string; name: string | null; starts_at: string | null; ends_at: string | null; capacity: number | null; sort_order: number }[]
    signup_registrations: { spot_id: string | null; places: number }[]
    signup_coordinators: { coordinators: { hidden: boolean } | null }[]
  } | { id: string }[] | null
}
type SignupRaw = Exclude<Raw['signups'], null | { id: string }[]>

function dateLabel(iso: string, withTime = true): string {
  return new Date(iso).toLocaleString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}), timeZone: TZ,
  })
}

export default async function AdminSignupsPage({ searchParams }: { searchParams: Promise<{ past?: string }> }) {
  await connection()
  const { past } = await searchParams
  const showPast = past === '1'
  const now = new Date()
  const supabase = await createSupabaseServerClient()
  let query = supabase
    .from('events')
    .select(`id, title, starts_at, signup_deadline,
      signups!inner(id, capacity,
        signup_spots(id, name, starts_at, ends_at, capacity, sort_order),
        signup_registrations(spot_id, places),
        signup_coordinators(coordinators(hidden)))`)
    .eq('signup_mode', 'internal')
  query = showPast
    ? query.lt('starts_at', now.toISOString()).order('starts_at', { ascending: false }).limit(200)
    : query.gte('starts_at', now.toISOString()).order('starts_at', { ascending: true })
  const { data, error } = await query

  const rows = ((data ?? []) as unknown as Raw[]).map((ev) => {
    const su = (Array.isArray(ev.signups) ? ev.signups[0] : ev.signups) as SignupRaw
    const regs = su.signup_registrations ?? []
    const spots = sortSpots(su.signup_spots ?? []).map((s) => {
      const filled = countPlaces(regs.filter((r) => r.spot_id === s.id))
      return {
        id: s.id,
        label: s.name?.trim() || formatSpotWhen(s.starts_at, s.ends_at) || 'Spot',
        filled,
        capacity: s.capacity,
        full: s.capacity != null && filled >= s.capacity,
        needs: s.capacity != null && filled < s.capacity,
      }
    })
    const closes = ev.signup_deadline ?? ev.starts_at
    return {
      id: ev.id,
      title: ev.title,
      date: dateLabel(ev.starts_at),
      people: countPlaces(regs),
      capacity: su.capacity,
      spots,
      deadline: ev.signup_deadline ? dateLabel(ev.signup_deadline) : null,
      closed: new Date(closes) <= now,
      coordinators: (su.signup_coordinators ?? []).filter((t) => t.coordinators && !t.coordinators.hidden).length,
    }
  })

  return (
    <div className="evp">
      <div className="evp-head">
        <div>
          <span className="evp-eyebrow">Volunteer sign-ups</span>
          <h1 className="evp-title">Sign-ups</h1>
          <p className="evp-sub">{showPast ? 'Past events with a built-in sign-up, most recent first.' : 'Upcoming events with a built-in sign-up, soonest first.'}</p>
        </div>
        <Link href={showPast ? '/admin/signups' : '/admin/signups?past=1'} className="btn btn-secondary">
          {showPast ? 'Show upcoming' : 'Show past'}
        </Link>
      </div>
      <div className="alt">
        {error && <div className="alt-msg alt-msg-error">Couldn&apos;t load the sign-ups. Please reload the page.</div>}
        {!error && rows.length === 0 && (
          <div className="alt-card"><p className="alt-empty">{showPast ? 'No past sign-ups.' : 'No upcoming events with a built-in sign-up.'}</p></div>
        )}
        {rows.map((r) => (
          <Link key={r.id} href={`/admin/events/${r.id}/signup?tab=volunteers`} className="alt-card sov-item">
            <div className="sov-main">
              <div className="sov-date">{r.date}</div>
              <div className="sov-title">{r.title}</div>
              {r.spots.length > 0 && (
                <div className="sov-spots">
                  {r.spots.map((s, i) => (
                    <span key={s.id}>
                      {i > 0 && <span className="sov-sep"> · </span>}
                      <span className={s.full ? 'sov-full' : s.needs ? 'sov-needs' : undefined}>
                        {s.label} {s.full ? 'full' : s.capacity != null ? `${s.filled}/${s.capacity}` : s.filled}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>
            <dl className="sov-facts">
              <div><dt>People</dt><dd>{r.capacity != null && r.spots.length === 0 ? `${r.people} of ${r.capacity}` : peopleLabel(r.people)}</dd></div>
              <div>
                <dt>Sign-ups close</dt>
                <dd>{r.deadline ?? 'At the start'}{r.closed && <span className="sov-closed"> · closed</span>}</dd>
              </div>
              <div>
                <dt>Coordinators</dt>
                <dd className={r.coordinators === 0 ? 'alt-warn' : undefined}>{r.coordinators === 0 ? '⚠ None ticked' : r.coordinators}</dd>
              </div>
            </dl>
          </Link>
        ))}
      </div>
      <AdminListStyles />
      <style>{`
        .evp-head { display: flex; align-items: flex-start; justify-content: space-between;
          gap: 20px; margin-bottom: 22px; flex-wrap: wrap; max-width: 1100px; }
        .evp-eyebrow { font-family: var(--font-sans); font-size: 12px; font-weight: 700;
          letter-spacing: .16em; text-transform: uppercase; color: var(--color-gold-dark); }
        .evp-title { font-size: 30px; margin: 8px 0 0; color: var(--color-navy); }
        .evp-sub { font-size: 14.5px; color: var(--color-muted); margin: 8px 0 0; }
        .sov-item { display: flex; justify-content: space-between; gap: 20px; text-decoration: none; color: inherit;
          transition: border-color .15s; flex-wrap: wrap; }
        .sov-item:hover { border-color: var(--color-navy); }
        .sov-main { flex: 1 1 380px; min-width: 0; }
        .sov-date { font-size: 13px; font-weight: 600; color: var(--color-muted); }
        .sov-title { font-size: 17px; font-weight: 700; color: var(--color-navy); margin: 2px 0 6px; }
        .sov-spots { font-size: 14px; color: var(--color-ink); line-height: 1.6; }
        .sov-sep { color: var(--color-muted); }
        .sov-needs { background: #FFF6E0; color: #7A5A00; border-radius: 4px; padding: 0 4px; font-weight: 600; }
        .sov-full { color: #1F7A3D; font-weight: 600; }
        .sov-facts { display: grid; grid-template-columns: repeat(3, auto); gap: 4px 22px; margin: 0; align-content: start; }
        .sov-facts dt { font-size: 11.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--color-muted); }
        .sov-facts dd { margin: 2px 0 0; font-size: 14px; color: var(--color-ink); white-space: nowrap; }
        .sov-closed { color: var(--color-kofc-red); font-weight: 600; }
        @media (max-width: 720px) { .sov-facts { grid-template-columns: 1fr 1fr; } }
      `}</style>
    </div>
  )
}
