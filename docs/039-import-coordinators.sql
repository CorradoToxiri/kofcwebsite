-- 039 — Add the council officers to the coordinators list (one-time, idempotent).
-- Matches by email (case-insensitive). Existing coordinators: unhidden, name left as is.
-- Run in the Supabase SQL Editor. If warned about RLS, choose "Run without RLS" (temp table).
begin;

create temp table import_coordinators (full_name text not null, email text not null) on commit drop;

insert into import_coordinators (full_name, email) values
  ('Kevin Birdsall', 'kbirds23@gmail.com'),
  ('Ed Dowd', 'eddowd@yahoo.com'),
  ('Barry Ervin', 'barryervin@optonline.net'),
  ('Sean Farley', 'sfarley@tocr.com'),
  ('Peter Finlay', 'peterfinlay72@gmail.com'),
  ('Don Hymans', 'donaldhymans@yahoo.com'),
  ('Jerry Lynch', 'rathmore43@gmail.com'),
  ('Roy Polizzi', 'roypolizzi@hotmail.com'),
  ('Bob White Jr', 'bobwhite34@verizon.net');

update coordinators c
   set hidden = false
  from import_coordinators i
 where lower(c.email) = lower(i.email);

insert into coordinators (full_name, email)
select i.full_name, i.email
  from import_coordinators i
 where not exists (select 1 from coordinators c where lower(c.email) = lower(i.email));

select count(*) as officers_now_in_coordinators
  from coordinators c
  join import_coordinators i on lower(c.email) = lower(i.email);

commit;
