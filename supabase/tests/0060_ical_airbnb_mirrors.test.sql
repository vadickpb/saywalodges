-- SD-1160: both sync orders and both directions of Airbnb mirrors in combined units.
begin;
select no_plan();

insert into public.organizations(id, name) values ('ee116000-0000-4000-8000-000000000001', 'Mirror tests');
insert into public.properties(id, org_id, slug, subdomain, name, whatsapp_number)
values ('ee116000-0000-4000-8000-000000000002', 'ee116000-0000-4000-8000-000000000001', 'mirror-tests', 'mirror-tests', 'Mirror tests', '51999999999');
create temp table fixture(name text primary key, unit_id uuid, feed_id uuid);
insert into fixture values
  ('P', 'ee116000-0000-4000-8000-000000000010', 'ee116000-0000-4000-8000-000000000020'),
  ('C1', 'ee116000-0000-4000-8000-000000000011', 'ee116000-0000-4000-8000-000000000021'),
  ('C2', 'ee116000-0000-4000-8000-000000000012', 'ee116000-0000-4000-8000-000000000022');
insert into public.units(id, org_id, property_id, name, kind, max_guests, included_guests)
select unit_id, 'ee116000-0000-4000-8000-000000000001', 'ee116000-0000-4000-8000-000000000002', name, 'entire_place', 4, 2 from fixture;
insert into public.unit_components(org_id, property_id, parent_unit_id, child_unit_id)
select 'ee116000-0000-4000-8000-000000000001', 'ee116000-0000-4000-8000-000000000002',
  (select unit_id from fixture where name = 'P'), unit_id from fixture where name <> 'P';
insert into public.ical_feeds(id, org_id, unit_id, channel, import_url)
select feed_id, 'ee116000-0000-4000-8000-000000000001', unit_id, 'airbnb', 'https://www.airbnb.com/calendar/ical/test.ics' from fixture;

create function pg_temp.sync_events(p_name text, p_events jsonb) returns boolean language plpgsql as $$
declare
  v_feed uuid := (select feed_id from fixture where name = p_name);
  v_token uuid := (public.cron_begin_ical_sync(v_feed)->>'token')::uuid;
begin return public.cron_finish_ical_sync(v_feed, v_token, p_events, null); end; $$;
create function pg_temp.sync(p_name text, p_blocked boolean default false, p_start text default '2061-05-01', p_end text default '2061-05-04')
returns boolean language sql as $$
  select pg_temp.sync_events(p_name, jsonb_build_array(jsonb_build_object('uid', repeat('a',64), 'start', p_start, 'end', p_end)
    || case when p_blocked then '{"blocked":true}'::jsonb else '{}'::jsonb end));
$$;
create function pg_temp.clear() returns void language sql as $$
  delete from public.calendar_blocks where org_id = 'ee116000-0000-4000-8000-000000000001';
  delete from public.sync_conflicts where org_id = 'ee116000-0000-4000-8000-000000000001';
$$;
create function pg_temp.blocks(p_name text) returns bigint language sql as $$
  select count(*) from public.calendar_blocks where unit_id = (select unit_id from fixture where name = p_name);
$$;
create function pg_temp.imports(p_name text) returns bigint language sql as $$
  select count(*) from public.calendar_blocks where feed_id = (select feed_id from fixture where name = p_name);
$$;
create function pg_temp.conflicts() returns bigint language sql as $$
  select count(*) from public.sync_conflicts where org_id = 'ee116000-0000-4000-8000-000000000001';
$$;

select ok(not has_column_privilege('anon', 'public.calendar_blocks', 'ical_blocked', 'SELECT'), 'blocked metadata is not public');
select ok(not has_function_privilege('authenticated', 'private.finish_ical_sync_core(uuid,uuid,uuid,jsonb,text)', 'EXECUTE'), 'core stays private');

