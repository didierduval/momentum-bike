# Height and growth (4.0)

## What it does

Write down how tall your children are, and your own height if you like. Momentum then shows:

- the latest height, how much it changed since the last time and over a year;
- a growth chart from 2 to 20 years: the curves show how children of the same age and sex grow, the dots are yours;
- in plain words where a height stands: "Taller than about 62 of 100 boys of this age";
- every height in a list, and one line per year of age;
- if you ask for it, a rough idea of the adult height from the heights of both parents;
- a reminder every 3 months: from the Android app itself, or in your calendar.

A rider who is still growing (under 20) gets the same page for themself, first in the row, plus their BMI among 100 of
their age when there is a weigh-in from about the same time. An adult gets a simple list without curves.

**Where the data is kept:** on this phone, and in your own cloud copy when you are signed in. No link you share contains a
height, a name or a date of birth. In the Android app your own heights, nobody else's, also go to Health Connect once you
allow it (4.3). The page says so too.

Momentum is not a medical device. It never names a condition; it only says when a measurement is worth showing to a doctor.

## How to get there

| What | How | Taps |
|---|---|---|
| Add a height | Today › **+** on the Height tile, type, Save | 2 |
| Open the page | Body tab › Height (or the Height tile on Today) | 2 (or 1) |
| Add a person | Height page › Someone else | 1, then their name and date of birth |
| Change or delete a height | Height page › tap it in the list | 1 |
| Read a point of the chart | tap it, or the arrows under the chart | 1 |
| Adult height, estimated | Height page › the row near the end | 1, then both parents' heights |
| Reminder | Height page › Remind me every 3 months | 1, then in the app its switch; in Chrome Google Calendar or a calendar file |
| Remove a person | Height page › their row at the end › Remove this person | 2 (Undo follows) |

The tile shows when you are under 21, or as soon as there is a person or a height. Addresses: `#/height`,
`#/height?add=1` (the add sheet), `?open=person`, `?open=reminder`.

## Decisions

1. **The curves are the American CDC 2000 charts.** One table covers 2 to 20 years, it is in the public domain, and the CDC
   publishes the finished curves, so a test can check our maths against them.
   *Also possible:* WHO 2007. It covers only 5 to 19 years, is rebuilt from the same American children of 1977, and WHO's
   terms are non-commercial. Switzerland recommends new national curves since June 2026, and France has had its own since
   2018; I did not find them as free tables. **A doctor's chart may therefore put the same child a few lines higher or lower.**
2. **The lines are 3, 10, 25, 50, 75, 90 and 97**, as on most European charts. *Also possible:* 5 to 95, the American habit.
3. **"Of 100" instead of "percentile".** The number never says 0 or 100: it stays between 1 and 99.
4. **The doctor line is rare and calm.** It shows for a height beyond about 1 of 100 at either end, or when the heights
   crossed two lines of the chart within 9 months to 3 years. It says that crossing is common around puberty.
   *Also possible:* warn outside 3 to 97. That would worry 6 healthy children in 100.
5. **Speed in cm a year needs at least about half a year between two heights.** Over a shorter time the error of measuring is
   larger than the growth. When there is a change over a whole year, only that one is shown: it already is the speed.
6. **An odd value is asked back once** ("Really 3.8 in less?"), then saved if you say yes. Your own first height is compared
   with the one in your profile, because a child's height is easily logged as your own. Only a day to come is refused.
7. **Adult height from the parents is off until you ask.** It is shown as a range of 17 cm, never as one number.
8. **BMI of a growing rider is information only**, without a class such as "overweight". It needs a weight and a height less
   than half a year apart.
9. **Feet and inches keep a tenth of an inch.** Whole inches would hide months of growth. Everything is stored in cm.
10. **The calendar event has no name in it**, because a calendar is another service. The app's own notification has none
    either: a lock screen is read by others.
11. **A complete date of birth is needed for the curves.** If your profile only has a year, the page asks for the day and does
    not make one up.
