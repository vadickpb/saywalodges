-- SD-1155. Additive RPC; old CSV clients remain compatible.
-- Rollback: drop function public.match_airbnb_stay_details(uuid,jsonb,boolean).
begin;
create function public.match_airbnb_stay_details(p_org_id uuid, p_rows jsonb, p_apply boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r jsonb; result jsonb := '[]'; outcome text; method text;
  b public.calendar_blocks%rowtype; candidate public.calendar_blocks%rowtype;
  s public.stay_details%rowtype; n integer; unit uuid; start_date date; end_date date;
begin
  if p_org_id is null or not coalesce(private.is_owner(p_org_id), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_apply is null or p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid input' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 50 then
    raise exception 'invalid input' using errcode = '22023';
  end if;
  -- Validate every supplied unit before processing any row, even code matches.
  for r in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(r) <> 'object' or not (r ?& array['code','name','phone','party','unit','start','end'])
      or exists (select 1 from jsonb_object_keys(r) k where k not in ('code','name','phone','party','unit','start','end')) then
      raise exception 'invalid input' using errcode = '22023';
    end if;
    if r->>'unit' is not null and not exists (
      select 1 from public.units u where u.id = (r->>'unit')::uuid and u.org_id = p_org_id
    ) then raise exception 'not allowed' using errcode = '42501'; end if;
  end loop;
  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      if coalesce(r->>'code', '') !~ '^HM[A-Z0-9]{4,18}$'
        or jsonb_typeof(r->'code') <> 'string'
        or jsonb_typeof(r->'name') not in ('string','null')
        or jsonb_typeof(r->'phone') not in ('string','null')
        or jsonb_typeof(r->'party') not in ('number','null')
        or (r->>'party' is not null and r->>'party' !~ '^[0-9]+$')
        or coalesce(r->>'start','') !~ '^\d{4}-\d{2}-\d{2}$'
        or coalesce(r->>'end','') !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'invalid input' using errcode = '22023';
      end if;
      unit := (r->>'unit')::uuid; start_date := (r->>'start')::date; end_date := (r->>'end')::date;
      if end_date <= start_date then raise exception 'invalid input' using errcode = '22023'; end if;
      n := 0; method := 'code'; outcome := null;
      -- Lock live source rows before details, preventing removal/date changes during confirmation.
      for candidate in select c.* from public.calendar_blocks c
        join public.ical_feeds f on f.id = c.feed_id and f.org_id = c.org_id and f.channel = 'airbnb'
        join public.stay_details d on d.feed_id = c.feed_id and d.external_uid = c.external_uid and d.org_id = c.org_id
        where c.org_id = p_org_id and c.source = 'ical' and c.derived_from is null and not c.is_echo
          and d.ref_code = r->>'code'
        order by c.id for update of c
      loop n := n + 1; b := candidate; end loop;
      if n = 0 then
        method := 'dates';
        if unit is null then method := 'unmapped'; outcome := 'missing';
        else
          for candidate in select c.* from public.calendar_blocks c
            join public.ical_feeds f on f.id = c.feed_id and f.org_id = c.org_id and f.channel = 'airbnb'
            where c.org_id = p_org_id and c.unit_id = unit and c.source = 'ical'
              and c.derived_from is null and not c.is_echo and c.period = daterange(start_date,end_date,'[)')
            order by c.id for update of c
          loop n := n + 1; b := candidate; end loop;
        end if;
      end if;
      if outcome is null then
        if n = 0 then outcome := 'missing'; method := 'missing';
        elsif n > 1 then outcome := 'error'; method := 'ambiguous';
        else
          -- A source block may have no stay_details at all when iCal supplied no hints.
          if p_apply then
            insert into public.stay_details(org_id,feed_id,external_uid)
            values(p_org_id,b.feed_id,b.external_uid)
            on conflict (feed_id,external_uid) where feed_id is not null do nothing;
          end if;
          select * into s from public.stay_details d where d.org_id = p_org_id
            and d.feed_id = b.feed_id and d.external_uid = b.external_uid for update;
          if s.ref_code is not null and s.ref_code <> r->>'code' then
            outcome := 'missing'; method := 'conflict';
          elsif s.ref_code is not null and s.guest_name is not null and s.guest_phone is not null and s.party_size is not null then
            outcome := 'complete';
          elsif s.ref_code is not null and not (
            (s.guest_name is null and nullif(btrim(r->>'name'),'') is not null)
            or (s.guest_phone is null and nullif(btrim(r->>'phone'),'') is not null)
            or (s.party_size is null and r->>'party' is not null)) then outcome := 'complete';
          elsif not p_apply then outcome := 'ready';
          else
            perform public.save_stay_details(p_org_id,null,b.feed_id,b.external_uid,
              coalesce(s.guest_name,r->>'name'),coalesce(s.guest_phone,r->>'phone'),coalesce(s.lang,'es'),
              coalesce(s.party_size,(r->>'party')::integer),s.arrival_time,coalesce(s.requests,'{}'),s.note,s.remind_on);
            update public.stay_details set ref_code = coalesce(ref_code,r->>'code')
              where org_id = p_org_id and feed_id = b.feed_id and external_uid = b.external_uid;
            outcome := 'updated';
          end if;
        end if;
      end if;
    exception when others then outcome := 'error'; method := 'error';
    end;
    result := result || jsonb_build_array(jsonb_build_object('status',outcome,'match',method));
  end loop;
  return result;
end;
$$;
revoke all on function public.match_airbnb_stay_details(uuid,jsonb,boolean) from public, anon;
grant execute on function public.match_airbnb_stay_details(uuid,jsonb,boolean) to authenticated;
commit;
