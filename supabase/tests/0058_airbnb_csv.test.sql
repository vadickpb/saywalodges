begin;
select no_plan();
-- Entirely synthetic fixtures. Existing seed identities are test accounts.
select ok(not has_function_privilege('anon', 'public.fill_airbnb_stay_details(uuid,text,text,text,integer)', 'EXECUTE'), 'anon cannot import');
select ok(not has_function_privilege('anon', 'public.import_airbnb_stay_details(uuid,jsonb)', 'EXECUTE'), 'anon cannot batch import');
insert into public.ical_feeds(id, org_id, unit_id, channel, import_url) values
  ('f1140000-0000-4000-8000-00000000000a', 'bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee204001-0000-4000-8000-000000000001', 'airbnb', 'https://www.airbnb.com/synthetic'),
  ('f1140000-0000-4000-8000-00000000000b', 'ff24bacc-47d2-40bc-9210-f860e98892fd', 'ee204001-0000-4000-8000-000000000002', 'airbnb', 'https://www.airbnb.com/synthetic-other');
create function pg_temp.sync_csv(p_feed uuid, p_code text, p_start date default '2039-10-01') returns boolean language plpgsql as $$
declare t uuid := (public.cron_begin_ical_sync(p_feed)->>'token')::uuid;
begin return public.cron_finish_ical_sync(p_feed, t, jsonb_build_array(
  jsonb_build_object('uid', repeat('a', 64), 'start', p_start::text, 'end', (p_start + 3)::text, 'code', p_code, 'last4', '0000')), null); end; $$;
select ok(pg_temp.sync_csv('f1140000-0000-4000-8000-00000000000a', 'HMTEST1234'), 'sync owner reservation');
select ok(pg_temp.sync_csv('f1140000-0000-4000-8000-00000000000b', 'HMOTHER123'), 'sync other org reservation');

