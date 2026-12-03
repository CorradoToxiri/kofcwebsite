-- ============================================================================
-- kofcwebsite — Volunteer sign-up, step 1 polish (031b)
-- ============================================================================
-- Run in Supabase Studio > SQL Editor (one run, whole file), after
-- docs/031-signup-data-model.sql.
--
-- What this does:
--   1. Renames signups.description -> signups.instructions, and recreates
--      copy_signup() to use the new name (plpgsql bodies are stored as text,
--      so the rename doesn't update them by itself).
--   2. Adds signup_registrations.note (private; existing admin-only RLS
--      already covers it — no new policies).
--   3. Adds shift_signup_spots(event_id, days): moves every dated spot of an
--      event's sign-up by N calendar days, keeping local America/New_York
--      time of day. Undated spots untouched. One statement = all-or-nothing.
--
-- Wrapped in a transaction: if anything fails, nothing is applied.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. signups.description -> signups.instructions
-- ----------------------------------------------------------------------------
alter table public.signups rename column description to instructions;

comment on column public.signups.instructions is
    'Volunteer instructions: sign-up-specific text only. The event''s own description is shown separately.';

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

    -- Lock the target event row for the duration of the copy.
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
           set instructions = v_src_signup.instructions,
               capacity     = v_src_signup.capacity
         where id = v_tgt_id;

        delete from public.signup_spots        where signup_id = v_tgt_id;
        delete from public.signup_coordinators where signup_id = v_tgt_id;
    else
        insert into public.signups (event_id, instructions, capacity)
        values (p_target_event_id, v_src_signup.instructions, v_src_signup.capacity)
        returning id into v_tgt_id;
    end if;

    -- ts AT TIME ZONE tz      -> local wall-clock (timestamp without tz)
    -- + N days                -> pure calendar arithmetic, no DST involved
    -- local AT TIME ZONE tz   -> back to an absolute instant (timestamptz)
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

    insert into public.signup_coordinators (signup_id, coordinator_id)
    select v_tgt_id, sc.coordinator_id
      from public.signup_coordinators sc
     where sc.signup_id = v_src_signup.id;

    update public.events
       set signup_mode = 'internal',
           signup_url  = null
     where id = p_target_event_id;

    return v_tgt_id;
end;
$$;

revoke all on function public.copy_signup(uuid, uuid) from public, anon;
grant execute on function public.copy_signup(uuid, uuid) to authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 2. signup_registrations.note — private note/question for the organizers
-- ----------------------------------------------------------------------------
alter table public.signup_registrations
    add column if not exists note text;

alter table public.signup_registrations
    drop constraint if exists signup_registrations_note_length_check;
alter table public.signup_registrations
    add constraint signup_registrations_note_length_check
    check (note is null or char_length(note) <= 1000);

-- Trim on save; empty/whitespace -> null (same approach as spot names).
create or replace function public.signup_registrations_normalize()
returns trigger
language plpgsql
as $$
begin
    new.note := nullif(btrim(new.note), '');
    return new;
end;
$$;

drop trigger if exists trg_signup_registrations_normalize on public.signup_registrations;
create trigger trg_signup_registrations_normalize
    before insert or update on public.signup_registrations
    for each row execute procedure public.signup_registrations_normalize();


-- ----------------------------------------------------------------------------
-- 3. shift_signup_spots — reschedule helper
-- ----------------------------------------------------------------------------
-- Moves every DATED spot of the event's sign-up by p_days calendar days,
-- keeping each spot's local (America/New_York) time of day — the same
-- wall-clock rule as copy_signup, never a raw interval. Undated spots are
-- untouched. A single UPDATE: all spots move, or none do.
-- Returns the number of spots moved (0 if there's no sign-up).
create or replace function public.shift_signup_spots(
    p_event_id uuid,
    p_days int
)
returns int
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_count int;
begin
    if not (public.is_admin() or coalesce(auth.role(), '') = 'service_role') then
        raise exception 'Only admins can move sign-up spots.' using errcode = '42501';
    end if;

    if p_days is null or p_days = 0 then
        return 0;
    end if;

    update public.signup_spots sp
       set starts_at = ((sp.starts_at at time zone 'America/New_York')
                        + make_interval(days => p_days)) at time zone 'America/New_York',
           ends_at   = case when sp.ends_at is null then null
                            else ((sp.ends_at at time zone 'America/New_York')
                                  + make_interval(days => p_days)) at time zone 'America/New_York'
                       end
      from public.signups s
     where s.id = sp.signup_id
       and s.event_id = p_event_id
       and sp.starts_at is not null;

    get diagnostics v_count = row_count;
    return v_count;
end;
$$;

revoke all on function public.shift_signup_spots(uuid, int) from public, anon;
grant execute on function public.shift_signup_spots(uuid, int) to authenticated, service_role;

commit;

-- ============================================================================
-- Post-run check (optional): no DB function still mentions the old column.
--   select proname from pg_proc
--    where pronamespace = 'public'::regnamespace
--      and prosrc ilike '%description%'
--      and proname in ('copy_signup', 'shift_signup_spots');
--   -- expect 0 rows
-- ============================================================================
