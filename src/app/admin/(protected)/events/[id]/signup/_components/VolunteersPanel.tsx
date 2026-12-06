'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Coordinator } from '@/lib/supabase/types'
import { removeRegistration } from '../volunteerActions'
import RegistrationDialog from './RegistrationDialog'
import ReminderDialog from './ReminderDialog'
import ReportDialog from './ReportDialog'

// The Volunteers tab of an event's sign-up screen (034 B1–B6): who signed
// up, grouped by spot; add / edit / remove; reminder; report; email history.
// Dates arrive pre-formatted from the server (New York time).

export type PanelSpot = {
  id: string
  label: string          // spot name, or its date/time when unnamed
  when: string | null
  capacity: number | null
  placesCount: number
  countLabel: string     // "3 of 5 filled"
}

export type PanelReg = {
  id: string
  spotId: string | null
  name: string
  places: number
  otherNames: string | null
  note: string | null
  email: string | null
  phone: string | null
  source: 'public' | 'admin'
  signedUp: string
}

export type EmailLogRow = {
  id: string
  when: string
  type: string
  recipient: string | null
  status: 'sent' | 'failed' | 'skipped'
  error: string | null
}

const TYPE_LABEL: Record<string, string> = {
  confirmation: 'Confirmation',
  updated: 'Change confirmation',
  manage_link: 'Manage link',
  coordinator_alert: 'Coordinator alert',
  test: 'Test',
  event_cancelled: 'Event cancelled',
  event_rescheduled: 'Event rescheduled',
  reminder: 'Reminder',
  report: 'Report',
}

const DASH = '—'
const v = (s: string | null | undefined) => (s && s.trim() ? s : DASH)

