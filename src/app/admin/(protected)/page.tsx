import Link from 'next/link'
import { createSupabaseServerClient } from '@/lib/supabase/server'

export const metadata = { title: 'Dashboard · Admin' }

type Card = { href: string; label: string; blurb: string }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

type SignupRow = {
  signups: {
    capacity: number | null
    signup_spots: { id: string; capacity: number | null }[]
    signup_registrations: { spot_id: string | null; places: number }[]
  } | { capacity: number | null; signup_spots: { id: string; capacity: number | null }[]; signup_registrations: { spot_id: string | null; places: number }[] }[] | null
}

// Counts for the volunteer cards. "Needs volunteers" = an upcoming sign-up
// with at least one limited spot (or the overall limit) not yet full —
// the same rule as the Sign-ups screen's highlighted spots.
async function volunteerCounts(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>) {
  const [ev, vol, coord] = await Promise.all([
    supabase.from('events')
      .select('signups!inner(capacity, signup_spots(id, capacity), signup_registrations(spot_id, places))')
      .eq('signup_mode', 'internal')
      .gte('starts_at', new Date().toISOString()),
    supabase.from('volunteers').select('id', { count: 'exact', head: true }).eq('hidden', false),
    supabase.from('coordinators').select('id', { count: 'exact', head: true }).eq('hidden', false),
  ])
  const rows = (ev.data ?? []) as unknown as SignupRow[]
  let need = 0
  for (const row of rows) {
    const su = Array.isArray(row.signups) ? row.signups[0] : row.signups
    if (!su) continue
    const regs = su.signup_registrations ?? []
    const filled = (spotId: string | null) => regs.filter((r) => r.spot_id === spotId).reduce((n, r) => n + r.places, 0)
    const spots = su.signup_spots ?? []
    const needs = spots.length > 0
      ? spots.some((s) => s.capacity != null && filled(s.id) < s.capacity)
      : su.capacity != null && filled(null) < su.capacity
    if (needs) need++
  }
  return { upcoming: rows.length, need, volunteers: vol.count ?? 0, coordinators: coord.count ?? 0 }
}

function buildCards(c: Awaited<ReturnType<typeof volunteerCounts>>): Card[] {
  return [
    {
      href: '/admin/events',
      label: 'Events',
      blurb: 'Meetings, activities, and charity events shown across the site.',
    },
    {
      href: '/admin/signups',
      label: 'Sign-ups',
      blurb: `${plural(c.upcoming, 'upcoming sign-up')} · ${c.need} need${c.need === 1 ? 's' : ''} volunteers`,
    },
    {
      href: '/admin/volunteers',
      label: 'Volunteers',
      blurb: `${plural(c.volunteers, 'volunteer')} in the directory.`,
    },
    {
      href: '/admin/coordinators',
      label: 'Coordinators',
      blurb: `${plural(c.coordinators, 'coordinator')} who get alerts and reports.`,
    },
    ...STATIC_CARDS,
  ]
}

const STATIC_CARDS: Card[] = [
  {
    href: '/admin/officers',
    label: 'Officers',
    blurb: 'Officers, trustees, and directors on the Officers page.',
  },
  {
    href: '/admin/charities',
    label: 'Charities',
    blurb: 'Ministries and charities the council supports.',
  },
]

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const passwordUpdated = (await searchParams).password === 'updated'
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, email')
    .eq('id', user!.id)
    .single()

  const cards = buildCards(await volunteerCounts(supabase))
  const name = profile?.display_name?.trim() || profile?.email?.split('@')[0] || 'Knight'

  return (
    <div className="dash">
      {passwordUpdated && <p className="dash-notice" role="status">Password updated</p>}
      <span className="dash-eyebrow">Presentation Council #6033</span>
      <h1 className="dash-title">Welcome, {name}.</h1>
      <p className="dash-lede">
        This is your home base for keeping the council website current. Choose a section
        below to get started — editing tools arrive here section by section.
      </p>

      <div className="dash-grid">
        {cards.map((c) => (
          <Link key={c.href} href={c.href} className="dash-card">
            <span className="dash-card-label">{c.label}</span>
            <span className="dash-card-blurb">{c.blurb}</span>
            <span className="dash-card-cta">Open →</span>
          </Link>
        ))}
      </div>

      <style>{`
        .dash { max-width: 940px; }
        .dash-notice {
          margin: 0 0 22px; padding: 10px 14px; border-radius: 7px; font-size: 14px; font-weight: 600;
          background: #e9f6ec; color: #1c6b34; border: 1px solid #b9e0c4;
        }
        .dash-eyebrow {
          font-family: var(--font-sans); font-size: 12px; font-weight: 700;
          letter-spacing: .16em; text-transform: uppercase; color: var(--color-gold-dark);
        }
        .dash-title { font-size: 34px; margin: 10px 0 12px; color: var(--color-navy); }
        .dash-lede { color: var(--color-ink-soft); font-size: 17px; line-height: 1.6; margin: 0 0 34px; max-width: 640px; }
        .dash-grid {
          display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 18px;
        }
        .dash-card {
          display: flex; flex-direction: column; gap: 8px;
          background: #fff; border: 1px solid var(--color-border); border-radius: 12px;
          padding: 24px 22px; text-decoration: none; box-shadow: var(--shadow-card);
          border-top: 3px solid var(--color-gold); transition: transform .12s, box-shadow .12s;
        }
        .dash-card:hover { transform: translateY(-2px); box-shadow: var(--shadow-lift); text-decoration: none; }
        .dash-card-label { font-family: var(--font-serif); font-size: 21px; font-weight: 600; color: var(--color-navy); }
        .dash-card-blurb { color: var(--color-ink-soft); font-size: 14.5px; line-height: 1.5; flex: 1; }
        .dash-card-cta { font-size: 14px; font-weight: 700; color: var(--color-gold-dark); margin-top: 6px; }
      `}</style>
    </div>
  )
}
