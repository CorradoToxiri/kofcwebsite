'use server'

import { randomUUID } from 'node:crypto'
import { requireAdmin } from '@/lib/auth/requireAdmin'
import { noticeCounts, sendEventNotices, type NoticeCounts } from '@/lib/email/eventNotices'

// Event notices to volunteers (spec §7). Server Actions can be called by a
// direct POST, so each one checks the admin role itself.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_MESSAGE = 2000

function cleanMessage(m: unknown): string | null {
  return typeof m === 'string' && m.trim() ? m.trim().slice(0, MAX_MESSAGE) : null
}

export type CountsResult = ({ ok: true } & NoticeCounts) | { ok: false; error: string }

// For the delete and reschedule dialogs: "Email the 7 volunteers with an
// email address (2 others have none)", plus today's remaining quota.
export async function getNoticeCounts(eventId: string): Promise<CountsResult> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  if (!UUID.test(eventId)) return { ok: false, error: 'Unknown event.' }
  try {
    return { ok: true, ...(await noticeCounts(eventId)) }
  } catch (e) {
    console.error('getNoticeCounts failed', e)
    return { ok: false, error: "Couldn't count the volunteers." }
  }
}

export type DeleteEventResult =
  | { ok: true; sent: number; failed: string[] }
  | { ok: false; error: string; sent: number; failed: string[] }

// Cancellation notice FIRST (it needs the registrations), then the delete.
// Failed emails don't stop the delete; they're reported back.
export async function deleteEvent(
  eventId: string,
  notice: { notify: boolean; message?: string },
): Promise<DeleteEventResult> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.', sent: 0, failed: [] }
  if (!UUID.test(eventId)) return { ok: false, error: 'Unknown event.', sent: 0, failed: [] }

  let sent = 0
  let failed: string[] = []
  if (notice?.notify) {
    try {
      ;({ sent, failed } = await sendEventNotices({
        kind: 'cancelled',
        eventId,
        message: cleanMessage(notice.message),
        actionId: randomUUID(),
      }))
    } catch (e) {
      console.error('cancellation notices failed', e)
      return {
        ok: false,
        error: "Couldn't prepare the emails, so nothing was sent and the event wasn't deleted. Please try again.",
        sent: 0,
        failed: [],
      }
    }
  }

  const { error } = await auth.supabase.from('events').delete().eq('id', eventId)
  if (error) {
    console.error('event delete failed', error.message)
    return {
      ok: false,
      error: sent > 0
        ? `The cancellation email went to ${sent} volunteer${sent === 1 ? '' : 's'}, but the event couldn't be deleted. ` +
          'Try deleting again with "Email the volunteers" unticked, so they don\'t get a second email.'
        : "Couldn't delete this event. Please try again.",
      sent,
      failed,
    }
  }
  return { ok: true, sent, failed }
}

export type RescheduleNoticeResult = { ok: true; sent: number; failed: string[] } | { ok: false; error: string }

// Called after the event is saved and (if chosen) its spots moved, so the
// emails show the final dates and times.
export async function sendRescheduleNotice(eventId: string, message?: string): Promise<RescheduleNoticeResult> {
  const auth = await requireAdmin()
  if (!auth.ok) return { ok: false, error: 'Please log in again.' }
  if (!UUID.test(eventId)) return { ok: false, error: 'Unknown event.' }
  try {
    const r = await sendEventNotices({
      kind: 'rescheduled',
      eventId,
      message: cleanMessage(message),
      actionId: randomUUID(),
    })
    return { ok: true, ...r }
  } catch (e) {
    console.error('reschedule notices failed', e)
    return { ok: false, error: "Couldn't send the emails about the new date/time." }
  }
}
