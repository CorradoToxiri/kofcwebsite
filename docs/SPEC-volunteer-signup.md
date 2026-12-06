# kofcwebsite — Volunteer Sign-up System: Spec

**Status:** v1.19 — 6 Dec 2026. Build steps 1–5 complete (incl. imports and 041 date groups); step 6 automatic reminders specified (042); security follow-up done for the site. Source of truth for all build prompts (031+).
**Goal:** Replace SignUp.com for council volunteer events with a built-in, mobile-first sign-up system on kofc6033.org.
**Principle:** A subset of SignUp.com, not a clone. Simplest possible flow for volunteers (many are older and on phones); admin work stays in the existing admin portal.

---

## 1. Concepts & terms

- **Event** — existing calendar event (`events` table). Unchanged in role.
- **Sign-up** — optional, attached to one event. Holds volunteer instructions, spots, coordinator selection.
- **Volunteer instructions** — sign-up-specific text only (e.g. "It's a potluck — tell us what you'll bring"). Not the event description: the public sign-up page shows the event's own details and description automatically above it. DB column `instructions` (renamed from `description`).
- **Spot** — optional subdivision of a sign-up (a role, an item to bring, a time shift). Called "spots" everywhere in UI and code (not "slots").
- **Volunteer** — a person in the volunteers directory.
- **Registration** — one volunteer's sign-up to an event (or to one spot), covering 1–4 places, with an optional private note.
- **Counting rule** — everywhere counts are shown (spot "N of M filled", event summary, delete warnings, reports, capacity checks) they count **places**, not registrations.
- **Coordinator** — an email recipient for reports and cancellation alerts. One global list; each sign-up ticks a subset.

## 2. Event sign-up modes

Each event has exactly one of:
- **None**
- **External link** — the existing `signup_url` (SignUp.com, or a form run by another group)
- **Built-in sign-up** — the new system

Admin event screen: a selector None / External link / Built-in. Mutually exclusive (enforced in DB, not only UI).

Public calendar/home pages look identical in both cases — same "Sign up" button, and both open in a **new tab**: external → the URL; built-in → `/volunteer/<slug>`.

Migration is gradual: events move from SignUp.com to built-in one at a time.

## 3. Spots

- Optional. **No spots** → volunteers sign up to the event as a whole (e.g. Christmas party at a restaurant).
- Each spot has: **name** (optional, e.g. "Bring one entrée"), **date/time** (optional, date + time picker, e.g. 12/5/26 9:00 AM), **end time** (optional, only when a date/time is set, e.g. 9:00–11:00 AM shifts), **capacity** (number, or unlimited). At least one of name or date/time is required. End times shift together with start times when copying.
- Examples: name only ("Bring one entrée"), date/time only (12/5/26 9:00 AM), both ("Room setup" — 12/6/26 7:30 AM).
- Display order (admin and public): by date/time first; spots with the same date/time, and undated spots (listed after dated ones), keep the admin's arrow order. Arrows stay active on all spots.
- A spot with registrations can't be deleted (admin must move/remove the volunteers first).
- An event's mode can't be switched away from Built-in while it has registrations.
- **Rescheduling:** when an event's local *date* changes on save and its sign-up has dated spots, the admin is asked "Move the sign-up spots to match?" (Yes/No, listing old → new dates). Yes shifts every dated spot by the same number of days, keeping local times; undated spots unchanged. A time-only change doesn't prompt to move spots. If volunteers are signed up, any date or time change offers "Email the N volunteers about the new date/time" (ticked by default, optional message) — see §7 "Event rescheduled".
- Sign-up with no spots: optional **overall capacity** for the whole event (e.g. restaurant limit of 40).
- Capacity rule (spots and overall): empty field = no limit. When the limit is reached, the spot/event shows "Full".
- Spots can't be added while people are signed up for the event as a whole (no-spot registrations); and a no-spot registration can't exist while the sign-up has spots. Enforced in the admin UI (clear message) and in the database.

### Contact requirements (per sign-up)
- Admin sign-up screen, between instructions and spots: **Email: Optional / Required**, **Mobile phone: Optional / Required**. Default **Required** for both on a new sign-up (changed 4 Dec 2026, prompt 033c; DB column defaults `true`); copies keep the source's values (all three copy paths).
- Applies to **volunteers on the public form** only, checked in the form and again server-side. The `volunteers.email` / `phone` columns stay nullable.
- Admin-entered registrations may lack required details (warning, but allowed). Changing the setting doesn't affect existing registrations. Self-service editing (033) can't remove a required field.

## 4. Copying sign-ups

