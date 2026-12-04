-- ============================================================================
-- kofcwebsite — Volunteer sign-up, step 2 fix (032c): duplicate rules
-- ============================================================================
-- Run in Supabase Studio > SQL Editor (one run, whole file), after 032b.
--
-- Changes register_for_signup (spec v1.5 §5 "Duplicates"):
--   1. The email duplicate check is per SPOT (or per event when the sign-up
--      has no spots): the same email on a different spot is now allowed.
--   2. Same-name soft check: a new last parameter p_confirm_duplicate_name
--      (default false). When someone with the same name (trimmed,
--      case-insensitive, spaces collapsed) is already on the same spot and the
--      flag is false, returns possible_duplicate_name and inserts nothing.
--   3. Phones: no duplicate check at all (unchanged).
--
-- Adding a parameter changes the function's signature, so the old 9-argument
-- version is dropped and the new one created; execute rights are re-granted
-- (service_role only, as before). edit_token_hash is untouched (033).
--
-- Wrapped in a transaction: if anything fails, nothing is applied.
-- ============================================================================

begin;

drop function if exists public.register_for_signup(text, uuid, text, text, text, int, text, text, text);

-- ----------------------------------------------------------------------------
-- register_for_signup — per-spot email duplicates + same-name soft check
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
--   already_registered  this email is already signed up for this spot
--                       (or for the event as a whole when there are no spots)
--   possible_duplicate_name + name   someone with the same name is already on
--                       this spot; resend with p_confirm_duplicate_name = true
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
    p_rate_key text,
    p_confirm_duplicate_name boolean default false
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
    v_same_name   text;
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

    -- 6. Duplicate email (case-insensitive) on the SAME spot — or on the
    --    event as a whole when the sign-up has no spots (spots and whole-event
    --    registrations never coexist, so "same spot_id" covers both).
    --    The same email on a different spot is allowed.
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

    -- 7b. Same name on the same spot: soft warning unless the person has
    --     confirmed ("Sign up anyway"). Compared trimmed, case-insensitive,
    --     internal spaces collapsed. Phones are never checked for duplicates.
    if not coalesce(p_confirm_duplicate_name, false) then
        select v.full_name into v_same_name
          from public.signup_registrations r
          join public.volunteers v on v.id = r.volunteer_id
         where r.signup_id = v_signup.id
           and r.spot_id is not distinct from p_spot_id
           and lower(regexp_replace(btrim(v.full_name), '\s+', ' ', 'g'))
             = lower(regexp_replace(v_name, '\s+', ' ', 'g'))
         order by r.created_at
         limit 1;
        if found then
            return jsonb_build_object('status', 'possible_duplicate_name', 'name', v_same_name);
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

revoke all on function public.register_for_signup(text, uuid, text, text, text, int, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.register_for_signup(text, uuid, text, text, text, int, text, text, text, boolean) to service_role;

commit;
