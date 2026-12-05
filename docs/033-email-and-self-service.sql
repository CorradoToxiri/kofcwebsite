-- ============================================================================
-- kofcwebsite — Volunteer sign-up, step 3 (033): manage links + email log
-- ============================================================================
-- Run in Supabase Studio > SQL Editor (one run, whole file), after 032d.
-- Source of truth: docs/SPEC-volunteer-signup.md v1.8 (§6, §7, §10, §12).
--
-- What this does:
--   1. signup_manage_tokens: per-person manage links, tied to (sign-up,
--      volunteer). Only a SHA-256 hash of each token is stored. Several valid
--      tokens per person are fine (every email carries a working link).
--      Drops the never-used signup_registrations.edit_token_hash.
--   2. email_log: every send attempt (admin-readable, no anon access).
--   3. Service-role-only functions:
--        create_manage_token(signup_id, volunteer_id)   -> raw token, once
--        resolve_manage_token(token)                    -> what the manage page shows
--        manage_view(signup_id, volunteer_id)           -> same, for emails
--        update_registration_via_token(token, reg, ...) -> change spot/places/names/note
--        cancel_registration_via_token(token, reg)
--        update_phone_via_token(token, phone)
--        request_manage_link(slug, email, ip_key, email_key) -> "Lost your link?"
--      Every token function checks the registration belongs to the token's
--      (sign-up, volunteer); IDs from the browser are never trusted alone.
--      Edits use the same rules as sign-up and the same lock (the sign-up
--      row, FOR UPDATE), so capacity can't race with new sign-ups either.
--
-- Wrapped in a transaction: if anything fails, nothing is applied.
-- ============================================================================

begin;

-- gen_random_bytes(); Supabase keeps pgcrypto in the "extensions" schema.
create extension if not exists pgcrypto with schema extensions;


-- ----------------------------------------------------------------------------
-- 1. Manage tokens
-- ----------------------------------------------------------------------------
create table if not exists public.signup_manage_tokens (
    id uuid primary key default gen_random_uuid(),
    signup_id uuid not null references public.signups(id) on delete cascade,
    volunteer_id uuid not null references public.volunteers(id) on delete cascade,
    token_hash text not null unique,     -- hex SHA-256 of the base64url token
    created_at timestamptz not null default now(),
    last_used_at timestamptz
);

create index if not exists idx_signup_manage_tokens_owner
    on public.signup_manage_tokens (signup_id, volunteer_id);
create index if not exists idx_signup_manage_tokens_volunteer_id
    on public.signup_manage_tokens (volunteer_id);

alter table public.signup_manage_tokens enable row level security;
-- No policies: only service_role (and the SQL editor) can touch it.
revoke all on public.signup_manage_tokens from anon, authenticated;

alter table public.signup_registrations drop column if exists edit_token_hash;


-- ----------------------------------------------------------------------------
-- 2. email_log
-- ----------------------------------------------------------------------------
create table if not exists public.email_log (
    id uuid primary key default gen_random_uuid(),
    type text not null check (type in ('confirmation', 'updated', 'manage_link', 'coordinator_alert', 'test')),
    recipient text,                      -- null only for a skipped alert (no coordinators ticked)
    subject text,
    signup_id uuid references public.signups(id) on delete set null,
    -- No FK: a cancellation's emails refer to a registration that's just been deleted.
    registration_id uuid,
    resend_id text,
    status text not null check (status in ('sent', 'failed', 'skipped')),
    error text,
    idempotency_key text,
    attempt int not null default 1,
    created_at timestamptz not null default now()
);

create index if not exists idx_email_log_created_at on public.email_log (created_at desc);
create index if not exists idx_email_log_signup_id on public.email_log (signup_id);

alter table public.email_log enable row level security;
revoke all on public.email_log from anon;
revoke insert, update, delete, truncate on public.email_log from authenticated;
drop policy if exists email_log_admin_select on public.email_log;
create policy email_log_admin_select on public.email_log
    for select using (public.is_admin());


