-- SD-1168: exclusivity matrix. Three ways to rent the property: Villa I (13 guests), Villa II (9) and Villa Completa (22 = I + II, SD-212).
-- Every write goes through the RPC the real channel uses:
--   web      create_public_quote (anon) -> create_checkout_booking: a payment hold
--   quote    create_quote (owner) -> create_checkout_booking with the link: a payment hold. create_quote does not look at the calendar,
--            so a refusal here is always the exclusion constraint
--   manual   create_calendar_booking (owner): a confirmed booking
--   block    create_manual_calendar_block (owner)
--   airbnb / booking   cron_begin_ical_sync -> cron_finish_ical_sync: an imported reservation
-- Sections 0 to 7 run with properties.exclusive_occupancy off (SD-212: the sibling villa stays free on purpose); section 8 repeats them with
-- it on (SD-1191: any of the three occupies the whole property).
-- Real parallel transactions are covered by supabase/tests-concurrency; here two offers are open at once and only one is accepted.
-- Ids from supabase/seed.sql: org Saywa bf88f504-..., property 131583b5-... (saywa-lodges, published), owner a3b45db1-...
begin;
select no_plan();

-- Far from the seeded seasons (2027) and inside the public horizon of about two years.
create function pg_temp.d(n integer) returns date language sql stable as $$ select (current_date + 560 + n)::date $$;

create temp table villas(name text primary key, unit_id uuid, guests integer);
insert into villas values
  ('Villa I', 'ee116800-0000-4000-8000-000000000001', 13),
  ('Villa II', 'ee116800-0000-4000-8000-000000000002', 9),
  ('Villa Completa', 'ee116800-0000-4000-8000-000000000003', 22);
create temp table origins(origin text primary key);
insert into origins values ('web'), ('quote'), ('manual'), ('block'), ('airbnb'), ('booking');
create temp table res(k text primary key, v text);
grant select on villas, origins to public;

insert into public.units (id, org_id, property_id, name, kind, max_guests, included_guests)
select unit_id, 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', name, 'entire_place', guests, guests from villas;
insert into public.unit_rates (org_id, property_id, unit_id, season_id, nightly_cents, extra_guest_cents, min_nights)
select 'bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', unit_id, null, 10000, 0, 1 from villas;
insert into public.ical_feeds (org_id, unit_id, channel, import_url)
select 'bf88f504-051f-4fdc-ab73-4fa12d715817', unit_id, c::public.ical_channel, 'https://www.' || c || '.com/calendar/test.ics'
  from villas, unnest(array['airbnb', 'booking']) c;

create function pg_temp.unit(p_villa text) returns uuid language sql stable as $$ select unit_id from villas where name = p_villa $$;
create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end; $$;
create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub":"a3b45db1-7c15-4528-a4ba-be625665fb6d"}', true);
  perform set_config('role', 'authenticated', true);
end; $$;
create function pg_temp.as_table_owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
end; $$;

create function pg_temp.owner_quote(p_villa text, p_from date, p_to date) returns text language plpgsql as $$
declare v_unit uuid := pg_temp.unit(p_villa); v_total integer := 10000 * (p_to - p_from); v_percent integer; v_deposit integer; r jsonb;
begin
  select deposit_percent into v_percent from public.properties where id = '131583b5-785e-4127-81f0-e097163c5654';
  v_deposit := (v_total * v_percent + 50) / 100;
  perform pg_temp.as_owner();
  r := public.create_quote('bf88f504-051f-4fdc-ab73-4fa12d715817', v_unit, p_from, p_to, 2, v_total, v_deposit,
    jsonb_build_object('accommodationCents', v_total, 'feesCents', 0, 'totalCents', v_total, 'depositPercent', v_percent,
      'depositCents', v_deposit, 'balanceCents', v_total - v_deposit, 'nights', '[]'::jsonb, 'fees', '[]'::jsonb));
  perform pg_temp.as_table_owner();
  return r ->> 'token';
