'use client'

import { useState, useTransition } from 'react'
import { sendTestEmail, type TestEmailResult } from '../actions'

// Troubleshooting: send one email through the site's email setup (Resend)
// to the logged-in admin.
export default function TestEmailPanel() {
  const [result, setResult] = useState<TestEmailResult | null>(null)
  const [pending, startTransition] = useTransition()

  function send() {
    setResult(null)
    startTransition(async () => {
      try {
        setResult(await sendTestEmail())
      } catch (e) {
        setResult({ ok: false, error: e instanceof Error ? e.message : 'Something went wrong.' })
      }
    })
  }

  return (
    <section className="tep">
      <h2 className="tep-title">Email</h2>
      <p className="tep-text">
        Volunteer confirmations and coordinator alerts are sent by the website. Send yourself a test
        email to check that sending works.
      </p>
      <button type="button" className="btn btn-secondary" onClick={send} disabled={pending}>
        {pending ? 'Sending…' : 'Send test email to me'}
      </button>
      {result && (
        <p className={result.ok ? 'tep-ok' : 'tep-bad'} role={result.ok ? 'status' : 'alert'}>
          {result.ok
            ? `Sent to ${result.to}. If it isn't in your inbox within a few minutes, check junk/spam. (Email ID ${result.id})`
            : `Couldn't send: ${result.error}`}
        </p>
      )}
      <style>{`
        .tep { max-width: 900px; background: #fff; border: 1px solid var(--color-border); border-radius: 12px;
          padding: 18px 22px; box-shadow: var(--shadow-card); margin-top: 28px; }
        .tep-title { font-size: 20px; margin: 0 0 6px; color: var(--color-navy); }
        .tep-text { margin: 0 0 14px; color: var(--color-ink-soft); font-size: 15px; }
        .tep-ok, .tep-bad { margin: 12px 0 0; padding: 10px 14px; border-radius: 7px; font-size: 14px; font-weight: 600;
          overflow-wrap: anywhere; }
        .tep-ok { background: #e9f6ec; color: #1c6b34; border: 1px solid #b9e0c4; }
        .tep-bad { background: #fdecec; color: #8a1420; border: 1px solid #f3b9be; }
      `}</style>
    </section>
  )
}
