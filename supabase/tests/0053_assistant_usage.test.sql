begin;
select no_plan();
-- Explicit staff membership fixture, using the synthetic auth user from the local seed.
insert into public.memberships (org_id, user_id, role)
values ('bf88f504-051f-4fdc-ab73-4fa12d715817', 'c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40', 'staff')
on conflict (org_id, user_id) do update set role = excluded.role;
select ok((select relrowsecurity from pg_class where oid = 'public.assistant_usage'::regclass), 'ledger has RLS');
select ok(not has_table_privilege('authenticated', 'public.assistant_usage', 'SELECT'), 'members cannot read ledger');
select ok(not has_table_privilege('anon', 'public.assistant_usage', 'INSERT'), 'anon cannot write ledger');
select ok((select count(*) = 3 and bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where pronamespace =
  'public'::regnamespace
  and proname in ('assistant_consume', 'assistant_record_tokens', 'assistant_usage_summary')),
    'guarded SECURITY DEFINER functions use empty search path');
select ok(not exists(select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'assistant_%' and
  has_function_privilege('anon', oid, 'EXECUTE')), 'anon has no RPC access');
select ok(not exists(select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'assistant_%' and
  has_function_privilege('service_role', oid, 'EXECUTE')), 'RPCs are granted to authenticated only');
select ok(has_function_privilege('authenticated', 'public.assistant_consume(uuid,integer)', 'EXECUTE'), 'member can consume');

set local role anon;
select throws_ok($$select public.assistant_consume('bf88f504-051f-4fdc-ab73-4fa12d715817', 2)$$, '42501', null, 'anon refused');
select throws_ok($$select public.assistant_record_tokens('bf88f504-051f-4fdc-ab73-4fa12d715817', 1, 1)$$, '42501', null,
  'anon cannot record tokens');
select throws_ok($$select public.assistant_usage_summary('bf88f504-051f-4fdc-ab73-4fa12d715817')$$, '42501', null,
  'anon cannot read summary');
reset role;
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
select set_config('request.jwt.claims', '{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}', true);
set local role authenticated;
select throws_ok($$select public.assistant_consume('bf88f504-051f-4fdc-ab73-4fa12d715817', 2)$$, '42501', 'forbidden',
  'same-org staff cannot consume');
select throws_ok($$select public.assistant_record_tokens('bf88f504-051f-4fdc-ab73-4fa12d715817', 1, 1)$$, '42501', 'forbidden',
  'same-org staff cannot record tokens');
select throws_ok($$select public.assistant_usage_summary('bf88f504-051f-4fdc-ab73-4fa12d715817')$$, '42501', 'forbidden',
  'same-org staff cannot read quota');
reset role;
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select throws_ok($$select * from public.assistant_usage$$, '42501', null, 'direct table access refused');
select throws_ok($$select public.assistant_consume('ff24bacc-47d2-40bc-9210-f860e98892fd', 2)$$, '42501', 'forbidden',
  'foreign org refused');
select throws_ok($$select public.assistant_record_tokens('ff24bacc-47d2-40bc-9210-f860e98892fd', 1, 1)$$, '42501', 'forbidden',
  'foreign token writes refused');
select throws_ok($$select public.assistant_usage_summary('ff24bacc-47d2-40bc-9210-f860e98892fd')$$, '42501', 'forbidden',
  'foreign summary refused');
select throws_ok($$select public.assistant_consume(null, 2)$$, '42501', 'forbidden', 'null org refused');

select is(public.assistant_consume('bf88f504-051f-4fdc-ab73-4fa12d715817', 0), '{"ok":false,"used":0,"limit":0}'::jsonb,
  'zero disables AI');
select is(public.assistant_consume('bf88f504-051f-4fdc-ab73-4fa12d715817', 2), '{"ok":true,"used":1,"limit":2}'::jsonb,
  'first message');
select is(public.assistant_consume('bf88f504-051f-4fdc-ab73-4fa12d715817', 2), '{"ok":true,"used":2,"limit":2}'::jsonb,
  'exact limit admitted');
select is(public.assistant_consume('bf88f504-051f-4fdc-ab73-4fa12d715817', 2), '{"ok":false,"used":2,"limit":2}'::jsonb,
  'over limit refused without increment');
select throws_ok($$select public.assistant_consume('bf88f504-051f-4fdc-ab73-4fa12d715817', -1)$$, '22023', 'invalid limit',
  'negative limit refused');
select throws_ok($$select public.assistant_consume('bf88f504-051f-4fdc-ab73-4fa12d715817', 100001)$$, '22023', 'invalid limit',
  'unbounded limit refused');
select throws_ok($$select public.assistant_consume('bf88f504-051f-4fdc-ab73-4fa12d715817', null)$$, '22023', 'invalid limit',
  'null limit refused');
select throws_ok($$select public.assistant_record_tokens('bf88f504-051f-4fdc-ab73-4fa12d715817', -1, 0)$$, '22023',
  'invalid tokens', 'negative input refused');
select throws_ok($$select public.assistant_record_tokens('bf88f504-051f-4fdc-ab73-4fa12d715817', 0, -1)$$, '22023',
  'invalid tokens', 'negative output refused');
select throws_ok($$select public.assistant_record_tokens('bf88f504-051f-4fdc-ab73-4fa12d715817', 1000000001, 0)$$, '22023',
  'invalid tokens', 'input bounded');
select throws_ok($$select public.assistant_record_tokens('bf88f504-051f-4fdc-ab73-4fa12d715817', 0, 1000000001)$$, '22023',
  'invalid tokens', 'output bounded');
select throws_ok($$select public.assistant_record_tokens('bf88f504-051f-4fdc-ab73-4fa12d715817', null, 0)$$, '22023',
  'invalid tokens', 'null tokens refused');
select lives_ok($$select public.assistant_record_tokens('bf88f504-051f-4fdc-ab73-4fa12d715817', 100, 20)$$, 'record usage');
select lives_ok($$select public.assistant_record_tokens('bf88f504-051f-4fdc-ab73-4fa12d715817', 30, 5)$$, 'accumulate usage');
select is(public.assistant_usage_summary('bf88f504-051f-4fdc-ab73-4fa12d715817')->>'input_tokens', '130',
  'input totals accumulated');
select is(public.assistant_usage_summary('bf88f504-051f-4fdc-ab73-4fa12d715817')->>'output_tokens', '25',
  'output totals accumulated');
select is(public.assistant_usage_summary('bf88f504-051f-4fdc-ab73-4fa12d715817')->>'messages', '2',
  'tokens do not consume messages');
select is(public.assistant_usage_summary('bf88f504-051f-4fdc-ab73-4fa12d715817')->>'month', date_trunc('month', now() at time
  zone 'America/Lima')::date::text, 'month begins in Lima');
reset role;
-- Isolation is checked with the actual demo membership from the seed, never an invented identity.
select set_config('request.jwt.claims', jsonb_build_object('sub', (select user_id from public.memberships where org_id <>
  'bf88f504-051f-4fdc-ab73-4fa12d715817' limit 1))::text, true);
set local role authenticated;
select is(public.assistant_usage_summary((select id from public.organizations limit 1))->>'messages', '0',
  'other org starts with an independent quota');
select is(public.assistant_consume((select id from public.organizations limit 1), 1)->>'used', '1',
  'other org consumes its own quota');
reset role;
select is((select messages from public.assistant_usage where org_id = 'bf88f504-051f-4fdc-ab73-4fa12d715817'), 2,
  'original org quota unchanged');
select * from finish();
rollback;
