import type { Metadata } from 'next'
import { connection } from 'next/server'
import { createSupabaseServiceClient } from '@/lib/supabase/service'
import type { ManageView } from '@/lib/supabase/types'
import LostLinkForm from '../../_components/LostLinkForm'
import VsuStyles from '../../_components/VsuStyles'
import ManageSignup from './_components/ManageSignup'

// /volunteer/manage?t=<token> — a volunteer's own sign-ups for one event
// (spec §6). The token in the URL is the only credential. next.config.ts sends
// Referrer-Policy: no-referrer, no-store and noindex for this path; the
// metadata below repeats the referrer and robots rules as <meta> tags.
export const metadata: Metadata = {
  title: 'Your sign-up',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

type Props = { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }

export default async function ManagePage({ searchParams }: Props) {
  await connection()
  const raw = (await searchParams).t
  const token = typeof raw === 'string' ? raw.slice(0, 100) : ''

  let view: ManageView | null = null
  if (token) {
    const { data, error } = await createSupabaseServiceClient().rpc('resolve_manage_token', { p_token: token })
    if (error) throw new Error(`resolve_manage_token failed: ${error.message}`)
    view = (data as ManageView | null) ?? null
  }

  if (!view) {
    return (
      <div className="vsu">
        <h1 className="vsu-title">This link isn&apos;t valid anymore</h1>
        <p className="vsu-desc">
          It may be incomplete, or the sign-up may have been removed. Enter your email and we&apos;ll
          send you a new link for each upcoming event you&apos;re signed up for.
        </p>
        <LostLinkForm
          slug={null}
          heading="Get a new link"
          intro="Use the email you signed up with."
        />
        <VsuStyles />
      </div>
    )
  }

  return <ManageSignup token={token} initialView={view} />
}
