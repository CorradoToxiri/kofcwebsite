# kofcwebsite — Volunteer sign-up, step 1 polish (031b)

Follow-up to 031, from manual testing. 031 is not committed yet — this builds on the uncommitted work.

Read `docs/SPEC-volunteer-signup.md` (now v1.3 — replace the repo copy with the attached version first). Out of scope: public sign-up page, email, admin registrations list — don't build those.

---

## Part A — Migration (stop after this part)

Write one migration SQL file (same convention as 031's) and **stop for me to run it in the Supabase SQL Editor**. Continue to Part B only after I confirm.

1. **Rename** `signups.description` → `signups.instructions`. Update `copy_signup` (and anything else in the DB referencing the old column) in the same migration.
2. **Add** `signup_registrations.note text` (nullable), check `char_length(note) <= 1000`. Trim on save; empty → null. Private: never exposed publicly (existing RLS already covers it — don't add policies).
3. **Rescheduling helper:** a DB function (admin-only, same security pattern as `copy_signup`) that shifts all **dated** spots of an event's sign-up by N calendar days, keeping each spot's local (America/New_York) time of day — same wall-clock rule as `copy_signup`, not a raw interval. Undated spots untouched. All-or-nothing.
4. Update the TypeScript DB types.

---

## Part B — UI changes (after I confirm the migration ran)

1. **Sign-up screen heading shows the event date**, e.g. "Sign-up: Soup Kitchen — Sat, Jan 16, 2027 · 10:00 AM". Monthly events share titles; the date tells them apart.
2. **Spot row alignment:** when the "End time (optional)" label wraps, that field sits lower than the rest of the row. Keep all inputs on one baseline at every width (e.g. put "(optional)" in placeholder/helper text, or reserve label height).
3. **Spot order rule** (admin now; one shared helper the public page will reuse):
   - Arrows stay active on all spots.
   - On save and on load, spots are sorted by start date/time; spots with the **same** start date/time keep their arrow order; **undated** spots come after the dated ones, in arrow order.
   - Persist `sort_order` so the arrow order survives for ties and undated spots.
4. **Specific copy warning:** when the target sign-up already has content, the "Copy sign-up from…" confirmation lists what will be replaced, e.g. *"This replaces this sign-up's instructions, 2 spots and 1 coordinator tick."* Keep the current shorter text when the target is empty.
5. **"Description" → "Instructions for volunteers (optional)"** everywhere in the admin (sign-up screen, summaries, code/variable names). Helper text: *"Shown on the sign-up page below the event's details and description, which appear automatically. Use it only for sign-up instructions — e.g. 'It's a potluck — tell us which dish you'll bring.'"*
6. **Count places, not registrations**, everywhere a number of volunteers is shown: spot counter ("2 of 4 filled", or "2 signed up" when unlimited), event summary ("2 signed up"), the switch-away refusal message, both delete-event warnings. Use one shared helper.
7. **Deleting a spot with volunteers:** the screen already knows the count, so clicking Delete on such a spot immediately shows *"Room Setup has 2 people signed up — remove or move them first."* with no confirmation step. Keep the DB refusal as backstop.
8. **Reschedule prompt** on the event edit screen: when saving an event whose sign-up is built-in, has dated spots, and whose **local date** changed:
   - Ask *"Move the sign-up spots to match?"* listing old → new dates per dated spot (e.g. "Room Setup Jul 16 → Jul 23"), with **Yes / No**.
   - Yes → call the Part A helper with the day difference. No → spots unchanged.
   - If volunteers are signed up, the dialog adds: *"Volunteers already signed up won't be notified automatically."*
   - Time-only changes (same local date) → no prompt.
   - If the event save succeeds but the spot shift fails, say so clearly on the edit page (don't swallow it).
9. **Registration note:** DB only in this step (Part A). No UI yet — the public form, admin list, report and coordinator alerts come in later steps.

---

## Verify (non-obvious only — I'll click through myself)
- `npm run build` / `tsc` clean; no remaining references to `signups.description` anywhere (code or DB functions).
- `copy_signup` still works after the rename (copy one sign-up, check instructions copied).
- Reschedule helper across DST: move an event with a 7:30 AM day-before spot from a July date to a December date (and back) via the UI → spot stays 7:30 AM, day before.
- Spot order: two dated spots entered out of order + two undated + two with identical start time → after save/reload: chronological, ties in arrow order, undated last in arrow order.
- Remove any test rows afterwards.

Build, verify locally, stop for review. Do NOT commit.
