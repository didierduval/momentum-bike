# Momentum 4.0 — one app for all of your health

Since 4.0 Momentum holds more than workouts: food, water, fasting, vitamins and supplements, weight, body measurements (4.7),
height and an AI coach. This page says how the parts fit together and what a tracker may rely on. Each tracker has its own
page here (`food.md`, `water.md`, `fasting.md`, `supplements.md`, `measures.md`, `height.md`, `coach.md`) with what it does,
its decisions and its sources; `setup.md` is the first start, which sets the goals of all of them (4.9). The lead decisions
are in `docs/ARCHITECTURE.md` §10: **D59** data, **D60** under 18, **D61** the pages, **D62** AI, **D72** the setup.

## 1. Where everything is

Five tabs, in the order of a day: **Today · Train · Nutrition · Body · Progress**. Settings is at the top right of every
tab's first page (it left the bar); Create is a page of Train.

| Tab | Address | What it holds |
| --- | --- | --- |
| Today | `#/today` (the start page) | the day at a glance: Up next with ▶, the week, a tile per tracker, All features |
| Train | `#/workouts` | what you start; Create (`#/create`) for what you make |
| Nutrition | `#/food` · `#/water` · `#/fasting` · `#/supplements` | four pages side by side (sub-tabs) |
| Body | `#/weight` · `#/measures` · `#/height` | three pages side by side |
| Progress | `#/progress` | the history and the stats |

**Three taps at most** to any feature: a tracker's page is one tap from Today (its tile) and two from anywhere (tab,
sub-tab); logging is one tap on the tile's round button, or two. `js/core/feature-map.js` lists every place with its
group and address; Today's "All features", the sub-tabs and the test of the three-tap rule read it.

## 2. Files

