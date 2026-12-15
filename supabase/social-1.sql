-- Momentum friends (4.12, soc_version 3, docs/ARCHITECTURE.md §10 D76, docs/social/README.md): the server side, part 1 of 2.
-- Run it in the Supabase dashboard: SQL Editor → New query → paste this file → Run. Then social-2-files.sql.
-- Running it again is safe. It only adds: the table of the sync (supabase/schema.sql) and its functions stay as they
-- are. supabase/social-undo.sql takes everything back. tests/social-server.test.mjs runs all three on a real Postgres.
--
-- How it is built
--   * Every table has row level security, no policy and no right at all: nobody reads or writes a table. The app asks the
--     soc_* functions below, which check who asks, what is allowed and how often, and give only what that person may know.
--   * Each person has an id of their own (soc_accounts.id). The account's id never leaves the server: every answer, every
--     question and every file's folder uses the person's id.
--   * One rule decides who sees a share: social.sees(). One rule decides whose name is told: social.who().
--   * The helpers live in the schema "social", which the API does not offer and nobody may call.
--   * Nothing of the app's logs is here. A share is a small card made for sharing; social.card_ok() lets only known
--     fields in: never a weight, food, a fast, a vitamin, a blood value, a measurement, a place.
--   * Age: under 16 nobody can join; 16 and 17 see and are seen by friends only, whatever anybody chose. The first answer
--     is kept with the account (the 16th and 18th birthdays, not the date itself), also when it was too young; under 18 also
--     with the sign-in (soc_ages), until the 18th birthday.
--   * For the admin only, in the SQL Editor: social.close_out() and social.age_again() (README §3).

begin;

-- the test version of 4.12.0 kept people by their account: it goes first
do $$
begin
  if to_regclass('public.soc_people') is not null and not exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'soc_people' and column_name = 'id') then
    raise exception 'An older friends'' part is here: run supabase/social-undo.sql first, then this file.';
  end if;
end $$;

create schema if not exists social;
revoke all on schema social from public;
revoke all on schema social from anon;
grant usage on schema social to authenticated;   -- for the three file rules of social-2-files.sql only: nothing else is theirs

-- ---- tables --------------------------------------------------------------------------------------------------------

-- Each account that answered here once: its person id and what outlives leaving (the age answer, the blocks, the counts,
-- a held share). Goes with the account.
create table if not exists public.soc_accounts (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  id         uuid not null unique default gen_random_uuid(),   -- the person's id: the only one that leaves the server
  may_join   date,                                -- the 16th birthday, from the first answer on
  adult_from date,                                -- the 18th birthday
  careful    boolean not null default false,      -- a report on a share of theirs was confirmed: new ones start held (README)
  at         timestamptz not null default now()
);

-- Who takes part. A row exists only after the person chose a name here themselves.
create table if not exists public.soc_people (
  id         uuid primary key references public.soc_accounts (id) on delete cascade,
  handle     text not null unique check (handle ~ '^[a-z0-9_]{3,20}$'),
  name       text not null check (char_length(name) between 1 and 24),
  face       text not null check (face ~ '^[a-z]{2,12}-[1-8]$'),
  follow     text not null default 'ask' check (follow in ('no', 'ask', 'all')),
  findable   boolean not null default false,
  show_live  boolean not null default false,
  code       text not null unique check (char_length(code) = 20),   -- the secret in the person's own link and QR code
  joined_at  timestamptz not null default now()
);

-- Friends: one row per pair (a < b); both said yes once `yes` is true.
create table if not exists public.soc_friends (
  a        uuid not null references public.soc_people (id) on delete cascade,
  b        uuid not null references public.soc_people (id) on delete cascade,
  asked_by uuid not null,
  yes      boolean not null default false,
  at       timestamptz not null default now(),
  primary key (a, b),
  check (a < b),
  check (asked_by in (a, b))
);
create index if not exists soc_friends_b on public.soc_friends (b);

create table if not exists public.soc_follows (
  who  uuid not null references public.soc_people (id) on delete cascade,
  whom uuid not null references public.soc_people (id) on delete cascade,
  yes  boolean not null default false,
  at   timestamptz not null default now(),
  primary key (who, whom),
  check (who <> whom)
);
create index if not exists soc_follows_whom on public.soc_follows (whom);

-- A block outlives leaving. It keeps what the blocker was allowed to know of the other at that moment, for the list.
create table if not exists public.soc_blocks (
  who    uuid not null references public.soc_accounts (id) on delete cascade,
  whom   uuid not null references public.soc_accounts (id) on delete cascade,
  name   text,
  handle text,
  face   text,
  at     timestamptz not null default now(),
  primary key (who, whom),
  check (who <> whom)
);
create index if not exists soc_blocks_whom on public.soc_blocks (whom);

create table if not exists public.soc_groups (
  id    uuid primary key default gen_random_uuid(),
  owner uuid not null references public.soc_people (id) on delete cascade,
  name  text not null check (char_length(name) between 1 and 30),
  icon  text not null default 'team' check (icon ~ '^[a-z-]{2,16}$'),
  code  text not null unique check (char_length(code) = 20),
  at    timestamptz not null default now()
);

create table if not exists public.soc_group_people (
  group_id uuid not null references public.soc_groups (id) on delete cascade,
  person   uuid not null references public.soc_people (id) on delete cascade,
  at       timestamptz not null default now(),
  primary key (group_id, person)
);
create index if not exists soc_group_people_person on public.soc_group_people (person);

-- A share: a small card, a line of text, at most one picture or video, and who sees it.
create table if not exists public.soc_posts (
  id         uuid primary key default gen_random_uuid(),
  author     uuid not null references public.soc_people (id) on delete cascade,
  kind       text not null check (kind in ('session', 'achievement', 'goal', 'challenge')),
  card       jsonb not null check (jsonb_typeof(card) = 'object' and octet_length(card::text) <= 2000),
  text       text check (char_length(text) between 1 and 280),
  audience   text not null check (audience in ('me', 'chosen', 'friends', 'followers', 'all')),
  media      text check (char_length(media) <= 120),
  media_type text check (media_type in ('image', 'video')),
  ref        text check (char_length(ref) <= 60),   -- the app's own mark, so the same thing is not shared twice
  held       boolean not null default false,        -- three people reported it: hidden until somebody looked
  young      boolean not null default false,        -- made at 16 or 17: for friends only, also after the 18th birthday
  happened   timestamptz not null,
  at         timestamptz not null default now(),
  unique (author, ref),
  check ((media is null) = (media_type is null))
);
create index if not exists soc_posts_author on public.soc_posts (author, at desc);
create index if not exists soc_posts_all on public.soc_posts (at desc) where audience = 'all';
create unique index if not exists soc_posts_media on public.soc_posts (media) where media is not null;

create table if not exists public.soc_post_people (
  post_id uuid not null references public.soc_posts (id) on delete cascade,
  person  uuid not null references public.soc_people (id) on delete cascade,
  primary key (post_id, person)
);
create index if not exists soc_post_people_person on public.soc_post_people (person);

create table if not exists public.soc_post_groups (
  post_id  uuid not null references public.soc_posts (id) on delete cascade,
  group_id uuid not null references public.soc_groups (id) on delete cascade,
  primary key (post_id, group_id)
);
create index if not exists soc_post_groups_group on public.soc_post_groups (group_id);

create table if not exists public.soc_reactions (
  post_id uuid not null references public.soc_posts (id) on delete cascade,
  person  uuid not null references public.soc_people (id) on delete cascade,
  kind    text not null check (kind in ('clap', 'strong', 'fire', 'heart', 'party', 'wow')),
  at      timestamptz not null default now(),
  primary key (post_id, person)
);

create table if not exists public.soc_comments (
  id      uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.soc_posts (id) on delete cascade,
  author  uuid not null references public.soc_people (id) on delete cascade,
  text    text not null check (char_length(text) between 1 and 280),
  held    boolean not null default false,
  young   boolean not null default false,          -- written at 16 or 17: for friends and the share's author only, also later
  at      timestamptz not null default now()
);
alter table public.soc_comments add column if not exists young boolean not null default false;   -- over a copy of 4.12.1
alter table public.soc_posts add column if not exists young boolean not null default false;      -- over an older copy
-- over an older copy: what was written at 16 or 17 stays so
update public.soc_posts s set young = true from public.soc_accounts a
  where a.id = s.author and not s.young and a.adult_from > s.at::date;
