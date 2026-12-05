import 'server-only'
import { createSupabaseServiceClient } from '@/lib/supabase/service'
import type {
  CancelRegistrationResult,
  CreateTokenResult,
  ManageView,
  RegistrationSnapshot,
  UpdateRegistrationResult,
} from '@/lib/supabase/types'
import { peopleLabel } from '@/lib/signups/counts'
import { spotLabel } from '@/lib/signups/manage'
import { logSkippedEmail, sendEmail } from './send'
import { manageUrl, publicSignupUrl } from './siteUrl'
import { coordinatorAlert, volunteerEmail, type AlertInput, type VolunteerEmailKind } from './templates'

// What happens after a volunteer action. Everything here runs inside after(),
// once the page already has its answer: it logs failures and never throws.

async function getManageView(signupId: string, volunteerId: string): Promise<ManageView | null> {
  const { data, error } = await createSupabaseServiceClient().rpc('manage_view', {
    p_signup_id: signupId,
    p_volunteer_id: volunteerId,
  })
  if (error) throw new Error(`manage_view failed: ${error.message}`)
  return (data as ManageView | null) ?? null
}

async function createToken(signupId: string, volunteerId: string): Promise<string | null> {
  const { data, error } = await createSupabaseServiceClient().rpc('create_manage_token', {
    p_signup_id: signupId,
    p_volunteer_id: volunteerId,
  })
  if (error) throw new Error(`create_manage_token failed: ${error.message}`)
  const r = data as CreateTokenResult
  return r.status === 'ok' ? r.token : null
}

// Confirmation / "updated" / manage-link email to the volunteer record's
// email, if there is one. A fresh manage token goes in every email (earlier
// ones keep working), unless the caller already made one.
export async function sendVolunteerEmail(opts: {
  kind: VolunteerEmailKind
  signupId: string
  volunteerId: string
  registrationId?: string | null
  idempotencyKey: string
  token?: string
}): Promise<void> {
  try {
    const view = await getManageView(opts.signupId, opts.volunteerId)
    const to = view?.volunteer.email
    if (!view || !to) return // no email on file: nothing to send (and nothing to reveal)

    const token = opts.token ?? (await createToken(opts.signupId, opts.volunteerId))
    if (!token) return

    const email = volunteerEmail(opts.kind, view, {
      manage: manageUrl(token),
      publicPage: publicSignupUrl(view.event.slug),
    })
    await sendEmail({
      type: opts.kind,
      to,
      ...email,
      idempotencyKey: opts.idempotencyKey,
      signupId: opts.signupId,
      registrationId: opts.registrationId ?? null,
    })
  } catch (e) {
    console.error(`sendVolunteerEmail(${opts.kind}) failed`, e)
  }
}

// ── Coordinator alerts (spec §10) ────────────────────────────────────────────

type Coordinator = { id: string; email: string }

export async function tickedCoordinators(signupId: string): Promise<Coordinator[]> {
  const { data, error } = await createSupabaseServiceClient()
    .from('signup_coordinators')
    .select('coordinator_id, coordinators(email, hidden)')
    .eq('signup_id', signupId)
  if (error) throw new Error(`signup_coordinators read failed: ${error.message}`)
  // Hidden coordinators never get alerts or reports (034).
  return (data ?? []).flatMap((row) => {
    const c = row.coordinators as unknown as { email: string; hidden: boolean } | null
    return c?.email && !c.hidden ? [{ id: row.coordinator_id as string, email: c.email }] : []
  })
}

async function sendAlert(opts: {
  signupId: string
  registrationId: string
  actionKey: string
  alert: AlertInput
}): Promise<void> {
  const email = coordinatorAlert(opts.alert)
  const coordinators = await tickedCoordinators(opts.signupId)
  if (coordinators.length === 0) {
    await logSkippedEmail({
      type: 'coordinator_alert',
      subject: email.subject,
      reason: 'No coordinators ticked for this sign-up.',
      signupId: opts.signupId,
      registrationId: opts.registrationId,
    })
    return
  }
  // One email per coordinator, so each send (and its log row) stands alone.
  await Promise.all(
    coordinators.map((c) =>
      sendEmail({
        type: 'coordinator_alert',
        to: c.email,
        ...email,
        // Coordinators can answer the volunteer directly.
        replyTo: opts.alert.volunteer.email ?? undefined,
        idempotencyKey: `alert:${opts.actionKey}:${c.id}`,
        signupId: opts.signupId,
        registrationId: opts.registrationId,
      }),
    ),
  )
}

// All the spot's info: "Room Setup (Sat, Jan 16 · 7:30–9:00 AM)"; the event
// title when the sign-up has no spots.
function spotOf(view: ManageView, spotId: string | null): string {
  return spotLabel(spotId ? view.spots.find((s) => s.id === spotId) ?? null : null, view.event.title)
}

