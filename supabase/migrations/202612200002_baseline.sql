-- Fresh Supabase projects only. Includes all migrations through 202612200002.
-- Existing projects: see README.md before applying any part of this file.
-- The admin_readers step grants administrator access to existing auth.users.
begin;

-- Migration: 202611240001_init.sql
create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (user_id, name), unique (id, user_id)
);
create table public.topics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid,
  title text not null check (length(trim(title)) between 1 and 120),
  summary text,
  difficulty smallint not null default 2 check (difficulty between 1 and 5),
  importance smallint not null default 3 check (importance between 1 and 5),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  generation_status text not null default 'pending' check (generation_status in ('pending','running','completed','failed')),
  content_version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (category_id, user_id) references public.categories(id, user_id) on delete set null (category_id),
  unique (id, user_id)
);
create table public.knowledge_points (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics(id) on delete cascade,
  parent_id uuid,
  title text not null check (length(trim(title)) between 1 and 255),
  sort_order integer not null default 0,
  point_type text not null default 'point' check (point_type in ('section','point')),
  content_md text,
  key_takeaways jsonb not null default '[]'::jsonb,
  example_md text,
  common_mistakes jsonb not null default '[]'::jsonb,
  interview_questions jsonb not null default '[]'::jsonb,
  estimated_minutes integer not null default 5,
  verification_status text not null default 'ai_draft' check (verification_status in ('ai_draft','checked','verified')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, topic_id),
  foreign key (parent_id, topic_id) references public.knowledge_points(id, topic_id) on delete cascade
);
create table public.topic_generation_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id uuid,
  input_title text not null,
  model_name text,
  prompt_version text,
  status text not null default 'pending' check (status in ('pending','running','completed','failed')),
  raw_output jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (topic_id, user_id) references public.topics(id, user_id) on delete cascade
);
create table public.user_point_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  knowledge_point_id uuid not null references public.knowledge_points(id) on delete cascade,
  mastery_level smallint not null default 0 check (mastery_level between 0 and 4),
  repetition_count integer not null default 0,
  interval_days integer not null default 0,
  last_reviewed_at timestamptz,
  next_review_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, knowledge_point_id)
);
create table public.review_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  knowledge_point_id uuid not null references public.knowledge_points(id) on delete cascade,
  mastery_before smallint check (mastery_before between 0 and 4),
  mastery_after smallint check (mastery_after between 0 and 4),
  answer_duration integer,
  viewed_answer boolean not null default false,
  reviewed_at timestamptz not null default now(),
  next_review_at timestamptz
);
create table public.user_point_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  knowledge_point_id uuid not null references public.knowledge_points(id) on delete cascade,
  content_md text not null default '',
  updated_at timestamptz not null default now(),
  unique (user_id, knowledge_point_id)
);
create table public.topic_content_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id uuid not null,
  version integer not null,
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  foreign key (topic_id, user_id) references public.topics(id, user_id) on delete cascade,
  unique (topic_id, version)
);

create index topics_user_created_idx on public.topics(user_id, created_at desc);
create index knowledge_points_topic_order_idx on public.knowledge_points(topic_id, sort_order);
create index progress_due_idx on public.user_point_progress(user_id, next_review_at);

create function public.owns_topic(p_topic_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.topics where id = p_topic_id and user_id = (select auth.uid()));
$$;
create function public.owns_point(p_point_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.knowledge_points p join public.topics t on t.id = p.topic_id where p.id = p_point_id and t.user_id = (select auth.uid()));
$$;
revoke all on function public.owns_topic(uuid) from public;
revoke all on function public.owns_point(uuid) from public;
grant execute on function public.owns_topic(uuid) to authenticated;
grant execute on function public.owns_point(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.topics enable row level security;
alter table public.knowledge_points enable row level security;
alter table public.topic_generation_jobs enable row level security;
alter table public.user_point_progress enable row level security;
alter table public.review_records enable row level security;
alter table public.user_point_notes enable row level security;
alter table public.topic_content_versions enable row level security;

create policy profiles_owner on public.profiles for all to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy categories_owner on public.categories for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy topics_owner on public.topics for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy points_owner on public.knowledge_points for all to authenticated using (public.owns_topic(topic_id)) with check (public.owns_topic(topic_id));
create policy jobs_owner on public.topic_generation_jobs for all to authenticated using (user_id = (select auth.uid()) and (topic_id is null or public.owns_topic(topic_id))) with check (user_id = (select auth.uid()) and (topic_id is null or public.owns_topic(topic_id)));
create policy progress_owner on public.user_point_progress for all to authenticated using (user_id = (select auth.uid()) and public.owns_point(knowledge_point_id)) with check (user_id = (select auth.uid()) and public.owns_point(knowledge_point_id));
create policy reviews_owner on public.review_records for all to authenticated using (user_id = (select auth.uid()) and public.owns_point(knowledge_point_id)) with check (user_id = (select auth.uid()) and public.owns_point(knowledge_point_id));
create policy notes_owner on public.user_point_notes for all to authenticated using (user_id = (select auth.uid()) and public.owns_point(knowledge_point_id)) with check (user_id = (select auth.uid()) and public.owns_point(knowledge_point_id));
create policy versions_owner on public.topic_content_versions for all to authenticated using (user_id = (select auth.uid()) and public.owns_topic(topic_id)) with check (user_id = (select auth.uid()) and public.owns_topic(topic_id));

-- Migration: 202611240002_default_categories.sql
-- Default categories belong to each user, so the existing owner-only RLS applies.
alter table public.categories
  add column parent_id uuid,
  add column sort_order integer not null default 0;

alter table public.categories
  add constraint categories_parent_same_user
  foreign key (parent_id, user_id)
  references public.categories(id, user_id)
  on delete set null (parent_id);

create index categories_user_parent_order_idx
  on public.categories(user_id, parent_id, sort_order);

create or replace function public.seed_default_categories(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.categories (user_id, name, parent_id, sort_order)
  values
    (p_user_id, '后端', null, 10),
    (p_user_id, '前端', null, 20),
    (p_user_id, 'AI', null, 30)
  on conflict (user_id, name) do nothing;

  insert into public.categories (user_id, name, parent_id, sort_order)
  select p_user_id, defaults.name, parent.id, defaults.sort_order
  from (values
    ('后端', 'Java 与 JVM', 10),
    ('后端', 'Spring 生态', 20),
    ('后端', 'Node.js', 30),
    ('后端', 'Python 后端', 40),
    ('后端', '数据库与 SQL', 50),
    ('后端', 'Redis 与缓存', 60),
    ('后端', '消息队列', 70),
    ('后端', '分布式系统', 80),
    ('后端', '系统设计', 90),
    ('后端', '操作系统与网络', 100),
    ('前端', 'HTML 与 CSS', 10),
    ('前端', 'JavaScript', 20),
    ('前端', 'TypeScript', 30),
    ('前端', 'React', 40),
    ('前端', 'Next.js', 50),
    ('前端', '浏览器原理', 60),
    ('前端', '前端工程化', 70),
    ('前端', '性能与可访问性', 80),
    ('AI', '机器学习基础', 10),
    ('AI', '深度学习', 20),
    ('AI', '大语言模型', 30),
    ('AI', '提示词工程', 40),
    ('AI', 'RAG 与知识库', 50),
    ('AI', 'Agent 与工具调用', 60),
    ('AI', '模型评测与安全', 70),
    ('AI', '推理与部署', 80)
  ) as defaults(parent_name, name, sort_order)
  join public.categories parent
    on parent.user_id = p_user_id
   and parent.name = defaults.parent_name
  on conflict (user_id, name) do nothing;
end;
$$;

revoke all on function public.seed_default_categories(uuid) from public;

create function public.seed_categories_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_default_categories(new.id);
  return new;
end;
$$;

create trigger seed_categories_after_signup
after insert on auth.users
for each row execute function public.seed_categories_for_new_user();

-- Backfill users created before this migration. The unique constraint makes reruns safe.
select public.seed_default_categories(id) from auth.users;

-- Migration: 202611250001_point_activity.sql
create table public.user_point_activity (
  user_id uuid not null references auth.users(id) on delete cascade,
  knowledge_point_id uuid not null references public.knowledge_points(id) on delete cascade,
  view_count integer not null default 0 check (view_count >= 0),
  reading_seconds integer not null default 0 check (reading_seconds >= 0),
  last_viewed_at timestamptz,
  card_seen_count integer not null default 0 check (card_seen_count >= 0),
  last_card_seen_at timestamptz,
  is_favorite boolean not null default false,
  excluded_until timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, knowledge_point_id)
);

create index activity_recent_idx on public.user_point_activity(user_id, last_viewed_at desc);
alter table public.user_point_activity enable row level security;
create policy activity_owner on public.user_point_activity for all to authenticated
  using (user_id = (select auth.uid()) and public.owns_point(knowledge_point_id))
  with check (user_id = (select auth.uid()) and public.owns_point(knowledge_point_id));

-- A batch is one network request; increments remain atomic across tabs and devices.
create function public.record_point_activity(events jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  event jsonb;
  point_id uuid;
  views integer;
  seconds integer;
  cards integer;
begin
  if jsonb_typeof(events) <> 'array' or jsonb_array_length(events) > 100 then
    raise exception 'Invalid activity batch';
  end if;
  for event in select value from jsonb_array_elements(events) as item(value) loop
    point_id := (event->>'knowledge_point_id')::uuid;
    views := coalesce((event->>'views')::integer, 0);
    seconds := coalesce((event->>'seconds')::integer, 0);
    cards := coalesce((event->>'cards')::integer, 0);
    if views not between 0 and 1 or seconds not between 0 and 3600 or cards not between 0 and 1
      or views + seconds + cards = 0 or not public.owns_point(point_id) then
      raise exception 'Invalid activity event';
    end if;
    insert into public.user_point_activity(user_id, knowledge_point_id, view_count, reading_seconds, last_viewed_at, card_seen_count, last_card_seen_at)
    values ((select auth.uid()), point_id, views, seconds,
      case when views > 0 then now() else null end, cards,
      case when cards > 0 then now() else null end)
    on conflict (user_id, knowledge_point_id) do update set
      view_count = public.user_point_activity.view_count + excluded.view_count,
      reading_seconds = public.user_point_activity.reading_seconds + excluded.reading_seconds,
      last_viewed_at = coalesce(excluded.last_viewed_at, public.user_point_activity.last_viewed_at),
      card_seen_count = public.user_point_activity.card_seen_count + excluded.card_seen_count,
      last_card_seen_at = coalesce(excluded.last_card_seen_at, public.user_point_activity.last_card_seen_at),
      updated_at = now();
  end loop;
end;
$$;
revoke all on function public.record_point_activity(jsonb) from public;
grant execute on function public.record_point_activity(jsonb) to authenticated;

-- Migration: 202611250002_admin_readers.sql
-- Existing accounts are the initial administrators. New signups are readers.
alter table public.profiles add column is_admin boolean not null default false;
insert into public.profiles (id, is_admin)
select id, true from auth.users
on conflict (id) do update set is_admin = true;

create function public.create_reader_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, is_admin) values (new.id, false);
  return new;
end;
$$;
create trigger create_reader_profile_after_signup
after insert on auth.users for each row execute function public.create_reader_profile();

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select is_admin from public.profiles where id = (select auth.uid())), false);
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create function public.can_read_topic(p_topic_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.topics
    where id = p_topic_id and (status = 'published' or user_id = (select auth.uid()))
  );
