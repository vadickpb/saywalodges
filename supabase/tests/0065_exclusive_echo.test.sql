-- SD-1192: late echoes after a cancellation, pieces of a "Not available", and covered ones that carry a note. Exclusive property with units A, B, C,
-- each with an Airbnb feed; A also has a Booking feed. The Saywa seed owner is its owner.
begin;
select no_plan();

insert into public.organizations(id, name) values ('ee119200-0000-4000-8000-000000000001', 'Echo tests');
insert into public.memberships(org_id, user_id, role) values ('ee119200-0000-4000-8000-000000000001', 'a3b45db1-7c15-4528-a4ba-be625665fb6d', 'owner');
insert into public.properties(id, org_id, slug, subdomain, name, whatsapp_number, exclusive_occupancy)
values ('ee119200-0000-4000-8000-000000000002', 'ee119200-0000-4000-8000-000000000001', 'echo-tests', 'echo-tests', 'Echo tests', '51999999999', true);
create temp table u(name text primary key, id uuid, feed uuid);
insert into u select n, ('ee119200-0000-4000-8000-0000000000a' || i)::uuid, ('ee119200-0000-4000-8000-0000000000b' || i)::uuid
  from unnest(array['A', 'B', 'C']) with ordinality t(n, i);
insert into public.units(id, org_id, property_id, name, kind, max_guests, included_guests)
select id, 'ee119200-0000-4000-8000-000000000001', 'ee119200-0000-4000-8000-000000000002', name, 'entire_place', 4, 2 from u;
insert into public.ical_feeds(id, org_id, unit_id, channel, import_url)
select feed, 'ee119200-0000-4000-8000-000000000001', id, 'airbnb', 'https://www.airbnb.com/calendar/ical/test.ics' from u;
insert into public.ical_feeds(id, org_id, unit_id, channel, import_url)
select 'ee119200-0000-4000-8000-0000000000c1', 'ee119200-0000-4000-8000-000000000001', id, 'booking', 'https://admin.booking.com/ical/test.ics' from u where name = 'A';

create function pg_temp.d(n integer) returns date language sql stable as $$ select ((now() at time zone 'America/Lima')::date + n)::date $$;
create function pg_temp.block(p_unit text, p_from integer, p_to integer) returns uuid language sql as $$
  insert into public.calendar_blocks(org_id, property_id, unit_id, period, source)
  select 'ee119200-0000-4000-8000-000000000001', 'ee119200-0000-4000-8000-000000000002', id, daterange(pg_temp.d(p_from), pg_temp.d(p_to)), 'manual'
    from u where name = p_unit returning id
$$;
create function pg_temp.uid(p text) returns text language sql immutable as $$ select md5(p) || md5(p) $$;
create function pg_temp.ev(p_uid text, p_from integer, p_to integer, p_blocked boolean default true) returns jsonb language sql stable as $$
  select jsonb_build_object('uid', pg_temp.uid(p_uid), 'start', pg_temp.d(p_from)::text, 'end', pg_temp.d(p_to)::text)
    || case when p_blocked then '{"blocked": true}'::jsonb else '{}'::jsonb end
$$;
create function pg_temp.sync(p_unit text, p_events jsonb, p_feed uuid default null) returns boolean language plpgsql as $$
declare v_feed uuid := coalesce(p_feed, (select feed from u where name = p_unit)); v_token uuid;
begin
  v_token := (public.cron_begin_ical_sync(v_feed) ->> 'token')::uuid;
  return public.cron_finish_ical_sync(v_feed, v_token, p_events, null);
end; $$;
-- Real rows as "unit from-to", with * on the informational ones.
create function pg_temp.reals() returns text language sql as $$
  select coalesce(string_agg(x.name || (lower(b.period) - pg_temp.d(0)) || '-' || (upper(b.period) - pg_temp.d(0)) || case when b.is_echo then '*' else '' end,
    ' ' order by x.name, b.period, b.is_echo), '') from public.calendar_blocks b join u x on x.id = b.unit_id where b.derived_from is null
$$;
create function pg_temp.conflicts() returns integer language sql as $$
  select count(*)::int from public.sync_conflicts where org_id = 'ee119200-0000-4000-8000-000000000001'
