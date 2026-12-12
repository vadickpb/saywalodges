-- SD-1137: booking registered from the calendar. Owner only; everything but the dates is optional; the owner may agree a total (ADR 0020)
-- while the calculated price is kept next to it.
-- Ids from supabase/seed.sql: org Saywa bf88f504-..., property 131583b5-...; Saywa owner a3b45db1-..., Saywa staff c5d77e30-...,
-- Demo owner bd6a1c86-... (org ff24bacc-...).
begin;
select no_plan();

create function pg_temp.d(n integer) returns date language sql stable as $$ select (current_date + 600 + n)::date $$;

insert into public.units (id, org_id, property_id, name, kind, max_guests, included_guests, active) values
  ('ee113700-0000-4000-8000-000000000001', 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'Calendar Unit', 'room', 4, 4, true);
insert into public.unit_rates (org_id, property_id, unit_id, season_id, nightly_cents, weekend_nightly_cents, extra_guest_cents, min_nights) values
  ('bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'ee113700-0000-4000-8000-000000000001', null, 10000, null, 0, 1);
create temp table res(k text, v jsonb);
grant all on res to public;

-- ─── Catalog and grants ─────────────────────────────────────────────────────
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where proname = 'create_calendar_booking' and pronamespace = 'public'::regnamespace),
  'SECURITY DEFINER with an empty search_path');
select ok(not has_function_privilege('anon', (select oid from pg_proc where proname = 'create_calendar_booking' and pronamespace = 'public'::regnamespace), 'EXECUTE'), 'anon cannot execute it');
select ok(has_function_privilege('authenticated', (select oid from pg_proc where proname = 'create_calendar_booking' and pronamespace = 'public'::regnamespace), 'EXECUTE'), 'authenticated can (the owner check is inside)');
select ok(not exists (select 1 from pg_proc p, unnest(p.proargnames) a where p.proname in ('create_booking_from_quote', 'create_localized_booking_from_quote', 'create_manual_booking')
  and p.pronamespace = 'public'::regnamespace and a like '%total%'), 'no other booking function accepts a total: the public flows still ignore client amounts');

-- ─── Staff and other organizations are refused ──────────────────────────────
select set_config('request.jwt.claims', '{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}', true);
set local role authenticated;
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(2), 2)$$,
  '42501', 'not allowed', 'staff cannot register a booking');
reset role;
select set_config('request.jwt.claims', '{"sub":"bd6a1c86-01e2-40a4-ba79-4e28b373e880"}', true);
set local role authenticated;
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(2), 2)$$,
  '42501', 'not allowed', 'the owner of another organization cannot book into this one');
select throws_ok($$select public.create_calendar_booking('ff24bacc-47d2-40bc-9210-f860e98892fd', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(2), 2)$$,
  '42501', 'not allowed', 'nor can they use this unit with their own organization id');
reset role;

-- ─── The owner: only the dates ──────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select lives_ok($$insert into res select 'min', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(3), 2)$$,
  'the owner registers a booking with nothing but the dates');
reset role;
select is((select v->>'total_cents' from res where k = 'min'), '30000', 'the database priced it: 3 nights x 100.00');
select is((select v->>'quoted_total_cents' from res where k = 'min'), '30000', 'and kept the calculated price');
select is((select status::text || '|' || (expires_at is null)::text || '|' || (confirmed_at is not null)::text || '|' || (guest_id is null)::text
  from public.bookings where id = (select (v->>'booking_id')::uuid from res where k = 'min')), 'confirmed|true|true|true',
  'it is confirmed, never expires and has no guest row');
select is((select expires_at is null from public.calendar_blocks where booking_id = (select (v->>'booking_id')::uuid from res where k = 'min')), true,
  'its calendar block does not expire either');
select is((select string_agg(event || ':' || coalesce(outcome, '-'), ',' order by event) from public.booking_email_events
  where booking_id = (select (v->>'booking_id')::uuid from res where k = 'min')), 'arrival:skipped,owner_booking:skipped,received:skipped',
  'no e-mail is queued for a stay the owner typed in, and none for a guest without e-mail');
