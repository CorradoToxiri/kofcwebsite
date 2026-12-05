'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { requestLostLink } from '../_actions/lostLink'
import TextField from './TextField'

export const JUNK_HINT = "If you don't see the email within a few minutes, please check your junk or spam folder."

function looksLikeEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
}

// The generic answer: never says whether the email is signed up.
export function lostLinkSentText(slug: string | null): string {
  return slug
    ? "If that email is signed up for this event, we've sent you a link."
    : "If that email is signed up for an upcoming event, we've sent you a link."
}

// "Lost your link?": email + honeypot. slug = the event's page; null when the
// event isn't known (an invalid manage link) — then links for every upcoming
// event that email is signed up for are sent.
export default function LostLinkForm({ slug, heading, intro }: {
  slug: string | null
  heading: string
  intro: string
}) {
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('')
  const [fieldError, setFieldError] = useState<{ text: string; seq: number } | null>(null)
  const [sent, setSent] = useState(false)
  const [pending, startTransition] = useTransition()
  const sentRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!fieldError) return
    const el = document.getElementById('vsu-lost-email')
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el?.focus({ preventScroll: true })
  }, [fieldError])

  useEffect(() => {
    if (sent) sentRef.current?.focus()
  }, [sent])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (pending) return
    const v = email.trim()
    if (!v || !looksLikeEmail(v)) {
      setFieldError({
        text: v ? 'Please check your email address — it should look like name@example.com.' : 'Please enter your email.',
        seq: Date.now(),
      })
      return
    }
    startTransition(async () => {
      try {
        await requestLostLink({ slug, email: v, website })
      } catch {
        // Same answer whatever happened.
      }
      setSent(true)
    })
  }

  if (sent) {
    return (
      <div className="vsu-ok" role="status" tabIndex={-1} ref={sentRef}>
        <p>{lostLinkSentText(slug)}</p>
        <p>{JUNK_HINT}</p>
      </div>
    )
  }

  return (
    <form className="vsu-form" onSubmit={submit} noValidate>
      <div>
        <h2 className="vsu-section-title">{heading}</h2>
        <p className="vsu-section-intro">{intro}</p>
      </div>
      <TextField
        id="vsu-lost-email" label="Email" required
        error={fieldError?.text} value={email}
        onChange={(v) => { setEmail(v); setFieldError(null) }}
        inputProps={{ type: 'email', autoComplete: 'email', inputMode: 'email', maxLength: 254 }}
      />
      <div className="vsu-hp" aria-hidden="true">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </label>
      </div>
      <button type="submit" className="vsu-btn vsu-btn-primary" disabled={pending}>
        {pending ? 'Sending…' : 'Email me my link'}
      </button>
    </form>
  )
}
