// A stand-in for Claude and Gemini on this computer (4.0, docs/health/coach.md): `?ai=mock` on localhost only
// (js/ai/index.js mockWanted). It answers in the providers' own shapes, so the app's whole way — request, stream, checks
// — runs without a key and without the network. `?ai=mock&aierr=busy` (key, quota, refused, length, network, junk) shows
// a failure. In dev/, so not in the service worker's list: the released app never loads it.

export const MOCK_KEYS = Object.freeze({ claude: 'mock-claude-not-a-key', gemini: 'mock-gemini-not-a-key' });

const MEAL = { items: [
  { name: 'Pasta', amount: 220, unit: 'g', n: { kcal: 345, protein: 12, carbs: 68, fat: 2, fiber: 4, sugar: 2, salt: 0.5 } },
  { name: 'Tomato sauce', amount: 120, unit: 'g', n: { kcal: 70, protein: 2, carbs: 9, fat: 3, fiber: 2, sugar: 7, salt: 1.1 } },
], note: 'The oil in the sauce cannot be seen, so the fat may be higher.' };
const FOOD = { found: true, name: 'Oat flakes', unit: 'g', n: { kcal: 372, protein: 13.5, carbs: 58.7, fat: 7, fiber: 10, sugar: 0.7, salt: 0.02 } };
const PILL = { found: true, name: 'Vitamin D3 1000 IU', dose: 1, unit: 'tablet' };
const EXERCISE = { possible: true, name: 'Standing knee raise with reach', movement: 'core', equipment: 'none', areas: ['core', 'legs', 'shoulders'],
  sets: 3, amount: 12, restSec: 45, tips: ['Stand tall on one leg.', 'Lift the knee to hip height.', 'Reach up as the knee rises.'] };
const REVIEW = { good: ['You trained on three days this week.', 'You drank 1.9 litres a day on average.'],
  try: 'Put one short leg workout on a day without a ride. Ten minutes is enough to start.' };
const CHAT = 'You have had **64 g** of protein so far today. With your weight, about 100 g is a good aim on a training day.\n\n'
  + 'Three easy ways to the rest:\n- 250 g of quark or yoghurt\n- two eggs with bread\n- a portion of lentils or fish at dinner\n\n'
  + 'You have not written down dinner yet, so this can still change.';

const ids = (schema) => schema.properties.blocks.items.properties.items.items.properties.exercise.enum;
function workout(schema) {
  const has = (...want) => want.filter((x) => ids(schema).includes(x));
  const item = (exercise, mode, amount, sets, restSec) => ({ exercise, mode, amount, sets, restSec });
  const main = [...has('banded-squat', 'banded-glute-bridge', 'banded-lateral-walk', 'donkey-kick'), ...has('bodyweight-squat', 'reverse-lunge', 'glute-bridge')].slice(0, 4);
  return { possible: true, name: 'Strong legs', note: 'Keep your knees in line with your toes.', intensity: 'steady', blocks: [
    { kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: main.map((x) => item(x, 'reps', 12, 3, 45)) },
    { kind: 'cooldown', format: 'circuit', rounds: 1, roundRestSec: 0, items: has('hamstring-stretch', 'standing-quad-stretch').map((x) => item(x, 'time', 30, 1, 5)) }] };
}

function week(schema) {
  const p = schema.properties;
  const { day, kind } = p.days.items.properties;
  const want = ['strength', 'walk', 'strength', 'ride', 'yoga', 'walk', 'stretch'];
  const days = day.enum.map((d, i) => {
    const k = kind.enum.includes(want[i]) ? want[i] : kind.enum[0];
    return { day: d, kind: k, minutes: 20, workout: k === 'strength' ? (i % 4 ? 'B' : 'A') : 'none' };
  });
  const { possible, ...made } = workout({ properties: p.workouts.items.properties });
  return { why: 'Two strength days with a walk between them: a calm start you can keep up.', days, workouts: [{ key: 'A', ...made }, { key: 'B', ...made }] };
}

function answerFor(schema) {
  const p = schema.properties;
  return JSON.stringify(p.days ? week(schema) : p.movement ? EXERCISE : p.items ? MEAL : p.good ? REVIEW : p.blocks ? workout(schema) : p.dose ? PILL : FOOD);
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('stopped', 'AbortError')); }, { once: true });
});

const FAIL = Object.freeze({
  busy: [529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }],
  key: [401, { type: 'error', error: { type: 'authentication_error', code: 'authentication', message: 'invalid x-api-key' } }],
  quota: [402, { type: 'error', error: { type: 'billing_error', code: 'payment_required', message: 'no credit' } }],
});

/** @type {typeof fetch} */
export async function mockFetch(url, init) {
  const claude = String(url).includes('anthropic');
  const q = JSON.parse(init.body);
  const err = new URLSearchParams(globalThis.location?.search ?? '').get('aierr');
  await sleep(700, init.signal);
  if (err === 'network') throw new TypeError('Failed to fetch');
  if (FAIL[err]) return json(FAIL[err][1], FAIL[err][0]);
  const schema = claude ? q.output_config.format?.schema : q.response_format?.schema;
  const text = err === 'refused' ? '' : err === 'junk' ? 'I cannot read this.' : schema ? answerFor(schema) : CHAT;
  const usage = claude ? { input_tokens: 1900, output_tokens: 600 } : { total_input_tokens: 1900, total_output_tokens: 300, total_thought_tokens: 300 };
  const stop = claude ? { refused: 'refusal', length: 'max_tokens' }[err] ?? 'end_turn' : { refused: 'failed', length: 'incomplete' }[err] ?? 'completed';
  if (!q.stream) {
    return json(claude ? { type: 'message', content: [{ type: 'text', text }], stop_reason: stop, usage }
      : { status: stop, steps: [{ type: 'model_output', content: [{ type: 'text', text }] }], usage });
  }
  const pieces = text.match(/[\s\S]{1,14}/g) ?? [];
  const list = claude ? [{ type: 'message_start', message: { usage: { input_tokens: 1900, output_tokens: 1 } } },
    ...pieces.map((x) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: x } })),
    { type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 600 } }, { type: 'message_stop' }]
    : [...pieces.map((x) => ({ event_type: 'step.delta', index: 0, delta: { type: 'text', text: x } })),
      { event_type: 'interaction.completed', interaction: { status: stop, usage } }];
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    async start(out) {
      try {
        for (const e of list) {
          await sleep(45, init.signal);
          out.enqueue(encoder.encode(`event: ${e.type ?? e.event_type}\ndata: ${JSON.stringify(e)}\n\n`));
        }
        out.close();
      } catch (e) {
        out.error(e);
      }
    },
  }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