-- ----------------------------------------------------------------------------
-- 3. Helpers
-- ----------------------------------------------------------------------------

-- Hex SHA-256 of a raw token.
create or replace function public.manage_token_hash(p_token text)
returns text
language sql
immutable
as $$
    select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- Owner of a token: (token id, sign-up, volunteer), or no row.
create or replace function public.manage_token_owner(p_token text)
returns table (token_id uuid, signup_id uuid, volunteer_id uuid)
language sql
stable
set search_path = public
as $$
    select t.id, t.signup_id, t.volunteer_id
      from public.signup_manage_tokens t
     where p_token is not null
       and char_length(p_token) between 20 and 100
       and t.token_hash = public.manage_token_hash(p_token);
$$;

-- Places filled vs. capacity for one spot, or for the whole event when the
-- sign-up has no spots (p_spot_id null).
create or replace function public.signup_coverage(p_signup_id uuid, p_spot_id uuid)
returns jsonb
language sql
stable
set search_path = public
as $$
    select case
        when p_spot_id is null then (
            select jsonb_build_object(
                'spot_id', null,
                'name', null,
                'starts_at', null,
                'ends_at', null,
                'capacity', s.capacity,
                'filled', (select coalesce(sum(r.places), 0)::int
                             from public.signup_registrations r where r.signup_id = s.id))
              from public.signups s where s.id = p_signup_id)
        else (
            select jsonb_build_object(
                'spot_id', sp.id,
                'name', sp.name,
                'starts_at', sp.starts_at,
                'ends_at', sp.ends_at,
                'capacity', sp.capacity,
                'filled', (select coalesce(sum(r.places), 0)::int
                             from public.signup_registrations r where r.spot_id = sp.id))
              from public.signup_spots sp where sp.id = p_spot_id and sp.signup_id = p_signup_id)
    end;
$$;


-- ----------------------------------------------------------------------------
-- 4. manage_view — everything the manage page and the volunteer emails need
-- ----------------------------------------------------------------------------
-- Only this volunteer's own contact details and registrations. Spots carry
-- counts (already public), never other people's names or details.
create or replace function public.manage_view(p_signup_id uuid, p_volunteer_id uuid)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
declare
    v_signup    public.signups%rowtype;
    v_event     public.events%rowtype;
    v_vol       public.volunteers%rowtype;
    v_spots     jsonb;
    v_regs      jsonb;
begin
    select * into v_signup from public.signups where id = p_signup_id;
    if not found then return null; end if;
    select * into v_event from public.events where id = v_signup.event_id;
    if not found then return null; end if;
    select * into v_vol from public.volunteers where id = p_volunteer_id;
    if not found then return null; end if;

    select coalesce(jsonb_agg(jsonb_build_object(
               'id', sp.id,
               'name', sp.name,
               'starts_at', sp.starts_at,
               'ends_at', sp.ends_at,
               'capacity', sp.capacity,
               'sort_order', sp.sort_order,
               'filled', (select coalesce(sum(r.places), 0)::int
                            from public.signup_registrations r where r.spot_id = sp.id)
           ) order by sp.sort_order), '[]'::jsonb)
      into v_spots
      from public.signup_spots sp
     where sp.signup_id = v_signup.id;

    select coalesce(jsonb_agg(jsonb_build_object(
               'id', r.id,
               'spot_id', r.spot_id,
               'full_name', r.full_name,
               'places', r.places,
               'other_names', r.other_names,
               'note', r.note,
               'created_at', r.created_at
           ) order by sp.sort_order nulls first, r.created_at), '[]'::jsonb)
      into v_regs
      from public.signup_registrations r
      left join public.signup_spots sp on sp.id = r.spot_id
     where r.signup_id = v_signup.id
       and r.volunteer_id = v_vol.id;

    return jsonb_build_object(
        'signup_id', v_signup.id,
        'volunteer_id', v_vol.id,
        'event', jsonb_build_object(
            'slug', v_event.slug,
            'title', v_event.title,
            'starts_at', v_event.starts_at,
            'ends_at', v_event.ends_at,
            'location_name', v_event.location_name,
            'location_address', v_event.location_address,
            'location_map_url', v_event.location_map_url,
            'is_published', v_event.is_published
        ),
        'signup', jsonb_build_object(
            'instructions', v_signup.instructions,
            'capacity', v_signup.capacity,
            'filled', (select coalesce(sum(r.places), 0)::int
                         from public.signup_registrations r where r.signup_id = v_signup.id),
            'email_required', v_signup.email_required,
            'phone_required', v_signup.phone_required,
            -- Volunteers can change or cancel until the event starts.
            'editable', now() < v_event.starts_at
        ),
        'spots', v_spots,
        'volunteer', jsonb_build_object(
            'full_name', v_vol.full_name,
            'email', v_vol.email,
            'phone', v_vol.phone
        ),
        'registrations', v_regs
    );
