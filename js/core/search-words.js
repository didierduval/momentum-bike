// The words people use for the app's things (4.6, ARCHITECTURE §10 D69): "dark mode" for Theme, "BMI" for Weight, "abs" for
// Core. They are searched, never shown, so they are no copy: English, French and German stand side by side, each a list
// with commas. The index adds the name on the screen itself, in the rider's language and in English; the French and German
// lists of places, body areas and equipment begin with theirs, for who types it while the app speaks another language. An
// id without an entry is found by its name alone. Pure data and one reader.
//
// To add words: the id's line, in the three languages; plurals, capitals and accents don't matter (js/core/search.js).

const LANGS = Object.freeze(['en', 'fr', 'de']);

/** @typedef {Readonly<Record<string, readonly [string, string, string]>>} WordTable  id → [English, French, German] */

/** The places of js/core/feature-map.js. @type {WordTable} */
export const FEATURE_WORDS = Object.freeze({
  machines: ['exercise machine, gym machine, cardio machine, indoor training',
    'Machines, appareil, appareil de cardio, salle de sport, entraînement en salle',
    'Geräte, Maschine, Fitnessgerät, Cardiogerät, Fitnessstudio, Training drinnen'],
  outdoor: ['walk, walking, hike, hiking, run, running, jog, jogging, bike ride, GPS, route, map, outdoors, steps, step counter, pedometer',
    'Dehors, marche, marcher, randonnée, balade, courir, course, course à pied, footing, sortie vélo, parcours, itinéraire, carte, GPS, extérieur, '
    + 'pas, compteur de pas, podomètre',
    'Draußen, Spaziergang, spazieren, gehen, wandern, Wanderung, laufen, joggen, Radtour, Strecke, Route, Karte, GPS, outdoor, '
    + 'Schritte, Schrittzähler'],
  strength: ['strength training, muscles, build muscle, weights, weight lifting, weight training, gym, circuit, HIIT, EMOM, AMRAP, interval training, '
    + 'routine, workout routine',
    'Renfo, musculation, muscu, renforcement musculaire, muscles, prendre du muscle, poids et haltères, circuit, HIIT, fractionné, routine',
    'Kraft, Krafttraining, Muskeln, Muskelaufbau, Gewichte, Gewichte heben, Hanteltraining, Zirkel, Zirkeltraining, HIIT, Intervalltraining, '
    + 'Routine, Trainingsroutine'],
  stretch: ['stretching, flexibility, mobility, cool down, loosen up, warm up',
    'Étirements, s’étirer, étirement, souplesse, mobilité, retour au calme, échauffement',
    'Dehnen, Dehnung, Dehnübungen, Stretching, Beweglichkeit, Mobilität, Cool-down, Aufwärmen'],
  yoga: ['poses, asana, relax, relaxation, balance', 'Yoga, postures, asana, détente, relaxation, équilibre',
    'Yoga, Haltungen, Asana, Entspannung, Gleichgewicht'],
  pilates: ['core strength, posture, mat work', 'Pilates, gainage en douceur, maintien, travail au sol', 'Pilates, Rumpfkraft, Körperhaltung, Körpermitte stärken'],
  create: ['plan, planner, calendar, schedule, training plan, programme, program, timetable, make, create, my week, sessions',
    'Plans, créer, planifier, planning, calendrier, agenda, programme, programme d’entraînement, '
    + 'ma semaine, enchaînements',
    'Pläne, erstellen, planen, Kalender, Wochenplan, Trainingsplan, Programm, Terminplan, meine Woche, Kombi-Trainings'],
  food: ['calories, kcal, meal, meals, eat, eating, nutrition, food diary, log a meal, breakfast, lunch, dinner, snack, '
    + 'barcode, scan, camera, protein, carbs, carbohydrates, fat, macros, fibre, fiber, sugar, salt, my foods',
  'Repas, calories, kcal, manger, alimentation, nourriture, aliments, journal alimentaire, petit-déjeuner, déjeuner, dîner, goûter, '
    + 'collation, code-barres, scanner, caméra, protéines, glucides, lipides, macros, fibres, sucre, sel, mes aliments',
  'Essen, Kalorien, kcal, Mahlzeit, Ernährung, Lebensmittel, Nahrung, Ernährungstagebuch, Frühstück, Mittagessen, Abendessen, Snack, '
    + 'Strichcode, Barcode, scannen, Kamera, Eiweiß, Protein, Kohlenhydrate, Fett, Makros, Ballaststoffe, Zucker, Salz, eigene Lebensmittel'],
  water: ['drink, drinks, drinking, hydration, glass, bottle, coffee, tea, juice, litres',
    'Eau, boire, boisson, boissons, hydratation, verre, bouteille, café, thé, jus, litres',
    'Wasser, trinken, Getränk, Getränke, Flüssigkeit, Trinkmenge, Glas, Flasche, Kaffee, Tee, Saft, Liter'],
  fasting: ['fast, intermittent fasting, eating window, 12:12', 'Jeûne, jeûner, jeûne intermittent, fenêtre alimentaire, 12:12',
    'Fasten, Intervallfasten, Fastenzeit, Essensfenster, nüchtern, 12:12'],
  supplements: ['supplements, food supplements, vitamin D, pills, tablets, capsules, magnesium, iron, zinc, omega 3, minerals',
    'Vitamines, compléments, compléments alimentaires, vitamine D, comprimés, gélules, magnésium, fer, zinc, oméga 3, minéraux',
    'Vitamine, Nahrungsergänzung, Nahrungsergänzungsmittel, Vitamin D, Tabletten, Kapseln, Magnesium, Eisen, Zink, Omega 3, Mineralstoffe'],
  weight: ['BMI, body mass index, scale, scales, weigh, weigh-in, kilos, pounds',
    'Poids, IMC, indice de masse corporelle, balance, pesée, se peser, kilos',
    'Gewicht, BMI, Body-Mass-Index, Waage, wiegen, Kilos, Kilogramm'],
  // never a part of the body alone: "chest" and "arm" are asked for the exercises first
  measures: ['body measurements, measure, measuring, tape measure, measuring tape, waist, waist size, chest size, hip size, circumference, girth',
    'Mensurations, mesures, mesurer, se mesurer, mètre ruban, tour de taille, tour de poitrine, tour de bras, tour de hanches, tour de cuisse',
    'Körpermaße, Maße, Maßband, messen, Umfang, Umfänge, Taille, Taillenumfang, Bauchumfang, Brustumfang, Armumfang, Hüftumfang'],
  height: ['growth, grow, growing, child, children, kids, family, tall, how tall, percentile, growth curve, measure, centimetres',
    'Taille, croissance, grandir, enfant, enfants, famille, mesurer, courbe de croissance, percentile, centimètres',
    'Größe, Wachstum, wachsen, Kind, Kinder, Familie, messen, Körpergröße, Wachstumskurve, Perzentile, Zentimeter'],
  history: ['past workouts, past rides, log, diary, activities, saved rides, what I did, streak, days in a row, recap, last week, Strava, GPX, TCX',
    'Historique, séances passées, sorties passées, journal, activités, sorties enregistrées, ce que j’ai fait, jours d’affilée, '
    + 'jours de suite, bilan de la semaine, semaine dernière, Strava, GPX, TCX',
    'Verlauf, vergangene Workouts, vergangene Fahrten, Tagebuch, Aktivitäten, gespeicherte Fahrten, Serie, Tage in Folge, '
    + 'Wochenrückblick, letzte Woche, Strava, GPX, TCX'],
  badges: ['medal, medals, award, awards, achievement, achievements, trophy, trophies, rewards',
    'Badges, médaille, médailles, récompense, récompenses, trophées, succès', 'Abzeichen, Medaille, Medaillen, Auszeichnungen, Erfolge, Trophäen, Pokal, Badges'],
  challenges: ['monthly challenge, friend, friends, compete, competition, race a friend, leaderboard, ranking',
    'Défis, défi du mois, challenge, ami, amis, compétition, concours, classement',
    'Challenges, Herausforderung, Monats-Challenge, Freund, Freunde, Wettbewerb, Wettkampf, Rangliste'],
  coach: ['AI, artificial intelligence, chat, ask, advice, assistant, tips, Claude, Gemini, ChatGPT',
    'Coach IA, IA, intelligence artificielle, discuter, conseil, conseils, assistant, question',
    'KI-Coach, KI, künstliche Intelligenz, Chat, fragen, Rat, Tipps, Assistent'],
  settings: ['options, preferences, configuration, customise', 'Réglages, paramètres, préférences, options, configuration, personnaliser',
    'Einstellungen, Optionen, Präferenzen, Konfiguration, anpassen'],
  tour: ['guide, tutorial, help, how does it work, explain, show me, instructions, manual, introduction', 'guide, tutoriel, aide, comment ça marche, expliquer, montre-moi, mode d’emploi',
    'Führung, Tutorial, Hilfe, wie funktioniert das, erklären, zeig mir, Anleitung, Einführung'],
  account: ['sign in, sign out, log in, login, log out, logout, password, cloud, Google, sync, synchronise, synchronize, other phone, second phone, '
    + 'two phones, other device, all my devices',
  'Compte, connexion, déconnexion, se connecter, se déconnecter, identifiant, mot de passe, nuage, cloud, Google, synchroniser, '
    + 'synchronisation, autre téléphone, deux téléphones, autre appareil, tous mes appareils',
  'Konto, Login, anmelden, abmelden, einloggen, ausloggen, Passwort, Cloud, Google, Sync, synchronisieren, Synchronisierung, '
    + 'anderes Handy, zweites Handy, zwei Handys, anderes Gerät, alle Geräte'],
});

