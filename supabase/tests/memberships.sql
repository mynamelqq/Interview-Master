begin;
insert into auth.users(id,email,email_confirmed_at) values
('547c0129-bb2c-405e-a000-000000000001','admin@pilot.invalid',now()),
('547c0129-bb2c-405e-a000-000000000002','reader@pilot.invalid',now());
update public.profiles set is_admin=true where id='547c0129-bb2c-405e-a000-000000000001';
set local role authenticated;
do $$
declare
  a uuid:='547c0129-bb2c-405e-a000-000000000001';
  r uuid:='547c0129-bb2c-405e-a000-000000000002';
  token text;
  summary jsonb;
begin
  perform set_config('request.jwt.claim.sub',a::text,true);
  token:=public.member_center('issue')->>'code';
  perform public.member_center('gift','reader@pilot.invalid',gen_random_uuid());
  perform set_config('request.jwt.claim.sub',r::text,true);
  begin
    perform public.member_center('issue');
    raise exception 'reader issued code';
  exception when raise_exception then
    if sqlerrm <> 'Admin required' then raise; end if;
  end;
  perform public.member_center('redeem',token);
  begin
    perform public.member_center('redeem',token);
    raise exception 'double redemption';
  exception when raise_exception then
    if sqlerrm <> 'Invalid code' then raise; end if;
  end;
  perform public.member_center('intent','no');
  perform public.member_center('intent','yes');
  summary:=public.member_center('remind','on');
  assert (summary->>'until')::timestamptz=now()+interval '1440 hours';
  assert summary#>>'{balance,remaining}'='300';
  assert summary->>'stats' is null;
  perform set_config('request.jwt.claim.sub',a::text,true);
  summary:=public.member_center();
  assert summary#>>'{stats,yes}'='1' and summary#>>'{stats,no}'='0';
end $$;
reset role;
do $$ begin
  assert public.send_training_launch('547c0129-bb2c-405e-a000-000000000001')=1;
  assert public.send_training_launch('547c0129-bb2c-405e-a000-000000000001')=0;
  assert (select sum(amount) from public.training_orders where user_id='547c0129-bb2c-405e-a000-000000000002')=0;
end $$;
rollback;
