-- SD-1191: switching properties.exclusive_occupancy on and off, over real data. The origins x villas matrix is in 0063.
-- Own organization and property: units A and B (independent), C = A + B (SD-212) and D (in no combination). The Saywa seed owner is made owner of
-- it and the Saywa staff member, staff.
begin;
select no_plan();

insert into public.organizations(id, name) values ('ee119100-0000-4000-8000-000000000001', 'Exclusive tests'), ('ee119100-0000-4000-8000-0000000000f1', 'Other org');
insert into public.memberships(org_id, user_id, role) values
  ('ee119100-0000-4000-8000-000000000001', 'a3b45db1-7c15-4528-a4ba-be625665fb6d', 'owner'),
  ('ee119100-0000-4000-8000-000000000001', 'c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40', 'staff');
insert into public.properties(id, org_id, slug, subdomain, name, whatsapp_number) values
  ('ee119100-0000-4000-8000-000000000002', 'ee119100-0000-4000-8000-000000000001', 'exclusive-tests', 'exclusive-tests', 'Exclusive tests', '51999999999'),
  ('ee119100-0000-4000-8000-0000000000f2', 'ee119100-0000-4000-8000-0000000000f1', 'exclusive-other', 'exclusive-other', 'Other', '51999999999');
create temp table u(name text primary key, id uuid, feed uuid);
insert into u select n, ('ee119100-0000-4000-8000-0000000000a' || i)::uuid, ('ee119100-0000-4000-8000-0000000000b' || i)::uuid
  from unnest(array['A', 'B', 'C', 'D']) with ordinality t(n, i);
insert into public.units(id, org_id, property_id, name, kind, max_guests, included_guests)
select id, 'ee119100-0000-4000-8000-000000000001', 'ee119100-0000-4000-8000-000000000002', name, 'entire_place', 4, 2 from u;
insert into public.unit_components(org_id, property_id, parent_unit_id, child_unit_id)
select 'ee119100-0000-4000-8000-000000000001', 'ee119100-0000-4000-8000-000000000002', (select id from u where name = 'C'), id from u where name in ('A', 'B');
insert into public.ical_feeds(id, org_id, unit_id, channel, import_url)
select feed, 'ee119100-0000-4000-8000-000000000001', id, 'airbnb', 'https://www.airbnb.com/calendar/ical/test.ics' from u;

create function pg_temp.d(n integer) returns date language sql stable as $$ select ((now() at time zone 'America/Lima')::date + n)::date $$;
create function pg_temp.block(p_unit text, p_from integer, p_to integer, p_note text default null) returns uuid language sql as $$
  insert into public.calendar_blocks(org_id, property_id, unit_id, period, source, note)
  select 'ee119100-0000-4000-8000-000000000001', 'ee119100-0000-4000-8000-000000000002', id, daterange(pg_temp.d(p_from), pg_temp.d(p_to)), 'manual', p_note
    from u where name = p_unit returning id
$$;
create function pg_temp.sync(p_unit text, p_events jsonb) returns boolean language plpgsql as $$
declare v_feed uuid := (select feed from u where name = p_unit); v_token uuid;
begin
  v_token := (public.cron_begin_ical_sync(v_feed) ->> 'token')::uuid;
  return public.cron_finish_ical_sync(v_feed, v_token, p_events, null);
end; $$;
create function pg_temp.event(p_from integer, p_to integer, p_blocked boolean default false) returns jsonb language sql stable as $$
  select jsonb_build_object('uid', md5(p_from || '/' || p_to) || md5('x'), 'start', pg_temp.d(p_from)::text, 'end', pg_temp.d(p_to)::text)
    || case when p_blocked then '{"blocked": true}'::jsonb else '{}'::jsonb end
$$;
create function pg_temp.switch(p_on boolean, p_sub text default 'a3b45db1-7c15-4528-a4ba-be625665fb6d') returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_sub)::text, true);
  perform set_config('role', 'authenticated', true);
  r := public.set_exclusive_occupancy('ee119100-0000-4000-8000-000000000001', 'ee119100-0000-4000-8000-000000000002', p_on);
  perform set_config('role', 'none', true);
  return r;
end; $$;
-- Every row of the calendar, without ids: what "nothing changed" means.
create function pg_temp.picture() returns text language sql as $$
  select coalesce(string_agg(concat_ws(' ', x.name, b.period, b.source, b.is_echo, b.derived_from, b.note), E'\n' order by x.name, b.period, b.source, b.is_echo, b.derived_from), '')
    from public.calendar_blocks b join u x on x.id = b.unit_id
