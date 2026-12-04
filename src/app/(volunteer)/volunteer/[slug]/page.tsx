import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { getPublicSignup } from '@/lib/signups/publicSignup'
import VolunteerSignup from './_components/VolunteerSignup'

type Params = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  await connection()
  const data = await getPublicSignup(slug)
  return {
    title: data ? `Sign up: ${data.event.title}` : 'Sign up',
    // The page lists people's names — keep it out of search engines.
    robots: { index: false, follow: false },
  }
}

export default async function VolunteerSignupPage({ params }: Params) {
  const { slug } = await params
  // Always render per request: counts and names must be live, never cached.
  await connection()
  const data = await getPublicSignup(slug)
  if (!data) notFound()

  return <VolunteerSignup data={data} />
}
