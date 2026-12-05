'use server'

import { requireAdmin } from '@/lib/auth/requireAdmin'
import type { AdminVolunteerUpdateResult } from '@/lib/supabase/types'

// Volunteer directory (034 B7). Every action checks the admin role itself.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')

type Result = { ok: true } | { ok: false; error: string }

export async function setVolunteerHidden(id: string, hidden: boolean): Promise<Result> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  if (!UUID.test(id)) return { ok: false, error: 'Unknown volunteer.' }
  const { data, error } = await auth.supabase.from('volunteers').update({ hidden: Boolean(hidden) }).eq('id', id).select('id')
  if (error) return { ok: false, error: "Couldn't save that. Please try again." }
  if (!data?.length) return { ok: false, error: 'That volunteer no longer exists.' }
  return { ok: true }
}

const UPDATE_MESSAGE: Record<string, string> = {
  email_taken: 'That email address belongs to another volunteer in the directory.',
  invalid_email: "That email address doesn't look right.",
  invalid_phone: 'Enter a phone number with at least 10 digits, or leave it blank.',
  not_found: 'That volunteer no longer exists.',
  forbidden: 'Please log in again.',
}

export async function updateVolunteer(id: string, name: string, email: string, phone: string): Promise<Result> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  if (!UUID.test(id)) return { ok: false, error: 'Unknown volunteer.' }
  const { data, error } = await auth.supabase.rpc('admin_update_volunteer', {
    p_volunteer_id: id, p_full_name: str(name, 200), p_email: str(email, 300), p_phone: str(phone, 60),
  })
  if (error || !data) return { ok: false, error: "Couldn't save the volunteer. Please try again." }
  const r = data as AdminVolunteerUpdateResult
  if (r.status === 'ok') return { ok: true }
  if (r.status === 'invalid') return { ok: false, error: r.message }
  return { ok: false, error: UPDATE_MESSAGE[r.status] ?? "Couldn't save the volunteer." }
}

// Only for a volunteer with no sign-ups at all (e.g. a typo record); the
// database refuses the rest (signup_registrations.volunteer_id is restrict).
export async function deleteVolunteer(id: string): Promise<Result> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  if (!UUID.test(id)) return { ok: false, error: 'Unknown volunteer.' }
  const { data, error } = await auth.supabase.from('volunteers').delete().eq('id', id).select('id')
  if (error) {
    return {
      ok: false,
      error: error.code === '23503'
        ? "This volunteer has sign-ups, so they can't be deleted. Hide them instead."
        : "Couldn't delete the volunteer. Please try again.",
    }
  }
  if (!data?.length) return { ok: false, error: 'That volunteer no longer exists.' }
  return { ok: true }
}
