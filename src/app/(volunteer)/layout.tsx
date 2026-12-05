import Image from 'next/image'
import CloseButton from './_components/CloseButton'

// Minimal chrome for the volunteer sign-up pages (/volunteer/*): people arrive
// from a text message or the calendar's "Sign up" button (new tab), so there's
// no site header, navigation or footer — just a slim top bar with Close, the
// sign-up itself, and a one-line contact footer. Fonts and base styles still
// come from the root layout.
export default function VolunteerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="vlay">
      <header className="vlay-bar">
        <div className="vlay-brand">
          <Image src="/kofc-emblem-reversed.png" alt="" width={34} height={34} priority unoptimized className="vlay-logo" />
          <span className="vlay-name">Knights of Columbus · Council 6033</span>
        </div>
        <CloseButton />
      </header>
      <main className="vlay-main">{children}</main>
      <footer className="vlay-foot">
        Questions?{' '}
        <a href="mailto:kofc6033@churchofpresentation.org">kofc6033@churchofpresentation.org</a>
      </footer>
      <style>{`
        .vlay { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; background: var(--color-surface, #fff); }
        .vlay-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px;
          background: var(--color-navy); color: #fff; border-bottom: 3px solid var(--color-gold);
          padding: 8px 14px; min-height: 56px; }
        .vlay-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
        .vlay-logo { flex-shrink: 0; }
        .vlay-name { font-family: var(--font-serif); font-size: 16px; font-weight: 600; white-space: nowrap;
          overflow: hidden; text-overflow: ellipsis; }
        .vlay-close { flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; min-height: 44px;
          padding: 0 14px; border-radius: 8px; border: 1.5px solid rgba(255,255,255,.55); background: transparent;
          color: #fff; font: inherit; font-size: 16px; font-weight: 700; cursor: pointer; }
        .vlay-close:hover { background: rgba(255,255,255,.1); }
        .vlay-close:focus-visible { outline: 3px solid var(--color-gold); outline-offset: 2px; }
        .vlay-main { flex: 1; }
        .vlay-foot { border-top: 1px solid var(--color-border); padding: 16px 18px; text-align: center;
          font-size: 15px; color: var(--color-ink-soft); }
        .vlay-foot a { color: var(--color-navy); font-weight: 600; overflow-wrap: anywhere; }
        @media (max-width: 360px) { .vlay-name { font-size: 14px; } }
      `}</style>
    </div>
  )
}
