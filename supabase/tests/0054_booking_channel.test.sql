-- SD-1139: channels, references, immutability and payment attribution.
begin;
select no_plan();

create function pg_temp.d(n integer) returns date language sql stable as $$ select (current_date + 600 + n)::date $$;

insert into public.units (id, org_id, property_id, name, kind, max_guests, included_guests, active) values
  ('ee113900-0000-4000-8000-000000000001', 'bf88f504-051f-4fdc-ab73-4fa12d715817',
    '131583b5-785e-4127-81f0-e097163c5654', 'Calendar Unit', 'room', 4, 4, true);
insert into public.unit_rates (org_id, property_id, unit_id, season_id, nightly_cents, weekend_nightly_cents,
  extra_guest_cents, min_nights) values
  ('bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654',
    'ee113900-0000-4000-8000-000000000001', null, 10000, null, 0, 1);
create temp table res(k text, v jsonb);
grant all on res to public;

select hasnt_function('public', 'create_calendar_booking',
  array['uuid', 'uuid', 'date', 'date', 'integer', 'text', 'text', 'text', 'text', 'integer', 'integer',
    'public.payment_method', 'text', 'numeric', 'uuid', 'text', 'date', 'uuid'],
  'old 18-argument calendar booking function is absent');
select ok(has_function_privilege('authenticated',
  'public.create_calendar_booking(uuid,uuid,date,date,integer,text,text,text,text,integer,integer,'
    || 'public.payment_method,text,numeric,uuid,text,date,uuid,public.finance_channel,text,uuid)',
  'EXECUTE'), 'authenticated can execute the current calendar booking signature');
select ok(not has_function_privilege('anon',
  'public.create_calendar_booking(uuid,uuid,date,date,integer,text,text,text,text,integer,integer,'
    || 'public.payment_method,text,numeric,uuid,text,date,uuid,public.finance_channel,text,uuid)',
  'EXECUTE'), 'anon cannot execute the current calendar booking signature');
select set_config('request.jwt.claims', '{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}', true);
set local role authenticated;
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817',
  'ee113900-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(2), 2, p_channel => 'airbnb')$$, '42501', 'not allowed', 'staff refused');
reset role;
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
insert into res select 'airbnb', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817',
  'ee113900-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(2), 2, p_channel => 'airbnb', p_channel_ref =>
  ' hmabc12345 ', p_paid_cents => 5000, p_payment_method => 'cash', p_fx_rate_pen => 3.75);
insert into res select 'direct', public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817',
  'ee113900-0000-4000-8000-000000000001', pg_temp.d(10), pg_temp.d(12), 2);
reset role;
select is((select channel::text || '|' || channel_ref from public.bookings
  where id = (select (v->>'booking_id')::uuid from res where k = 'airbnb')), 'airbnb|HMABC12345', 'channel and normalized code stored');
select is((select channel::text from public.bookings
  where id = (select (v->>'booking_id')::uuid from res where k = 'direct')), 'direct', 'default is direct');
select is((select e.channel::text from public.finance_entries e join public.payments p on p.id::text = e.external_ref
  where p.booking_id = (select (v->>'booking_id')::uuid from res where k = 'airbnb')), 'airbnb',
    'manual payment income uses booking channel');
select throws_ok($$update public.bookings set channel = 'booking'
  where id = (select (v->>'booking_id')::uuid from res where k = 'airbnb')$$,
  '55000', 'booking terms are immutable', 'channel immutable');
select throws_ok($$update public.bookings set channel_ref = 'NEWCODE'
  where id = (select (v->>'booking_id')::uuid from res where k = 'airbnb')$$,
  '55000', 'booking terms are immutable', 'reference immutable');
set local role authenticated;
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817',
  'ee113900-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(2), 2, p_channel_ref => 'x')$$, '22023',
  'invalid input', 'bad reference refused');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817',
  'ee113900-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(2), 2, p_channel_ref => repeat('A', 41))$$, '22023',
  'invalid input', 'bad reference refused');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817',
  'ee113900-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(2), 2, p_channel_ref => 'HM ABC')$$, '22023',
  'invalid input', 'bad reference refused');
select throws_ok($$select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817',
  'ee113900-0000-4000-8000-000000000001', pg_temp.d(0), pg_temp.d(2), 2, p_channel_ref => '😀😀😀')$$, '22023',
  'invalid input', 'bad reference refused');
reset role;
select * from finish();
rollback;
