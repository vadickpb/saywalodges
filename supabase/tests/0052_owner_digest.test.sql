-- SD-1138: daily owner digest. The claim is service_role only, honours its start hour (7 in production; the test passes 0 or 24 so it never
-- depends on the clock), yields one digest per organization and Lima day and never mixes organizations.
-- Ids from supabase/seed.sql: org Saywa bf88f504-..., property 131583b5-...; Saywa owner a3b45db1-...; Demo org ff24bacc-....
begin;
select no_plan();

-- ─── Catalog and grants ─────────────────────────────────────────────────────
select ok((select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where proname in ('cron_claim_owner_digest', 'cron_settle_owner_digest') and pronamespace = 'public'::regnamespace),
  'both functions are SECURITY DEFINER with an empty search_path');
select ok(not exists (select 1 from pg_proc p where p.proname in ('cron_claim_owner_digest', 'cron_settle_owner_digest') and p.pronamespace = 'public'::regnamespace
  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))),
  'neither anon nor a signed-in user can execute them');
select ok(has_function_privilege('service_role', 'public.cron_claim_owner_digest(integer)', 'EXECUTE'), 'the cron (service_role) can');
select ok(not has_table_privilege('authenticated', 'public.owner_digest_runs', 'SELECT'), 'the ledger is not readable by members');

-- ─── Data: a confirmed direct booking arriving today with a balance and a reminder for today ─────
insert into public.units (id, org_id, property_id, name, kind, max_guests, included_guests, active) values
  ('ee113800-0000-4000-8000-000000000001', 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'Digest Unit', 'room', 4, 4, true);
create temp table ctx as select (now() at time zone 'America/Lima')::date as today;
grant all on ctx to public;
insert into public.guests (id, org_id, name, email) values
  ('ee113800-0000-4000-8000-0000000000a1', 'bf88f504-051f-4fdc-ab73-4fa12d715817', 'Ana Digest', 'ana.digest@example.com');
insert into public.quotes (id, org_id, property_id, unit_id, token, check_in, check_out, guests, currency, total_cents, deposit_cents, breakdown, expires_at, is_public)
  select 'ee113800-0000-4000-8000-0000000000b1', 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654',
    'ee113800-0000-4000-8000-000000000001', repeat('d', 64), today, today + 2, 2, 'PEN', 30000, 10000, '{}'::jsonb, now() + interval '1 day', false from ctx;
insert into public.bookings (id, org_id, property_id, unit_id, guest_id, quote_id, check_in, check_out, guests, currency, total_cents, deposit_cents, status, expires_at, confirmed_at)
  select 'ee113800-0000-4000-8000-0000000000c1', 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654',
    'ee113800-0000-4000-8000-000000000001', 'ee113800-0000-4000-8000-0000000000a1', 'ee113800-0000-4000-8000-0000000000b1',
    today, today + 2, 2, 'PEN', 30000, 10000, 'confirmed', null, now() from ctx;
insert into public.calendar_blocks (org_id, property_id, unit_id, period, source, booking_id)
  select 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'ee113800-0000-4000-8000-000000000001',
    daterange(today, today + 2, '[)'), 'booking', 'ee113800-0000-4000-8000-0000000000c1' from ctx;
insert into public.payments (org_id, booking_id, amount_cents, currency, method, status, reviewed_at)
  values ('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113800-0000-4000-8000-0000000000c1', 10000, 'PEN', 'cash', 'approved', now());
insert into public.stay_details (org_id, booking_id, guest_name, party_size, note, remind_on)
  select 'bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113800-0000-4000-8000-0000000000c1', 'Ana Digest', 2, 'Cobrar saldo', today from ctx;

-- Unit B: an Airbnb reservation (iCal) arriving tomorrow with details typed by the owner, and one that left... leaves tomorrow without details.
insert into public.units (id, org_id, property_id, name, kind, max_guests, included_guests, active) values
  ('ee113800-0000-4000-8000-000000000002', 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'Digest Unit B', 'room', 4, 4, true),
  ('ee113800-0000-4000-8000-000000000003', 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'Digest Unit C', 'room', 4, 4, true),
  ('ee113800-0000-4000-8000-000000000004', 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'Digest Unit D', 'room', 4, 4, true);
insert into public.ical_feeds (id, org_id, unit_id, channel) values
  ('ee113800-0000-4000-8000-0000000000f1', 'bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113800-0000-4000-8000-000000000002', 'airbnb');
