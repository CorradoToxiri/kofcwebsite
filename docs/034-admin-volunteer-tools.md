# kofcwebsite — Volunteer sign-up, step 4: admin volunteer tools

**Model: Sonnet** (fresh session). Read `docs/SPEC-volunteer-signup.md` (**v1.14** — replace the repo copy first), especially §1, §3, §7, §8, §9, §11. Steps 1–3 are built and committed (tables, admin sign-up setup, public page, email module on Resend, manage tokens, alerts, `email_log`, notices, `spotOrder.ts`, `counts.ts`).

**In scope:** admin registrations list, add / edit / remove volunteers (with directory search), Send reminder, Send report (coordinator management + CSV), per-event email history, and three new admin sidebar screens: **Volunteers**, **Sign-ups** (overview), **Coordinators** — with a "Hidden" flag for volunteers and coordinators.
**Out of scope:** scheduled reminders, the one-time import (035), any change to the public/volunteer pages.

Daily email quota: use `@resend.dev` recipients for automated checks; real sends to me only, sparingly.

---

## Part A — Migration (stop for me to run it, if one is needed)
Admin writes go through the existing admin access pattern (`is_admin()`). Where a write needs the same atomic logic as the public sign-up (volunteer matching §11, capacity locking, the no-spot/spot backstop), add **admin-only** DB functions rather than duplicating logic in TypeScript, e.g.:
- add/update a registration as admin: volunteer matching per §11 (email → phone + same name → new), `full_name` on the registration, places 1–4, other names, note, `source = 'admin'`; capacity checked with the same `FOR UPDATE` lock, but with an **`allow_over_capacity`** flag (see B2);
- update a volunteer record's email/phone as admin (refuse if the new email already belongs to another volunteer — return a clear status);
- remove a registration.

Also add **`hidden boolean not null default false`** to `volunteers` and to `coordinators` (see B7, B9), and make sure:
- a new registration for a hidden volunteer (public or admin) sets `hidden = false` again;
- `copy_signup` doesn't copy ticks of hidden coordinators;
- alerts/reports never go to hidden coordinators.

**Keep coordinator history:** change the FK `signup_coordinators.coordinator_id → coordinators` from `on delete cascade` to **`on delete restrict`**, so a coordinator ticked on any sign-up (past or upcoming) can't be deleted — same principle as volunteers. The `signup_id` side stays cascade (deleting an event/sign-up still removes its ticks).

Write them as one SQL file and **stop for me to run it**. Update TypeScript types.

---

## Part B — UI and emails (after I confirm)

