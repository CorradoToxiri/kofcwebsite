# kofcwebsite — Volunteer sign-up, step 3 polish (033b): email rendering, prefill, coordinator emails, cancel/reschedule notices

**Model: Opus** (email HTML for Outlook is fiddly). Same session as 033 if still open, otherwise fresh. 033 is built and tested; build on it. Spec: `docs/SPEC-volunteer-signup.md` (replace with the attached v1.9).

Daily quota is still 100 emails: use `@resend.dev` test recipients for automated checks; real sends only to me, sparingly.

---

## 1. Logo in emails
The header logo uses the site base URL, so locally it's `http://localhost:3000/kofc-emblem.png` — only my PC can load that (Gmail and phones show a broken image). Always use the **production URL** for email images, also when running locally: `https://www.kofc6033.org/kofc-emblem.png` (the existing file in `public/`; confirm it's served there). Keep explicit `width`/`height`, `border="0"`, `display:block`, and set `alt="Knights of Columbus"` (currently empty). Other email links (manage, sign-up page) keep following the current environment.

## 2. Outlook (Windows) rendering — keep the current look everywhere else
The current design looks right in Gmail (web) and iPhone (Mail, Outlook, Gmail apps) — **don't change how it looks there**. Desktop Outlook (Word rendering engine) breaks: the "For volunteers" box (label runs inline with the text, padding lost), the coordinator note box (same), and the **"Change or cancel my sign-up"** button (no padding/rounded corners, cramped).

Fix with standard email-HTML techniques, scoped to Outlook:
- Structural boxes (event card, sign-up card, instructions box, note box, footer) as **tables**: `bgcolor` attributes + background-color, padding on `<td>` (not on `<div>`), border-left accent via a narrow `<td>` or `border-left` on the `td`, labels as their own block row.
- **Bulletproof button:** table-based, with an `<!--[if mso]> … VML v:roundrect … <![endif]-->` version for Outlook and the normal HTML link for everyone else.
- `<!--[if mso]>` conditional comments for any other Outlook-only fixes (fonts falling back to Times, line-heights, widths). Fixed 600px container for Outlook via a conditional table wrapper.
- **iPhone auto-links:** Apple Mail turns dates and addresses into blue underlined links. Add `<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">` and the `a[x-apple-data-detectors]` reset (inherit color, no underline) so the text looks as designed.
- Applies to **all** email templates (confirmation, updated, manage link, coordinator alerts, new notices below, test email). One shared layout + component helpers, so every template gets the fixes.

## 3. "Sign up for another spot" prefill
The manage page link "Sign up for another spot" goes to the public page **carrying the person's token**, and the join form is **pre-filled** with their name, email and phone (from the volunteer record via the token, server-side). Fields stay editable. Same protections as the manage page on that view: `noindex`, `Referrer-Policy: no-referrer`; the token never appears in rendered HTML beyond the URL itself, and an invalid token simply shows the normal empty form.

## 4. Coordinator emails (alerts)
Both alert types (coverage drop / cancellation, and notes):
- Event title only — **remove the date and location lines** under it. Keep **all spot info** (spot name, spot date/time, counts).
- Note alert heading: **"You have a message from {name}"** (instead of "Note from {name}"). Subject to match, e.g. "Message from {name} — {event title}".
- Before the contact details: a small separator and the heading **"Volunteer contact info"**.

## 5. Event cancellation notice (admin, when deleting)
When an admin deletes an event that has registrations, the delete confirmation adds:
- a checkbox **"Email the N volunteers that this event is cancelled"** (ticked by default; N = people with an email on file — count shown, e.g. "Email the 7 volunteers with an email address (2 others have none)"),
- an optional **message** box ("Add a note to the email, e.g. the reason").

On confirm: send the emails **first**, then delete. Email to each person (volunteer record email; one email per person, listing **all** their spots for that event): "{Event title} has been cancelled", their spots as they were, the admin's message if any, no manage link (it won't work after deletion), Reply-To the council address.
- Make sure `email_log` keeps its rows when the event/registrations are deleted (no cascading delete of log rows; nullable references or `on delete set null`).
- If some sends fail, still delete, and show the admin which addresses failed.
- If N exceeds what's left of today's Resend quota (100/day), warn before sending.

## 6. Reschedule notice (admin, event date/time change)
When an admin saves an event whose **start date or time** changed and its built-in sign-up has registrations:
- In the existing 031b reschedule dialog (date change), and in a similar dialog for **time-only** changes, add a checkbox **"Email the N volunteers about the new date/time"** (ticked by default, same N wording as above) and an optional message box.
- Order: save the event and (if chosen) move the spots, **then** send, so the email shows the final data.
- Email per person: "{Event title} has a new date/time", new event date/time and place, **their spots with the new date/times**, the admin's message if any, the manage link ("Can't make it anymore? Change or cancel") and the sign-up page link.
- Remove the old line "Volunteers already signed up won't be notified automatically" (replaced by the checkbox).

---

## Verify (non-obvious only — I'll check the look in Outlook, Gmail and iPhone myself)
- `npm run build` / `tsc` clean.
- Rendered HTML of each template: no data: URIs/SVG for images; logo `src` is the absolute public URL; contains the format-detection meta, the `x-apple-data-detectors` reset, and an `[if mso]` VML button.
- Send one of each template to me (confirmation, updated, manage link, both coordinator alerts, cancellation, reschedule) — **one round only**, list the Resend IDs so I can review them in each client.
- Cancellation: after deletion, `email_log` rows for those sends still exist; a failure doesn't block the delete and is reported.
- Reschedule email shows the **moved** spot dates (sent after the move); time-only change also offers the notice.
- Prefill: a valid token pre-fills; an invalid/edited token shows an empty form; the public page response with a token contains no data for other volunteers.
- Remove test rows afterwards.

Build, verify locally, stop for review. Do NOT commit.
