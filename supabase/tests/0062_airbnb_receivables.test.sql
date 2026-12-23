begin;
select plan(29);
create function pg_temp.receivable(p_changes jsonb default '{}'::jsonb) returns jsonb language sql stable as $$
  select jsonb_build_object('ref_code', 'HMTEST1166', 'unit_id', 'ee204001-0000-4000-8000-000000000001',
    'stay_start', '2026-12-20', 'stay_end', '2026-12-22', 'currency', 'PEN',
    'net_cents', 8500, 'gross_cents', 10000, 'fee_cents', 1500, 'expected_on', '2026-12-23') || p_changes
$$;
create function pg_temp.sync(p_changes jsonb default '{}'::jsonb) returns jsonb language sql volatile as $$
  select public.sync_airbnb_receivables('bf88f504-051f-4fdc-ab73-4fa12d715817', jsonb_build_array(pg_temp.receivable(p_changes)))
$$;
insert into public.airbnb_receivables(org_id, ref_code, stay_start, stay_end, currency, net_cents, gross_cents, fee_cents)
  values ('ff24bacc-47d2-40bc-9210-f860e98892fd', 'HMOTHER1166', '2026-12-20', '2026-12-22', 'USD', 100, 100, 0);
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select is(pg_temp.sync()->>'inserted', '1', 'owner inserts snapshot');
select is((select count(*)::integer from public.airbnb_receivables), 1, 'owner sees own organization only');
select is(pg_temp.sync()->>'updated', '1', 'identical snapshot updates one existing row');
select is((select count(*)::integer from public.airbnb_receivables), 1, 'rerun does not duplicate');
select is(pg_temp.sync('{"ref_code":"HMNEXT1166"}')->>'removed', '1', 'snapshot removes missing reference');
select is((select min(ref_code) from public.airbnb_receivables), 'HMNEXT1166', 'only latest snapshot remains');
select throws_ok($$insert into public.airbnb_receivables(org_id, ref_code, stay_start, stay_end, currency, net_cents, gross_cents, fee_cents)
  values ('bf88f504-051f-4fdc-ab73-4fa12d715817', 'HMDIRECT1166', '2026-12-20', '2026-12-22', 'PEN', 1, 1, 0)$$,
  '42501', 'permission denied for table airbnb_receivables', 'direct insert denied even to owner');
select throws_ok($$select pg_temp.sync('{"unit_id":"ee204001-0000-4000-8000-000000000002"}')$$, '42501', 'not allowed', 'foreign unit rejected');
select throws_ok($$select pg_temp.sync('{"ref_code":"bad"}')$$, '22023', 'invalid row', 'invalid reference rejected');
select throws_ok($$select pg_temp.sync('{"currency":"EUR"}')$$, '22023', 'invalid row', 'invalid currency rejected');
select throws_ok($$select pg_temp.sync('{"net_cents":-1}')$$, '22023', 'invalid row', 'negative money rejected');
select throws_ok($$select pg_temp.sync('{"fee_cents":1.5}')$$, '22023', 'invalid row', 'fractional money rejected');
select throws_ok($$select pg_temp.sync('{"gross_cents":1000000000001}')$$, '22023', 'invalid row', 'unsafe range rejected');
select throws_ok($$select pg_temp.sync('{"net_cents":"8500"}')$$, '22023', 'invalid row', 'numeric strings rejected');
select throws_ok($$select pg_temp.sync('{"net_cents":null}')$$, '22023', 'invalid row', 'missing amount rejected');
select throws_ok($$select pg_temp.sync('{"stay_end":"2026-12-20"}')$$, '22023', 'invalid row', 'empty stay rejected');
select throws_ok($$select pg_temp.sync('{"expected_on":"2026-02-30"}')$$, '22023', 'invalid row', 'impossible date rejected');
select throws_ok($$select pg_temp.sync('{"guest":"unneeded"}')$$, '22023', 'invalid row', 'unexpected personal data rejected');
select throws_ok($$select public.sync_airbnb_receivables('bf88f504-051f-4fdc-ab73-4fa12d715817', '{}')$$, '22023', 'invalid rows', 'non-array rejected');
select throws_ok($$select public.sync_airbnb_receivables('bf88f504-051f-4fdc-ab73-4fa12d715817', '[true]')$$, '22023', 'invalid row', 'non-object row rejected');
select throws_ok($$select public.sync_airbnb_receivables('bf88f504-051f-4fdc-ab73-4fa12d715817', (select jsonb_agg(pg_temp.receivable()) from generate_series(1,5001)))$$, '22023', 'invalid rows', 'over 5000 rows rejected');
select throws_ok($$select public.sync_airbnb_receivables('bf88f504-051f-4fdc-ab73-4fa12d715817', jsonb_build_array(pg_temp.receivable(),pg_temp.receivable()))$$, '22023', 'invalid row', 'duplicate refs rejected atomically');
select is((select min(ref_code) from public.airbnb_receivables), 'HMNEXT1166', 'rejected snapshots preserve previous state');
reset role;
select set_config('request.jwt.claims', '{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}', true);
set local role authenticated;
select is((select count(*)::integer from public.airbnb_receivables), 0, 'same-org staff sees no amounts');
select throws_ok($$select pg_temp.sync()$$, '42501', 'not allowed', 'staff cannot sync');
reset role;
select set_config('request.jwt.claims', '{"sub":"bd6a1c86-01e2-40a4-ba79-4e28b373e880"}', true);
set local role authenticated;
select is((select count(*)::integer from public.airbnb_receivables where org_id = 'bf88f504-051f-4fdc-ab73-4fa12d715817'), 0, 'other org owner sees nothing');
select throws_ok($$select pg_temp.sync()$$, '42501', 'not allowed', 'other org owner cannot sync');
reset role;
set local role anon;
select throws_ok($$select * from public.airbnb_receivables$$, '42501', 'permission denied for table airbnb_receivables', 'anonymous read denied');
reset role;
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select is(public.sync_airbnb_receivables('bf88f504-051f-4fdc-ab73-4fa12d715817', '[]')->>'removed', '1', 'empty snapshot clears own organization');
reset role;
select * from finish();
rollback;
