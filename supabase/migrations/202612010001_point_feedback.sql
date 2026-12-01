create table public.point_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  knowledge_point_id uuid,
  point_title text not null,
  content text not null check (char_length(trim(content)) between 5 and 2000),
  status text not null default 'pending' check (status in ('pending', 'resolved', 'dismissed')),
  review_note text check (review_note is null or char_length(review_note) <= 1000),
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  foreign key (knowledge_point_id, topic_id) references public.knowledge_points(id, topic_id) on delete set null (knowledge_point_id)
);
create index point_feedback_status_created_idx on public.point_feedback(status, created_at desc);
create index point_feedback_user_created_idx on public.point_feedback(user_id, created_at desc);
alter table public.point_feedback enable row level security;
create policy point_feedback_submit on public.point_feedback for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending' and reviewed_by is null and reviewed_at is null
    and review_note is null and knowledge_point_id is not null and public.can_read_topic(topic_id));
create policy point_feedback_read on public.point_feedback for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());
create policy point_feedback_admin_update on public.point_feedback for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Administrators can act on feedback for published points owned by another administrator.
create policy points_admin_update_published on public.knowledge_points for update to authenticated
  using (public.is_admin() and public.can_read_topic(topic_id))
  with check (public.is_admin() and public.can_read_topic(topic_id));
create policy points_admin_delete_published on public.knowledge_points for delete to authenticated
  using (public.is_admin() and public.can_read_topic(topic_id));

notify pgrst, 'reload schema';
