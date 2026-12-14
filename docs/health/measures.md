# Body measurements and body fat (4.7)

## What it does

Write down what a tape measure says: waist, chest, upper arm and, if you like, hips, thigh, calf and neck. One of them is
enough. Momentum then shows:

- your body fat, estimated from your waist, weight, height and age: "about 24 %", what that means, how many kilograms of fat
  it is, how far off the number may be, and what changed in the last 90 days;
- what your BMI alone cannot say, in one sentence;
- your waist beside your height (until 4.6 on the Weight page);
- every place with its latest value and its change, one of them in a graph;
- every measuring in a list, with the waists you typed in a weigh-in.

**Where the data is kept:** on this phone, and in your own cloud copy when you are signed in. Nothing goes to Health Connect, and
no link you share contains a measurement.

Momentum is not a medical device. The estimate is a good look at a trend, not a scan.

## How to get there

| What | How | Taps |
|---|---|---|
| Measure | Today › **+** on the Measurements tile, type, Save | 2 |
| Open the page | Body tab › Measurements, or the row on the Weight page, or the tile on Today | 2 (or 1) |
| Change or delete a measuring | Measurements › tap it in the list | 1 |
| See a place in the graph | Measurements › tap its line | 1 |
| Why the number is what it is | Measurements › Where this comes from | 1 |

The tile shows as soon as something was measured, a waist in a weigh-in too. Addresses: `#/measures`, `#/measures?add=1` (the
sheet).

## How body fat is worked out

Kilograms of fat, with the age in years, the height and the waist in cm and the weight in kg:

| | start | age | height | weight | waist | typical error |
|---|---|---|---|---|---|---|
| men | −18.592 | −0.009 | −0.080 | +0.226 | +0.387 | 2.60 kg |
| women | +11.817 | +0.041 | −0.199 | +0.610 | +0.044 | 2.44 kg |

The share is fat ÷ weight. "Give or take" is the error ÷ weight, in whole points: for about 2 out of 3 people a scan lands
within it.

Made-up people to check it against (the tests do):

| | Fat | Share | Give or take |
|---|---|---|---|
| man, 40, 178 cm, 78 kg, waist 88 | 18.5 kg | 23.7 % | 3 |
| the same with waist 82 | 16.2 kg | 20.7 % | 3 |
| man, 25, 180 cm, 90 kg, waist 84 (BMI 27.8) | 19.6 kg | 21.8 % | 3 |
| man, 50, 175 cm, 95 kg, waist 108 | 30.2 kg | 31.8 % | 3 |
| woman, 38, 166 cm, 62 kg, waist 74 | 21.4 kg | 34.5 % | 4 |
| woman, 55, 162 cm, 80 kg, waist 95 | 34.8 kg | 43.5 % | 3 |

Its words, from the whole number on the page:

| | low | healthy range | raised | high |
|---|---|---|---|---|
| men | under 12 % | 12 to 24 % | 25 to 29 % | 30 % and more |
| women | under 25 % | 25 to 35 % | 36 to 41 % | 42 % and more |

## Decisions

1. **Chest, arm and thigh do not change the number, and the page says so.** They show where you change. The same study has an
   equation that adds arm, calf and thigh, and it is hardly better (error 2.57 instead of 2.60 kg for men, 2.40 instead of
   2.44 for women). *Also possible:* take that one whenever all are there. Then the number would jump from one day to the next
   because you measured more, not because your body changed.
2. **For women the waist moves the number only a little**: 1 cm less is 0.04 kg of fat, while 1 kg less weight is 0.6 kg. That
   is how the equation is. The page says which of the two counts most.
3. **The share comes from the kilograms.** The study also has equations for the share itself, but prints them with two
   decimals only: for a tall person that is up to a point of rounding.
4. **The waist is measured halfway between the lowest rib and the hip bone**, as before. The study measures at the top of the
   hip bone. For men the two are within about a centimetre (half a point); for women the waist hardly counts. *Also possible:* a
   second waist for the estimate. Nobody measures two waists.
5. **The estimate is never stored.** It is worked out from the waist, the weigh-ins and the profile each time, so a corrected
   height or date of birth corrects every number, the old ones too.
