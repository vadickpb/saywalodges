-- SD-1192: follow-up of SD-1191 (exclusive rental). Nothing changes for properties with exclusive_occupancy off.
--  1. Echo after a cancellation. A web sale on A closes B on Airbnb, which returns it as "Not available" of B. Once the sale is cancelled,
--     that late event is no longer covered, is stored on B and its shadows closed A and C on Airbnb again, which returned them in turn. The
--     shadow of an unnamed Airbnb "Not available" is no longer exported to Airbnb, so nothing new is closed there and each listing
--     opens the next time Airbnb reads us. Other channels still get it: it may be a real closure. The price: dates closed by hand on Airbnb no
--     longer close the other listings there; for that, write the guest's name or block them here (Ajustes says so).
--     So whatever IS exported to Airbnb must win over such a mirror, on its own unit too: a reservation of any channel, an event with a guest
--     name and a manual block take its nights in the same transaction, and the mirror keeps the others.
--     A reservation that cannot be stored because something else holds part of its dates is a conflict: while it lasts, the mirrors under it are
--     exported to Airbnb as well (sync_conflicts.ical_blocked tells it apart from the "Blocked" of another channel, maybe our own echo).
--  2. The piece that carries the plain uid is always there (the panel, the notes and the reminders hang from it).
--  3. A "Not available" with a note or a reminder whose nights are all covered by others is kept as an informational row: ical, is_echo = true and
--     derived_from null. It holds no date (the exclusion constraint ignores echoes), has no shadows and is not exported.
--  4. The second piece ('<uid>#<date>') of a split reservation is not another stay in the daily digest nor in the rentals to complete.
-- Rollback: delete from public.calendar_blocks where is_echo and derived_from is null; alter table
-- public.sync_conflicts drop column ical_blocked (after restoring the functions); restore calendar_blocks_derived_check and
-- private.sync_block_shadows, private.unit_exclusive_shadows, private.resync_property_shadows, private.place_ical_block and
-- private.finish_ical_sync_core from 20261228191002_exclusive_occupancy.sql (the check from 20261108120000_combined_units.sql);
-- public.get_ical_export from 20261028160000_ical_feeds.sql; public.cron_claim_owner_digest, public.list_ical_rentals_to_complete and
-- public.create_manual_calendar_block from
-- 20261228184540_stay_kinds.sql.
begin;

alter table public.calendar_blocks drop constraint calendar_blocks_derived_check;
alter table public.calendar_blocks add constraint calendar_blocks_derived_check check (
  (derived_from is null and (not is_echo or (source = 'ical' and ical_blocked)))
  or (derived_from is not null and source = 'manual' and derived_from <> id));

alter table public.sync_conflicts add column ical_blocked boolean not null default false;
comment on column public.sync_conflicts.ical_blocked is
  'SD-1192: the event is a "Blocked" of a channel other than Airbnb without a guest name; it may be the echo of our own export.';

-- An informational row has no shadows.
create or replace function private.sync_block_shadows(p_block_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.calendar_blocks%rowtype;
  v_name text;
begin
  select * into b from public.calendar_blocks where id = p_block_id and derived_from is null and not is_echo;
  if not found then return; end if;
  select u.name into v_name from public.units u where u.id = b.unit_id;
  delete from public.calendar_blocks where derived_from = b.id;
  insert into public.calendar_blocks (org_id, property_id, unit_id, period, source, note, derived_from, is_echo)
  select b.org_id, b.property_id, r.unit_id, b.period, 'manual',
         left('Ocupada por «' || coalesce(v_name, '?') || '»', 500), b.id, r.is_echo
    from private.related_units(b.unit_id, upper(b.period) > (now() at time zone 'America/Lima')::date) r;
end;
$$;

create or replace function private.unit_exclusive_shadows()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_exclusive boolean;
begin
  -- FOR SHARE: waits for a set_exclusive_occupancy in flight, and makes it wait for us, so neither misses the other.
  select p.exclusive_occupancy into v_exclusive from public.properties p where p.id = new.property_id for share;
  if not coalesce(v_exclusive, false) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('combined:' || new.property_id::text, 0));
  insert into public.calendar_blocks (org_id, property_id, unit_id, period, source, note, derived_from, is_echo)
  select b.org_id, b.property_id, new.id, b.period, 'manual', left('Ocupada por «' || u.name || '»', 500), b.id, false
    from public.calendar_blocks b join public.units u on u.id = b.unit_id
   where b.property_id = new.property_id and b.unit_id <> new.id and b.derived_from is null and not b.is_echo
     and upper(b.period) > (now() at time zone 'America/Lima')::date;
  return null;
