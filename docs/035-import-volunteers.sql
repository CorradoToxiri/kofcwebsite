-- 035 — One-time import of volunteers into the volunteers directory
-- Source: KofC6033-Master-Contacts_2026.12.05.xlsx, rows with "Volunteer import" = Yes (78 people).
-- Name = nickname (or first name) + last name + suffix; phone = mobile, else home.
-- Safe to re-run: existing volunteers (matched by email, case-insensitive) are not duplicated;
-- their phone is filled/updated from the master and they are un-hidden. Their name is left as is.
-- Run the whole file in the Supabase SQL Editor. It is one transaction: if anything fails, nothing is applied.

begin;

create temp table import_volunteers (full_name text not null, email text not null, phone text) on commit drop;

insert into import_volunteers (full_name, email, phone) values
  ('Joe Aschenbrand', 'joeasch@live.com', '201-509-0801'),
  ('Vincent Barra', 'vincebarra@aol.com', '201-873-7000'),
  ('Kevin Birdsall', 'kbirds23@gmail.com', '201-248-3124'),
  ('Christopher Bissell', 'christopher.bissell@gmail.com', '201-447-3448'),
  ('Gene Boyle', 'gbrealty@optonline.net', '973-703-9065'),
  ('Jason Brady', 'jbrady784@gmail.com', '434-848-7563'),
  ('Dave Calianese', 'dacalianese@gmail.com', '201-232-0672'),
  ('Sal Canariato', 'salcantwo@gmail.com', '201-819-4239'),
  ('Tony Ceglio', 'ceglio@optonline.net', '551-427-0620'),
  ('Lawrence Codispoti', 'lcodispoti@mkbllp.com', '845-269-0322'),
  ('Michael Cogliano', 'rmcogliano@gmail.com', '201-819-1818'),
  ('Ben Colalucci', 'bcolalucci@gmail.com', '201-783-6035'),
  ('Charlie Connolly', 'connolly8358@icloud.com', '917-318-2027'),
  ('Bob Cudequest', 'bullet@fatb.com', '201-312-5676'),
  ('Edmond Cuffe', 'edmond.cuffe@gmail.com', '201-281-6902'),
  ('Frank D''Amato', 'francodamato@yahoo.com', '845-507-2580'),
  ('John D''Angelo', 'johnnydeee76@gmail.com', '551-588-0357'),
  ('John Dalton', 'jmtdal@gmail.com', '914-393-3929'),
  ('Jeffrey Demko', 'jmdemko@verizon.net', '201-468-7445'),
  ('Christopher Dougherty', 'chrisdough55@aol.com', '201-679-8482'),
  ('Ed Dowd', 'eddowd@yahoo.com', '201-787-9385'),
  ('Ed Driscoll', 'ed127@aol.com', '732-921-5587'),
  ('Gerry Duer', 'gd21982754@outlook.com', '845-825-3439'),
  ('Barry Ervin', 'barryervin@optonline.net', '201-819-0891'),
  ('Sean Farley', 'sfarley@tocr.com', '201-286-7206'),
  ('Peter Finlay', 'peterfinlay72@gmail.com', '908-656-5005'),
  ('Joe Franzetti', 'jfranzetti@aol.com', '201-913-0205'),
  ('Bob Gastaldi Jr', 'bobg1030@verizon.net', '845-893-6990'),
  ('Vince Giovinco', 'vgiovinco@gmail.com', '623-694-8686'),
  ('Dan Grieco', 'dang333@gmail.com', '201-819-3507'),
  ('Mike Guarriello', 'michaelguarriello@yahoo.com', '201-887-0244'),
  ('George Hazley', 'gjhazley@aol.com', '201-825-3425'),
  ('Don Hymans', 'donaldhymans@yahoo.com', '201-519-5630'),
  ('AJ Inserillo', 'chestnutclimb@verizon.net', '201-747-5954'),
  ('Mitch Joseph Jr', 'mitchjoseph1@gmail.com', '917-952-2769'),
  ('Bob Judge', 'ram424@optonline.net', '201-788-2628'),
  ('Ed Kennedy', 'kenn1984@aol.com', '845-596-9356'),
  ('John Kennelly', 'kennellyjw@aol.com', '551-427-8428'),
  ('Joe Knutzen', 'jknutzen@gmail.com', '904-419-7039'),
  ('Richard Lamb', 'richardwlamb@gmail.com', '917-748-5148'),
  ('Robert Larson', 'robertlarson.law@gmail.com', '845-499-0220'),
  ('George Lesnik', 'bistoks@aol.com', '201-995-0157'),
  ('Kyle Lippman', 'ktlippman@gmail.com', '914-450-3707'),
  ('Joe Lupino', 'joey.lupino@gmail.com', '201-264-2608'),
  ('Jerry Lynch', 'rathmore43@gmail.com', '201-264-6792'),
  ('Victor Lynch', 'vhjkal@gmail.com', '201-424-4437'),
  ('John Matarazzo', 'john@cinevu.com', '845-290-1807'),
  ('John Mattesich', 'jmattesich@yahoo.com', '201-448-7625'),
  ('Michael McDermott', 'skm176@aol.com', '201-936-4291'),
  ('Jim McKeown', 'jimmckeown@optonline.net', '201-446-6264'),
  ('Mark Mikolajczyk', 'mikolajczyk.mark@gmail.com', '201-306-2568'),
  ('Charlie Miraglia', 'charles.miraglia@kofc.org', '201-954-4664'),
  ('Art Montegari Jr', 'amontegari@aol.com', '201-693-1818'),
  ('John Moroney', 'dj1155@optonline.net', '646-556-5752'),
  ('Terry Mostyn', 'terry@unitedfedsys.com', '201-206-5100'),
  ('Robert Murphy', 't0charmen@aol.com', '201-825-1037'),
  ('John Pansy', 'jpansy99@gmail.com', '914-320-5880'),
  ('Roy Polizzi', 'roypolizzi@hotmail.com', '201-376-6157'),
  ('Joe Rickard', 'jrickard@intellectives.com', '201-805-2694'),
  ('Peter Ruffini', 'ruffinip@optonline.net', '201-391-6009'),
  ('Mark Ruffolo', 'law@markruffolo.com', '201-327-3848'),
  ('Phil Rutigliano', 'philrutig@gmail.com', '845-323-7425'),
  ('Bob Sanders', 'satch106@aol.com', '201-707-0040'),
  ('Bruce Sartori', 'sartesq@aol.com', '201-788-8196'),
  ('Bill Savino', 'billsavino1966@gmail.com', '551-207-7902'),
  ('Joe Savitscus', 'jcsavitscus@gmail.com', '201-446-9694'),
  ('John Schmidt', 'john.r.schmidt4@gmail.com', '201-406-9215'),
  ('Chris Sharp', 'csharpsmm@gmail.com', '845-709-4705'),
  ('Stephen Spina', 'sspina14@msn.com', '201-543-9358'),
  ('Bob Stevenson', 'robtstevenson@hotmail.com', '201-615-1202'),
  ('Rob Stevenson', 'rstevenson88@optimum.net', '201-819-0172'),
  ('William Strasser', 'wis@strasserlaw.com', '201-327-1550'),
  ('Rene Tenazas', 'rtenazas@gmail.com', '551-579-0563'),
  ('Corrado Toxiri', 'corrado_toxiri@hotmail.com', '201-968-8734'),
  ('Mario Varano', 'mfvarano@gmail.com', '917-748-0889'),
  ('Kevin Warbrick', 'kewbrick@aol.com', '845-642-8063'),
  ('Bob White Jr', 'bobwhite34@verizon.net', '201-925-6102'),
  ('Gino Zonghetti', 'gzonghetti@kaufmandolowich.com', '201-236-8264');

-- update people already in the directory
update volunteers v
   set phone  = coalesce(i.phone, v.phone),
       hidden = false
  from import_volunteers i
 where lower(v.email) = lower(i.email);

-- add everyone else
insert into volunteers (full_name, email, phone)
select i.full_name, i.email, i.phone
  from import_volunteers i
 where not exists (select 1 from volunteers v where lower(v.email) = lower(i.email));

-- result: should show 78 matched rows
select count(*) as imported_volunteers_now_in_directory
  from volunteers v
  join import_volunteers i on lower(v.email) = lower(i.email);

commit;
