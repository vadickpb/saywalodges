-- SD-1191: exclusive rental per property. With properties.exclusive_occupancy = true, a block on ANY unit occupies every other unit of
-- the property (Villa I also takes Villa II, which SD-212 leaves free on purpose). Default false: nothing changes.
-- How: the same shadow rows of SD-212, in the same transaction and under calendar_blocks_no_overlap (ADR 0003). In this mode every
-- shadow is firm (is_echo = false): two real blocks can never share a night anywhere in the property.
--  * Stays that already ended keep their SD-212 shadows only. Otherwise two groups hosted side by side last year would make it
--    impossible to switch the mode on, and nobody can fix the past.
--  * The flag is written only by set_exclusive_occupancy (owner). There is no column grant, so a direct UPDATE is refused.
--  * get_ical_export and the public availability read the rows of each unit, so they include these shadows with no change.
--  * Airbnb's "Not available" events never conflict in this mode: only the nights nobody else covers are stored (private.place_ical_block).
-- Lock order: property row -> calendar_blocks table (the RPC never takes the 'combined:' advisory lock; a writer may hold it while it waits
-- for the table) and property row -> advisory -> calendar_blocks rows (a new unit;
-- an iCal sync, which takes its feed row after the advisory lock because it may also rewrite mirrors of sibling feeds).
-- Rollback: select public.set_exclusive_occupancy(...false) where it is on; drop triggers units_exclusive_shadows on public.units and
-- calendar_blocks_exclusive_delete_lock on public.calendar_blocks; restore private.sync_block_shadows, private.calendar_block_shadow_lock and
-- private.release_expired_holds from 20261108120000_combined_units.sql and private.finish_ical_sync_core from
-- 20261219004330_ical_airbnb_mirrors.sql; drop public.set_exclusive_occupancy, private.place_ical_block, private.resync_property_shadows,
-- private.unit_exclusive_shadows, private.calendar_block_exclusive_delete_lock, private.related_units, private.unit_is_exclusive;
-- alter table public.properties drop column exclusive_occupancy.
begin;

alter table public.properties add column exclusive_occupancy boolean not null default false;
comment on column public.properties.exclusive_occupancy is
  'SD-1191: a block on any unit occupies the whole property. Written only by public.set_exclusive_occupancy.';

create function private.unit_is_exclusive(p_unit_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.units u join public.properties p on p.id = u.property_id
                  where u.id = p_unit_id and p.exclusive_occupancy);
$$;
revoke all on function private.unit_is_exclusive(uuid) from public, anon, authenticated;