/** What is said of them only to adults (docs/health/README.md §5): left out under 18. @type {WordTable} */
export const ADULT_WORDS = Object.freeze({
  weight: ['lose weight, weight loss, slim down, gain weight, diet', 'perdre du poids, perte de poids, maigrir, mincir, prendre du poids, régime',
    'abnehmen, Gewicht verlieren, zunehmen, Diät'],
  measures: ['body fat, body fat percentage, fat percentage, fat mass, body composition', 'masse grasse, taux de masse grasse, graisse corporelle, IMG',
    'Körperfett, Körperfettanteil, Fettanteil, KFA, Körperzusammensetzung'],
  food: ['diet, calorie deficit, lose weight, photo of a meal', 'régime, déficit calorique, maigrir, photo d’un repas',
    'Diät, Kaloriendefizit, abnehmen, Foto vom Essen'],
  fasting: ['16:8, 14:10, 18:6, 20:4, OMAD', '16:8, 14:10, 18:6, 20:4', '16:8, 14:10, 18:6, 20:4'],
  fastingPlan: ['16:8, 14:10, 18:6, 20:4', '16:8, 14:10, 18:6, 20:4', '16:8, 14:10, 18:6, 20:4'],
  weightGoal: ['lose weight, gain weight', 'perdre du poids, maigrir, prendre du poids', 'abnehmen, zunehmen'],
});

/** The machines of js/ui/machine-tabs.js, one by one. @type {WordTable} */
export const MACHINE_WORDS = Object.freeze({
  bike: ['exercise bike, stationary bike, indoor bike, cycling, indoor cycling, cycle, pedal, spinning, home trainer, ride, today’s ride, '
    + 'ride goal, zone ride',
  'Vélo, vélo d’appartement, vélo d’intérieur, home trainer, pédaler, cyclisme, spinning, rouler, sortie du jour, objectif de la sortie, '
    + 'sortie en zone',
  'Bike, Heimtrainer, Hometrainer, Ergometer, Fahrrad, Fahrradergometer, Radfahren, strampeln, Spinning, heutige Fahrt, Ziel der Fahrt, '
    + 'Zonenfahrt'],
  treadmill: ['running machine, indoor running, indoor walking, belt, belt speed, incline',
    'Tapis, tapis de course, tapis roulant, course en salle, marche en salle, inclinaison',
    'Laufband, Laufmaschine, Laufen drinnen, Gehen drinnen, Steigung'],
  rower: ['rowing machine, rowing, erg', 'Rameur, machine à ramer, ramer, aviron', 'Rudergerät, Rudermaschine, rudern, Ruderergometer'],
  crosstrainer: ['elliptical, elliptical trainer', 'Elliptique, vélo elliptique, crosstrainer', 'Crosstrainer, Ellipsentrainer, Ellipse'],
});

