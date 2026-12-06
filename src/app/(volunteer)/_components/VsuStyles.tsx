// Styles for the volunteer pages (sign-up and manage), shared so both look
// the same. Rendered inline like the rest of the site's page styles.
export default function VsuStyles() {
  return (
    <style>{`
      .vsu { max-width: 640px; margin: 0 auto; padding: 28px 18px 56px; font-size: 18px;
        line-height: 1.5; color: var(--color-ink); scroll-margin-top: 0; }
      .vsu-event { margin-bottom: 18px; }
      .vsu-title { font-family: var(--font-serif); font-size: 30px; line-height: 1.2; color: var(--color-navy); margin: 0 0 8px; }
      .vsu-when { font-weight: 700; margin: 0 0 6px; color: var(--color-ink); }
      .vsu-where { margin: 0; display: flex; flex-direction: column; gap: 2px; color: var(--color-ink-soft); }
      .vsu-where-name { color: var(--color-ink); font-weight: 600; }
      .vsu-map { display: inline-flex; align-items: center; min-height: 44px; font-weight: 700;
        color: var(--color-navy); text-decoration: underline; width: fit-content; }
      .vsu-desc { margin: 0 0 18px; white-space: pre-line; color: var(--color-ink-soft); }
      .vsu-instructions { background: var(--color-surface-warm, #FBF6EA); border-left: 4px solid var(--color-gold);
        border-radius: 8px; padding: 14px 16px; margin: 0 0 22px; }
      .vsu-instructions-label { display: block; font-size: 13px; font-weight: 700; letter-spacing: .08em;
        text-transform: uppercase; color: var(--color-gold-dark); margin-bottom: 4px; }
      .vsu-instructions p { margin: 0; white-space: pre-line; }

      .vsu-closed { background: #F1F2F4; border: 1px solid var(--color-border-strong); border-radius: 10px;
        padding: 14px 16px; font-weight: 700; margin-bottom: 18px; }
      .vsu-error { background: #FDECEC; border: 1px solid #F3B9BE; color: #8A1420; border-radius: 10px;
        padding: 14px 16px; font-weight: 600; margin-bottom: 18px; }

      .vsu-groups { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 14px; }
      .vsu-card { background: #fff; border: 1px solid var(--color-border); border-radius: 14px;
        padding: 18px; box-shadow: var(--shadow-sm); display: flex; flex-direction: column; gap: 8px; }
      .vsu-card-head { display: flex; flex-direction: column; gap: 2px; }
      .vsu-card-title { font-family: var(--font-sans); font-size: 20px; font-weight: 700; color: var(--color-navy); margin: 0; }
      .vsu-card-when { margin: 0; font-weight: 600; color: var(--color-ink-soft); }
      .vsu-count { margin: 0; font-weight: 700; color: var(--color-ink); }
      .vsu-names { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
      .vsu-names li { background: var(--color-surface-alt); border-radius: 999px; padding: 3px 12px; font-size: 16px; }
      .vsu-full { display: inline-flex; align-items: center; justify-content: center; min-height: 48px;
        border-radius: 10px; background: #F1F2F4; color: var(--color-muted); font-weight: 700; }

      .vsu-days { display: flex; flex-direction: column; gap: 14px; }
      .vsu-day-title { font-family: var(--font-sans); font-size: 19px; line-height: 1.25; font-weight: 700; color: var(--color-navy);
        margin: 0 0 6px; padding-bottom: 3px; border-bottom: 2px solid var(--color-gold); }
      .vsu-spots { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
      .vsu-spot { background: #fff; border: 1px solid var(--color-border); border-radius: 12px;
        padding: 10px 14px; box-shadow: var(--shadow-sm); display: flex; flex-direction: column; gap: 4px; }
      .vsu-spot-name { font-family: var(--font-sans); font-size: 18px; line-height: 1.3; font-weight: 700;
        color: var(--color-navy); margin: 0; overflow-wrap: anywhere; }
      .vsu-spot-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
      .vsu-spot-meta { margin: 0; flex: 1 1 0; min-width: 0; display: flex; flex-wrap: wrap; column-gap: 12px; row-gap: 0; }
      .vsu-spot-time { font-weight: 600; color: var(--color-ink-soft); white-space: nowrap; }
      .vsu-spot-time-main { font-weight: 700; color: var(--color-navy); }
      .vsu-spot-count { font-weight: 700; color: var(--color-ink); white-space: nowrap; }
      .vsu-spot-full { color: var(--color-muted); }
      .vsu-btn.vsu-spot-join { width: auto; flex: none; min-height: 44px; min-width: 84px; padding: 0 18px; }

      .vsu-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 52px;
        padding: 0 22px; border-radius: 10px; font-size: 18px; font-weight: 700; cursor: pointer;
        border: 2px solid transparent; width: 100%; }
      .vsu-btn-primary { background: var(--color-navy); color: #fff; }
      .vsu-btn-primary:hover { background: var(--color-navy-dark); }
      .vsu-btn-primary:disabled { opacity: .65; cursor: wait; }
      .vsu-btn-secondary { background: #fff; color: var(--color-navy); border-color: var(--color-navy); }
      .vsu-btn:focus-visible, .vsu-back:focus-visible, .vsu-input:focus { outline: 3px solid var(--color-gold); outline-offset: 2px; }

      .vsu-back { background: none; border: none; font-size: 18px; font-weight: 700; color: var(--color-navy);
        min-height: 44px; padding: 0; cursor: pointer; margin-bottom: 8px; }
      .vsu-form { display: flex; flex-direction: column; gap: 18px; }
      .vsu-joining { background: var(--color-surface-alt); border-radius: 10px; padding: 14px 16px;
        display: flex; flex-direction: column; gap: 2px; }
      .vsu-joining-label { font-size: 15px; color: var(--color-muted); }
      .vsu-joining-when { font-weight: 600; color: var(--color-ink-soft); }
      .vsu-field { display: flex; flex-direction: column; gap: 6px; }
      .vsu-label { font-weight: 700; color: var(--color-navy); }
      .vsu-req, .vsu-opt { font-weight: 400; font-size: 15px; color: var(--color-muted); }
      .vsu-help { font-size: 15px; color: var(--color-muted); }
      .vsu-star { color: #C0182B; font-weight: 700; }
      .vsu-field-error { font-size: 16px; font-weight: 600; color: #8A1420; }
      .vsu-input-bad { border-color: #C0182B; background: #FFF8F8; }
      .vsu-error:focus { outline: 3px solid var(--color-gold); outline-offset: 2px; }
      .vsu-input { font: inherit; font-size: 18px; color: var(--color-ink); min-height: 52px;
        padding: 10px 14px; border: 1.5px solid var(--color-border-strong); border-radius: 10px;
        background: #fff; width: 100%; }
      .vsu-select { appearance: auto; }
      .vsu-textarea { min-height: 96px; resize: vertical; }
      .vsu-hp { position: absolute; left: -10000px; top: auto; width: 1px; height: 1px; overflow: hidden; }
      .vsu-public-note { margin: 4px 0 0; font-size: 15px; color: var(--color-muted); }
      .vsu-submit { margin-top: -6px; }
      .vsu-form .vsu-error { margin: 0; }
      .vsu-dup-text { margin: 0; }
      .vsu-dup { background: #FFF6E0; border-color: #F0D58C; color: #5C4300; }
      .vsu-dup-btns { display: flex; flex-direction: column; gap: 10px; margin-top: 14px; }
      @media (min-width: 700px) { .vsu-dup-btns { flex-direction: row; } .vsu-dup-btns .vsu-btn { width: auto; flex: 1; } }

      .vsu-done { text-align: center; padding-top: 12px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
      .vsu-done-check { width: 64px; height: 64px; border-radius: 50%; background: #E4F5E9; color: #1F7A3D;
        display: flex; align-items: center; justify-content: center; font-size: 34px; font-weight: 700; }
      .vsu-done-title { font-family: var(--font-serif); font-size: 30px; color: var(--color-navy); margin: 0; }
      .vsu-done-list { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; text-align: left;
        background: #fff; border: 1px solid var(--color-border); border-radius: 12px; padding: 16px 18px;
        margin: 4px 0; width: 100%; }
      .vsu-done-list dt { color: var(--color-muted); }
      .vsu-done-list dd { margin: 0; font-weight: 600; }
      .vsu-done-note { margin: 0; }

      .vsu-ok { background: #E9F6EC; border: 1px solid #B9E0C4; color: #1C4F2C; border-radius: 10px;
        padding: 14px 16px; margin-bottom: 18px; }
      .vsu-ok p { margin: 0; }
      .vsu-ok p + p { margin-top: 8px; }
      .vsu-ok:focus { outline: 3px solid var(--color-gold); outline-offset: 2px; }
      .vsu-section-title { font-family: var(--font-sans); font-size: 22px; font-weight: 700; color: var(--color-navy); margin: 0 0 4px; }
      .vsu-section-intro { margin: 0; color: var(--color-ink-soft); }
      .vsu-link { background: none; border: none; padding: 0; font: inherit; font-weight: 700; color: var(--color-navy);
        text-decoration: underline; cursor: pointer; min-height: 44px; display: inline-flex; align-items: center; }
      .vsu-link:focus-visible { outline: 3px solid var(--color-gold); outline-offset: 2px; }
      .vsu-already { margin: 22px 0 0; text-align: center; }
      .vsu-error .vsu-btn { margin-top: 12px; }
      .vsu-done-msg { margin: 0; max-width: 520px; }
      .vsu-done-hint { margin: 0; font-size: 16px; color: var(--color-muted); max-width: 520px; }

      @media (min-width: 700px) {
        .vsu { padding-top: 44px; }
        .vsu-title { font-size: 36px; }
        .vsu-card .vsu-btn, .vsu-full { width: auto; min-width: 160px; align-self: flex-start; }
      }
    `}</style>
  )
}