end;
$$;


-- ----------------------------------------------------------------------------
-- 5. create_manage_token — returns the raw token once; stores only its hash
-- ----------------------------------------------------------------------------
-- Tokens only travel by email, so none is made for a volunteer without one.
create or replace function public.create_manage_token(p_signup_id uuid, p_volunteer_id uuid)
returns jsonb
language plpgsql
volatile
set search_path = public
as $$
declare
    v_email text;
    v_token text;
begin
    if not exists (select 1 from public.signups where id = p_signup_id) then
        return jsonb_build_object('status', 'not_found');
    end if;
    select email into v_email from public.volunteers where id = p_volunteer_id;
    if not found then
        return jsonb_build_object('status', 'not_found');
    end if;
    if v_email is null then
        return jsonb_build_object('status', 'no_email');
    end if;

    -- 32 random bytes, base64url without padding (43 characters).
    v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), E'+/\n', '-_'), '=');

    insert into public.signup_manage_tokens (signup_id, volunteer_id, token_hash)
    values (p_signup_id, p_volunteer_id, public.manage_token_hash(v_token));

    return jsonb_build_object('status', 'ok', 'token', v_token);
end;
$$;


-- ----------------------------------------------------------------------------
-- 6. resolve_manage_token — the manage page; null for an unknown token
-- ----------------------------------------------------------------------------
create or replace function public.resolve_manage_token(p_token text)
returns jsonb
language plpgsql
volatile
set search_path = public
as $$
declare
    v_owner record;
begin
    select * into v_owner from public.manage_token_owner(p_token);
    if not found then
        return null;
    end if;

    update public.signup_manage_tokens set last_used_at = now() where id = v_owner.token_id;

    return public.manage_view(v_owner.signup_id, v_owner.volunteer_id);
end;
$$;


-- ----------------------------------------------------------------------------
-- 7. update_registration_via_token
-- ----------------------------------------------------------------------------
-- Same rules as register_for_signup: open until the event STARTS (not the
-- deadline), spot belongs to the sign-up, capacity under the sign-up row
-- lock, the same email at most once per spot, places 1–4, same length limits.
-- Returns before/after and the coverage of the affected spot(s), so the
-- caller can decide on coordinator alerts.
create or replace function public.update_registration_via_token(
    p_token text,
    p_registration_id uuid,
    p_spot_id uuid,
    p_full_name text,
    p_places int,
    p_other_names text,
    p_note text
)
returns jsonb
language plpgsql
volatile
set search_path = public
as $$
declare
    v_owner     record;
    v_name      text := nullif(btrim(p_full_name), '');
    v_places    int  := coalesce(p_places, 1);
    v_other     text := nullif(btrim(p_other_names), '');
    v_note      text := nullif(btrim(p_note), '');
    v_signup    public.signups%rowtype;
    v_event     public.events%rowtype;
    v_reg       public.signup_registrations%rowtype;
    v_spot      public.signup_spots%rowtype;
    v_has_spots boolean;
    v_email     text;
    v_capacity  int;
    v_filled    int;
    v_left      int;
    v_after     public.signup_registrations%rowtype;
    v_affected  jsonb;