$$;
create function pg_temp.occupied(p_from integer, p_to integer) returns text language sql as $$
  select coalesce(string_agg(distinct x.name, ',' order by x.name), '') from public.calendar_blocks b join u x on x.id = b.unit_id
   where b.period && daterange(pg_temp.d(p_from), pg_temp.d(p_to))
$$;
create function pg_temp.enabled() returns boolean language sql as $$ select exclusive_occupancy from public.properties where id = 'ee119100-0000-4000-8000-000000000002' $$;
create temp table saved(k text primary key, v text);

-- ─── Permissions ─────────────────────────────────────────────────────────────
select is((select count(*)::int from public.properties where exclusive_occupancy), 0, 'every property starts with the mode off');
select ok(not has_function_privilege('anon', 'public.set_exclusive_occupancy(uuid,uuid,boolean)', 'EXECUTE'), 'anon cannot switch it');
select ok(not has_column_privilege('authenticated', 'public.properties', 'exclusive_occupancy', 'UPDATE'), 'nobody can write the flag directly');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.set_exclusive_occupancy(uuid,uuid,boolean)'::regprocedure),
  'the RPC is SECURITY DEFINER with an empty search_path');
select is((select string_agg(proname, ',') from pg_proc where pronamespace = 'private'::regnamespace
  and proname in ('unit_is_exclusive', 'related_units', 'place_ical_block', 'resync_property_shadows', 'unit_exclusive_shadows', 'calendar_block_exclusive_delete_lock',
    'sync_block_shadows', 'calendar_block_shadow_lock', 'release_expired_holds', 'finish_ical_sync_core')
  and (has_function_privilege('authenticated', oid, 'EXECUTE') or has_function_privilege('anon', oid, 'EXECUTE'))), null, 'the private helpers stay private');
select throws_ok($$select pg_temp.switch(true, 'c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40')$$, '42501', 'not allowed', 'staff cannot switch it');
select throws_ok($$select pg_temp.switch(null)$$, '22023', 'invalid input', 'the value is required');
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select throws_ok($$select public.set_exclusive_occupancy('ee119100-0000-4000-8000-000000000001', 'ee119100-0000-4000-8000-0000000000f2', true)$$,
  '42501', 'not allowed', 'a property of another organization is refused');
select throws_ok($$select public.set_exclusive_occupancy('ee119100-0000-4000-8000-0000000000f1', 'ee119100-0000-4000-8000-0000000000f2', true)$$,
  '42501', 'not allowed', 'so is another organization');
reset role;

-- ─── Conflicts: nothing changes and the dates are listed ─────────────────────
select pg_temp.block('A', -40, -36, 'past A'), pg_temp.block('B', -38, -34, 'past B'); -- both over: they never count
select pg_temp.block('A', 10, 14, 'stay A');
insert into saved select 'b', pg_temp.block('B', 12, 16, 'stay B');
select pg_temp.block('D', 20, 22, 'stay D');
insert into saved select 'before', pg_temp.picture();
select is(pg_temp.switch(true), jsonb_build_object('ok', false, 'enabled', false, 'total', 1, 'conflicts',
  jsonb_build_array(jsonb_build_object('starts', pg_temp.d(12), 'ends', pg_temp.d(14), 'units', jsonb_build_array('A', 'B')))),
  'with A and B taken on the same nights it answers exactly those nights');
select is(pg_temp.enabled(), false, 'the mode stays off');
select is(pg_temp.picture(), (select v from saved where k = 'before'), 'and not one row of the calendar changed');

-- ─── On and off ──────────────────────────────────────────────────────────────
delete from public.calendar_blocks where id = (select v::uuid from saved where k = 'b');
update saved set v = pg_temp.picture() where k = 'before';
select is(pg_temp.switch(true), '{"ok": true, "enabled": true}'::jsonb, 'without the conflict it is switched on (stays already over do not count)');
select is(pg_temp.occupied(10, 14), 'A,B,C,D', 'a stay that was already there now occupies every unit');
select is(pg_temp.occupied(20, 22), 'A,B,C,D', 'also from a unit in no combination');
select is((select count(*)::int from public.calendar_blocks where org_id = 'ee119100-0000-4000-8000-000000000001' and is_echo and upper(period) > pg_temp.d(0)), 0,
  'every current shadow is under the exclusion constraint');
