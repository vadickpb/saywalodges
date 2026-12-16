-- SD-1139: booking channel and reservation reference.
-- Rollback: restore SD-1137 create_calendar_booking/guard_booking_update and the prior record_manual_payment,
-- then drop channel_ref and channel (channel metadata would be lost). No remote database changes here.
begin;
alter table public.bookings
  add column channel public.finance_channel not null default 'direct',
  add column channel_ref text check (channel_ref is null or channel_ref ~ '^[A-Za-z0-9-]{3,40}$');

-- Keep the terms immutable, now including the calculated price and the author (ADR 0020 calls the calculated price auditable).
create or replace function private.guard_booking_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.org_id, new.property_id, new.unit_id, new.guest_id, new.quote_id, new.check_in, new.check_out,
      new.guests, new.currency, new.total_cents, new.deposit_cents, new.public_token, new.quoted_total_cents, new.created_by,
      new.channel, new.channel_ref)
     is distinct from
     (old.org_id, old.property_id, old.unit_id, old.guest_id, old.quote_id, old.check_in, old.check_out,
      old.guests, old.currency, old.total_cents, old.deposit_cents, old.public_token, old.quoted_total_cents, old.created_by,
      old.channel, old.channel_ref) then
    raise exception 'booking terms are immutable' using errcode = '55000';
  end if;
  if new.status <> old.status and not (
    (old.status = 'pending_payment' and new.status in ('confirmed', 'cancelled', 'expired'))
    or (old.status = 'confirmed' and new.status = 'cancelled')) then
    raise exception 'invalid booking transition % -> %', old.status, new.status using errcode = '55000';
  end if;
  return new;
end;
$$;

drop function public.create_calendar_booking(uuid,uuid,date,date,integer,text,text,text,text,integer,integer,public.payment_method,text,numeric,uuid,text,date,uuid);

