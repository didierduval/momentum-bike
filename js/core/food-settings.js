// Settings of the food tracker (4.0): settings.health.food, one value (one cloud doc). Pure and import-free, so
// js/core/settings.js can read it while it loads.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const inRange = (v, min, max) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** Protein choices (g per kg of body weight a day) and fat choices (% of the energy). */
export const PROTEIN_CHOICES = Object.freeze([0.8, 1, 1.2, 1.4, 1.6, 2]);
export const FAT_CHOICES = Object.freeze([25, 30, 35, 40]);

export const FOOD_DEFAULTS = Object.freeze({
  goalOff: false,       // 4.9 (D72): no calorie goal at all, only what was eaten
  goalKcal: null,       // a goal of the rider's own (1000–6000 kcal a day); null: worked out from the profile
  addWorkouts: true,    // worked out: the day's workouts are added
  weightGoal: true,     // worked out: less or more for the weight goal
  proteinPerKg: null,   // g per kg of body weight a day (0.5–3); null: the app's default (js/core/food-goal.js)
  fatPct: 30,           // % of the energy from fat (15–60)
});

/** @param {unknown} raw @returns {typeof FOOD_DEFAULTS} */
export function validateFoodSettings(raw) {
  const s = isObj(raw) ? raw : {};
  return {
    goalOff: s.goalOff === true,
    goalKcal: inRange(s.goalKcal, 1000, 6000) ? Math.round(s.goalKcal) : null,
    addWorkouts: s.addWorkouts !== false,
    weightGoal: s.weightGoal !== false,
    proteinPerKg: inRange(s.proteinPerKg, 0.5, 3) ? Math.round(s.proteinPerKg * 10) / 10 : null,
    fatPct: inRange(s.fatPct, 15, 60) ? Math.round(s.fatPct) : FOOD_DEFAULTS.fatPct,
  };
}
