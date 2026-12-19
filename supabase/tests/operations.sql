begin;
insert into auth.users(id,email,email_confirmed_at) values
('dcf40a5e-48b5-41b7-8878-60c0dff37199','operator@example.test',now()),
('dcf40a5e-48b5-41b7-8878-60c0dff37198','learner@example.test',now());
update public.profiles set is_admin=true where id='dcf40a5e-48b5-41b7-8878-60c0dff37199';
set local role authenticated;
select set_config('request.jwt.claim.sub','dcf40a5e-48b5-41b7-8878-60c0dff37198',true);
select public.study_visit(true);
select public.study_visit(false);
do $$begin
 begin perform public.operations_snapshot();raise exception 'reader access';exception when insufficient_privilege then null;end;
end$$;
select set_config('request.jwt.claim.sub','dcf40a5e-48b5-41b7-8878-60c0dff37199',true);
do $$declare result jsonb;begin
 result:=public.operations_snapshot('learner@example.test');
 assert (result->>'quiz')::int>=1;
 assert (result->>'matches')::int=1;
 assert jsonb_array_length(public.operations_snapshot('',0,3))=3;
end$$;
reset role;
do $$begin
 for i in 1..5 loop
 insert into public.training_attempts(user_id,question_id,version) values('dcf40a5e-48b5-41b7-8878-60c0dff37198','test','a');
 end loop;
 begin
 insert into public.training_attempts(user_id,question_id,version) values('dcf40a5e-48b5-41b7-8878-60c0dff37198','test','a');
 raise exception 'rate check failed';
 exception when raise_exception then if sqlerrm<>'grading_rate_limit' then raise;end if;end;
end$$;
rollback;
