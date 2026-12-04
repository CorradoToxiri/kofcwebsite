-- ============================================================================
-- kofcwebsite — Volunteer sign-up, step 2 polish (032b): database side
-- ============================================================================
-- Run in Supabase Studio > SQL Editor (one run, whole file), after 032.
--
-- What this does:
--   1. Contact requirements per sign-up: signups.email_required and
--      signups.phone_required (default false = Optional).
--        - copy_signup copies both
--        - get_public_signup returns both
--        - register_for_signup enforces them (public sign-ups only), and any
--          phone given must have at least 10 digits
--      Admin-entered registrations are not checked (034 warns only), and
--      existing registrations are untouched.
--   2. No-spot vs spots backstop, both directions (triggers):
--        - a spot can't be added while the sign-up has whole-event
--          (spot_id null) registrations
--        - a whole-event registration can't be saved while the sign-up has spots
--      Both lock the sign-up row, like register_for_signup, so the two can't
--      slip past each other concurrently.
--
-- Wrapped in a transaction: if anything fails, nothing is applied.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0. Safety check: existing data must already follow rule 2
-- ----------------------------------------------------------------------------
do $$
declare
    v_bad int;
begin
    select count(*) into v_bad
      from public.signups s
     where exists (select 1 from public.signup_spots sp where sp.signup_id = s.id)
       and exists (select 1 from public.signup_registrations r
                    where r.signup_id = s.id and r.spot_id is null);
    if v_bad > 0 then
        raise exception '% sign-up(s) have both spots and whole-event registrations. Fix those first; nothing was changed.', v_bad;
    end if;
end;
$$;


-- ----------------------------------------------------------------------------
-- 1a. Columns
-- ----------------------------------------------------------------------------
alter table public.signups
    add column if not exists email_required boolean not null default false,
    add column if not exists phone_required boolean not null default false;

comment on column public.signups.email_required is
    'Public form: email is required (true) or optional (false). Admin-entered registrations are not checked.';
comment on column public.signups.phone_required is
    'Public form: mobile phone is required (true) or optional (false). Admin-entered registrations are not checked.';


-- ----------------------------------------------------------------------------
-- 1b. copy_signup — now also copies the contact requirements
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
-- 2. No-spot vs spots backstop
-- ----------------------------------------------------------------------------
-- Errors carry a hint the admin UI maps to a plain message:
--   whole_event_registrations  (adding a spot)
--   signup_has_spots           (whole-event registration)

create or replace function public.signup_spots_guard_whole_event()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_places int;
begin
    -- Serialize with registrations for the same sign-up.
    perform 1 from public.signups where id = new.signup_id for no key update;

    select coalesce(sum(places), 0) into v_places
      from public.signup_registrations
     where signup_id = new.signup_id and spot_id is null;

    if v_places > 0 then
        raise exception '% % already signed up for the event as a whole, so spots can''t be added.',
                v_places, case when v_places = 1 then 'person is' else 'people are' end
            using errcode = 'P0001', hint = 'whole_event_registrations';
    end if;
    return new;
end;
$$;

drop trigger if exists trg_signup_spots_guard_whole_event on public.signup_spots;
create trigger trg_signup_spots_guard_whole_event
    before insert or update of signup_id on public.signup_spots
    for each row execute procedure public.signup_spots_guard_whole_event();


create or replace function public.signup_registrations_guard_spots()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
    if new.spot_id is not null then
        return new;
    end if;

    -- Serialize with spot inserts for the same sign-up.
    perform 1 from public.signups where id = new.signup_id for no key update;

    if exists (select 1 from public.signup_spots where signup_id = new.signup_id) then
        raise exception 'This sign-up has spots, so every registration needs a spot.'
            using errcode = 'P0001', hint = 'signup_has_spots';
    end if;
    return new;
end;
$$;

