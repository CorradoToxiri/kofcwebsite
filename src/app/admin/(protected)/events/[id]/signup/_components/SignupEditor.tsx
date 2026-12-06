'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import type { Coordinator, Signup, SignupSpot } from '@/lib/supabase/types'
import { isoToLocalDateTimeInput, localDateTimeToISO, TZ } from '@/lib/utils/dates'
import { copySignup } from '@/lib/signups/copySignup'
import { filledLabel, peopleLabel } from '@/lib/signups/counts'
import { sortSpots } from '@/lib/signups/spotOrder'

export type SpotWithCount = SignupSpot & { placesCount: number }
export type CopySource = { id: string; title: string; startsAt: string; emailRequired: boolean; phoneRequired: boolean; autoReminder: boolean }

type Props = {
  eventId: string
  eventStartsAt: string
  signup: Signup
  spots: SpotWithCount[]   // already in display order
  placesCount: number      // people signed up across the sign-up
  wholeEventPlaces: number // people signed up for the event as a whole (no spot)
  coordinators: Coordinator[]
  tickedIds: string[]
  copySources: CopySource[]
}

// Local, editable form of a spot. Dates/times are America/New_York wall-clock
// strings for <input type="date"> / <input type="time">.
type SpotRow = {
  key: string
  id: string | null // null until saved
  name: string
  date: string      // "YYYY-MM-DD" or ''
  startTime: string // "HH:mm" or ''
  endTime: string   // "HH:mm" or ''
  capacity: string  // '' = no limit
  placesCount: number
}

let keySeq = 0
const newKey = () => `new-${++keySeq}`

function splitLocal(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: '', time: '' }
  const [date, time] = isoToLocalDateTimeInput(iso).split('T')
  return { date, time }
}

function rowFromSpot(s: SpotWithCount): SpotRow {
  const start = splitLocal(s.starts_at)
  const end = splitLocal(s.ends_at)
  return {
    key: s.id,
    id: s.id,
    name: s.name ?? '',
    date: start.date,
    startTime: start.time,
    endTime: end.time,
    capacity: s.capacity == null ? '' : String(s.capacity),
    placesCount: s.placesCount,
  }
}

// '' -> null; otherwise a whole number >= 1, or 'invalid'.
function parseCapacity(v: string): number | null | 'invalid' {
  const t = v.trim()
  if (!t) return null
  if (!/^\d+$/.test(t)) return 'invalid'
  const n = Number(t)
  return n >= 1 ? n : 'invalid'
}

function spotLabel(row: SpotRow, index: number): string {
  return row.name.trim() ? `Spot ${index + 1} (“${row.name.trim()}”)` : `Spot ${index + 1}`
}

function spotStartISO(row: SpotRow): string | null {
  return row.date && row.startTime ? localDateTimeToISO(`${row.date}T${row.startTime}`) : null
}

// Display order (shared rule): by start date/time, ties and undated spots
// keep the current arrow order (their position in the form).
function orderRows(rows: SpotRow[]): SpotRow[] {
  return sortSpots(rows.map((r, i) => ({ r, starts_at: spotStartISO(r), sort_order: i }))).map((x) => x.r)
}

// "instructions, 2 spots and 1 coordinator tick"
function listJoin(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

function formatSourceDate(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ,
  })
}

function looksLikeEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
}

