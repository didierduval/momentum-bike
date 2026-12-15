# Texts outside the dictionaries: check of 15 Dec 2026

The texts page covers `js/i18n/*.js` only. This file holds the check of the other German and French texts the app
shows: the Android app (`android/app/src/main/res/values-{de,fr}/strings.xml`, 30 texts each), the plans
(`config/plans.json`, 87 texts) and the food names (`tools/food-picks.txt` → `js/core/food-list.js`, 336 foods).
Search words (`js/core/search-words.js`) are never shown; the website (`tools/site/texts.mjs`) was not part of the task.

## Fixed directly (spacing only)

French puts a no-break space before `? ; : %`, so the sign never starts a line; the tests ask this of the
dictionaries. These texts had a plain space:

- Android, French: `chooser_searching` (« liste ? »), `saved_to` (« Téléchargements : »), `widget_name`
  (« Momentum : »), `health_rationale` (« Momentum ; »).
- Food names, French: Yaourt nature 0 %, Fromage blanc 0 % (quark), Fromage blanc 40 % (quark),
  Fromage blanc 3 %, Crème fraîche 30 %, Steak haché 10 %, Chocolat noir 70 % (in `tools/food-picks.txt` and
  `js/core/food-list.js` alike, since the list is made from the picks).

## Suggestions: all 31 applied

The rider took all 31 on 15 Dec 2026; they are in the files (4.16.0). The tables keep the old and the new text.

### Android app

| # | level | text | now | suggested | why |
|---|---|---|---|---|---|
| 1 | must | DE `channel_live_text` | Die Zeit und deine Werte, während eine Fahrt oder ein Workout aufzeichnet, mit Pause und Beenden. | Die Zeit und deine Werte, während eine Fahrt oder ein Workout aufgezeichnet wird, mit Pause und Beenden. | „aufzeichnet“ lacks its object; the ride is recorded: „aufgezeichnet wird“. |
| 2 | should | DE `widget_description` | Die Minuten dieser Woche gegenüber deinem Ziel, und Fahrt starten. | Deine Minuten dieser Woche im Vergleich zum Ziel, mit „Fahrt starten“. | Word for word; the button's name reads as part of the sentence. |
| 3 | should | FR `widget_description` | Les minutes de la semaine face à ton objectif, et Démarrer une sortie. | Tes minutes de la semaine par rapport à ton objectif, avec le bouton Démarrer. | Word for word; the button is called « Démarrer ». |
| 4 | could | FR `offline_text` | Momentum a besoin d’internet la première fois qu’il s’ouvre. Ensuite, il marche hors ligne. | Momentum a besoin d’une connexion internet à la première ouverture. Ensuite, il fonctionne hors ligne. | Smoother; « il marche » is spoken French. |

### Plans (`config/plans.json`)

| # | level | text | now | suggested | why |
|---|---|---|---|---|---|
| 5 | must | DE `features.sync` | Alle Geräte im Gleichstand | Alle Geräte auf demselben Stand | „Gleichstand“ is a tied score. |
| 6 | should | DE `features.plans.ready` | Fertige Trainingspläne | Vorgefertigte Trainingspläne | „fertig“ reads as finished, done. |
| 7 | should | DE `features.friends.challenges` | Öffentliche Challenges mitmachen | Bei öffentlichen Challenges mitmachen | „mitmachen“ takes „bei“. |
| 8 | should | DE `features.safety.gentle` | Sanfter Plan, Regeln unter 18 | Sanfter Plan, Regeln für unter 18-Jährige | „Regeln unter 18“ says the rules are under 18. |
| 9 | should | DE `promotions.newyear` | Neues Jahr: 30 % weniger | Neues Jahr: 30 % Rabatt | „30 % weniger“ leaves open less of what. |
| 10 | could | DE `levels.plus.line` | Mehr planen, mehr sehen | Mehr planen, mehr Überblick | „mehr sehen“ is word for word and vague. |
| 11 | could | DE `features.ride.outdoor` | Gehen, Laufen, Radfahren draußen | Draußen gehen, laufen, Rad fahren | German puts „draußen“ first. |
| 12 | could | DE `groups.care` | Immer deins | Immer dabei | The group lists what every plan includes; „Immer deins“ copies the words, not the meaning. |
| 13 | could | DE `levels.family.line` | Pro für bis zu 6 | Pro für bis zu 6 Personen | Sounds cut off. |
| 14 | could | DE `features.ride.scenic` | Fahrten mit Video | Fahrten mit Landschaftsvideo | The English says scenic. |
| 15 | should | FR `levels.family.line` | Pro pour 6 personnes | Pro jusqu’à 6 personnes | The English says up to 6. |
| 16 | should | FR `features.ride.machines` | Tapis, rameur, elliptique | Tapis de course, rameur, vélo elliptique | « Tapis » alone is a rug. |
| 17 | should | FR `features.stats.heart` | Évolution du cœur | Évolution de la fréquence cardiaque | « du cœur » sounds medical, not like heart rate. |
| 18 | should | FR `features.ride.screen` | Ton propre écran | Ton écran de sortie à ta façon | Reads as your own device's screen. |
| 19 | should | FR `features.safety.gentle` | Plan doux, règles avant 18 ans | Plan doux, règles pour les moins de 18 ans | « avant 18 ans » is not how French says it. |
| 20 | should | FR `levels.plus.line` | Planifie plus, vois plus | Plus de plans, plus de suivi | « vois plus » is word for word. |
| 21 | could | FR `groups.care` | Toujours à toi | Toujours inclus | Same as 12. |
| 22 | could | FR `features.stats.fitness` | Fitness, forme, puissance | Fitness, forme, courbe de puissance | The English says power curve. |
| 23 | could | FR `features.access` | Grand texte, couleurs lisibles | Gros caractères, couleurs contrastées | The usual French words. |
| 24 | could | FR `features.ai.meal` | Repas en photo | Repas d’après une photo | The AI reads the meal from a photo. |

### Food names (`tools/food-picks.txt` and `js/core/food-list.js`)

| # | level | food | now | suggested | why |
|---|---|---|---|---|---|
| 25 | should | DE c19646 | Frischer Weißkäse, 3 % | Quark (Fromage blanc), 3 % Fett | „Frischer Weißkäse“ is not a German word for it; it is closest to quark. |
| 26 | should | DE c25033 | Rinderschmorgericht Burgunder Art | Bœuf bourguignon (Rindfleisch in Rotwein) | Clumsy; Germans know the dish by its French name. |
| 27 | could | DE c26030 | Backfisch, paniert | Backfisch | Backfisch is breaded already. |
| 28 | should | FR c25516, c7000, c25969 | Pizza (moyenne) · Pain (moyenne), tranche · Soupe (moyenne) | Pizza (valeur moyenne) · Pain (valeur moyenne), tranche · Soupe (valeur moyenne) | « Pizza (moyenne) » reads as a medium-sized pizza. |
| 29 | could | FR b45125 | Quenelle de pain (Knödel) | Boulette de pain (Knödel) | A quenelle is another French dish. |
| 30 | could | FR b40720 | Goulasch de bœuf | Goulash de bœuf | The usual French spelling. |
| 31 | could | FR b38112 | Pain bis au seigle, tranche | Pain de seigle et froment, tranche | « Pain bis » is little known; this says what it is. |

The rest reads well: the German and French food names are good, and so are most plan and Android texts.
