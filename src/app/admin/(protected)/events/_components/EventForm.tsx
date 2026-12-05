'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createSupabaseBrowserClient } from '@/lib/supabase/client'
import type { Event, EventType, SignupMode } from '@/lib/supabase/types'
import { EVENT_TYPE_OPTIONS } from '@/lib/utils/eventTypes'
import { localDateTimeToISO, isoToLocalDateTimeInput, TZ } from '@/lib/utils/dates'
import { slugify, withRandomSuffix } from '@/lib/utils/slug'
import { copySignup } from '@/lib/signups/copySignup'
import { formatSignupSummary, type SignupSummary } from '@/lib/signups/summary'
import { volunteersLabel } from '@/lib/signups/counts'
import { formatEventWhen } from '@/lib/signups/format'
import type { NoticeCounts } from '@/lib/email/eventNotices'
import { getNoticeCounts, sendRescheduleNotice } from '../actions'
import NoticeOption, { type NoticeChoice } from './NoticeOption'

type Props =
  // duplicateHasSignup: the duplicate source has an active built-in sign-up
  | { mode: 'create'; duplicateOf?: Event; duplicateHasSignup?: boolean }
  | { mode: 'edit'; event: Event; signupSummary: SignupSummary | null }

type ReschedulePrompt = {
  days: number
  lines: string[] // "Room Setup: Jul 16 → Jul 23"
  goToSignup: boolean
  notice: boolean // also offer to email the volunteers
}

// Start changed (time only, or date with no dated spots to move) and people
// are signed up: offer to email them.
type NoticePrompt = { goToSignup: boolean; from: string; to: string }

// After saving: some reschedule emails failed.
type NoticeOutcome = { sent: number; failed: string[]; error: string | null; next: string }

// "07:30" -> "7:30 AM"
function formatClock(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

// Whole calendar days between two "YYYY-MM-DD" dates.
function dayDiff(fromDate: string, toDate: string): number {
  const toUTC = (d: string) => {
    const [y, m, day] = d.split('-').map(Number)
    return Date.UTC(y, m - 1, day)
  }
  return Math.round((toUTC(toDate) - toUTC(fromDate)) / 86400000)
}

// "YYYY-MM-DD" (+ days) -> "Jul 23". Pure calendar arithmetic, no timezone.
function shortCalendarDate(date: string, addDays = 0): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + addDays)).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', timeZone: 'UTC',
  })
}

const SIGNUP_MODE_OPTIONS: { value: SignupMode; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'external', label: 'External link' },
  { value: 'internal', label: 'Built-in sign-up' },
]

type FormState = {
  title: string
  eventType: EventType | ''
  startsAt: string
  endsAt: string
  locationName: string
  locationAddress: string
  locationMapUrl: string
  description: string
  signupMode: SignupMode
  signupUrl: string
  signupDeadline: string
  isPublished: boolean
}

function emptyState(): FormState {
  return {
    title: '', eventType: '', startsAt: '', endsAt: '',
    locationName: '', locationAddress: '', locationMapUrl: '',
    description: '', signupMode: 'none', signupUrl: '', signupDeadline: '',
    isPublished: true,
  }
}

function stateFromEvent(ev: Event): FormState {
  return {
    title: ev.title,
    eventType: ev.event_type,
    startsAt: isoToLocalDateTimeInput(ev.starts_at),
    endsAt: ev.ends_at ? isoToLocalDateTimeInput(ev.ends_at) : '',
    locationName: ev.location_name ?? '',
    locationAddress: ev.location_address ?? '',
    locationMapUrl: ev.location_map_url ?? '',
    description: ev.description ?? '',
    signupMode: ev.signup_mode,
    signupUrl: ev.signup_url ?? '',
    signupDeadline: ev.signup_deadline ? isoToLocalDateTimeInput(ev.signup_deadline) : '',
    isPublished: ev.is_published,
  }
}

// Duplicate carries everything over except the occurrence-specific fields
// (dates and signup info), which the admin must set fresh for the new event.
// External sign-up links are never carried over; a built-in sign-up is only
// copied when the admin ticks "Also copy sign-up".
function stateFromDuplicate(ev: Event): FormState {
  return {
    ...stateFromEvent(ev),
    startsAt: '',
    endsAt: '',
    signupMode: 'none',
    signupUrl: '',
    signupDeadline: '',
  }
}

