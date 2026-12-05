'use client'

import { useEffect, useState } from 'react'
import type { NoticeCounts } from '@/lib/email/eventNotices'
import { volunteersLabel } from '@/lib/signups/counts'
import { deleteEvent, getNoticeCounts } from '../actions'
import NoticeOption, { type NoticeChoice } from './NoticeOption'

// Delete confirmation for an event (spec §7). When people are signed up, it
// offers to email them that the event is cancelled — sent first, then the
// delete. Failed emails don't block the delete; they're listed afterwards.

type Phase =
  | { kind: 'confirm' }
  | { kind: 'working' }
  | { kind: 'done'; sent: number; failed: string[] }

export default function DeleteEventDialog({
  event,
  onClose,
  onDeleted,
}: {
  event: { id: string; title: string }
  onClose: () => void
  onDeleted: () => void
}) {
  const [counts, setCounts] = useState<NoticeCounts | null>(null)
  const [countsError, setCountsError] = useState<string | null>(null)
  const [choice, setChoice] = useState<NoticeChoice>({ notify: true, message: '' })
  const [phase, setPhase] = useState<Phase>({ kind: 'confirm' })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    getNoticeCounts(event.id)
      .then((r) => {
        if (!live) return
        if (r.ok) setCounts(r)
        else setCountsError(r.error)
      })
      .catch(() => live && setCountsError("Couldn't count the volunteers."))
    return () => { live = false }
  }, [event.id])

  const busy = phase.kind === 'working'

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && phase.kind === 'confirm') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phase.kind, onClose])

  const signedUp = counts ? counts.withEmail + counts.withoutEmail : 0
  const notify = choice.notify && !countsError && Boolean(counts?.withEmail)

  async function confirm() {
    setError(null)
    setPhase({ kind: 'working' })
    try {
      const r = await deleteEvent(event.id, { notify, message: choice.message })
      if (!r.ok) {
        setError(r.error)
        setPhase({ kind: 'confirm' })
        // The emails already went out: don't offer to send them again.
        if (r.sent > 0) setChoice((c) => ({ ...c, notify: false }))
        return
      }
      if (r.failed.length === 0) onDeleted()
      else setPhase({ kind: 'done', sent: r.sent, failed: r.failed })
    } catch {
      setError("Couldn't delete this event. Please try again.")
      setPhase({ kind: 'confirm' })
    }
  }

  return (
    <div className="ded-backdrop">
      <div className="ded" role="alertdialog" aria-modal="true" aria-labelledby="ded-title" aria-describedby="ded-text">
        {phase.kind === 'done' ? (
          <>
            <h2 id="ded-title" className="ded-title">Event deleted</h2>
            <p id="ded-text" className="ded-text">
              {phase.sent > 0 && <>The cancellation email went to {volunteersLabel(phase.sent)}. </>}
              {phase.failed.length === 1 ? 'This address' : `These ${phase.failed.length} addresses`} couldn&apos;t
              be emailed — please let them know another way:
            </p>
            <ul className="ded-failed">{phase.failed.map((f) => <li key={f}>{f}</li>)}</ul>
            <div className="ded-actions">
              <button type="button" className="btn btn-primary" onClick={onDeleted} autoFocus>OK</button>
            </div>
          </>
        ) : (
          <>
            <h2 id="ded-title" className="ded-title">Delete &lsquo;{event.title}&rsquo;?</h2>
            <p id="ded-text" className="ded-text">
              This can&apos;t be undone.
              {signedUp > 0 && counts && (
                <> This event has {volunteersLabel(counts.places)} signed up — they&apos;ll be deleted too.</>
              )}
            </p>
            {(countsError || !counts || signedUp > 0) && (
              <NoticeOption
                counts={counts}
                error={countsError}
                about="that this event is cancelled"
                choice={choice}
                onChange={setChoice}
                disabled={busy}
              />
            )}
            {error && <p className="ded-error" role="alert">{error}</p>}
            <div className="ded-actions">
              <button type="button" className="ded-delete" onClick={confirm} disabled={busy || (!counts && !countsError)}>
                {busy ? (notify ? 'Emailing volunteers, then deleting…' : 'Deleting…') : notify ? 'Email and delete' : 'Delete'}
              </button>
              <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy} autoFocus>
                Cancel
              </button>
            </div>
          </>
        )}
      </div>
      <style>{`
        .ded-backdrop { position: fixed; inset: 0; background: rgba(15, 23, 42, .45); display: flex;
          align-items: center; justify-content: center; padding: 20px; z-index: 100; }
        .ded { background: #fff; border-radius: 12px; padding: 26px 28px; max-width: 520px; width: 100%;
          box-shadow: 0 20px 50px rgba(0,0,0,.25); max-height: calc(100vh - 40px); overflow-y: auto; text-align: left; }
        .ded-title { font-size: 20px; margin: 0 0 10px; color: var(--color-navy); overflow-wrap: anywhere; }
        .ded-text { font-size: 14.5px; margin: 0 0 14px; color: var(--color-ink); line-height: 1.5; }
        .ded-failed { margin: 0 0 16px; padding-left: 20px; font-size: 14.5px; line-height: 1.6; overflow-wrap: anywhere; }
        .ded-error { font-size: 14px; margin: 0 0 14px; background: #FDECEC; border: 1px solid #F3B9BE;
          color: #8A1420; border-radius: 8px; padding: 10px 12px; line-height: 1.45; }
        .ded-actions { display: flex; gap: 12px; flex-wrap: wrap; }
        .ded-delete { background: var(--color-kofc-red); border: 1px solid var(--color-kofc-red); color: #fff;
          padding: 10px 18px; border-radius: 6px; font-size: 14.5px; font-weight: 600; cursor: pointer; }
        .ded-delete:hover:not(:disabled) { filter: brightness(.92); }
        .ded-delete:disabled { opacity: .6; cursor: not-allowed; }
      `}</style>
    </div>
  )
}
