# kofcwebsite — Volunteer sign-up, step 3: email + volunteer self-service

**Model: Opus. Fresh session.** Read `docs/SPEC-volunteer-signup.md` (**v1.8** — replace the repo copy first), especially §5, §6, §7, §8, §10, §11, §12. Steps 1–2 (031, 031b, 032, 032b, 032c) are built and committed: tables, admin setup, public page `/volunteer/[slug]`, `register_for_signup`, `get_public_signup`, rate-limit table, `spotOrder.ts`, `counts.ts`, service-role client.

**Email provider is Resend** (not Microsoft Graph — the spec's earlier mentions are superseded). Already set up: domain `mail.kofc6033.org` verified; env vars in `.env.local` and Vercel: `RESEND_API_KEY` (sending-only, restricted to that domain), `MAIL_FROM`, `MAIL_REPLY_TO`.

**In scope:** email module, confirmation emails, per-person manage link + manage page, "Lost your link?", coordinator alerts (coverage drops + notes), email log, admin "Send test email".
**Out of scope:** admin registrations list, Send reminder, Send report (034). Supabase auth SMTP (separate, later).

---

## Part 0 — Prove email works (before anything else)
Install the official `resend` Node SDK. Write the minimal email module (below) and send **one** test email from `MAIL_FROM` with Reply-To `MAIL_REPLY_TO` to me (ask for my address). Tell me the Resend email ID and stop until I confirm it arrived (inbox, not spam) and that Reply goes to the council address. If it fails, report the exact error.

**Quota:** the free plan allows **100 emails/day**. For all automated checks use Resend's test recipients (`delivered@resend.dev`, `bounced@resend.dev`, etc.) — never real addresses — and keep real sends to me to a handful.

---

## Part A — Migration (stop after this part for me to run it)

1. **Per-person manage tokens** (spec §6): new table `signup_manage_tokens` — `id`, `signup_id` (FK cascade), `volunteer_id` (FK cascade), `token_hash` (SHA-256 of a 32-byte random token, base64url; unique), `created_at`, `last_used_at`. Several valid tokens per (sign-up, volunteer) are fine — every email carries a working link. Drop `signup_registrations.edit_token_hash` (never used).
2. **`email_log`** table: type (`confirmation`, `updated`, `manage_link`, `coordinator_alert`, `test`), recipient, `signup_id`/`registration_id` (nullable), Resend email ID, status (`sent`/`failed`), error text, idempotency key, `created_at`. Admin-readable (same `is_admin()` pattern), no anon access.
3. **Service-role-only functions** (same access model as 032 — revoke from public/anon/authenticated):
   - create a manage token for (sign-up, volunteer) → returns the raw token once (store only the hash);
   - resolve a token → sign-up, event, volunteer, and that volunteer's registrations for the event (only safe fields + their own contact details); updates `last_used_at`; nothing for unknown tokens;
   - update a registration via token: change spot, places, other names, note, name — with the **same rules as sign-up**: open until event start, spot belongs to the sign-up, capacity with `FOR UPDATE` locking, per-spot email duplicate rule, places 1–4; returns what changed (for alerts);
   - cancel a registration via token;
   - update the volunteer's phone via token (≥ 10 digits; can't clear it when the sign-up requires phone). Email not editable here.
   - All token functions must verify the registration belongs to the token's (sign-up, volunteer) — never trust an ID from the browser alone.
4. Update TypeScript DB types.

---

## Part B — Code (after I confirm)

### Email module (`src/lib/email/…`, server-only)
- One `sendEmail()` wrapper around the Resend SDK: checks `{ data, error }` (the SDK doesn't throw), retries network/429/5xx with backoff (respect `retry-after`), never retries other 4xx, sends an **idempotency key** per logical email, writes every attempt to `email_log`.
- **An email failure never fails the user action** (sign-up, edit, cancel): the action succeeds, the failure is logged.
- Templates in code: simple, mobile-friendly HTML (council name/logo, plain layout, one clear button) **plus a plain-text version**. Dates/times America/New_York. Links use the production site URL in production and localhost locally (derive properly; no hardcoding).

### Emails to volunteers (spec §7)
Recipient = the **volunteer record's email**, whenever there is one (even if this sign-up didn't type it).
1. **Confirmation** after a public sign-up: event (title, date/time, place), then a summary of **all** of this person's spots for this event (spot, date/time, people, other names), the event's volunteer instructions, and a **"Change or cancel my sign-up"** button (new manage token). Wording covers sign-ups made on someone's behalf: "You — or someone on your behalf — signed up for …".
2. **"Your sign-up was updated"** after any change or cancellation on the manage page: same summary as it now stands (or "You're no longer signed up for …" when nothing is left) + manage link.
3. **Manage link re-send** ("Lost your link?"): summary + link.

