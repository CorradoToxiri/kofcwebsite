'use server'

import { randomUUID } from 'node:crypto'
import { after } from 'next/server'
import { createSupabaseServiceClient } from '@/lib/supabase/service'
import { notifyAfterManageChange } from '@/lib/email/notify'
import { NOTE_MAX } from '../../_components/NoteField'
import type {
  CancelRegistrationResult,
  ManageView,
  UpdatePhoneResult,
  UpdateRegistrationResult,
} from '@/lib/supabase/types'

// Public Server Actions for the manage page. The token is the only
// credential: every rule — token ownership of the registration, open until
// the event starts, spot, capacity, duplicates — is enforced again inside the
// *_via_token database functions. IDs from the browser are never trusted alone.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : ''
}
function token(v: unknown): string {
  return str(v, 100)
}
function uuid(v: unknown): string | null {
  return typeof v === 'string' && UUID.test(v) ? v : null
}

type WithView<T> = T extends { status: 'ok' } ? T & { view: ManageView | null } : T

async function freshView(signupId: string, volunteerId: string): Promise<ManageView | null> {
  const { data } = await createSupabaseServiceClient().rpc('manage_view', {
    p_signup_id: signupId,
    p_volunteer_id: volunteerId,
  })
  return (data as ManageView | null) ?? null
}

async function viewForToken(t: string): Promise<ManageView | null> {
  const { data } = await createSupabaseServiceClient().rpc('resolve_manage_token', { p_token: t })
  return (data as ManageView | null) ?? null
}

export type EditInput = {
  token: string
  registrationId: string
  spotId: string | null
  name: string
  places: number
  otherNames: string
  note: string
}

export type EditResult = WithView<UpdateRegistrationResult> | { status: 'error' }

export async function updateRegistration(raw: EditInput): Promise<EditResult> {
  const regId = uuid(raw?.registrationId)
  if (!regId) return { status: 'not_found' }
  try {
    const { data, error } = await createSupabaseServiceClient().rpc('update_registration_via_token', {
      p_token: token(raw.token),
      p_registration_id: regId,
      p_spot_id: uuid(raw.spotId),
      p_full_name: str(raw.name, 200),
      p_places: Number.isInteger(raw.places) ? raw.places : 1,
      p_other_names: str(raw.otherNames, 400),
      p_note: str(raw.note, 1200),
    })
    if (error || !data) {
      console.error('update_registration_via_token failed', error?.message)
      return { status: 'error' }
    }
    const r = data as UpdateRegistrationResult
    if (r.status !== 'ok') return r
    const actionId = randomUUID()
    after(() => notifyAfterManageChange(r, actionId))
    return { ...r, view: await freshView(r.signup_id, r.volunteer_id) }
  } catch (e) {
    console.error('updateRegistration failed', e)
    return { status: 'error' }
  }
}

export type CancelResult = WithView<CancelRegistrationResult> | { status: 'error' }

// `message`: optional text for the organizers from the cancel confirmation.
// Not saved anywhere — it goes straight into the coordinator alert (the
// email and email_log are the record).
export async function cancelRegistration(raw: { token: string; registrationId: string; message?: string }): Promise<CancelResult> {
  const regId = uuid(raw?.registrationId)
  if (!regId) return { status: 'not_found' }
  try {
    const { data, error } = await createSupabaseServiceClient().rpc('cancel_registration_via_token', {
      p_token: token(raw.token),
      p_registration_id: regId,
    })
    if (error || !data) {
      console.error('cancel_registration_via_token failed', error?.message)
      return { status: 'error' }
    }
    const r = data as CancelRegistrationResult
    if (r.status !== 'ok') return r
    const actionId = randomUUID()
    const message = str(raw.message, NOTE_MAX).trim() || null
    after(() => notifyAfterManageChange(r, actionId, { cancelMessage: message }))
    return { ...r, view: await freshView(r.signup_id, r.volunteer_id) }
  } catch (e) {
    console.error('cancelRegistration failed', e)
    return { status: 'error' }
  }
}

export type PhoneResult = WithView<UpdatePhoneResult> | { status: 'error' }

// Contact details only: no email to the volunteer, no coordinator alert.
export async function updatePhone(raw: { token: string; phone: string }): Promise<PhoneResult> {
  try {
    const t = token(raw?.token)
    const { data, error } = await createSupabaseServiceClient().rpc('update_phone_via_token', {
      p_token: t,
      p_phone: str(raw?.phone, 60),
    })
    if (error || !data) {
      console.error('update_phone_via_token failed', error?.message)
      return { status: 'error' }
    }
    const r = data as UpdatePhoneResult
    if (r.status !== 'ok') return r
    return { ...r, view: await viewForToken(t) }
  } catch (e) {
    console.error('updatePhone failed', e)
    return { status: 'error' }
  }
}
