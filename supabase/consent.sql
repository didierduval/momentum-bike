-- Momentum: consent for health data on the server (4.14, docs/ARCHITECTURE.md §10 D78 and §12.5): the server's part.
-- Run it in the Supabase dashboard: SQL Editor → New query → paste this file → Run. Running it again is safe.
-- Run it once Momentum 4.14 is live and the account has said Keep syncing: before that, every sync of the account is
-- refused (nothing is lost; the changes wait on each device). supabase/consent-undo.sql takes it back.
-- tests/consent-server.test.mjs runs both on a real Postgres.
--
-- What it does
--   * The sync's table (supabase/schema.sql) takes a new or changed row only from an account that consents to keep its
--     health data on the server. Reading and deleting stay as they are: taking consent back deletes the account's copy
--     (DELETE /rest/v1/items?user_id=eq.<id>), and Delete account goes on working.
--   * It only adds: two restrictive policies next to schema.sql's four, which stay as they are (running schema.sql again
--     keeps these), and one helper in the schema "consent", which the API does not offer.
--   * The decision is the account's user_metadata.health_consent { v, given, withdrawn }, as the app reads it
--     (js/cloud/consent.js consentState()): consent counts when v is a whole number of at least 1 and given is later than
--     withdrawn, or nothing was withdrawn. A new version of the text the app asks about again needs nothing here.
--   * It is read from auth.users, not from the token: a token's copy of the metadata can be an hour old after a withdrawal.
--   * A time counts only in the app's own form (2026-12-15T10:00:00.000Z), to the millisecond as in the app; a value of
--     another form counts as none, as in the app. A value of that form which is no time (31 February) refuses: only a
--     hand-made one can be like that.

begin;

create schema if not exists consent;
revoke all on schema consent from public;
revoke all on schema consent from anon;
grant usage on schema consent to authenticated;   -- for the two rules below, which run as the person who asks

/* Whether the account signed in consents now. Runs as the owner, who may read auth.users; it takes no argument and reads
   only the asking account's own row. */
create or replace function consent.given() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  c jsonb;
  given_at timestamptz;
  withdrawn_at timestamptz;
  form constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?Z$';
begin
  select u.raw_user_meta_data -> 'health_consent' into c from auth.users u where u.id = auth.uid();
  if jsonb_typeof(c -> 'v') is distinct from 'number' or (c ->> 'v')::numeric < 1 or (c ->> 'v')::numeric % 1 <> 0 then
    return false;
  end if;
  begin
    if jsonb_typeof(c -> 'given') = 'string' and c ->> 'given' ~ form then
      given_at := date_trunc('milliseconds', (c ->> 'given')::timestamptz);
    end if;
    if jsonb_typeof(c -> 'withdrawn') = 'string' and c ->> 'withdrawn' ~ form then
      withdrawn_at := date_trunc('milliseconds', (c ->> 'withdrawn')::timestamptz);
    end if;
  exception when datetime_field_overflow or invalid_datetime_format then
    return false;
  end;
  return given_at is not null and (withdrawn_at is null or withdrawn_at < given_at);
end $$;

revoke all on function consent.given() from public, anon;
grant execute on function consent.given() to authenticated;

-- Restrictive: a row passes schema.sql's "own rows" policies and, to be added or changed, these too.
drop policy if exists "items: only with consent, add" on public.items;
drop policy if exists "items: only with consent, change" on public.items;
create policy "items: only with consent, add" on public.items as restrictive for insert to authenticated
  with check ((select consent.given()));
create policy "items: only with consent, change" on public.items as restrictive for update to authenticated
  with check ((select consent.given()));

commit;
