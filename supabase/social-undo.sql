-- Momentum friends (4.12.1, docs/ARCHITECTURE.md §10 D76): takes back everything social-1.sql and social-2-files.sql added,
-- with every share, comment, friendship and challenge in it, and what was kept per account (the age answers, the marks of who
-- was closed out). The sync (supabase/schema.sql) and the accounts stay as they are.
-- First empty and delete the bucket "social" in the dashboard (Storage › social › ⋯ › Empty bucket, then Delete bucket):
-- Supabase lets no SQL delete files. Then run this in the SQL Editor. The app notices within a few minutes and offers the demo.

begin;

-- the three rules of the files; where this editor may not change them, they go with the helpers they need (below)
do $$
begin
  drop policy if exists "social: put into my folder" on storage.objects;
  drop policy if exists "social: read what is shared with me" on storage.objects;
  drop policy if exists "social: delete mine" on storage.objects;
exception when insufficient_privilege then
  raise notice 'The rules of the files go with the schema "social".';
end $$;

do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'soc\_%' loop
    execute format('drop function %s cascade', f.sig);
  end loop;
end $$;

drop table if exists public.soc_counts, public.soc_ages, public.soc_out, public.soc_reports, public.soc_challenge_people,
  public.soc_challenges, public.soc_cheers, public.soc_live, public.soc_comments, public.soc_reactions, public.soc_post_groups,
  public.soc_post_people, public.soc_posts, public.soc_group_people, public.soc_groups, public.soc_blocks,
  public.soc_follows, public.soc_friends, public.soc_people, public.soc_accounts cascade;

drop schema if exists social cascade;

commit;

notify pgrst, 'reload schema';
