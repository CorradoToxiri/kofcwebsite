-- ============================================================================
-- kofcwebsite — Volunteer sign-up, step 1: data model
-- ============================================================================
-- Run in Supabase Studio > SQL Editor (one run, whole file).
-- Source of truth for the feature: docs/SPEC-volunteer-signup.md
--
-- What this does:
--   1. events.signup_mode ('none' | 'external' | 'internal') + backfill, and a
--      check that signup_url is set if and only if mode = 'external'.
--   2. New tables: signups, signup_spots, volunteers, signup_registrations,
--      coordinators, signup_coordinators.
--   3. RLS on every new table: admin-only (same is_admin() pattern as
--      events/officers). NO anon policies — the public page (step 2) will
--      read names/counts through server-side code.
--   4. Guard trigger: an event can't leave 'internal' mode while its sign-up
--      has registrations.
--   5. copy_signup(source_event_id, target_event_id): the one all-or-nothing
--      copy used by "Copy sign-up from…", Duplicate event and Generate
--      Calendar. Wall-clock (America/New_York) date shift.
--
-- Wrapped in a transaction: if anything fails, nothing is applied.
--
-- DEPLOY NOTE: once this runs, the admin currently in production saves
-- signup_url without signup_mode, so adding or clearing a Signup URL there
-- would be rejected by the new check until the step-1 admin UI is deployed.
-- Ordinary event edits that leave the URL alone keep working.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. events.signup_mode
-- ----------------------------------------------------------------------------
alter table public.events
    add column if not exists signup_mode text not null default 'none';

alter table public.events
    drop constraint if exists events_signup_mode_check;
alter table public.events
    add constraint events_signup_mode_check
    check (signup_mode in ('none', 'external', 'internal'));

-- Defensive: a blank/whitespace-only URL is "no URL" (the admin form already
-- saves blanks as null, so this should touch 0 rows).
update public.events
   set signup_url = null
 where signup_url is not null and btrim(signup_url) = '';

-- Backfill
update public.events
   set signup_mode = 'external'
 where signup_url is not null;

-- signup_url is set  <=>  mode is 'external'
alter table public.events
    drop constraint if exists events_signup_url_mode_check;
alter table public.events
    add constraint events_signup_url_mode_check
    check ((signup_mode = 'external') = (signup_url is not null));


-- ----------------------------------------------------------------------------
-- 2. Tables
-- ----------------------------------------------------------------------------