drop trigger if exists trg_signup_registrations_guard_spots on public.signup_registrations;
create trigger trg_signup_registrations_guard_spots
    before insert or update of spot_id, signup_id on public.signup_registrations
    for each row execute procedure public.signup_registrations_guard_spots();


-- ----------------------------------------------------------------------------
-- 1c. get_public_signup — now returns email_required / phone_required
-- ----------------------------------------------------------------------------
create or replace function public.get_public_signup(p_slug text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
    v_event   public.events%rowtype;
    v_signup  public.signups%rowtype;
    v_closes  timestamptz;
    v_state   text;
    v_spots   jsonb;
    v_whole   jsonb;
begin
    select * into v_event
      from public.events
     where slug = p_slug and is_published and signup_mode = 'internal';
    if not found then
        return null;
    end if;

    select * into v_signup from public.signups where event_id = v_event.id;
    if not found then
        return null;
    end if;

    -- Sign-ups close at the deadline; with no deadline, at event start.
    v_closes := coalesce(v_event.signup_deadline, v_event.starts_at);
    v_state := case
        when now() < v_closes then 'open'
        when v_event.signup_deadline is not null then 'deadline'
        else 'started'
    end;

    -- Spots, with places filled and public names ("Mark Rossi +1").
    select coalesce(jsonb_agg(jsonb_build_object(
               'id', sp.id,
               'name', sp.name,
               'starts_at', sp.starts_at,
               'ends_at', sp.ends_at,
               'capacity', sp.capacity,
               'sort_order', sp.sort_order,
               'filled', coalesce(r.filled, 0),
               'names', coalesce(r.names, '[]'::jsonb)
           ) order by sp.sort_order), '[]'::jsonb)
      into v_spots
      from public.signup_spots sp
      left join lateral (
          select sum(reg.places)::int as filled,
                 jsonb_agg(
                     v.full_name || case when reg.places > 1 then ' +' || (reg.places - 1) else '' end
                     order by reg.created_at
                 ) as names
            from public.signup_registrations reg
            join public.volunteers v on v.id = reg.volunteer_id
           where reg.spot_id = sp.id
      ) r on true
     where sp.signup_id = v_signup.id;

    -- No spots: one group for the whole event, with the overall limit.
    if jsonb_array_length(v_spots) = 0 then
        select jsonb_build_object(
                   'capacity', v_signup.capacity,
                   'filled', coalesce(sum(reg.places), 0)::int,
                   'names', coalesce(jsonb_agg(
                       v.full_name || case when reg.places > 1 then ' +' || (reg.places - 1) else '' end
                       order by reg.created_at
                   ) filter (where reg.id is not null), '[]'::jsonb)
               )
          into v_whole
          from public.signup_registrations reg
          join public.volunteers v on v.id = reg.volunteer_id
         where reg.signup_id = v_signup.id;
    end if;

    return jsonb_build_object(
        'event', jsonb_build_object(
            'slug', v_event.slug,
            'title', v_event.title,
            'starts_at', v_event.starts_at,
            'ends_at', v_event.ends_at,
            'location_name', v_event.location_name,
            'location_address', v_event.location_address,
            'location_map_url', v_event.location_map_url,
            'description', v_event.description,
            'signup_deadline', v_event.signup_deadline
        ),
        'signup', jsonb_build_object(
            'instructions', v_signup.instructions,
            'capacity', v_signup.capacity,
            'state', v_state,
            'email_required', v_signup.email_required,
            'phone_required', v_signup.phone_required
        ),
        'spots', v_spots,
        'whole_event', v_whole
    );
end;
$$;


-- ----------------------------------------------------------------------------
-- 1d. register_for_signup — contact requirements + 10-digit phones
-- ----------------------------------------------------------------------------
-- Returns jsonb { status, ... }. Statuses:
--   ok                  + registration_id, places, spot {name, starts_at, ends_at} | null
--   rate_limited
--   not_found           event unknown / unpublished / not built-in
--   closed              + reason 'deadline' | 'started'
--   invalid             + field, message (bad input; the page validates first)
--   invalid_email       + field 'email'  (not a valid address)
--   invalid_phone       + field 'phone'  (fewer than 10 digits)
--   email_required      + field 'email'  (this sign-up requires an email)
--   phone_required      + field 'phone'  (this sign-up requires a phone)
--   spot_required       the sign-up has spots and none was chosen
--   already_registered  this email is already signed up for this event
--   full                no places left
--   not_enough_places   + places_left
-- Never raises for these cases, so the rate-limit record is kept.
create or replace function public.register_for_signup(
    p_slug text,
    p_spot_id uuid,
    p_full_name text,
    p_email text,
    p_phone text,
    p_places int,
    p_other_names text,
    p_note text,
    p_rate_key text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_name        text := nullif(btrim(p_full_name), '');
    v_email       text := nullif(btrim(p_email), '');
    v_phone       text := nullif(btrim(p_phone), '');
    v_digits      text := public.phone_digits(p_phone);
    v_places      int  := coalesce(p_places, 1);
    v_other       text := nullif(btrim(p_other_names), '');
    v_note        text := nullif(btrim(p_note), '');
    v_event       public.events%rowtype;
    v_signup      public.signups%rowtype;
    v_spot        public.signup_spots%rowtype;
    v_has_spots   boolean;
    v_capacity    int;
    v_filled      int;
    v_left        int;
    v_volunteer   uuid;
    v_reg         uuid;
begin
    -- 1. Rate limit: max 10 attempts per key per 10 minutes.
    if not public.check_rate_limit(p_rate_key, 'signup', 10, interval '10 minutes') then
        return jsonb_build_object('status', 'rate_limited');
    end if;

    -- 2. Input (the page validates first; this is the backstop).
    if v_name is null then
        return jsonb_build_object('status', 'invalid', 'field', 'name', 'message', 'Please enter your name.');
    end if;
    if char_length(v_name) > 120 then
        return jsonb_build_object('status', 'invalid', 'field', 'name', 'message', 'That name is too long.');
    end if;
    if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
        return jsonb_build_object('status', 'invalid_email', 'field', 'email');
    end if;
    -- Any phone given must have at least 10 digits (a leading US "1" doesn't count).
    if v_phone is not null and (char_length(v_phone) > 40 or coalesce(char_length(v_digits), 0) < 10) then
        return jsonb_build_object('status', 'invalid_phone', 'field', 'phone');
    end if;
    if v_places < 1 or v_places > 4 then
        return jsonb_build_object('status', 'invalid', 'field', 'places', 'message', 'Choose between 1 and 4 people.');
    end if;
    if v_places = 1 then
        v_other := null;
    end if;
    if v_other is not null and char_length(v_other) > 300 then
        return jsonb_build_object('status', 'invalid', 'field', 'other_names', 'message', 'Other names are too long.');
    end if;
    if v_note is not null and char_length(v_note) > 1000 then
        return jsonb_build_object('status', 'invalid', 'field', 'note', 'message', 'Please keep the note under 1,000 characters.');
    end if;

    -- 3. Event and sign-up. Locking the sign-up row serializes every sign-up
    --    for this event: capacity and duplicate checks below can't race.
    select * into v_event
      from public.events
     where slug = p_slug and is_published and signup_mode = 'internal';
    if not found then
        return jsonb_build_object('status', 'not_found');
    end if;

    select * into v_signup from public.signups where event_id = v_event.id for update;
    if not found then
        return jsonb_build_object('status', 'not_found');
    end if;

    -- 4. Open? (real timestamps: deadline, or event start when no deadline)
    if now() >= coalesce(v_event.signup_deadline, v_event.starts_at) then
        return jsonb_build_object('status', 'closed',
            'reason', case when v_event.signup_deadline is not null then 'deadline' else 'started' end);
    end if;

    -- 4b. Contact requirements for this sign-up (public form only).
    if v_signup.email_required and v_email is null then
        return jsonb_build_object('status', 'email_required', 'field', 'email');
    end if;
    if v_signup.phone_required and v_phone is null then
        return jsonb_build_object('status', 'phone_required', 'field', 'phone');
    end if;

    -- 5. Spot belongs to this sign-up; required when the sign-up has spots.
    select exists (select 1 from public.signup_spots where signup_id = v_signup.id) into v_has_spots;
    if v_has_spots and p_spot_id is null then
        return jsonb_build_object('status', 'spot_required');
    end if;
    if p_spot_id is not null then
        select * into v_spot
          from public.signup_spots
         where id = p_spot_id and signup_id = v_signup.id
           for update;
        if not found then
            return jsonb_build_object('status', 'invalid', 'field', 'spot', 'message', 'That spot is no longer available.');
        end if;
    end if;

    -- 6. Duplicate email (case-insensitive) for this sign-up.
    if v_email is not null and exists (
        select 1
          from public.signup_registrations r
          join public.volunteers v on v.id = r.volunteer_id
         where r.signup_id = v_signup.id
           and lower(v.email) = lower(v_email)
    ) then
        return jsonb_build_object('status', 'already_registered');
    end if;

    -- 7. Capacity (places, not registrations). Empty capacity = no limit.
    if p_spot_id is not null then
        v_capacity := v_spot.capacity;
        select coalesce(sum(places), 0) into v_filled
          from public.signup_registrations where spot_id = p_spot_id;
    else
        v_capacity := v_signup.capacity;
        select coalesce(sum(places), 0) into v_filled
          from public.signup_registrations where signup_id = v_signup.id;
    end if;
    if v_capacity is not null then
        v_left := v_capacity - v_filled;
        if v_left <= 0 then
            return jsonb_build_object('status', 'full');
        end if;
        if v_places > v_left then
            return jsonb_build_object('status', 'not_enough_places', 'places_left', v_left);
        end if;
    end if;

    -- 8. Volunteer directory (spec §11): match by email, else by phone
    --    digits, else a new record. Latest details win; a blank phone/email
    --    never wipes a stored one. Name-only sign-ups never match by name.
    if v_email is not null then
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
         order by updated_at desc
         limit 1
           for update;
        if found then
            update public.volunteers
               set full_name = v_name, phone = v_phone
             where id = v_volunteer;
        else
            insert into public.volunteers (full_name, phone)
            values (v_name, v_phone)
            returning id into v_volunteer;
        end if;
    else
        insert into public.volunteers (full_name)
        values (v_name)
        returning id into v_volunteer;
    end if;

    -- 9. The registration. (Edit tokens arrive in step 3.)
    insert into public.signup_registrations
        (signup_id, spot_id, volunteer_id, places, other_names, note, source)
    values
        (v_signup.id, p_spot_id, v_volunteer, v_places, v_other, v_note, 'public')
    returning id into v_reg;

    return jsonb_build_object(
        'status', 'ok',
        'registration_id', v_reg,
        'places', v_places,
        'spot', case when p_spot_id is null then null else jsonb_build_object(
            'name', v_spot.name, 'starts_at', v_spot.starts_at, 'ends_at', v_spot.ends_at) end
    );
end;
$$;


-- ----------------------------------------------------------------------------
-- Execute rights (unchanged from 032; restated so this file stands alone)
-- ----------------------------------------------------------------------------
revoke all on function public.get_public_signup(text) from public, anon, authenticated;
revoke all on function public.register_for_signup(text, uuid, text, text, text, int, text, text, text) from public, anon, authenticated;
grant execute on function public.get_public_signup(text) to service_role;
grant execute on function public.register_for_signup(text, uuid, text, text, text, int, text, text, text) to service_role;

commit;
