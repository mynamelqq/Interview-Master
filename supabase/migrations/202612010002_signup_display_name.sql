-- Copy the display name supplied at signup into the existing profile row.
create or replace function public.create_reader_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, is_admin)
  values (
    new.id,
    nullif(left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 40), ''),
    false
  );
  return new;
end;
$$;
