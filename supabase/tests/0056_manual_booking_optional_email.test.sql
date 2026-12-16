-- SD-1145: no guest row without e-mail; notifications and payments keep their existing semantics.
begin;
select plan(23);
create function pg_temp.d(n integer) returns date language sql stable as $$ select current_date + 600 + n $$;
insert into public.units (id, org_id, property_id, name, kind, max_guests, included_guests, active)
values ('ee114500-0000-4000-8000-000000000001', 'bf88f504-051f-4fdc-ab73-4fa12d715817',
  '131583b5-785e-4127-81f0-e097163c5654', 'Optional email', 'room', 4, 4, true);
insert into public.unit_rates (org_id, property_id, unit_id, nightly_cents, extra_guest_cents, min_nights)
values ('bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654',
  'ee114500-0000-4000-8000-000000000001', 10000, 0, 1);
create temp table res(k text, v jsonb);
grant all on res to public;
create function pg_temp.book(n integer, email text, name text default 'Ana sin correo') returns jsonb
language sql as $$
  select public.create_manual_booking('bf88f504-051f-4fdc-ab73-4fa12d715817',
    'ee114500-0000-4000-8000-000000000001', pg_temp.d(n), pg_temp.d(n+2), 2, name, email, '+51 999 111 222');
$$;
create function pg_temp.bid(key text) returns uuid language sql as $$
  select (v->>'booking_id')::uuid from res where k = key;
$$;
select ok(not has_function_privilege('anon',
  'public.create_manual_booking(uuid,uuid,date,date,integer,text,text,text,text)', 'EXECUTE'), 'anon still cannot execute');
select is((select count(*)::integer from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='create_manual_booking'), 1, 'same signature, no overload');
select set_config('request.jwt.claims', '{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}', true);
set local role authenticated;
select throws_ok($$select pg_temp.book(0, null)$$, '42501', 'not allowed', 'staff cannot book without e-mail');
reset role;
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select lives_ok($$insert into res select 'none', pg_temp.book(0, null)$$, 'null e-mail creates booking');
select lives_ok($$insert into res select 'blank', pg_temp.book(3, '   ')$$, 'blank e-mail creates booking');
select ok((select guest_id is null and guest_name='Ana sin correo' and guest_phone='+51 999 111 222'
  and status='pending_payment' and expires_at is not null from public.bookings where id=pg_temp.bid('none')),
  'keeps snapshot, null guest, pending status and hold');
select is((select count(*)::integer from public.guests where name='Ana sin correo'), 0, 'no guest row created');
reset role;
select is((select count(*)::integer from public.booking_email_events where booking_id=pg_temp.bid('none')
  and event in ('received','arrival') and outcome='skipped' and attempted_at is not null), 2, 'guest events skipped');
select ok((select attempted_at is null and outcome is null from public.booking_email_events
  where booking_id=pg_temp.bid('none') and event='owner_booking'), 'owner booking notification remains queued');
set local role authenticated;
select throws_ok($$select pg_temp.book(6, 'bad')$$, '22023', 'invalid input', 'malformed e-mail refused');
select throws_ok($$select pg_temp.book(6, U&'ana\202e@example.com')$$,
  '22023', 'invalid input', 'bidi character in e-mail refused');
select throws_ok($$select pg_temp.book(6, repeat('a',250)||'@x.pe')$$, '22023', 'invalid input', 'long e-mail refused');
select throws_ok($$select pg_temp.book(6, null, ' ')$$, '22023', 'invalid input', 'name still required');
select throws_ok($$select pg_temp.book(0, null)$$, '23P01', null, 'booking retry still conflicts, no new replay contract');
select lives_ok($$insert into res select 'email', pg_temp.book(6, ' ANA1145@Example.com ', 'Ana con correo')$$,
  'with e-mail still creates booking');
select is((select g.email from public.bookings b join public.guests g on g.id=b.guest_id
  where b.id=pg_temp.bid('email')), 'ana1145@example.com', 'e-mail trimmed and lowercased');
reset role;
select is((select count(*)::integer from public.booking_email_events where booking_id=pg_temp.bid('email')
  and event in ('received','owner_booking') and attempted_at is null), 2, 'existing notifications remain queued with e-mail');
set local role authenticated;
select lives_ok($$select public.record_manual_payment('bf88f504-051f-4fdc-ab73-4fa12d715817', pg_temp.bid('none'),
  10000, 'cash', null, 3.75, 'a1145000-0000-4000-8000-000000000001')$$, 'deposit without e-mail confirms');
select is((public.record_manual_payment('bf88f504-051f-4fdc-ab73-4fa12d715817', pg_temp.bid('none'),
  10000, 'cash', null, 3.75, 'a1145000-0000-4000-8000-000000000001')->>'replayed'), 'true', 'payment replay unchanged');
select lives_ok($$select public.record_manual_payment('bf88f504-051f-4fdc-ab73-4fa12d715817', pg_temp.bid('none'),
  10000, 'cash', null, 3.75, 'a1145000-0000-4000-8000-000000000002')$$, 'balance without e-mail works');
reset role;
select is((select count(*)::integer from public.finance_entries where external_ref in
  ('a1145000-0000-4000-8000-000000000001','a1145000-0000-4000-8000-000000000002')
  and counterparty='Ana sin correo'), 2, 'deposit and balance use booking snapshot in Finanzas');
select is((select outcome from public.booking_email_events where booking_id=pg_temp.bid('none') and event='confirmed'),
  'skipped', 'confirmation also skipped without recipient');
select is((select count(*)::integer from public.booking_email_events where booking_id=pg_temp.bid('none')
  and event in ('received','confirmed','arrival','rejected') and attempted_at is null), 0, 'no guest mail left queued');
select * from finish();
rollback;
