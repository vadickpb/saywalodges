begin;
select plan(45);
-- Synthetic feed, blocker and hashed UIDs; no production calendar data.
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
insert into public.ical_feeds(id,org_id,unit_id,channel,import_url) values
 ('f1156000-0000-4000-8000-000000000001','bf88f504-051f-4fdc-ab73-4fa12d715817','ee204001-0000-4000-8000-000000000001','airbnb','https://www.airbnb.com/synthetic');
insert into public.calendar_blocks(org_id,property_id,unit_id,period,source)
select org_id,property_id,id,'[2033-01-01,2033-02-01)'::daterange,'manual'
from public.units where id='ee204001-0000-4000-8000-000000000001';
create function pg_temp.sync_conflict(start_date text default '2033-01-02', end_date text default '2033-01-04')
returns boolean language plpgsql as $$
declare lease jsonb;
begin
  lease := public.begin_ical_sync('bf88f504-051f-4fdc-ab73-4fa12d715817','f1156000-0000-4000-8000-000000000001');
  return public.finish_ical_sync('bf88f504-051f-4fdc-ab73-4fa12d715817','f1156000-0000-4000-8000-000000000001',
    (lease->>'token')::uuid,jsonb_build_array(jsonb_build_object('uid',repeat('a',64),'start',start_date,'end',end_date)));
