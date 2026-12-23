# Water (4.0)

What you drank today against a goal that fits you, one tap per glass.

## What it does

- **The day**: a ring with what you drank, what is left, and, after a workout, a line of its own for what it adds.
- **One tap**: your glass first, then two other amounts; **Other** for any amount, drink, day or time. Each has Undo.
- **The log of the day**: tap a drink to change its amount, kind or time, or to delete it. The arrows go to other days,
  and a drink added there goes to that day.
- **Your days**: bars for the last 7 or 30 days with the goal as a line, the average, your streak, the days at your goal.
- **Your goal**: in plain words where the number comes from, with the source.
- **Settings**: your own goal or the one worked out, your glass, the two other amounts, workouts on or off.
- **Reminders**: from, to and how often. The Android app (1.5.0) reminds you itself and is quiet once the goal is reached;
  in Chrome they go through your calendar.

## How to reach it

| What | Address | Taps from Today |
| --- | --- | --- |
| Add your glass | the tile's + | 1 |
| The page | `#/water` | 1 (tile) or 2 (Nutrition › Water) |
| Another amount or drink | `#/water?add=1` | 2–3 |
| Goal and glass | `#/water?open=settings` | 2 |
| Reminders | `#/water?open=reminders` | 2 |

## Decisions

1. **Every drink counts in full**, coffee and tea too. *Why*: EFSA's values cover "beverages of all kind" [1], and a
   trial with 50 men who drink coffee found that, in moderation, it hydrates like water [2] (paid for by a coffee
   industry institute, so it supports the choice and does not carry it alone). *Else*: count coffee at 80 % or so: no
   official number exists, and it makes the sum harder to follow. Alcohol is not in the list: it should not fill a goal.
2. **The goal for adults: 30 ml per kg of body weight, between 1.5 and 3.5 l** of drinks. *Why*: EFSA gives 2.0 l
   (women) and 2.5 l (men) of water a day, food included [1]; with EFSA's reference weights (58.5 and 68.1 kg) and a fifth
   from food [3] that is 27 and 29 ml of drinks per kg. 30 is our rounding, not an EFSA number. *Else*: the same 2 l for
   all, which fits a light and a heavy rider badly.
3. **Under 18 the goal comes from the age**, not the weight: EFSA's intake for the age [1] less the fifth from food. The
   age alone gives 1300 ml (4–8 years), 1600 ml (9–13), 1800 ml (14–17); knowing the sex makes it finer. A goal of their
   own stops at 3 l, where the page starts to say that it is a lot.
4. **Workouts add 500 ml an hour** on their own line, at most 1.5 l a day (1 l under 18), and never push a goal past
   4 l (3 l). *Why*: the American College of Sports Medicine names 0.4–0.8 l an hour as a starting point [4]; we took the
   lower half, as most sessions here are short. It also applies to a goal of your own; one switch turns it off.
   An activity added by hand (4.19.0) adds nothing. *Why*: it is entered afterwards, so it would raise the goal of a day
   already reached and take that day back, and the days in a row with it.
5. **A gentle note, never a block**: above 4 l in a day (3 l under 18), or above 1 l within an hour, today only. *Why*:
   healthy kidneys clear about 0.7–1 l an hour [1]. EFSA sets no daily maximum: the 4 l are ours, next to the highest
   usual intake of men (95 % drink less than 4.0 l, food included) [1]. From then on the page no longer says how much is
   "left" of a higher goal.
6. **Past days are judged by today's goal** plus their own workouts. *Why*: no second history to keep. *Else*: store each
   day's goal. A changed goal therefore also recolours old bars.
7. **The average counts only days with something logged.** A forgotten day is not a day without water.
8. **Drinks do not go into Food.** Juice, milk and soft drinks have calories, but a link would need a portion and a food
   per drink and could count twice. Left out on purpose.
9. **Ounces start with round ounces** (8, 6, 16 fl oz), not with converted millilitres.
10. **Reminders come from the app itself, or from a calendar.** In the Android app (1.5.0) one switch: quiet from the day's
    goal until midnight, unless a workout raises it. The switch belongs to the phone; off also clears the times, so the page
    says "Off". In Chrome, which cannot remind when it is closed, they are calendar events: one file holds all times;
    Google Calendar takes one event per link, so there is a button per time.
11. **A goal is reached within 20 ml.** *Why*: amounts in ounces are rounded, so 64 of 64 oz could miss it by a few ml.
    The ring, the bars, the streak, the week in Progress and the coach all use this one rule.
12. **A drink cannot be logged for a day to come.** Add one to an earlier day as often as you like.
13. **Your drinks go to Health Connect; none come from it** (4.3, the Android app 1.6.0, once you allow it). Changed or deleted
    here, they change there. *Why not both ways*: a glass logged in Momentum and in a watch's app is one glass, and two
    glasses minutes apart are two; nothing tells the cases apart, so a day could count twice. *Else*: read one app of your
    choice. Every drink goes as its full amount, as in decision 1, without its kind: Health Connect has no field for it.

## Sources

Read on 12 December 2026.

1. EFSA, *Dietary Reference Values for nutrients: Summary report* (2017), section on water and table 2, from the 2010
   opinion: [summary](https://www.efsa.europa.eu/sites/default/files/2017_09_DRVs_summary_report.pdf),
   [opinion](https://doi.org/10.2903/j.efsa.2010.1459). Intakes for 2–3, 4–8, 9–13 years, 14 and over; 95th percentiles;
   the kidneys' 0.7–1 l an hour; no maximum set; reference weights (table 17). The numbers were read in the summary report.
2. Killer, Blannin, Jeukendrup, *No Evidence of Dehydration with Moderate Daily Coffee Intake*, PLOS ONE (2014):
   [article](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0084154).
3. About 80 % of water from drinks, 20 % from food: European Commission,
   [Knowledge4Policy](https://knowledge4policy.ec.europa.eu/node/11283_de). Seen as a search result only, not on the
   page itself.
4. ACSM position stand *Exercise and fluid replacement* (2007), read through the
   [BMJ](https://www.bmj.com/content/345/bmj.e4868), as the original was not readable.

## For the code

- `js/core/water.js` (rules), `js/core/water-settings.js`, `js/ui/views/water.js`, `js/ui/water-sheets.js`,
  `js/ui/water-words.js` (amounts in words), `js/ui/tiles/water-tile.js`, `css/water.css`.
- Entry: `{ id, at, ml, drink }`. Settings: `{ goalMl, glassMl, quickMl, workouts, remind }`.
- `waterGoal(settings, { now, sec })`: give `now`, or a minor gets an adult's goal; `sec` is the day's workout time.
- `js/ui/tracker-reminders.js` with `js/core/tracker-calendar.js` is the reminder sheet for any tracker;
  `js/ui/phone-reminders.js` says when the app rings. `js/native/health-logs.js` sends the drinks to Health Connect.

## Left for later

- A warm-day extra from the weather.
- A goal per day in the history (decision 6).
