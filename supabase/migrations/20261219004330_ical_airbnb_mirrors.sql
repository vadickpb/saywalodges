-- SD-1160: recognize Airbnb mirrors between combined units, regardless of feed sync order.
-- Keep real reservations and free sibling units; recompute conflicts on each feed sync.
-- Existing data heals after each feed is synced with the blocked flag. No dismissal data changes.
-- Rollback: restore private.finish_ical_sync_core from 20261121180000_stay_details.sql,
-- then alter table public.calendar_blocks drop column ical_blocked.
begin;

alter table public.calendar_blocks
  add column ical_blocked boolean not null default false,
  add constraint calendar_blocks_ical_blocked_check check (not ical_blocked or source = 'ical');
-- Existing table-level SELECT for authenticated applies; anon has no SELECT grant. No new grants.

create or replace function private.finish_ical_sync_core(p_org_id uuid, p_feed_id uuid, p_token uuid, p_events jsonb, p_error text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare f public.ical_feeds%rowtype; e jsonb; s date; d date; prop uuid; sources public.calendar_block_source[];
  v_channel text; v_related uuid[]; v_colliding uuid[];
begin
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
  select coalesce(array_agg(r.unit_id), '{}'::uuid[]) into v_related from (
    select c.child_unit_id as unit_id from public.unit_components c where c.parent_unit_id = f.unit_id
    union
    select c.parent_unit_id from public.unit_components c where c.child_unit_id = f.unit_id
  ) r;
  delete from public.calendar_blocks b where b.feed_id = f.id and not exists (
    select 1 from jsonb_array_elements(p_events) j where j->>'uid' = b.external_uid
      and b.period = daterange((j->>'start')::date, (j->>'end')::date, '[)'));
  -- A reservation that left the feed (cancelled) takes its guest details with it. Not on an empty snapshot (see the header).
  if jsonb_array_length(p_events) > 0 then
    delete from public.stay_details sd where sd.feed_id = f.id and not exists (
      select 1 from jsonb_array_elements(p_events) j where j->>'uid' = sd.external_uid);
  end if;
  delete from public.sync_conflicts where feed_id = f.id;
  for e in select value from jsonb_array_elements(p_events) order by value->>'uid' loop
    s := (e->>'start')::date; d := (e->>'end')::date;
    -- A mirror is redundant only when related Airbnb blocks cover EVERY night through their shadows.
    if v_channel = 'airbnb' and e->'blocked' = 'true'::jsonb and cardinality(v_related) > 0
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
            b.derived_from is null and b.source = 'ical' and b.ical_blocked and b.feed_id <> f.id
            and feed.channel = 'airbnb' and feed.unit_id = any(v_related), false)
        ) then raise; end if;
        -- One retry only. If it fails, the enclosing exception rolls these deletes back as well.
        delete from public.calendar_blocks where id = any(v_colliding);
        insert into public.calendar_blocks(org_id, property_id, unit_id, period, source, feed_id, external_uid, ical_blocked)
        values (f.org_id, prop, f.unit_id, daterange(s,d,'[)'), 'ical', f.id, e->>'uid', coalesce((e->>'blocked')::boolean, false))
        on conflict (feed_id, external_uid) where feed_id is not null do update set
          period = excluded.period, ical_blocked = excluded.ical_blocked;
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
      select coalesce(array_agg(distinct b.source), '{}'::public.calendar_block_source[]) into sources
        from public.calendar_blocks b where b.unit_id = f.unit_id and b.period && daterange(s,d,'[)');
      insert into public.sync_conflicts(org_id, feed_id, external_uid, period, blocking_sources)
      values (f.org_id, f.id, e->>'uid', daterange(s,d,'[)'), sources);
    end;
  end loop;
  update public.ical_feeds set last_synced_at = clock_timestamp(), last_error = null, failing_since = null,
    sync_token = null, sync_started_at = null where id = f.id;
  return true;
end;
$$;

commit;