end; $$;
create function pg_temp.checkout(p_token text) returns text language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_anon();
  r := public.create_checkout_booking(p_token, 'Guest', 'guest-1168@example.test', null, 'es', false, null);
  perform pg_temp.as_table_owner();
  return r ->> 'booking_id';
exception when exclusion_violation then return 'REFUSED'; -- the rollback of this block also restores the role
end; $$;
create function pg_temp.sync(p_villa text, p_channel text, p_events jsonb) returns uuid language plpgsql as $$
declare v_feed uuid; v_token uuid;
begin
  select id into strict v_feed from public.ical_feeds where unit_id = pg_temp.unit(p_villa) and channel = p_channel::public.ical_channel;
  v_token := (public.cron_begin_ical_sync(v_feed) ->> 'token')::uuid;
  if not public.cron_finish_ical_sync(v_feed, v_token, p_events, null) then raise exception 'sync did not finish'; end if;
  return v_feed;
end; $$;
create function pg_temp.event(p_uid text, p_from date, p_to date) returns jsonb language sql immutable as $$
  select jsonb_build_object('uid', md5(p_uid) || md5(p_uid), 'start', p_from::text, 'end', p_to::text)
$$;
-- A new reservation in a channel: its calendar is a full snapshot, so the ones already imported are sent again next to it.
create function pg_temp.snapshot_with(p_villa text, p_channel text, p_from date, p_to date) returns jsonb language sql stable as $$
  select jsonb_build_array(pg_temp.event(p_from || '/' || p_to, p_from, p_to)) || coalesce((
    select jsonb_agg(jsonb_build_object('uid', b.external_uid, 'start', lower(b.period)::text, 'end', upper(b.period)::text))
      from public.calendar_blocks b join public.ical_feeds f on f.id = b.feed_id
     where f.unit_id = pg_temp.unit(p_villa) and f.channel = p_channel::public.ical_channel), '[]'::jsonb)
$$;

-- Tries to occupy a villa. Returns the booking/block/feed id, or 'REFUSED' when the dates are taken. Anything else is a real error and
-- aborts the file, so a broken fixture can never look like a correct refusal.
create function pg_temp.occupy(p_origin text, p_villa text, p_from date, p_to date) returns text language plpgsql as $$
declare v_unit uuid := pg_temp.unit(p_villa); r jsonb; v_id text;
begin
  if p_origin = 'web' then
    perform pg_temp.as_anon();
    r := public.create_public_quote('saywa-lodges', v_unit, p_from, p_to, 2);
    perform pg_temp.as_table_owner();
    if r ->> 'error' = 'DATES_UNAVAILABLE' then return 'REFUSED'; end if;
    if r ->> 'token' is null then raise exception 'unexpected quote answer %', r; end if;
    return pg_temp.checkout(r ->> 'token');
  elsif p_origin = 'quote' then
    return pg_temp.checkout(pg_temp.owner_quote(p_villa, p_from, p_to));
  elsif p_origin in ('airbnb', 'booking') then
    v_id := pg_temp.sync(p_villa, p_origin, pg_temp.snapshot_with(p_villa, p_origin, p_from, p_to));
    if exists (select 1 from public.calendar_blocks where feed_id = v_id::uuid and period = daterange(p_from, p_to)) then return v_id; end if;
    if exists (select 1 from public.sync_conflicts where feed_id = v_id::uuid and period = daterange(p_from, p_to)) then return 'REFUSED'; end if;
    raise exception 'the event was neither imported nor reported as a conflict';
  end if;
  begin
    perform pg_temp.as_owner();
    if p_origin = 'manual' then
      r := public.create_calendar_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', v_unit, p_from, p_to, 2);
      if r ->> 'booking_id' is null then raise exception 'unexpected booking answer %', r; end if;
      v_id := r ->> 'booking_id';
    elsif p_origin = 'block' then
      v_id := public.create_manual_calendar_block('bf88f504-051f-4fdc-ab73-4fa12d715817', v_unit, p_from, p_to, null);
    else raise exception 'unknown origin %', p_origin;
    end if;
    perform pg_temp.as_table_owner();
    return v_id;
  exception when exclusion_violation then return 'REFUSED';
  end;
