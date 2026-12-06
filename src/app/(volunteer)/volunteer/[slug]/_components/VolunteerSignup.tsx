'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { PublicSignup, PublicSignupSpot } from '@/lib/supabase/types'
import { sortSpots } from '@/lib/signups/spotOrder'
import { filledLabel, peopleLabel } from '@/lib/signups/counts'
import { formatEventWhen, formatSpotWhen, formatSpotDateHeading, formatSpotTime, spotDayKey } from '@/lib/signups/format'
import { isFullPhone } from '@/lib/utils/phone'
import { joinSignup, type JoinResult } from '../actions'
import TextField from '../../../_components/TextField'
import NoteField from '../../../_components/NoteField'
import VsuStyles from '../../../_components/VsuStyles'
import LostLinkForm, { JUNK_HINT, lostLinkSentText } from '../../../_components/LostLinkForm'
import { requestLostLink } from '../../../_actions/lostLink'

// One "group" people can join: a spot, or the whole event when there are no spots.
type Group = {
  key: string
  spotId: string | null
  title: string | null      // spot name
  when: string | null       // "Fri, Jan 15 · 7:30–9:00 AM"
  dayKey: string | null     // date-group key (list only)
  dayHeading: string | null // "Friday, June 26"
  time: string | null       // "5:30–6:00 PM"
  capacity: number | null
  filled: number
  names: string[]
}

type View =
  | { kind: 'list' }
  | { kind: 'form'; groupKey: string }
  | { kind: 'done'; group: Group; places: number; email: string }
  | { kind: 'lost' }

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
      key: 'event', spotId: null, title: null, when: null, dayKey: null, dayHeading: null, time: null,
      capacity: data.whole_event.capacity, filled: data.whole_event.filled, names: data.whole_event.names,
    }]
  }
  return sortSpots(data.spots).map((s: PublicSignupSpot) => ({
    key: s.id, spotId: s.id, title: s.name, when: formatSpotWhen(s.starts_at, s.ends_at),
    dayKey: s.starts_at ? spotDayKey(s.starts_at) : null,
    dayHeading: s.starts_at ? formatSpotDateHeading(s.starts_at) : null,
    time: s.starts_at ? formatSpotTime(s.starts_at, s.ends_at) : null,
    capacity: s.capacity, filled: s.filled, names: s.names,
  }))
}

// Consecutive spots on the same date share a heading; undated spots (sorted
// last) form a final group with no heading.
type DayGroup = { key: string; heading: string | null; items: Group[] }
function dayGroups(groups: Group[]): DayGroup[] {
  const out: DayGroup[] = []
  for (const g of groups) {
    const last = out[out.length - 1]
    if (last && last.key === (g.dayKey ?? 'undated')) last.items.push(g)
    else out.push({ key: g.dayKey ?? 'undated', heading: g.dayHeading, items: [g] })
  }
  return out
}

function placesLeft(g: Group): number | null {
  return g.capacity == null ? null : Math.max(0, g.capacity - g.filled)
}

function looksLikeEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
}

// Name, email and phone from the person's manage link ("Sign up for another
// spot"), looked up server-side from the token. Editable like any input.
export type Prefill = { name: string; email: string; phone: string }

