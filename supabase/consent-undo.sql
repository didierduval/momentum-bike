-- Momentum: takes back supabase/consent.sql (4.14, docs/ARCHITECTURE.md §10 D78). The sync's table then takes rows again
-- without asking the server about consent; the app still asks first (js/cloud/consent.js). The rows and the accounts stay.
-- Run it in the Supabase dashboard: SQL Editor → New query → paste this file → Run.

begin;

drop policy if exists "items: only with consent, add" on public.items;
drop policy if exists "items: only with consent, change" on public.items;
drop schema if exists consent cascade;

commit;