/** The other pages (js/ui/search-index.js PLACES). @type {WordTable} */
export const PLACE_WORDS = Object.freeze({
  today: ['home, start page, dashboard, overview, all features', 'aujourd’hui, page d’accueil, début, tableau de bord, toutes les fonctions',
    'Startseite, Start, Übersicht, alle Funktionen'],
  train: ['sport, training, work out, start a workout, up next, do it again', 'entraînement, s’entraîner, bouger, commencer une séance, à suivre, à refaire',
    'Sport, trainieren, Training starten, Workout starten, als Nächstes, nochmal'],
  exercises: ['exercise list, all exercises, moves, movements, catalogue', 'liste des exercices, tous les exercices, mouvements, catalogue',
    'Übungsliste, alle Übungen, Bewegungen, Katalog'],
  ownExercises: ['my exercises, custom exercises', 'mes exercices, exercices personnels', 'meine Übungen, selbst erstellte Übungen'],
  bikeWorkouts: ['bike intervals, guided rides, interval ride', 'fractionné vélo, sorties guidées, intervalles', 'Intervalle, geführte Fahrten, Intervallfahrt'],
  trainingPlans: ['ride plan, plan for the bike, weeks, programme', 'plan vélo, programme, semaines', 'Bike-Plan, Programm, Wochen'],
  readySessions: ['session, sessions, combined workout, several in one go', 'enchaînement, enchaînements, séances combinées, d’affilée',
    'Kombi, Kombi-Training, kombiniertes Workout, am Stück'],
  race: ['race, ghost, against myself, beat my best, beat my record', 'course, fantôme, contre moi-même, battre mon record, se dépasser',
    'Rennen, Geist, gegen mich selbst, meinen Rekord schlagen'],
  video: ['video, YouTube, video ride, virtual ride, scenery, landscape', 'vidéo, YouTube, sortie virtuelle, paysage, route filmée',
    'Video, YouTube, virtuelle Fahrt, Landschaft, Strecke im Video'],
  records: ['record, personal best, PR, best, longest ride, longest streak, totals', 'record, record personnel, meilleur, plus longue sortie, plus longue série, total',
    'Rekord, Bestleistung, Bestwert, längste Fahrt, längste Serie, Summe'],
  fitness: ['training load, fatigue, form, shape, TSS, CTL', 'charge d’entraînement, fatigue, condition physique, TSS',
    'Trainingsbelastung, Ermüdung, Kondition, TSS'],
  heart: ['pulse, bpm, heart, heart-rate zones', 'pouls, bpm, cœur, zones cardiaques', 'Herzfrequenz, bpm, Herz, Pulszonen'],
  strengthStats: ['sets and reps, muscles worked, weight lifted, strength statistics', 'séries et répétitions, muscles travaillés, charge soulevée',
    'Sätze und Wiederholungen, trainierte Muskeln, bewegtes Gewicht'],
  outdoorStats: ['fastest kilometre, longest walk, longest run, pace', 'kilomètre le plus rapide, plus longue marche, plus longue course, allure',
    'schnellster Kilometer, längster Lauf, längster Spaziergang, Pace'],
  allStats: ['statistics, stats, numbers, charts, graphs', 'statistiques, stats, chiffres, graphiques, courbes',
    'Statistik, Stats, Zahlen, Diagramme, Kurven'],
  year: ['year in review, my year, year so far, wrapped', 'bilan de l’année, mon année, rétrospective', 'Jahresrückblick, mein Jahr, Jahr bisher'],
  tiles: ['customise the start page, hide tiles, home tiles, reorder', 'personnaliser l’accueil, masquer des tuiles, ordre des tuiles',
    'Startseite anpassen, Kacheln ausblenden, Reihenfolge'],
});

/** What Create makes (js/ui/search-index.js MAKE). @type {WordTable} */
export const MAKE_WORDS = Object.freeze({
  plan: ['make a plan, create a plan, weekly plan, schedule a workout', 'créer un plan, plan de la semaine, programmer une séance',
    'Plan erstellen, Wochenplan, Workout einplanen'],
  challenge: ['create a challenge, challenge a friend', 'créer un défi, défier un ami', 'Challenge erstellen, Freund herausfordern'],
  session: ['create a session, combine workouts, several in one go', 'nouveau, créer un enchaînement, combiner des séances, d’affilée',
    'Kombi erstellen, Workouts kombinieren, am Stück'],
  workout: ['create a workout, make a workout, own workout, build a workout, workout editor',
    'nouveau, créer une séance, créer un entraînement, composer une séance, éditeur de séance',
    'Workout erstellen, eigenes Workout, Workout zusammenstellen'],
  bikeWorkout: ['create a bike workout, own intervals', 'nouveau, créer une séance vélo, créer un entraînement vélo, mes intervalles',
    'Bike-Workout erstellen, eigene Intervalle'],
  outdoorWorkout: ['create an outdoor workout, running workout, intervals outside',
    'nouveau, créer une séance dehors, créer un entraînement de course, séance de course, fractionné',
    'Draußen-Workout erstellen, Lauftraining, Intervalle draußen'],
  exercise: ['create an exercise, add an exercise, film an exercise, video, camera, record myself, custom exercise',
    'nouveau, créer un exercice, ajouter un exercice, filmer un exercice, vidéo, caméra, me filmer',
    'Übung erstellen, Übung hinzufügen, Übung filmen, Video, Kamera, mich filmen'],
  paste: ['open a shared link, import a workout, shared workout, from a friend', 'ouvrir un lien partagé, importer une séance, séance partagée, d’un ami',
    'geteilten Link öffnen, Workout importieren, geteiltes Workout, von Freunden'],
});

/** The trackers' own settings (js/ui/search-index.js TRACKER_SETTINGS). @type {WordTable} */
export const TRACKER_WORDS = Object.freeze({
  foodGoal: ['calorie target, kcal goal, daily calories, calories a day', 'objectif kcal, calories par jour, besoin calorique',
    'Kalorienbedarf, Kalorien am Tag, kcal Ziel, Tagesziel'],
  waterGoal: ['water goal, drinking goal, glass size, litres a day', 'objectif d’eau, taille du verre, litres par jour',
    'Trinkziel, Wasserziel, Glasgröße, Liter am Tag'],
  waterRemind: ['water reminder, drink reminder, remind me to drink, alarm', 'rappel eau, rappel de boire, me rappeler de boire, alarme',
    'Trinkerinnerung, Wasser-Erinnerung, ans Trinken erinnern, Alarm'],
  fastingPlan: ['fasting plan, fasting hours, fasting days, fasting reminder', 'rythme de jeûne, heures de jeûne, jours de jeûne, rappel de jeûne',
    'Fastenplan, Fastenzeiten, Fastentage, Fasten-Erinnerung'],
  suppSettings: ['vitamin settings', 'réglages des vitamines', 'Vitamin-Einstellungen'],
  labs: ['blood test, blood work, blood values, lab results, laboratory, vitamin D level, ferritin, B12, folate, doctor',
    'analyse de sang, prise de sang, bilan sanguin, résultats du laboratoire, taux de vitamine D, ferritine, B12, folates, médecin',
    'Blutwerte, Blutbild, Bluttest, Blutuntersuchung, Laborwerte, Labor, Vitamin-D-Wert, Ferritin, B12, Folsäure, Arzt'],
  suppRemind: ['vitamin reminder, pill reminder, remind me to take', 'rappel vitamines, rappel comprimés, me rappeler de prendre',
    'Vitamin-Erinnerung, Tabletten-Erinnerung, an Vitamine erinnern'],
  weightGoal: ['goal weight, target weight, weight goal', 'poids cible, objectif de poids, poids idéal', 'Zielgewicht, Wunschgewicht, Gewichtsziel'],
  weightRemind: ['remind me to weigh, weighing reminder, alarm', 'me rappeler de me peser, rappel de poids, alarme', 'ans Wiegen erinnern, Gewicht-Erinnerung, Alarm'],
  heightRemind: ['height reminder, remind me to measure', 'rappel de taille, rappel de mesure', 'Größen-Erinnerung, ans Messen erinnern'],
  coachSettings: ['API key, AI key, Claude key, Gemini key, provider', 'clé API, clé IA, clé Claude, clé Gemini, fournisseur',
    'API-Schlüssel, KI-Schlüssel, Claude-Schlüssel, Gemini-Schlüssel, Anbieter'],
  plan: ['subscription, premium, price, upgrade, promo code, cancel my plan, Free, Plus, Pro, Family',   // 4.11 (D75)
    'abonnement, abo, premium, prix, code promo, résilier, Gratuit, Plus, Pro, Famille',
    'Abo, Abonnement, Premium, Preis, Aktionscode, kündigen, Gratis, Plus, Pro, Familie'],
});

