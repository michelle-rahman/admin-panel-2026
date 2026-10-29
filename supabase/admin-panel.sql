-- Run in Supabase Dashboard > SQL Editor after the media app's assignment-4.sql.
-- Adds database-enforced superadmin access for the separate admin app.

alter table public.profiles
  add column if not exists is_superadmin boolean not null default false;
alter table public.profiles
  add column if not exists email text;

-- Keep profile email in sync with Supabase Auth so admins can identify users.
update public.profiles as p
set email = u.email
from auth.users as u
where p.id = u.id and p.email is distinct from u.email;

create or replace function public.sync_profile_from_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, first_name, last_name)
  values (
    new.id,
    new.email,
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'given_name', new.raw_user_meta_data ->> 'first_name')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'family_name', new.raw_user_meta_data ->> 'last_name')), '')
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;
revoke all on function public.sync_profile_from_auth_user() from public, anon, authenticated;

drop trigger if exists sync_profile_after_auth_insert on auth.users;
create trigger sync_profile_after_auth_insert
  after insert on auth.users
  for each row execute function public.sync_profile_from_auth_user();

drop trigger if exists sync_profile_after_auth_email_update on auth.users;
create trigger sync_profile_after_auth_email_update
  after update of email on auth.users
  for each row execute function public.sync_profile_from_auth_user();

-- Prevent regular users from changing their own privilege flag.
revoke update on public.profiles from authenticated;
grant update (first_name, last_name, avatar_url, updated_at) on public.profiles to authenticated;

create or replace function public.is_current_user_superadmin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and is_superadmin is true
  );
$$;
revoke all on function public.is_current_user_superadmin() from public, anon;
grant execute on function public.is_current_user_superadmin() to authenticated;

drop policy if exists "Superadmins can read all profiles" on public.profiles;
create policy "Superadmins can read all profiles"
  on public.profiles for select to authenticated
  using ((select public.is_current_user_superadmin()));

-- Existing assignment-4 grants the vote columns needed by the dashboard.
drop policy if exists "Superadmins can read all votes" on public.caption_votes;
create policy "Superadmins can read all votes"
  on public.caption_votes for select to authenticated
  using ((select public.is_current_user_superadmin()));

-- Keep only the explicit detail columns granted by assignment-4.sql.
drop policy if exists "Superadmins can read all generation details" on public.caption_generation_details;
create policy "Superadmins can read all generation details"
  on public.caption_generation_details for select to authenticated
  using ((select public.is_current_user_superadmin()));

grant insert (generation_id, user_id, source_text, prompt_text)
  on public.caption_generation_details to authenticated;
grant update (source_text, prompt_text)
  on public.caption_generation_details to authenticated;
drop policy if exists "Superadmins can create generation details" on public.caption_generation_details;
create policy "Superadmins can create generation details"
  on public.caption_generation_details for insert to authenticated
  with check ((select public.is_current_user_superadmin()));
drop policy if exists "Superadmins can update generation details" on public.caption_generation_details;
create policy "Superadmins can update generation details"
  on public.caption_generation_details for update to authenticated
  using ((select public.is_current_user_superadmin()))
  with check ((select public.is_current_user_superadmin()));

-- Keep public feed reads intact; grant authenticated admins the columns and
-- policies needed to manage media through the server-side Supabase client.
-- Keep the feed's column-level grant; do not expose caption owner IDs to every
-- authenticated member just to render the superadmin-only dashboard.
grant insert (user_id, image_path, humor_style, caption_text) on public.caption_generations to authenticated;
grant update (image_path, humor_style, caption_text) on public.caption_generations to authenticated;
grant delete on public.caption_generations to authenticated;

drop policy if exists "Superadmins can create media" on public.caption_generations;
create policy "Superadmins can create media"
  on public.caption_generations for insert to authenticated
  with check ((select public.is_current_user_superadmin()));

drop policy if exists "Superadmins can update media" on public.caption_generations;
create policy "Superadmins can update media"
  on public.caption_generations for update to authenticated
  using ((select public.is_current_user_superadmin()))
  with check ((select public.is_current_user_superadmin()));

