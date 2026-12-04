# kofcwebsite — Volunteer sign-up, step 2 fix (032c): duplicate rules

Small follow-up to 032/032b, still uncommitted — build on that work. Replace `docs/SPEC-volunteer-signup.md` with the attached **v1.5** (see §5 "Duplicates" and §6).

## Part A — Migration (stop after this part)
One migration file; **stop for me to run it in the Supabase SQL Editor**.

Change `register_for_signup`:
1. **Email duplicate check is per spot**, not per sign-up: refuse only when the same email (case-insensitive) already has a registration on the **same spot** (or on the event as a whole when the sign-up has no spots). Same email on a different spot → allowed. Status stays `already_registered`.
2. **Same-name soft check:** new parameter (e.g. `confirm_duplicate_name boolean default false`). If a registration with the same name (trimmed, case-insensitive, internal spaces collapsed) exists on the same spot and the flag is false → return `possible_duplicate_name` (with the name as stored), insert nothing. With the flag true → proceed normally.
3. **Phone:** no duplicate check at all.

Don't touch `edit_token_hash` — 033 will replace it.

## Part B — Form (after I confirm)
- `already_registered` message becomes: "You're already signed up for this spot with this email." (Shown above the Sign up button, as per 032b.)
- `possible_duplicate_name`: show above the Sign up button, same scroll/focus behavior:
  > "Someone named Joe Smith is already signed up for this spot. If that's you, you're all set."

  with two buttons: **Back** (returns to the spot list) and **Sign up anyway** (resubmits the same data with the confirm flag). No other text.
- Joining a second spot of the same event works normally.

## Verify (non-obvious only)
- Same email: same spot refused; different spot accepted; no-spot sign-up refused on second attempt.
- Same name (different capitals/spacing) same spot → `possible_duplicate_name`; with the flag → inserted. Same name, different spot → no warning.
- Same phone, same spot, different name, no email → accepted, no warning.
- Rate limit, required-field rules and capacity checks still apply on the "Sign up anyway" resubmission.
- Remove test rows afterwards.

Build, verify locally, stop for review. Do NOT commit.