-- Staff has access to the regular details editor, but not this owner upload.
select set_config('request.jwt.claims', '{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}', true);
set local role authenticated;
select throws_ok($$select public.fill_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', 'HMTEST1234', 'Synthetic Guest', '12345', 3)$$, '42501', 'not allowed', 'staff cannot import');
select throws_ok($$select public.import_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', '[]')$$, '42501', 'not allowed', 'staff cannot batch import');
reset role;
select set_config('request.jwt.claims', '{"sub":"bd6a1c86-01e2-40a4-ba79-4e28b373e880"}', true);
set local role authenticated;
select throws_ok($$select public.fill_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', 'HMTEST1234', 'Synthetic Guest', '12345', 3)$$, '42501', 'not allowed', 'foreign owner cannot target this org');
select throws_ok($$select public.import_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', '[]')$$, '42501', 'not allowed', 'foreign owner cannot batch import');
select is(public.fill_airbnb_stay_details('ff24bacc-47d2-40bc-9210-f860e98892fd', 'HMTEST1234', 'Synthetic Guest', '12345', 3), 'missing', 'own org cannot resolve foreign code');
reset role;

select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select is(public.fill_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', 'HMMISSING1', 'Synthetic Guest', '12345', 3), 'missing', 'missing code never creates a reservation');
select throws_ok($$select public.fill_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', 'bad code', 'Synthetic Guest', '12345', 3)$$, '22023', 'invalid input', 'invalid reference rejected');
select throws_ok($$select public.fill_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', 'HMTEST1234', 'Synthetic Guest', 'invalid', 3)$$, '22023', 'invalid input', 'bad phone rejected by existing save RPC');
select throws_ok($$select public.fill_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', 'HMTEST1234', 'Synthetic Guest', '12345', 61)$$, '22023', 'invalid input', 'party limit enforced');
select throws_ok($$select public.fill_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', 'HMTEST1234', E'Synthetic\001Guest', '12345', 3)$$, '22023', 'invalid input', 'control characters rejected');
-- An owner edited after preview: retain name, language, arrival, requests, note, reminder.
select lives_ok($$select public.save_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', null, 'f1140000-0000-4000-8000-00000000000a', repeat('a',64), 'Owner Entry', '', 'en', null, '15:00', array['crib'], 'Synthetic note', '2039-09-30')$$, 'owner edits before confirmation');
select is(public.fill_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', 'HMTEST1234', 'CSV Entry', '12345', 3), 'updated', 'only missing fields completed');
select is((select guest_name || '|' || guest_phone || '|' || party_size || '|' || lang || '|' || arrival_time || '|' || note || '|' || remind_on from public.stay_details where ref_code = 'HMTEST1234'), 'Owner Entry|12345|3|en|15:00|Synthetic note|2039-09-30', 'all existing fields preserved');
select is((select requests from public.stay_details where ref_code = 'HMTEST1234'), array['crib'], 'requests preserved');
select is((select ref_code || '|' || phone_last4 from public.stay_details where ref_code = 'HMTEST1234'), 'HMTEST1234|0000', 'iCal hints preserved');
select is(public.fill_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', 'HMTEST1234', 'Different Name', '99999', 60), 'complete', 'repeat import does nothing');
select is((select guest_name || '|' || guest_phone || '|' || party_size from public.stay_details where ref_code = 'HMTEST1234'), 'Owner Entry|12345|3', 'repeat does not overwrite');
select is(public.import_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', '[
  {"code":"HMMISSING1","name":"Synthetic","phone":"12345","party":3},
  {"code":"HMTEST1234","name":"Synthetic","phone":"12345","party":3},
  {"code":"bad code","name":"Synthetic","phone":"12345","party":3}
]'), '["missing","complete","error"]'::jsonb, 'batch isolates row errors and returns statuses only');
select throws_ok($$select public.import_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', '[]')$$, '22023', 'invalid input', 'empty batch rejected');
select throws_ok($$select public.import_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', '{}')$$, '22023', 'invalid input', 'non-array batch rejected');
select throws_ok($$select public.import_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', (select jsonb_agg('{}'::jsonb) from generate_series(1,51)))$$, '22023', 'invalid input', 'oversized batch rejected');
reset role;
update public.stay_details set updated_at = '2038-01-01' where ref_code = 'HMTEST1234';
set local role authenticated;
select is(public.fill_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', 'HMTEST1234', 'CSV Entry', '12345', 3), 'complete', 'replay reports no write');
select is((select updated_at from public.stay_details where ref_code = 'HMTEST1234'), '2038-01-01'::timestamptz, 'replay leaves updated_at untouched');
reset role;
-- Same ref in two feeds: report ambiguity rather than choosing a unit.
insert into public.units(id, org_id, property_id, name, kind, max_guests, included_guests) values
  ('e1140000-0000-4000-8000-00000000000c', 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'Synthetic second unit', 'entire_place', 4, 2);
insert into public.ical_feeds(id, org_id, unit_id, channel, import_url) values
  ('f1140000-0000-4000-8000-00000000000c', 'bf88f504-051f-4fdc-ab73-4fa12d715817', 'e1140000-0000-4000-8000-00000000000c', 'airbnb', 'https://www.airbnb.com/synthetic-duplicate');
select ok(pg_temp.sync_csv('f1140000-0000-4000-8000-00000000000c', 'HMTEST1234', '2039-11-01'), 'sync duplicate code on a separate stay');
set local role authenticated;
select is(public.fill_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', 'HMTEST1234', 'CSV Entry', '12345', 3), 'error', 'ambiguous code never chooses a feed');
reset role;
delete from public.ical_feeds where id = 'f1140000-0000-4000-8000-00000000000c';
-- Old details retained after an empty snapshot are not a live reservation match.
delete from public.calendar_blocks where feed_id = 'f1140000-0000-4000-8000-00000000000a';
set local role authenticated;
select is(public.fill_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', 'HMTEST1234', 'CSV Entry', '12345', 3), 'missing', 'orphaned hints are not imported');
reset role;
select is((select count(*) from public.calendar_blocks where feed_id = 'f1140000-0000-4000-8000-00000000000a'), 0::bigint, 'no calendar blocks created');
select * from finish();
rollback;
