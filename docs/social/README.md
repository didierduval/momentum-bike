# Friends (4.12.1): the server part, the stores' rules, looking after it

The page is UX §7.84, the decisions are ARCHITECTURE §10 D76. The app works without any of this: until the server has the
tables below, the friends' page offers the demo with made-up friends and says "Real friends: soon".

| File | What it is |
|---|---|
| `supabase/social-1.sql` | 19 tables `soc_*`, the schema `social` with the rules, the functions `soc_*` the app calls |
| `supabase/social-2-files.sql` | the private storage place `social` for pictures and videos, with its three rules |
| `supabase/social-undo.sql` | takes both back |
| `tests/social-server.test.mjs` | each rule as a stranger, follower, friend, blocked person and signed-out visitor, on a real Postgres; each hole the review of 15 Dec 2026 proved has a test "hole: …" |
| `tools/social-server.mjs` | the same server on one's own computer, for trying the real side with made-up people |

**How it is built (4.12.1).** Nobody reads or writes a table: every `soc_*` table has row-level security, no policy and no
right. The app only calls the functions `soc_*`, and each one checks who asks, what is allowed and how often. Each person has an
id of their own (`soc_accounts.id`); the account's id never leaves the server, not in an answer, not in a file's name.

## 1. Setting it up (about five minutes, in the project's dashboard)

Both files only add. The sync's table `items` and its functions are not touched. Running a file again is safe.

0. **Authentication → Sign In / Providers → Email: off**, until the app offers signing in by email (it offers Google only).
   *Why*: with email open anybody can make any number of accounts, and every limit, block and closing-out counts per account.
   Never add the schema `social` to **Settings → API → Exposed schemas**: its helpers are for the functions only.
1. **SQL Editor → New query**: paste all of `supabase/social-1.sql`, **Run**. Expected: "Success. No rows returned".
   *If it stops with "An older friends' part is here"*: a test copy of 4.12.0 was set up; run `supabase/social-undo.sql` first.
2. **A new query**: paste all of `supabase/social-2-files.sql`, **Run**. Expected: the same.
   *If it says `must be owner of table objects` (42501)*: some projects let only the dashboard make rules for files. Then run
   the file without its six lines `drop policy … / create policy …` (the bucket and the three functions stay in), and make the
   three policies under **Storage → Policies → `social` → New policy → For full customization**, with the name, the operation
   (INSERT, SELECT, DELETE), the role `authenticated` and the expression that stand in the file. Without this step everything
   works but pictures and videos.
3. Nothing to change in the app: it asks for `soc_version` when somebody opens the friends' page, and offers **Join** once the
   answer is there.

**Check**, in the SQL Editor, one query after the other:

```sql
select public.soc_version();                                    -- 2
select count(*) from pg_tables
  where schemaname = 'public' and tablename like 'soc\_%' and rowsecurity;           -- 19
select grantee, privilege_type, table_name from information_schema.role_table_grants
  where table_name like 'soc\_%' and grantee in ('anon', 'authenticated');           -- no rows: only the functions answer
select count(*) from pg_policies where tablename like 'soc\_%';                      -- 0
select count(*) from pg_policies where schemaname = 'storage' and policyname like 'social:%';   -- 3
select id, public, file_size_limit from storage.buckets where id = 'social';         -- false, 8388608
```

Then **Advisors → Security**: the only new notes may be "RLS enabled, no policy" on the 19 `soc_*` tables. That is meant.

**Try it** with two accounts that are not the rider's: join with both, send the link from one to the other, share a session to
friends, look with a third account that it is not there.

## 2. Taking it back

Storage → `social` → ⋯ → **Empty bucket**, then **Delete bucket**. Then run `supabase/social-undo.sql`. It removes the tables with
everything in them, the functions, the rules and the schema `social`; accounts and synced data stay. Who had joined sees the
demo's offer again; their settings "share by itself" do nothing then.

*Only switch it off for a while*: `revoke execute on function public.soc_version() from anon, authenticated;` hides the offer for
new people; `grant execute on function public.soc_version() to anon, authenticated;` brings it back.

