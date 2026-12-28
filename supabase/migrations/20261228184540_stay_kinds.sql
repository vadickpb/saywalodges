-- SD-1169: known blocks are not stays.
--  * calendar_blocks.block_reason: optional reason of a manual block (personal, maintenance). Existing rows keep null.
--  * create_manual_calendar_block / update_manual_calendar_block: trailing optional p_reason. The old signatures are dropped so named
--    calls stay unambiguous; callers that do not send p_reason behave exactly as before.
--  * cron_claim_owner_digest: dates the channel calls "Not available" (ical_blocked) are not arrivals or departures,
--    unless the owner wrote a guest name on them (a stay sold elsewhere).
--  * list_ical_rentals_to_complete: nor do they ask for an income.
-- Rollback: restore cron_claim_owner_digest from 20261212120000_owner_digest.sql and list_ical_rentals_to_complete from
--   20261030201346_finance_booking_income.sql; drop the 6-argument create_manual_calendar_block and the 4-argument
--   update_manual_calendar_block and restore them from 20261028132649_calendar_blocks.sql and 20261216192848_manage_calendar_blocks.sql;
--   alter table public.calendar_blocks drop column block_reason.
begin;

alter table public.calendar_blocks
  add column block_reason text,
  add constraint calendar_blocks_block_reason_check check (
    block_reason is null or (block_reason in ('personal', 'maintenance') and source = 'manual' and derived_from is null));
-- Existing table-level SELECT for authenticated applies; anon has no SELECT grant. No new grants.

drop function public.create_manual_calendar_block(uuid, uuid, date, date, text);
create function public.create_manual_calendar_block(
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

  insert into public.calendar_blocks (org_id, property_id, unit_id, period, source, note, block_reason)
  values (p_org_id, v_property, p_unit_id, daterange(p_start, p_end, '[)'), 'manual', v_note, v_reason)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.create_manual_calendar_block(uuid, uuid, date, date, text, text) from public, anon;
grant execute on function public.create_manual_calendar_block(uuid, uuid, date, date, text, text) to authenticated;

drop function public.update_manual_calendar_block(uuid, uuid, text);
create function public.update_manual_calendar_block(p_org_id uuid, p_block_id uuid, p_note text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  b public.calendar_blocks%rowtype;
  v_note text := nullif(btrim(p_note), '');
  v_reason text := nullif(btrim(p_reason), '');
begin
  if p_org_id is null or not private.is_member(p_org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into b from public.calendar_blocks where id = p_block_id and org_id = p_org_id for update;
  if not found or b.source <> 'manual' or b.derived_from is not null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if char_length(v_note) > 500 or p_note ~ U&'[\0001-\001f\007f-\009f\00ad\200b-\200f\2028-\202e\2060-\2064\2066-\206f\feff]' then
    raise exception 'invalid input' using errcode = '22023';
  end if;
  if v_reason is not null and v_reason not in ('personal', 'maintenance') then
    raise exception 'invalid reason' using errcode = '22023';
  end if;
  -- A null p_reason (callers that do not know about reasons) keeps the current one; an empty text clears it.
  update public.calendar_blocks set note = v_note,
    block_reason = case when p_reason is null then block_reason else v_reason end where id = p_block_id and org_id = p_org_id;
end;
$$;
revoke all on function public.update_manual_calendar_block(uuid, uuid, text, text) from public, anon;
grant execute on function public.update_manual_calendar_block(uuid, uuid, text, text) to authenticated;

-- create or replace keeps the grants of both functions below.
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
    select b.period, b.ical_blocked and nullif(btrim(sd.guest_name), '') is null as known_block, un.name as unit, coalesce(sd.guest_name, bk.guest_name, g.name) as name,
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

commit;
