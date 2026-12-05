'use client'

import { useState } from 'react'
import Modal from '@/app/admin/_components/Modal'
import type { Coordinator } from '@/lib/supabase/types'
import { addCoordinator } from '@/app/admin/(protected)/coordinators/actions'
import { hideCoordinatorWithConfirm } from '@/app/admin/(protected)/coordinators/_components/hideCoordinator'
import { sendReport, setReportTick } from '../volunteerActions'

// "Send report" (B5, spec §8). The ticks are this sign-up's coordinators —
// each change is saved right away (same data as the setup screen).

type Phase = { kind: 'edit' } | { kind: 'working' } | { kind: 'done'; sent: string[]; failed: string[] }

export default function ReportDialog({
  signupId,
  coordinators: initial,
  tickedIds,
  onClose,
}: {
  signupId: string
  coordinators: Coordinator[]   // visible (not hidden) coordinators
  tickedIds: string[]
  onClose: () => void
}) {
  const [coords, setCoords] = useState<Coordinator[]>(initial)
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(tickedIds))
  const [saving, setSaving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [phase, setPhase] = useState<Phase>({ kind: 'edit' })

  const busy = phase.kind === 'working' || saving != null
  const recipients = coords.filter((c) => ticked.has(c.id))

  async function toggle(c: Coordinator, on: boolean) {
    setError(null)
    setSaving(c.id)
    setTicked((t) => { const n = new Set(t); if (on) n.add(c.id); else n.delete(c.id); return n })
    const r = await setReportTick(signupId, c.id, on).catch(() => ({ ok: false, error: "Couldn't save that. Please try again." }))
    if (!r.ok) {
      setTicked((t) => { const n = new Set(t); if (on) n.delete(c.id); else n.add(c.id); return n })
      setError(r.error ?? "Couldn't save that. Please try again.")
    }
    setSaving(null)
  }

  async function add() {
    setError(null)
    setSaving('new')
    try {
      const r = await addCoordinator(newName, newEmail)
      if (!r.ok) return setError(r.error)
      const c = r.coordinator
      setCoords((cs) => (cs.some((x) => x.id === c.id) ? cs : [...cs, c].sort((a, b) => a.full_name.localeCompare(b.full_name))))
      const t = await setReportTick(signupId, c.id, true)
      if (!t.ok) return setError(t.error ?? "Couldn't tick the new recipient.")
      setTicked((s) => new Set(s).add(c.id))
      setNewName('')
      setNewEmail('')
      setAdding(false)
    } catch {
      setError("Couldn't add the recipient. Please try again.")
    } finally {
      setSaving(null)
    }
  }

  async function hide(c: Coordinator) {
    setError(null)
    setSaving(c.id)
    try {
      const r = await hideCoordinatorWithConfirm(c)
      if (r == null) return
      if (!r.ok) return setError(r.error)
      setCoords((cs) => cs.filter((x) => x.id !== c.id))
      setTicked((s) => { const n = new Set(s); n.delete(c.id); return n })
    } catch {
      setError("Couldn't hide the coordinator. Please try again.")
    } finally {
      setSaving(null)
    }
  }

  async function send() {
    setError(null)
    setPhase({ kind: 'working' })
    try {
      const r = await sendReport(signupId)
      if (!r.ok) {
        setError(r.error)
        setPhase({ kind: 'edit' })
        return
      }
      setPhase({ kind: 'done', sent: r.sent, failed: r.failed })
    } catch {
      setError("Couldn't send the report. Please try again.")
      setPhase({ kind: 'edit' })
    }
  }

  if (phase.kind === 'done') {
    return (
      <Modal title="Report sent" onClose={onClose}>
        {phase.sent.length > 0 && (
          <div className="amd-ok">
            Sent to:
            <ul className="amd-list">{phase.sent.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}
        {phase.failed.length > 0 && (
          <div className="amd-error">
            Couldn&apos;t be emailed:
            <ul className="amd-list">{phase.failed.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}
        <div className="amd-actions">
          <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>OK</button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title="Send the volunteer report" onClose={onClose} busy={busy}>
      <p className="amd-text amd-muted">
        The list of volunteers, with a spreadsheet (CSV) attached. Each recipient gets their own copy.
        Ticks are saved for this sign-up.
      </p>
      {coords.length === 0 ? (
        <p className="amd-text">No coordinators yet. Add a recipient below.</p>
      ) : (
        <ul className="rpd-list">
          {coords.map((c) => (
            <li key={c.id} className="rpd-item">
              <label className="rpd-check">
                <input
                  type="checkbox" checked={ticked.has(c.id)} disabled={busy}
                  onChange={(e) => toggle(c, e.target.checked)}
                />
                <span><strong>{c.full_name}</strong> <span className="amd-muted">{c.email}</span></span>
              </label>
              <button type="button" className="amd-link" onClick={() => hide(c)} disabled={busy}>Hide</button>
            </li>
          ))}
        </ul>
      )}

      {adding ? (
        <form className="rpd-add" onSubmit={(e) => { e.preventDefault(); add() }}>
          <div className="amd-row">
            <div className="amd-f">
              <label className="amd-label" htmlFor="rpd-name">Name</label>
              <input id="rpd-name" className="amd-input" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={120} disabled={busy} autoFocus />
            </div>
            <div className="amd-f">
              <label className="amd-label" htmlFor="rpd-email">Email</label>
              <input id="rpd-email" className="amd-input" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} maxLength={254} disabled={busy} />
            </div>
          </div>
          <div className="amd-actions">
            <button type="submit" className="btn btn-secondary" disabled={busy}>{saving === 'new' ? 'Adding…' : 'Add and tick'}</button>
            <button type="button" className="amd-link" onClick={() => setAdding(false)} disabled={busy}>Cancel</button>
          </div>
        </form>
      ) : (
        <button type="button" className="amd-link rpd-addbtn" onClick={() => setAdding(true)} disabled={busy}>+ Add recipient</button>
      )}

      {error && <p className="amd-error" role="alert">{error}</p>}
      <div className="amd-actions">
        <button type="button" className="btn btn-primary" onClick={send} disabled={busy || recipients.length === 0}>
          {phase.kind === 'working'
            ? 'Sending…'
            : recipients.length === 0 ? 'Tick at least one recipient' : `Send to ${recipients.length} recipient${recipients.length === 1 ? '' : 's'}`}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Close</button>
      </div>
      <style>{`
        .rpd-list { list-style: none; margin: 0 0 12px; padding: 0; display: flex; flex-direction: column; gap: 8px; }
        .rpd-item { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
        .rpd-check { display: inline-flex; align-items: baseline; gap: 10px; font-size: 14.5px; cursor: pointer; overflow-wrap: anywhere; }
        .rpd-add { border: 1px solid var(--color-border); border-radius: 10px; padding: 12px 14px; margin: 0 0 14px; }
        .rpd-addbtn { display: block; margin: 0 0 16px; }
      `}</style>
    </Modal>
  )
}
