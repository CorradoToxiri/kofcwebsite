-- 033c — new sign-ups ask for email and phone as Required by default.
-- Run once in the Supabase SQL editor. Safe to re-run.
--
-- Only the column DEFAULTS change: existing sign-ups keep their settings
-- (no data update).
--
-- Who relies on the default:
--   - Built-in chosen on the event screen (EventForm) and opening the sign-up
--     screen: both insert just { event_id } -> Required / Required.
--   - copy_signup() (Duplicate "Also copy sign-up", Generate Calendar
--     "Include sign-ups"): copies the SOURCE sign-up's values (032b), unchanged.

alter table public.signups alter column email_required set default true;
alter table public.signups alter column phone_required set default true;

-- Check (both should say true):
-- select column_name, column_default from information_schema.columns
--  where table_schema = 'public' and table_name = 'signups'
--    and column_name in ('email_required', 'phone_required');