insert into public.calendar_blocks (org_id, property_id, unit_id, period, source, feed_id, external_uid)
  select 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'ee113800-0000-4000-8000-000000000002', daterange(today + 1, today + 3, '[)'),
    'ical', 'ee113800-0000-4000-8000-0000000000f1', 'uid-arrives' from ctx;
insert into public.calendar_blocks (org_id, property_id, unit_id, period, source, feed_id, external_uid)
  select 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'ee113800-0000-4000-8000-000000000002', daterange(today - 2, today + 1, '[)'),
    'ical', 'ee113800-0000-4000-8000-0000000000f1', 'uid-leaves' from ctx;
insert into public.stay_details (org_id, feed_id, external_uid, guest_name, party_size)
  values ('bf88f504-051f-4fdc-ab73-4fa12d715817', 'ee113800-0000-4000-8000-0000000000f1', 'uid-arrives', 'Luz Airbnb', 3);

-- Unit C: a booking still waiting for its payment holds the dates but is not an arrival. Unit D: a manual block has no guest.
insert into public.quotes (id, org_id, property_id, unit_id, token, check_in, check_out, guests, currency, total_cents, deposit_cents, breakdown, expires_at, is_public)
  select 'ee113800-0000-4000-8000-0000000000b2', 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654',
    'ee113800-0000-4000-8000-000000000003', repeat('e', 64), today, today + 2, 2, 'PEN', 30000, 10000, '{}'::jsonb, now() + interval '1 day', false from ctx;
insert into public.bookings (id, org_id, property_id, unit_id, guest_id, quote_id, check_in, check_out, guests, currency, total_cents, deposit_cents, status, expires_at)
  select 'ee113800-0000-4000-8000-0000000000c2', 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654',
    'ee113800-0000-4000-8000-000000000003', 'ee113800-0000-4000-8000-0000000000a1', 'ee113800-0000-4000-8000-0000000000b2',
    today, today + 2, 2, 'PEN', 30000, 10000, 'pending_payment', now() + interval '1 hour' from ctx;
insert into public.calendar_blocks (org_id, property_id, unit_id, period, source, booking_id, expires_at)
  select 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'ee113800-0000-4000-8000-000000000003', daterange(today, today + 2, '[)'),
    'booking', 'ee113800-0000-4000-8000-0000000000c2', now() + interval '1 hour' from ctx;
insert into public.calendar_blocks (org_id, property_id, unit_id, period, source, note)
  select 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', 'ee113800-0000-4000-8000-000000000004', daterange(today - 1, today + 1, '[)'),
    'manual', 'maintenance' from ctx;

create temp table claimed(n integer, v jsonb);
grant all on claimed to public;

-- ─── Access and the start hour ──────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
set local role authenticated;
select throws_ok($$select public.cron_claim_owner_digest(0)$$, '42501', null, 'a signed-in owner cannot claim');
reset role;
set local role service_role;
select is(public.cron_claim_owner_digest(24), null, 'before the start hour nothing is claimed');
select throws_ok($$select public.cron_claim_owner_digest(25)$$, '22023', 'invalid hour', 'an invalid hour is refused');
select is((select count(*)::int from public.owner_digest_runs), 0, 'and no run was recorded');

-- ─── Claims: each organization gets its own digest, once per day ────────────
do $$
declare i integer; v jsonb;
begin
  for i in 1..20 loop
    v := public.cron_claim_owner_digest(0);
    exit when v is null;
    insert into claimed values (i, v);
  end loop;
end $$;
reset role;