end;
$$;

-- Switching the mode off also drops the informational rows: without it the next sync stores those events normally.
create or replace function private.resync_property_shadows(p_property_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_block uuid;
begin
  delete from public.calendar_blocks where property_id = p_property_id and derived_from is not null;
  delete from public.calendar_blocks b where b.property_id = p_property_id and b.is_echo
    and not exists (select 1 from public.properties p where p.id = p_property_id and p.exclusive_occupancy);
  for v_block in select b.id from public.calendar_blocks b where b.property_id = p_property_id and b.derived_from is null order by b.period, b.id loop
    perform private.sync_block_shadows(v_block);
  end loop;
end;
$$;

-- Exclusive properties only: stores one imported event on the nights of p_nights that no other real block of the property covers. The first
-- piece keeps the event's uid and the others add '#<first night>', so the next sync finds and replaces them all. With no free night, a
-- "Not available" on which the owner wrote a note or a reminder stays as an informational row. Nothing is written when the rows are
-- already right. The caller holds the property's advisory lock, so the free nights cannot be taken in between.
create or replace function private.place_ical_block(p_feed_id uuid, p_uid text, p_nights datemultirange, p_blocked boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_unit uuid; v_property uuid; v_free datemultirange; v_echo boolean;
begin
  select fd.org_id, fd.unit_id, u.property_id into strict v_org, v_unit, v_property
    from public.ical_feeds fd join public.units u on u.id = fd.unit_id where fd.id = p_feed_id;
  select p_nights - coalesce(range_agg(b.period), '{}'::datemultirange) into v_free from public.calendar_blocks b
   where b.property_id = v_property and b.derived_from is null and not b.is_echo and b.period && p_nights
     and not (b.feed_id is not distinct from p_feed_id and split_part(b.external_uid, '#', 1) = p_uid);
  v_echo := isempty(v_free) and p_blocked and exists (select 1 from public.stay_details sd
    where sd.feed_id = p_feed_id and sd.external_uid = p_uid
      and (nullif(btrim(sd.note), '') is not null or sd.remind_on is not null));
  if v_echo then v_free := datemultirange(range_merge(p_nights)); end if;
  if v_free = (select coalesce(range_agg(b.period), '{}'::datemultirange) from public.calendar_blocks b
                where b.feed_id = p_feed_id and split_part(b.external_uid, '#', 1) = p_uid)
     and exists (select 1 from public.calendar_blocks b where b.feed_id = p_feed_id and b.external_uid = p_uid)
     and not exists (select 1 from public.calendar_blocks b
                      where b.feed_id = p_feed_id and split_part(b.external_uid, '#', 1) = p_uid
                        and (b.ical_blocked <> p_blocked or b.is_echo <> v_echo)) then
    return;
  end if;
  delete from public.calendar_blocks b where b.feed_id = p_feed_id and split_part(b.external_uid, '#', 1) = p_uid;
  insert into public.calendar_blocks(org_id, property_id, unit_id, period, source, feed_id, external_uid, ical_blocked, is_echo)
  select v_org, v_property, v_unit, r.piece, 'ical', p_feed_id,
         p_uid || case when row_number() over (order by r.piece) = 1 then '' else '#' || lower(r.piece) end, p_blocked, v_echo
    from unnest(v_free) r(piece);
end;
$$;

-- Body of 20261228191002_exclusive_occupancy.sql; new, and only with the mode on: informational rows never collide (an event that gets a
-- guest name tries to become a stay; if it cannot, it is a conflict and the row stays), and every event that is not a mirror displaces the mirrors of
-- Airbnb, also on its own unit. Except an unnamed "Blocked" of another channel: it may be the echo of our own export and would close Airbnb again.
create or replace function private.finish_ical_sync_core(p_org_id uuid, p_feed_id uuid, p_token uuid, p_events jsonb, p_error text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare f public.ical_feeds%rowtype; e jsonb; s date; d date; prop uuid; sources public.calendar_block_source[];
  v_channel text; v_related uuid[]; v_colliding uuid[];
  v_exclusive boolean := false; v_mirrors text[] := '{}'; v_failed text[] := '{}'; v_old jsonb; v_trimmed jsonb; kept record;
  v_foreign_block boolean;
begin
  if p_error is null then
    -- Wait for a mode change in flight, then take the locks in the order of the header. FOR SHARE: other syncs do not wait here.
    select p.id, p.exclusive_occupancy into prop, v_exclusive
      from public.ical_feeds fd join public.units u on u.id = fd.unit_id join public.properties p on p.id = u.property_id
     where fd.id = p_feed_id and fd.org_id = p_org_id for share of p;
    v_exclusive := coalesce(v_exclusive, false);
    if v_exclusive then
      perform pg_advisory_xact_lock(hashtextextended('combined:' || prop::text, 0));
    end if;
  end if;
  select * into f from public.ical_feeds where id = p_feed_id and org_id = p_org_id for update;
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_token is null or f.sync_token is distinct from p_token then return false; end if;
  if p_error is not null then
    if p_error not in ('URL', 'NETWORK', 'SIZE', 'FORMAT') then raise exception 'invalid error' using errcode = '22023'; end if;
    update public.ical_feeds set last_error = p_error, failing_since = coalesce(failing_since, clock_timestamp()),
      sync_token = null, sync_started_at = null where id = f.id;
    return true;
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then raise exception 'invalid events' using errcode = '22023'; end if;
  if jsonb_array_length(p_events) > 2000 then raise exception 'too many events' using errcode = '22023'; end if;
  for e in select value from jsonb_array_elements(p_events) loop
    if jsonb_typeof(e) <> 'object' or not (e ?& array['uid', 'start', 'end'])
      or exists (select 1 from jsonb_object_keys(e) k where k not in ('uid', 'start', 'end', 'code', 'last4', 'blocked'))
      or (e ? 'blocked' and e->'blocked' is distinct from 'true'::jsonb)
      or coalesce(e->>'uid', '') !~ '^[a-f0-9]{64}$'
      or coalesce(e->>'start', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or coalesce(e->>'end', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or (e ? 'code' and coalesce(e->>'code', '') !~ '^[A-Z0-9]{6,20}$')
      or (e ? 'last4' and coalesce(e->>'last4', '') !~ '^[0-9]{4}$') then
      raise exception 'invalid event' using errcode = '22023';
    end if;
    s := (e->>'start')::date; d := (e->>'end')::date;
    if d <= s then raise exception 'invalid period' using errcode = '22023'; end if;
  end loop;
  if (select count(*) <> count(distinct value->>'uid') from jsonb_array_elements(p_events)) then
    raise exception 'duplicate uid' using errcode = '22023';
  end if;
  select property_id into strict prop from public.units where id = f.unit_id and org_id = f.org_id;
  v_channel := f.channel;
  select coalesce(array_agg(r.unit_id), '{}'::uuid[]) into v_related from private.related_units(f.unit_id) r;
  if v_exclusive then
    if v_channel = 'airbnb' then
      select coalesce(array_agg(j->>'uid'), '{}') into v_mirrors from jsonb_array_elements(p_events) j
       where j->'blocked' = 'true'::jsonb and not exists (select 1 from public.stay_details sd
         where sd.feed_id = f.id and sd.external_uid = j->>'uid' and nullif(btrim(sd.guest_name), '') is not null);
    end if;
    select jsonb_agg(o) into v_old from (
      select split_part(b.external_uid, '#', 1) as uid, range_agg(b.period)::text as nights, bool_and(b.ical_blocked) as blocked
        from public.calendar_blocks b where b.feed_id = f.id group by 1) o;
  end if;
  delete from public.calendar_blocks b where b.feed_id = f.id and not exists (
    select 1 from jsonb_array_elements(p_events) j where j->>'uid' = split_part(b.external_uid, '#', 1)
      and case when j->>'uid' = any(v_mirrors) then b.period <@ daterange((j->>'start')::date, (j->>'end')::date, '[)')
          else not b.is_echo and b.external_uid = j->>'uid' and b.period = daterange((j->>'start')::date, (j->>'end')::date, '[)') end);
  -- A reservation that left the feed (cancelled) takes its guest details with it. Not on an empty snapshot (see the header).
  if jsonb_array_length(p_events) > 0 then
    delete from public.stay_details sd where sd.feed_id = f.id and not exists (
      select 1 from jsonb_array_elements(p_events) j where j->>'uid' = sd.external_uid);
  end if;
  delete from public.sync_conflicts where feed_id = f.id;
  for e in select value from jsonb_array_elements(p_events) order by (value->>'uid' = any(v_mirrors)), value->>'uid' loop
    s := (e->>'start')::date; d := (e->>'end')::date;
    if e->>'uid' = any(v_mirrors) then
      perform private.place_ical_block(f.id, e->>'uid', datemultirange(daterange(s,d,'[)')), true);
      continue;
    end if;
    v_foreign_block := v_exclusive and v_channel <> 'airbnb' and coalesce((e->>'blocked')::boolean, false) and not exists (
      select 1 from public.stay_details sd where sd.feed_id = f.id and sd.external_uid = e->>'uid' and nullif(btrim(sd.guest_name), '') is not null);
    -- A mirror is redundant only when related Airbnb blocks cover EVERY night through their shadows.
    if not v_exclusive and v_channel = 'airbnb' and e->'blocked' = 'true'::jsonb and cardinality(v_related) > 0
       and not exists (
         select 1 from generate_series(s::timestamp, (d - 1)::timestamp, interval '1 day') n(night)
         where not exists (
           select 1 from public.calendar_blocks shadow
           join public.calendar_blocks real on real.id = shadow.derived_from
           join public.ical_feeds feed on feed.id = real.feed_id
           where shadow.unit_id = f.unit_id and shadow.period @> n.night::date
             and real.derived_from is null and real.unit_id = any(v_related)
             and real.source = 'ical' and feed.channel = 'airbnb'
         )) then
      delete from public.calendar_blocks where feed_id = f.id and external_uid = e->>'uid';
      continue;
    end if;
    begin
      begin
        insert into public.calendar_blocks(org_id, property_id, unit_id, period, source, feed_id, external_uid, ical_blocked)
        values (f.org_id, prop, f.unit_id, daterange(s,d,'[)'), 'ical', f.id, e->>'uid', coalesce((e->>'blocked')::boolean, false))
        on conflict (feed_id, external_uid) where feed_id is not null do update set
          period = excluded.period, ical_blocked = excluded.ical_blocked;
      exception when exclusion_violation then
        if (v_channel <> 'airbnb' or coalesce((e->>'blocked')::boolean, false)) and not v_exclusive then raise; end if;
        if v_foreign_block then raise; end if;
        -- Include roots of colliding shadows: a parent's insert can fail on a child's DOWN shadow.
        select array_agg(distinct coalesce(b.derived_from, b.id)) into v_colliding
        from public.calendar_blocks b
        where (b.unit_id = f.unit_id or b.unit_id = any(v_related)) and b.period && daterange(s,d,'[)')
          and not (b.is_echo and b.derived_from is null);
        if coalesce(cardinality(v_colliding), 0) = 0 or exists (
          select 1 from public.calendar_blocks b left join public.ical_feeds feed on feed.id = b.feed_id
          where b.id = any(v_colliding) and not coalesce(
            b.derived_from is null and b.source = 'ical' and b.ical_blocked and feed.channel = 'airbnb'
            and ((b.feed_id <> f.id and (v_exclusive or feed.unit_id = any(v_related)))
              or (b.feed_id = f.id and split_part(b.external_uid, '#', 1) = any(v_mirrors)))
            and not (v_exclusive and exists (select 1 from public.stay_details sd where sd.feed_id = b.feed_id
              and sd.external_uid = split_part(b.external_uid, '#', 1) and nullif(btrim(sd.guest_name), '') is not null)), false)
        ) then raise; end if;
        v_trimmed := null;
        if v_exclusive then
          select jsonb_agg(o) into v_trimmed from (
            select b.feed_id, split_part(b.external_uid, '#', 1) as uid, range_agg(b.period)::text as nights
              from public.calendar_blocks b
             where b.feed_id <> f.id and (b.feed_id, split_part(b.external_uid, '#', 1)) in (
               select c.feed_id, split_part(c.external_uid, '#', 1) from public.calendar_blocks c where c.id = any(v_colliding))
             group by 1, 2) o;
        end if;
        -- One retry only. If it fails, the enclosing exception rolls these deletes back as well.
        delete from public.calendar_blocks where id = any(v_colliding);
        insert into public.calendar_blocks(org_id, property_id, unit_id, period, source, feed_id, external_uid, ical_blocked)
        values (f.org_id, prop, f.unit_id, daterange(s,d,'[)'), 'ical', f.id, e->>'uid', coalesce((e->>'blocked')::boolean, false))
        on conflict (feed_id, external_uid) where feed_id is not null do update set
          period = excluded.period, ical_blocked = excluded.ical_blocked;
        for kept in select * from jsonb_to_recordset(coalesce(v_trimmed, '[]')) as t(feed_id uuid, uid text, nights text) loop
          perform private.place_ical_block(kept.feed_id, kept.uid, kept.nights::datemultirange, true);
        end loop;
      end;
      -- Only the two values the feed provides; whatever the owner typed is never overwritten.
      if e ? 'code' or e ? 'last4' then
        insert into public.stay_details(org_id, feed_id, external_uid, ref_code, phone_last4)
        values (f.org_id, f.id, e->>'uid', e->>'code', e->>'last4')
        on conflict (feed_id, external_uid) where feed_id is not null do update set
          ref_code = coalesce(excluded.ref_code, public.stay_details.ref_code),
          phone_last4 = coalesce(excluded.phone_last4, public.stay_details.phone_last4);
      end if;
    exception when exclusion_violation then
      select coalesce(array_agg(distinct coalesce(origin.source, b.source)), '{}'::public.calendar_block_source[]) into sources
        from public.calendar_blocks b
        left join public.calendar_blocks origin on origin.id = b.derived_from and v_exclusive
        where b.unit_id = f.unit_id and b.period && daterange(s,d,'[)') and not (b.is_echo and b.derived_from is null);
      insert into public.sync_conflicts(org_id, feed_id, external_uid, period, blocking_sources, ical_blocked)
      values (f.org_id, f.id, e->>'uid', daterange(s,d,'[)'), sources, v_foreign_block);
      v_failed := v_failed || (e->>'uid');
    end;
  end loop;
  if v_exclusive then
    for kept in select * from jsonb_to_recordset(coalesce(v_old, '[]')) as t(uid text, nights text, blocked boolean) where t.uid = any(v_failed) loop
      perform private.place_ical_block(f.id, kept.uid, kept.nights::datemultirange, kept.blocked);
    end loop;
  end if;
  update public.ical_feeds set last_synced_at = clock_timestamp(), last_error = null, failing_since = null,
    sync_token = null, sync_started_at = null where id = f.id;
  return true;
end;
$$;

-- Body of 20261028160000_ical_feeds.sql plus the last two conditions (see 1 and 3 above).
create or replace function public.get_ical_export(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_feed public.ical_feeds%rowtype;
  v_unit text;
  v_blocks jsonb;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then
    return null;
  end if;
  select * into v_feed from public.ical_feeds f where f.export_token = p_token;
  if not found then
    return null;
  end if;
  select u.name into v_unit from public.units u where u.id = v_feed.unit_id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id,
           'starts', lower(b.period),
           'ends', upper(b.period)
         ) order by lower(b.period), b.id), '[]'::jsonb)
    into v_blocks
    from public.calendar_blocks b
   where b.unit_id = v_feed.unit_id
     and upper(b.period) >= (now() at time zone 'America/Lima')::date - 30
     and not (
       b.source = 'ical'
       and exists (select 1 from public.ical_feeds f2 where f2.id = b.feed_id and f2.channel = v_feed.channel)
     )
     and not (b.is_echo and b.derived_from is null)
     and not (v_feed.channel = 'airbnb' and exists (
       select 1 from public.calendar_blocks origin
         join public.ical_feeds f3 on f3.id = origin.feed_id and f3.channel = v_feed.channel
         join public.properties p on p.id = origin.property_id and p.exclusive_occupancy
        where origin.id = b.derived_from and origin.ical_blocked
          and not exists (select 1 from public.stay_details sd where sd.feed_id = origin.feed_id
            and sd.external_uid = split_part(origin.external_uid, '#', 1) and nullif(btrim(sd.guest_name), '') is not null)
          and not exists (select 1 from public.sync_conflicts c
              join public.ical_feeds cf on cf.id = c.feed_id
              join public.units cu on cu.id = cf.unit_id
            where c.org_id = origin.org_id and cu.property_id = origin.property_id and not c.ical_blocked and c.period && origin.period)
     ));
  return jsonb_build_object('unit', v_unit, 'channel', v_feed.channel, 'blocks', v_blocks);
end;
$$;

-- Bodies of 20261228184540_stay_kinds.sql; only the later pieces of a split event and the informational rows are new. create or replace keeps the grants.
create or replace function public.cron_claim_owner_digest(p_from_hour integer default 7)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lima timestamp := now() at time zone 'America/Lima';
  v_today date := v_lima::date;
  r public.owner_digest_runs%rowtype;
  v_recipients text[];
  v_arrivals jsonb; v_departures jsonb; v_reminders jsonb; v_balances jsonb;
begin
  if p_from_hour is null or p_from_hour not between 0 and 24 then raise exception 'invalid hour' using errcode = '22023'; end if;
  -- p_from_hour is 7 in production; tests pass 0 (always due) or 24 (never due) so they do not depend on the clock.
  if extract(hour from v_lima) < p_from_hour then return null; end if;

  update public.owner_digest_runs
    set attempted_at = case when attempts < 3 then null else attempted_at end,
      outcome = case when attempts < 3 then null else 'failed' end, updated_at = clock_timestamp()
    where outcome is null and attempted_at < clock_timestamp() - interval '30 minutes';

  insert into public.owner_digest_runs (org_id, digest_date)
    select o.id, v_today from public.organizations o
    where exists (select 1 from public.memberships m where m.org_id = o.id and m.role = 'owner')
    on conflict do nothing;

  select * into r from public.owner_digest_runs
    where digest_date = v_today and attempted_at is null and outcome is null and attempts < 3
      and (retry_after is null or retry_after <= clock_timestamp())
    order by created_at, org_id for update skip locked limit 1;
  if not found then return null; end if;

  update public.owner_digest_runs set attempted_at = clock_timestamp(), attempts = attempts + 1, updated_at = clock_timestamp()
    where org_id = r.org_id and digest_date = r.digest_date;

  select array_agg(distinct lower(u.email) order by lower(u.email)) into v_recipients
    from public.memberships m join auth.users u on u.id = m.user_id
    where m.org_id = r.org_id and m.role = 'owner' and u.email is not null;
  if v_recipients is null then
    update public.owner_digest_runs set outcome = 'skipped', recipients = '{}'::text[] where org_id = r.org_id and digest_date = r.digest_date;
    return jsonb_build_object('skip', true);
  end if;

  -- One row per stay: a calendar block of a booking or of an imported iCal reservation. Manual blocks have no guest and are left out;
  -- a booking still waiting for its payment holds the dates but is not an arrival yet. Dates the channel calls "Not available"
  -- (ical_blocked) without a guest name are known blocks or mirrors: never an arrival or a departure, but a reminder the owner wrote on them is kept.
  with stays as (
    select b.period, b.is_echo or (b.ical_blocked and nullif(btrim(sd.guest_name), '') is null) or coalesce(b.external_uid ~ '^[a-f0-9]{64}#', false) as known_block, un.name as unit, coalesce(sd.guest_name, bk.guest_name, g.name) as name,
      coalesce(sd.guest_phone, bk.guest_phone) as phone, coalesce(sd.party_size, bk.guests)::integer as guests,
      case b.source when 'booking' then 'direct' else f.channel::text end as channel, sd.note, sd.remind_on
    from public.calendar_blocks b
    join public.units un on un.id = b.unit_id and un.org_id = b.org_id
    left join public.bookings bk on bk.id = b.booking_id and bk.org_id = b.org_id
    left join public.guests g on g.id = bk.guest_id and g.org_id = bk.org_id
    left join public.ical_feeds f on f.id = b.feed_id and f.org_id = b.org_id
    left join public.stay_details sd on sd.org_id = b.org_id
      and ((b.booking_id is not null and sd.booking_id = b.booking_id)
        or (b.feed_id is not null and sd.feed_id = b.feed_id and sd.external_uid = b.external_uid))
    where b.org_id = r.org_id and b.source <> 'manual' and (bk.id is null or bk.status = 'confirmed')
      and (lower(b.period) between v_today and v_today + 1 or upper(b.period) between v_today and v_today + 1 or sd.remind_on = v_today)
  )
  select
    coalesce((select jsonb_agg(jsonb_build_object('date', x.d, 'unit', x.unit, 'name', x.name, 'phone', x.phone, 'guests', x.guests, 'channel', x.channel) order by x.d, x.unit)
      from (select lower(period) as d, * from stays where not known_block and lower(period) between v_today and v_today + 1 order by 1, unit limit 25) x), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('date', x.d, 'unit', x.unit, 'name', x.name, 'phone', x.phone, 'guests', x.guests, 'channel', x.channel) order by x.d, x.unit)
      from (select upper(period) as d, * from stays where not known_block and upper(period) between v_today and v_today + 1 order by 1, unit limit 25) x), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('date', x.d, 'unit', x.unit, 'name', x.name, 'phone', x.phone, 'note', x.note) order by x.d, x.unit)
      from (select lower(period) as d, * from stays where remind_on = v_today order by 1, unit limit 25) x), '[]'::jsonb)
  into v_arrivals, v_departures, v_reminders;

  select coalesce(jsonb_agg(jsonb_build_object('checkIn', x.check_in, 'checkOut', x.check_out, 'unit', x.unit, 'name', x.name,
    'currency', x.currency, 'balanceCents', x.balance) order by x.check_in, x.unit), '[]'::jsonb) into v_balances
    from (
      select bk.check_in, bk.check_out, un.name as unit, coalesce(sd.guest_name, bk.guest_name, g.name) as name, bk.currency::text as currency,
        bk.total_cents - coalesce((select sum(p.amount_cents) from public.payments p
          where p.booking_id = bk.id and p.org_id = bk.org_id and p.status = 'approved'), 0) as balance
      from public.bookings bk
      join public.units un on un.id = bk.unit_id and un.org_id = bk.org_id
      left join public.guests g on g.id = bk.guest_id and g.org_id = bk.org_id
      left join public.stay_details sd on sd.booking_id = bk.id and sd.org_id = bk.org_id
      where bk.org_id = r.org_id and bk.status = 'confirmed' and bk.check_out >= v_today
        and bk.total_cents - coalesce((select sum(p.amount_cents) from public.payments p
          where p.booking_id = bk.id and p.org_id = bk.org_id and p.status = 'approved'), 0) > 0
      order by bk.check_in, un.name limit 25
    ) x;

  if jsonb_array_length(v_arrivals) = 0 and jsonb_array_length(v_departures) = 0
     and jsonb_array_length(v_reminders) = 0 and jsonb_array_length(v_balances) = 0 then
    update public.owner_digest_runs set outcome = 'skipped', recipients = v_recipients where org_id = r.org_id and digest_date = r.digest_date;
    return jsonb_build_object('skip', true);
  end if;

  update public.owner_digest_runs set recipients = v_recipients where org_id = r.org_id and digest_date = r.digest_date;
  return jsonb_build_object('orgId', r.org_id, 'date', r.digest_date, 'attempt', r.attempts + 1, 'lang', 'es',
    'recipients', to_jsonb(v_recipients), 'arrivals', v_arrivals, 'departures', v_departures,
    'reminders', v_reminders, 'balances', v_balances);
