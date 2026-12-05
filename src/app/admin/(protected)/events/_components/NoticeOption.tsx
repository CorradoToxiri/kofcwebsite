'use client'

import type { NoticeCounts } from '@/lib/email/eventNotices'

// "Email the volunteers" checkbox + optional message, shared by the delete
// dialog and the reschedule dialogs (spec §7).

export type NoticeChoice = { notify: boolean; message: string }

function volunteers(n: number) {
  return n === 1 ? 'the 1 volunteer' : `the ${n} volunteers`
}

const STYLES = `
        .ntc { margin: 0 0 16px; display: flex; flex-direction: column; gap: 8px; }
        .ntc-check { display: flex; gap: 10px; align-items: flex-start; font-size: 14.5px; line-height: 1.45;
          color: var(--color-ink); cursor: pointer; font-weight: 600; }
        .ntc-check input { margin-top: 3px; width: 17px; height: 17px; flex-shrink: 0; }
        .ntc-label { font-size: 13px; font-weight: 600; color: var(--color-navy); margin-top: 4px; }
        .ntc-textarea { font-family: var(--font-sans); font-size: 14.5px; line-height: 1.5; padding: 9px 11px;
          border: 1px solid var(--color-border-strong); border-radius: 6px; resize: vertical; width: 100%; }
        .ntc-textarea:focus { outline: 2px solid var(--color-gold); outline-offset: 1px; border-color: var(--color-navy); }
        .ntc-muted { font-size: 14px; color: var(--color-muted); margin: 0 0 14px; }
        .ntc-muted-inline { font-weight: 400; color: var(--color-muted); }
        .ntc-warn { font-size: 14px; margin: 0 0 14px; background: #FFF6E0; border: 1px solid #F0D58C;
          color: #7A5A00; border-radius: 8px; padding: 10px 12px; line-height: 1.45; }
`

export default function NoticeOption({
  counts,
  error,
  about,
  choice,
  onChange,
  disabled,
}: {
  counts: NoticeCounts | null
  error?: string | null
  about: string               // "that this event is cancelled" / "about the new date/time"
  choice: NoticeChoice
  onChange: (c: NoticeChoice) => void
  disabled?: boolean
}) {
  const styles = <style>{STYLES}</style>
  if (error) return <p className="ntc-warn" role="alert">{error} No emails will be sent.{styles}</p>
  if (!counts) return <p className="ntc-muted">Counting volunteers…{styles}</p>

  if (counts.withEmail === 0) {
    return (
      <p className="ntc-muted">
        No one signed up has an email address on file, so no one can be emailed.{styles}
      </p>
    )
  }

  const { emailsLeft, dailyLimit } = counts
  const overQuota = choice.notify && emailsLeft != null && counts.withEmail > emailsLeft
  return (
    <div className="ntc">
      <label className="ntc-check">
        <input
          type="checkbox"
          checked={choice.notify}
          disabled={disabled}
          onChange={(e) => onChange({ ...choice, notify: e.target.checked })}
        />
        <span>
          Email {volunteers(counts.withEmail)} with an email address {about}
          {counts.withoutEmail > 0 && (
            <span className="ntc-muted-inline">
              {' '}({counts.withoutEmail} other{counts.withoutEmail === 1 ? ' has' : 's have'} none)
            </span>
          )}
        </span>
      </label>
      {choice.notify && (
        <>
          <label className="ntc-label" htmlFor="ntc-message">
            Add a note to the email, e.g. the reason <span className="ntc-muted-inline">(optional)</span>
          </label>
          <textarea
            id="ntc-message"
            className="ntc-textarea"
            rows={3}
            maxLength={2000}
            value={choice.message}
            disabled={disabled}
            onChange={(e) => onChange({ ...choice, message: e.target.value })}
          />
        </>
      )}
      {overQuota && (
        <p className="ntc-warn" role="alert">
          Only about {emailsLeft} email{emailsLeft === 1 ? ' is' : 's are'} left in today&apos;s
          sending limit ({dailyLimit} a day), and this needs {counts.withEmail}. Some volunteers may not get the
          email — they&apos;ll be listed afterwards.
        </p>
      )}
      {styles}
    </div>
  )
}
