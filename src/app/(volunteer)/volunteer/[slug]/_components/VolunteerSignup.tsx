'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { PublicSignup, PublicSignupSpot } from '@/lib/supabase/types'
import { sortSpots } from '@/lib/signups/spotOrder'
import { filledLabel, peopleLabel } from '@/lib/signups/counts'
import { formatEventWhen, formatSpotWhen } from '@/lib/signups/format'
import { isFullPhone } from '@/lib/utils/phone'
import { joinSignup, type JoinResult } from '../actions'

// One "group" people can join: a spot, or the whole event when there are no spots.
type Group = {
  key: string
  spotId: string | null
  title: string | null      // spot name
  when: string | null       // "Fri, Jan 15 · 7:30–9:00 AM"
  capacity: number | null
  filled: number
  names: string[]
}

type View =
  | { kind: 'list' }
  | { kind: 'form'; groupKey: string }
  | { kind: 'done'; group: Group; places: number }

type FormState = {
  name: string
  email: string
  phone: string
  places: number
  otherNames: string
  note: string
  website: string // honeypot
}

type FieldKey = 'name' | 'email' | 'phone'
type FieldErrors = Partial<Record<FieldKey, string>>
const FIELD_ORDER: FieldKey[] = ['name', 'email', 'phone']

const EMPTY_FORM: FormState = { name: '', email: '', phone: '', places: 1, otherNames: '', note: '', website: '' }

function groupsFrom(data: PublicSignup): Group[] {
  if (data.whole_event) {
    return [{
      key: 'event', spotId: null, title: null, when: null,
      capacity: data.whole_event.capacity, filled: data.whole_event.filled, names: data.whole_event.names,
    }]
  }
  return sortSpots(data.spots).map((s: PublicSignupSpot) => ({
    key: s.id, spotId: s.id, title: s.name, when: formatSpotWhen(s.starts_at, s.ends_at),
    capacity: s.capacity, filled: s.filled, names: s.names,
  }))
}

function placesLeft(g: Group): number | null {
  return g.capacity == null ? null : Math.max(0, g.capacity - g.filled)
}

function looksLikeEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
}

