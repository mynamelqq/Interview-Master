-- Public catalogue exposes only approved identifiers, never reviewers or scoring criteria.
create or replace function public.published_question_versions()
returns table(question_id text, version text)
language sql stable security definer set search_path = ''
as $$
  select r.question_id, r.version from public.training_reviews r where r.approved;
$$;
revoke all on function public.published_question_versions() from public;
grant execute on function public.published_question_versions() to anon, authenticated;
