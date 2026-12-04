# kofcwebsite — Volunteer Sign-up System: Spec

**Status:** v1.6 — 4 Dec 2026. Source of truth for all build prompts (031+).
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
- **Rescheduling:** when an event's local *date* changes on save and its sign-up has dated spots, the admin is asked "Move the sign-up spots to match?" (Yes/No, listing old → new dates). Yes shifts every dated spot by the same number of days, keeping local times; undated spots unchanged. A time-only change doesn't prompt. If volunteers are signed up, the dialog notes they aren't notified automatically.
- Sign-up with no spots: optional **overall capacity** for the whole event (e.g. restaurant limit of 40).
- Capacity rule (spots and overall): empty field = no limit. When the limit is reached, the spot/event shows "Full".
- Spots can't be added while people are signed up for the event as a whole (no-spot registrations); and a no-spot registration can't exist while the sign-up has spots. Enforced in the admin UI (clear message) and in the database.

### Contact requirements (per sign-up)
- Admin sign-up screen, between instructions and spots: **Email: Optional / Required**, **Mobile phone: Optional / Required**. Default Optional for both on a new sign-up; copied with the sign-up (all three copy paths).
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
- Spots listed with "N of M filled" and the **full names** of volunteers (organizers need to see who joined at a glance; many similar names). Full spots show **"Full"** and can't be selected. No waitlist.
- Join flow: pick spot (if any) → **name (required)**, **email** and **mobile phone** (optional or required per sign-up; labels show "(optional)"/"(required)", required fields get a red asterisk),  **number of places 1–4** (default 1), **other names (optional, shown when places > 1)**, **note or question for the organizers (optional, private)** → save → confirmation screen.
- Minimum path for older volunteers (when contact details are optional): tap Join, type name, save.
- Form errors appear directly above the Sign up button, scrolled into view and focused; field errors under the field.
- Confirmation screen explains: if no email given, they can't edit or cancel themselves later — contact the organizer.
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
- "Lost your link?" form: enter email → link re-sent (generic response either way, so it doesn't reveal who's registered).
- Volunteers can change spot, places, details, note, or cancel **until the event starts** (new sign-ups close earlier, at the deadline).

## 7. Email

- Sent from an **Office 365 shared mailbox** via **Microsoft Graph API (OAuth, client credentials)** — not SMTP basic auth (Microsoft disables it by default end of Dec 2026, removal in 2027).
- Entra app registration with `Mail.Send`, restricted to that one mailbox. Tenant ID / client ID / secret in Vercel env vars. Secret expires (≤ 24 months) — calendar reminder to renew.
- **No SMS** from the system. Organizers text links from their own phones.
- Emails only go to volunteers who provided an email.

Email types:
| Email | Trigger | To |
|---|---|---|
| Confirmation (+ edit link) | Volunteer signs up | Volunteer |
| Edit link re-send | "Lost your link?" | Volunteer |
| Reminder | Admin "Send reminder" button (scheduler later) | All registered volunteers with email |
| Report (HTML + CSV) | Admin "Send report" | Ticked coordinators |
| Cancellation alert | Volunteer cancels, reduces places, or switches spot (via edit link) | Ticked coordinators |
| Volunteer note alert | Volunteer signs up with a note, or adds/changes the note via edit link | Ticked coordinators |

## 8. Coordinators

- One **global coordinator list** (name + email). No separate settings screen — managed inline in the report dialog.
- Each sign-up has its own **ticked subset** of coordinators, editable on both the sign-up setup screen and the report dialog (same data). Copied with the sign-up.
- Report dialog: checkbox per coordinator · "+ Add recipient" (adds to global list and ticks it) · red ✕ removes from global list with confirmation "removes them for all events".
- If no coordinators are ticked, admin page shows a warning: cancellation and note alerts won't be sent.

## 9. Admin: sign-up management (per event)

- Sign-up setup: mode selector, volunteer instructions, spots (add/edit/delete/reorder, date/time pickers), coordinators, copy-from.
- Registrations list: grouped by spot; add / edit / remove volunteers; each registration's note visible (and editable by admins).
- Adding a volunteer: type-ahead search of the volunteers directory (fills name, email, phone) **or** manual entry.
- Admin changes never trigger cancellation or note alerts.
- **Send reminder**: confirmation dialog "Send reminder to N volunteers? (M have no email)". Records and shows last-sent time. The future scheduler calls the same function and skips events already reminded.
- **Send report**: dialog per §8. Content: event details; per spot: name, places, other names, email, phone, note (blank shown as "—"), totals ("12 of 15 places filled"). HTML body + CSV attachment. Shows last-sent time.

