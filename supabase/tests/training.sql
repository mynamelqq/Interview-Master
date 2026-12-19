-- Run after migrations, in an isolated test database only.
begin;
insert into auth.users(id) values ('f46d3696-c3a8-44cf-a4b8-a63421166a3c');
insert into public.training_reviews(question_id,version,approved) values ('trial','v1',true),('private','v1',false);
set local role authenticated;
select set_config('request.jwt.claim.sub','f46d3696-c3a8-44cf-a4b8-a63421166a3c',true);
do $$
begin
  if exists(select from public.training_reviews where question_id='private') then raise exception 'unreviewed'; end if;
  begin
    insert into public.training_reviews(question_id,version,approved) values ('forged','v1',true);
    raise exception 'self approval';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.training_balance(auth.uid(),'live');
    raise exception 'reader rpc';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.training_orders(user_id,environment) values(auth.uid(),'live');
    raise exception 'forged order';
  exception when insufficient_privilege then null;
  end;
  insert into public.pilot_signups(user_id,experience) values(auth.uid(),'校招');
  update public.pilot_signups set feedback='ok' where user_id=auth.uid();
  assert (select feedback from public.pilot_signups where user_id=auth.uid())='ok';
  delete from public.pilot_signups where user_id=auth.uid();
end $$;
reset role;
set local role service_role;
do $$
declare
  u uuid:='f46d3696-c3a8-44cf-a4b8-a63421166a3c';
  ticket uuid;
  ord uuid;
  before_expiry timestamptz;
begin
  assert public.reserve_training(u,'live','trial','v2') is null;
  assert public.reserve_training(u,'live','private','v1') is null;
  for i in 1..3 loop
    ticket:=public.reserve_training(u,'live','trial','v1');
    assert ticket is not null;
    assert public.reserve_training(u,'live','trial','v1') is null;
    update public.training_attempts set completed_at=now() where id=ticket;
  end loop;
  assert public.reserve_training(u,'live','trial','v1') is null;
  assert (select count(*) from public.training_latest(u))=1;
  insert into public.training_orders(user_id,environment) values(u,'sandbox') returning id into ord;
  assert not public.settle_training_order(ord,'live','trade',3900,false);
  assert not public.settle_training_order(ord,'sandbox','trade',1,false);
  assert public.settle_training_order(ord,'sandbox','trade',3900,false);
  assert (select remaining from public.training_balance(u,'live'))=0;
  select expires into before_expiry from public.training_balance(u,'sandbox');
  assert before_expiry = now()+interval '720 hours';
  assert public.settle_training_order(ord,'sandbox','trade',3900,false);
  assert not public.settle_training_order(ord,'sandbox','other',3900,false);
  assert (select expires from public.training_balance(u,'sandbox'))=before_expiry;
  assert (select remaining from public.training_balance(u,'sandbox'))=300;
  ticket:=public.reserve_training(u,'sandbox','trial','v1');
  assert ticket is not null;
  assert (select remaining from public.training_balance(u,'sandbox'))=299;
  delete from public.training_attempts where id=ticket;
  assert (select remaining from public.training_balance(u,'sandbox'))=300;
  assert public.settle_training_order(ord,'sandbox','trade',3900,true);
  assert public.settle_training_order(ord,'sandbox','trade',3900,false);
  assert (select remaining from public.training_balance(u,'sandbox'))=0;
end $$;
rollback;
