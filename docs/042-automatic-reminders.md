# kofcwebsite — Volunteer sign-up: automatic reminders (042)

**Model: Opus** (fresh session). Replace `docs/SPEC-volunteer-signup.md` with the attached **v1.19** first (see §7 "Automatic reminders"). Builds on 034 (`sendSignupReminders`, Send report, `email_log`).

## What it does
Every morning a Vercel Cron job runs. For each built-in sign-up with **automatic reminders on** that has at least one spot **tomorrow** (America/New_York calendar day):
1. **Volunteers:** everyone with an email who is booked on a spot tomorrow gets the **existing reminder email** (same template as the Send reminder button: all their spots for the event, manage link, etc.). The admin-message box is filled with a fixed text: **"One of your sign-ups for this event is coming up tomorrow."** (don't name the spot — the text is the same for everyone).
   - **Skipped** if an admin sent a manual reminder for this sign-up **yesterday or today** (Eastern calendar days, from `reminder_sent_at`).
2. **Coordinators:** the **existing report email** (HTML + CSV) to the ticked, non-hidden coordinators — sent **even if nobody is signed up** for tomorrow's spots and even if the volunteer reminders were skipped (an empty spot tomorrow is exactly what organizers need to know). Add one intro line at the top: "Sent automatically — spots coming up tomorrow, {Saturday, February 28}." Updates `report_sent_at` as now. No ticked coordinators → no report.

"Tomorrow's spots": spots whose start date (Eastern) is tomorrow; a spot with no date counts as the event's date; a sign-up with no spots counts as the event's date. Late sign-ups (after that morning's run) get no reminder.

## Part A — Migration (stop for me to run it)
- `signups.auto_reminder boolean not null default true` (existing sign-ups become on). `copy_signup` (and so Duplicate / Generate Calendar / Copy from) copies the source's value.
- A small run-log table so a duplicate cron call can't send twice, e.g. `signup_auto_runs (signup_id fk cascade, run_date date, reminders_sent int, reminders_skipped_manual boolean, report_sent boolean, created_at, primary key (signup_id, run_date))`. The job **claims** a sign-up for the day by inserting this row first (`on conflict do nothing` → already handled → skip), then sends. RLS like the other sign-up tables (admin read; written only server-side).
- The automatic run **must not** write `reminder_sent_at` (that stays "last manual reminder", otherwise Saturday's automatic run would suppress Sunday's).
- Update TypeScript types.

## Part B — Code (after I confirm)
1. **Cron endpoint** `/api/cron/reminders` (route handler, Node runtime, never cached):
   - Rejects any request without `Authorization: Bearer ${CRON_SECRET}` (Vercel sends this automatically when the `CRON_SECRET` env var exists). Fail closed if the env var is missing.
   - Computes "tomorrow" in America/New_York from the current time (reuse the existing timezone helpers).
   - For testing only, accepts `?date=YYYY-MM-DD` (treat that as "tomorrow") and `?dryRun=1` (report what would be sent, send nothing, write nothing) — both still require the secret.
   - Reuses `sendSignupReminders` (extend it to take a recipient filter = volunteers booked tomorrow, and the fixed message) and the existing report sender (extend with the optional intro line). Don't duplicate templates.
   - Processes sign-ups independently (one failing doesn't stop the others) and returns/logs a JSON summary per sign-up: reminders sent, skipped (manual), report sent.
   - Use Resend's batch send if `sendSignupReminders` doesn't already; email failures are logged in `email_log` as now — no retry logic, no daily-limit handling.
2. **`vercel.json`**: `{ "crons": [{ "path": "/api/cron/reminders", "schedule": "30 12 * * *" }] }` — 12:30 UTC = 7:30 AM EST / 8:30 AM EDT (Hobby plan: fires within that hour; production deployments only).
3. **Admin sign-up setup screen**: checkbox **"Send automatic reminders"** with helper text "The morning before each spot, volunteers booked that day get a reminder and the coordinators get the report." Default on.
4. **Event sign-up admin page** (next to the Send reminder / Send report "Last sent" lines): **"Last automatic run: {date} — N reminders, report sent"** from `signup_auto_runs` (or "skipped — manual reminder sent" when applicable). The "Emails sent" history already shows the emails.
5. Tell me exactly what to set: `CRON_SECRET` (random, ≥ 32 chars) in `.env.local` and in Vercel (type Secret, Production).

## Verify (non-obvious only)
- `npm run build` / `tsc` / lint clean.
- Without / with a wrong secret → 401; nothing sent.
- Test sign-up with `@resend.dev` volunteers, spots on two consecutive days (D1, D2) + one undated spot, two ticked coordinators (`@resend.dev`):
  - `?date=D1&dryRun=1` → lists only volunteers booked on D1 (+ undated spot if the event date is D1), report yes; nothing sent or written.
  - `?date=D1` → reminders + report sent once; calling it again → skipped (run row exists).
  - `?date=D2` the "next day" → D2 volunteers reminded (D1's automatic run didn't suppress it).
  - Manual Send reminder, then `?date=…` for the next day → volunteer reminders skipped, report still sent.
  - A spot tomorrow with nobody signed up → report still sent; no coordinators ticked → no report.
  - `auto_reminder` off → nothing.
  - Copying a sign-up keeps the checkbox value.
- Non-admins can't read `signup_auto_runs`.
- Remove test rows afterwards.

Build, verify locally, stop for review. Do NOT commit.
