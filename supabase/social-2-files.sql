-- Momentum friends (4.12.0, docs/ARCHITECTURE.md §10 D76, docs/social/README.md): the server side, part 2 of 2, for pictures
-- and videos. Run after social-1.sql in the Supabase dashboard's SQL Editor. Running it again is safe. Without it everything
-- but pictures and videos works.
--
-- One private place ("bucket") called "social". A file lives at <the person's id>/<a random id>.<jpg|mp4|webm>.
--   * Put there: only into one's own folder, 8 MB a file at most, 60 files and 80 MB a person (the free plan has 1 GB).
--   * Read: the file's owner, and whoever sees the share it belongs to (social.sees); a file no share names: only its owner.
--   * Never changed; deleted by its owner.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('social', 'social', false, 8388608, array['image/jpeg', 'video/mp4', 'video/webm'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

/* Whether one more file fits for this person. */
create or replace function social.file_fits(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select social.joined(p) and count(*) < 60 and coalesce(sum((o.metadata ->> 'size')::bigint), 0) < 83886080
  from storage.objects o where o.bucket_id = 'social' and o.name like p::text || '/%';
$$;

/* Whether v may open this file. */
create or replace function social.sees_file(v uuid, p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(p_name, '/', 1) = v::text
    or exists (select 1 from public.soc_posts s where s.media = p_name and social.sees(v, s));
$$;

revoke all on function social.file_fits(uuid), social.sees_file(uuid, text) from public, anon;
grant execute on function social.file_fits(uuid), social.sees_file(uuid, text) to authenticated;

drop policy if exists "social: put into my folder" on storage.objects;
create policy "social: put into my folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'social' and split_part(name, '/', 1) = (select auth.uid())::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|mp4|webm)$' and social.file_fits((select auth.uid())));
drop policy if exists "social: read what is shared with me" on storage.objects;
create policy "social: read what is shared with me" on storage.objects for select to authenticated
  using (bucket_id = 'social' and social.sees_file((select auth.uid()), name));
drop policy if exists "social: delete mine" on storage.objects;
create policy "social: delete mine" on storage.objects for delete to authenticated
  using (bucket_id = 'social' and split_part(name, '/', 1) = (select auth.uid())::text);

commit;
