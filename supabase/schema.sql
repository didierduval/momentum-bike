-- Momentum accounts and cloud sync (3.10.0, docs/ARCHITECTURE.md §12): the whole server side.
-- Run once in the Supabase dashboard: SQL Editor → New query → paste this file → Run. Running it again is safe.
--
-- One table holds every synced thing of every user, one row per item:
--   kind 'ride'     an activity record (a ride, a workout, an outdoor activity…), id = the record's id
--   kind 'streams'  its per-second data (power, cadence, heart rate, GPS…), id = the record's id
--   kind 'lib.*'    an item of the library (own workouts, exercises, plans…), id = the item's id
--   kind 'settings' a section of the settings, id = the section's name
-- A deletion is kept as a row with deleted = true and no data (a tombstone), so other devices learn about it.
-- updated_at is the device's clock when the item last changed; the newest change wins (last write wins). The server
-- stamps changed_at itself; devices ask for the rows changed since their last visit.

create table if not exists public.items (
  user_id    uuid    not null references auth.users (id) on delete cascade,
  kind       text    not null check (char_length(kind) between 1 and 40),
  id         text    not null check (char_length(id) between 1 and 200),
  data       jsonb,
  deleted    boolean not null default false,
  updated_at bigint  not null check (updated_at >= 0),
  device     text    not null check (char_length(device) between 1 and 64),
  changed_at timestamptz not null default clock_timestamp(),
  primary key (user_id, kind, id),
  -- a guard against a runaway client only: a 6-hour outdoor activity's data is well under 2 MB
  constraint items_data_size check (data is null or octet_length(data::text) <= 8388608)
);

create index if not exists items_user_changed on public.items (user_id, changed_at);

-- The newest change wins: an older change than the stored one is dropped (on a tie the device id decides, the same
-- rule on every device). changed_at is always the server's own clock.
create or replace function public.items_keep_newest() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.updated_at < old.updated_at
       or (new.updated_at = old.updated_at and new.device <= old.device) then
      return null;
    end if;
  end if;
  new.changed_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists items_keep_newest on public.items;
create trigger items_keep_newest before insert or update on public.items
  for each row execute function public.items_keep_newest();

-- Each user sees and changes only their own rows.
alter table public.items enable row level security;

drop policy if exists "items: own rows, read" on public.items;
drop policy if exists "items: own rows, add" on public.items;
drop policy if exists "items: own rows, change" on public.items;
drop policy if exists "items: own rows, delete" on public.items;
create policy "items: own rows, read" on public.items for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "items: own rows, add" on public.items for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "items: own rows, change" on public.items for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "items: own rows, delete" on public.items for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.items from anon;
grant select, insert, update, delete on public.items to authenticated;

-- Settings › Account › Delete account: removes every row of the signed-in user and the user itself (their sign-in,
-- sessions and identities go with it). Runs as the table owner because a user may not delete from auth.users.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  delete from public.items where user_id = me;
  delete from auth.users where id = me;
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
