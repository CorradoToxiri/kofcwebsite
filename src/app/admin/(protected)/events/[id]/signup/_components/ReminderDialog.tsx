'use client'

import { useEffect, useState } from 'react'
import Modal from '@/app/admin/_components/Modal'
import type { NoticeCounts } from '@/lib/email/eventNotices'
import { volunteersLabel } from '@/lib/signups/counts'
import { getReminderCounts, sendReminder } from '../volunteerActions'

// "Send reminder" (B4): one email per person with an email on file.

const MESSAGE_MAX = 1000

type Phase = { kind: 'confirm' } | { kind: 'working' } | { kind: 'done'; sent: number; failed: string[] }

export default function ReminderDialog({
  eventId,
  signupId,
  onClose,
  onSent,
}: {
  eventId: string
  signupId: string
  onClose: () => void
  onSent: () => void
}) {
  const [counts, setCounts] = useState<NoticeCounts | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [phase, setPhase] = useState<Phase>({ kind: 'confirm' })

  useEffect(() => {
    let live = true
    getReminderCounts(eventId)
      .then((r) => {
        if (!live) return
        if (r.ok) setCounts(r)
        else setError(r.error)
      })
      .catch(() => live && setError("Couldn't count the volunteers."))
    return () => { live = false }
  }, [eventId])

  async function send() {
    setError(null)
    setPhase({ kind: 'working' })
    try {
      const r = await sendReminder(signupId, message)
      if (!r.ok) {
        setError(r.error)
        setPhase({ kind: 'confirm' })
        return
      }
      setPhase({ kind: 'done', sent: r.sent, failed: r.failed })
      if (r.sent > 0) onSent()
    } catch {
      setError("Couldn't send the reminder. Please try again.")
      setPhase({ kind: 'confirm' })
    }
  }

  const busy = phase.kind === 'working'
  const n = counts?.withEmail ?? 0
  const overLimit = counts != null && counts.emailsLeft != null && n > counts.emailsLeft

  if (phase.kind === 'done') {
    return (
      <Modal title="Reminder sent" onClose={onClose}>
        <p className="amd-text">
          {phase.sent > 0 ? <>The reminder went to {volunteersLabel(phase.sent)}.</> : <>No reminder was sent.</>}
        </p>
        {phase.failed.length > 0 && (
          <div className="amd-error">
            {phase.failed.length === 1 ? 'This address' : `These ${phase.failed.length} addresses`} couldn&apos;t be emailed:
            <ul className="amd-list">{phase.failed.map((f) => <li key={f}>{f}</li>)}</ul>
          </div>
        )}
        <div className="amd-actions">
          <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>OK</button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title="Send a reminder" onClose={onClose} busy={busy}>
      {!counts && !error && <p className="amd-text amd-muted">Counting volunteers…</p>}
      {counts && (
        <p className="amd-text">
          {n === 0
            ? <>No one signed up for this event has an email address{counts.withoutEmail > 0 ? ` (${counts.withoutEmail} without one)` : ''}.</>
            : <>Send a reminder to {volunteersLabel(n)}?{counts.withoutEmail > 0 && <> ({counts.withoutEmail} {counts.withoutEmail === 1 ? 'has' : 'have'} no email address.)</>}</>}
        </p>
      )}
      {counts && n > 0 && (
        <>
          <p className="amd-text amd-muted">
            Each person gets one email with all their spots, the volunteer instructions and a link to change or cancel.
          </p>
          <div className="amd-f">
            <label className="amd-label" htmlFor="rmd-msg">Message <span className="amd-opt">(optional)</span></label>
            <textarea
              id="rmd-msg" className="amd-input" rows={3} value={message} maxLength={MESSAGE_MAX}
              onChange={(e) => setMessage(e.target.value)} disabled={busy}
              placeholder="For example: parking is behind the hall."
            />
          </div>
          {overLimit && (
            <p className="amd-warn">
              Only {counts.emailsLeft} of today&apos;s {counts.dailyLimit} emails are left, so some reminders may not go out
              today. Those addresses will be listed as failed.
            </p>
          )}
        </>
      )}
      {error && <p className="amd-error" role="alert">{error}</p>}
      <div className="amd-actions">
        {n > 0 && (
          <button type="button" className="btn btn-primary" onClick={send} disabled={busy}>
            {busy ? 'Sending…' : `Send to ${volunteersLabel(n)}`}
          </button>
        )}
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
          {n > 0 ? 'Cancel' : 'Close'}
        </button>
      </div>
    </Modal>
  )
}