$$;
create function pg_temp.exported(p_feed uuid) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('s', (x ->> 'starts')::date - pg_temp.d(0), 'e', (x ->> 'ends')::date - pg_temp.d(0)) order by x ->> 'starts'), '[]')
    from public.ical_feeds f, jsonb_array_elements(public.get_ical_export(f.export_token) -> 'blocks') x where f.id = p_feed
$$;
create function pg_temp.reset() returns void language sql as $$
  delete from public.stay_details where org_id = 'ee119200-0000-4000-8000-000000000001';
  delete from public.calendar_blocks where org_id = 'ee119200-0000-4000-8000-000000000001';
  delete from public.sync_conflicts where org_id = 'ee119200-0000-4000-8000-000000000001';
$$;
create function pg_temp.note(p_unit text, p_uid text, p_note text, p_remind date default null) returns void language sql as $$
  insert into public.stay_details(org_id, feed_id, external_uid, note, remind_on)
  select 'ee119200-0000-4000-8000-000000000001', feed, pg_temp.uid(p_uid), p_note, p_remind from u where name = p_unit
$$;

-- ─── Privileges are the ones the functions had ───────────────────────────────
select is((select string_agg(p.proname, ',' order by p.proname) from pg_proc p where p.pronamespace = 'private'::regnamespace
  and p.proname in ('sync_block_shadows', 'unit_exclusive_shadows', 'resync_property_shadows', 'place_ical_block', 'finish_ical_sync_core')
  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))), null, 'private functions stay private');
select ok(not has_function_privilege('authenticated', 'public.cron_claim_owner_digest(integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.list_ical_rentals_to_complete(uuid)', 'EXECUTE')
  and has_function_privilege('anon', 'public.get_ical_export(text)', 'EXECUTE'), 'and so do the grants of the public ones');
select throws_ok($$insert into public.calendar_blocks(org_id, property_id, unit_id, period, source, is_echo)
  select 'ee119200-0000-4000-8000-000000000001', 'ee119200-0000-4000-8000-000000000002', id, '[2061-01-01,2061-01-02)', 'manual', true from u where name = 'A'$$,
  '23514', null, 'only an iCal "Not available" can be an informational row');

-- ─── A cancelled sale and its late echo ──────────────────────────────────────
-- Airbnb is simulated: listing[x] is what x returns as "Not available", refreshed from our export of x, one listing at a time in the given order.
-- Every one of our syncs happens before the refresh, the worst case. Returns the cycle in which nothing is stored any more (0 = never).
create function pg_temp.cycles(p_order text[]) returns integer language plpgsql as $$
declare v_sale uuid; v_closed jsonb := '{}'; x text; n integer;
begin
  perform pg_temp.reset();
  v_sale := pg_temp.block('A', 10, 14);
  foreach x in array array['A', 'B', 'C'] loop
    v_closed := v_closed || jsonb_build_object(x, pg_temp.exported((select feed from u where name = x)) @> '[{"s": 10, "e": 14}]');
  end loop;
  if v_closed <> '{"A": true, "B": true, "C": true}' then raise exception 'the sale did not close every listing'; end if;
  delete from public.calendar_blocks where id = v_sale;
  for n in 1..8 loop
    foreach x in array p_order loop
      perform pg_temp.sync(x, case when (v_closed ->> x)::boolean then jsonb_build_array(pg_temp.ev('echo' || x, 10, 14)) else '[]' end);
      -- This listing now reads our calendar.
      v_closed := v_closed || jsonb_build_object(x, pg_temp.exported((select feed from u where name = x)) <> '[]');
      if (v_closed ->> x)::boolean then raise exception 'cycle %: % was closed again', n, x; end if;
    end loop;
    if pg_temp.reals() = '' then return n; end if;
  end loop;
  return 0;
end; $$;
select is(pg_temp.cycles(o), 2, 'refreshing in the order ' || o::text || ', nothing is closed again and the nights are free in the second cycle')
  from (values (array['A','B','C']), (array['A','C','B']), (array['B','A','C']), (array['B','C','A']), (array['C','A','B']), (array['C','B','A'])) t(o);

select pg_temp.reset();
create temp table sale as select pg_temp.block('A', 10, 14) as id;
delete from public.calendar_blocks where id = (select id from sale);
select ok(bool_and(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('echo', 10, 14)))), 'Airbnb keeps sending the old "Not available" for five cycles')
  from generate_series(1, 5);
