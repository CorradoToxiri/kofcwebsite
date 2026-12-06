# kofcwebsite — Public sign-up page: group spots by date (041)

**Model: Sonnet.** Public page `/volunteer/[slug]` only. No database change.

## Why
Each spot card repeats the date ("Fri, Jun 26 · 5:30–6:00 PM"), and most events have all their spots on 1–3 dates (e.g. Summer BBQ: 12 cards, same date on every one). Make the list more compact and easier to scan.

## Do
1. **Date headers.** Keep the existing order from `spotOrder.ts`, and start a new group each time the date changes (America/New_York, same helpers as now). Each group gets a header with the full date, e.g. "Friday, June 26". Show headers even when there's only one date.
   - Spots with no date/time (name only) keep their current position in the order and go under no header (or in their own group without a date header if they'd otherwise sit under a dated one). Don't invent a label.
   - A sign-up with no spots (the single event card) stays as it is.
2. **Compact spot card.**
   - Line 1: spot name (if any).
   - Line 2: time only, without the date ("5:30–6:00 PM", or "6:00 PM" when there's no end time) · count ("0 of 2 filled" / "Full"), with the **Join** button on the **right of this line**. If the spot has no name, the time is the main text.
   - Below: the names list, as now ("+N" for several places).
   - Full spots and closed sign-ups (past event or deadline): no button / same states as now, just in the new position.
   - Mobile first: name may wrap; the time/count/button line must not overflow at 320 px (let the count wrap under the time before the button shrinks). Tap target for Join stays ≥ 44 px.
3. Keep spacing tight but readable: less vertical space per card than now, clear separation between date groups.

## Out of scope
Emails, the manage page, the lost-link page and all admin screens stay unchanged (they keep showing date + time per spot).

## Verify (non-obvious only)
- `npm run build` / `tsc` clean.
- `/volunteer/knights-summer-bbq-2027-07` (one date, 12 spots): one header, 12 compact cards.
- Presentation Pasta Night (spots across four dates: Saturdays and Sundays plus the dinner night): headers in date order, Saturday 5 PM before the Sunday times.
- A spot without a date, and a sign-up without spots, still render correctly.
- Past event (`/volunteer/knights-summer-bbq-2026-06`): closed notice, no Join buttons, layout still compact.
- Joining from the new button opens the same form as before, with the right spot preselected.

Build, verify locally, stop for review. Do NOT commit.
