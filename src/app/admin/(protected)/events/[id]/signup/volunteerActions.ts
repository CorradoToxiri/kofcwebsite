'use server'

import { randomUUID } from 'node:crypto'
import { after } from 'next/server'
import { requireAdmin } from '@/lib/auth/requireAdmin'
import { sendVolunteerEmail } from '@/lib/email/notify'
import { noticeCounts, sendSignupReminders, type NoticeCounts } from '@/lib/email/eventNotices'
import { sendSignupReport, type ReportResult } from '@/lib/email/report'
import type {
  AdminAddResult, AdminRemoveResult, AdminUpdateResult, VolunteerSearchHit,
} from '@/lib/supabase/types'

// Admin actions on one event's volunteers (spec §9). Server Actions can be
// called by a direct POST, so every one checks the admin role itself; the
// database functions check is_admin() again. Admin changes never send
// coordinator alerts; only "add" can send the volunteer a confirmation.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const uuid = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v) ? v : null)
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '')
const places = (v: unknown): number => (Number.isInteger(v) ? (v as number) : 1)

// ── Directory search ─────────────────────────────────────────────────────────

export async function searchVolunteers(query: string): Promise<VolunteerSearchHit[]> {
  const auth = await requireAdmin()
  if (!auth.ok) return []
  const { data, error } = await auth.supabase.rpc('admin_search_volunteers', { p_query: str(query, 100) })
  if (error) {
    console.error('admin_search_volunteers failed', error.message)
    return []
  }
  return (data ?? []) as VolunteerSearchHit[]
}

// ── Add / edit / remove ──────────────────────────────────────────────────────

export type RegistrationInput = {
  spotId: string | null
  name: string
  email: string
  phone: string
  places: number
  otherNames: string
  note: string
  allowOverCapacity: boolean
  confirmDuplicateName: boolean
}

type Err = { status: 'error'; message: string }

export async function addRegistration(
  signupId: string,
  input: RegistrationInput & { sendConfirmation: boolean },
): Promise<AdminAddResult | Err> {
  const auth = await requireAdmin()
  if (!auth.ok) return { status: 'forbidden' }
  const sid = uuid(signupId)
  if (!sid) return { status: 'not_found' }
  const { data, error } = await auth.supabase.rpc('admin_add_registration', {
    p_signup_id: sid,
    p_spot_id: uuid(input.spotId),
    p_full_name: str(input.name, 200),
    p_email: str(input.email, 300),
    p_phone: str(input.phone, 60),
    p_places: places(input.places),
    p_other_names: str(input.otherNames, 400),
    p_note: str(input.note, 1200),
    p_allow_over_capacity: Boolean(input.allowOverCapacity),
    p_confirm_duplicate_name: Boolean(input.confirmDuplicateName),
  })
  if (error || !data) {
    console.error('admin_add_registration failed', error?.message)
    return { status: 'error', message: "Couldn't add the volunteer. Please try again." }
  }
  const r = data as AdminAddResult
  if (r.status === 'ok' && input.sendConfirmation) {
    // The normal confirmation (all their spots + manage link); skipped when
    // the volunteer record has no email. Never a coordinator alert.
    const ids = { signupId: sid, volunteerId: r.volunteer_id, registrationId: r.registration_id }
    after(() => sendVolunteerEmail({ kind: 'confirmation', ...ids, idempotencyKey: `confirmation:${r.registration_id}` }))
  }
  return r
}

export async function updateRegistration(
  registrationId: string,
  input: RegistrationInput,
): Promise<AdminUpdateResult | Err> {
  const auth = await requireAdmin()
  if (!auth.ok) return { status: 'forbidden' }
  const rid = uuid(registrationId)
  if (!rid) return { status: 'not_found' }
  const { data, error } = await auth.supabase.rpc('admin_update_registration', {
    p_registration_id: rid,
    p_spot_id: uuid(input.spotId),
    p_full_name: str(input.name, 200),
    p_places: places(input.places),
    p_other_names: str(input.otherNames, 400),
    p_note: str(input.note, 1200),
    p_email: str(input.email, 300),
    p_phone: str(input.phone, 60),
    p_allow_over_capacity: Boolean(input.allowOverCapacity),
    p_confirm_duplicate_name: Boolean(input.confirmDuplicateName),
  })
  if (error || !data) {
    console.error('admin_update_registration failed', error?.message)
    return { status: 'error', message: "Couldn't save the changes. Please try again." }
  }
  return data as AdminUpdateResult
}

export async function removeRegistration(registrationId: string): Promise<AdminRemoveResult | Err> {
  const auth = await requireAdmin()
  if (!auth.ok) return { status: 'forbidden' }
  const rid = uuid(registrationId)
  if (!rid) return { status: 'not_found' }
  const { data, error } = await auth.supabase.rpc('admin_remove_registration', { p_registration_id: rid })
  if (error || !data) {
    console.error('admin_remove_registration failed', error?.message)
    return { status: 'error', message: "Couldn't remove the volunteer. Please try again." }
  }
  return data as AdminRemoveResult
}

// ── Reminder ─────────────────────────────────────────────────────────────────

export async function getReminderCounts(eventId: string): Promise<({ ok: true } & NoticeCounts) | { ok: false; error: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  const eid = uuid(eventId)
  if (!eid) return { ok: false, error: 'Unknown event.' }
  try {
    return { ok: true, ...(await noticeCounts(eid)) }
  } catch (e) {
    console.error('getReminderCounts failed', e)
    return { ok: false, error: "Couldn't count the volunteers." }
  }
}

export type ReminderResult = { ok: true; sent: number; failed: string[] } | { ok: false; error: string }

export async function sendReminder(signupId: string, message: string): Promise<ReminderResult> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  const sid = uuid(signupId)
  if (!sid) return { ok: false, error: 'Unknown sign-up.' }
  try {
    const r = await sendSignupReminders(sid, { message: str(message, 2000).trim() || null, actionId: randomUUID() })
    return r.ok ? { ok: true, sent: r.sent, failed: r.failed } : { ok: false, error: "Couldn't find this sign-up." }
  } catch (e) {
    console.error('sendReminder failed', e)
    return { ok: false, error: "Couldn't send the reminder." }
  }
}

// ── Report ───────────────────────────────────────────────────────────────────

// The report dialog's ticks are the sign-up's ticked coordinators (same data
// as the setup screen): saved straight away. Hidden coordinators' ticks on
// this sign-up (past history) are left alone.
export async function setReportTick(signupId: string, coordinatorId: string, ticked: boolean): Promise<{ ok: boolean; error?: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  const sid = uuid(signupId)
  const cid = uuid(coordinatorId)
  if (!sid || !cid) return { ok: false, error: 'Unknown sign-up or coordinator.' }
  const q = ticked
    ? auth.supabase.from('signup_coordinators').upsert({ signup_id: sid, coordinator_id: cid }, { onConflict: 'signup_id,coordinator_id', ignoreDuplicates: true })
    : auth.supabase.from('signup_coordinators').delete().eq('signup_id', sid).eq('coordinator_id', cid)
  const { error } = await q
  if (error) {
    console.error('setReportTick failed', error.message)
    return { ok: false, error: "Couldn't save that. Please try again." }
  }
  return { ok: true }
}

export async function sendReport(signupId: string): Promise<ReportResult> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  const sid = uuid(signupId)
  if (!sid) return { ok: false, error: 'Unknown sign-up.' }
  try {
    return await sendSignupReport(sid, randomUUID())
  } catch (e) {
    console.error('sendReport failed', e)
    return { ok: false, error: "Couldn't send the report." }
  }
}
