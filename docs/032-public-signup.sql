-- ============================================================================
-- kofcwebsite — Volunteer sign-up, step 2: public sign-up (database side)
-- ============================================================================
-- Run in Supabase Studio > SQL Editor (one run, whole file), after 031 / 031b.
--
-- Access model: the public site never touches the sign-up tables directly.
-- Everything goes through the functions below, which ONLY service_role may
-- execute (revoked from public, anon, authenticated). The Next.js server calls
-- them with a server-only service-role client after its own checks.
--
--   get_public_signup(slug)        -> safe JSON for the public page
--   register_for_signup(...)       -> one atomic sign-up (deadline, spot,
--                                     duplicate email, capacity with row locks,
--                                     volunteer matching, insert)
--   check_rate_limit(key, action, max, window)
--                                  -> generic limiter (reused by 033)
--
-- Wrapped in a transaction: if anything fails, nothing is applied.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- Rate limiting — hashed keys only, never raw IPs
-- ----------------------------------------------------------------------------
create table if not exists public.public_rate_limits (
    id bigint generated always as identity primary key,
    key_hash text not null,          -- HMAC of the client IP, computed by the server
    action text not null,            -- e.g. 'signup', later 'lost_link'
    created_at timestamptz not null default now()
);

create index if not exists idx_public_rate_limits_lookup
    on public.public_rate_limits (action, key_hash, created_at);
create index if not exists idx_public_rate_limits_created_at
    on public.public_rate_limits (created_at);

alter table public.public_rate_limits enable row level security;
-- No policies: nobody but service_role / SQL editor can read or write it.
revoke all on public.public_rate_limits from anon, authenticated;

-- Records one attempt and returns true if it's within the limit, false if
-- the caller has already made p_max attempts within p_window.
-- Refused attempts are not recorded (so a blocked client isn't locked out
-- forever). Rows older than a day are pruned now and then.
create or replace function public.check_rate_limit(
    p_key_hash text,
    p_action text,
    p_max int,
    p_window interval
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
    v_count int;
begin
    if p_key_hash is null or p_key_hash = '' then
        return true;                 -- no key (e.g. unknown IP): don't block
    end if;

    if random() < 0.05 then
        delete from public.public_rate_limits where created_at < now() - interval '1 day';
    end if;

    -- Serialize concurrent attempts from the same key so the count is exact.
    perform pg_advisory_xact_lock(hashtext('rate:' || p_action || ':' || p_key_hash));

    select count(*) into v_count
      from public.public_rate_limits
     where action = p_action
       and key_hash = p_key_hash
       and created_at > now() - p_window;

    if v_count >= p_max then
        return false;
    end if;

    insert into public.public_rate_limits (key_hash, action) values (p_key_hash, p_action);
    return true;
end;
$$;

-- Phone matching (spec §11) compares digits only.
create or replace function public.phone_digits(p text)
returns text
language sql
immutable
as $$
    -- digits only; a leading US country code "1" on an 11-digit number is dropped
    select case
        when d ~ '^1\d{10}$' then substr(d, 2)
        else nullif(d, '')
    end
    from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x;
$$;

create index if not exists idx_volunteers_phone_digits
    on public.volunteers (public.phone_digits(phone))
    where phone is not null;


-- ----------------------------------------------------------------------------
-- get_public_signup — the only data the public page ever sees
-- ----------------------------------------------------------------------------
-- Returns null for unknown slugs, unpublished events and events not in
-- 'internal' mode. Never returns emails, phones, notes or other names.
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
            'state', v_state
        ),
        'spots', v_spots,
        'whole_event', v_whole
    );
end;
$$;


-- ----------------------------------------------------------------------------
-- register_for_signup — one atomic public sign-up
-- ----------------------------------------------------------------------------
-- Returns jsonb { status, ... }. Statuses:
--   ok                  + registration_id, places, spot {name, starts_at, ends_at} | null
--   rate_limited
--   not_found           event unknown / unpublished / not built-in
--   closed              + reason 'deadline' | 'started'
--   invalid             + field, message (bad input; the page validates first)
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
        return jsonb_build_object('status', 'invalid', 'field', 'email', 'message', 'Please check your email address.');
    end if;
    if v_phone is not null and (char_length(v_phone) > 40 or coalesce(char_length(v_digits), 0) < 7) then
        return jsonb_build_object('status', 'invalid', 'field', 'phone', 'message', 'Please check your phone number.');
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
-- Execute rights: service_role only
-- ----------------------------------------------------------------------------
revoke all on function public.check_rate_limit(text, text, int, interval) from public, anon, authenticated;
revoke all on function public.get_public_signup(text) from public, anon, authenticated;
revoke all on function public.register_for_signup(text, uuid, text, text, text, int, text, text, text) from public, anon, authenticated;
grant execute on function public.check_rate_limit(text, text, int, interval) to service_role;
grant execute on function public.get_public_signup(text) to service_role;
grant execute on function public.register_for_signup(text, uuid, text, text, text, int, text, text, text) to service_role;

commit;
