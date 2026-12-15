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
