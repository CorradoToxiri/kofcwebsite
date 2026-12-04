# kofcwebsite — Volunteer sign-up, step 2 polish (032b)

Follow-up to 032 from phone testing. 032 is **not committed yet** — build on the uncommitted work. Replace `docs/SPEC-volunteer-signup.md` with the attached **v1.4** first and read the changed parts (§2, §3 "Contact requirements", §5).

Out of scope: email, self-service editing (033), admin registrations list (034).

---

## Part A — Migration (stop after this part)

One migration SQL file (same convention as before). **Stop for me to run it in the Supabase SQL Editor**; continue only after I confirm.

1. **Contact requirements:** add `signups.email_required boolean not null default false` and `signups.phone_required boolean not null default false`.
   - `copy_signup` copies both.
   - `get_public_signup` returns both.
   - `register_for_signup` enforces them: required email must be present and a valid address; required phone must be present. Any phone given (required or not) must have at least 10 digits. Return clear statuses (e.g. `email_required`, `phone_required`, `invalid_phone`) for the form to show.
   - Admin-entered registrations are **not** subject to these rules (034 will warn only); existing registrations are untouched.
2. **No-spot vs spots backstop (both directions):**
   - inserting a spot fails if the sign-up has registrations with `spot_id` null;
   - inserting/updating a registration with `spot_id` null fails if the sign-up has spots.
   - Make sure `copy_signup` and the reschedule helper still work (copy only runs on sign-ups without registrations).
3. Update the TypeScript DB types.

---

## Part B — UI (after I confirm)

### 1. New tab + Close
- Calendar and home **"Sign up"** buttons for built-in sign-ups open `/volunteer/<slug>` in a **new tab** (`target="_blank" rel="noopener noreferrer"`), same as external links.
- The sign-up page gets a **Close** button in its top bar, on every view. It calls `window.close()`; if the tab is still open shortly after (browsers refuse when the page wasn't opened by the site, e.g. from a text message, or after in-page navigation), it navigates to the site calendar (`/calendar`).
- The in-form "← Back" (form → spot list) stays as is.

### 2. Simplified layout
- `/volunteer/*` no longer uses the public site header, navigation or footer. Give it its own minimal layout (e.g. a separate route group; keep the root layout's fonts/base styles; move files with `git mv`).
- **Top bar:** council logo + "Knights of Columbus · Council 6033" (compact, one line on a phone), Close button on the right.
- **Footer:** one line — "Questions? kofc6033@churchofpresentation.org" (mailto link).
- The sign-up content itself (colors, fonts, cards) stays as it is.

### 3. Errors where the person is looking
- Form-level errors (already signed up, spot just filled, not enough places, too many attempts, closed, server-side required-field refusals) render **directly above the Sign up button**, are scrolled into view (centered), and receive focus (`role="alert"`, `tabIndex={-1}`).
- Field errors (missing required field, invalid email, phone under 10 digits) show **under the field** (`aria-describedby`); on submit, focus moves to the first invalid field.
- What the person typed is always kept.

### 4. No spots while people are signed up for the whole event
- Admin sign-up screen: when the sign-up has no-spot registrations, **+ Add spot** shows *"N people are already signed up for the event as a whole. Remove them first, or add spots before sharing the sign-up."* instead of adding a row (N counted in places, using `counts.ts`). The DB refusal from Part A stays as backstop and must surface as a plain message.

### 5. Phone numbers (site-wide)
- Root layout metadata: `formatDetection: { telephone: false }` — stops iOS from rewriting phone numbers, which causes the hydration mismatch in the footer.
- Render every phone number on the public site (footer, golf outing contacts, anything else — search for them) as a real link: `<a href="tel:+12013271313">(201) 327-1313</a>`. One small helper that turns a displayed US number into a `tel:` href.

### 6. Contact requirements (per sign-up)
- **Admin sign-up screen:** new section **"Contact details from volunteers"** between "Instructions for volunteers" and "Spots": **Email** Optional / Required, **Mobile phone** Optional / Required (radio pair or segmented control each). Defaults Optional. Saved with the sign-up; copied by all three copy paths (via `copy_signup`). The "Copy from" replacement warning (031b) also mentions these settings when they differ.
- **Public form:**
  - Label texts: "Your name", "Email", **"Mobile phone"** (labels only — no DB rename), each followed by "(optional)" or "(required)" per the settings; name is always required.
  - Every required field: a small **red asterisk** after "(required)" (`aria-hidden`; the word "required" carries the meaning). Required inputs get `required` / `aria-required`.
  - When email is required, hide the hint "Add your email if you'd like to be able to change or cancel your sign-up later."
  - Client-side checks mirror the server: required present, email format, phone ≥ 10 digits when given.

---

## Verify (non-obvious only — I'll test on my iPhone myself)
- `npm run build` / `tsc` clean.
- **Backstop:** via SQL, both directions are refused (spot insert with no-spot registrations present; no-spot registration insert with spots present). `copy_signup` and the reschedule helper still pass a quick run.
- **Required fields server-side:** call `register_for_signup` directly (service role) without a required email/phone → refused with the right status; a 9-digit phone → refused; admin-source rows unaffected by the rule.
- **Copy carries requirements:** copy a sign-up with both required → target has both required.
- **Public payload** still contains no emails/phones/notes/other names (re-check after the changes).
- Rendered HTML of a public page includes the `format-detection` meta tag; footer phone is an `<a href="tel:…">`.
- `/volunteer/*` renders without the site header/footer; all other public pages unchanged.
- Remove test rows afterwards.

Build, verify locally, stop for review. Do NOT commit.