// "Room Setup (Sat, Jan 16 · 7:30–9:00 AM) — 2 people"
function describe(view: ManageView, r: RegistrationSnapshot): string {
  return `${spotOf(view, r.spot_id)} — ${peopleLabel(r.places)}`
}

// Public sign-up with a note -> note alert. Plain sign-ups send nothing.
export async function alertForNewSignup(opts: {
  signupId: string
  volunteerId: string
  registrationId: string
}): Promise<void> {
  try {
    const view = await getManageView(opts.signupId, opts.volunteerId)
    const reg = view?.registrations.find((r) => r.id === opts.registrationId)
    if (!view || !reg?.note) return
    await sendAlert({
      signupId: opts.signupId,
      registrationId: opts.registrationId,
      actionKey: `signup:${opts.registrationId}`,
      alert: {
        eventTitle: view.event.title,
        who: reg.full_name,
        volunteer: { email: view.volunteer.email, phone: view.volunteer.phone },
        changes: [],
        coverage: null,
        note: { text: reg.note, spot: spotOf(view, reg.spot_id) },
      },
    })
  } catch (e) {
    console.error('alertForNewSignup failed', e)
  }
}

type EditOk = Extract<UpdateRegistrationResult, { status: 'ok' }>
type CancelOk = Extract<CancelRegistrationResult, { status: 'ok' }>

// Did this manage-page change drop coverage or add/change a note?
// Coverage drops: cancellation, fewer places, moved to another spot.
// One action that does both sends ONE combined alert.
// A cancellation also carries the message typed in the cancel confirmation
// (not stored) and the registration's earlier note (lost with the delete).
export function alertPlan(
  view: ManageView,
  r: EditOk | CancelOk,
  cancelMessage: string | null = null,
): Pick<AlertInput, 'changes' | 'coverage' | 'note' | 'who' | 'cancelMessage' | 'earlierNote'> | null {
  const before = r.before
  if (!('after' in r)) {
    return {
      who: before.full_name,
      changes: [`Cancelled: ${describe(view, before)}.`],
      coverage: r.coverage.before,
      note: null,
      cancelMessage: cancelMessage?.trim() || null,
      earlierNote: before.note?.trim() || null,
    }
  }
  const after = r.after
  const changes: string[] = []
  const moved = before.spot_id !== after.spot_id
  if (moved) {
    changes.push(`Moved from ${describe(view, before)} to ${describe(view, after)}.`)
  } else if (after.places < before.places) {
    changes.push(`${spotOf(view, after.spot_id)}: from ${peopleLabel(before.places)} to ${peopleLabel(after.places)}.`)
  }
  const noteChanged = after.note != null && after.note !== before.note
  if (changes.length === 0 && !noteChanged) return null
  return {
    who: after.full_name,
    changes,
    // The spot that lost coverage, as it stands now.
    coverage: changes.length > 0 ? r.coverage.before : null,
    note: noteChanged ? { text: after.note!, spot: spotOf(view, after.spot_id) } : null,
  }
}

function sameSnapshot(a: RegistrationSnapshot, b: RegistrationSnapshot): boolean {
  return a.spot_id === b.spot_id && a.full_name === b.full_name && a.places === b.places
    && a.other_names === b.other_names && a.note === b.note
}

// After a change or cancellation on the manage page: the "updated" email to
// the volunteer, and a coordinator alert when coverage dropped or the note
// changed. `actionId` is unique per action (the idempotency key's base).
export async function notifyAfterManageChange(
  r: EditOk | CancelOk,
  actionId: string,
  extra: { cancelMessage?: string | null } = {},
): Promise<void> {
  if ('after' in r && sameSnapshot(r.before, r.after)) return // saved without changes

  await Promise.all([
    sendVolunteerEmail({
      kind: 'updated',
      signupId: r.signup_id,
      volunteerId: r.volunteer_id,
      registrationId: r.registration_id,
      idempotencyKey: `updated:${actionId}`,
    }),
    (async () => {
      try {
        const view = await getManageView(r.signup_id, r.volunteer_id)
        if (!view) return
        const plan = alertPlan(view, r, extra.cancelMessage ?? null)
        if (!plan) return
        await sendAlert({
          signupId: r.signup_id,
          registrationId: r.registration_id,
          actionKey: actionId,
          alert: {
            ...plan,
            eventTitle: view.event.title,
            volunteer: { email: view.volunteer.email, phone: view.volunteer.phone },
          },
        })
      } catch (e) {
        console.error('coordinator alert failed', e)
      }
    })(),
  ])
}
