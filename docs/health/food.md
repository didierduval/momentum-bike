# Food and calories (4.0)

## 1. What it does

You log what you eat; Momentum shows the day's calories against your goal, with protein, carbs and fat.

- **The day page**: what you ate, what is left, the three macros, then Breakfast, Lunch, Dinner and Snacks. Each meal has
  its sum, its foods and a "+". Tap a food to change its amount, meal or time, or to delete it (with Undo). Tap a meal's
  sum for its nutrients. An empty meal offers the last one in one tap ("Yesterday again, 336 kcal"), here and
  at the top of the add sheet (4.17).
- **Add food**: what you eat often comes first. Type to search your own foods, the foods you logged before and 336
  everyday foods that are in the app. The "+" adds the usual amount at once; a tap on the name lets you set it.
- **Packaged food**: by its barcode, or with "Search packaged food" (Open Food Facts). Chrome on Android reads the barcode with
  the camera, the Android app (1.5.0) with Google's scanner; elsewhere you type the number.
- **Quick calories**: only a number, for when that is all you know.
- **My foods**: foods you create, and whole meals kept as one food.
- **Photo or words** and **Read a label**: only once AI is set up. You see the guess and can change it before it is saved.
- **The goal**: worked out for you, or a number of your own.
- **Looking back**: the last 7 days, and one row with your average of the last 4 weeks and, beside it, how your weight
  moved in those weeks (4.21); a tap on the row opens the weight page.

## 2. How to reach it

| To do this | Taps |
| --- | --- |
| Open the food page | Today › the Food tile: **1** (from anywhere: Nutrition: **1**) |
| Add a food you eat often | Today › the tile's "+" › "+" on the food: **2** |
| Repeat yesterday's breakfast | Nutrition › "Yesterday again", or Today › the tile's "+" › "Yesterday again": **2** |
| Scan or type a barcode | Today › "+" › the barcode button: **2** |
| Change the goal | Nutrition › the goal (or the target at the top): **2** |

Addresses: `#/food`, `#/food?add=1`, `#/food?add=1&meal=lunch`.

## 3. Decisions

**The goal**

1. **Goal = rest × everyday life, less or more for your weight goal, plus the day's workouts**, rounded to 10 kcal.
   Why: it uses what the weight page already knows, and a training day gives more to eat. Both last parts have a switch.
   *Also possible:* one activity factor that includes training; it would count the workouts Momentum measures twice.