select is((select count(*)::int from claimed where v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817'), 1, 'Saywa is claimed exactly once');
select is((select v -> 'arrivals' -> 0 ->> 'name' from claimed where v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817'), 'Ana Digest', 'the arrival of today carries the guest name');
select is((select v -> 'arrivals' -> 0 ->> 'channel' from claimed where v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817'), 'direct', 'and the channel');
select is((select (v -> 'balances' -> 0 ->> 'balanceCents')::int from claimed where v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817'), 20000, 'the balance is the total minus the approved payments');
select is((select v -> 'reminders' -> 0 ->> 'note' from claimed where v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817'), 'Cobrar saldo', 'the reminder set for today is included');
select is((select count(*)::int from claimed c, jsonb_array_elements(c.v -> 'departures') d where c.v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and d ->> 'unit' = 'Digest Unit'), 0,
  'the stay leaves in two days, so no departure is listed');
select ok(not exists (select 1 from claimed c, jsonb_array_elements(c.v -> 'arrivals') a
  where c.v ->> 'orgId' <> 'bf88f504-051f-4fdc-ab73-4fa12d715817' and a ->> 'unit' = 'Digest Unit'), 'no other organization receives that stay');
select ok(exists (select 1 from claimed c, jsonb_array_elements_text(c.v -> 'recipients') r
  where c.v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and r = (select lower(email) from auth.users where id = 'a3b45db1-7c15-4528-a4ba-be625665fb6d')),
  'the recipient is the organization owner');
select ok(not exists (select 1 from claimed c, jsonb_array_elements_text(c.v -> 'recipients') r
  where c.v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and r = 'ana.digest@example.com'), 'the guest never receives it');
-- ─── iCal stays, tomorrow, and what must NOT be listed ──────────────────────
select is((select a ->> 'name' from claimed c, jsonb_array_elements(c.v -> 'arrivals') a
  where c.v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and a ->> 'unit' = 'Digest Unit B'), 'Luz Airbnb', 'an Airbnb arrival tomorrow is listed with the details typed by the owner');
select is((select a ->> 'channel' from claimed c, jsonb_array_elements(c.v -> 'arrivals') a
  where c.v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and a ->> 'unit' = 'Digest Unit B'), 'airbnb', 'with its channel');
select is((select a ->> 'date' from claimed c, jsonb_array_elements(c.v -> 'arrivals') a
  where c.v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and a ->> 'unit' = 'Digest Unit B')::date, (select today + 1 from ctx), 'dated tomorrow');
select is((select count(*)::int from claimed c, jsonb_array_elements(c.v -> 'departures') d
  where c.v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and d ->> 'unit' = 'Digest Unit B' and (d ->> 'date')::date = (select today + 1 from ctx)), 1,
  'the iCal stay that ends tomorrow is a departure of tomorrow (name unknown)');
select ok(not exists (select 1 from claimed c, jsonb_array_elements(c.v -> 'arrivals' || (c.v -> 'departures') || (c.v -> 'reminders')) x
  where c.v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and x ->> 'unit' = 'Digest Unit C'), 'a booking still waiting for its payment is not listed');
select ok(not exists (select 1 from claimed c, jsonb_array_elements(c.v -> 'arrivals' || (c.v -> 'departures') || (c.v -> 'reminders')) x
  where c.v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and x ->> 'unit' = 'Digest Unit D'), 'a manual block (no guest) is not listed');
select ok(not exists (select 1 from claimed c, jsonb_array_elements(c.v -> 'balances') b
  where c.v ->> 'orgId' = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and b ->> 'unit' <> 'Digest Unit'), 'only confirmed bookings with a balance are listed as owed');
select is((select attempts from public.owner_digest_runs where org_id = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and digest_date = (select today from ctx)), 1, 'the claim counts one attempt');

set local role service_role;
select is(public.cron_claim_owner_digest(0), null, 'a second round the same day finds nothing left');

-- ─── Settle: retry releases the claim with a backoff; a stale attempt changes nothing; sent is final ───
select public.cron_settle_owner_digest('bf88f504-051f-4fdc-ab73-4fa12d715817', (select today from ctx), 'retry', 2);
select is((select outcome from public.owner_digest_runs where org_id = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and digest_date = (select today from ctx)), null, 'a stale attempt number changes nothing');
select public.cron_settle_owner_digest('bf88f504-051f-4fdc-ab73-4fa12d715817', (select today from ctx), 'retry', 1);
select ok((select retry_after > now() and attempted_at is null from public.owner_digest_runs where org_id = 'bf88f504-051f-4fdc-ab73-4fa12d715817' and digest_date = (select today from ctx)),
  'a retry releases the claim and waits before the next try');
select is(public.cron_claim_owner_digest(0), null, 'the backoff is respected');
select throws_ok($$select public.cron_settle_owner_digest('bf88f504-051f-4fdc-ab73-4fa12d715817', (now() at time zone 'America/Lima')::date, 'bogus', 1)$$,
  '22023', 'invalid outcome', 'an unknown outcome is refused');
reset role;

-- A run with nothing to report is settled as skipped by the claim itself (the other seeded organizations have no stays today).
select ok(not exists (select 1 from claimed c where c.v ->> 'orgId' <> 'bf88f504-051f-4fdc-ab73-4fa12d715817' and c.v ->> 'skip' is null
  and jsonb_array_length(c.v -> 'arrivals') + jsonb_array_length(c.v -> 'departures') + jsonb_array_length(c.v -> 'reminders') + jsonb_array_length(c.v -> 'balances') = 0),
  'an empty digest is never handed out');

select * from finish();
rollback;
