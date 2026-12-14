// The stage the films are played on (video.mjs), in Chrome: window.film(…) sets it up, window.seek(t) shows the moment t.
// Nothing runs by itself here: every frame is drawn for its moment, so the film is the same each time it is made.
import { figureById } from '../../js/figure/poses.js';
import { svg } from '../../js/figure/rig.js';

const ease = (x) => (x < 0 ? 0 : x > 1 ? 1 : 1 - (1 - x) ** 3);
const smooth = (x) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));
/** 0 before `a`, 1 from `a + d` on. */
const up = (t, a, d = 0.45) => ease((t - a) / d);
const mix = (a, b, k) => a + (b - a) * k;
const $ = (s, r = document) => r.querySelector(s);
const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };
const ic = (name) => `<svg class="ic"><use href="#i-${name}"/></svg>`;

/** A phone that plays the recorded clips. */
function phone(clips) {
  const root = el('<div class="phone"><canvas width="780" height="1688"></canvas></div>');
  const ctx = root.firstElementChild.getContext('2d');
  /** @param {string} name @param {number} s seconds into the clip @param {number} k 0 … 1: how far it has slid in over what is there */
  root.show = (name, s, k = 1) => {
    const c = clips[name];
    let n = c.times.findIndex((x) => x > s * 1000);
    n = n === -1 ? c.times.length - 1 : Math.max(0, n - 1);
    if (k <= 0) return;
    ctx.save(); ctx.globalAlpha = Math.min(1, k * 1.6); ctx.drawImage(c.frames[n], (1 - k) * 780, 0, 780, 1688); ctx.restore();
  };
  return root;
}

async function load(lang, names) {
  const out = {};
  for (const name of names) {
    const { times } = await (await fetch(`/clips/${lang}/${name}/clip.json`)).json();
    const frames = await Promise.all(times.map(async (_, i) => createImageBitmap(await (await fetch(`/clips/${lang}/${name}/${String(i).padStart(4, '0')}.jpg`)).blob())));
    out[name] = { times, frames };
  }
  return out;
}

/** The last card: the logo, the line, what it does not cost. */
function ending(film) {
  const root = el(`<div class="last"><img src="/assets/icons/icon.svg" alt=""><h1>${film.line}</h1><p class="go">${ic('play')}${film.start}</p><ul>${film.facts.map(([i, w]) => `<li>${ic(i)}${w}</li>`).join('')}</ul></div>`);
  root.at = (t, from) => {
    root.style.opacity = up(t, from, 0.3);
    [...root.children].forEach((c, i) => { const k = up(t, from + 0.08 + i * 0.13); c.style.opacity = k; c.style.transform = `translateY(${(1 - k) * 4}vmin) scale(${i === 0 ? mix(0.6, 1, k) : 1})`; });
  };
  return root;
}