-- 1. Parent reservation first: skip child mirror; the sibling has only the parent shadow.
select ok(pg_temp.sync('P'), 'parent reservation syncs');
select ok(pg_temp.sync('C1', true), 'child mirror sync succeeds');
select is(pg_temp.conflicts(), 0::bigint, 'no mirror conflict');
select is(pg_temp.imports('C1'), 0::bigint, 'no child mirror imported');
select is(pg_temp.blocks('C2'), 1::bigint, 'sibling has exactly one parent shadow');
select ok((select bool_and(b.derived_from = r.id) from public.calendar_blocks b
  join public.calendar_blocks r on r.feed_id = (select feed_id from fixture where name = 'P')
  where b.unit_id = (select unit_id from fixture where name = 'C2')), 'sibling shadow belongs to the parent reservation');

-- 2. Child mirror first: real parent reservation replaces it, and later mirror resync is a no-op.
select pg_temp.clear();
select ok(pg_temp.sync('C1', true), 'child mirror first');
select ok((select ical_blocked from public.calendar_blocks where feed_id = (select feed_id from fixture where name = 'C1')), 'blocked metadata persisted');
select ok(pg_temp.sync('P'), 'parent reservation wins');
select is(pg_temp.imports('P'), 1::bigint, 'parent reservation exists');
select is(pg_temp.imports('C1'), 0::bigint, 'child mirror deleted');
select is(pg_temp.conflicts(), 0::bigint, 'no conflict after replacement');
select ok(pg_temp.sync('C1', true), 'child mirror resync');
select is(pg_temp.imports('C1'), 0::bigint, 'mirror still absent');
select is(pg_temp.conflicts(), 0::bigint, 'resync remains quiet');

-- 3. Child reservation first: parent mirror must never block the sibling.
select pg_temp.clear();
select ok(pg_temp.sync('C1'), 'child reservation first');
select ok(pg_temp.sync('P', true), 'parent mirror sync succeeds');
select is(pg_temp.imports('P'), 0::bigint, 'parent mirror skipped');
select is(pg_temp.blocks('C2'), 0::bigint, 'sibling remains free');
select is(pg_temp.conflicts(), 0::bigint, 'no parent mirror conflict');

-- 4. Parent mirror first: replacement also removes both DOWN shadows.
select pg_temp.clear();
select ok(pg_temp.sync('P', true), 'parent mirror first');
select is(pg_temp.blocks('C2'), 1::bigint, 'parent mirror initially shadows sibling');
select ok(pg_temp.sync('C1'), 'child reservation replaces parent mirror');
select is(pg_temp.imports('C1'), 1::bigint, 'child reservation exists');
select is(pg_temp.imports('P'), 0::bigint, 'parent mirror deleted');
select is(pg_temp.blocks('C2'), 0::bigint, 'sibling is free again');
select is(pg_temp.conflicts(), 0::bigint, 'no conflict after replacing parent mirror');

-- 5. Partial coverage is insufficient, even if most nights match.
select pg_temp.clear();
select ok(pg_temp.sync('P'), 'parent reservation for partial coverage');
select ok(pg_temp.sync('C1', true, '2061-05-01', '2061-05-05'), 'longer child mirror handled');
select is(pg_temp.conflicts(), 1::bigint, 'partial mirror remains a conflict');
select is(pg_temp.imports('P'), 1::bigint, 'reservation untouched');

-- 6. Both rules are Airbnb-only.
select pg_temp.clear();
update public.ical_feeds set channel = 'booking' where id = (select feed_id from fixture where name = 'C1');
select ok(pg_temp.sync('P'), 'parent reservation with Booking child');
select ok(pg_temp.sync('C1', true), 'Booking block handled');
select is(pg_temp.conflicts(), 1::bigint, 'Booking mirror is not skipped');
select pg_temp.clear();
select ok(pg_temp.sync('C1', true), 'Booking block first');
select ok(pg_temp.sync('P'), 'Airbnb reservation collides with Booking block');
select is(pg_temp.conflicts(), 1::bigint, 'Booking block is not replaced');
select is(pg_temp.imports('C1'), 1::bigint, 'Booking block intact');
update public.ical_feeds set channel = 'airbnb' where id = (select feed_id from fixture where name = 'C1');

