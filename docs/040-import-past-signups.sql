-- 040 — Import the structure of past SignUp.com sign-ups (spots only, no volunteers, no coordinators).
-- Events: Presentation Pasta Night (3/20, with ticket sales on the new Mass schedule),
--         Intellectual Disabilities Drive — Stop & Shop (4/18-19) and — Uncle G's (4/25-26),
--         Knight's Summer BBQ (6/26).
-- Idempotent: an event that already has a sign-up keeps it untouched (no spots added).
-- Run in the Supabase SQL Editor. If warned about RLS, choose "Run without RLS" (temp tables).
begin;

create temp table import_signups (event_id uuid primary key, description text) on commit drop;
insert into import_signups (event_id, description) values
  ('1de8a720-1869-4157-bdaa-53194a80f362', 'Ticket sales: help sell tickets after the weekend Masses before the event.
On the night: set up the room and serve the food; a couple of volunteers take care of ticket collection and sales at the door. Clean-up crew after the event.'),
  ('238077ff-69d0-4d4a-b719-7308fd15a268', 'Collection drive for people with intellectual disabilities. Pick a two-hour shift at Stop & Shop in Wyckoff.'),
  ('a3c58664-3ed6-42bc-9c32-fd1708f9b4c6', 'Collection drive for people with intellectual disabilities. Pick a two-hour shift at Uncle Giuseppe''s in Ramsey.'),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 'If you''re planning to attend, please sign up under General registration so we have a headcount. You can also help with setup or bring one of the items listed.');

