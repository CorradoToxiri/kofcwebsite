import 'server-only'
import { cache } from 'react'
import { createSupabaseServiceClient } from '@/lib/supabase/service'
import type { PublicSignup } from '@/lib/supabase/types'

// The public page's only data source: the service_role-only
// get_public_signup() function, which returns names and counts but never
// contact details or notes. null = unknown / unpublished / not built-in.
// cache(): generateMetadata and the page share one call per request.
export const getPublicSignup = cache(async (slug: string): Promise<PublicSignup | null> => {
  const supabase = createSupabaseServiceClient()
  const { data, error } = await supabase.rpc('get_public_signup', { p_slug: slug })
  if (error) throw new Error(`get_public_signup failed: ${error.message}`)
  return (data as PublicSignup | null) ?? null
})