### B1. Registrations list (per event)
On the event's admin sign-up screen add a **Volunteers** section/tab next to the existing setup (keep setup unchanged).
- Grouped by spot in `spotOrder.ts` order (or one group when there are no spots), each group headed with the spot name/date/time and the `counts.ts` count ("3 of 5 filled").
- Per registration: name (registration's `full_name`), people + other names, email, phone, note, source (Public/Admin), signed-up date. Blank values shown as "—".
- Totals for the event. Desktop-first is fine (admin); stays readable on a tablet.
- Events list: show the people count next to the existing "Sign-up" tag (e.g. "Sign-up · 12").

### B2. Add a volunteer (admin)
"+ Add volunteer" per spot (or for the event when no spots):
- **Search the directory** by name, email or phone (type-ahead, admin-only server search, top ~10 matches showing name · email · phone). Picking one fills name/email/phone. Or type a new person manually.
- Fields: name (required), email, mobile phone, people 1–4, other names, note.
- **Contact requirements are not enforced for admins:** if the sign-up requires email/phone and it's missing, show a warning but allow saving (spec §3).
- **Capacity:** if it would exceed the spot's (or overall) limit, warn — "This puts Room Setup over its limit (5 of 4). Add anyway?" — and allow on confirm (admins are the organizers).
- **Duplicates:** same email already on the same spot → refuse with a clear message; same name on the same spot → soft warning with "Add anyway".
- **"Email a confirmation to the volunteer"** checkbox, ticked by default when the volunteer has an email on file (unticked and disabled otherwise). Sends the normal confirmation email (all their spots + manage link). Never sends coordinator alerts.

### B3. Edit / remove (admin)
- **Edit** a registration: spot (move), people, other names, note, name; and the volunteer's email/phone (directory record — refused with a clear message if the email belongs to another volunteer). Same capacity warn-and-confirm and duplicate rules as B2. No emails, no alerts.
- **Remove** with a confirmation dialog. No emails, no alerts (the admin contacts the person directly).

### B4. Send reminder
Button on the event's sign-up admin page; shows "Last sent: …" from `signups.reminder_sent_at`.
- Dialog: "Send a reminder to N volunteers? (M have no email address)", optional **message** box, the `RESEND_DAILY_LIMIT` warning when N exceeds it.
- One email per person (volunteer record email): event details, **all their spots** (date/time, people), volunteer instructions, the admin's message if any, the manage link ("Can't make it anymore? Change or cancel") and the sign-up page link. Same shared layout/Outlook handling as the other emails.
- Writes `reminder_sent_at`. Implement the sending as one reusable server function (e.g. `sendSignupReminders(signupId, { message })`) so a future scheduler can call it.
- Report to the admin: sent / failed (which addresses).

### B5. Send report
Button + "Last sent: …" from `signups.report_sent_at`. Dialog (spec §8):
- Checkbox per coordinator in the **global** list (name + email), pre-ticked from this sign-up's ticked set; changing ticks here **saves** to the sign-up (same data as the setup screen).
- **"+ Add recipient"** (name + email): adds to the global list and ticks it (existing email → just tick it).
- **Hide** (instead of a red ✕) next to each: hides the coordinator per B9 (same confirmation about upcoming sign-ups). No delete in this dialog.
- **Send to N recipients** → one email (or one per recipient — your call, but each recipient sees only their own address): event details (title, date/time, place), then per spot: spot name/date/time, count, and a table — name, people, other names, email, phone, note ("—" for blanks); event totals. **CSV attachment** with the same rows (one row per registration; columns: spot, spot date/time, name, people, other names, email, phone, note, source, signed up at), UTF-8 with BOM so Excel opens it correctly, file name like `signup-<event-slug>-<date>.csv`.
- Writes `report_sent_at`. Reply-To: council address.

### B6. Email history (per event)
A small collapsible "Emails sent" list on the event's sign-up admin page from `email_log` for this sign-up: date/time, type, recipient, status (sent / failed / skipped) with the error on failures. Read-only, most recent first, last ~50.

### B7. Volunteers screen (new admin sidebar item "Volunteers")
- Searchable list of the whole directory (name, email, phone), with: number of sign-ups, last sign-up date, and a **Hidden** checkbox at the end of each row. Hidden rows are greyed out; a "Show hidden" filter (off by default) controls whether they appear.
- **Hidden volunteers don't appear in the admin "Add volunteer" search** (B2). They're never deleted from history; if they sign up again (public or admin), they become visible again automatically.
- Row → detail view: edit name / email / mobile phone (email refused if it belongs to another volunteer), and the list of their sign-ups (event, date, spot, people), each linking to that event's sign-up admin page.
- **Delete** only for volunteers with **no** sign-ups at all (e.g. a typo record), with confirmation. Otherwise only Hidden.

### B8. Sign-ups overview (new admin sidebar item "Sign-ups")
- Upcoming events with a built-in sign-up, soonest first; "Show past" toggle.
- Per event: date, title, total people (`counts.ts`), sign-up deadline (and whether it's passed), number of ticked coordinators (warning if none), and per spot a compact "Room Setup 3/5 · Cleanup full · Entrée 2" line — spots still needing people visually highlighted, full spots marked.
- Each event links to its sign-up admin page.

### B9. Coordinators screen (new admin sidebar item "Coordinators")
- List of the global coordinator list: name, email, number of sign-ups they're ticked on (upcoming / total), **Hidden** checkbox (greyed row, "Show hidden" filter, off by default).
- Add, edit name/email (email must stay unique, case-insensitive).
- **Hidden** coordinators don't appear in the sign-up setup screen or the report dialog, aren't copied with sign-ups, and receive no alerts/reports. Hiding someone ticked on upcoming sign-ups asks: "{name} is ticked on N upcoming sign-ups — hiding removes them from those." and unticks them on confirm.
- **Delete** only for coordinators **never ticked on any sign-up** (e.g. added by mistake), with confirmation. Otherwise only Hidden — the database refuses the delete anyway (restrict FK); show that refusal as a plain message if it ever happens.

---

## Verify (non-obvious only — I'll click through myself)
- `npm run build` / `tsc` clean.
- Admin add: directory match by email updates the record; phone match only with same name; new person otherwise; registration keeps its typed `full_name`.
- Capacity: over-limit add requires the confirm and then succeeds; without confirm it's refused server-side; concurrent public sign-up for the last place vs. an admin add without override → no overbooking.
- Admin edit/remove never sends alerts; admin add sends the confirmation only when ticked.
- Changing a volunteer's email to one owned by another volunteer → refused.
- Reminder: one email per person listing all their spots; `reminder_sent_at` set; failures listed.
- Report: ticks saved; "+ Add recipient" with an existing email doesn't duplicate; Hide works as in B9; CSV opens in Excel with correct accents/columns (test with a name containing an accent, e.g. "José").
- Hidden volunteer: absent from the add-volunteer search; a new public sign-up with their email makes them visible again. Volunteer delete is refused when they have sign-ups.
- Hidden coordinator: absent from setup/report lists, unticked from upcoming sign-ups on confirm, not copied by `copy_signup`, receives no alert (test with a cancellation). Deleting a coordinator ticked on a past sign-up is refused by the database; deleting an event still removes its ticks.
- Sign-ups overview counts match each event's own page.
- Non-admin sessions can't call any of the new functions or server actions.
- Remove test rows afterwards.

Build, verify locally, stop for review. Do NOT commit.