12. **Removing a person removes their heights too**, with Undo. Their name should not stay behind.
13. **Your own newest height also becomes the height in your profile** (used for BMI and calories). The height your profile
    had before the first one is kept: delete your heights, take one back with Undo or give it to your child, and it returns.
    A height you set in Settings after that stays. A child's height never touches your profile.
14. **An adult rider comes after the family in the row**, and sees no curves, no years table and no reminder.
15. **The adult note says "after 40"**, not "since 25" as first planned: that is what the source says.
16. **At most 20 people**, besides you. The next one is refused with a reason, so nobody is dropped without a word.
17. **The app's own reminder skips a time when everyone who is growing was measured in the 30 days before it** (4.2), and
    comes back 3 months later. Grown-ups are not waited for. When nobody grows any more, it stays silent.
    *Also possible:* count 3 months from the last height. With two children measured on different days the reminder would
    wander, and the first day you chose would mean nothing.
18. **The next reminder is worked out when Momentum opens** (4.2). If you do not open it for 3 months after one has come, the
    next does not come either. The calendar has no such limit.
19. **Only your own height goes to Health Connect** (4.3), because it holds one person's data. Give one to your child
    afterwards and it leaves Health Connect again.
20. **A height from another app is taken only when Momentum knows none, or while you are growing** (under 20) and it is newer
    and at least half a centimetre different. Why: other apps mostly share a height typed in once, often rounded, and your
    BMI and calories depend on it. *Also possible:* the newest always wins. Deleted here, it does not come back.

## Where the numbers come from

| What | Source |
|---|---|
| Growth curves, height and BMI for age, the formula (L, M, S), the half-month steps | [CDC growth chart data files](https://www.cdc.gov/growthcharts/cdc-data-files.htm): [height](https://www.cdc.gov/growthcharts/data/zscore/statage.csv), [BMI](https://www.cdc.gov/growthcharts/data/zscore/bmiagerev.csv). Read on 12 December 2026 |
| Public domain, with the source named | [CDC: use of agency materials](https://www.cdc.gov/other/agencymaterials.html) |
| WHO 2007 covers 5 to 19 years and rebuilds the 1977 data | [WHO growth reference](https://www.who.int/tools/growth-reference-data-for5to19-years), [WHO terms](https://www.who.int/about/policies/publishing/copyright) |
| New Swiss curves from June 2026 | [pédiatrie suisse, press release](https://cdn.paediatrieschweiz.ch/production/uploads/2026/06/Medienmitteilung-Wachstumskurven_fr.pdf) (search summary only) |
| French curves of 2018 | [Inserm](https://presse.inserm.fr/en/?p=58113) (search summary only) |
| Adult height from the parents: the middle of both, 13 cm added to the mother's for a boy or taken from the father's for a girl, ± 8.5 cm | [MSD Manual](https://www.msdmanuals.com/medical-calculators/heightpotential.htm) (the American Academy of Pediatrics gives ± 10 cm: [page](https://eqipp.aap.org/courses/growth2/mn/clinical-guide/popups/mid-parental-height)) |
| About 6 cm a year between 2 years and puberty; girls' spurt about 2 years earlier | [KidsHealth](https://kidshealth.org/en/parents/childs-growth.html) |
| About 1 cm lost every 10 years after 40 | [MedlinePlus](https://medlineplus.gov/ency/article/003998.htm) |
| You are about 1 cm shorter in the evening, so measure at the same time of day | [PubMed 21276038](https://pubmed.ncbi.nlm.nih.gov/21276038/), [Archives of Disease in Childhood](https://adc.bmj.com/content/78/4/395.8) (search summaries only) |

Our own choices, not from a source: what counts as an odd value, the half year for speed and BMI, the doctor line's limits,
and 3 months between two measurements.

The table in the app (`js/core/growth-tables.js`, 11 KB) is a shortened copy of the CDC files. The largest difference from
the CDC's printed curves is 0.002 cm for height and 0.003 for BMI.

## Left for later

- Swiss, French, German or WHO curves to choose from, if their tables are free to use.
- Curves from birth to 2 years (length lying down, head size). Heights before 2 are kept and listed, without curves.
- A BMI for family members: the weight log is the rider's own.
- Sharing a growth chart as a picture or a PDF for the doctor.
