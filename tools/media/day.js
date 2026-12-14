// A made-up person's made-up month for the pictures and films (shots.mjs, video.mjs): nobody's real values, in English,
// French or German. Runs in the page of a local server on an address with ?db=media… and nowhere else.

const DAY = 86_400_000;

/** Foods: name per language, amount, unit, kcal, protein, carbs, fat. */
const FOODS = {
  porridge: [['Porridge with berries', 'Porridge aux fruits rouges', 'Porridge mit Beeren'], 320, 'g', 340, 13, 51, 8],
  banana: [['Banana', 'Banane', 'Banane'], 120, 'g', 107, 1, 24, 0],
  bread: [['Wholemeal bread', 'Pain complet', 'Vollkornbrot'], 80, 'g', 198, 8, 34, 3],
  eggs: [['Boiled eggs', 'Œufs durs', 'Gekochte Eier'], 2, 'piece', 156, 13, 1, 11],
  soup: [['Lentil soup', 'Soupe de lentilles', 'Linsensuppe'], 400, 'g', 360, 21, 48, 8],
  salad: [['Chicken salad', 'Salade au poulet', 'Hähnchensalat'], 350, 'g', 430, 38, 14, 24],
  yogurt: [['Yogurt', 'Yaourt', 'Joghurt'], 125, 'g', 76, 5, 6, 4],
  pasta: [['Tomato pasta', 'Pâtes à la tomate', 'Nudeln mit Tomatensoße'], 380, 'g', 520, 17, 88, 10],
  salmon: [['Salmon with rice', 'Saumon et riz', 'Lachs mit Reis'], 400, 'g', 610, 37, 58, 24],
  apple: [['Apple', 'Pomme', 'Apfel'], 150, 'g', 78, 0, 18, 0],
  almonds: [['Almonds', 'Amandes', 'Mandeln'], 25, 'g', 145, 5, 2, 12],
};
const MENU = { breakfast: [['porridge', 'banana'], ['bread', 'eggs']], lunch: [['salad', 'yogurt'], ['soup', 'bread']],
  snack: [['apple', 'almonds']], dinner: [['pasta'], ['salmon']] };
const PILLS = [['Vitamin D', 'Vitamine D', 'Vitamin D'], ['Magnesium', 'Magnésium', 'Magnesium'], ['Omega-3', 'Oméga-3', 'Omega-3']];
const RIDES = [[['Easy spin', 'Tour tranquille', 'Lockere Runde'], 30, 112], [['Hill repeats', 'Côtes répétées', 'Bergintervalle'], 40, 158],
  [['Steady ride', 'Allure régulière', 'Gleichmäßige Fahrt'], 45, 136], [['Pyramid', 'Pyramide', 'Pyramide'], 35, 149]];