end; $$;

-- The way each origin gives its dates back.
create function pg_temp.release(p_origin text, p_villa text, p_id text) returns void language plpgsql as $$
begin
  if p_origin in ('airbnb', 'booking') then perform pg_temp.sync(p_villa, p_origin, '[]'); return; end if;
  perform pg_temp.as_owner();
  if p_origin = 'block' then perform public.delete_manual_calendar_block('bf88f504-051f-4fdc-ab73-4fa12d715817', p_id::uuid);
  else perform public.cancel_booking('bf88f504-051f-4fdc-ab73-4fa12d715817', p_id::uuid, 'test'); end if;
  perform pg_temp.as_table_owner();
end; $$;

-- Would this be accepted right now? Always undone, so probes never affect each other.
create function pg_temp.probe(p_origin text, p_villa text, p_from date, p_to date) returns text language plpgsql as $$
declare r text;
begin
  begin
    r := case when pg_temp.occupy(p_origin, p_villa, p_from, p_to) = 'REFUSED' then 'refused' else 'accepted' end;
    raise exception 'undo' using errcode = 'ZZ168';
  exception when sqlstate 'ZZ168' then null;
  end;
  return r;
end; $$;
-- Origins whose attempt on p_villa does NOT end in p_expected ('' = all as expected).
create function pg_temp.wrong(p_villa text, p_from date, p_to date, p_expected text) returns text language sql as $$
  select coalesce(string_agg(origin, ',' order by origin), '') from origins where pg_temp.probe(origin, p_villa, p_from, p_to) <> p_expected
$$;
-- Occupies p_first [10,14), tries p_second [13,16) (one shared night) from every origin, and undoes everything.
create function pg_temp.not_refused(p_origin text, p_first text, p_second text, p_expected text default 'refused') returns text language plpgsql as $$
declare r text;
begin
  begin
    if pg_temp.occupy(p_origin, p_first, pg_temp.d(10), pg_temp.d(14)) = 'REFUSED' then raise exception 'the first stay was refused'; end if;
    r := pg_temp.wrong(p_second, pg_temp.d(13), pg_temp.d(16), p_expected);
    raise exception 'undo' using errcode = 'ZZ169';
  exception when sqlstate 'ZZ169' then null;
  end;
  return r;
end; $$;

select lives_ok($$select pg_temp.as_owner(), public.set_unit_components('bf88f504-051f-4fdc-ab73-4fa12d715817', pg_temp.unit('Villa Completa'),
  array[pg_temp.unit('Villa I'), pg_temp.unit('Villa II')]), pg_temp.as_table_owner()$$, 'Villa Completa is made of Villa I and Villa II');

create function pg_temp.exclusive(p_on boolean) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_owner();
  r := public.set_exclusive_occupancy('bf88f504-051f-4fdc-ab73-4fa12d715817', '131583b5-785e-4127-81f0-e097163c5654', p_on);
  perform pg_temp.as_table_owner();
  return r;
end; $$;

-- ─── 0. Control: with an empty calendar every origin can take every villa ────
select is(pg_temp.wrong(name, pg_temp.d(10), pg_temp.d(14), 'accepted'), '', 'free calendar: every origin can take ' || name) from villas order by name;

-- ─── 1. Matrix: 6 origins x 3 villas, each tried from the 6 origins ──────────
select is(pg_temp.not_refused(o.origin, a.name, b.name), '', o.origin || ' on ' || a.name || ' blocks ' || b.name || ' from every origin')
  from origins o, villas a, villas b
 where a.name = b.name or 'Villa Completa' in (a.name, b.name)
 order by o.origin, a.name, b.name;

select is(pg_temp.not_refused(o.origin, a.name, b.name, 'accepted'), '', 'mode off: ' || o.origin || ' on ' || a.name || ' leaves its sibling ' || b.name || ' free from every origin')
  from origins o, villas a, villas b
 where a.name <> b.name and 'Villa Completa' not in (a.name, b.name)
 order by o.origin, a.name;

