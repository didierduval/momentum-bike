# Friends (4.12.0): the server part, the stores' rules, looking after it

The page is UX §7.84, the decisions are ARCHITECTURE §10 D76. The app works without any of this: until the server has the
tables below, the friends' page offers the demo with made-up friends and says "Real friends: soon".

| File | What it is |
|---|---|
| `supabase/social-1.sql` | 18 tables `soc_*`, the schema `social` with the rules, the functions `soc_*` the app calls |
| `supabase/social-2-files.sql` | the private storage place `social` for pictures and videos, with its three rules |
| `supabase/social-undo.sql` | takes both back |
| `tests/social-server.test.mjs` | each rule as a stranger, follower, friend, blocked person and signed-out visitor, on a real Postgres |
| `tools/social-server.mjs` | the same server on one's own computer, for trying the real side with made-up people |

## 1. Setting it up (about five minutes, in the project's dashboard)

Both files only add. The sync's table `docs` and its functions are not touched. Running a file again is safe.

1. **SQL Editor → New query**: paste all of `supabase/social-1.sql`, **Run**. Expected: "Success. No rows returned".
2. **A new query**: paste all of `supabase/social-2-files.sql`, **Run**. Expected: the same.
   *If it says `must be owner of table objects` (42501)*: some projects let only the dashboard make rules for files. Then run
   the file without its six lines `drop policy … / create policy …` (the bucket and the two functions stay in), and make the
   three policies under **Storage → Policies → `social` → New policy → For full customization**, with the name, the operation
   (INSERT, SELECT, DELETE), the role `authenticated` and the expression that stand in the file. Without this step everything
   works but pictures and videos.
3. Nothing to change in the app: it asks for `soc_version` when somebody opens the friends' page, and offers **Join** once the
   answer is there.

**Check**, in the SQL Editor, one query after the other:

```sql
select public.soc_version();                                    -- 1
select count(*) from pg_tables
  where schemaname = 'public' and tablename like 'soc\_%' and rowsecurity;           -- 18
select grantee, privilege_type, table_name from information_schema.role_table_grants
  where table_name like 'soc\_%' and grantee in ('anon', 'authenticated')
    and privilege_type <> 'SELECT';                             -- no rows: nobody writes past the functions
select count(*) from pg_policies where schemaname = 'storage' and policyname like 'social:%';   -- 3
select id, public, file_size_limit from storage.buckets where id = 'social';         -- false, 8388608
```

Then **Advisors → Security**: the only new notes may be "RLS enabled, no policy" on `soc_*` tables. That is meant: such a table
is read by nobody, the functions answer instead.

**Try it** with two accounts that are not the rider's: join with both, send the link from one to the other, share a session to
friends, look with a third account that it is not there.

## 2. Taking it back

Storage → `social` → ⋯ → **Empty bucket**, then **Delete bucket**. Then run `supabase/social-undo.sql`. It removes the tables with
everything in them, the functions, the rules and the schema `social`; accounts and synced data stay. Who had joined sees the
demo's offer again; their settings "share by itself" do nothing then.

*Only switch it off for a while*: `revoke execute on function public.soc_version() from anon, authenticated;` hides the offer for
new people; `grant execute on function public.soc_version() to anon, authenticated;` brings it back.

## 3. Looking after it

Somebody has to look at reports; both stores expect an answer soon, and the app's rules say so.

```sql
-- the open reports, the most reported first
select what, target, count(*), array_agg(distinct reason), max(at) from public.soc_reports where not done group by 1, 2 order by 3 desc;
-- what a reported share is (a picture: Storage › social › the path in `media`)
select id, author, text, card, media, audience, held from public.soc_posts where id = '…';
-- it is fine: show it again
update public.soc_posts set held = false where id = '…';
-- it is not: delete it (its file: Storage › social)
delete from public.soc_posts where id = '…';
-- close a person out for good: everything of theirs here goes, their training and account stay
insert into public.soc_out (user_id) values ('…');
delete from public.soc_people where user_id = '…';
-- then mark the reports as looked at
update public.soc_reports set done = true where target = '…';
```

A share, comment or challenge reported by three different people is hidden from all others until somebody looks (`held`). Files
without a share can stay behind when a phone loses its connection in the middle of a share or when an account is deleted from
an app version before 4.12: compare Storage › social with `select media from public.soc_posts` now and then.

**Limits** (a flood's brake, per person): shares 40 a day, comments 40 an hour, reactions 200 an hour, asking to be friends 30 a day,
following 60 a day, cheers 12 in 5 minutes, groups 10 a day and 20 in all, challenges 10 a day, searches 60 in 10 minutes, codes
40 in 10 minutes; a group has at most 50 people; a file at most 8 MB, 60 files and 80 MB a person. **The free plan** has 1 GB of
files and 500 MB of database: about a dozen people who use all their room. While somebody trains with friends on, the app asks every
20 seconds for cheers and says once a minute that they train.

## 4. What the server knows, and for how long

Per person: the name and the handle they typed, the face they chose, whether they may be found, followed and seen training, and for a
16- or 17-year-old the day they turn 18. Never a date of birth, never the email (the account has it, these tables do not and no function
gives it). Per share: the card (§5), the words, the file. Training now: the kind and the minutes, deleted at the end and ignored
after 4 minutes without a sign. Cheers: an hour. Everything goes with **Leave** or with the account.

## 5. What a share can hold

`social.card_ok()` (the server) and `cardOk()` in `js/core/social.js` (the app) know the same short list of fields and refuse a card with
any other: the kind of activity, its name if the rider typed one, time, distance, sets; a badge; a goal as a percentage. No field exists
for weight, food, calories, fasting, vitamins, blood values, measurements, pain or pulse. A route is a drawing of at most 60 points
between 0 and 1000, without its place, cut by 200 m at the start and at the end, and by every other pass through those 200 m; it is
added only when chosen. A picture is drawn anew as a JPEG (no place, no date, no camera in it); a video is recorded anew without sound,
or where the browser cannot do that, its file loses the boxes that hold place, date and phone.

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
`MOMENTUM_PG=docker node --test tests/social-server.test.mjs` (without it only the four tests that need no database run).