Copying never includes registrations (volunteers). It copies: volunteer instructions, spots (names, date/times, capacities), coordinator selection.

**Date shifting:** spot date/times keep their relationship to the event in local (America/New_York) wall-clock terms: same number of calendar days before/after the event date, same local time of day (e.g. last year's "Room setup 7:30 AM the day before" lands 7:30 AM the day before this year's event, even across a daylight-saving change).

Three entry points:
1. **"Copy sign-up from…"** on the admin sign-up screen — pick any event with a built-in sign-up.
2. **Duplicate event** (existing feature) — if the source has a built-in sign-up, the dialog shows **"Also copy sign-up"**, default unchecked.
3. **Generate Calendar** (yearly batch tool) — new **"Include sign-ups"** checkbox, default unchecked.

Typical workflow: build the year's calendar in batch (no sign-ups), then add sign-ups a few weeks before each event, usually by copying last year's.

## 5. Public sign-up page (mobile-first)

Very easy, uncluttered on a phone; reached from an SMS link or the calendar's "Sign up" button (new tab).

- **Own simplified layout:** slim top bar (council logo + name) with a **Close** button (tries to close the tab; if the browser refuses — e.g. opened from a text — goes to the site calendar), the sign-up content, one-line footer with the council email. No site header/nav/footer.

- Header: the event's own details — title, date/time, place, event description — then the volunteer instructions (if any).
- Spots grouped under **date headers** ("Saturday, February 28"; shown even for a single date; spots without a date go under no header), in `spotOrder.ts` order. Compact card: spot name, then time only + count with the **Join** button on the right (041). Emails, manage page and admin screens keep date + time per spot.
- Spots listed with "N of M filled" and the **full names** of volunteers (organizers need to see who joined at a glance; many similar names). Full spots show **"Full"** and can't be selected. No waitlist.
- Join flow: pick spot (if any) → **name (required)**, **email** and **mobile phone** (optional or required per sign-up; labels show "(optional)"/"(required)", required fields get a red asterisk),  **number of places 1–4** (default 1), **other names (optional, shown when places > 1)**, **note or question for the organizers (optional, private)** → save → confirmation screen.
- Minimum path for older volunteers (only when the sign-up sets contact details to optional): tap Join, type name, save.
- Form errors appear directly above the Sign up button, scrolled into view and focused; field errors under the field.
- Confirmation screen: email typed → "We've emailed a confirmation to {email}…"; no email typed → "If we have an email address on file for you, we'll send a confirmation there." Both add "If you don't see the email within a few minutes, please check your junk or spam folder."
- A volunteer may sign up for **several spots** of the same event.
- **Duplicates, per spot** (or per event when there are no spots):
  - same email (case-insensitive) on the same spot → refused ("You're already signed up for this spot with this email"); 033 adds a re-send of the edit link.
  - same name (case/space-insensitive) on the same spot → soft warning: "Someone named Joe Smith is already signed up for this spot. If that's you, you're all set." Buttons **Back** / **Sign up anyway**.
  - same phone → allowed, no warning.
- Sign-ups close at the event's `signup_deadline`; if empty, at event start.
- Spam protection: honeypot field + rate limiting. No CAPTCHA.
- Notice that names appear publicly on the sign-up page (in confirmation email and on the form).
- Notes are **never** shown publicly — only to admins and coordinators.

## 6. Volunteer self-service (edit / cancel)

- Only possible when an email was given.
- **One edit link per person per event** (not per spot): it opens a page listing all of that person's registrations for the event (matched via their volunteer record/email), where each can be changed or cancelled. Tokens are random, stored hashed, tied to (sign-up, volunteer) — not to a single registration (033 replaces `signup_registrations.edit_token_hash` with this). Every confirmation email carries a working link; earlier links stay valid. Each confirmation email summarizes **all** of the person's spots for that event. No volunteer accounts — Supabase Auth stays admin-only.
- **Manage page** (`/volunteer/manage?t=…`): event header + all of that person's registrations for the event. Per registration: change spot (capacity + duplicate rules apply), places, other names, note, name; cancel (with confirmation). Contact: phone editable (can't be cleared when required); email shown but not editable (to change it: contact the organizer). Link to sign up for another spot (opens the public page with the join form pre-filled — name, email, phone — via the token). Read-only after the event starts. `noindex`, `Referrer-Policy: no-referrer` (the token is in the URL).
- After any change on the manage page, the volunteer gets an "Your sign-up was updated" email with the current summary.
- "Lost your link?" form: enter email → link re-sent (generic response either way, so it doesn't reveal who's registered). Rate-limited per IP and per email.
- Volunteers can change spot, places, details, note, or cancel **until the event starts** (new sign-ups close earlier, at the deadline).

