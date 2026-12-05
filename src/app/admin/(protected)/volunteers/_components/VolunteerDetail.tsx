'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Volunteer } from '@/lib/supabase/types'
import { peopleLabel } from '@/lib/signups/counts'
import AdminListStyles from '../../_components/AdminListStyles'
import { deleteVolunteer, setVolunteerHidden, updateVolunteer } from '../actions'

export type VolunteerSignup = {
  id: string
  eventId: string
  eventTitle: string
  eventStartsAt: string
  eventDate: string
  spot: string | null
  places: number
  nameOnSignup: string
}

type Msg = { kind: 'ok' | 'error'; text: string } | null

export default function VolunteerDetail({ volunteer, signups }: { volunteer: Volunteer; signups: VolunteerSignup[] }) {
  const router = useRouter()
  const [name, setName] = useState(volunteer.full_name)
  const [email, setEmail] = useState(volunteer.email ?? '')
  const [phone, setPhone] = useState(volunteer.phone ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)

  async function act(fn: () => Promise<Msg>) {
    setMsg(null)
    setBusy(true)
    try {
      setMsg(await fn())
    } catch {
      setMsg({ kind: 'error', text: 'Something went wrong. Please try again.' })
    } finally {
      setBusy(false)
    }
  }

  const save = () => act(async () => {
    const r = await updateVolunteer(volunteer.id, name, email, phone)
    if (!r.ok) return { kind: 'error', text: r.error }
    router.refresh()
    return { kind: 'ok', text: 'Saved.' }
  })

  const toggleHidden = (hidden: boolean) => act(async () => {
    const r = await setVolunteerHidden(volunteer.id, hidden)
    if (!r.ok) return { kind: 'error', text: r.error }
    router.refresh()
    return { kind: 'ok', text: hidden ? 'Hidden — they won’t be suggested when adding volunteers.' : 'Visible again.' }
  })

  const remove = () => {
    if (!window.confirm(`Delete ${volunteer.full_name} from the directory? This can't be undone.`)) return
    act(async () => {
      const r = await deleteVolunteer(volunteer.id)
      if (!r.ok) return { kind: 'error', text: r.error }
      router.replace('/admin/volunteers?deleted=1')
      return null
    })
  }

  return (
    <div className="alt" style={{ maxWidth: 900 }}>
      <form className="alt-card" onSubmit={(e) => { e.preventDefault(); save() }}>
        <h2 className="alt-h">Details</h2>
        <div className="vdt-grid">
          <label className="alt-f">
            <span className="alt-label">Name</span>
            <input className="alt-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} disabled={busy} required />
          </label>
          <label className="alt-f">
            <span className="alt-label">Email</span>
            <input className="alt-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} disabled={busy} />
          </label>
          <label className="alt-f">
            <span className="alt-label">Mobile phone</span>
            <input className="alt-input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} disabled={busy} />
          </label>
        </div>
        <div className="alt-btns" style={{ marginTop: 14, flexWrap: 'wrap' }}>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          <label className="alt-check" style={{ marginLeft: 8 }}>
            <input type="checkbox" checked={volunteer.hidden} onChange={(e) => toggleHidden(e.target.checked)} disabled={busy} />
            Hidden
          </label>
          {signups.length === 0 && (
            <button type="button" className="alt-link alt-danger" onClick={remove} disabled={busy}>Delete volunteer</button>
          )}
        </div>
        {msg && <div className={`alt-msg alt-msg-${msg.kind}`} role="status" style={{ marginTop: 14 }}>{msg.text}</div>}
      </form>

      <div className="alt-card">
        <h2 className="alt-h">Sign-ups ({signups.length})</h2>
        {signups.length === 0 ? (
          <p className="alt-empty">No sign-ups. A record without sign-ups (for example a typo) can be deleted.</p>
        ) : (
          <div className="alt-scroll">
            <table className="alt-table">
              <thead><tr><th>Event</th><th>Date</th><th>Spot</th><th>People</th></tr></thead>
              <tbody>
                {signups.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {s.eventId
                        ? <Link href={`/admin/events/${s.eventId}/signup?tab=volunteers`} className="alt-name">{s.eventTitle}</Link>
                        : s.eventTitle}
                      {s.nameOnSignup !== volunteer.full_name && <div className="alt-muted" style={{ fontSize: 12.5 }}>as {s.nameOnSignup}</div>}
                    </td>
                    <td className="alt-nowrap">{s.eventDate}</td>
                    <td>{s.spot ?? '—'}</td>
                    <td className="alt-nowrap">{peopleLabel(s.places)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <style>{`
        .vdt-grid { display: grid; grid-template-columns: 1.2fr 1.2fr 1fr; gap: 12px; }
        @media (max-width: 720px) { .vdt-grid { grid-template-columns: 1fr; } }
      `}</style>
      <AdminListStyles />
    </div>
  )
}
