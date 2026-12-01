create table public.recommendation_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  batch_id uuid not null,
  knowledge_point_id uuid not null references public.knowledge_points(id) on delete cascade,
  reason text not null check (reason in ('unread', 'revisit', 'explore')),
  event_type text not null check (event_type in ('impression', 'click', 'engaged', 'favorite', 'exclude')),
  created_at timestamptz not null default now(),
  unique (user_id, batch_id, knowledge_point_id, event_type)
);
create index recommendation_events_user_created_idx on public.recommendation_events(user_id, created_at desc);
alter table public.recommendation_events enable row level security;
create policy recommendation_events_self_read on public.recommendation_events for select to authenticated
  using (user_id = (select auth.uid()));
create policy recommendation_events_self_insert on public.recommendation_events for insert to authenticated
  with check (user_id = (select auth.uid()) and public.owns_point(knowledge_point_id));
grant select, insert on public.recommendation_events to authenticated;
grant usage on sequence public.recommendation_events_id_seq to authenticated;

create function public.record_recommendation_event(p_event jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_event->>'batch_id' is null or p_event->>'knowledge_point_id' is null
    or p_event->>'reason' is null or p_event->>'event_type' is null then
    raise exception 'Invalid recommendation event';
  end if;
  insert into public.recommendation_events(batch_id, knowledge_point_id, reason, event_type)
  values ((p_event->>'batch_id')::uuid, (p_event->>'knowledge_point_id')::uuid,
    p_event->>'reason', p_event->>'event_type')
  on conflict (user_id, batch_id, knowledge_point_id, event_type) do nothing;
end;
$$;
revoke all on function public.record_recommendation_event(jsonb) from public;
grant execute on function public.record_recommendation_event(jsonb) to authenticated;