export default function EventForm(props: Props) {
  const router = useRouter()
  const supabase = useMemo(() => createSupabaseBrowserClient(), [])
  const [form, setForm] = useState<FormState>(() => {
    if (props.mode === 'edit') return stateFromEvent(props.event)
    if (props.duplicateOf) return stateFromDuplicate(props.duplicateOf)
    return emptyState()
  })
  const [errors, setErrors] = useState<string[]>([])
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [copyDuplicateSignup, setCopyDuplicateSignup] = useState(false)
  const [reschedule, setReschedule] = useState<ReschedulePrompt | null>(null)
  const [noticePrompt, setNoticePrompt] = useState<NoticePrompt | null>(null)
  const [noticeCounts, setNoticeCounts] = useState<NoticeCounts | null>(null)
  const [noticeCountsError, setNoticeCountsError] = useState<string | null>(null)
  const [noticeChoice, setNoticeChoice] = useState<NoticeChoice>({ notify: true, message: '' })
  const [noticeOutcome, setNoticeOutcome] = useState<NoticeOutcome | null>(null)

  const signupSummary = props.mode === 'edit' ? props.signupSummary : null
  const savedMode = props.mode === 'edit' ? props.event.signup_mode : null
  const placesCount = signupSummary?.placesCount ?? 0
  const duplicateSource =
    props.mode === 'create' && props.duplicateOf && props.duplicateHasSignup ? props.duplicateOf : null
  const copyingSignup = Boolean(duplicateSource && copyDuplicateSignup)
  const effectiveMode: SignupMode = copyingSignup ? 'internal' : form.signupMode

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  function validate(): string[] {
    const errs: string[] = []
    if (!form.title.trim()) errs.push('Title is required.')
    if (!form.eventType) errs.push('Choose an event type.')
    if (!form.startsAt) errs.push('Start date & time is required.')
    if (effectiveMode === 'external' && !form.signupUrl.trim()) {
      errs.push('Enter the sign-up URL, or choose a different sign-up option.')
    }
    if (savedMode === 'internal' && effectiveMode !== 'internal' && placesCount > 0) {
      errs.push(
        `This event's built-in sign-up has ${volunteersLabel(placesCount)} signed up. ` +
        'Remove them before switching to a different sign-up option.'
      )
    }
    return errs
  }

  // Make sure the event has a sign-up record (creates it the first time
  // Built-in is chosen; a dormant one from earlier is simply reused).
  async function ensureSignupRow(eventId: string): Promise<boolean> {
    const { error } = await supabase
      .from('signups')
      .upsert({ event_id: eventId }, { onConflict: 'event_id', ignoreDuplicates: true })
    return !error
  }

  // When the event's LOCAL DATE changes and its built-in sign-up has dated
  // spots, ask whether to move the spots too. Time-only changes don't ask.
  function buildReschedulePrompt(goToSignup: boolean): Omit<ReschedulePrompt, 'notice'> | null {
    if (props.mode !== 'edit' || effectiveMode !== 'internal' || !signupSummary) return null
    const dated = signupSummary.spots.filter((s) => s.starts_at)
    if (dated.length === 0) return null
    const oldDate = isoToLocalDateTimeInput(props.event.starts_at).split('T')[0]
    const newDate = form.startsAt.split('T')[0]
    const days = dayDiff(oldDate, newDate)
    if (days === 0) return null
    const lines = dated.map((s) => {
      const [date, time] = isoToLocalDateTimeInput(s.starts_at!).split('T')
      const label = s.name?.trim() || `Spot at ${formatClock(time)}`
      return `${label}: ${shortCalendarDate(date)} → ${shortCalendarDate(date, days)}`
    })
    return { days, lines, goToSignup }
  }

  // The event's start (date or time) changed and its built-in sign-up has
  // people signed up: offer to email them about the new date/time.
  function offersNotice(): boolean {
    return (
      props.mode === 'edit' && effectiveMode === 'internal' && placesCount > 0 &&
      Boolean(form.startsAt) && form.startsAt !== isoToLocalDateTimeInput(props.event.starts_at)
    )
  }

  function loadNoticeCounts(eventId: string) {
    setNoticeCounts(null)
    setNoticeCountsError(null)
    setNoticeChoice({ notify: true, message: '' })
    getNoticeCounts(eventId)
      .then((r) => (r.ok ? setNoticeCounts(r) : setNoticeCountsError(r.error)))
      .catch(() => setNoticeCountsError("Couldn't count the volunteers."))
  }

  // What to send after saving, from the dialog's checkbox.
  function chosenNotice(): { message: string } | null {
    if (noticeCountsError || !noticeCounts?.withEmail || !noticeChoice.notify) return null
    return { message: noticeChoice.message }
  }

  const noticeLoading = !noticeCounts && !noticeCountsError

  // `goToSignup`: after saving, open the sign-up setup screen.
  async function handleSubmit(e: { preventDefault(): void }, goToSignup = false) {
    e.preventDefault()
    const errs = validate()
    setErrors(errs)
    setSaveError(null)
    if (errs.length > 0) return

    const notice = offersNotice()
    if (notice && props.mode === 'edit') loadNoticeCounts(props.event.id)

    const prompt = buildReschedulePrompt(goToSignup)
    if (prompt) {
      setReschedule({ ...prompt, notice })
      return
    }
    if (notice && props.mode === 'edit') {
      setNoticePrompt({
        goToSignup,
        from: formatEventWhen(props.event.starts_at, null),
        to: formatEventWhen(localDateTimeToISO(form.startsAt), null),
      })
      return
    }
    await save(goToSignup, 0, null)
  }

  function answerReschedule(move: boolean) {
    if (!reschedule) return
    const { days, goToSignup, notice } = reschedule
    setReschedule(null)
    void save(goToSignup, move ? days : 0, notice ? chosenNotice() : null)
  }

  function answerNoticePrompt(saveNow: boolean) {
    if (!noticePrompt) return
    const { goToSignup } = noticePrompt
    setNoticePrompt(null)
    if (saveNow) void save(goToSignup, 0, chosenNotice())
  }

  // `shiftDays`: move the sign-up's dated spots by this many days after saving.
  // `notice`: then email the volunteers about the new date/time.
  async function save(goToSignup: boolean, shiftDays: number, notice: { message: string } | null) {
    setSaving(true)

    const payload = {
      title: form.title.trim(),
      event_type: form.eventType as EventType,
      starts_at: localDateTimeToISO(form.startsAt),
      ends_at: form.endsAt ? localDateTimeToISO(form.endsAt) : null,
      location_name: form.locationName.trim() || null,
      location_address: form.locationAddress.trim() || null,
      location_map_url: form.locationMapUrl.trim() || null,
      description: form.description.trim() || null,
      // When a sign-up is being copied, the event is saved as 'none' first and
      // copy_signup switches it to 'internal' in the same transaction as the copy.
      signup_mode: copyingSignup ? 'none' : effectiveMode,
      signup_url: effectiveMode === 'external' ? form.signupUrl.trim() : null,
      signup_deadline: form.signupDeadline ? localDateTimeToISO(form.signupDeadline) : null,
      is_published: form.isPublished,
    }

    if (props.mode === 'edit') {
      const eventId = props.event.id
      // Create the sign-up record before switching the mode, so an event is
      // never left in Built-in mode without one.
      if (effectiveMode === 'internal' && !(await ensureSignupRow(eventId))) {
        setSaving(false)
        setSaveError("Couldn't set up the sign-up. Please try again.")
        return
      }
      const { error } = await supabase.from('events').update(payload).eq('id', eventId)
      if (error) {
        setSaving(false)
        setSaveError(
          error.hint === 'signup_has_registrations'
            ? error.message
            : "Couldn't save changes. Please try again."
        )
        return
      }
      if (shiftDays !== 0) {
        const { error: shiftError } = await supabase.rpc('shift_signup_spots', {
          p_event_id: eventId,
          p_days: shiftDays,
        })
        if (shiftError) {
          // The event saved; the spots didn't move. Say so on the edit page.
          // No emails: they'd show the spots' old dates.
          setSaving(false)
          router.push(`/admin/events/${eventId}/edit?warning=${notice ? 'spot_shift_failed_no_email' : 'spot_shift_failed'}`)
          router.refresh()
          return
        }
      }
      if (notice) {
        // Sent only now, so the emails show the saved date/time and moved spots.
        const next = goToSignup ? `/admin/events/${eventId}/signup?tab=setup` : '/admin/events?success=updated_notified'
        let outcome: NoticeOutcome
        try {
          const r = await sendRescheduleNotice(eventId, notice.message)
          outcome = r.ok
            ? { sent: r.sent, failed: r.failed, error: null, next }
            : { sent: 0, failed: [], error: r.error, next }
        } catch {
          outcome = { sent: 0, failed: [], error: "Couldn't send the emails about the new date/time.", next }
        }
        setSaving(false)
        if (outcome.error || outcome.failed.length > 0) {
          setNoticeOutcome(outcome)
          return
        }
        router.push(next)
        return
      }
      setSaving(false)
      router.push(goToSignup ? `/admin/events/${eventId}/signup?tab=setup` : '/admin/events?success=updated')
      return
    }

    // Create: auto-generate a unique slug, retrying with a short suffix on collision.
    const baseSlug = slugify(form.title)
    let slug = baseSlug
    let failed = false
    let newId: string | null = null
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data, error } = await supabase.from('events').insert({ ...payload, slug }).select('id').single()
      if (!error) {
        failed = false
        newId = data.id
        break
      }
      failed = true
      if (error.code === '23505') {
        slug = withRandomSuffix(baseSlug)
        continue
      }
      break
    }
    if (failed || !newId) {
      setSaving(false)
      setSaveError("Couldn't save this event. Please try again.")
      return
    }

    if (copyingSignup && duplicateSource) {
      const result = await copySignup(supabase, duplicateSource.id, newId)
      setSaving(false)
      if (!result.ok) {
        // The event itself was created (with no sign-up); say so plainly.
        router.push(`/admin/events/${newId}/edit?warning=signup_copy_failed`)
        return
      }
      router.push(goToSignup ? `/admin/events/${newId}/signup?tab=setup` : '/admin/events?success=created')
      return
    }

    if (effectiveMode === 'internal') {
      const ok = await ensureSignupRow(newId)
      setSaving(false)
      if (!ok) {
        router.push(`/admin/events/${newId}/edit?warning=signup_create_failed`)
        return
      }
      router.push(goToSignup ? `/admin/events/${newId}/signup?tab=setup` : '/admin/events?success=created')
      return
    }

    setSaving(false)
    router.push('/admin/events?success=created')
  }

  function handleCancel() {
    router.push('/admin/events')
  }

  return (
    <form className="evf" onSubmit={handleSubmit} noValidate>
      {errors.length > 0 && (
        <div className="evf-alert evf-alert-error" role="alert">
          <strong>Fix the following before saving:</strong>
          <ul>{errors.map((err) => <li key={err}>{err}</li>)}</ul>
        </div>
      )}
      {saveError && (
        <div className="evf-alert evf-alert-error" role="alert">{saveError}</div>
      )}

      <div className="evf-field">
        <label className="evf-label" htmlFor="title">Title <span className="evf-req">*</span></label>
        <input
          id="title" className="evf-input" value={form.title}
          onChange={(e) => set('title', e.target.value)} required
        />
      </div>

      <div className="evf-row">
        <div className="evf-field">
          <label className="evf-label" htmlFor="eventType">Event type <span className="evf-req">*</span></label>
          <select
            id="eventType" className="evf-input" value={form.eventType}
            onChange={(e) => set('eventType', e.target.value as EventType)} required
          >
            <option value="" disabled>Select a type…</option>
            {EVENT_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

        <div className="evf-field">
          <span className="evf-label">Visible on website</span>
          <label className="evf-toggle">
            <input
              type="checkbox" checked={form.isPublished}
              onChange={(e) => set('isPublished', e.target.checked)}
            />
            <span className="evf-toggle-track"><span className="evf-toggle-thumb" /></span>
            <span className="evf-toggle-state">{form.isPublished ? 'Visible' : 'Hidden'}</span>
          </label>
        </div>
      </div>

      <div className="evf-row">
        <div className="evf-field">
          <label className="evf-label" htmlFor="startsAt">
            Starts at <span className="evf-req">*</span>{' '}
            <span className="evf-hint">({TZ.replace('_', ' ')})</span>
          </label>
          <input
            id="startsAt" type="datetime-local" className="evf-input"
            value={form.startsAt} onChange={(e) => set('startsAt', e.target.value)} required
          />
        </div>
        <div className="evf-field">
          <label className="evf-label" htmlFor="endsAt">Ends at <span className="evf-hint">(optional)</span></label>
          <div className="evf-clearable">
            <input
              id="endsAt" type="datetime-local" className="evf-input"
              value={form.endsAt} onChange={(e) => set('endsAt', e.target.value)}
            />
            {form.endsAt && (
              <button type="button" className="evf-clear" onClick={() => set('endsAt', '')}>Clear</button>
            )}
          </div>
        </div>
      </div>

      <div className="evf-row">
        <div className="evf-field">
          <label className="evf-label" htmlFor="locationName">Location name</label>
          <input
            id="locationName" className="evf-input" value={form.locationName}
            onChange={(e) => set('locationName', e.target.value)}
          />
        </div>
        <div className="evf-field">
          <label className="evf-label" htmlFor="locationAddress">Location address</label>
          <input
            id="locationAddress" className="evf-input" value={form.locationAddress}
            onChange={(e) => set('locationAddress', e.target.value)}
          />
        </div>
      </div>

      <div className="evf-field">
        <label className="evf-label" htmlFor="locationMapUrl">Location map URL</label>
        <input
          id="locationMapUrl" type="url" placeholder="https://maps.google.com/…"
          className="evf-input" value={form.locationMapUrl}
          onChange={(e) => set('locationMapUrl', e.target.value)}
        />
      </div>

      <div className="evf-field">
        <label className="evf-label" htmlFor="description">Description</label>
        <textarea
          id="description" className="evf-input evf-textarea" rows={5}
          value={form.description} onChange={(e) => set('description', e.target.value)}
        />
      </div>

      <fieldset className="evf-signup">
        <legend className="evf-label">Sign-up</legend>

        {duplicateSource && (
          <label className="evf-check">
            <input
              type="checkbox" checked={copyDuplicateSignup}
              onChange={(e) => setCopyDuplicateSignup(e.target.checked)}
            />
            Also copy sign-up{' '}
            <span className="evf-hint">
              (instructions, spots and coordinators — not the volunteers; spot dates move with the new event date)
            </span>
          </label>
        )}

        <div className="evf-radios" role="radiogroup" aria-label="Sign-up">
          {SIGNUP_MODE_OPTIONS.map((o) => (
            <label key={o.value} className="evf-radio">
              <input
                type="radio" name="signupMode" value={o.value}
                checked={effectiveMode === o.value}
                disabled={copyingSignup}
                onChange={() => set('signupMode', o.value)}
              />
              {o.label}
            </label>
          ))}
        </div>

        {effectiveMode === 'external' && (
          <div className="evf-field">
            <label className="evf-label" htmlFor="signupUrl">Sign-up URL <span className="evf-req">*</span></label>
            <input
              id="signupUrl" type="url" placeholder="https://signup.com/…"
              className="evf-input" value={form.signupUrl}
              onChange={(e) => set('signupUrl', e.target.value)}
            />
          </div>
        )}

        {effectiveMode === 'internal' && (
          <div className="evf-signup-box">
            <span className="evf-signup-summary">
              {copyingSignup
                ? 'The sign-up will be copied from the original event.'
                : signupSummary
                  ? formatSignupSummary(signupSummary)
                  : 'Not set up yet'}
            </span>
            <button
              type="button" className="btn btn-secondary" disabled={saving}
              onClick={(e) => handleSubmit(e, true)}
            >
              Set up sign-up →
            </button>
            <span className="evf-hint">Saves this event, then opens the sign-up screen.</span>
          </div>
        )}

        {savedMode === 'internal' && effectiveMode !== 'internal' && placesCount > 0 && (
          <div className="evf-alert evf-alert-error" role="alert">
            This event&apos;s built-in sign-up has {volunteersLabel(placesCount)} signed up. Remove
            them before switching to a different sign-up option.
          </div>
        )}

        {effectiveMode !== 'none' && (
          <div className="evf-field evf-deadline">
            <label className="evf-label" htmlFor="signupDeadline">
              Sign-up deadline <span className="evf-hint">(optional)</span>
            </label>
            <div className="evf-clearable">
              <input
                id="signupDeadline" type="datetime-local" className="evf-input"
                value={form.signupDeadline} onChange={(e) => set('signupDeadline', e.target.value)}
              />
              {form.signupDeadline && (
                <button type="button" className="evf-clear" onClick={() => set('signupDeadline', '')}>Clear</button>
              )}
            </div>
          </div>
        )}
      </fieldset>

      <div className="evf-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={handleCancel} disabled={saving}>
          Cancel
        </button>
      </div>

      {reschedule && (
        <div className="evf-modal-backdrop">
          <div className="evf-modal" role="dialog" aria-modal="true" aria-labelledby="evf-resched-title">
            <h2 id="evf-resched-title" className="evf-modal-title">Move the sign-up spots to match?</h2>
            <p className="evf-modal-text">
              The event moves {Math.abs(reschedule.days)} day{Math.abs(reschedule.days) === 1 ? '' : 's'}{' '}
              {reschedule.days > 0 ? 'later' : 'earlier'}. Moving keeps each spot&apos;s time of day:
            </p>
            <ul className="evf-modal-list">
              {reschedule.lines.map((l) => <li key={l}>{l}</li>)}
            </ul>
            {reschedule.notice && (
              <NoticeOption
                counts={noticeCounts}
                error={noticeCountsError}
                about="about the new date/time"
                choice={noticeChoice}
                onChange={setNoticeChoice}
              />
            )}
            <div className="evf-modal-actions">
              <button
                type="button" className="btn btn-primary" onClick={() => answerReschedule(true)} autoFocus
                disabled={reschedule.notice && noticeLoading}
              >
                Yes
              </button>
              <button
                type="button" className="btn btn-secondary" onClick={() => answerReschedule(false)}
                disabled={reschedule.notice && noticeLoading}
              >
                No
              </button>
            </div>
          </div>
        </div>
      )}

      {noticePrompt && (
        <div className="evf-modal-backdrop">
          <div className="evf-modal" role="dialog" aria-modal="true" aria-labelledby="evf-notice-title">
            <h2 id="evf-notice-title" className="evf-modal-title">Let the volunteers know?</h2>
            <p className="evf-modal-text">
              The event&apos;s start changes from <strong>{noticePrompt.from}</strong> to{' '}
              <strong>{noticePrompt.to}</strong>, and {volunteersLabel(placesCount)}{' '}
              {placesCount === 1 ? 'is' : 'are'} signed up.
            </p>
            <NoticeOption
              counts={noticeCounts}
              error={noticeCountsError}
              about="about the new date/time"
              choice={noticeChoice}
              onChange={setNoticeChoice}
            />
            <div className="evf-modal-actions">
              <button
                type="button" className="btn btn-primary" onClick={() => answerNoticePrompt(true)} autoFocus
                disabled={noticeLoading}
              >
                {chosenNotice() ? 'Save and email' : 'Save'}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => answerNoticePrompt(false)}>
                Back
              </button>
            </div>
          </div>
        </div>
      )}

      {noticeOutcome && (
        <div className="evf-modal-backdrop">
          <div className="evf-modal" role="alertdialog" aria-modal="true" aria-labelledby="evf-outcome-title">
            <h2 id="evf-outcome-title" className="evf-modal-title">Event saved</h2>
            {noticeOutcome.error ? (
              <p className="evf-modal-text">
                {noticeOutcome.error} Please let the volunteers know another way.
              </p>
            ) : (
              <>
                <p className="evf-modal-text">
                  {noticeOutcome.sent > 0 && <>The email about the new date/time went to {volunteersLabel(noticeOutcome.sent)}. </>}
                  {noticeOutcome.failed.length === 1 ? 'This address' : `These ${noticeOutcome.failed.length} addresses`}{' '}
                  couldn&apos;t be emailed — please let them know another way:
                </p>
                <ul className="evf-modal-list evf-modal-failed">
                  {noticeOutcome.failed.map((f) => <li key={f}>{f}</li>)}
                </ul>
              </>
            )}
            <div className="evf-modal-actions">
              <button type="button" className="btn btn-primary" onClick={() => router.push(noticeOutcome.next)} autoFocus>
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      <EventFormStyles />
    </form>
  )
}

function EventFormStyles() {
  return (
    <style>{`
      .evf { max-width: 720px; background: #fff; border: 1px solid var(--color-border);
        border-radius: 12px; padding: 32px 34px; box-shadow: var(--shadow-card); }
      .evf-row { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
      .evf-field { margin-bottom: 20px; display: flex; flex-direction: column; gap: 6px; }
      .evf-label { font-family: var(--font-sans); font-size: 13px; font-weight: 600; color: var(--color-navy); }
      .evf-req { color: var(--color-kofc-red); }
      .evf-hint { font-weight: 400; color: var(--color-muted); font-size: 12px; }
      .evf-input {
        font-family: var(--font-sans); font-size: 15px; color: var(--color-ink);
        padding: 10px 12px; border: 1px solid var(--color-border-strong); border-radius: 6px;
        background: #fff; width: 100%;
      }
      .evf-input:focus { outline: 2px solid var(--color-gold); outline-offset: 1px; border-color: var(--color-navy); }
      .evf-textarea { resize: vertical; font-family: var(--font-sans); line-height: 1.5; }
      .evf-clearable { display: flex; align-items: center; gap: 10px; }
      .evf-clear {
        font-size: 12.5px; color: var(--color-muted); background: none; border: none;
        cursor: pointer; text-decoration: underline; white-space: nowrap;
      }
      .evf-clear:hover { color: var(--color-navy); }

      /* Toggle */
      .evf-toggle { display: inline-flex; align-items: center; gap: 10px; cursor: pointer; width: fit-content; }
      .evf-toggle input { position: absolute; opacity: 0; width: 0; height: 0; }
      .evf-toggle-track {
        width: 42px; height: 24px; border-radius: 999px; background: var(--color-border-strong);
        position: relative; transition: background .15s; flex-shrink: 0;
      }
      .evf-toggle-thumb {
        position: absolute; top: 2px; left: 2px; width: 20px; height: 20px; border-radius: 50%;
        background: #fff; box-shadow: var(--shadow-sm); transition: transform .15s;
      }
      .evf-toggle input:checked + .evf-toggle-track { background: var(--color-gold); }
      .evf-toggle input:checked + .evf-toggle-track .evf-toggle-thumb { transform: translateX(18px); }
      .evf-toggle-state { font-size: 14px; font-weight: 600; color: var(--color-navy); }

      /* Alerts */
      .evf-alert {
        border-radius: 8px; padding: 14px 16px; font-size: 14px; margin-bottom: 22px; line-height: 1.5;
      }
      .evf-alert-error { background: #FDECEC; border: 1px solid #F3B9BE; color: #8A1420; }
      .evf-alert ul { margin: 6px 0 0; padding-left: 20px; }

      .evf-actions { display: flex; gap: 12px; margin-top: 8px; }

      /* Sign-up */
      .evf-signup { border: 1px solid var(--color-border); border-radius: 8px; padding: 16px 18px 4px;
        margin: 0 0 20px; display: flex; flex-direction: column; gap: 14px; }
      .evf-signup legend { padding: 0 6px; }
      .evf-radios { display: flex; gap: 22px; flex-wrap: wrap; }
      .evf-radio, .evf-check { display: inline-flex; align-items: center; gap: 8px; font-size: 14.5px;
        color: var(--color-ink); cursor: pointer; }
      .evf-check { align-items: baseline; flex-wrap: wrap; }
      .evf-signup-box { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin-bottom: 14px; }
      .evf-signup-summary { font-size: 14px; font-weight: 600; color: var(--color-navy); }
      .evf-deadline { max-width: 340px; }

      /* Reschedule dialog */
      .evf-modal-backdrop { position: fixed; inset: 0; background: rgba(15, 23, 42, .45);
        display: flex; align-items: center; justify-content: center; padding: 20px; z-index: 100; }
      .evf-modal { background: #fff; border-radius: 12px; padding: 26px 28px; max-width: 520px; width: 100%;
        box-shadow: 0 20px 50px rgba(0,0,0,.25); max-height: calc(100vh - 40px); overflow-y: auto; }
      .evf-modal-failed { overflow-wrap: anywhere; }
      .evf-modal-title { font-size: 20px; margin: 0 0 10px; color: var(--color-navy); }
      .evf-modal-text { font-size: 14.5px; margin: 0 0 10px; color: var(--color-ink); line-height: 1.5; }
      .evf-modal-list { margin: 0 0 14px; padding-left: 20px; font-size: 14.5px; line-height: 1.6; }
      .evf-modal-actions { display: flex; gap: 12px; }

      @media (max-width: 640px) {
        .evf { padding: 24px 20px; }
        .evf-row { grid-template-columns: 1fr; }
      }
    `}</style>
  )
}
