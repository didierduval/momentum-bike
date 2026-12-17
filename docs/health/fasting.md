# Fasting (4.0)

Intermittent fasting: hours without food, then hours to eat. Pick a plan, tap once when you stop eating and once when
you eat again; Momentum shows the time, the goal and what you did before.

## What it does

- **Plans**: 12:12, 13:11, 14:10, 16:8, 18:6, 20:4 and one of your own (10 to 23 hours, in half hours). Each card says
  the hours without food, the hours to eat, who it suits and the clock times. One tap takes it, with Undo.
- **The ring**: while you fast, the time so far, the goal and when it ends; then "Goal reached, +0:42". While you eat, the
  time left until the next fast. On a day without a planned fast it says so, and you can start one anyway.
- **Start**: now, since your last meal (when Meals knows it), or at a time you pick: "Started earlier" is filled in with the
  planned start when that is over, or with your last meal if that was later (4.17). **End**: now, or earlier. The start
  can be changed while the fast runs. Start and end both have Undo.
- **History**: the last 7 or 30 days as bars against the goal, days in a row, how often the goal was reached, the average
  and the longest. Every fast can be changed or deleted; a past one can be added.
- **What usually happens**: the hours of a fast in three or four steps, only what the sources below support.
- **Your days**: every day, or the days you choose.
- **Reminders**: a fast reaches its goal, the next one starts. By the Android app itself (1.5.0), or as calendar events.
- **Good to know**: who should not fast, and when to stop.

## How to reach it

| What | Taps |
| --- | --- |
| The page | Today › the Fasting tile (1), or Nutrition › Fasting (2) |
| Start a fast now | Today › ▶ on the tile (1) |
| Start the one you forgot | more than 3 hours after its planned start, ▶ on the tile opens the start sheet with that time, then Start (2) |
| End it | Today › ■ on the tile, then End (2) |
| Another plan, the times, the days, the reminders | Fasting › the plan's line above the ring (2) |

Links: `#/fasting`, `?start=1` (start sheet), `?end=1` (end sheet), `?add=1` (a past fast), `?open=settings`.

## Files and data

`js/core/fasting.js` (rules), `js/core/fasting-settings.js`, `js/ui/fasting-sheets.js` (words, actions, sheets),
`js/ui/views/fasting.js`, `js/ui/tiles/fasting-tile.js`, `css/fasting.css`, `tests/fasting-4-0.test.mjs`. When the app
reminds: `js/ui/phone-reminders.js`.

- A fast in `ctx.health.fasts`: `{ id, at, end, goalH }` — start and end in ms (`end: null` while it runs), the goal in hours.
- `settings.health.fasting`: `{ plan, ownHours, eatUntil, days, noted, sent }`. `noted`: the safety notes were read;
  `sent`: the times and days the calendar was last given.
- **For Meals**: `runningFast(entries)` gives the fast that runs, or null. `endFastAt(fast, at, minor)` gives the entry to
  `put` so that the fast ends at `at` (the meal's time), or null when it cannot (no fast, already over, a time before its
  start).

## Decisions

1. **A fast belongs to the day it ends on.** Why: a fast from 20:00 to 12:00 is what you did for that noon. Tonight's
   fast counts from the day its goal falls on, so the evening does not show "0:10 of 16 h" for today. Instead of: the
   day it starts, which puts every result on the evening before.
2. **The chosen days are the days with the eating window;** their fast starts the evening before. Why: "Monday to
   Friday" then means the days you eat later. The settings say it in words.
3. **The window hangs on its end (20:00 at first).** Changing the plan keeps the time of the last meal and moves the
   first one. Why: dinner with the family is the fixed point. Moving either time moves the other: the plan keeps its hours.
4. **A fast is measured in real hours, the window in clock times.** On the two nights a year when the clock changes, a
   16-hour fast still lasts 16 hours and ends an hour off by the clock. Instead of: clock times only, which would make a
   fast 15 or 17 hours long.
5. **14:10 is suggested first**, and the first visit shows the plans. Why: a gentle step after a normal night.
6. **The safety notes come once**, before the first plan is taken, then stay under "Good to know". Why: a warning on
   every visit is no longer read. 20:4 and an own plan over 18 hours show one more line on their card. The setup (4.9) shows the
   same notes as soon as a plan is chosen there, and offers 12, 14 and 16 hours only.
7. **Under 18: only 12:12.** No own plan, no longer one; a running goal is capped at 12 hours, also when the fast is ended
   from the food page; the note about weight is hidden. Nothing already logged is changed. The year someone turns 18
   counts as under 18 until the date of birth is given; the page offers to give it.
