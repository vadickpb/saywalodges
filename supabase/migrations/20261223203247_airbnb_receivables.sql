-- SD-1166. Additive; rollback requires exporting receivables before dropping the table/RPC.
create table public.airbnb_receivables (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  ref_code text not null check (ref_code ~ '^[A-Z0-9]{6,20}$'),
  unit_id uuid,
  stay_start date not null,
  stay_end date not null check (stay_end > stay_start),
  currency text not null check (currency in ('PEN', 'USD')),
  -- At most 5000 rows: this upper bound keeps summed cents exactly representable in JS.
  net_cents bigint not null check (net_cents between 0 and 1000000000000),
  gross_cents bigint not null check (gross_cents between 0 and 1000000000000),
  fee_cents bigint not null check (fee_cents between 0 and 1000000000000),
  expected_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, ref_code),
  foreign key (unit_id, org_id) references public.units(id, org_id) on delete set null (unit_id)
);
create index airbnb_receivables_unit_idx on public.airbnb_receivables(unit_id, org_id);
create trigger airbnb_receivables_updated_at before update on public.airbnb_receivables
  for each row execute function private.touch_finance_updated_at();
alter table public.airbnb_receivables enable row level security;
create policy airbnb_receivables_select on public.airbnb_receivables for select to authenticated
  using (private.is_owner(org_id));
revoke all on public.airbnb_receivables from public, anon, authenticated;
grant select on public.airbnb_receivables to authenticated;
grant all on public.airbnb_receivables to service_role;

create function public.sync_airbnb_receivables(p_org_id uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  j jsonb; r record; k text; refs text[] := '{}';
  v_inserted integer := 0; v_updated integer := 0; v_removed integer := 0;
begin
  if p_org_id is null or not coalesce(private.is_owner(p_org_id), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid rows' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 5000 then
    raise exception 'invalid rows' using errcode = '22023';
  end if;
  -- Serialize snapshots for the same organization, including an initially empty table.
  perform id from public.organizations where id = p_org_id for update;
  for j in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(j) <> 'object' then raise exception 'invalid row' using errcode = '22023'; end if;
    if exists (select 1 from jsonb_object_keys(j) key where key not in
      ('ref_code','unit_id','stay_start','stay_end','currency','net_cents','gross_cents','fee_cents','expected_on')) then
      raise exception 'invalid row' using errcode = '22023';
    end if;
    foreach k in array array['ref_code','stay_start','stay_end','currency'] loop
      if jsonb_typeof(j->k) is distinct from 'string' then raise exception 'invalid row' using errcode = '22023'; end if;
    end loop;
    foreach k in array array['net_cents','gross_cents','fee_cents'] loop
      if jsonb_typeof(j->k) is distinct from 'number' or (j->>k) !~ '^[0-9]{1,13}$'
        or (j->>k)::numeric > 1000000000000 then raise exception 'invalid row' using errcode = '22023'; end if;
    end loop;
    if (j->>'ref_code') !~ '^[A-Z0-9]{6,20}$' or (j->>'currency') not in ('PEN','USD')
      or (j->>'stay_start') !~ '^\d{4}-\d{2}-\d{2}$' or (j->>'stay_end') !~ '^\d{4}-\d{2}-\d{2}$'
      or (j->>'expected_on' is not null and (jsonb_typeof(j->'expected_on') <> 'string' or (j->>'expected_on') !~ '^\d{4}-\d{2}-\d{2}$'))
      or (j->>'unit_id' is not null and jsonb_typeof(j->'unit_id') <> 'string') then
      raise exception 'invalid row' using errcode = '22023';
    end if;
    begin
      select * into r from jsonb_to_record(j) as x(ref_code text, unit_id uuid, stay_start date,
        stay_end date, currency text, net_cents bigint, gross_cents bigint, fee_cents bigint, expected_on date);
    exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format then
      raise exception 'invalid row' using errcode = '22023';
    end;
    if r.stay_end <= r.stay_start or r.ref_code = any(refs) then raise exception 'invalid row' using errcode = '22023'; end if;
    if r.unit_id is not null and not exists (select 1 from public.units where id = r.unit_id and org_id = p_org_id) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    refs := array_append(refs, r.ref_code);
    if exists (select 1 from public.airbnb_receivables where org_id = p_org_id and ref_code = r.ref_code) then
      v_updated := v_updated + 1;
    else v_inserted := v_inserted + 1; end if;
    insert into public.airbnb_receivables(org_id, ref_code, unit_id, stay_start, stay_end, currency, net_cents, gross_cents, fee_cents, expected_on)
      values(p_org_id, r.ref_code, r.unit_id, r.stay_start, r.stay_end, r.currency, r.net_cents, r.gross_cents, r.fee_cents, r.expected_on)
      on conflict (org_id, ref_code) do update set unit_id = excluded.unit_id, stay_start = excluded.stay_start,
        stay_end = excluded.stay_end, currency = excluded.currency, net_cents = excluded.net_cents,
        gross_cents = excluded.gross_cents, fee_cents = excluded.fee_cents, expected_on = excluded.expected_on;
  end loop;
  delete from public.airbnb_receivables where org_id = p_org_id and not (ref_code = any(refs));
  get diagnostics v_removed = row_count;
  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'removed', v_removed);
end;
$$;
revoke all on function public.sync_airbnb_receivables(uuid, jsonb) from public, anon;
grant execute on function public.sync_airbnb_receivables(uuid, jsonb) to authenticated;
