// Shared look for the Volunteers / Coordinators / Sign-ups list screens.
export default function AdminListStyles() {
  return (
    <style>{`
      .alt { max-width: 1100px; display: flex; flex-direction: column; gap: 16px; }
      .alt-card { background: #fff; border: 1px solid var(--color-border); border-radius: 12px;
        padding: 18px 20px; box-shadow: var(--shadow-card); }
      .alt-bar { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; }
      .alt-input { font-family: var(--font-sans); font-size: 15px; color: var(--color-ink); padding: 8px 11px;
        border: 1px solid var(--color-border-strong); border-radius: 6px; background: #fff; width: 100%; }
      .alt-input:focus { outline: 2px solid var(--color-gold); outline-offset: 1px; border-color: var(--color-navy); }
      .alt-search { flex: 1 1 260px; max-width: 420px; }
      .alt-check { display: inline-flex; gap: 8px; align-items: center; font-size: 14px; cursor: pointer; }
      .alt-scroll { overflow-x: auto; }
      .alt-table { width: 100%; border-collapse: collapse; font-size: 14px; }
      .alt-table th { text-align: left; font-size: 12px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase;
        color: var(--color-muted); padding: 9px 10px; border-bottom: 1px solid var(--color-border); white-space: nowrap; }
      .alt-table td { padding: 10px; border-bottom: 1px solid var(--color-border); vertical-align: middle; color: var(--color-ink); }
      .alt-table tr:last-child td { border-bottom: none; }
      .alt-table tr.is-hidden td { color: var(--color-muted); background: #FAFAFB; }
      .alt-table tr.is-hidden .alt-name { color: var(--color-muted); }
      .alt-name { font-weight: 600; color: var(--color-navy); }
      .alt-wrap { overflow-wrap: anywhere; }
      .alt-nowrap { white-space: nowrap; }
      .alt-num { text-align: right; white-space: nowrap; }
      .alt-center { text-align: center; }
      .alt-link { font-size: 13.5px; font-weight: 600; color: var(--color-navy); background: none; border: none;
        cursor: pointer; padding: 0; text-decoration: underline; margin-left: 12px; }
      .alt-link:disabled { opacity: .5; cursor: not-allowed; }
      .alt-danger { color: var(--color-kofc-red); }
      .alt-empty { margin: 0; font-size: 14px; color: var(--color-muted); }
      .alt-msg { border-radius: 8px; padding: 11px 14px; font-size: 14px; line-height: 1.45; }
      .alt-msg-ok { background: #E4F5E9; border: 1px solid #B9E3C6; color: #1F7A3D; }
      .alt-msg-error { background: #FDECEC; border: 1px solid #F3B9BE; color: #8A1420; }
      .alt-warn { color: #8A5A00; font-weight: 600; }
      .alt-muted { color: var(--color-muted); }
      .alt-form { display: grid; grid-template-columns: 1fr 1fr auto; gap: 10px; align-items: end; }
      .alt-f { display: flex; flex-direction: column; gap: 5px; }
      .alt-label { font-size: 12.5px; font-weight: 600; color: var(--color-navy); }
      .alt-h { font-size: 16px; margin: 0 0 12px; color: var(--color-navy); }
      .alt-btns { display: flex; gap: 10px; align-items: center; }
      @media (max-width: 720px) { .alt-form { grid-template-columns: 1fr; } }
    `}</style>
  )
}
