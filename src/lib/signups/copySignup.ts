import type { SupabaseClient } from '@supabase/supabase-js'

export type CopySignupResult = { ok: true } | { ok: false; error: string }

// The one copy used by "Copy sign-up from…", Duplicate event and Generate
// Calendar. All the work happens in the `copy_signup` database function
// (docs/031-signup-data-model.sql, last updated in 042-automatic-reminders.sql), which runs as a single transaction: it
// either copies everything (volunteer instructions, overall limit, contact
// requirements, automatic-reminder setting, spots with a
// wall-clock America/New_York date shift, coordinator ticks) and sets the
// target event to the built-in mode, or leaves nothing behind.
// Registrations and reminder/report timestamps are never copied.
export async function copySignup(
  supabase: SupabaseClient,
  sourceEventId: string,
  targetEventId: string
): Promise<CopySignupResult> {
  const { error } = await supabase.rpc('copy_signup', {
    p_source_event_id: sourceEventId,
    p_target_event_id: targetEventId,
  })
  if (error) return { ok: false, error: error.message || "Couldn't copy the sign-up." }
  return { ok: true }
}