export default function VolunteerSignup({ data }: { data: PublicSignup }) {
  const router = useRouter()
  const [view, setView] = useState<View>({ kind: 'list' })
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  // Form-level error (shown above the Sign up button). `seq` changes on every
  // new error, so the same message shown twice still scrolls and focuses.
  // `dupName` set = the same-name question (Back / Sign up anyway).
  const [error, setError] = useState<{ text: string; seq: number; dupName?: string } | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [focusField, setFocusField] = useState<{ key: FieldKey; seq: number } | null>(null)
  const [pending, startTransition] = useTransition()
  const topRef = useRef<HTMLDivElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)

  const { event, signup } = data
  const groups = groupsFrom(data)
  const isOpen = signup.state === 'open'
  const wholeEvent = Boolean(data.whole_event)
  const emailRequired = signup.email_required
  const phoneRequired = signup.phone_required

  // Each view change starts at the top of the page (small phone screens).
  useEffect(() => {
    topRef.current?.scrollIntoView({ block: 'start' })
  }, [view.kind])

  // Errors go where the person is looking: scroll the message to the middle
  // of the screen and focus it (screen readers announce it via role="alert").
  useEffect(() => {
    if (!error) return
    const el = errorRef.current
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el?.focus({ preventScroll: true })
  }, [error])

  useEffect(() => {
    if (!focusField) return
    const el = document.getElementById(`vsu-${focusField.key}`)
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el?.focus({ preventScroll: true })
  }, [focusField])

  const errorSeq = useRef(0)
  function showError(text: string, dupName?: string) {
    errorSeq.current += 1
    setError({ text, seq: errorSeq.current, dupName })
  }

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
    // Changing anything answers the same-name question; Sign up comes back.
    setError((e) => (e?.dupName ? null : e))
    // Typing in a field clears that field's message.
    if (key === 'name' || key === 'email' || key === 'phone') {
      setFieldErrors((fe) => (fe[key as FieldKey] ? { ...fe, [key]: undefined } : fe))
    }
  }

  // Client-side checks mirror register_for_signup.
  function checkFields(): FieldErrors {
    const fe: FieldErrors = {}
    const email = form.email.trim()
    const phone = form.phone.trim()
    if (!form.name.trim()) fe.name = 'Please enter your name.'
    if (!email) {
      if (emailRequired) fe.email = 'Please enter your email.'
    } else if (!looksLikeEmail(email)) {
      fe.email = 'Please check your email address — it should look like name@example.com.'
    }
    if (!phone) {
      if (phoneRequired) fe.phone = 'Please enter your mobile phone number.'
    } else if (!isFullPhone(phone)) {
      fe.phone = 'Please enter the full phone number, including the area code (10 digits).'
    }
    return fe
  }

  function openForm(g: Group) {
    setError(null)
    setFieldErrors({})
    setForm((f) => ({ ...f, places: 1 }))
    setView({ kind: 'form', groupKey: g.key })
  }

  function backToList() {
    setError(null)
    setFieldErrors({})
    setView({ kind: 'list' })
  }

  const formGroup = view.kind === 'form' ? groups.find((g) => g.key === view.groupKey) ?? null : null
  const left = formGroup ? placesLeft(formGroup) : null
  const maxPlaces = Math.max(1, Math.min(4, left ?? 4))

  function messageFor(result: JoinResult): string {
    switch (result.status) {
      case 'full':
        return wholeEvent ? 'Sorry — this event just filled up.' : 'Sorry — that spot just filled up.'
      case 'not_enough_places':
        return `Only ${result.places_left} ${result.places_left === 1 ? 'place' : 'places'} left. Please choose fewer people.`
      case 'already_registered':
        return `You're already signed up for this ${wholeEvent ? 'event' : 'spot'} with this email.`
      case 'possible_duplicate_name':
        return `Someone named ${result.name} is already signed up for this ${wholeEvent ? 'event' : 'spot'}. If that's you, you're all set.`
      case 'rate_limited':
        return 'Please wait a few minutes and try again.'
      case 'closed':
        return 'Sorry — sign-ups for this event are closed.'
      case 'invalid':
        return result.message
      case 'email_required':
        return 'This sign-up needs your email address. Please add it above.'
      case 'phone_required':
        return 'This sign-up needs your mobile phone number. Please add it above.'
      case 'invalid_email':
        return 'Please check your email address above.'
      case 'invalid_phone':
        return 'Please enter your full phone number above, including the area code.'
      case 'not_found':
      case 'spot_required':
        return 'This sign-up has changed. Please go back and try again.'
      default:
        return 'Something went wrong. Please try again.'
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    submit(false)
  }

  // confirmDuplicateName: "Sign up anyway" after the same-name question —
  // resends the same data; every other rule still applies on the server.
  function submit(confirmDuplicateName: boolean) {
    if (!formGroup || pending) return
    setError(null)

    const fe = checkFields()
    setFieldErrors(fe)
    const firstBad = FIELD_ORDER.find((k) => fe[k])
    if (firstBad) {
      errorSeq.current += 1
      setFocusField({ key: firstBad, seq: errorSeq.current })
      return
    }
    const places = Math.min(form.places, maxPlaces)

    const group = formGroup
    startTransition(async () => {
      let result: JoinResult
      try {
        result = await joinSignup({
          slug: event.slug,
          spotId: group.spotId,
          name: form.name,
          email: form.email,
          phone: form.phone,
          places,
          otherNames: places > 1 ? form.otherNames : '',
          note: form.note,
          website: form.website,
          confirmDuplicateName,
        })
      } catch {
        result = { status: 'error' }
      }

      if (result.status === 'ok') {
        setView({ kind: 'done', group, places })
        setForm(EMPTY_FORM)
        setFieldErrors({})
        router.refresh() // live counts/names when they go back
        return
      }
      showError(messageFor(result), result.status === 'possible_duplicate_name' ? result.name : undefined)
      if (result.status === 'not_enough_places') {
        set('places', Math.max(1, Math.min(form.places, result.places_left)))
      }
      if (['full', 'not_enough_places', 'closed', 'not_found', 'spot_required'].includes(result.status)) {
        router.refresh() // show the current counts
      }
    })
  }

  // ── Event header (shown on every view) ──────────────────────────────────
  const header = (
    <header className="vsu-event">
      <h1 className="vsu-title">{event.title}</h1>
      <p className="vsu-when">{formatEventWhen(event.starts_at, event.ends_at)}</p>
      {(event.location_name || event.location_address) && (
        <p className="vsu-where">
          {event.location_name && <span className="vsu-where-name">{event.location_name}</span>}
          {event.location_address && <span>{event.location_address}</span>}
          {event.location_map_url && (
            <a href={event.location_map_url} target="_blank" rel="noopener noreferrer" className="vsu-map">
              Open map
            </a>
          )}
        </p>
      )}
    </header>
  )

  // ── Confirmation ─────────────────────────────────────────────────────────
  if (view.kind === 'done') {
    const g = view.group
    return (
      <div className="vsu" ref={topRef}>
        <div className="vsu-done" role="status">
          <div className="vsu-done-check" aria-hidden="true">✓</div>
          <h1 className="vsu-done-title">You&apos;re signed up!</h1>
          <dl className="vsu-done-list">
            <dt>Event</dt>
            <dd>{event.title}</dd>
            <dt>When</dt>
            <dd>{g.when ?? formatEventWhen(event.starts_at, event.ends_at)}</dd>
            {g.title && (<><dt>Spot</dt><dd>{g.title}</dd></>)}
            <dt>People</dt>
            <dd>{peopleLabel(view.places)}</dd>
          </dl>
          <p className="vsu-done-note">To change or cancel, please contact the organizer.</p>
          <button type="button" className="vsu-btn vsu-btn-secondary" onClick={backToList}>
            Back to the sign-up page
          </button>
        </div>
        <Styles />
      </div>
    )
  }

  // ── Join form ────────────────────────────────────────────────────────────
  if (view.kind === 'form' && formGroup) {
    const g = formGroup
    return (
      <div className="vsu" ref={topRef}>
        <button type="button" className="vsu-back" onClick={backToList}>← Back</button>
        {header}

        <form className="vsu-form" onSubmit={handleSubmit} noValidate>
          <div className="vsu-joining">
            <span className="vsu-joining-label">You&apos;re signing up for</span>
            {g.title && <strong>{g.title}</strong>}
            {g.when && (g.title ? <span className="vsu-joining-when">{g.when}</span> : <strong>{g.when}</strong>)}
            {!g.title && !g.when && <strong>{event.title}</strong>}
          </div>

          <TextField
            id="vsu-name" label="Your name" required
            error={fieldErrors.name} value={form.name} onChange={(v) => set('name', v)}
            inputProps={{ autoComplete: 'name', maxLength: 120 }}
          />

          <TextField
            id="vsu-email" label="Email" required={emailRequired}
            error={fieldErrors.email} value={form.email} onChange={(v) => set('email', v)}
            help={emailRequired ? undefined : "Add your email if you'd like to be able to change or cancel your sign-up later."}
            inputProps={{ type: 'email', autoComplete: 'email', inputMode: 'email', maxLength: 254 }}
          />

          <TextField
            id="vsu-phone" label="Mobile phone" required={phoneRequired}
            error={fieldErrors.phone} value={form.phone} onChange={(v) => set('phone', v)}
            inputProps={{ type: 'tel', autoComplete: 'tel', inputMode: 'tel', maxLength: 40 }}
          />

          <label className="vsu-field">
            <span className="vsu-label">How many people?</span>
            <select
              className="vsu-input vsu-select" value={Math.min(form.places, maxPlaces)}
              onChange={(e) => set('places', Number(e.target.value))}
            >
              {Array.from({ length: maxPlaces }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>{n === 1 ? 'Just me' : `${n} people`}</option>
              ))}
            </select>
            {left != null && left < 4 && (
              <span className="vsu-help">{left === 1 ? 'Only 1 place left.' : `${left} places left.`}</span>
            )}
          </label>

          {Math.min(form.places, maxPlaces) > 1 && (
            <label className="vsu-field">
              <span className="vsu-label">Other names <span className="vsu-opt">(optional)</span></span>
              <input
                className="vsu-input" value={form.otherNames}
                onChange={(e) => set('otherNames', e.target.value)} maxLength={300}
              />
            </label>
          )}

          <label className="vsu-field">
            <span className="vsu-label">Note or question for the organizers <span className="vsu-opt">(optional)</span></span>
            <textarea
              className="vsu-input vsu-textarea" rows={3} value={form.note}
              onChange={(e) => set('note', e.target.value)} maxLength={1000}
            />
            <span className="vsu-help">Only the organizers see this.</span>
          </label>

          {/* Honeypot: hidden from people and screen readers; bots fill it. */}
          <div className="vsu-hp" aria-hidden="true">
            <label>
              Website
              <input
                tabIndex={-1} autoComplete="off" value={form.website}
                onChange={(e) => set('website', e.target.value)}
              />
            </label>
          </div>

          <p className="vsu-public-note">Your name will be shown on this page.</p>

          {error && (
            <div
              key={error.seq} ref={errorRef} role="alert" tabIndex={-1}
              className={error.dupName ? 'vsu-error vsu-dup' : 'vsu-error'}
            >
              <p className="vsu-dup-text">{error.text}</p>
              {error.dupName && (
                <div className="vsu-dup-btns">
                  <button type="button" className="vsu-btn vsu-btn-secondary" onClick={backToList} disabled={pending}>
                    Back
                  </button>
                  <button type="button" className="vsu-btn vsu-btn-primary" onClick={() => submit(true)} disabled={pending}>
                    {pending ? 'Signing you up…' : 'Sign up anyway'}
                  </button>
                </div>
              )}
            </div>
          )}

          {!error?.dupName && (
            <button type="submit" className="vsu-btn vsu-btn-primary vsu-submit" disabled={pending}>
              {pending ? 'Signing you up…' : 'Sign up'}
            </button>
          )}
        </form>
        <Styles />
      </div>
    )
  }

  // ── List ─────────────────────────────────────────────────────────────────
  return (
    <div className="vsu" ref={topRef}>
      {header}

      {event.description && <p className="vsu-desc">{event.description}</p>}

      {signup.instructions && (
        <div className="vsu-instructions">
          <span className="vsu-instructions-label">For volunteers</span>
          <p>{signup.instructions}</p>
        </div>
      )}

      {!isOpen && (
        <div className="vsu-closed" role="status">Sign-ups for this event are closed.</div>
      )}

      <ul className="vsu-groups">
        {groups.map((g) => {
          const remaining = placesLeft(g)
          const full = remaining === 0
          return (
            <li key={g.key} className="vsu-card">
              <div className="vsu-card-head">
                {g.title && <h2 className="vsu-card-title">{g.title}</h2>}
                {!g.title && !g.when && <h2 className="vsu-card-title">Volunteers</h2>}
                {g.when && <p className={g.title ? 'vsu-card-when' : 'vsu-card-title'}>{g.when}</p>}
              </div>
              <p className="vsu-count">{filledLabel(g.filled, g.capacity)}</p>
              {g.names.length > 0 && (
                <ul className="vsu-names">
                  {g.names.map((n, i) => <li key={`${n}-${i}`}>{n}</li>)}
                </ul>
              )}
              {isOpen && (
                full ? (
                  <span className="vsu-full">Full</span>
                ) : (
                  <button type="button" className="vsu-btn vsu-btn-primary" onClick={() => openForm(g)}>
                    Join
                  </button>
                )
              )}
            </li>
          )
        })}
      </ul>
      <Styles />
    </div>
  )
}