end;
$$;

create or replace function public.list_ical_rentals_to_complete(p_org_id uuid)
returns table (
  block_id uuid,
  unit_id uuid,
  unit_name text,
  channel text,
  stay_start date,
  stay_end date,
  suggested_cleaning_cents integer,
  currency public.currency_code
)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_org_id is null or not coalesce(private.is_owner(p_org_id), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
  select b.id, b.unit_id, u.name, f.channel::text, lower(b.period), upper(b.period),
         s.cleaning_cost_cents, pr.currency
    from public.calendar_blocks b
    join public.ical_feeds f on f.id = b.feed_id and f.org_id = b.org_id
    join public.units u on u.id = b.unit_id and u.org_id = b.org_id
    join public.properties pr on pr.id = b.property_id and pr.org_id = b.org_id
    left join public.finance_unit_settings s on s.unit_id = b.unit_id and s.org_id = b.org_id
   where b.org_id = p_org_id
     and b.source = 'ical'
     and b.external_uid !~ '^[a-f0-9]{64}#'
     and not b.is_echo
     and (not b.ical_blocked or exists (
       select 1 from public.stay_details sd where sd.org_id = b.org_id and sd.feed_id = b.feed_id
         and sd.external_uid = b.external_uid and nullif(btrim(sd.guest_name), '') is not null))
     and f.channel in ('airbnb', 'booking')
     and lower(b.period) <= (now() at time zone 'America/Lima')::date
     and not exists (
       select 1 from public.finance_entries e
        where e.org_id = b.org_id and e.kind = 'income'
          and ((e.source = 'ical' and e.external_ref = private.ical_rental_ref(b.feed_id, b.external_uid))
               or (e.unit_id = b.unit_id and e.stay_start = lower(b.period) and e.stay_end = upper(b.period))))
   order by lower(b.period) desc, b.id
   limit 200;
end;
$$;

-- Body of 20261228184540_stay_kinds.sql; new, and only with the mode on: the block takes the nights of the unnamed Airbnb mirrors under it, on any
-- unit. If something else holds a night, the exclusion constraint refuses the block and everything is undone.
create or replace function public.create_manual_calendar_block(
  p_org_id uuid,
  p_unit_id uuid,
  p_start date,
  p_end date,
  p_note text default null,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_property uuid;
  v_note text := nullif(btrim(p_note), '');
  v_reason text := nullif(btrim(p_reason), '');
  v_id uuid;
  v_exclusive boolean;
  v_mirrors jsonb;
  kept record;
begin
  if p_org_id is null or not private.is_member(p_org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select u.property_id into v_property
    from public.units u where u.id = p_unit_id and u.org_id = p_org_id;
  if v_property is null then
    raise exception 'unit not found' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
     or p_end <= p_start then
    raise exception 'invalid period' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'note too long' using errcode = '22023';
  end if;
  if v_reason is not null and v_reason not in ('personal', 'maintenance') then
    raise exception 'invalid reason' using errcode = '22023';
  end if;

  -- Same lock order as an iCal sync: property, advisory, rows.
  select p.exclusive_occupancy into v_exclusive from public.properties p where p.id = v_property for share;
  if v_exclusive then
    perform pg_advisory_xact_lock(hashtextextended('combined:' || v_property::text, 0));
    with gone as (
      delete from public.calendar_blocks b using public.ical_feeds fd
       where fd.id = b.feed_id and fd.channel = 'airbnb' and b.property_id = v_property and b.ical_blocked and not b.is_echo
         and not exists (select 1 from public.stay_details sd where sd.feed_id = b.feed_id
           and sd.external_uid = split_part(b.external_uid, '#', 1) and nullif(btrim(sd.guest_name), '') is not null)
         and (b.feed_id, split_part(b.external_uid, '#', 1)) in (
           select c.feed_id, split_part(c.external_uid, '#', 1) from public.calendar_blocks c
            where c.property_id = v_property and c.feed_id is not null and c.period && daterange(p_start, p_end, '[)'))
      returning b.feed_id, split_part(b.external_uid, '#', 1) as uid, b.period)
    select jsonb_agg(o) into v_mirrors
      from (select g.feed_id, g.uid, range_agg(g.period)::text as nights from gone g group by 1, 2) o;
  end if;
  insert into public.calendar_blocks (org_id, property_id, unit_id, period, source, note, block_reason)
  values (p_org_id, v_property, p_unit_id, daterange(p_start, p_end, '[)'), 'manual', v_note, v_reason)
  returning id into v_id;
  for kept in select * from jsonb_to_recordset(coalesce(v_mirrors, '[]')) as t(feed_id uuid, uid text, nights text) loop
    perform private.place_ical_block(kept.feed_id, kept.uid, kept.nights::datemultirange, true);
  end loop;
  return v_id;
end;
$$;

commit;