6. **Each waist takes the weigh-in nearest to it, up to 30 days away.** Only the newest waist may take the current weight when
   there is none, and the page says which weight it used. The weight Momentum starts with (75 kg) is nobody's, so it does not
   count.
7. **A change needs two estimates at least 14 days apart** within 90 days. From one day to the next the tape moves more than the
   body does. It also needs two different weigh-ins, the newer one near the newest waist: with one weight for both, every
   kilogram of fat less would be shown as a kilogram of "everything else" more.
8. **The limits of the words come from the same kind of scan as the equation**, so the number and its word fit together. *Also
   possible:* the limits of other tables or of a bathroom scale. They were made with other methods, which read differently.
9. **The bar shows all three limits**, as the BMI bar does. "Low" has the amber of "raised" and one more line: if you lost weight
   without wanting to, talk to a doctor.
10. **BMI and body fat in one sentence**, only where there is something to say, and only with an estimate of the last 90 days: a
    high BMI with healthy body fat (muscle weighs too), a healthy BMI with raised body fat (BMI only knows weight and height),
    both healthy, both raised. With a low BMI or low body fat there is no sentence. It never asks anybody to lose weight. *Also
    possible:* "here your waist says more" for the second one. But a woman can have raised body fat with a waist that is fine, and
    the waist's own card says so right below.
11. **Numbers that do not fit together give no estimate.** Under 3 % or over 65 % the waist, the weight or the height is most
    likely wrong. The page names the three it used.
12. **Under 18 there is no body fat at all**, only the sentence why. The equation is made for adults. Everything else on the page
    works, and a waist from before the 18th birthday gives no estimate later either. The search finds the page by "waist" and
    "tape measure" at any age, by "body fat" only for adults.
13. **Waists live in two logs and are read as one** (`waistsOf()` in `js/core/measures.js`): those of the weigh-ins stay in the
    weight log, new ones are in `measures`. Nothing was moved or copied, so an older Momentum on another device keeps its
    waists. A waist of a weigh-in is changed in the weigh-in sheet.
14. **The graph opens with the shortest time that holds two values**, so that the first thing to see is a line and not a dot.
15. **In inches a value you do not touch keeps its millimetres.** One decimal of an inch is 2.5 mm: saved again and again it
    would wander.

## Where the numbers come from

| What | Source |
|---|---|
| The equations, their error, the people (7,531 men, 6,534 women, from 18 years, whole-body DXA scans, checked in a second half of them) | Lee DH, Keum N, Hu FB and others. "Development and validation of anthropometric prediction equations for lean body mass, fat mass and percent fat in adults using NHANES 1999–2006". British Journal of Nutrition 2017;118:858–866, Table 2, fat mass, equation 2. Read on 14 December 2026 |
| Where "raised" and "high" begin: 25 % and 30 % for men, 36 % and 42 % for women | Potter AW and others, Journal of Clinical Endocrinology and Metabolism 2025 ([PubMed 38747476](https://pubmed.ncbi.nlm.nih.gov/38747476/)) |
| Where the healthy range begins: 12 % and 25 %, what people with a BMI of 18.5 have in the same scans | Heo M and others, American Journal of Clinical Nutrition 2012;95:594–602 ([PubMed 22301924](https://pubmed.ncbi.nlm.nih.gov/22301924/)) |
| Waist-to-height bands: under 0.5, 0.5 to 0.59, 0.6 and more | NICE 2022, as on the Weight page since 3.11 |

The people of the study are from the United States, measured from 1999 to 2006. The equation is the one for the paper's
reference group; Momentum does not ask for anybody's origin.

**Not used:** the US Navy method (neck and waist; it reads several points lower than a scan), formulas from BMI alone (they know
nothing a BMI does not), and the body fat of a bathroom scale (for one common kind of scale the maker's formula is almost only
BMI and age).

Our own choices, not from a source: 30 days for the weight, 14 and 90 days for a change, 3 and 65 % as the ends, and "every 2
to 4 weeks is enough".

## Not checked yet

- No real person has compared the number with a scan. On paper it is right for 2 out of 3 within "give or take".
- People with a lot of muscle: how well the estimate fits them nobody has looked at here. The study is of people in general.

## Left for later

- The body fat and weight of a Bluetooth scale, beside this estimate and named as the scale's.
- A reminder to measure, and a goal for the waist.
- Left and right arm apart; skinfolds; photos.