## 3. Looking after it

Somebody has to look at reports; both stores expect an answer soon, and the app's rules say so. Everything is by person id (`…`).

```sql
-- the open reports, the most reported first
select what, target, count(*), array_agg(distinct reason), max(at) from public.soc_reports where not done group by 1, 2 order by 3 desc;
-- what a reported share is (a picture: Storage › social › the path in `media`), and who
select id, author, text, card, media, audience, held from public.soc_posts where id = '…';
select id, name, handle from public.soc_people where id = '…';
-- it is fine: show it again, with the shares of that person that waited meanwhile
update public.soc_posts set held = false where author = '…';
update public.soc_accounts set careful = false where id = '…';
-- it is not: delete it (its file: Storage › social)
delete from public.soc_posts where id = '…';
-- close a person out for good: everything of theirs here goes, their training and account stay; a new account with the
-- same Google identity cannot join either (the mark is a hash, it names no account)
insert into public.soc_out (mark)
  select social.mark(i.provider, i.provider_id) from auth.identities i join public.soc_accounts a on a.user_id = i.user_id
  where a.id = '…' on conflict do nothing;
delete from public.soc_people where id = '…';
-- then mark the reports as looked at
update public.soc_reports set done = true where target = '…';
```

A share, comment or challenge reported by three different people is hidden from all others until somebody looks (`held`), and
the author's next shares start hidden too until then (`soc_accounts.careful`); a hidden share cannot be changed, only deleted.

**A year of birth typed wrong.** The first answer is kept with the account (the 16th and 18th birthdays), so that a 14-year-old
cannot try another year. When somebody writes from their account's address that they typed it wrong, and it is believable:

```sql
update public.soc_accounts a set may_join = null, adult_from = null from auth.users u
  where u.id = a.user_id and u.email = '…';   -- their next answer counts
```

**Files without a share** can stay behind when a phone loses its connection in the middle of a share: compare Storage › social with
`select media from public.soc_posts` now and then. Deleting an account deletes its files first (the app, page by page) and stops
with a message if that fails, since Supabase deletes no account that still owns files.