select is(pg_temp.reals(), 'B10-14', 'our calendar stays closed meanwhile');
select is(pg_temp.exported((select feed from u where name = 'A')) || pg_temp.exported((select feed from u where name = 'B')) || pg_temp.exported((select feed from u where name = 'C')),
  '[]'::jsonb, 'but Airbnb is not told to close any listing');
select is(pg_temp.exported('ee119200-0000-4000-8000-0000000000c1'), '[{"s": 10, "e": 14}]'::jsonb, 'Booking is: it may be a real closure');
select ok(pg_temp.sync('B', '[]'), 'Airbnb stops sending it');
select is(pg_temp.reals() || pg_temp.exported('ee119200-0000-4000-8000-0000000000c1')::text, '[]', 'and the nights are free everywhere');

select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'a "Not available"');
insert into public.stay_details(org_id, feed_id, external_uid, guest_name)
select 'ee119200-0000-4000-8000-000000000001', feed, pg_temp.uid('m'), 'Juan' from u where name = 'B';
select is(pg_temp.exported((select feed from u where name = 'A')), '[{"s": 10, "e": 14}]'::jsonb, 'with a guest name it is a stay and closes the other listings');
select pg_temp.reset();
select pg_temp.block('A', 12, 13);
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 16))), 'one in two pieces');
select is(pg_temp.exported((select feed from u where name = 'C')), '[{"s": 12, "e": 13}]'::jsonb, 'without a name neither piece closes the other listings: the accepted price');
insert into public.stay_details(org_id, feed_id, external_uid, guest_name)
select 'ee119200-0000-4000-8000-000000000001', feed, pg_temp.uid('m'), 'Juan' from u where name = 'B';
select is(pg_temp.exported((select feed from u where name = 'C')), '[{"s": 10, "e": 12}, {"s": 12, "e": 13}, {"s": 13, "e": 16}]'::jsonb, 'with a name both do');
select pg_temp.reset();
update public.ical_feeds set channel = 'other' where org_id = 'ee119200-0000-4000-8000-000000000001' and channel = 'airbnb';
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'a closure of another provider');
select is(pg_temp.exported((select feed from u where name = 'A')), '[{"s": 10, "e": 14}]'::jsonb, 'is never our echo: it is exported');
update public.ical_feeds set channel = 'airbnb' where org_id = 'ee119200-0000-4000-8000-000000000001' and channel = 'other';
select pg_temp.reset();
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('r', 10, 14, false))), 'a reservation');
select is(pg_temp.exported((select feed from u where name = 'A')), '[{"s": 10, "e": 14}]'::jsonb, 'closes them as always');
update public.properties set exclusive_occupancy = false where id = 'ee119200-0000-4000-8000-000000000002';
insert into public.unit_components(org_id, property_id, parent_unit_id, child_unit_id)
select 'ee119200-0000-4000-8000-000000000001', 'ee119200-0000-4000-8000-000000000002', (select id from u where name = 'C'), id from u where name in ('A', 'B');
select pg_temp.reset();
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'with the mode off, a "Not available" of a component');
select is(pg_temp.exported((select feed from u where name = 'C')), '[{"s": 10, "e": 14}]'::jsonb, 'still closes the combination on Airbnb');
select pg_temp.reset();
delete from public.unit_components where org_id = 'ee119200-0000-4000-8000-000000000001';
update public.properties set exclusive_occupancy = true where id = 'ee119200-0000-4000-8000-000000000002';

-- ─── The piece with the plain uid is always there ────────────────────────────
select pg_temp.block('A', 12, 14);
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 20))), 'a "Not available" in two pieces');
update public.calendar_blocks set external_uid = pg_temp.uid('m') || '#x' where external_uid = pg_temp.uid('m');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 20))), 'whose first piece lost the plain uid');
select is((select string_agg(coalesce(nullif(split_part(external_uid, '#', 2), ''), 'plain'), ',' order by period) from public.calendar_blocks where feed_id is not null),
  'plain,' || pg_temp.d(14), 'gets it back on the next sync');
select is(pg_temp.reals(), 'A12-14 B10-12 B14-20', 'on the same nights');
delete from public.calendar_blocks where external_uid = pg_temp.uid('m');
select pg_temp.block('C', 10, 12);
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 20))), 'when another stay takes the first piece');
select is((select external_uid from public.calendar_blocks where feed_id is not null), pg_temp.uid('m'), 'the one that remains carries the plain uid');

