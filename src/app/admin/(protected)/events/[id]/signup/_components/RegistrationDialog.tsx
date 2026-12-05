'use client'

import { useEffect, useRef, useState } from 'react'
import Modal from '@/app/admin/_components/Modal'
import type { VolunteerSearchHit } from '@/lib/supabase/types'
import { addRegistration, searchVolunteers, updateRegistration, type RegistrationInput } from '../volunteerActions'
import type { PanelReg, PanelSpot } from './VolunteersPanel'

// Add (B2) or edit (B3) one registration as an admin. Contact requirements
// only warn; over-capacity and a same-name duplicate ask to confirm and are
// re-sent with the override flags. Edits never email anyone; adds email the
// normal confirmation only when the box is ticked.

const NOTE_MAX = 1000
const OTHER_MAX = 300

export default function RegistrationDialog({
  mode,
  signupId,
  spots,
  emailRequired,
  phoneRequired,
  onClose,
  onDone,
}: {
  mode: { kind: 'add'; spotId: string | null } | { kind: 'edit'; reg: PanelReg }
  signupId: string
  spots: PanelSpot[]
  emailRequired: boolean
  phoneRequired: boolean
  onClose: () => void
  onDone: (message: string) => void
}) {
  const reg = mode.kind === 'edit' ? mode.reg : null
  const [spotId, setSpotId] = useState<string | null>(reg ? reg.spotId : mode.kind === 'add' ? mode.spotId : null)
  const [name, setName] = useState(reg?.name ?? '')
  const [email, setEmail] = useState(reg?.email ?? '')
  const [phone, setPhone] = useState(reg?.phone ?? '')
  const [places, setPlaces] = useState(reg?.places ?? 1)
  const [otherNames, setOtherNames] = useState(reg?.otherNames ?? '')
  const [note, setNote] = useState(reg?.note ?? '')
  const [sendConfirmation, setSendConfirmation] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Directory search (add only).
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<VolunteerSearchHit[]>([])
  const [searching, setSearching] = useState(false)
  const seq = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  function onQuery(value: string) {
    setQuery(value)
    if (timer.current) clearTimeout(timer.current)
    const q = value.trim()
    const my = ++seq.current
    if (q.length < 2) {
      setHits([])
      setSearching(false)
      return
    }
    setSearching(true)
    timer.current = setTimeout(() => {
      searchVolunteers(q)
        .then((r) => { if (my === seq.current) setHits(r) })
        .catch(() => { if (my === seq.current) setHits([]) })
        .finally(() => { if (my === seq.current) setSearching(false) })
    }, 250)
  }

  function pick(h: VolunteerSearchHit) {
    setName(h.full_name)
    setEmail(h.email ?? '')
    setPhone(h.phone ?? '')
    onQuery('')
  }

  const spotLabel = (id: string | null) =>
    id ? spots.find((s) => s.id === id)?.label ?? 'this spot' : 'the sign-up'
  const hasEmail = email.trim() !== ''
  const verb = mode.kind === 'add' ? 'Add' : 'Save'

  async function submit(flags: { allowOverCapacity: boolean; confirmDuplicateName: boolean }) {
    setError(null)
    if (!name.trim()) return setError('Enter a name.')
    if (spots.length > 0 && !spotId) return setError('Choose a spot.')
    setBusy(true)
    const input: RegistrationInput = {
      spotId, name, email, phone, places, otherNames: places > 1 ? otherNames : '', note, ...flags,
    }
    try {
      const r = mode.kind === 'add'
        ? await addRegistration(signupId, { ...input, sendConfirmation: hasEmail && sendConfirmation })
        : await updateRegistration(mode.reg.id, input)
      switch (r.status) {
        case 'ok': {
          const who = name.trim()
          const msg = mode.kind === 'add'
            ? `${who} added${hasEmail && sendConfirmation ? ' — a confirmation email is on its way' : ''}.`
            : `Changes to ${who} saved.`
          onDone(msg)
          return
        }
        case 'over_capacity': {
          const ok = window.confirm(
            `This puts ${spotLabel(r.spot_id)} over its limit (${r.after} of ${r.capacity}). ${verb} anyway?`,
          )
          if (ok) return submit({ ...flags, allowOverCapacity: true })
          break
        }
        case 'possible_duplicate_name': {
          const ok = window.confirm(
            `${r.name} is already signed up for ${spotLabel(spotId)}. Is this a different person? ${verb} anyway?`,
          )
          if (ok) return submit({ ...flags, confirmDuplicateName: true })
          break
        }
        case 'already_registered':
          setError(`That email address is already signed up for ${spotLabel(spotId)}.`)
          break
        case 'email_taken':
          setError('That email address belongs to another volunteer in the directory. Use a different one, or add that volunteer instead.')
          break
        case 'invalid_email':
          setError("That email address doesn't look right.")
          break
        case 'invalid_phone':
          setError('Enter a phone number with at least 10 digits, or leave it blank.')
          break
        case 'invalid':
          setError(r.message)
          break
        case 'spot_required':
          setError('Choose a spot.')
          break
        case 'not_found':
          setError('This sign-up or registration no longer exists. Reload the page.')
          break
        case 'forbidden':
          setError('Please log in again.')
          break
        default:
          setError('message' in r ? r.message : 'Something went wrong. Please try again.')
      }
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const missing = [
    emailRequired && !hasEmail ? 'an email address' : null,
    phoneRequired && !phone.trim() ? 'a phone number' : null,
  ].filter(Boolean)

  return (
    <Modal title={mode.kind === 'add' ? 'Add a volunteer' : `Edit ${reg!.name}`} onClose={onClose} busy={busy}>
      <form onSubmit={(e) => { e.preventDefault(); submit({ allowOverCapacity: false, confirmDuplicateName: false }) }}>
        {mode.kind === 'add' && (
          <div className="amd-f rgd-search">
            <label className="amd-label" htmlFor="rgd-q">Find someone in the volunteer directory</label>
            <input
              id="rgd-q" className="amd-input" value={query} onChange={(e) => onQuery(e.target.value)}
              placeholder="Name, email or phone" autoComplete="off" autoFocus disabled={busy}
            />
            {query.trim().length >= 2 && (
              <ul className="rgd-hits" role="listbox" aria-label="Matching volunteers">
                {hits.map((h) => (
                  <li key={h.id}>
                    <button type="button" className="rgd-hit" onClick={() => pick(h)}>
                      <strong>{h.full_name}</strong>
                      <span> · {h.email ?? '—'} · {h.phone ?? '—'}</span>
                    </button>
                  </li>
                ))}
                {hits.length === 0 && (
                  <li className="rgd-nohit">{searching ? 'Searching…' : 'No match — type the new person below.'}</li>
                )}
              </ul>
            )}
          </div>
        )}

        {spots.length > 0 && (
          <div className="amd-f">
            <label className="amd-label" htmlFor="rgd-spot">Spot</label>
            <select id="rgd-spot" className="amd-input" value={spotId ?? ''} onChange={(e) => setSpotId(e.target.value || null)} disabled={busy}>
              <option value="" disabled>Choose a spot</option>
              {spots.map((s) => (
                <option key={s.id} value={s.id}>{s.label} — {s.countLabel}</option>
              ))}
            </select>
          </div>
        )}

        <div className="amd-f">
          <label className="amd-label" htmlFor="rgd-name">Name</label>
          <input id="rgd-name" className="amd-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} disabled={busy} required />
        </div>
        <div className="amd-row">
          <div className="amd-f">
            <label className="amd-label" htmlFor="rgd-email">Email <span className="amd-opt">(optional)</span></label>
            <input id="rgd-email" className="amd-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} disabled={busy} />
          </div>
          <div className="amd-f">
            <label className="amd-label" htmlFor="rgd-phone">Mobile phone <span className="amd-opt">(optional)</span></label>
            <input id="rgd-phone" className="amd-input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} disabled={busy} />
          </div>
        </div>
        {mode.kind === 'edit' && (
          <p className="amd-text amd-muted rgd-small">Email and phone are saved on this person&apos;s directory record, so they change for all their sign-ups.</p>
        )}
        {missing.length > 0 && (
          <p className="amd-warn">This sign-up asks for {missing.join(' and ')}. You can still save without it.</p>
        )}
        <div className="amd-row">
          <div className="amd-f">
            <label className="amd-label" htmlFor="rgd-places">People</label>
            <select id="rgd-places" className="amd-input" value={places} onChange={(e) => setPlaces(Number(e.target.value))} disabled={busy}>
              {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          {places > 1 && (
            <div className="amd-f">
              <label className="amd-label" htmlFor="rgd-other">Other names <span className="amd-opt">(optional)</span></label>
              <input id="rgd-other" className="amd-input" value={otherNames} onChange={(e) => setOtherNames(e.target.value)} maxLength={OTHER_MAX} disabled={busy} />
            </div>
          )}
        </div>
        <div className="amd-f">
          <label className="amd-label" htmlFor="rgd-note">Note <span className="amd-opt">(optional)</span></label>
          <textarea id="rgd-note" className="amd-input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={NOTE_MAX} disabled={busy} />
        </div>

        {mode.kind === 'add' && (
          <label className={`amd-check${hasEmail ? '' : ' is-off'}`}>
            <input
              type="checkbox" checked={hasEmail && sendConfirmation} disabled={!hasEmail || busy}
              onChange={(e) => setSendConfirmation(e.target.checked)}
            />
            <span>Email a confirmation to the volunteer{hasEmail ? '' : ' (needs an email address)'}</span>
          </label>
        )}

        {error && <p className="amd-error" role="alert">{error}</p>}
        <div className="amd-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : mode.kind === 'add' ? 'Add volunteer' : 'Save changes'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
      <style>{`
        .rgd-search { position: relative; padding-bottom: 12px; border-bottom: 1px solid var(--color-border); margin-bottom: 14px; }
        .rgd-hits { list-style: none; margin: 4px 0 0; padding: 4px; border: 1px solid var(--color-border-strong);
          border-radius: 8px; max-height: 240px; overflow-y: auto; background: #fff; }
        .rgd-hit { display: block; width: 100%; text-align: left; background: none; border: none; border-radius: 6px;
          padding: 7px 9px; font-size: 14px; cursor: pointer; color: var(--color-ink); overflow-wrap: anywhere; }
        .rgd-hit:hover, .rgd-hit:focus { background: var(--color-surface-alt); outline: none; }
        .rgd-hit span { color: var(--color-muted); }
        .rgd-nohit { padding: 7px 9px; font-size: 14px; color: var(--color-muted); }
        .rgd-small { font-size: 13px; margin-top: -4px; }
      `}</style>
    </Modal>
  )
}