end; $$;
create temp table test_ids(conflict_id uuid, dismissal_id uuid);
grant all on test_ids to authenticated;
set local role authenticated;
select ok(pg_temp.sync_conflict(), 'Deployed owner sync inserts a non-dismissed conflict');
insert into test_ids(conflict_id) select id from public.sync_conflicts where feed_id='f1156000-0000-4000-8000-000000000001';
select is((select count(*)::int from test_ids),1,'Synthetic conflict exists');
select ok(public.dismiss_ical_conflict('bf88f504-051f-4fdc-ab73-4fa12d715817',(select conflict_id from test_ids)), 'Owner dismisses conflict');
select ok(public.dismiss_ical_conflict('bf88f504-051f-4fdc-ab73-4fa12d715817',(select conflict_id from test_ids)), 'Dismiss is idempotent');
update test_ids set dismissal_id=(select id from public.ical_conflict_dismissals where feed_id='f1156000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.ical_conflict_dismissals),1,'One dismissal stored');
select is((select dismissed_by from public.ical_conflict_dismissals),'a3b45db1-7c15-4528-a4ba-be625665fb6d'::uuid,'Actor comes from auth.uid');
select is((select count(*)::int from public.sync_conflicts where feed_id='f1156000-0000-4000-8000-000000000001'),0,'Visible conflict removed');
select is((select count(*)::int from public.calendar_blocks where unit_id='ee204001-0000-4000-8000-000000000001' and period='[2033-01-01,2033-02-01)'),1,'Manual blocker preserved');
select ok(pg_temp.sync_conflict(),'Existing sync still deletes and recalculates conflicts');
select is((select count(*)::int from public.sync_conflicts where feed_id='f1156000-0000-4000-8000-000000000001'),0,'Trigger suppresses exact dismissed period');
select ok(pg_temp.sync_conflict('2033-01-03','2033-01-05'),'Changed period sync succeeds');
select is((select count(*)::int from public.sync_conflicts where feed_id='f1156000-0000-4000-8000-000000000001'),1,'Same UID with different period is visible');
update test_ids set conflict_id=(select id from public.sync_conflicts where feed_id='f1156000-0000-4000-8000-000000000001');
select throws_ok($$insert into public.ical_conflict_dismissals(org_id,feed_id,external_uid,period) values ('bf88f504-051f-4fdc-ab73-4fa12d715817','f1156000-0000-4000-8000-000000000001',repeat('b',64),'[2033-01-02,2033-01-04)')$$,'42501',null,'Owner cannot insert directly');
select throws_ok($$update public.ical_conflict_dismissals set external_uid=repeat('b',64)$$,'42501',null,'Owner cannot update directly');
select throws_ok($$delete from public.ical_conflict_dismissals$$,'42501',null,'Owner cannot delete directly');
reset role;
select set_config('request.jwt.claims', '{"sub":"c5d77e30-4a6b-4e8c-9f21-7b3a1d2e6f40"}', true);
set local role authenticated;
select is((select count(*)::int from public.ical_conflict_dismissals),0,'Staff cannot read dismissals');
select throws_ok($$select public.dismiss_ical_conflict('bf88f504-051f-4fdc-ab73-4fa12d715817',(select conflict_id from test_ids))$$,'42501','not allowed','Staff cannot dismiss');
select throws_ok($$select public.restore_ical_conflict('bf88f504-051f-4fdc-ab73-4fa12d715817',(select dismissal_id from test_ids))$$,'42501','not allowed','Staff cannot restore');
reset role;
select set_config('request.jwt.claims', '{"sub":"bd6a1c86-01e2-40a4-ba79-4e28b373e880"}', true);
set local role authenticated;
select is((select count(*)::int from public.ical_conflict_dismissals),0,'Other owner cannot read dismissals');
select throws_ok($$select public.dismiss_ical_conflict('bf88f504-051f-4fdc-ab73-4fa12d715817',(select conflict_id from test_ids))$$,'42501','not allowed','Other owner cannot claim target org');
select throws_ok($$select public.dismiss_ical_conflict('ff24bacc-47d2-40bc-9210-f860e98892fd',(select conflict_id from test_ids))$$,'42501','not allowed','Other owner cannot dismiss foreign conflict under own org');
select throws_ok($$select public.restore_ical_conflict('ff24bacc-47d2-40bc-9210-f860e98892fd',(select dismissal_id from test_ids))$$,'42501','not allowed','Other owner cannot restore foreign dismissal');
set local role anon;
select throws_ok($$select * from public.ical_conflict_dismissals$$,'42501',null,'Anon cannot read dismissals');
select throws_ok($$select public.dismiss_ical_conflict('bf88f504-051f-4fdc-ab73-4fa12d715817',gen_random_uuid())$$,'42501',null,'Anon cannot dismiss');
select throws_ok($$select public.restore_ical_conflict('bf88f504-051f-4fdc-ab73-4fa12d715817',gen_random_uuid())$$,'42501',null,'Anon cannot restore');
reset role;
-- service_role inserts must execute the definer trigger without table access.
set local role service_role;
select lives_ok($$delete from public.sync_conflicts where feed_id='f1156000-0000-4000-8000-000000000001'$$,'Service sync delete remains allowed');
select lives_ok($$insert into public.sync_conflicts(org_id,feed_id,external_uid,period,blocking_sources) values ('bf88f504-051f-4fdc-ab73-4fa12d715817','f1156000-0000-4000-8000-000000000001',repeat('a',64),'[2033-01-02,2033-01-04)','{manual}')$$,'Service insert runs trigger');
select is((select count(*)::int from public.sync_conflicts where feed_id='f1156000-0000-4000-8000-000000000001'),0,'Service insertion also suppressed');
select is(public.cron_claim_ical_alert('f1156000-0000-4000-8000-000000000001','conflict'),null::jsonb,'Dismissed conflicts cannot produce email alerts');
select lives_ok($$insert into public.sync_conflicts(org_id,feed_id,external_uid,period,blocking_sources) values ('bf88f504-051f-4fdc-ab73-4fa12d715817','f1156000-0000-4000-8000-000000000001',repeat('b',64),'[2033-01-02,2033-01-04)','{manual}')$$,'Service can insert non-dismissed UID with same period');
select is((select count(*)::int from public.sync_conflicts where feed_id='f1156000-0000-4000-8000-000000000001'),1,'Only the dismissed UID is filtered');
reset role;
select throws_ok($$insert into public.ical_conflict_dismissals(org_id,feed_id,external_uid,period) values ('bf88f504-051f-4fdc-ab73-4fa12d715817','f1156000-0000-4000-8000-000000000001',repeat('a',64),'[2033-01-02,2033-01-04)')$$,'23505',null,'Duplicate feed UID and period rejected');
select throws_ok($$insert into public.ical_conflict_dismissals(org_id,feed_id,external_uid,period) values ('bf88f504-051f-4fdc-ab73-4fa12d715817','f1156000-0000-4000-8000-000000000001','invalid','[2033-01-02,2033-01-04)')$$,'23514',null,'UID must be hashed');
select throws_ok($$insert into public.ical_conflict_dismissals(org_id,feed_id,external_uid,period) values ('bf88f504-051f-4fdc-ab73-4fa12d715817','f1156000-0000-4000-8000-000000000001',repeat('b',64),'empty')$$,'23514',null,'Empty period rejected');
select throws_ok($$insert into public.ical_conflict_dismissals(org_id,feed_id,external_uid,period) values ('bf88f504-051f-4fdc-ab73-4fa12d715817','f1156000-0000-4000-8000-000000000001',repeat('b',64),'[2033-01-02,)')$$,'23514',null,'Unbounded period rejected');
select throws_ok($$insert into public.ical_conflict_dismissals(org_id,feed_id,external_uid,period) values ('bf88f504-051f-4fdc-ab73-4fa12d715817','f1156000-0000-4000-8000-000000000001',repeat('b',64),'[2033-01-02,infinity)')$$,'23514',null,'Infinite date rejected');
select throws_ok($$insert into public.ical_conflict_dismissals(org_id,feed_id,external_uid,period) values ('ff24bacc-47d2-40bc-9210-f860e98892fd','f1156000-0000-4000-8000-000000000001',repeat('b',64),'[2033-01-02,2033-01-04)')$$,'23503',null,'Feed must belong to dismissal org');
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select ok(public.restore_ical_conflict('bf88f504-051f-4fdc-ab73-4fa12d715817',(select dismissal_id from test_ids)),'Owner restores');
select throws_ok($$select public.dismiss_ical_conflict('bf88f504-051f-4fdc-ab73-4fa12d715817','f1156000-0000-4000-8000-000000000099')$$,'42501','not allowed','Missing conflict rejected like a foreign ID');
select throws_ok($$select public.restore_ical_conflict('bf88f504-051f-4fdc-ab73-4fa12d715817','f1156000-0000-4000-8000-000000000099')$$,'42501','not allowed','Missing dismissal rejected like a foreign ID');
select is((select count(*)::int from public.ical_conflict_dismissals),0,'Restore removes dismissal');
select ok(pg_temp.sync_conflict(),'Restored period sync succeeds');
select is((select count(*)::int from public.sync_conflicts where feed_id='f1156000-0000-4000-8000-000000000001'),1,'Restored conflict reappears on next sync');
select ok(public.dismiss_ical_conflict('bf88f504-051f-4fdc-ab73-4fa12d715817',(select id from public.sync_conflicts where feed_id='f1156000-0000-4000-8000-000000000001')),'Dismiss again for cascade probe');
reset role;
delete from public.ical_feeds where id='f1156000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.ical_conflict_dismissals where feed_id='f1156000-0000-4000-8000-000000000001'),0,'Deleting feed cascades to dismissals');
select * from finish();
rollback;
