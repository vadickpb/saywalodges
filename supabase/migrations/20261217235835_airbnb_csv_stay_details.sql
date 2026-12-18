-- SD-1140. Additive wrapper: the existing save RPC replaces fields, so CSV fills
-- must lock the current row and merge inside the transaction, not in JavaScript.
-- No table/grant changes. Rollback: drop import_airbnb_stay_details(uuid,jsonb),
-- then fill_airbnb_stay_details(uuid,text,text,text,integer) from public.
begin;
create function public.fill_airbnb_stay_details(
  p_org_id uuid, p_code text, p_name text, p_phone text, p_party integer
) returns text language plpgsql security definer set search_path = '' as $$
declare
  s public.stay_details%rowtype;
  n integer;
begin
  if p_org_id is null or not coalesce(private.is_owner(p_org_id), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_code is null or p_code !~ '^HM[A-Z0-9]{4,18}$' then
    raise exception 'invalid input' using errcode = '22023';
  end if;
  -- Duplicate codes across feeds are ambiguous: never guess the unit.
  select count(*) into n from public.stay_details d
    join public.ical_feeds f on f.id = d.feed_id and f.org_id = d.org_id and f.channel = 'airbnb'
    where d.org_id = p_org_id and d.ref_code = p_code
      and exists (select 1 from public.calendar_blocks b where b.org_id = d.org_id and b.feed_id = d.feed_id and b.external_uid = d.external_uid);
  if n = 0 then return 'missing'; end if;
  if n > 1 then return 'error'; end if;
  select d.* into s from public.stay_details d
    join public.ical_feeds f on f.id = d.feed_id and f.org_id = d.org_id and f.channel = 'airbnb'
    where d.org_id = p_org_id and d.ref_code = p_code
      and exists (select 1 from public.calendar_blocks b where b.org_id = d.org_id and b.feed_id = d.feed_id and b.external_uid = d.external_uid)
    for update of d;
  if not found then return 'missing'; end if;
  -- Avoid even updating updated_at on repeat imports.
  if not ((s.guest_name is null and nullif(btrim(p_name), '') is not null)
      or (s.guest_phone is null and nullif(btrim(p_phone), '') is not null)
      or (s.party_size is null and p_party is not null)) then return 'complete'; end if;
  perform public.save_stay_details(p_org_id, null, s.feed_id, s.external_uid,
    coalesce(s.guest_name, p_name), coalesce(s.guest_phone, p_phone), s.lang,
    coalesce(s.party_size, p_party), s.arrival_time, s.requests, s.note, s.remind_on);
  return 'updated';
end;
$$;
revoke all on function public.fill_airbnb_stay_details(uuid,text,text,text,integer) from public, anon;
grant execute on function public.fill_airbnb_stay_details(uuid,text,text,text,integer) to authenticated;

-- Bounded batches avoid one HTTP round trip per CSV row. Each row has its own
-- exception boundary, so an invalid/deleted stay never rolls back its neighbors.
create function public.import_airbnb_stay_details(p_org_id uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; result jsonb := '[]'::jsonb; status text;
begin
  if p_org_id is null or not coalesce(private.is_owner(p_org_id), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid input' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 50 then
    raise exception 'invalid input' using errcode = '22023';
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      if jsonb_typeof(r) <> 'object' or not (r ?& array['code','name','phone','party'])
        or exists (select 1 from jsonb_object_keys(r) k where k not in ('code','name','phone','party')) then
        raise exception 'invalid input' using errcode = '22023';
      end if;
      status := public.fill_airbnb_stay_details(p_org_id, r->>'code', r->>'name', r->>'phone', (r->>'party')::integer);
    exception when others then status := 'error';
    end;
    result := result || jsonb_build_array(status);
  end loop;
  return result;
end;
$$;
revoke all on function public.import_airbnb_stay_details(uuid,jsonb) from public, anon;
grant execute on function public.import_airbnb_stay_details(uuid,jsonb) to authenticated;
commit;
