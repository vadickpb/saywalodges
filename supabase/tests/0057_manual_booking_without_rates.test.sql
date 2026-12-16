-- SD-1146: missing rates only permit an owner-agreed calendar price.
begin;
select no_plan();
create function pg_temp.d(n integer) returns date language sql stable as $$ select current_date + 600 + n $$;
insert into public.units (id, org_id, property_id, name, kind, max_guests, included_guests, active)
values ('ee114600-0000-4000-8000-000000000001', 'bf88f504-051f-4fdc-ab73-4fa12d715817',
  '131583b5-785e-4127-81f0-e097163c5654', 'Without rates', 'room', 4, 2, true);
create temp table res(k text, v jsonb);
grant all on res to public;

select set_config('request.jwt.claims', '{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}', true);
set local role authenticated;
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(1), 2, p_agreed_total_cents => 12345)$$,
  '42501', 'not allowed', 'staff cannot use an agreed price');
reset role;
select set_config('request.jwt.claims', '{"sub":"bd6a1c86-01e2-40a4-ba79-4e28b373e880"}', true);
set local role authenticated;
select throws_ok($$select public.create_calendar_booking('ff24bacc-47d2-40bc-9210-f860e98892fd', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(1), 2, p_agreed_total_cents => 12345)$$,
  '42501', 'not allowed', 'another organization is refused before missing-rate pricing');
reset role;
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
insert into res select 'missing', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(1), 2);
insert into res select 'agreed', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(1), 2,
  p_agreed_total_cents => 12345, p_booking_id => 'ee114600-0000-4000-8000-0000000000a1');
insert into res select 'replay', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(1), 2,
  p_agreed_total_cents => 99999, p_booking_id => 'ee114600-0000-4000-8000-0000000000a1');
insert into res select 'capacity', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(2), pg_temp.d(3), 5, p_agreed_total_cents => 12345);
insert into res select 'free', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(2), pg_temp.d(3), 2, p_agreed_total_cents => 0);
reset role;
select is((select v->>'error' from res where k='missing'), 'MISSING_RATE', 'without an agreed price the error stays');
select is((select v->>'error' from res where k='capacity'), 'CAPACITY_EXCEEDED', 'agreed price cannot bypass capacity');
select is((select v->>'ok' from res where k='agreed'), 'true', 'one night without rates accepts the agreed price');
select is((select v->>'quoted_total_cents' from res where k='agreed'), null, 'no invented list price in the response');
select is((select status::text from public.bookings where id='ee114600-0000-4000-8000-0000000000a1'), 'confirmed', 'booking is confirmed');
select is((select total_cents from public.bookings where id='ee114600-0000-4000-8000-0000000000a1'), 12345, 'booking total is the agreed amount');
select is((select b.currency::text from public.bookings b where id='ee114600-0000-4000-8000-0000000000a1'),
  (select currency::text from public.properties where id='131583b5-785e-4127-81f0-e097163c5654'), 'currency comes from the property');
select is((select b.deposit_cents::bigint from public.bookings b where id='ee114600-0000-4000-8000-0000000000a1'),
  (select (12345::bigint * deposit_percent + 50) / 100 from public.properties where id='131583b5-785e-4127-81f0-e097163c5654'), 'deposit uses property percentage with half-up rounding');
select is((select quoted_total_cents from public.bookings where id='ee114600-0000-4000-8000-0000000000a1'), null, 'stored list price is null');
select is((select count(*)::integer from public.calendar_blocks where booking_id='ee114600-0000-4000-8000-0000000000a1' and expires_at is null), 1, 'one permanent calendar block exists');
select ok((select q.total_cents = 12345 and q.deposit_cents <= q.total_cents and not q.is_public
    and q.breakdown @> '{"manual":true,"accommodationCents":12345,"feesCents":0,"totalCents":12345}'::jsonb
  from public.quotes q join public.bookings b on b.quote_id=q.id where b.id='ee114600-0000-4000-8000-0000000000a1'), 'private quote has a consistent explicitly manual breakdown');
select is((select v->>'total_cents' from res where k='replay'), '12345', 'replay keeps the original agreed amount');
select is((select v->>'replayed' from res where k='replay'), 'true', 'replay remains idempotent');
select is((select v->>'quoted_total_cents' from res where k='replay'), null, 'replay preserves absent list price');
select is((select count(*)::integer from public.bookings where id='ee114600-0000-4000-8000-0000000000a1'), 1, 'replay never inserts a second booking');
select is((select total_cents || '/' || deposit_cents from public.bookings where id=(select (v->>'booking_id')::uuid from res where k='free')), '0/0', 'zero agreed price produces a zero deposit');

update public.units set active=false where id='ee114600-0000-4000-8000-000000000001';
set local role authenticated;
select is(public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(4), pg_temp.d(5), 2, p_agreed_total_cents => 12345)->>'error', 'UNIT_INACTIVE', 'inactive unit still fails');
reset role;
update public.units set active=true where id='ee114600-0000-4000-8000-000000000001';
insert into public.unit_rates (org_id, property_id, unit_id, nightly_cents, extra_guest_cents, min_nights)
values ('bf88f504-051f-4fdc-ab73-4fa12d715817','131583b5-785e-4127-81f0-e097163c5654','ee114600-0000-4000-8000-000000000001',10000,0,2);
set local role authenticated;
select is(public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(4), pg_temp.d(5), 2, p_agreed_total_cents => 12345)->>'error', 'MIN_NIGHTS', 'minimum nights still fails with agreed price');
insert into res select 'rated', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(4), pg_temp.d(6), 2, p_agreed_total_cents => 12345);
reset role;
select is((select quoted_total_cents from public.bookings where id=(select (v->>'booking_id')::uuid from res where k='rated')),20000, 'with rates the calculated list price is unchanged');
insert into public.seasons (org_id, property_id, name, start_date, end_date, priority)
values ('bf88f504-051f-4fdc-ab73-4fa12d715817','131583b5-785e-4127-81f0-e097163c5654', 'Missing winning rate', pg_temp.d(10), pg_temp.d(12), 50);
set local role authenticated;
select is(public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(10), pg_temp.d(11), 2)->>'error', 'MISSING_RATE', 'base rate cannot fill a missing winning-season rate');
insert into res select 'season', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(10), pg_temp.d(11), 2, p_agreed_total_cents => 12345);
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000099', pg_temp.d(10), pg_temp.d(11), 2, p_agreed_total_cents => 12345)$$,
  '42501', 'not allowed', 'missing unit is refused before pricing even with agreed total');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(10), pg_temp.d(10), 2, p_agreed_total_cents => 12345)$$,
  '22023', 'invalid input', 'invalid dates still fail before pricing');
select is(public.create_manual_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee114600-0000-4000-8000-000000000001', pg_temp.d(10), pg_temp.d(11), 2, 'Manual', null)->>'error', 'MISSING_RATE', 'manual RPC retains its existing missing-rate behaviour');
reset role;
select is((select v->>'quoted_total_cents' from res where k='season'), null, 'missing seasonal rate with agreed total has no fabricated base list price');
select is((select v->>'total_cents' from res where k='season'), '12345', 'agreed total rescues a missing winning-season rate');
select * from finish();
rollback;
