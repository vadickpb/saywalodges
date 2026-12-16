-- SD-1145: optional e-mail in manual bookings; same signature, owner checks and pricing.
-- Recreates public.create_manual_booking: optional e-mail, rejecting invisible/bidi/control characters when present.
-- Recreates public.confirm_payment and public.record_manual_payment: v_guest := coalesce(v_guest, b.guest_name)
-- keeps a counterparty in Finanzas when there is no guest row.
-- Recreates private.enqueue_booking_email: received/confirmed/rejected are skipped when guest_id is null.
-- Additive. Rollback: restore these function bodies from their preceding migrations.
begin;

create or replace function public.create_manual_booking(
  p_org_id uuid, p_unit_id uuid, p_check_in date, p_check_out date, p_guests integer,
  p_guest_name text, p_guest_email text, p_guest_phone text default null, p_lang text default 'es'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(p_guest_name);
  v_email text := nullif(lower(btrim(p_guest_email)), '');
  v_phone text := nullif(btrim(p_guest_phone), '');
  v_today date := (now() at time zone 'America/Lima')::date;
  priced jsonb; v_guest uuid; v_quote uuid; v_id uuid := gen_random_uuid(); v_expires timestamptz; v_hold integer;
  v_prev text := current_setting('saywa.booking_lang', true);
begin
  if p_org_id is null or not private.is_owner(p_org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_unit_id is null or p_check_in is null or p_check_out is null or p_guests is null or p_lang is null or p_lang not in ('es','en')
     or p_guest_name ~ U&'[\0001-\001f\007f-\009f\00ad\200b-\200f\2028-\202e\2060-\2064\2066-\206f\feff]'
     or p_guest_email ~ U&'[\0001-\001f\007f-\009f\00ad\200b-\200f\2028-\202e\2060-\2064\2066-\206f\feff]'
     or v_name is null or char_length(v_name) not between 1 and 200
     or (v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'))
     or (v_phone is not null and (char_length(v_phone) not between 5 and 30 or v_phone !~ '^[0-9+() -]+$'))
     or p_check_out <= p_check_in or p_check_in < v_today - 1 or p_check_out - p_check_in > 90 or p_check_out > v_today + 731 then
    raise exception 'invalid input' using errcode = '22023';
  end if;

  -- The unit must belong to the organization BEFORE pricing: pricing errors would otherwise describe another tenant's units.
  if not exists (select 1 from public.units where id = p_unit_id and org_id = p_org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  priced := private.price_stay(p_unit_id, p_check_in, p_check_out, p_guests);
  if not (priced ->> 'ok')::boolean then return priced; end if;

  perform private.release_expired_holds(p_unit_id);
  select booking_hold_minutes into v_hold from public.properties where id = (priced ->> 'propertyId')::uuid and org_id = p_org_id;
  v_expires := now() + make_interval(mins => coalesce(v_hold, 120));

  insert into public.quotes (org_id, property_id, unit_id, token, check_in, check_out, guests, currency,
    total_cents, deposit_cents, breakdown, expires_at, created_by, is_public)
  values (p_org_id, (priced ->> 'propertyId')::uuid, p_unit_id, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
    p_check_in, p_check_out, p_guests, (priced ->> 'currency')::public.currency_code, (priced ->> 'totalCents')::integer,
    (priced ->> 'depositCents')::integer, priced -> 'breakdown', v_expires, auth.uid(), false)
  returning id into v_quote;

  if v_email is not null then
    insert into public.guests (org_id, name, email, phone) values (p_org_id, v_name, v_email, v_phone)
    on conflict (org_id, email) do update set email = excluded.email returning id into v_guest;
  end if;

  perform set_config('saywa.booking_lang', p_lang, true);
  insert into public.bookings (id, org_id, property_id, unit_id, guest_id, quote_id, check_in, check_out, guests, currency,
    total_cents, deposit_cents, status, expires_at, guest_name, guest_phone)
  values (v_id, p_org_id, (priced ->> 'propertyId')::uuid, p_unit_id, v_guest, v_quote, p_check_in, p_check_out, p_guests,
    (priced ->> 'currency')::public.currency_code, (priced ->> 'totalCents')::integer, (priced ->> 'depositCents')::integer,
    'pending_payment', v_expires, v_name, v_phone);
  perform set_config('saywa.booking_lang', coalesce(v_prev, ''), true);

  -- The exclusion constraint is the authority on double booking: 23P01 when the dates are taken.
  insert into public.calendar_blocks (org_id, property_id, unit_id, period, source, booking_id, expires_at)
  values (p_org_id, (priced ->> 'propertyId')::uuid, p_unit_id, daterange(p_check_in, p_check_out, '[)'), 'booking', v_id, v_expires);

  if v_email is null then
    -- Keep owner_booking queued, as before; only guest notifications are skipped.
    update public.booking_email_events set attempted_at = clock_timestamp(), outcome = 'skipped', updated_at = clock_timestamp()
      where booking_id = v_id and org_id = p_org_id and event = 'received';
    insert into public.booking_email_events (org_id, booking_id, event, attempted_at, outcome)
    values (p_org_id, v_id, 'arrival', clock_timestamp(), 'skipped') on conflict do nothing;
  end if;

  return jsonb_build_object('ok', true, 'booking_id', v_id, 'expires_at', v_expires,
    'total_cents', (priced ->> 'totalCents')::integer, 'deposit_cents', (priced ->> 'depositCents')::integer,
    'currency', priced ->> 'currency');
end;
$$;

create or replace function public.confirm_payment(p_org_id uuid, p_payment_id uuid, p_fx_rate_pen numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking uuid;
  v_fx numeric;
  v_category uuid;
  v_guest text;
  b public.bookings%rowtype;
  p public.payments%rowtype;
begin
  if p_org_id is null or not private.is_owner(p_org_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select booking_id into v_booking from public.payments where id = p_payment_id and org_id = p_org_id;
  if v_booking is null then
    raise exception 'payment not found' using errcode = '42501';
  end if;
  -- Lock order everywhere: booking row, then payment row.
  select * into b from public.bookings where id = v_booking and org_id = p_org_id for update;
  select * into p from public.payments where id = p_payment_id and org_id = p_org_id for update;

  if p.status = 'approved' then -- idempotent replay: the income was written the first time
    return jsonb_build_object('booking_id', b.id, 'booking_status', b.status, 'replayed', true);
  end if;
  if p.status <> 'pending_review' or b.status <> 'pending_payment' then
    raise exception 'cannot confirm payment % of booking %', p.status, b.status using errcode = '55000';
  end if;
  if p.amount_cents < b.deposit_cents then
    raise exception 'payment is below the required deposit' using errcode = '22023';
  end if;

  if p.currency = 'PEN' then
    v_fx := null; -- the ledger forbids a rate on soles
  else
    v_fx := coalesce(p_fx_rate_pen, (
      select e.fx_rate_pen from public.finance_entries e
       where e.org_id = p_org_id and e.currency = p.currency and e.fx_rate_pen is not null
       order by e.created_at desc, e.id desc limit 1));
    if v_fx is null or v_fx <= 0 or v_fx >= 100 then
      raise exception 'exchange rate required' using errcode = '22023';
    end if;
  end if;

  perform private.seed_finance_categories(p_org_id); -- idempotent; guarantees the built-in rental category
  select c.id into v_category from public.finance_categories c
   where c.org_id = p_org_id and c.system_key = 'rental';
  if v_category is null then
    raise exception 'rental category missing' using errcode = '55000';
  end if;
  select g.name into v_guest from public.guests g where g.id = b.guest_id and g.org_id = b.org_id;
  v_guest := coalesce(v_guest, b.guest_name);

  update public.payments set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
    where id = p.id;
  update public.bookings set status = 'confirmed', confirmed_at = now(), expires_at = null
    where id = b.id;
  update public.calendar_blocks set expires_at = null where booking_id = b.id and source = 'booking';

  insert into public.finance_entries (
    org_id, kind, category_id, occurred_on, amount_cents, currency, fx_rate_pen, unit_id, payment_method,
    counterparty, stay_start, stay_end, channel, guests, created_by, source, external_ref
  ) values (
    b.org_id, 'income', v_category, (p.created_at at time zone 'America/Lima')::date, p.amount_cents, p.currency,
    v_fx, b.unit_id,
    case p.method
      when 'yape' then 'yape_plin' when 'plin' then 'yape_plin' when 'bank_transfer' then 'bank_transfer'
      when 'cash' then 'cash' else 'other' end::public.finance_payment_method,
    v_guest, b.check_in, b.check_out, 'direct', case when b.guests <= 1000 then b.guests end, null, 'booking', p.id::text
  ) on conflict (org_id, source, external_ref) where external_ref is not null do nothing;

  return jsonb_build_object('booking_id', b.id, 'booking_status', 'confirmed', 'replayed', false);
end;
$$;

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
  v_guest := coalesce(v_guest, b.guest_name);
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

create or replace function private.enqueue_booking_email() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_booking uuid;
begin
  if tg_table_name = 'bookings' then
    v_booking := new.id;
    if tg_op = 'INSERT' then
      insert into public.booking_email_events(org_id,booking_id,event)
      values (new.org_id,new.id,'received'),(new.org_id,new.id,'owner_booking') on conflict do nothing;
    elsif new.status = 'confirmed' and old.status <> 'confirmed' then
      insert into public.booking_email_events(org_id,booking_id,event)
      values (new.org_id,new.id,'confirmed') on conflict do nothing;
    end if;
  else
    v_booking := new.booking_id;
    if new.voucher_path is not null and (tg_op = 'INSERT' or old.voucher_path is null) then
      insert into public.booking_email_events(org_id,booking_id,payment_id,event)
      values (new.org_id,new.booking_id,new.id,'owner_voucher') on conflict do nothing;
    end if;
    if new.status = 'rejected' and (tg_op = 'INSERT' or old.status <> 'rejected') then
      insert into public.booking_email_events(org_id,booking_id,payment_id,event)
      values (new.org_id,new.booking_id,new.id,'rejected') on conflict do nothing;
    end if;
  end if;
  -- Later confirmation/rejection must also skip guest mail when no guest row exists.
  update public.booking_email_events e
    set attempted_at = clock_timestamp(), outcome = 'skipped', updated_at = clock_timestamp()
    where e.booking_id = v_booking
      and e.org_id = new.org_id and e.event in ('received', 'confirmed', 'rejected') and e.attempted_at is null
      and exists (select 1 from public.bookings b where b.id = e.booking_id and b.org_id = e.org_id and b.guest_id is null);
  return new;
end;
$$;

revoke all on function public.create_manual_booking(uuid,uuid,date,date,integer,text,text,text,text) from public, anon;
grant execute on function public.create_manual_booking(uuid,uuid,date,date,integer,text,text,text,text) to authenticated;

commit;
