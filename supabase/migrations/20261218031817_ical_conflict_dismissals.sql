-- SD-1156. Additive: leave the deployed sync/alert functions unchanged.
-- Rollback: drop the trigger, both public RPCs, private trigger function, then the table.
begin;
create table public.ical_conflict_dismissals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  feed_id uuid not null,
  external_uid text not null check (external_uid ~ '^[a-f0-9]{64}$'),
  period daterange not null check (not isempty(period) and lower_inc(period) and not upper_inc(period)
    and not lower_inf(period) and not upper_inf(period) and isfinite(lower(period)) and isfinite(upper(period))),
  dismissed_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (feed_id, org_id) references public.ical_feeds(id, org_id) on delete cascade,
  unique (feed_id, external_uid, period)
);
create index ical_conflict_dismissals_org_idx on public.ical_conflict_dismissals(org_id);
alter table public.ical_conflict_dismissals enable row level security;
create policy ical_conflict_dismissals_owner on public.ical_conflict_dismissals
  for select to authenticated using (private.is_owner(org_id));
revoke all on public.ical_conflict_dismissals from public, anon, authenticated, service_role;
grant select on public.ical_conflict_dismissals to authenticated;

create function public.dismiss_ical_conflict(p_org_id uuid, p_conflict_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare c public.sync_conflicts%rowtype;
begin
  if p_org_id is null or not coalesce(private.is_owner(p_org_id), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into c from public.sync_conflicts where id = p_conflict_id and org_id = p_org_id;
  if not found then
    -- Keep the source ID as the dismissal ID to recognize repeat submissions,
    -- while giving missing and foreign IDs the same generic rejection.
    if exists (select 1 from public.ical_conflict_dismissals where id = p_conflict_id and org_id = p_org_id) then
      return true;
    end if;
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- The existing sync also locks this row: serialize dismissal with recalculation.
  perform 1 from public.ical_feeds where id = c.feed_id and org_id = p_org_id for update;
  if not found then return true; end if;
  insert into public.ical_conflict_dismissals(id, org_id, feed_id, external_uid, period)
    values (c.id, c.org_id, c.feed_id, c.external_uid, c.period) on conflict do nothing;
  delete from public.sync_conflicts where feed_id = c.feed_id and org_id = p_org_id
    and external_uid = c.external_uid and period = c.period;
  return true;
exception when others then
  raise exception 'not allowed' using errcode = '42501';
end;
$$;
create function public.restore_ical_conflict(p_org_id uuid, p_dismissal_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare d public.ical_conflict_dismissals%rowtype;
begin
  if p_org_id is null or not coalesce(private.is_owner(p_org_id), false) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into d from public.ical_conflict_dismissals where id = p_dismissal_id and org_id = p_org_id;
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  perform 1 from public.ical_feeds where id = d.feed_id and org_id = p_org_id for update;
  delete from public.ical_conflict_dismissals where id = d.id and org_id = p_org_id;
  return true;
exception when others then
  raise exception 'not allowed' using errcode = '42501';
end;
$$;
revoke all on function public.dismiss_ical_conflict(uuid,uuid), public.restore_ical_conflict(uuid,uuid) from public, anon;
grant execute on function public.dismiss_ical_conflict(uuid,uuid), public.restore_ical_conflict(uuid,uuid) to authenticated;

create function private.skip_dismissed_ical_conflict() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.ical_conflict_dismissals d
    where d.feed_id = new.feed_id and d.org_id = new.org_id
      and d.external_uid = new.external_uid and d.period = new.period) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function private.skip_dismissed_ical_conflict() from public, anon, authenticated;
create trigger skip_dismissed_ical_conflict before insert on public.sync_conflicts
  for each row execute function private.skip_dismissed_ical_conflict();
commit;
