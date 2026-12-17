alter table public.ai_model_groups
  add column if not exists kind text not null default 'chat'
  check (kind in ('chat', 'image'));

alter table public.ai_model_groups
  drop constraint if exists ai_model_groups_user_id_name_key;

alter table public.ai_model_groups
  add constraint ai_model_groups_user_id_kind_name_key unique (user_id, kind, name);

create index if not exists ai_model_groups_user_kind_idx
  on public.ai_model_groups(user_id, kind, created_at);
