-- 033b — email polish + event cancellation / reschedule notices
-- Run once in the Supabase SQL editor. Safe to re-run.
--
-- 1. email_log accepts the two new email types.
-- 2. email_log keeps its rows when an event (and so its sign-up and
--    registrations) is deleted: signup_id is already ON DELETE SET NULL and
--    registration_id has no foreign key (033). Re-asserted below so the
--    cancellation log can never be cascade-deleted.

begin;

alter table public.email_log drop constraint if exists email_log_type_check;
alter table public.email_log add constraint email_log_type_check
    check (type in ('confirmation', 'updated', 'manage_link', 'coordinator_alert', 'test',
                    'event_cancelled', 'event_rescheduled'));

-- signup_id: ON DELETE SET NULL (recreate the FK to be sure of it).
alter table public.email_log drop constraint if exists email_log_signup_id_fkey;
alter table public.email_log add constraint email_log_signup_id_fkey
    foreign key (signup_id) references public.signups(id) on delete set null;

-- Lets a cancellation's log rows still say which event they were about after
-- the event is gone (plain text, no foreign key).
alter table public.email_log add column if not exists event_title text;

commit;

-- Check:
-- select conname, pg_get_constraintdef(oid) from pg_constraint
--  where conrelid = 'public.email_log'::regclass;
