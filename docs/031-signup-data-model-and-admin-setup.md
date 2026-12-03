# kofcwebsite — Volunteer sign-up, step 1: data model + admin sign-up setup

**Model: Opus.** First of several prompts replacing SignUp.com with a built-in volunteer sign-up system.

Read `docs/SPEC-volunteer-signup.md` first — it's the source of truth for the whole feature. This prompt covers build step 1 only: database + admin setup. **Out of scope here:** public sign-up page, registration/capacity logic, any email, the admin registrations list. Don't build those.

Explore the existing code before changing it: the events admin (list, edit, duplicate), Generate Calendar, the existing RLS/admin-auth pattern, the timezone/date helpers used by the events editor, and where the repo keeps SQL migrations and generated DB types.

---

## Part A — Migration (stop after this part)

**Before writing the migration, ask me to paste the current `events` table definition from Supabase** — the copy you'd find in the repo may be out of date.

Write one migration SQL file, following the repo's existing convention for SQL files. Then **stop and tell me to run it in the Supabase SQL Editor**. Continue to Part B only after I confirm it ran.

### `events` — add sign-up mode
- `signup_mode text not null default 'none'`, check in (`'none'`, `'external'`, `'internal'`).
- Backfill: `'external'` where `signup_url` is not null.
- Check constraint: `signup_url` is not null **if and only if** `signup_mode = 'external'`.