All three also include a secondary link to the **public sign-up page** ("View the sign-up page — see who's signed up or join another spot"), below the main "Change or cancel" button.

### Public page changes
- Confirmation screen:
  - email typed → "We've emailed a confirmation to {email}, with a link to change or cancel."
  - no email typed → "If we have an email address on file for you, we'll send a confirmation there." (never reveal whether one exists)
- `already_registered` (same email, same spot) message gets a **"Email me my link"** button that triggers the lost-link send for **the email just typed in the form** (no retyping), with the same rate limits and the generic "we've sent you a link" response.
- A small **"Already signed up? Change or cancel"** link on the public page → lost-link form.

### "Lost your link?" (`/volunteer/[slug]/lost-link` or a view on the page)
- Email field + honeypot. Always the same answer: "If that email is signed up for this event, we've sent you a link."
- Sends only if the volunteer with that email has registrations in this event.
- Rate limits via the existing `public_rate_limits`: per IP (e.g. 5 / 10 min) **and** per email (e.g. 3 / hour), so nobody can flood someone's inbox. Same response either way; no timing tricks needed beyond not awaiting the send before responding.

### Manage page (`/volunteer/manage?t=…`)
Same minimal layout as the public sign-up page (top bar + Close, one-line footer). `noindex`, **`Referrer-Policy: no-referrer`** (the token is in the URL — map links must not leak it).
- Header: event details. Then "Signed up as {name} · {email}".
- One card per registration: spot + date/time, people, other names, note. Actions: **Change** (spot, people, other names, note, name — same field rules/validation as the sign-up form, incl. 032b required-field labels) and **Cancel** (confirmation dialog).
- Contact: phone editable (required rule respected); email displayed, not editable ("To change your email, contact the organizer").
- Link: "Sign up for another spot" → public page.
- After the event starts: read-only, "Changes are closed — please contact the organizer."
- Invalid/unknown token → a friendly "This link isn't valid anymore" with the lost-link form, not a 404.
- Errors placed and focused as per 032b.

### Coordinator alerts (spec §10)
To the sign-up's **ticked coordinators** only; none ticked → nothing sent (logged as skipped is fine).
- **Coverage drops** (only via the manage page): cancellation; places reduced; moved to another spot (alert names the spot that lost coverage). Content: who, what changed, updated count for the affected spot ("Room Setup: now 3 of 5"), volunteer contact details.
- **Notes:** public sign-up with a note, or note added/changed on the manage page → alert with the note, who, spot, contact details (so they can answer).
- One action that both drops coverage and changes the note → **one** combined alert.
- Never for admin actions or for plain new sign-ups without a note.
- Reply-To on alerts = the volunteer's email when present (so a coordinator can answer directly), else `MAIL_REPLY_TO`.

### Admin
- **"Send test email to me"** button (Site Settings or the admin home — wherever fits): sends to the logged-in admin's email, shows success or the error.
- `email_log` doesn't need a screen yet (034 may add one); make sure admins can read it in Supabase.

---

## Verify (non-obvious only — I'll do the real-email and phone checks myself)
- `npm run build` / `tsc` clean. Use `@resend.dev` test recipients for automated sends; report the Resend IDs.
- **Tokens:** DB stores only hashes; a token for person A can't read, change or cancel person B's registration (try by tampering with registration IDs in the requests); unknown token → friendly page; old tokens from earlier emails still work.
- **Edits obey sign-up rules:** concurrent "increase people" on the last place → one wins; switching into a full spot refused; switching into a spot where the same email already is refused; after event start, edits refused server-side.
- **Alert matrix:** cancel → alert; reduce places → alert; increase places → none; switch spot → alert naming the old spot; note added at sign-up → note alert; note + reduce in one save → exactly one alert; admin-side change → none; no ticked coordinators → none sent.
- **Email failure:** with an invalid API key (temporarily), sign-up still succeeds and `email_log` records the failure.
- **Idempotency:** a retried send with the same key produces one email.
- **Lost link:** same response for registered / unregistered emails; per-email limit stops the 4th request in an hour.
- **Referrer-Policy** header present on the manage page; public payloads still contain no emails/phones/notes/other names.
- Remove test rows afterwards.

Build, verify locally, stop for review. Do NOT commit.