drop policy if exists "Superadmins can delete media" on public.caption_generations;
create policy "Superadmins can delete media"
  on public.caption_generations for delete to authenticated
  using ((select public.is_current_user_superadmin()));

-- Admin uploads use the existing public meme-images bucket so the feed can
-- render them. Only superadmins gain these cross-user storage permissions.
drop policy if exists "Superadmins can upload meme images" on storage.objects;
create policy "Superadmins can upload meme images"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'meme-images' and (select public.is_current_user_superadmin()));
drop policy if exists "Superadmins can delete meme images" on storage.objects;
create policy "Superadmins can delete meme images"
  on storage.objects for delete to authenticated
  using (bucket_id = 'meme-images' and (select public.is_current_user_superadmin()));

-- Week 7 observability and configuration catalog. Existing Week 7 tables are
-- secured only for superadmins; missing tables are skipped safely.
do $$
declare
  t text;
  p record;
  seq_name text;
  read_tables text[] := array['prompt_chains','prompt_chain_steps','generation_requests','llm_responses'];
  crud_tables text[] := array['terms','ai_generation_examples','generation_examples','llm_models','llm_providers','allowed_signup_domains','whitelisted_emails','whitelisted_email_addresses'];
begin
  foreach t in array read_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('revoke all on public.%I from public, anon, authenticated', t);
      execute format('grant select on public.%I to authenticated', t);
      for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
        execute format('drop policy if exists %I on public.%I', p.policyname, t);
      end loop;
      execute format('create policy %I on public.%I for select to authenticated using ((select public.is_current_user_superadmin()))', 'Superadmins can read ' || t, t);
    end if;
  end loop;
  foreach t in array crud_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('revoke all on public.%I from public, anon, authenticated', t);
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
      for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
        execute format('drop policy if exists %I on public.%I', p.policyname, t);
      end loop;
      execute format('create policy %I on public.%I for all to authenticated using ((select public.is_current_user_superadmin())) with check ((select public.is_current_user_superadmin()))', 'Superadmins manage ' || t, t);
    end if;
  end loop;
  if to_regclass('public.prompt_chain_mix') is not null then
    alter table public.prompt_chain_mix enable row level security;
    revoke all on public.prompt_chain_mix from public, anon, authenticated;
    grant select on public.prompt_chain_mix to authenticated;
    grant update (weight) on public.prompt_chain_mix to authenticated;
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'prompt_chain_mix' loop
      execute format('drop policy if exists %I on public.prompt_chain_mix', p.policyname);
    end loop;
    create policy "Superadmins can read prompt chain mix" on public.prompt_chain_mix for select to authenticated using ((select public.is_current_user_superadmin()));
    drop policy if exists "Superadmins can update prompt chain mix weight" on public.prompt_chain_mix;
    create policy "Superadmins can update prompt chain mix weight" on public.prompt_chain_mix for update to authenticated using ((select public.is_current_user_superadmin())) with check ((select public.is_current_user_superadmin()));
  end if;

  for seq_name in
    select s.relname
    from pg_class s
    join pg_namespace sn on sn.oid = s.relnamespace
    join pg_depend d on d.objid = s.oid and d.deptype in ('a','i')
    join pg_class tbl on tbl.oid = d.refobjid
    where sn.nspname = 'public' and s.relkind = 'S'
      and tbl.relname = any (crud_tables || read_tables || array['prompt_chain_mix'])
  loop
    execute format('grant usage, select on sequence public.%I to authenticated', seq_name);
  end loop;
end;
$$;

-- BOOTSTRAP (run separately after the migration):
-- 1. Deploy the app and sign in once with Google, creating your profile.
-- 2. Copy your user UUID from Supabase Dashboard > Authentication > Users.
-- 3. Replace the placeholder, then run this as the database owner:
-- update public.profiles set is_superadmin = true where id = 'YOUR_AUTH_USER_UUID';
