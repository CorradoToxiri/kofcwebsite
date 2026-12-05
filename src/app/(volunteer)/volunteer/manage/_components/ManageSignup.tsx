'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import type { ManageRegistration, ManageSpot, ManageView } from '@/lib/supabase/types'
import { sortSpots } from '@/lib/signups/spotOrder'
import { peopleLabel } from '@/lib/signups/counts'
import { formatEventWhen, formatSpotWhen } from '@/lib/signups/format'
import { orderedRegistrations, spotTitle } from '@/lib/signups/manage'
import { isFullPhone } from '@/lib/utils/phone'
import TextField from '../../../_components/TextField'
import NoteField from '../../../_components/NoteField'
import VsuStyles from '../../../_components/VsuStyles'
import {
  cancelRegistration, updatePhone, updateRegistration,
  type CancelResult, type EditResult, type PhoneResult,
} from '../actions'

type EditForm = { spotId: string | null; name: string; places: number; otherNames: string; note: string }
type Msg = { text: string; seq: number }

const CLOSED_TEXT = 'Changes are closed — please contact the organizer.'

export default function ManageSignup({ token, initialView }: { token: string; initialView: ManageView }) {
  const [view, setView] = useState(initialView)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<EditForm | null>(null)
  const [nameError, setNameError] = useState<Msg | null>(null)
  const [formError, setFormError] = useState<Msg | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  // Message typed in the cancel confirmation: only goes into the coordinator
  // alert, never saved. Starts empty each time.
  const [cancelMessage, setCancelMessage] = useState('')
  const [notice, setNotice] = useState<Msg | null>(null)
  const [phoneEditing, setPhoneEditing] = useState(false)
  const [phone, setPhone] = useState('')
  const [phoneError, setPhoneError] = useState<Msg | null>(null)
  const [pending, startTransition] = useTransition()

  const formErrorRef = useRef<HTMLDivElement>(null)
  const noticeRef = useRef<HTMLDivElement>(null)
  const confirmRef = useRef<HTMLDivElement>(null)
  const seq = useRef(0)
  const next = () => ++seq.current

  const { event, signup, volunteer } = view
  const hasSpots = view.spots.length > 0
  const editable = signup.editable
  const items = orderedRegistrations(view)
  const orderedSpots = sortSpots(view.spots)

  // Errors and notices go where the person is looking (as on the sign-up form).
  useEffect(() => {
    if (!formError) return
    formErrorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    formErrorRef.current?.focus({ preventScroll: true })
  }, [formError])
  useEffect(() => {
    if (!nameError) return
    const el = document.getElementById('vsu-edit-name')
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el?.focus({ preventScroll: true })
  }, [nameError])
  useEffect(() => {
    if (!phoneError) return
    const el = document.getElementById('vsu-phone')
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    el?.focus({ preventScroll: true })
  }, [phoneError])
  useEffect(() => {
    if (!notice) return
    noticeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    noticeRef.current?.focus({ preventScroll: true })
  }, [notice])
  useEffect(() => {
    if (confirmId) confirmRef.current?.focus()
  }, [confirmId])

  function closeEditors() {
    setEditingId(null)
    setForm(null)
    setNameError(null)
    setFormError(null)
    setConfirmId(null)
  }

  function startEdit(reg: ManageRegistration) {
    closeEditors()
    setNotice(null)
    setEditingId(reg.id)
    setForm({
      spotId: reg.spot_id,
      name: reg.full_name,
      places: reg.places,
      otherNames: reg.other_names ?? '',
      note: reg.note ?? '',
    })
  }

  function startCancel(reg: ManageRegistration) {
    closeEditors()
    setNotice(null)
    setCancelMessage('')
    setConfirmId(reg.id)
  }

  // Places this registration could have in a spot: what's free there, plus
  // its own places when it's already on that spot. null = no limit.
  function placesLeftFor(spotId: string | null, reg: ManageRegistration): number | null {
    const own = spotId === reg.spot_id ? reg.places : 0
    if (spotId == null) {
      return signup.capacity == null ? null : signup.capacity - signup.filled + own
    }
    const s = view.spots.find((x) => x.id === spotId)
    if (!s || s.capacity == null) return null
    return s.capacity - s.filled + own
  }

  // Most people this registration can choose in a spot: up to 4 and what's
  // free there — but never fewer than they already have when staying on
  // their own spot (an admin may have overbooked it; keeping or reducing
  // never needs room, 033).
  function maxPlacesFor(spotId: string | null, reg: ManageRegistration): number {
    const left = placesLeftFor(spotId, reg)
    const keep = spotId === reg.spot_id ? reg.places : 1
    return Math.max(1, keep, Math.min(4, left ?? 4))
  }

  // Spots this person is already on (other than the registration being edited).
  function takenSpotIds(reg: ManageRegistration): Set<string> {
    return new Set(view.registrations.filter((r) => r.id !== reg.id && r.spot_id).map((r) => r.spot_id!))
  }

  function closeChanges() {
    setView((v) => ({ ...v, signup: { ...v.signup, editable: false } }))
    closeEditors()
    setNotice({ text: CLOSED_TEXT, seq: next() })
  }

  function messageFor(r: EditResult | CancelResult): string {
    switch (r.status) {
      case 'full':
        return hasSpots ? 'Sorry — that spot is full.' : 'Sorry — this event is full.'
      case 'not_enough_places':
        return `Only ${r.places_left} ${r.places_left === 1 ? 'place' : 'places'} left. Please choose fewer people.`
      case 'already_registered':
        return "You're already signed up for that spot."
      case 'invalid':
        return r.message
      case 'invalid_token':
        return "This link isn't valid anymore. Please reload the page."
      case 'not_found':
      case 'spot_required':
        return 'This sign-up has changed. Please reload the page and try again.'
      default:
        return 'Something went wrong. Please try again.'
    }
  }

  function save(reg: ManageRegistration) {
    if (!form || pending) return
    setFormError(null)
    if (!form.name.trim()) {
      setNameError({ text: 'Please enter your name.', seq: next() })
      return
    }
    const max = maxPlacesFor(form.spotId, reg)
    const places = Math.min(form.places, max)

    startTransition(async () => {
      let r: EditResult
      try {
        r = await updateRegistration({
          token,
          registrationId: reg.id,
          spotId: form.spotId,
          name: form.name,
          places,
          otherNames: places > 1 ? form.otherNames : '',
          note: form.note,
        })
      } catch {
        r = { status: 'error' }
      }
      if (r.status === 'ok') {
        const changed = JSON.stringify(r.before) !== JSON.stringify(r.after)
        if (r.view) setView(r.view)
        closeEditors()
        setNotice({
          text: changed ? "Saved. We've emailed you the updated details." : 'Saved — nothing was changed.',
          seq: next(),
        })
        return
      }
      if (r.status === 'closed') return closeChanges()
      if (r.status === 'invalid' && r.field === 'name') {
        setNameError({ text: r.message, seq: next() })
        return
      }
      setFormError({ text: messageFor(r), seq: next() })
      if (r.status === 'not_enough_places') {
        setForm((f) => (f ? { ...f, places: Math.max(1, Math.min(f.places, r.places_left)) } : f))
      }
    })
  }

  function confirmCancel(reg: ManageRegistration) {
    if (pending) return
    const label = hasSpots ? spotTitle(view.spots.find((s) => s.id === reg.spot_id) ?? null, event.title) : event.title
    startTransition(async () => {
      let r: CancelResult
      try {
        r = await cancelRegistration({ token, registrationId: reg.id, message: cancelMessage })
      } catch {
        r = { status: 'error' }
      }
      if (r.status === 'ok') {
        if (r.view) setView(r.view)
        closeEditors()
        setNotice({ text: `Your sign-up for ${label} was cancelled. We've emailed you a confirmation.`, seq: next() })
        return
      }
      if (r.status === 'closed') return closeChanges()
      setFormError({ text: messageFor(r), seq: next() }) // shown in the confirmation box
    })
  }

  function savePhone() {
    if (pending) return
    const v = phone.trim()
    if (!v && signup.phone_required) {
      setPhoneError({ text: 'This sign-up needs a mobile phone number.', seq: next() })
      return
    }
    if (v && !isFullPhone(v)) {
      setPhoneError({ text: 'Please enter the full phone number, including the area code (10 digits).', seq: next() })
      return
    }
    startTransition(async () => {
      let r: PhoneResult
      try {
        r = await updatePhone({ token, phone: v })
      } catch {
        r = { status: 'error' }
      }
      if (r.status === 'ok') {
        if (r.view) setView(r.view)
        setPhoneEditing(false)
        setNotice({ text: 'Phone number saved.', seq: next() })
        return
      }
      if (r.status === 'closed') return closeChanges()
      if (r.status === 'phone_required') {
        setPhoneError({ text: 'This sign-up needs a mobile phone number.', seq: next() })
      } else if (r.status === 'invalid_phone') {
        setPhoneError({ text: 'Please enter the full phone number, including the area code (10 digits).', seq: next() })
      } else {
        setPhoneError({
          text: r.status === 'invalid_token' ? "This link isn't valid anymore. Please reload the page." : 'Something went wrong. Please try again.',
          seq: next(),
        })
      }
    })
  }

  // ── Edit form for one registration ───────────────────────────────────────
  function editForm(reg: ManageRegistration) {
    if (!form) return null
    const left = placesLeftFor(form.spotId, reg)
    const max = maxPlacesFor(form.spotId, reg)
    const places = Math.min(form.places, max)
    const taken = takenSpotIds(reg)
    const set = <K extends keyof EditForm>(k: K, v: EditForm[K]) => {
      setForm((f) => (f ? { ...f, [k]: v } : f))
      setFormError(null)
      if (k === 'name') setNameError(null)
    }

    return (
      <form className="vsu-form vsu-edit" onSubmit={(e) => { e.preventDefault(); save(reg) }} noValidate>
        {hasSpots && (
          <label className="vsu-field">
            <span className="vsu-label">Spot</span>
            <select
              className="vsu-input vsu-select" value={form.spotId ?? ''}
              onChange={(e) => set('spotId', e.target.value || null)}
            >
              {orderedSpots.map((s: ManageSpot) => {
                const own = s.id === reg.spot_id
                const full = !own && s.capacity != null && s.capacity - s.filled <= 0
                const already = !own && taken.has(s.id)
                const when = formatSpotWhen(s.starts_at, s.ends_at)
                const title = s.name ? (when ? `${s.name} · ${when}` : s.name) : when ?? 'Spot'
                return (
                  <option key={s.id} value={s.id} disabled={full || already}>
                    {title}{full ? ' — full' : already ? ' — already signed up' : ''}
                  </option>
                )
              })}
            </select>
          </label>
        )}

        <TextField
          id="vsu-edit-name" label="Your name" required
          error={nameError?.text} value={form.name} onChange={(v) => set('name', v)}
          inputProps={{ autoComplete: 'name', maxLength: 120 }}
        />

        <label className="vsu-field">
          <span className="vsu-label">How many people?</span>
          <select className="vsu-input vsu-select" value={places} onChange={(e) => set('places', Number(e.target.value))}>
            {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>{n === 1 ? 'Just me' : `${n} people`}</option>
            ))}
          </select>
          {left != null && form.spotId === reg.spot_id && left <= reg.places && left < 4 ? (
            <span className="vsu-help">
              {reg.places === 1 ? 'No more places available.' : `No more places available — you can keep ${reg.places} or choose fewer.`}
            </span>
          ) : left != null && left < 4 && (
            <span className="vsu-help">{left <= 1 ? 'Only 1 place available.' : `${left} places available.`}</span>
          )}
        </label>

        {places > 1 && (
          <label className="vsu-field">
            <span className="vsu-label">Other names <span className="vsu-opt">(optional)</span></span>
            <input className="vsu-input" value={form.otherNames} onChange={(e) => set('otherNames', e.target.value)} maxLength={300} />
          </label>
        )}

        <NoteField value={form.note} onChange={(v) => set('note', v)} />

        {formError && (
          <div key={formError.seq} ref={formErrorRef} role="alert" tabIndex={-1} className="vsu-error">
            {formError.text}
          </div>
        )}

        <div className="vsu-btn-row">
          <button type="button" className="vsu-btn vsu-btn-secondary" onClick={closeEditors} disabled={pending}>
            Back
          </button>
          <button type="submit" className="vsu-btn vsu-btn-primary" disabled={pending}>
            {pending ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    )
  }

  return (
    <div className="vsu">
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

      <p className="vsu-who">
        Signed up as <strong>{volunteer.full_name}</strong>
        {volunteer.email && <> · <span className="vsu-who-email">{volunteer.email}</span></>}
      </p>

      {!editable && <div className="vsu-closed" role="status">{CLOSED_TEXT}</div>}

      {notice && (
        <div key={notice.seq} ref={noticeRef} role="status" tabIndex={-1} className="vsu-ok">
          <p>{notice.text}</p>
        </div>
      )}

      {items.length === 0 ? (
        <p className="vsu-empty">You&apos;re not signed up for any spots for this event right now.</p>
      ) : (
        <ul className="vsu-groups">
          {items.map(({ reg, spot }) => {
            const title = hasSpots ? spotTitle(spot, event.title) : 'Your sign-up'
            const when = spot ? formatSpotWhen(spot.starts_at, spot.ends_at) : null
            const showWhen = when && spot?.name
            return (
              <li key={reg.id} className="vsu-card">
                <div className="vsu-card-head">
                  <h2 className="vsu-card-title">{title}</h2>
                  {showWhen && <p className="vsu-card-when">{when}</p>}
                </div>

                {editingId === reg.id ? (
                  editForm(reg)
                ) : (
                  <>
                    <dl className="vsu-reg">
                      <dt>Name</dt><dd>{reg.full_name}</dd>
                      <dt>People</dt><dd>{peopleLabel(reg.places)}</dd>
                      {reg.other_names && (<><dt>Other names</dt><dd>{reg.other_names}</dd></>)}
                      {reg.note && (<><dt>Note</dt><dd className="vsu-reg-note">{reg.note}</dd></>)}
                    </dl>

                    {confirmId === reg.id ? (
                      <div className="vsu-confirm" role="alertdialog" aria-labelledby={`vsu-confirm-${reg.id}`} tabIndex={-1} ref={confirmRef}>
                        <p id={`vsu-confirm-${reg.id}`}>
                          Cancel your sign-up for <strong>{hasSpots ? title : event.title}</strong>
                          {reg.places > 1 ? ` (${peopleLabel(reg.places)})` : ''}?
                        </p>
                        <NoteField
                          label="Message for the organizers"
                          help="For example, why you can't make it."
                          value={cancelMessage}
                          onChange={setCancelMessage}
                          disabled={pending}
                        />
                        {formError && (
                          <div key={formError.seq} ref={formErrorRef} role="alert" tabIndex={-1} className="vsu-error" style={{ margin: '12px 0 0' }}>
                            {formError.text}
                          </div>
                        )}
                        <div className="vsu-btn-row">
                          <button type="button" className="vsu-btn vsu-btn-secondary" onClick={() => { setConfirmId(null); setFormError(null); setCancelMessage('') }} disabled={pending}>
                            Keep it
                          </button>
                          <button type="button" className="vsu-btn vsu-btn-danger" onClick={() => confirmCancel(reg)} disabled={pending}>
                            {pending ? 'Cancelling…' : 'Yes, cancel'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      editable && (
                        <div className="vsu-btn-row">
                          <button type="button" className="vsu-btn vsu-btn-secondary" onClick={() => startEdit(reg)} disabled={pending}>
                            Change
                          </button>
                          <button type="button" className="vsu-btn vsu-btn-secondary vsu-btn-cancel" onClick={() => startCancel(reg)} disabled={pending}>
                            Cancel sign-up
                          </button>
                        </div>
                      )
                    )}
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <section className="vsu-contact">
        <h2 className="vsu-section-title">Your contact details</h2>
        <dl className="vsu-reg">
          <dt>Email</dt>
          <dd>{volunteer.email ?? '—'}</dd>
        </dl>
        <p className="vsu-help">To change your email, contact the organizer.</p>

        {phoneEditing ? (
          <form className="vsu-form" onSubmit={(e) => { e.preventDefault(); savePhone() }} noValidate>
            <TextField
              id="vsu-phone" label="Mobile phone" required={signup.phone_required}
              error={phoneError?.text} value={phone}
              onChange={(v) => { setPhone(v); setPhoneError(null) }}
              inputProps={{ type: 'tel', autoComplete: 'tel', inputMode: 'tel', maxLength: 40 }}
            />
            <div className="vsu-btn-row">
              <button type="button" className="vsu-btn vsu-btn-secondary" onClick={() => { setPhoneEditing(false); setPhoneError(null) }} disabled={pending}>
                Back
              </button>
              <button type="submit" className="vsu-btn vsu-btn-primary" disabled={pending}>
                {pending ? 'Saving…' : 'Save phone'}
              </button>
            </div>
          </form>
        ) : (
          <>
            <dl className="vsu-reg">
              <dt>Mobile phone</dt>
              <dd>{volunteer.phone ?? '—'}</dd>
            </dl>
            {editable && (
              <button
                type="button" className="vsu-link"
                onClick={() => { setPhone(volunteer.phone ?? ''); setPhoneError(null); setNotice(null); setPhoneEditing(true) }}
              >
                Change phone number
              </button>
            )}
          </>
        )}
      </section>

      {event.is_published && (
        <p className="vsu-already">
          {/* Carries the token so the join form comes pre-filled (name, email, phone). */}
          <a className="vsu-link" href={`/volunteer/${encodeURIComponent(event.slug)}?t=${encodeURIComponent(token)}`}>
            Sign up for another spot
          </a>
        </p>
      )}

      <VsuStyles />
      <style>{`
        .vsu-who { margin: 0 0 18px; color: var(--color-ink-soft); overflow-wrap: anywhere; }
        .vsu-who strong { color: var(--color-ink); }
        .vsu-empty { margin: 0 0 18px; font-weight: 600; }
        .vsu-reg { display: grid; grid-template-columns: auto 1fr; gap: 4px 14px; margin: 0; }
        .vsu-reg dt { color: var(--color-muted); }
        .vsu-reg dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
        .vsu-reg-note { white-space: pre-line; font-weight: 400 !important; }
        .vsu-btn-row { display: flex; flex-direction: column; gap: 10px; margin-top: 6px; }
        .vsu-btn-danger { background: #A3142A; color: #fff; }
        .vsu-btn-danger:hover { background: #7E0F20; }
        .vsu-btn-cancel { color: #A3142A; border-color: #A3142A; }
        .vsu-confirm { background: #FFF6E0; border: 1px solid #F0D58C; border-radius: 10px; padding: 14px 16px; margin-top: 6px; }
        .vsu-confirm p { margin: 0; }
        .vsu-confirm .vsu-field { margin: 14px 0 0; }
        .vsu-confirm:focus { outline: 3px solid var(--color-gold); outline-offset: 2px; }
        .vsu-edit { margin-top: 6px; }
        .vsu-contact { margin-top: 28px; display: flex; flex-direction: column; gap: 8px; }
        a.vsu-link { text-decoration: underline; }
        @media (min-width: 700px) {
          .vsu-btn-row { flex-direction: row; }
          .vsu-btn-row .vsu-btn { width: auto; flex: 1; }
        }
      `}</style>
    </div>
  )
}