$$;
revoke all on function public.can_read_topic(uuid) from public;
grant execute on function public.can_read_topic(uuid) to authenticated;

-- Reading progress and notes belong to the reader even for a shared topic.
create or replace function public.owns_point(p_point_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.knowledge_points p
    join public.topics t on t.id = p.topic_id
    where p.id = p_point_id and (t.status = 'published' or t.user_id = (select auth.uid()))
  );
$$;

-- The previous all-operation policies would let users grant themselves admin
-- or create drafts directly, so replace them with operation-specific policies.
drop policy profiles_owner on public.profiles;
create policy profiles_self_read on public.profiles for select to authenticated
  using (id = (select auth.uid()));

drop policy topics_owner on public.topics;
create policy topics_read on public.topics for select to authenticated
  using (status = 'published' or user_id = (select auth.uid()));
create policy topics_admin_insert on public.topics for insert to authenticated
  with check (public.is_admin() and user_id = (select auth.uid()));
create policy topics_admin_update on public.topics for update to authenticated
  using (public.is_admin() and user_id = (select auth.uid()))
  with check (public.is_admin() and user_id = (select auth.uid()));
create policy topics_admin_delete on public.topics for delete to authenticated
  using (public.is_admin() and user_id = (select auth.uid()));

drop policy categories_owner on public.categories;
create policy categories_read on public.categories for select to authenticated
  using (user_id = (select auth.uid()) or exists (
    select 1 from public.topics where status = 'published' and category_id = categories.id
  ));
create policy categories_admin_insert on public.categories for insert to authenticated
  with check (public.is_admin() and user_id = (select auth.uid()));
create policy categories_admin_update on public.categories for update to authenticated
  using (public.is_admin() and user_id = (select auth.uid()))
  with check (public.is_admin() and user_id = (select auth.uid()));
create policy categories_admin_delete on public.categories for delete to authenticated
  using (public.is_admin() and user_id = (select auth.uid()));

drop policy points_owner on public.knowledge_points;
create policy points_read on public.knowledge_points for select to authenticated
  using (public.can_read_topic(topic_id));
create policy points_admin_insert on public.knowledge_points for insert to authenticated
  with check (public.is_admin() and public.owns_topic(topic_id));
create policy points_admin_update on public.knowledge_points for update to authenticated
  using (public.is_admin() and public.owns_topic(topic_id))
  with check (public.is_admin() and public.owns_topic(topic_id));
create policy points_admin_delete on public.knowledge_points for delete to authenticated
  using (public.is_admin() and public.owns_topic(topic_id));

drop policy jobs_owner on public.topic_generation_jobs;
create policy jobs_admin on public.topic_generation_jobs for all to authenticated
  using (public.is_admin() and user_id = (select auth.uid()) and (topic_id is null or public.owns_topic(topic_id)))
  with check (public.is_admin() and user_id = (select auth.uid()) and (topic_id is null or public.owns_topic(topic_id)));

drop policy versions_owner on public.topic_content_versions;
create policy versions_admin on public.topic_content_versions for all to authenticated
  using (public.is_admin() and user_id = (select auth.uid()) and public.owns_topic(topic_id))
  with check (public.is_admin() and user_id = (select auth.uid()) and public.owns_topic(topic_id));

-- Migration: 202611250003_regenerate_published_topic.sql
-- Replace a published topic only after every new section has been generated.
-- A failed insert rolls back the snapshot, deletion, and replacement together.
create or replace function public.replace_published_topic_content(
  p_topic_id uuid,
  p_summary text,
  p_category_id uuid,
  p_sections jsonb
) returns void
language plpgsql
set search_path = ''
as $$
declare
  current_topic public.topics%rowtype;
  section_row record;
  point_row record;
  parent_id uuid;
begin
  select * into current_topic from public.topics where id = p_topic_id for update;
  if not found or current_topic.user_id <> (select auth.uid()) or not public.is_admin() or current_topic.status <> 'published' then
    raise exception '无法重新生成此专题';
  end if;
  if p_sections is null or jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) = 0 then
    raise exception '新专题内容不能为空';
  end if;

  insert into public.topic_content_versions (user_id, topic_id, version, snapshot)
  select current_topic.user_id, p_topic_id, current_topic.content_version,
    jsonb_build_object(
      'topic', to_jsonb(current_topic),
      'points', coalesce(jsonb_agg(to_jsonb(point) order by point.sort_order, point.created_at) filter (where point.id is not null), '[]'::jsonb)
    )
  from public.knowledge_points point where point.topic_id = p_topic_id;

  delete from public.knowledge_points where topic_id = p_topic_id;
  for section_row in select value, ordinality from jsonb_array_elements(p_sections) with ordinality loop
    insert into public.knowledge_points (topic_id, title, sort_order, point_type, content_md, verification_status)
    values (p_topic_id, section_row.value->>'title', section_row.ordinality - 1, 'section', section_row.value->>'content_md', 'ai_draft')
    returning id into parent_id;
    for point_row in select value, ordinality from jsonb_array_elements(section_row.value->'points') with ordinality loop
      insert into public.knowledge_points (
        topic_id, parent_id, title, sort_order, point_type, content_md, example_md,
        key_takeaways, common_mistakes, interview_questions, verification_status
      ) values (
        p_topic_id, parent_id, point_row.value->>'title', point_row.ordinality - 1, 'point',
        point_row.value->>'content_md', point_row.value->>'example_md',
        coalesce(point_row.value->'key_takeaways', '[]'::jsonb),
        coalesce(point_row.value->'common_mistakes', '[]'::jsonb),
        coalesce(point_row.value->'interview_questions', '[]'::jsonb), 'ai_draft'
      );
    end loop;
  end loop;

  update public.topics set summary = p_summary, category_id = p_category_id,
    generation_status = 'completed', content_version = content_version + 1, updated_at = now()
  where id = p_topic_id;
end;
$$;

revoke all on function public.replace_published_topic_content(uuid, text, uuid, jsonb) from public;
grant execute on function public.replace_published_topic_content(uuid, text, uuid, jsonb) to authenticated;