update public.soc_comments c set young = true from public.soc_accounts a
  where a.id = c.author and not c.young and a.adult_from > c.at::date;
create index if not exists soc_comments_post on public.soc_comments (post_id, at);

-- Who is training now (only people who switched it on; never a place), and the cheers they get.
create table if not exists public.soc_live (
  person uuid primary key references public.soc_people (id) on delete cascade,
  what   text not null check (what in ('bike', 'walk', 'run', 'ride', 'strength', 'stretch', 'yoga', 'pilates',
           'treadmill', 'rower', 'crosstrainer', 'session')),
  since  timestamptz not null,
  seen   timestamptz not null default now()
);

create table if not exists public.soc_cheers (
  id      bigint generated always as identity primary key,
  to_id   uuid not null references public.soc_people (id) on delete cascade,
  from_id uuid not null references public.soc_people (id) on delete cascade,
  kind    text not null check (kind in ('go', 'strong', 'fire', 'heart', 'almost', 'wow')),
  at      timestamptz not null default now()
);
create index if not exists soc_cheers_to on public.soc_cheers (to_id, id);

-- Challenges: minutes, sessions, kilometres or days in a row. No calories, no weight.
create table if not exists public.soc_challenges (
  id       uuid primary key default gen_random_uuid(),
  owner    uuid not null references public.soc_people (id) on delete cascade,
  name     text not null check (char_length(name) between 1 and 40),
  metric   text not null check (metric in ('min', 'sessions', 'km', 'days')),
  goal     integer check (goal between 1 and 100000),
  first    date not null,
  last     date not null,
  reach    text not null check (reach in ('private', 'group', 'public')),
  group_id uuid references public.soc_groups (id) on delete cascade,
  code     text not null unique check (char_length(code) = 20),
  held     boolean not null default false,
  at       timestamptz not null default now(),
  check (last >= first and last - first < 92),
  check ((reach = 'group') = (group_id is not null))
);
create index if not exists soc_challenges_public on public.soc_challenges (last) where reach = 'public';
create index if not exists soc_challenges_group on public.soc_challenges (group_id) where group_id is not null;

create table if not exists public.soc_challenge_people (
  challenge_id uuid not null references public.soc_challenges (id) on delete cascade,
  person       uuid not null references public.soc_people (id) on delete cascade,
  joined       boolean not null default true,        -- false: asked by a friend, not answered yet
  value        numeric(9, 1) not null default 0 check (value >= 0),
  at           timestamptz not null default now(),
  primary key (challenge_id, person)
);
create index if not exists soc_challenge_people_person on public.soc_challenge_people (person);

-- What somebody reported: hidden for them at once (social.sees, social.who), for everybody after three people.
create table if not exists public.soc_reports (
  id     bigint generated always as identity primary key,
  who    uuid not null references public.soc_accounts (id) on delete cascade,
  what   text not null check (what in ('post', 'comment', 'person', 'group', 'challenge')),
  target uuid not null,
  reason text not null check (reason in ('spam', 'mean', 'sex', 'danger', 'other')),
  at     timestamptz not null default now(),
  done   boolean not null default false,             -- somebody looked at it
  unique (who, what, target)
);
create index if not exists soc_reports_target on public.soc_reports (what, target);

-- Who may not take part any more: a mark made of their Google identity (social.mark), so that no row hangs on the account
-- and a new account of the same person is known. Put in by hand (docs/social/README.md, "Looking after it").
create table if not exists public.soc_out (
  mark text primary key check (mark ~ '^[0-9a-f]{64}$'),
  at   timestamptz not null default now()
);

-- The age answer of who was under 18 when answering, under the same marks (one per sign-in identity), so that a new account
-- of the same person keeps it. No row hangs on an account; each goes on the 18th birthday. Adults' answers stay with the account.
create table if not exists public.soc_ages (
  mark       text primary key check (mark ~ '^[0-9a-f]{64}$'),
  may_join   date not null,
  adult_from date not null
);

-- How often somebody did something (social.limited): the guard against floods. Leaving does not start it again.
create table if not exists public.soc_counts (
  who  uuid not null references public.soc_accounts (id) on delete cascade,
  kind text not null,
  slot timestamptz not null,
  n    integer not null default 1,
  primary key (who, kind)
);

-- ---- the rules ------------------------------------------------------------------------------------------------------

/* The person id of who asks (null: never answered here). */
create or replace function social.my_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.soc_accounts where user_id = auth.uid();
$$;

create or replace function social.joined(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.soc_people where id = p);
$$;

/* 16 or 17 today. */
create or replace function social.minor(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.soc_accounts where id = p and adult_from > current_date);
$$;

create or replace function social.friends(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.soc_friends where a = least(x, y) and b = greatest(x, y) and yes);
$$;

create or replace function social.follows(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.soc_follows where who = x and whom = y and yes);
$$;

/* Either blocked the other: neither sees anything of the other. */
create or replace function social.blocked(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.soc_blocks where (who = x and whom = y) or (who = y and whom = x));
$$;

create or replace function social.reported(p_who uuid, p_what text, p_target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.soc_reports r where r.who = p_who and r.what = p_what and r.target = p_target);
$$;

create or replace function social.in_group(p uuid, g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.soc_group_people where group_id = g and person = p);
$$;