| What | Where |
| --- | --- |
| a tracker's pure rules (entry, goals, sums) | `js/core/<f>.js` (+ `js/core/<f>-settings.js`, import-free) |
| its page, its sheets, its Today tile | `js/ui/views/<f>.js`, `js/ui/<f>-sheets.js`, `js/ui/tiles/<f>-tile.js` |
| its styles, its texts | `css/<f>.css`; the block `4.0 <f>` (or its own release's number) in `js/i18n/{en,fr,de}.js` with its own key prefix |
| its tests, its page here | `tests/<f>-4-0.test.mjs` (or its release's number), `docs/health/<f>.md` |
| shared: days, entries, logs | `js/core/day.js`, `log-entry.js`, `health-logs.js`, `js/data/log-store.js`, `health-stores.js` |
| shared: pages | `js/ui/tracker-view.js`, `tracker-parts.js`, `page-head.js`, `sub-tabs.js`, `tile.js`, `css/health.css` |

Every new file is listed in `sw.js` `PRECACHE` under its tracker's `// 4.0 <f>` line (a test checks it).

## 3. Data (D59)

**Logs.** A tracker's entries live in a log: `ctx.health.<log>` — `water`, `food`, `myfoods`, `fasts`, `supplements`,
`doses`, `people`, `heights`, `measures`, `labs` (`js/core/health-logs.js`). One kv record per log, oldest first, entries frozen.

- `entries()`, `find(id)`, `get()` read at once; `put(entry)` adds (no id) or replaces (its id) and returns the entry as
  stored; `remove(id)` returns the removed entry (put it back to undo); `update(fn)` for many at once.
- Every write emits the log's name (`'water'`, `'food'`…) with `{ [name]: next, prev }`; pages and tiles redraw on it.
- A log that could not be read is never written over: a change is refused with `err.code 'unread'` (a newer format:
  `'readonly'`); `saveFailed()` (`js/ui/tracker-parts.js`) has the words for both.
- The tracker's `clean<X>()` is the gate: an entry that does not pass is refused (`err.code 'invalid'`) or dropped when
  read. Adding a field: give it a safe default in `clean`, so older entries stay valid; never rename or remove one.
- Everything in metric base units (ml, g, kcal, cm, kg, hours, ms); the rider's units only in `js/ui`.

**A waist lives in two logs** (4.7, D70): typed in a weigh-in it is in the weight log, measured on the Measurements page in
`measures`. Whoever needs a waist asks `waistsOf(weights, measures)` (`js/core/measures.js`), never one of the two alone.

**Cloud sync and backup come free**: each entry is one cloud document (`<kind>:<id>`), each log is in the JSON backup and
in Restore (merge or replace). A device that updates to 4.0 fetches the new kinds once from the start (`learn()` in
`js/cloud/sync.js`), so nothing logged on the other device meanwhile is missed.

**Health Connect** (the Android app only, 4.3, D66): `js/native/health-logs.js` sends the rider's own `heights`, the drinks and the
foods there as they change, and takes a height in when Momentum knows none. Another log that Android has a kind for needs a
line in its `WRITTEN`, and an app version of its own: the permission, the record (`HealthRecords.kt`) and its place in the
privacy text.

**Settings**: `ctx.settings.health.<f>` — one value per tracker, checked by `validate<F>Settings()`; save the whole value:
`ctx.saveSettings({ health: { water: { ...ctx.settings.health.water, goalMl: 2500 } } })`.

**On this device only**: the AI key (kv `ai`), the coach's chat and reviews (kv `aiCoach`) and what Open Food Facts answered
(kv `foodfacts`): never in settings, in the cloud, in a backup or in a log. So are the answers of a setup that is not finished
(kv `setup`, 4.9), until its plan is saved. What somebody takes care of is never kept at all: `settings.health.setup` only
holds two yes or no, `gentle` and `leftOut` (exercises were left out).

**A goal of a tracker that the setup can set** needs its place there: the row of "Your plan" (`js/core/setup.js` `makePlan()`,
`js/ui/setup-plan.js`), what saving writes (`setupChanges()`), and the rules under 18 and for a gentle plan.

**Fields beyond an entry's `id` and `at`:** a food of the rider's own keeps its recipe in `parts`; a supplement has `food` (with
a meal), `note`, `until`, `stock` (what is left, and when to say so) and `past` (its earlier plans, so an old day keeps
its own doses); a person has `motherCm` and `fatherCm` for the adult-height estimate, the rider's own are in
`settings.health.height`.

## 4. Pages

A tracker's page is `trackerView({ id, group, title, events, cls, clockMs, actions, draw, opened, closed })`: the head
with Settings, the sub-tabs, a body that `draw(view)` fills; it redraws in place on its events, keeping the scroll and the
focus (`data-fk`). `view.state` is the page's memory while it is shown (the day picked…). Since 4.16.1 js/app.js sends `day` when the
local day is another one (at midnight, and when the app is back on the screen): every page that shows today draws itself anew on
it, as on `settings`; what is written by a tap works out its day at the tap.

Order of a page, the same for every tracker: **the day switcher** where the tracker is by day (`dayNav`), **the big card**
(`bigRing` + one line + `quickRow`), **the day's log** (`section` + `logRow`, a tap edits), **the last 7 days** (`dayBars`,
a tap picks the day) and a longer view, **what it means** (short notes, `note`), **its settings** as rows that open a sheet.

- Adding is a bottom sheet (`ctx.ui.sheet(content, { title, actions })`); one primary button; the date and time with
  `whenField`; saved with `putWithUndo`, removed with `removeWithUndo` (Undo instead of "Are you sure?").
- Deep links: `#/<f>?add=1` opens the add sheet, `#/<f>?open=settings` the tracker's settings sheet (`opened(view)`). Also
  `#/food?add=1&meal=lunch`, `#/water?open=reminders`, `#/supplements?open=reminders`, `#/fasting?start=1` and `?end=1`,
  `#/height?open=person` and `?open=reminder`, `#/coach?open=settings`. They ask once (4.16.1): the page gets the query, then the
  router takes `add`, `scan`, `meal`, `end`, `start` and `open` out of the address (js/app.js `withoutOpening()`), so Back and
  a reload open nothing and the same reminder or shortcut works again.
- The rider's phone shows a page **320 CSS px wide** with large text: one column, 48 px targets, nothing cut off in
  French or German. Colours: `var(--fam)` / `var(--fam-bg)` from the class `fam-<id>`, on dark and light.

**Today tile** (`js/ui/tile.js` TileSpec): the number that matters, a unit, one line, a bar towards the goal, and a round
button that logs without leaving Today. `shown()` hides it from a rider it says nothing to; its data may name another
`href` for the moment (the coach's leads to its settings until it is set up).

**One rule for a day, everywhere**: a page, its tile, Progress › Health and the coach's summary ask the same function what a
day's goal was and whether it was reached — `dayGoal()` (food), `waterGoal(settings, { now, sec })` with that day's workouts
(`workoutSecByDay()`) and `goalReached()`, `fastsByDay()` and `plannedDay()`, `dosesOn()` and `countDay()`; what one tap on
the Vitamins tile takes is `doseNow()`. The same for body fat (4.7): `bodyFat()` (`js/core/body-fat.js`), an estimate that is never
stored.

## 5. Under 18 (D60)

`isMinor(settings, now)` (`js/core/health-age.js`) reads the profile's date of birth. Under 18: no calorie goal and no
energy estimate (the formulas are made for adults), no "lose weight" wording, no fasting plan longer than 12:12 (a night), no
AI (the providers ask for 18 or older), no body fat, the weight read on growth charts instead of adult BMI classes. With only a year of
birth, the year someone turns 18 counts as under 18; show `of18(ctx)` next to the reason, it offers to give the date.

A height counts only when the rider gave it: use `knownHeight(profile)`, never `profile.heightCm`, for BMI and energy.

For everyone: numbers inform, they never scold — no red for eating more, a floor under calorie goals (1,200 kcal a day for
women, 1,500 for men and when the sex is not given), and a plain line to talk to a doctor where health decides (pregnancy,
diabetes, medicines, an eating disorder). Momentum is no medical device. The calorie number the goal sheet can suggest
from the food and weight logs (4.21.0, docs/health/food.md decision 9a) is for adults only, never when the setup noted a
condition, and never set by itself: only a tap on "Use it" writes it.

## 6. AI (D62)

`ctx.ai` (`js/ai/index.js`) is the one door; a tracker shows an AI button only while `ctx.ai.ready()` is true, and shows what
the AI found for the rider to check and confirm — nothing is saved from an AI answer by itself. The contract:

- `ready()`; `meal({ text, image, signal }) → { items: [{ name, amount, unit: 'g'|'ml', n }], note }`;
  `label({ kind: 'food', image, signal }) → { name, per: 100, unit, n }`; `label({ kind: 'supplement', … }) → { name, dose,
  unit }`; `errorText(err)`; `n` = `{ kcal, protein, carbs, fat, fiber, sugar, salt }` (null: not known).
- A rejection has `err.code`: `off`, `key`, `quota`, `network`, `busy`, `refused`, `unreadable`, `aborted`.
- Where it is not set up, a tracker shows at most one quiet row that leads to `#/coach?open=settings`.
- The coach's own pages also use `info`, `saveKey`, `removeKey`, `setAdult`, `test`, `chat`, `review`, `workout`, `memory` and
  `remember` (`coach.md`), the setup `week` (`setup.md`).

## 7. Reminders

A page cannot remind when it is closed. So Chrome offers a tracker's times as calendar events, the way the weigh-in does, and
the Android app (1.5.0, 4.1; the weigh-in and the height since 4.2) posts them itself. `openTrackerReminders()` (`js/ui/tracker-reminders.js`,
`js/core/tracker-calendar.js`) is one sheet for any tracker: in the app its switch comes first, and the calendar is there
while it is off. An app before 1.5.0 has the calendar only. Neither an event nor a notification names what is taken.

What the app says, when it rings and which page a tap opens is worked out in `js/ui/phone-reminders.js`, and nothing rings for
what is done already. A tracker that wants a reminder adds it there, with the logs it follows, and passes `phone: { name, lead }`
to the sheet (or puts `phoneSwitches()` into its own, as Fasting, the weigh-in and the height do): the app itself needs no
change. The rules and the alarms: docs/ARCHITECTURE.md §10 D64, D65 and §11.7.

## 8. Rules of the house

No dependency, no build step, no CDN; `js/core` never touches the DOM, the storage or the clock (`now` is passed in);
English, French ("tu") and German ("du") for every text; no text in code; times and numbers through `js/core/format.js`;
fixtures and examples are made up; every number that comes from outside (nutrients, percentiles, formulas) names its
source in the tracker's page here.