-- Migration: 202611250004_detailed_backend_categories.sql
-- Add a third level for backend languages and message queue products.
create function public.seed_detailed_backend_categories(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  backend_id uuid;
  languages_id uuid;
  queues_id uuid;
  java_id uuid;
  python_id uuid;
  kafka_id uuid;
  rabbitmq_id uuid;
begin
  select id into backend_id from public.categories where user_id = p_user_id and name = '后端';
  if backend_id is null then return; end if;

  insert into public.categories (user_id, name, parent_id, sort_order)
  values (p_user_id, '编程语言', backend_id, 5) on conflict (user_id, name) do nothing;
  select id into languages_id from public.categories where user_id = p_user_id and name = '编程语言';
  update public.categories set parent_id = backend_id, sort_order = 5 where id = languages_id;

  insert into public.categories (user_id, name, parent_id, sort_order)
  values (p_user_id, 'Java', languages_id, 10),
         (p_user_id, 'Python', languages_id, 20),
         (p_user_id, 'Go', languages_id, 30)
  on conflict (user_id, name) do nothing;
  update public.categories set parent_id = languages_id,
    sort_order = case name when 'Java' then 10 when 'Python' then 20 else 30 end
  where user_id = p_user_id and name in ('Java', 'Python', 'Go');
  select id into java_id from public.categories where user_id = p_user_id and name = 'Java';
  select id into python_id from public.categories where user_id = p_user_id and name = 'Python';

  update public.topics set category_id = java_id
  where user_id = p_user_id and category_id in (
    select id from public.categories where user_id = p_user_id and parent_id = backend_id and name = 'Java 与 JVM'
  );
  update public.topics set category_id = python_id
  where user_id = p_user_id and category_id in (
    select id from public.categories where user_id = p_user_id and parent_id = backend_id and name = 'Python 后端'
  );
  update public.categories set parent_id = java_id
  where user_id = p_user_id and parent_id in (
    select id from public.categories where user_id = p_user_id and parent_id = backend_id and name = 'Java 与 JVM'
  );
  update public.categories set parent_id = python_id
  where user_id = p_user_id and parent_id in (
    select id from public.categories where user_id = p_user_id and parent_id = backend_id and name = 'Python 后端'
  );
  delete from public.categories
  where user_id = p_user_id and parent_id = backend_id and name in ('Java 与 JVM', 'Python 后端');

  select id into queues_id from public.categories
  where user_id = p_user_id and parent_id = backend_id and name = '消息队列';
  if queues_id is null then
    insert into public.categories (user_id, name, parent_id, sort_order)
    values (p_user_id, '消息队列', backend_id, 70)
    on conflict (user_id, name) do nothing;
    select id into queues_id from public.categories where user_id = p_user_id and name = '消息队列';
  end if;
  insert into public.categories (user_id, name, parent_id, sort_order)
  values (p_user_id, 'RabbitMQ', queues_id, 10),
         (p_user_id, 'Kafka', queues_id, 20)
  on conflict (user_id, name) do nothing;
  update public.categories set parent_id = queues_id,
    sort_order = case name when 'RabbitMQ' then 10 else 20 end
  where user_id = p_user_id and name in ('RabbitMQ', 'Kafka');
  select id into rabbitmq_id from public.categories where user_id = p_user_id and name = 'RabbitMQ';
  select id into kafka_id from public.categories where user_id = p_user_id and name = 'Kafka';

  -- Keep comparison topics under the shared message queue category.
  update public.topics set category_id = rabbitmq_id
  where user_id = p_user_id and category_id = queues_id
    and title ~* 'rabbitmq' and title !~* 'kafka';
  update public.topics set category_id = kafka_id
  where user_id = p_user_id and category_id = queues_id
    and title ~* 'kafka' and title !~* 'rabbitmq';
end;
$$;

revoke all on function public.seed_detailed_backend_categories(uuid) from public;

create or replace function public.seed_categories_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_default_categories(new.id);
  perform public.seed_detailed_backend_categories(new.id);
  return new;
end;
$$;

select public.seed_detailed_backend_categories(id) from auth.users;

-- Migration: 202611250005_chapter_notes.sql
-- Combine existing knowledge-point notes into one note per chapter.
-- Keep each original knowledge-point title as a heading in the combined note.

with chapter_notes as (
  select note.user_id, point.parent_id as chapter_id,
    string_agg('### ' || point.title || E'\n\n' || note.content_md, E'\n\n' order by point.sort_order, note.updated_at) as content_md,
    max(note.updated_at) as updated_at
  from public.user_point_notes note
  join public.knowledge_points point on point.id = note.knowledge_point_id
  where point.parent_id is not null and btrim(note.content_md) <> ''
  group by note.user_id, point.parent_id
)
insert into public.user_point_notes (user_id, knowledge_point_id, content_md, updated_at)
select user_id, chapter_id, content_md, updated_at from chapter_notes
on conflict (user_id, knowledge_point_id) do update
set content_md = case
      when btrim(public.user_point_notes.content_md) = '' then excluded.content_md
      else public.user_point_notes.content_md || E'\n\n' || excluded.content_md
    end,
    updated_at = greatest(public.user_point_notes.updated_at, excluded.updated_at);

delete from public.user_point_notes note
using public.knowledge_points point
where point.id = note.knowledge_point_id and point.parent_id is not null;

-- Migration: 202611250006_recommendation_preferences.sql
create table public.user_recommendation_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  category_ids uuid[] not null default '{}',
  random_percent integer not null default 20 check (random_percent between 0 and 100),
  updated_at timestamptz not null default now()
);
alter table public.user_recommendation_preferences enable row level security;
create policy recommendation_preferences_owner on public.user_recommendation_preferences for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Update only recommendation controls, preserving concurrently recorded reading counts.
create function public.set_point_recommendation_control(p_point_id uuid, p_action text) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if p_action not in ('favorite', 'unfavorite', 'exclude', 'restore') or not public.owns_point(p_point_id) then
    raise exception 'Invalid recommendation control';
  end if;
  insert into public.user_point_activity (user_id, knowledge_point_id, is_favorite, excluded_until)
  values ((select auth.uid()), p_point_id, p_action = 'favorite',
    case when p_action = 'exclude' then now() + interval '7 days' else null end)
  on conflict (user_id, knowledge_point_id) do update set
    is_favorite = case when p_action in ('favorite', 'unfavorite') then p_action = 'favorite' else public.user_point_activity.is_favorite end,
    excluded_until = case when p_action = 'exclude' then now() + interval '7 days'
      when p_action = 'restore' then null else public.user_point_activity.excluded_until end,
    updated_at = now();
end;
$$;
revoke all on function public.set_point_recommendation_control(uuid, text) from public;
grant execute on function public.set_point_recommendation_control(uuid, text) to authenticated;

-- Migration: 202611260001_reading_positions.sql
create table public.user_reading_positions (
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  point_id uuid,
  progress integer not null default 0 check (progress between 0 and 100),
  updated_at timestamptz not null default now(),
  primary key (user_id, topic_id)
);

create index user_reading_positions_recent_idx on public.user_reading_positions(user_id, updated_at desc);

alter table public.user_reading_positions enable row level security;
create policy reading_positions_owner on public.user_reading_positions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Migration: 202611260002_ai_model_groups.sql
create table public.ai_model_groups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  base_url text not null,
  model text not null,
  encrypted_api_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);
create index ai_model_groups_user_idx on public.ai_model_groups(user_id, created_at);
alter table public.ai_model_groups enable row level security;
create policy ai_model_groups_admin on public.ai_model_groups for all to authenticated
  using (user_id = (select auth.uid()) and public.is_admin())
  with check (user_id = (select auth.uid()) and public.is_admin());

alter table public.topic_generation_jobs
  add column model_group_id uuid references public.ai_model_groups(id) on delete set null;

-- Migration: 202611260003_generation_queue.sql
-- Claim at most seven generation jobs across all administrators in one transaction.
create or replace function public.claim_generation_jobs(p_limit integer default 7)
returns table (id uuid, topic_id uuid, input_title text, model_group_id uuid, raw_output jsonb)
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.is_admin) then
    raise exception 'Only administrators can start generation jobs';
  end if;
  perform pg_advisory_xact_lock(7291, 7);
  return query
  with available as (
    select j.id from public.topic_generation_jobs j
    where j.status = 'pending' and j.topic_id is not null
    order by j.created_at, j.id
    limit greatest(0, least(coalesce(p_limit, 7), 7 - (select count(*)::integer from public.topic_generation_jobs where status = 'running')))
    for update skip locked
  ), claimed as (
    update public.topic_generation_jobs j set status = 'running'
    from available where j.id = available.id
    returning j.id, j.topic_id, j.input_title, j.model_group_id, j.raw_output
  )
  select claimed.id, claimed.topic_id, claimed.input_title, claimed.model_group_id, claimed.raw_output from claimed;
end;
$$;

revoke all on function public.claim_generation_jobs(integer) from public;
grant execute on function public.claim_generation_jobs(integer) to authenticated;

-- Migration: 202611260004_generation_queue_scope.sql
-- Keep an administrator's access token scoped to their own queued jobs.
create or replace function public.claim_generation_jobs(p_limit integer default 7)
returns table (id uuid, topic_id uuid, input_title text, model_group_id uuid, raw_output jsonb)
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.is_admin) then
    raise exception 'Only administrators can start generation jobs';
  end if;
  perform pg_advisory_xact_lock(7291, 7);
  return query
  with available as (
    select j.id from public.topic_generation_jobs j
    where j.status = 'pending' and j.topic_id is not null and j.user_id = auth.uid()
    order by j.created_at, j.id
    limit greatest(0, least(coalesce(p_limit, 7), 7 - (select count(*)::integer from public.topic_generation_jobs where status = 'running')))
    for update skip locked
  ), claimed as (
    update public.topic_generation_jobs j set status = 'running'
    from available where j.id = available.id
    returning j.id, j.topic_id, j.input_title, j.model_group_id, j.raw_output
  )
  select claimed.id, claimed.topic_id, claimed.input_title, claimed.model_group_id, claimed.raw_output from claimed;
end;
$$;

revoke all on function public.claim_generation_jobs(integer) from public;
grant execute on function public.claim_generation_jobs(integer) to authenticated;

-- Migration: 202611260005_interview_question_answers.sql
alter table public.knowledge_points
  add column interview_question_answers jsonb not null default '{}'::jsonb
  check (jsonb_typeof(interview_question_answers) = 'object');