create function public.create_calendar_booking(
  p_org_id uuid, p_unit_id uuid, p_check_in date, p_check_out date, p_guests integer,
  p_guest_name text default null, p_guest_email text default null, p_guest_phone text default null, p_lang text default 'es',
  p_agreed_total_cents integer default null,
  p_paid_cents integer default null, p_payment_method public.payment_method default null, p_payment_reference text default null,
  p_fx_rate_pen numeric default null, p_payment_id uuid default null,
  p_note text default null, p_remind_on date default null, p_booking_id uuid default null,
  p_channel public.finance_channel default 'direct', p_channel_ref text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_channel_ref text := nullif(upper(btrim(p_channel_ref)), '');
  v_name text := nullif(btrim(p_guest_name), '');
  v_email text := nullif(lower(btrim(p_guest_email)), '');
  v_phone text := nullif(btrim(p_guest_phone), '');
  v_today date := (now() at time zone 'America/Lima')::date;
  priced jsonb; v_prop uuid; v_guest uuid; v_quote uuid; v_id uuid := coalesce(p_booking_id, gen_random_uuid()); v_existing public.bookings%rowtype;
  v_total integer; v_deposit integer; v_paid integer := coalesce(p_paid_cents, 0);
  v_prev text := current_setting('saywa.booking_lang', true);
begin
  if p_org_id is null or not coalesce(private.is_owner(p_org_id), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- Replay: the same form sent twice (lost answer, retry). Only inside the caller's organization; an id used elsewhere is refused.
  if p_booking_id is not null then
    select * into v_existing from public.bookings where id = p_booking_id and org_id = p_org_id;
    if found then
      return jsonb_build_object('ok', true, 'booking_id', v_existing.id, 'total_cents', v_existing.total_cents,
        'quoted_total_cents', coalesce(v_existing.quoted_total_cents, v_existing.total_cents), 'currency', v_existing.currency::text, 'replayed', true,
        'paid_cents', (select coalesce(sum(amount_cents), 0) from public.payments where booking_id = v_existing.id and org_id = p_org_id and status = 'approved')::integer);
    end if;
    if exists (select 1 from public.bookings where id = p_booking_id) then
      raise exception 'invalid input' using errcode = '22023';
    end if;
  end if;
  if p_channel is null or (v_channel_ref is not null and v_channel_ref !~ '^[A-Z0-9-]{3,40}$')
     or p_unit_id is null or p_check_in is null or p_check_out is null or p_guests is null or p_lang is null or p_lang not in ('es','en')
     or p_guests not between 1 and 50
     or v_name ~ U&'[\0001-\001f\007f-\009f\00ad\200b-\200f\2028-\202e\2060-\2064\2066-\206f\feff]' or char_length(v_name) > 200
     or (v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'))
     or (v_phone is not null and (char_length(v_phone) not between 5 and 30 or v_phone !~ '^[0-9+() -]+$'))
     or p_note ~ U&'[\0001-\001f\007f-\009f\00ad\200b-\200f\2028-\202e\2060-\2064\2066-\206f\feff]' or p_payment_reference ~ U&'[\0001-\001f\007f-\009f\00ad\200b-\200f\2028-\202e\2060-\2064\2066-\206f\feff]' or char_length(p_note) > 500 or char_length(p_payment_reference) > 200
     or p_check_out <= p_check_in or p_check_in < v_today - 1 or p_check_out - p_check_in > 90 or p_check_out > v_today + 731
     or (p_agreed_total_cents is not null and p_agreed_total_cents not between 0 and 100000000)
     or v_paid < 0 or (v_paid > 0 and (p_payment_method is null or p_payment_method = 'mercado_pago')) then
    raise exception 'invalid input' using errcode = '22023';
  end if;

  -- The unit must belong to the organization BEFORE pricing: pricing errors would otherwise describe another tenant's units.
  if not exists (select 1 from public.units where id = p_unit_id and org_id = p_org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  priced := private.price_stay(p_unit_id, p_check_in, p_check_out, p_guests);
  if not (priced ->> 'ok')::boolean then return priced; end if;

  v_prop := (priced ->> 'propertyId')::uuid;
  v_total := coalesce(p_agreed_total_cents, (priced ->> 'totalCents')::integer);
  v_deposit := least((priced ->> 'depositCents')::integer, v_total);
  if v_paid > v_total then
    raise exception 'payment exceeds the total' using errcode = '22023';
  end if;

  perform private.release_expired_holds(p_unit_id);

  -- The quote only keeps what the system calculated (bookings need a quote); it is private and expires on its own.
  insert into public.quotes (org_id, property_id, unit_id, token, check_in, check_out, guests, currency,
    total_cents, deposit_cents, breakdown, expires_at, created_by, is_public)
  values (p_org_id, v_prop, p_unit_id, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
    p_check_in, p_check_out, p_guests, (priced ->> 'currency')::public.currency_code, (priced ->> 'totalCents')::integer,
    (priced ->> 'depositCents')::integer, priced -> 'breakdown', now() + interval '1 day', auth.uid(), false)
  returning id into v_quote;

  if v_email is not null then
    insert into public.guests (org_id, name, email, phone)
    values (p_org_id, coalesce(v_name, split_part(v_email, '@', 1)), v_email, v_phone)
    on conflict (org_id, email) do update set email = excluded.email returning id into v_guest;
  end if;

  perform set_config('saywa.booking_lang', p_lang, true);
  insert into public.bookings (id, org_id, property_id, unit_id, guest_id, quote_id, check_in, check_out, guests, currency,
    total_cents, deposit_cents, quoted_total_cents, status, expires_at, confirmed_at, guest_name, guest_phone, created_by, channel, channel_ref)
  values (v_id, p_org_id, v_prop, p_unit_id, v_guest, v_quote, p_check_in, p_check_out, p_guests,
    (priced ->> 'currency')::public.currency_code, v_total, v_deposit, (priced ->> 'totalCents')::integer,
    'confirmed', null, now(), v_name, v_phone, auth.uid(), p_channel, v_channel_ref);
  perform set_config('saywa.booking_lang', coalesce(v_prev, ''), true);

  -- The exclusion constraint is the authority on double booking: 23P01 when the dates are taken.
  insert into public.calendar_blocks (org_id, property_id, unit_id, period, source, booking_id, expires_at)
  values (p_org_id, v_prop, p_unit_id, daterange(p_check_in, p_check_out, '[)'), 'booking', v_id, null);

  -- The insert trigger queued "received" (to the guest) and "owner_booking": neither makes sense for a stay the owner typed in.
  update public.booking_email_events set attempted_at = clock_timestamp(), outcome = 'skipped', updated_at = clock_timestamp()
    where booking_id = v_id and org_id = p_org_id and event in ('received', 'owner_booking');
  if v_email is null then
    -- The nightly arrival job would otherwise queue an e-mail for a guest nobody can write to.
    insert into public.booking_email_events (org_id, booking_id, event, attempted_at, outcome)
    values (p_org_id, v_id, 'arrival', clock_timestamp(), 'skipped') on conflict do nothing;
  end if;

  perform public.save_stay_details(p_org_id, v_id, null, null, v_name, v_phone, p_lang, p_guests, null, '{}'::text[], p_note, p_remind_on);

  if v_paid > 0 then
    perform public.record_manual_payment(p_org_id, v_id, v_paid, p_payment_method, p_payment_reference, p_fx_rate_pen, p_payment_id);
  end if;

  return jsonb_build_object('ok', true, 'booking_id', v_id, 'total_cents', v_total,
    'quoted_total_cents', (priced ->> 'totalCents')::integer, 'paid_cents', v_paid, 'currency', priced ->> 'currency', 'replayed', false);
end;
$$;

revoke all on function public.create_calendar_booking(uuid,uuid,date,date,integer,text,text,text,text,integer,integer,public.payment_method,text,numeric,uuid,text,date,uuid,public.finance_channel,text) from public, anon;
grant execute on function public.create_calendar_booking(uuid,uuid,date,date,integer,text,text,text,text,integer,integer,public.payment_method,text,numeric,uuid,text,date,uuid,public.finance_channel,text) to authenticated;

create or replace function public.record_manual_payment(
  p_org_id uuid, p_booking_id uuid, p_amount_cents integer, p_method public.payment_method,
  p_reference text default null, p_fx_rate_pen numeric default null, p_payment_id uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings%rowtype; v_paid bigint; v_id uuid := coalesce(p_payment_id, gen_random_uuid()); v_ref text := nullif(btrim(p_reference), '');
  v_fx numeric; v_category uuid; v_guest text;
begin
  if p_org_id is null or not private.is_owner(p_org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_booking_id is null or p_amount_cents is null or p_amount_cents < 1 or p_method is null
     or p_method = 'mercado_pago' or (v_ref is not null and char_length(v_ref) > 200) then
    raise exception 'invalid input' using errcode = '22023';
  end if;
  select * into b from public.bookings where id = p_booking_id and org_id = p_org_id for update; -- lock order: booking, then payments
  if not found then
    raise exception 'booking not found' using errcode = '42501';
  end if;
  if b.status not in ('pending_payment', 'confirmed') then
    raise exception 'cannot register a payment on a % booking', b.status using errcode = '55000';
  end if;
  -- Idempotency: the client sends one id per form (a double click or a retry must not charge twice). The id is the payment's id and,
  -- through confirm_payment / the ledger insert, the income's external_ref, whose unique index is the last barrier.
  if p_payment_id is not null and exists (select 1 from public.payments where id = p_payment_id) then
    if exists (select 1 from public.payments where id = p_payment_id and booking_id = b.id and org_id = p_org_id) then
      return jsonb_build_object('ok', true, 'payment_id', p_payment_id, 'booking_status', b.status, 'replayed', true);
    end if;
    raise exception 'payment id already used' using errcode = '22023';
  end if;
  select coalesce(sum(amount_cents), 0) into v_paid from public.payments where booking_id = b.id and status = 'approved';
  if v_paid + p_amount_cents > b.total_cents then
    raise exception 'payment exceeds the total' using errcode = '22023';
  end if;

  if b.status = 'pending_payment' then
    -- The deposit: same rules and ledger entry as approving a guest's voucher. A voucher under review must be reviewed, not bypassed.
    if exists (select 1 from public.payments where booking_id = b.id and status = 'pending_review') then
      raise exception 'a voucher is under review' using errcode = '55000';
    end if;
    insert into public.payments (id, org_id, booking_id, amount_cents, currency, method, status, reference)
    values (v_id, p_org_id, b.id, p_amount_cents, b.currency, p_method, 'pending_review', v_ref);
    perform public.confirm_payment(p_org_id, v_id, p_fx_rate_pen);
    return jsonb_build_object('ok', true, 'payment_id', v_id, 'booking_status', 'confirmed', 'replayed', false);
  end if;

  -- The balance of a confirmed booking.
  if b.currency = 'PEN' then
    v_fx := null;
  else
    v_fx := coalesce(p_fx_rate_pen, (select e.fx_rate_pen from public.finance_entries e
      where e.org_id = p_org_id and e.currency = b.currency and e.fx_rate_pen is not null order by e.created_at desc, e.id desc limit 1));
    if v_fx is null or v_fx <= 0 or v_fx >= 100 then
      raise exception 'exchange rate required' using errcode = '22023';
    end if;
  end if;
  perform private.seed_finance_categories(p_org_id);
  select c.id into v_category from public.finance_categories c where c.org_id = p_org_id and c.system_key = 'rental';
  if v_category is null then
    raise exception 'rental category missing' using errcode = '55000';
  end if;
  select g.name into v_guest from public.guests g where g.id = b.guest_id and g.org_id = b.org_id;
  insert into public.payments (id, org_id, booking_id, amount_cents, currency, method, status, reference, reviewed_by, reviewed_at)
  values (v_id, p_org_id, b.id, p_amount_cents, b.currency, p_method, 'approved', v_ref, auth.uid(), now());
  insert into public.finance_entries (org_id, kind, category_id, occurred_on, amount_cents, currency, fx_rate_pen, unit_id, payment_method,
    counterparty, stay_start, stay_end, channel, guests, created_by, source, external_ref)
  values (b.org_id, 'income', v_category, (now() at time zone 'America/Lima')::date, p_amount_cents, b.currency, v_fx, b.unit_id,
    case p_method when 'yape' then 'yape_plin' when 'plin' then 'yape_plin' when 'bank_transfer' then 'bank_transfer'
      when 'cash' then 'cash' else 'other' end::public.finance_payment_method,
    v_guest, b.check_in, b.check_out, b.channel, case when b.guests <= 1000 then b.guests end, null, 'booking', v_id::text);
  return jsonb_build_object('ok', true, 'payment_id', v_id, 'booking_status', 'confirmed', 'replayed', false);
end;
$$;

commit;
