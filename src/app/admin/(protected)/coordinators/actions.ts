'use server'

import { requireAdmin } from '@/lib/auth/requireAdmin'
import type { Coordinator, CoordinatorHiddenResult } from '@/lib/supabase/types'

// Global coordinator list (spec §8; 034 B9). Used by the Coordinators screen
// and the report dialog. Every action checks the admin role itself.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

type Fail = { ok: false; error: string }

function checkInput(name: string, email: string): string | null {
  if (!name) return 'Enter a name.'
  if (!email) return 'Enter an email address.'
  if (!EMAIL.test(email) || email.length > 254) return "That email address doesn't look right."
  return null
}

// Adds a coordinator, or returns the existing one with that email (case-
// insensitive) — "existing email → just tick it". `existed` tells which.
// An existing hidden coordinator is made visible again.
export async function addCoordinator(
  nameIn: string,
  emailIn: string,
): Promise<{ ok: true; coordinator: Coordinator; existed: boolean } | Fail> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  const name = clean(nameIn, 120)
  const email = clean(emailIn, 254)
  const bad = checkInput(name, email)
  if (bad) return { ok: false, error: bad }

  const { data: found } = await auth.supabase
    .from('coordinators').select('*').ilike('email', email.replace(/([\\%_])/g, '\\$1')).maybeSingle()
  if (found) {
    const c = found as Coordinator
    if (c.hidden) {
      const { data, error } = await auth.supabase
        .from('coordinators').update({ hidden: false }).eq('id', c.id).select('*').single()
      if (error) return { ok: false, error: "Couldn't add the coordinator. Please try again." }
      return { ok: true, coordinator: data as Coordinator, existed: true }
    }
    return { ok: true, coordinator: c, existed: true }
  }
  const { data, error } = await auth.supabase
    .from('coordinators').insert({ full_name: name, email }).select('*').single()
  if (error) {
    return {
      ok: false,
      error: error.code === '23505'
        ? 'A coordinator with that email already exists.'
        : "Couldn't add the coordinator. Please try again.",
    }
  }
  return { ok: true, coordinator: data as Coordinator, existed: false }
}

export async function updateCoordinator(id: string, nameIn: string, emailIn: string): Promise<{ ok: true } | Fail> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  if (!UUID.test(id)) return { ok: false, error: 'Unknown coordinator.' }
  const name = clean(nameIn, 120)
  const email = clean(emailIn, 254)
  const bad = checkInput(name, email)
  if (bad) return { ok: false, error: bad }
  const { error } = await auth.supabase.from('coordinators').update({ full_name: name, email }).eq('id', id)
  if (error) {
    return {
      ok: false,
      error: error.code === '23505'
        ? 'Another coordinator already uses that email address.'
        : "Couldn't save the coordinator. Please try again.",
    }
  }
  return { ok: true }
}

// How many upcoming sign-ups (event not yet started) a coordinator is ticked
// on — shown in the "hiding removes them from those" confirmation.
export async function upcomingTickCount(id: string): Promise<{ ok: true; count: number } | Fail> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  if (!UUID.test(id)) return { ok: false, error: 'Unknown coordinator.' }
  const { count, error } = await auth.supabase
    .from('signup_coordinators')
    .select('signup_id, signups!inner(events!inner(starts_at))', { count: 'exact', head: true })
    .eq('coordinator_id', id)
    .gt('signups.events.starts_at', new Date().toISOString())
  if (error) return { ok: false, error: "Couldn't check this coordinator's sign-ups." }
  return { ok: true, count: count ?? 0 }
}

export async function setCoordinatorHidden(id: string, hidden: boolean): Promise<{ ok: true; unticked: number } | Fail> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  if (!UUID.test(id)) return { ok: false, error: 'Unknown coordinator.' }
  const { data, error } = await auth.supabase.rpc('admin_set_coordinator_hidden', {
    p_coordinator_id: id, p_hidden: Boolean(hidden),
  })
  if (error || !data) return { ok: false, error: "Couldn't save that. Please try again." }
  const r = data as CoordinatorHiddenResult
  if (r.status !== 'ok') return { ok: false, error: r.status === 'not_found' ? 'That coordinator no longer exists.' : 'Not allowed.' }
  return { ok: true, unticked: r.unticked }
}

// Only for a coordinator never ticked on any sign-up; the database refuses
// the rest (FK restrict, 034) and we show that as a plain message.
export async function deleteCoordinator(id: string): Promise<{ ok: true } | Fail> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  if (!UUID.test(id)) return { ok: false, error: 'Unknown coordinator.' }
  const { data, error } = await auth.supabase.from('coordinators').delete().eq('id', id).select('id')
  if (error) {
    return {
      ok: false,
      error: error.code === '23503'
        ? "This coordinator is ticked on at least one sign-up, so they can't be deleted. Hide them instead."
        : "Couldn't delete the coordinator. Please try again.",
    }
  }
  if (!data || data.length === 0) return { ok: false, error: 'That coordinator no longer exists.' }
  return { ok: true }
}
