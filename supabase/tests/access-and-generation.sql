-- Run against an isolated, fully migrated Supabase database with psql -v ON_ERROR_STOP=1.
-- All fixtures and writes are rolled back, including on assertion failure.
begin;
select set_config('test.admin_id', gen_random_uuid()::text, true);
select set_config('test.reader_id', gen_random_uuid()::text, true);
select set_config('test.draft_id', gen_random_uuid()::text, true);
select set_config('test.public_id', gen_random_uuid()::text, true);
select set_config('test.title', 'queue-test-' || gen_random_uuid()::text, true);

insert into auth.users(id, email) values
  (current_setting('test.admin_id')::uuid, current_setting('test.admin_id') || '@example.test'),
  (current_setting('test.reader_id')::uuid, current_setting('test.reader_id') || '@example.test');
update public.profiles set is_admin = true where id = current_setting('test.admin_id')::uuid;
insert into public.topics(id, user_id, title, status, generation_status) values
  (current_setting('test.draft_id')::uuid, current_setting('test.admin_id')::uuid, 'Private fixture', 'draft', 'completed'),
  (current_setting('test.public_id')::uuid, current_setting('test.admin_id')::uuid, 'Public fixture', 'published', 'completed');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.reader_id'), 'role', 'authenticated')::text, true);
do $$
begin
  if exists(select 1 from public.topics where id = current_setting('test.draft_id')::uuid) then
    raise exception 'Reader can see another account draft';
  end if;
  if not exists(select 1 from public.topics where id = current_setting('test.public_id')::uuid) then
    raise exception 'Reader cannot read published topic';
  end if;
  update public.profiles set is_admin = true where id = auth.uid();
  if public.is_admin() then raise exception 'Reader can promote themselves'; end if;
  begin
    perform public.enqueue_generation_topics(array[current_setting('test.title')], 2, 'test', null);
    raise exception 'Reader can enqueue generation';
  exception when raise_exception then
    if sqlerrm <> 'Only administrators can create topics' then raise; end if;
  end;
end;
$$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('test.admin_id'), 'role', 'authenticated')::text, true);
do $$
declare result jsonb;
begin
  result := public.enqueue_generation_topics(array[current_setting('test.title'), current_setting('test.title')], 2, 'test', null);
  if jsonb_array_length(result->'created') <> 1 or jsonb_array_length(result->'skipped') <> 1 then
    raise exception 'Duplicate submission was not deduplicated';
  end if;
  if (select count(*) from public.topic_generation_jobs where input_title = current_setting('test.title')) <> 1 then
    raise exception 'Expected one atomic topic/job pair';
  end if;
  begin
    perform public.enqueue_generation_topics(array[current_setting('test.title') || '-rollback', ''], 2, 'test', null);
    raise exception 'Invalid batch accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid title' then raise; end if;
  end;
  if exists(select 1 from public.topics where title = current_setting('test.title') || '-rollback') then
    raise exception 'Failed batch left a partial topic';
  end if;
end;
$$;
reset role;
rollback;