create function public.save_interview_question_answer(p_point_id uuid, p_question text, p_answer text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception '只有管理员可以保存追问答案';
  end if;
  if length(trim(p_answer)) < 1 or char_length(trim(p_answer)) > 300 then
    raise exception '追问答案须为 1 至 300 字';
  end if;
  update public.knowledge_points
  set interview_question_answers = interview_question_answers || jsonb_build_object(p_question, trim(p_answer)),
      updated_at = now()
  where id = p_point_id
    and point_type = 'point'
    and interview_questions ? p_question;
  if not found then
    raise exception '追问不存在或没有编辑权限';
  end if;
end;
$$;
revoke all on function public.save_interview_question_answer(uuid, text, text) from public;
grant execute on function public.save_interview_question_answer(uuid, text, text) to authenticated;

-- Migration: 202611280001_visual_enhancement.sql
-- Visuals are independent of Markdown and remain reviewable before publication.
create table public.knowledge_point_visuals (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics(id) on delete cascade,
  knowledge_point_id uuid,
  point_title text not null,
  visual_type text not null check (visual_type in ('mermaid', 'svg', 'image', 'interactive', 'table')),
  title text not null,
  source_content text not null default '',
  storage_path text,
  caption text not null default '',
  rationale text not null default '',
  priority_score numeric(3, 1) check (priority_score between 0 and 5),
  replaces_mermaid boolean not null default false,
  sort_order integer not null default 0,
  status text not null default 'pending' check (status in ('pending', 'approved')),
  generation_status text not null default 'idle' check (generation_status in ('idle', 'running', 'failed', 'completed')),
  generation_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (knowledge_point_id, topic_id) references public.knowledge_points(id, topic_id) on delete set null (knowledge_point_id)
);
create index knowledge_point_visuals_point_idx on public.knowledge_point_visuals(knowledge_point_id, status, sort_order);
create index knowledge_point_visuals_topic_idx on public.knowledge_point_visuals(topic_id, status);

create table public.visual_enhancement_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic_id uuid references public.topics(id) on delete set null,
  visual_id uuid references public.knowledge_point_visuals(id) on delete set null,
  scan_mode text not null check (scan_mode in ('topic', 'library', 'mermaid', 'image')),
  status text not null default 'running' check (status in ('running', 'completed', 'failed', 'approved')),
  scanned_topics integer not null default 0,
  suggested_count integer not null default 0,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index visual_enhancement_jobs_user_idx on public.visual_enhancement_jobs(user_id, created_at desc);

alter table public.knowledge_point_visuals enable row level security;
alter table public.visual_enhancement_jobs enable row level security;
create policy visuals_read on public.knowledge_point_visuals for select to authenticated
  using (exists (select 1 from public.topics t where t.id = knowledge_point_visuals.topic_id
    and (t.status = 'published' and knowledge_point_visuals.status = 'approved' or public.is_admin())));
create policy visuals_admin_write on public.knowledge_point_visuals for all to authenticated
  using (public.is_admin() and exists (select 1 from public.topics t where t.id = knowledge_point_visuals.topic_id
    and (t.status = 'published' or t.user_id = (select auth.uid()))))
  with check (public.is_admin() and exists (select 1 from public.topics t where t.id = knowledge_point_visuals.topic_id
    and (t.status = 'published' or t.user_id = (select auth.uid()))));
create policy visual_jobs_admin on public.visual_enhancement_jobs for all to authenticated
  using (public.is_admin() and user_id = (select auth.uid()))
  with check (public.is_admin() and user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('knowledge-visuals', 'knowledge-visuals', true, 10485760, array['image/png'])
on conflict (id) do nothing;
create policy knowledge_visuals_public_read on storage.objects for select to public
  using (bucket_id = 'knowledge-visuals');
create policy knowledge_visuals_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'knowledge-visuals' and public.is_admin());
create policy knowledge_visuals_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'knowledge-visuals' and public.is_admin());

-- Migration: 202611280002_visual_scan_cancellation.sql
alter table public.visual_enhancement_jobs
  drop constraint visual_enhancement_jobs_status_check;
alter table public.visual_enhancement_jobs
  add constraint visual_enhancement_jobs_status_check
  check (status in ('running', 'completed', 'failed', 'approved', 'cancelled'));

-- Migration: 202611280003_visual_review_status.sql
alter table public.knowledge_point_visuals
  drop constraint knowledge_point_visuals_status_check;
alter table public.knowledge_point_visuals
  add constraint knowledge_point_visuals_status_check
  check (status in ('pending', 'approved', 'rejected'));

-- Migration: 202611280004_visual_image_jobs.sql
-- The original visual jobs migration may have been applied before image jobs
-- gained a visual reference. Bring existing databases in line with the schema.
alter table public.visual_enhancement_jobs
  add column if not exists visual_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.visual_enhancement_jobs'::regclass
      and conname = 'visual_enhancement_jobs_visual_id_fkey'
  ) then
    alter table public.visual_enhancement_jobs
      add constraint visual_enhancement_jobs_visual_id_fkey
      foreign key (visual_id) references public.knowledge_point_visuals(id) on delete set null;
  end if;
end $$;

alter table public.visual_enhancement_jobs
  drop constraint if exists visual_enhancement_jobs_scan_mode_check;
alter table public.visual_enhancement_jobs
  add constraint visual_enhancement_jobs_scan_mode_check
  check (scan_mode in ('topic', 'library', 'mermaid', 'image'));

notify pgrst, 'reload schema';

-- Migration: 202611280005_visual_topic_scans.sql
-- Record completed scans even when the model finds no useful visual.
create table public.visual_topic_scans (
  topic_id uuid not null references public.topics(id) on delete cascade,
  scan_mode text not null check (scan_mode in ('general', 'mermaid')),
  scanned_at timestamptz not null default now(),
  point_count integer not null default 0,
  suggestion_count integer not null default 0,
  primary key (topic_id, scan_mode)
);

alter table public.visual_topic_scans enable row level security;
create policy visual_topic_scans_admin on public.visual_topic_scans for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Older single-topic jobs identify their topic. Older batch jobs do not.
insert into public.visual_topic_scans (topic_id, scan_mode, scanned_at, suggestion_count)
select distinct on (topic_id) topic_id, 'general', updated_at, suggested_count
from public.visual_enhancement_jobs
where topic_id is not null and scan_mode = 'topic' and status = 'completed'
order by topic_id, updated_at desc
on conflict (topic_id, scan_mode) do nothing;

notify pgrst, 'reload schema';

-- Migration: 202611280006_admin_delete_published_topics.sql
-- Administrators may remove published topics, including topics created by another admin.
-- Draft deletion remains limited to its owner by the existing policy.
create policy topics_admin_delete_published on public.topics for delete to authenticated
  using (public.is_admin() and status = 'published');

-- The delete route must see active jobs belonging to any administrator.
create policy topic_jobs_admin_read_all on public.topic_generation_jobs for select to authenticated
  using (public.is_admin());
create policy visual_jobs_admin_read_all on public.visual_enhancement_jobs for select to authenticated
  using (public.is_admin());

notify pgrst, 'reload schema';

-- Migration: 202611290001_visual_image_formats.sql
update storage.buckets
set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml']
where id = 'knowledge-visuals';

-- Migration: 202612010001_point_feedback.sql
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

-- Migration: 202612010002_signup_display_name.sql
-- Copy the display name supplied at signup into the existing profile row.
create or replace function public.create_reader_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, is_admin)
  values (
    new.id,
    nullif(left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 40), ''),
    false
  );
  return new;
end;
$$;

-- Migration: 202612010003_notifications.sql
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

-- Migration: 202612010004_generation_reliability.sql
-- Keep an administrator's access token scoped to their own queued jobs.
create or replace function public.claim_generation_jobs(p_limit integer default 7)
returns table (id uuid, topic_id uuid, input_title text, model_group_id uuid, raw_output jsonb)
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.is_admin) then
    raise exception 'Only administrators can start generation jobs';
  end if;
  perform pg_advisory_xact_lock(7291, 7);
  -- A killed request must not hold a global concurrency slot forever.
  with expired as (
    update public.topic_generation_jobs j
    set status = 'failed', error_message = '生成任务执行超时，请重试', finished_at = now()
    where j.status = 'running'
      and coalesce((j.raw_output->>'started_at')::timestamptz, j.created_at) < now() - interval '6 minutes'
    returning j.topic_id, j.raw_output
  )
  update public.topics t set generation_status = 'failed'
  from expired e where t.id = e.topic_id
    and coalesce((e.raw_output->>'regeneration')::boolean, false) = false;
  return query
  with available as (
    select j.id from public.topic_generation_jobs j
    where j.status = 'pending' and j.topic_id is not null and j.user_id = auth.uid()
    order by j.created_at, j.id
    limit greatest(0, least(coalesce(p_limit, 7), 7 - (select count(*)::integer from public.topic_generation_jobs where status = 'running')))
    for update skip locked
  ), claimed as (
    update public.topic_generation_jobs j set status = 'running', raw_output = coalesce(j.raw_output, '{}'::jsonb) || jsonb_build_object('started_at', now())
    from available where j.id = available.id
    returning j.id, j.topic_id, j.input_title, j.model_group_id, j.raw_output
  )
  select claimed.id, claimed.topic_id, claimed.input_title, claimed.model_group_id, claimed.raw_output from claimed;
end;
$$;

revoke all on function public.claim_generation_jobs(integer) from public;
grant execute on function public.claim_generation_jobs(integer) to authenticated;

-- Serialize submissions across administrators; each batch commits atomically.
create or replace function public.enqueue_generation_topics(p_titles text[], p_difficulty integer, p_model text, p_group_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = public
as $$
declare
  v_title text;
  v_topic uuid;
  v_job uuid;
  v_created jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where id = auth.uid() and is_admin) then
    raise exception 'Only administrators can create topics';
  end if;
  if cardinality(p_titles) is null or cardinality(p_titles) not between 1 and 100
     or p_difficulty is null or p_difficulty not between 1 and 5 then
    raise exception 'Invalid generation input';
  end if;
  perform pg_advisory_xact_lock(7291, 8);
  foreach v_title in array p_titles loop
    v_title := btrim(v_title);
    if v_title is null or length(v_title) not between 1 and 120 then raise exception 'Invalid title'; end if;
    if exists(select 1 from public.topics where title = v_title and status <> 'archived' and generation_status <> 'failed') then
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('title', v_title, 'reason', '已有同名专题'));
      continue;
    end if;
    insert into public.topics(user_id,title,difficulty,status,generation_status)
      values(auth.uid(),v_title,p_difficulty,'draft','pending') returning id into v_topic;
    insert into public.topic_generation_jobs(user_id,topic_id,input_title,model_name,model_group_id,prompt_version,status)
      values(auth.uid(),v_topic,v_title,p_model,p_group_id,'v6','pending') returning id into v_job;
    v_created := v_created || jsonb_build_array(jsonb_build_object('title',v_title,'topicId',v_topic,'jobId',v_job));
  end loop;
  return jsonb_build_object('created',v_created,'skipped',v_skipped);
end;
$$;
revoke all on function public.enqueue_generation_topics(text[],integer,text,uuid) from public;
grant execute on function public.enqueue_generation_topics(text[],integer,text,uuid) to authenticated;

-- Migration: 202612020001_recommendation_events.sql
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

