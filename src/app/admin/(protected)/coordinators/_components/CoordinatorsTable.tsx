'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Coordinator } from '@/lib/supabase/types'
import AdminListStyles from '../../_components/AdminListStyles'
import { addCoordinator, deleteCoordinator, setCoordinatorHidden, updateCoordinator } from '../actions'
import { hideCoordinatorWithConfirm } from './hideCoordinator'

export type CoordinatorRow = Coordinator & { upcoming: number; total: number }

type Msg = { kind: 'ok' | 'error'; text: string } | null

export default function CoordinatorsTable({ rows }: { rows: CoordinatorRow[] }) {
  const router = useRouter()
  const [showHidden, setShowHidden] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string; name: string; email: string } | null>(null)
  const [newName, setNewName] = useState('')
  const [newEmail, setNewEmail] = useState('')

  const shown = rows.filter((r) => showHidden || !r.hidden)
  const hiddenCount = rows.filter((r) => r.hidden).length

  async function run(key: string, fn: () => Promise<Msg | void>) {
    setMsg(null)
    setBusy(key)
    try {
      const m = await fn()
      if (m) setMsg(m)
      router.refresh()
    } catch {
      setMsg({ kind: 'error', text: 'Something went wrong. Please try again.' })
    } finally {
      setBusy(null)
    }
  }

  const add = () => run('new', async () => {
    const r = await addCoordinator(newName, newEmail)
    if (!r.ok) return { kind: 'error', text: r.error }
    setNewName('')
    setNewEmail('')
    return {
      kind: 'ok',
      text: r.existed ? `${r.coordinator.full_name} (${r.coordinator.email}) was already on the list.` : `${r.coordinator.full_name} added.`,
    }
  })

  const save = () => editing && run(editing.id, async () => {
    const r = await updateCoordinator(editing.id, editing.name, editing.email)
    if (!r.ok) return { kind: 'error', text: r.error }
    setEditing(null)
    return { kind: 'ok', text: 'Coordinator saved.' }
  })

  const toggleHidden = (c: CoordinatorRow, hide: boolean) => run(c.id, async () => {
    if (!hide) {
      const r = await setCoordinatorHidden(c.id, false)
      return r.ok ? { kind: 'ok', text: `${c.full_name} is visible again.` } : { kind: 'error', text: r.error }
    }
    const r = await hideCoordinatorWithConfirm(c)
    if (r == null) return
    if (!r.ok) return { kind: 'error', text: r.error }
    return {
      kind: 'ok',
      text: `${c.full_name} hidden${r.unticked > 0 ? ` and removed from ${r.unticked} upcoming sign-up${r.unticked === 1 ? '' : 's'}` : ''}.`,
    }
  })

  const remove = (c: CoordinatorRow) => {
    if (!window.confirm(`Delete ${c.full_name} (${c.email})? This can't be undone.`)) return
    run(c.id, async () => {
      const r = await deleteCoordinator(c.id)
      return r.ok ? { kind: 'ok', text: `${c.full_name} deleted.` } : { kind: 'error', text: r.error }
    })
  }

  return (
    <div className="alt">
      <form className="alt-card" onSubmit={(e) => { e.preventDefault(); add() }}>
        <h2 className="alt-h">Add a coordinator</h2>
        <div className="alt-form">
          <label className="alt-f">
            <span className="alt-label">Name</span>
            <input className="alt-input" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={120} disabled={busy != null} />
          </label>
          <label className="alt-f">
            <span className="alt-label">Email</span>
            <input className="alt-input" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} maxLength={254} disabled={busy != null} />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy != null}>{busy === 'new' ? 'Adding…' : 'Add'}</button>
        </div>
      </form>

      {msg && <div className={`alt-msg alt-msg-${msg.kind}`} role="status">{msg.text}</div>}

      <div className="alt-card">
        <div className="alt-bar" style={{ marginBottom: 10 }}>
          <label className="alt-check">
            <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
            Show hidden{hiddenCount > 0 ? ` (${hiddenCount})` : ''}
          </label>
        </div>
        {shown.length === 0 ? (
          <p className="alt-empty">{rows.length === 0 ? 'No coordinators yet.' : 'No visible coordinators.'}</p>
        ) : (
          <div className="alt-scroll">
            <table className="alt-table">
              <thead>
                <tr>
                  <th>Name</th><th>Email</th>
                  <th className="alt-num" title="Sign-ups they're ticked on: upcoming / total">Ticked on (upcoming / total)</th>
                  <th aria-label="Actions" /><th className="alt-center">Hidden</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => {
                  const isEditing = editing?.id === c.id
                  return (
                    <tr key={c.id} className={c.hidden ? 'is-hidden' : undefined}>
                      {isEditing ? (
                        <>
                          <td><input className="alt-input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} maxLength={120} aria-label="Name" /></td>
                          <td><input className="alt-input" type="email" value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} maxLength={254} aria-label="Email" /></td>
                        </>
                      ) : (
                        <>
                          <td className="alt-name">{c.full_name}</td>
                          <td className="alt-wrap">{c.email}</td>
                        </>
                      )}
                      <td className="alt-num">{c.upcoming} / {c.total}</td>
                      <td className="alt-nowrap" style={{ textAlign: 'right' }}>
                        {isEditing ? (
                          <>
                            <button type="button" className="alt-link" onClick={save} disabled={busy != null}>{busy === c.id ? 'Saving…' : 'Save'}</button>
                            <button type="button" className="alt-link" onClick={() => setEditing(null)} disabled={busy != null}>Cancel</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="alt-link" onClick={() => setEditing({ id: c.id, name: c.full_name, email: c.email })} disabled={busy != null}>Edit</button>
                            {c.total === 0 && (
                              <button type="button" className="alt-link alt-danger" onClick={() => remove(c)} disabled={busy != null}>Delete</button>
                            )}
                          </>
                        )}
                      </td>
                      <td className="alt-center">
                        <input
                          type="checkbox" checked={c.hidden} disabled={busy != null}
                          aria-label={`Hide ${c.full_name}`}
                          onChange={(e) => toggleHidden(c, e.target.checked)}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <AdminListStyles />
    </div>
  )
}