begin
    select * into v_owner from public.manage_token_owner(p_token);
    if not found then
        return jsonb_build_object('status', 'invalid_token');
    end if;

    -- Input
    if v_name is null then
        return jsonb_build_object('status', 'invalid', 'field', 'name', 'message', 'Please enter your name.');
    end if;
    if char_length(v_name) > 120 then
        return jsonb_build_object('status', 'invalid', 'field', 'name', 'message', 'That name is too long.');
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

    -- Same lock as register_for_signup: serializes every change to this sign-up.
    select * into v_signup from public.signups where id = v_owner.signup_id for update;
    if not found then
        return jsonb_build_object('status', 'invalid_token');
    end if;
    select * into v_event from public.events where id = v_signup.event_id;

    -- The registration must belong to this token's (sign-up, volunteer).
    select * into v_reg
      from public.signup_registrations
     where id = p_registration_id
       and signup_id = v_owner.signup_id
       and volunteer_id = v_owner.volunteer_id
       for update;
    if not found then
        return jsonb_build_object('status', 'not_found');
    end if;

    if now() >= v_event.starts_at then
        return jsonb_build_object('status', 'closed');
    end if;

    -- Spot: required when the sign-up has spots, must belong to it; must be
    -- empty when it has none.
    select exists (select 1 from public.signup_spots where signup_id = v_signup.id) into v_has_spots;
    if v_has_spots and p_spot_id is null then
        return jsonb_build_object('status', 'spot_required');
    end if;
    if not v_has_spots and p_spot_id is not null then
        return jsonb_build_object('status', 'invalid', 'field', 'spot', 'message', 'That spot is no longer available.');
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

    -- Same email at most once per spot (only matters when moving).
    if p_spot_id is distinct from v_reg.spot_id then
        select email into v_email from public.volunteers where id = v_owner.volunteer_id;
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
    end if;

    -- Capacity: only when taking more places in the same spot, or moving.
    -- (Keeping or reducing places never needs a free place.)
    if p_spot_id is distinct from v_reg.spot_id or v_places > v_reg.places then
        if p_spot_id is not null then
            v_capacity := v_spot.capacity;
            select coalesce(sum(places), 0) into v_filled
              from public.signup_registrations
             where spot_id = p_spot_id and id <> v_reg.id;
        else
            v_capacity := v_signup.capacity;
            select coalesce(sum(places), 0) into v_filled
              from public.signup_registrations
             where signup_id = v_signup.id and id <> v_reg.id;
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
    end if;

    update public.signup_registrations
       set spot_id = p_spot_id,
           full_name = v_name,
           places = v_places,
           other_names = v_other,
           note = v_note
     where id = v_reg.id
    returning * into v_after;

    -- Latest details win in the directory (spec §11).
    update public.volunteers set full_name = v_name
     where id = v_owner.volunteer_id and full_name is distinct from v_name;

    update public.signup_manage_tokens set last_used_at = now() where id = v_owner.token_id;

    v_affected := jsonb_build_object('before', public.signup_coverage(v_signup.id, v_reg.spot_id));
    if p_spot_id is distinct from v_reg.spot_id then
        v_affected := v_affected || jsonb_build_object('after', public.signup_coverage(v_signup.id, p_spot_id));
    end if;

    return jsonb_build_object(
        'status', 'ok',
        'signup_id', v_signup.id,
        'volunteer_id', v_owner.volunteer_id,
        'registration_id', v_reg.id,
        'before', jsonb_build_object(
            'spot_id', v_reg.spot_id, 'full_name', v_reg.full_name, 'places', v_reg.places,
            'other_names', v_reg.other_names, 'note', v_reg.note),
        'after', jsonb_build_object(
            'spot_id', v_after.spot_id, 'full_name', v_after.full_name, 'places', v_after.places,
            'other_names', v_after.other_names, 'note', v_after.note),
        -- Coverage now: 'before' = the spot the registration was on,
        -- 'after' = the new spot (only when it moved).
        'coverage', v_affected
    );