select throws_ok($$select pg_temp.block('B', 13, 15)$$, '23P01', null, 'the sibling is refused by the constraint');
select throws_ok($$select pg_temp.block('B', 21, 23)$$, '23P01', null, 'so is any unit over the unrelated one');
insert into saved select 'on', pg_temp.picture();
select is(pg_temp.switch(true), '{"ok": true, "enabled": true}'::jsonb, 'switching it on twice is harmless');
select is(pg_temp.picture(), (select v from saved where k = 'on'), 'and changes nothing');

-- A unit created later starts with the taken dates; editing the combination keeps the mode.
insert into u values ('E', 'ee119100-0000-4000-8000-0000000000a5', 'ee119100-0000-4000-8000-0000000000b5');
insert into public.units(id, org_id, property_id, name, kind, max_guests, included_guests)
select id, 'ee119100-0000-4000-8000-000000000001', 'ee119100-0000-4000-8000-000000000002', name, 'entire_place', 4, 2 from u where name = 'E';
select is(pg_temp.occupied(10, 14), 'A,B,C,D,E', 'a new unit starts occupied on the taken dates');
select throws_ok($$select pg_temp.block('E', 13, 15)$$, '23P01', null, 'and refuses them');
delete from public.units where id = (select id from u where name = 'E');
delete from u where name = 'E';
set local role authenticated;
select lives_ok($$select public.set_unit_components('ee119100-0000-4000-8000-000000000001', 'ee119100-0000-4000-8000-0000000000a3', array['ee119100-0000-4000-8000-0000000000a1']::uuid[])$$,
  'the combination can be edited while the mode is on');
reset role;
select is(pg_temp.occupied(10, 14), 'A,B,C,D', 'without losing the shadows of the mode');
set local role authenticated;
select public.set_unit_components('ee119100-0000-4000-8000-000000000001', 'ee119100-0000-4000-8000-0000000000a3',
  array['ee119100-0000-4000-8000-0000000000a1', 'ee119100-0000-4000-8000-0000000000a2']::uuid[]);
reset role;

select is(pg_temp.switch(false), '{"ok": true, "enabled": false}'::jsonb, 'it is switched off');
select is(pg_temp.picture(), (select v from saved where k = 'before'), 'and the calendar is exactly what it was before');

-- ─── Airbnb mirrors ("Not available", SD-1160) across siblings ───────────────
delete from public.calendar_blocks where org_id = 'ee119100-0000-4000-8000-000000000001';
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.event(30, 33))), 'Airbnb: a stay on A');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.event(30, 33, true))), 'and its mirror on B, imported because the mode is off');
select ok(pg_temp.sync('D', jsonb_build_array(pg_temp.event(30, 33, true), pg_temp.event(50, 52, true))), 'another mirror on D, next to a block of its own');
select is(pg_temp.switch(true) ->> 'ok', 'true', 'mirrors are not a conflict');
select is((select string_agg(x.name || lower(b.period) - pg_temp.d(0), ',' order by x.name, b.period) from public.calendar_blocks b join u x on x.id = b.unit_id where b.derived_from is null), 'A30,D50',
  'only the redundant mirrors are dropped');
select is(pg_temp.occupied(30, 33), 'A,B,C,D', 'and the nights stay taken everywhere');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.event(30, 33, true))), 'the mirror comes again');
select is((select count(*)::int from public.sync_conflicts where org_id = 'ee119100-0000-4000-8000-000000000001'), 0, 'and is not reported as a conflict');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.event(40, 43, true))), 'now the mirror arrives before its stay');
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.event(30, 33), pg_temp.event(40, 43))), 'and the stay after');
select is((select count(*)::int from public.sync_conflicts where org_id = 'ee119100-0000-4000-8000-000000000001'), 0, 'the stay replaces the mirror of its sibling');
select is((select x.name from public.calendar_blocks b join u x on x.id = b.unit_id where b.derived_from is null and b.period = daterange(pg_temp.d(40), pg_temp.d(43))), 'A', 'and it is the one that remains');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.event(40, 43))), 'a real reservation on the sibling, same nights');
select is((select count(*)::int from public.sync_conflicts where org_id = 'ee119100-0000-4000-8000-000000000001'), 1, 'is a conflict, never a double booking');
select is((select blocking_sources::text from public.sync_conflicts where org_id = 'ee119100-0000-4000-8000-000000000001'), '{ical}', 'and it names the reservation behind the shadow, not a manual block');