## 7. Email

- Sent through **Resend** (resend.com) from the council's own domain: sender `Knights of Columbus Council 6033 <volunteer@mail.kofc6033.org>`, **Reply-To** `kofc6033@churchofpresentation.org` (replies land in the council inbox). Domain `mail.kofc6033.org` verified (DKIM/SPF via Vercel DNS, DMARC `p=none`). Office 365 / Microsoft Graph dropped (no tenant admin access).
- Env vars: `RESEND_API_KEY` (sending-only key restricted to mail.kofc6033.org; Vercel type Secret), `MAIL_FROM`, `MAIL_REPLY_TO`, `RESEND_DAILY_LIMIT` (plan's daily limit for the admin warning; default 100, `none` = no daily limit).
- Free plan: 3,000 emails/month, **100/day** — mind large reminders; Pro plan if ever needed. `RESEND_DAILY_LIMIT` only drives a **warning** in the admin notice dialogs; it never blocks a send (Resend itself rejects over-quota sends, logged as failed).
- Templates live in the website code (not in Resend). HTML + plain-text versions; times in America/New_York.
- Reliability: idempotency key per email; retry on network/429/5xx with backoff; a failed email never fails the sign-up/edit itself (logged instead). Every send logged (type, recipient, related sign-up/registration, Resend ID, status/error) in an admin-readable `email_log`.
- Admin "Send test email to me" button for troubleshooting.
- Rendering: one shared layout; tables + `[if mso]`/VML fallbacks so desktop Outlook matches Gmail/iPhone; logo as PNG at an absolute public URL; Apple data-detector reset. Coordinator alerts show the event title only (no date/location), all spot info, and a "Volunteer contact info" section.
- Events are not "cancelled" as a state: cancelling = deleting the event, with the email notice above.
- **No SMS** from the system. Organizers text links from their own phones.
- Emails go to the **volunteer record's email** whenever there is one, however the sign-up was made (incl. a no-email sign-up matched by phone + name, or someone signing up a friend). Confirmation wording covers sign-ups made on someone's behalf ("You — or someone on your behalf — signed up for …") so the owner can cancel via their manage link.
- The public confirmation screen never reveals whether an email is on file: for sign-ups made without typing an email it says "If we have an email address on file for you, we'll send a confirmation there."
- Supabase admin-login emails (login code, password reset) go via **Resend SMTP** (second restricted key, `smtp.resend.com:465`, user `resend`, sender `noreply@mail.kofc6033.org`) — switched 4 Dec 2026.

Email types:
| Email | Trigger | To |
|---|---|---|
| Confirmation (+ edit link) | Volunteer signs up | Volunteer |
| Edit link re-send | "Lost your link?" | Volunteer |
| Reminder | Admin "Send reminder" button | All registered volunteers with email |
| Automatic reminder | Daily cron, the morning before a spot (see below) | Volunteers with email booked on tomorrow's spots |
| Automatic report | Same run, whenever the sign-up has a spot tomorrow (even with nobody signed up) | Ticked coordinators |
| Report (HTML + CSV) | Admin "Send report" | Ticked coordinators |
| Cancellation alert | Volunteer cancels, reduces places, or switches spot (via edit link) | Ticked coordinators |
| Volunteer note alert ("You have a message from …") | Volunteer signs up with a note, or adds/changes the note via edit link | Ticked coordinators |
| Event cancelled | Admin deletes an event with registrations and keeps "Email the volunteers" ticked (optional admin message) — sent before deletion | Each volunteer with an email on file (one email per person, all their spots) |
| Event rescheduled | Admin changes the event's date or time with registrations and keeps "Email the volunteers" ticked (optional message) — sent after spots move | Each volunteer with an email on file (their spots with new date/times + manage link) |

### Automatic reminders (042)
- **Vercel Cron**, daily `30 12 * * *` UTC (7:30 AM EST / 8:30 AM EDT; Hobby plan fires within the hour), calls `/api/cron/reminders`, protected by `CRON_SECRET` (Vercel env, type Secret).
- Per sign-up with **"Send automatic reminders"** on (`signups.auto_reminder`, default on, copied with the sign-up) and at least one spot **tomorrow** (Eastern calendar day; undated spot or no-spot sign-up = event date):
  - volunteers with an email booked on tomorrow's spots get the existing reminder email (all their spots), message box: "One of your sign-ups for this event is coming up tomorrow." **Skipped** if a manual reminder was sent for this sign-up yesterday or today (Eastern) — lets the admin replace it with an earlier manual one;
  - ticked coordinators get the existing report (HTML + CSV) with an intro line "Sent automatically — spots coming up tomorrow, {date}", even if nobody is signed up and even if the volunteer reminders were skipped.
- Late sign-ups (after that morning's run) get no reminder. No retry or daily-limit handling (Resend alerts cover quota).
- One run row per sign-up per day (`signup_auto_runs`) claimed before sending → no duplicates. The automatic run never writes `reminder_sent_at` (= last manual reminder); it does update `report_sent_at`.

## 8. Coordinators

- One **global coordinator list** (name + email), managed on the **Coordinators** admin screen and inline in the report dialog.
- Each sign-up has its own **ticked subset** of coordinators, editable on both the sign-up setup screen and the report dialog (same data). Copied with the sign-up.
- Report dialog: checkbox per coordinator · "+ Add recipient" (adds to global list and ticks it) · Hide (hidden coordinators leave all lists; no delete here).
- If no coordinators are ticked, admin page shows a warning: cancellation and note alerts won't be sent.

## 9. Admin: sign-up management (per event)

- Sign-up setup: mode selector, volunteer instructions, spots (add/edit/delete/reorder, date/time pickers), coordinators, copy-from.
- Registrations list: grouped by spot; add / edit / remove volunteers; each registration's note visible (and editable by admins).
- Adding a volunteer: type-ahead search of the volunteers directory (fills name, email, phone) **or** manual entry. Contact requirements only warn; capacity limits warn with "Add anyway?" (admin override); same email on the same spot is refused, same name warns. Optional "Email a confirmation to the volunteer" (default on when an email is on file).
- Admin edit (spot, people, other names, note, name, the volunteer's email/phone — email refused if it belongs to another volunteer) and remove: no emails, no alerts.
- Per-event "Emails sent" history from `email_log`.
- Events list shows the people count next to the Sign-up tag.

**Admin sidebar screens (034):**
- **Volunteers** — searchable directory (name, email, phone, # sign-ups, last sign-up), edit contact details, their sign-up history; **Hidden** flag (greyed, hidden from the add-volunteer search; un-hidden automatically when they sign up again). Delete only for records with no sign-ups.
- **Sign-ups** — overview of upcoming built-in sign-ups: date, people, deadline, coordinators ticked, per-spot fill (needs people / full).
- **Coordinators** — the global list: add, edit, **Hidden** flag; delete only if never ticked on any sign-up (FK `signup_coordinators.coordinator_id` is `restrict`, keeping history — changed in 034). The report dialog offers Hide, not delete.
- Admin changes never trigger cancellation or note alerts.
- **Send reminder**: confirmation dialog "Send reminder to N volunteers? (M have no email)", optional admin message, daily-limit warning. One email per person: event details, all their spots, instructions, message, manage link, sign-up page link. Records and shows last-sent time. The future scheduler calls the same function and skips events already reminded.
- **Send report**: dialog per §8. Content: event details; per spot: name, places, other names, email, phone, note (blank shown as "—"), totals ("12 of 15 places filled"). HTML body + CSV attachment. Shows last-sent time.

## 10. Coordinator alerts (cancellations and notes)

Fire only on volunteer actions through the edit link, and only when coverage drops:
- registration cancelled
- places reduced (e.g. 3 → 1)
- moved to a different spot (alert names the spot that lost coverage)

Not for new sign-ups (without a note) or admin edits. Content: what changed + updated count ("Setup crew: now 3 of 5").

**Cancelling with a message:** the manage page's cancel confirmation has an optional "Message for the organizers" box (empty by default). The cancellation alert includes that message ("Message from {name}") and the registration's existing note ("Earlier note"), in one email. The message isn't stored elsewhere — the email/`email_log` is the record.

**Note alerts:** when a volunteer signs up with a note, or adds/changes their note via the edit link, ticked coordinators get the note with the volunteer's name, spot and contact details (so they can answer). If one edit both drops coverage and changes the note, send a single combined alert.

## 11. Volunteers directory

- One record per person. Every registration (public or admin) creates or updates it.
- Matching: by email if given (one person per email); else by phone **only when the name also matches** (normalized); else a new record (duplicates accepted for name-only sign-ups).
- Latest details win in the directory (new phone/name updates the record).
- **Each registration stores its own `full_name`** as typed at sign-up. Everything that shows who signed up (public list, duplicate-name check, admin list, reports) uses the registration's name, so later directory updates never rename earlier sign-ups.
- Seeded once (prompt 035) from the reconciled council master contact list via a one-time SQL import (merge by email). No permanent import button.

## 12. Security

- Volunteer emails/phones never readable by the public (no anon SELECT on registrations/volunteers; public page gets names + counts via a server-side query).
- All public writes go through server actions.
- Capacity enforced atomically in the database (two people can't take the last place at the same time).
- Edit tokens random and stored hashed.

## 13. Out of scope (v1)

Waitlist · SMS · volunteer accounts · CAPTCHA · reusable spot templates · permanent CSV import · check-in.

## 14. Build plan (one Claude Code prompt each)

1. **Data model + admin sign-up setup** (prompt 031, Opus) — done. **031b polish** (Sonnet): items from manual testing + `instructions` rename + registration `note` column + reschedule prompt.
   Original scope: — tables, RLS; event mode selector; sign-up screen (spots, coordinators ticking, copy-from with date shift); "Also copy sign-up" on duplicate; "Include sign-ups" on Generate Calendar. No public page, no email.
2. **Public sign-up page** (032 + 032b + 032c, Sonnet) — done. atomic capacity function, mobile flow, deadline checks, honeypot + rate limit, duplicate-email check; calendar "Sign up" button routes by mode.
3. **Email + self-service** (033 + 033b, Opus) — done. Resend mail module, confirmation email, edit link, lost-link form, edit/cancel page, cancellation + note alerts.
4. **Admin volunteer tools** (034 + 034b, Sonnet) — done (incl. Volunteers, Sign-ups, Coordinators screens, Hidden flags, dashboard cards, tab-by-link). registrations list, add/edit/remove with directory search, Send reminder, Send report dialog (coordinator management, CSV).
5. **One-time imports** — done 5 Dec 2026, all idempotent SQL run in the SQL Editor ("Run without RLS" is fine: temp tables).
   - **035** volunteers: 78 from the reconciled council master contact list (Office 365 + ClickSend + council roster), matched by email.
   - **039** coordinators: the 13 council officers (name = nickname/first + last + suffix), matched by email; none ticked on any sign-up.
   - **040** past sign-up structure (spots only, no registrations/volunteers/coordinators) from SignUp.com exports, as templates for "Copy sign-up from…": Presentation Pasta Night 2026 (17 spots: ticket sales "Ticket Sales - 5:00pm Mass" etc. on the three weekends before, new Mass schedule Sat 5pm, Sun 8/10/12/6:30, 1 h, 3 each; setup/servers 20; clean-up 10), Intellectual Disabilities Drive — Stop & Shop and — Uncle G's (10 each: "8:00am Shift" … "4:00pm Shift", 2 each), Knight's Summer BBQ (12: setup, headcount 50, items to bring). Events switched to Built-in, SignUp.com link cleared.
   - **041** public page date groups + compact cards (incl. fix: date groups inherited the site-wide `section` padding).
   - Remaining on SignUp.com: the 12/16/2026 dinner only (stays there; export its sign-ups after the event, then close the account). Other SignUp.com events already exported.
6. **Automatic reminders** (042, Opus) — daily Vercel Cron; see §7 "Automatic reminders".

## 15. Prerequisites (owner: Corrado)

- Before slice 1: current `events` table schema if changed.
- ~~Before slice 3: Office 365 / Entra setup~~ — replaced by Resend (done 4 Dec 2026).
- ~~Switch Supabase auth SMTP to Resend~~ — done 4 Dec 2026 (sender noreply@mail.kofc6033.org via smtp.resend.com).
- ~~For slice 5: SignUp.com participant CSV exports~~ — used for 040 (structure only).

**Admin accounts (decided 4 Dec 2026, prompt 036):** no invite links. To add an admin: create the user in Supabase (Authentication → Users), give them the admin role, then they go to www.kofc6033.org/admin → "Email me a login code instead" → in the admin, "Change password" to set their own. Password reset ("Forgot password?") works via /auth/callback → /admin/set-password; open the email link in the same browser that requested it.

**After the sign-up feature is complete (after 034) — security follow-up:**
- [x] **Supabase keys rotated** (5 Dec 2026, prompt 038): site moved to the new keys (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` = `kofcwebsite_server`, Vercel type Secret); old env vars deleted; legacy JWT-based API keys disabled; legacy HS256 JWT secret revoked (signing keys are ECC P-256). The exposed key no longer works.
- [ ] **CheckingBudget** (separate project, not leaked): move to the new keys before Supabase retires legacy keys in early 2027.

## 16. Open questions

1. ~~Spot end time~~ — resolved: optional end time (see §3).
2. ~~Overall capacity without spots~~ — resolved: optional, empty = no limit (see §3).

No open questions remain.
