-- Run against an isolated, fully migrated Supabase database.
begin;
select set_config('test.admin_id', gen_random_uuid()::text, true);
select set_config('test.reader_id', gen_random_uuid()::text, true);
select set_config('test.live_id', gen_random_uuid()::text, true);
select set_config('test.chapter_id', gen_random_uuid()::text, true);
select set_config('test.point_id', gen_random_uuid()::text, true);
select set_config('test.retained_id', gen_random_uuid()::text, true);
select set_config('test.sections', '[{"title":"Basics","points":[{"title":"Existing","content_md":"revised","key_takeaways":[],"common_mistakes":[],"interview_questions":[]},{"title":"New","key_takeaways":[],"common_mistakes":[],"interview_questions":[]}]}]', true);
insert into auth.users(id, email) values
  (current_setting('test.admin_id')::uuid, current_setting('test.admin_id') || '@example.test'),
  (current_setting('test.reader_id')::uuid, current_setting('test.reader_id') || '@example.test');
update public.profiles set is_admin = true where id = current_setting('test.admin_id')::uuid;
insert into public.topics(id, user_id, title, status, generation_status)
  values (current_setting('test.live_id')::uuid, current_setting('test.admin_id')::uuid,
    'Review fixture ' || current_setting('test.live_id'), 'published', 'completed');
insert into public.knowledge_points(id, topic_id, title, point_type)
  values (current_setting('test.chapter_id')::uuid, current_setting('test.live_id')::uuid, 'Basics', 'section');
insert into public.knowledge_points(id, topic_id, parent_id, title, content_md) values
  (current_setting('test.point_id')::uuid, current_setting('test.live_id')::uuid, current_setting('test.chapter_id')::uuid, 'Existing', 'original'),
  (current_setting('test.retained_id')::uuid, current_setting('test.live_id')::uuid, current_setting('test.chapter_id')::uuid, 'Unmatched', 'keep');
insert into public.user_point_notes(user_id, knowledge_point_id, content_md)
  values (current_setting('test.reader_id')::uuid, current_setting('test.chapter_id')::uuid, 'reader note');
insert into public.user_point_progress(user_id, knowledge_point_id, mastery_level)
  values (current_setting('test.reader_id')::uuid, current_setting('test.point_id')::uuid, 3);
insert into public.user_point_activity(user_id, knowledge_point_id, is_favorite)
  values (current_setting('test.reader_id')::uuid, current_setting('test.retained_id')::uuid, true);
insert into public.review_records(user_id, knowledge_point_id, mastery_after)
  values (current_setting('test.reader_id')::uuid, current_setting('test.retained_id')::uuid, 3);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin_id'), 'role', 'authenticated')::text, true);
do $$
declare
  new_topic_id uuid;
  job_id uuid;
  revision_id uuid;
begin
  insert into public.topics(user_id, title) values (auth.uid(), 'New fixture ' || gen_random_uuid())
    returning id into new_topic_id;
  insert into public.topic_generation_jobs(user_id, topic_id, input_title, status, raw_output)
    values (auth.uid(), new_topic_id, 'New fixture', 'running', '{"started_at":"attempt"}') returning id into job_id;
  perform public.finish_topic_generation(job_id, new_topic_id, 'new', null,
    current_setting('test.sections')::jsonb, '{"started_at":"attempt"}');
  if not exists (select 1 from public.topics where id = new_topic_id and status = 'draft' and generation_status = 'completed') then
    raise exception 'New generation did not remain a completed draft';
  end if;
  begin
    update public.topics set status = 'published' where id = new_topic_id;
    raise exception 'Unreviewed generation was published';
  exception when raise_exception then
    if sqlerrm <> '请先校验所有知识点，再发布专题' then raise; end if;
  end;
  update public.knowledge_points set verification_status = 'verified' where topic_id = new_topic_id and parent_id is not null;
  if public.publish_reviewed_topic(new_topic_id) <> new_topic_id then
    raise exception 'Reviewed new draft could not be published';
  end if;

  insert into public.topic_generation_jobs(user_id, topic_id, input_title, status, raw_output)
    values (auth.uid(), current_setting('test.live_id')::uuid, 'Revision fixture', 'running',
      '{"regeneration":true,"started_at":"attempt"}') returning id into job_id;
  revision_id := public.finish_topic_generation(job_id, current_setting('test.live_id')::uuid, 'updated', null,
    current_setting('test.sections')::jsonb, '{"regeneration":true,"started_at":"attempt"}');
  perform set_config('test.revision_id', revision_id::text, true);
  begin
    perform public.publish_reviewed_topic(revision_id);
    raise exception 'Unreviewed revision was published';
  exception when raise_exception then
    if sqlerrm <> '请先校验所有知识点，再发布修订' then raise; end if;
  end;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.reader_id'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists (select 1 from public.knowledge_points where topic_id = current_setting('test.revision_id')::uuid)
    or not exists (select 1 from public.knowledge_points where id = current_setting('test.point_id')::uuid and content_md = 'original') then
    raise exception 'A reader saw changes before review';
  end if;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin_id'), 'role', 'authenticated')::text, true);
update public.knowledge_points set verification_status = 'verified'
  where topic_id = current_setting('test.revision_id')::uuid and parent_id is not null;
select public.publish_reviewed_topic(current_setting('test.revision_id')::uuid);
do $$
begin
  if exists (select 1 from public.topics where id = current_setting('test.revision_id')::uuid)
    or not exists (select 1 from public.topic_content_versions where topic_id = current_setting('test.live_id')::uuid and version = 1) then
    raise exception 'Revision was not consumed or the original snapshot is missing';
  end if;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.reader_id'), 'role', 'authenticated')::text, true);
do $$
begin
  if not exists (select 1 from public.knowledge_points where id = current_setting('test.point_id')::uuid and content_md = 'revised')
    or not exists (select 1 from public.knowledge_points where id = current_setting('test.retained_id')::uuid and content_md = 'keep')
    or not exists (select 1 from public.knowledge_points where topic_id = current_setting('test.live_id')::uuid and title = 'New')
    or not exists (select 1 from public.user_point_notes where knowledge_point_id = current_setting('test.chapter_id')::uuid and content_md = 'reader note')
    or not exists (select 1 from public.user_point_progress where knowledge_point_id = current_setting('test.point_id')::uuid and mastery_level = 3)
    or not exists (select 1 from public.user_point_activity where knowledge_point_id = current_setting('test.retained_id')::uuid and is_favorite)
    or not exists (select 1 from public.review_records where knowledge_point_id = current_setting('test.retained_id')::uuid and mastery_after = 3) then
    raise exception 'Revision did not retain learning data or publish the expected content';
  end if;
end;
$$;
rollback;