/** The pages of Settings (js/ui/settings-map.js HUB_PAGES). @type {WordTable} */
export const SETTINGS_PAGE_WORDS = Object.freeze({
  account: ['sign in, cloud', 'se connecter, cloud', 'anmelden, Cloud'],
  profile: ['about me, my body, personal details', 'sur moi, mes données, mon corps', 'über mich, meine Daten, mein Körper'],
  goals: ['targets, aims', 'buts', 'Ziel, Vorsätze'],
  ride: ['ride settings, cycling settings', 'réglages de sortie, réglages vélo', 'Fahrt-Einstellungen, Bike-Einstellungen'],
  strength: ['workout settings, workout options', 'réglages de séance, options de séance', 'Workout-Einstellungen, Workout-Optionen'],
  general: ['app settings', 'réglages de l’appli', 'App-Einstellungen'],
  appearance: ['look, design, display, colours, colors', 'aspect, affichage, couleurs, look', 'Aussehen, Anzeige, Farben, Look'],
  sound: ['audio, noise, alerts, notifications', 'audio, bruit, notifications', 'Audio, Geräusche, Benachrichtigungen'],
  devices: ['connect, Bluetooth, sensors, heart-rate monitor', 'connecter, Bluetooth, capteurs, cardiofréquencemètre', 'verbinden, Bluetooth, Sensoren, Pulsmesser'],
  data: ['my data, export, import', 'mes données, exporter, importer', 'meine Daten, Export, Import'],
  tour: ['guide, tour, how does this work, instructions', 'guide, tutoriel, mode d’emploi', 'Führung, Anleitung, Tutorial'],
  about: ['support, info, questions', 'assistance, à propos, questions', 'Support, Infos, Fragen'],
});