export default function VolunteersPanel(props: {
  eventId: string
  signupId: string
  emailRequired: boolean
  phoneRequired: boolean
  spots: PanelSpot[]
  regs: PanelReg[]
  noSpotCount: string
  totalLabel: string
  reminderSentAt: string | null
  reportSentAt: string | null
  autoReminder: boolean
  autoRun: string | null           // last automatic run, already worded (042)
  coordinators: Coordinator[]
  tickedIds: string[]
  emailLog: EmailLogRow[]
}) {
  const router = useRouter()
  const [dialog, setDialog] = useState<
    | { kind: 'add'; spotId: string | null }
    | { kind: 'edit'; reg: PanelReg }
    | { kind: 'reminder' }
    | { kind: 'report' }
    | null
  >(null)
  const [banner, setBanner] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)

  const groups: { spot: PanelSpot | null; regs: PanelReg[] }[] = props.spots.length > 0
    ? props.spots.map((s) => ({ spot: s, regs: props.regs.filter((r) => r.spotId === s.id) }))
    : [{ spot: null, regs: props.regs }]

  function close() {
    setDialog(null)
    router.refresh()
  }

  async function remove(r: PanelReg) {
    const where = r.spotId ? props.spots.find((s) => s.id === r.spotId)?.label : null
    if (!window.confirm(`Remove ${r.name}${where ? ` from ${where}` : ' from this sign-up'}? No email is sent — let them know yourself if needed.`)) return
    setBanner(null)
    setRemoving(r.id)
    try {
      const res = await removeRegistration(r.id)
      if (res.status === 'ok') {
        setBanner({ kind: 'ok', text: `${r.name} removed.` })
        router.refresh()
      } else {
        setBanner({
          kind: 'error',
          text: res.status === 'not_found' ? 'That registration was already removed. Reload the page.'
            : 'message' in res ? res.message : "Couldn't remove the volunteer.",
        })
      }
    } catch {
      setBanner({ kind: 'error', text: "Couldn't remove the volunteer. Please try again." })
    } finally {
      setRemoving(null)
    }
  }

  return (
    <div className="vlp">
      <div className="vlp-card vlp-top">
        <div>
          <h2 className="vlp-h">Volunteers</h2>
          <p className="vlp-total">{props.totalLabel}</p>
        </div>
        <div className="vlp-sends">
          <div className="vlp-send">
            <button type="button" className="btn btn-secondary" onClick={() => setDialog({ kind: 'reminder' })}>Send reminder</button>
            <span className="vlp-last">Last sent: {props.reminderSentAt ?? 'never'}</span>
          </div>
          <div className="vlp-send">
            <button type="button" className="btn btn-secondary" onClick={() => setDialog({ kind: 'report' })}>Send report</button>
            <span className="vlp-last">Last sent: {props.reportSentAt ?? 'never'}</span>
          </div>
          <p className="vlp-last vlp-auto">
            {props.autoRun
              ? <>Last automatic run: {props.autoRun}{props.autoReminder ? '' : ' · automatic reminders are now off'}</>
              : props.autoReminder ? 'Automatic reminders on — no automatic run yet' : 'Automatic reminders off'}
          </p>
        </div>
      </div>

      {banner && <div className={`vlp-banner vlp-banner-${banner.kind}`} role="status">{banner.text}</div>}

      {groups.map(({ spot, regs }) => (
        <section key={spot?.id ?? 'all'} className="vlp-card">
          <div className="vlp-group-head">
            <h3 className="vlp-group-title">
              {spot ? (
                <>
                  {spot.label}
                  {spot.when && spot.when !== spot.label && <span className="vlp-when"> · {spot.when}</span>}
                </>
              ) : 'Signed up'}
              <span className="vlp-count"> · {spot ? spot.countLabel : props.noSpotCount}</span>
            </h3>
            <button type="button" className="btn btn-secondary vlp-add" onClick={() => setDialog({ kind: 'add', spotId: spot?.id ?? null })}>
              + Add volunteer
            </button>
          </div>
          {regs.length === 0 ? (
            <p className="vlp-empty">No one signed up yet.</p>
          ) : (
            <div className="vlp-scroll">
              <table className="vlp-table">
                <thead>
                  <tr>
                    <th>Name</th><th>People</th><th>Email</th><th>Phone</th><th>Note</th><th>Source</th><th>Signed up</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {regs.map((r) => (
                    <tr key={r.id}>
                      <td className="vlp-name">{r.name}</td>
                      <td>
                        {r.places}
                        {r.otherNames && <div className="vlp-sub">{r.otherNames}</div>}
                      </td>
                      <td className="vlp-wrap">{v(r.email)}</td>
                      <td className="vlp-nowrap">{v(r.phone)}</td>
                      <td className="vlp-note">{v(r.note)}</td>
                      <td>{r.source === 'admin' ? 'Admin' : 'Public'}</td>
                      <td className="vlp-nowrap">{r.signedUp}</td>
                      <td className="vlp-actions">
                        <button type="button" className="vlp-link" onClick={() => setDialog({ kind: 'edit', reg: r })} disabled={removing != null}>Edit</button>
                        <button type="button" className="vlp-link vlp-danger" onClick={() => remove(r)} disabled={removing != null}>
                          {removing === r.id ? 'Removing…' : 'Remove'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}

      <details className="vlp-card vlp-log">
        <summary className="vlp-log-sum">Emails sent ({props.emailLog.length === 50 ? 'last 50' : props.emailLog.length})</summary>
        {props.emailLog.length === 0 ? (
          <p className="vlp-empty">No emails for this sign-up yet.</p>
        ) : (
          <div className="vlp-scroll">
            <table className="vlp-table">
              <thead><tr><th>When</th><th>Type</th><th>Recipient</th><th>Status</th></tr></thead>
              <tbody>
                {props.emailLog.map((e) => (
                  <tr key={e.id}>
                    <td className="vlp-nowrap">{e.when}</td>
                    <td>{TYPE_LABEL[e.type] ?? e.type}</td>
                    <td className="vlp-wrap">{v(e.recipient)}</td>
                    <td>
                      <span className={`vlp-status vlp-status-${e.status}`}>{e.status}</span>
                      {e.error && <div className="vlp-sub">{e.error}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>

      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <RegistrationDialog
          mode={dialog}
          signupId={props.signupId}
          spots={props.spots}
          emailRequired={props.emailRequired}
          phoneRequired={props.phoneRequired}
          onClose={() => setDialog(null)}
          onDone={(text) => { setBanner({ kind: 'ok', text }); close() }}
        />
      )}
      {dialog?.kind === 'reminder' && (
        <ReminderDialog eventId={props.eventId} signupId={props.signupId} onClose={close} onSent={() => router.refresh()} />
      )}
      {dialog?.kind === 'report' && (
        <ReportDialog signupId={props.signupId} coordinators={props.coordinators} tickedIds={props.tickedIds} onClose={close} />
      )}

      <style>{`
        .vlp { max-width: 1100px; display: flex; flex-direction: column; gap: 18px; }
        .vlp-card { background: #fff; border: 1px solid var(--color-border); border-radius: 12px;
          padding: 20px 22px; box-shadow: var(--shadow-card); }
        .vlp-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; flex-wrap: wrap; }
        .vlp-h { font-size: 18px; margin: 0 0 4px; color: var(--color-navy); }
        .vlp-total { margin: 0; font-size: 15px; font-weight: 600; color: var(--color-ink); }
        .vlp-sends { display: flex; gap: 22px; flex-wrap: wrap; }
        .vlp-send { display: flex; flex-direction: column; gap: 5px; align-items: flex-start; }
        .vlp-last { font-size: 12.5px; color: var(--color-muted); }
        .vlp-auto { flex-basis: 100%; margin: 0; }
        .vlp-banner { border-radius: 8px; padding: 12px 16px; font-size: 14px; }
        .vlp-banner-ok { background: #E4F5E9; border: 1px solid #B9E3C6; color: #1F7A3D; }
        .vlp-banner-error { background: #FDECEC; border: 1px solid #F3B9BE; color: #8A1420; }
        .vlp-group-head { display: flex; justify-content: space-between; align-items: center; gap: 14px; margin-bottom: 12px; flex-wrap: wrap; }
        .vlp-group-title { font-size: 16px; margin: 0; color: var(--color-navy); }
        .vlp-when, .vlp-count { font-weight: 500; color: var(--color-muted); }
        .vlp-add { padding: 6px 12px; font-size: 13.5px; }
        .vlp-empty { margin: 0; font-size: 14px; color: var(--color-muted); }
        .vlp-scroll { overflow-x: auto; }
        .vlp-table { width: 100%; border-collapse: collapse; font-size: 14px; }
        .vlp-table th { text-align: left; font-size: 12px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase;
          color: var(--color-muted); padding: 8px 10px; border-bottom: 1px solid var(--color-border); white-space: nowrap; }
        .vlp-table td { padding: 9px 10px; border-bottom: 1px solid var(--color-border); vertical-align: top; color: var(--color-ink); }
        .vlp-table tr:last-child td { border-bottom: none; }
        .vlp-name { font-weight: 600; }
        .vlp-sub { font-size: 12.5px; color: var(--color-muted); margin-top: 2px; overflow-wrap: anywhere; }
        .vlp-wrap { overflow-wrap: anywhere; min-width: 140px; }
        .vlp-nowrap { white-space: nowrap; }
        .vlp-note { min-width: 160px; max-width: 280px; white-space: pre-line; overflow-wrap: anywhere; }
        .vlp-actions { white-space: nowrap; text-align: right; }
        .vlp-link { font-size: 13.5px; font-weight: 600; color: var(--color-navy); background: none; border: none;
          cursor: pointer; padding: 0; text-decoration: underline; margin-left: 12px; }
        .vlp-link:disabled { opacity: .5; cursor: not-allowed; }
        .vlp-danger { color: var(--color-kofc-red); }
        .vlp-log-sum { cursor: pointer; font-weight: 700; color: var(--color-navy); font-size: 15px; }
        .vlp-log[open] .vlp-log-sum { margin-bottom: 12px; }
        .vlp-status { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em;
          border-radius: 999px; padding: 2px 8px; }
        .vlp-status-sent { background: #E4F5E9; color: #1F7A3D; }
        .vlp-status-failed { background: #FDECEC; color: #8A1420; }
        .vlp-status-skipped { background: #F1F3F6; color: var(--color-muted); }
        @media (max-width: 820px) { .vlp-card { padding: 18px 16px; } }
      `}</style>
    </div>
  )
}