## 10. Coordinator alerts (cancellations and notes)

Fire only on volunteer actions through the edit link, and only when coverage drops:
- registration cancelled
- places reduced (e.g. 3 → 1)
- moved to a different spot (alert names the spot that lost coverage)

Not for new sign-ups (without a note) or admin edits. Content: what changed + updated count ("Setup crew: now 3 of 5").

**Note alerts:** when a volunteer signs up with a note, or adds/changes their note via the edit link, ticked coordinators get the note with the volunteer's name, spot and contact details (so they can answer). If one edit both drops coverage and changes the note, send a single combined alert.

## 11. Volunteers directory

- One record per person. Every registration (public or admin) creates or updates it.
- Matching: by email if given (one person per email); else by phone **only when the name also matches** (normalized); else a new record (duplicates accepted for name-only sign-ups).
- Latest details win in the directory (new phone/name updates the record).
- **Each registration stores its own `full_name`** as typed at sign-up. Everything that shows who signed up (public list, duplicate-name check, admin list, reports) uses the registration's name, so later directory updates never rename earlier sign-ups.
- Seeded once from SignUp.com participant exports via a one-time SQL import (merge by email). No permanent import button.

## 12. Security

- Volunteer emails/phones never readable by the public (no anon SELECT on registrations/volunteers; public page gets names + counts via a server-side query).
- All public writes go through server actions.
- Capacity enforced atomically in the database (two people can't take the last place at the same time).
- Edit tokens random and stored hashed.

## 13. Out of scope (v1)

Waitlist · SMS · volunteer accounts · CAPTCHA · reusable spot templates · permanent CSV import · check-in · automatic reminders (next phase, reuses Send reminder).

## 14. Build plan (one Claude Code prompt each)

1. **Data model + admin sign-up setup** (prompt 031, Opus) — done. **031b polish** (Sonnet): items from manual testing + `instructions` rename + registration `note` column + reschedule prompt.
   Original scope: — tables, RLS; event mode selector; sign-up screen (spots, coordinators ticking, copy-from with date shift); "Also copy sign-up" on duplicate; "Include sign-ups" on Generate Calendar. No public page, no email.
2. **Public sign-up page** (032, Sonnet) — atomic capacity function, mobile flow, deadline checks, honeypot + rate limit, duplicate-email check; calendar "Sign up" button routes by mode.
3. **Email + self-service** (033, Opus) — Graph mail module, confirmation email, edit link, lost-link form, edit/cancel page, cancellation + note alerts.
4. **Admin volunteer tools** (034, Sonnet) — registrations list, add/edit/remove with directory search, Send reminder, Send report dialog (coordinator management, CSV).
5. **One-time import** (035, SQL prepared in chat, no Claude Code) — from SignUp.com exports (any time after 1).
6. *(Later)* Scheduled reminders.

## 15. Prerequisites (owner: Corrado)

- Before slice 1: current `events` table schema if changed.
- Before slice 3: create the shared mailbox + Entra app registration (step-by-step instructions to be provided); confirm tenant admin access.
- Now: check how Supabase sends admin magic-link emails. If via Office 365 SMTP with password, it may break at end of Dec 2026 — re-enable SMTP AUTH in the tenant short-term, plan an alternative.
- For slice 5: SignUp.com participant CSV exports.

**After the sign-up feature is complete (after 034) — security follow-up:**
- [ ] **Rotate the Supabase service role key** (it was exposed in a chat screenshot, 3 Dec 2026). Move to Supabase's new key types: create a secret key (`sb_secret_…`) + use the publishable key (`sb_publishable_…`), replace `SUPABASE_SERVICE_ROLE_KEY` and the public anon-key env var in `.env.local` and Vercel (save the secret one as Vercel type **Secret** — the current one is stored as readable Config), have Claude Code confirm the code works with the new keys, redeploy and test site + admin, then **disable the legacy JWT keys** in Supabase.

## 16. Open questions

1. ~~Spot end time~~ — resolved: optional end time (see §3).
2. ~~Overall capacity without spots~~ — resolved: optional, empty = no limit (see §3).

No open questions remain.
