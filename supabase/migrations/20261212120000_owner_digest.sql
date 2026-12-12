-- SD-1138: daily e-mail to the owner(s), from 07:00 Lima: arrivals and departures of today and tomorrow (every channel), the
-- reminders set for today and the balances still to collect on confirmed direct bookings.
--  * owner_digest_runs: internal ledger, one row per organization and Lima day. The primary key is what makes it "at most once a day"
--    no matter how often the cron runs (every 15 minutes). Same lease/retry model as booking_email_events: a claim commits BEFORE
--    contacting the provider, transient failures retry up to three times with backoff and an abandoned claim is released after 30 minutes.
--  * cron_claim_owner_digest(): service_role only. Claims ONE organization per call, builds the content and snapshots the recipients
--    (members with role 'owner'). When there is nothing to report the run is settled as 'skipped' and no e-mail is sent.
--  * cron_settle_owner_digest(): records the outcome.
-- Additive: one new table and two new functions. Rollback: drop function public.cron_claim_owner_digest(integer); drop function
--   public.cron_settle_owner_digest(uuid, date, text, integer); drop table public.owner_digest_runs;
begin;

create table public.owner_digest_runs (
  org_id uuid not null references public.organizations(id) on delete cascade,
  digest_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  attempted_at timestamptz,
  attempts integer not null default 0 check (attempts between 0 and 3),
  retry_after timestamptz,
  recipients text[],
  outcome text check (outcome in ('sent', 'simulated', 'failed', 'skipped')),
  primary key (org_id, digest_date)
);
alter table public.owner_digest_runs enable row level security;
-- Internal ledger: not even members can read or reset a claim.
revoke all on public.owner_digest_runs from public, anon, authenticated;

create function public.cron_claim_owner_digest(p_from_hour integer default 7)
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
  -- a booking still waiting for its payment holds the dates but is not an arrival yet.
  with stays as (
    select b.period, un.name as unit, coalesce(sd.guest_name, bk.guest_name, g.name) as name,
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
      from (select lower(period) as d, * from stays where lower(period) between v_today and v_today + 1 order by 1, unit limit 25) x), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('date', x.d, 'unit', x.unit, 'name', x.name, 'phone', x.phone, 'guests', x.guests, 'channel', x.channel) order by x.d, x.unit)
      from (select upper(period) as d, * from stays where upper(period) between v_today and v_today + 1 order by 1, unit limit 25) x), '[]'::jsonb),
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

create function public.cron_settle_owner_digest(p_org_id uuid, p_date date, p_outcome text, p_attempt integer default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_outcome is null or p_outcome not in ('sent', 'simulated', 'failed', 'retry', 'skipped') then
    raise exception 'invalid outcome' using errcode = '22023';
  end if;
  update public.owner_digest_runs set
      outcome = case when p_outcome = 'retry' then (case when attempts < 3 then null else 'failed' end) else p_outcome end,
      attempted_at = case when p_outcome = 'retry' and attempts < 3 then null else attempted_at end,
      retry_after = case when p_outcome = 'retry' and attempts < 3 then clock_timestamp() + attempts * interval '5 minutes' else retry_after end,
      updated_at = clock_timestamp()
    where org_id = p_org_id and digest_date = p_date and attempted_at is not null and outcome is null
      and (p_attempt is null or attempts = p_attempt);
end;
$$;

revoke all on function public.cron_claim_owner_digest(integer), public.cron_settle_owner_digest(uuid, date, text, integer) from public, anon, authenticated;
grant execute on function public.cron_claim_owner_digest(integer), public.cron_settle_owner_digest(uuid, date, text, integer) to service_role;

commit;