-- ─── A note or a reminder is never lost ──────────────────────────────────────
select pg_temp.reset();
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'a "Not available" of B');
select pg_temp.note('B', 'm', 'Paint the wall', pg_temp.d(0));
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('r', 9, 15, false))), 'and a reservation of A over all its nights');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'A9-15 B10-14*/0', 'the reservation wins the nights and the note keeps its row');
select is((select count(*)::int from public.calendar_blocks s join public.calendar_blocks o on o.id = s.derived_from where o.is_echo), 0, 'which closes nothing');
create temp table kept as select id from public.calendar_blocks where is_echo and derived_from is null;
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'B again');
select is((select id from public.calendar_blocks where is_echo and derived_from is null), (select id from kept), 'does not touch it');
select is((select note from public.stay_details where external_uid = pg_temp.uid('m')), 'Paint the wall', 'nor the note');
select is(pg_temp.exported('ee119200-0000-4000-8000-0000000000c1'), '[{"s": 9, "e": 15}]'::jsonb, 'only the reservation is exported');
create temp table claimed(v jsonb);
do $$
declare v jsonb;
begin
  for i in 1..20 loop
    v := public.cron_claim_owner_digest(0);
    exit when v is null;
    insert into claimed values (v);
  end loop;
end $$;
select is((select v -> 'reminders' -> 0 ->> 'note' from claimed where v ->> 'orgId' = 'ee119200-0000-4000-8000-000000000001'), 'Paint the wall', 'the reminder is sent');

select ok(pg_temp.sync('A', '[]'), 'the reservation is cancelled');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'and the "Not available" is still there');
select is(pg_temp.reals(), 'B10-14', 'it occupies its nights again');
select pg_temp.block('A', 20, 24);
select pg_temp.note('B', 'n', null, pg_temp.d(5));
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 14), pg_temp.ev('n', 20, 24))), 'one that arrives covered, with only a reminder');
select is(pg_temp.reals(), 'A20-24 B10-14 B20-24*', 'is kept as well');
insert into public.units(id, org_id, property_id, name, kind, max_guests, included_guests)
values ('ee119200-0000-4000-8000-0000000000a9', 'ee119200-0000-4000-8000-000000000001', 'ee119200-0000-4000-8000-000000000002', 'New', 'entire_place', 4, 2);
select is((select count(*)::int from public.calendar_blocks where unit_id = 'ee119200-0000-4000-8000-0000000000a9'), 2, 'a new unit copies the stays, not the informational row');
update public.stay_details set guest_name = 'Juan' where external_uid = pg_temp.uid('n');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 14), pg_temp.ev('n', 20, 24))), 'if the owner names its guest');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'A20-24 B10-14 B20-24*/1', 'it is a conflict, and the note keeps its row');
update public.stay_details set guest_name = null where external_uid = pg_temp.uid('n');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 14), pg_temp.ev('n', 20, 24))), 'without the name');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'A20-24 B10-14 B20-24*/0', 'it is informational again');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'when Airbnb stops sending it');
select is(pg_temp.reals(), 'A20-24 B10-14', 'the row goes');
select pg_temp.note('B', 'n', 'x');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('n', 20, 24))), 'and with one stored');
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select is(public.set_exclusive_occupancy('ee119200-0000-4000-8000-000000000001', 'ee119200-0000-4000-8000-000000000002', false) ->> 'ok', 'true', 'the mode can be switched off');
reset role;
select is(pg_temp.reals(), 'A20-24', 'no informational row is left without the mode');
update public.properties set exclusive_occupancy = true where id = 'ee119200-0000-4000-8000-000000000002';

-- ─── What Airbnb must know wins over an unnamed "Not available" ──────────────
-- Nights 10-14 as closed on Airbnb for units A, B and C.
create function pg_temp.closed_on_airbnb() returns text language sql as $$
  select coalesce(string_agg(name, ',' order by name), '') from u where pg_temp.exported(feed) @> '[{"s": 10, "e": 14}]'
$$;
insert into public.ical_feeds(id, org_id, unit_id, channel, import_url)
select 'ee119200-0000-4000-8000-0000000000c3', 'ee119200-0000-4000-8000-000000000001', id, 'booking', 'https://admin.booking.com/ical/test.ics' from u where name = 'C';
insert into public.ical_feeds(id, org_id, unit_id, channel, import_url)
select 'ee119200-0000-4000-8000-0000000000c4', 'ee119200-0000-4000-8000-000000000001', id, 'vrbo', 'https://www.vrbo.com/icalendar/test.ics' from u where name = 'A';

