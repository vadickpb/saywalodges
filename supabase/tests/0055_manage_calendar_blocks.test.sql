-- SD-1144: note editing and atomic replacement, including combined-unit shadows.
begin;
select no_plan();
create function pg_temp.d(n integer) returns date language sql stable as $$ select current_date + 600 + n $$;
create function pg_temp.u(n integer) returns uuid language sql immutable as $$
  select ('ee114400-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
insert into public.units(id,org_id,property_id,name,kind,max_guests,included_guests,active)
select pg_temp.u(n), 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654',
  'Manage ' || n, 'room', 4, 4, true from generate_series(1,3) n;
insert into public.unit_rates(org_id,property_id,unit_id,nightly_cents,extra_guest_cents,min_nights)
select org_id,property_id,id,10000,0,1 from public.units where id in (pg_temp.u(1),pg_temp.u(2),pg_temp.u(3));
insert into public.unit_components(org_id,property_id,parent_unit_id,child_unit_id)
values ('bf88f504-051f-4fdc-ab73-4fa12d715817','131583b5-785e-4127-81f0-e097163c5654',pg_temp.u(1),pg_temp.u(2));
insert into public.calendar_blocks(id,org_id,property_id,unit_id,period,source,note)
values (pg_temp.u(10),'bf88f504-051f-4fdc-ab73-4fa12d715817','131583b5-785e-4127-81f0-e097163c5654',
  pg_temp.u(1),daterange(pg_temp.d(0),pg_temp.d(5),'[)'),'manual','Original'),
  (pg_temp.u(11),'bf88f504-051f-4fdc-ab73-4fa12d715817','131583b5-785e-4127-81f0-e097163c5654',
  pg_temp.u(3),daterange(pg_temp.d(10),pg_temp.d(15),'[)'),'manual','Keep');
insert into public.units(id,org_id,property_id,name,kind,max_guests,included_guests,active)
values(pg_temp.u(4),'ff24bacc-47d2-40bc-9210-f860e98892fd','57f914ac-3890-47c1-9d6d-1492782cf712',
  'Other org', 'room',4,4,true);
insert into public.calendar_blocks(id,org_id,property_id,unit_id,period,source,note)
values(pg_temp.u(12),'ff24bacc-47d2-40bc-9210-f860e98892fd','57f914ac-3890-47c1-9d6d-1492782cf712',
  pg_temp.u(4),daterange(pg_temp.d(0),pg_temp.d(5),'[)'),'manual','Other org');
insert into public.ical_feeds(id,org_id,unit_id,channel)
values(pg_temp.u(20),'bf88f504-051f-4fdc-ab73-4fa12d715817',pg_temp.u(3),'airbnb');
insert into public.calendar_blocks(id,org_id,property_id,unit_id,period,source,feed_id,external_uid)
values(pg_temp.u(21),'bf88f504-051f-4fdc-ab73-4fa12d715817','131583b5-785e-4127-81f0-e097163c5654',
  pg_temp.u(3),daterange(pg_temp.d(20),pg_temp.d(25),'[)'),'ical',pg_temp.u(20),repeat('a',64));
create function pg_temp.note(id uuid, note text) returns void language sql as $$
  select public.update_manual_calendar_block('bf88f504-051f-4fdc-ab73-4fa12d715817',id,note)
$$;
create function pg_temp.book(unit uuid, block uuid, first_n integer, last_n integer, booking uuid default null)
returns jsonb language sql as $$
  select public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817',unit,
    pg_temp.d(first_n),pg_temp.d(last_n),2,p_booking_id => booking,p_replace_block_id => block,
    p_paid_cents => 10000,p_payment_method => 'cash',p_payment_id => pg_temp.u(40),p_fx_rate_pen => 3.75)
$$;
create temp table results(v jsonb);
grant all on results to authenticated;

select ok(not exists(select 1 from pg_proc where proname='create_calendar_booking'
  and pronamespace='public'::regnamespace and pronargs=20),'old 20-argument signature gone');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc
  where proname='update_manual_calendar_block' and pronamespace='public'::regnamespace),'safe definer note function');
select ok(not has_function_privilege('anon','public.update_manual_calendar_block(uuid,uuid,text,text)','EXECUTE'),
  'anon cannot edit notes');
select ok(has_function_privilege('authenticated','public.update_manual_calendar_block(uuid,uuid,text,text)','EXECUTE'),
  'members can invoke note function');
select ok(not has_function_privilege('anon',(select oid from pg_proc where proname='create_calendar_booking'
  and pronamespace='public'::regnamespace),'EXECUTE'),'anon cannot convert');

select set_config('request.jwt.claims','{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}',true);
set local role authenticated;
select lives_ok($$select pg_temp.note(pg_temp.u(10),'  Updated  ')$$,'member edits a real manual block');
select is((select note from public.calendar_blocks where id=pg_temp.u(10)),'Updated','note trimmed');
select lives_ok($$select pg_temp.note(pg_temp.u(10),'   ')$$,'blank accepted');
select is((select note from public.calendar_blocks where id=pg_temp.u(10)),null::text,'blank becomes null');
select lives_ok($$select pg_temp.note(pg_temp.u(10),null)$$,'null accepted');
select throws_ok($$select pg_temp.note(pg_temp.u(10),repeat('x',501))$$,'22023',null,'length validated');
select throws_ok($$select pg_temp.note(pg_temp.u(10),E'x\ny')$$,'22023',null,'controls rejected');
select throws_ok($$select pg_temp.note(pg_temp.u(10),U&'\202e')$$,'22023',null,'bidi rejected');
select throws_ok($$select pg_temp.note((select id from public.calendar_blocks where derived_from=pg_temp.u(10)), 'x')$$,
  '42501',null,'shadow cannot be edited directly');