/** The rows of Settings (js/ui/settings-map.js PAGE_LISTS). @type {WordTable} */
export const SETTING_WORDS = Object.freeze({
  account: ['log in, login, e-mail, Google', 'connexion, e-mail, Google', 'Login, einloggen, E-Mail, Google'],
  syncNow: ['synchronise, sync now, upload', 'synchroniser, envoyer', 'Synchronisierung, jetzt synchronisieren, hochladen'],
  signOut: ['log out, logout', 'déconnexion', 'Logout, ausloggen'],
  deleteAccount: ['close my account, remove account', 'fermer mon compte, effacer le compte', 'Konto schließen, Konto entfernen'],
  name: ['first name, nickname, what the app calls me', 'nom, surnom, comment l’appli m’appelle', 'Vorname, Spitzname, wie die App mich nennt'],
  weight: ['my weight, body weight, kilos, pounds', 'mon poids, kilos', 'mein Gewicht, Körpergewicht, Kilos'],
  height: ['my height, how tall, body height', 'ma taille, hauteur', 'meine Größe, Körpergröße'],
  age: ['age, birthday, birth date, year of birth', 'âge, anniversaire, année de naissance', 'Alter, Geburtstag, Geburtsjahr'],
  sex: ['gender, male, female, man, woman', 'genre, homme, femme', 'männlich, weiblich, Mann, Frau'],
  maxHr: ['maximum pulse, max HR, HRmax, highest heart rate', 'FC max, pouls maximum', 'Maximalpuls, HFmax'],
  restHr: ['resting pulse, resting HR', 'pouls au repos, FC repos', 'Ruheherzfrequenz'],
  hrZones: ['pulse zones, HR zones, cardio zones, zone 1, zone 2, zone 3, zone 4, zone 5', 'zones de pouls, zones FC, zones cardio', 'Pulszonen, HF-Zonen'],
  setup: ['setup, set up, set my goals, wizard, questions, start over, start again, plan for me, make a plan for me, first week, training week, all goals',
    'configurer, configuration, questionnaire, questions, recommencer, plan pour moi, première semaine, semaine d’entraînement, tous les objectifs, reprise',
    'einrichten, Einrichtung, Fragebogen, Fragen, neu anfangen, Plan für mich, erste Woche, Trainingswoche, alle Ziele, Wiedereinstieg'],
  weekly: ['weekly target, minutes a week, activity goal, 150 minutes', 'objectif hebdomadaire, minutes par semaine, 150 minutes',
    'Minuten pro Woche, Wochenminuten, 150 Minuten'],
  strengthDays: ['strength goal, days of strength', 'objectif renfo, jours de musculation', 'Kraftziel, Krafttraining pro Woche'],
  reminders: ['remind me, alarm, notification, training days', 'me rappeler, alarme, notification, jours d’entraînement',
    'erinnern, Alarm, Wecker, Benachrichtigung, Trainingstage'],
  ftp: ['threshold power, functional threshold power, power zones, watts', 'puissance seuil, seuil fonctionnel, zones de puissance, watts',
    'Schwellenleistung, Leistungszonen, Watt'],
  autoStart: ['auto start, automatic start, start by itself', 'départ automatique, démarrage automatique', 'Autostart, automatischer Start'],
  autoPause: ['auto pause, stop by itself', 'pause auto', 'Auto-Pause, automatische Pause'],
  autoLap: ['automatic laps, splits, every kilometre', 'tours automatiques, chaque kilomètre', 'automatische Runden, jeden Kilometer'],
  layout: ['ride layout, what I see, tiles, data fields, big numbers', 'disposition, tuiles, champs, ce que je vois', 'Anordnung, Kacheln, Datenfelder, was ich sehe'],
  float: ['picture in picture, PiP, small window, on top of other apps', 'image dans l’image, PiP, petite fenêtre, par-dessus les autres applis',
    'Bild im Bild, PiP, kleines Fenster, über anderen Apps'],
  numberSize: ['big numbers, text size, font size, large text', 'gros chiffres, taille du texte, police', 'große Zahlen, Schriftgröße, Textgröße'],
  autoLock: ['touch lock, lock the buttons, child lock', 'verrou tactile, bloquer l’écran', 'Tastensperre, Touch-Sperre, Bildschirmsperre'],
  beat: ['metronome, cadence beat, rhythm, rpm', 'métronome, cadence, tr/min', 'Metronom, Trittfrequenz, Takt'],
  keepAwake: ['screen off, screen timeout, stay awake, sleep', 'écran noir, mise en veille, rester allumé', 'Bildschirm aus, Standby, Bildschirm bleibt an'],
  restSet: ['rest time, rest timer, pause between sets, break', 'temps de repos, minuteur de repos, pause', 'Pausenzeit, Pausentimer, Satzpause, Pause'],
  prepSec: ['countdown, get ready time, time before the first exercise', 'compte à rebours, temps de préparation, décompte', 'Countdown, Vorbereitungszeit'],
  switchSec: ['change sides, left and right, time to switch', 'changer de côté, gauche et droite', 'Seite wechseln, links und rechts'],
  adjustSec: ['plus and minus, add seconds, more time, less time', 'plus et moins, ajouter des secondes', 'Plus und Minus, Sekunden dazu, mehr Zeit'],
  autoNext: ['next exercise automatically, hands free, without tapping', 'exercice suivant automatiquement, sans toucher', 'nächste Übung automatisch, ohne Tippen'],
  repSets: ['repetitions, count reps, timed reps', 'compter les répétitions', 'Wiederholungen zählen'],
  weightStep: ['weight increments, plates, dumbbell steps', 'incréments de poids, disques', 'Gewicht erhöhen, Scheiben, Hantelschritte'],
  figures: ['animation, animated figures, still pictures, drawings', 'animation, dessins, images fixes', 'Animation, Figuren, Standbilder, Zeichnungen'],
  equipment: ['my dumbbells, my bands, my kettlebells, what I have at home, gear', 'mes haltères, mes élastiques, mes kettlebells, ce que j’ai à la maison, équipement',
    'meine Hanteln, meine Bänder, meine Kettlebells, was ich zu Hause habe, Equipment, Ausrüstung'],
  language: ['English, French, German, translate, change language', 'français, anglais, allemand, traduire, changer de langue',
    'Deutsch, Englisch, Französisch, übersetzen, Sprache ändern'],
  units: ['metric, imperial, kilometres, miles, kg, lb, pounds', 'métrique, impérial, kilomètres, miles, kg, livres', 'metrisch, imperial, Kilometer, Meilen, kg, Pfund'],
  fullscreen: ['hide the status bar, hide the address bar', 'masquer la barre d’état, masquer la barre d’adresse', 'Statusleiste ausblenden, Adressleiste ausblenden'],
  activities: ['hide an activity, show an activity, what I do, sports, turn off yoga', 'masquer une activité, afficher une activité, mes sports',
    'Aktivität ausblenden, Aktivität zeigen, meine Sportarten'],
  notices: ['notification, lock screen, live notification, status bar', 'notification, écran de verrouillage', 'Benachrichtigung, Sperrbildschirm, Mitteilung'],
  widget: ['home screen, shortcut, tile', 'écran d’accueil, raccourci', 'Startbildschirm, Verknüpfung'],
  health: ['Google Fit, Samsung Health, Fitbit, connect health, share my data', 'Google Fit, Samsung Health, Fitbit, partager mes données',
    'Google Fit, Samsung Health, Fitbit, Gesundheitsdaten teilen'],
  healthMore: ['Health Connect', 'Santé Connect', 'Health Connect'],
  theme: ['dark mode, light mode, night mode, dark theme, light theme, black, white, brightness', 'mode sombre, mode clair, mode nuit, thème sombre, noir, blanc',
    'Dunkelmodus, dunkler Modus, Nachtmodus, heller Modus, dunkel, hell, schwarz, weiß, Thema'],
  accent: ['color, colours, button colour, blue, green, pink, orange', 'couleur, couleur des boutons, bleu, vert, rose, orange',
    'Farbe, Farben, Knopffarbe, blau, grün, rosa, orange'],
  zoneColors: ['colour-blind, color blind, colour blindness', 'daltonien, daltonisme', 'farbenblind, Farbenblindheit, Rot-Grün-Schwäche'],
  sounds: ['mute, silence, beep, beeps, volume, noise, tones', 'muet, silence, bip, bips, volume, bruit', 'stumm, Stille, Piepton, Lautstärke, Geräusche, Ton'],
  haptics: ['vibrate, buzz, haptic feedback', 'vibrer, vibreur, retour haptique', 'vibrieren, Brummen, Haptik'],
  voice: ['voice, speech, talk, read aloud, announcements', 'voix, parler, lire à voix haute', 'Stimme, Sprache, vorlesen, sprechen'],
  voiceEvery: ['how often it talks, announcement interval', 'fréquence des annonces', 'wie oft angesagt wird, Abstand der Ansagen'],
  test: ['try the sound, test sound', 'tester le son', 'Ton testen, Sound testen'],
  alertTime: ['every few minutes, interval alert, timer', 'toutes les quelques minutes, minuteur', 'alle paar Minuten, Timer'],
  alertDistance: ['every kilometre, distance reminder', 'chaque kilomètre', 'jeden Kilometer, Strecken-Hinweis'],
  alertHr: ['pulse alert, heart rate too high, heart rate too low', 'alerte de pouls, pouls trop haut, pouls trop bas', 'Puls zu hoch, Puls zu niedrig, Pulsalarm'],
  alertWith: ['sound or vibration, alert type', 'son ou vibration', 'Ton oder Vibration'],
  alertTry: ['test the alert', 'tester l’alerte', 'Alarm testen'],
  notify: ['notifications, push notification, phone alert, watch, smartwatch', 'notifications, notification push, alerte du téléphone, montre connectée',
    'Benachrichtigungen, Mitteilung, Push-Nachricht, Uhr, Smartwatch'],
  useBike: ['no bike, without a bike, I have no exercise bike', 'pas de vélo, sans vélo', 'kein Bike, ohne Bike, kein Heimtrainer'],
  bike: ['connect the bike, Bluetooth, pair, Domyos, forget the bike', 'connecter le vélo, Bluetooth, associer, Domyos, oublier le vélo',
    'Bike verbinden, Bluetooth, koppeln, Domyos, Bike vergessen'],
  levels: ['resistance, knob, how many levels', 'résistance, molette, combien de niveaux', 'Widerstand, Regler, wie viele Stufen'],
  power: ['watts, power estimate', 'watts, estimation de la puissance', 'Watt, geschätzte Leistung'],
  calibration: ['calibrate, correct the watts, wrong watts', 'étalonner, calibrer, corriger les watts', 'kalibrieren, Watt korrigieren, falsche Watt'],
  speed: ['virtual speed, km/h, distance ridden', 'vitesse virtuelle, km/h, distance parcourue', 'Geschwindigkeit, km/h, gefahrene Strecke'],
  kcal: ['energy, burned calories, calorie count', 'calories brûlées, énergie, calcul des calories', 'verbrannte Kalorien, Energie, Kalorienberechnung'],
  demo: ['demo mode, simulator, try without a bike, pretend', 'mode démo, simulateur, essayer sans vélo', 'Demo-Modus, Simulator, ohne Bike ausprobieren'],
  notListed: ['bike not found, my bike does not connect, other bike', 'vélo introuvable, mon vélo ne se connecte pas, autre vélo',
    'Bike nicht gefunden, Bike verbindet sich nicht, anderes Bike'],
  diagnostics: ['log, error, problem, report a problem, bug, crash, debug, Bluetooth log', 'journal, erreur, problème, signaler un problème, bug, plantage, journal Bluetooth',
    'Protokoll, Fehler, Problem, Problem melden, Absturz, Bluetooth-Protokoll'],
  strap: ['chest strap, heart-rate strap, heart-rate monitor, Polar, Garmin, pulse sensor', 'ceinture cardio, ceinture thoracique, cardiofréquencemètre, Polar, Garmin',
    'Brustgurt, Pulsgurt, Pulsmesser, Polar, Garmin'],
  backup: ['backup, export, save my data, download my data, copy', 'sauvegarde, exporter, enregistrer mes données, copie', 'Backup, Datensicherung, exportieren, Daten herunterladen, Kopie'],
  restore: ['import, load a backup, new phone, move to another phone', 'importer, charger une sauvegarde, nouveau téléphone', 'importieren, Backup laden, neues Handy'],
  storage: ['space, memory, how much space', 'espace, mémoire, place utilisée', 'Speicherplatz, Platz'],
  recalc: ['recompute, update old rides, fix rides', 'recalcul, mettre à jour les anciennes sorties', 'neu berechnen, alte Fahrten aktualisieren'],
  demoDelete: ['remove demo data', 'enlever les données démo', 'Demo-Daten entfernen'],
  deleteAll: ['reset, erase everything, start over, wipe, delete my data', 'réinitialiser, tout effacer, recommencer à zéro, remise à zéro',
    'zurücksetzen, alles löschen, von vorn anfangen'],
  install: ['add to home screen, app icon, download the app', 'ajouter à l’écran d’accueil, icône, télécharger l’appli', 'zum Startbildschirm hinzufügen, App-Symbol, App herunterladen'],
  version: ['update, check for updates, upgrade, new version', 'mise à jour, vérifier les mises à jour, nouvelle version', 'Update, Aktualisierung, nach Updates suchen, neue Version'],
  tourWhole: ['show me everything, guided tour, tutorial, manual, how to use', 'tout me montrer, tutoriel, mode d’emploi, comment ça marche', 'alles zeigen, Tutorial, Anleitung, wie geht das'],
  tourFirst: ['introduction, intro, welcome, basics, again', 'introduction, accueil, les bases, recommencer', 'Einführung, Willkommen, Grundlagen, noch einmal'],
  tourFull: ['short tour, long tour', 'visite courte, visite longue', 'kurzer Rundgang, langer Rundgang'],
  tourButton: ['question mark, help button, hide the question mark', 'point d’interrogation, bouton d’aide, masquer l’aide', 'Fragezeichen, Hilfe-Knopf, Fragezeichen ausblenden'],
  tourHint: ['blinking, pulsing, glowing question mark', 'clignotement, bouton qui brille', 'Blinken, Pulsieren, leuchtendes Fragezeichen'],
  releases: ['changelog, release notes, news, new features, what is new, what changed', 'journal des versions, nouvelles fonctions, quoi de neuf, ce qui a changé',
    'Änderungen, neue Funktionen, Versionshinweise, was ist neu, was gibt es Neues, was hat sich geändert'],
  shareApp: ['tell a friend, recommend, QR code, invite', 'en parler à un ami, recommander, QR code, inviter', 'weiterempfehlen, QR-Code, einladen, Freunden zeigen'],
  about: ['privacy, data protection, licence, licenses, who made this', 'confidentialité, protection des données, licence', 'Datenschutz, Lizenz, Lizenzen, Impressum'],
});

