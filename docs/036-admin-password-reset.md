# kofcwebsite — Admin password reset + change password

**Model: Sonnet.** Small, independent of the volunteer sign-up work.

Problem: on the admin login page, "Forgot password?" sends a Supabase recovery email, but the link lands on the home page (`redirect_to` = Site URL) and nothing happens — there's no page to set a new password. There's also no way to change the password while logged in.

I've already set, in Supabase → Authentication → URL Configuration: Site URL `https://www.kofc6033.org`; Redirect URLs `https://www.kofc6033.org/**` and `http://localhost:3000/**`.

Read the existing admin auth code first (login page, "Email me a login code", session handling, admin route protection, the Supabase server/browser clients) and follow its patterns.

## Build
1. **Forgot password:** the request passes `redirectTo` = `<current site origin>/auth/callback?next=/admin/set-password` (origin derived properly — localhost locally, www.kofc6033.org live).
2. **`/auth/callback` route** (reuse if one exists): exchanges the PKCE code for a session (`exchangeCodeForSession`), then redirects to `next` — only allow same-site relative paths for `next`. On failure (expired/used link) → login page with a clear message ("This link has expired — request a new one").
3. **`/admin/set-password` page** (admin layout, requires a session): new password + confirm, show/hide toggle, minimum 10 characters, both must match. Calls `updateUser({ password })`, then redirects to the admin home with "Password updated".
4. **Change password while logged in:** a "Change password" link in the admin (user menu or sidebar footer — wherever the current user/sign-out lives) → the same `/admin/set-password` page.
5. Plain, friendly error messages; no technical Supabase errors shown to the user.

## Verify (non-obvious only — I'll test the email flow myself)
- `npm run build` / `tsc` clean.
- `/auth/callback?next=https://evil.example` does **not** redirect off-site.
- `/admin/set-password` without a session redirects to login.
- A non-admin session (if possible to create) can't reach it, consistent with the existing admin protection.

Build, verify locally, stop for review. Do NOT commit.
