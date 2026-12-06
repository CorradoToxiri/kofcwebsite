-- ============================================================================
-- kofcwebsite — Volunteer sign-up, step 6 (042): automatic reminders
-- ============================================================================
-- Run in Supabase Studio > SQL Editor (one run, whole file). Safe to re-run.
--
--   1. signups.auto_reminder boolean not null default true
--      (existing sign-ups become "on").
--   2. signup_auto_runs: one row per sign-up per day the cron job handled it.
--      The job claims a sign-up for the day by inserting this row first
--      (on conflict do nothing), so a duplicate cron call can't send twice.
--      Admins can read it; only service_role writes it.
--   3. copy_signup copies auto_reminder (otherwise as in 034).
--
-- The automatic run never writes signups.reminder_sent_at (= last MANUAL
-- reminder); it does update report_sent_at.
--
-- Wrapped in a transaction: if anything fails, nothing is applied.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. signups.auto_reminder
-- ----------------------------------------------------------------------------
alter table public.signups
    add column if not exists auto_reminder boolean not null default true;


-- ----------------------------------------------------------------------------
-- 2. signup_auto_runs
-- ----------------------------------------------------------------------------
create table if not exists public.signup_auto_runs (
    signup_id uuid not null references public.signups(id) on delete cascade,
    run_date date not null,                 -- the Eastern day whose spots were covered ("tomorrow")
    reminders_sent int not null default 0,
    reminders_failed int not null default 0,
    reminders_skipped_manual boolean not null default false,
    report_sent boolean not null default false,
    created_at timestamptz not null default now(),
    primary key (signup_id, run_date)
);

alter table public.signup_auto_runs enable row level security;
revoke all on public.signup_auto_runs from anon;
revoke insert, update, delete, truncate on public.signup_auto_runs from authenticated;
drop policy if exists signup_auto_runs_admin_select on public.signup_auto_runs;
create policy signup_auto_runs_admin_select on public.signup_auto_runs
    for select using (public.is_admin());


-- ----------------------------------------------------------------------------
-- 3. copy_signup — copies auto_reminder (otherwise as in 034)
-- ----------------------------------------------------------------------------
create or replace function public.copy_signup(
    p_source_event_id uuid,
    p_target_event_id uuid
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_src_signup  public.signups%rowtype;
    v_tgt_id      uuid;
    v_src_date    date;
    v_tgt_date    date;
    v_shift_days  int;
begin
    if not (public.is_admin() or coalesce(auth.role(), '') = 'service_role') then
        raise exception 'Only admins can copy sign-ups.' using errcode = '42501';
    end if;

    if p_source_event_id = p_target_event_id then
        raise exception 'Can''t copy a sign-up onto its own event.';
    end if;

    select * into v_src_signup from public.signups where event_id = p_source_event_id;
    if not found then
        raise exception 'The source event has no built-in sign-up.';
    end if;

    select (starts_at at time zone 'America/New_York')::date
      into v_src_date
      from public.events where id = p_source_event_id;

    select (starts_at at time zone 'America/New_York')::date
      into v_tgt_date
      from public.events where id = p_target_event_id
       for update;
    if not found then
        raise exception 'The target event was not found.';
    end if;

    v_shift_days := v_tgt_date - v_src_date;

    select id into v_tgt_id from public.signups where event_id = p_target_event_id;

    if v_tgt_id is not null then
        if exists (select 1 from public.signup_registrations where signup_id = v_tgt_id) then
            raise exception 'This sign-up already has volunteers registered, so it can''t be replaced by a copy.'
                using errcode = 'P0001', hint = 'signup_has_registrations';
        end if;

        update public.signups
           set instructions   = v_src_signup.instructions,
               capacity       = v_src_signup.capacity,
               email_required = v_src_signup.email_required,
               phone_required = v_src_signup.phone_required,
               auto_reminder  = v_src_signup.auto_reminder
         where id = v_tgt_id;

        delete from public.signup_spots        where signup_id = v_tgt_id;
        delete from public.signup_coordinators where signup_id = v_tgt_id;
    else
        insert into public.signups (event_id, instructions, capacity, email_required, phone_required, auto_reminder)
        values (p_target_event_id, v_src_signup.instructions, v_src_signup.capacity,
                v_src_signup.email_required, v_src_signup.phone_required, v_src_signup.auto_reminder)
        returning id into v_tgt_id;
    end if;

    insert into public.signup_spots (signup_id, name, starts_at, ends_at, capacity, sort_order)
    select v_tgt_id,
           sp.name,
           case when sp.starts_at is null then null
                else ((sp.starts_at at time zone 'America/New_York')
                      + make_interval(days => v_shift_days)) at time zone 'America/New_York'
           end,
           case when sp.ends_at is null then null
                else ((sp.ends_at at time zone 'America/New_York')
                      + make_interval(days => v_shift_days)) at time zone 'America/New_York'
           end,
           sp.capacity,
           sp.sort_order
      from public.signup_spots sp
     where sp.signup_id = v_src_signup.id;

    -- Hidden coordinators aren't copied (034).
    insert into public.signup_coordinators (signup_id, coordinator_id)
    select v_tgt_id, sc.coordinator_id
      from public.signup_coordinators sc
      join public.coordinators c on c.id = sc.coordinator_id
     where sc.signup_id = v_src_signup.id
       and not c.hidden;

    update public.events
       set signup_mode = 'internal',
           signup_url  = null
     where id = p_target_event_id;

    return v_tgt_id;
end;
$$;

revoke all on function public.copy_signup(uuid, uuid) from public, anon;
grant execute on function public.copy_signup(uuid, uuid) to authenticated, service_role;

commit;