-- Migration: 202612080001_generation_additional_prompt.sql
-- Persist extra generation instructions atomically with queued jobs.
drop function public.enqueue_generation_topics(text[],integer,text,uuid);
create or replace function public.enqueue_generation_topics(p_titles text[], p_difficulty integer, p_model text, p_group_id uuid default null, p_additional_prompt text default '')
returns jsonb language plpgsql security invoker set search_path = public
as $$
declare
  v_title text;
  v_topic uuid;
  v_job uuid;
  v_created jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where id = auth.uid() and is_admin) then
    raise exception 'Only administrators can create topics';
  end if;
  if cardinality(p_titles) is null or cardinality(p_titles) not between 1 and 100
     or p_difficulty is null or p_difficulty not between 1 and 5 then
    raise exception 'Invalid generation input';
  end if;
  if p_additional_prompt is null or char_length(p_additional_prompt) > 4000 then
    raise exception 'Invalid additional prompt';
  end if;
  perform pg_advisory_xact_lock(7291, 8);
  foreach v_title in array p_titles loop
    v_title := btrim(v_title);
    if v_title is null or length(v_title) not between 1 and 120 then raise exception 'Invalid title'; end if;
    if exists(select 1 from public.topics where title = v_title and status <> 'archived' and generation_status <> 'failed') then
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('title', v_title, 'reason', '已有同名专题'));
      continue;
    end if;
    insert into public.topics(user_id,title,difficulty,status,generation_status)
      values(auth.uid(),v_title,p_difficulty,'draft','pending') returning id into v_topic;
    insert into public.topic_generation_jobs(user_id,topic_id,input_title,model_name,model_group_id,prompt_version,status,raw_output)
      values(auth.uid(),v_topic,v_title,p_model,p_group_id,'v6','pending',jsonb_build_object('additional_prompt',btrim(p_additional_prompt))) returning id into v_job;
    v_created := v_created || jsonb_build_array(jsonb_build_object('title',v_title,'topicId',v_topic,'jobId',v_job));
  end loop;
  return jsonb_build_object('created',v_created,'skipped',v_skipped);
end;
$$;
revoke all on function public.enqueue_generation_topics(text[],integer,text,uuid,text) from public;
grant execute on function public.enqueue_generation_topics(text[],integer,text,uuid,text) to authenticated;

-- Migration: 202612130001_review_generated_topics.sql
alter table public.topics add column revision_of uuid;
alter table public.topics add constraint topics_revision_source_fk
  foreign key (revision_of, user_id) references public.topics(id, user_id) on delete cascade;
alter table public.topics add constraint topics_revision_is_draft
  check (revision_of is null or (revision_of <> id and status = 'draft'));
create unique index topics_one_revision_draft on public.topics(revision_of) where revision_of is not null;

alter policy topics_admin_insert on public.topics
  with check (public.is_admin() and user_id = (select auth.uid()) and status = 'draft');

-- Retire the destructive entry point, including for older deployed clients.
drop function public.replace_published_topic_content(uuid, text, uuid, jsonb);

create function public.finish_topic_generation(
  p_job_id uuid, p_topic_id uuid, p_summary text, p_category_id uuid,
  p_sections jsonb, p_job_output jsonb
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  source public.topics%rowtype;
  job public.topic_generation_jobs%rowtype;
  draft_id uuid;
  section record;
  section_id uuid;
begin
  if not public.is_admin() then
    raise exception '无法保存此专题';
  end if;
  select * into job from public.topic_generation_jobs
    where id = p_job_id and topic_id = p_topic_id and user_id = auth.uid() and status = 'running'
      and raw_output->>'started_at' = p_job_output->>'started_at'
    for update;
  if not found then raise exception '生成任务已结束'; end if;
  select * into source from public.topics where id = p_topic_id for update;
  if not found or source.user_id is distinct from auth.uid() then
    raise exception '无法保存此专题';
  end if;
  if p_sections is null or jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) = 0 then
    raise exception '生成内容不能为空';
  end if;

  if job.raw_output->>'regeneration' = 'true' and source.status = 'published' then
    if exists (select 1 from public.topics where revision_of = source.id) then
      raise exception '已有待审核的修订草稿';
    end if;
    insert into public.topics (user_id, title, summary, category_id, difficulty, importance, revision_of)
      values (source.user_id, source.title, p_summary, p_category_id, source.difficulty, source.importance, source.id)
      returning id into draft_id;
  elsif job.raw_output->>'regeneration' is distinct from 'true' and source.status = 'draft' and source.revision_of is null then
    draft_id := source.id;
  else
    raise exception '专题状态已变更，无法保存生成结果';
  end if;

  for section in select value, ordinality from jsonb_array_elements(p_sections) with ordinality loop
    insert into public.knowledge_points (topic_id, title, sort_order, point_type, content_md)
      values (draft_id, section.value->>'title', section.ordinality - 1, 'section', section.value->>'content_md')
      returning id into section_id;
    insert into public.knowledge_points (
      topic_id, parent_id, title, sort_order, point_type, content_md, example_md,
      key_takeaways, common_mistakes, interview_questions
    )
    select draft_id, section_id, point.value->>'title', point.ordinality - 1, 'point',
      point.value->>'content_md', point.value->>'example_md', point.value->'key_takeaways',
      point.value->'common_mistakes', point.value->'interview_questions'
    from jsonb_array_elements(section.value->'points') with ordinality as point;
  end loop;

  update public.topics set summary = p_summary, category_id = p_category_id,
    generation_status = 'completed', updated_at = now() where id = draft_id;
  update public.topic_generation_jobs set status = 'completed', finished_at = now(),
    raw_output = p_job_output || jsonb_build_object('draft_id', draft_id)
    where id = job.id;
  return draft_id;
end;
$$;

create function public.require_topic_review() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.generation_status <> 'completed' or exists (
    select 1 from public.topic_generation_jobs where topic_id = new.id and status <> 'completed'
  ) then
    raise exception '专题生成尚未成功完成';
  end if;
  if exists (
    select 1 from public.topic_generation_jobs where topic_id = new.id and status = 'completed'
  ) and not exists (
    select 1 from public.knowledge_points where topic_id = new.id and parent_id is not null
  ) then
    raise exception '生成的专题至少需要一个知识点';
  end if;
  if exists (
    select 1 from public.knowledge_points where topic_id = new.id
      and parent_id is not null and verification_status <> 'verified'
  ) then
    raise exception '请先校验所有知识点，再发布专题';
  end if;
  perform pg_advisory_xact_lock(7291, 9);
  if exists (select 1 from public.topics where status = 'published' and title = new.title and id <> new.id) then
    raise exception '知识库已有同名专题，无法重复发布';
  end if;
  return new;
end;
$$;

create trigger require_topic_review_before_publish
  before update of status on public.topics for each row
  when (old.status is distinct from new.status and new.status = 'published')
  execute function public.require_topic_review();

create function public.publish_reviewed_topic(p_draft_id uuid) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  draft public.topics%rowtype;
  source public.topics%rowtype;
  draft_point public.knowledge_points%rowtype;
  live_point_id uuid;
  live_parent_id uuid;
  matched_ids uuid[];
  live_ids jsonb := '{}'::jsonb;
begin
  select * into draft from public.topics where id = p_draft_id for update;
  if not found or draft.user_id is distinct from auth.uid() or not public.is_admin() or draft.status <> 'draft' then
    raise exception '找不到可发布的草稿';
  end if;
  perform 1 from public.knowledge_points where topic_id = draft.id order by id for update;
  if draft.revision_of is null then
    update public.topics set status = 'published', updated_at = now() where id = draft.id;
    return draft.id;
  end if;

  if draft.generation_status <> 'completed' or not exists (
    select 1 from public.knowledge_points where topic_id = draft.id and parent_id is not null
  ) or exists (
    select 1 from public.knowledge_points where topic_id = draft.id
      and parent_id is not null and verification_status <> 'verified'
  ) then
    raise exception '请先校验所有知识点，再发布修订';
  end if;

  select * into source from public.topics where id = draft.revision_of for update;
  if not found or source.status <> 'published' then raise exception '找不到已发布的原专题'; end if;
  perform 1 from public.knowledge_points where topic_id = source.id order by id for update;
  insert into public.topic_content_versions (user_id, topic_id, version, snapshot)
    select source.user_id, source.id, source.content_version,
      jsonb_build_object('topic', to_jsonb(source), 'points', coalesce(jsonb_agg(to_jsonb(point) order by point.sort_order, point.id), '[]'::jsonb))
    from public.knowledge_points point where point.topic_id = source.id;

  -- Match only a unique title within the same chapter. Never delete live points.
  -- The published list is reordered below so unmatched points follow revised ones.
  for draft_point in
    select * from public.knowledge_points where topic_id = draft.id
    order by (parent_id is not null), sort_order, id
  loop
    live_parent_id := (live_ids->>draft_point.parent_id::text)::uuid;
    if draft_point.parent_id is not null and live_parent_id is null then
      raise exception '修订草稿包含无法识别的章节';
    end if;
    live_point_id := null;
    if (select count(*) from public.knowledge_points p where p.topic_id = draft.id
      and p.parent_id is not distinct from draft_point.parent_id
      and lower(btrim(p.title)) = lower(btrim(draft_point.title))) = 1 then
      select array_agg(p.id) into matched_ids from public.knowledge_points p
      where p.topic_id = source.id and p.parent_id is not distinct from live_parent_id
        and lower(btrim(p.title)) = lower(btrim(draft_point.title));
      if cardinality(matched_ids) = 1 then live_point_id := matched_ids[1]; end if;
    end if;

    if live_point_id is null then
      insert into public.knowledge_points (topic_id, parent_id, title, point_type)
        values (source.id, live_parent_id, draft_point.title, draft_point.point_type)
        returning id into live_point_id;
    end if;
    update public.knowledge_points set title = draft_point.title,
      content_md = draft_point.content_md, example_md = draft_point.example_md,
      key_takeaways = draft_point.key_takeaways, common_mistakes = draft_point.common_mistakes,
      interview_questions = draft_point.interview_questions,
      interview_question_answers = draft_point.interview_question_answers,
      verification_status = draft_point.verification_status, updated_at = now()
    where id = live_point_id;
    live_ids := live_ids || jsonb_build_object(draft_point.id, live_point_id);
  end loop;

  with mapping as (
    select data.value::uuid as live_id, p.sort_order from jsonb_each_text(live_ids) data
      join public.knowledge_points p on p.id = data.key::uuid
  ), ordered as (
    select p.id, row_number() over (partition by p.parent_id
      order by (m.live_id is null), coalesce(m.sort_order, p.sort_order), p.id) - 1 as position
    from public.knowledge_points p left join mapping m on m.live_id = p.id where p.topic_id = source.id
  )
  update public.knowledge_points p set sort_order = ordered.position from ordered
    where p.id = ordered.id and p.sort_order is distinct from ordered.position;

  update public.topics set summary = draft.summary, category_id = draft.category_id,
    content_version = content_version + 1, updated_at = now() where id = source.id;
  delete from public.topics where id = draft.id;
  return source.id;