end;
$$;


-- ----------------------------------------------------------------------------
-- 8. cancel_registration_via_token
-- ----------------------------------------------------------------------------
create or replace function public.cancel_registration_via_token(
    p_token text,
    p_registration_id uuid
)
returns jsonb
language plpgsql
volatile
set search_path = public
as $$
declare
    v_owner  record;
    v_signup public.signups%rowtype;
    v_event  public.events%rowtype;
    v_reg    public.signup_registrations%rowtype;
begin
    select * into v_owner from public.manage_token_owner(p_token);
    if not found then
        return jsonb_build_object('status', 'invalid_token');
    end if;

    select * into v_signup from public.signups where id = v_owner.signup_id for update;
    if not found then
        return jsonb_build_object('status', 'invalid_token');
    end if;
    select * into v_event from public.events where id = v_signup.event_id;

    select * into v_reg
      from public.signup_registrations
     where id = p_registration_id
       and signup_id = v_owner.signup_id
       and volunteer_id = v_owner.volunteer_id
       for update;
    if not found then
        return jsonb_build_object('status', 'not_found');
    end if;

    if now() >= v_event.starts_at then
        return jsonb_build_object('status', 'closed');
    end if;

    delete from public.signup_registrations where id = v_reg.id;

    update public.signup_manage_tokens set last_used_at = now() where id = v_owner.token_id;

    return jsonb_build_object(
        'status', 'ok',
        'signup_id', v_signup.id,
        'volunteer_id', v_owner.volunteer_id,
        'registration_id', v_reg.id,
        'before', jsonb_build_object(
            'spot_id', v_reg.spot_id, 'full_name', v_reg.full_name, 'places', v_reg.places,
            'other_names', v_reg.other_names, 'note', v_reg.note),
        'coverage', jsonb_build_object('before', public.signup_coverage(v_signup.id, v_reg.spot_id))
    );
end;
$$;


-- ----------------------------------------------------------------------------
-- 9. update_phone_via_token — email is not editable here
-- ----------------------------------------------------------------------------
create or replace function public.update_phone_via_token(p_token text, p_phone text)
returns jsonb
language plpgsql
volatile
set search_path = public
as $$
declare
    v_owner  record;
    v_phone  text := nullif(btrim(p_phone), '');
    v_signup public.signups%rowtype;
    v_event  public.events%rowtype;
begin
    select * into v_owner from public.manage_token_owner(p_token);
    if not found then
        return jsonb_build_object('status', 'invalid_token');
    end if;

    select * into v_signup from public.signups where id = v_owner.signup_id;
    select * into v_event from public.events where id = v_signup.event_id;

    if now() >= v_event.starts_at then
        return jsonb_build_object('status', 'closed');
    end if;
    if v_phone is null and v_signup.phone_required then
        return jsonb_build_object('status', 'phone_required', 'field', 'phone');
    end if;
    if v_phone is not null and (char_length(v_phone) > 40
                                or coalesce(char_length(public.phone_digits(v_phone)), 0) < 10) then
        return jsonb_build_object('status', 'invalid_phone', 'field', 'phone');
    end if;

    update public.volunteers set phone = v_phone where id = v_owner.volunteer_id;
    update public.signup_manage_tokens set last_used_at = now() where id = v_owner.token_id;

    return jsonb_build_object('status', 'ok', 'phone', v_phone);
end;
$$;