export default function VolunteerSignup({ data, prefill: prefillProp = null }: { data: PublicSignup; prefill?: Prefill | null }) {
  const router = useRouter()
  // Kept from the first render: the token is removed from the address bar
  // below, so later refreshes render without it.
  const [blankForm] = useState<FormState>(() => (prefillProp ? { ...EMPTY_FORM, ...prefillProp } : EMPTY_FORM))
  const [view, setView] = useState<View>({ kind: 'list' })
  const [form, setForm] = useState<FormState>(blankForm)
  // Form-level error (shown above the Sign up button). `seq` changes on every
  // new error, so the same message shown twice still scrolls and focuses.
  // `dupName` set = the same-name question (Back / Sign up anyway).
  // `already` = same email on this spot: offers "Email me my link".
  const [error, setError] = useState<{ text: string; seq: number; dupName?: string; already?: boolean } | null>(null)
  const [linkSent, setLinkSent] = useState(false)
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

  // A manage token in the URL (?t=…) is only needed for this first render:
  // take it out of the address bar so it isn't bookmarked or shared along
  // with the page.
  useEffect(() => {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('t')) return
    url.searchParams.delete('t')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
  }, [])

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
  function showError(text: string, dupName?: string, already?: boolean) {
    errorSeq.current += 1
    setLinkSent(false)
    setError({ text, seq: errorSeq.current, dupName, already })
  }

  // "Email me my link" after already_registered: the lost-link send for the
  // email just typed (same limits, same generic answer).
  function emailMyLink() {
    if (pending) return
    const email = form.email
    startTransition(async () => {
      try {
        await requestLostLink({ slug: event.slug, email, website: form.website })
      } catch {
        // Same answer whatever happened.
      }
      setLinkSent(true)
    })
  }

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
    // Changing anything answers the same-name question; Sign up comes back.
    setError((e) => (e?.dupName ? null : e))
    // Typing in a field clears that field's message.
    if (key === 'name' || key === 'email' || key === 'phone') {
      setFieldErrors((fe) => (fe[key as FieldKey] ? { ...fe, [key]: undefined } : fe))
    }
    // A different email or spot makes "Email me my link" stale.
    if (key === 'email') setError((e) => (e?.already ? null : e))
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
    setLinkSent(false)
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
        setView({ kind: 'done', group, places, email: form.email.trim() })
        setForm(blankForm)
        setFieldErrors({})
        router.refresh() // live counts/names when they go back
        return
      }
      showError(
        messageFor(result),
        result.status === 'possible_duplicate_name' ? result.name : undefined,
        result.status === 'already_registered',
      )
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
          <p className="vsu-done-msg">
            {view.email
              ? `We've emailed a confirmation to ${view.email}, with a link to change or cancel.`
              : "If we have an email address on file for you, we'll send a confirmation there."}
          </p>
          <p className="vsu-done-hint">{JUNK_HINT}</p>
          <button type="button" className="vsu-btn vsu-btn-secondary" onClick={backToList}>
            Back to the sign-up page
          </button>
        </div>
        <VsuStyles />
      </div>
    )
  }

  // ── Lost your link? ──────────────────────────────────────────────────────
  if (view.kind === 'lost') {
    return (
      <div className="vsu" ref={topRef}>
        <button type="button" className="vsu-back" onClick={backToList}>← Back</button>
        {header}
        <LostLinkForm
          slug={event.slug}
          heading="Change or cancel your sign-up"
          intro="Enter the email you signed up with and we'll email you a link to change or cancel."
        />
        <VsuStyles />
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

          <NoteField value={form.note} onChange={(v) => set('note', v)} />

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
              {error.already && (
                linkSent ? (
                  <div className="vsu-ok" role="status" style={{ margin: '12px 0 0' }}>
                    <p>{lostLinkSentText(event.slug)}</p>
                    <p>{JUNK_HINT}</p>
                  </div>
                ) : (
                  <button type="button" className="vsu-btn vsu-btn-secondary" onClick={emailMyLink} disabled={pending}>
                    {pending ? 'Sending…' : 'Email me my link'}
                  </button>
                )
              )}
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
        <VsuStyles />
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

      {wholeEvent ? (
        <ul className="vsu-groups">
          {groups.map((g) => {
            const full = placesLeft(g) === 0
            return (
              <li key={g.key} className="vsu-card">
                <div className="vsu-card-head">
                  <h2 className="vsu-card-title">Volunteers</h2>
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
      ) : (
        <div className="vsu-days">
          {dayGroups(groups).map((day) => (
            <div key={day.key} className="vsu-day" role="group" aria-label={day.heading ?? undefined}>
              {day.heading && <h2 className="vsu-day-title">{day.heading}</h2>}
              <ul className="vsu-spots">
                {day.items.map((g) => {
                  const full = placesLeft(g) === 0
                  const count = full ? 'Full' : filledLabel(g.filled, g.capacity)
                  return (
                    <li key={g.key} className="vsu-spot">
                      {g.title && <h3 className="vsu-spot-name">{g.title}</h3>}
                      {!g.title && !g.time && <h3 className="vsu-spot-name">Volunteers</h3>}
                      <div className="vsu-spot-row">
                        <p className="vsu-spot-meta">
                          {g.time && <span className={g.title ? 'vsu-spot-time' : 'vsu-spot-time vsu-spot-time-main'}>{g.time}</span>}
                          <span className={full ? 'vsu-spot-count vsu-spot-full' : 'vsu-spot-count'}>{count}</span>
                        </p>
                        {isOpen && !full && (
                          <button type="button" className="vsu-btn vsu-btn-primary vsu-spot-join" onClick={() => openForm(g)}>
                            Join
                          </button>
                        )}
                      </div>
                      {g.names.length > 0 && (
                        <ul className="vsu-names">
                          {g.names.map((n, i) => <li key={`${n}-${i}`}>{n}</li>)}
                        </ul>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
      <p className="vsu-already">
        <button type="button" className="vsu-link" onClick={() => { backToList(); setView({ kind: 'lost' }) }}>
          Already signed up? Change or cancel
        </button>
      </p>
      <VsuStyles />
    </div>
  )
}