/** The body areas of the exercises (exc.area.*). @type {WordTable} */
export const AREA_WORDS = Object.freeze({
  legs: ['leg, thighs, quads, quadriceps, hamstrings, calves, lower body', 'Jambes, cuisse, cuisses, mollets, quadriceps, ischios, bas du corps',
    'Beine, Bein, Oberschenkel, Waden, Quadrizeps, Unterkörper'],
  glutes: ['butt, bum, bottom, booty, buttocks', 'Fessiers, fesses, fessier, popotin', 'Po, Gesäß, Hintern, Pobacken, Glutes'],
  chest: ['pecs, pectorals, upper body', 'Poitrine, pectoraux, pecs, buste, haut du corps', 'Brust, Brustmuskeln, Oberkörper'],
  back: ['spine, lats, upper back, lower back, posture, upper body',
    'Dos, dorsaux, colonne vertébrale, lombaires, haut du dos, bas du dos, posture, haut du corps',
    'Rücken, Rückenmuskeln, Wirbelsäule, unterer Rücken, oberer Rücken, Kreuz, Haltung, Oberkörper'],
  shoulders: ['shoulder, delts, deltoids, upper body', 'Épaules, épaule, deltoïdes, haut du corps', 'Schultern, Schulter, Deltamuskel, Oberkörper'],
  arms: ['arm, biceps, triceps, forearms, upper body', 'Bras, biceps, triceps, avant-bras, haut du corps', 'Arme, Arm, Bizeps, Trizeps, Unterarme, Oberkörper'],
  core: ['abs, abdominals, belly, stomach, tummy, six pack, waist, obliques', 'Abdos, abdominaux, ventre, gainage, taille, tablettes de chocolat, obliques',
    'Rumpf, Bauch, Bauchmuskeln, Sixpack, Körpermitte, Core, Taille'],
  full: ['whole body, total body', 'Corps entier, tout le corps, corps complet', 'Ganzkörper, ganzer Körper, Full Body'],
  cardio: ['endurance, stamina, sweat, heart, aerobic', 'Cardio, endurance, essoufflement, transpirer, cœur, aérobic', 'Cardio, Ausdauer, Kondition, schwitzen, Herz, Aerobic'],
  mobility: ['stretching, flexibility, mobility', 'Étirements, étirement, souplesse, mobilité', 'Dehnen, Dehnung, Beweglichkeit, Mobilität'],
  neck: ['nape', 'Cou, nuque, cervicales', 'Nacken, Hals, Halswirbelsäule'],
  hips: ['hip, hip flexors, groin, pelvis', 'Hanches, hanche, aine, bassin, fléchisseurs', 'Hüfte, Hüften, Hüftbeuger, Leiste, Becken'],
  knees: ['knee', 'Genoux, genou', 'Knie, Kniegelenk'],
  ankles: ['ankle, feet, foot, shin, shins', 'Chevilles, cheville, pied, pieds, tibia', 'Knöchel, Fußgelenk, Sprunggelenk, Fuß, Füße, Schienbein'],
});

/** The equipment and the props of the exercises (equip.*). @type {WordTable} */
export const EQUIP_WORDS = Object.freeze({
  none: ['no equipment, without equipment, bodyweight', 'Poids du corps, sans matériel, sans équipement', 'Eigengewicht, ohne Geräte, ohne Ausrüstung, Körpergewicht'],
  band: ['resistance band, elastic, elastic band, rubber band, theraband', 'Élastique, bande élastique, bande de résistance, caoutchouc', 'Band, Gummiband, Fitnessband, Widerstandsband, Theraband'],
  miniband: ['mini band, loop band, booty band, resistance loop', 'Mini-bande, mini band, bande en boucle, élastique en boucle', 'Miniband, Loopband, Fitnessschlaufe, Booty Band'],
  dumbbell: ['weights, free weights, hand weights', 'Haltères, poids, poids libres', 'Kurzhanteln, Hantel, Hanteln, Gewichte, freie Gewichte'],
  kettlebell: ['kettle bell, weights', 'Kettlebell, poids russe, poids', 'Kettlebell, Kugelhantel, Gewichte'],
  mat: ['on the floor, lying down, floor', 'Tapis, au sol, par terre, allongé', 'Matte, auf dem Boden, am Boden, liegend'],
  chair: ['seat, stool', 'Chaise, tabouret', 'Stuhl, Hocker, Sessel'],
  wall: ['against a wall', 'Mur, contre un mur', 'Wand, an der Wand'],
  door: ['door', 'Ancrage de porte, porte', 'Türanker, Tür'],
  bench: ['step, box, table', 'Banc, marche, caisse, table', 'Bank, Stufe, Kasten, Tisch'],
  towel: ['towel', 'Autre matériel, serviette', 'Anderes Equipment, Handtuch'],
});

