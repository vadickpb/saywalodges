-- SD-1169: known blocks protect their dates but are not arrivals, departures or incomes; manual blocks carry an optional reason.
-- Ids from supabase/seed.sql: org Saywa bf88f504-...; owner a3b45db1-...; staff c5d77e30-...; Demo owner bd6a1c86-....
begin;
select no_plan();
create temp table ctx as select (now() at time zone 'America/Lima')::date as today;
grant all on ctx to public;
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('ee116900-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;

-- ─── Catalog ────────────────────────────────────────────────────────────────
select is((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace
  and proname in ('create_manual_calendar_block', 'update_manual_calendar_block')), 2, 'the old signatures are gone: no ambiguous overloads');
select ok((select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where oid in (
  'public.create_manual_calendar_block(uuid,uuid,date,date,text,text)'::regprocedure,
  'public.update_manual_calendar_block(uuid,uuid,text,text)'::regprocedure,
  'public.cron_claim_owner_digest(integer)'::regprocedure)), 'definer functions keep an empty search_path');
select ok(not has_function_privilege('anon', 'public.create_manual_calendar_block(uuid,uuid,date,date,text,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.update_manual_calendar_block(uuid,uuid,text,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.list_ical_rentals_to_complete(uuid)', 'EXECUTE'), 'anon can run none of them');
select ok(not has_function_privilege('authenticated', 'public.cron_claim_owner_digest(integer)', 'EXECUTE')
  and has_function_privilege('service_role', 'public.cron_claim_owner_digest(integer)', 'EXECUTE'), 'the digest stays service_role only');
select ok(not has_column_privilege('anon', 'public.calendar_blocks', 'block_reason', 'SELECT'), 'the reason is not public');

-- ─── Data: a 3-night Airbnb stay from today, its mirror on another house, and an ambiguous event ─────
insert into public.units (id, org_id, property_id, name, kind, max_guests, included_guests, active)
select pg_temp.u(n), 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'Kinds ' || n, 'room', 4, 4, true
from generate_series(1, 4) n;
insert into public.ical_feeds (id, org_id, unit_id, channel, import_url)
select pg_temp.u(20 + n), 'bf88f504-051f-4fdc-ab73-4fa12d715817', pg_temp.u(n), 'airbnb', 'https://www.airbnb.com/calendar/ical/1169.ics'
from generate_series(1, 4) n;
insert into public.calendar_blocks (id, org_id, property_id, unit_id, period, source, feed_id, external_uid, ical_blocked)
select pg_temp.u(30 + k.n), 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', pg_temp.u(k.unit),
  daterange(today + k.first, today + k.last, '[)'), 'ical', pg_temp.u(20 + k.unit), repeat(k.uid, 64), k.blocked
from ctx, (values (1, 1, 0, 3, 'a', false), (2, 2, 0, 3, 'b', true), (3, 2, -2, 0, 'c', true), (4, 3, 0, 2, 'd', false), (5, 4, 0, 1, 'e', true)) k(n, unit, first, last, uid, blocked);
insert into public.stay_details (org_id, feed_id, external_uid, guest_name)
values ('bf88f504-051f-4fdc-ab73-4fa12d715817', pg_temp.u(21), repeat('a', 64), 'Ana Kinds'),
  ('bf88f504-051f-4fdc-ab73-4fa12d715817', pg_temp.u(24), repeat('e', 64), 'Luis Kinds');
insert into public.stay_details (org_id, feed_id, external_uid, note, remind_on)
select 'bf88f504-051f-4fdc-ab73-4fa12d715817', pg_temp.u(22), repeat('b', 64), 'Pintar', today from ctx;

-- ─── Daily digest ───────────────────────────────────────────────────────────
create temp table claimed(v jsonb);
grant all on claimed to public;
set local role service_role;
do $$
declare v jsonb;
begin
  for i in 1..20 loop
    v := public.cron_claim_owner_digest(0);
    exit when v is null;
    insert into claimed values (v);
  end loop;
end $$;
reset role;
create function pg_temp.listed(p_section text) returns table(unit text, name text, note text) language sql as $$
  select x ->> 'unit', x ->> 'name', x ->> 'note' from claimed c, jsonb_array_elements(c.v -> p_section) x
  where c.v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and x ->> 'unit' like 'Kinds %' order by 1
$$;
select results_eq($$select unit, name from pg_temp.listed('arrivals')$$, $$values ('Kinds 1', 'Ana Kinds'), ('Kinds 3', null), ('Kinds 4', 'Luis Kinds')$$,
  'the 3-night stay arrives once, its mirror does not, and an ambiguous event is not silently dropped');
select is_empty($$select * from pg_temp.listed('departures') where unit <> 'Kinds 4'$$, 'the end of a known block is not a departure');
select results_eq($$select unit, note from pg_temp.listed('reminders')$$, $$values ('Kinds 2', 'Pintar')$$,
  'a reminder the owner wrote on a known block is still sent');

-- ─── Rentals to complete ────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select results_eq($$select unit_name from public.list_ical_rentals_to_complete('bf88f504-051f-4fdc-ab73-4fa12d715817')
  where unit_name like 'Kinds %' order by 1$$, $$values ('Kinds 1'), ('Kinds 3'), ('Kinds 4')$$, 'known blocks never ask for an income or its cleaning');
select throws_ok($$insert into public.calendar_blocks(org_id, property_id, unit_id, period, source, feed_id, external_uid)
  values ('bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', pg_temp.u(2), '[2061-01-01,2061-01-02)', 'ical', pg_temp.u(22), 'x')$$,
  '42501', null, 'members still cannot write blocks directly');
reset role;
select throws_ok(format($$insert into public.calendar_blocks(org_id, property_id, unit_id, period, source)
  values ('bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', pg_temp.u(%s), daterange(%L::date, %L::date + 1), 'manual')$$,
  n, today, today), '23P01', null, 'dates of house ' || n || ' stay protected') from ctx, generate_series(2, 3) n;

-- ─── Reasons ────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}', true);
set local role authenticated;
create temp table made(k text, id uuid);
insert into made select 'plain', public.create_manual_calendar_block(p_org_id => 'bf88f504-051f-4fdc-ab73-4fa12d715817',
  p_unit_id => pg_temp.u(4), p_start => '2061-01-01', p_end => '2061-01-03', p_note => 'Nota');
