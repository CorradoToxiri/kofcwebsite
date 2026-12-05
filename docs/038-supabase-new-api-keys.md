# kofcwebsite — Move to Supabase's new API keys

**Model: Sonnet.** Security follow-up (spec §15): the legacy `service_role` key was exposed in a screenshot. Supabase is also retiring the legacy JWT-based keys in early 2027. We'll move the site to the new keys and then I'll disable the legacy keys in Supabase, which kills the exposed one.

New keys (already created in Supabase → Settings → API Keys):
- **Publishable** `sb_publishable_…` — replaces the legacy anon key (browser + server, RLS applies).
- **Secret** `sb_secret_…` (named `kofcwebsite-server`) — replaces the legacy `service_role` key (server only).

## Do
1. **Find every use** of the Supabase keys and URL in the code (browser client, server/SSR client, middleware/proxy, the service-role client `src/lib/supabase/service.ts`, any direct `fetch` to Supabase REST/Storage/Auth, scripts, tests).
2. **Rename the env vars** and update all reads:
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` → **`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`**
   - `SUPABASE_SERVICE_ROLE_KEY` → **`SUPABASE_SECRET_KEY`**
   - `NEXT_PUBLIC_SUPABASE_URL` unchanged.
   Fail clearly at startup/first use if a required one is missing (no silent fallback to the old names).
3. **New-key compatibility** — the new keys are **not JWTs**:
   - They must be passed as the `apikey`, the way the Supabase client libraries do. Any code that puts a key in `Authorization: Bearer <key>` or decodes/inspects it as a JWT must be changed. (User session tokens in `Authorization` are fine and unchanged.)
   - Make sure the installed `@supabase/supabase-js` / `@supabase/ssr` versions support the new keys; upgrade within the current major if needed and tell me the versions.
   - The secret key must never reach browser code (keep `import 'server-only'` on the service client).
4. Update any docs/README/env examples in the repo (no real values).
5. Tell me exactly which variables to set in `.env.local` and Vercel, and which old ones to delete.

## Verify (non-obvious only)
- `npm run build` / `tsc` / lint clean; `grep` shows no remaining references to the old variable names or to Bearer-with-key patterns.
- With **only the new keys** in `.env.local` (old ones removed), on a production build: public pages load data; admin login (password and "Email me a login code") works; an admin write works; `/volunteer/<slug>` loads and a sign-up saves (service-role functions); manage page works; a `@resend.dev` confirmation is logged in `email_log`.
- The publishable key alone (anon role) still can't read volunteers/registrations/coordinators/email_log (RLS unchanged).
- Remove test rows afterwards.

Build, verify locally, stop for review. Do NOT commit.