end;
$$;

create function public.clear_revision_job_link() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.topic_generation_jobs set raw_output = raw_output - 'draft_id'
    where topic_id = old.revision_of and raw_output->>'draft_id' = old.id::text;
  return old;
end;
$$;

create trigger clear_revision_job_link_after_delete
  after delete on public.topics for each row when (old.revision_of is not null)
  execute function public.clear_revision_job_link();

revoke all on function public.finish_topic_generation(uuid, uuid, text, uuid, jsonb, jsonb) from public;
grant execute on function public.finish_topic_generation(uuid, uuid, text, uuid, jsonb, jsonb) to authenticated;
revoke all on function public.publish_reviewed_topic(uuid) from public;
grant execute on function public.publish_reviewed_topic(uuid) to authenticated;
notify pgrst, 'reload schema';

-- Migration: 202612170001_visual_model_groups.sql
alter table public.ai_model_groups
  add column if not exists kind text not null default 'chat'
  check (kind in ('chat', 'image'));

alter table public.ai_model_groups
  drop constraint if exists ai_model_groups_user_id_name_key;

alter table public.ai_model_groups
  add constraint ai_model_groups_user_id_kind_name_key unique (user_id, kind, name);

create index if not exists ai_model_groups_user_kind_idx
  on public.ai_model_groups(user_id, kind, created_at);

-- Migration: 202612190001_training.sql
-- Training is separate from the existing, authenticated reading library.
create table public.training_reviews (
  question_id text primary key,
  version text not null,
  approved boolean not null,
  reviewer uuid references auth.users on delete set null,
  updated_at timestamptz not null default now()
);
create table public.pilot_signups (
  user_id uuid primary key references auth.users on delete cascade,
  feedback text check (char_length(feedback) between 1 and 800),
  experience text not null check (experience in ('校招','1～3 年','3～5 年','5 年以上')),
  created_at timestamptz not null default now()
);
create table public.training_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users,
  amount integer not null default 3900 check (amount = 3900),
  environment text not null check (environment in ('sandbox','live')),
  trade_no text unique,
  created_at timestamptz not null default now(),
  starts_at timestamptz,
  ends_at timestamptz,
  refund_requested_at timestamptz,
  revoked_at timestamptz
);
create index training_orders_user on public.training_orders(user_id, environment, ends_at);
create table public.training_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  question_id text not null,
  version text not null,
  order_id uuid references public.training_orders,
  reserved_at timestamptz not null default now(),
  completed_at timestamptz,
  feedback jsonb,
  next_review_at timestamptz
);
create index training_usage on public.training_attempts(user_id, reserved_at);
create index training_history on public.training_attempts(user_id, question_id, completed_at desc);

alter table public.training_reviews enable row level security;
alter table public.pilot_signups enable row level security;
alter table public.training_orders enable row level security;
alter table public.training_attempts enable row level security;
revoke all on public.training_reviews, public.pilot_signups, public.training_orders, public.training_attempts from public, anon, authenticated;
grant select on public.training_reviews, public.pilot_signups to authenticated;
grant insert(user_id,experience), delete, update(feedback) on public.pilot_signups to authenticated;
grant insert, update on public.training_reviews to authenticated;
grant all on public.training_reviews, public.pilot_signups, public.training_orders, public.training_attempts to service_role;
create policy training_read on public.training_reviews for select to authenticated using (approved or public.is_admin());
create policy training_edit on public.training_reviews for all to authenticated
  using (public.is_admin()) with check (public.is_admin() and reviewer = auth.uid());
create policy pilot_self on public.pilot_signups for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Only the server can grant or revoke a paid period. Replay never extends it.
create function public.settle_training_order(p_id uuid, p_env text, p_trade text, p_amount int, p_closed boolean)
returns boolean language plpgsql set search_path = '' as $$
declare
  ord public.training_orders;
  period_start timestamptz;
begin
  select * into ord from public.training_orders where id=p_id and environment=p_env and amount=p_amount for update;
  if not found or p_trade is null or p_trade = '' or (ord.trade_no is not null and ord.trade_no <> p_trade) then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(ord.user_id::text, 0));
  if p_closed then
    update public.training_orders set trade_no=p_trade, revoked_at=coalesce(revoked_at,now()) where id=p_id;
  elsif ord.trade_no is null and ord.revoked_at is null then
    select greatest(now(),max(ends_at)) into period_start from public.training_orders
      where user_id=ord.user_id and environment=p_env and revoked_at is null;
    update public.training_orders set trade_no=p_trade, starts_at=period_start,
      ends_at=period_start + interval '720 hours' where id=p_id;
  end if;
  return true;
end $$;

-- Daily free allowance uses Shanghai calendar days. Expired reservations do not count.
create function public.training_balance(p_user uuid, p_env text)
returns table(pass_id uuid, expires timestamptz, remaining integer)
language sql stable set search_path = '' as $$
  with active as (
    select id,ends_at from public.training_orders where user_id=p_user and environment=p_env
      and starts_at<=now() and ends_at>now() and revoked_at is null limit 1
  )
  select a.id,a.ends_at,greatest(0,(case when a.id is null then 3 else 300 end) - (
    select count(*)::int from public.training_attempts t
    where t.user_id=p_user and (completed_at is not null or reserved_at>now()-interval '2 minutes')
      and t.order_id is not distinct from a.id
      and (a.id is not null or t.reserved_at>=date_trunc('day',now(),'Asia/Shanghai'))
  )) from (values(1)) dummy(n) left join active a on true
$$;
create function public.reserve_training(p_user uuid, p_env text, p_question text, p_version text)
returns uuid language plpgsql set search_path = '' as $$
declare
  balance record;
  ticket uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if not exists (select from public.training_reviews where question_id=p_question and version=p_version and approved)
    then return null; end if;
  if exists (select from public.training_attempts where user_id=p_user and completed_at is null
    and reserved_at>now()-interval '2 minutes') then return null; end if;
  select * into balance from public.training_balance(p_user,p_env);
  if balance.remaining<=0 then return null; end if;
  insert into public.training_attempts(user_id,order_id,question_id,version)
    values(p_user,balance.pass_id,p_question,p_version) returning id into ticket;
  return ticket;
end $$;

-- Keep just the latest result for each question in the response.
create function public.training_latest(p_user uuid)
returns setof public.training_attempts language sql stable set search_path = '' as $$
  select distinct on (question_id) * from public.training_attempts
    where user_id=p_user and completed_at is not null order by question_id,completed_at desc
$$;
revoke execute on function public.settle_training_order(uuid,text,text,int,boolean), public.training_balance(uuid,text),
  public.reserve_training(uuid,text,text,text), public.training_latest(uuid) from public, anon, authenticated;
grant execute on function public.settle_training_order(uuid,text,text,int,boolean), public.training_balance(uuid,text),
  public.reserve_training(uuid,text,text,text), public.training_latest(uuid) to service_role;

-- Migration: 202612190002_memberships.sql
-- Complimentary periods share the quota ledger but never count as sales.
alter table public.training_orders drop constraint training_orders_amount_check,
  add column source text not null default 'alipay',
  add column issued_by uuid references auth.users on delete set null,
  add constraint training_order_price check (
    (source='alipay' and amount=3900) or
    (source in ('gift','code') and amount=0 and trade_no is null)
  );

create table public.training_codes (
  fingerprint bytea primary key,
  issuer uuid references auth.users on delete set null,
  redeem_before timestamptz not null default now()+interval '30 days',
  used_order uuid unique references public.training_orders
);
create table public.training_interest (
  user_id uuid primary key references auth.users on delete cascade,
  intent text check(intent in ('yes','maybe','no')),
  remind boolean not null default false,
  notified_at timestamptz
);
alter table public.training_codes enable row level security;
alter table public.training_interest enable row level security;
revoke all on public.training_codes,public.training_interest from public,anon,authenticated;

