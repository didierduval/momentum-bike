// Every word of the website, in the order English, French, German (French says tu, German says du).
// Change a word or a switch here, then: node tools/site/build.mjs

/** The switches. `preview`: not for search engines yet, with a small mark. `friends`: 'soon' until the app has them, then 'new': the
 * landing page, the plans and the privacy page's section on friends all follow it. */
export const SITE = {
  url: 'https://didierduval.github.io/momentum-bike/site/',
  preview: true,
  friends: 'new',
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

  'move.h': ['112 exercises. Every one moves.', '112 exercices. Tous en mouvement.', '112 Übungen. Alle in Bewegung.'],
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
  'pv.date': ['17 December 2026', '17 décembre 2026', '17. Dezember 2026'],
  'pv.device.h': ['On your device', 'Sur ton appareil', 'Auf deinem Gerät'],
  'pv.device': ['What you log is stored on your device. Without an account nobody else has it, not even us.', 'Ce que tu notes est gardé sur ton appareil. Sans compte, personne d’autre ne l’a, nous non plus.', 'Was du einträgst, liegt auf deinem Gerät. Ohne Konto hat es sonst niemand, auch wir nicht.'],
  'pv.place': ['Your location is used only while you record a walk, a run or a ride outside. The route is kept with that activity.', 'Ta position ne sert que pendant l’enregistrement d’une marche, d’une course ou d’une sortie à vélo dehors. Le parcours est gardé avec cette activité.', 'Dein Standort wird nur genutzt, während du draußen eine Runde aufzeichnest. Die Strecke bleibt bei dieser Aktivität.'],
  'pv.film': ['Film an exercise: the body tracker runs on your device. The video is not kept and goes nowhere.', 'Filmer un exercice : le suivi du corps tourne sur ton appareil. La vidéo n’est ni gardée ni envoyée.', 'Übung filmen: Die Körpererkennung läuft auf deinem Gerät. Das Video wird nicht behalten und nirgendwohin gesendet.'],
  'pv.local': ['Your AI key and your chat with the coach stay here: in no account and in no backup.', 'Ta clé IA et tes échanges avec le coach restent ici : dans aucun compte et aucune sauvegarde.', 'Dein KI-Schlüssel und dein Chat mit dem Coach bleiben hier: in keinem Konto und keiner Sicherung.'],
  'pv.sync.h': ['Account and sync, if you want them', 'Compte et synchro, si tu veux', 'Konto und Abgleich, wenn du willst'],
  'pv.google': ['You sign in with Google. Google gives us your e-mail address, your name and the address of your profile picture. We use them for the sign-in only.', 'Tu te connectes avec Google. Google nous donne ton adresse e-mail, ton nom et l’adresse de ta photo de profil. Ils ne servent qu’à la connexion.', 'Du meldest dich mit Google an. Google gibt uns deine E-Mail-Adresse, deinen Namen und die Adresse deines Profilbilds. Wir nutzen sie nur für die Anmeldung.'],
  'pv.copy': ['The sync keeps a copy of what you log: your profile with date of birth, activities with routes and pulse, workouts and plans, food, water, fasting, vitamins, weight, measurements, blood results, the heights of family members you add, and settings.', 'La synchro garde une copie de ce que tu notes : ton profil avec date de naissance, activités avec parcours et pouls, séances et plans, repas, eau, jeûne, vitamines, poids, mensurations, analyses de sang, taille des proches que tu ajoutes, et réglages.', 'Der Abgleich hält eine Kopie deiner Einträge: Profil mit Geburtsdatum, Aktivitäten mit Strecke und Puls, Workouts und Pläne, Essen, Wasser, Fasten, Vitamine, Gewicht, Maße, Blutwerte, die Größe von Angehörigen, die du hinzufügst, und Einstellungen.'],
  'pv.server': ['It is stored by Supabase in Frankfurt (EU), so that all your devices show the same. No other user can open it. Technically, whoever runs Momentum could.', 'Elle est stockée par Supabase à Francfort (UE), pour que tous tes appareils affichent la même chose. Aucun autre utilisateur ne peut l’ouvrir. L’exploitant de Momentum le pourrait techniquement.', 'Sie liegt bei Supabase in Frankfurt (EU), damit alle deine Geräte dasselbe zeigen. Kein anderer Nutzer kann sie öffnen. Wer Momentum betreibt, könnte es technisch.'],
  'pv.consent': ['The copy is kept only with your consent: one tick when you sign in. Take it back in Settings › Account: sync stops on all your devices and the copy on the server is deleted.', 'La copie n’est gardée qu’avec ton accord : une coche à la connexion. Retire-le dans Réglages › Compte : la synchro s’arrête sur tous tes appareils et la copie sur le serveur est effacée.', 'Die Kopie wird nur mit deiner Einwilligung gespeichert: ein Häkchen bei der Anmeldung. Zurücknehmen unter Einstellungen › Konto: Der Abgleich stoppt auf allen Geräten, und die Kopie auf dem Server wird gelöscht.'],
  'pv.keep': ['It stays until you delete it or your account.', 'Elle reste jusqu’à ce que tu la supprimes, ou ton compte.', 'Sie bleibt, bis du sie oder dein Konto löschst.'],
  'pv.age': ['Under 16, ask your parents before you sign in.', 'Avant 16 ans, demande à tes parents avant de te connecter.', 'Unter 16: Frag deine Eltern, bevor du dich anmeldest.'],
  'pv.only': ['Only when you use it', 'Seulement si tu t’en sers', 'Nur wenn du es nutzt'],
  'pv.what': ['What is sent', 'Ce qui est envoyé', 'Was gesendet wird'],
  'pv.where': ['To whom', 'À qui', 'An wen'],
  'pv.ai': ['AI, from 18: your question with the lines under “What I send”, the meal or label you photograph, pictures of a filmed exercise with your face covered. Never your name, e-mail, date of birth or routes, unless you type them.', 'IA, dès 18 ans : ta question et les lignes sous « Ce que j’envoie », le repas ou l’étiquette en photo, des images d’un exercice filmé, visage caché. Jamais ton nom, ton e-mail, ta date de naissance ni tes parcours, sauf si tu les écris.', 'KI, ab 18: deine Frage mit den Zeilen unter „Was ich sende“, das fotografierte Essen oder Etikett, Bilder einer gefilmten Übung mit verdecktem Gesicht. Nie Name, E-Mail, Geburtsdatum oder Strecken, außer du schreibst sie.'],
  'pv.ai.w': ['Anthropic or Google, straight from your device, with your own key and under their terms', 'Anthropic ou Google, directement depuis ton appareil, avec ta propre clé et selon leurs conditions', 'Anthropic oder Google, direkt von deinem Gerät, mit deinem eigenen Schlüssel und nach deren Bedingungen'],
  'pv.food': ['Food search online, barcode: the word or the number', 'Recherche d’aliments en ligne, code-barres : le mot ou le numéro', 'Online-Suche nach Essen, Barcode: das Wort oder die Nummer'],
  'pv.scan': ['Barcode scanner in the Android app: technical data', 'Lecteur de code-barres de l’appli Android : données techniques', 'Barcode-Scanner der Android-App: technische Daten'],
  'pv.cal': ['Add to Google Calendar: the name, the day and the time', 'Ajouter à Google Agenda : le nom, le jour et l’heure', 'In den Google Kalender: Name, Tag und Uhrzeit'],
  'pv.map': ['Map of a route: the area on screen', 'Carte d’un parcours : la zone affichée', 'Karte einer Strecke: der gezeigte Ausschnitt'],
  'pv.video': ['Ride with a video: the video you choose', 'Sortie en vidéo : la vidéo choisie', 'Fahrt mit Video: das gewählte Video'],
  'pv.health': ['Health Connect: weight, height, food, water, workouts', 'Health Connect : poids, taille, repas, eau, séances', 'Health Connect: Gewicht, Größe, Essen, Wasser, Workouts'],
  'pv.health.w': ['Other apps you allow on your Android phone', 'Les autres applis que tu autorises sur ton téléphone Android', 'Andere Apps, die du auf deinem Android-Handy erlaubst'],
  'pv.link': ['Share by link or picture: what you share is in the link or the picture itself', 'Partage par lien ou image : ce que tu partages est dans le lien ou l’image', 'Teilen per Link oder Bild: Was du teilst, steckt im Link oder im Bild selbst'],
  'pv.link.w': ['Whoever you send it to', 'La personne à qui tu l’envoies', 'Wem du es schickst'],
  'pv.web.h': ['Opening the app and this website', 'Ouvrir l’appli et ce site', 'App und Website öffnen'],
  'pv.site': ['Both come from GitHub Pages; GitHub sees your IP address to deliver them. No cookies of ours, no counting of visits, no advertising.', 'Les deux viennent de GitHub Pages ; GitHub voit ton adresse IP pour te les envoyer. Pas de cookies de notre part, pas de mesure d’audience, pas de publicité.', 'Beides kommt von GitHub Pages; GitHub sieht deine IP-Adresse, um es auszuliefern. Keine eigenen Cookies, keine Zählung von Besuchen, keine Werbung.'],
  'pv.usa': ['GitHub, Google and Anthropic also work in the USA.', 'GitHub, Google et Anthropic travaillent aussi aux États-Unis.', 'GitHub, Google und Anthropic arbeiten auch in den USA.'],

  // privacy, only once SITE.friends is 'new'
  'pv.fr.h': ['Friends, if you join', 'Amis, si tu t’inscris', 'Freunde, wenn du mitmachst'],
  'pv.fr.who': ['From 16. Of your date of birth we keep only two days: your 16th and your 18th birthday. At 16 and 17 only friends see you, and what you share then stays for them. We store the name, the handle and the face you choose, your friends, groups and challenges.', 'Dès 16 ans. De ta date de naissance, nous ne gardons que deux jours : tes 16 ans et tes 18 ans. À 16 et 17 ans, seuls tes amis te voient, et ce que tu partages alors reste pour eux. Nous gardons le nom, le pseudo et le visage que tu choisis, tes amis, groupes et défis.', 'Ab 16. Von deinem Geburtsdatum behalten wir nur zwei Tage: deinen 16. und deinen 18. Geburtstag. Mit 16 und 17 sehen dich nur Freunde, und was du dann teilst, bleibt bei ihnen. Wir speichern den Namen, das Kürzel und das Gesicht, die du wählst, deine Freunde, Gruppen und Challenges.'],
  'pv.fr.young': ['Under 18, we also keep those two days with a one-way code of your Google sign-in until you turn 18, even after the account is deleted, so that a new account cannot change them.', 'Avant 18 ans, nous gardons aussi ces deux jours avec un code à sens unique de ta connexion Google jusqu’à tes 18 ans, même après la suppression du compte, pour qu’un nouveau compte ne les change pas.', 'Unter 18 behalten wir die zwei Tage bis zu deinem 18. Geburtstag auch mit einem Einweg-Code deiner Google-Anmeldung, auch nach dem Löschen des Kontos, damit ein neues Konto sie nicht ändert.'],
  'pv.fr.share': ['What you share, you choose, and who sees it: the activity with its time, distance and sets, a badge, a goal in percent, your words, a picture or a video. A route is only a drawing, without its place.', 'Tu choisis ce que tu partages et qui le voit : l’activité avec durée, distance et séries, un badge, un objectif en pourcentage, tes mots, une photo ou une vidéo. Un parcours n’est qu’un dessin, sans son lieu.', 'Du wählst, was du teilst und wer es sieht: die Aktivität mit Zeit, Distanz und Sätzen, ein Abzeichen, ein Ziel in Prozent, deine Worte, ein Bild oder Video. Eine Strecke ist nur eine Zeichnung, ohne ihren Ort.'],
  'pv.fr.ch': ['In a challenge the others see your number, updated after each activity.', 'Dans un défi, les autres voient ton chiffre, mis à jour après chaque activité.', 'In einer Challenge sehen die anderen deine Zahl, nach jeder Aktivität aktualisiert.'],
  'pv.fr.never': ['Never shared as data: weight, food, fasting, vitamins, blood results, measurements, pulse.', 'Jamais partagés comme données : poids, repas, jeûne, vitamines, analyses de sang, mensurations, pouls.', 'Nie als Daten geteilt: Gewicht, Essen, Fasten, Vitamine, Blutwerte, Maße, Puls.'],
  'pv.fr.live': ['If you allow it, friends see that you train, never where. That is gone when you stop; cheers are gone after an hour.', 'Si tu l’autorises, tes amis voient que tu t’entraînes, jamais où. C’est effacé quand tu arrêtes ; les bravos, après une heure.', 'Wenn du es erlaubst, sehen Freunde, dass du trainierst, nie wo. Das ist weg, wenn du aufhörst; Applaus nach einer Stunde.'],
  'pv.fr.rules': ['Be kind, share only what is yours, and nobody naked or hurt. Report or block with ⋯. What is reported, we look at and may remove.', 'Sois bienveillant, ne partage que ce qui est à toi, et personne de nu ou de blessé. Signale ou bloque avec ⋯. Nous regardons les signalements et pouvons retirer un contenu.', 'Sei freundlich, teile nur, was dir gehört, und niemanden nackt oder verletzt. Melde oder blockiere mit ⋯. Gemeldetes sehen wir uns an und können es entfernen.'],
  'pv.fr.out': ['If we close somebody out for breaking the rules, we keep one-way codes of their account and sign-ins, so that they cannot come back. They name nobody and stay after the account is deleted.', 'Si nous excluons quelqu’un pour non-respect des règles, nous gardons des codes à sens unique de son compte et de ses connexions, pour qu’il ne revienne pas. Ils ne désignent personne et restent après la suppression du compte.', 'Schließen wir jemanden wegen Regelverstößen aus, behalten wir Einweg-Codes seines Kontos und seiner Anmeldungen, damit er nicht zurückkommt. Sie nennen niemanden und bleiben nach dem Löschen des Kontos.'],
  'pv.fr.leave': ['“Leave” deletes your profile, friends, shares, pictures, videos and comments. Until you delete the account we keep the two days, whom you blocked or reported, a confirmed report on your shares, and today’s counts against floods.', '« Quitter » efface ton profil, tes amis, partages, photos, vidéos et commentaires. Jusqu’à la suppression du compte, nous gardons les deux jours, qui tu as bloqué ou signalé, un signalement confirmé sur tes partages et les compteurs du jour contre les abus.', '„Verlassen“ löscht dein Profil, deine Freunde, Beiträge, Fotos, Videos und Kommentare. Bis du das Konto löschst, behalten wir die zwei Tage, wen du blockiert oder gemeldet hast, eine bestätigte Meldung zu deinen Beiträgen und die Tageszähler gegen Missbrauch.'],

  'pv.delete.h': ['Delete', 'Effacer', 'Löschen'],
  'pv.delete.account': ['Your account and its copy on the server: Settings › Account › Delete account', 'Ton compte et sa copie sur le serveur : Réglages › Compte › Supprimer le compte', 'Dein Konto und seine Kopie auf dem Server: Einstellungen › Konto › Konto löschen'],
  'pv.delete.device': ['Everything on this device: Settings › Backup & data › Delete all data', 'Tout ce qui est sur cet appareil : Réglages › Sauvegarde et données › Supprimer toutes les données', 'Alles auf diesem Gerät: Einstellungen › Sicherung & Daten › Alle Daten löschen'],
  'pv.delete.mail': ['Without the app: write to', 'Sans l’appli : écris à', 'Ohne die App: Schreib an'],
  'pv.rights.h': ['Your rights', 'Tes droits', 'Deine Rechte'],
  'pv.rights': ['See, correct, export or delete your data, or stop the sync: you can do it in the app, or ask us. You can also complain to your data protection authority.', 'Voir, corriger, exporter ou effacer tes données, ou arrêter la synchro : fais-le dans l’appli ou demande-nous. Tu peux aussi saisir l’autorité de protection des données.', 'Daten sehen, berichtigen, exportieren oder löschen oder den Abgleich beenden: in der App, oder frag uns. Du kannst dich auch bei der Datenschutzbehörde beschweren.'],
  'pv.why': ['We store your copy because you ask for it by signing in, health data only with your consent (GDPR Art. 6 and 9).', 'Nous gardons ta copie parce que tu la demandes en te connectant, les données de santé seulement avec ton accord (RGPD art. 6 et 9).', 'Wir speichern deine Kopie, weil du sie mit der Anmeldung verlangst, Gesundheitsdaten nur mit deiner Einwilligung (DSGVO Art. 6 und 9).'],
  'pv.never': ['Never: selling data, advertising profiles, health data for partners.', 'Jamais : vente de données, profils publicitaires, données de santé aux partenaires.', 'Nie: Datenverkauf, Werbeprofile, Gesundheitsdaten für Partner.'],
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
