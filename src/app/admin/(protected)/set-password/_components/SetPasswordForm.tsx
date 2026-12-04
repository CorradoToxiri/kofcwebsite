'use client'

import { useMemo, useState } from 'react'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'

const MIN_LENGTH = 10

// Translate Supabase error codes into plain language; never show the raw error.
function friendlyError(code: string | undefined): string {
  switch (code) {
    case 'same_password':
      return 'Choose a password that is different from your current one.'
    case 'weak_password':
      return 'Include a lowercase letter, an uppercase letter and a number, and avoid common passwords.'
    case 'reauthentication_needed':
    case 'session_not_found':
    case 'session_expired':
      return 'For your security, please log out, sign in again, and then change your password.'
    default:
      return "We couldn't update your password. Please try again in a moment."
  }
}

export default function SetPasswordForm() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), [])

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < MIN_LENGTH) {
      setError(`Use at least ${MIN_LENGTH} characters.`)
      return
    }
    if (password !== confirm) {
      setError("Those passwords don't match.")
      return
    }
    setSaving(true)
    setError(null)
    const { error } = await supabase.auth.updateUser({ password })
    if (error) {
      setSaving(false)
      setError(friendlyError(error.code))
      return
    }
    window.location.assign('/admin?password=updated')
  }

  return (
    <div className="pw">
      <h1 className="pw-title">Set a new password</h1>
      <p className="pw-lede">
        Use at least {MIN_LENGTH} characters, with a lowercase letter, an uppercase letter and a number.
      </p>

      <form className="pw-form" onSubmit={handleSubmit} noValidate>
        {error && <p className="pw-error" role="alert">{error}</p>}
        <div>
          <label className="pw-label" htmlFor="password">New password</label>
          <input
            id="password" name="password" type={show ? 'text' : 'password'}
            autoComplete="new-password" required className="pw-input"
            value={password} onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div>
          <label className="pw-label" htmlFor="confirm">Confirm password</label>
          <input
            id="confirm" name="confirm" type={show ? 'text' : 'password'}
            autoComplete="new-password" required className="pw-input"
            value={confirm} onChange={(e) => setConfirm(e.target.value)}
          />
        </div>
        <label className="pw-show">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          Show passwords
        </label>
        <button type="submit" className="pw-btn" disabled={saving}>
          {saving ? 'Saving…' : 'Save password'}
        </button>
      </form>

      <style>{`
        .pw { max-width: 420px; }
        .pw-title { font-size: 28px; margin: 0 0 8px; color: var(--color-navy); }
        .pw-lede { color: var(--color-ink-soft); margin: 0 0 22px; }
        .pw-form {
          display: flex; flex-direction: column; gap: 16px;
          background: #fff; border: 1px solid var(--color-border); border-radius: 12px;
          padding: 24px 22px; box-shadow: var(--shadow-card);
        }
        .pw-label { display: block; font-size: 13px; font-weight: 600; color: var(--color-ink-soft); margin-bottom: 6px; }
        .pw-input {
          width: 100%; box-sizing: border-box; padding: 11px 13px; font-size: 15px;
          font-family: var(--font-sans); color: var(--color-ink); background: #fff;
          border: 1px solid var(--color-border-strong); border-radius: 7px;
        }
        .pw-input:focus { outline: none; border-color: var(--color-navy); box-shadow: 0 0 0 3px rgba(0,48,135,.12); }
        .pw-show { display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--color-ink-soft); cursor: pointer; }
        .pw-btn {
          cursor: pointer; padding: 12px 16px; font-size: 15px; font-weight: 700;
          font-family: var(--font-sans); border: 0; border-radius: 7px;
          background: var(--color-navy); color: #fff;
        }
        .pw-btn:hover:not(:disabled) { background: var(--color-navy-dark); }
        .pw-btn:disabled { opacity: .6; cursor: not-allowed; }
        .pw-error {
          margin: 0; padding: 10px 12px; border-radius: 7px; font-size: 13.5px;
          background: #fdecec; color: #8a1220; border: 1px solid #f3c2c7;
        }
      `}</style>
    </div>
  )
}
