# kofcwebsite — Volunteer sign-up, step 2: public sign-up page

**Model: Sonnet.** Read `docs/SPEC-volunteer-signup.md` (v1.3) first — especially §1, §3, §5, §11, §12. 031/031b are built and committed (tables, admin setup, `spotOrder.ts`, `counts.ts`).

**In scope:** the public mobile sign-up page, the database logic behind it (capacity, deadline, duplicate check, volunteer matching, rate limit), calendar "Sign up" button routing, a share-link on the admin sign-up screen.
**Out of scope:** any email, edit links / self-service editing (033), the admin registrations list (034). Leave `edit_token_hash` null.

---

## Part A — Migration (stop after this part)

Write one migration SQL file (same convention as 031) and **stop for me to run it in the Supabase SQL Editor**. Continue only after I confirm.

### Access model
The public site must never read volunteer contact data, and bots must not be able to bypass the server-side checks. So:
- All public reads/writes go through **database functions executable only by `service_role`** (revoke from `public`, `anon`, `authenticated`).
- The Next.js server calls them with a **server-only** Supabase client using the service role key (`import 'server-only'`; never reachable from client code). If the repo has no service-role client yet, create one and tell me which env var to add locally and in Vercel.

### Functions
1. **`get_public_signup(event_slug)`** → JSON with only safe fields:
   - event: title, starts_at, ends_at, location name/address/map URL, event description, signup_deadline
   - sign-up: instructions, overall capacity, open/closed state + reason (`deadline` / `started` / `open`)
   - spots (or the event-level group when there are no spots): id, name, starts_at, ends_at, capacity, places filled, and the list of **full names** with a "+N" when a registration covers more than one place. **Never** emails, phones, notes or other names.
   - Returns nothing for events that are unpublished or not in `internal` mode.
2. **`register_for_signup(...)`** — one atomic call that:
   - checks the event is published, `internal`, and open (before `signup_deadline`, or before event start when no deadline);
   - checks the spot belongs to this sign-up (or is null when the sign-up has no spots — and is required when it has spots);
   - **duplicate check:** if an email is given and a registration with that email (case-insensitive) already exists for this sign-up → returns `already_registered`, inserts nothing;
   - **capacity:** locks the spot row (or the sign-up row for the overall limit) `FOR UPDATE`, sums `places`, refuses with `full` / `not_enough_places` (+ places left) when the request doesn't fit; empty capacity = no limit;
   - **volunteer matching** (§11): by `lower(email)` if given, else by normalized phone (digits only), else new record; latest name/phone/email win;
   - inserts the registration (`source = 'public'`, places 1–4, other names, note — trimmed, empty → null);
   - returns a status + the data the confirmation screen needs.
3. **Rate limit:** a small table (e.g. `public_rate_limits`: hashed IP, action, created_at — no raw IPs) and a check used by `register_for_signup` (via a parameter): max **10 sign-ups per IP per 10 minutes**. Old rows pruned opportunistically. Written generically — 033's "lost your link" form will reuse it.

Update the TypeScript DB types.

---

## Part B — Public page and wiring (after I confirm)

### Route
`/volunteer/[event-slug]` inside the public layout (header/footer). Dynamic — no caching, counts must be live. `noindex` (the page lists people's names). Unknown / unpublished / non-internal event → the site's normal 404.

### Page — mobile first
Design for an older volunteer on a phone who got the link by text: one column, large type and tap targets (≥ 44 px), plain words, nothing extra. Desktop: same layout, centered, comfortable width.

1. **Event header:** title, date/time (e.g. "Saturday, January 16, 2027 · 10:00 AM–2:00 PM"), place with map link, event description. Then **instructions for volunteers** if any (visually distinct, e.g. a soft callout).
2. **Spots** (ordered with `spotOrder.ts`), each as a card:
   - name and/or date/time ("Fri, Jan 15 · 7:30–9:00 AM")
   - count from `counts.ts` wording: "2 of 4 filled" / "5 signed up"
   - names signed up ("Joe Smith", "Mark Rossi +1")
   - **Join** button, or a disabled **Full** label
   - **No spots:** a single card for the whole event, same pattern ("12 of 40 signed up", names, Join).
3. **Join form** — tapping Join shows the form for that spot (on its own step/view with a clear "← Back", showing which spot they're joining). Fields:
   - **Name** (required) — `autocomplete="name"`
   - **Email** (optional) — `type="email"`, `autocomplete="email"`
   - **Phone** (optional) — `type="tel"`, `autocomplete="tel"`
   - **How many people?** 1–4, default 1, capped at places left
   - **Other names** (optional) — only when more than 1
   - **Note or question for the organizers** (optional, private) — short helper: "Only the organizers see this."
   - Small notice above the button: "Your name will be shown on this page."
   - Under email: "Add your email if you'd like to be able to change or cancel your sign-up later." (Self-service arrives in step 3; the hint is already true.)
   - Hidden **honeypot** field: if filled, show the normal success screen but save nothing.
   - **Sign up** button. The shortest path must stay: Join → name → Sign up.
4. **Confirmation screen:** "You're signed up!" + event, spot, date/time, number of people. Then: "To change or cancel, please contact the organizer" (step 3 will replace this with self-service for people who gave an email). A link back to the sign-up page.
5. **Error states** in plain words, keeping what they typed: spot just filled up ("Sorry — that spot just filled up"), not enough places ("Only 1 place left"), already registered with this email ("You're already signed up for this event with this email. To make changes, contact the organizer."), too many attempts ("Please wait a few minutes and try again"), closed.
6. **Closed** (deadline passed or event started): page still shows the event and who's signed up, with "Sign-ups for this event are closed" and no Join buttons.

### Calendar / home "Sign up" button
Wherever the public site shows the event "Sign up" button today:
- `external` → `signup_url`, new tab (unchanged)
- `internal` → `/volunteer/[slug]`, same tab
- Same visibility rule as today's external button (e.g. hidden after the deadline, if that's current behavior). Read the existing logic and apply it to both.

### Admin sign-up screen
Add a **"Public sign-up page"** row: the full URL (`https://www.kofc6033.org/volunteer/<slug>` — derive the base URL properly, localhost when local), **Copy link** button (for texting it), and **Open** (new tab).

---

## Verify (non-obvious only — I'll click through on my phone myself)
- `npm run build` / `tsc` clean.
- **Concurrency:** fire two `register_for_signup` calls in parallel for a spot with exactly 1 place left → exactly one succeeds, one gets `full`. Same for the overall limit on a no-spot sign-up.
- **Access:** with the anon key and with an authenticated (admin) session, calling either function directly is denied; the page's HTML/JSON payload contains no emails, phones, notes or other names (check the actual response, not just the UI).
- **Duplicate email** is case-insensitive; a name-only sign-up never matches an existing volunteer by name.
- **Deadline/start** checks use real timestamps (a deadline of 5:00 PM local closes at 5:00 PM Eastern, also across DST).
- **Honeypot** filled → success screen, no row inserted. **Rate limit** → 11th attempt within 10 minutes from one IP refused.
- Unpublished event, external-mode event, and unknown slug all → 404.
- Remove test rows afterwards.

Build, verify locally, stop for review. Do NOT commit.
