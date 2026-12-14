// Every word of the website, in the order English, French, German (French says tu, German says du).
// Change a word or a switch here, then: node tools/site/build.mjs

/** The switches. `preview`: not for search engines yet, with a small mark. `friends`: 'soon' until the app has them, then 'new'. */
export const SITE = {
  url: 'https://didierduval.github.io/momentum-bike/site/',
  preview: true,
  friends: 'soon',
  // the owner's details (imprint, contact): null leaves a marked blank on the page
  owner: { name: null, street: null, city: null, country: null, email: null, vat: null },
};

export const LANGS = ['en', 'fr', 'de'];
export const PAGES = ['index', 'plans', 'partners', 'privacy', 'imprint'];

const T = {
  // head of each page: what a browser tab, a search engine and a shared link show
  'index.title': ['Momentum: your whole day in one app', 'Momentum : toute ta journée dans une appli', 'Momentum: dein ganzer Tag in einer App'],
  'index.desc': ['Training, food, water, fasting, vitamins and weight in one app. Free to start, works offline, no account needed, no ads.',
    'Sport, repas, eau, jeûne, vitamines et poids dans une seule appli. Gratuit pour commencer, marche hors ligne, sans compte, sans pub.',
    'Training, Essen, Wasser, Fasten, Vitamine und Gewicht in einer App. Kostenlos starten, läuft offline, ohne Konto, ohne Werbung.'],
  'plans.title': ['Plans and prices · Momentum', 'Formules et prix · Momentum', 'Tarife und Preise · Momentum'],
  'plans.desc': ['Free, Plus, Pro, Family and Team side by side.', 'Gratuit, Plus, Pro, Famille et Équipe côte à côte.', 'Gratis, Plus, Pro, Familie und Team im Vergleich.'],
  'partners.title': ['For partners and companies · Momentum', 'Pour partenaires et entreprises · Momentum', 'Für Partner und Firmen · Momentum'],
  'partners.desc': ['Challenges, training plans, team licences and bundles with Momentum.', 'Défis, plans d’entraînement, licences d’équipe et offres groupées avec Momentum.', 'Challenges, Trainingspläne, Team-Lizenzen und Bundles mit Momentum.'],
  'privacy.title': ['Privacy · Momentum', 'Vie privée · Momentum', 'Datenschutz · Momentum'],
  'privacy.desc': ['What stays on your device, and what leaves it only when you say so.', 'Ce qui reste sur ton appareil, et ce qui n’en sort que si tu le veux.', 'Was auf deinem Gerät bleibt und was es nur verlässt, wenn du willst.'],
  'imprint.title': ['Imprint · Momentum', 'Mentions légales · Momentum', 'Impressum · Momentum'],
  'imprint.desc': ['Who is behind Momentum.', 'Qui est derrière Momentum.', 'Wer hinter Momentum steht.'],

  // frame
  start: ['Start free', 'Commencer gratuitement', 'Kostenlos starten'],
  'start.short': ['Start free', 'Commencer', 'Starten'],
  plans: ['Plans', 'Formules', 'Tarife'],
  partners: ['Partners', 'Partenaires', 'Partner'],
  privacy: ['Privacy', 'Vie privée', 'Datenschutz'],
  imprint: ['Imprint', 'Mentions légales', 'Impressum'],
  preview: ['Preview', 'Aperçu', 'Vorschau'],
  skip: ['To the content', 'Aller au contenu', 'Zum Inhalt'],
  language: ['Language', 'Langue', 'Sprache'],
  medical: ['Momentum informs. It is not a medical device and does not replace a doctor.', 'Momentum informe. Ce n’est pas un dispositif médical et cela ne remplace pas un médecin.', 'Momentum informiert. Es ist kein Medizinprodukt und ersetzt keine Ärztin und keinen Arzt.'],
  soon: ['coming', 'bientôt', 'bald'],
  new: ['new', 'nouveau', 'neu'],

  // landing
  h1: ['Your whole day.<br>One app.', 'Toute ta journée.<br>Une seule appli.', 'Dein ganzer Tag.<br>Eine App.'],
  dial: ['A day as a 24-hour clock: weigh-in and vitamins in the morning, water all day, lunch, training at six, dinner, then the fast overnight.',
    'Une journée sur un cadran de 24 heures : pesée et vitamines le matin, de l’eau toute la journée, le déjeuner, le sport à dix-huit heures, le dîner, puis le jeûne de la nuit.',
    'Ein Tag als 24-Stunden-Uhr: morgens Wiegen und Vitamine, den ganzen Tag Wasser, Mittagessen, um sechs Training, Abendessen, dann das Fasten über Nacht.'],
  'fact.offline': ['Works offline', 'Marche hors ligne', 'Läuft offline'],
  'fact.account': ['No account needed', 'Sans compte', 'Ohne Konto'],
  'fact.ads': ['No ads', 'Sans pub', 'Keine Werbung'],

  'move.h': ['88 exercises. Every one moves.', '88 exercices. Tous en mouvement.', '88 Übungen. Alle in Bewegung.'],
  'move.fig': ['A figure shows: {x}', 'Une silhouette montre : {x}', 'Eine Figur zeigt: {x}'],
  'ride.h': ['Live from your machine', 'En direct de ta machine', 'Live von deinem Gerät'],
  'ride.p': ['Bike, treadmill, rower, cross-trainer, heart-rate strap: over Bluetooth.', 'Vélo, tapis, rameur, elliptique, ceinture cardio : en Bluetooth.', 'Rad, Laufband, Rudergerät, Crosstrainer, Pulsgurt: über Bluetooth.'],
  'eat.h': ['Logged in two taps', 'Noté en deux gestes', 'In zwei Tipps notiert'],
  'eat.p': ['Food, water, fasting, vitamins.', 'Repas, eau, jeûne, vitamines.', 'Essen, Wasser, Fasten, Vitamine.'],
  'body.h': ['The trend, not the day', 'La tendance, pas le jour', 'Der Trend, nicht der Tag'],
  'body.p': ['Weight, measurements, and growth charts for children.', 'Poids, mensurations, et courbes de croissance pour les enfants.', 'Gewicht, Maße und Wachstumskurven für Kinder.'],
  'plan.h': ['A week that fits you', 'Une semaine à ta mesure', 'Eine Woche, die passt'],
  'plan.p': ['Three minutes of questions, then your goals and your training week are ready.', 'Trois minutes de questions, puis tes objectifs et ta semaine de sport sont prêts.', 'Drei Minuten Fragen, dann stehen deine Ziele und deine Trainingswoche.'],
  'coach.h': ['An AI coach, if you want one', 'Un coach IA, si tu veux', 'Ein KI-Coach, wenn du willst'],
  'coach.p': ['With your own Claude or Gemini key. You see every line it gets.', 'Avec ta propre clé Claude ou Gemini. Tu vois chaque ligne envoyée.', 'Mit deinem eigenen Claude- oder Gemini-Schlüssel. Du siehst jede Zeile, die er bekommt.'],
  'film.h': ['Film it, keep it', 'Filme, garde', 'Filmen, behalten'],
  'film.p': ['A short video becomes an exercise of your own.', 'Une courte vidéo devient ton propre exercice.', 'Aus einem kurzen Video wird deine eigene Übung.'],
  'friends.h': ['Better together', 'Mieux à plusieurs', 'Zusammen besser'],
  'friends.p': ['Friends, cheers and challenges.', 'Amis, bravos et défis.', 'Freunde, Applaus und Challenges.'],
  'yours.h': ['Your data stays yours', 'Tes données restent à toi', 'Deine Daten bleiben deine'],
  'yours.device': ['Kept on your device', 'Gardées sur ton appareil', 'Auf deinem Gerät'],
  'yours.sell': ['Never sold', 'Jamais vendues', 'Nie verkauft'],
  'yours.sync': ['Sync only if you sign in', 'Synchro seulement avec un compte', 'Abgleich nur mit Konto'],
  'yours.delete': ['Export or delete any time', 'À exporter ou effacer quand tu veux', 'Jederzeit exportieren oder löschen'],
  'where.h': ['Where it runs', 'Où ça marche', 'Wo es läuft'],
  'where.phone': ['Android phone, in Chrome', 'Téléphone Android, dans Chrome', 'Android-Handy, in Chrome'],
  'where.computer': ['Computer, in Chrome or Edge', 'Ordinateur, dans Chrome ou Edge', 'Computer, in Chrome oder Edge'],
  'where.play': ['Android app', 'Appli Android', 'Android-App'],
  'where.ios': ['iPhone', 'iPhone', 'iPhone'],
  'where.tablet': ['iPad and tablets', 'iPad et tablettes', 'iPad und Tablets'],
  now: ['now', 'disponible', 'jetzt'],
  compare: ['Compare everything', 'Tout comparer', 'Alles vergleichen'],
  'end.h': ['Start with today.', 'Commence aujourd’hui.', 'Fang heute an.'],
  scan: ['Open it on your phone', 'Ouvre-la sur ton téléphone', 'Auf dem Handy öffnen'],

  // plans
  'plans.h': ['Start free. Add what you need.', 'Commence gratuitement. Ajoute ce qu’il te faut.', 'Kostenlos starten. Dazunehmen, was du brauchst.'],
  'plans.notyet': ['Nothing can be bought yet. Today everything in the app is free.', 'Rien ne s’achète pour l’instant. Aujourd’hui, tout est gratuit dans l’appli.', 'Noch kann man nichts kaufen. Heute ist in der App alles kostenlos.'],
  'plans.trial': ['{days} days of {level} to try. They end by themselves.', '{days} jours de {level} pour essayer. Ils s’arrêtent tout seuls.', '{days} Tage {level} zum Ausprobieren. Sie enden von selbst.'],
  month: ['Monthly', 'Par mois', 'Monatlich'],
  year: ['Yearly', 'Par an', 'Jährlich'],
  'per.month': ['a month', 'par mois', 'im Monat'],
  'per.year': ['a year', 'par an', 'im Jahr'],
  'per.monthly': ['≈ {price} a month', '≈ {price} par mois', '≈ {price} im Monat'],
  request: ['On request', 'Sur demande', 'Auf Anfrage'],
  upto: ['up to {n}', 'jusqu’à {n}', 'bis zu {n}'],
  yes: ['included', 'inclus', 'enthalten'],
  no: ['not included', 'non inclus', 'nicht enthalten'],
  feature: ['Feature', 'Fonction', 'Funktion'],
  noplans: ['The plans cannot be shown right now.', 'Impossible d’afficher les formules pour l’instant.', 'Die Tarife lassen sich gerade nicht anzeigen.'],
  billing: ['How you would pay', 'Rythme de paiement', 'Zahlungsweise'],

  // partners
  'partners.h': ['Get people moving with you', 'Fais bouger les gens avec toi', 'Bring Menschen mit in Bewegung'],
  'offer.challenge.h': ['Sponsored challenge', 'Défi sponsorisé', 'Gesponserte Challenge'],
  'offer.challenge.p': ['Your name on a month everybody can join.', 'Ton nom sur un mois ouvert à tous.', 'Dein Name auf einem Monat, bei dem alle mitmachen können.'],
  'offer.plan.h': ['Training plan with your name', 'Plan d’entraînement à ton nom', 'Trainingsplan mit deinem Namen'],
  'offer.plan.p': ['Your know-how as a plan people follow at home.', 'Ton savoir-faire dans un plan à suivre chez soi.', 'Dein Wissen als Plan, dem man zu Hause folgt.'],
  'offer.team.h': ['Team licence', 'Licence d’équipe', 'Team-Lizenz'],
  'offer.team.p': ['For companies, clubs, studios. Everybody’s numbers stay private.', 'Pour entreprises, clubs, studios. Les chiffres de chacun restent privés.', 'Für Firmen, Vereine, Studios. Die Zahlen jedes Einzelnen bleiben privat.'],
  'offer.bundle.h': ['Bundle', 'Offre groupée', 'Bundle'],
  'offer.bundle.p': ['Momentum Pro in the box with your bike, band or mat.', 'Momentum Pro dans la boîte avec ton vélo, ton élastique ou ton tapis.', 'Momentum Pro im Karton mit deinem Rad, Band oder deiner Matte.'],
  'never.h': ['What we never give', 'Ce qu’on ne donne jamais', 'Was wir nie hergeben'],
  'never.data': ['Health data', 'Des données de santé', 'Gesundheitsdaten'],
  'never.ads': ['Advertising in a workout', 'De la pub pendant une séance', 'Werbung im Workout'],
  'never.person': ['Who did what', 'Qui a fait quoi', 'Wer was getan hat'],
  'aff.h': ['Recommend it', 'Recommande-la', 'Weiterempfehlen'],
  'aff.p': ['Your own link and QR code, a share of each sale. Starts when plans can be bought.', 'Ton lien et ton QR code, une part de chaque vente. Dès que les formules s’achètent.', 'Dein eigener Link und QR-Code, ein Anteil an jedem Verkauf. Startet, sobald man Tarife kaufen kann.'],
  'contact.h': ['Talk to us', 'Parlons-en', 'Sprich mit uns'],
  'contact.blank': ['E-mail address', 'Adresse e-mail', 'E-Mail-Adresse'],

  // privacy
  'privacy.h': ['It stays with you', 'Ça reste chez toi', 'Es bleibt bei dir'],
  draft: ['Draft, to be checked by a lawyer before sales start.', 'Brouillon, à faire vérifier par un juriste avant les ventes.', 'Entwurf, vor dem Verkaufsstart juristisch zu prüfen.'],
  'pv.device': ['What you log is stored on your device. Without an account nobody else has it, not even us.', 'Ce que tu notes est gardé sur ton appareil. Sans compte, personne d’autre ne l’a, nous non plus.', 'Was du einträgst, liegt auf deinem Gerät. Ohne Konto hat es sonst niemand, auch wir nicht.'],
  'pv.site': ['This website uses no cookies, counts no visits and loads nothing from other companies. It is hosted on GitHub Pages; GitHub sees your IP address to deliver it.', 'Ce site n’utilise pas de cookies, ne compte pas les visites et ne charge rien d’autres entreprises. Il est hébergé par GitHub Pages ; GitHub voit ton adresse IP pour te l’envoyer.', 'Diese Website nutzt keine Cookies, zählt keine Besuche und lädt nichts von anderen Firmen. Sie liegt bei GitHub Pages; GitHub sieht deine IP-Adresse, um sie auszuliefern.'],
  'pv.only': ['Only when you switch it on', 'Seulement si tu l’actives', 'Nur wenn du es einschaltest'],
  'pv.what': ['What', 'Quoi', 'Was'],
  'pv.where': ['Who gets it', 'Qui le reçoit', 'Wer es bekommt'],
  'pv.sync': ['Account and sync: your e-mail and what you log', 'Compte et synchro : ton e-mail et ce que tu notes', 'Konto und Abgleich: deine E-Mail und deine Einträge'],
  'pv.sync.w': ['Google (sign-in), Supabase in Frankfurt (your private copy)', 'Google (connexion), Supabase à Francfort (ta copie privée)', 'Google (Anmeldung), Supabase in Frankfurt (deine private Kopie)'],
  'pv.ai': ['AI coach: the lines shown under “What I send”', 'Coach IA : les lignes affichées sous « Ce que j’envoie »', 'KI-Coach: die Zeilen unter „Was ich sende“'],
  'pv.ai.w': ['Anthropic or Google, with your own key', 'Anthropic ou Google, avec ta propre clé', 'Anthropic oder Google, mit deinem eigenen Schlüssel'],
  'pv.food': ['Food search online, barcode: the word or the number', 'Recherche d’aliments en ligne, code-barres : le mot ou le numéro', 'Online-Suche nach Essen, Barcode: das Wort oder die Nummer'],
  'pv.map': ['Map of a route: the area on screen', 'Carte d’un parcours : la zone affichée', 'Karte einer Strecke: der gezeigte Ausschnitt'],
  'pv.video': ['Scenic ride: the video you choose', 'Sortie en vidéo : la vidéo choisie', 'Fahrt mit Video: das gewählte Video'],
  'pv.health': ['Health Connect: weight, height, food, water, workouts', 'Health Connect : poids, taille, repas, eau, séances', 'Health Connect: Gewicht, Größe, Essen, Wasser, Workouts'],
  'pv.health.w': ['Your Android phone', 'Ton téléphone Android', 'Dein Android-Handy'],
  'pv.never': ['Never: selling data, advertising profiles, health data for partners.', 'Jamais : vente de données, profils publicitaires, données de santé aux partenaires.', 'Nie: Datenverkauf, Werbeprofile, Gesundheitsdaten für Partner.'],
  'pv.rights': ['See, export or delete everything in the app: Settings › Backup & data. Delete the account and its copy: Settings › Account. You can also complain to your data protection authority.', 'Vois, exporte ou efface tout dans l’appli : Réglages › Sauvegarde et données. Supprime le compte et sa copie : Réglages › Compte. Tu peux aussi saisir l’autorité de protection des données.', 'Sieh, exportiere oder lösche alles in der App: Einstellungen › Sicherung & Daten. Konto samt Kopie löschen: Einstellungen › Konto. Du kannst dich auch bei der Datenschutzbehörde beschweren.'],
  'pv.who': ['Responsible: see the imprint.', 'Responsable : voir les mentions légales.', 'Verantwortlich: siehe Impressum.'],

  // imprint
  'im.name': ['Name', 'Nom', 'Name'],
  'im.street': ['Street and number', 'Rue et numéro', 'Straße und Nummer'],
  'im.city': ['Postcode and town', 'Code postal et ville', 'Postleitzahl und Ort'],
  'im.country': ['Country', 'Pays', 'Land'],
  'im.email': ['E-mail', 'E-mail', 'E-Mail'],
  'im.vat': ['VAT number, if there is one', 'Numéro de TVA, s’il existe', 'USt-IdNr., falls vorhanden'],
  'im.host': ['Hosting: GitHub, Inc., 88 Colin P Kelly Jr Street, San Francisco, CA 94107, USA', 'Hébergeur : GitHub, Inc., 88 Colin P Kelly Jr Street, San Francisco, CA 94107, États-Unis', 'Hosting: GitHub, Inc., 88 Colin P Kelly Jr Street, San Francisco, CA 94107, USA'],
  'im.blank': ['to fill in', 'à compléter', 'noch ausfüllen'],
};

/** The words of one language. @param {'en'|'fr'|'de'} lang @returns {(key: string, vars?: object) => string} */
export function words(lang) {
  const i = LANGS.indexOf(lang);
  return (key, vars = {}) => {
    if (!T[key]) throw new Error(`no text: ${key}`);
    return T[key][i].replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
  };
}

export const TEXTS = T;