-- 7. Two real reservations still conflict; no deletion.
select pg_temp.clear();
select ok(pg_temp.sync('C1'), 'real child reservation');
select ok(pg_temp.sync('P'), 'real parent reservation handled');
select is(pg_temp.conflicts(), 1::bigint, 'real reservations conflict');
select is(pg_temp.imports('C1'), 1::bigint, 'first real reservation intact');
select is(pg_temp.imports('P'), 0::bigint, 'colliding reservation not inserted');

-- 8. Manual block must never be deleted.
select pg_temp.clear();
insert into public.calendar_blocks(org_id, property_id, unit_id, period, source, note)
select 'ee116000-0000-4000-8000-000000000001', 'ee116000-0000-4000-8000-000000000002', unit_id,
  daterange('2061-05-01','2061-05-04','[)'), 'manual', 'Owner block' from fixture where name = 'C1';
select ok(pg_temp.sync('P'), 'parent reservation against manual block handled');
select is(pg_temp.conflicts(), 1::bigint, 'manual block causes conflict');
select is((select count(*) from public.calendar_blocks where note = 'Owner block'), 1::bigint, 'manual block intact');

-- 9. Only JSON boolean true is accepted (not false, string, number or null).
select throws_ok(format('select pg_temp.sync_events(%L, %L::jsonb)', 'P', jsonb_build_array(
  jsonb_build_object('uid',repeat('b',64),'start','2061-06-01','end','2061-06-04','blocked',v))),
  '22023', 'invalid event', 'invalid blocked value: ' || v::text)
from (values ('false'::jsonb), ('"true"'::jsonb), ('1'::jsonb), ('null'::jsonb), ('{}'::jsonb)) invalid(v);

-- Full coverage can come from multiple adjacent reservations, but cannot bridge a gap.
select pg_temp.clear();
select ok(pg_temp.sync_events('P', '[{"uid":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","start":"2061-05-01","end":"2061-05-02"},
  {"uid":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","start":"2061-05-02","end":"2061-05-04"}]'), 'adjacent parent reservations');
select ok(pg_temp.sync('C1', true), 'mirror spanning adjacent reservations');
select is(pg_temp.conflicts(), 0::bigint, 'all nights covered across adjacent blocks');
select is(pg_temp.imports('C1'), 0::bigint, 'adjacent coverage skips mirror');
select ok(pg_temp.sync_events('P', '[{"uid":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","start":"2061-05-01","end":"2061-05-02"},
  {"uid":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","start":"2061-05-03","end":"2061-05-04"}]'), 'parent reservations with gap');
select ok(pg_temp.sync('C1', true), 'mirror spanning uncovered night');
select is(pg_temp.conflicts(), 1::bigint, 'one uncovered night prevents skip');

-- A mixed set of colliding roots must preserve ALL blocks (no partial deletion).
select pg_temp.clear();
select ok(pg_temp.sync('C1', true), 'replaceable child mirror');
select ok(pg_temp.sync('C2'), 'real sibling reservation');
select ok(pg_temp.sync('P'), 'parent reservation against mixed roots');
select is(pg_temp.conflicts(), 1::bigint, 'mixed roots conflict');
select is(pg_temp.imports('C1'), 1::bigint, 'mirror preserved when another root is real');
select is(pg_temp.imports('C2'), 1::bigint, 'real sibling preserved');

-- Same-unit blocked events never qualify for replacement; upsert refreshes the flag.
select pg_temp.clear();
select ok(pg_temp.sync('P', true), 'blocked flag on insert');
select ok(pg_temp.sync('P'), 'same UID becomes reservation');
select ok((select not ical_blocked from public.calendar_blocks where feed_id = (select feed_id from fixture where name = 'P')), 'upsert clears blocked flag');
select throws_ok($$update public.calendar_blocks set source = 'manual', feed_id = null, external_uid = null, ical_blocked = true
  where feed_id = (select feed_id from fixture where name = 'P')$$, '23514', null, 'blocked flag constrained to ical source');

select * from finish();
rollback;
