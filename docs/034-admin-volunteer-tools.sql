-- ============================================================================
-- kofcwebsite — Volunteer sign-up, step 4 (034): admin volunteer tools
-- ============================================================================
-- Run in Supabase Studio > SQL Editor (one run, whole file), after 033c.
--
--   1. volunteers.hidden, coordinators.hidden (default false).
--   2. A new registration (public, admin or import) un-hides its volunteer.
--   3. signup_coordinators.coordinator_id: ON DELETE CASCADE -> RESTRICT, so a
--      coordinator ticked on any sign-up can't be deleted (history kept).
--      The signup_id side stays CASCADE.
--   4. copy_signup no longer copies ticks of hidden coordinators.
--   5. Admin-only functions (is_admin(), or service_role for scripts):
--        admin_add_registration      — §11 matching, capacity with override
--        admin_update_registration   — move/edit + the volunteer's contact
--        admin_remove_registration
--        admin_update_volunteer      — directory record (email must be free)
--        admin_search_volunteers     — type-ahead, hidden excluded
--        admin_set_coordinator_hidden — hiding unticks upcoming sign-ups
--      Every registration change takes the same signups-row FOR UPDATE lock
--      as register_for_signup, so admin and public changes can't overbook
--      each other. Contact requirements are NOT enforced for admins (§3).
--
-- Wrapped in a transaction: if anything fails, nothing is applied.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Hidden flags
-- ----------------------------------------------------------------------------
alter table public.volunteers   add column if not exists hidden boolean not null default false;
alter table public.coordinators add column if not exists hidden boolean not null default false;


-- ----------------------------------------------------------------------------
-- 2. Signing up again makes a hidden volunteer visible
-- ----------------------------------------------------------------------------
create or replace function public.signup_registrations_unhide_volunteer()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    update public.volunteers set hidden = false where id = new.volunteer_id and hidden;
    return new;
end;
$$;

drop trigger if exists trg_signup_registrations_unhide on public.signup_registrations;
create trigger trg_signup_registrations_unhide
    after insert on public.signup_registrations
    for each row execute procedure public.signup_registrations_unhide_volunteer();


-- ----------------------------------------------------------------------------
-- 3. Keep coordinator history: coordinator_id ON DELETE RESTRICT
-- ----------------------------------------------------------------------------
do $$
declare
    v_name text;
begin
    for v_name in
        select c.conname
          from pg_constraint c
          join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
         where c.conrelid = 'public.signup_coordinators'::regclass
           and c.contype = 'f'
           and a.attname = 'coordinator_id'
    loop
        execute format('alter table public.signup_coordinators drop constraint %I', v_name);
    end loop;
end;
$$;

alter table public.signup_coordinators
    add constraint signup_coordinators_coordinator_id_fkey
    foreign key (coordinator_id) references public.coordinators(id) on delete restrict;


-- ----------------------------------------------------------------------------
-- 4. copy_signup — skips hidden coordinators (otherwise as in 032b)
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
               phone_required = v_src_signup.phone_required
         where id = v_tgt_id;

        delete from public.signup_spots        where signup_id = v_tgt_id;
        delete from public.signup_coordinators where signup_id = v_tgt_id;
    else
        insert into public.signups (event_id, instructions, capacity, email_required, phone_required)
        values (p_target_event_id, v_src_signup.instructions, v_src_signup.capacity,
                v_src_signup.email_required, v_src_signup.phone_required)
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


-- ----------------------------------------------------------------------------
-- 5. Admin functions
-- ----------------------------------------------------------------------------

create or replace function public.admin_allowed()
returns boolean
language sql
stable
set search_path = public
as $$
    select public.is_admin() or coalesce(auth.role(), '') = 'service_role';
$$;