select throws_ok($$select pg_temp.note(pg_temp.u(21),'x')$$,'42501',null,'iCal cannot be edited');
select throws_ok($$select pg_temp.book(pg_temp.u(1),pg_temp.u(10),0,2)$$,'42501',null,'staff still cannot create');
reset role;
select set_config('request.jwt.claims','{"sub":"bd6a1c86-01e2-40a4-ba79-4e28b373e880"}',true);
set local role authenticated;
select throws_ok($$select pg_temp.note(pg_temp.u(10),'x')$$,'42501',null,'other org cannot edit');
select throws_ok($$select public.update_manual_calendar_block('ff24bacc-47d2-40bc-9210-f860e98892fd',pg_temp.u(10),'x')$$,
  '42501',null,'foreign block hidden inside caller org');
reset role;
select set_config('request.jwt.claims','{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}',true);
set local role authenticated;
select throws_ok($$select pg_temp.book(pg_temp.u(3),pg_temp.u(10),0,2)$$,'22023',null,'wrong unit refused');
select throws_ok($$select pg_temp.book(pg_temp.u(1),pg_temp.u(10),0,6)$$,'22023',null,'dates outside block refused');
select throws_ok($$select pg_temp.book(pg_temp.u(3),pg_temp.u(21),20,22)$$,'42501',null,'iCal conversion refused');
select throws_ok($$select pg_temp.book(pg_temp.u(1),pg_temp.u(12),0,2)$$,'42501',null,'foreign block hidden');
select throws_ok($$select pg_temp.book(pg_temp.u(1),pg_temp.u(99),0,2)$$,'42501',null,'absent block has same refusal');
select throws_ok($$select pg_temp.book(pg_temp.u(2),
  (select id from public.calendar_blocks where derived_from=pg_temp.u(10)),0,2)$$,'42501',null,'shadow conversion refused');
select throws_ok($$select public.create_calendar_booking('ff24bacc-47d2-40bc-9210-f860e98892fd',pg_temp.u(1),
  pg_temp.d(0),pg_temp.d(2),2,p_replace_block_id=>pg_temp.u(10))$$,'42501',null,'other organization refused');
reset role;
select is((select count(*)::int from public.bookings where unit_id in (pg_temp.u(1),pg_temp.u(2),pg_temp.u(3))),0,
  'failed conversions left no booking');
select is((select count(*)::int from public.quotes where unit_id in (pg_temp.u(1),pg_temp.u(2),pg_temp.u(3))),0,
  'failed conversions left no quote');
select is((select count(*)::int from public.calendar_blocks where id=pg_temp.u(10)),1,'failed conversions kept original');
select is((select count(*)::int from public.calendar_blocks where derived_from=pg_temp.u(10)),1,'and kept its shadow');
select is((select note from public.calendar_blocks where id=pg_temp.u(12)),'Other org','foreign block unchanged');

set local role authenticated;
select lives_ok($$insert into results select pg_temp.book(pg_temp.u(1),pg_temp.u(10),1,3,pg_temp.u(30))$$,
  'contained stay converts origin atomically');
select throws_ok($$select pg_temp.note((select id from public.calendar_blocks where booking_id=pg_temp.u(30)),'x')$$,
  '42501',null,'booking note cannot be edited as manual');
select throws_ok($$select pg_temp.book(pg_temp.u(1),
  (select id from public.calendar_blocks where booking_id=pg_temp.u(30)),1,3)$$,'42501',null,'booking conversion refused');
reset role;
select is((select count(*)::int from public.calendar_blocks where id=pg_temp.u(10) or derived_from=pg_temp.u(10)),0,
  'original and shadows gone');
select is((select count(*)::int from public.calendar_blocks where booking_id=pg_temp.u(30)),1,'booking block present');
select is((select period::text from public.calendar_blocks where booking_id=pg_temp.u(30)),
  daterange(pg_temp.d(1),pg_temp.d(3),'[)')::text,'only booked nights occupied');
select is((select count(*)::int from public.calendar_blocks where derived_from in
  (select id from public.calendar_blocks where booking_id=pg_temp.u(30))),1,'new booking has a shadow');
set local role authenticated;
select is((pg_temp.book(pg_temp.u(1),pg_temp.u(11),1,3,pg_temp.u(30))->>'replayed'),'true',
  'replay returns before inspecting or deleting another block');
reset role;
select is((select note from public.calendar_blocks where id=pg_temp.u(11)),'Keep','replay kept unrelated block');
select is((select count(*)::int from public.bookings where id=pg_temp.u(30)),1,'no duplicate booking');
set local role authenticated;
select throws_ok($$select pg_temp.book(pg_temp.u(3),pg_temp.u(11),10,12,pg_temp.u(31))$$,
  '22023',null,'payment id failure after deletion rolls the whole conversion back');
reset role;
select is((select note from public.calendar_blocks where id=pg_temp.u(11)),'Keep','failed payment restored original block');
select is((select count(*)::int from public.bookings where id=pg_temp.u(31)),0,'failed payment left no booking');
set local role authenticated;
select lives_ok($$select public.cancel_booking('bf88f504-051f-4fdc-ab73-4fa12d715817',pg_temp.u(30),'Changed')$$,
  'existing cancellation RPC frees converted booking');
reset role;
select is((select count(*)::int from public.calendar_blocks where unit_id in (pg_temp.u(1),pg_temp.u(2))),0,
  'cancellation frees origin and shadow');
select is((select status::text from public.payments where id=pg_temp.u(40)),'approved','cancellation preserves approved payment');
select is((select count(*)::int from public.finance_entries where external_ref=pg_temp.u(40)::text),1,
  'cancellation preserves ledger income');
select * from finish();
rollback;