8. **No goal above 24 hours**, own plans end at 23. A log may be up to 72 hours long, so that a real long fast can be
   written down; Momentum never proposes it.
9. **A timer older than 36 hours is taken as forgotten**: it asks when you ate, with the goal's time filled in. Nothing is
   ended by itself. Until then it counts neither in the bars nor in the days in a row (4.17).
10. **Less than 5 minutes is not kept** (a wrong tap), with Undo.
11. **Another plan while you fast moves the running goal** with it; Undo restores both.
12. **Two fasts never overlap**; the message names the other one. One minute is tolerated for the goal and the overlap,
    because the fields have no seconds.
13. **"Last meal" is a Meals entry above 5 kcal** in the last 36 hours, after the last fast. Why: black coffee or tea is no
    meal.
14. **Days without a planned fast neither count nor break the days in a row**, and today is still open. Past days are
    judged with the days chosen now. Instead of: a history of the rhythm, more data for little.
15. **Two phones, two timers**: only the newest fast can run. An older one without an end stopped when the next one began;
    it waits in the list for its end, and it never makes "already running" or "forgotten" show up later.
16. **The steps of a fast never go beyond your goal.** Why: showing "18 h" to someone on 14:10 is a push to go on.
17. **Nothing about autophagy, "detox", hormones or longer life.** The evidence is mostly from animals or too thin.
18. **Reminders come from the app itself, or from a calendar.** The app (1.5.0) has a switch for each. The one for the goal
    follows the fast that runs, so it comes when that one reaches its goal, not at the plan's usual hour; the one for the next
    start is quiet while a fast runs. In a calendar: one Google link each, or both in one .ics file. After a change of times, a
    line says that the calendar still has the old ones (Momentum cannot change them).
19. **One quiet message at the goal**, only while the Fasting page is open. No sound, no vibration. With the page closed the
    app's reminder says it, if it is on.
20. **The big button takes one tap**: a double tap does not start a fast and end it again.
21. **The tile and the widget say when the goal comes** ("until 12:10"), and once it is reached "of 16 h". The hour alone: a
    goal is less than a day away, and a widget drawn in the evening would still say "tomorrow" the next morning.
22. **▶ on the tile starts now, up to 3 hours after the planned start** (4.17): a late dinner means now. Later, a start was
    forgotten, and the sheet asks instead of guessing.
23. **What was eaten while a fast runs asks on the Food page whether it ended** (`food.md` 15), from an hour after the start:
    food logged before that is the meal it began after.

## Sources

Read on 12 December 2026.

| In the app | Source |
| --- | --- |
| 0–4 h: digesting, storing sugar; then insulin falls and the liver gives its sugar back | [OpenStax, Anatomy & Physiology 2e, 24.5](https://openstax.org/books/anatomy-and-physiology-2e/pages/24-5-metabolic-states-of-the-body) |
| More fat, starting between 12 and 36 hours, depending on the stores and on exercise | [Anton et al. 2018, Flipping the Metabolic Switch](https://pmc.ncbi.nlm.nih.gov/articles/PMC5783752/) |
| The liver's sugar is mostly used up within the first day; few ketones at first | [Ulupınar et al. 2026, meta-analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC13762781) (abstract and introduction) |
| For weight, about as good as other ways of eating less | [British Heart Foundation, 2025](https://www.bhf.org.uk/informationsupport/heart-matters-magazine/nutrition/ask-the-expert/fast-diet), [DGE](https://www.dge.de/gesunde-ernaehrung/diaeten-und-fasten/intervallfasten/), [Fazeli & Steinhauser 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12606574/) (introduction) |
| Not when pregnant or breastfeeding, with an eating disorder, underweight, under 18; ask when ill or with medicine | [British Heart Foundation](https://www.bhf.org.uk/informationsupport/heart-matters-magazine/nutrition/ask-the-expert/fast-diet), [MyHealth London (NHS)](https://www.myhealthlondon.nhs.uk/be-healthier/lose-weight/which-diet-is-right-for-me/intermittent-fasting/), [Gesundheit.gv.at](https://www.gesundheit.gv.at/leben/ernaehrung/gesunde-ernaehrung/fasten.html) |
| Diabetes and medicine that lowers blood sugar; drink water, tea, black coffee | [NIDDK, Fasting Safely with Diabetes](https://www.niddk.nih.gov/health-information/professionals/diabetes-discoveries-practice/fasting-safely-with-diabetes) |

Momentum's own choices, not from a source: the 36 hours of a forgotten timer, the 24-hour cap, the extra line from 18
hours on, 5 kcal, 12:12 as "a night". No doctor has checked these texts.

## Later

- Keeping the plan of earlier days, so that a changed plan does not judge them anew.
