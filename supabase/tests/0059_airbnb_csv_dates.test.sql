begin;
select no_plan();
-- Synthetic data only. Never copy owner exports into fixtures.
insert into public.ical_feeds(id,org_id,unit_id,channel,import_url) values
 ('f1155000-0000-4000-8000-000000000001','bf88f504-051f-4fdc-ab73-4fa12d715817','ee204001-0000-4000-8000-000000000001','airbnb','https://www.airbnb.com/synthetic-dates');
insert into public.calendar_blocks(org_id,property_id,unit_id,source,feed_id,external_uid,period) values
 ('bf88f504-051f-4fdc-ab73-4fa12d715817','131583b5-785e-4127-81f0-e097163c5654','ee204001-0000-4000-8000-000000000001','ical','f1155000-0000-4000-8000-000000000001',repeat('b',64),'[2039-10-01,2039-10-04)');
create function pg_temp.csv_dates(p_apply boolean, p_patch jsonb default '{}') returns jsonb language sql as $$
 select public.match_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817', jsonb_build_array(
  '{"code":"HMTEST1155","name":"Synthetic Guest","phone":"12345","party":3,"unit":"ee204001-0000-4000-8000-000000000001","start":"2039-10-01","end":"2039-10-04"}'::jsonb || p_patch), p_apply);
$$;
select ok(not has_function_privilege('anon','public.match_airbnb_stay_details(uuid,jsonb,boolean)','EXECUTE'),'anon cannot match/import');
set local role anon;
select throws_ok($$select public.match_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817','[]',false)$$,'42501',null,'anon RPC invocation denied');
reset role;
select set_config('request.jwt.claims','{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}',true);
set local role authenticated;
select throws_ok($$select pg_temp.csv_dates(true)$$,'42501','not allowed','staff cannot import');
reset role;
select set_config('request.jwt.claims','{"sub":"bd6a1c86-01e2-40a4-ba79-4e28b373e880"}',true);
set local role authenticated;
select throws_ok($$select pg_temp.csv_dates(true)$$,'42501','not allowed','foreign owner cannot target this organization');
reset role;
select set_config('request.jwt.claims','{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}',true);
set local role authenticated;
select throws_ok($$select pg_temp.csv_dates(true,'{"unit":"ee204001-0000-4000-8000-000000000002"}')$$,'42501','not allowed','foreign unit rejected before writes');
select throws_ok($$select pg_temp.csv_dates(true,'{"extra":true}')$$,'22023','invalid input','closed JSON key list');
select throws_ok($$select public.match_airbnb_stay_details('bf88f504-051f-4fdc-ab73-4fa12d715817',(select jsonb_agg('{}'::jsonb) from generate_series(1,51)),true)$$,'22023','invalid input','batch limited to 50');
select is(pg_temp.csv_dates(false),'[{"status":"ready","match":"dates"}]'::jsonb,'one exact live block matches without hints');
select is((select count(*) from public.stay_details where feed_id='f1155000-0000-4000-8000-000000000001'),0::bigint,'preview does not create details');
select is(pg_temp.csv_dates(false,'{"end":"2039-10-05"}'),'[{"status":"missing","match":"missing"}]'::jsonb,'overlap without exact period never matches');
select is(pg_temp.csv_dates(false,'{"unit":null}'),'[{"status":"missing","match":"unmapped"}]'::jsonb,'dates require explicit unit mapping');
select is(pg_temp.csv_dates(true),'[{"status":"updated","match":"dates"}]'::jsonb,'date match fills absent details');
select is((select ref_code || '|' || guest_name || '|' || guest_phone || '|' || party_size from public.stay_details where feed_id='f1155000-0000-4000-8000-000000000001'),'HMTEST1155|Synthetic Guest|12345|3','code and guest fields saved');
select is(pg_temp.csv_dates(true,'{"name":"Another Name","phone":"99999","party":5}'),'[{"status":"complete","match":"code"}]'::jsonb,'repeat resolves by code and is idempotent');
select is(pg_temp.csv_dates(false,'{"unit":null,"start":"2039-12-01","end":"2039-12-04"}'),'[{"status":"complete","match":"code"}]'::jsonb,'code has priority without mapping or matching dates');
select is((select guest_name || '|' || guest_phone || '|' || party_size from public.stay_details where feed_id='f1155000-0000-4000-8000-000000000001'),'Synthetic Guest|12345|3','does not overwrite existing fields');
select is(pg_temp.csv_dates(true,'{"code":"HMOTHER1155"}'),'[{"status":"missing","match":"conflict"}]'::jsonb,'different existing reference never matches dates');
reset role;
update public.stay_details set ref_code=null, guest_phone=null, party_size=null, lang='en',note='Owner note',updated_at='2038-01-01'
 where feed_id='f1155000-0000-4000-8000-000000000001';
set local role authenticated;
select is(pg_temp.csv_dates(true,'{"name":"CSV replacement"}'),'[{"status":"updated","match":"dates"}]'::jsonb,'only empty fields filled on date match');
select is((select guest_name || '|' || guest_phone || '|' || party_size || '|' || lang || '|' || note from public.stay_details where feed_id='f1155000-0000-4000-8000-000000000001'),'Synthetic Guest|12345|3|en|Owner note','owner fields retained');
reset role;
update public.stay_details set updated_at='2038-01-01' where feed_id='f1155000-0000-4000-8000-000000000001';
set local role authenticated;
select is(pg_temp.csv_dates(true),'[{"status":"complete","match":"code"}]'::jsonb,'replay completes without write');
select is((select updated_at from public.stay_details where feed_id='f1155000-0000-4000-8000-000000000001'),'2038-01-01'::timestamptz,'idempotent updated_at');
reset role;
-- Shadows are informational manual rows. A shadow alone must not resolve.
insert into public.calendar_blocks(org_id,property_id,unit_id,source,derived_from,is_echo,period)
 select org_id,property_id,unit_id,'manual',id,true,'[2039-11-01,2039-11-04)' from public.calendar_blocks
 where feed_id='f1155000-0000-4000-8000-000000000001';
set local role authenticated;
select is(pg_temp.csv_dates(false,'{"code":"HMSHADOW1155","start":"2039-11-01","end":"2039-11-04"}'),'[{"status":"missing","match":"missing"}]'::jsonb,'shadows ignored');
reset role;
-- The exclusion constraint normally prevents this; exercise the defensive ambiguity branch.
alter table public.calendar_blocks drop constraint calendar_blocks_no_overlap;
insert into public.calendar_blocks(org_id,property_id,unit_id,source,feed_id,external_uid,period)
 select org_id,property_id,unit_id,source,feed_id,repeat('c',64),period from public.calendar_blocks
 where feed_id='f1155000-0000-4000-8000-000000000001';
set local role authenticated;
select is(pg_temp.csv_dates(true,'{"code":"HMAMBIG1155"}'),'[{"status":"error","match":"ambiguous"}]'::jsonb,'multiple exact blocks are ambiguous even when one has a conflicting code');
reset role;
select is((select count(*) from public.stay_details where feed_id='f1155000-0000-4000-8000-000000000001'),1::bigint,'ambiguity creates no details');
delete from public.calendar_blocks where feed_id='f1155000-0000-4000-8000-000000000001';
set local role authenticated;
select is(pg_temp.csv_dates(true),'[{"status":"missing","match":"missing"}]'::jsonb,'confirmation rechecks live blocks and never creates them');
reset role;
select is((select count(*) from public.calendar_blocks where feed_id='f1155000-0000-4000-8000-000000000001'),0::bigint,'no blocks created');
select * from finish();
rollback;
