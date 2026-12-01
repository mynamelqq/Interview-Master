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
