import { createSupabaseServerClient } from '@/lib/supabase/server'
import type { Coordinator } from '@/lib/supabase/types'
import CoordinatorsTable, { type CoordinatorRow } from './_components/CoordinatorsTable'

export const metadata = { title: 'Coordinators · Admin' }

async function loadRows(): Promise<CoordinatorRow[]> {
  const supabase = await createSupabaseServerClient()
  const [coordsRes, ticksRes] = await Promise.all([
    supabase.from('coordinators').select('*').order('full_name', { ascending: true }),
    supabase.from('signup_coordinators').select('coordinator_id, signups!inner(events!inner(starts_at))'),
  ])
  const now = Date.now()
  const counts = new Map<string, { upcoming: number; total: number }>()
  type Tick = { coordinator_id: string; signups: { events: { starts_at: string } | null } | null }
  for (const t of (ticksRes.data ?? []) as unknown as Tick[]) {
    const c = counts.get(t.coordinator_id) ?? { upcoming: 0, total: 0 }
    c.total++
    const starts = t.signups?.events?.starts_at
    if (starts && new Date(starts).getTime() > now) c.upcoming++
    counts.set(t.coordinator_id, c)
  }
  const rows: CoordinatorRow[] = ((coordsRes.data ?? []) as Coordinator[]).map((c) => ({
    ...c,
    upcoming: counts.get(c.id)?.upcoming ?? 0,
    total: counts.get(c.id)?.total ?? 0,
  }))
  return rows
}

export default async function AdminCoordinatorsPage() {
  const rows = await loadRows()

  return (
    <div className="evp">
      <div className="evp-head">
        <div>
          <span className="evp-eyebrow">Volunteer sign-ups</span>
          <h1 className="evp-title">Coordinators</h1>
          <p className="evp-sub">
            The people you can tick on a sign-up. Ticked coordinators get cancellation and note alerts, and the
            volunteer report.
          </p>
        </div>
      </div>
      <CoordinatorsTable rows={rows} />
      <style>{`
        .evp-head { display: flex; align-items: flex-start; justify-content: space-between;
          gap: 20px; margin-bottom: 22px; flex-wrap: wrap; }
        .evp-eyebrow { font-family: var(--font-sans); font-size: 12px; font-weight: 700;
          letter-spacing: .16em; text-transform: uppercase; color: var(--color-gold-dark); }
        .evp-title { font-size: 30px; margin: 8px 0 0; color: var(--color-navy); }
        .evp-sub { font-size: 14.5px; color: var(--color-muted); margin: 8px 0 0; max-width: 680px; line-height: 1.5; }
      `}</style>
    </div>
  )
}
