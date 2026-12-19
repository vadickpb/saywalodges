-- SD-1161: explicit deposited amount, correction on re-import and legacy compatibility.
begin;
select plan(19);
insert into public.units (id, org_id, property_id, name, kind, max_guests, included_guests, active) values
  ('ee116100-0000-4000-8000-000000000001', 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'Synthetic import unit', 'room', 4, 4, true);
create function pg_temp.import_row(p_changes jsonb default '{}'::jsonb) returns jsonb language sql stable as $$
  select jsonb_build_object('ref', 'HMTEST1161', 'unit_id', 'ee116100-0000-4000-8000-000000000001',
    'stay_start', current_date - 90, 'stay_end', current_date - 88, 'occurred_on', current_date - 87,
    'currency', 'PEN', 'gross_cents', 10000, 'fee_cents', 1500, 'fast_fee_cents', 100,
    'net_cents', 8000, 'adjust_cents', -500, 'guest', 'Synthetic Guest', 'guests', 3) || p_changes
$$;
create function pg_temp.run_import(p_changes jsonb default '{}'::jsonb) returns jsonb language sql volatile as $$
  select public.import_airbnb_history('bf88f504-051f-4fdc-ab73-4fa12d715817', jsonb_build_array(pg_temp.import_row(p_changes)), null)
$$;
select set_config('request.jwt.claims', '{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}', true);
set local role authenticated;
select throws_ok($$select pg_temp.run_import()$$, '42501', 'not allowed', 'non-owner rejected');
reset role;
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select throws_ok($$select pg_temp.run_import('{"unit_id":"ee204001-0000-4000-8000-000000000002"}')$$, '42501', 'not allowed', 'other organization unit rejected');
select throws_ok($$select pg_temp.run_import('{"net_cents":10001}')$$, '22023', 'invalid row', 'net above gross rejected');
select throws_ok($$select pg_temp.run_import('{"adjust_cents":1}')$$, '22023', 'invalid row', 'positive adjustment rejected');
select throws_ok($$select pg_temp.run_import('{"net_cents":0}')$$, '22023', 'invalid row', 'zero deposited rejected');
select is(pg_temp.run_import()->>'inserted', '1', 'explicit deposited amount imported');
select is((select amount_cents from public.finance_entries where external_ref = 'airbnb:HMTEST1161'), 8000, 'income records deposited cents');
select is((select note from public.finance_entries where external_ref = 'airbnb:HMTEST1161'),
  'Bruto 100.00 · Comisión Airbnb 15.00 · Ajuste -5.00 · Depositado 80.00 PEN', 'note keeps gross, fees, adjustment and deposited');
select is(pg_temp.run_import()->>'duplicates', '1', 'identical re-import is duplicate');
select is(pg_temp.run_import('{"net_cents":7500,"adjust_cents":-1000}')->>'updated', '1', 'different amount updates existing CSV row');
select is((select amount_cents::text || '|' || note from public.finance_entries where external_ref = 'airbnb:HMTEST1161'),
  '7500|Bruto 100.00 · Comisión Airbnb 15.00 · Ajuste -10.00 · Depositado 75.00 PEN', 'correction updates amount and note');
select is(pg_temp.run_import('{"net_cents":null,"adjust_cents":null,"fast_fee_cents":null}')->>'updated', '1', 'legacy call remains supported');
select is((select amount_cents from public.finance_entries where external_ref = 'airbnb:HMTEST1161'), 8500, 'legacy amount is gross minus fee');
select is(pg_temp.run_import('{"net_cents":8000,"guest":"  ","guests":null}')->>'updated', '1', 'correction accepts missing optional guest details');
select is((select counterparty || '|' || guests::text from public.finance_entries where external_ref = 'airbnb:HMTEST1161'),
  'Synthetic Guest|3', 'empty guest name and null party retain existing details');
select is((public.import_airbnb_history('bf88f504-051f-4fdc-ab73-4fa12d715817', jsonb_build_array(pg_temp.import_row(
  jsonb_build_object('currency', 'USD', 'occurred_on', current_date - 86))), 3.7))->>'updated', '1', 'currency and movement date correction updates even when amount is unchanged');
select ok((select currency = 'USD' and fx_rate_pen = 3.7 and occurred_on = current_date - 86 from public.finance_entries where external_ref = 'airbnb:HMTEST1161'),
  'correction refreshes currency, FX and movement date');
select is(pg_temp.run_import(jsonb_build_object('ref', 'HMFUT1161', 'stay_start', current_date + 5, 'stay_end', current_date + 7))->>'skipped_future', '1', 'future paid stay deferred');
reset role;
-- Current schema prevents manual references. Model a legacy/manual fixture solely in this
-- rolled-back test transaction to verify the importer also guards against that situation.
alter table public.finance_entries drop constraint finance_entries_external_check;
update public.finance_entries set source = 'manual', amount_cents = 7000, note = 'Manual fixture' where external_ref = 'airbnb:HMTEST1161';
set local role authenticated;
select pg_temp.run_import();
select is((select count(*)::text || '|' || min(amount_cents)::text || '|' || min(note) from public.finance_entries where external_ref = 'airbnb:HMTEST1161'),
  '1|7000|Manual fixture', 'manual entry with same reference is untouched and not duplicated');
reset role;
select * from finish();
rollback;