-- ─── 2. Same-day turnover: check-out and check-in on one date, both sides ────
create function pg_temp.turnover(p_origin text, p_first text) returns text language plpgsql as $$
declare r text;
begin
  begin
    if pg_temp.occupy(p_origin, p_first, pg_temp.d(10), pg_temp.d(14)) = 'REFUSED' then raise exception 'the first stay was refused'; end if;
    select string_agg(x, '') into r from villas v, lateral (values
      (pg_temp.wrong(v.name, pg_temp.d(14), pg_temp.d(16), 'accepted')), (pg_temp.wrong(v.name, pg_temp.d(8), pg_temp.d(10), 'accepted'))) t(x);
    raise exception 'undo' using errcode = 'ZZ169';
  exception when sqlstate 'ZZ169' then null;
  end;
  return r;
end; $$;
select is(pg_temp.turnover(o.origin, v.name), '', o.origin || ' on ' || v.name || ': any villa can start on its check-out day or end on its check-in day')
  from origins o, villas v order by o.origin, v.name;

-- ─── 3. Cancelling gives the three villas back, with no shadow left behind ───
create function pg_temp.cancelled(p_origin text, p_villa text) returns text language plpgsql as $$
declare v_id text; r text;
begin
  begin
    v_id := pg_temp.occupy(p_origin, p_villa, pg_temp.d(10), pg_temp.d(14));
    if v_id = 'REFUSED' then raise exception 'the first stay was refused'; end if;
    perform pg_temp.release(p_origin, p_villa, v_id);
    select string_agg(pg_temp.wrong(v.name, pg_temp.d(10), pg_temp.d(14), 'accepted'), '')
      || (select count(*) from public.calendar_blocks b join villas x using (unit_id) where b.period && daterange(pg_temp.d(10), pg_temp.d(14))) into r from villas v;
    raise exception 'undo' using errcode = 'ZZ169';
  exception when sqlstate 'ZZ169' then null;
  end;
  return r;
end; $$;
select is(pg_temp.cancelled(o.origin, v.name), '0', o.origin || ' cancelled on ' || v.name || ': the three villas are free again, 0 rows left')
  from origins o, villas v order by o.origin, v.name;

-- ─── 4. A payment hold that lapses stops blocking the related villas ─────────
insert into res select 'hold', pg_temp.occupy('web', 'Villa I', pg_temp.d(20), pg_temp.d(23));
select is(pg_temp.probe('quote', 'Villa Completa', pg_temp.d(20), pg_temp.d(23)), 'refused', 'a live hold on Villa I refuses Villa Completa');
update public.bookings set expires_at = now() - interval '1 minute' where id = (select v::uuid from res where k = 'hold');
select is(pg_temp.probe('quote', 'Villa Completa', pg_temp.d(20), pg_temp.d(23)), 'accepted', 'once it lapses, Villa Completa can be booked');
select is(pg_temp.probe('manual', 'Villa Completa', pg_temp.d(20), pg_temp.d(23)), 'accepted', 'also by the owner');

-- ─── 5. Changing dates ───────────────────────────────────────────────────────
-- A booking's dates are immutable (ADR 0020): moving it is cancelling and booking again.
insert into res select 'moved', pg_temp.occupy('manual', 'Villa Completa', pg_temp.d(30), pg_temp.d(33));
select throws_ok($$update public.bookings set check_in = check_in + 5, check_out = check_out + 5 where id = (select v::uuid from res where k = 'moved')$$,
  '55000', 'booking terms are immutable', 'a booking cannot be moved in place');
select pg_temp.release('manual', 'Villa Completa', (select v from res where k = 'moved'));
select isnt(pg_temp.occupy('manual', 'Villa Completa', pg_temp.d(35), pg_temp.d(38)), 'REFUSED', 'it is cancelled and booked again on the new dates');
select is(pg_temp.wrong(name, pg_temp.d(30), pg_temp.d(33), 'accepted'), '', 'moved booking: the old dates of ' || name || ' are free') from villas order by name;
select is(pg_temp.wrong(name, pg_temp.d(35), pg_temp.d(38), 'refused'), '', 'moved booking: the new dates of ' || name || ' are taken') from villas order by name;