-- Shared input checks for name/email/phone/places/other/note. Returns a status
-- object on a problem, null when everything is fine.
create or replace function public.admin_check_registration_input(
    p_name text, p_email text, p_phone text, p_places int, p_other text, p_note text
)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
begin
    if p_name is null then
        return jsonb_build_object('status', 'invalid', 'field', 'name', 'message', 'Enter a name.');
    end if;
    if char_length(p_name) > 120 then
        return jsonb_build_object('status', 'invalid', 'field', 'name', 'message', 'That name is too long.');
    end if;
    if p_email is not null and (char_length(p_email) > 254 or p_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
        return jsonb_build_object('status', 'invalid_email', 'field', 'email');
    end if;
    if p_phone is not null and (char_length(p_phone) > 40 or coalesce(char_length(public.phone_digits(p_phone)), 0) < 10) then
        return jsonb_build_object('status', 'invalid_phone', 'field', 'phone');
    end if;
    if p_places is null or p_places < 1 or p_places > 4 then
        return jsonb_build_object('status', 'invalid', 'field', 'places', 'message', 'Choose between 1 and 4 people.');
    end if;
    if p_other is not null and char_length(p_other) > 300 then
        return jsonb_build_object('status', 'invalid', 'field', 'other_names', 'message', 'Other names are too long.');
    end if;
    if p_note is not null and char_length(p_note) > 1000 then
        return jsonb_build_object('status', 'invalid', 'field', 'note', 'message', 'Please keep the note under 1,000 characters.');
    end if;
    return null;
end;
$$;

-- Capacity check for p_places more people on a spot (or the whole event),
-- not counting p_exclude_reg. Returns an over_capacity status or null.
-- Caller holds the signups-row lock.
create or replace function public.admin_capacity_problem(
    p_signup_id uuid, p_spot_id uuid, p_places int, p_exclude_reg uuid
)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
declare
    v_capacity int;
    v_filled   int;
begin
    if p_spot_id is not null then
        select capacity into v_capacity from public.signup_spots where id = p_spot_id;
        select coalesce(sum(places), 0) into v_filled
          from public.signup_registrations
         where spot_id = p_spot_id and id is distinct from p_exclude_reg;
    else
        select capacity into v_capacity from public.signups where id = p_signup_id;
        select coalesce(sum(places), 0) into v_filled
          from public.signup_registrations
         where signup_id = p_signup_id and id is distinct from p_exclude_reg;
    end if;
    if v_capacity is not null and v_filled + p_places > v_capacity then
        return jsonb_build_object('status', 'over_capacity',
            'capacity', v_capacity, 'filled', v_filled, 'after', v_filled + p_places,
            'spot_id', p_spot_id);
    end if;
    return null;
end;
$$;

-- ── Add a volunteer to a sign-up (admin) ─────────────────────────────────────
-- Statuses: ok {registration_id, volunteer_id, matched: email|phone|new}
--   forbidden · not_found · spot_required · invalid {field, message} ·
--   invalid_email · invalid_phone · already_registered (same email, same spot) ·
--   possible_duplicate_name {name} (unless p_confirm_duplicate_name) ·
--   over_capacity {capacity, filled, after} (unless p_allow_over_capacity)
create or replace function public.admin_add_registration(
    p_signup_id uuid,
    p_spot_id uuid,
    p_full_name text,
    p_email text,
    p_phone text,
    p_places int,
    p_other_names text,
    p_note text,
    p_allow_over_capacity boolean default false,
    p_confirm_duplicate_name boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_name      text := nullif(btrim(p_full_name), '');
    v_email     text := nullif(btrim(p_email), '');
    v_phone     text := nullif(btrim(p_phone), '');
    v_digits    text := public.phone_digits(p_phone);
    v_places    int  := coalesce(p_places, 1);
    v_other     text := nullif(btrim(p_other_names), '');
    v_note      text := nullif(btrim(p_note), '');
    v_signup    public.signups%rowtype;
    v_has_spots boolean;
    v_problem   jsonb;
    v_same_name text;
    v_volunteer uuid;
    v_matched   text;
    v_reg       uuid;
begin
    if not public.admin_allowed() then
        return jsonb_build_object('status', 'forbidden');
    end if;

    v_problem := public.admin_check_registration_input(v_name, v_email, v_phone, v_places, v_other, v_note);
    if v_problem is not null then return v_problem; end if;
    if v_places = 1 then v_other := null; end if;

    -- Same lock as register_for_signup: serializes every change to this sign-up.
    select * into v_signup from public.signups where id = p_signup_id for update;
    if not found then
        return jsonb_build_object('status', 'not_found');
    end if;

    select exists (select 1 from public.signup_spots where signup_id = v_signup.id) into v_has_spots;
    if v_has_spots and p_spot_id is null then
        return jsonb_build_object('status', 'spot_required');
    end if;
    if p_spot_id is not null and not exists (
        select 1 from public.signup_spots where id = p_spot_id and signup_id = v_signup.id
    ) then
        return jsonb_build_object('status', 'not_found');
    end if;

    -- Same email on the same spot: refused.
    if v_email is not null and exists (
        select 1
          from public.signup_registrations r
          join public.volunteers v on v.id = r.volunteer_id
         where r.signup_id = v_signup.id
           and r.spot_id is not distinct from p_spot_id
           and lower(v.email) = lower(v_email)
    ) then
        return jsonb_build_object('status', 'already_registered');
    end if;

    -- Same name on the same spot: soft warning.
    if not coalesce(p_confirm_duplicate_name, false) then
        select r.full_name into v_same_name
          from public.signup_registrations r
         where r.signup_id = v_signup.id
           and r.spot_id is not distinct from p_spot_id
           and public.normalize_person_name(r.full_name) = public.normalize_person_name(v_name)
         order by r.created_at
         limit 1;
        if found then
            return jsonb_build_object('status', 'possible_duplicate_name', 'name', v_same_name);
        end if;
    end if;

    -- Capacity: warn; admins may override.
    if not coalesce(p_allow_over_capacity, false) then
        v_problem := public.admin_capacity_problem(v_signup.id, p_spot_id, v_places, null);
        if v_problem is not null then return v_problem; end if;
    end if;

    -- Volunteer directory (§11), exactly as register_for_signup.
    if v_email is not null then
        select id into v_volunteer from public.volunteers where lower(email) = lower(v_email);
        v_matched := case when found then 'email' else 'new' end;
        insert into public.volunteers (full_name, email, phone)
        values (v_name, v_email, v_phone)
        on conflict ((lower(email))) where email is not null
        do update set full_name = excluded.full_name,
                      email     = excluded.email,
                      phone     = coalesce(excluded.phone, public.volunteers.phone)
        returning id into v_volunteer;
    elsif v_digits is not null then
        select id into v_volunteer
          from public.volunteers
         where public.phone_digits(phone) = v_digits
           and public.normalize_person_name(full_name) = public.normalize_person_name(v_name)
         order by updated_at desc
         limit 1
           for update;
        if found then
            v_matched := 'phone';
            update public.volunteers set full_name = v_name, phone = v_phone where id = v_volunteer;
        else
            v_matched := 'new';
            insert into public.volunteers (full_name, phone) values (v_name, v_phone)
            returning id into v_volunteer;
        end if;
    else
        v_matched := 'new';
        insert into public.volunteers (full_name) values (v_name)
        returning id into v_volunteer;
    end if;

    insert into public.signup_registrations
        (signup_id, spot_id, volunteer_id, full_name, places, other_names, note, source)
    values
        (v_signup.id, p_spot_id, v_volunteer, v_name, v_places, v_other, v_note, 'admin')
    returning id into v_reg;

    return jsonb_build_object('status', 'ok', 'registration_id', v_reg,
                              'volunteer_id', v_volunteer, 'matched', v_matched);
end;
$$;

-- ── Edit a registration (admin) ──────────────────────────────────────────────
-- Also updates the volunteer record: name (latest details win), email, phone.
-- Email/phone are taken as given (blank clears). An email owned by another
-- volunteer is refused (email_taken).
-- Statuses: ok · forbidden · not_found · spot_required · invalid · invalid_email ·
--   invalid_phone · email_taken · already_registered · possible_duplicate_name ·
--   over_capacity
create or replace function public.admin_update_registration(
    p_registration_id uuid,
    p_spot_id uuid,
    p_full_name text,
    p_places int,
    p_other_names text,
    p_note text,
    p_email text,
    p_phone text,
    p_allow_over_capacity boolean default false,
    p_confirm_duplicate_name boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_name      text := nullif(btrim(p_full_name), '');
    v_email     text := nullif(btrim(p_email), '');
    v_phone     text := nullif(btrim(p_phone), '');
    v_places    int  := coalesce(p_places, 1);
    v_other     text := nullif(btrim(p_other_names), '');
    v_note      text := nullif(btrim(p_note), '');
    v_reg       public.signup_registrations%rowtype;
    v_signup    public.signups%rowtype;
    v_has_spots boolean;
    v_problem   jsonb;
    v_same_name text;
    v_moved     boolean;
begin
    if not public.admin_allowed() then
        return jsonb_build_object('status', 'forbidden');
    end if;

    v_problem := public.admin_check_registration_input(v_name, v_email, v_phone, v_places, v_other, v_note);
    if v_problem is not null then return v_problem; end if;
    if v_places = 1 then v_other := null; end if;

    select * into v_reg from public.signup_registrations where id = p_registration_id;
    if not found then
        return jsonb_build_object('status', 'not_found');
    end if;
    select * into v_signup from public.signups where id = v_reg.signup_id for update;
    -- Re-read under the lock.
    select * into v_reg from public.signup_registrations where id = p_registration_id;
    if not found then
        return jsonb_build_object('status', 'not_found');
    end if;

    select exists (select 1 from public.signup_spots where signup_id = v_signup.id) into v_has_spots;
    if v_has_spots and p_spot_id is null then
        return jsonb_build_object('status', 'spot_required');
    end if;
    if p_spot_id is not null and not exists (
        select 1 from public.signup_spots where id = p_spot_id and signup_id = v_signup.id
    ) then
        return jsonb_build_object('status', 'not_found');
    end if;
    v_moved := v_reg.spot_id is distinct from p_spot_id;

    -- Email must not belong to another volunteer.
    if v_email is not null and exists (
        select 1 from public.volunteers
         where lower(email) = lower(v_email) and id <> v_reg.volunteer_id
    ) then
        return jsonb_build_object('status', 'email_taken');
    end if;

    -- Same email already on the target spot (another registration).
    if v_email is not null and exists (
        select 1
          from public.signup_registrations r
          join public.volunteers v on v.id = r.volunteer_id
         where r.signup_id = v_signup.id
           and r.id <> v_reg.id
           and r.spot_id is not distinct from p_spot_id
           and lower(v.email) = lower(v_email)
    ) then
        return jsonb_build_object('status', 'already_registered');
    end if;

    -- Same name on the target spot: only when moving or renaming.
    if not coalesce(p_confirm_duplicate_name, false)
       and (v_moved or public.normalize_person_name(v_name) <> public.normalize_person_name(v_reg.full_name)) then
        select r.full_name into v_same_name
          from public.signup_registrations r
         where r.signup_id = v_signup.id
           and r.id <> v_reg.id
           and r.spot_id is not distinct from p_spot_id
           and public.normalize_person_name(r.full_name) = public.normalize_person_name(v_name)
         order by r.created_at
         limit 1;
        if found then
            return jsonb_build_object('status', 'possible_duplicate_name', 'name', v_same_name);
        end if;
    end if;

    -- Capacity: only when moving or adding people.
    if not coalesce(p_allow_over_capacity, false) and (v_moved or v_places > v_reg.places) then
        v_problem := public.admin_capacity_problem(v_signup.id, p_spot_id, v_places, v_reg.id);
        if v_problem is not null then return v_problem; end if;
    end if;

    update public.volunteers
       set full_name = v_name, email = v_email, phone = v_phone
     where id = v_reg.volunteer_id;

    update public.signup_registrations
       set spot_id = p_spot_id, full_name = v_name, places = v_places,
           other_names = v_other, note = v_note
     where id = v_reg.id;

    return jsonb_build_object('status', 'ok', 'registration_id', v_reg.id, 'volunteer_id', v_reg.volunteer_id);
end;
$$;

-- ── Remove a registration (admin) ────────────────────────────────────────────
create or replace function public.admin_remove_registration(p_registration_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_signup_id uuid;
begin
    if not public.admin_allowed() then
        return jsonb_build_object('status', 'forbidden');
    end if;
    select signup_id into v_signup_id from public.signup_registrations where id = p_registration_id;
    if not found then
        return jsonb_build_object('status', 'not_found');
    end if;
    perform 1 from public.signups where id = v_signup_id for update;
    delete from public.signup_registrations where id = p_registration_id;
    if not found then
        return jsonb_build_object('status', 'not_found');
    end if;
    return jsonb_build_object('status', 'ok');
end;
$$;

-- ── Edit a volunteer record (Volunteers screen) ──────────────────────────────
-- Email/phone taken as given (blank clears). Statuses: ok · forbidden ·
-- not_found · invalid · invalid_email · invalid_phone · email_taken
create or replace function public.admin_update_volunteer(
    p_volunteer_id uuid,
    p_full_name text,
    p_email text,
    p_phone text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_name    text := nullif(btrim(p_full_name), '');
    v_email   text := nullif(btrim(p_email), '');
    v_phone   text := nullif(btrim(p_phone), '');
    v_problem jsonb;
begin
    if not public.admin_allowed() then
        return jsonb_build_object('status', 'forbidden');
    end if;
    v_problem := public.admin_check_registration_input(v_name, v_email, v_phone, 1, null, null);
    if v_problem is not null then return v_problem; end if;
    if not exists (select 1 from public.volunteers where id = p_volunteer_id) then
        return jsonb_build_object('status', 'not_found');
    end if;
    if v_email is not null and exists (
        select 1 from public.volunteers where lower(email) = lower(v_email) and id <> p_volunteer_id
    ) then
        return jsonb_build_object('status', 'email_taken');
    end if;
    update public.volunteers set full_name = v_name, email = v_email, phone = v_phone
     where id = p_volunteer_id;
    return jsonb_build_object('status', 'ok');
end;
$$;

-- ── Directory search for "Add volunteer" (hidden excluded) ───────────────────
-- Name or email contains the text; or the phone contains the typed digits
-- (3+ digits). Top 10, name order.
create or replace function public.admin_search_volunteers(p_query text)
returns table (id uuid, full_name text, email text, phone text)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
    v_q      text := nullif(btrim(p_query), '');
    v_digits text := regexp_replace(coalesce(p_query, ''), '\D', '', 'g');
    v_like   text;
begin
    if not public.admin_allowed() or v_q is null or char_length(v_q) < 2 then
        return;
    end if;
    v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    return query
        select v.id, v.full_name, v.email, v.phone
          from public.volunteers v
         where not v.hidden
           and (v.full_name ilike v_like
                or v.email ilike v_like
                or (char_length(v_digits) >= 3 and public.phone_digits(v.phone) like '%' || v_digits || '%'))
         order by lower(v.full_name), v.created_at
         limit 10;
end;
$$;

-- ── Hide / unhide a coordinator ──────────────────────────────────────────────
-- Hiding unticks them from upcoming sign-ups (events not yet started); past
-- ticks stay as history. Returns {status, unticked}.
create or replace function public.admin_set_coordinator_hidden(p_coordinator_id uuid, p_hidden boolean)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_unticked int := 0;
begin
    if not public.admin_allowed() then
        return jsonb_build_object('status', 'forbidden');
    end if;
    update public.coordinators set hidden = coalesce(p_hidden, false) where id = p_coordinator_id;
    if not found then
        return jsonb_build_object('status', 'not_found');
    end if;
    if p_hidden then
        delete from public.signup_coordinators sc
         using public.signups s, public.events e
         where sc.coordinator_id = p_coordinator_id
           and s.id = sc.signup_id
           and e.id = s.event_id
           and e.starts_at > now();
        get diagnostics v_unticked = row_count;
    end if;
    return jsonb_build_object('status', 'ok', 'unticked', v_unticked);
end;
$$;


-- ----------------------------------------------------------------------------
-- Execute rights: signed-in users (the functions check is_admin()) and
-- service_role; never anon.
-- ----------------------------------------------------------------------------
revoke all on function public.admin_allowed() from public, anon;
revoke all on function public.admin_check_registration_input(text, text, text, int, text, text) from public, anon;
revoke all on function public.admin_capacity_problem(uuid, uuid, int, uuid) from public, anon;
revoke all on function public.admin_add_registration(uuid, uuid, text, text, text, int, text, text, boolean, boolean) from public, anon;
revoke all on function public.admin_update_registration(uuid, uuid, text, int, text, text, text, text, boolean, boolean) from public, anon;
revoke all on function public.admin_remove_registration(uuid) from public, anon;
revoke all on function public.admin_update_volunteer(uuid, text, text, text) from public, anon;
revoke all on function public.admin_search_volunteers(text) from public, anon;
revoke all on function public.admin_set_coordinator_hidden(uuid, boolean) from public, anon;

grant execute on function public.admin_allowed() to authenticated, service_role;
grant execute on function public.admin_check_registration_input(text, text, text, int, text, text) to authenticated, service_role;
grant execute on function public.admin_capacity_problem(uuid, uuid, int, uuid) to authenticated, service_role;
grant execute on function public.admin_add_registration(uuid, uuid, text, text, text, int, text, text, boolean, boolean) to authenticated, service_role;
grant execute on function public.admin_update_registration(uuid, uuid, text, int, text, text, text, text, boolean, boolean) to authenticated, service_role;
grant execute on function public.admin_remove_registration(uuid) to authenticated, service_role;
grant execute on function public.admin_update_volunteer(uuid, text, text, text) to authenticated, service_role;
grant execute on function public.admin_search_volunteers(text) to authenticated, service_role;
grant execute on function public.admin_set_coordinator_hidden(uuid, boolean) to authenticated, service_role;

commit;