const FILMS = {
  /** A day: the hand goes round the clock, at each stop the app's page for it. */
  day(stage, film, clips) {
    const STOPS = [[7, 'weight'], [8.5, 'vitamins'], [10.5, 'water'], [13, 'food'], [17.75, 'player'], [22, 'fasting']];
    const box = el(`<div class="clock">${film.dial}<div class="now"><b></b><span></span></div></div>`);
    const dial = box.firstElementChild;
    const hand = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    hand.setAttribute('r', '24'); hand.setAttribute('class', 'hand');
    dial.querySelector('.node').before(hand);   // under the signs, it would hide them
    const ph = phone(clips);
    const end = ending(film);
    stage.append(box, ph, end);
    const nodes = [...dial.querySelectorAll('.node')].map((g) => ({ g, x: Number(g.getAttribute('transform').match(/[\d.]+/g)[0]), y: Number(g.getAttribute('transform').match(/[\d.]+/g)[1]) }));
    const arcs = [...dial.querySelectorAll('[class^="a-"]')];
    const STEP = 1.75, START = 0.5, LAST = START + STOPS.length * STEP;
    return { length: LAST + 3.4, seek(t) {
      const i = Math.max(0, Math.min(STOPS.length - 1, Math.floor((t - START) / STEP)));
      const s = t - START - i * STEP;
      const [h] = STOPS[i], before = i ? STOPS[i - 1][0] : 5;
      const hour = mix(before, h, smooth(s / 0.5));
      const a = (hour / 24) * 2 * Math.PI - Math.PI / 2;
      hand.setAttribute('cx', 500 + 430 * Math.cos(a)); hand.setAttribute('cy', 500 + 430 * Math.sin(a));
      arcs.forEach((p) => { p.style.strokeDashoffset = 1 - up(t, 0.05, 0.9); p.style.strokeDasharray = 1; });
      nodes.forEach(({ g, x, y }) => {
        const near = Math.max(0, 1 - Math.hypot(x - 500 - 430 * Math.cos(a), y - 500 - 430 * Math.sin(a)) / 130);
        g.setAttribute('transform', `translate(${x} ${y}) scale(${up(t, 0.2, 0.5) * (1 + 0.45 * near)})`);
      });
      const m = Math.round(hour * 60 / 5) * 5;
      $('b', box).textContent = `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
      const word = $('span', box);
      word.textContent = film.words[i]; word.style.color = `var(--${['weight', 'supp', 'water', 'food', 'brand', 'fast'][i]})`;
      word.style.opacity = i ? up(s, 0.2, 0.25) : up(t, 0.3);
      if (i) ph.show(STOPS[i - 1][1], STEP + s);
      ph.show(STOPS[i][1], Math.max(0, i ? s : t), i ? smooth((s - 0.1) / 0.45) : 1);
      const k = up(t, 0.1, 0.7), out = smooth((t - LAST) / 0.4);
      ph.style.transform = `translateY(${(1 - k) * 30 + out * 12}vmin)`; ph.style.opacity = k * (1 - out); box.style.opacity = (1 - out) * up(t, 0, 0.3);
      end.at(t, LAST + 0.15);
    } };
  },

  /** The exercises: four kinds, then all together, then the app showing one. */
  moves(stage, film, clips) {
    const KINDS = ['kettlebell-swing', 'downward-dog', 'warrior-two', 'teaser'];
    const ALL = ['bodyweight-squat', 'push-up', 'reverse-lunge', 'jumping-jack', 'glute-bridge', 'dumbbell-thruster', 'bird-dog', 'banded-row', 'mountain-climber', 'side-plank', 'tree-pose', 'high-knees'].filter((id) => figureById(id));
    const one = el('<div class="one"><div class="fig"></div><h2></h2></div>');
    const all = el(`<div class="all"><h1><b>88</b> ${film.many}</h1><ul>${ALL.map(() => '<li></li>').join('')}</ul></div>`);
    const show = el(`<div class="show"><ul>${film.does.map(([i, w]) => `<li>${ic(i)}<span>${w}</span></li>`).join('')}</ul></div>`);
    const ph = phone(clips); show.append(ph);
    const end = ending(film);
    stage.append(one, all, show, end);
    const draw = (host, id, t) => { const dur = figureById(id).dur; host.innerHTML = svg(id, (t / (dur > 100 ? dur / 1000 : dur)) % 1); };
    const A = 0.95, B = A * 4, C = B + 2.5, D = C + 4.2;
    return { length: D + 3.2, seek(t) {
      one.hidden = t >= B; all.hidden = t < B || t >= C; show.hidden = t < C || t >= D + 0.3;
      if (!one.hidden) {
        const i = Math.floor(t / A), s = t - i * A;
        draw($('.fig', one), KINDS[i], s * 1.25 + 0.35);
        $('.fig', one).style.transform = `scale(${mix(1.12, 1, up(s, 0, 0.3))})`;
        $('h2', one).textContent = film.kinds[i]; $('h2', one).style.opacity = up(s, 0.02, 0.18);
      }
      if (!all.hidden) {
        const s = t - B;
        $('b', all).textContent = Math.round(mix(4, 88, ease(s / 1.5)));
        [...all.querySelectorAll('li')].forEach((li, i) => { const k = up(s, i * 0.06, 0.35); li.style.opacity = k; li.style.transform = `scale(${mix(0.7, 1, k)})`; draw(li, ALL[i], s + i * 0.31); });
      }
      if (!show.hidden) {
        const s = t - C, k = up(s, 0, 0.6), out = smooth((t - D) / 0.3);
        ph.show('player', 0.4 + s); ph.style.transform = `translateY(${(1 - k) * 30}vmin)`; ph.style.opacity = k; show.style.opacity = 1 - out;
        [...show.querySelectorAll('li')].forEach((li, i) => { const q = up(s, 0.6 + i * 0.75); li.style.opacity = q; li.style.transform = `translateY(${(1 - q) * 3}vmin)`; });
      }
      end.at(t, D + 0.1);
    } };
  },

  /** A ride: which machines, the live page, then what the week makes of it. */
  ride(stage, film, clips) {
    const first = el(`<div class="first"><ul>${['bike', 'treadmill', 'rower', 'elliptical'].map((i) => `<li>${ic(i)}</li>`).join('')}</ul><p>${ic('bluetooth')}</p></div>`);
    const show = el(`<div class="show"><ul>${film.does.map(([i, w]) => `<li>${ic(i)}<span>${w}</span></li>`).join('')}</ul></div>`);
    const ph = phone(clips); show.append(ph);
    const end = ending(film);
    stage.append(first, show, end);
    const A = 1.9, B = A + 6.4, C = B + 2.4;
    return { length: C + 3.2, seek(t) {
      first.hidden = t > A + 0.4; show.hidden = t < A - 0.1;
      [...first.querySelectorAll('li, p')].forEach((x, i) => { const k = up(t, 0.1 + i * 0.16, 0.4); x.style.opacity = k; x.style.transform = `scale(${mix(0.5, 1, k)})`; });
      first.style.opacity = 1 - smooth((t - A) / 0.3); first.style.transform = `scale(${1 - 0.15 * smooth((t - A) / 0.4)})`;
      if (!show.hidden) {
        const s = t - A, k = up(s, 0, 0.6);
        ph.show('ride', Math.max(0, s)); if (t > B) ph.show('progress', t - B, smooth((t - B) / 0.45));
        ph.style.transform = `translateY(${(1 - k) * 30}vmin)`; ph.style.opacity = k; show.style.opacity = 1 - smooth((t - C) / 0.3);
        [...show.querySelectorAll('li')].forEach((li, i, all) => { const q = up(s, i === all.length - 1 ? B - A + 0.15 : 0.7 + i * 1.05); li.style.opacity = q; li.style.transform = `translateY(${(1 - q) * 3}vmin)`; });
      }
      end.at(t, C + 0.1);
    } };
  },
};

window.film = async (film) => {
  const clips = await load(film.lang, film.clips);
  const stage = $('#stage');
  stage.className = `film ${film.name}`;
  const { length, seek } = FILMS[film.name](stage, film, clips);
  window.seek = (t) => new Promise((done) => { seek(t); requestAnimationFrame(() => done()); });
  await window.seek(0);
  return length;
};
