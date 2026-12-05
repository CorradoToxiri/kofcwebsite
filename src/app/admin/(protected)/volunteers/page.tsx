import { createSupabaseServerClient } from '@/lib/supabase/server'
import { TZ } from '@/lib/utils/dates'
import VolunteersTable, { type VolunteerRow } from './_components/VolunteersTable'

export const metadata = { title: 'Volunteers · Admin' }

const PAGE = 1000

type Raw = {
  id: string; full_name: string; email: string | null; phone: string | null; hidden: boolean
  signup_registrations: { created_at: string }[]
}

export default async function AdminVolunteersPage({
  searchParams,
}: {
  searchParams: Promise<{ deleted?: string }>
}) {
  const { deleted } = await searchParams
  const supabase = await createSupabaseServerClient()
  // PostgREST caps a response at 1,000 rows: page through the directory.
  const all: Raw[] = []
  for (let from = 0; ; from += PAGE) {
    const { data } = await supabase
      .from('volunteers')
      .select('id, full_name, email, phone, hidden, signup_registrations(created_at)')
      .order('full_name', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1)
    if (!data?.length) break
    all.push(...(data as Raw[]))
    if (data.length < PAGE) break
  }

  const rows: VolunteerRow[] = all.map((v) => {
    const last = v.signup_registrations.reduce<string | null>((m, r) => (m == null || r.created_at > m ? r.created_at : m), null)
    return {
      id: v.id, name: v.full_name, email: v.email, phone: v.phone, hidden: v.hidden,
      signups: v.signup_registrations.length,
      lastSignup: last
        ? new Date(last).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ })
        : null,
      lastSignupIso: last,
    }
  })

  return (
    <div className="evp">
      <div className="evp-head">
        <div>
          <span className="evp-eyebrow">Volunteer sign-ups</span>
          <h1 className="evp-title">Volunteers</h1>
          <p className="evp-sub">
            Everyone who has signed up, matched by email (or by phone and name). Hide people you don&apos;t want
            suggested when adding volunteers — they reappear if they sign up again.
          </p>
        </div>
      </div>
      {deleted && <div className="evp-success" role="status">Volunteer deleted.</div>}
      <VolunteersTable rows={rows} />
      <style>{`
        .evp-head { display: flex; align-items: flex-start; justify-content: space-between;
          gap: 20px; margin-bottom: 22px; flex-wrap: wrap; }
        .evp-eyebrow { font-family: var(--font-sans); font-size: 12px; font-weight: 700;
          letter-spacing: .16em; text-transform: uppercase; color: var(--color-gold-dark); }
        .evp-title { font-size: 30px; margin: 8px 0 0; color: var(--color-navy); }
        .evp-sub { font-size: 14.5px; color: var(--color-muted); margin: 8px 0 0; max-width: 680px; line-height: 1.5; }
        .evp-success { max-width: 1100px; background: #E4F5E9; border: 1px solid #B9E3C6; color: #1F7A3D;
          border-radius: 8px; padding: 12px 16px; font-size: 14px; margin-bottom: 16px; }
      `}</style>
    </div>
  )
}