select is((select count(*)::int from public.payments where booking_id = (select (v->>'booking_id')::uuid from res where k = 'min')), 0, 'no payment was invented');
select is((select created_by::text from public.bookings where id = (select (v->>'booking_id')::uuid from res where k = 'min')), 'a3b45db1-7c15-4528-a4ba-be625665fb6d',
  'the booking records who registered it');
select throws_ok($$update public.bookings set quoted_total_cents = 1 where id = (select (v->>'booking_id')::uuid from res where k = 'min')$$,
  '55000', 'booking terms are immutable', 'the calculated price cannot be rewritten afterwards');
select throws_ok($$update public.bookings set created_by = null where id = (select (v->>'booking_id')::uuid from res where k = 'min')$$,
  '55000', 'booking terms are immutable', 'nor can the author');

-- ─── The owner: agreed price, guest, first payment, note and reminder ───────
set local role authenticated;
select lives_ok($$insert into res select 'full', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(10), pg_temp.d(13), 2,
  'Ana Pérez', 'Ana.Perez@Example.com', '+51 999 111 222', 'es', 25000, 10000, 'yape', 'op-123', 3.75, null, 'Llegan de Cusco', pg_temp.d(9))$$,
  'the owner registers a booking with an agreed total and a first payment');
reset role;
insert into res select 'pid', to_jsonb(id::text) from public.payments where booking_id = (select (v->>'booking_id')::uuid from res where k = 'full');
select is((select v->>'total_cents' || '/' || (v->>'quoted_total_cents') || '/' || (v->>'paid_cents') from res where k = 'full'), '25000/30000/10000',
  'agreed total, calculated price and amount paid');
select is((select total_cents || '/' || quoted_total_cents from public.bookings where id = (select (v->>'booking_id')::uuid from res where k = 'full')), '25000/30000',
  'the booking stores both amounts');
select ok((select deposit_cents <= total_cents from public.bookings where id = (select (v->>'booking_id')::uuid from res where k = 'full')), 'the deposit never exceeds the agreed total');
select is((select email from public.guests where id = (select guest_id from public.bookings where id = (select (v->>'booking_id')::uuid from res where k = 'full'))),
  'ana.perez@example.com', 'the guest row is created with a normalized e-mail');
select is((select status::text || '|' || amount_cents from public.payments where booking_id = (select (v->>'booking_id')::uuid from res where k = 'full')), 'approved|10000',
  'the first payment is approved');
select is((select count(*)::int from public.finance_entries where external_ref = (select id::text from public.payments where booking_id = (select (v->>'booking_id')::uuid from res where k = 'full'))
  and kind = 'income' and amount_cents = 10000), 1, 'and it is an income in Finanzas');
select is((select guest_name || '|' || party_size || '|' || note || '|' || remind_on from public.stay_details where booking_id = (select (v->>'booking_id')::uuid from res where k = 'full')),
  'Ana Pérez|2|Llegan de Cusco|' || pg_temp.d(9), 'name, party, note and reminder are saved with the stay');
select is((select string_agg(event || ':' || coalesce(outcome, '-'), ',' order by event) from public.booking_email_events
  where booking_id = (select (v->>'booking_id')::uuid from res where k = 'full')), 'owner_booking:skipped,received:skipped',
  'only the arrival reminder stays possible (the guest has an e-mail)');

-- ─── Rejections ─────────────────────────────────────────────────────────────
set local role authenticated;
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(2), 2)$$,
  '23P01', null, 'taken dates are refused by the exclusion constraint');