/* 16 and 17: friends only, in both directions. */
create or replace function social.ages_ok(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select social.friends(x, y) or not (social.minor(x) or social.minor(y));
$$;

/* THE rule: whether v sees a share. js/core/social.js seesShare() says the same in the app (but for `young`: the demo has no
   birthdays). A group sees it while its author is still in the group. A share made at 16 or 17 stays for friends. */
create or replace function social.sees(v uuid, s public.soc_posts) returns boolean
language sql stable security definer set search_path = '' as $$
  select v is not null and (s.author = v or (
    s.audience <> 'me'
    and not s.held
    and social.joined(v)
    and not social.blocked(v, s.author)
    and not social.reported(v, 'post', s.id)
    and not social.reported(v, 'person', s.author)
    and (social.friends(v, s.author) or (not s.young and social.ages_ok(v, s.author)))
    and case s.audience
      when 'chosen' then
        (social.friends(v, s.author)
          and exists (select 1 from public.soc_post_people x where x.post_id = s.id and x.person = v))
        or exists (select 1 from public.soc_post_groups x
                   where x.post_id = s.id and social.in_group(v, x.group_id) and social.in_group(s.author, x.group_id))
      when 'friends' then social.friends(v, s.author)
      when 'followers' then social.friends(v, s.author) or social.follows(v, s.author)
      when 'all' then true
      else false
    end));
$$;

create or replace function social.sees_post(v uuid, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.soc_posts s where s.id = p_id and social.sees(v, s));
$$;

/* A comment is seen with its share; one written at 16 or 17 only by the writer's friends and the share's author, also later. */
create or replace function social.sees_comment(v uuid, c public.soc_comments) returns boolean
language sql stable security definer set search_path = '' as $$
  select c.author = v or (
    not c.held
    and not social.blocked(v, c.author)
    and not social.reported(v, 'comment', c.id)
    and not social.reported(v, 'person', c.author)
    and social.sees_post(v, c.post_id)
    and (social.friends(v, c.author)
      or (not c.young and social.ages_ok(v, c.author))
      or exists (select 1 from public.soc_posts s where s.id = c.post_id and s.author in (v, c.author))));
$$;

/* Whether v may know of p at all: themselves, a friend or a friend to be, and between adults also who follows whom, who
   can be found, who is in the same group or challenge, and who shared something with everybody. */
create or replace function social.knows(v uuid, p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select v = p or (
    social.joined(v)
    and not social.blocked(v, p)
    and (
      exists (select 1 from public.soc_friends where a = least(v, p) and b = greatest(v, p))
      or (not social.minor(v) and not social.minor(p) and (
        exists (select 1 from public.soc_people where id = p and findable)
        or exists (select 1 from public.soc_follows f where (f.who = v and f.whom = p) or (f.who = p and f.whom = v))
        or exists (select 1 from public.soc_group_people x join public.soc_group_people y using (group_id)
                   where x.person = v and y.person = p)
        or exists (select 1 from public.soc_posts s where s.author = p and s.audience = 'all' and not s.held)
        or exists (select 1 from public.soc_challenge_people x join public.soc_challenge_people y using (challenge_id)
                   where x.person = v and y.person = p and y.joined)
        or exists (select 1 from public.soc_challenge_people x join public.soc_challenges c on c.id = x.challenge_id
                   where x.person = p and x.joined and c.reach = 'public' and not c.held)))));
$$;

/* A group's challenge: who is in the group. Public: adults. Private: who was asked or came with its code. */
create or replace function social.sees_challenge(v uuid, c public.soc_challenges) returns boolean
language sql stable security definer set search_path = '' as $$
  select c.owner = v
    or (social.joined(v) and not c.held and not social.blocked(v, c.owner) and not social.reported(v, 'challenge', c.id)
      and social.ages_ok(v, c.owner)
      and case c.reach
        when 'group' then social.in_group(v, c.group_id)
        when 'public' then not social.minor(v)
        else exists (select 1 from public.soc_challenge_people x where x.challenge_id = c.id and x.person = v) end);
$$;

/* A person as another one may read them: {"id": null} for who blocked, or somebody whose name they must not know (16 or 17
   and no friend): "Somebody" in a list. */
create or replace function social.who(v uuid, p uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when p is null or social.blocked(v, p) then jsonb_build_object('id', null)
    when v <> p and not social.ages_ok(v, p)
      and not exists (select 1 from public.soc_friends where a = least(v, p) and b = greatest(v, p))
      then jsonb_build_object('id', null)
    else coalesce((select jsonb_build_object('id', id, 'handle', handle, 'name', name, 'face', face)
          from public.soc_people where id = p), jsonb_build_object('id', null))
  end;
$$;

/* A share's card holds only these fields, each within its range. A route is a drawing of at most 60 points in a box of
   0–1000: no latitude, no longitude, so no place. */
create or replace function social.card_ok(kind text, card jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(card) = 'object'
    and not exists (select 1 from jsonb_object_keys(card) k where k not in (
      't', 'n', 'sec', 'm', 'sets', 'pts', 'badge', 'goal', 'pct', 'done', 'c', 'metric', 'v'))
    and not exists (select 1 from jsonb_each(card) e where case e.key
      when 't' then jsonb_typeof(e.value) <> 'string' or e.value #>> '{}' !~ '^[a-z]{2,16}$'
      when 'n' then jsonb_typeof(e.value) <> 'string' or char_length(e.value #>> '{}') not between 1 and 60
      when 'sec' then jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric not between 0 and 172800
      when 'm' then jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric not between 0 and 1000000
      when 'sets' then jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric not between 0 and 500
      when 'pts' then jsonb_typeof(e.value) <> 'array' or jsonb_array_length(e.value) not between 4 and 120
        or exists (select 1 from jsonb_array_elements(e.value) x
                   where jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric not between 0 and 1000)
      when 'badge' then jsonb_typeof(e.value) <> 'string' or e.value #>> '{}' !~ '^[a-z0-9.-]{2,40}$'
      when 'goal' then jsonb_typeof(e.value) <> 'string' or e.value #>> '{}' not in ('week', 'days', 'month', 'plan', 'challenge')
      when 'pct' then jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric not between 0 and 100
      when 'done' then jsonb_typeof(e.value) <> 'boolean'
      when 'c' then jsonb_typeof(e.value) <> 'string' or e.value #>> '{}' !~ '^[a-f0-9-]{10,40}$'
      when 'metric' then jsonb_typeof(e.value) <> 'string' or e.value #>> '{}' not in ('min', 'sessions', 'km', 'days')
      when 'v' then jsonb_typeof(e.value) <> 'number' or (e.value #>> '{}')::numeric not between 0 and 1000000
      else true end)
    and case kind
      when 'session' then card ? 't' and card ? 'sec'
      when 'achievement' then card ? 'badge'
      when 'goal' then card ? 'goal' and card ? 'pct' and not (card ? 'v')
      when 'challenge' then card ? 'n'
      else false end;
$$;

/* A text as it is kept: no control or direction characters, spaces joined. No web addresses (the usual spam). */
create or replace function social.clean(p text, p_max integer) returns text
language plpgsql immutable set search_path = '' as $$
declare
  s text := btrim(regexp_replace(regexp_replace(case when char_length(p) > 4 * p_max then null else coalesce(p, '') end,
    E'[\\u0001-\\u0008\\u000b-\\u001f\\u007f-\\u009f\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]', '', 'g'), '\s+', ' ', 'g'));
begin
  if char_length(p) > 4 * p_max then raise exception 'soc:long' using errcode = 'P0001'; end if;
  if s = '' then return null; end if;
  if s ~* '(https?:|www\.|[a-z0-9-]\.(com|net|org|info|ru|cn|io|xyz|top|shop)(/|\s|$))' then
    raise exception 'soc:link' using errcode = 'P0001';
  end if;
  if char_length(s) > p_max then raise exception 'soc:long' using errcode = 'P0001'; end if;
  return s;
end $$;

/* The mark of a sign-in identity that was closed out: nothing in it leads back to the account. */
create or replace function social.mark(p_provider text, p_id text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_provider || ':' || p_id, 'UTF8')), 'hex');
$$;

/* For the admin only, in the SQL Editor (README §3): this person may not take part any more, with this account or with
   another one of the same sign-in. Their part here goes; their training and their account stay. */
create or replace function social.close_out(p_person uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.soc_out (mark)
    select social.mark('account', a.user_id::text) from public.soc_accounts a where a.id = p_person
    union
    select social.mark(i.provider, i.provider_id) from public.soc_accounts a join auth.identities i on i.user_id = a.user_id
      where a.id = p_person
  on conflict do nothing;
  update public.soc_blocks set name = null, handle = null, face = null where whom = p_person;
  delete from public.soc_people where id = p_person;
$$;

/* For the admin only (README §3): a year of birth typed wrong. The person's next answer counts. Not while they take part:
   without an age they would count as an adult at once; they leave first. */
create or replace function social.age_again(p_person uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if social.joined(p_person) then
    raise exception 'This person takes part: they leave first (Friends › their profile › Leave), then this, then they answer again.';
  end if;
  delete from public.soc_ages g using public.soc_accounts a, auth.identities i
    where a.id = p_person and i.user_id = a.user_id and g.mark = social.mark(i.provider, i.provider_id);
  update public.soc_accounts set may_join = null, adult_from = null where id = p_person;
end $$;

/* Who asks: signed in and taking part, else refused. Their person id. */
create or replace function social.need() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := social.my_id();
begin
  if auth.uid() is null then raise exception 'soc:signed-out' using errcode = '28000'; end if;
  if me is null or not social.joined(me) then raise exception 'soc:not-joined' using errcode = 'P0001'; end if;
  return me;
end $$;

/* At most p_max of something in p_per; counted per person and kind. */
create or replace function social.limited(me uuid, p_kind text, p_max integer, p_per interval) returns void
language plpgsql security definer set search_path = '' as $$
declare
  used integer;
begin
  insert into public.soc_counts as c (who, kind, slot, n) values (me, p_kind, now(), 1)
  on conflict (who, kind) do update
    set n = case when c.slot < now() - p_per then 1 else c.n + 1 end,
        slot = case when c.slot < now() - p_per then now() else c.slot end
  returning n into used;
  if used > p_max then raise exception 'soc:limit' using errcode = 'P0001'; end if;
end $$;

create or replace function social.new_code() returns text
language sql volatile set search_path = '' as $$
  select substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 5, 20);
$$;

-- ---- rights: RLS on every table, no right for anybody ---------------------------------------------------------------------

do $$
declare
  tbl text;
begin
  foreach tbl in array array['soc_accounts', 'soc_people', 'soc_friends', 'soc_follows', 'soc_blocks', 'soc_groups',
    'soc_group_people', 'soc_posts', 'soc_post_people', 'soc_post_groups', 'soc_reactions', 'soc_comments', 'soc_live',
    'soc_cheers', 'soc_challenges', 'soc_challenge_people', 'soc_reports', 'soc_out', 'soc_ages', 'soc_counts'] loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('revoke all on public.%I from public, anon, authenticated', tbl);   -- Supabase gives new tables all rights
  end loop;
end $$;

-- ---- taking part ----------------------------------------------------------------------------------------------------

/* Whether the server part is there, for everybody (the app asks before it offers it). */
create or replace function public.soc_version() returns integer
language sql immutable set search_path = '' as $$ select 3 $$;

/* Me as the app needs it: with my own secret code; null before I take part. */
create or replace function public.soc_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'handle', p.handle, 'name', p.name, 'face', p.face, 'follow', p.follow,
    'findable', p.findable, 'live', p.show_live, 'code', p.code, 'minor', social.minor(p.id),
    'asks', (select count(*) from public.soc_friends f where p.id in (f.a, f.b) and not f.yes and f.asked_by <> p.id)
      + (select count(*) from public.soc_follows f where f.whom = p.id and not f.yes)
      + (select count(*) from public.soc_challenge_people c where c.person = p.id and not c.joined))
  from public.soc_people p where p.id = social.my_id();
$$;

/* The folder of my pictures and videos: also after leaving, so that they can always be deleted. Null: none. */
create or replace function public.soc_folder() returns uuid
language sql stable security definer set search_path = '' as $$
  select social.my_id();
$$;

/* Take part: a name, a handle, a face and the date of birth. The first answer is kept (the 16th and 18th birthdays, never the
   date): too young stays too young, whatever comes later, also with a new account of the same sign-in (soc_ages, under 18
   only). Without a day, the year's last day counts. Too young is an answer, {"refused": "age"}, not an error, so that it is kept;
   so is every refusal after it (a name, a handle).
   Closed out (soc_out): this account, or any of its sign-in identities. */
create or replace function public.soc_join(p_name text, p_handle text, p_face text, p_born text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  acc public.soc_accounts;
  born date;
  n text;
begin
  if uid is null then raise exception 'soc:signed-out' using errcode = '28000'; end if;
  if exists (select 1 from public.soc_out o where o.mark = social.mark('account', uid::text)
      or o.mark in (select social.mark(i.provider, i.provider_id) from auth.identities i where i.user_id = uid)) then
    raise exception 'soc:out' using errcode = 'P0001';
  end if;
  insert into public.soc_accounts (user_id) values (uid) on conflict (user_id) do nothing;
  select * into acc from public.soc_accounts where user_id = uid;
  if social.joined(acc.id) then return public.soc_me(); end if;
  delete from public.soc_ages where adult_from <= current_date;   -- 18 now: nothing to keep
  if acc.may_join is null then   -- a former account of the same sign-in answered under 18: that answer counts
    update public.soc_accounts a set may_join = g.may_join, adult_from = g.adult_from
      from (select may_join, adult_from from public.soc_ages
            where mark in (select social.mark(i.provider, i.provider_id) from auth.identities i where i.user_id = uid)
            order by adult_from desc limit 1) g
      where a.user_id = uid returning a.* into acc;
    if acc is null then select * into acc from public.soc_accounts where user_id = uid; end if;
  end if;
  if acc.may_join is null then
    begin
      if p_born ~ '^\d{4}$' then born := make_date(p_born::integer, 12, 31);
      elsif p_born ~ '^\d{4}-\d{2}-\d{2}$' then born := p_born::date;
      end if;
    exception when others then born := null;
    end;
    if born is null or born > current_date or born < current_date - interval '110 years' then
      raise exception 'soc:born' using errcode = 'P0001';
    end if;
    update public.soc_accounts set may_join = (born + interval '16 years')::date, adult_from = (born + interval '18 years')::date
      where user_id = uid returning * into acc;
  end if;
  if acc.adult_from > current_date then
    insert into public.soc_ages (mark, may_join, adult_from)
      select social.mark(i.provider, i.provider_id), acc.may_join, acc.adult_from from auth.identities i where i.user_id = uid
    on conflict (mark) do nothing;
  end if;
  if acc.may_join > current_date then return jsonb_build_object('refused', 'age'); end if;
  begin   -- from here on a refusal is an answer, {"refused": "taken"} and the like: an error would take the age answer back
    n := social.clean(p_name, 24);
    if n is null then raise exception 'soc:name' using errcode = 'P0001'; end if;
    if p_handle is null or p_handle !~ '^[a-z0-9_]{3,20}$' then raise exception 'soc:handle' using errcode = 'P0001'; end if;
    if exists (select 1 from public.soc_people where handle = p_handle) then raise exception 'soc:taken' using errcode = 'P0001'; end if;
    insert into public.soc_people (id, name, handle, face, code) values (acc.id, n, p_handle, p_face, social.new_code());
  exception
    when unique_violation then return jsonb_build_object('refused', 'taken');
    when others then
      return jsonb_build_object('refused', case when sqlerrm ~ '^soc:[a-z-]+$' then substr(sqlerrm, 5) else 'failed' end);
  end;
  return public.soc_me();
end $$;

/* Change what others see of me: {name, handle, face, follow, findable, live, newCode}. */
create or replace function public.soc_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  perform social.limited(me, 'set', 60, interval '1 hour');
  if p ? 'handle' and (p ->> 'handle') !~ '^[a-z0-9_]{3,20}$' then raise exception 'soc:handle' using errcode = 'P0001'; end if;
  if p ? 'handle' and exists (select 1 from public.soc_people where handle = p ->> 'handle' and id <> me) then
    raise exception 'soc:taken' using errcode = 'P0001';
  end if;
  if social.minor(me) and (p ->> 'follow' is distinct from 'no' and p ? 'follow' or (p ->> 'findable')::boolean) then
    raise exception 'soc:minor' using errcode = 'P0001';
  end if;
  update public.soc_people set
    name = case when p ? 'name' then coalesce(social.clean(p ->> 'name', 24), name) else name end,
    handle = coalesce(p ->> 'handle', handle),
    face = coalesce(p ->> 'face', face),
    follow = coalesce(p ->> 'follow', follow),
    findable = coalesce((p ->> 'findable')::boolean, findable),
    show_live = coalesce((p ->> 'live')::boolean, show_live),
    code = case when (p ->> 'newCode')::boolean then social.new_code() else code end
  where id = me;
  if (p ->> 'live') = 'false' then delete from public.soc_live where person = me; end if;
  if (p ->> 'follow') = 'no' then delete from public.soc_follows where whom = me and not yes; end if;
  return public.soc_me();
end $$;

/* Leave: everything of mine here goes, in every table, my name in others' block lists too (the pictures and videos: the app
   deletes them first). What soc_accounts keeps stays: my blocks, counts, the age answer. */
create or replace function public.soc_leave() returns void
language sql security definer set search_path = '' as $$
  update public.soc_blocks set name = null, handle = null, face = null where whom = social.my_id();
  delete from public.soc_people where id = social.my_id();
$$;

-- ---- people ---------------------------------------------------------------------------------------------------------

/* By the start of a name or a handle: only adults who want to be found, only for adults. */
create or replace function public.soc_find(p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  q text := lower(btrim(coalesce(p_text, '')));
begin
  perform social.limited(me, 'find', 60, interval '10 minutes');
  if char_length(q) < 3 or social.minor(me) then return '[]'::jsonb; end if;
  q := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  return coalesce((select jsonb_agg(social.who(me, x.id) order by x.handle) from (
    select id, handle from public.soc_people
    where findable and id <> me and not social.minor(id) and not social.blocked(me, id)
      and not social.reported(me, 'person', id) and (handle like q || '%' or lower(name) like q || '%')
    order by handle limit 20) x), '[]'::jsonb);
end $$;

/* What a code of a link or a QR code stands for, before anything happens. null: no such code (a guess counts, as all do). */
create or replace function public.soc_code(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  r record;
begin
  perform social.limited(me, 'code', 40, interval '10 minutes');
  if p_code is null or char_length(p_code) <> 20 then return null; end if;
  select id into r from public.soc_people where code = p_code;
  if found and not social.blocked(me, r.id) then
    return (select jsonb_build_object('t', 'person', 'who',
      jsonb_build_object('id', id, 'handle', handle, 'name', name, 'face', face)) from public.soc_people where id = r.id);
  end if;
  select id, name, icon, owner, (select count(*) from public.soc_group_people x where x.group_id = g.id) as n
    into r from public.soc_groups g where code = p_code;
  if found and not social.blocked(me, r.owner) then
    return jsonb_build_object('t', 'group', 'id', r.id, 'name', r.name, 'icon', r.icon, 'n', r.n, 'in', social.in_group(me, r.id));
  end if;
  select id, name, reach, owner, group_id into r from public.soc_challenges where code = p_code and not held;
  if found and not social.blocked(me, r.owner) and (r.reach <> 'group' or social.in_group(me, r.group_id)) then
    return jsonb_build_object('t', 'challenge', 'id', r.id, 'name', r.name, 'reach', r.reach);
  end if;
  return null;
end $$;

/* 'ask' (with their code, or somebody I may know of), 'yes' (I was asked), 'no' (refuse, take back, end it). A wrong code
   gives 'gone' back and counts. */
create or replace function public.soc_friend(p_whom uuid, p_do text, p_code text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  x uuid := least(me, p_whom);
  y uuid := greatest(me, p_whom);
  f public.soc_friends;
  by_code boolean := false;
begin
  if p_code is not null then
    perform social.limited(me, 'code', 40, interval '10 minutes');
    by_code := exists (select 1 from public.soc_people where id = p_whom and code = p_code);
    if not by_code then return 'gone'; end if;
  end if;
  if p_whom is null or p_whom = me or not social.joined(p_whom) then raise exception 'soc:gone' using errcode = 'P0001'; end if;
  select * into f from public.soc_friends where a = x and b = y;
  if p_do = 'no' then
    delete from public.soc_friends where a = x and b = y;
    delete from public.soc_post_people pp using public.soc_posts s
      where s.id = pp.post_id and ((s.author = me and pp.person = p_whom) or (s.author = p_whom and pp.person = me));
    delete from public.soc_challenge_people cp using public.soc_challenges c   -- the challenges asked for, not answered
      where c.id = cp.challenge_id and not cp.joined and ((c.owner = me and cp.person = p_whom) or (c.owner = p_whom and cp.person = me));
    return 'none';
  end if;
  if social.blocked(me, p_whom) then raise exception 'soc:gone' using errcode = 'P0001'; end if;
  if f.a is not null then
    if f.yes then return 'friends'; end if;
    if f.asked_by = me then return 'asked'; end if;
    update public.soc_friends set yes = true, at = now() where a = x and b = y;   -- both want it
    return 'friends';
  end if;
  if p_do <> 'ask' then raise exception 'soc:gone' using errcode = 'P0001'; end if;
  -- somebody of 16 or 17 is asked, and asks, with a code only; an adult also whom they may know of
  if not by_code and (social.minor(me) or social.minor(p_whom) or not social.knows(me, p_whom)) then
    raise exception 'soc:gone' using errcode = 'P0001';
  end if;
  perform social.limited(me, 'friend', 30, interval '1 day');
  if (select count(*) from public.soc_friends where me in (a, b)) >= 300 then raise exception 'soc:full' using errcode = 'P0001'; end if;
  insert into public.soc_friends (a, b, asked_by) values (x, y, me);
  return 'asked';
end $$;

/* 'ask' (follow), 'no' (stop following), 'yes' / 'drop' (somebody who asked to follow me, or does). */
create or replace function public.soc_follow(p_whom uuid, p_do text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  how text;
begin
  if p_do = 'no' then
    delete from public.soc_follows where who = me and whom = p_whom;
    return 'none';
  elsif p_do = 'drop' then
    delete from public.soc_follows where who = p_whom and whom = me;
    return 'none';
  elsif p_do = 'yes' then
    update public.soc_follows set yes = true where who = p_whom and whom = me;
    return case when found then 'yes' else 'none' end;
  elsif p_do <> 'ask' then
    raise exception 'soc:gone' using errcode = 'P0001';
  end if;
  select follow into how from public.soc_people where id = p_whom;
  if how is null or p_whom = me or social.blocked(me, p_whom) or not social.knows(me, p_whom)
    or social.minor(me) or social.minor(p_whom) then raise exception 'soc:gone' using errcode = 'P0001'; end if;
  if how = 'no' then raise exception 'soc:no-followers' using errcode = 'P0001'; end if;
  perform social.limited(me, 'follow', 60, interval '1 day');
  insert into public.soc_follows (who, whom, yes) values (me, p_whom, how = 'all') on conflict do nothing;
  return (select case when yes then 'following' else 'asked' end from public.soc_follows where who = me and whom = p_whom);
end $$;

/* Everybody around me, in lists. Whom I blocked: what I knew of them then, else only the id to take it back. */
create or replace function public.soc_circle() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  return jsonb_build_object(
    'friends', coalesce((select jsonb_agg(w order by lower(w ->> 'name')) from (select social.who(me, case when a = me then b else a end) w
      from public.soc_friends where me in (a, b) and yes) q), '[]'),
    'asks', coalesce((select jsonb_agg(w) from (select social.who(me, asked_by) w
      from public.soc_friends where me in (a, b) and not yes and asked_by <> me order by at desc) q), '[]'),
    'asked', coalesce((select jsonb_agg(w) from (select social.who(me, case when a = me then b else a end) w
      from public.soc_friends where me in (a, b) and not yes and asked_by = me order by at desc) q), '[]'),
    'followers', coalesce((select jsonb_agg(w order by lower(w ->> 'name')) from (select social.who(me, who) w
      from public.soc_follows where whom = me and yes) q), '[]'),
    'followAsks', coalesce((select jsonb_agg(w) from (select social.who(me, who) w
      from public.soc_follows where whom = me and not yes order by at desc) q), '[]'),
    'following', coalesce((select jsonb_agg(w || jsonb_build_object('wait', not yes) order by lower(w ->> 'name')) from (
      select social.who(me, whom) w, yes from public.soc_follows where who = me) q), '[]'),
    'blocked', coalesce((select jsonb_agg(jsonb_build_object('id', b.whom, 'handle', b.handle, 'name', b.name, 'face', b.face) order by b.at)
      from public.soc_blocks b where b.who = me), '[]'));
end $$;

/* Blocking ends everything between two people at once; neither sees the other again until it is taken back. */
create or replace function public.soc_block(p_whom uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  w jsonb;
begin
  if not p_on then
    delete from public.soc_blocks where who = me and whom = p_whom;
    return;
  end if;
  if p_whom is null or p_whom = me or not exists (select 1 from public.soc_accounts where id = p_whom) then
    raise exception 'soc:gone' using errcode = 'P0001';
  end if;
  w := case when social.knows(me, p_whom) then social.who(me, p_whom) end;
  insert into public.soc_blocks (who, whom, name, handle, face) values (me, p_whom, w ->> 'name', w ->> 'handle', w ->> 'face')
  on conflict do nothing;
  delete from public.soc_friends where a = least(me, p_whom) and b = greatest(me, p_whom);
  delete from public.soc_follows where (who = me and whom = p_whom) or (who = p_whom and whom = me);
  delete from public.soc_cheers where (from_id = me and to_id = p_whom) or (from_id = p_whom and to_id = me);
  delete from public.soc_reactions r using public.soc_posts s
    where s.id = r.post_id and ((s.author = me and r.person = p_whom) or (s.author = p_whom and r.person = me));
  delete from public.soc_comments c using public.soc_posts s where s.id = c.post_id and ((s.author = me and c.author = p_whom) or (s.author = p_whom and c.author = me));
  delete from public.soc_post_people pp using public.soc_posts s
    where s.id = pp.post_id and ((s.author = me and pp.person = p_whom) or (s.author = p_whom and pp.person = me));
  delete from public.soc_group_people g using public.soc_groups o where o.id = g.group_id and ((o.owner = me and g.person = p_whom) or (o.owner = p_whom and g.person = me));
  delete from public.soc_challenge_people x using public.soc_challenges c
    where c.id = x.challenge_id and ((c.owner = me and x.person = p_whom) or (c.owner = p_whom and x.person = me));
end $$;

/* Report: hidden for me at once; a share, comment or challenge three people reported is hidden for all until looked at.
   Reports of one thing are counted one after the other, so that three at the same moment count. Whether its author's next
   shares start held, somebody who looked decides (README: confirm a report). */
create or replace function public.soc_report(p_what text, p_target uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  n integer;
begin
  perform social.limited(me, 'report', 40, interval '1 day');
  if not (case p_what
      when 'post' then social.sees_post(me, p_target) and not exists (select 1 from public.soc_posts where id = p_target and author = me)
      when 'comment' then exists (select 1 from public.soc_comments c where c.id = p_target and c.author <> me and social.sees_comment(me, c))
      when 'person' then p_target <> me and social.joined(p_target)
      when 'group' then social.in_group(me, p_target)
      when 'challenge' then exists (select 1 from public.soc_challenges c where c.id = p_target and social.sees_challenge(me, c))
      else false end) then
    raise exception 'soc:gone' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('soc_report:' || p_what || ':' || p_target::text, 0));
  insert into public.soc_reports (who, what, target, reason) values (me, p_what, p_target, p_reason) on conflict do nothing;
  if p_what = 'group' then delete from public.soc_group_people where group_id = p_target and person = me; end if;
  if p_what = 'challenge' then delete from public.soc_challenge_people where challenge_id = p_target and person = me; end if;
  select count(*) into n from public.soc_reports where what = p_what and target = p_target and not done;
  if n >= 3 then
    if p_what = 'post' then update public.soc_posts set held = true where id = p_target;
    elsif p_what = 'comment' then update public.soc_comments set held = true where id = p_target;
    elsif p_what = 'challenge' then update public.soc_challenges set held = true where id = p_target;
    end if;
  end if;
end $$;

-- ---- groups -----------------------------------------------------------------------------------------------------------

create or replace function public.soc_groups() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'icon', g.icon, 'mine', g.owner = me,
      'code', g.code, 'people', (select jsonb_agg(social.who(me, x.person) order by x.at) from public.soc_group_people x
        where x.group_id = g.id)) order by lower(g.name))
    from public.soc_groups g join public.soc_group_people m on m.group_id = g.id and m.person = me
    where not social.reported(me, 'group', g.id)), '[]'::jsonb);
end $$;

create or replace function public.soc_group_make(p_name text, p_icon text default 'team') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  n text := social.clean(p_name, 30);
  made uuid;
begin
  if n is null then raise exception 'soc:name' using errcode = 'P0001'; end if;
  perform social.limited(me, 'group', 10, interval '1 day');
  if (select count(*) from public.soc_groups where owner = me) >= 20 then raise exception 'soc:full' using errcode = 'P0001'; end if;
  insert into public.soc_groups (owner, name, icon, code) values (me, n, coalesce(p_icon, 'team'), social.new_code()) returning id into made;
  insert into public.soc_group_people (group_id, person) values (made, me);
  return made;
end $$;

/* Join with the group's code. null: no such group (a guess counts). */
create or replace function public.soc_group_join(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  g public.soc_groups;
begin
  perform social.limited(me, 'code', 40, interval '10 minutes');
  select * into g from public.soc_groups where code = p_code;
  if g.id is null or social.blocked(me, g.owner) then return null; end if;
  -- somebody of 16 or 17 only joins a friend's group
  if g.owner <> me and not social.ages_ok(me, g.owner) then raise exception 'soc:minor' using errcode = 'P0001'; end if;
  if (select count(*) from public.soc_group_people where group_id = g.id) >= 50
    or (select count(*) from public.soc_group_people where person = me) >= 50 then raise exception 'soc:full' using errcode = 'P0001'; end if;
  insert into public.soc_group_people (group_id, person) values (g.id, me) on conflict do nothing;
  return g.id;
end $$;

/* Leave a group; its owner removes somebody with p_whom, and leaving ends the group. Who goes leaves its challenges too. */
create or replace function public.soc_group_leave(p_id uuid, p_whom uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  boss boolean := exists (select 1 from public.soc_groups where id = p_id and owner = me);
  leaver uuid := coalesce(p_whom, me);
begin
  if leaver <> me and not boss then raise exception 'soc:gone' using errcode = 'P0001'; end if;
  if leaver = me and boss then
    delete from public.soc_groups where id = p_id;
    return;
  end if;
  delete from public.soc_group_people where group_id = p_id and person = leaver;
  delete from public.soc_challenges where group_id = p_id and owner = leaver;
  delete from public.soc_challenge_people x using public.soc_challenges c
    where c.id = x.challenge_id and c.group_id = p_id and c.owner <> leaver and x.person = leaver;
  if leaver <> me then update public.soc_groups set code = social.new_code() where id = p_id; end if;   -- the old link no longer lets them in
end $$;

-- ---- shares ------------------------------------------------------------------------------------------------------------

/* Who sees it: the chosen people (friends only) and groups (mine only) are written new each time. */
create or replace function social.set_audience(me uuid, p_post uuid, p_audience text, p_people jsonb, p_groups jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_audience is null or p_audience not in ('me', 'chosen', 'friends', 'followers', 'all') then
    raise exception 'soc:audience' using errcode = 'P0001';
  end if;
  if social.minor(me) and p_audience in ('followers', 'all') then raise exception 'soc:minor' using errcode = 'P0001'; end if;
  update public.soc_posts set audience = p_audience where id = p_post and author = me;
  delete from public.soc_post_people where post_id = p_post;
  delete from public.soc_post_groups where post_id = p_post;
  if p_audience = 'chosen' then
    insert into public.soc_post_people (post_id, person)
      select distinct p_post, x::uuid from jsonb_array_elements_text(coalesce(p_people, '[]')) x where social.friends(me, x::uuid);
    insert into public.soc_post_groups (post_id, group_id)
      select distinct p_post, x::uuid from jsonb_array_elements_text(coalesce(p_groups, '[]')) x where social.in_group(me, x::uuid);
    if not exists (select 1 from public.soc_post_people where post_id = p_post)
      and not exists (select 1 from public.soc_post_groups where post_id = p_post) then
      raise exception 'soc:nobody' using errcode = 'P0001';
    end if;
  end if;
end $$;

/* Share: {kind, card, text, audience, people[], groups[], happened, ref, media, mediaType}. The same ref again is the same
   share, as it is now. The file is <my person id>/<a random id>.jpg|mp4|webm and nothing else. */
create or replace function public.soc_share(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  made uuid;
  was_held boolean;
  day timestamptz := coalesce((p ->> 'happened')::timestamptz, now());
  file text := p ->> 'media';
  tidy jsonb := p -> 'card';
begin
  if jsonb_array_length(coalesce(p -> 'people', '[]')) > 300 or jsonb_array_length(coalesce(p -> 'groups', '[]')) > 50 then
    raise exception 'soc:audience' using errcode = 'P0001';   -- longer than any list the app sends: refused before anything else
  end if;
  if jsonb_typeof(tidy -> 'n') = 'string' then   -- its name as every text is kept: no control or direction characters
    tidy := jsonb_set(tidy, '{n}', coalesce(to_jsonb(social.clean(tidy ->> 'n', 60)), 'null'::jsonb));
  end if;
  if social.card_ok(p ->> 'kind', tidy) is not true then raise exception 'soc:card' using errcode = 'P0001'; end if;
  if day > now() + interval '1 day' then day := now(); end if;
  if file is not null and (file !~ ('^' || me::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|mp4|webm)$')
    or p ->> 'mediaType' is distinct from (case when file like '%.jpg' then 'image' else 'video' end)) then
    raise exception 'soc:media' using errcode = 'P0001';
  end if;
  select s.id, s.held into made, was_held from public.soc_posts s where s.author = me and s.ref = p ->> 'ref'
    for update;   -- a report at the same moment goes first: what it held stays held, unchanged
  if made is null then
    perform social.limited(me, 'share', 40, interval '1 day');
    insert into public.soc_posts (author, kind, card, text, audience, media, media_type, ref, happened, held, young)
    values (me, p ->> 'kind', tidy, social.clean(p ->> 'text', 280), 'me', file, p ->> 'mediaType', p ->> 'ref', day,
      (select careful from public.soc_accounts where id = me), social.minor(me))
    returning id into made;
  elsif was_held then
    raise exception 'soc:held' using errcode = 'P0001';
  else
    perform social.limited(me, 'change', 200, interval '1 day');
    update public.soc_posts set kind = p ->> 'kind', card = tidy, text = social.clean(p ->> 'text', 280), media = file,
      media_type = p ->> 'mediaType', held = held or (select careful from public.soc_accounts where id = me) where id = made;
  end if;
  perform social.set_audience(me, made, p ->> 'audience', p -> 'people', p -> 'groups');
  return made;
end $$;

/* Change who sees a share, or its text: {audience, people[], groups[], text}. Not while it is held. */
create or replace function public.soc_share_set(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  s public.soc_posts;
begin
  if jsonb_array_length(coalesce(p -> 'people', '[]')) > 300 or jsonb_array_length(coalesce(p -> 'groups', '[]')) > 50 then
    raise exception 'soc:audience' using errcode = 'P0001';   -- longer than any list the app sends: refused before anything else
  end if;
  select * into s from public.soc_posts where id = p_id and author = me for update;   -- as in soc_share
  if s.id is null then raise exception 'soc:gone' using errcode = 'P0001'; end if;
  if s.held then raise exception 'soc:held' using errcode = 'P0001'; end if;
  perform social.limited(me, 'change', 200, interval '1 day');
  update public.soc_posts set held = true where id = p_id and (select careful from public.soc_accounts where id = me);
  if p ? 'text' then update public.soc_posts set text = social.clean(p ->> 'text', 280) where id = p_id; end if;
  if p ? 'audience' then perform social.set_audience(me, p_id, p ->> 'audience', p -> 'people', p -> 'groups'); end if;
end $$;

/* Delete a share with its comments and reactions; gives back its file's name, which the app then deletes. */
create or replace function public.soc_share_drop(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  file text;
begin
  delete from public.soc_posts where id = p_id and author = me returning media into file;
  return file;
end $$;

/* One share as the app draws it. Who reads it already sees it. Comments are counted up to 100: the app says "99+". */
create or replace function social.post_json(v uuid, s public.soc_posts) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'who', social.who(v, s.author), 'mine', s.author = v, 'kind', s.kind, 'card', s.card,
    'text', s.text, 'audience', s.audience, 'media', s.media, 'mediaType', s.media_type, 'ref', case when s.author = v then s.ref end,
    'happened', s.happened, 'at', s.at,
    'people', case when s.author = v then coalesce((select jsonb_agg(x.person) from public.soc_post_people x where x.post_id = s.id), '[]') end,
    'groups', case when s.author = v then coalesce((select jsonb_agg(x.group_id) from public.soc_post_groups x where x.post_id = s.id), '[]') end,
    'reactions', coalesce((select jsonb_object_agg(kind, n) from (select r.kind, count(*) n from public.soc_reactions r
      where r.post_id = s.id and not social.blocked(v, r.person) group by r.kind) q), '{}'),
    'my', (select r.kind from public.soc_reactions r where r.post_id = s.id and r.person = v),
    'comments', (select count(*) from (select 1 from public.soc_comments c where c.post_id = s.id and social.sees_comment(v, c) limit 100) q));
$$;

/* The feed, newest first, 20 at a time: {before, from: 'people' | 'all', who, group}. 'people': mine, my friends', whom I
   follow and my groups'; 'all': what adults shared with everybody. The rule decides every one. */
create or replace function public.soc_feed(p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := social.need();
  early timestamptz := coalesce((p ->> 'before')::timestamptz, now() + interval '1 hour');
  grp uuid := (p ->> 'group')::uuid;
begin
  if p ? 'who' then
    return coalesce((select jsonb_agg(social.post_json(me, s) order by s.at desc) from (
      select * from public.soc_posts s where s.author = (p ->> 'who')::uuid and s.at < early and social.sees(me, s)
      order by s.at desc limit 20) s), '[]'::jsonb);
  elsif grp is not null then
    if not social.in_group(me, grp) then return '[]'::jsonb; end if;
    return coalesce((select jsonb_agg(social.post_json(me, s) order by s.at desc) from (
      select s.* from public.soc_post_groups x join public.soc_posts s on s.id = x.post_id
      where x.group_id = grp and s.at < early and social.sees(me, s) order by s.at desc limit 20) s), '[]'::jsonb);
  elsif p ->> 'from' = 'all' then
    return coalesce((select jsonb_agg(social.post_json(me, s) order by s.at desc) from (
      select * from public.soc_posts s where s.audience = 'all' and s.at < early and social.sees(me, s)
      order by s.at desc limit 20) s), '[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(social.post_json(me, s) order by s.at desc) from (
    select * from (
      (select s.* from public.soc_posts s
        where s.author in (select me union all select case when a = me then b else a end from public.soc_friends where me in (a, b) and yes
                           union all select whom from public.soc_follows where who = me and yes)
          and s.at < early and social.sees(me, s) order by s.at desc limit 20)
      union
      (select s.* from public.soc_group_people g join public.soc_post_groups x on x.group_id = g.group_id
         join public.soc_posts s on s.id = x.post_id
        where g.person = me and s.at < early and social.sees(me, s) order by s.at desc limit 20)) q
    order by q.at desc limit 20) s), '[]'::jsonb);
end $$;

create or replace function public.soc_post(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  return (select social.post_json(me, s) from public.soc_posts s where s.id = p_id and social.sees(me, s));
end $$;

create or replace function public.soc_react(p_id uuid, p_kind text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  if not social.sees_post(me, p_id) then raise exception 'soc:gone' using errcode = 'P0001'; end if;
  if p_kind is null then
    delete from public.soc_reactions where post_id = p_id and person = me;
    return;
  end if;
  perform social.limited(me, 'react', 200, interval '1 hour');
  insert into public.soc_reactions (post_id, person, kind) values (p_id, me, p_kind)
  on conflict (post_id, person) do update set kind = excluded.kind, at = now();
end $$;

/* The newest 100 comments I may read, of a share I see. */
create or replace function public.soc_comments(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := social.need();
  mine boolean;
begin
  if not social.sees_post(me, p_id) then return '[]'::jsonb; end if;
  mine := exists (select 1 from public.soc_posts s where s.id = p_id and s.author = me);
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'who', social.who(me, c.author), 'text', c.text, 'at', c.at,
      'mine', c.author = me, 'drop', c.author = me or mine) order by c.at)
    from (select * from public.soc_comments c where c.post_id = p_id and social.sees_comment(me, c) order by c.at desc limit 100) c), '[]'::jsonb);
end $$;

/* At most 200 comments a share and 20 of one person; comments at the same moment wait for each other, so both hold. */
create or replace function public.soc_comment(p_id uuid, p_text text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  s text := social.clean(p_text, 280);
  made uuid;
begin
  if s is null then raise exception 'soc:empty' using errcode = 'P0001'; end if;
  if not social.sees_post(me, p_id) then raise exception 'soc:gone' using errcode = 'P0001'; end if;
  perform social.limited(me, 'comment', 40, interval '1 hour');
  perform 1 from public.soc_posts where id = p_id for update;
  if (select count(*) from public.soc_comments where post_id = p_id) >= 200
    or (select count(*) from public.soc_comments where post_id = p_id and author = me) >= 20 then
    raise exception 'soc:full' using errcode = 'P0001';
  end if;
  insert into public.soc_comments (post_id, author, text, young) values (p_id, me, s, social.minor(me)) returning id into made;
  return made;
end $$;

/* My own comment, or any under my own share. */
create or replace function public.soc_comment_drop(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  delete from public.soc_comments c where c.id = p_id
    and (c.author = me or exists (select 1 from public.soc_posts s where s.id = c.post_id and s.author = me));
end $$;

-- ---- training now, and cheers ------------------------------------------------------------------------------------------

/* I train now (p_what; again every minute or so), or no longer (null). Only with "Friends see when I train" on. */
create or replace function public.soc_live_set(p_what text default null, p_sec integer default 0) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  if p_what is null or not (select show_live from public.soc_people where id = me) then
    delete from public.soc_live where person = me;
    return;
  end if;
  insert into public.soc_live as l (person, what, since) values (me, p_what, now() - make_interval(secs => greatest(0, least(p_sec, 86400))))
  on conflict (person) do update set seen = now(), what = excluded.what,
    since = case when l.seen < now() - interval '5 minutes' or l.what <> excluded.what then excluded.since else l.since end;
end $$;

/* My friends who train now and want it seen: for how many minutes, never where. */
create or replace function public.soc_live_now() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('who', social.who(me, l.person), 'what', l.what,
      'min', floor(extract(epoch from now() - l.since) / 60)) order by l.since desc)
    from public.soc_friends f
      join public.soc_live l on l.person = case when f.a = me then f.b else f.a end
      join public.soc_people p on p.id = l.person
    where me in (f.a, f.b) and f.yes and p.show_live and l.seen > now() - interval '4 minutes'
      and not social.blocked(me, l.person)), '[]'::jsonb);
end $$;

create or replace function public.soc_cheer(p_whom uuid, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  if not social.friends(me, p_whom) or social.blocked(me, p_whom) then raise exception 'soc:gone' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.soc_live l join public.soc_people p on p.id = l.person
    where l.person = p_whom and p.show_live and l.seen > now() - interval '5 minutes') then
    raise exception 'soc:not-live' using errcode = 'P0001';
  end if;
  perform social.limited(me, 'cheer', 12, interval '5 minutes');
  insert into public.soc_cheers (to_id, from_id, kind) values (p_whom, me, p_kind);
  delete from public.soc_cheers where to_id = p_whom and at < now() - interval '1 day';
end $$;

/* The cheers since the last one I read. */
create or replace function public.soc_cheers(p_after bigint default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'who', social.who(me, c.from_id), 'kind', c.kind, 'at', c.at) order by c.id)
    from (select * from public.soc_cheers where to_id = me and id > p_after and at > now() - interval '1 hour'
      order by id desc limit 10) c), '[]'::jsonb);
end $$;

-- ---- challenges ----------------------------------------------------------------------------------------------------------

/* One challenge with its table: who is first, at most 50 rows around the best, mine always among them. */
create or replace function social.challenge_json(v uuid, c public.soc_challenges) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'metric', c.metric, 'goal', c.goal, 'first', c.first, 'last', c.last,
    'reach', c.reach, 'group', c.group_id, 'mine', c.owner = v, 'owner', social.who(v, c.owner),
    'code', case when c.owner = v or exists (select 1 from public.soc_challenge_people x where x.challenge_id = c.id and x.person = v and x.joined) then c.code end,
    'state', coalesce((select case when x.joined then 'in' else 'asked' end from public.soc_challenge_people x where x.challenge_id = c.id and x.person = v), 'out'),
    'n', (select count(*) from public.soc_challenge_people x where x.challenge_id = c.id and x.joined),
    'sum', (select coalesce(sum(x.value), 0) from public.soc_challenge_people x where x.challenge_id = c.id and x.joined),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('who', social.who(v, q.person), 'v', q.value, 'me', q.person = v) order by q.value desc, q.at)
      from (select * from (select x.*, row_number() over (order by x.value desc, x.at) r from public.soc_challenge_people x
        where x.challenge_id = c.id and x.joined) y where y.r <= 50 or y.person = v) q), '[]'));
$$;

create or replace function public.soc_challenges() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  return coalesce((select jsonb_agg(social.challenge_json(me, q.c) order by q.mine desc, (q.c).last, (q.c).name) from (
    select c, exists (select 1 from public.soc_challenge_people x where x.challenge_id = c.id and x.person = me) mine
    from public.soc_challenges c
    where c.last >= current_date - 14
      and (c.owner = me or c.reach = 'public'
        or c.id in (select challenge_id from public.soc_challenge_people where person = me)
        or c.group_id in (select group_id from public.soc_group_people where person = me))
      and social.sees_challenge(me, c)
    order by 2 desc, c.last limit 60) q), '[]'::jsonb);
end $$;

create or replace function public.soc_challenge(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  return (select social.challenge_json(me, c) from public.soc_challenges c where c.id = p_id and social.sees_challenge(me, c));
end $$;

/* {name, metric, goal, first, days, reach, group, people[]}: people: friends who are asked to join. */
create or replace function public.soc_challenge_make(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  n text := social.clean(p ->> 'name', 40);
  d date := coalesce((p ->> 'first')::date, current_date);
  days integer := (p ->> 'days')::integer;
  made uuid;
begin
  if jsonb_array_length(coalesce(p -> 'people', '[]')) > 300 or jsonb_array_length(coalesce(p -> 'groups', '[]')) > 50 then
    raise exception 'soc:audience' using errcode = 'P0001';   -- longer than any list the app sends: refused before anything else
  end if;
  if n is null then raise exception 'soc:name' using errcode = 'P0001'; end if;
  if days is null or days not between 1 and 92 or d not between current_date - 1 and current_date + 60 then
    raise exception 'soc:days' using errcode = 'P0001';
  end if;
  if p ->> 'reach' = 'public' and social.minor(me) then raise exception 'soc:minor' using errcode = 'P0001'; end if;
  if p ->> 'reach' = 'group' and not social.in_group(me, (p ->> 'group')::uuid) then raise exception 'soc:gone' using errcode = 'P0001'; end if;
  perform social.limited(me, 'challenge', 10, interval '1 day');
  if (select count(*) from public.soc_challenges where owner = me and last >= current_date) >= (case when p ->> 'reach' = 'public' then 5 else 20 end) then
    raise exception 'soc:full' using errcode = 'P0001';
  end if;
  insert into public.soc_challenges (owner, name, metric, goal, first, last, reach, group_id, code)
  values (me, n, p ->> 'metric', (p ->> 'goal')::integer, d, d + days - 1, p ->> 'reach',
    case when p ->> 'reach' = 'group' then (p ->> 'group')::uuid end, social.new_code())
  returning id into made;
  insert into public.soc_challenge_people (challenge_id, person) values (made, me);
  insert into public.soc_challenge_people (challenge_id, person, joined)
    select distinct made, x::uuid, false from jsonb_array_elements_text(coalesce(p -> 'people', '[]')) x where social.friends(me, x::uuid)
    on conflict do nothing;
  return made;
end $$;

/* Join one I see, or a private or public one with its code; a group's only who is in the group. 'in', or 'gone' (counts). */
create or replace function public.soc_challenge_join(p_id uuid, p_code text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  c public.soc_challenges;
begin
  if p_code is not null then perform social.limited(me, 'code', 40, interval '10 minutes'); end if;
  select * into c from public.soc_challenges where id = p_id;
  if c.id is null or c.held or social.blocked(me, c.owner)
    or not (social.sees_challenge(me, c) or (c.reach <> 'group' and coalesce(c.code = p_code, false))) then
    return 'gone';
  end if;
  if social.minor(me) and (c.reach = 'public' or not social.ages_ok(me, c.owner)) then raise exception 'soc:minor' using errcode = 'P0001'; end if;
  if not social.minor(me) and social.minor(c.owner) and not social.friends(me, c.owner) then return 'gone'; end if;
  if c.last < current_date then raise exception 'soc:over' using errcode = 'P0001'; end if;
  if (select count(*) from public.soc_challenge_people where challenge_id = p_id and joined) >= (case when c.reach = 'public' then 1000 else 60 end) then
    raise exception 'soc:full' using errcode = 'P0001';
  end if;
  perform social.limited(me, 'join', 40, interval '1 day');
  insert into public.soc_challenge_people (challenge_id, person) values (p_id, me)
  on conflict (challenge_id, person) do update set joined = true, at = now();
  return 'in';
end $$;

/* Leave, or say no; its maker ends it for all. */
create or replace function public.soc_challenge_leave(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
begin
  delete from public.soc_challenges where id = p_id and owner = me;
  delete from public.soc_challenge_people where challenge_id = p_id and person = me;
end $$;

/* My number so far, worked out by my own phone. Nobody can have more than the days hold. */
create or replace function public.soc_challenge_value(p_id uuid, p_value numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := social.need();
  c public.soc_challenges;
  gone integer;
  most numeric;
begin
  select * into c from public.soc_challenges where id = p_id;
  if c.id is null then raise exception 'soc:gone' using errcode = 'P0001'; end if;
  if current_date > c.last + 2 then raise exception 'soc:over' using errcode = 'P0001'; end if;
  gone := greatest(0, least(current_date + 1, c.last) - c.first + 1);   -- a day more: the phone's day may be ahead
  most := gone * case c.metric when 'min' then 1440 when 'sessions' then 20 when 'km' then 500 else 1 end;
  if p_value is null or p_value < 0 or p_value > most then raise exception 'soc:value' using errcode = 'P0001'; end if;
  update public.soc_challenge_people set value = p_value where challenge_id = p_id and person = me and joined;
end $$;

-- ---- rights of the functions: signed in only, but for "is it there?"; no helper for anybody -------------------------------
-- (social.file_*: social-2-files.sql gives those three to the storage rules; running this file again leaves them so)

do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as sig, n.nspname as s, p.proname as name
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname like 'soc\_%') or (n.nspname = 'social' and p.proname not like 'file\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.s = 'public' then
      execute format('grant execute on function %s to authenticated', f.sig);
      if f.name = 'soc_version' then execute format('grant execute on function %s to anon', f.sig); end if;
    end if;
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';   -- the API learns of the new functions at once