-- A mirror longer than the stay is not redundant: undone with the rest.
select is(pg_temp.switch(false) ->> 'ok', 'true', 'off again');
delete from public.calendar_blocks where org_id = 'ee119100-0000-4000-8000-000000000001';
select pg_temp.sync('A', jsonb_build_array(pg_temp.event(30, 33), pg_temp.event(60, 62))), pg_temp.sync('B', jsonb_build_array(pg_temp.event(30, 33, true), pg_temp.event(60, 64, true)));
update saved set v = pg_temp.picture() where k = 'before';
select is(pg_temp.switch(true) ->> 'total', '1', 'a mirror with an uncovered night is a conflict');
select is(pg_temp.picture(), (select v from saved where k = 'before'), 'and the redundant mirror dropped on the way is back');

-- The owner wrote a guest on a "Not available": it is a stay, not a mirror.
insert into public.stay_details(org_id, feed_id, external_uid, guest_name)
select 'ee119100-0000-4000-8000-000000000001', b.feed_id, b.external_uid, 'Juan' from public.calendar_blocks b join u x on x.feed = b.feed_id
 where x.name = 'B' and b.period = daterange(pg_temp.d(30), pg_temp.d(33));
select is(pg_temp.switch(true) ->> 'total', '2', 'a mirror with a guest name is reported, never deleted');
update public.stay_details set guest_name = null, note = 'Call Airbnb' where org_id = 'ee119100-0000-4000-8000-000000000001';
select is(pg_temp.switch(true) ->> 'total', '2', 'nor one with a note');
update public.stay_details set note = null, remind_on = pg_temp.d(29) where org_id = 'ee119100-0000-4000-8000-000000000001';
select is(pg_temp.switch(true) ->> 'total', '2', 'nor one with a reminder');

-- ─── "Not available" that overlaps only in part: no night is lost ────────────
create function pg_temp.ev(p_uid text, p_from integer, p_to integer, p_blocked boolean default true) returns jsonb language sql stable as $$
  select jsonb_build_object('uid', md5(p_uid) || md5(p_uid), 'start', pg_temp.d(p_from)::text, 'end', pg_temp.d(p_to)::text)
    || case when p_blocked then '{"blocked": true}'::jsonb else '{}'::jsonb end
$$;
-- Real blocks, as "unit from-to", where from and to are days from today.
create function pg_temp.reals() returns text language sql as $$
  select coalesce(string_agg(x.name || (lower(b.period) - pg_temp.d(0)) || '-' || (upper(b.period) - pg_temp.d(0)), ' ' order by x.name, b.period), '')
    from public.calendar_blocks b join u x on x.id = b.unit_id where b.derived_from is null
$$;
create function pg_temp.conflicts() returns integer language sql as $$
  select count(*)::int from public.sync_conflicts where org_id = 'ee119100-0000-4000-8000-000000000001'
$$;
-- Nights of [p_from, p_to) free in at least one unit.
create function pg_temp.free(p_from integer, p_to integer) returns text language sql as $$
  select coalesce(string_agg(distinct n::text, ','), '') from generate_series(p_from, p_to - 1) n, u x
   where not exists (select 1 from public.calendar_blocks b where b.unit_id = x.id and b.period @> pg_temp.d(n))
$$;
create function pg_temp.ids() returns text language sql as $$ select string_agg(id::text, ',' order by id) from public.calendar_blocks where org_id = 'ee119100-0000-4000-8000-000000000001' $$;
create function pg_temp.reset() returns void language sql as $$
  delete from public.stay_details where org_id = 'ee119100-0000-4000-8000-000000000001';
  delete from public.calendar_blocks where org_id = 'ee119100-0000-4000-8000-000000000001';
  delete from public.sync_conflicts where org_id = 'ee119100-0000-4000-8000-000000000001';
$$;
select pg_temp.reset();
select is(pg_temp.switch(true) ->> 'ok', 'true', 'exclusive over an empty calendar');

