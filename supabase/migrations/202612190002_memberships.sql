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
