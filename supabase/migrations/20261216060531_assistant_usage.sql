-- SD-1142. Additive usage ledger; no conversation or guest data. Rollback: disable the assistant module;
-- retain this ledger for accounting rather than dropping production data.
create table public.assistant_usage (
  org_id uuid not null references public.organizations(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  messages integer not null default 0 check (messages between 0 and 100000),
  input_tokens bigint not null default 0 check (input_tokens between 0 and 1000000000000000),
  output_tokens bigint not null default 0 check (output_tokens between 0 and 1000000000000000),
  updated_at timestamptz not null default now(),
  primary key (org_id, month)
);
alter table public.assistant_usage enable row level security;
-- Intentionally no table policies/grants: owners access only the guarded RPCs.
revoke all on table public.assistant_usage from public, anon, authenticated;

create function public.assistant_consume(p_org_id uuid, p_limit integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_month date := date_trunc('month', now() at time zone 'America/Lima')::date;
  v_used integer;
begin
  if p_org_id is null or not private.is_owner(p_org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 0 or p_limit > 100000 then
    raise exception 'invalid limit' using errcode = '22023';
  end if;
  insert into public.assistant_usage(org_id, month) values (p_org_id, v_month) on conflict do nothing;
  -- Row lock serializes consumers, including the first concurrent insert. Refusals never increment.
  select messages into v_used from public.assistant_usage where org_id = p_org_id and month = v_month for update;
  if v_used >= p_limit then
    return jsonb_build_object('ok', false, 'used', v_used, 'limit', p_limit);
  end if;
  update public.assistant_usage set messages = messages + 1, updated_at = now() where org_id = p_org_id and month = v_month
    returning messages into v_used;
  return jsonb_build_object('ok', true, 'used', v_used, 'limit', p_limit);
end;
$$;

create function public.assistant_record_tokens(p_org_id uuid, p_input bigint, p_output bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_month date := date_trunc('month', now() at time zone 'America/Lima')::date;
begin
  if p_org_id is null or not private.is_owner(p_org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_input is null or p_output is null or p_input < 0 or p_output < 0 or p_input > 1000000000 or p_output > 1000000000 then
    raise exception 'invalid tokens' using errcode = '22023';
  end if;
  insert into public.assistant_usage(org_id, month, input_tokens, output_tokens) values (p_org_id, v_month, p_input, p_output)
  on conflict (org_id, month) do update set
    input_tokens = least(1000000000000000, public.assistant_usage.input_tokens + excluded.input_tokens),
    output_tokens = least(1000000000000000, public.assistant_usage.output_tokens + excluded.output_tokens), updated_at = now();
end;
$$;

create function public.assistant_usage_summary(p_org_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_month date := date_trunc('month', now() at time zone 'America/Lima')::date; v_result jsonb;
begin
  if p_org_id is null or not private.is_owner(p_org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select jsonb_build_object('month', month, 'messages', messages, 'input_tokens', input_tokens, 'output_tokens', output_tokens)
    into v_result from public.assistant_usage where org_id = p_org_id and month = v_month;
  return coalesce(v_result, jsonb_build_object('month', v_month, 'messages', 0, 'input_tokens', 0, 'output_tokens', 0));
end;
$$;
revoke all on function public.assistant_consume(uuid, integer) from public, anon, authenticated, service_role;
revoke all on function public.assistant_record_tokens(uuid, bigint, bigint) from public, anon, authenticated, service_role;
revoke all on function public.assistant_usage_summary(uuid) from public, anon, authenticated, service_role;
grant execute on function public.assistant_consume(uuid, integer) to authenticated;
grant execute on function public.assistant_record_tokens(uuid, bigint, bigint) to authenticated;
grant execute on function public.assistant_usage_summary(uuid) to authenticated;