select pg_temp.block('A', 12, 14, 'stay A');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 20))), 'a "Not available" on B around the stay of A');
select is(pg_temp.reals(), 'A12-14 B10-12 B14-20', 'only the uncovered nights are stored');
select is(pg_temp.free(10, 20), '', 'and no unit has a free night');
select is(pg_temp.conflicts(), 0, 'without a conflict');
select is((select count(distinct split_part(external_uid, '#', 1))::int from public.calendar_blocks where feed_id is not null), 1, 'both pieces belong to the same event');
update saved set v = pg_temp.ids() where k = 'before';
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 20))), 'the same feed again');
select is(pg_temp.ids(), (select v from saved where k = 'before'), 'does not touch a single row');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 11, 16))), 'the event gets shorter');
select is(pg_temp.reals(), 'A12-14 B11-12 B14-16', 'and so do its pieces');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 12))), 'shorter still');
select is(pg_temp.reals(), 'A12-14 B10-12', 'one piece left');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 20))), 'then it is extended over the stay');
select is(pg_temp.reals() || '/' || pg_temp.free(10, 20), 'A12-14 B10-12 B14-20/', 'no night is lost');
select is(pg_temp.conflicts(), 0, 'and still no conflict');
delete from public.calendar_blocks where note = 'stay A';
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 20))), 'the stay of A is cancelled and the event is still there');
select is(pg_temp.reals(), 'B10-20', 'the pieces become one block again');
select ok(pg_temp.sync('B', '[]'), 'the event disappears');
select is(pg_temp.reals() || pg_temp.occupied(0, 100), '', 'with every piece and shadow');

-- A reservation that lands in the middle of a "Not available" keeps the other nights closed, before the other feed syncs again.
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 20))), 'first the "Not available" of B');
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('r', 12, 14, false))), 'then the reservation of A');
select is(pg_temp.reals() || '/' || pg_temp.free(10, 20), 'A12-14 B10-12 B14-20/', 'it takes its nights and nothing else opens');
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('r', 15, 17, false))), 'the reservation moves inside a piece');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 20))), 'and B syncs');
select is(pg_temp.reals() || '/' || pg_temp.free(10, 20), 'A15-17 B10-15 B17-20/', 'the pieces follow');
select is(pg_temp.conflicts(), 0, 'without conflicts');

-- A real reservation that cannot be extended is a conflict, and keeps the nights it had.
select pg_temp.reset();
select pg_temp.block('A', 12, 14, 'stay A');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('r', 10, 12, false))), 'a reservation on B');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('r', 10, 13, false))), 'is extended over the stay of A');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'A12-14 B10-12/1', 'a conflict, and its old nights stay closed');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('r', 10, 13, false))), 'the same again');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'A12-14 B10-12/1', 'nothing is duplicated');
-- Another event of the feed may take the dates it leaves.
select pg_temp.reset();
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('x', 10, 12, false), pg_temp.ev('y', 14, 16, false))), 'two reservations on B');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('x', 14, 16, false), pg_temp.ev('y', 10, 12, false))), 'swap their dates');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'B10-12 B14-16/0', 'and both moves are accepted');

-- A "Not available" with a guest name is a stay: never split, and never replaced.
select pg_temp.reset();
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('m', 10, 12))), 'a "Not available" on B');
insert into public.stay_details(org_id, feed_id, external_uid, guest_name)
select org_id, feed_id, external_uid, 'Juan' from public.calendar_blocks where feed_id is not null;
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('r', 11, 13, false))), 'gets a name before a reservation on A');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'B10-12/1', 'two stays: a conflict');

-- ─── Our own export coming back from Airbnb ──────────────────────────────────
select pg_temp.reset();
insert into saved select 'web', pg_temp.block('A', 10, 14, 'sold here');
select ok((select public.get_ical_export(f.export_token) -> 'blocks' @> jsonb_build_array(jsonb_build_object('starts', pg_temp.d(10), 'ends', pg_temp.d(14)))
  from public.ical_feeds f where f.id = (select feed from u where name = 'B')), 'a stay sold here on A closes B on Airbnb');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('echo', 10, 14))), 'Airbnb returns it as "Not available" of B');
select ok(pg_temp.sync('A', jsonb_build_array(pg_temp.ev('echo', 10, 14))), 'and of A itself');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'A10-14/0', 'both are recognised as mirrors: no block, no conflict');
select ok(pg_temp.sync('B', jsonb_build_array(pg_temp.ev('echo', 10, 14))), 'on every sync');
select is(pg_temp.reals() || '/' || pg_temp.conflicts(), 'A10-14/0', 'the same');

select * from finish();
rollback;
