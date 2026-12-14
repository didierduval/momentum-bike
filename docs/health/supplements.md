# Vitamins and supplements (4.0)

What is due today, what you took, how regular you are and when a pack runs out. It never tells you to take anything.

## What it does

- **Today's doses** by part of the day (morning, noon, evening, bedtime, any time). The big check takes a dose, with Undo;
  **Take all** when several are open in one part. Tap the name to skip it, take it back or change it.
- **A finished day looks finished**: the card turns green. A skipped dose does not keep the day open.
- **Add or change**: suggested names, dose and unit, parts of the day or exact times, every day or some days, with or
  without food; folded away: the pack, a last day and a note.
- **The pack**: how many are left and for how many days; a card says when it runs low, with **New pack**.
- **How regular**: taken of due, for the last 7 or 30 days, per supplement.
- **Put aside**: off the list, its history stays. **Delete** removes it and its days.
- **Good to know**: EFSA's reference intakes and upper levels with links; a calm note when your list passes a level.
- **Read the label** fills in the form from a photo, only while the AI is set up.
- **Reminders** at each time of your list: by the Android app itself (1.5.0), or through your calendar.
- **Blood results** (4.9): values typed in from a laboratory's paper, each inside, below or above that laboratory's own range.

## How to reach it

| What | Address | Taps from Today |
| --- | --- | --- |
| Take the next dose | the tile's check | 1 |
| The page | `#/supplements` | 1 (tile) or 2 (Nutrition › Vitamins) |
| Add one | `#/supplements?add=1` | 2 |
| Settings | `#/supplements?open=settings` | 2 |
| Reminders | `#/supplements?open=reminders` | 2 |
| Blood results | `#/supplements?open=labs` | 2 |

## Decisions

1. **A small ring, the doses first.** On a small phone the first checks are on the screen without scrolling.
2. **A dose has one id per supplement, day and time.** Taken on the phone and in Chrome, it stays one dose.
3. **A changed plan counts from today.** Days that are over keep the times they had, so your regularity does not change
   after the fact. Putting aside works the same way.
4. **Regularity is taken of due.** Skipped counts as due. Today, and the day you added it, count only what you answered:
   the rest of today is still to come. No streak here: a missed dose should not push anyone to double the next.
5. **The pack is worked out** from what you counted and the doses since. Undo a dose and the pill is back. *Else*: store
   the number left: two devices could take it off twice. "Running low" is one setting for all (7 days; 3, 14 or 30).
6. **EFSA's upper level is compared with your list's daily average over a week**, summed over all supplements of the same
   nutrient. *Why*: the levels are for a daily intake over a long time, so a weekly dose counts a seventh.
7. **Only what can be compared is compared**: a name that means one nutrient, with a dose in g, mg or µg (or IU for
   vitamin D, 40 IU = 1 µg). Multivitamins, tablets without a weight, and IU of vitamin A or E are not.
8. **Exact words.** For magnesium and folic acid EFSA's level is for what you add to food, so the form says "for
   supplements". For iron and manganese EFSA gives no upper level but a safe level, so it says "counts as safe". For the
   others the level includes food, which Momentum does not add here: a note can come late, never too early.
   Niacin is left out: its two forms have very different levels and names rarely say which.
9. **Under 18 there are no numbers**, only "ask a doctor or pharmacist". Creatine and protein are not suggested.
10. **A reminder does not name what you take**, in the calendar and in the app's notification. Calendars are shared, and both
    show on a locked screen. As they all say the same, a time that another one already covers gets no second one. The app's
    own (1.5.0) are quiet at a time when everything is taken or skipped; a calendar cannot know that.
11. **An exact time on a new supplement takes the place of the form's own "Morning"**, unless you chose a part yourself.
12. **The tile's check never takes the wrong dose.** It takes the latest dose whose time has come; a missed one before it
    stays missed, so one tap cannot double. A day's first dose can be taken up to 3 hours early, the next one an hour
    early and only once the one before is answered. Until 3 at night it still means the evening before. When nothing is
    ready it opens the page and says what comes next. A double tap takes one. *Else*: simply the first open dose of the
    day; at noon that logs the forgotten morning pill as taken.
