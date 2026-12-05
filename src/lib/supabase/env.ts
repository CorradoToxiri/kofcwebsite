// Supabase settings, read in one place. A missing value throws with the
// variable's name; there is no fallback to the legacy key names.
//
// Each variable is spelled out as `process.env.NAME` because Next only inlines
// NEXT_PUBLIC_ values into browser code for static references.

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`${name} is not set (see .env.local.example).`)
  return value
}

export function supabaseUrl(): string {
  return required('NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL)
}

// Browser-safe (sb_publishable_…): RLS applies.
export function supabasePublishableKey(): string {
  return required('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)
}

// SERVER ONLY (sb_secret_…): bypasses RLS. No NEXT_PUBLIC_ prefix, so it is
// never inlined into browser code.
export function supabaseSecretKey(): string {
  return required('SUPABASE_SECRET_KEY', process.env.SUPABASE_SECRET_KEY)
}
