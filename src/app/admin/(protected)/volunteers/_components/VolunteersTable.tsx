'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import AdminListStyles from '../../_components/AdminListStyles'
import { setVolunteerHidden } from '../actions'

export type VolunteerRow = {
  id: string
  name: string
  email: string | null
  phone: string | null
  hidden: boolean
  signups: number
  lastSignup: string | null
  lastSignupIso: string | null
}

const PAGE_SIZE = 100
const DASH = '—'

export default function VolunteersTable({ rows }: { rows: VolunteerRow[] }) {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Optimistic hidden flags until the refresh lands.
  const [hiddenOverride, setHiddenOverride] = useState<Record<string, boolean>>({})

  const filtered = useMemo(() => {
    const text = q.trim().toLowerCase()
    const digits = q.replace(/\D/g, '')
    return rows.filter((r) => {
      const hidden = hiddenOverride[r.id] ?? r.hidden
      if (hidden && !showHidden) return false
      if (!text) return true
      return r.name.toLowerCase().includes(text)
        || (r.email ?? '').toLowerCase().includes(text)
        || (digits.length >= 3 && (r.phone ?? '').replace(/\D/g, '').includes(digits))
    })
  }, [rows, q, showHidden, hiddenOverride])

  const hiddenCount = rows.filter((r) => hiddenOverride[r.id] ?? r.hidden).length

  async function toggle(r: VolunteerRow, hidden: boolean) {
    setError(null)
    setBusy(r.id)
    setHiddenOverride((h) => ({ ...h, [r.id]: hidden }))
    try {
      const res = await setVolunteerHidden(r.id, hidden)
      if (!res.ok) {
        setHiddenOverride((h) => ({ ...h, [r.id]: !hidden }))
        setError(res.error)
      } else {
        router.refresh()
      }
    } catch {
      setHiddenOverride((h) => ({ ...h, [r.id]: !hidden }))
      setError("Couldn't save that. Please try again.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="alt">
      <div className="alt-card">
        <div className="alt-bar" style={{ marginBottom: 12 }}>
          <input
            className="alt-input alt-search" type="search" placeholder="Search name, email or phone"
            value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE_SIZE) }} aria-label="Search volunteers"
          />
          <label className="alt-check">
            <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
            Show hidden{hiddenCount > 0 ? ` (${hiddenCount})` : ''}
          </label>
          <span className="alt-muted" style={{ fontSize: 13.5 }}>
            {filtered.length} of {rows.length} volunteer{rows.length === 1 ? '' : 's'}
          </span>
        </div>
        {error && <div className="alt-msg alt-msg-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
        {filtered.length === 0 ? (
          <p className="alt-empty">{rows.length === 0 ? 'No volunteers yet.' : 'No volunteers match.'}</p>
        ) : (
          <div className="alt-scroll">
            <table className="alt-table">
              <thead>
                <tr>
                  <th>Name</th><th>Email</th><th>Phone</th>
                  <th className="alt-num">Sign-ups</th><th>Last sign-up</th><th className="alt-center">Hidden</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, limit).map((r) => {
                  const hidden = hiddenOverride[r.id] ?? r.hidden
                  return (
                    <tr key={r.id} className={hidden ? 'is-hidden' : undefined}>
                      <td><Link href={`/admin/volunteers/${r.id}`} className="alt-name">{r.name}</Link></td>
                      <td className="alt-wrap">{r.email ?? DASH}</td>
                      <td className="alt-nowrap">{r.phone ?? DASH}</td>
                      <td className="alt-num">{r.signups}</td>
                      <td className="alt-nowrap">{r.lastSignup ?? DASH}</td>
                      <td className="alt-center">
                        <input
                          type="checkbox" checked={hidden} disabled={busy === r.id}
                          aria-label={`Hide ${r.name}`} onChange={(e) => toggle(r, e.target.checked)}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {filtered.length > limit && (
          <button type="button" className="btn btn-secondary" style={{ marginTop: 12 }} onClick={() => setLimit((l) => l + PAGE_SIZE)}>
            Show more ({filtered.length - limit} more)
          </button>
        )}
      </div>
      <AdminListStyles />
    </div>
  )
}
