'use server'

import { createSupabaseServiceClient } from '@/lib/supabase/service'
import { clientRateKey } from '@/lib/signups/rateKey'
import type { RegisterResult } from '@/lib/supabase/types'

export type JoinInput = {
  slug: string
  spotId: string | null
  name: string
  email: string
  phone: string
  places: number
  otherNames: string
  note: string
  website: string // honeypot — real people never see or fill this
  confirmDuplicateName?: boolean // "Sign up anyway" after the same-name question
}

export type JoinResult = RegisterResult | { status: 'error' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : ''
}

// Public, unauthenticated Server Action (reachable by direct POST), so it
// trusts nothing from the client: every rule — open/closed, spot, capacity,
// duplicate email/name, rate limit — is enforced again inside register_for_signup.
export async function joinSignup(raw: JoinInput): Promise<JoinResult> {
  const input = {
    slug: str(raw?.slug, 200),
    spotId: typeof raw?.spotId === 'string' && UUID.test(raw.spotId) ? raw.spotId : null,
    name: str(raw?.name, 200),
    email: str(raw?.email, 300),
    phone: str(raw?.phone, 60),
    places: Number.isInteger(raw?.places) ? raw.places : 1,
    otherNames: str(raw?.otherNames, 400),
    note: str(raw?.note, 1200),
    website: str(raw?.website, 200),
    confirmDuplicateName: raw?.confirmDuplicateName === true,
  }

  // Honeypot filled: act exactly like a success, save nothing.
  if (input.website.trim()) {
    return { status: 'ok', registration_id: '', places: input.places, spot: null }
  }

  try {
    const supabase = createSupabaseServiceClient()
    const { data, error } = await supabase.rpc('register_for_signup', {
      p_slug: input.slug,
      p_spot_id: input.spotId,
      p_full_name: input.name,
      p_email: input.email,
      p_phone: input.phone,
      p_places: input.places,
      p_other_names: input.otherNames,
      p_note: input.note,
      p_rate_key: await clientRateKey(),
      p_confirm_duplicate_name: input.confirmDuplicateName,
    })
    if (error || !data) {
      console.error('register_for_signup failed', error?.message)
      return { status: 'error' }
    }
    return data as RegisterResult
  } catch (e) {
    console.error('joinSignup failed', e)
    return { status: 'error' }
  }
}
