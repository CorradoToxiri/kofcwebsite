-- 034b — email_log accepts the reminder and report emails (034).
-- Run once in the Supabase SQL editor. Safe to re-run.

alter table public.email_log drop constraint if exists email_log_type_check;
alter table public.email_log add constraint email_log_type_check
    check (type in ('confirmation', 'updated', 'manage_link', 'coordinator_alert', 'test',
                    'event_cancelled', 'event_rescheduled', 'reminder', 'report'));