select pg_temp.reset();
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'a "Not available" on A');
select is(pg_temp.closed_on_airbnb(), '', 'closes no other listing');
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('r', 10, 14, false)), 'ee119200-0000-4000-8000-0000000000c1'), 'a Booking reservation of the same unit');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'A10-14/0', 'takes its nights without a conflict');
select is(pg_temp.closed_on_airbnb(), 'A,B,C', 'and closes every listing on Airbnb');
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'Airbnb again');
select is(pg_temp.reals() || pg_temp.closed_on_airbnb(), 'A10-14A,B,C', 'changes nothing');

select pg_temp.reset();
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('m', 8, 16))), 'a longer "Not available" on A');
select ok(pg_temp.sync('C', jsonb_build_array(pg_temp.ev('r', 10, 14, false)), 'ee119200-0000-4000-8000-0000000000c3'), 'and a Booking reservation of C');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'A8-10 A14-16 C10-14/0', 'takes only its nights');
select is(pg_temp.closed_on_airbnb(), 'A,B,C', 'and closes every listing on Airbnb');

select pg_temp.reset();
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'a "Not available" on A');
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('v', 10, 14)), 'ee119200-0000-4000-8000-0000000000c4'), 'and a "Blocked" of Vrbo, maybe our own echo');
select is(pg_temp.reals() || '/' || pg_temp.conflicts() || pg_temp.closed_on_airbnb(), 'A10-14/1', 'does not displace it nor close Airbnb');
select pg_temp.reset();
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'a "Not available" on A');
select pg_temp.note('B', 'n', null);
update public.stay_details set guest_name = 'Juan' where external_uid = pg_temp.uid('n');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('n', 10, 14))), 'and one on B with a guest name');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'B10-14/0', 'the stay wins');
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('r', 10, 14, false)), 'ee119200-0000-4000-8000-0000000000c1'), 'a reservation over a named one');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'B10-14/1', 'is still a conflict');

select pg_temp.reset();
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'a "Not available" on A');
insert into public.stay_details(org_id, feed_id, external_uid, guest_name)
values ('ee119200-0000-4000-8000-000000000001', 'ee119200-0000-4000-8000-0000000000c4', pg_temp.uid('v'), 'Ana');
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('v', 10, 14)), 'ee119200-0000-4000-8000-0000000000c4'), 'and a "Blocked" of Vrbo with a guest name');
select is(pg_temp.reals() || '/' || pg_temp.conflicts() || pg_temp.closed_on_airbnb(), 'A10-14/0A,B,C', 'is a stay: it wins and closes Airbnb');

-- A reservation that cannot be stored whole: its nights under a mirror must not stay open on Airbnb.
select pg_temp.reset();
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'a "Not available" on A');
select pg_temp.block('C', 14, 16);
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('r', 10, 16, false)), 'ee119200-0000-4000-8000-0000000000c1'), 'a Booking reservation over it and over another block');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'A10-14 C14-16/1', 'is a conflict');
select is(pg_temp.closed_on_airbnb(), 'B,C', 'and meanwhile the "Not available" of A closes the other listings');
select ok(pg_temp.sync('A', '[]', 'ee119200-0000-4000-8000-0000000000c1'), 'the reservation is cancelled');
select is(pg_temp.closed_on_airbnb(), '', 'and they open again');

-- A block from the panel, as a staff member would write it.
create function pg_temp.panel(p_unit text, p_from integer, p_to integer) returns uuid language plpgsql as $$
declare v_unit uuid := (select id from u where name = p_unit); v_id uuid;
begin
  perform set_config('request.jwt.claims', '{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}', true);
  perform set_config('role', 'authenticated', true);
  v_id := public.create_manual_calendar_block('ee119200-0000-4000-8000-000000000001', v_unit, pg_temp.d(p_from), pg_temp.d(p_to), 'Family', 'personal');
  perform set_config('role', 'none', true);
  return v_id;
