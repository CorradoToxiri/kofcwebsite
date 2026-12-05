import 'server-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { supabaseSecretKey, supabaseUrl } from './env'

// Secret-key (service_role) Supabase client — SERVER ONLY. It bypasses RLS, so it must
// never reach the browser: `server-only` makes any client-side import a build
// error, and the key has no NEXT_PUBLIC_ prefix so Next never bundles it.
//
// Used only for the public volunteer sign-up, which goes through
// service_role-only database functions (docs/032-public-signup.sql).
let client: SupabaseClient | null = null

export function createSupabaseServiceClient(): SupabaseClient {
  if (client) return client
  client = createClient(supabaseUrl(), supabaseSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return client
}
