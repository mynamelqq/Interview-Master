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