2. **A gentle deficit only**: at most 1 % of body weight a week (the weight page's safe pace) and at most 750 kcal a day;
   a surplus of at most 500. The goal sheet says so when it takes less off than your weight goal asks.
3. **Nothing is taken off when the goal weight is under a healthy weight** (BMI 18.5) or when its date has passed. A goal
   that was passed is reached: at 70 kg with a goal of 72, nothing is added to gain the 2 kg back.
4. **Never under 1,200 kcal (women) or 1,500 (men, and when the sex is not given)**, also for a number of your own.
   Workouts come on top of that floor. *Also possible:* a warning only; a limit is safer.
5. **Your own number gets no workouts added.** Why: you chose a number, so it stays that number.
6. **Under 18 there is no calorie goal**, not worked out and not a number of one's own: no ring to fill, no "left", no
   aims for protein, carbs and fat; the page still adds up what was eaten and says why. No AI either. Why: the formula for
   rest is made for adults and asks too little of a body that grows (about 1,560 kcal for a 14-year-old who mostly sits),
   and a target to stay under is the last thing a teenager needs. *Also possible:* a formula for children with a growth
   allowance; it would still turn every meal into a number to hit. The weight page's energy card follows the same rule.
   With only a year of birth, the year someone turns 18 still counts as under 18, and a line offers to give the date.
7. **No age or no height, no goal**: the page still counts, and the goal sheet asks for exactly what is missing. Nothing is
   guessed: the 175 cm the app starts with count only once you have typed or saved them.
8. **Protein 1.4 g per kg, 1.6 while losing weight; fat 30 % of the energy; carbs the rest.** All editable.
   Protein counts body weight up to a BMI of 30 and stops at 35 % of the energy, so the target stays reachable.
9. **Calories over the goal are said plainly** ("171 kcal over"), never in red and without a comment.
9a. **A number from your log, offered and never set by itself** (4.21.0, `logGoal()` in `js/core/food-log-goal.js`). What
   you ate and how your weight moved in the same 4 weeks say what your body really used; the formula only estimates it
   (real needs differ by 10 % or more). When there is such a number, a small card stands in the goal sheet directly under
   "Worked out / My number / No goal": "Your log suggests about 2100 kcal a day.", a small line "From 24 days of food and
   10 days with a weigh-in in the last 4 weeks. Your workouts are in it.", and one button, **Use it**. The tap makes it
   your own number (decision 5) and nothing else; the card then reads "Set from your log: 2100 kcal a day." with **Undo**,
   which writes back exactly the goal and the choice you had. Typing another number, picking another way or closing the
   sheet ends that state. Nothing is ever written without the tap: no toast, no reminder, no card anywhere else.
   The card needs the rides and workouts, since the number counts them: while the sheet does not know them (the page
   has not read them yet, or cannot), it shows no card, and opened by its link (the search's "Calorie goal") it waits
   for them. "Use it" asks the rule once more and takes the number only if the log still gives it.
   The rule, in this order; any step that fails means no card at all:
   1. *As you have it.* An adult (decision 6), the goal not switched off (decision 29), and the setup noted no health
      condition (`settings.health.setup.gentle`).
   2. *The formula's own answer* must exist, whatever is chosen in the sheet: an age, a height and a weight (decision 7).
      Its base (decision 1 without the day's workouts, floored), its weight-goal part and its floor are taken from it.
   3. *Not under a healthy weight* for the height (the weight page's lowest healthy weight: BMI 18.5, to 0.1 kg).
   4. *Food*: the days with food among the 28 days before today (today is not over). A day under half of the middle
      day (the median; of an even count, the mean of the two middle ones) was most likely not logged to its end: at
      least **20 days** must be left without those. Two means are kept: of the days logged to their end, and of every
      day with food as it stands (step 8).
   5. *Weigh-ins*: those of the same 28 days (today's is not one of them), one a day (the first of that day), through
      the weight page's own line (`weightPace()`). At least **8 days with a weigh-in**, at least **21 days** from the
      first to the last (that line's whole days: 20 days and a half count as 21).
   6. *What went into the weight a day* = the weight's change a day × 7,700 kcal per kg. *An average day's workouts* =
      the counted workouts of the same 28 days / 28 (decision 1's rule: no demo rides, nothing for an activity added
      by hand).
   7. *The formula's day* = its base + that average. *The goal in use* = your own number; else the formula's base,
      plus the average day's workouts when they are added.
   8. *What the log asks for* = what was eaten − what went into the weight + the weight-goal part exactly as the
      formula takes it (its switch, the safe pace, the 750 / 500 kcal limits, decisions 2 and 3). The workouts are in
      it. Nobody can tell a day not logged to its end from a day with little food (a fast day, a day in bed), so there
      are two answers, one from each mean of step 4, and the one that asks for the **smaller change** from the goal
      in use counts. With the goal in use between the two: nothing to say.
   9. *Two weeks earlier.* The same sum is made for the 28 days that ended 14 days before today, when they have enough
      food and weigh-ins (steps 4 and 5), and brought to today's workouts. It must have asked for the same side, at
      least **100 kcal** from the goal in use. A new scale, a weigh-in at another time of day and water that comes and
      goes (with the monthly cycle too) bend the weight's line for some weeks and then no more; a real difference stays.
   10. *Too far to believe*: more than **30 %** under or over the formula's day means the log misses food or the
       weight moved by water. The app stays silent.
   11. *The band*: the number is held to **15 %** around the formula's day.
   12. *Rounded to 50 kcal*, towards the inside when the rounding would leave the band.
   13. *Never under the floor* (decision 4) *with the average day's workouts on top* (rounded up to 50), as the
       formula's own day never is, *and never over 6,000 kcal*, the most a number of one's own can be (the two cases
       in which the band or this floor can be left: a formula's day above 7,059 kcal, or more than 4,500 kcal of
       workouts a day on average; nobody has either).
   14. *The words.* Less than 50 kcal from what the log asks for: "Your log suggests about 2100 kcal a day." Else the log
       asks for less, or for more, than the rule gives: "Your log suggests less. A careful step: 1900 kcal a day." (or
       "more"). "Less" is only said for a step down from the goal in use, "more" only for a step up: a number on the
       other side of the goal in use is never shown.
   15. *Already there*: less than **200 kcal** from the goal in use is nothing to say; the sum is not surer than that.
   16. The answer: the number, its words, and what it was made of (days of food, days with a weigh-in).
   Why your own number: nothing new is stored, so a device not yet updated keeps it, a day's goal still has one rule
   everywhere (`dayGoal()`), and you see the number and can change it. A number of one's own is the whole day, the same
   every day, with no workouts added: that is why the sum keeps the workouts in and the small line says so.
   Why so careful: with a full log the sum is about three times as close as the formula, but a log that misses food
   always reads low, and a scale's line bends for reasons that are not fat. The rule was tried on many thousand made-up
   months before the release, and steps 8, 9, 13, 14 and the 200 kcal of step 15 came from that. What the look two
   weeks back (step 9) does, and what it does not: after a new scale that shows 1 kg more, the card was 300 kcal or more
   too low in 44 of 100 months without it. With 6 weeks of logs and the change in the last two weeks it is under 2 of
   100; with the change about three weeks back it is about 15 of 100, because the change then lies in both sums; and in
   the first 5 weeks of logging, when there is no earlier sum to ask, it is still about a third. What stays: somebody
   who logs only a part of their food, the same way every day, is offered a number in their own way of logging (it
   fits the log it is compared with, and is too low once they log everything): with a fifth missing about 360 kcal a
   day low, 1 card in 20 more than 600. And a body that gains weight for weeks without it being fat (water that stays,
   muscle, a pregnancy) reads as eating too much: a card in 7 of 10 months while it lasts, about 320 kcal low in the
   middle, 300 or more low in 4 of 10 months. Neither goes
   further than the band and the floor, and nothing is written without the tap, so it stays an offer.
   *Also possible:* a new setting "everyday need from the log" with each day's workouts on top; a device still on an
   older version would drop it without a word, and the stored number would go stale as the weight changes.

**Logging**

10. **"+" adds the usual amount, the name opens it.** Why: most meals repeat. Undo is always there.
11. **The sheet stays open after a food** and its button says the meal's sum ("Done · Lunch 818 kcal"), because a meal is
    often several foods.
12. **One sheet at a time, and Back returns to the one before**, with your search as you left it. This is how the app's
    sheets work; the food sheets open the one they came from again, and so does a question asked in another page's sheet
    (the goal that still needs your height or date of birth).
13. **The meal follows the clock**: breakfast 4:00–10:30, lunch 11–15, dinner 18–23, else a snack. A food added to another
    meal or day gets that meal's usual hour, never later than now. Both can be changed.
14. **A copied meal** comes from the last 7 days (the row names the day), keeps its times, and is never later than now.
15. **While a fast runs**, adding food shows one line, "You are fasting. End the fast now?", and never blocks. 4.17: once
    something above 5 kcal was eaten more than an hour after the fast began (a copied meal too), the line names the first of it,
    "Food at 23:30. Did your fast end then?", and ends the fast at that time; it then also stands at the top of today's page.
    For another meal of the sheet it names that meal's time. The day is there only when it was longer ago than a day. A timer
    over 36 hours old was forgotten: the fasting page then asks when you ate.
16. **Grams, millilitres and kcal for everyone**, also with imperial units: food labels here use them.
    The list of what you eat often does not move while the sheet is open, so a second "+" adds what you see.

**Where the numbers come from**

17. **336 foods in the app, from two official tables** (French CIQUAL and German BLS). Both may be reused when they are
    named. They work without a network and load only when you add food. *Also possible:* a USA table; its foods and names
    fit less well here.
18. **Usual portions are ours** (an apple is about 180 g): the tables only have 100 g. Four Portuguese dishes are worked out
    from ingredients of the two tables with recipe shares we assumed; they say "est.".
19. **Packaged food is searched only when you ask**, not on every letter, because Open Food Facts forbids that. Momentum asks
    at most 12 products and 8 searches a minute (allowed: 15 and 10).
20. **Only the barcode or the words you typed leave the phone**: no cookie, no name of you or of the app. Open Food Facts
    likes apps to name themselves in a header; a web page cannot set it, and an address with the app's name was left out.
    *In the Android app* Google's scanner reads the barcode, on the phone: Google gets neither the picture nor the number.
    But its library sends Google technical data, to find faults and to count use: the phone's maker, model and Android
    version, Momentum's name and version, an id for this installation, how long reading took, the scanner's settings, the
    size (not the content) of what went in and came out, and error codes. It goes encrypted, and Google says it passes it
    to nobody (sources: Google's scanner). The sheet says so in small print, as Google's terms ask. Zooming by itself is
    left off: it would send more. *Else*: a reader of our own, with the camera permission and a bigger app.
21. **Products already looked up stay on the phone** (300 products, 40 searches) and work offline. They are not synced.
22. **A barcode looks in your own foods first**, then in kept products, then online; unknown ones open "New food" with the
    barcode filled in. A 12-digit American barcode is the 13-digit one with a zero in front, so both find the same product.
23. **A nutrient nobody gave stays unknown**, not 0, and the page says when a sum may be a little low. A meal kept as one
    food only has a nutrient when it is known for at least 90 % of the meal's calories.
24. **An AI guess is never saved by itself**, and it keeps the source "an AI's guess".

**Looking back**

25. **The line in the 7 days is your goal without workouts**; a bar has its full colour within 10 % of that day's own goal.
    Earlier days use today's goal settings: the app does not keep old goals.
26. **The average uses only days with food** among the 28 before today (4.21: the last 4 weeks; it was 30 days), and not
    today, which is not over. A day without food was most likely not logged. The row says on how many days it stands:
    "Over 23 days logged in the last 4 weeks."
26a. **The weight beside the average** (4.21, D86): the same row adds "weight −0.4 kg a week", the very pace the weight
    page shows. Two facts about the same weeks and no advice: what they mean together is yours to see. The weight part
    shows only when all five hold. (1) There is an average. (2) The profile is an adult's: under 18 the card never puts
    weight beside food. (3) The calorie goal is not switched off: who wants no goal, and whom the setup gave none, gets
    the average alone. (4) At least 14 days lie between the first and the last weigh-in of the pace: a pace of fewer
    days is too unsure to stand beside food (the weight page shows its own from 7 days on). (5) The latest weigh-in is
    at most 7 days old, so that both facts are about the same weeks (the weight page keeps a pace for 21 days). Without
    an average the row only says "See your weight trend"; it always leads to the weight page. A pace that rounds to
    zero reads "0.0 kg a week", as on the weight page. *Also possible:* a word such as "steady"; it would be the app's
    opinion.

**Your other health apps**

27. **Each food goes to Health Connect by itself** (4.3, the Android app 1.6.0, once you allow it), with its name, its meal,
    the calories and the nutrients; changed or deleted here, it changes there. A nutrient nobody gave stays unknown there
    too, and salt goes as sodium (salt ÷ 2.5). *Also possible:* one record per meal; a food changed later would then
    mean working the meal out again.
28. **Nothing that other apps log comes into Momentum.** Why: the same lunch logged in two apps would count twice, and nothing
    in the data says that it is the same one.

**Without a goal**

29. **No goal is a choice too** (4.9, `settings.health.food.goalOff`): the third choice in the goal sheet, and what a plan of the
    setup sets when it is switched off there, or for who is pregnant or has or had an eating disorder (`setup.md`). The page
    then adds up what is eaten, with no ring to fill and no "left".

## 4. Sources

| What | Source |
| --- | --- |
| Foods | CIQUAL 2025, ANSES, CC BY 4.0, [doi 10.5281/zenodo.17550133](https://zenodo.org/records/17550133) |
| Foods | Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0, CC BY 4.0, DOI 10.25826/Data20251217-134202-0, [blsdb.de](https://www.blsdb.de/download) |
| Packaged food and its limits | [Open Food Facts API](https://openfoodfacts.github.io/openfoodfacts-server/api/), data under the ODbL |
| Google's scanner: what it sends | [ML Kit data disclosure](https://developers.google.com/ml-kit/android-data-disclosure), [terms](https://developers.google.com/ml-kit/terms) and [code scanner](https://developers.google.com/ml-kit/vision/barcode-scanning/code-scanner), read on 13 December 2026 |
| Salt = sodium × 2.5 | Regulation (EU) No 1169/2011, [annex I, point 11](https://www.legislation.gov.uk/eur/2011/1169/annex/I) (the copy on the United Kingdom's site), read on 13 December 2026 |
| Energy at rest, everyday life, safe pace | the weight page (`js/core/weight.js`): Mifflin–St Jeor |
| 500–750 kcal a day less; 1,200–1,500 kcal for women, 1,500–1,800 for men | [AHA/ACC/TOS guideline, table 4](https://pmc.ncbi.nlm.nih.gov/articles/PMC5819889/) |
| Protein 1.4–2 g per kg for people who train | [ISSN position stand](https://pubmed.ncbi.nlm.nih.gov/28642676/) |
| Carbs 45–60 %, fat 20–35 % of the energy, fibre 25 g a day | [EFSA 2010](https://www.efsa.europa.eu/en/press/news/nda100326) |
| Salt under 5 g a day | [WHO, healthy diet](https://www.who.int/news-room/fact-sheets/detail/healthy-diet) |

**Our own choices, without a source:** protein 1.6 g per kg while losing weight (inside the ISSN range), no goal
under 18, the surplus of at most 500 kcal, the usual portions, the recipe shares and the hours of the meals. The fat choice
of 40 % is above EFSA's range; it is there for people who eat that way on purpose.

## 5. For developers

- Data: `ctx.health.food` (entries) and `ctx.health.myfoods` (own foods, new field `parts`); settings `health.food`;
  kv `foodfacts` (products looked up, this device only).
- Pure: `js/core/food.js` (entries, amounts, meals), `food-goal.js`, `food-search.js`, `food-off.js`, `food-list.js`.
- Screens: `js/ui/views/food.js` (page), `food-sheets.js` (add, amount, quick, meal, day), `food-mine.js`, `food-scan.js`,
  `food-ai.js`, `food-goal-sheet.js`, `food-words.js` (shared words and rows), `food-online.js` (the only network door).
- 4.21, the last row of "Last 7 days": the rule is `lookBack()` in `js/core/food-back.js` (pure), the page draws it with
  `backWords()` and `backRow()`; its tests are in `tests/f-back-4-21-0.test.mjs`.
- `food-list.js` is made by `tools/make-food-list.mjs` from `tools/food-picks.txt`; do not edit it by hand.
- `js/native/health-logs.js` sends the foods to Health Connect (the Android app).
- Tests: `tests/food-4-0.test.mjs`; Health Connect's in `tests/app-release-4-3-0.test.mjs`.
- 4.21.0, a number from the log (decision 9a): pure `js/core/food-log-goal.js`, its card in `food-goal-sheet.js`; tests
  `tests/f-log-goal-4-21-0.test.mjs` (the rule, step by step) and `tests/f-log-goal-sheet-4-21-0.test.mjs` (the card).

## 6. Checked, and not checked

Checked in the browser with made-up food: the whole flow at 320×648 in English, the page and main sheets in French and
German; dark, and light at 360×780; empty log, no age, under 18; a failed connection (simulated); a real Open Food Facts
search and barcode.

Checked on a Pixel in Chrome, with made-up data: the page, adding food by search and by hand, a real Open Food Facts search, the
keyboard, Back, a meal estimate by a stand-in for the AI, and both photo buttons as far as the camera and the photo chooser.

Checked for 4.1 in the browser, on a page that stood in for the app 1.5.0: the barcode sheet with a barcode read, gone back,
still fetching the scanner, not working, a wrong number and an unknown product; both photo buttons.

Checked for 4.21.0 in the browser at 320×648 with made-up logs, in English, French and German, dark and light: the card
of decision 9a with each of its three sentences, "Use it" and Undo from "Worked out" and from "My number", a number typed
over, and no card in "No goal", under 18, without a height, with a condition noted by the setup and with 19 days of food.
Not on a phone.

**Not checked:** a barcode in front of the live camera or Google's scanner, a real photo, real AI answers, and the
sheet in app 1.5.0 on a phone. (The rider looked at 4.0 in the Android app, then 1.4.0, on 13 December: good.)

## 7. Left for later

- Keeping each day's goal, so that earlier days do not change with your settings.
- More foods: add a line to `tools/food-picks.txt` and run the tool.
- Other nutrients (iron, calcium, alcohol).