select throws_ok(format($f$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(30), pg_temp.d(32), 2, 'Repetido', null, null, 'es', null, 5000, 'cash', null, null, %L)$f$,
  (select v #>> '{}' from res where k = 'pid')), '22023', 'payment id already used', 'a payment that fails AFTER the booking was inserted aborts the whole call');
-- Replay: the same form sent again after a lost answer returns the stored booking instead of failing against its own dates.
set local role authenticated;
select lives_ok($$insert into res select 'r1', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(40), pg_temp.d(42), 2, 'Replay', null, null, 'es', 15000, 15000, 'cash', null, 3.75, null, null, null, 'ee113700-0000-4000-8000-0000000000a1')$$,
  'a booking registered with its own booking id and paid in full (exactly the agreed total)');
select lives_ok($$insert into res select 'r2', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(40), pg_temp.d(42), 2, 'Replay', null, null, 'es', 15000, 15000, 'cash', null, 3.75, null, null, null, 'ee113700-0000-4000-8000-0000000000a1')$$,
  'sending the same form again does not fail with taken dates');
reset role;
select is((select v->>'replayed' || '|' || (v->>'booking_id') || '|' || (v->>'total_cents') || '|' || (v->>'paid_cents') from res where k = 'r2'),
  'true|ee113700-0000-4000-8000-0000000000a1|15000|15000', 'it answers with the stored booking and what was paid');
select is((select count(*)::int from public.bookings where id = 'ee113700-0000-4000-8000-0000000000a1'), 1, 'and no second booking exists');
select is((select count(*)::int from public.payments where booking_id = 'ee113700-0000-4000-8000-0000000000a1'), 1, 'nor a second payment');
select set_config('request.jwt.claims', '{"sub":"bd6a1c86-01e2-40a4-ba79-4e28b373e880"}', true);
set local role authenticated;
select throws_ok($$select public.create_calendar_booking('ff24bacc-47d2-40bc-9210-f860e98892fd', 'ee204001-0000-4000-8000-000000000002', pg_temp.d(40), pg_temp.d(42), 2, null, null, null, 'es', null, null, null, null, null, null, null, null, 'ee113700-0000-4000-8000-0000000000a1')$$,
  '22023', 'invalid input', 'a booking id that belongs to another organization is refused, never replayed to this one');
reset role;
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(50), pg_temp.d(52), 2, null, null, null, 'es', 0, 100, 'cash')$$,
  '22023', 'payment exceeds the total', 'a free stay (agreed total 0) cannot be paid');
select lives_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(50), pg_temp.d(52), 2, null, null, null, 'es', 0)$$,
  'a free stay with no payment is fine');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(60), pg_temp.d(62), 2, null, null, null, 'es', 100000001)$$,
  '22023', 'invalid input', 'an agreed total above 1 000 000.00 is refused');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(70), pg_temp.d(161), 2)$$,
  '22023', 'invalid input', 'more than 90 nights is refused');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(20), pg_temp.d(22), 2, null, null, null, 'es', null, null, null, null, null, null, 'nota ' || chr(8238) || 'invisible')$$,
  '22023', 'invalid input', 'bidirectional control characters in the note are refused by the database itself');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(20), pg_temp.d(22), 2, null, null, null, 'es', 1000, 100, 'cash', 'ref ' || chr(8203))$$,
  '22023', 'invalid input', 'and so are they in the payment reference');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(20), pg_temp.d(22), 2, null, 'not-an-email')$$,
  '22023', 'invalid input', 'a malformed e-mail is refused');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(20), pg_temp.d(22), 2, null, null, null, 'es', -1)$$,
  '22023', 'invalid input', 'a negative agreed total is refused');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(20), pg_temp.d(22), 2, null, null, null, 'es', null, 5000, 'mercado_pago')$$,
  '22023', 'invalid input', 'Mercado Pago cannot be registered by hand');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(20), pg_temp.d(22), 2, null, null, null, 'es', 15000, 15001, 'cash')$$,
  '22023', 'payment exceeds the total', 'paying more than the agreed total is refused');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113700-0000-4000-8000-000000000001', pg_temp.d(20), pg_temp.d(22), 2, null, null, null, 'es', null, 99999999, 'cash')$$,
  '22023', 'payment exceeds the total', 'nor more than the calculated total when none was agreed');
reset role;
select is((select count(*)::int from public.bookings where unit_id = 'ee113700-0000-4000-8000-000000000001' and check_in in (pg_temp.d(20), pg_temp.d(30))), 0,
  'a refused call leaves nothing behind (single transaction)');

select * from finish();
rollback;