create temp table import_spots (event_id uuid, sort_order int, name text, starts timestamp, ends timestamp, capacity int) on commit drop;
insert into import_spots (event_id, sort_order, name, starts, ends, capacity) values
  ('1de8a720-1869-4157-bdaa-53194a80f362', 1, 'Ticket sales after Mass', '2026-02-28 17:00', '2026-02-28 18:00', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 2, 'Ticket sales after Mass', '2026-03-01 08:00', '2026-03-01 09:00', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 3, 'Ticket sales after Mass', '2026-03-01 10:00', '2026-03-01 11:00', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 4, 'Ticket sales after Mass', '2026-03-01 12:00', '2026-03-01 13:00', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 5, 'Ticket sales after Mass', '2026-03-01 18:30', '2026-03-01 19:30', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 6, 'Ticket sales after Mass', '2026-03-07 17:00', '2026-03-07 18:00', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 7, 'Ticket sales after Mass', '2026-03-08 08:00', '2026-03-08 09:00', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 8, 'Ticket sales after Mass', '2026-03-08 10:00', '2026-03-08 11:00', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 9, 'Ticket sales after Mass', '2026-03-08 12:00', '2026-03-08 13:00', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 10, 'Ticket sales after Mass', '2026-03-08 18:30', '2026-03-08 19:30', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 11, 'Ticket sales after Mass', '2026-03-14 17:00', '2026-03-14 18:00', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 12, 'Ticket sales after Mass', '2026-03-15 08:00', '2026-03-15 09:00', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 13, 'Ticket sales after Mass', '2026-03-15 10:00', '2026-03-15 11:00', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 14, 'Ticket sales after Mass', '2026-03-15 12:00', '2026-03-15 13:00', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 15, 'Ticket sales after Mass', '2026-03-15 18:30', '2026-03-15 19:30', 3),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 16, 'Setup room / food servers / ticket sales', '2026-03-20 17:00', '2026-03-20 20:00', 20),
  ('1de8a720-1869-4157-bdaa-53194a80f362', 17, 'Clean-up', '2026-03-20 20:00', '2026-03-20 21:00', 10),
  ('238077ff-69d0-4d4a-b719-7308fd15a268', 1, 'Stop & Shop – Wyckoff', '2026-04-18 08:00', '2026-04-18 10:00', 2),
  ('238077ff-69d0-4d4a-b719-7308fd15a268', 2, 'Stop & Shop – Wyckoff', '2026-04-18 10:00', '2026-04-18 12:00', 2),
  ('238077ff-69d0-4d4a-b719-7308fd15a268', 3, 'Stop & Shop – Wyckoff', '2026-04-18 12:00', '2026-04-18 14:00', 2),
  ('238077ff-69d0-4d4a-b719-7308fd15a268', 4, 'Stop & Shop – Wyckoff', '2026-04-18 14:00', '2026-04-18 16:00', 2),
  ('238077ff-69d0-4d4a-b719-7308fd15a268', 5, 'Stop & Shop – Wyckoff', '2026-04-18 16:00', '2026-04-18 18:00', 2),
  ('238077ff-69d0-4d4a-b719-7308fd15a268', 6, 'Stop & Shop – Wyckoff', '2026-04-19 08:00', '2026-04-19 10:00', 2),
  ('238077ff-69d0-4d4a-b719-7308fd15a268', 7, 'Stop & Shop – Wyckoff', '2026-04-19 10:00', '2026-04-19 12:00', 2),
  ('238077ff-69d0-4d4a-b719-7308fd15a268', 8, 'Stop & Shop – Wyckoff', '2026-04-19 12:00', '2026-04-19 14:00', 2),
  ('238077ff-69d0-4d4a-b719-7308fd15a268', 9, 'Stop & Shop – Wyckoff', '2026-04-19 14:00', '2026-04-19 16:00', 2),
  ('238077ff-69d0-4d4a-b719-7308fd15a268', 10, 'Stop & Shop – Wyckoff', '2026-04-19 16:00', '2026-04-19 18:00', 2),
  ('a3c58664-3ed6-42bc-9c32-fd1708f9b4c6', 1, 'Uncle Giuseppe''s – Ramsey', '2026-04-25 08:00', '2026-04-25 10:00', 2),
  ('a3c58664-3ed6-42bc-9c32-fd1708f9b4c6', 2, 'Uncle Giuseppe''s – Ramsey', '2026-04-25 10:00', '2026-04-25 12:00', 2),
  ('a3c58664-3ed6-42bc-9c32-fd1708f9b4c6', 3, 'Uncle Giuseppe''s – Ramsey', '2026-04-25 12:00', '2026-04-25 14:00', 2),
  ('a3c58664-3ed6-42bc-9c32-fd1708f9b4c6', 4, 'Uncle Giuseppe''s – Ramsey', '2026-04-25 14:00', '2026-04-25 16:00', 2),
  ('a3c58664-3ed6-42bc-9c32-fd1708f9b4c6', 5, 'Uncle Giuseppe''s – Ramsey', '2026-04-25 16:00', '2026-04-25 18:00', 2),
  ('a3c58664-3ed6-42bc-9c32-fd1708f9b4c6', 6, 'Uncle Giuseppe''s – Ramsey', '2026-04-26 08:00', '2026-04-26 10:00', 2),
  ('a3c58664-3ed6-42bc-9c32-fd1708f9b4c6', 7, 'Uncle Giuseppe''s – Ramsey', '2026-04-26 10:00', '2026-04-26 12:00', 2),
  ('a3c58664-3ed6-42bc-9c32-fd1708f9b4c6', 8, 'Uncle Giuseppe''s – Ramsey', '2026-04-26 12:00', '2026-04-26 14:00', 2),
  ('a3c58664-3ed6-42bc-9c32-fd1708f9b4c6', 9, 'Uncle Giuseppe''s – Ramsey', '2026-04-26 14:00', '2026-04-26 16:00', 2),
  ('a3c58664-3ed6-42bc-9c32-fd1708f9b4c6', 10, 'Uncle Giuseppe''s – Ramsey', '2026-04-26 16:00', '2026-04-26 18:00', 2),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 1, 'Help with setup', '2026-06-26 17:30', '2026-06-26 18:00', 2),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 2, 'General registration (headcount)', '2026-06-26 17:55', '2026-06-26 21:00', 50),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 3, 'Bring 1 ice bag', '2026-06-26 18:00', null, 2),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 4, 'Bring 16 water bottles', '2026-06-26 18:00', null, 1),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 5, 'Bring 4 folding chairs', '2026-06-26 18:00', null, 3),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 6, 'Bring a 6-pack of beer', '2026-06-26 18:00', null, 2),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 7, 'Bring a 6-pack of Coke', '2026-06-26 18:00', null, 1),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 8, 'Bring a 6-pack of Diet Coke', '2026-06-26 18:00', null, 1),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 9, 'Bring a 6-pack of ginger ale', '2026-06-26 18:00', null, 1),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 10, 'Bring cole slaw', '2026-06-26 18:00', null, 1),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 11, 'Bring a cookie platter', '2026-06-26 18:00', null, 2),
  ('4a4ba94e-5f87-48c0-89e5-9b390d9ae2b2', 12, 'Bring a fruit salad', '2026-06-26 18:00', null, 2);

-- events that don't have a sign-up yet
create temp table new_signups on commit drop as
select i.event_id, i.description
  from import_signups i
 where not exists (select 1 from signups s where s.event_id = i.event_id);

insert into signups (event_id, instructions)
select event_id, description from new_signups;

insert into signup_spots (signup_id, name, starts_at, ends_at, capacity, sort_order)
select s.id, sp.name,
       sp.starts at time zone 'America/New_York',
       sp.ends   at time zone 'America/New_York',
       sp.capacity, sp.sort_order
  from import_spots sp
  join new_signups n on n.event_id = sp.event_id
  join signups s on s.event_id = sp.event_id;

update events
   set signup_mode = 'internal', signup_url = null
 where id in (select event_id from import_signups);

select e.title, e.signup_mode, count(sp.id) as spots
  from events e
  join signups s on s.event_id = e.id
  left join signup_spots sp on sp.signup_id = s.id
 where e.id in (select event_id from import_signups)
 group by e.title, e.signup_mode, e.starts_at
 order by e.starts_at;

commit;
