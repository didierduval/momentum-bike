-- Momentum friends (4.12.1, docs/ARCHITECTURE.md §10 D76, docs/social/README.md): the server side, part 2 of 2, for pictures
-- and videos. Run after social-1.sql in the Supabase dashboard's SQL Editor. Running it again is safe. Without it everything
-- but pictures and videos works.
--
-- One private place ("bucket") called "social". A file lives at <the person's own id>/<a random id>.<jpg|mp4|webm>: the
-- account's id is in no file's name.
--   * Put there: only into one's own folder, 8 MB a file at most, 60 files and 80 MB a person (the free plan has 1 GB).
--   * Read: the file's owner, and whoever sees the share it belongs to (social.sees); a file no share names: only its owner.
--   * Never changed; deleted by its owner, also after leaving (the folder stays theirs while the account is there).

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('social', 'social', false, 8388608, array['image/jpeg', 'video/mp4', 'video/webm'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

/* Whether the file is in the folder of who asks. */
create or replace function social.file_mine(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(split_part(p_name, '/', 1) = social.my_id()::text, false);
$$;

/* Whether one more file fits for who asks: taking part, under 60 files and 80 MB. */
create or replace function social.file_fits() returns boolean
language sql stable security definer set search_path = '' as $$
  select social.joined(me.id) and (select count(*) < 60 and coalesce(sum((o.metadata ->> 'size')::bigint), 0) < 83886080
    from storage.objects o where o.bucket_id = 'social' and o.name like me.id::text || '/%')
  from (select social.my_id() as id) me;
$$;

/* Whether who asks may open this file. */
create or replace function social.file_seen(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select social.file_mine(p_name)
    or exists (select 1 from public.soc_posts s where s.media = p_name and social.sees(social.my_id(), s));
$$;

revoke all on function social.file_mine(text), social.file_fits(), social.file_seen(text) from public, anon;
grant execute on function social.file_mine(text), social.file_fits(), social.file_seen(text) to authenticated;

drop policy if exists "social: put into my folder" on storage.objects;
create policy "social: put into my folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'social' and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|mp4|webm)$'
    and social.file_mine(name) and social.file_fits());
drop policy if exists "social: read what is shared with me" on storage.objects;
create policy "social: read what is shared with me" on storage.objects for select to authenticated
  using (bucket_id = 'social' and social.file_seen(name));
drop policy if exists "social: delete mine" on storage.objects;
create policy "social: delete mine" on storage.objects for delete to authenticated
  using (bucket_id = 'social' and social.file_mine(name));

commit;