// One labelled text input: "(optional)" / "(required) *", a help line, and
// its error message underneath (linked with aria-describedby).
function TextField({ id, label, required, help, error, value, onChange, inputProps }: {
  id: string
  label: string
  required: boolean
  help?: string
  error?: string
  value: string
  onChange: (v: string) => void
  inputProps: React.InputHTMLAttributes<HTMLInputElement>
}) {
  const describedBy = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  return (
    <div className="vsu-field">
      <label className="vsu-label" htmlFor={id}>
        {label}{' '}
        {required ? (
          <span className="vsu-req">(required)<span className="vsu-star" aria-hidden="true"> *</span></span>
        ) : (
          <span className="vsu-opt">(optional)</span>
        )}
      </label>
      <input
        {...inputProps}
        id={id}
        className={`vsu-input${error ? ' vsu-input-bad' : ''}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
      {help && <span id={`${id}-help`} className="vsu-help">{help}</span>}
      {error && <span id={`${id}-error`} className="vsu-field-error">{error}</span>}
    </div>
  )
}

function Styles() {
  return (
    <style>{`
      .vsu { max-width: 640px; margin: 0 auto; padding: 28px 18px 56px; font-size: 18px;
        line-height: 1.5; color: var(--color-ink); scroll-margin-top: 0; }
      .vsu-event { margin-bottom: 18px; }
      .vsu-title { font-family: var(--font-serif); font-size: 30px; line-height: 1.2; color: var(--color-navy); margin: 0 0 8px; }
      .vsu-when { font-weight: 700; margin: 0 0 6px; color: var(--color-ink); }
      .vsu-where { margin: 0; display: flex; flex-direction: column; gap: 2px; color: var(--color-ink-soft); }
      .vsu-where-name { color: var(--color-ink); font-weight: 600; }
      .vsu-map { display: inline-flex; align-items: center; min-height: 44px; font-weight: 700;
        color: var(--color-navy); text-decoration: underline; width: fit-content; }
      .vsu-desc { margin: 0 0 18px; white-space: pre-line; color: var(--color-ink-soft); }
      .vsu-instructions { background: var(--color-surface-warm, #FBF6EA); border-left: 4px solid var(--color-gold);
        border-radius: 8px; padding: 14px 16px; margin: 0 0 22px; }
      .vsu-instructions-label { display: block; font-size: 13px; font-weight: 700; letter-spacing: .08em;
        text-transform: uppercase; color: var(--color-gold-dark); margin-bottom: 4px; }
      .vsu-instructions p { margin: 0; white-space: pre-line; }

      .vsu-closed { background: #F1F2F4; border: 1px solid var(--color-border-strong); border-radius: 10px;
        padding: 14px 16px; font-weight: 700; margin-bottom: 18px; }
      .vsu-error { background: #FDECEC; border: 1px solid #F3B9BE; color: #8A1420; border-radius: 10px;
        padding: 14px 16px; font-weight: 600; margin-bottom: 18px; }

      .vsu-groups { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 14px; }
      .vsu-card { background: #fff; border: 1px solid var(--color-border); border-radius: 14px;
        padding: 18px; box-shadow: var(--shadow-sm); display: flex; flex-direction: column; gap: 8px; }
      .vsu-card-head { display: flex; flex-direction: column; gap: 2px; }
      .vsu-card-title { font-family: var(--font-sans); font-size: 20px; font-weight: 700; color: var(--color-navy); margin: 0; }
      .vsu-card-when { margin: 0; font-weight: 600; color: var(--color-ink-soft); }
      .vsu-count { margin: 0; font-weight: 700; color: var(--color-ink); }
      .vsu-names { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
      .vsu-names li { background: var(--color-surface-alt); border-radius: 999px; padding: 3px 12px; font-size: 16px; }
      .vsu-full { display: inline-flex; align-items: center; justify-content: center; min-height: 48px;
        border-radius: 10px; background: #F1F2F4; color: var(--color-muted); font-weight: 700; }

      .vsu-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 52px;
        padding: 0 22px; border-radius: 10px; font-size: 18px; font-weight: 700; cursor: pointer;
        border: 2px solid transparent; width: 100%; }
      .vsu-btn-primary { background: var(--color-navy); color: #fff; }
      .vsu-btn-primary:hover { background: var(--color-navy-dark); }
      .vsu-btn-primary:disabled { opacity: .65; cursor: wait; }
      .vsu-btn-secondary { background: #fff; color: var(--color-navy); border-color: var(--color-navy); }
      .vsu-btn:focus-visible, .vsu-back:focus-visible, .vsu-input:focus { outline: 3px solid var(--color-gold); outline-offset: 2px; }

      .vsu-back { background: none; border: none; font-size: 18px; font-weight: 700; color: var(--color-navy);
        min-height: 44px; padding: 0; cursor: pointer; margin-bottom: 8px; }
      .vsu-form { display: flex; flex-direction: column; gap: 18px; }
      .vsu-joining { background: var(--color-surface-alt); border-radius: 10px; padding: 14px 16px;
        display: flex; flex-direction: column; gap: 2px; }
      .vsu-joining-label { font-size: 15px; color: var(--color-muted); }
      .vsu-joining-when { font-weight: 600; color: var(--color-ink-soft); }
      .vsu-field { display: flex; flex-direction: column; gap: 6px; }
      .vsu-label { font-weight: 700; color: var(--color-navy); }
      .vsu-req, .vsu-opt { font-weight: 400; font-size: 15px; color: var(--color-muted); }
      .vsu-help { font-size: 15px; color: var(--color-muted); }
      .vsu-star { color: #C0182B; font-weight: 700; }
      .vsu-field-error { font-size: 16px; font-weight: 600; color: #8A1420; }
      .vsu-input-bad { border-color: #C0182B; background: #FFF8F8; }
      .vsu-error:focus { outline: 3px solid var(--color-gold); outline-offset: 2px; }
      .vsu-input { font: inherit; font-size: 18px; color: var(--color-ink); min-height: 52px;
        padding: 10px 14px; border: 1.5px solid var(--color-border-strong); border-radius: 10px;
        background: #fff; width: 100%; }
      .vsu-select { appearance: auto; }
      .vsu-textarea { min-height: 96px; resize: vertical; }
      .vsu-hp { position: absolute; left: -10000px; top: auto; width: 1px; height: 1px; overflow: hidden; }
      .vsu-public-note { margin: 4px 0 0; font-size: 15px; color: var(--color-muted); }
      .vsu-submit { margin-top: -6px; }
      .vsu-form .vsu-error { margin: 0; }
      .vsu-dup-text { margin: 0; }
      .vsu-dup { background: #FFF6E0; border-color: #F0D58C; color: #5C4300; }
      .vsu-dup-btns { display: flex; flex-direction: column; gap: 10px; margin-top: 14px; }
      @media (min-width: 700px) { .vsu-dup-btns { flex-direction: row; } .vsu-dup-btns .vsu-btn { width: auto; flex: 1; } }

      .vsu-done { text-align: center; padding-top: 12px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
      .vsu-done-check { width: 64px; height: 64px; border-radius: 50%; background: #E4F5E9; color: #1F7A3D;
        display: flex; align-items: center; justify-content: center; font-size: 34px; font-weight: 700; }
      .vsu-done-title { font-family: var(--font-serif); font-size: 30px; color: var(--color-navy); margin: 0; }
      .vsu-done-list { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; text-align: left;
        background: #fff; border: 1px solid var(--color-border); border-radius: 12px; padding: 16px 18px;
        margin: 4px 0; width: 100%; }
      .vsu-done-list dt { color: var(--color-muted); }
      .vsu-done-list dd { margin: 0; font-weight: 600; }
      .vsu-done-note { margin: 0; }

      @media (min-width: 700px) {
        .vsu { padding-top: 44px; }
        .vsu-title { font-size: 36px; }
        .vsu-card .vsu-btn, .vsu-full { width: auto; min-width: 160px; align-self: flex-start; }
      }
    `}</style>
  )
}