-- Units occupied together with p_unit_id: the whole property when it is exclusive, else the SD-212 combination.
-- p_exclusive = false ignores the mode (stays that already ended).
create function private.related_units(p_unit_id uuid, p_exclusive boolean default true)
returns table (unit_id uuid, is_echo boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_exclusive and private.unit_is_exclusive(p_unit_id) then
    return query select o.id, false from public.units u join public.units o on o.property_id = u.property_id and o.id <> u.id
      where u.id = p_unit_id;
  else
    return query select c.child_unit_id, false from public.unit_components c where c.parent_unit_id = p_unit_id
      union all select c.parent_unit_id, true from public.unit_components c where c.child_unit_id = p_unit_id;
  end if;
end;
$$;
revoke all on function private.related_units(uuid, boolean) from public, anon, authenticated;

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
  select * into b from public.calendar_blocks where id = p_block_id and derived_from is null;
  if not found then return; end if;
  select u.name into v_name from public.units u where u.id = b.unit_id;
  delete from public.calendar_blocks where derived_from = b.id;
  insert into public.calendar_blocks (org_id, property_id, unit_id, period, source, note, derived_from, is_echo)
  select b.org_id, b.property_id, r.unit_id, b.period, 'manual',
         left('Ocupada por «' || coalesce(v_name, '?') || '»', 500), b.id, r.is_echo
    from private.related_units(b.unit_id, upper(b.period) > (now() at time zone 'America/Lima')::date) r;
end;
$$;

-- Same lock as SD-212, now also for every unit of an exclusive property.
create or replace function private.calendar_block_shadow_lock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Only for units that are part of a combination or of an exclusive property: everywhere else adjacent stays never wait for each other
  -- (ADR 0003, SD-301). Updates that change neither dates nor unit (an iCal sync re-writing the same event) do not need it either.
  -- The race with a combination (or the mode) being changed is closed on the other side: those RPCs lock the table.
  if new.derived_from is null and (tg_op = 'INSERT' or old.period is distinct from new.period or old.unit_id <> new.unit_id)
     and (exists (select 1 from public.unit_components c where c.parent_unit_id = new.unit_id or c.child_unit_id = new.unit_id)
          or private.unit_is_exclusive(new.unit_id)) then
    perform pg_advisory_xact_lock(hashtextextended('combined:' || new.property_id::text, 0));
  end if;
  return new;
end;
$$;

-- Exclusive properties also take the lock BEFORE deleting. An iCal sync deletes and then inserts: without this, a writer holding the lock
-- would wait for the deleted rows while the sync waits for the lock (deadlock), and here every unit is involved.
create function private.calendar_block_exclusive_delete_lock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.derived_from is null and private.unit_is_exclusive(old.unit_id) then
    perform pg_advisory_xact_lock(hashtextextended('combined:' || old.property_id::text, 0));
  end if;
  return old;
end;
$$;
revoke all on function private.calendar_block_exclusive_delete_lock() from public, anon, authenticated;
create trigger calendar_blocks_exclusive_delete_lock before delete on public.calendar_blocks
  for each row execute function private.calendar_block_exclusive_delete_lock();

-- A unit added to an exclusive property starts with the dates that are already taken.
create function private.unit_exclusive_shadows()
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
   where b.property_id = new.property_id and b.unit_id <> new.id and b.derived_from is null
     and upper(b.period) > (now() at time zone 'America/Lima')::date;
  return null;
end;
$$;
revoke all on function private.unit_exclusive_shadows() from public, anon, authenticated;
create trigger units_exclusive_shadows after insert or update of property_id on public.units
  for each row execute function private.unit_exclusive_shadows();

create or replace function private.release_expired_holds(p_unit_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_property uuid;
  v_count integer;
begin
  if p_unit_id is not null then
    select u.property_id into v_property from public.units u
     where u.id = p_unit_id and (private.unit_is_exclusive(u.id) or exists (
       select 1 from public.unit_components c where c.parent_unit_id = u.id or c.child_unit_id = u.id));
    if v_property is not null then
      perform pg_advisory_xact_lock(hashtextextended('combined:' || v_property::text, 0));
    end if;
  end if;
  with due as (
    select b.id from public.bookings b
    where b.status = 'pending_payment' and b.expires_at <= now()
      and (p_unit_id is null or b.unit_id = p_unit_id
           or b.unit_id in (select r.unit_id from private.related_units(p_unit_id) r))
      and not exists (select 1 from public.payments p where p.booking_id = b.id and p.status = 'pending_review')
    order by b.id
    for update skip locked
  ), expired as (
    update public.bookings b set status = 'expired', expires_at = null
    from due where b.id = due.id returning b.id
  ), freed as (
    delete from public.calendar_blocks cb
    using expired where cb.booking_id = expired.id and cb.source = 'booking' returning cb.id
  )
  select count(*)::integer into v_count from expired;
  return v_count;
end;
$$;

-- Rebuilds every shadow of a property from its real blocks. The caller holds the calendar_blocks table lock.
create function private.resync_property_shadows(p_property_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_block uuid;
begin
  delete from public.calendar_blocks where property_id = p_property_id and derived_from is not null;
  for v_block in select b.id from public.calendar_blocks b where b.property_id = p_property_id and b.derived_from is null order by b.period, b.id loop
    perform private.sync_block_shadows(v_block);
  end loop;
end;
$$;
revoke all on function private.resync_property_shadows(uuid) from public, anon, authenticated;

-- Owner switches the mode. Turning it on answers {ok:false, total, conflicts:[{starts, ends, units:[a, b]}]} (first 50) and changes
-- nothing when two units are occupied on the same nights by stays that are not over yet. Turning it off leaves only the SD-212 shadows.
create function public.set_exclusive_occupancy(p_org_id uuid, p_property_id uuid, p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s' -- Behind a long writer it gives up (and changes nothing) instead of queueing every new booking after it.
as $$
declare
  v_current boolean;
  v_today date := (now() at time zone 'America/Lima')::date;
  v_mirror uuid;
  v_total integer;
  v_conflicts jsonb;
begin
  if p_org_id is null or not coalesce(private.is_owner(p_org_id), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'invalid input' using errcode = '22023';
  end if;
  -- NO KEY UPDATE: bookings being written keep their foreign key share lock on the property and do not wait for this.
  select p.exclusive_occupancy into v_current from public.properties p
   where p.id = p_property_id and p.org_id = p_org_id for no key update;
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_current = p_enabled then
    return jsonb_build_object('ok', true, 'enabled', p_enabled);
  end if;
  -- Wait for the writers in flight and hold new ones until we commit; reads go on. EXCLUSIVE (not SHARE ROW EXCLUSIVE) also waits for
  -- whoever holds SELECT ... FOR UPDATE on a block and is about to delete it, which would deadlock with the shadows inserted here.
  lock table public.calendar_blocks in exclusive mode;

  if not p_enabled then
    update public.properties set exclusive_occupancy = false where id = p_property_id;
    perform private.resync_property_shadows(p_property_id);
    return jsonb_build_object('ok', true, 'enabled', false);
  end if;

  begin -- Subtransaction: with conflicts, everything done here is undone.
    -- A lapsed hold is not a stay, and the owner cannot delete it: same sweep as the cron. (null: per unit it would take the advisory lock.)
    perform private.release_expired_holds(null);
    -- An Airbnb "Not available" fully covered by Airbnb blocks of the other units is a mirror, not a second guest (SD-1160): the owner
    -- cannot delete it and the next sync would drop it in this mode. One by one, so two mirrors never cover each other away.
    -- With a guest name the owner says it IS a stay (SD-1169), and a note or a reminder is the owner's work: those stay and are reported.
    for v_mirror in select b.id from public.calendar_blocks b join public.ical_feeds f on f.id = b.feed_id
       where b.property_id = p_property_id and b.ical_blocked and f.channel = 'airbnb' and upper(b.period) > v_today
         and not exists (select 1 from public.stay_details sd where sd.feed_id = b.feed_id and sd.external_uid = split_part(b.external_uid, '#', 1)
           and (nullif(btrim(sd.guest_name), '') is not null or nullif(btrim(sd.note), '') is not null or sd.remind_on is not null))
       order by b.id loop
      delete from public.calendar_blocks m where m.id = v_mirror and not exists (
        select 1 from generate_series(lower(m.period)::timestamp, (upper(m.period) - 1)::timestamp, interval '1 day') n(night)
        where not exists (
          select 1 from public.calendar_blocks o join public.ical_feeds f on f.id = o.feed_id
           where o.property_id = p_property_id and o.unit_id <> m.unit_id and o.derived_from is null
             and f.channel = 'airbnb' and o.period @> n.night::date));
    end loop;

    select count(*)::integer,
           jsonb_agg(jsonb_build_object('starts', c.starts, 'ends', c.ends, 'units', jsonb_build_array(c.unit_a, c.unit_b))
             order by c.n) filter (where c.n <= 50)
      into v_total, v_conflicts
      from (
        select o.*, row_number() over (order by o.starts, o.ends, o.unit_a, o.unit_b) as n from (
          select greatest(lower(a.period), lower(b.period)) as starts, least(upper(a.period), upper(b.period)) as ends,
                 least(ua.name, ub.name) as unit_a, greatest(ua.name, ub.name) as unit_b
            from public.calendar_blocks a
            join public.calendar_blocks b on b.property_id = a.property_id and b.unit_id > a.unit_id and b.period && a.period
            join public.units ua on ua.id = a.unit_id
            join public.units ub on ub.id = b.unit_id
           where a.property_id = p_property_id and a.derived_from is null and b.derived_from is null
             and greatest(upper(a.period), upper(b.period)) > v_today) o
      ) c;
    if v_total > 0 then
      raise exception 'occupied by two units' using errcode = 'SD191';
    end if;
    update public.properties set exclusive_occupancy = true where id = p_property_id;
    perform private.resync_property_shadows(p_property_id);
  exception when sqlstate 'SD191' then
    return jsonb_build_object('ok', false, 'enabled', false, 'total', v_total, 'conflicts', v_conflicts);
  end;
  return jsonb_build_object('ok', true, 'enabled', true);
end;
$$;
revoke all on function public.set_exclusive_occupancy(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_exclusive_occupancy(uuid, uuid, boolean) to authenticated;

-- Exclusive properties only: stores one imported event on the nights of p_nights that no other real block of the property covers. The first
-- piece keeps the event's uid and the others add '#<first night>', so the next sync finds and replaces them all. Nothing is written when the
-- pieces are already right. The caller holds the property's advisory lock, so the free nights cannot be taken in between.
create function private.place_ical_block(p_feed_id uuid, p_uid text, p_nights datemultirange, p_blocked boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_unit uuid; v_property uuid; v_free datemultirange;
begin
  select fd.org_id, fd.unit_id, u.property_id into strict v_org, v_unit, v_property
    from public.ical_feeds fd join public.units u on u.id = fd.unit_id where fd.id = p_feed_id;
  select p_nights - coalesce(range_agg(b.period), '{}'::datemultirange) into v_free from public.calendar_blocks b
   where b.property_id = v_property and b.derived_from is null and b.period && p_nights
     and not (b.feed_id is not distinct from p_feed_id and split_part(b.external_uid, '#', 1) = p_uid);
  if v_free = (select coalesce(range_agg(b.period), '{}'::datemultirange) from public.calendar_blocks b
                where b.feed_id = p_feed_id and split_part(b.external_uid, '#', 1) = p_uid)
     and not exists (select 1 from public.calendar_blocks b
                      where b.feed_id = p_feed_id and split_part(b.external_uid, '#', 1) = p_uid and b.ical_blocked <> p_blocked) then
    return;
  end if;
  delete from public.calendar_blocks b where b.feed_id = p_feed_id and split_part(b.external_uid, '#', 1) = p_uid;
  insert into public.calendar_blocks(org_id, property_id, unit_id, period, source, feed_id, external_uid, ical_blocked)
  select v_org, v_property, v_unit, r.piece, 'ical', p_feed_id,
         p_uid || case when row_number() over (order by r.piece) = 1 then '' else '#' || lower(r.piece) end, p_blocked
    from unnest(v_free) r(piece);
end;
$$;
revoke all on function private.place_ical_block(uuid, text, datemultirange, boolean) from public, anon, authenticated;

-- Body of 20261219004330_ical_airbnb_mirrors.sql. Every difference depends on v_exclusive; with the mode off it does exactly the same:
--  * An Airbnb "Not available" without a guest name is stored only on the nights nobody else covers, and is never a conflict. That includes
--    our own export coming back: a web booking on Villa I closes Villa II on Airbnb, which returns it as "Not available" of Villa II.
--  * A reservation that lands on such blocks keeps their other nights closed.
--  * When an event cannot move to its new dates, its old nights are put back. After the loop and not per event: another event of the same feed
--    may legitimately move onto them.
--  * The sources of a conflict name the stay behind a shadow instead of 'manual'.
create or replace function private.finish_ical_sync_core(p_org_id uuid, p_feed_id uuid, p_token uuid, p_events jsonb, p_error text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare f public.ical_feeds%rowtype; e jsonb; s date; d date; prop uuid; sources public.calendar_block_source[];
  v_channel text; v_related uuid[]; v_colliding uuid[];
  v_exclusive boolean := false; v_mirrors text[] := '{}'; v_failed text[] := '{}'; v_old jsonb; v_trimmed jsonb; kept record;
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
          else b.external_uid = j->>'uid' and b.period = daterange((j->>'start')::date, (j->>'end')::date, '[)') end);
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
        if v_channel <> 'airbnb' or coalesce((e->>'blocked')::boolean, false) then raise; end if;
        -- Include roots of colliding shadows: a parent's insert can fail on a child's DOWN shadow.
        select array_agg(distinct coalesce(b.derived_from, b.id)) into v_colliding
        from public.calendar_blocks b
        where (b.unit_id = f.unit_id or b.unit_id = any(v_related)) and b.period && daterange(s,d,'[)');
        if coalesce(cardinality(v_colliding), 0) = 0 or exists (
          select 1 from public.calendar_blocks b left join public.ical_feeds feed on feed.id = b.feed_id
          where b.id = any(v_colliding) and not coalesce(
            b.derived_from is null and b.source = 'ical' and b.ical_blocked and feed.channel = 'airbnb'
            and ((b.feed_id <> f.id and feed.unit_id = any(v_related))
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
        where b.unit_id = f.unit_id and b.period && daterange(s,d,'[)');
      insert into public.sync_conflicts(org_id, feed_id, external_uid, period, blocking_sources)
      values (f.org_id, f.id, e->>'uid', daterange(s,d,'[)'), sources);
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

commit;
