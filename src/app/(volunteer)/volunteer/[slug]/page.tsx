import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { getPublicSignup } from '@/lib/signups/publicSignup'
import { createSupabaseServiceClient } from '@/lib/supabase/service'
import type { ManageView } from '@/lib/supabase/types'
import VolunteerSignup, { type Prefill } from './_components/VolunteerSignup'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

// ?t=<manage token>: "Sign up for another spot" from the manage page. The
// token is the credential, so that view gets the manage page's protections
// (no Referer, noindex, no-store — see next.config.ts).
function tokenFrom(sp: { [key: string]: string | string[] | undefined }): string {
  const t = sp.t
  return typeof t === 'string' ? t.slice(0, 100) : ''
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ slug }, sp] = await Promise.all([params, searchParams])
  await connection()
  const data = await getPublicSignup(slug)
  return {
    title: data ? `Sign up: ${data.event.title}` : 'Sign up',
    // The page lists people's names — keep it out of search engines.
    robots: { index: false, follow: false },
    ...(tokenFrom(sp) ? { referrer: 'no-referrer' as const } : {}),
  }
}

// Only the token owner's own name, email and phone — and only when the token
// belongs to this event's sign-up. Anything else: the normal empty form.
async function prefillFor(token: string, slug: string): Promise<Prefill | null> {
  if (!token) return null
  const { data, error } = await createSupabaseServiceClient().rpc('resolve_manage_token', { p_token: token })
  if (error) {
    console.error('resolve_manage_token failed', error.message)
    return null
  }
  const view = data as ManageView | null
  if (!view || view.event.slug !== slug) return null
  return {
    name: view.volunteer.full_name ?? '',
    email: view.volunteer.email ?? '',
    phone: view.volunteer.phone ?? '',
  }
}

export default async function VolunteerSignupPage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams])
  // Always render per request: counts and names must be live, never cached.
  await connection()
  const [data, prefill] = await Promise.all([getPublicSignup(slug), prefillFor(tokenFrom(sp), slug)])
  if (!data) notFound()

  return <VolunteerSignup data={data} prefill={prefill} />
}