/** The kinds of exercise (exc.style.*). @type {WordTable} */
export const STYLE_WORDS = Object.freeze({
  strength: ['strength training, muscles', 'Renforcement, musculation, muscu, renfo, muscles', 'Kraft, Krafttraining, Muskeln, Muskelaufbau'],
  stretch: ['stretching, stretches', 'Étirements, étirement, s’étirer', 'Dehnen, Dehnung, Dehnübung, Stretching'],
  yoga: ['asana, pose', 'Yoga, asana, posture', 'Yoga, Asana, Haltung'],
  pilates: ['mat work', 'Pilates, travail au sol', 'Pilates, Körpermitte'],
});

/** How an exercise moves, where people ask for it that way. @type {WordTable} */
export const PATTERN_WORDS = Object.freeze({
  push: ['push, pushing, press', 'pousser, poussée', 'drücken, Druck'],
  press: ['push, pushing, press', 'pousser, poussée', 'drücken, Druck'],
  pull: ['pull, pulling', 'tirer, tirage', 'ziehen, Zug'],
  jump: ['jump, jumping, plyometrics', 'sauter, saut, pliométrie', 'springen, Sprung, Sprungkraft'],
});

/** Other names of the app's exercises (js/core/exercises.js CATALOGUE). @type {WordTable} */
export const EXERCISE_WORDS = Object.freeze({
  'bodyweight-squat': ['squats, air squat, knee bend, knee bends', 'squats, flexion des jambes, accroupi', 'Squat, Squats, Kniebeugen, Hocke'],
  'reverse-lunge': ['lunges, step back lunge', 'fentes', 'Lunge, Lunges, Ausfallschritte'],
  'glute-bridge': ['hip raise, hip lift, hip thrust, bridge', 'relevé de bassin, relevé de hanches, hip thrust', 'Brücke, Hüftheben, Hip Thrust'],
  'wall-sit': ['wall squat, invisible chair', 'squat au mur, la chaise', 'Wandsitz, Wandhocke'],
  'push-up': ['press-up, press-ups, pushups', 'pompes', 'Liegestütze, Push-ups'],
  'knee-push-up': ['easy push-up, kneeling push-up, press-up on your knees', 'pompes à genoux, pompe facile', 'leichter Liegestütz, Liegestütze auf den Knien'],
  'bench-dip': ['dips, bench dip, triceps dip', 'dips, dips sur banc', 'Trizeps-Dips, Bank-Dips'],
  plank: ['front plank, forearm plank', 'gainage, gainage ventral', 'Planke'],
  'side-plank': ['obliques, sideways plank', 'gainage latéral, obliques', 'seitliche Planke, schräge Bauchmuskeln'],
  'dead-bug': ['lying on your back, opposite arm and leg', 'insecte mort, bras et jambe opposés', 'Käfer, toter Käfer'],
  'bird-dog': ['on all fours, opposite arm and leg', 'à quatre pattes, bras et jambe opposés', 'Vierfüßler, Vierfüßlerstand'],
  crunch: ['sit-up, sit-ups, ab crunch', 'relevé de buste, sit-up', 'Sit-up, Sit-ups, Bauchpresse'],
  'mountain-climber': ['climbers', 'grimpeur, alpiniste', 'Bergsteiger'],
  'jumping-jack': ['star jump, star jumps', 'sauts écartés, pantin', 'Hampelmänner'],
  'high-knees': ['running in place, running on the spot', 'course sur place, courir sur place', 'Laufen auf der Stelle, Knie hoch'],
  'band-pull-apart': ['rear delts, upper back', 'arrière d’épaule, haut du dos', 'hintere Schulter'],
  'banded-row': ['rowing, seated row', 'tirage horizontal', 'Ruderzug'],
  'band-chest-press': ['bench press', 'développé couché', 'Bankdrücken'],
  'band-overhead-press': ['shoulder press, military press', 'développé militaire, presse épaules', 'Überkopfdrücken'],
  'band-bicep-curl': ['arm curl, curls', 'flexion des bras, curls', 'Armbeugen, Curls'],
  'calf-raise': ['heel raise, calves, tiptoes', 'montée sur la pointe des pieds, relevé de talons', 'Fersenheben, Zehenstand'],
  burpee: ['squat thrust', 'burpees', 'Burpees, Hockstrecksprung'],
  'cat-cow-stretch': ['cat stretch, arch your back', 'dos rond dos creux, étirement du chat', 'Katzenbuckel, Pferderücken'],
  'worlds-greatest-stretch': ['spiderman stretch, lunge with a twist', 'fente avec rotation', 'beste Dehnung der Welt, Ausfallschritt mit Drehung'],
  'kneeling-hip-flexor-stretch': ['psoas, lunge stretch', 'psoas', 'Psoas, Leistendehnung'],
  'hamstring-stretch': ['back of the thigh', 'arrière de la cuisse, ischio-jambiers', 'Oberschenkelrückseite, Beinbeuger'],
  'banded-squat': ['squats', 'squats', 'Squat, Kniebeugen'],
  'banded-glute-bridge': ['hip raise, hip thrust', 'relevé de bassin', 'Brücke, Hüftheben'],
  'banded-lateral-walk': ['crab walk, monster walk, side steps', 'marche du crabe, pas chassés', 'Krebsgang, Monster Walk, Seitschritte'],
  'goblet-squat': ['squats, front squat', 'squats, squat avec haltère', 'Kniebeuge mit Gewicht, Squats'],
  'dumbbell-romanian-deadlift': ['RDL, stiff-leg deadlift', 'RDL, soulevé de terre jambes tendues', 'RDL, Deadlift'],
  'one-arm-dumbbell-row': ['single-arm row, rowing', 'rowing bûcheron, tirage un bras', 'einarmiges Rudern'],
  'dumbbell-floor-press': ['bench press, chest press', 'développé couché', 'Bankdrücken, Brustdrücken'],
  'standing-dumbbell-press': ['overhead press, military press', 'développé militaire', 'Überkopfdrücken, Military Press'],
  'bicep-curl': ['arm curl, curls', 'flexion des bras, curls', 'Armbeugen, Curls'],
  'kettlebell-swing': ['swings', 'balancier', 'Schwingen, Swings'],
  superman: ['back extension', 'extension du dos, lombaires', 'Rückenstrecker'],
  'prone-y-raise': ['trapezius, posture', 'trapèzes, posture', 'Trapezmuskel, Haltung'],
  'lateral-lunge': ['side lunge', 'fente de côté', 'Seitausfallschritt, Side Lunge'],
  'single-leg-glute-bridge': ['one-leg bridge, hip raise on one leg', 'relevé de bassin sur une jambe', 'einbeinige Brücke'],
  'jump-squat': ['squat jump', 'saut accroupi', 'Hocksprung, Strecksprung, Squat Jump'],
  'incline-push-up': ['push-up on a table, easier push-up', 'pompes sur une table, pompe plus facile', 'Liegestütze am Tisch'],
  'pike-push-up': ['shoulder push-up', 'pompes épaules', 'Schulter-Liegestütz'],
  'bicycle-crunch': ['obliques, elbow to knee', 'obliques, coude au genou', 'schräge Bauchmuskeln, Ellbogen zum Knie'],
  'russian-twist': ['obliques, seated twist', 'obliques, torsion assise', 'schräge Bauchmuskeln, Drehung im Sitzen'],
  'lying-leg-raise': ['lower abs, leg lift', 'bas des abdos, levée de jambes', 'untere Bauchmuskeln, Beine heben'],
  'banded-face-pull': ['rear delts, posture', 'arrière d’épaule, posture', 'hintere Schulter, Haltung'],
  'band-triceps-extension': ['triceps pushdown', 'extension des bras', 'Trizepsdrücken'],
  'donkey-kick': ['glute kickback', 'kickback, coup de pied arrière', 'Kickback, Beinheben nach hinten'],
  'banded-lat-pulldown': ['lats, pull-up', 'grand dorsal, traction', 'Latzug, Klimmzug'],
  'banded-pallof-press': ['anti-rotation', 'anti-rotation', 'Rumpfstabilität'],
  'split-squat': ['static lunge, Bulgarian split squat', 'fente statique, fente bulgare', 'statischer Ausfallschritt, Bulgarian Split Squat'],
  'single-leg-romanian-deadlift': ['balance, RDL on one leg', 'équilibre, soulevé de terre une jambe', 'Gleichgewicht, Standwaage'],
  'lateral-raise': ['side raise, side delts', 'élévation latérale', 'seitliches Heben, seitliche Schulter'],
  'dumbbell-overhead-tricep-extension': ['French press', 'extension nuque', 'French Press'],
  'farmer-carry': ['farmer’s walk, carry weights, grip', 'porter des poids, prise', 'Gewichte tragen, Griffkraft'],
  'kettlebell-deadlift': ['hip hinge', 'soulevé de terre', 'Deadlift'],
  'dumbbell-thruster': ['squat and press', 'squat et développé', 'Kniebeuge und Drücken'],
  'standing-quad-stretch': ['front of the thigh, thigh stretch', 'avant de la cuisse, étirement de la cuisse', 'Oberschenkelvorderseite'],
  'seated-hamstring-stretch': ['toe touch, back of the thigh', 'toucher ses pieds, arrière de la cuisse', 'Zehen berühren, Oberschenkelrückseite'],
  'it-band-stretch': ['outer thigh, iliotibial band', 'extérieur de la cuisse, TFL', 'Oberschenkelaußenseite, Tractus'],
  'side-lunge-stretch': ['inner thigh, adductors', 'intérieur de la cuisse, adducteurs', 'Innenschenkel, Adduktoren'],
  'figure-four-stretch': ['piriformis, pigeon', 'piriforme, pigeon', 'Piriformis, Taube'],
  'wall-calf-stretch': ['calves', 'mollet', 'Wade'],
  'bent-knee-calf-stretch': ['calves, soleus, Achilles', 'soléaire, tendon d’Achille', 'Wade, Achillessehne'],
  'knee-to-wall-stretch': ['ankle mobility', 'mobilité de la cheville', 'Beweglichkeit im Sprunggelenk'],
  'kneeling-shin-stretch': ['front of the shin', 'avant du tibia', 'Schienbein'],
  'knees-to-chest': ['hug your knees, lower back', 'bas du dos, serrer les genoux', 'unterer Rücken, Päckchen'],
  'lying-spinal-twist': ['supine twist, lower back', 'torsion au sol, bas du dos', 'Drehdehnung, unterer Rücken'],
  'upper-back-stretch': ['shoulder blades', 'omoplates', 'Schulterblätter'],
  'neck-side-stretch': ['ear to shoulder, trapezius', 'oreille vers l’épaule, trapèzes', 'Ohr zur Schulter, Trapezmuskel'],
  'wall-chest-stretch': ['doorway stretch, pecs', 'étirement de la poitrine', 'Brustmuskeln dehnen'],
  'downward-dog': ['down dog, downward facing dog, adho mukha svanasana', 'adho mukha svanasana', 'Hund, adho mukha svanasana'],
  'childs-pose': ['balasana, resting pose', 'balasana', 'Kindeshaltung, Stellung des Kindes, balasana'],
  cobra: ['bhujangasana, backbend', 'bhujangasana', 'bhujangasana'],
  'chair-pose': ['utkatasana', 'utkatasana', 'utkatasana'],
  'warrior-two': ['warrior 2, virabhadrasana', 'guerrier 2, virabhadrasana', 'Krieger 2, virabhadrasana'],
  'triangle-pose': ['trikonasana', 'trikonasana', 'trikonasana'],
  'tree-pose': ['vrksasana, balance', 'vrksasana, équilibre', 'vrksasana, Gleichgewicht'],
  'seated-forward-fold': ['paschimottanasana, toe touch', 'paschimottanasana, flexion avant', 'paschimottanasana, Sitzvorbeuge'],
  'the-hundred': ['100', '100, la centaine', '100, die Hundert'],
  'roll-up': ['rolling up', 'enroulement', 'Aufrollen, Abrollen'],
  'single-leg-stretch': ['one leg at a time', 'une jambe à la fois', 'Einzelbein-Stretch, ein Bein'],
  'double-leg-stretch': ['both legs', 'les deux jambes', 'Doppelbein-Stretch, beide Beine'],
  teaser: ['V-sit, V shape', 'position en V', 'V-Sitz'],
  swimming: ['swimmer', 'nageur, nager', 'Schwimmer, schwimmen'],
  'side-lying-leg-lift': ['side leg raise, abductors', 'abducteurs, levée de jambe de côté', 'Abduktoren, Bein seitlich heben'],
  'spine-stretch-forward': ['sitting stretch, round your back', 'arrondir le dos', 'Rücken rund machen, Wirbelsäule dehnen'],
});

const split = (list) => String(list ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/**
 * What people call a thing: `near` in the rider's language and in English (many use the English word), `far` in the others.
 * @param {WordTable} table @param {string} id @param {string} lang 'en' | 'fr' | 'de'
 * @returns {{ near: string[], far: string[] }} as written
 */
export function wordsOf(table, id, lang) {
  const row = Object.hasOwn(table, id) ? table[id] : null;
  const of = (want) => LANGS.flatMap((l, i) => (row && want(l) ? split(row[i]) : []));
  const isNear = (l) => l === lang || l === 'en';
  return { near: of(isNear), far: of((l) => !isNear(l)) };
}