**Limits** (a flood's brake, per account, also after leaving and joining again): shares 40 a day, comments 40 an hour and 200 a
share, reactions 200 an hour, asking to be friends 30 a day, following 60 a day, cheers 12 in 5 minutes, groups 10 a day and 20 in
all, challenges 10 a day, searches 60 in 10 minutes, codes 40 in 10 minutes (every try counts, a wrong one too); a group has at
most 50 people; a file at most 8 MB, 60 files and 80 MB a person. **The free plan** has 1 GB of files and 500 MB of database: about
a dozen people who use all their room. While somebody trains with friends on, the app asks every 20 seconds for cheers and says
once a minute that they train.

## 4. What the server knows, and for how long

Per person, while they take part: the name and the handle they typed, the face they chose, whether they may be found, followed
and seen training. Per share: the card (§5), the words, the file. Training now: the kind and the minutes, deleted at the end and
ignored after 4 minutes without a sign. Cheers: an hour. All this goes with **Leave**.

Per account, from the first answer on and until the account is deleted, also after **Leave**: the person id; the age answer as
two days, the 16th and the 18th birthday (never the date of birth), also when it was too young; whether a share was hidden after
reports; whom they blocked, with what they knew of them then; their reports; how often they did things today (the limits).
Never the email (the account has it, these tables do not and no function gives it).

Of who was closed out: a mark (SHA-256 of the sign-in provider and its id for that person), and the day. It names no account and
stays when the account is deleted, so that the same Google identity cannot come back.

## 5. What a share can hold

`social.card_ok()` (the server) and `cardOk()` in `js/core/social.js` (the app) know the same short list of fields and refuse a card with
any other: the kind of activity, its name if the rider typed one, time, distance, sets; a badge; a goal as a percentage. No field exists
for weight, food, calories, fasting, vitamins, blood values, measurements, pain or pulse. A route is a drawing of at most 60 points
between 0 and 1000, without its place, cut by 200 m at the start and at the end, and by every other pass through those 200 m; it is
added only when chosen. A picture is drawn anew as a JPEG (no place, no date, no camera in it); a video is recorded anew without sound,
or where the browser cannot do that, its file loses the boxes that hold place, date and phone. A file's name is
`<person id>/<random id>.jpg|mp4|webm` and nothing else.

## 6. The stores' rules for what people post

Read on 2026-12-15. Apple: App Review Guidelines 1.2 (User-Generated Content). Google: Play policy "User Generated Content"
([help page](https://support.google.com/googleplay/android-developer/answer/9876937)).

| They ask for | Momentum |
|---|---|
| Rules accepted before the first post | the sentence with its tick in **Join**; the rules themselves belong on the website (below) |
| A filter for what may not be posted | web addresses are refused; kinds, cards and files are checked by the server; **no automatic check of words or pictures** |
| Report content and people in the app | ⋯ on every share, comment, group, challenge and person; hidden at once for who reports |
| Block people | ⋯ on every person; works both ways, nobody is told |
| Act on reports in good time | three reports hide a thing by themselves; a person looks after it with §3 |
| A way to reach whoever runs it | to do: an address on the website and in the store entry |
| Delete the account in the app | Settings › Account › Delete account (since 3.10), and **Leave** for the friends' part alone; Google also asks for a web page that says how |
| Age | asked before joining: under 16 no, 16 and 17 friends only. The stores' age forms must say "users interact, share pictures" |
| Say what is collected | Apple's privacy labels and Google's data safety form: name, pictures and videos, other content, user ID, fitness; not used for advertising |

**Before a store release with the real side on**: the rules and the contact address as a web page, somebody who looks at reports
every day, and a check of pictures before they are seen by everybody (or pictures for friends only until then). In the EU a
service that shows people's posts to the public also needs a contact point and has to give a reason when it removes something
(Digital Services Act; small companies have fewer duties). None of this is legal advice.

## 7. Cheers when Momentum is closed: what push would need

Now the app asks every 20 seconds while somebody trains, so cheers arrive in the workout; asks and comments wait for the next
visit. Nothing rings on a closed phone. For that:

- **Android app**: Firebase Cloud Messaging: a Firebase project, `google-services.json` and the messaging library in the APK (the
  app's first library from Google besides sign-in and the scanner), a bridge op that hands the page the device's token.
- **iPhone and iPad**: Apple's push service: the paid developer account, a key, the capability in the app; the same bridge op.
- **Chrome, and a web app on an iPhone's home screen**: Web Push with a VAPID key pair and a `push` listener in `sw.js`.
- **Server**: a table of device tokens (own rows only), and a Supabase Edge Function that a trigger calls for a new cheer,
  comment or ask, with the keys as its secrets; no more than a few a day each, and a switch for each kind.

## 8. Trying the real side on one's own computer

Needs Docker with `postgres:17-alpine`. No live project is asked: a copy of the app on localhost talks to no server unless its address
names one (`socialCloud()` in js/social/index.js).

```
node tools/serve.mjs 5213
node tools/social-server.mjs 5313
http://localhost:5213/?db=mira&dev=1&cloud=http://localhost:5313#/friends
```

`?db=` gives each made-up person their own storage; tools/social-server.mjs says how to become one of the four. The rules' tests:
`MOMENTUM_PG=docker node --test tests/social-server.test.mjs` (without it only the five tests that need no database run).

## 9. Accepted for now (the review of 15 Dec 2026)

- **A friend can keep a picture.** Storage lets whoever may open a file make a signed address for it, valid as long as they ask;
  it keeps working after unfriending or blocking. As with a screenshot: what was shown once can stay. New shares are closed at once.
- **Two uploads at the same moment** can pass the 80 MB a person by one file: the rule counts what is there.
- **Three accounts together can hide a share** they see, until somebody looks (§3). With email sign-up off, accounts cost a Google
  identity each.
- **Whether a handle is taken can be tried**, as on every service with handles ("Somebody has that name already").