create function public.member_center(p_action text default 'status',p_value text default '',p_request uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  admin boolean:=coalesce(public.is_admin(),false);
  recipient uuid:=actor;
  issuer uuid:=actor;
  start_time timestamptz;
  token text;
  fingerprint_value bytea;
  entitlement uuid;
  stats jsonb;
begin
  if actor is null then raise exception 'Authentication required'; end if;
  if p_action in ('issue','gift') and not admin then raise exception 'Admin required'; end if;
  if p_action='issue' then
    token:=upper(replace(gen_random_uuid()::text,'-',''));
    insert into public.training_codes(fingerprint,issuer) values(sha256(convert_to(token,'UTF8')),actor);
    return jsonb_build_object('code',token);
  elsif p_action in ('gift','redeem') then
    if p_action='gift' then
      select id into recipient from auth.users where lower(email)=lower(trim(p_value)) and email_confirmed_at is not null;
      if recipient is null or p_request is null then raise exception 'Unknown recipient'; end if;
      entitlement:=p_request;
    else
      fingerprint_value:=sha256(convert_to(upper(regexp_replace(p_value,'[[:space:]-]','','g')),'UTF8'));
      select c.issuer into issuer from public.training_codes c where c.fingerprint=fingerprint_value
        and c.used_order is null and c.redeem_before>now() for update;
      if not found then raise exception 'Invalid code'; end if;
      entitlement:=gen_random_uuid();
    end if;
    perform pg_advisory_xact_lock(hashtextextended(recipient::text,0));
    select greatest(now(),max(ends_at)) into start_time from public.training_orders
      where user_id=recipient and environment='live' and revoked_at is null;
    insert into public.training_orders(id,user_id,source,issued_by,environment,amount,starts_at,ends_at)
      values(entitlement,recipient,case when p_action='gift' then 'gift' else 'code' end,issuer,'live',0,start_time,start_time+interval '720 hours');
    if p_action='redeem' then
      update public.training_codes set used_order=entitlement where fingerprint=fingerprint_value;
    end if;
    insert into public.notifications(title,body,target_user_id,created_by)
      values('已获得 30 天冲刺卡','本期 300 次文字点评，生效时间为北京时间 '||
       to_char(start_time at time zone 'Asia/Shanghai','YYYY-MM-DD HH24:MI')||'。可在会员中心查看。',recipient,issuer);
    return jsonb_build_object('starts',start_time);
  elsif p_action='intent' and p_value in ('yes','maybe','no','clear') then
    insert into public.training_interest(user_id,intent) values(actor,nullif(p_value,'clear'))
      on conflict(user_id) do update set intent=excluded.intent;
  elsif p_action='remind' and p_value in ('on','off') then
    insert into public.training_interest(user_id,remind) values(actor,p_value='on')
      on conflict(user_id) do update set remind=excluded.remind;
  elsif p_action is distinct from 'status' then
    raise exception 'Invalid action';
  end if;
  if admin then
    select jsonb_build_object('yes',count(*) filter(where intent='yes'),'maybe',count(*) filter(where intent='maybe'),
      'no',count(*) filter(where intent='no'),'waiting',count(*) filter(where remind and notified_at is null),
      'sent',count(*) filter(where notified_at is not null),
      'unused',(select count(*) from public.training_codes where used_order is null and redeem_before>now()),
      'used',(select count(*) from public.training_codes where used_order is not null),
      'gifted',(select count(*) from public.training_orders where source='gift')) into stats
      from public.training_interest;
  end if;
  return jsonb_build_object('stats',stats,
    'interest',(select jsonb_build_object('intent',intent,'remind',remind,'sent',notified_at is not null)
      from public.training_interest where user_id=actor),
    'balance',(select to_jsonb(b) from public.training_balance(actor,'live') b),
    'until',(select max(ends_at) from public.training_orders where user_id=actor and environment='live' and revoked_at is null and ends_at>now()));
end $$;
revoke execute on function public.member_center(text,text,uuid) from public,anon;
grant execute on function public.member_center(text,text,uuid) to authenticated;

-- Run from the server only after the operator confirms that sales are live.
create function public.send_training_launch(p_actor uuid) returns int
language plpgsql security definer set search_path='' as $$
declare sent int;
begin
  if not exists(select from public.profiles where id=p_actor and is_admin) then raise exception 'Admin required'; end if;
  with recipients as (
    update public.training_interest set notified_at=now() where remind and notified_at is null returning user_id
  )
  insert into public.notifications(title,body,target_user_id,created_by)
    select '文字点评冲刺卡已开售','你订阅的 30 天冲刺卡已开放购买，登录后前往会员中心查看价格与权益。',user_id,p_actor from recipients;
  get diagnostics sent=row_count;
  return sent;
end $$;
revoke execute on function public.send_training_launch(uuid) from public,anon,authenticated;
grant execute on function public.send_training_launch(uuid) to service_role;

-- Migration: 202612200001_operations.sql
create table public.study_days (
  user_id uuid references auth.users on delete cascade,
  day date not null,
  quiz boolean not null default false,
  primary key(user_id,day)
);
create table public.grading_calls (
  id uuid primary key,
  user_id uuid references auth.users on delete set null,
  started_at timestamptz not null default now(),
  outcome text not null default 'pending' check(outcome in ('pending','ok','failed')),
  model text, input_tokens integer, output_tokens integer, cost_cny numeric
);
create index grading_calls_recent on public.grading_calls(user_id,started_at);
alter table public.study_days enable row level security;
alter table public.grading_calls enable row level security;
revoke all on public.study_days,public.grading_calls from public,anon,authenticated;
grant all on public.grading_calls to service_role;

create function public.study_visit(completed boolean default false) returns void
language sql security definer set search_path='' as $$
  insert into public.study_days values(auth.uid(),(now() at time zone 'Asia/Shanghai')::date,completed)
  on conflict(user_id,day) do update set quiz=true where excluded.quiz and not study_days.quiz
$$;
revoke execute on function public.study_visit(boolean) from public,anon;
grant execute on function public.study_visit(boolean) to authenticated;

-- Runs inside reserve_training's per-user transaction lock. Failed calls remain counted.
create function public.track_grading() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then
    if (select count(*) from public.grading_calls where user_id=new.user_id and started_at>now()-interval '60 seconds')>=5
       or (select count(*) from public.grading_calls where user_id=new.user_id and started_at>now()-interval '1 hour')>=60
      then raise exception 'grading_rate_limit'; end if;
    insert into public.grading_calls(id,user_id) values(new.id,new.user_id);
  elsif tg_op='DELETE' then
    update public.grading_calls set outcome='failed' where id=old.id and outcome='pending';
  elsif new.completed_at is not null then
    update public.grading_calls set outcome='ok' where id=new.id;
  end if;
  return null;
end $$;
revoke execute on function public.track_grading() from public,anon,authenticated;
create trigger grading_log after insert or delete or update of completed_at on public.training_attempts
for each row execute function public.track_grading();

create function public.operations_snapshot(search_text text default '',page_index int default 0, batch int default 0)
returns jsonb language plpgsql security definer set search_path='' set timezone='Asia/Shanghai' as $$
declare
  codes jsonb:='[]';
  today date:=current_date;
  stats jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_admin(),false) then raise exception 'Admin required' using errcode='42501'; end if;
  if batch>0 then
    if batch>50 then raise exception 'Batch too large'; end if;
    for i in 1..batch loop
      codes:=codes||jsonb_build_array(public.member_center('issue')->>'code');
    end loop;
    return codes;
  end if;
  stats:=public.member_center()->'stats';
  return (
  with users as materialized (
    select u.id,u.email,u.created_at::date joined,u.last_sign_in_at as login,p.display_name as name
    from auth.users u join public.profiles p on p.id=u.id
    where u.email_confirmed_at is not null and not p.is_admin and u.deleted_at is null
  ), active as materialized (
    select d.user_id,d.day from public.study_days d join users u on d.user_id=u.id
    union select a.user_id,a.completed_at::date from public.training_attempts a join users u on a.user_id=u.id where completed_at is not null
    union select r.user_id,r.reviewed_at::date from public.review_records r join users u on r.user_id=u.id where reviewed_at<=now()
  ), periods as (
    select user_id,max(ends_at) expiry from public.training_orders where environment='live' and revoked_at is null group by user_id
  ), candidates as (
    select u.*,p.expiry from users u left join periods p on p.user_id=u.id
    where strpos(lower(coalesce(email,'')||' '||coalesce(name,'')),lower(trim(search_text)))>0
  ), people as (
    select * from candidates order by joined desc,id limit 20 offset greatest(page_index,0)*20
  ), calls as (
    select started_at::date as day,coalesce(model,'未记录') model,count(*) total,
      count(*) filter(where outcome='failed' or (outcome='pending' and started_at<now()-interval '2 minutes')) failed,
      sum(input_tokens) inputs,sum(output_tokens) outputs,sum(cost_cny) cost,count(cost_cny) priced
    from public.grading_calls where started_at>=today-29 group by 1,2 order by 1 desc,2
  )
  select jsonb_build_object(
    'total',(select count(*) from users),
    'newToday',(select count(*) from users where joined=today),
    'daily',(select count(*) from active where day=today),
    'weekly',(select count(distinct user_id) from active where day>=today-6),
    'monthly',(select count(distinct user_id) from active where day>=today-29),
    'retention',(select jsonb_agg(jsonb_build_object('day',n,'base',base,'kept',kept) order by n) from (
      select n,count(*) base,count(a.user_id) kept from (values(1),(7)) v(n)
      join users u on u.joined+n between (select min(day) from public.study_days) and today-1
      left join active a on a.user_id=u.id and a.day=u.joined+n group by n
    ) cohorts),
    'quiz',(select count(distinct user_id) from public.study_days join users on id=user_id where quiz),
    'graded',(select count(distinct user_id) from public.training_attempts a join users u on u.id=a.user_id where completed_at is not null),
    'growth',(select jsonb_agg(jsonb_build_array(today-n,(select count(*) from users where joined=today-n)) order by n desc) from generate_series(0,13) n),
    'matches',(select count(*) from candidates),
    'people',(select jsonb_agg(to_jsonb(p)||jsonb_build_object(
      'reviews',(select count(*) from public.review_records where user_id=p.id),
      'read',(select count(*) from public.user_point_activity where user_id=p.id and view_count>0),
      'graded',(select count(*) from public.training_attempts where user_id=p.id and completed_at is not null),
      'recent',(select max(day) from active where user_id=p.id)
    ) order by joined desc,id) from people p),
    'stats',stats || (select jsonb_build_object('yes',count(*) filter(where intent='yes'),'maybe',count(*) filter(where intent='maybe'),'no',count(*) filter(where intent='no')) from public.training_interest join users on id=user_id),
    'expiring',(select count(*) from periods where expiry between now() and now()+interval '7 days'),
    'members',(select count(*) from periods where expiry>now()),
    'usedCodes',(select jsonb_agg(x) from (select u.email,o.created_at,o.ends_at from public.training_codes c join public.training_orders o on c.used_order=o.id join auth.users u on u.id=o.user_id order by o.created_at desc limit 50) x),
    'topics',(select jsonb_agg(x) from (select t.title,count(distinct a.user_id) readers from public.user_point_activity a join public.knowledge_points k on k.id=a.knowledge_point_id join public.topics t on t.id=k.topic_id where a.view_count>0 and t.status='published' group by t.id,t.title order by readers desc limit 10) x),
    'misses',(select jsonb_agg(x) from (select question_id,count(*) mistakes from public.training_attempts where completed_at>=today-29 and next_review_at is not null group by question_id order by mistakes desc limit 10) x),
    'feedback',(select jsonb_agg(x) from (select content,status,created_at from public.point_feedback union all select feedback,'pilot',created_at from public.pilot_signups where feedback is not null order by created_at desc limit 30) x),
    'calls',(select jsonb_agg(calls) from calls)
  ));
