begin;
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
commit;