-- The channel moves the stay: same event, other dates.
select lives_ok($$select pg_temp.sync('Villa I', 'airbnb', jsonb_build_array(pg_temp.event('stay', pg_temp.d(40), pg_temp.d(43))))$$, 'Airbnb imports a stay on Villa I');
select is(pg_temp.wrong('Villa Completa', pg_temp.d(40), pg_temp.d(43), 'refused'), '', 'and Villa Completa is taken');
select lives_ok($$select pg_temp.sync('Villa I', 'airbnb', jsonb_build_array(pg_temp.event('stay', pg_temp.d(45), pg_temp.d(48))))$$, 'later the same stay comes with other dates');
select is(pg_temp.wrong('Villa Completa', pg_temp.d(40), pg_temp.d(43), 'accepted'), '', 'moved in Airbnb: the old dates of Villa Completa are free');
select is(pg_temp.wrong('Villa Completa', pg_temp.d(45), pg_temp.d(48), 'refused'), '', 'moved in Airbnb: the new dates of Villa Completa are taken');

-- ─── 6. Two offers open at the same time: only one wins ──────────────────────
create function pg_temp.race(p_first text, p_second text) returns text language plpgsql as $$
declare a text; b text; r text;
begin
  begin
    a := pg_temp.owner_quote(p_first, pg_temp.d(60), pg_temp.d(63));
    b := pg_temp.owner_quote(p_second, pg_temp.d(61), pg_temp.d(64)); -- issued before anybody books: both guests saw free dates
    r := case when pg_temp.checkout(a) = 'REFUSED' then 'refused' else 'won' end || '/' || case when pg_temp.checkout(b) = 'REFUSED' then 'refused' else 'won' end;
    raise exception 'undo' using errcode = 'ZZ169';
  exception when sqlstate 'ZZ169' then null;
  end;
  return r;
end; $$;
select is(pg_temp.race(a.name, b.name), 'won/refused', 'open offers for ' || a.name || ' and ' || b.name || ': the first to confirm wins, the other is refused')
  from villas a, villas b where a.name = b.name or 'Villa Completa' in (a.name, b.name) order by a.name, b.name;
select is(pg_temp.race(a.name, b.name), 'won/won', 'mode off: open offers for the siblings ' || a.name || ' and ' || b.name || ' are both accepted')
  from villas a, villas b where a.name <> b.name and 'Villa Completa' not in (a.name, b.name) order by a.name;

-- ─── 7. The way out: what each villa's export link tells the channels ────────
-- Villas (by name) whose export for the channel includes the stay, after occupying p_villa from p_origin.
create function pg_temp.exported(p_origin text, p_villa text, p_channel text) returns text language plpgsql as $$
declare r text;
begin
  begin
    if pg_temp.occupy(p_origin, p_villa, pg_temp.d(70), pg_temp.d(73)) = 'REFUSED' then raise exception 'the first stay was refused'; end if;
    select string_agg(v.name, ', ' order by v.name) into r from villas v join public.ical_feeds f on f.unit_id = v.unit_id and f.channel = p_channel::public.ical_channel
     where exists (select 1 from jsonb_array_elements(public.get_ical_export(f.export_token) -> 'blocks') b
       where (b ->> 'starts')::date = pg_temp.d(70) and (b ->> 'ends')::date = pg_temp.d(73));
    raise exception 'undo' using errcode = 'ZZ169';
  exception when sqlstate 'ZZ169' then null;
  end;
  return r;
end; $$;
select is(pg_temp.exported(o.origin, 'Villa Completa', 'booking'), 'Villa Completa, Villa I, Villa II', o.origin || ' on Villa Completa closes the three Booking listings')
  from origins o where o.origin <> 'booking' order by o.origin;
