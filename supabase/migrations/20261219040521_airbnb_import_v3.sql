-- SD-1161: record deposited amounts and repair prior CSV incomes on re-import.
-- Corrections refresh dates, currency and FX while retaining known guests when the CSV omits them.
-- Additive, same signature and legacy behavior. Rollback: restore the function body from
-- 20261106120000_airbnb_import_net_income.sql (corrected amounts are retained).

create or replace function public.import_airbnb_history(p_org_id uuid, p_rows jsonb, p_fx_rate_pen numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_rental uuid;
  v_income_cat uuid;
  v_today date := (now() at time zone 'America/Lima')::date;
  v_inserted int := 0;
  v_duplicates int := 0;
  v_updated int := 0;
  v_amount bigint;
  v_note text;
  v_future int := 0;
  v_overlap int := 0;
  v_fee_count int := 0;
begin
  if p_org_id is null or not coalesce(private.is_owner(p_org_id), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 5000 then
    raise exception 'invalid rows' using errcode = '22023';
  end if;
  if p_fx_rate_pen is not null and (p_fx_rate_pen <= 0 or p_fx_rate_pen >= 100) then
    raise exception 'invalid exchange rate' using errcode = '22023';
  end if;

  perform private.seed_finance_categories(p_org_id);
  select c.id into v_income_cat from public.finance_categories c where c.org_id = p_org_id and c.system_key = 'rental';
  if v_income_cat is null then
    raise exception 'category missing' using errcode = '55000';
  end if;

  for r in
    select * from jsonb_to_recordset(p_rows) as x(
      ref text, unit_id uuid, stay_start date, stay_end date, occurred_on date,
      guest text, guests integer, currency text, gross_cents bigint, fee_cents bigint, net_cents bigint, adjust_cents bigint, fast_fee_cents bigint)
  loop
    if r.ref is null or r.ref !~ '^[A-Za-z0-9]{6,30}$'
       or r.unit_id is null or r.stay_start is null or r.stay_end is null or r.stay_end <= r.stay_start
       or r.occurred_on is null or r.currency is null or r.currency not in ('PEN', 'USD')
       or r.gross_cents is null or r.gross_cents <= 0 or r.gross_cents > 2000000000
       or coalesce(r.fee_cents, 0) < 0 or coalesce(r.fee_cents, 0) >= r.gross_cents
       or (r.net_cents is not null and r.net_cents not between 1 and r.gross_cents)
       or (r.adjust_cents is not null and r.adjust_cents not between -r.gross_cents and 0)
       or (r.fast_fee_cents is not null and r.fast_fee_cents not between 0 and coalesce(r.fee_cents, 0))
       or (r.guests is not null and r.guests not between 1 and 1000) then
      raise exception 'invalid row' using errcode = '22023';
    end if;
    if r.currency = 'USD' and p_fx_rate_pen is null then
      raise exception 'exchange rate required' using errcode = '22023';
    end if;
    if not exists (select 1 from public.units u where u.id = r.unit_id and u.org_id = p_org_id) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    if r.stay_end > v_today then
      v_future := v_future + 1;
      continue;
    end if;

    -- Same unit + same stay + channel airbnb already in the ledger from another source (typed by hand or
    -- completed from iCal): skip, so the stay is never counted twice.
    if exists (select 1 from public.finance_entries e
                where e.org_id = p_org_id and e.kind = 'income' and e.unit_id = r.unit_id
                  and e.stay_start = r.stay_start and e.stay_end = r.stay_end and e.channel = 'airbnb'
                  and e.external_ref is distinct from 'airbnb:' || r.ref) then
      v_overlap := v_overlap + 1;
      continue;
    end if;

    -- A different source owning this reference is never modified or duplicated.
    if exists (select 1 from public.finance_entries e where e.org_id = p_org_id
      and e.external_ref = 'airbnb:' || r.ref and e.source <> 'airbnb_csv') then
      v_duplicates := v_duplicates + 1;
      continue;
    end if;
    v_amount := coalesce(r.net_cents, r.gross_cents - coalesce(r.fee_cents, 0));
    v_note := case when coalesce(r.fee_cents, 0) > 0 then 'Bruto ' || (r.gross_cents / 100.0)::numeric(14,2)::text
        || ' · Comisión Airbnb ' || (r.fee_cents / 100.0)::numeric(14,2)::text || ' ' || r.currency end;
    if r.net_cents is not null then
      v_note := left('Bruto ' || (r.gross_cents / 100.0)::numeric(14,2)::text
        || ' · Comisión Airbnb ' || (coalesce(r.fee_cents, 0) / 100.0)::numeric(14,2)::text
        || case when coalesce(r.adjust_cents, 0) <> 0 then ' · Ajuste ' || (r.adjust_cents / 100.0)::numeric(14,2)::text else '' end
        || ' · Depositado ' || (r.net_cents / 100.0)::numeric(14,2)::text || ' ' || r.currency, 1000);
    end if;

    v_rental := null;
    insert into public.finance_entries (
      org_id, kind, category_id, occurred_on, amount_cents, currency, fx_rate_pen, unit_id, payment_method,
      counterparty, note, stay_start, stay_end, channel, guests, created_by, source, external_ref
    ) values (
      p_org_id, 'income', v_income_cat, r.occurred_on, v_amount::integer, r.currency::public.currency_code,
      case when r.currency = 'USD' then p_fx_rate_pen end, r.unit_id, 'platform',
      nullif(left(btrim(r.guest), 200), ''),
      v_note,
      r.stay_start, r.stay_end, 'airbnb', r.guests, null,
      'airbnb_csv', 'airbnb:' || r.ref
    ) on conflict (org_id, source, external_ref) where external_ref is not null do nothing
    returning id into v_rental;

    if v_rental is null then
      update public.finance_entries e set amount_cents = v_amount::integer, note = v_note,
        stay_start = r.stay_start, stay_end = r.stay_end, unit_id = r.unit_id,
        guests = coalesce(r.guests, e.guests),
        counterparty = coalesce(nullif(left(btrim(r.guest), 200), ''), e.counterparty),
        occurred_on = r.occurred_on, currency = r.currency::public.currency_code,
        fx_rate_pen = case when r.currency = 'USD' then p_fx_rate_pen end
      where e.org_id = p_org_id and e.source = 'airbnb_csv' and e.external_ref = 'airbnb:' || r.ref
        and (e.amount_cents is distinct from v_amount or e.stay_start is distinct from r.stay_start
          or e.stay_end is distinct from r.stay_end or e.unit_id is distinct from r.unit_id
          or e.occurred_on is distinct from r.occurred_on or e.currency::text is distinct from r.currency
          or e.fx_rate_pen is distinct from (case when r.currency = 'USD' then p_fx_rate_pen end)
          or e.guests is distinct from coalesce(r.guests, e.guests)
          or e.counterparty is distinct from coalesce(nullif(left(btrim(r.guest), 200), ''), e.counterparty)
          or e.note is distinct from v_note)
      returning e.id into v_rental;
      if v_rental is not null then v_updated := v_updated + 1;
      else v_duplicates := v_duplicates + 1; end if;
      continue;
    end if;
    v_inserted := v_inserted + 1;

    if coalesce(r.fee_cents, 0) > 0 then v_fee_count := v_fee_count + 1; end if;
  end loop;

  return jsonb_build_object('updated', v_updated, 'inserted', v_inserted, 'duplicates', v_duplicates,
    'skipped_future', v_future, 'skipped_overlap', v_overlap, 'commissions', v_fee_count);
end;
$$;

revoke all on function public.import_airbnb_history(uuid, jsonb, numeric) from public, anon;
grant execute on function public.import_airbnb_history(uuid, jsonb, numeric) to authenticated;
