'use client'

import { useEffect } from 'react'

// Plain admin dialog: backdrop, card, Escape closes (unless busy).
export default function Modal({
  title,
  onClose,
  busy = false,
  wide = false,
  children,
}: {
  title: string
  onClose: () => void
  busy?: boolean
  wide?: boolean
  children: React.ReactNode
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  return (
    <div className="amd-backdrop">
      <div className={`amd${wide ? ' amd-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="amd-title">
        <h2 id="amd-title" className="amd-title">{title}</h2>
        {children}
      </div>
      <style>{`
        .amd-backdrop { position: fixed; inset: 0; background: rgba(15, 23, 42, .45); display: flex;
          align-items: center; justify-content: center; padding: 20px; z-index: 100; }
        .amd { background: #fff; border-radius: 12px; padding: 24px 26px; max-width: 540px; width: 100%;
          box-shadow: 0 20px 50px rgba(0,0,0,.25); max-height: calc(100vh - 40px); overflow-y: auto; text-align: left; }
        .amd-wide { max-width: 680px; }
        .amd-title { font-size: 20px; margin: 0 0 14px; color: var(--color-navy); overflow-wrap: anywhere; }
        .amd-text { font-size: 14.5px; margin: 0 0 14px; color: var(--color-ink); line-height: 1.5; }
        .amd-muted { color: var(--color-muted); }
        .amd-f { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; }
        .amd-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .amd-label { font-family: var(--font-sans); font-size: 12.5px; font-weight: 600; color: var(--color-navy); }
        .amd-opt { font-weight: 400; color: var(--color-muted); }
        .amd-input { font-family: var(--font-sans); font-size: 15px; color: var(--color-ink); padding: 9px 11px;
          border: 1px solid var(--color-border-strong); border-radius: 6px; background: #fff; width: 100%; }
        .amd-input:focus { outline: 2px solid var(--color-gold); outline-offset: 1px; border-color: var(--color-navy); }
        .amd-input:disabled { background: var(--color-surface-alt); color: var(--color-muted); }
        textarea.amd-input { resize: vertical; line-height: 1.5; }
        .amd-check { display: flex; align-items: baseline; gap: 10px; font-size: 14.5px; margin: 4px 0 14px; cursor: pointer; }
        .amd-check.is-off { color: var(--color-muted); cursor: not-allowed; }
        .amd-warn { background: #FFF6E0; border: 1px solid #F0D58C; color: #7A5A00; border-radius: 8px;
          padding: 10px 12px; font-size: 14px; line-height: 1.45; margin: 0 0 12px; }
        .amd-error { background: #FDECEC; border: 1px solid #F3B9BE; color: #8A1420; border-radius: 8px;
          padding: 10px 12px; font-size: 14px; line-height: 1.45; margin: 0 0 12px; }
        .amd-ok { background: #E4F5E9; border: 1px solid #B9E3C6; color: #1F7A3D; border-radius: 8px;
          padding: 10px 12px; font-size: 14px; line-height: 1.45; margin: 0 0 12px; }
        .amd-list { margin: 4px 0 0; padding-left: 20px; overflow-wrap: anywhere; }
        .amd-actions { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 6px; }
        .amd-link { font-size: 13.5px; font-weight: 600; color: var(--color-navy); background: none; border: none;
          cursor: pointer; padding: 0; text-decoration: underline; }
        .amd-link:disabled { opacity: .5; cursor: not-allowed; }
        @media (max-width: 600px) { .amd-row { grid-template-columns: 1fr; } }
      `}</style>
    </div>
  )
}