### New tables
- **`signups`** — one per event: `event_id` unique, FK → events **on delete cascade**; `description text`; `capacity int` (nullable = no limit, > 0; the overall limit, only meaningful when the sign-up has no spots); `reminder_sent_at timestamptz`; `report_sent_at timestamptz`; `created_at`, `updated_at` (reuse the existing `set_updated_at` trigger function).
- **`signup_spots`** — `signup_id` FK cascade; `name text` (nullable); `starts_at timestamptz` (nullable); `ends_at timestamptz` (nullable); `capacity int` (nullable = no limit, > 0); `sort_order int`; timestamps. Checks: `name` or `starts_at` is not null (empty/whitespace name counts as null — trim on save); `ends_at` only when `starts_at` is set, and `ends_at > starts_at`. Add `unique (id, signup_id)` so registrations can reference both.
- **`volunteers`** — `full_name text not null`; `email text` (nullable); `phone text` (nullable); timestamps. Unique index on `lower(email)` where email is not null.
- **`signup_registrations`** — created now so constraints are settled; nothing writes to it in this step. `signup_id` FK cascade; `spot_id` (nullable — null when the sign-up has no spots); composite FK `(spot_id, signup_id)` → `signup_spots(id, signup_id)` **on delete restrict** (prevents a registration pointing at another event's spot, and blocks deleting a spot that has volunteers); `volunteer_id` FK → volunteers (restrict); `places int not null default 1` check 1–4; `other_names text`; `edit_token_hash text` (nullable); `source text` check in (`'public'`, `'admin'`); timestamps. No uniqueness on (signup, volunteer) — an admin may put the same person in two spots.
- **`coordinators`** — `full_name text not null`; `email text not null`, unique on `lower(email)`; `created_at`.
- **`signup_coordinators`** — `(signup_id, coordinator_id)` primary key, both FKs cascade.

### Security
- RLS enabled on every new table. **No anon policies at all** — volunteer and coordinator contact details must never be readable with the public key. Admin access follows the exact pattern already used for the events/officers admin.
- The public page (next step) will read through server-side code, not anon SELECT.
- Regenerate/update the TypeScript DB types if the repo has them.

---

## Part B — Admin UI (after I confirm the migration ran)

### Event edit screen
- New **Sign-up** field: None / External link / Built-in sign-up.
  - External → shows the existing sign-up URL field (required).
  - Built-in → shows a short summary ("3 spots · 2 coordinators" or "No spots · limit 40") and a **"Set up sign-up →"** button. Choosing Built-in for the first time creates the `signups` row.
  - Switching to Built-in clears `signup_url` (the DB constraint requires it).
- Switching **away** from Built-in is blocked while the sign-up has registrations (clear message). With none, keep the `signups` row (dormant) so switching back restores it.
- Events list: small indicator of the sign-up mode per event (keep it subtle).

### Sign-up screen (`/admin/events/[id]/signup`, or match the existing route style)
Same shell and form patterns as the rest of the admin. Built for non-technical admins: plain labels, nothing clever.

1. **Description** — textarea.
2. **Spots** — optional. Each row: name, date, start time, end time (optional, only enabled when a date/time is set), capacity (blank = no limit), delete, move up/down (no drag-and-drop). "+ Add spot" pre-fills the date with the event's date. Validation mirrors the DB checks, with friendly messages. Deleting a spot that has registrations: show the DB refusal as a clear message.
3. **Overall limit** — shown only when there are no spots: "Maximum people (blank = no limit)". If spots get added, hide it and save it as null.
4. **Coordinators** — checkbox per coordinator in the global list (name + email), plus "+ Add coordinator" (name + email; adds to the global list and ticks it). No delete here — that comes with the report dialog in a later step.
5. **Copy sign-up from…** — dropdown of other events with a built-in sign-up, most recent first, labelled with title + date. Only available while this sign-up has **no registrations**. With a confirmation dialog, it replaces this sign-up's description, spots, overall limit and coordinator ticks. It never copies registrations.

All date/time inputs and display are America/New_York, reusing the events editor's existing helpers — don't add a second timezone approach.

### Shared copy function (used by all three entry points)
One server-side function, e.g. `copySignup(sourceEventId, targetEventId)`, used by the copy-from dropdown, Duplicate event and Generate Calendar:
- Copies description, overall limit, spots (name, capacity, order, times), coordinator ticks. Never registrations, never the sent-at timestamps.
- **Date shift, wall-clock based:** each spot keeps the same number of calendar days before/after its event's local date, and the same local time of day. Do NOT add a raw millisecond offset — across a daylight-saving change that turns 7:30 AM into 6:30 or 8:30 AM. Same for `ends_at`.
- Writes all-or-nothing (a DB function, or equivalent): no half-copied sign-ups on failure.

### Duplicate event (existing feature)
- If the source event has a built-in sign-up, the duplicate dialog/flow shows **"Also copy sign-up"**, default **unchecked**.
  - Checked → new event is `internal` and gets a copy via `copySignup`.
  - Unchecked → new event's mode is `none`.
- External links are **never** carried over: today's duplicate leaves `signup_url` (and `signup_deadline`) blank, and that stays. A duplicated external-link event gets mode `none`. If the current code actually does copy `signup_url`, tell me rather than changing it silently.

### Generate Calendar (existing feature)
- New **"Include sign-ups"** checkbox, default **unchecked**.
  - Checked → each generated event whose source has a built-in sign-up gets `internal` + a copy via `copySignup`.
  - Unchecked → those events get mode `none`.
- External links are not carried over: generated events never get a `signup_url`, so their mode is `none` unless a built-in sign-up is copied. If the current code does copy `signup_url`, tell me rather than changing it silently. Everything else in the tool keeps its existing behavior. Report sign-up copy failures in the tool's existing results/conflict reporting, don't swallow them.

---

## Verify (non-obvious only — I'll click through the UI myself)
- `npm run build` / `tsc` / lint clean.
- **DST shift:** copy a sign-up whose spots are in summer (EDT) to an event in winter (EST) and back. Local times must stay identical (7:30 AM stays 7:30 AM), including a spot on the day before the event.
- **RLS:** using the anon key, SELECT on every new table returns nothing (or is denied).
- **Constraints:** confirm in SQL that a registration can't reference a spot belonging to a different sign-up, and that deleting a spot with a registration is refused. Remove any test rows afterwards.
- **Backfill:** number of `external` events equals the number of events with a non-null `signup_url`.
- **Atomic copy:** force a failure partway through a copy and show that nothing partial is left.

Build, verify locally, stop for review. Do NOT commit.
