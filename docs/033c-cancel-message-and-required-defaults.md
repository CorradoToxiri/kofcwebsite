# kofcwebsite — Volunteer sign-up, step 3 follow-up (033c): message on cancel + required-by-default contact fields

**Model: Sonnet.** Small follow-up to 033/033b (committed). Replace `docs/SPEC-volunteer-signup.md` with the attached **v1.11** first.

## Part A — Migration (stop for me to run it in the Supabase SQL Editor)
- Change the column defaults of `signups.email_required` and `signups.phone_required` to **`true`**. Existing sign-ups keep their current values — no data update.
- Check every place that creates a sign-up (choosing Built-in on the event screen, `copy_signup`, Duplicate event, Generate Calendar) relies on the column default or explicitly uses `true` for a **new** sign-up. Copies still copy the **source's** values (unchanged behavior).
- Update TypeScript types if needed.

## Part B — Code (after I confirm)

### 1. Message for the organizers when cancelling
On the volunteer manage page, clicking **Cancel sign-up** on a spot opens the confirmation with:
- the **existing note input** (reuse the same component), shown **empty** and relabelled **"Message for the organizers (optional)"**, helper text "For example, why you can't make it." Same length limit (1,000), trimmed, empty → none.
- **No new database field and nothing saved:** the text is passed straight from the cancel action into the alert email. If the volunteer backs out, nothing changes — the registration and its existing note stay as they were.
- the existing confirm/keep buttons.

The coordinator cancellation alert then includes, when present:
- **"Message from {name}"** — the text typed in the cancel dialog;
- **"Earlier note"** — the registration's existing note, for context (it's otherwise lost with the deletion).
Still **one** email per cancellation (the existing combined-alert logic). The cancel message is not stored anywhere else — the registration is deleted; the email (and `email_log`) is the record.

The volunteer's own "You're no longer signed up…"/"updated" email doesn't need to repeat the message.

### 2. Admin sign-up screen wording
In "Contact details from volunteers", new sign-ups now show **Required / Required** by default (from the DB default). No other change to that section.

## Verify (non-obvious only — I'll click through myself)
- `npm run build` / `tsc` clean.
- New sign-up via each path (Built-in on an event, Duplicate with "Also copy sign-up" from a source with Optional/Optional → keeps Optional/Optional, Generate Calendar likewise, a brand-new sign-up → Required/Required).
- Existing sign-ups' settings unchanged after the migration.
- Cancel with a message + an existing note → one alert containing both, labelled; cancel without a message → alert as before; no ticked coordinators → nothing sent, cancel still works.
- Use `@resend.dev` recipients for automated sends; one real alert to me at the end.

Build, verify locally, stop for review. Do NOT commit.
