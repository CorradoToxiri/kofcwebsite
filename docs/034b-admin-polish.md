# kofcwebsite — Volunteer sign-up, step 4 polish (034b)

**Model: Sonnet.** Same session as 034 if still open, otherwise fresh. 034 is built (not yet committed) — build on it. Spec `docs/SPEC-volunteer-signup.md` v1.14 (unchanged by this prompt).

## 1. Manage page: people count when a spot is overbooked
An admin can overbook a spot (034 "Add anyway"). Then a volunteer with several people who opens **Change** on the manage page sees the "How many people?" choice capped at the places left — down to "just me" — and saving would reduce their sign-up.
- The choice must offer **at least their current number**. Available for this registration = places left on the spot **plus their own current places**; options = 1 … max(current places, min(4, available)).
- Server side (033 rule, keep it): keeping or reducing never needs capacity; only increasing (or moving to another spot) is checked.
- Check the same capping logic anywhere else a registration is edited (admin edit dialog: admins can override; public form is for new sign-ups only and stays as is).

## 2. Which tab the event sign-up page opens on
Make the tab part of the URL (e.g. `?tab=setup` / `?tab=volunteers`) so links can choose it and a reload keeps it.
- **Setup** when opened from the event: the "Set up sign-up →" button on the event edit screen, and the "Sign-up · N" tag in the Events list. Also the default for a brand-new sign-up.
- **Volunteers** when opened from the **Sign-ups** overview and from a **volunteer's detail page**.
- No `tab` parameter → Setup.
- Saving/copying in Setup stays on Setup (as now).

## 3. Admin dashboard cards
The admin landing page has cards for Events, Officers, Charities. Add cards, in the same style, for:
- **Sign-ups** — e.g. "N upcoming sign-ups · M need volunteers" (M = upcoming sign-ups with at least one spot, or the overall limit, not yet full), linking to the Sign-ups screen.
- **Volunteers** — number of (visible) volunteers, linking to the Volunteers screen.
- **Coordinators** — number of (visible) coordinators, linking to the Coordinators screen.
Order: Events, Sign-ups, Volunteers, Coordinators, Officers, Charities (or whatever fits the existing grid best — keep it tidy on desktop and tablet).

## Verify (non-obvious only)
- `npm run build` / `tsc` clean.
- Overbooked spot (e.g. 6 people on a limit of 4): a volunteer with 3 people opens Change → can keep 3 and save; trying 4 is refused; reducing to 2 works.
- Each link opens the right tab; reload keeps the tab.
- Dashboard counts match the screens.

Build, verify locally, stop for review. Do NOT commit.