-- ----------------------------------------------------------------------------
-- 10. request_manage_link — "Lost your link?"
-- ----------------------------------------------------------------------------
-- Rate-limited per IP (5 / 10 min) and per email (3 / hour). Both keys are
-- HMACs computed by the server. Returns a new token only when the volunteer
-- with that email has registrations for this event; the page shows the same
-- answer whatever happens here.
create or replace function public.request_manage_link(
    p_slug text,
    p_email text,
    p_ip_key text,
    p_email_key text
)
returns jsonb
language plpgsql
volatile
set search_path = public
as $$
declare
    v_email     text := nullif(btrim(p_email), '');
    v_event     public.events%rowtype;
    v_signup    public.signups%rowtype;
    v_volunteer uuid;
    v_token     jsonb;
begin
    if not public.check_rate_limit(p_ip_key, 'lost_link_ip', 5, interval '10 minutes') then
        return jsonb_build_object('status', 'rate_limited');
    end if;
    if v_email is null or char_length(v_email) > 254 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
        return jsonb_build_object('status', 'invalid_email');
    end if;
    if not public.check_rate_limit(p_email_key, 'lost_link_email', 3, interval '1 hour') then
        return jsonb_build_object('status', 'rate_limited');
    end if;

    select * into v_event
      from public.events
     where slug = p_slug and is_published and signup_mode = 'internal';
    if not found then
        return jsonb_build_object('status', 'none');
    end if;
    select * into v_signup from public.signups where event_id = v_event.id;
    if not found then
        return jsonb_build_object('status', 'none');
    end if;

    select v.id into v_volunteer
      from public.volunteers v
     where lower(v.email) = lower(v_email)
       and exists (select 1 from public.signup_registrations r
                    where r.signup_id = v_signup.id and r.volunteer_id = v.id);
    if not found then
        return jsonb_build_object('status', 'none');
    end if;

    v_token := public.create_manage_token(v_signup.id, v_volunteer);
    return v_token || jsonb_build_object('signup_id', v_signup.id, 'volunteer_id', v_volunteer);
end;
$$;


-- ----------------------------------------------------------------------------
-- Execute rights: service_role only
-- ----------------------------------------------------------------------------
revoke all on function public.manage_token_hash(text) from public, anon, authenticated;
revoke all on function public.manage_token_owner(text) from public, anon, authenticated;
revoke all on function public.signup_coverage(uuid, uuid) from public, anon, authenticated;
revoke all on function public.manage_view(uuid, uuid) from public, anon, authenticated;
revoke all on function public.create_manage_token(uuid, uuid) from public, anon, authenticated;
revoke all on function public.resolve_manage_token(text) from public, anon, authenticated;
revoke all on function public.update_registration_via_token(text, uuid, uuid, text, int, text, text) from public, anon, authenticated;
revoke all on function public.cancel_registration_via_token(text, uuid) from public, anon, authenticated;
revoke all on function public.update_phone_via_token(text, text) from public, anon, authenticated;
revoke all on function public.request_manage_link(text, text, text, text) from public, anon, authenticated;

grant execute on function public.manage_token_hash(text) to service_role;
grant execute on function public.manage_token_owner(text) to service_role;
grant execute on function public.signup_coverage(uuid, uuid) to service_role;
grant execute on function public.manage_view(uuid, uuid) to service_role;
grant execute on function public.create_manage_token(uuid, uuid) to service_role;
grant execute on function public.resolve_manage_token(text) to service_role;
grant execute on function public.update_registration_via_token(text, uuid, uuid, text, int, text, text) to service_role;
grant execute on function public.cancel_registration_via_token(text, uuid) to service_role;
grant execute on function public.update_phone_via_token(text, text) to service_role;
grant execute on function public.request_manage_link(text, text, text, text) to service_role;

commit;

-- ============================================================================
-- Post-run checks (optional)
-- ============================================================================
--   select column_name from information_schema.columns
--    where table_name = 'signup_registrations' and column_name = 'edit_token_hash';  -- 0 rows
--   select routine_name, grantee from information_schema.routine_privileges
--    where routine_schema = 'public' and routine_name like '%token%' order by 1, 2;   -- service_role (+ postgres)
-- ============================================================================
