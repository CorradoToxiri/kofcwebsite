import { notFound } from 'next/navigation'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import type { Event } from '@/lib/supabase/types'
import { getSignupSummary } from '@/lib/signups/summary'
import EditEventClient from '../../_components/EditEventClient'

export const metadata = { title: 'Edit Event · Admin' }

async function getEvent(id: string): Promise<Event | null> {
  const supabase = await createSupabaseServerClient()
  const { data } = await supabase.from('events').select('*').eq('id', id).single()
  return data
}

const WARNING_MESSAGE: Record<string, string> = {
  signup_copy_failed:
    "The event was saved, but its sign-up couldn't be copied. It has no sign-up for now — " +
    'choose Built-in sign-up below and use "Copy sign-up from…" on the sign-up screen to try again.',
  spot_shift_failed:
    "The event was saved, but its sign-up spots couldn't be moved to the new date. They still have " +
    'their old dates — open the sign-up screen to adjust them.',
  signup_create_failed:
    "The event was saved, but its sign-up couldn't be set up. Choose Built-in sign-up below and save again.",
}

export default async function EditEventPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ warning?: string }>
}) {
  const [{ id }, { warning }] = await Promise.all([params, searchParams])
  const event = await getEvent(id)
  if (!event) notFound()
  const supabase = await createSupabaseServerClient()
  const signupSummary = await getSignupSummary(supabase, id)
  const warningMessage = warning ? WARNING_MESSAGE[warning] : null

  return (
    <div className="evp">
      <div className="evp-head">
        <div>
          <span className="evp-eyebrow">Council calendar</span>
          <h1 className="evp-title">Edit Event</h1>
        </div>
      </div>

      {warningMessage && <div className="evp-warning" role="alert">{warningMessage}</div>}

      <EditEventClient event={event} signupSummary={signupSummary} />

      <style>{`
        .evp-eyebrow { font-family: var(--font-sans); font-size: 12px; font-weight: 700;
          letter-spacing: .16em; text-transform: uppercase; color: var(--color-gold-dark); }
        .evp-title { font-size: 30px; margin: 8px 0 22px; color: var(--color-navy); }
        .evp-warning { max-width: 720px; background: #FFF6E0; border: 1px solid #F0D58C; color: #7A5A00;
          border-radius: 8px; padding: 12px 16px; font-size: 14px; margin-bottom: 20px; line-height: 1.5; }
      `}</style>
    </div>
  )
}