-- signups — at most one per event
create table if not exists public.signups (
    id uuid primary key default gen_random_uuid(),
    event_id uuid not null unique references public.events(id) on delete cascade,
    description text,
    -- Overall limit; only meaningful when the sign-up has no spots.
    -- null = no limit.
    capacity int check (capacity is null or capacity > 0),
    reminder_sent_at timestamptz,
    report_sent_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- signup_spots — optional subdivisions of a sign-up
create table if not exists public.signup_spots (
    id uuid primary key default gen_random_uuid(),
    signup_id uuid not null references public.signups(id) on delete cascade,
    name text,
    starts_at timestamptz,
    ends_at timestamptz,
    capacity int check (capacity is null or capacity > 0),   -- null = no limit
    sort_order int not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint signup_spots_name_or_time_check
        check (name is not null or starts_at is not null),
    constraint signup_spots_ends_after_starts_check
        check (ends_at is null or (starts_at is not null and ends_at > starts_at)),
    -- Lets registrations reference (spot, signup) together.
    constraint signup_spots_id_signup_id_key unique (id, signup_id)
);

create index if not exists idx_signup_spots_signup_id on public.signup_spots(signup_id);

-- Empty/whitespace name counts as null (trimmed on save), so the
-- name-or-time check above can't be satisfied by "   ".
create or replace function public.signup_spots_normalize()
returns trigger
language plpgsql
as $$
begin
    new.name := nullif(btrim(new.name), '');
    return new;
end;
$$;

drop trigger if exists trg_signup_spots_normalize on public.signup_spots;
create trigger trg_signup_spots_normalize
    before insert or update on public.signup_spots
    for each row execute procedure public.signup_spots_normalize();

-- volunteers — directory, one record per person
create table if not exists public.volunteers (
    id uuid primary key default gen_random_uuid(),
    full_name text not null check (btrim(full_name) <> ''),
    email text,
    phone text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists volunteers_email_lower_key
    on public.volunteers (lower(email)) where email is not null;

-- signup_registrations — created now so constraints are settled; nothing
-- writes to it in step 1.
create table if not exists public.signup_registrations (
    id uuid primary key default gen_random_uuid(),
    signup_id uuid not null references public.signups(id) on delete cascade,
    spot_id uuid,                               -- null when the sign-up has no spots
    volunteer_id uuid not null references public.volunteers(id) on delete restrict,
    places int not null default 1 check (places between 1 and 4),
    other_names text,
    edit_token_hash text,
    source text not null check (source in ('public', 'admin')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    -- The spot must belong to the same sign-up, and a spot with registrations
    -- can't be deleted. NO ACTION (rather than RESTRICT) is deliberate: it
    -- blocks a direct spot delete exactly the same way, but is checked at the
    -- end of the statement, so deleting a whole event/sign-up still cascades
    -- cleanly (its registrations are removed in the same statement).
    constraint signup_registrations_spot_fkey
        foreign key (spot_id, signup_id)
        references public.signup_spots(id, signup_id)
        on delete no action
);

create index if not exists idx_signup_registrations_signup_id on public.signup_registrations(signup_id);
create index if not exists idx_signup_registrations_spot_id on public.signup_registrations(spot_id);
create index if not exists idx_signup_registrations_volunteer_id on public.signup_registrations(volunteer_id);

-- coordinators — one global list
create table if not exists public.coordinators (
    id uuid primary key default gen_random_uuid(),
    full_name text not null check (btrim(full_name) <> ''),
    email text not null check (btrim(email) <> ''),
    created_at timestamptz not null default now()
);

create unique index if not exists coordinators_email_lower_key
    on public.coordinators (lower(email));

-- signup_coordinators — each sign-up's ticked subset
create table if not exists public.signup_coordinators (
    signup_id uuid not null references public.signups(id) on delete cascade,
    coordinator_id uuid not null references public.coordinators(id) on delete cascade,
    primary key (signup_id, coordinator_id)
);

create index if not exists idx_signup_coordinators_coordinator_id
    on public.signup_coordinators(coordinator_id);

-- updated_at triggers (reuse existing public.set_updated_at)
do $$
declare
    t text;
begin
    for t in select unnest(array['signups', 'signup_spots', 'volunteers', 'signup_registrations']) loop
        execute format(
            'drop trigger if exists trg_%I_updated_at on public.%I;
             create trigger trg_%I_updated_at
                 before update on public.%I
                 for each row execute procedure public.set_updated_at();',
            t, t, t, t
        );
    end loop;
end $$;


-- ----------------------------------------------------------------------------
-- 3. Row-Level Security — admin only, no anon access at all
-- ----------------------------------------------------------------------------
do $$
declare
    t text;
begin
    for t in select unnest(array[
        'signups', 'signup_spots', 'volunteers',
        'signup_registrations', 'coordinators', 'signup_coordinators'
    ]) loop
        execute format('alter table public.%I enable row level security;', t);
        -- Belt and braces: the anon role gets no table privileges either.
        execute format('revoke all on public.%I from anon;', t);
        execute format('drop policy if exists %I on public.%I;', t || '_admin_all', t);
        execute format(
            'create policy %I on public.%I
                 for all using (public.is_admin()) with check (public.is_admin());',
            t || '_admin_all', t
        );
    end loop;
end $$;


-- ----------------------------------------------------------------------------
-- 4. Guard: can't switch an event away from 'internal' while it has
--    registrations. (The admin UI checks too; this is the backstop.)
-- ----------------------------------------------------------------------------
create or replace function public.events_guard_signup_mode()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
    if old.signup_mode = 'internal'
       and new.signup_mode <> 'internal'
       and exists (
           select 1
             from public.signup_registrations r
             join public.signups s on s.id = r.signup_id
            where s.event_id = new.id
       )
    then
        raise exception 'This event''s sign-up has volunteers registered. Remove them before switching away from the built-in sign-up.'
            using errcode = 'P0001', hint = 'signup_has_registrations';
    end if;
    return new;
end;
$$;

drop trigger if exists trg_events_guard_signup_mode on public.events;
create trigger trg_events_guard_signup_mode
    before update of signup_mode on public.events
    for each row execute procedure public.events_guard_signup_mode();


-- ----------------------------------------------------------------------------
-- 5. copy_signup — the single, all-or-nothing copy
-- ----------------------------------------------------------------------------
-- Copies description, overall limit, spots (name, capacity, order, times) and
-- coordinator ticks from the source event's sign-up to the target event.
-- Never copies registrations or reminder/report sent-at timestamps.
--
-- If the target already has a sign-up (Copy sign-up from…), it is REPLACED —
-- allowed only while it has no registrations. Otherwise one is created.
-- The target event is set to signup_mode = 'internal' (signup_url cleared).
--
-- Date shift is wall-clock based in America/New_York: each spot keeps the same
-- number of calendar days before/after its event's local date and the same
-- local time of day, so 7:30 AM stays 7:30 AM across a DST change.
--
-- A function call is a single transaction: any error leaves nothing behind.
-- SECURITY INVOKER: runs under the caller's RLS (admins only), plus an
-- explicit admin check.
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
           set description = v_src_signup.description,
               capacity    = v_src_signup.capacity
         where id = v_tgt_id;

        delete from public.signup_spots        where signup_id = v_tgt_id;
        delete from public.signup_coordinators where signup_id = v_tgt_id;
    else
        insert into public.signups (event_id, description, capacity)
        values (p_target_event_id, v_src_signup.description, v_src_signup.capacity)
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

commit;

-- ============================================================================
-- Post-run checks (optional; run after the above)
-- ============================================================================
-- Backfill: these two numbers must match.
--   select count(*) filter (where signup_mode = 'external') as external_mode,
--          count(*) filter (where signup_url is not null)  as with_url
--     from public.events;
-- ============================================================================
