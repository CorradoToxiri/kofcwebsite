'use client'

import { useState } from 'react'

// "Public sign-up page" row: full URL, Copy link (for texting it), Open.
export default function ShareLink({ url, isPublished }: { url: string; isPublished: boolean }) {
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied('ok')
    } catch {
      setCopied('fail')
    }
    setTimeout(() => setCopied(null), 2500)
  }

  return (
    <section className="shl">
      <span className="shl-label">Public sign-up page</span>
      <div className="shl-row">
        <input className="shl-url" value={url} readOnly onFocus={(e) => e.target.select()} aria-label="Public sign-up page link" />
        <button type="button" className="btn btn-secondary shl-btn" onClick={copy}>
          {copied === 'ok' ? 'Copied ✓' : 'Copy link'}
        </button>
        <a className="btn btn-secondary shl-btn" href={url} target="_blank" rel="noopener noreferrer">Open</a>
      </div>
      {copied === 'fail' && <p className="shl-warn">Couldn&apos;t copy automatically — select the link and copy it.</p>}
      {!isPublished && (
        <p className="shl-warn">
          This event is hidden from the website, so the link won&apos;t work until you make the event visible.
        </p>
      )}
      <style>{`
        .shl { max-width: 900px; background: #fff; border: 1px solid var(--color-border); border-radius: 12px;
          padding: 18px 22px; box-shadow: var(--shadow-card); margin-bottom: 20px; }
        .shl-label { display: block; font-size: 13px; font-weight: 700; color: var(--color-navy); margin-bottom: 8px; }
        .shl-row { display: flex; gap: 10px; align-items: center; }
        .shl-url { flex: 1; min-width: 0; font-family: var(--font-mono); font-size: 13.5px; color: var(--color-ink);
          padding: 9px 11px; border: 1px solid var(--color-border-strong); border-radius: 6px; background: var(--color-surface-alt); }
        .shl-btn { white-space: nowrap; }
        .shl-warn { margin: 10px 0 0; font-size: 13.5px; color: #7A5A00; }
        @media (max-width: 640px) { .shl-row { flex-wrap: wrap; } .shl-url { flex-basis: 100%; } }
      `}</style>
    </section>
  )
}
