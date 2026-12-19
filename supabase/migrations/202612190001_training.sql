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