/** @param {{ lang?: 'en'|'fr'|'de', theme?: 'dark'|'light' }} [o] */
export async function fill({ lang = 'en', theme = 'dark' } = {}) {
  if (!/[?&]db=media/.test(location.search) || !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    throw new Error('Only on a local ?db=media… address: this writes over the data.');
  }
  const ctx = globalThis.__momentum;
  const L = Math.max(0, ['en', 'fr', 'de'].indexOf(lang));
  const now = Date.now();
  const at = (ago, h, m = 0) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ago, h, m).getTime(); };
  const key = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  let s = 40;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

  await ctx.saveSettings({ onboarded: true, profileSkipped: false, language: lang, display: { theme, figures: 'animated' }, data: { lastBackupAt: now },
    profile: { name: '', weightKg: 76.1, heightCm: 180, birthDate: '1990-05-20', sex: 'male', lifestyle: 'mixed', ftp: 165, maxHr: 186, heightSet: true },
    goals: { weeklyMinutes: 150, strengthDays: 2, weight: { kg: 74, by: 'rate', rateKg: 0.25, fromKg: 78.6, fromAt: at(60, 8) } } });

  // ten weeks of rides and workouts
  let n = 0;
  for (let d = 70; d >= 1; d -= 1) {
    const wd = new Date(at(d, 12)).getDay();
    if (wd === 2 || wd === 6 || (wd === 4 && d % 3) || (wd === 3 && d < 3)) {
      const [names, min, watt] = RIDES[n % RIDES.length];
      n += 1;
      const w = Math.round(watt + (70 - d) / 5);
      const ride = { id: `m-r${d}`, startedAt: at(d, 18, 10), endedAt: at(d, 18, 10 + min), name: names[L], notes: '', rpe: 5 + (n % 3), source: 'bike',
        device: { name: 'Exercise bike', protocol: 'ftms' }, laps: [], schema: 2,
        summary: { movingSec: min * 60, elapsedSec: min * 60 + 40, distanceM: Math.round(min * (330 + w * 0.8)), avgPower: w, maxPower: w + 74,
          normalizedPower: w + 8, avgCadence: 80 + (n % 5), maxCadence: 101, avgHr: 124 + (w / 8 | 0), maxHr: 162, kcal: Math.round(w * min * 0.0625 * 1.02),
          avgSpeedKmh: 24 + w / 40, trainingLoad: Math.round(min * (w / 165) ** 2 * 1.6),
          zoneSec: { z1: min * 9, z2: min * 22, z3: min * 18, z4: min * 9, z5: min * 2 } } };
      await ctx.db.rides.put(ride, null).catch(() => {});
    }
    if (wd === 1 || wd === 5) {
      const ex = (id) => ({ ex: id, status: 'done', reps: 12 });
      await ctx.db.rides.put({ id: `m-s${d}`, kind: 'strength', schema: 3, startedAt: at(d, 7, 5), endedAt: at(d, 7, 27), source: 'timer', name: null,
        summary: { movingSec: 1320, elapsedSec: 1320, workSec: 720, sets: 9, kcal: 118 }, laps: [],
        strength: { v: 1, workout: { id: 'st-full-body', exercises: [] }, sets: [ex('squat'), ex('push-up'), ex('plank'), ex('squat'), ex('push-up'), ex('plank'), ex('squat'), ex('push-up'), ex('plank')] } }, null).catch(() => {});
    }
  }

  // a plan of their own: Thursday is yoga, the weekend has the long ride
  const days = (byDay) => ({ start: key(at(63, 12)), freq: 'week', every: 1, days: byDay, end: 'never' });
  await ctx.library.update((lib) => ({ ...lib, plans: [{ id: 'mp-media', name: ['My week', 'Ma semaine', 'Meine Woche'][L], paused: false, createdAt: at(63, 9), updatedAt: at(63, 9), entries: [
    { id: 'e1', what: { type: 'strength', id: 'st-full-body' }, rule: days(['MO', 'FR']) },
    { id: 'e2', what: { type: 'bike', id: 'hill-repeats' }, rule: days(['TU']) },
    { id: 'e3', what: { type: 'strength', id: 'st-yoga-flow' }, rule: days(['TH']) },
    { id: 'e4', what: { type: 'bike', id: 'endurance-45' }, rule: days(['SA']) }] }] }));

  // weight and tape
  await ctx.weights.update((rec) => ({ ...rec, entries: Array.from({ length: 21 }, (_, i) => ({ id: `m-w${i}`, at: at(60 - i * 3, 7, 20),
    kg: Math.round((78.6 - i * 0.12 + (rnd() - 0.5) * 0.45) * 10) / 10, waistCm: null })) }));
  const H = ctx.health;
  await H.measures.update(() => [0, 1, 2, 3].map((i) => ({ id: `m-t${i}`, at: at(75 - i * 24, 7, 30), waistCm: 88 - i * 1.3, chestCm: 101 + i * 0.4, armCm: 32 + i * 0.4,
    hipsCm: 101 - i * 0.8, thighCm: null, calfCm: null, neckCm: 39 })));

  // drinks
  const water = [];
  for (let d = 30; d >= 0; d -= 1) {
    for (let i = 0, k = d === 0 ? 6 : 6 + Math.floor(rnd() * 3); i < k; i += 1) {
      water.push({ id: `m-wa${d}-${i}`, at: at(d, 7 + Math.floor(i * 1.7), (i * 17) % 60), ml: [250, 300, 250, 200, 400, 250][(d + i) % 6], drink: i === 1 ? 'coffee' : i === 4 ? 'tea' : 'water' });
    }
  }
  await H.water.update(() => water.filter((e) => e.at <= now).sort((a, b) => a.at - b.at));

  // meals
  const food = [];
  for (let d = 29; d >= 0; d -= 1) {
    for (const [meal, h] of [['breakfast', 7], ['lunch', 12], ['snack', 16], ['dinner', 19]]) {
      if (meal === 'snack' && d % 3 === 1) continue;
      MENU[meal][d % MENU[meal].length].forEach((id, i) => {
        const [names, amount, unit, kcal, protein, carbs, fat] = FOODS[id];
        food.push({ id: `m-f${d}-${meal}-${i}`, at: at(d, h, 30 + i), meal, name: names[L], amount, unit, src: 'list', ref: null,
          n: { kcal, protein, carbs, fat, fiber: 4, sugar: 6, salt: 0.5 } });
      });
    }
  }
  await H.food.update(() => food.filter((e) => e.at <= now));

  // fasts: one runs since last night's dinner was long over (the pictures show the early evening: an afternoon start)
  const fasts = [];
  for (let d = 28; d >= 1; d -= 1) if (d % 6) fasts.push({ id: `m-fa${d}`, at: at(d + 1, 20, (d % 4) * 10), end: at(d + 1, 20, (d % 4) * 10) + [16.2, 15.4, 16.6, 16, 16.9, 17][d % 6] * 3_600_000, goalH: 16 });
  fasts.push({ id: 'm-fa0', at: now - 12.4 * 3_600_000, end: null, goalH: 16 });
  await H.fasts.update(() => fasts.filter((f, i) => i === fasts.length - 1 || f.end <= fasts[i + 1].at));
  await ctx.saveSettings({ health: { fasting: { ...ctx.settings.health.fasting, plan: '16:8', noted: true } } });

  // vitamins
  const pills = [{ dose: 20, unit: 'µg', times: ['08:00'] }, { dose: 200, unit: 'mg', times: ['21:00'] }, { dose: 1, unit: 'capsule', times: ['12:30'] }]
    .map((p, i) => ({ id: `m-s${i}`, at: at(40, 8, i), name: PILLS[i][L], days: null, off: false, ...p }));
  await H.supplements.update(() => pills);
  const doses = [];
  for (let d = 27; d >= 0; d -= 1) {
    for (const p of pills) {
      const [h, m] = p.times[0].split(':').map(Number);
      if (at(d, h, m + 4) <= now && (d < 3 || rnd() > 0.1)) doses.push({ id: `m-d${d}-${p.id}`, at: at(d, h, m + 4), sid: p.id, day: key(at(d, 12)), time: p.times[0], skipped: false });
    }
  }
  await H.doses.update(() => doses);

  // a made-up child who grows
  await H.people.update(() => [{ id: 'm-p1', at: at(30, 10), name: 'Mika', sex: 'm', birthDate: new Date(now - 11.4 * 365.25 * DAY).toISOString().slice(0, 10) }]);
  await H.heights.update(() => [[1460, 126.4], [1095, 131.9], [730, 137.6], [365, 143.4], [180, 146.1], [9, 148.8]].map(([ago, cm], i) => ({ id: `m-h${i}`, at: at(ago, 9, 30), who: 'm-p1', cm })));
  await ctx.saveSettings({ health: { setup: { ...ctx.settings.health.setup, card: false }, height: { ...ctx.settings.health.height, person: 'm-p1' } } });
  return true;
}
