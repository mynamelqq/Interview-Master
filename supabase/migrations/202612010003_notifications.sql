create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 100),
  body text not null check (char_length(trim(body)) between 1 and 2000),
  target_user_id uuid references auth.users(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index notifications_target_created_idx on public.notifications(target_user_id, created_at desc);
create index notifications_created_idx on public.notifications(created_at desc);

create table public.notification_reads (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, user_id)
);
create index notification_reads_user_idx on public.notification_reads(user_id);

alter table public.notifications enable row level security;
alter table public.notification_reads enable row level security;

revoke all on public.notifications from anon, authenticated;
revoke all on public.notification_reads from anon, authenticated;
grant select, insert on public.notifications to authenticated;
grant select, insert on public.notification_reads to authenticated;

create policy notifications_visible on public.notifications for select to authenticated
  using (target_user_id is null or target_user_id = (select auth.uid()));
create policy notifications_admin_publish on public.notifications for insert to authenticated
  with check (public.is_admin() and created_by = (select auth.uid()));
create policy notification_reads_owner on public.notification_reads for select to authenticated
  using (user_id = (select auth.uid()));
create policy notification_reads_insert on public.notification_reads for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (
    select 1 from public.notifications n where n.id = notification_id
      and (n.target_user_id is null or n.target_user_id = (select auth.uid()))
  ));

create function public.get_my_notifications() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user_id uuid := auth.uid();
  v_result jsonb;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(row_to_json(recent)::jsonb order by recent.created_at desc)
      from (
        select n.id, n.title, n.body, n.created_at, r.read_at
        from public.notifications n
        left join public.notification_reads r on r.notification_id = n.id and r.user_id = v_user_id
        where n.target_user_id is null or n.target_user_id = v_user_id
        order by n.created_at desc limit 100
      ) recent
    ), '[]'::jsonb),
    'unread_count', (
      select count(*) from public.notifications n
      where (n.target_user_id is null or n.target_user_id = v_user_id)
        and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = v_user_id)
    )
  ) into v_result;
  return v_result;
end;
$$;

create function public.mark_all_notifications_read() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := auth.uid();
  v_count integer;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  insert into public.notification_reads (notification_id, user_id)
  select n.id, v_user_id from public.notifications n
  where n.target_user_id is null or n.target_user_id = v_user_id
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function public.search_notification_recipients(p_search text default '')
returns table(user_id uuid, display_name text, email text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  return query
    select p.id, p.display_name, u.email::text
    from public.profiles p join auth.users u on u.id = p.id
    where trim(p_search) = '' or position(lower(trim(p_search)) in lower(coalesce(p.display_name, '') || ' ' || coalesce(u.email, ''))) > 0
    order by u.created_at desc
    limit 30;
end;
$$;

revoke all on function public.get_my_notifications() from public;
revoke all on function public.mark_all_notifications_read() from public;
revoke all on function public.search_notification_recipients(text) from public;
grant execute on function public.get_my_notifications() to authenticated;
grant execute on function public.mark_all_notifications_read() to authenticated;
grant execute on function public.search_notification_recipients(text) to authenticated;

alter publication supabase_realtime add table public.notifications;
alter publication supabase_realtime add table public.notification_reads;
notify pgrst, 'reload schema';