insert into made select 'repair', public.create_manual_calendar_block(p_org_id => 'bf88f504-051f-4fdc-ab73-4fa12d715817',
  p_unit_id => pg_temp.u(4), p_start => '2061-01-03', p_end => '2061-01-05', p_reason => 'maintenance');
create function pg_temp.reason(p_k text) returns text language sql as $$
  select b.block_reason from public.calendar_blocks b join made m on m.id = b.id where m.k = p_k
$$;
create function pg_temp.edit(p_k text, p_reason text) returns void language sql as $$
  select public.update_manual_calendar_block('bf88f504-051f-4fdc-ab73-4fa12d715817', (select id from made where k = p_k), 'Nota', p_reason)
$$;
select is(pg_temp.reason('plain'), null, 'a caller that sends no reason creates a block without one');
select is(pg_temp.reason('repair'), 'maintenance', 'the reason is stored');
select throws_ok($$select public.create_manual_calendar_block('bf88f504-051f-4fdc-ab73-4fa12d715817', pg_temp.u(4), '2061-02-01', '2061-02-02', null, 'other')$$,
  '22023', 'invalid reason', 'an unknown reason is refused on create');
select throws_ok($$select pg_temp.edit('plain', 'other')$$, '22023', 'invalid reason', 'and on update');
select lives_ok($$select public.update_manual_calendar_block(p_org_id => 'bf88f504-051f-4fdc-ab73-4fa12d715817',
  p_block_id => (select id from made where k = 'repair'), p_note => 'Solo nota')$$, 'the previous call shape still works');
select is(pg_temp.reason('repair'), 'maintenance', 'and keeps the reason');
select lives_ok($$select pg_temp.edit('plain', 'personal')$$, 'a member sets the reason');
select is(pg_temp.reason('plain'), 'personal', 'reason updated');
select lives_ok($$select pg_temp.edit('plain', '')$$, 'an empty text is accepted');
select is(pg_temp.reason('plain'), null, 'and clears it');
reset role;
select throws_ok($$update public.calendar_blocks set block_reason = 'maintenance' where id = pg_temp.u(31)$$, '23514', null,
  'an imported event cannot carry a reason');

select set_config('request.jwt.claims', '{"sub":"bd6a1c86-01e2-40a4-ba79-4e28b373e880"}', true);
set local role authenticated;
select throws_ok($$select pg_temp.edit('repair', 'personal')$$, '42501', null, 'another organization cannot change a reason');
select throws_ok($$select public.create_manual_calendar_block('bf88f504-051f-4fdc-ab73-4fa12d715817', pg_temp.u(4), '2061-03-01', '2061-03-02', null, 'personal')$$,
  '42501', null, 'nor create a block');
select is((select count(*)::int from public.calendar_blocks where unit_id = pg_temp.u(4)), 0, 'nor read it');
reset role;

select * from finish();
rollback;
