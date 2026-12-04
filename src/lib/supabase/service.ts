import 'server-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Service-role Supabase client — SERVER ONLY. It bypasses RLS, so it must
// never reach the browser: `server-only` makes any client-side import a build
// error, and the key has no NEXT_PUBLIC_ prefix so Next never bundles it.
//
// Used only for the public volunteer sign-up, which goes through
// service_role-only database functions (docs/032-public-signup.sql).
let client: SupabaseClient | null = null

export function createSupabaseServiceClient(): SupabaseClient {
  if (client) return client
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not set (needed for the volunteer sign-up pages).')
  }
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return client
}