select is(pg_temp.exported('booking', 'Villa Completa', 'booking'), 'Villa I, Villa II', 'a Booking stay on Villa Completa closes the other two there (its own is not echoed back)');
select is(pg_temp.exported('airbnb', 'Villa Completa', 'airbnb'), 'Villa I, Villa II', 'an Airbnb stay on Villa Completa closes the other two there (its own is not echoed back)');
select is(pg_temp.exported('manual', 'Villa I', 'airbnb'), 'Villa Completa, Villa I', 'a booking on Villa I closes Villa I and Villa Completa on Airbnb');
select is(pg_temp.exported('booking', 'Villa II', 'airbnb'), 'Villa Completa, Villa II', 'a Booking stay on Villa II closes Villa II and Villa Completa on Airbnb');

-- ─── 8. Exclusive property (SD-1191): any villa occupies the other two ───────
-- The stays left by sections 4 and 5 are still there: the mode is switched on over a calendar in use.
-- A lapsed hold nobody released yet, on the same nights as a stay of the sibling, does not count as a conflict.
insert into res select 'lapsed', pg_temp.occupy('web', 'Villa II', pg_temp.d(90), pg_temp.d(92));
select isnt(pg_temp.occupy('manual', 'Villa I', pg_temp.d(90), pg_temp.d(92)), 'REFUSED', 'a stay on Villa I next to a hold on Villa II');
select is(pg_temp.exclusive(true) ->> 'total', '1', 'a live hold is a conflict');
update public.bookings set expires_at = now() - interval '1 minute' where id = (select v::uuid from res where k = 'lapsed');
select is(pg_temp.exclusive(true), '{"ok": true, "enabled": true}'::jsonb, 'once it lapses, the owner switches the exclusive mode on');
select is(pg_temp.not_refused(o.origin, a.name, b.name), '', 'exclusive: ' || o.origin || ' on ' || a.name || ' blocks ' || b.name || ' from every origin')
  from origins o, villas a, villas b order by o.origin, a.name, b.name;
select is(pg_temp.turnover(o.origin, v.name), '', 'exclusive: ' || o.origin || ' on ' || v.name || ' allows same-day turnover in any villa')
  from origins o, villas v order by o.origin, v.name;
select is(pg_temp.cancelled(o.origin, v.name), '0', 'exclusive: ' || o.origin || ' cancelled on ' || v.name || ' frees the three villas, 0 rows left')
  from origins o, villas v order by o.origin, v.name;
select is(pg_temp.race(a.name, b.name), 'won/refused', 'exclusive: open offers for ' || a.name || ' and ' || b.name || ': only one wins')
  from villas a, villas b order by a.name, b.name;
select is(pg_temp.exported(o.origin, v.name, case o.origin when 'airbnb' then 'booking' else 'airbnb' end), 'Villa Completa, Villa I, Villa II',
  'exclusive: ' || o.origin || ' on ' || v.name || ' closes the three listings of the other channel') from origins o, villas v order by o.origin, v.name;
insert into res select 'hold2', pg_temp.occupy('web', 'Villa I', pg_temp.d(80), pg_temp.d(83));
select is(pg_temp.wrong('Villa II', pg_temp.d(80), pg_temp.d(83), 'refused'), '', 'exclusive: a live hold on Villa I refuses Villa II');
update public.bookings set expires_at = now() - interval '1 minute' where id = (select v::uuid from res where k = 'hold2');
select is(pg_temp.probe('quote', 'Villa II', pg_temp.d(80), pg_temp.d(83)), 'accepted', 'exclusive: once it lapses, Villa II can be booked');
select is(pg_temp.probe('manual', 'Villa II', pg_temp.d(80), pg_temp.d(83)), 'accepted', 'also by the owner');

select is(pg_temp.exclusive(false), '{"ok": true, "enabled": false}'::jsonb, 'the owner switches it off');
select is(pg_temp.not_refused(o.origin, 'Villa I', 'Villa II', 'accepted'), '', 'off again: ' || o.origin || ' on Villa I leaves Villa II free') from origins o order by o.origin;
select is(pg_temp.not_refused(o.origin, 'Villa I', 'Villa Completa'), '', 'off again: ' || o.origin || ' on Villa I still blocks Villa Completa') from origins o order by o.origin;

select * from finish();
rollback;