13. **A dose is read the way you type it**: "1.000", "1,000" and "1 000" are a thousand, "0.025" and "0,5" are fractions,
    with up to four decimals. A text that is no number is said, never dropped in silence.
14. **The weight of a salt is not the weight of the mineral.** 50 mg of zinc gluconate hold about 7 mg of zinc, so a name
    with a salt in it (gluconate, citrate, oxide…) is not added up. A mix ("Vitamin D3 + K2", "A–Z") is not either.
15. **A dose that was taken stays on its day**, also when the supplement is put aside or gets new times later that day.
16. **Earlier days say "not logged" and "I took it"**, not "still open" and "Take": the day is over.
17. **A supplement that had ended and goes on again had nothing due in between.**
18. **A new pack is added to the count**, which goes on from when you first counted.
19. **Blood results say where a value lies, never what it means** (4.9). The range is the one on the paper, because every
    laboratory has its own; without one the app says nothing. No diagnosis, no dose, no link from a value to a supplement.
    Only from 18 and only with a known age. They are in no link, no picture and no question to the AI. The log is `labs`
    (`js/core/labs.js`: the test, the value, its unit, the range, the day), the sources are in `setup.md`.

## Sources

Read on 12 December 2026, in the documents themselves.

- **Upper levels**: EFSA, *Overview on Tolerable Upper Intake Levels*, version 11 (August 2025), tables 1–3:
  [document](https://www.efsa.europa.eu/sites/default/files/2024-05/ul-summary-report.pdf).
- **Reference intakes**: EFSA, *Dietary Reference Values for nutrients: Summary report* (2017):
  [document](https://www.efsa.europa.eu/sites/default/files/2017_09_DRVs_summary_report.pdf).

| Nutrient | Reference a day, men / women | Upper level, adults |
| --- | --- | --- |
| Vitamin A | 750 / 650 µg | 3000 µg (preformed) |
| Vitamin B6 | 1.7 / 1.6 mg | 12 mg |
| Folic acid | 330 µg folate | 1000 µg (added) |
| Vitamin D | 15 µg | 100 µg (4000 IU) |
| Vitamin E | 13 / 11 mg | 300 mg |
| Calcium | 950 mg (18–24 years: 1000) | 2500 mg |
| Magnesium | 350 / 300 mg | 250 mg (added) |
| Zinc | 9.4–16.3 / 7.5–12.7 mg | 25 mg |
| Iron | 11 / 16 mg (11 after the menopause) | 40 mg: safe level |
| Iodine | 150 µg | 600 µg |
| Selenium | 70 µg | 255 µg |
| Copper | 1.6 / 1.3 mg | 5 mg |
| Manganese | 3 mg | 8 mg: safe level |
| Molybdenum | 65 µg | 600 µg |
| B2, B5, biotin, B12, C, K, potassium, omega-3 | in `js/core/nutrients.js` | none set |

## For the code

- `js/core/supplements.js` (rules), `js/core/nutrients.js` (EFSA's numbers and the names), `js/core/supplements-settings.js`,
  `js/ui/views/supplements.js`, `js/ui/supplements-sheets.js`, `js/ui/supplements-words.js`,
  `js/ui/tiles/supplements-tile.js`, `css/supplements.css`.
- A supplement: `{ id, at, name, dose, unit, times, days, off, food, note, until, stock: { n, at, per, pack }, past }`.
  A dose: `{ id, at, sid, day, time, skipped }`. Settings: `{ lowStock, lowDays }`.
- When EFSA publishes a new version, change `NUTRIENTS` and its test together.

## Left for later

- "Taken" in the app's notification itself, without opening the page.
- Every other day, or three weeks on and one off.
- The nutrients of a multivitamin, read from its label.
- Adding what food brings.