end $$;
revoke execute on function public.operations_snapshot(text,int,int) from public,anon;
grant execute on function public.operations_snapshot(text,int,int) to authenticated;

-- Migration: 202612200002_auto_publish_topics.sql
-- Only skip manual verification for the generated content being published.
-- Keep verification_status unchanged so AI output isn't labelled as human-reviewed.
create function public.is_auto_publishing(p_content_id uuid, p_topic_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.topic_generation_jobs
    where topic_id = p_topic_id and user_id = auth.uid() and status = 'completed'
      and raw_output->>'draft_id' = p_content_id::text
      and raw_output->>'auto_publish' = 'true'
  );
$$;
revoke all on function public.is_auto_publishing(uuid, uuid) from public;
grant execute on function public.is_auto_publishing(uuid, uuid) to authenticated;

create or replace function public.finish_topic_generation(
  p_job_id uuid, p_topic_id uuid, p_summary text, p_category_id uuid,
  p_sections jsonb, p_job_output jsonb
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  source public.topics%rowtype;
  job public.topic_generation_jobs%rowtype;
  draft_id uuid;
  section record;
  section_id uuid;
begin
  if not public.is_admin() then
    raise exception '无法保存此专题';
  end if;
  select * into job from public.topic_generation_jobs
    where id = p_job_id and topic_id = p_topic_id and user_id = auth.uid() and status = 'running'
      and raw_output->>'started_at' = p_job_output->>'started_at'
    for update;
  if not found then raise exception '生成任务已结束'; end if;
  select * into source from public.topics where id = p_topic_id for update;
  if not found or source.user_id is distinct from auth.uid() then
    raise exception '无法保存此专题';
  end if;
  if p_sections is null or jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) = 0 then
    raise exception '生成内容不能为空';
  end if;

  if job.raw_output->>'regeneration' = 'true' and source.status = 'published' then
    if exists (select 1 from public.topics where revision_of = source.id) then
      raise exception '已有未发布的修订，请先在知识库处理';
    end if;
    insert into public.topics (user_id, title, summary, category_id, difficulty, importance, revision_of)
      values (source.user_id, source.title, p_summary, p_category_id, source.difficulty, source.importance, source.id)
      returning id into draft_id;
  elsif job.raw_output->>'regeneration' is distinct from 'true' and source.status = 'draft' and source.revision_of is null then
    draft_id := source.id;
  else
    raise exception '专题状态已变更，无法保存生成结果';
  end if;

  for section in select value, ordinality from jsonb_array_elements(p_sections) with ordinality loop
    insert into public.knowledge_points (topic_id, title, sort_order, point_type, content_md)
      values (draft_id, section.value->>'title', section.ordinality - 1, 'section', section.value->>'content_md')
      returning id into section_id;
    insert into public.knowledge_points (
      topic_id, parent_id, title, sort_order, point_type, content_md, example_md,
      key_takeaways, common_mistakes, interview_questions
    )
    select draft_id, section_id, point.value->>'title', point.ordinality - 1, 'point',
      point.value->>'content_md', point.value->>'example_md', point.value->'key_takeaways',
      point.value->'common_mistakes', point.value->'interview_questions'
    from jsonb_array_elements(section.value->'points') with ordinality as point;
  end loop;

  update public.topics set summary = p_summary, category_id = p_category_id,
    generation_status = 'completed', updated_at = now() where id = draft_id;
  update public.topic_generation_jobs set status = 'completed', finished_at = now(),
    raw_output = p_job_output || jsonb_build_object('draft_id', draft_id, 'auto_publish', true)
    where id = job.id;
  -- Keep the staging ID only during this transaction. The job links to the live topic.
  perform public.publish_reviewed_topic(draft_id);
  update public.topic_generation_jobs set raw_output = raw_output - 'draft_id' where id = job.id;
  return source.id;
end;
$$;

create or replace function public.require_topic_review() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.generation_status <> 'completed' or exists (
    select 1 from public.topic_generation_jobs where topic_id = new.id and status <> 'completed'
  ) then
    raise exception '专题生成尚未成功完成';
  end if;
  if exists (
    select 1 from public.topic_generation_jobs where topic_id = new.id and status = 'completed'
  ) and not exists (
    select 1 from public.knowledge_points where topic_id = new.id and parent_id is not null
  ) then
    raise exception '生成的专题至少需要一个知识点';
  end if;
  if not public.is_auto_publishing(new.id, new.id) and exists (
    select 1 from public.knowledge_points where topic_id = new.id
      and parent_id is not null and verification_status <> 'verified'
  ) then
    raise exception '请先校验所有知识点，再发布专题';
  end if;
  perform pg_advisory_xact_lock(7291, 9);
  if exists (select 1 from public.topics where status = 'published' and title = new.title and id <> new.id) then
    raise exception '知识库已有同名专题，无法重复发布';
  end if;
  return new;
end;
$$;

create or replace function public.publish_reviewed_topic(p_draft_id uuid) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  draft public.topics%rowtype;
  source public.topics%rowtype;
  draft_point public.knowledge_points%rowtype;
  live_point_id uuid;
  live_parent_id uuid;
  matched_ids uuid[];
  live_ids jsonb := '{}'::jsonb;
begin
  select * into draft from public.topics where id = p_draft_id for update;
  if not found or draft.user_id is distinct from auth.uid() or not public.is_admin() or draft.status <> 'draft' then
    raise exception '找不到可发布的草稿';
  end if;
  perform 1 from public.knowledge_points where topic_id = draft.id order by id for update;
  if draft.revision_of is null then
    update public.topics set status = 'published', updated_at = now() where id = draft.id;
    return draft.id;
  end if;

  if draft.generation_status <> 'completed' or not exists (
    select 1 from public.knowledge_points where topic_id = draft.id and parent_id is not null
  ) then
    raise exception '修订尚未生成完成或没有知识点';
  end if;
  if not public.is_auto_publishing(draft.id, draft.revision_of) and exists (
    select 1 from public.knowledge_points where topic_id = draft.id
      and parent_id is not null and verification_status <> 'verified'
  ) then
    raise exception '请先校验所有知识点，再发布修订';
  end if;

  select * into source from public.topics where id = draft.revision_of for update;
  if not found or source.status <> 'published' then raise exception '找不到已发布的原专题'; end if;
  perform 1 from public.knowledge_points where topic_id = source.id order by id for update;
  insert into public.topic_content_versions (user_id, topic_id, version, snapshot)
    select source.user_id, source.id, source.content_version,
      jsonb_build_object('topic', to_jsonb(source), 'points', coalesce(jsonb_agg(to_jsonb(point) order by point.sort_order, point.id), '[]'::jsonb))
    from public.knowledge_points point where point.topic_id = source.id;

  -- Match only a unique title within the same chapter. Never delete live points.
  -- The published list is reordered below so unmatched points follow revised ones.
  for draft_point in
    select * from public.knowledge_points where topic_id = draft.id
    order by (parent_id is not null), sort_order, id
  loop
    live_parent_id := (live_ids->>draft_point.parent_id::text)::uuid;
    if draft_point.parent_id is not null and live_parent_id is null then
      raise exception '修订草稿包含无法识别的章节';
    end if;
    live_point_id := null;
    if (select count(*) from public.knowledge_points p where p.topic_id = draft.id
      and p.parent_id is not distinct from draft_point.parent_id
      and lower(btrim(p.title)) = lower(btrim(draft_point.title))) = 1 then
      select array_agg(p.id) into matched_ids from public.knowledge_points p
      where p.topic_id = source.id and p.parent_id is not distinct from live_parent_id
        and lower(btrim(p.title)) = lower(btrim(draft_point.title));
      if cardinality(matched_ids) = 1 then live_point_id := matched_ids[1]; end if;
    end if;

    if live_point_id is null then
      insert into public.knowledge_points (topic_id, parent_id, title, point_type)
        values (source.id, live_parent_id, draft_point.title, draft_point.point_type)
        returning id into live_point_id;
    end if;
    update public.knowledge_points set title = draft_point.title,
      content_md = draft_point.content_md, example_md = draft_point.example_md,
      key_takeaways = draft_point.key_takeaways, common_mistakes = draft_point.common_mistakes,
      interview_questions = draft_point.interview_questions,
      interview_question_answers = draft_point.interview_question_answers,
      verification_status = draft_point.verification_status, updated_at = now()
    where id = live_point_id;
    live_ids := live_ids || jsonb_build_object(draft_point.id, live_point_id);
  end loop;

  with mapping as (
    select data.value::uuid as live_id, p.sort_order from jsonb_each_text(live_ids) data
      join public.knowledge_points p on p.id = data.key::uuid
  ), ordered as (
    select p.id, row_number() over (partition by p.parent_id
      order by (m.live_id is null), coalesce(m.sort_order, p.sort_order), p.id) - 1 as position
    from public.knowledge_points p left join mapping m on m.live_id = p.id where p.topic_id = source.id
  )
  update public.knowledge_points p set sort_order = ordered.position from ordered
    where p.id = ordered.id and p.sort_order is distinct from ordered.position;

  update public.topics set summary = draft.summary, category_id = draft.category_id,
    content_version = content_version + 1, updated_at = now() where id = source.id;
  delete from public.topics where id = draft.id;
  return source.id;
end;
$$;

notify pgrst, 'reload schema';

commit;