end; $$;
insert into public.memberships(org_id, user_id, role) values ('ee119200-0000-4000-8000-000000000001', 'c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40', 'staff');
select ok(not has_function_privilege('anon', 'public.create_manual_calendar_block(uuid,uuid,date,date,text,text)', 'EXECUTE'), 'anon still cannot create blocks');
select pg_temp.reset();
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'a "Not available" on A');
select pg_temp.note('A', 'm', 'Paint');
select isnt(pg_temp.panel('A', 10, 14), null, 'a block of the panel on the same dates');
select is(pg_temp.reals(), 'A10-14 A10-14*', 'takes them, and the note keeps its row');
select is(pg_temp.closed_on_airbnb(), 'A,B,C', 'and closes every listing on Airbnb');
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'the next sync');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'A10-14 A10-14*/0', 'changes nothing');
select pg_temp.reset();
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('m', 8, 16))), 'a longer one on A');
select isnt(pg_temp.panel('B', 10, 14), null, 'a block of the panel on B');
select is(pg_temp.reals() || pg_temp.closed_on_airbnb(), 'A8-10 A14-16 B10-14A,B,C', 'keeps the other nights of the "Not available"');
select throws_ok($$select pg_temp.panel('C', 12, 15)$$, '23P01', null, 'over another block it is refused');
select is(pg_temp.reals(), 'A8-10 A14-16 B10-14', 'and nothing changes, not even the mirror it also touched');
select pg_temp.reset();
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('r', 10, 14, false))), 'a real reservation');
select throws_ok($$select pg_temp.panel('A', 10, 14)$$, '23P01', null, 'is never displaced by a block');
select pg_temp.reset();
update public.properties set exclusive_occupancy = false where id = 'ee119200-0000-4000-8000-000000000002';
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('m', 10, 14))), 'with the mode off, a "Not available"');
select throws_ok($$select pg_temp.panel('A', 10, 14)$$, '23P01', null, 'is not displaced by a block');
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('r', 10, 14, false)), 'ee119200-0000-4000-8000-0000000000c1'), 'nor by a Booking reservation');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'A10-14/1', 'as always');
update public.properties set exclusive_occupancy = true where id = 'ee119200-0000-4000-8000-000000000002';

-- ─── A named informational row is not a second stay ──────────────────────────
select pg_temp.reset();
select pg_temp.block('A', 0, 4);
select pg_temp.note('B', 'n', 'Call', pg_temp.d(0));
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('n', 0, 4))), 'a covered "Not available" with a note, from today');
update public.stay_details set guest_name = 'Juan' where external_uid = pg_temp.uid('n');
delete from public.owner_digest_runs where org_id = 'ee119200-0000-4000-8000-000000000001';
truncate claimed;
do $$
declare v jsonb;
begin
  for i in 1..20 loop
    v := public.cron_claim_owner_digest(0);
    exit when v is null;
    insert into claimed values (v);
  end loop;
end $$;
select is((select jsonb_array_length(v -> 'arrivals') || '/' || jsonb_array_length(v -> 'reminders') from claimed where v ->> 'orgId' = 'ee119200-0000-4000-8000-000000000001'),
  '0/1', 'with a guest name it is not an arrival, and its reminder is sent');
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select is((select count(*)::int from public.list_ical_rentals_to_complete('ee119200-0000-4000-8000-000000000001')), 0, 'nor a rental to complete');
reset role;

-- ─── A split reservation is one stay ─────────────────────────────────────────
select pg_temp.reset();
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('r', 0, 4, false))), 'a reservation of four nights from today');
delete from public.calendar_blocks where org_id = 'ee119200-0000-4000-8000-000000000001';
select pg_temp.block('A', 0, 1);
select private.place_ical_block(feed, pg_temp.uid('r'), datemultirange(daterange(pg_temp.d(-1), pg_temp.d(3))), false) from u where name = 'B';
select is(pg_temp.reals(), 'A0-1 B-1-0 B1-3', 'put back around another stay, in two pieces');
delete from public.owner_digest_runs where org_id = 'ee119200-0000-4000-8000-000000000001';
truncate claimed;
do $$
declare v jsonb;
begin
  for i in 1..20 loop
    v := public.cron_claim_owner_digest(0);
    exit when v is null;
    insert into claimed values (v);
  end loop;
end $$;
select is((select jsonb_array_length(v -> 'arrivals') || '/' || jsonb_array_length(v -> 'departures') from claimed where v ->> 'orgId' = 'ee119200-0000-4000-8000-000000000001'),
  '0/1', 'the second piece, which starts tomorrow, is not another arrival');
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select is((select count(*)::int from public.list_ical_rentals_to_complete('ee119200-0000-4000-8000-000000000001')), 1, 'and there is one rental to complete');
reset role;

select * from finish();
rollback;