export default function SignupEditor(props: Props) {
  const router = useRouter()
  const supabase = useMemo(() => createSupabaseBrowserClient(), [])
  const eventDate = splitLocal(props.eventStartsAt).date

  const [instructions, setInstructions] = useState(props.signup.instructions ?? '')
  const [emailRequired, setEmailRequired] = useState(props.signup.email_required)
  const [phoneRequired, setPhoneRequired] = useState(props.signup.phone_required)
  const [autoReminder, setAutoReminder] = useState(props.signup.auto_reminder)
  const [capacity, setCapacity] = useState(props.signup.capacity == null ? '' : String(props.signup.capacity))
  const [spots, setSpots] = useState<SpotRow[]>(() => props.spots.map(rowFromSpot))
  const [coordinators, setCoordinators] = useState<Coordinator[]>(props.coordinators)
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(props.tickedIds))
  // What's currently saved, so Save only sends the differences.
  const [savedTicked, setSavedTicked] = useState<Set<string>>(() => new Set(props.tickedIds))

  const [errors, setErrors] = useState<string[]>([])
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [busySpotKey, setBusySpotKey] = useState<string | null>(null)

  const [newCoordName, setNewCoordName] = useState('')
  const [newCoordEmail, setNewCoordEmail] = useState('')
  const [addingCoord, setAddingCoord] = useState(false)
  const [showAddCoord, setShowAddCoord] = useState(false)

  const [copySourceId, setCopySourceId] = useState('')
  const [copying, setCopying] = useState(false)

  const busy = saving || copying

  // ── Spots ────────────────────────────────────────────────────────────────
  function updateSpot<K extends keyof SpotRow>(key: string, field: K, value: SpotRow[K]) {
    setSpots((rows) => rows.map((r) => (r.key === key ? { ...r, [field]: value } : r)))
  }

  function addSpot() {
    // Spots and whole-event sign-ups can't coexist (the database refuses too).
    if (props.wholeEventPlaces > 0) {
      setMessage({ kind: 'error', text: wholeEventBlockText(props.wholeEventPlaces) })
      return
    }
    setSpots((rows) => [...rows, {
      key: newKey(), id: null, name: '', date: eventDate, startTime: '', endTime: '',
      capacity: '', placesCount: 0,
    }])
  }

  function moveSpot(index: number, delta: -1 | 1) {
    setSpots((rows) => {
      const j = index + delta
      if (j < 0 || j >= rows.length) return rows
      const copy = rows.slice()
      ;[copy[index], copy[j]] = [copy[j], copy[index]]
      return copy
    })
  }

  function clearSpotTime(key: string) {
    setSpots((rows) => rows.map((r) => (r.key === key ? { ...r, date: '', startTime: '', endTime: '' } : r)))
  }

  async function deleteSpot(row: SpotRow, index: number) {
    if (!row.id) {
      // Never saved — just drop it from the form.
      setSpots((rows) => rows.filter((r) => r.key !== row.key))
      return
    }
    if (row.placesCount > 0) {
      // Known up front — no confirmation step. (The database refuses too.)
      setMessage({
        kind: 'error',
        text: `${row.name.trim() || spotLabel(row, index)} has ${peopleLabel(row.placesCount)} signed up — remove or move them first.`,
      })
      return
    }
    if (!window.confirm(`Delete ${spotLabel(row, index)}? This happens right away.`)) return
    setBusySpotKey(row.key)
    setMessage(null)
    const { error } = await supabase.from('signup_spots').delete().eq('id', row.id)
    setBusySpotKey(null)
    if (error) {
      setMessage({
        kind: 'error',
        text: error.code === '23503'
          ? `${spotLabel(row, index)} has volunteers signed up, so it can't be deleted. Move or remove them first.`
          : `Couldn't delete ${spotLabel(row, index)}. Please try again.`,
      })
      return
    }
    setSpots((rows) => rows.filter((r) => r.key !== row.key))
    setMessage({ kind: 'info', text: `${spotLabel(row, index)} deleted.` })
  }

  // ── Validation (mirrors the database checks) ─────────────────────────────
  function validate(): string[] {
    const errs: string[] = []
    spots.forEach((r, i) => {
      const label = spotLabel(r, i)
      const hasDate = Boolean(r.date)
      const hasStart = Boolean(r.startTime)
      if (hasDate && !hasStart) errs.push(`${label}: add a start time, or clear the date.`)
      if (!hasDate && hasStart) errs.push(`${label}: add a date, or clear the start time.`)
      if (!r.name.trim() && !(hasDate && hasStart)) {
        errs.push(`${label}: give the spot a name, or a date and start time (or both).`)
      }
      if (hasDate && hasStart && r.endTime && r.endTime <= r.startTime) {
        errs.push(`${label}: the end time must be after the start time.`)
      }
      if (parseCapacity(r.capacity) === 'invalid') {
        errs.push(`${label}: capacity must be a whole number of 1 or more (leave it blank for no limit).`)
      }
    })
    if (spots.length === 0 && parseCapacity(capacity) === 'invalid') {
      errs.push('Maximum people must be a whole number of 1 or more (leave it blank for no limit).')
    }
    return errs
  }

  function finishWith(done: 'saved' | 'copied') {
    router.replace(`/admin/events/${props.eventId}/signup?tab=setup&done=${done}`)
    router.refresh()
  }

  // ── Save ─────────────────────────────────────────────────────────────────
  async function handleSave() {
    const errs = validate()
    setErrors(errs)
    setMessage(null)
    if (errs.length > 0) return
    setSaving(true)

    const fail = (text: string) => {
      setSaving(false)
      setMessage({ kind: 'error', text })
    }

    // 1. Instructions + overall limit (only kept when there are no spots).
    const overall = spots.length === 0 ? parseCapacity(capacity) : null
    const { error: sErr } = await supabase
      .from('signups')
      .update({
        instructions: instructions.trim() || null,
        capacity: overall === 'invalid' ? null : overall,
        email_required: emailRequired,
        phone_required: phoneRequired,
        auto_reminder: autoReminder,
      })
      .eq('id', props.signup.id)
    if (sErr) return fail("Couldn't save the sign-up. Please try again.")

    // 2. Spots, one at a time in display order (chronological; ties and
    //    undated spots in arrow order), persisting sort_order. New spots get
    //    their id as soon as they're saved, so a retry never duplicates them.
    const working = orderRows(spots)
    for (let i = 0; i < working.length; i++) {
      const r = working[i]
      const timed = Boolean(r.date && r.startTime)
      const cap = parseCapacity(r.capacity)
      const payload = {
        name: r.name.trim() || null,
        starts_at: timed ? localDateTimeToISO(`${r.date}T${r.startTime}`) : null,
        ends_at: timed && r.endTime ? localDateTimeToISO(`${r.date}T${r.endTime}`) : null,
        capacity: cap === 'invalid' ? null : cap,
        sort_order: i,
      }
      if (r.id) {
        const { error } = await supabase.from('signup_spots').update(payload).eq('id', r.id)
        if (error) {
          setSpots(working)
          return fail(`Couldn't save ${spotLabel(r, i)}. Please try again.`)
        }
      } else {
        const { data, error } = await supabase
          .from('signup_spots')
          .insert({ ...payload, signup_id: props.signup.id })
          .select('id')
          .single()
        if (error || !data) {
          setSpots(working)
          if (error?.hint === 'whole_event_registrations') {
            return fail(`Couldn't add ${spotLabel(r, i)}: ${error.message} Remove those people first.`)
          }
          return fail(`Couldn't save ${spotLabel(r, i)}. Please try again.`)
        }
        working[i] = { ...r, id: data.id }
      }
    }
    setSpots(working)

    // 3. Coordinator ticks — only the differences.
    const toAdd = [...ticked].filter((id) => !savedTicked.has(id))
    const toRemove = [...savedTicked].filter((id) => !ticked.has(id))
    if (toAdd.length > 0) {
      const { error } = await supabase
        .from('signup_coordinators')
        .insert(toAdd.map((coordinator_id) => ({ signup_id: props.signup.id, coordinator_id })))
      if (error) return fail("Couldn't save the coordinator selection. Please try again.")
    }
    if (toRemove.length > 0) {
      const { error } = await supabase
        .from('signup_coordinators')
        .delete()
        .eq('signup_id', props.signup.id)
        .in('coordinator_id', toRemove)
      if (error) {
        setSavedTicked(new Set([...savedTicked, ...toAdd]))
        return fail("Couldn't save the coordinator selection. Please try again.")
      }
    }
    setSavedTicked(new Set(ticked))

    setSaving(false)
    finishWith('saved')
  }

  // ── Coordinators ─────────────────────────────────────────────────────────
  function toggleTick(id: string, on: boolean) {
    setTicked((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  async function addCoordinator() {
    const full_name = newCoordName.trim()
    const email = newCoordEmail.trim()
    setMessage(null)
    if (!full_name || !email) {
      setMessage({ kind: 'error', text: 'Enter both a name and an email for the new coordinator.' })
      return
    }
    if (!looksLikeEmail(email)) {
      setMessage({ kind: 'error', text: `“${email}” doesn't look like an email address.` })
      return
    }
    const existing = coordinators.find((c) => c.email.toLowerCase() === email.toLowerCase())
    if (existing) {
      toggleTick(existing.id, true)
      setMessage({ kind: 'info', text: `${existing.full_name} is already in the list — ticked.` })
      return
    }
    setAddingCoord(true)
    const { data, error } = await supabase
      .from('coordinators')
      .insert({ full_name, email })
      .select('*')
      .single()
    setAddingCoord(false)
    if (error || !data) {
      setMessage({
        kind: 'error',
        text: error?.code === '23505'
          ? 'A coordinator with that email already exists. If they’re not listed here, they may be hidden — unhide them on the Coordinators screen.'
          : "Couldn't add the coordinator. Please try again.",
      })
      return
    }
    const added = data as Coordinator
    setCoordinators((cs) => [...cs, added].sort((a, b) => a.full_name.localeCompare(b.full_name)))
    toggleTick(added.id, true)
    setNewCoordName('')
    setNewCoordEmail('')
    setShowAddCoord(false)
    setMessage({ kind: 'info', text: `${added.full_name} added and ticked. Click Save to keep the selection.` })
  }

  // ── Copy from another event ──────────────────────────────────────────────
  async function handleCopy() {
    const source = props.copySources.find((s) => s.id === copySourceId)
    if (!source) return
    // List what's actually saved on this sign-up and would be replaced.
    const savedSpots = props.spots.length
    const savedTicks = props.tickedIds.length
    const replaced = [
      ...(props.signup.instructions?.trim() ? ['instructions'] : []),
      ...(savedSpots > 0 ? [`${savedSpots} spot${savedSpots === 1 ? '' : 's'}`] : []),
      ...(props.signup.capacity != null ? [`the overall limit (${props.signup.capacity})`] : []),
      ...(savedTicks > 0 ? [`${savedTicks} coordinator tick${savedTicks === 1 ? '' : 's'}`] : []),
    ]
    // Contact requirements are always copied; mention them when they'd change.
    const savedReq = { email: props.signup.email_required, phone: props.signup.phone_required }
    const reqChanges = [
      ...(savedReq.email !== source.emailRequired ? [`email becomes ${source.emailRequired ? 'required' : 'optional'}`] : []),
      ...(savedReq.phone !== source.phoneRequired ? [`mobile phone becomes ${source.phoneRequired ? 'required' : 'optional'}`] : []),
    ]
    const autoChange = props.signup.auto_reminder !== source.autoReminder
      ? ` Automatic reminders are turned ${source.autoReminder ? 'on' : 'off'}.`
      : ''
    const what = (replaced.length > 0
      ? `This replaces this sign-up's ${listJoin(replaced)}.`
      : 'This replaces the instructions, spots, overall limit and coordinator ticks.') +
      (reqChanges.length > 0 ? ` Contact details from volunteers change too: ${listJoin(reqChanges)}.` : '') +
      autoChange
    const ok = window.confirm(
      `Replace this sign-up with a copy from “${source.title}” (${formatSourceDate(source.startsAt)})?\n\n` +
      `${what} Spot dates move to match this event's date. Volunteers are never copied. ` +
      'Any unsaved changes on this page will be lost.'
    )
    if (!ok) return
    setCopying(true)
    setMessage(null)
    const result = await copySignup(supabase, source.id, props.eventId)
    setCopying(false)
    if (!result.ok) {
      setMessage({ kind: 'error', text: `Couldn't copy the sign-up: ${result.error}` })
      return
    }
    finishWith('copied')
  }

  const canCopy = props.placesCount === 0

  return (
    <div className="sue">
      {errors.length > 0 && (
        <div className="sue-alert sue-alert-error" role="alert">
          <strong>Fix the following before saving:</strong>
          <ul>{errors.map((err) => <li key={err}>{err}</li>)}</ul>
        </div>
      )}
      {message && (
        <div className={`sue-alert ${message.kind === 'error' ? 'sue-alert-error' : 'sue-alert-info'}`} role="alert">
          {message.text}
        </div>
      )}

      {/* 1. Instructions for volunteers */}
      <section className="sue-card">
        <h2 className="sue-h">
          <label htmlFor="sue-instructions">Instructions for volunteers <span className="sue-hint">(optional)</span></label>
        </h2>
        <p className="sue-help">
          Shown on the sign-up page below the event&apos;s details and description, which appear
          automatically. Use it only for sign-up instructions — e.g. &lsquo;It&apos;s a potluck — tell us
          which dish you&apos;ll bring.&rsquo;
        </p>
        <textarea
          id="sue-instructions" className="sue-input sue-textarea" rows={4} value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
        />
      </section>

      {/* 2. Contact details from volunteers */}
      <section className="sue-card">
        <h2 className="sue-h">Contact details from volunteers</h2>
        <p className="sue-help">
          What the public sign-up form asks for. Name is always required. Volunteers you add
          yourself aren&apos;t held to these, and changing them doesn&apos;t affect people already signed up.
        </p>
        <div className="sue-req">
          <RequirementChoice label="Email" name="sue-email-req" value={emailRequired} onChange={setEmailRequired} disabled={busy} />
          <RequirementChoice label="Mobile phone" name="sue-phone-req" value={phoneRequired} onChange={setPhoneRequired} disabled={busy} />
        </div>
      </section>

      {/* 3. Spots */}
      <section className="sue-card">
        <h2 className="sue-h">Spots <span className="sue-hint">(optional)</span></h2>
        <p className="sue-help">
          Use spots for roles, items to bring or time shifts. Each spot needs a name, a date and
          start time, or both. End time is optional. Leave capacity blank for no limit. Times
          are {TZ.replace('_', ' ')}. Spots are listed by date and time; use the arrows to order
          spots with the same time, and spots without a time (listed last).
        </p>

        {spots.length === 0 && (
          <p className="sue-empty">No spots — volunteers sign up for the event as a whole.</p>
        )}

        {spots.map((r, i) => {
          const timed = Boolean(r.date && r.startTime)
          return (
            <div key={r.key} className="sue-spot">
              <div className="sue-spot-num">{i + 1}</div>
              <div className="sue-spot-fields">
                <label className="sue-f sue-f-name">
                  <span className="sue-label">Name</span>
                  <input
                    className="sue-input" value={r.name} placeholder="e.g. Room setup"
                    onChange={(e) => updateSpot(r.key, 'name', e.target.value)}
                  />
                </label>
                <label className="sue-f">
                  <span className="sue-label">Date</span>
                  <input
                    type="date" className="sue-input" value={r.date}
                    onChange={(e) => updateSpot(r.key, 'date', e.target.value)}
                  />
                </label>
                <label className="sue-f">
                  <span className="sue-label">Start time</span>
                  <input
                    type="time" className="sue-input" value={r.startTime}
                    onChange={(e) => updateSpot(r.key, 'startTime', e.target.value)}
                  />
                </label>
                <label className="sue-f">
                  <span className="sue-label" title="Optional">End time</span>
                  <input
                    type="time" className="sue-input" value={timed ? r.endTime : ''}
                    disabled={!timed}
                    title={timed ? undefined : 'Set a date and start time first'}
                    onChange={(e) => updateSpot(r.key, 'endTime', e.target.value)}
                  />
                </label>
                <label className="sue-f sue-f-cap">
                  <span className="sue-label">Capacity</span>
                  <input
                    className="sue-input" inputMode="numeric" value={r.capacity} placeholder="No limit"
                    onChange={(e) => updateSpot(r.key, 'capacity', e.target.value)}
                  />
                </label>
              </div>
              <div className="sue-spot-actions">
                <button type="button" className="sue-icon-btn" onClick={() => moveSpot(i, -1)}
                  disabled={i === 0 || busy} aria-label={`Move spot ${i + 1} up`} title="Move up">▲</button>
                <button type="button" className="sue-icon-btn" onClick={() => moveSpot(i, 1)}
                  disabled={i === spots.length - 1 || busy} aria-label={`Move spot ${i + 1} down`} title="Move down">▼</button>
                <button type="button" className="sue-link sue-link-danger" onClick={() => deleteSpot(r, i)}
                  disabled={busy || busySpotKey === r.key}>
                  {busySpotKey === r.key ? 'Deleting…' : 'Delete'}
                </button>
              </div>
              <div className="sue-spot-foot">
                {(r.date || r.startTime || r.endTime) && (
                  <button type="button" className="sue-link" onClick={() => clearSpotTime(r.key)}>
                    Clear date &amp; time
                  </button>
                )}
                {r.id && (
                  <span className="sue-count">
                    {filledLabel(r.placesCount, (() => {
                      const c = parseCapacity(r.capacity)
                      return c === 'invalid' ? null : c
                    })())}
                  </span>
                )}
                {!r.id && <span className="sue-hint">Not saved yet</span>}
              </div>
            </div>
          )
        })}

        <button type="button" className="btn btn-secondary sue-add" onClick={addSpot} disabled={busy}>
          + Add spot
        </button>
      </section>

      {/* 4. Overall limit (only without spots) */}
      {spots.length === 0 && (
        <section className="sue-card">
          <h2 className="sue-h">Overall limit</h2>
          <label className="sue-f sue-f-cap">
            <span className="sue-label">Maximum people <span className="sue-hint">(blank = no limit)</span></span>
            <input
              className="sue-input" inputMode="numeric" value={capacity} placeholder="No limit"
              onChange={(e) => setCapacity(e.target.value)}
            />
          </label>
        </section>
      )}

      {/* 5. Coordinators */}
      <section className="sue-card">
        <h2 className="sue-h">Coordinators</h2>
        <p className="sue-help">Ticked coordinators receive the volunteer report and cancellation alerts.</p>

        {ticked.size === 0 && (
          <div className="sue-alert sue-alert-warn">
            No coordinators ticked — cancellation and note alerts won&apos;t be sent for this event.
          </div>
        )}

        {coordinators.length === 0 ? (
          <p className="sue-empty">No coordinators yet. Add the first one below.</p>
        ) : (
          <ul className="sue-coords">
            {coordinators.map((c) => (
              <li key={c.id}>
                <label className="sue-check">
                  <input type="checkbox" checked={ticked.has(c.id)} onChange={(e) => toggleTick(c.id, e.target.checked)} />
                  <span className="sue-coord-name">{c.full_name}</span>
                  <span className="sue-hint">{c.email}</span>
                </label>
              </li>
            ))}
          </ul>
        )}

        {showAddCoord ? (
          <div className="sue-addcoord">
            <label className="sue-f">
              <span className="sue-label">Name</span>
              <input className="sue-input" value={newCoordName} onChange={(e) => setNewCoordName(e.target.value)} />
            </label>
            <label className="sue-f">
              <span className="sue-label">Email</span>
              <input type="email" className="sue-input" value={newCoordEmail} onChange={(e) => setNewCoordEmail(e.target.value)} />
            </label>
            <div className="sue-addcoord-btns">
              <button type="button" className="btn btn-secondary" onClick={addCoordinator} disabled={addingCoord}>
                {addingCoord ? 'Adding…' : 'Add'}
              </button>
              <button type="button" className="sue-link" onClick={() => setShowAddCoord(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button type="button" className="sue-link sue-addcoord-open" onClick={() => setShowAddCoord(true)}>
            + Add coordinator
          </button>
        )}
      </section>

      {/* 6. Automatic reminders (042) */}
      <section className="sue-card">
        <h2 className="sue-h">Reminders</h2>
        <label className="sue-check">
          <input type="checkbox" checked={autoReminder} onChange={(e) => setAutoReminder(e.target.checked)} disabled={busy} />
          <span className="sue-coord-name">Send automatic reminders</span>
        </label>
        <p className="sue-help sue-help-after">
          The morning before each spot, volunteers booked that day get a reminder and the coordinators get the report.
        </p>
      </section>

      <div className="sue-actions">
        <button type="button" className="btn btn-primary" onClick={handleSave} disabled={busy}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      {/* 7. Copy from another event */}
      <section className="sue-card sue-copy">
        <h2 className="sue-h">Copy sign-up from…</h2>
        {!canCopy ? (
          <p className="sue-help">
            Not available: this sign-up already has volunteers signed up.
          </p>
        ) : props.copySources.length === 0 ? (
          <p className="sue-help">No other events have a built-in sign-up yet.</p>
        ) : (
          <>
            <p className="sue-help">
              Replaces the instructions, contact settings, spots, overall limit and coordinators with a copy from
              another event. Spot dates move to match this event. Volunteers are never copied.
            </p>
            <div className="sue-copy-row">
              <select
                className="sue-input" value={copySourceId}
                onChange={(e) => setCopySourceId(e.target.value)}
                aria-label="Event to copy the sign-up from"
              >
                <option value="">Choose an event…</option>
                {props.copySources.map((s) => (
                  <option key={s.id} value={s.id}>{s.title} — {formatSourceDate(s.startsAt)}</option>
                ))}
              </select>
              <button type="button" className="btn btn-secondary" onClick={handleCopy} disabled={!copySourceId || busy}>
                {copying ? 'Copying…' : 'Copy'}
              </button>
            </div>
          </>
        )}
      </section>

      <SignupEditorStyles />
    </div>
  )
}

function wholeEventBlockText(places: number): string {
  return `${peopleLabel(places)} ${places === 1 ? 'is' : 'are'} already signed up for the event as a whole. ` +
    'Remove them first, or add spots before sharing the sign-up.'
}

// Optional / Required segmented pair.
function RequirementChoice({ label, name, value, onChange, disabled }: {
  label: string; name: string; value: boolean; onChange: (v: boolean) => void; disabled: boolean
}) {
  return (
    <fieldset className="sue-seg-field">
      <legend className="sue-label">{label}</legend>
      <div className="sue-seg">
        {([false, true] as const).map((req) => (
          <label key={String(req)} className={`sue-seg-opt${value === req ? ' is-on' : ''}`}>
            <input type="radio" name={name} checked={value === req} onChange={() => onChange(req)} disabled={disabled} />
            {req ? 'Required' : 'Optional'}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function SignupEditorStyles() {
  return (
    <style>{`
      .sue { max-width: 900px; display: flex; flex-direction: column; gap: 20px; }
      .sue-card { background: #fff; border: 1px solid var(--color-border); border-radius: 12px;
        padding: 24px 26px; box-shadow: var(--shadow-card); }
      .sue-h { font-size: 18px; margin: 0 0 4px; color: var(--color-navy); }
      .sue-help { font-size: 13.5px; color: var(--color-muted); margin: 0 0 14px; line-height: 1.5; }
      .sue-hint { font-weight: 400; color: var(--color-muted); font-size: 12px; }
      .sue-empty { font-size: 14px; color: var(--color-ink-soft); margin: 0 0 14px; }
      .sue-label { font-family: var(--font-sans); font-size: 12.5px; font-weight: 600; color: var(--color-navy); }
      .sue-input {
        font-family: var(--font-sans); font-size: 15px; color: var(--color-ink);
        padding: 9px 11px; border: 1px solid var(--color-border-strong); border-radius: 6px;
        background: #fff; width: 100%;
      }
      .sue-input:focus { outline: 2px solid var(--color-gold); outline-offset: 1px; border-color: var(--color-navy); }
      .sue-input:disabled { background: var(--color-surface-alt); color: var(--color-muted); cursor: not-allowed; }
      .sue-textarea { resize: vertical; line-height: 1.5; }
      .sue-f { display: flex; flex-direction: column; gap: 5px; }

      .sue-spot { display: grid; grid-template-columns: 28px 1fr auto; gap: 6px 14px;
        border: 1px solid var(--color-border); border-radius: 10px; padding: 14px; margin-bottom: 12px; }
      .sue-spot-num { font-weight: 700; color: var(--color-muted); font-size: 14px; padding-top: 28px; text-align: center; }
      /* align-items:end keeps every input on one baseline even if a label wraps */
      .sue-spot-fields { display: grid; grid-template-columns: 2fr 1.3fr 1fr 1fr .8fr; gap: 10px; align-items: end; }
      .sue-spot-fields .sue-label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .sue-count { font-size: 12.5px; font-weight: 600; color: var(--color-navy); }
      .sue-spot-actions { display: flex; align-items: flex-end; gap: 6px; padding-bottom: 4px; }
      .sue-spot-foot { grid-column: 2 / 4; display: flex; gap: 14px; align-items: center; min-height: 0; }
      .sue-spot-foot:empty { display: none; }
      .sue-icon-btn { width: 32px; height: 32px; border: 1px solid var(--color-border-strong); border-radius: 6px;
        background: #fff; cursor: pointer; font-size: 10px; color: var(--color-navy); }
      .sue-icon-btn:disabled { opacity: .35; cursor: not-allowed; }
      .sue-link { font-size: 13.5px; font-weight: 600; color: var(--color-navy); background: none;
        border: none; cursor: pointer; padding: 0; text-decoration: underline; }
      .sue-link:disabled { opacity: .5; cursor: not-allowed; }
      .sue-link-danger { color: var(--color-kofc-red); margin-left: 6px; }
      .sue-add { margin-top: 4px; }
      .sue-f-cap { max-width: 220px; }
      .sue-spot .sue-f-cap { max-width: none; }

      .sue-req { display: flex; gap: 28px; flex-wrap: wrap; }
      .sue-seg-field { border: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
      .sue-seg { display: inline-flex; border: 1px solid var(--color-border-strong); border-radius: 8px; overflow: hidden; }
      .sue-seg-opt { position: relative; padding: 8px 16px; font-size: 14px; font-weight: 600; cursor: pointer;
        color: var(--color-navy); background: #fff; }
      .sue-seg-opt + .sue-seg-opt { border-left: 1px solid var(--color-border-strong); }
      .sue-seg-opt.is-on { background: var(--color-navy); color: #fff; }
      .sue-seg-opt input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
      .sue-seg-opt:focus-within { outline: 2px solid var(--color-gold); outline-offset: -2px; }

      .sue-coords { list-style: none; margin: 0 0 14px; padding: 0; display: flex; flex-direction: column; gap: 8px; }
      .sue-check { display: inline-flex; align-items: baseline; gap: 10px; cursor: pointer; font-size: 14.5px; }
      .sue-help-after { margin: 8px 0 0 26px; }
      .sue-coord-name { font-weight: 600; color: var(--color-ink); }
      .sue-addcoord { display: grid; grid-template-columns: 1fr 1fr auto; gap: 10px; align-items: end; }
      .sue-addcoord-btns { display: flex; gap: 12px; align-items: center; }

      .sue-actions { display: flex; gap: 12px; }
      .sue-copy-row { display: flex; gap: 12px; align-items: center; }
      .sue-copy-row .sue-input { max-width: 520px; }

      .sue-alert { border-radius: 8px; padding: 12px 16px; font-size: 14px; line-height: 1.5; }
      .sue-alert ul { margin: 6px 0 0; padding-left: 20px; }
      .sue-alert-error { background: #FDECEC; border: 1px solid #F3B9BE; color: #8A1420; }
      .sue-alert-info { background: #EEF3FA; border: 1px solid #C9D7EC; color: var(--color-navy); }
      .sue-alert-warn { background: #FFF6E0; border: 1px solid #F0D58C; color: #7A5A00; margin-bottom: 14px; }

      @media (max-width: 820px) {
        .sue-card { padding: 20px 18px; }
        .sue-spot { grid-template-columns: 1fr; }
        .sue-spot-num { padding-top: 0; text-align: left; }
        .sue-spot-fields { grid-template-columns: 1fr 1fr; }
        .sue-f-name { grid-column: 1 / -1; }
        .sue-spot-foot { grid-column: auto; }
        .sue-addcoord { grid-template-columns: 1fr; }
        .sue-copy-row { flex-direction: column; align-items: stretch; }
      }
    `}</style>
  )
}
