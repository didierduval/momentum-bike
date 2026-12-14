# Momentum — UX specification (final, v1)

Status: **final, implementation-ready** · 2026-11-25, reviewed 2026-11-26 (contrast, touch targets, copy deck,
day-one bike states — see Appendix A items 15–19) · 1.0.1: Momentum lets go of a bike nobody uses (§7.18, D13) ·
supersedes the three exploration specs (Momentum/coach, Steady/calm, Threshold/performance).
Contract: `docs/ARCHITECTURE.md` plus every addition in `docs/CONTRACT_CHANGES.md` (read both before coding).
Inputs: the three directions, research `product.md`, `opensource.md`, `metrics.md`, `ux.md`, `webbt.md`.

**How to use this file.** One engineer builds the design system (§2 tokens, §3 shell, §4 components) into
`css/app.css` + `js/ui/dom.js` + `js/ui/charts.js`. Others build views (§5) using **only** the classes of §4 and the
strings of §9 (`js/ui/strings.js`). Numbers and timings live in §7; feedback in §8; charts in §10. When this file and
an exploration mockup disagree, **this file wins**. Words in `code` are class names, keys or API names.

Conventions: sizes are CSS px at the 390 × 844 portrait reference (landscape reference 844 × 390); "≥" means
"at least"; `--x` is a token from §2; `{x}` is a copy placeholder; "TEB6" means the user's Toputure TEB6.
**Example numbers** assume FTP 200 W, weight 75 kg, a 16-level knob at level 8, calibration 100 %, metric units
(so 80 rpm ≈ 148 W est., Zone 3 = 150–179 W); they follow the rules of this file, so tests may reuse them. In ASCII
sketches, glyphs such as ♥ ⏸ ✓ ↻ stand for the `i-…` icons of §11: **strings never contain icon glyphs** — views
put an `<svg class="ic">` next to the text.

---

## 0. Product

**Name:** Momentum. **Tagline:** "Keep the wheel turning." Manifest `name` "Momentum", `short_name` "Momentum".
**Promise (About):** "Workouts with live guidance · Food, water, fasting, vitamins, weight and height · Free, and it works
offline." (4.0; 2.0: "Rides and workouts with live guidance · Goals that keep you going · Your data stays on this phone."; 1.x: "Live stats for your bike · … · Your rides stay on this phone.")

### 0.1 Tone of voice — a good coach beside you
- **Warm, brief, specific, honest.** Numbers before adjectives: "+9 W on your 20-min best", never "Amazing!!!".
- **Plain words first, jargon second:** "Training load · TSS", "Weighted power · NP", "Zone 3 · Tempo — comfortably
  hard". Abbreviations only where space forces them, always explained in the long-press sheet.
- **At most one "!" per message, and only for real wins.** Never in errors. No emoji anywhere (icons instead).
- **Never guilt.** "New week, fresh ring." — never "You missed your goal".
- **Every problem message says three things:** what happened, what to do, whether the ride is safe.
- **Honest qualifiers:** "est." on estimated values, "about" in speech, never false precision.
- **Sentence case in code.** Short labels are uppercased by CSS (`.overline`, `.tile__label`, `.card__title`), so
  screen readers read words, not letters.
- **Vocabulary (use exactly these words):** *Ride* (not workout/session) · *Pause / Resume* · *Finish* (not End/Stop)
  · *Lap* · *Knob level* (TEB6; *Resistance* only on bikes the app controls) · *Heart-rate strap* · *grips* · *Bike*
  (not device/trainer/FTMS) · *Goal* · *Target zone* · *Training load* · *Fitness / Fatigue / Form* · *Personal best*
  (badge "PR") · *Demo ride*. The coach says "you"; the app says "we" ("We'll suggest one after a ride"). 1.3: a
  *workout* is a set of steps you ride ("Ride this workout", "Workout done", §7.24) — never a word for the ride itself.
- **2.0 vocabulary (home workouts; defined once, here).** *Ride*: a bike activity. *Workout*: a plan you follow — a
  bike workout or a strength workout — and a strength workout you did. *Exercise*: one movement ("Push-up"; never
  "move"). *Session*: several parts in a row, such as a ride and then a workout (a word of the copy only; in code a
  multi-part run is a *combo*). *Counted workout*: a strength workout with at least 3 done sets — what "Workouts"
  counts, and it keeps your day streak. *Strength day*: a day with at least 3 done sets of strength exercises
  (stretches and cardio don't count). *Day streak* (not "ride streak"): days in a row with at least 10 minutes or a
  counted workout. The weekly minutes count your riding plus the time you spend exercising in workouts — rests never
  count — and no text calls those mixed minutes WHO's.

### 0.2 Five design principles
1. **Glance first.** One hero number in its zone colour *and* its zone in words, readable at arm's length; at most
   7 numbers on the Main ride page; everything else one swipe or one long-press away.
2. **Pedal to ride.** Pedalling starts, stopping pauses, pedalling resumes. Zero taps on the happy path; no
   destructive single tap anywhere (Finish = hold on the paused sheet; Discard = confirm + Undo).
3. **Honest about the bike.** Show what the bike can do and nothing it can't: no resistance controls on the TEB6,
   power **estimated** from cadence × knob level and tagged "est.", `--` for "no data", `0` only for a real zero.
4. **Words beside every number.** Plain-language zone labels, sentence-style insights, and a long-press
   explanation for every number in the app.
5. **Every ride counts — and nothing is lost.** Honest celebrations (PR › goal › weekly goal › monthly challenge
   (1.4) › streak › plain), automatic reconnects, crash recovery, a 5-minute "Resume ride" undo, local-only data with
   one-tap backup. Calm chrome, colour only where it means something ("nothing fancy").

---

## 1. v1 scope

### 1.1 In v1

| Area | Included |
|---|---|
| Connect | Web Bluetooth FTMS bike (TEB6 first) via Chrome chooser; reconnect within the page life without the chooser; "Bike not listed?" help; optional BLE heart-rate strap; demo bike (simulated TEB6). |
| Ride | Auto-start / auto-pause / auto-resume; short-stop banner then paused sheet; manual pause; hold-to-finish; laps (manual + auto); ride goals (free, time, distance, calories) and target-zone rides with a bike recipe; live weekly ring; knob-level stepper + 16-button picker; capability-driven resistance control **only** for bikes whose FTMS control point supports it; touch lock; 4 swipe pages (Main, All numbers, Graph, Laps); long-press explanations; portrait + landscape. |
| Numbers | Every metric in §6: estimated power and everything derived (NP, IF, training load, VI, kJ, W/kg, zones, best efforts, power curve), cadence, revolutions, level, speed, distance, heart rate (+ zones, EF, HR drift), calories (power / HR / bike), moving / elapsed / paused time, laps. |
| After the ride | Celebration summary with insight, RPE, analysis (Threshold depth), FTP suggestion (never auto-applied), 5-minute Resume ride, export TCX / CSV, rename, notes, delete + Undo. |
| History | Month calendar, ISO-week groups with weekly bars and goal bar, ride rows with zone-mix bar, quick actions, backup / restore. |
| Progress | Weekly goal ring, ride + goal streaks, fitness / fatigue / form chart with plain explanation, minutes-per-week stacked by zone, power curve (all-time vs 90 days), records, totals, FTP card + suggestion. |
| App | Onboarding (units, weight, age or max HR, FTP), install card, update toast, crash recovery, diagnostics, settings, offline, sounds / haptics / optional voice, dark theme (light and Match phone too since 1.2, §7.23), Chrome on Android (portrait + landscape) and desktop Chrome / Edge. |

### 1.2 Out of v1 (future)
- Multi-step **interval workouts** (structured plans, countdowns, "next interval" strip). (Guided workouts came in
  1.3: a workout panel with the step, its knob and cadence targets, a countdown and what's next, §7.24.)
- **ERG / target-power** mode and **slope simulation** (capability hooks exist in the contract; no UI in v1).
- Colour-blind zone palette: came in 1.5 as Settings › App › Zone colours (§7.35); zones are always named and
  positioned anyway, so colour is never required. (The light theme came in 1.2, §7.23.)
- Ride suggestions ("coach pick": came in 1.3, §7.27), FTP history chart, heart-rate-based training load (hrTSS), VO₂max estimate,
  torque / pedal-force analysis, power / HR histograms, W′ balance, critical power.
- Data-page / field editor for the other pages and density presets (v1 has one capability-driven Main page whose six
  slots the rider can choose — Settings › Riding › Ride screen, §5.7.1 (1.0.1, ARCHITECTURE §10 D14) — plus the
  "Number size" setting).
- Accounts, cloud sync, Strava / Garmin upload, FIT export, multiple riders, languages other than English
  (all strings live in one dictionary so translation is a later drop-in).

---

## 2. Design tokens

### 2.1 Ready-to-paste `:root` block (top of `css/app.css`)
```css
:root {
  color-scheme: dark;

  /* ── Surfaces ─────────────────────────────────────────────────────────── */
  --c-bg: #0A0C10;                       /* app + ride background (near-black, OLED friendly)            */
  --c-bar: #0D0F14;                      /* tab bar and landscape navigation rail                        */
  --c-surface-1: #14171E;                /* cards, tiles, sheets, dialogs                                */
  --c-surface-2: #1B1F28;                /* buttons, chips, inner cells, inputs                          */
  --c-surface-3: #262B37;                /* pressed, tracks, steppers, knob buttons                      */
  --c-line: rgb(255 255 255 / .07);      /* decorative hairlines (card borders)                          */
  --c-line-strong: rgb(255 255 255 / .14); /* sheet top edge, ghost-button border                        */
  --c-outline: #6E7587;                  /* input, switch-track, radio and checkbox boundaries (≥3:1)     */
  --c-scrim: rgb(5 6 9 / .62);           /* behind sheets and dialogs                                    */
  --c-tint-rgb: 255 255 255;             /* tint of see-through fills: pressed overlays, the plain .tag   */

  /* ── Text ─────────────────────────────────────────────────────────────── */
  --c-text-1: #F3F5F9;                   /* numbers, titles, primary text                                */
  --c-text-2: #A8AFBD;                   /* labels, units, secondary text, frozen values                 */
  --c-text-3: #8E95A8;                   /* captions, stale values, placeholders (≥4.5:1 on every surface) */
  --c-on-brand: #1A0711;                 /* text + icons on the sunset gradient (white fails, see §2.3)   */
  --c-on-light: #0A0C10;                 /* text on the white Pause button and other text-1 fills        */
  --c-on-zone: #0A0C10;                  /* text on every zone fill                                      */

  /* ── Brand: "sunset" — primary actions, rings, brand moments ONLY ─────── */
  --c-brand-a: #FF8A4C;
  --c-brand-b: #FF2E93;
  --g-brand: linear-gradient(135deg, var(--c-brand-a) 0%, var(--c-brand-b) 100%);
  --c-brand: #FF3D8F;                    /* solid accent: active tab icon, selected ring, focus ring, on-target */
  --c-brand-rgb: 255 61 143;
  --c-brand-text: #FF7DB2;               /* brand-coloured TEXT (links, "On target", overlines on brand moments) */
  --c-brand-soft: rgb(255 61 143 / .14); /* selected / on-target backgrounds                             */
  --g-accent: linear-gradient(135deg, rgb(255 138 76 / .09), rgb(255 46 147 / .11)); /* accent wash */
  --c-flame: #FF9A52;    --c-flame-soft: rgb(255 138 76 / .16);   /* streak icons                         */

  /* ── Status (always icon + words, never colour alone) ─────────────────── */
  --c-ok: #2FD37A;       --c-ok-soft: rgb(47 211 122 / .15);
  --c-warn: #FFB020;     --c-warn-soft: rgb(255 176 32 / .14);
  --c-danger: #FF4D5E;   --c-danger-soft: rgb(255 77 94 / .14);   --c-danger-text: #FF7683;
  --c-danger-rgb: 255 77 94;             /* danger outlines (55 %) and the hold-to-finish fill (22 %)    */
  --c-info: #4DA3FF;     --c-info-soft: rgb(77 163 255 / .15);
  --c-est: #FFC56B;      --c-est-soft: rgb(255 176 32 / .12);     /* the "est." tag                      */

  /* ── Data series (marks only — never used for text) ───────────────────── */
  --c-hr: #FF5C7A;        --c-cadence: #C9D1DB;   --c-level: #C7B28A;
  --c-ctl: #4DA3FF;       --c-atl: #FF5C8A;       --c-form-pos: #A8AFBD;  --c-form-neg: #FFB020;
  --c-volume: #A8AFBD;    --c-curve-90: rgb(243 245 249 / .60);
  --c-grid: rgb(255 255 255 / .07);       --c-axis: rgb(255 255 255 / .14);
  --c-lap-shade: rgb(255 255 255 / .04);  --c-no-zone: #5F6678;  /* minutes without zone data (≥3:1)   */

  /* ── Exercise figures and strength (2.0, ARCHITECTURE §10 D37, D38) ───── */
  --c-fig: #E9ECF2;                      /* figure body (≥ 7:1 on the stage)                             */
  --c-fig-far: #7A8191;                  /* far-side limbs, receding (≥ 3:1 on the stage)                */
  --c-stage: var(--c-surface-2);         /* the figure's stage                                           */
  --c-strength: var(--c-text-2);         /* strength minutes in charts: a 45° hatch of 2 px lines        */

  /* ── Power zones: Coggan 7, lower-inclusive % of FTP ──────────────────── */
  --pz1: #8A94A6; --pz1-rgb: 138 148 166; --pz1-on: #0A0C10; /* Z1 Recovery  · "very easy"              ·   0–55 % */
  --pz2: #3D8BFF; --pz2-rgb: 61 139 255;  --pz2-on: #0A0C10; /* Z2 Endurance · "all-day pace"           ·  55–75 % */
  --pz3: #2FD37A; --pz3-rgb: 47 211 122;  --pz3-on: #0A0C10; /* Z3 Tempo     · "comfortably hard"       ·  75–90 % */
  --pz4: #FFD23F; --pz4-rgb: 255 210 63;  --pz4-on: #0A0C10; /* Z4 Threshold · "hard, steady breathing" ·  90–105 % */
  --pz5: #FF8A2A; --pz5-rgb: 255 138 42;  --pz5-on: #0A0C10; /* Z5 VO2 max   · "very hard, minutes only"· 105–120 % */
  --pz6: #FF4A4A; --pz6-rgb: 255 74 74;   --pz6-on: #0A0C10; /* Z6 Anaerobic · "brief, hard bursts"     · 120–150 % */
  --pz7: #B15CFF; --pz7-rgb: 177 92 255;  --pz7-on: #0A0C10; /* Z7 Sprint    · "all-out, seconds only"  · ≥150 %   */

  /* ── Heart-rate zones: 5, lower-inclusive % of max HR (or of reserve) ── */
  --hz1: #8A94A6; --hz1-rgb: 138 148 166; --hz1-on: #0A0C10; /* Z1 Very light · "easy, relaxed"           · <60 % */
  --hz2: #3D8BFF; --hz2-rgb: 61 139 255;  --hz2-on: #0A0C10; /* Z2 Light      · "easy, you can chat"      · 60–70 % */
  --hz3: #2FD37A; --hz3-rgb: 47 211 122;  --hz3-on: #0A0C10; /* Z3 Moderate   · "steady, short sentences" · 70–80 % */
  --hz4: #FF8A2A; --hz4-rgb: 255 138 42;  --hz4-on: #0A0C10; /* Z4 Hard       · "hard, only a few words"  · 80–90 % */
  --hz5: #FF4A4A; --hz5-rgb: 255 74 74;   --hz5-on: #0A0C10; /* Z5 Maximum    · "all-out"                 · ≥90 %  */
  --hero-glow: .22;                      /* max zone-tint alpha behind hero text (contrast-checked)      */

  /* ── Typography (system fonts only; no web fonts) ─────────────────────── */
  --font: Roboto, "Noto Sans", system-ui, -apple-system, "Segoe UI", "Helvetica Neue", Arial, sans-serif;
  --font-mono: ui-monospace, "Roboto Mono", "Cascadia Mono", Consolas, monospace;
  --num-scale: 1;                        /* "Number size": S .9 · M 1 · L 1.1 (ride numerals only)       */
  --fs-hero-p: clamp(96px, min(50cqh, 36cqi), 150px);  /* portrait hero numeral; ref 132 px in a 358×262 card */
  --fs-hero-l: clamp(88px, min(35cqh, 46cqi), 140px);  /* landscape hero numeral; ref 118 px in a 276×362 card */
  --fs-tile-big: clamp(48px, min(48cqh, 44cqi), 72px); /* big tiles; ref 64 px in a 174×134 tile (landscape 62) */
  --fs-tile-sm: clamp(32px, min(40cqh, 34cqi), 44px);  /* small tiles; ref 38 px in a 113×94 tile          */
  --fs-clock: 36px;                      /* moving time in the portrait ride header                      */
  --fs-clock-l: 32px;                    /* moving time inside the landscape ring; also landscape distance */
  --fs-stat: 22px;                       /* All numbers values, paused "so far", summary stats           */
  --fs-big3: 29px;                       /* summary headline trio                                        */
  --fs-display: 28px;                    /* celebration headline, the setup's titles                     */
  --fs-h1: 30px;                         /* page titles                                                  */
  --fs-h2: 22px; --fs-h3: 18px; --fs-body: 16px; --fs-sm: 14px; --fs-xs: 12px; --fs-2xs: 11px;
  --fw-regular: 400; --fw-medium: 600; --fw-bold: 700; --fw-heavy: 800;
  --lh-num: .92; --lh-tight: 1.15; --lh-body: 1.4;
  --ls-num: -.03em; --ls-title: -.015em; --ls-label: .08em; --ls-overline: .1em;

  /* ── Spacing (4-pt) ───────────────────────────────────────────────────── */
  --sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-5: 20px; --sp-6: 24px; --sp-7: 32px; --sp-8: 40px;
  --gutter: 16px;                        /* page side padding (plus safe-area insets)                    */
  --gap-ride: 12px;                      /* minimum gap between ride controls                            */

  /* ── Radii ────────────────────────────────────────────────────────────── */
  --r-1: 8px;  /* tags, badges, small swatches */   --r-2: 12px; /* chips, inputs, stepper buttons */
  --r-3: 16px; /* icon buttons, ghost buttons  */   --r-4: 20px; /* cards, tiles, xl buttons      */
  --r-5: 24px; /* hero, ride controls          */   --r-sheet: 28px;                 --r-pill: 999px;

  /* ── Elevation (dark: surface steps first, shadows only for floating layers) ── */
  --e-1: inset 0 1px 0 rgb(255 255 255 / .04);      /* cards, tiles                                     */
  --e-2: 0 8px 24px rgb(0 0 0 / .40);              /* toasts, banners over content                     */
  --e-3: 0 -12px 40px rgb(0 0 0 / .55);            /* bottom sheets                                     */
  --e-3-side: -12px 0 40px rgb(0 0 0 / .55);       /* side sheets (landscape phone)                     */
  --e-4: 0 18px 48px rgb(0 0 0 / .60);             /* dialogs                                          */
  --e-brand: 0 10px 28px rgb(255 46 147 / .32);    /* primary (gradient) button glow                   */

  /* ── Motion ───────────────────────────────────────────────────────────── */
  --t-fast: 120ms; --t-base: 200ms; --t-sheet: 280ms; --t-slow: 320ms; --t-ring: 600ms; --t-celebrate: 900ms;
  --ease: cubic-bezier(.2, 0, 0, 1);  --ease-out: cubic-bezier(.05, .7, .1, 1);  --ease-in: cubic-bezier(.3, 0, 1, 1);
  --hold-ms: 1200ms; --unlock-ms: 1000ms; --longpress-ms: 500ms; --rewind-ms: 150ms;

  /* ── Touch targets and fixed chrome sizes ─────────────────────────────── */
  --tap-min: 48px;          /* every interactive element's hit area                                     */
  --chip-h: 40px;           /* chips: 40 px visual + 4 px transparent padding top/bottom = 48 px hit    */
  --btn-h-sm: 40px; --btn-h: 56px; --btn-h-xl: 64px;
  --ride-ctl-h: 72px;       /* Pause / Lap in portrait                                                  */
  --ride-ctl-h-l: 64px;     /* Pause in landscape (Lap 52 px)                                           */
  --rc-h: 80px;             /* ride controls row (72 + 8)                                               */
  --stepper-w: 48px; --stepper-h: 48px;            /* level − / + buttons (portrait; landscape 48 × 56) */
  --knob-btn: 60px;         /* knob-picker buttons                                                      */
  --rhead-h: 62px; --page-head-h: 64px; --topbar-h: 56px; --tabbar-h: 64px; --rail-w: 80px; --pager-h: 28px;

  /* ── Layers ───────────────────────────────────────────────────────────── */
  --z-tabbar: 10; --z-banner: 20; --z-scrim: 29; --z-sheet: 30; --z-dialog: 40; --z-toast: 50; --z-onb: 28;
}

@media (prefers-reduced-motion: reduce) {
  :root { --t-fast: 1ms; --t-base: 1ms; --t-sheet: 1ms; --t-slow: 1ms; --t-ring: 1ms; --t-celebrate: 1ms; }
}

/* Zone mapping: views set data-zone="p1".."p7" | "h1".."h5" | "none" — never inline colours.
   --zone-on is the text/icon colour on a --zone fill (.zone-pill, .ztag): #0A0C10 on every zone, text-2 on "none". */
[data-zone^="p"], [data-zone^="h"] { --zone-on: var(--c-on-zone); }
[data-zone="p1"] { --zone: var(--pz1); --zone-rgb: var(--pz1-rgb); }
[data-zone="p2"] { --zone: var(--pz2); --zone-rgb: var(--pz2-rgb); }
[data-zone="p3"] { --zone: var(--pz3); --zone-rgb: var(--pz3-rgb); }
[data-zone="p4"] { --zone: var(--pz4); --zone-rgb: var(--pz4-rgb); }
[data-zone="p5"] { --zone: var(--pz5); --zone-rgb: var(--pz5-rgb); }
[data-zone="p6"] { --zone: var(--pz6); --zone-rgb: var(--pz6-rgb); }
[data-zone="p7"] { --zone: var(--pz7); --zone-rgb: var(--pz7-rgb); }
[data-zone="h1"] { --zone: var(--hz1); --zone-rgb: var(--hz1-rgb); }
[data-zone="h2"] { --zone: var(--hz2); --zone-rgb: var(--hz2-rgb); }
[data-zone="h3"] { --zone: var(--hz3); --zone-rgb: var(--hz3-rgb); }
[data-zone="h4"] { --zone: var(--hz4); --zone-rgb: var(--hz4-rgb); }
[data-zone="h5"] { --zone: var(--hz5); --zone-rgb: var(--hz5-rgb); }
[data-zone="none"] { --zone: var(--c-surface-3); --zone-rgb: 38 43 55; --zone-on: var(--c-text-2); }

html, body { background: var(--c-bg); color: var(--c-text-1); overscroll-behavior: none; }
body { font: var(--fw-regular) var(--fs-body)/var(--lh-body) var(--font); -webkit-tap-highlight-color: transparent;
       -webkit-font-smoothing: antialiased; touch-action: manipulation; }
.u-num, .hero__num, .tile__num, .rhead__clock, .nstat__val, .stat__val, .big3__val
       { font-variant-numeric: tabular-nums lining-nums; }
```
Notes:
- `--fs-hero-*` and `--fs-tile-*` use container units: `.hero`, `.tile` and `.dash` are `container-type: size`.
  Every ride numeral is multiplied by `--num-scale`, e.g. `font-size: calc(var(--fs-hero-p) * var(--num-scale))`.
- Long values are fitted by JS (§4.6 "fit rule"), only when the formatted string length changes.
- The zone **names and plain labels** are data (they appear in text, speech and explanations); their single source
  of truth is `metrics.POWER_ZONES` / `metrics.HR_ZONES` (CONTRACT_CHANGES §4). The comments above mirror them.
- 1.2: `--c-tint-rgb`, `--g-accent`, `--c-flame` / `--c-flame-soft`, `--c-danger-rgb` and `--e-3-side` name colours
  that rules used to write out (white press overlays and the plain `.tag`, the accent wash, the streak icon, the danger
  outlines and hold fill, the side-sheet shadow). Same values, so the dark theme is unchanged; §2.1.1 gives each a
  light value.

#### 2.1.1 Light theme (1.2; `<html data-theme="light">`, rules §7.23, ARCHITECTURE §10 D18)
Pasted verbatim as section 1b of `css/app.css`, right after the block above. It redefines every colour, elevation and
wash token of §2.1 (`tests/theme.test.mjs` checks the list and computes §2.3.1 from these values); type, spacing,
radii, motion, targets and layers are shared. Design notes:
- **Surfaces:** a cool light-grey page (`--c-bg` #F2F4F7, also the status bar) under white cards, tiles, sheets and tab
  bar; two grey steps for buttons and inputs, then tracks and steppers. Ink: text-1 #11141B (18.43:1 on white), text-2
  #4A5160, text-3 #5D6474 — each ≥ 4.5:1 on every surface, surface-3 included.
- **The ride screen in a bright room:** near-black numerals on white tiles (18.43:1), the Pause button near-black with
  white words, labels in text-2 (≥ 6.30:1), − / + on surface-3, banners on bright washes with near-black words, and
  toasts that stay dark, so they still stand out over white tiles.
- **Brand:** a deeper sunset (#D85424 → #F0207F) holds on white (≥ 3.18:1 on the ring and goal-bar track) and keeps
  `--c-on-brand` ≥ 4.64:1 on every point of it; white on it stays rejected (4.02:1). Brand pink as a mark is #D81B60,
  as text #B8124F.
- **Status:** dark tones for icons and words (ok #17753F, warn #8C4C00, danger #D42F3F with text #B3261E, info #1565C0,
  est. #7A4700) on washes of the bright dark-theme hues (the `-soft` tokens).
- **Zones:** the same seven hues, darker where white needs it. Every fill sits at luminance .23–.25, so #0A0C10 text
  (`--c-on-zone`, unchanged) stays ≥ 5.18:1 on it and the fill ≥ 3.16:1 against the page and the cards: Z2, Z6 and Z7
  barely move, Z1, Z3 and Z5 darken, and Z4 turns ochre (no yellow reaches 3:1 on white).
- **Elevation:** soft ink shadows; cards get a 1 px lift instead of the dark theme's top highlight.
- **The rules after the tokens** are what a token swap cannot say: the toast keeps its dark surface and re-declares the
  dark text tokens; the switch's on thumb is white; the rings' `#g-ring` stops (index.html) take the light brand
  stops; the landscape goal-reached badge gets a white check; `data-zone="none"` tints with the light surface-3. The
  setup's app icon gets a lighter shadow (css/setup.css, §7.81).
```css
/* Light theme (1.2, UX §7.23, ARCHITECTURE §10 D18). <html data-theme> holds the painted theme: index.html's inline
   script sets it before the first paint, js/app.js after (Settings › App › Theme; Match phone follows the phone).
   No attribute or "dark" = the :root tokens above. This block gives every colour, elevation and wash token a light
   value (tests/theme.test.mjs checks the list and computes the §2.3 light pairs); the rules after it are what a
   token swap cannot say. Zone fills sit at luminance .23–.25, so #0A0C10 text stays ≥ 5.1:1 on them and they stay
   ≥ 3.1:1 against the page; the sunset gradient is deeper (≥ 4.6:1 with --c-on-brand, ≥ 3.1:1 on ring tracks). */
:root[data-theme="light"] {
  color-scheme: light;

  /* ── Surfaces ─────────────────────────────────────────────────────────── */
  --c-bg: #F2F4F7;                       /* app + ride background (cool light grey); also the status bar  */
  --c-bar: #FFFFFF;                      /* tab bar and landscape navigation rail                        */
  --c-surface-1: #FFFFFF;                /* cards, tiles, sheets, dialogs                                */
  --c-surface-2: #EDF0F4;                /* buttons, chips, inner cells, inputs                          */
  --c-surface-3: #E1E5EB;                /* pressed, tracks, steppers, knob buttons                      */
  --c-line: rgb(17 20 27 / .09);         /* decorative hairlines (card borders)                          */
  --c-line-strong: rgb(17 20 27 / .16);  /* sheet top edge, ghost-button border                          */
  --c-outline: #737B8C;                  /* input, switch-track, radio and checkbox boundaries (≥3:1)     */
  --c-scrim: rgb(17 20 27 / .42);        /* behind sheets and dialogs                                    */
  --c-tint-rgb: 17 20 27;                /* see-through fills tint with ink instead of white             */

  /* ── Text ─────────────────────────────────────────────────────────────── */
  --c-text-1: #11141B;                   /* numbers, titles, primary text                                */
  --c-text-2: #4A5160;                   /* labels, units, secondary text, frozen values                 */
  --c-text-3: #5D6474;                   /* captions, stale values, placeholders (≥4.5:1 on every surface) */
  --c-on-brand: #1A0711;                 /* text + icons on the sunset gradient (white fails, see §2.3)   */
  --c-on-light: #FFFFFF;                 /* text on the near-black Pause button and other text-1 fills   */
  --c-on-zone: #0A0C10;                  /* text on every zone fill                                      */

  /* ── Brand: a deeper sunset, so it holds on white ─────────────────────── */
  --c-brand-a: #D85424;
  --c-brand-b: #F0207F;
  --g-brand: linear-gradient(135deg, var(--c-brand-a) 0%, var(--c-brand-b) 100%);
  --c-brand: #D81B60;                    /* solid accent: active tab icon, selected ring, focus ring, on-target */
  --c-brand-rgb: 216 27 96;
  --c-brand-text: #B8124F;               /* brand-coloured TEXT                                          */
  --c-brand-soft: rgb(255 61 143 / .12); /* selected / on-target backgrounds                             */
  --g-accent: linear-gradient(135deg, rgb(216 84 36 / .08), rgb(240 32 127 / .09)); /* accent wash */
  --c-flame: #B4470E;    --c-flame-soft: rgb(255 138 76 / .18);   /* streak icons                         */

  /* ── Status: dark tones for icons and words, bright washes behind them ── */
  --c-ok: #17753F;       --c-ok-soft: rgb(47 211 122 / .18);
  --c-warn: #8C4C00;     --c-warn-soft: rgb(255 176 32 / .20);
  --c-danger: #D42F3F;   --c-danger-soft: rgb(255 77 94 / .12);   --c-danger-text: #B3261E;
  --c-danger-rgb: 212 47 63;             /* danger outlines (55 %) and the hold-to-finish fill (22 %)    */
  --c-info: #1565C0;     --c-info-soft: rgb(77 163 255 / .14);
  --c-est: #7A4700;      --c-est-soft: rgb(255 176 32 / .18);     /* the "est." tag                      */

  /* ── Data series (marks only — never used for text) ───────────────────── */
  --c-hr: #E0234E;        --c-cadence: #5A6B84;   --c-level: #8A7443;
  --c-ctl: #1E6FD9;       --c-atl: #D63A6E;       --c-form-pos: #6B7385;  --c-form-neg: #B86E00;
  --c-volume: #6B7385;    --c-curve-90: rgb(17 20 27 / .60);
  --c-grid: rgb(17 20 27 / .08);          --c-axis: rgb(17 20 27 / .16);
  --c-lap-shade: rgb(17 20 27 / .04);     --c-no-zone: #7D8494;  /* minutes without zone data (≥3:1)   */

  /* ── Exercise figures and strength (2.0, ARCHITECTURE §10 D37, D38) ───── */
  --c-fig: #232A36;                      /* figure body (≥ 7:1 on the stage)                             */
  --c-fig-far: #7D8494;                  /* far-side limbs, receding (≥ 3:1 on the stage)                */
  --c-stage: var(--c-surface-2);         /* the figure's stage                                           */
  --c-strength: var(--c-text-2);         /* strength minutes in charts: a 45° hatch of 2 px lines        */

  /* ── Power zones: the same hues, darker where needed (≥ 3.1:1 on the page) ── */
  --pz1: #808A9C; --pz1-rgb: 128 138 156; --pz1-on: #0A0C10; /* Z1 Recovery                              */
  --pz2: #3A84F2; --pz2-rgb: 58 132 242;  --pz2-on: #0A0C10; /* Z2 Endurance                             */
  --pz3: #1F9D55; --pz3-rgb: 31 157 85;   --pz3-on: #0A0C10; /* Z3 Tempo                                 */
  --pz4: #B07F00; --pz4-rgb: 176 127 0;   --pz4-on: #0A0C10; /* Z4 Threshold                             */
  --pz5: #DB6511; --pz5-rgb: 219 101 17;  --pz5-on: #0A0C10; /* Z5 VO2 max                               */
  --pz6: #F23F3F; --pz6-rgb: 242 63 63;   --pz6-on: #0A0C10; /* Z6 Anaerobic                             */
  --pz7: #B15CFF; --pz7-rgb: 177 92 255;  --pz7-on: #0A0C10; /* Z7 Sprint                                */

  /* ── Heart-rate zones ─────────────────────────────────────────────────── */
  --hz1: #808A9C; --hz1-rgb: 128 138 156; --hz1-on: #0A0C10; /* Z1 Very light                            */
  --hz2: #3A84F2; --hz2-rgb: 58 132 242;  --hz2-on: #0A0C10; /* Z2 Light                                 */
  --hz3: #1F9D55; --hz3-rgb: 31 157 85;   --hz3-on: #0A0C10; /* Z3 Moderate                              */
  --hz4: #DB6511; --hz4-rgb: 219 101 17;  --hz4-on: #0A0C10; /* Z4 Hard                                  */
  --hz5: #F23F3F; --hz5-rgb: 242 63 63;   --hz5-on: #0A0C10; /* Z5 Maximum                               */
  --hero-glow: .22;                      /* max zone-tint alpha behind hero text (contrast-checked)      */

  /* ── Elevation (light: soft ink shadows; cards get a 1 px lift) ───────── */
  --e-1: 0 1px 2px rgb(17 20 27 / .06);            /* cards, tiles                                     */
  --e-2: 0 8px 24px rgb(17 20 27 / .16);           /* toasts, banners over content                     */
  --e-3: 0 -12px 40px rgb(17 20 27 / .18);         /* bottom sheets                                    */
  --e-3-side: -12px 0 40px rgb(17 20 27 / .18);    /* side sheets (landscape phone)                    */
  --e-4: 0 18px 48px rgb(17 20 27 / .24);          /* dialogs                                          */
  --e-brand: 0 8px 24px rgb(240 32 127 / .28);     /* primary (gradient) button glow                   */
}
/* Toasts stay dark ("inverse"): over any content, in a bright room too, they read at a glance (dark tokens). */
:root[data-theme="light"] .toast {
  --c-text-1: #F3F5F9; --c-text-2: #A8AFBD; --c-brand: #FF3D8F; --c-brand-text: #FF7DB2;
  --c-brand-soft: rgb(255 61 143 / .14); --c-warn: #FFB020; --c-danger: #FF4D5E;
  --c-line-strong: rgb(255 255 255 / .14);
}
/* The switch's on thumb: white on the brand track (text-1 is near-black here). */
:root[data-theme="light"] .switch[aria-checked="true"] .switch__thumb { background: var(--c-surface-1); }
/* Ring arcs: index.html's #g-ring gradient takes the deeper sunset (≥ 3.1:1 on the surface-3 track). */
:root[data-theme="light"] #g-ring > stop:first-child { stop-color: var(--c-brand-a); }
:root[data-theme="light"] #g-ring > stop:last-child { stop-color: var(--c-brand-b); }
/* The landscape goal-reached badge: a white check on the darker ok green (black would be 3.66:1, white is 5.75:1). */
:root[data-theme="light"] .rhead__goal.ring--met::after {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23fff' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E");
}
/* "No zone" (the PAUSED pill, a .ztag without zone) tints with the light surface-3. */
:root[data-theme="light"] [data-zone="none"] { --zone-rgb: 225 229 235; }
```

### 2.2 Zone reference table

| Zone | Name | Plain label (UI) | Bounds | Fill token | Text on fill | Contrast text/fill | Fill vs surface-1 |
|---|---|---|---|---|---|---|---|
| Power Z1 | Recovery | very easy | 0 – <55 % FTP | `--pz1` #8A94A6 | #0A0C10 | 6.40 | 5.86 |
| Power Z2 | Endurance | all-day pace | 55 – <75 % | `--pz2` #3D8BFF | #0A0C10 | 5.90 | 5.41 |
| Power Z3 | Tempo | comfortably hard | 75 – <90 % | `--pz3` #2FD37A | #0A0C10 | 9.99 | 9.15 |
| Power Z4 | Threshold | hard, steady breathing | 90 – <105 % | `--pz4` #FFD23F | #0A0C10 | 13.55 | 12.42 |
| Power Z5 | VO2 max | very hard, minutes only | 105 – <120 % | `--pz5` #FF8A2A | #0A0C10 | 8.31 | 7.62 |
| Power Z6 | Anaerobic | brief, hard bursts | 120 – <150 % | `--pz6` #FF4A4A | #0A0C10 | 5.90 | 5.41 |
| Power Z7 | Sprint | all-out, seconds only | ≥ 150 % | `--pz7` #B15CFF | #0A0C10 | 5.45 | 4.99 |
| HR Z1 | Very light | easy, relaxed | < 60 % max (incl. < 50 %) | `--hz1` | #0A0C10 | 6.40 | 5.86 |
| HR Z2 | Light | easy, you can chat | 60 – <70 % | `--hz2` | #0A0C10 | 5.90 | 5.41 |
| HR Z3 | Moderate | steady, short sentences | 70 – <80 % | `--hz3` | #0A0C10 | 9.99 | 9.15 |
| HR Z4 | Hard | hard, only a few words | 80 – <90 % | `--hz4` | #0A0C10 | 8.31 | 7.62 |
| HR Z5 | Maximum | all-out | ≥ 90 % | `--hz5` | #0A0C10 | 5.90 | 5.41 |

String formats (used everywhere, built by `strings.zoneFull()` etc.):
- **Full:** "Zone 3 · Tempo — comfortably hard" · **Short (pill / tag / bars):** "Z3 Tempo" (pill shows it uppercased
  by CSS) · **Descriptor:** "Comfortably hard" (sentence case when it starts a line) · **Watts:** "150–179 W"
  (low = ⌈lo × FTP⌉, high = ⌈hi × FTP⌉ − 1; Z1: "< 110 W"; Z7: "≥ 300 W"). Heart-rate zones use the same rules in
  bpm (max HR 182: Z1 "< 110 bpm", Z3 "128–145 bpm", Z5 "≥ 164 bpm").
- With heart-rate reserve (`profile.hrZoneMethod = 'hrr'`): bound = rest + k × (max − rest), same k.
- White text on any zone fill fails AA (1.44–3.59:1) and is **never** used. Zone colours are **never** used as text
  colour (Z2, Z6, Z7 fall below 4.5:1 on surface-3); zone names are written in text-1/text-2 beside a swatch, or in
  `var(--zone-on)` inside a fill (#0A0C10 on a zone, text-2 on `data-zone="none"`).
- **Light theme (1.2):** the same zones with the fills of §2.1.1 (Z1 #808A9C, Z2 #3A84F2, Z3 #1F9D55, Z4 #B07F00,
  Z5 #DB6511, Z6 #F23F3F, Z7 #B15CFF; HR zones as in the dark theme: Z4 = power Z5's fill, Z5 = power Z6's): #0A0C10
  text 5.18–5.62:1, fill vs surface-1 3.48–3.78:1 and vs bg 3.16–3.43:1 (§2.3.1). Zone colours stay marks, never text.
- **Colour-blind zone colours (1.5):** Settings › General › Zone colours swaps these fills, in either theme, for the
  palette of §7.35 (`<html data-zones="cb">`): the same zones, names and order, with neighbours kept apart for
  protanopia, deuteranopia and tritanopia; the light theme puts white text on its two deep fills (Z2, Z5).

### 2.3 Contrast table (WCAG 2.x, computed; every text pair ≥ 4.5:1 — the large-text exemption is never used)

| Pair | Foreground | Background | Ratio |
|---|---|---|---|
| text-1 on bg / bar / surface-1 / surface-2 / surface-3 | #F3F5F9 | #0A0C10 / #0D0F14 / #14171E / #1B1F28 / #262B37 | 17.93 / 17.56 / 16.43 / 15.11 / 12.97 |
| text-2 on bg / bar / s-1 / s-2 / s-3 | #A8AFBD | (same) | 8.88 / 8.70 / 8.14 / 7.49 / 6.43 |
| text-3 on bg / bar / s-1 / s-2 / s-3 | #8E95A8 | (same) | 6.54 / 6.40 / 5.99 / 5.51 / 4.73 |
| brand-text on bg / s-1 / s-2 / s-3 | #FF7DB2 | | 8.23 / 7.54 / 6.93 / 5.95 |
| brand-text on brand-soft over s-1 / s-2 (on-target chip, links on selected) | #FF7DB2 | #351C2E / #3B2336 | 6.50 / 5.96 |
| text-1 on brand-soft over s-2 / s-3 (selected chip, knob button) | #F3F5F9 | #3B2336 / #442E43 | 12.98 / 11.23 |
| **on-brand on sunset gradient** — stop A / midpoint / stop B (worst point of the whole gradient) | #1A0711 | #FF8A4C / #FF5C70 / #FF2E93 | **8.31 / 6.48 / 5.60** |
| white on sunset gradient — stop A / stop B (**rejected**, fails 4.5) | #FFFFFF | #FF8A4C / #FF2E93 | 2.34 / 3.46 |
| on-light on the white Pause button | #0A0C10 | #F3F5F9 | 17.93 |
| danger-text on bg / s-1 / s-2 / s-3 | #FF7683 | | 7.62 / 6.98 / 6.42 / 5.51 |
| danger-text on danger-soft over bg / on hold fill (danger 22 % over s-1) | #FF7683 | #2C151B / #48232C | 6.63 / 5.28 |
| warn on bg / s-1 / s-2 / s-3 · on warn-soft over bg (banner) | #FFB020 | | 10.70 / 9.81 / 9.02 / 7.74 · 8.46 |
| text-1 on warn-soft over bg (banner text) | #F3F5F9 | #2C2312 | 14.18 |
| ok on s-1 · on ok-soft over s-1 (GOAL badge) | #2FD37A | #14171E / #18332C | 9.15 / 6.91 |
| info on s-1 · on info-soft over s-1 | #4DA3FF | #14171E / #1D2C40 | 6.83 / 5.39 |
| est on s-1 · on est-soft over s-1 (the "est." tag) | #FFC56B | #14171E / #30291E | 11.49 / 9.16 |
| Hero glow worst case (Z4 tint at `--hero-glow` .22 over s-1): text-1 / text-2 / est tag (est on est-soft over the glow) | | #484025 | 9.45 / 4.68 / 5.22 |
| text-3 on the hero glow (Z1–Z7; best Z6, worst Z4) — **why text-3 is banned inside the hero** | #8E95A8 | #482228 … #484025 | 4.57 … **3.44** |
| Frozen value: text-1 at 60 % opacity over s-1 (charts' 90-day curve uses the same mix) | #9A9CA1 | #14171E | 6.54 |
| Zone fills with #0A0C10 text | | see §2.2 | 5.45 – 13.55 |
| `.zone-pill__n` inner pill = white 25 % over the zone fill, #0A0C10 text (Z7 worst / Z4 best) | #0A0C10 | #C585FF / #FFDD6F | 7.59 / 14.77 |
| (rejected) black 16 % inner pill: Z2 / Z6 / Z7 | #0A0C10 | #3375D6 / #D63E3E / #954DD6 | 4.33 / 4.31 / 4.02 |
| `data-zone="none"` fill ("PAUSED" pill, `.ztag` without zone): `--zone-on` = text-2 on surface-3 | #A8AFBD | #262B37 | 6.43 |
| (rejected) #0A0C10 on surface-3 | #0A0C10 | #262B37 | 1.38 |
| plain `.tag` (white 7 % over s-1 / s-2): text-2 | #A8AFBD | #24272E / #2B2F37 | 6.76 / 6.11 |
| `.card--accent` over bg / over s-1 (insight, still-riding): text-1 / text-2 / brand-text (worst stop) | | #25101E / #2E1A2B | 16.06 / 7.96 / 7.54 · 14.87 / 7.12 / 6.82 |
| text-1 on info-soft over bg (info banner) · on danger-soft over bg (danger banner) | #F3F5F9 | #142334 / #2C151B | 14.63 / 15.61 |
| toast (surface-2 at 96 %) over the brightest content (a Z4 fill): text-1 / brand-text action | | #242629 | 13.88 / 6.37 |

Non-text contrast (WCAG 1.4.11, ≥ 3:1): `--c-outline` vs s-1 / s-2 / s-3 = 3.89 / 3.58 / 3.07; brand ring
(focus, selected) vs bg / s-1 / s-2 / s-3 = 5.89 / 5.39 / 4.96 / 4.26; selected ring vs its own brand-soft fill over
s-3 (knob button) = 3.69; active tab icon `--c-brand` on its brand-soft pill = 5.02; switch thumb (text-1) vs the on
track (`--c-brand`) = 3.05; ring gradient end `#FF2E93` vs its surface-3 track = 4.09 (start 6.06); every zone fill vs
surface-1 ≥ 4.99; inactive pager dot (`--c-outline`) vs bg = 4.25; `--c-no-zone` vs s-1 / bg = 3.12 / 3.41 (it was
#4A5163 = 2.26, too faint); pause-sheet icons: warn on warn-soft = 7.47, danger on danger-soft = 4.72; data series vs
surface-1: HR 6.03, cadence 11.64, level 8.68, CTL 6.83, ATL 6.11, form + / − 8.14 / 9.81, volume 8.14, 90-day curve
6.54. 2.0 (exercise figures, strength minutes; computed by `tests/theme.test.mjs`): figure body / far limbs on the
stage (surface-2) = 13.94 / 4.22; the strength hatch (text-2) vs surface-1 = 8.14 — the body stays ≥ 7:1 so a figure
reads from 2 m.
**Decorative (exempt, never the only carrier of information):** ring tracks (surface-3, 1.27:1 on s-1 — the value arc
carries the data), unlit zone-bar segments (28 % zone tint, 1.45–2.08:1 — the lit segment, the white marker and the
zone name carry the data), card hairlines, chart grid lines, the frozen dashboard behind the paused sheet.

Usage rules that keep the table true:
- **No text-3 for anything the rider must read mid-ride.** On the live Main page, tile aux ("avg 82") and foot lines
  ("Hold the grips") are text-2; text-3 appears there only as stale or `--` numerals (deliberate de-emphasis, still
  5.99:1 on s-1). Inside the hero use only text-1, text-2 and the est. tag (text-3 drops to 3.44:1 on the glow).
- Zone fills carry text only in `var(--zone-on)` (#0A0C10 on zones, text-2 on `none`).
- Brand pink **text** is always `--c-brand-text`, never `--c-brand`. Danger **text** is always `--c-danger-text`.
- Opacity dimming is allowed only on text-1 (≥ 60 %) or on inactive content (disabled controls at 40 %, the frozen
  dashboard behind the paused sheet at 38 % + scrim — both exempt as inactive UI per WCAG).
- The hero zone glow never exceeds `--hero-glow` (.22) alpha.
- The colour-blind zone colours (1.5, Settings › General › Zone colours) have their own computed rows, both themes, in
  §7.35.

#### 2.3.1 Light theme (1.2, §2.1.1) — computed by `tests/theme.test.mjs` from the light tokens
Every row below is recomputed from `css/app.css` on each test run and must match this table digit for digit, so a
token change updates it (the test prints the expected row). Same rules as above: text ≥ 4.5:1 with no large-text
exemption, graphics and UI parts ≥ 3:1. Alpha colours are composited over the background named in the row.

| Pair (light) | Foreground | Background | Ratio |
|---|---|---|---|
| text-1 on bg / bar / s-1 / s-2 / s-3 | #11141B | #F2F4F7 / #FFFFFF / #FFFFFF / #EDF0F4 / #E1E5EB | 16.72 / 18.43 / 18.43 / 16.12 / 14.57 |
| text-2 on bg / bar / s-1 / s-2 / s-3 | #4A5160 | #F2F4F7 / #FFFFFF / #FFFFFF / #EDF0F4 / #E1E5EB | 7.23 / 7.96 / 7.96 / 6.97 / 6.30 |
| text-3 on bg / bar / s-1 / s-2 / s-3 | #5D6474 | #F2F4F7 / #FFFFFF / #FFFFFF / #EDF0F4 / #E1E5EB | 5.38 / 5.93 / 5.93 / 5.19 / 4.69 |
| brand-text on bg / s-1 / s-2 / s-3 | #B8124F | #F2F4F7 / #FFFFFF / #EDF0F4 / #E1E5EB | 5.89 / 6.49 / 5.67 / 5.13 |
| brand-text on brand-soft over s-1 / s-2 (on-target chip, links on selected) | #B8124F | #FFE8F2 / #EFDBE8 | 5.58 / 4.93 |
| text-1 on brand-soft over s-2 / s-3 (selected chip, knob button) | #11141B | #EFDBE8 / #E5D1E0 | 14.01 / 12.75 |
| **on-brand on the sunset gradient** — stop A / midpoint / stop B | #1A0711 | #D85424 / #E43A52 / #F0207F | 4.82 / 4.64 / 4.82 |
| on-light on the near-black Pause button / pressed (text-2) | #FFFFFF | #11141B / #4A5160 | 18.43 / 7.96 |
| danger-text on bg / s-1 / s-2 / s-3 | #B3261E | #F2F4F7 / #FFFFFF / #EDF0F4 / #E1E5EB | 5.93 / 6.54 / 5.72 / 5.17 |
| danger-text on danger-soft over bg / on the hold fill (danger 22 % over s-1) | #B3261E | #F4E0E5 / #F6D1D5 | 5.18 / 4.67 |
| warn on bg / s-1 / s-2 / s-3 / on warn-soft over bg (banner) | #8C4C00 | #F2F4F7 / #FFFFFF / #EDF0F4 / #E1E5EB / #F5E6CC | 6.05 / 6.67 / 5.83 / 5.27 / 5.42 |
| text-1 on warn-soft over bg (banner text) | #11141B | #F5E6CC | 14.98 |
| ok on s-1 / on ok-soft over s-1 (GOAL badge) | #17753F | #FFFFFF / #DAF7E7 | 5.75 / 5.05 |
| info on s-1 / s-2 / on info-soft over s-1 (form word, Diagnostics) | #1565C0 | #FFFFFF / #EDF0F4 / #E6F2FF | 5.75 / 5.03 / 5.06 |
| est on s-1 / on est-soft over s-1 (the "est." tag) | #7A4700 | #FFFFFF / #FFF1D7 | 7.70 / 6.90 |
| text-1 on info-soft over bg / on danger-soft over bg (banners) | #11141B | #DBE9F8 / #F4E0E5 | 14.94 / 14.60 |
| text-1 on the hero glow (zone at `--hero-glow` over s-1), Z1 … Z7 | #11141B | #E3E5E9 / #D4E4FC / #CEE9DA / #EEE3C7 / #F7DDCB / #FCD5D5 / #EEDBFF | 14.61 / 14.30 / 14.29 / 14.43 / 14.18 / 13.70 / 14.22 |
| text-2 on the hero glow, Z1 … Z7 | #4A5160 | #E3E5E9 / #D4E4FC / #CEE9DA / #EEE3C7 / #F7DDCB / #FCD5D5 / #EEDBFF | 6.31 / 6.18 / 6.18 / 6.24 / 6.13 / 5.92 / 6.15 |
| est tag on the hero glow (est on est-soft over the glow), Z1 … Z7 | #7A4700 | #E8DBC5 / #DCDBD4 / #D7DFB9 / #F1DAA9 / #F8D5AC / #FDCEB4 / #F1D3D7 | 5.63 / 5.54 / 5.55 / 5.62 / 5.54 / 5.37 / 5.51 |
| on-zone on the zone fills Z1 … Z7 | #0A0C10 | #808A9C / #3A84F2 / #1F9D55 / #B07F00 / #DB6511 / #F23F3F / #B15CFF | 5.62 / 5.37 / 5.60 / 5.48 / 5.48 / 5.18 / 5.45 |
| on-zone on `.zone-pill__n` (white 25 % over the fill), Z1 … Z7 | #0A0C10 | #A0A7B5 / #6BA3F5 / #57B680 / #C49F40 / #E48C4D / #F56F6F / #C585FF | 8.10 / 7.63 / 7.84 / 7.81 / 7.60 / 6.88 / 7.62 |
| text-2 on `data-zone="none"` (surface-3) | #4A5160 | #E1E5EB | 6.30 |
| text-2 on the plain `.tag` (ink 7 % over s-1 / s-2) | #4A5160 | #EEEFEF / #DEE1E5 | 6.91 / 6.07 |
| text-1 on `.card--accent` over bg / over s-1 (both stops) | #11141B | #F0E7E6 / #F2E1EC / #FCF1ED / #FEEBF3 | 15.16 / 14.70 / 16.62 / 16.14 |
| text-2 on `.card--accent` over bg / over s-1 (both stops) | #4A5160 | #F0E7E6 / #F2E1EC / #FCF1ED / #FEEBF3 | 6.55 / 6.35 / 7.18 / 6.97 |
| brand-text on `.card--accent` over bg / over s-1 (both stops) | #B8124F | #F0E7E6 / #F2E1EC / #FCF1ED / #FEEBF3 | 5.34 / 5.18 / 5.85 / 5.68 |
| text-1 on the alert banner (accent wash over s-2, both stops) | #11141B | #EBE4E3 / #EDDDE9 | 14.69 / 14.14 |
| text-2 on the alert banner (accent wash over s-2, both stops) | #4A5160 | #EBE4E3 / #EDDDE9 | 6.35 / 6.11 |
| the dark toast (96 % over white): text-1 / text-2 / brand-text action | #F3F5F9 / #A8AFBD / #FF7DB2 | #242831 | 13.52 / 6.70 / 6.20 |
| text-1 at 60 % over s-1 (pending level; the 90-day curve uses the same mix) | #707276 | #FFFFFF | 4.82 |

| Part (light) | Colour | Against | Ratio |
|---|---|---|---|
| `--c-outline` vs s-1 / s-2 / s-3 | #737B8C | #FFFFFF / #EDF0F4 / #E1E5EB | 4.25 / 3.72 / 3.36 |
| brand ring (focus, selected) vs bg / s-1 / s-2 / s-3 | #D81B60 | #F2F4F7 / #FFFFFF / #EDF0F4 / #E1E5EB | 4.49 / 4.95 / 4.33 / 3.91 |
| selected ring vs its brand-soft fill over s-3 (knob button) | #D81B60 | #E5D1E0 | 3.42 |
| active tab icon on its brand-soft pill over the bar | #D81B60 | #FFE8F2 | 4.26 |
| switch: the white thumb on the on track (`--c-brand`) | #FFFFFF | #D81B60 | 4.95 |
| ring and goal-bar gradient — stop A / midpoint / stop B vs the surface-3 track | #D85424 / #E43A52 / #F0207F | #E1E5EB | 3.19 / 3.30 / 3.18 |
| zone fills Z1 … Z7 vs s-1 | #808A9C / #3A84F2 / #1F9D55 / #B07F00 / #DB6511 / #F23F3F / #B15CFF | #FFFFFF | 3.48 / 3.64 / 3.49 / 3.57 / 3.57 / 3.78 / 3.59 |
| zone fills Z1 … Z7 vs bg | #808A9C / #3A84F2 / #1F9D55 / #B07F00 / #DB6511 / #F23F3F / #B15CFF | #F2F4F7 | 3.16 / 3.31 / 3.17 / 3.24 / 3.24 / 3.43 / 3.26 |
| zone-bar marker (text-1) vs the zone fills Z1 … Z7 | #11141B | #808A9C / #3A84F2 / #1F9D55 / #B07F00 / #DB6511 / #F23F3F / #B15CFF | 5.29 / 5.06 / 5.28 / 5.16 / 5.16 / 4.88 / 5.13 |
| inactive pager dot (`--c-outline`) vs bg | #737B8C | #F2F4F7 | 3.86 |
| `--c-no-zone` vs s-1 / bg | #7D8494 | #FFFFFF / #F2F4F7 | 3.75 / 3.40 |
| pause-sheet icons: warn on warn-soft / danger on danger-soft (over s-1) | #8C4C00 / #D42F3F | #FFEFD2 / #FFEAEC | 5.88 / 4.26 |
| invalid input border (`--c-danger`) vs s-2 | #D42F3F | #EDF0F4 | 4.29 |
| streak icon: flame on flame-soft over s-1 | #B4470E | #FFEADF | 4.70 |
| ok check vs s-1 / info icon on info-soft over s-1 | #17753F / #1565C0 | #FFFFFF / #E6F2FF | 5.75 / 5.06 |
| landscape goal-reached badge: the white check on `--c-ok` | #FFFFFF | #17753F | 5.75 |
| data series vs s-1: HR / cadence / level / CTL / ATL / form + / form − / volume / 90-day curve | #E0234E / #5A6B84 / #8A7443 / #1E6FD9 / #D63A6E / #6B7385 / #B86E00 / #6B7385 / #707276 | #FFFFFF | 4.65 / 5.42 / 4.51 / 4.85 / 4.48 / 4.76 / 3.99 / 4.76 / 4.82 |
| figure body / far limbs (`--c-fig` / `--c-fig-far`) on the stage (`--c-stage`) | #232A36 / #7D8494 | #EDF0F4 | 12.62 / 3.28 |
| the strength hatch (`--c-strength`) vs s-1 | #4A5160 | #FFFFFF | 7.96 |

Light-theme notes: white on the deeper sunset stays rejected (4.02 / 4.18 / 4.02 at stop A / midpoint / stop B).
**Decorative (exempt)** as in the dark theme: ring and goal-bar tracks (surface-3 on white, 1.26:1), unlit zone-bar
segments (28 % zone tints, 1.35–1.47:1), card hairlines, chart grid lines, the frozen dashboard behind the paused
sheet. The usage rules above hold unchanged; in addition, toasts always keep their dark surface and the dark text
tokens (§2.1.1).

---

## 3. App shell and layout system

### 3.1 Shell (`index.html`)
```html
<html lang="en" data-ride="idle" data-route="ride" data-lock="off" data-player="idle">
<head> … <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#0A0C10"> <meta name="color-scheme" content="dark">
  <script id="theme-boot">/* 1.2: paints the theme before the first frame (§7.23) */</script> …
  <link rel="stylesheet" href="css/app.css" id="app-css">     <!-- 2.0: then one stylesheet per feature -->
  <link rel="stylesheet" href="css/workouts.css"> … </head>
<body class="app">
  <svg class="u-hidden" aria-hidden="true"><!-- icon sprite: every <symbol id="i-…"> of §11 --></svg>
  <main id="view" class="view" tabindex="-1"></main>
  <nav id="tabs" class="tabbar" aria-label="Main">
    <a class="tab" href="#/ride" aria-current="page">
      <span class="tab__ic"><svg class="ic" aria-hidden="true"><use href="#i-bike"/></svg></span>
      <span class="tab__label">Ride</span></a>
    <a class="tab" href="#/workouts">…#i-dumbbell… Workouts</a>   <!-- 2.0 -->
    <a class="tab" href="#/history">…#i-history… History</a>
    <a class="tab" href="#/progress">…#i-progress… Progress</a>
    <a class="tab" href="#/settings">…#i-settings… Settings</a>
  </nav>
  <div id="overlay-root"></div>                 <!-- sheets, dialogs, the setup -->
  <div id="toast-root" class="toast-root"></div>
  <div id="sr-live" class="u-sr" aria-live="polite"></div>   <!-- event announcements only (§12) -->
</body></html>
```
`app.js` keeps these attributes on `<html>` up to date; CSS keys off them:
- `data-ride` = recorder state mapped to `idle | riding | paused` (`finished` → `idle`).
- `data-route` = `ride | history | detail | summary | progress | settings | diagnostics | badges | year | workouts |
  workout | train | edit` (`badges`: 1.4, §5.6.1; `year`: 1.4, §7.31; `workouts`, `workout`, `train`: 2.0, §3.2;
  `edit`: 2.1, the strength editor, §3.2, §5.15).
- `data-player` = `idle | active` (2.0): `active` while a strength workout or a session runs (`app.js`); it hides the
  tab bar (§3.2).
- `data-lock` = `on | off` (touch lock, §7.10).
- `data-theme` = `dark | light` (1.2): the painted theme; index.html's inline script sets it before the first paint
  (§7.23).
- `data-zones` = `standard | cb` (1.5): the zone colours (§7.35); `app.js` sets it when the settings load or change.

**One live window.** Momentum runs in one window at a time (an installed app plus a forgotten browser tab would
otherwise record the same ride twice). At startup `app.js` requests the Web Lock `momentum-main` with
`ifAvailable: true` and holds it for the page life. Without the lock the window renders only the `.empty` state
"Momentum is open in another window" / "Use that window, or move Momentum here." with primary "Use here" (requests
the lock with `steal: true`) — no Bluetooth, no recorder. The window that loses the lock flushes its recorder snapshot
to `kv 'activeRide'`, disconnects the bike and strap, and shows the same empty state; the window that took over then
starts normally (crash recovery picks up an active ride). Browsers without `navigator.locks` skip this check.

### 3.2 Routes and chrome

| Route | View | `data-route` | Tab bar | Header |
|---|---|---|---|---|
| `#/ride` (default; `?go=1` from the manifest shortcut focuses the Connect button; 4.6 `?open=race \| video` opens the race's or the scenic video's sheet) | Ride: **home** when `data-ride="idle"`, **live** when `riding`/`paused` | `ride` | visible on home; **hidden while a ride is active (riding and paused)** | home: none (greeting); live: ride header |
| `#/history` | History | `history` | visible | `.page__head` "History" |
| `#/ride/<id>` | Ride detail | `detail` | visible (History tab active) | `.topbar` back · name · ⋯ |
| `#/ride/<id>?new=1` | Post-ride summary | `summary` | **hidden** | `.topbar` ✕ · "Ride saved" · share |
| `#/progress` | Progress | `progress` | visible | `.page__head` "Progress" |
| `#/settings` (2.1: the hub; `?section=<key>` one of its ten pages — 3.7 adds Appearance — §5.7, §7.40) | Settings | `settings` | visible | `.page__head` "Settings"; a page: its own top bar (§5.7) |
| `#/diagnostics` | Diagnostics | `diagnostics` | visible (Settings tab active); hidden while a ride is active | `.topbar` back · "Diagnostics" |
| `#/badges` (1.4) | Badges (§5.6.1) | `badges` | visible (Progress tab active) | `.topbar` back · "Badges" |
| `#/year` (1.4) | Year in review (§7.31), opened from the Progress card | `year` | visible (Progress tab active) | `.topbar` back · "2026 so far" / "2026 in review" |
| `#/workouts` (2.0; `?section=mine \| library \| exercises \| plans` — 2.3 `challenges`, 2.4 `combos` — and `?ex=<id>`, the exercise sheet) | The Workouts tab (§5.13) and its sub-lists | `workouts` | visible (Workouts tab active) | `.page__head` "Workouts"; a sub-list: `.topbar` back |
| `#/workout/<id>` (2.0) | A workout page (§5.13) | `workout` | visible (Workouts tab active) | `.topbar` back · name · ⋯ |
| `#/train` (2.0) | The player (§5.16) | `train` | **hidden** | the player's own header |
| `#/edit/<id>` (2.1; `#/edit/new?kind=strength&t=circuit \| sets \| intervals \| superset`, `&from=<id>` for "Copy to my workouts"; 2.4 `kind=combo`) | The strength editor (§5.15) | `edit` | **hidden** (no tab current) | the editor's own top bar (§5.15) |

Decisions:
- **Paused hides the tab bar too.** A paused ride is still an active ride: leaving the live view invites forgotten
  rides, and everything needed while paused (Resume, Finish, goal, HR strap, sounds, diagnostics) is on the paused
  sheet and the ⋯ menu. CSS: `html:is([data-ride="riding"],[data-ride="paused"]) .tabbar,
  html[data-route="summary"] .tabbar { display: none }`.
- **While a ride is active the router forces `#/ride`**, except `#/diagnostics` opened from the ride ⋯ menu (it shows
  a "Back to ride" button in its top bar). Any other hash change is replaced by `#/ride`.
- **2.0: a live workout pins `#/train` the same way** (`app.js` `pinRoute()`: a ride riding or paused → `#/ride`; a
  strength workout running or paused → `#/train`; 2.4: a session between parts → `#/train`, during a bike part
  `#/ride`); `#/diagnostics` stays reachable. The tab bar hides while a workout or a session is live
  (`html[data-player="active"] .tabbar`) and on `#/train` itself. Back with no earlier in-app entry goes to the pin,
  else to the parent: `#/workout/<id>` and `#/train` → `#/workouts`, a Workouts sub-list → `#/workouts`.
- **2.1:** the editor hides the tab bar too (`html[data-route="edit"] .tabbar`) and no tab is current there; Back
  with no earlier entry goes from `#/edit/<id>` to its workout page `#/workout/<id>` (a new workout: to the page of the
  workout it copies, `from`, else `#/workouts`), from a Settings page (`#/settings?section=…`) to the hub
  `#/settings`, and from `#/diagnostics` to its page of the hub, `#/settings?section=devices` (`app.js`
  `parentHash()`).
- The setup (§7.81) is an overlay (`.setup` in `#overlay-root`) on first launch and from "Set up my goals": over the page
  and the tab bar, under sheets, dialogs and toasts (`--z-onb` 28; 60 until 4.8, when nothing opened over it).

### 3.3 Breakpoints

| Name | Media query | Effect |
|---|---|---|
| Portrait phone (default) | — | single column, bottom tab bar, portrait ride template |
| **Landscape phone** | `(orientation: landscape) and (max-height: 520px) and (min-width: 700px)` | tab bar becomes an 80 px **left rail**; ride uses the landscape template (§5.2.2); sheets become **side sheets**; page content is a centred column (max 640 px) except Ride home (2 columns). 1.1: the cockpit's fixed columns (216 + 2 × 142 px) need 700 px of width, so a narrower landscape window (a split-screen half, a pop-up view, a 640 × 360 phone) is a short window instead |
| **Short window** (split screen, pop-up view) | `(max-height: 609px)` and not the landscape phone | the portrait layouts with a compact live ride: 48 px ride header, 24 px pager, 56 px ride controls and a Main page that fits without scrolling; bottom sheets; 56 px tab bar (§3.14) |
| Wide (tablet, desktop) | `(min-width: 700px) and (min-height: 521px)` | everything renders in a centred column: pages max 600 px, the live ride max 520 px wide × 920 px tall (portrait template), tab bar inside the same column |

Desktop Chrome / Edge therefore always gets the portrait layouts, centred (a desktop window under 610 px tall is wide
and short at once: the centred column with the short-window frame). The landscape-phone query lives in three places
that must stay identical: `css/app.css` (§14), `ride-live.js` (`LANDSCAPE_MQ`: the header sub-line and the ring) and
`dom.js` (the side sheet's drag direction).

### 3.4 Safe areas, standalone, viewport
- `viewport-fit=cover`; heights use `100dvh`. Padding adds `env(safe-area-inset-*)`: tab bar bottom, ride controls
  bottom, rail left, landscape ride left **and** right (camera cut-out can be on either side), sheets bottom.
- Same layout in a browser tab and installed (`display-mode: standalone`); only install UI is hidden when
  `matchMedia('(display-mode: standalone)').matches`.
- No manifest `orientation` (respect the phone's rotation lock). Optional **Full screen** (ride ⋯ menu, a tap) calls
  `document.documentElement.requestFullscreen()`; off by default so the clock and battery stay visible.
- Global: `overscroll-behavior: none` on `html, body` (pull-to-refresh would reload the page and drop Bluetooth);
  `touch-action: manipulation` (no double-tap zoom). In the live ride: `user-select: none`,
  `-webkit-touch-callout: none`, and `contextmenu` is prevented.

### 3.5 Tab bar and rail (`.tabbar`)
- Portrait: 64 px + bottom inset, background `--c-bar`, top hairline `--c-line`, equal `.tab` cells (2.0: five — Ride ·
  Workouts · History · Progress · Settings — `grid-template-columns: repeat(var(--tabs), minmax(0, 1fr))`, `--tabs`
  set by `app.js` from `tabsFor()`; 2.3 has four without the bike): 24 px icon in a 58 × 30 px `.tab__ic` pill, 12 px /
  600 label. Active (`aria-current="page"`): pill `--c-brand-soft`, icon `--c-brand`, label `--c-text-1` weight 700.
  Inactive: icon + label `--c-text-2`. At 360 px a cell is 72 px (the pill + 7 px each side); a label stays within
  64 px of 12 px bold (about 10 characters; "Workouts" is 51.6 px). Labels come from the `tab.*` keys (`app.js` sets
  them; the inline HTML is the English first paint). **3.0 (§7.59, ARCHITECTURE §10 D46): three tabs — Train ·
  Progress · Settings — with or without the bike;** a cell at 360 px is 120 px, so a label may be about 16 characters
  ("Entraînement" in French). **3.5 (§7.64, ARCHITECTURE §10 D51): four tabs — Train · Create · Progress · Settings;** a
  cell at 360 px is 90 px, so a label stays within 86 px of 12 px bold, about 12 characters ("Entraînement", "Fortschritt").
- Landscape phone: 80 px rail on the left (+ left inset), items stacked top-down with 8 px gaps, same visuals (five
  60 px items + 4 × 8 + 16 = 348 px, which fits a 390 px-tall phone).
- Short window (§3.14): the portrait bar at 56 px + bottom inset, 2 px between the icon pill and the label.
- Tapping the active tab scrolls its page to the top; 2.0: on a sub-page or a query of that tab (a Workouts sub-list,
  `#/workout/<id>`, `#/badges`; 2.1 a Settings page) it returns to the tab's root (`app.js` `tabTap()`).

### 3.6 Page scaffold
- Normal views: `.page` (vertical scroll container, `scroll-padding-top: 64px`) → `.page__head` (64 px,
  `position: sticky; top: 0`, background `--c-bg`; `.page__title` 30 / 800, `.page__actions` with `.icon-btn`s) →
  `.page__body` (gutter 16 px, `.stack` with 12 px gaps, bottom padding 24 px).
- Drill-down views (detail, summary, diagnostics): `.topbar` (56 px: left `.icon-btn` back/close, centre
  `.topbar__title` 15 / 600 text-2, right actions) + `.page__body`.
- Focus: on route change, focus moves to `#view` (tabindex −1) and the page title is announced by its heading.

### 3.7 Ride page swiper (live ride)
- `.ride__pages` is a horizontal **scroll-snap** container: `display: grid; grid-auto-flow: column;
  grid-auto-columns: 100%; overflow-x: auto; scroll-snap-type: x mandatory; overscroll-behavior-x: contain;
  scrollbar-width: none`. Each `.ride__page` has `scroll-snap-align: start`; pages 2–4 scroll vertically inside.
- Order: **1 Main · 2 All numbers · 3 Graph · 4 Laps**. The ride header and the controls never move. 1.5: a ride
  with a scenic video has a **Video** page before Main (§5.2.11, §7.34): Video · Main · All numbers · Graph · Laps.
- Current page = the page ≥ 60 % visible (IntersectionObserver); `.pager__dot[aria-current="true"]` follows.
  Tapping a dot scrolls to its page (`behavior: smooth`, `auto` under reduced motion).
- Every ride starts on its first page (Main, or Video with a scenic video); pause / resume and rotation keep the
  current page.
- First two rides: after 20 s of riding, toast "Swipe for all numbers →" (4 s) once per ride.

### 3.8 Sheets (`.sheet`)
- Portrait: bottom sheet, full width, max-height 88dvh, top radius 28 px, `--c-surface-1`, top edge
  `--c-line-strong`, `--e-3`, 40 × 4 px grab handle, content scrolls inside `.sheet__body`. Landscape phone: **side
  sheet** from the right, width `min(420px, 62vw)`, full height, left radius 28 px. Wide screens: centred bottom sheet
  max 560 px wide.
- Open: slide 280 ms `--ease-out` (fade 120 ms under reduced motion) with `.scrim` fading in. Close: 200 ms
  `--ease-in`.
- Dismiss: tap scrim, drag the handle down > 80 px, Back gesture, Esc — **unless** opened with `dismissible: false`
  (paused sheet, crash recovery). Each open sheet pushes one history state (`{ overlay: id }`, same hash) so Back
  closes it — except the live ride's "Ride in progress" sheet, which Back itself opens (no tap, so no history entry;
  the live view's `CloseWatcher` closes it, §7.11).
- Focus: trapped in the sheet, first focusable element (or the title) receives focus, focus returns to the opener on
  close. Stacking: the paused sheet is opened with `base: true` and stays as a base layer — one more sheet (ride
  menu, knob picker, explain, goal, strap, connection, demo) may open above it; elsewhere a new sheet replaces the open
  one; a dialog may open on top of any sheet. 4.4: a sheet that is a step of the form below it opens with `over: true` and
  leaves it open (§7.77).
- Keyboard (4.0): Chrome on Android keeps the page its size and lays the keyboard over it, so while one types the sheet
  moves up above the keys and is no taller than the room left there (`html[data-keyboard]`, `keyboardRoom` in
  js/ui/dom.js); the field stays in view and the Save button can be tapped without closing the keyboard. The Android app
  shrinks its page itself. A phone on its side has too little room above the keys: nothing moves there.
- `.sheet__actions` is a sticky footer inside the sheet (it never scrolls away): on the paused sheet Resume /
  Reconnect / Connect and Hold to finish stay visible on a 640 px-tall phone and in the 390 px-tall landscape side
  sheet, while the rest of the content scrolls in `.sheet__body`.
- Behind the paused sheet the live dashboard gets `.is-dim` (opacity .38, saturate .4) — inactive content.

### 3.9 Dialogs (`.dialog`)
- Centred card, max 340 px wide, `--c-surface-1`, radius 20, `--e-4`, scrim. Title 20 / 700, body 15 / 400 text-2,
  actions in a row (stacked full-width when there are 3, or when the screen is narrower than 340 px).
- The destructive action uses `.btn--danger` and is **never** the default focus; focus goes to the safe action.
- `ctx.ui.confirm()` resolves `true`/`false`; Back / Esc / scrim = the safe answer (except recovery: not dismissible).

### 3.10 Toasts (`.toast`)
- One at a time; a new toast replaces the current one. Placement: **live ride → top**, 8 px under the ride header,
  or under the `.ride__banner` while one is shown (a toast never covers a banner); in landscape at the top of the
  pages area; everywhere else → bottom, 12 px above the tab bar (or the sticky Done bar).
- Durations: info 4 s; lap and cue toasts 6 s; toasts with an action (Undo, Reload) 10 s; errors 6 s.
- Max width 560 px, `--c-surface-2` at 96 % opacity, border `--c-line-strong`, radius 18, `--e-2`, 14 px text with an
  optional 20 px icon and one `.toast__action` text button (brand-text, 48 px hit).
- Toasts never carry the only copy of critical information (that lives in banners or sheets).
- The interval alert's `.alert-banner` (§7.19, 1.1) is not a toast: it sits first in `#toast-root`, so a toast
  stacks under it and never covers it.

### 3.11 Banners (`.banner`)
- Persistent state messages, in flow (they push content down, never cover controls): at the top of a page body, or in
  the live ride directly under the ride header (`.ride__banner`). Stay until the state resolves.
- Always icon + words; optional actions on the right. The complete list (no other banners exist in v1; the 1.1
  interval alert's `.alert-banner` is an overlay in `#toast-root`, §7.19, not one of these):

| Banner | Kind · icon | Where | Text (§9) | Shown while |
|---|---|---|---|---|
| Short stop | `--warn` · `i-pause` | live, `.ride__banner` | `banner.short` + pause timer | auto-paused < 10 s |
| No data | `--warn` · `i-warning` | live, `.ride__banner` (replaces the short-stop banner, keeps its timer) | `banner.noData` | bike connected, no notification for ≥ 10 s |
| Rides can't be saved | `--danger` · `i-warning` | Ride home, top of the page body | `err.idb` | IndexedDB unavailable |
| Auto-saved ride | `--info` · `i-info` | summary, under the celebration | `autoFinish.banner` | ride saved after 60 min paused |
| Update ready | `--info` · `i-refresh` + `.btn--text` "Reload" | the Settings hub, top of its body (2.1, §5.7) | `set.updateReady` | a new service worker waits and no ride is active |
| Backup reminder (1.1) | `--info` · `i-download` + `.btn--primary.btn--sm` "Back up now" · `.btn--ghost.btn--sm` "Later" (`.backup-banner`: the buttons on a row under the text) | Settings › Backup & data, at the top of the page, above its rows (2.1, §5.7) | `backup.nudge.*` | a backup is due and was not put off (§7.20) |

### 3.12 View transitions and motion
- Route changes and the home ↔ live switch use `document.startViewTransition()` when available (default crossfade,
  `--t-base`); no slide or zoom transitions anywhere. Without the API, swap instantly.
- Live values never animate (no tweening, no counting up). Zone colour changes are instant.
- Rings sweep once on first paint (`--t-ring`, `--ease-out`); later updates jump.
- Buttons: `:active` → `transform: scale(.98)` and one surface step lighter, 120 ms.

### 3.13 Reduced motion (`prefers-reduced-motion: reduce`)
- All `--t-*` durations become 1 ms (token block); sheets fade instead of slide; no view transitions; smooth
  scrolling off.
- No medal scale-in, no ring sweep, no pulsing (Resume nudge, connecting spinner become static icons); the confetti
  is static anyway and stays. No interval-alert edge flash (§7.19; the banner still shows).
- Hold buttons show a stepped "0 % … 100 %" label instead of a sweeping fill.
- Nothing ever flashes more than 3 times per second (zone hysteresis guarantees it for zone changes).

### 3.14 Short windows (split screen, pop-up view)
1.1. Riders put Momentum in Android split screen or the pop-up view to watch YouTube or Netflix in the other part of
the screen. Target windows: split screen stacked on a portrait phone, about **412 × 430** and **360 × 400** per app;
side by side on a landscape phone, about **455 × 412**; a small pop-up view, about **360 × 320**. The same rules serve
short browser tabs, 2 : 1 splits (600 × 412) and 640 × 360 phones in landscape. It is CSS (`css/app.css` §14b) plus
two small JS parts: the landscape-phone query shared with `ride-live.js` and `dom.js` (§3.3) and the heart-rate hero's
`.is-missing` class (§4.6). Rotating, resizing or dragging the split divider never rebuilds the DOM or changes the
slots, and the fit rule (§4.6) refits the numerals on resize.

**Which windows.** `(max-height: 609px)` and not the landscape phone (§3.3): below 610 px the portrait Main page no
longer fits (ride header 62 + rows 440 + pager 28 + controls 80). Such a window keeps the portrait layouts — single
column, bottom tab bar, bottom sheets (never side sheets) — with the changes below. 390 × 844, 360 × 640 and the
landscape phone (844 × 390) are unchanged, except a 360 × 640 Main page under the short-stop banner (see Result).

**Live ride frame.** Ride header 48 px: goal ring 40 px ("79%" 11 px), clock 28 px × `--num-scale`, sub-line 12 px;
the three 44 px chips keep their 48 px hit areas. Pager 24 px (dots 48 × 24, still ≥ 24 px for WCAG 2.5.8). Ride
controls 56 px (Lap 1fr · Pause 2fr, gap 12, row 64 px with the 8 px bottom padding). Toasts sit 8 px under the 48 px
header (§3.10). Tokens in the short-window block: `--rhead-h` 48, `--pager-h` 24, `--rc-h` 64, `--ride-ctl-h` 56,
`--tabbar-h` 56.

**Main page.** It adapts to its own height (container queries on `.ride__pages`, `.hero` and `.tile`), so it also
copes when a banner (§3.11) takes room above it:

| Main page height | Rows | What shows |
|---|---|---|
| ≥ 440 px | portrait rows (§5.2.1; the trend hides at ≤ 560 px as before) | everything |
| < 440 px | `minmax(0, 1fr) clamp(80px, 29%, 116px) clamp(56px, 23%, 84px)`, gaps 8 | hero, medium and small tiles; under 400 px the medium level tile puts − / + side by side under its label and number, as in a small slot (§4.6) |
| < 234 px | `minmax(0, 1fr) clamp(80px, 40%, 116px)` | hero and medium tiles; the small tiles stay one swipe away on All numbers |
| 150–439 px and at least twice as wide as tall | two columns: `"hero t2" "hero t3"` | the hero on the left, the medium tiles over the small ones on the right (640 × 360, 600 × 412) |

- **Hero** by its own height: under 220 px insets of 10 px; under 180 px the zone bar gives way (the zone pill keeps
  the zone in words); under 133 px the foot gives way — in a target-zone ride its on-target chip takes the zone
  pill's place in the top row, and a heart-rate hero without a reading (`.is-missing`) keeps its foot, which says
  why; under 76 px (only under a banner in a pop-up view) the label row goes too. The numeral fills the room left:
  (height − insets and rows) × .98, i.e. ÷ (.92 line height × 1.1), so Number size L fills it and S / M are smaller.
- **Tiles** by their own height: a medium tile under 116 px has 8 px insets and a 20 px label row, a small tile under
  84 px 6 px insets and an 18 px label row (target chips 20 / 18 px tall); numerals fill the room left the same way.
  A medium tile without a heart-rate reading shows the reason in place of the dashes; on a small tile under 63 px the
  reason gets one line.
- **Medium level tile** (Main page under 400 px, where the medium row drops under the vertical stepper's 116 px): −
  and + are 48 px tall, side by side; the level number (the knob-picker button) gets the top row, 18–54 px tall with
  a numeral of 18 px or more — the picker is also on the paused sheet and the home card (§12).
- Result (Number size M, TEB6 automatic layout; card height, then numeral size): 412 × 430 → hero 125 px (74 px),
  medium tiles 85 px (46 px), small 68 px (35 px) · 360 × 400 → hero 107 (56), medium 80 (41), small 61 (28) ·
  455 × 412 → hero 117 (65), medium 80 (41), small 63 (31) · 360 × 320 → hero 96 (45) and the two medium tiles,
  80 (41) · 640 × 360 → a 300 × 224 hero (107) beside the five tiles · under the short-stop banner on a 360 × 640
  phone the Main page is 414 px: hero 198 (88), tiles unchanged, so the small tiles are no longer cut off.
- **A workout ride (1.3, §5.2.10)** puts the compact workout panel (78 px + 8 px gap) between the header and the pages,
  and the Main page adapts to the height left, as under a banner: 412 × 430 → hero 117 px and the medium tiles 83 px
  (− / + side by side), the small tiles one swipe away · 360 × 400 → hero 90, medium tiles 80 · 455 × 412 → hero 102,
  medium tiles 80: a Main page under 560 px wide keeps these stacked rows even when it is more than twice as wide as
  tall (beside the hero its tiles would be 100 and 65 px wide); 600 × 412 keeps the hero beside the tiles. Under the
  short-stop banner too (360 × 400: hero 34, the medium tiles unchanged), the ride controls stay where they are.

- **Race chip** (1.4, §7.28): a hero too short for its foot lifts the race chip into the top row, in the zone pill's
  place (in a target-zone ride the on-target chip gives way to it); it is never wider than the hero minus 152 px, so it
  never covers the label, and at the race's end it keeps the gap and drops "Your past self stopped here". 412 × 430 and
  455 × 412 show "0.12 km ahead · +0:14" there; 360-px-wide windows drop the time gap (§5.2.4).

**Other screens.**
- Paused sheet (bottom sheet): icon tile 48 px, title 22 px; the knob level row comes first (as in landscape,
  §5.2.8); Resume (or Reconnect now / Connect bike) sits beside Hold to finish, each half the width and 56 px tall;
  the rest scrolls in the sheet body.
- Summary: the resume link and Done share one row (Done 52 px, at most 132 px wide beside the link); the link's parts
  wrap as whole phrases ("Ended too soon?" / "Resume ride · 4:51" beside Done in a 360 px window), never a word per
  line; toasts sit 92 px above the bottom.
- Crash recovery (§5.11): "Save ride" and "Discard" share a row under "Resume ride", all three 56 px, so the 360 × 320
  pop-up view keeps every button and the lines that say which ride it is on screen.
- Customise ride screen (§5.7.1): the tighter schematic of the landscape side sheet.
- Video page (1.5, §5.2.11): the screen and its bar, the tiles only where there is room (none at 412 × 430, 360 × 400
  or 455 × 412, two at 360 × 320); 640 × 360 and 600 × 412 put the bar and four tiles beside the screen. Under the
  short-stop banner the player stays, without its bar; the 360 × 320 pop-up view has no room for YouTube's 200 px
  player, so the status line asks for a taller window and the video waits.
- Ride home, History, Progress, Settings, Diagnostics, the setup, sheets and dialogs keep their portrait layouts and
  scroll; nothing is wider than the window. The tab bar is 56 px (icon pill 30 px, label 12 px).

---

## 4. Component inventory

Rules for everyone: build views **only** from these classes. State is expressed with `.is-*` classes and ARIA
(`aria-pressed`, `aria-selected`, `aria-current`, `aria-disabled`, `aria-checked`), never with inline styles —
except three numeric custom properties set by JS: `--p` (progress 0–1), `--pos` (marker position 0–1) and `--h`
(bar height 0–1). Icons are `<svg class="ic"><use href="#i-…"/></svg>` (§11).

Notation: in the tables, a block followed by `(__x, __y)` means its element classes `block__x`, `block__y`, and
`--z` after a block means the modifier `block--z` (e.g. `.week` (`__ring`) = `.week__ring`). Modifiers are always
added **next to** the base class (`class="btn btn--primary btn--xl"`).

### 4.1 Utilities and layout primitives

| Class | Effect |
|---|---|
| `.u-sr` | visually hidden, readable by screen readers |
| `.u-hidden` | `display: none` |
| `.u-num` | tabular, lining numerals |
| `.u-muted` / `.u-faint` | text-2 / text-3 colour |
| `.overline` | 11 px / 700 / uppercase / `--ls-overline` / text-2 |
| `.stack` | flex column, gap `var(--gap, 12px)` |
| `.row` / `.row--between` / `.row--wrap` | flex row, centre-aligned, gap 8 px / space-between / wrapping |
| `.grid` | `display: grid; grid-template-columns: repeat(var(--cols, 2), minmax(0, 1fr)); gap: var(--gap, 10px)` |
| `.spacer` | `flex: 1` |
| `.ic` / `.ic--sm` / `.ic--xs` / `.ic--lg` / `.ic--fill` | 24 / 16 / 14 / 32 px icon; stroke 2, round caps; `--fill` uses fill instead of stroke |

### 4.2 Buttons

| Class | Look | Use |
|---|---|---|
| `.btn` | 56 px, radius 18, `--c-surface-2`, text-1 17 / 700, icon + label gap 10 | default secondary action |
| `.btn--primary` | `--g-brand` background, `--c-on-brand` text + icon, `--e-brand` glow | **the** primary action of a screen (max one per view) |
| `.btn--xl` | 64 px, full width, radius 20, 18 / 700 | primary actions on home, sheets, summary |
| `.btn--sm` | 40 px tall (48 px hit via padding), 14 / 600, radius 12 | inline actions in cards |
| `.btn--ghost` | transparent, 1 px `--c-line-strong` border, 48 px, 15 / 600 | tertiary actions ("HR strap", "Demo ride") |
| `.btn--danger` | transparent, 1.5 px `--c-danger` 55 % border, `--c-danger-text` text | destructive confirmations |
| `.btn--text` | no background, `--c-brand-text`, 15 / 600, 48 px hit | links ("Bike not listed?", "Change") |
| `.btn--block` | width 100 % | |
| `.icon-btn` / `.icon-btn--soft` | 48 × 48, radius 16, icon 24 px; `--soft` adds `--c-surface-2` | top-bar and card actions |
| `.link` | inline `--c-brand-text`, underline on focus/hover | links inside sentences |

States (all buttons): `:active` scale .98 + one surface step lighter (`.btn--primary`: `filter: brightness(1.06)`,
which only raises the dark-text contrast; the white Pause button, near-black in the light theme: `--c-text-2` fill);
`:focus-visible` 2 px `--c-brand` outline at 2 px offset; `[disabled]` / `[aria-disabled="true"]` opacity .4, no pointer
events; `.is-busy` shows a 20 px spinner in place of the icon and blocks repeat taps.
**Hit areas larger than the visual** (`.btn--sm`, `.chip`, `.chip-ic`, `.pager__dot`, `.cal__day`): the element gets
`position: relative` and a transparent `::before { content: ''; position: absolute; inset: -4px 0; }` (sized per
component so the hit area reaches the stated height); padding alone does not enlarge a painted button. Neighbouring
hit areas never overlap (the ride controls in particular never receive taps meant for the pager).
```html
<button class="btn btn--primary btn--xl"><svg class="ic"><use href="#i-bluetooth"/></svg>Connect bike</button>
<button class="btn btn--ghost"><svg class="ic ic--sm"><use href="#i-heart"/></svg>HR strap</button>
<button class="btn btn--text">Bike not listed?</button>
```

**Hold-to-confirm** (`.btn--hold`, built by `ctx.ui.holdButton(el, { ms, onDone, confirm })`): 56 px, full width,
transparent, 1.5 px `--c-danger` 55 % border, `--c-danger-text` label. `.btn__fill` is an absolutely positioned layer
`width: calc(var(--p) * 100%)`, background `--c-danger` at 22 %. States: idle → `.is-holding` (label "Keep holding to
finish…", `--p` 0→1 linear over `--hold-ms`) → `.is-done` (spinner + "Saving…"); early release rewinds `--p` to 0 in
`--rewind-ms` and shows the hint "Hold a little longer to finish" for 2 s. A `click` without a completed hold
(short tap, keyboard Enter/Space, TalkBack double-tap) opens the `confirm` dialog instead (§7.6). Reduced motion: the
label shows "Hold · 50 %" in 25 % steps (0 · 25 · 50 · 75 · 100) instead of the fill.
```html
<button class="btn btn--hold" aria-describedby="hold-hint">
  <span class="btn__fill" aria-hidden="true"></span>
  <span class="btn__label"><svg class="ic ic--sm"><use href="#i-stop"/></svg>Hold to finish</span>
</button>
```

### 4.3 Chips, pills, badges, tags

| Class | Look | Use / states |
|---|---|---|
| `.chips` | horizontal scroll row, gap 8, edge-to-edge (negative right margin to the screen edge), no scrollbar | goal chips, scope chips, lane toggles |
| `.chip` | 40 px (48 px hit), radius 12, `--c-surface-2`, 1 px `--c-line`, 14 / 600 | `aria-pressed="true"` → `--c-brand-soft` + 1.5 px inset `--c-brand` ring + text-1 |
| `.pill` + `.dot` | 28 px, radius pill, `--c-surface-2`, 12 / 700 text-2, 8 px dot | status: "● Connected" (`.dot--ok`, 8.42:1 on s-2), "◌ Reconnecting" (`.dot--warn`, 9.02:1), "○ Not connected" (`.dot--off`: 1.5 px `--c-outline` hollow ring, 3.58:1), "● Recording" (`.dot--live` = brand, 4.96:1) — the words always carry the state |
| `.badge` | 10.5 px / 800 / uppercase, radius 6, padding 3 × 6 | `--pr` gradient + on-brand text ("PR"); `--goal` ok-soft + ok ("GOAL"); `--demo` surface-3 + text-2 ("DEMO"); `--new` brand-soft + brand-text ("NEW") |
| `.tag` / `.tag--est` | 11 px / 700, radius 6, padding 2 × 6, **not** uppercased | `--est`: `--c-est-soft` + `--c-est`, text "est."; `.tag` plain: rgb(255 255 255 / .07) + text-2 |
| `.ztag` | like `.badge`, `background: var(--zone)`, `color: var(--zone-on)` | "Z3" on HR tile, zone tables; needs `data-zone` |
| `.zone-pill` | 28 px pill, `background: var(--zone)`, `color: var(--zone-on)`, 12 / 800 uppercase `.07em`; `.zone-pill__n` lighter inner pill (`rgb(255 255 255 / .25)`, radius pill, padding 0 6 px) holding "Z3" | hero: "Z3 TEMPO"; `data-zone="none"` + text "PAUSED" (text-2 on surface-3, no inner pill) while frozen |
| `.tgt-chip` | 24 px pill, 12 / 700, icon 13 px | `--met`: brand-soft + brand-text + check icon; default (not met): surface-2 + text-1 + ▲/▼ icon |
| `.on-target` | 30 px pill, 13 / 700 | `--in`: brand-soft + inset brand ring 35 % + brand-text, check icon, "On target · 14:52"; `--above` / `--below`: surface-2 + text-1, arrow icon, "Ease off · 12 W over" / "Push · 9 W to go" |

1.5: with the colour-blind zone colours (`<html data-zones="cb">`, §7.35) `--zone-on` is each zone's own `--pz*-on` /
`--hz*-on` (white on the light theme's two deep fills), and `.zone-pill__n` is a 1.5 px outline in the text colour
instead of the white lift.

### 4.4 Cards, lists, forms
**Card** `.card`: `--c-surface-1`, 1 px `--c-line`, radius 20, `--e-1`, padding 16. `.card__head` (row-between,
margin-bottom 12) holds `.card__title` (13 / 800, uppercase, `--ls-label`, text-2, optional `.tag--est` after it) and
`.card__action` (`.btn--text` or `.icon-btn`). `.card--flat` drops border + shadow. `.card--accent` (brand moments):
`--g-accent` (dark: `linear-gradient(135deg, rgb(255 138 76 / .09), rgb(255 46 147 / .11))`) + 1 px brand 24 % border.

**List** (Settings, sheets): `.list__title` (overline above a group, 24 px top margin) + `.list` (a `.card` with no
padding) of `.list-row`s: min 56 px, padding 12 × 16, hairline separators. Children: `.list-row__ic` (24 px, text-2),
`.list-row__main` (`.list-row__title` 16 / 500 text-1, `.list-row__sub` 13 / 400 text-2), `.list-row__value`
(15 / 400 text-2), then a control (`.switch`, `.seg`) or `.list-row__chev` (chevron). Modifiers: `--danger` (title
danger-text), `--static` (not interactive), `--stack` (title and sub on top, the control full width below with 8 px
gap — used for every row holding a `.seg`, because three segments never fit beside a title on a 360 px phone), `--na`
(1.5, §7.33: a disabled row this phone or browser can't offer — its icon and title at 45 % opacity while the
sub-line, the reason, keeps text-2). The whole row is one button / label (48 px+ hit).
```html
<button class="list-row">                      <!-- .list-row__ic is optional (only navigation rows use it) -->
  <span class="list-row__main"><span class="list-row__title">Weight</span>
    <span class="list-row__sub">Used for watts per kg and calories.</span></span>
  <span class="list-row__value">78 kg</span><svg class="ic list-row__chev"><use href="#i-chevron-right"/></svg></button>
<div class="list-row list-row--static">       <!-- a row holding a control: the control is the only button -->
  <span class="list-row__main"><span class="list-row__title">Sounds</span></span>
  <button class="switch" role="switch" aria-checked="true" aria-label="Sounds"><span class="switch__thumb"></span></button></div>
```

**Switch** `.switch` (`<button role="switch" aria-checked>`): 52 × 32 track inside a 48 px hit area; off: track
`--c-surface-3` with 1.5 px `--c-outline` border, thumb text-2; on: track `--c-brand`, thumb `--c-text-1` (white in the
light theme, §2.1.1). 120 ms.

**Segmented** `.seg` + `.seg__btn` (`aria-pressed` or `role="tab"` + `aria-selected`): container 48 px,
`--c-surface-2`, radius 14, padding 4; buttons 40 px, 14 / 600 text-2; selected = `--c-brand-soft` fill + 1.5 px
inset `--c-brand` ring + text-1 weight 700.

**Field** `.field` > `.field__label` (14 / 600 text-1) + `.input` (52 px, `--c-surface-2`, 1.5 px `--c-outline`
border, radius 12, 17 px text; focus: 2 px brand border) + `.field__hint` (13 px text-2) + `.field__error` (13 px
danger-text, icon). Numbers use `inputmode="decimal"`; out-of-range values show an inline message ("That looks high
— check it?") but are not blocked unless outside the hard range of CONTRACT_CHANGES §1.

**Range slider** `.range` (`<input type="range">`, demo cadence only): 48 px hit area, 6 px `--c-surface-3` track,
the filled part `--c-brand`, 24 px `--c-text-1` thumb with a 2 px `--c-bg` ring; the value is shown in a label
beside it ("85 rpm").

**Number stepper** `.num-stepper` (forms, the setup): row of `.num-stepper__btn` (−, 56 × 56, radius 16, surface-3)
+ `.num-stepper__value` (a button; 40 / 700 value + 16 px `.num-stepper__unit`; tap → turns into an `.input` for
typing) + `.num-stepper__btn` (+). Press-and-hold repeats at 4 / s after 500 ms.

**Choice card** `.choice` (`role="radio"` in a `role="radiogroup"`): 1.5 px `--c-outline` border, radius 18, padding
14; `.choice__radio` (20 px circle), `.choice__title` (15.5 / 600), `.choice__sub` (13 / 400 text-2). Checked:
brand-soft fill + 2 px brand ring + filled radio. May reveal a nested `.field` when checked.

### 4.5 Rings (`.ring`, SVG)
`<div class="ring ring--132" style="--p:.43">` containing `<svg class="ring__svg" viewBox="0 0 100 100">` with
`<circle class="ring__track">` and `<circle class="ring__val">` (stroke `url(#g-ring)` — the sprite defines the
`linearGradient id="g-ring"` with the two brand stops; round caps; starts at 12 o'clock; dash offset from `--p`),
plus `.ring__center` (absolutely centred text). Sizes (outer px / stroke): `.ring--52` 52 / 6 · `.ring--64` 64 / 7 ·
`.ring--128` 128 / 10 · `.ring--132` 132 / 11. Track `--c-surface-3`. `.ring--done` → full
ring + a check icon in the centre; values over 100 % keep the full ring (no second lap).
```html
<div class="ring ring--132" style="--p:.43" role="img" aria-label="65 of 150 minutes this week">
  <svg class="ring__svg" viewBox="0 0 100 100" aria-hidden="true">
    <circle class="ring__track" cx="50" cy="50" r="45"/><circle class="ring__val" cx="50" cy="50" r="45"/></svg>
  <div class="ring__center"><b>65</b><span>of 150 min</span></div>
</div>
```

### 4.6 Ride components
**Ride frame:** `.ride` (the live root; a CSS grid, §5.2.1 / §5.2.2; `.is-frozen` during the short-stop banner) holds,
as direct children, the header parts below, `.ride__banner`, `.ride__pages` (scroll-snap container, §3.7) with four
`.ride__page` (`data-page="main|numbers|graph|laps"`), `.pager` and `.rc`. Page 1 is `.dash` (grid + size container)
holding `.hero`, `.tiles2` (2-column grid, gap 10), `.tiles3` (3-column grid, gap 10) and `.trend`; every tile carries
`data-slot="b1|b2|s1|s2|s3"` and its landscape cell `data-cell="c1…c5|off"` (§5.2.2; `.dash` carries the count in
`data-cells`).

**Ride header** (portrait, direct grid children of `.ride`, §5.2):
- `.rhead__goal` — `.ring.ring--52` + `.rhead__pct` ("79%", 12.5 / 800) in `.ring__center`.
- `.rhead__time` — `.rhead__clock` (moving time, `--fs-clock` 36 / 700, `--ls-num`) and `.rhead__sub` (13 px text-2,
  one line, ellipsis): two spans `.rhead__left` ("6:19 left") and `.rhead__goaltext` (" · 30 min"); while paused the
  sub-line gets `.is-paused` (`--c-warn` text, a 14 px `i-pause` icon before the words).
- `.rhead__chips` — three `.chip-ic`: bike, heart rate, more (⋯).
- `.rhead__dist` — landscape only (`display: none` in portrait): distance value (`--fs-clock-l`, 700) + unit
  (16 px text-2), centred under the ring.
- `.chip-ic`: 44 × 44 visual (48 hit), radius 14, `--c-surface-2`, 22 px icon, status `.dot` top-right with a 2 px
  ring in the chip colour. Variants: `.chip-ic--demo` (play-circle icon; header sub-line starts "Demo · "),
  `.chip-ic--lock` (replaces ⋯ while locked: lock icon, 2 px brand ring whose sweep = `--p` during the 1 s unlock
  hold).

**Short-stop banner** `.banner.banner--warn.ride__banner`: "Paused · pedal to carry on" + pause timer on the right.

**Race chip** `.race` (1.4, §7.28, §5.2.4): built like `.on-target` — a 30 px pill (28 px in the hero's top row),
13 / 700 tabular, line height 1.5 (the ellipsis parts would clip descenders at 1), a 16 px icon, padding 0 12 0 9 —
holding `.race__main` (the distance gap or the result; ellipsis), `.race__sep` (a middle dot, `aria-hidden`) and
`.race__aux` (the time gap, or "Your past self stopped here"; 600, text-2). Looks: `--ahead` (brand-soft over
surface-1 + an inset 1.5 px brand ring at 35 % + brand-text, `i-arrow-up`), the default and `--behind` (surface-2 +
text-1, `i-arrow-down`), `--plain` (no icon: level), `--end` (the ghost stopped or the line was reached: `i-flag`;
`--done` too when the line was reached). The fills are opaque, so over any zone glow the pairs are the table's
brand-text on brand-soft over s-1 (6.50 dark / 5.58 light) and text-1 / text-2 on s-2. `role="img"` with the
`aria-label` `sr.race` ("Race: 0.12 km ahead, +0:14", refreshed at most every 5 s), `data-metric="race"` (long-press
explains it), `tabindex="0"`.

**Hero** `.hero` (`data-zone`, container `size`): radius 24, padding 14 × 16, background
`radial-gradient(120% 85% at 50% -12%, rgb(var(--zone-rgb) / var(--hero-glow)), rgb(var(--zone-rgb) / 0) 62%),
var(--c-surface-1)`, border 1 px `rgb(var(--zone-rgb) / .32)`; `data-zone="none"` → plain surface-1 + `--c-line`
border. Children:
- `.hero__top` (28 px row): `.hero__label` (16 px icon + label 12 / 700 uppercase text-2 + optional `.tag--est`) and
  `.zone-pill` on the right.
- `.hero__value`: `.hero__num` (`--fs-hero-p` × `--num-scale` in portrait, `--fs-hero-l` × `--num-scale` in
  landscape; 700, `--lh-num`, `--ls-num`) + `.hero__unit` (28 / 600 text-2, baseline).
- `.zbar` (22 px): 7 (power) or 5 (HR) `.zbar__seg` each with its own `data-zone`; unlit segments 8 px tall at 28 %
  alpha of their zone colour, the current segment `.is-on` 12 px at full colour; `.is-target` draws a 2 px white
  bracket 8 px above the segment; `.zbar__marker` is a 4 × 22 px white bar with a 2 px surface-1 halo at
  `left: calc(var(--pos) * 100%)`. Cadence hero uses the same element with `.zbar--neutral` (one surface-3 track
  40–120 rpm + marker).
- `.hero__foot` (30 px row): left `.hero__desc` (15 px text-2, the zone descriptor, e.g. "Comfortably hard") **or**
  an `.on-target` chip (target-zone rides); right `.hero__ctx` (13.5 px text-2 with `<b>` values in text-1:
  "avg **168** · **86%** FTP").
- `.hero--neutral` (no zone): no glow, `.zone-pill` hidden. Frozen (`.is-frozen` on `.ride`): numerals text-2,
  pill shows "PAUSED" on `data-zone="none"`. `.is-missing` (1.1): a heart-rate hero without a reading, whose foot
  says why — a short hero keeps that foot (§3.14).

**Tiles** `.tile` (container `size`): radius 18, `--c-surface-1`, 1 px `--c-line`, padding 13 × 14, flex column
space-between. Children: `.tile__top` (row-between: `.tile__label` — 15 px icon + 11 / 700 uppercase `.09em`
text-2, optional `.tag--est` / `.ztag` — and, on the right, an optional `.tgt-chip`), `.tile__val` (baseline row:
`.tile__num` + `.tile__unit` 16 / 600 text-2 + optional `.tile__aux`, 12.5 px text-2 with `<b>` in text-1, e.g.
"avg **82**"), optional `.tile__foot` (12 px text-2, one line, ellipsis). Sizes: `.tile--big`
(`--fs-tile-big`), `.tile--sm` (`--fs-tile-sm`; unit sits in the label, e.g. label "BPM"). States: `.is-stale`
(numerals text-3), `.is-missing` (numerals "--" in text-3 and `.tile__foot` shows the reason, e.g. "Hold the grips"),
`.is-frozen` (numerals text-2). Every tile has `data-metric` (§6 keys), `role="group"`, `tabindex="0"` and an
`aria-label` (§12).
```html
<div class="tile tile--big" data-metric="cadence" role="group" tabindex="0" aria-label="Cadence, 84 rpm">
  <div class="tile__top"><span class="tile__label"><svg class="ic"><use href="#i-cadence"/></svg>Cadence</span>
    <span class="tgt-chip tgt-chip--met"><svg class="ic"><use href="#i-check"/></svg>81–89</span></div>
  <div class="tile__val"><span class="tile__num">84</span><span class="tile__unit">rpm</span>
    <span class="tile__aux">avg <b>82</b></span></div>
</div>
```

**Level tile** `.tile.tile--big.tile--level`: row with `.tile__main` (label "Level" with `#i-level`, then
`.level-num` — a `<button>` (min 48 × 48) showing "8" at `--fs-tile-big` + "/16" at 16 px text-2, opens the knob
picker — then an optional `.tgt-chip` "target 9" / "turn to 9") and a vertical `.stepper` (`.stepper__btn` + on top,
− below; 48 × 48 each, radius 14, `--c-surface-3`, 22 px icon, 4 px gap, vertically centred). The level tile's
vertical padding is 8 px (not 13), so the stepper (8 + 48 + 4 + 48 + 8 = 116 px) fits the smallest `.tiles2` row
(116 px, §5.2.1). On bikes with resistance control the label reads "Resistance" and `.is-pending` (spinner on the
number) shows until the bike confirms (§7.9). Landscape: buttons 48 × 56. **Compact mode** (container query
`(max-width: 159px)` on `.tile--level`, i.e. the 142 px landscape tile): the "/16" unit is hidden, the `.tgt-chip`
shows only its arrow / check icon + the level number ("▲ 9"; its `aria-label` keeps the words "Turn to level 9"),
and the number uses the fit rule below.
**In a small slot** (a custom layout, §5.2.3) the level tile is `.tile.tile--sm.tile--level`, in every orientation
(portrait 102–113 × 87–105 px, landscape 142 or 91 px wide): the label (its icon hidden; in zone rides the `.tgt-chip`
takes the label's place) and `.level-num` share the top row, and − / + sit side by side below (− left, + right), 48 px
tall, their hit areas taking the 4 px gap and margins (≈ 48 px wide on a 360 px phone). In an 87 px tile (360 × 640)
the number is 24 px (× `--num-scale`) so − / + keep their 48 px; in a 91 px landscape cell the number wraps under the
label.
`.stepper--row` is the compact horizontal variant used on the home level row and the paused sheet: − (48 × 48) ·
`.level-num` (28 / 700 + "/16") · + (48 × 48), gap 8.
```html
<div class="tile tile--big tile--level" data-metric="level" role="group" aria-label="Knob level 8 of 16">
  <div class="tile__main">
    <span class="tile__label"><svg class="ic"><use href="#i-level"/></svg>Level</span>
    <button class="level-num" aria-haspopup="dialog" aria-label="Knob level 8 of 16. Choose level">
      <span class="tile__num">8</span><span class="tile__unit">/16</span></button>
    <span class="tgt-chip"><svg class="ic"><use href="#i-arrow-up"/></svg>turn to 9</span>
  </div>
  <div class="stepper"><button class="stepper__btn" aria-label="Level up"><svg class="ic"><use href="#i-plus"/></svg></button>
    <button class="stepper__btn" aria-label="Level down"><svg class="ic"><use href="#i-minus"/></svg></button></div>
</div>
```

**Fit rule** (JS, `dom.fitNumber(el)`): when a numeral's formatted string **length** changes (or on resize /
rotation), set `font-size = min(token size, (available width − unit width) / (length × 0.58))` on that element only.
Never re-measure every second. Applies to `.hero__num`, `.tile__num`, `.level-num .tile__num` and the landscape
`.rhead__clock` (available width = the ring's inner diameter − 12 px, so "1:02:05" fits a 128 px ring at ≈ 23 px).

**Trend** `.trend`: radius 16, surface-1, hairline; `.trend__label` (10 / 700 uppercase `.1em` text-2, top-left);
`<canvas class="chart__canvas" data-chart="trend">` inset 8 px (§10.1).

**Pager** `.pager` (28 px = `--pager-h`) of `<button class="pager__dot" aria-label="All numbers">` — 6 × 6 px dots
in `--c-outline` (4.25:1 on bg) centred in a 48 × 28 px hit area that stays inside the pager row (it never reaches
the dashboard above or the ride controls below); the current dot is 20 × 6 px text-1 with `aria-current="true"`. The
28 px hit height is a documented exception to the 48 px rule (§12): it meets WCAG 2.5.8 (≥ 24 px), and swipe and the
← / → keys do the same job. Short windows (§3.14): a 24 px row, 48 × 24 hit areas.

**Ride controls** `.rc` (80 px + bottom inset, grid `1fr 2fr`, gap 12, side padding 16):
`.rc__lap` (72 px, radius 22, surface-2, flag icon + "LAP" 11 / 800 uppercase, `.rc__count` lap-number badge
top-right) and `.rc__pause` (72 px, radius 22, background `--c-text-1`, text `--c-on-light` 19 / 700, pause icon;
in the short-stop state it reads "Resume" with the play icon). Landscape: stacked in the left column, Pause 64 px,
Lap 52 px. Short windows (§3.14): both 56 px tall in a 64 px row.

**All numbers** `.nums` > `.nums__group` (a `.card`) > `.nums__head` (`.nums__title` 15 / 700 text-1 +
`.nums__meta` 12.5 px text-2) + `.nums__grid` (3 columns, gap 14 × 10) of `.nstat` (`data-metric`, `tabindex="0"`;
`.nstat__label` 11 / 700 uppercase text-2 with optional `.tag--est`, then `.nstat__val` 22 / 700 + `.nstat__unit`
12 / 600 text-2, then an optional `.nstat__foot` 11.5 px text-2 for "after 20:00" or "from power").
`.nstat--wide` spans 3 columns (zone sentences). `.laps-mini` is a 6-column mini table (13 px, tabular: label ·
Time · km · W · rpm · bpm).

**Laps page**: `.lapcard` (a `.card`: `.lapcard__head` "Lap 3", `.lapcard__time` 40 / 700, `.lapcard__stats` row of
`.stat`) and `.table.table--laps` (sticky header row 11 / 700 uppercase text-2; rows 44 px, 15 px tabular; current
lap row `.is-current` with brand-soft background). `.delta` (`--up` ▲ / `--down` ▼) is always text-2 — deltas are
neutral, never green/red.

**Graph page**: `.graph` > `.graph__bar` (row: `.seg` "Whole ride | Last 10 min" + `.chips` lane toggles) + `.chart`
(§10.2) + `.zone-bars`.

**Paused sheet** `.sheet.sheet--pause` (not dismissible): `.pause__head` (row: `.pause__ic` 60 px radius 20 warn-soft
with a 32 px warn icon — `.pause__ic--danger` uses danger-soft and a danger icon; `.pause__title` 24 / 800 and `.pause__line` 15 px text-2; `.pause__timer` right: 22 / 700 warn
value over an 11 px uppercase "PAUSED" caption; then `.pause__more`, an `.icon-btn` ⋯ that opens the ride menu — the
ride header behind the scrim is not interactive while the sheet is open), `.pause__safe` (signal variant: 14 px
text-2 with shield icon),
`.sofar` (3 × 2 grid of `.stat` cells on surface-2, radius 14, padding 10 × 12: `.stat__val` 22 / 700 +
`.stat__unit` 12 px text-2, `.stat__label` 10.5 / 700 uppercase text-3), `.goalbar` (`.goalbar__top` row text
13.5 px + `.goalbar__track` 8 px surface-3 with `.goalbar__fill` gradient width `calc(var(--p) * 100%)`),
`.pause__level` (row "Knob level" + compact stepper − 8/16 +, manual knob only), `.pause__nudge` (brand-soft row,
text-1: "You're pedalling — tap Resume to record"), `.pause__still` (a `.card--accent` with "Still riding?" + two
buttons), `.pause__hint` (12.5 px text-2, moon icon), then the sticky `.sheet__actions` footer (Resume / Reconnect now
/ Connect bike `.btn--primary.btn--xl` — or `.btn.btn--xl` for the secondary "Reconnect now" — then `.btn--hold`,
gap 12).

### 4.7 Overlays
```html
<div class="scrim"></div>
<section class="sheet" role="dialog" aria-modal="true" aria-labelledby="s-title">
  <div class="sheet__grab" aria-hidden="true"></div>
  <header class="sheet__head"><h2 class="sheet__title" id="s-title">Knob level</h2>
    <span class="sheet__sub">now 8</span></header>
  <div class="sheet__body">…</div>
  <footer class="sheet__actions">…</footer>
</section>
```
- `.sheet` modifiers: `--pause`, `--explain`, `--knob`, `--goal`, `--menu`, `--recovery`. `.sheet__title` 20 / 700;
  `.sheet__sub` 14 px text-2 right-aligned.
- **Knob picker** `.knob` (inside `.sheet--knob`): lead text, then a 4-column grid (gap 10) of
  `<button class="knob__btn" aria-pressed>` 60 px tall, radius 18, surface-3, 24 / 600 numerals; pressed = brand-soft
  + 2 px brand ring + text-1. N buttons for an N-level knob: 4 columns in portrait and on wide screens, 6 columns
  (buttons 52 px tall) in the landscape side sheet so 16 levels fit in 3 rows without scrolling. `.knob__note` (13 px
  text-2, info icon) explains the estimate.
- **Explain sheet** `.sheet--explain`: `.explain__head` (name 20 / 700 + jargon 14 px text-2, e.g. "Weighted power ·
  NP"), `.explain__value` (the live value, 40 / 700, updated ≤ 1 / s; `.tag--est` when estimated), `.explain__text`
  (2–3 sentences, 16 / 1.45 text-1), `<details class="explain__how"><summary>How it's worked out</summary>…</details>`,
  `.explain__actions` (only when no ride is recording: "Make this the big number" for power, cadence, heart rate,
  speed, the ride time and the distance, §7.8).
- **Dialog** `.dialog` > `.dialog__title`, `.dialog__body`, `.dialog__actions`.
- **Toast** `.toast` (+ `--lap` with 22 / 700 numbers, `--cue` with a brand icon tile, `--warn`, `--error`) >
  `.toast__ic`, `.toast__text`, `.toast__action`.
- **Banner** `.banner` (+ `--warn`, `--danger`, `--info`) > `.banner__ic`, `.banner__text` (14 px, `<b>` title),
  `.banner__actions`. Background: the kind's `-soft` token over the page; text-1 text; icon in the kind colour.
- **Alert banner** `.alert-banner` (a `<button>`) > `.alert-banner__ic`, `.alert-banner__text` > `.alert-banner__head`
  + `.alert-banner__sub`, and the edge pulse `.alert-flash` — the 1.1 interval alerts, §7.19.

### 4.8 Data display
- `.stat` (generic value cell): `.stat__val` (22 / 700), `.stat__unit`, `.stat__label` (10.5 / 700 uppercase text-3).
  `.stats4` = 4-column grid of `.stat` (summary cards), `.sofar` = 3-column (paused sheet).
- `.big3` (summary trio): 3 columns separated by hairlines; `.big3__val` 29 / 700, `.big3__label` 11 / 700 uppercase
  text-2.
- `.zone-bars` > `.zone-bar` rows (40 px): `.zone-bar__sw` (12 px swatch, `data-zone`), `.zone-bar__name`
  ("Z3 Tempo" 14 / 600 + descriptor 12 px text-2 on a second line), `.zone-bar__track` (8 px surface-3) with
  `.zone-bar__fill` (`width: calc(var(--p) * 100%)`, zone colour), `.zone-bar__time` (14 px tabular), `.zone-bar__pct`
  (14 px text-2). Zones with 0 s are listed with an empty track.
- `.zmix` (zone-mix strip): 6 px tall flex row, radius 3, 1.5 px gaps, children `.zmix__seg` with `data-zone` and
  `flex-grow` = seconds, in zone order (Z1 first); a `data-zone="none"` segment (`--c-no-zone`) always comes last.
- `.wkbars` (history week bars): 7 `.wkbars__col` (bar area 32 px + day letter 11 px text-3); `.wkbars__bar` height
  `calc(var(--h) * 100%)`, min 3 px stub, radius 3, `--c-volume`; today's column `.is-today` (letter text-1, 2 px
  brand underline); future `.is-future` (stub at 40 % opacity).
- `.cal` (month calendar): 7-column grid filling the card (the `.month` card uses 8 px side padding, so a cell is
  ≥ 48 px wide on a 390 px phone and ≥ 44 px on a 360 px phone — a documented exception to the 48 px rule that still
  meets WCAG 2.5.8; every ridden day is also reachable as a full-width ride row below); `.cal__dow` (11 / 700 text-3
  header letters); `.cal__day` (the whole cell is the button, 44–48 × 44 px; it draws a 36 px circle, 14 / 600
  tabular): `.has-ride` → `--g-brand` fill + on-brand text; `.has-demo` (demo only) →
  1.5 px dashed text-2 ring; `.is-today` → 2 px brand ring; `.is-out` (other month) → an empty cell (no number); `.is-future`
  → text-3. Ridden days are buttons; others are inert.
- `.daystrip` (7-day strip in goal cards): 7 × `.daystrip__day` (30 px, radius 10, 12 / 700): `.is-done` gradient +
  on-brand text; `.is-today` 2 px brand inset ring; default surface-2 + text-3.
- `.table` (+ `--laps`, `--efforts`, `--totals`): rows 44 px, numbers right-aligned and tabular, header 11 / 700
  uppercase text-2.
- `.dq` (data-quality line): 13 px text-2 with info icon, e.g. "Power estimated from cadence × knob level ·
  Heart rate from grips (62 % of the ride)".

### 4.9 Charts (containers only; drawing in §10)
`<figure class="chart" data-chart="ride" role="img" aria-label="…">` > `<canvas class="chart__canvas">` +
`.chart__legend` (row of `.legend-item`: 10 × 3 px swatch + 12 px text-2 label) + `.chart__readout` (scrub readout
card, surface-2, 13 px, hidden until touched) + `.chart__empty` (centred 14 px text-3 message when there is no data).
Heights: trend 66–92 (flex), lanes chart 220, ride chart 200, fitness 140, power curve 160, volume 120.

### 4.10 Screen-specific blocks (full class names)
**Home** — `.home` (page body) ·
`.greet`, `.greet__date` (overline), `.greet__title` (27 / 800) ·
`.week`, `.week__ring` (Train's and Today's week cards, §7.64, §7.73; the Bike page's own went in 4.0.1) ·
`.today`, `.today__head`, `.today__opt` (selected-goal button, surface-2, 1.5 px inset brand ring, radius 16),
`.today__opt-ic` (42 px tile), `.today__opt-title` (16 / 700), `.today__opt-sub` (12.5 px text-2) + a `.chips` row ·
`.install`, `.install__ic`, `.install__text`, `.install__close` (an `.icon-btn` with `i-close`, 48 × 48) ·
`.bikecard` (a `.card`), `.bikecard__dev` (row), `.bikecard__dev-ic` (46 px tile), `.bikecard__name` (16 / 700),
`.bikecard__meta` (12.5 px text-2), `.bikecard__live` (14 px text-1, tabular), `.bikecard__state` (block holding
`.bikecard__title` 22 / 800 and `.bikecard__line` 15 px text-2), `.bikecard__steps` with `.bikecard__step` rows
(state classes `.is-done` / `.is-current`), `.bikecard__alt` (2-column grid of ghost buttons), `.bikecard__error`
(icon + text, danger-text), `.bikecard__hint` (12.5 px text-3, centred) ·
`.level-row`, `.level-row__label` (+ sub-line), compact stepper (`.stepper` horizontal: `.stepper--row`) around a
`.level-num` · `.unsupported` (card with a 56 px warn-soft icon circle).

**Race your past self (1.4, §7.28)** — Home: `.today__race` (the line between the goal option and the chips: 13 px
text-2 after a 16 px `i-flag` in `--c-brand`, one line, ellipsis) · the sheet `.sheet--race` (`.list__title` groups of
`.list-row` radios) · summary / detail: `.race-result` (a `.card`, 2-column grid, gap 2 × 12), `.race-result__ic` (42 px
tile, brand-soft + brand `i-flag`), `.race-result__title` (17 / 800), `.race-result__sub` (13 px text-2) · live:
`.race` (§4.6).

**Home cards (1.1, §7.20)** — `.recap` (a `.card`, column, gap 4), `.recap__head` (row: `h2.overline` with the week +
`.recap__close`, an `.icon-btn` with `i-close` whose 48 × 48 target bleeds into the card padding), `.recap__goal`
(17 / 800; a 20 px `i-check` in `--c-ok` when the goal was met, else `i-ring` in text-2), `.recap__totals` (13 px
text-2, tabular), `.recap__coach` (14 px text-1) · `.backup-nudge` (a `.card`: 42 px tile, then text and buttons),
`.backup-nudge__ic` (42 px tile, `--c-info-soft` + `--c-info`, `i-download`), `.backup-nudge__title` (15 / 700),
`.backup-nudge__text` (13 px text-2), `.backup-nudge__actions` (wrapping row, gap 8) · Settings: `.backup-banner` (on a
`.banner--info`: the text on top, its two buttons on a full-width row under it).

**Guided workouts (1.3, §5.1.5, §5.2.10, §5.4.2, §7.24)** — live panel: `.ride--workout` (on `.ride`: the frame gets
the `wo` row) · `.wo` (a `role="group"` card: surface-1, radius 18, hairline, `--e-1`; height `--wo-h`: 142 px, 78 px
on windows under 700 px tall and in the landscape cockpit; `.is-done` at the end) · `.wo__line` (holds `.wo__step`
and `.wo__next`: `display: contents` in the full panel, one line in the compact one) · `.wo__step` (12 / 700 uppercase
text-2, "Work · 3 of 15") · `.wo__knob` (`.wo__label` "Knob" 15 / 600 text-2 + `<b>` 34 / 800 text-1 × `--num-scale`,
`.wo__now` 13 px text-2 "now 11" under the word Knob, `.wo__any` 17 / 700 "Any knob"; it never shrinks) · `.wo__cad`
(a `.tgt-chip` 30 px tall, 14 / 700: `.tgt-chip--met` with `i-check` on target, `i-arrow-up` too slow, `i-arrow-down`
too fast, no icon while paused; `.wo__cad--any` "Any cadence" in text-2; the only part of its row that gives way: its
text ends in an ellipsis when the row is short of room) · `.wo__time` (34 / 700 text-1 tabular × `--num-scale`;
`.is-long` 26 px for "1:00:00") · `.wo__beat` (a `.chip-ic` with `i-beat`, `aria-pressed`; pressed = brand-soft fill + 1.5 px inset
brand ring) · `.wo__bar` (the profile: a flex row, 2 px gaps, 14 px tall, 8 px compact) of `.wo__seg` (flex-grow =
the step's seconds, height `--h`; 3.14: empty ahead — transparent with a 1.5 px inset `--c-outline` border, 5 px at
least — `--c-brand` `.is-done`, `.is-current` brand up to `--p` then empty, inside a 2 px inset `--c-text-1` ring, 9 px
at least; the same on the ride summary's `.wo__bar--sum`, not the Workouts sheet's solid preview) · `.wo__next` (13 px text-2, one line, ellipsis) · `.wo__done` (a 30 px `i-check` in `--c-ok`, "Workout
done" 18 / 800 and its line 13 px text-2) · Workouts sheet: `.sheet--workouts`, `.wo-pick` (the list view: `.sheet__lead`,
`.list__title` + `.list` of `.list-row`s, `aria-current` on the chosen workout, `.wo-pick__empty`), `.wo-detail`
(`.wo-detail__head` with the back `.btn--text`, `.wo-detail__title` 22 / 800, `.wo-detail__note` 15 px text-2,
`.wo-detail__meta` 13 / 700 text-2), `.wo__bar--preview` (28 px, every segment brand), `.wo-steps` (rows
`.wo-steps__row`: kind · time · knob · cadence; `.wo-steps__group` with `.wo-steps__times` "8 ×" before its rows) ·
summary and detail: `.wo-sum` (a `.card`), `.wo-sum__line` (16 / 700 with a 20 px icon: `i-check` in `--c-ok` when
completed, else `i-workout` in text-2), `.wo__bar--sum` (24 px), `.wo-sum__time` (13 px text-2).
**Training plans (1.3, §7.26)** — Ride home: `.plan-card` (a `.card`, column, gap 6), `.plan-card__head` (row: `h2.overline`
+ `.btn--text`, or the finished plan's `.plan-card__close`, an `.icon-btn` with `i-close`), `.plan-card__line` (16 / 700),
`.plan-card__note` (13 px text-2), `.plan-card__set` / `.plan-card__done` (14 px text-1 after an 18 px `i-check` in
`--c-ok`), `.plan-card__actions` (wrapping row, gap 8 × 12) · the sheet `.sheet--plan`: `.plan` (column, gap 16),
`.plan__head` (Back `.btn--text` + `.plan__title`, an `h3` 18 / 700), `.plan__sub` (13 px text-2), `.plan__lead` (15 px
text-2), `.plan-next` (surface-2 block, radius 16: `.plan-next__over` overline, brand-text `.is-today`;
`.plan-next__name` 17 / 800; `.plan-next__meta` and `.plan-next__note` 13 px text-2), `.plan-weeks` / `.plan-week`
(`.plan-week__title` overline, `.plan-week__rides` 14 px, `.plan-week__list` an `<ol>` of `.plan-sess` rows:
`.plan-sess__name` + `.plan-sess__when`, states `.is-done` / `.is-skipped` / `.is-today` / `.is-next` / `.is-upcoming`),
`.plan-days` (the riding-day chips, the reminders' grid), `.plan__stop` (`.btn--text.btn--danger`), `.plan__foot`
(footer row of equal buttons).
**Home cards (1.3, §7.27)** — `.coach` (a `.card`, a 2-column grid: the tile, then the text with the buttons under it),
`.coach__ic` (42 px tile, `--c-brand-soft` + `--c-brand`, `i-sparkle`), `.coach__text` (column, gap 2: the
`h2.overline` "Coach pick", `.coach__pick` 16 / 800, `.coach__why` 13 px text-2), `.coach__actions` (wrapping row, gap
8: `.btn.btn--sm` "Ride this" · `.btn--ghost.btn--sm` "Not today").

**Summary / detail** — `.celebrate`, `.celebrate--plain`, `.celebrate__medal` (84 px gradient disc, 8 px brand-soft
halo), `.celebrate__over` (overline in brand-text), `.celebrate__title` (`--fs-display` / 800), `.celebrate__sub`
(row: name + date + rename `.icon-btn`) · `.confetti` (decorative, `aria-hidden`) · `.big3`, `.big3__item`,
`.big3__val`, `.big3__label`, `.big3__caption` · `.ach` (horizontal scroll), `.ach__card` (146 px `.card`),
`.ach__ic`, `.ach__k`, `.ach__v`, `.ach__d` · `.insight` (with `.card--accent`), `.insight__ic` (36 px gradient
tile), `.insight__title` (17 / 700), `.insight__text` (14.5 / 1.42, text-1) · `.rpe` (5 `.chip`s in a **wrapping**
row, gap 8 — "Easy · Moderate · Hard" / "Very hard · All out" on a 390 px phone; never a horizontal scroller) +
`.rpe__caption` (13 px text-2) ·
`.ftp-suggest` (with `.card--accent`) · `.notes` (an `.input` textarea, 96 px) · `.sticky-cta` (fixed bottom, fade
from transparent to bg) containing `.resume-link` (40 px row) and the Done `.btn.btn--primary.btn--xl`.

**History** — `.month` (a `.card`, side padding 8 px), `.month__head`, `.month__title`, `.month__nav` (two
`.icon-btn`s), `.month__stats` (a 4-column grid of `.stat` cells: value + `.stat__unit` + `.stat__label`),
`.month__trend` (12 / 700 text-2, with a 14 px `i-arrow-up` / `i-arrow-down`) · `.cal` (§4.8) · `.wk`, `.wk__head`,
`.wk__title` (15 / 700), `.wk__range` (13 px text-2), `.wk__totals` (13 px text-2), `.wk__goal` (4 px goal bar,
gradient fill `--p`) · `.wkbars` (§4.8) · `.ride-row` (a `.card`), `.ride-row__date`, `.ride-row__dow` (10.5 / 800
text-2),
`.ride-row__dom` (23 / 700), `.ride-row__main`, `.ride-row__name` (16 / 700 + badges), `.ride-row__meta` (13 px
text-2), `.ride-row__kpi` (right column), `.ride-row__kpi-main` (18 / 700, optional `.tag--est`),
`.ride-row__kpi-sub` (12 px text-2) · `.zmix` (§4.8).

**Progress** — `.goal` (a `.card`), `.goal__ring` (holds a `.ring--132`), `.goal__big` (22 / 800), `.goal__sub` ·
`.streaks` (2-column grid), `.streak` (a `.card`), `.streak__ic`, `.streak__val` (26 / 800), `.streak__label`,
`.streak__best` · `.load` (a `.card`), `.load__k` (3 columns), `.load__val` (24 / 700), `.load__label` (with a
10 × 3 px series key), `.form-word` (12 / 700, info), `.load__note` · `.records`, `.record-row`, `.record-row__name`,
`.record-row__val` (+ `.badge--new`), `.record-row__sub` (date) · `.totals` (holds a `.table--totals`) · `.ftp`.

**Monthly challenge (1.4, §7.29)** — `.chal` (a `.card`; sets `--medal-bronze` / `--medal-silver` / `--medal-gold` =
`--pz5` / `--pz1` / `--pz4`, and `[data-level]` children take theirs as `--medal`), `.chal__top` (the goal line's block:
long-press / Enter target, ≥ 48 px), `.chal__big` (22 / 800), `.chal__sub` (13 px text-2) · `.chal__bar` (10 px
surface-3 track, `role="img"`), `.chal__fill` (`--g-brand`, `width: calc(var(--p) * 100%)`), `.chal__mark` (4 × 22 px
medal-coloured bar with a 2 px surface-1 halo at `left: calc(var(--pos) * 100%)`; the gold one ends at the track's end)
· `.chal__levels` (3-column list), `.chal__level` (`.is-reached`), `.chal__name` (13 / 700), `.chal__amount` (12 px text-2)
· `.chal__medal` (24 px circle — 16 px in the legend: an outline in `--medal`, filled once reached and in the months
row) · `.chal__next` (14 px) · `.chal__history` (hairline above; holds an `.overline`), `.chal__months` (a row of
sixths, right-aligned), `.chal__month`, `.chal__month-name` (11 / 700 uppercase text-2), `.chal__dash` ("—" in place
of a medal), `.chal__month-level` (12 px text-2).
**Badges (1.4, §5.6, §5.6.1, §7.30)** — `.medal` (44 px circle: an earned badge `--g-brand` with a 22 px `--c-on-brand`
icon; `.medal--next`, a badge still to earn: `--c-surface-2`, 1.5 px dashed `--c-outline`, text-2 icon; decorative,
`aria-hidden`) · the Progress card `.badges-card` (a `.card`: `.card__head` with `.badges-card__count` 13 px text-2 on
the right), `.badges-card__open` (the ≥ 56 px button row bleeding 8 px into the card padding: `.medal` ·
`.badges-card__main` with `.badges-card__title` 16 / 700 and `.badges-card__sub` 13 px text-2 · `.list-row__chev`) ·
the page: `.badges-lead` (`.badges-lead__count` 22 / 800, `.badges-lead__text` 14 px text-2), `.badges-group` (a
`.card`, column, gap 14: `.card__head` with `.badges-group__count` 13 px text-2), `.badges-group__grid` (a `ul`,
3 columns, gap 8) of `.badges-tile` (a button on surface-2, radius 16, ≥ 48 px: `.medal`, `.badges-tile__label`
14 / 700, `.badges-tile__date` 12 px text-2), `.badges-next` (row: `.medal--next` + `.badges-next__main` with an
`.overline`, `.badges-next__label` 16 / 700, a `.goalbar__track` holding a `.goalbar__fill`, `.badges-next__progress`
13 px text-2), `.badges-group__done` (a `.dq` whose `i-check` is `--c-ok`).
**Year in review (1.4, §7.31)** — Progress card: `.year-card` (a `.card`: a 42 px tile beside the text, the button
under the text), `.year-card__ic` (42 px tile, `--c-brand-soft` + `--c-brand`, `i-calendar`), `.year-card__text`
(column: `h2.overline` title, `.year-card__big` 22 / 800, `.year-card__sub` 13 px text-2), `.year-card__go` (the
`.btn.btn--sm`) · page: `.year` (the `.page`), `.year__totals` (a `.grid` of four `.stat` cells, gap 16 × 12, two
columns at every width), its highlights a `.card.records` of `.record-row`s, its chart a
`.chart[data-chart="months"]` (160 px).

**Onboarding** — `.onb` (full-screen overlay on `--c-bg`), `.onb__top` (row), `.onb__dots`, `.onb__dot` (8 px; the
current one 24 px wide in text-1), `.onb__skip` (a `.btn--text`), `.onb__step`, `.onb__icon` (96 px app icon),
`.onb__title` (`--fs-display` / 800), `.onb__lead` (16 px text-2), `.onb__points`, `.onb__point` (icon + 15 px
text), `.onb__actions` (sticky bottom stack).

**Diagnostics** — `.diag__kv` (2-column key / value grid, monospace values), `.diag__caps` (capability rows),
`.diag__log` (monospace 12 px list, max-height 50dvh, scrolls), `.diag__logrow` with `.diag__logrow--rx`,
`--tx`, `--error`, `--info`, `.diag__tree` (nested `<details>`), `.code` (monospace block, surface-2, radius 12).

**Empty states** — `.empty`, `.empty__art` (96 px icon in a surface-2 circle), `.empty__title` (20 / 700),
`.empty__body` (15 px text-2), `.empty__actions` · `.placeholder` (greyed preview: text-free skeleton shapes in surface-3 +
a centred caption `.placeholder__caption` in text-2 — no dimmed text, so contrast rules hold).

**Floating numbers (1.5, §7.33)** — `.float-src` (the floating window's source at the end of `<body>`: the 480 × 270
canvas and the muted video playing its stream; rendered, but 2 px, transparent, out of flow and `aria-hidden`, so it
never takes a tap, a layout row or a screen reader's attention) · the ride menu's row is a `.list-row` (`--na` where
the browser can't, §4.4).
**Scenic video (1.5, §5.2.11, §7.34)** — the live Video page `.ride__page.scenic` (`data-page="video"`, a size
container) > `.scenic__wrap` (column; a grid in a page twice as wide as tall) holding `.scenic__screen` (16:9, at least
202 px tall, radius 16, surface-2, hairline; a size container) with `.scenic__frame` (the YouTube iframe, filling it) and
`.scenic__msg` (on surface-1: `.scenic__msg-ic` 32 px icon in text-2 · `.scenic__msg-title` 16 / 700 · `.scenic__msg-body`
13 px text-2 · `.scenic__msg-actions`, a row of `.btn--sm`), `.scenic__bar` (48 px, as wide as the screen:
`.scenic__status`, 14 px text-2 with an 18 px icon, and the `.chip.scenic__sound`) and `.scenic__hud` (a size container)
> `.scenic__tiles` (a 2 × 2 grid of `.tile.tile--big`) · the video sheet `.sheet--video`: `.list.scenic__recent` of
`.list-row.list-row--static.scenic__item` rows, each a `.scenic__pick` button (`aria-pressed`; `.scenic__pick-ic`, an
`i-check` in `--c-ok` on the chosen video, and `.scenic__pick-title`, bold when chosen) and a `.btn--text.scenic__remove`.

### 4.11 Reference snippets for the remaining components
```html
<!-- Hero (power, zone 3, target-zone ride) -->
<section class="hero" data-zone="p3" data-metric="power" role="group" tabindex="0"
         aria-label="Power, 172 watts, estimated, zone 3, Tempo">
  <div class="hero__top">
    <span class="hero__label"><svg class="ic ic--sm"><use href="#i-power"/></svg>Power<span class="tag tag--est">est.</span></span>
    <span class="zone-pill" aria-label="Zone 3, Tempo, comfortably hard"><span class="zone-pill__n">Z3</span>Tempo</span>
  </div>
  <div class="hero__value" aria-hidden="true"><span class="hero__num">172</span><span class="hero__unit">W</span></div>
  <div class="zbar" aria-hidden="true" style="--pos:.39">
    <i class="zbar__seg" data-zone="p1"></i><i class="zbar__seg" data-zone="p2"></i>
    <i class="zbar__seg is-on is-target" data-zone="p3"></i><i class="zbar__seg" data-zone="p4"></i>
    <i class="zbar__seg" data-zone="p5"></i><i class="zbar__seg" data-zone="p6"></i><i class="zbar__seg" data-zone="p7"></i>
    <b class="zbar__marker"></b></div>
  <div class="hero__foot">
    <span class="on-target on-target--in"><svg class="ic ic--sm"><use href="#i-check"/></svg>On target · 14:52</span>
    <span class="hero__ctx">avg <b>168</b> · <b>86%</b> FTP</span></div>
</section>

<!-- Chips, badges, tags, pill -->
<div class="chips" role="group" aria-label="Ride goal">
  <button class="chip" aria-pressed="true">Free ride</button><button class="chip" aria-pressed="false">20 min</button></div>
<span class="badge badge--pr">PR</span> <span class="badge badge--goal">Goal</span> <span class="badge badge--demo">Demo</span>
<span class="tag tag--est">est.</span> <span class="ztag" data-zone="h3">Z3</span>
<span class="pill"><span class="dot dot--ok"></span>Connected</span>

<!-- Segmented control -->
<div class="seg" role="group" aria-label="Units">
  <button class="seg__btn" aria-pressed="true">Metric · kg, km</button>
  <button class="seg__btn" aria-pressed="false">Imperial · lb, mi</button></div>

<!-- Knob picker (inside .sheet.sheet--knob) -->
<p class="sheet__lead">Turn the knob on your bike, then tap the same number.</p>
<div class="knob" role="group" aria-label="Knob level">
  <button class="knob__btn" aria-pressed="false" aria-label="Level 1">1</button> …
  <button class="knob__btn" aria-pressed="true" aria-label="Level 8">8</button> … (up to N)</div>
<p class="knob__note"><svg class="ic ic--sm"><use href="#i-info"/></svg>Your bike doesn't measure power. …</p>

<!-- Card -->
<section class="card"><header class="card__head"><h2 class="card__title">Power<span class="tag tag--est">est.</span></h2>
  <button class="card__action btn btn--text">Change</button></header> … </section>

<!-- Toast (in #toast-root) and banner (in flow) -->
<div class="toast toast--lap" role="status"><svg class="ic toast__ic"><use href="#i-flag"/></svg>
  <span class="toast__text">Lap 2 · 10:00 · 172 W (+6) · 85 rpm · 141 bpm</span></div>
<div class="toast" role="status"><span class="toast__text">Ride deleted</span>
  <button class="toast__action">Undo</button></div>
<div class="banner banner--warn ride__banner" role="status"><svg class="ic banner__ic"><use href="#i-pause"/></svg>
  <span class="banner__text">Paused · pedal to carry on</span><span class="banner__actions u-num">0:07</span></div>

<!-- Empty state -->
<div class="empty"><div class="empty__art"><svg class="ic ic--lg"><use href="#i-history"/></svg></div>
  <h2 class="empty__title">No rides yet</h2>
  <p class="empty__body">They'll show up here and stay on this phone.</p>
  <div class="empty__actions"><button class="btn btn--primary btn--xl">Start a ride</button>
    <button class="btn btn--ghost">Try a demo ride</button></div></div>

<!-- Pager dots and ride controls -->
<nav class="pager" aria-label="Ride pages">
  <button class="pager__dot" aria-current="true" aria-label="Main"></button>
  <button class="pager__dot" aria-label="All numbers"></button>
  <button class="pager__dot" aria-label="Graph"></button><button class="pager__dot" aria-label="Laps"></button></nav>
<div class="rc">
  <button class="rc__lap"><svg class="ic"><use href="#i-flag"/></svg>Lap<span class="rc__count">3</span></button>
  <button class="rc__pause"><svg class="ic ic--fill"><use href="#i-pause"/></svg>Pause</button></div>

<!-- Paused sheet head -->
<header class="pause__head">
  <span class="pause__ic"><svg class="ic ic--lg"><use href="#i-cadence"/></svg></span>
  <div><h2 class="pause__title">Auto-paused</h2><p class="pause__line">Start pedalling to resume</p></div>
  <div class="pause__timer"><b class="u-num">0:42</b><small>Paused</small></div></header>
```
`.sheet__lead` (15 px text-2, margin-bottom 16) is the lead paragraph of any sheet. The tab bar markup is in §3.1.

---

## 5. Screens and states

Text in quotes is final copy (canonical list in §9). "Primary" = `.btn--primary.btn--xl` unless stated.

### 5.1 Ride home (`#/ride`, `data-ride="idle"`)

#### 5.1.1 Layout
Portrait (`.page` > `.page__body.home`, gaps 12, no page head):
```
WEDNESDAY 25 NOVEMBER                                   ← .greet__date (overline)
Good evening, Alex                     [DEMO]           ← .greet__title 27/800 (+ .badge--demo in demo)
┌ .recap (last week, §7.20) ─────────────────── [✕] ┐  1.1: from Monday until closed or the week ends
│ LAST WEEK · 16–22 NOV                              │  .recap__head (overline)
│ [✓] Weekly goal met · 160 of 150 min               │  .recap__goal (not met: [ring] 110 of 150 min)
│ 3 rides · 2 h 40 min · 32.5 km · avg 142 bpm       │  .recap__totals
│ 25 min more than the week before. Keep it rolling. │  .recap__coach
└────────────────────────────────────────────────────┘
┌ .backup-nudge (a backup is due, §7.20) ───────────┐  1.1: under the recap when both show
│ [↓] Back up your activities                        │
│     They're only stored on this phone. Save a copy │
│     in case it's lost or reset.                    │
│     [Back up now]  [Later]                         │  .btn.btn--sm · .btn--ghost.btn--sm
└────────────────────────────────────────────────────┘
┌ .coach (coach pick, §7.27) ───────────────────────┐  1.3: after the 1.1 cards, the same placement rule
│ [✦] COACH PICK                                     │  .coach__ic · h2.overline
│     Easy today · Recovery ride · 15 min            │  .coach__pick
│     You rode hard yesterday.                       │  .coach__why
│     [Ride this]  [Not today]                       │  .btn.btn--sm · .btn--ghost.btn--sm
└────────────────────────────────────────────────────┘
┌ .week ────────────────────────────────────────────┐
│ ( 65 )   THIS WEEK                                 │  ring 120
│ (of 150) 85 min to go                              │
│  min     5 days left · about 17 min a day          │
│          [flame] 3-day streak · Ride or work out today to make it 4
│ [M][T][W][T][F][S][S]                               │  .daystrip
└────────────────────────────────────────────────────┘
┌ .today ── TODAY'S RIDE ─────────────────── Change ┐
│ [◎] 30 min · Zone 3 Tempo                          │  .today__opt (brand ring)
│     Comfortably hard · 150–179 W · 78–85 rpm at level 9
│ [Free ride][20 min][30 min][45 min][10 km][300 kcal][Zone…][Custom…] → scrolls
└────────────────────────────────────────────────────┘
┌ .install (only when eligible, §5.10) ─────────────┐
┌ .bikecard (state-dependent, §5.1.3) ──────────────┐  margin-top:auto → sits above the tab bar
└────────────────────────────────────────────────────┘
[ tab bar ]
```
- 4.0.1 (D63, §7.73): no week card here any more (Today, Train and Progress show the week): the row of machines stands
  under the top bar instead, and the bike card (with the knob-level row and Start ride) stays above the fold once the
  bike is connected. Until 4.0 `.week` shrank to one line on a short screen for the same reason.
- Landscape phone: rail + two columns (gap 16): left column scrolls (greeting, week, today, install), right column
  holds the bike card vertically centred (sticky).
- Greeting: "Good morning" 05:00–11:59, "Good afternoon" 12:00–16:59, "Good evening" 17:00–21:59, "Hello" otherwise;
  ", {name}" appended when a name is set.
- **Last week** (`.recap`, 1.1) sits right under the greeting (but see the bike states below) — last week, then this
  week — from Monday 00:00 until the rider closes it (✕, remembered for that week) or the week ends; rules and
  numbers in §7.20. Head: the overline `recap.title` and `.recap__close`; then the goal line, History's week totals
  with the average heart rate, and the coach line.
- **Backup reminder** (`.backup-nudge`, 1.1) follows it (right under the greeting when there is no recap) while a
  backup is due (§7.20): "Back up now" — a `.btn.btn--sm`, as the bike card keeps the view's one primary (§4.2) — runs
  Settings' Back up everything (2.0; 1.x: Back up all rides); "Later" (`.btn--ghost.btn--sm`) hides it for 7 days.
  Settings › Backup & data shows the same reminder as a banner at its top, and the hub's Backup & data line turns into
  a warning (§5.7).
- While the bike is connecting, connected or asleep — the states that make the week card compact — both cards move
  after the bike card (recap first), so the knob-level row and Start ride stay above the fold; with the bike in any
  other state they sit under the greeting and push the rest of home down (one tap each puts them away). A move keeps
  the keyboard focus. Landscape: both join the left column (after the greeting, or after today / install while the
  bike is connected). Neither shows during a ride.
- **Today's plan** (`.plan-card`, 1.3, §7.26) shows while a training plan is on: the plan's ride due today with "Ride
  this" and "Skip", else the next one ("Next: Thursday · Steady 25 min"), or a finished plan's congratulation. It
  follows the recap and the backup reminder and moves with them by the same rule (under the greeting; after the bike
  card while it is connecting, connected or asleep), never during a ride.
- **Coach pick** (`.coach`, 1.3) comes after them (right under the greeting when neither shows) and moves with them:
  after the bike card while it is connecting, connected or asleep, under the greeting otherwise; landscape, the left
  column. Today's ride — "Easy today · Recovery ride · 15 min" and why, in one line — with "Ride this" (the workout
  becomes the next ride's goal; a `.btn.btn--sm`, as the bike card keeps the view's one primary) and "Not today"
  (hidden until tomorrow). Not during a ride, nor while a training plan is on (its card takes this place, §7.26),
  nor on the very first start (no bike connected yet and no ride: "Find my bike" first), nor once today has 10 min or
  more of riding (one ride or several), nor while the pick already is the next ride's goal. Rules in §7.27.

#### 5.1.2 State resolution (first match wins)

| # | Condition | Home state |
|---|---|---|
| 1 | `!BikeConnection.isSupported()` and the demo bike is not active | Unsupported |
| 2 | `bike.state ∈ {requesting, connecting}` | Connecting |
| 3 | `bike.state === 'connected'` | Ready ("Ready — start pedalling") |
| 4 | `bike.state === 'reconnecting'` | Asleep / reconnecting |
| 5 | otherwise (`idle`, `disconnected`, `error`) | Not connected (+ inline error when `bike.lastErrorCode` is set) |

#### 5.1.3 Bike card per state (`.bikecard`)
**Not connected, never paired** (`settings.bike.lastName === null`)
- `.bikecard__dev`: bike icon tile · "Your bike" / "Not connected yet" · pill "○ Not connected".
- Primary "Find my bike" (bluetooth icon) → Chrome chooser (call `bike.connect()` synchronously in the tap).
- `.bikecard__alt` (2 columns): `.btn--ghost` "HR strap" (heart) · `.btn--ghost` "Demo ride" (play).
- `.bikecard__hint` (`bike.tip`): "Tip: pedal a few strokes to wake the console first." · `.btn--text` "Bike not listed?" (help sheet).

**Not connected, known bike**
- Dev row: "Toputure TEB6" (`bike.lastName`) / "Last ride yesterday" (`fmtDayLabel`; "No rides yet") · pill
  "○ Not connected".
- If `hub.canReconnect` (the device object is still held in this page life): primary **"Reconnect"** →
  `hub.reconnect()` (no chooser) and a `.btn--text` "Choose another bike" (chooser). Otherwise primary
  **"Connect bike"** → chooser, with the line "In the list, choose ‘Toputure TEB6’." under it.
- After Momentum let go of the bike on a computer left unused (§7.18, D13), a plain line (`.bikecard__line`, text-2,
  no icon, never announced) above the primary: "Momentum let go of the bike after 3 minutes without use, so another
  phone or computer can connect." (`bike.releasedIdle`). The primary is the normal "Reconnect"; any tap, click or key
  press (not a modifier key alone) reconnects too, quietly. No line after a background release: it reconnects as soon
  as the page is shown again. An inline error, when there is one, replaces the line.
- Alt buttons, hint and "Bike not listed?" as above.

**Inline errors** (`.bikecard__error`: icon + one sentence; the primary button stays):

| `lastErrorCode` | Message | Change |
|---|---|---|
| `cancelled` | "No bike selected. Not in the list? Pedal or press M to wake it, then try again." (text-2, no icon — most cancels happen because a sleeping bike wasn't listed) | `.btn--text` "Bike not listed?" stays visible |
| `permission` (also Bluetooth blocked for the site) | "Chrome can't use Bluetooth. Allow Nearby devices in Android Settings › Apps › Chrome › Permissions, and Bluetooth for this site in Chrome › Settings › Site settings." | `.btn--text` "How to fix" → help sheet |
| `permission-location` (Android 10–11) | "Chrome needs Location permission, with Location turned on." | `.btn--text` "How to fix" → help sheet |
| `bt-off` | "Bluetooth is off. Turn it on, then tap Connect bike." | — |
| `gatt` (after 3 silent retries) | "Couldn't connect. Wake the bike (pedal or press M) and make sure no other phone, computer or app is connected to it — it talks to one at a time. Check that Bluetooth is on, then try again." | primary label "Try again"; `.btn--text` "Diagnostics" |
| `timeout` (20 s) | "The bike didn't answer. It talks to one device at a time: disconnect it on any other phone, computer or app. Check that Bluetooth is on, wake the bike, then try again." | primary "Try again" |
| `no-service` | "This device doesn't share ride data Momentum understands. Is it the right bike?" | `.btn--text` "Show all devices" · `.btn--text` "Diagnostics" |
| `unsupported` | — (the home switches to the Unsupported card, §5.1.2 row 1; not on Android with Web Bluetooth in a secure context, where the card stays and its button retries) | — |

**Connecting**
- Pill "◌ Connecting…"; the dev icon gets a rotating ring (static under reduced motion).
- `.bikecard__steps` (3 rows, check icon when done, the current one in text-1): "Choose ‘Toputure TEB6’ in the
  list" (first ever: "Choose your bike in the list") → "Connecting…" → "Reading what your bike can share". When the
  connect needs no chooser (`hub.reconnect()` or the silent `reconnectKnown()` at launch) the first row is
  "Reconnecting to ‘Toputure TEB6’…" and is current from the start.
- After 3 s: `.btn--ghost` "Cancel" (→ `bike.disconnect()`). Success: toast "Connected — start pedalling" (after a
  silent or automatic reconnect: "Bike reconnected"; nothing at all when Momentum reconnects a bike it let go of,
  §7.18 — nobody saw it go).

**Ready (connected, idle)** — "Ready — start pedalling"
```
┌ [bike] Toputure TEB6                       ● Connected ┐
│        80 rpm · ♥ 92 · 148 W est.                       │ .bikecard__live (≤ 4 updates/s)
├─────────────────────────────────────────────────────────┤
│ Knob level                         [−]  8 /16  [+]      │ .level-row (manual knob)
│ Match the knob on your bike                             │
├─────────────────────────────────────────────────────────┤
│ Ready — start pedalling                                 │ .bikecard__title 22/800
│ Momentum asks what to record, then starts on its own.   │ .bikecard__line
│ [ ▶  Start ride ]                                       │ primary
│ [ ♥ HR strap ]   [ Disconnect ]                         │ ghosts
└─────────────────────────────────────────────────────────┘
```
- Live line = cadence ("80 rpm") · heart rate (`i-heart` `.ic--xs` + "92") · power ("148 W" + `.tag--est`, the
  estimate at the current knob level); parts are omitted when unavailable; stopped shows "0 rpm". Demo: name "Demo
  bike" + `.badge--demo`, the ghost "Disconnect" becomes "Leave demo", and the dev row opens the demo bike sheet
  (§5.2.9).
- `.level-row`: compact stepper (− / + 48 × 48) around a `.level-num` button (opens the knob picker). Bikes with
  resistance control: label "Starting resistance", the stepper sends `setResistance`.
- First connection ever: a coach mark (`.bikecard__coach`, headed "Knob level") — "Set this to your knob position —
  it makes the power estimate right." `.btn--text` "Got it" (remembered as `cmLevel` in the `momentum.ui`
  localStorage entry, CONTRACT_CHANGES §1.6). It sits under Start ride, not under the level row, so the coach mark
  never pushes Start ride below the fold.
- Title/line variants: auto-start off → "Ready when you are" / "Tap Start ride to begin." · auto-start lock-out
  active and pedalling → "Cooling down?" / "This isn't recorded. Tap Start ride to begin a new ride." · connected
  but no data for 15 s → "Connected, but no ride data yet" / "Pedal a few strokes." · 30 s → line "Still no data. If
  you're pedalling, open Diagnostics." + `.btn--text` "Diagnostics" (a TEB6 may send nothing until the pedals turn,
  so the copy never claims the bike is incompatible).
- Primary "Start ride" (play) → `recorder.start()` (also clears the lock-out) → live.
- Ghosts: "HR strap" (when a strap is connected: `i-heart` + "72 · Strap") → strap sheet · "Disconnect" →
  `bike.disconnect()`.

**Asleep / reconnecting (idle)**
- Moon icon tile · name · pill "◌ Asleep" (dot warn) when the last pedalling was ≥ 210 s ago or no ride happened
  since connecting, else "◌ Reconnecting".
- Title/line: "Bike asleep" / "Pedal or press M on the console — we'll reconnect on our own." (reconnecting:
  "Connection lost" / "Reconnecting… attempt {n}.") · meta (text-3) "Next try in {s} s".
- `.btn.btn--xl` (secondary, not gradient) "Reconnect now" → `hub.reconnect()` · `.btn--text` "Bike not listed?".
- When the idle retry window (5 min) ends → Not connected (known bike) with `hub.canReconnect = true`.
- Never shown after Momentum let go of the bike (§7.18): the release stops the reconnect loop, so the card is Not
  connected, or Connecting ("Reconnecting to ‘Toputure TEB6’…") while Momentum takes the bike back.

**Unsupported** (replaces the bike card; everything else on home works)
- `.unsupported` card: 56 px warn-soft circle with the bluetooth-off icon · title "Bluetooth bikes need Chrome on
  Android" · body "This browser can't talk to your bike. Open Momentum in Chrome on your Android phone. Your rides and
  settings stay here either way."
- Variants: iPhone / iPad → extra line "iPhone browsers don't support Web Bluetooth." · `!isSecureContext` → title
  "This page needs a secure address", body "Bluetooth only works on https:// pages. Open the https address of
  Momentum." · desktop with `getAvailability() === false` → title "No Bluetooth on this computer", body "Turn
  Bluetooth on, or use Chrome on an Android phone."
- Buttons: Android in another browser → primary "Open in Chrome" (intent URL) + ghost "Copy link"; elsewhere →
  primary "Copy link" (toast "Link copied"); always ghost "Try the demo ride".

#### 5.1.4 Week card (`.week`)
4.0.1 (D63): the Bike page draws it no more. The numbers and the words below are `weekModel()`'s, which Train's and
Today's week cards read (`js/ui/hub-cards.js`: ring, minutes of the goal, strength days, streak, day strip; §7.64).
- `.ring--120`, `--p` = week minutes ÷ goal (non-demo rides' moving time, 2.0: plus workouts' work time, §7.38; ISO
  week Monday–Sunday, local time); centre "65"
  (34 / 700) over "of 150 min" (12 px text-2).
- Right: overline "THIS WEEK" · `.week__big` "85 min to go" · `.week__sub` "5 days left · about 17 min a day"
  (days left include today; per day = ⌈remaining ÷ daysLeft⌉; on Sunday, daysLeft = 1: "Last day of the week") ·
  `.streak-line` "3-day streak" / "Ride or work out today to make it 4" (2.0: a workout keeps the streak too, §7.38;
  no streak: "Ride today to start a streak" — 2.0: "Ride or work out today to start a streak" once a workout keeps the
  streak, §7.38; today already counted: "4-day streak" / "Back tomorrow to make it 5").
- 2.1 (D38, §9.25.1): while the strength-days goal shows (a goal above Off and a strength workout saved), a
  `.week__sub` with `week.strength.line` "Strength · 1 of 2 days" (met: `week.strength.done`, "… · done") sits between
  the sub-line and the streak line, and under the compact card's one line; a long-press on it opens "How workouts
  count".
- `.daystrip`: a day is `.is-done` when it has ≥ 10 min of non-demo moving time — 2.0: of weekly-goal time, or a
  counted workout (the day-streak rule, §7.14, §7.38, so the strip and the streak line never disagree); today
  `.is-today`; 2.0 (H10): a day with a counted workout also draws a 5 px square at its foot (`.has-workout`, in the
  day's text colour; the strip's letters then sit 2–3 px higher, all in line, so the square never touches a letter;
  the strip is `aria-hidden`, the ring's label says the minutes).
- Goal met: `.ring--done`, big "Goal done — 162 of 150 min", sub "{n} days left this week" (n = daysLeft incl.
  today; n = 1 → "Last day of the week").
- Monday with nothing ridden and last week's goal missed: streak line "New week, fresh ring."
- Tap anywhere → `#/progress`.

#### 5.1.5 Today's ride card and goal chooser
`.today`: head overline "TODAY'S RIDE" + `.btn--text` "Change" (goal sheet). `.today__opt` shows the current goal
(`settings.goals.ride`; default Free):

| Goal | Icon tile | Title | Sub |
|---|---|---|---|
| Free | `i-infinity` | "Free ride" | "Ride as long as you like — the ring shows your week." |
| Time | `i-clock` | "30 minutes" | "Pauses don't count." |
| Distance | `i-route` | "10 km" | bike speed with cadence: "About {m} min at 80 rpm" (m = distance ÷ (80 × 0.258 km/h), rounded to 5 → "About 30 min at 80 rpm"); virtual speed: "Counted from your virtual speed (est.)"; bike without cadence: "Counted from your bike's distance" |
| Calories | `i-flame` | "300 kcal" | "Counted from your estimated power" (or the active calorie source) |
| Target zone | swatch tile in the zone colour | "30 min · Zone 3 Tempo" | "Comfortably hard · 150–179 W · 78–85 rpm at level 9" |
| Workout (1.3, §7.24) | `i-workout` | "Pyramid · 32 min" (`wo.today`) | "Hard · knob 6–12 · 75–100 rpm" (`wo.todaySub`: the knob range from your usual level) |

`.chips` (presets select immediately and persist): Free ride · 20 min · 30 min · 45 min · 10 km (imperial 5 mi) ·
300 kcal · Zone… (goal sheet, Zone tab) · Custom… (goal sheet, Time tab) · Workout… (1.3, `wo.chip`: the Workouts
sheet below; pressed while the goal is a workout — no preset is then). A tap on a workout's `.today__opt` opens the
Workouts sheet at its steps; "Change" still opens the goal sheet (any goal there replaces the workout).
1.5: last in the row, **Video…** (`video.chip`, §7.34) opens the video sheet (§5.1.6); it is pressed (`aria-pressed`,
the chip's selected look) while the next ride has a scenic video. It is not a goal: it goes with any of them.

**Workouts sheet** (1.3, `.sheet--workouts`, title `wo.sheet.title` "Workouts"; one sheet, two views like §5.7.1):
- **List** (opens first; or the chosen workout's steps when opened from its `.today__opt` or from a pressed
  "Workout…"): `.sheet__lead` `wo.sheet.lead`; `.list__title` "Library" and a `.list` of the 11 library workouts
  (§9.15, in list order), then `.list__title` "My workouts" and your own workouts (`settings.training.custom`, made in
  Workouts › My workouts › My bike workouts, in 1.3–2.0 in Settings › Goals › My workouts; read only here) — none yet:
  "Make your own in Workouts." with a `.btn--text` "Open Workouts" (2.1: → `#/workouts?section=mine`,
  `WORKOUTS_MINE`). Each row
  (`.list-row`, a button): the name, the sub-line `wo.meta` "32 min · Hard · knob 6–12 · 75–100 rpm" (whole minutes,
  the intensity, `workoutRange()` against your usual level `settings.bike.level`, the cadence range), a chevron; the
  chosen workout carries `aria-current` and the value "Next ride".
- **Steps** (a tap on a row): a back `.btn--text` "All workouts" (`i-chevron-left`), the name (22 / 800), its note, "32
  min · Hard · 15 steps", the profile bar of its steps (§5.2.10, every segment brand), then the steps as rows — kind ·
  time · knob · cadence ("Work · 2:00 · knob 12 · 60–70 rpm"; "any knob" / "any cadence" when a step leaves it to you)
  — with repeats grouped ("8 ×" before Tabata's work / rest pair; the longest repeat of up to 6 steps wins), knob
  levels resolved against your usual level, and for library workouts the hint "Knob levels around your usual level, 8."
  Sticky footer: primary "Ride this workout" (`i-play`) → `ctx.setGoal(workoutGoal(w))` (the next ride takes it,
  §7.24), the sheet closes and Today's ride shows the workout. Focus moves to the workout's name, and back to its row.

**Goal sheet** (`.sheet--goal`, title "Ride goal"; "Change goal" when opened during a paused ride):
- `.seg` tabs: Free · Time · Distance · Calories · Zone.
- Free: "Ride as long as you like. The ring shows your weekly goal."
- Time: chips 10 · 20 · 30 · 45 · 60 · 90 min + `.num-stepper` 5–240 min, step 5.
- Distance: chips 5 · 10 · 15 · 20 · 30 km (imperial 3 · 5 · 10 · 15 · 20 mi) + stepper 1–200, step 1.
- Calories: chips 100 · 200 · 300 · 500 · 750 kcal + stepper 50–2000, step 50.
- Zone: five `.choice` cards Z1–Z5, each: swatch (`data-zone`) · "Zone 3 · Tempo — comfortably hard" · sub
  "150–179 W · 78–85 rpm at level 9" (recipe at the suggested level, §7.12; Z1: "< 110 W · 50–90 rpm at level 1");
  then "How long?" chips 20 · 30 · 45 · 60 min + stepper 10–120, step 5 (default 30). Zones 6–7 are not offered (they
  are bursts of seconds to minutes, not something to hold for 20 minutes).
  - No FTP: the cards are replaced by "Target zones need your FTP — the power you could hold for about an hour."
    + `.btn.btn--sm` "Set FTP" (FTP sheet) + "Not sure? Ride with 20 solid minutes and we'll suggest one."
  - No power source at all: tab disabled, text "This bike doesn't give us power, so target zones aren't available."
- Footer: primary "Use this goal" → saves `settings.goals.ride`; during a paused ride also `recorder.setGoal()`
  (moving time, distance and calories so far count toward the new goal; a new or changed target zone counts
  on-target time from the change, and cues already played — halfway, final stretch — are re-armed only if the new
  goal is not yet past them).

**Race your past self** (1.4, §7.28): a "Race…" chip (`race.chip`) ends the chip row — after "Custom…" — and opens the
sheet "Race your past self" (`.sheet--race`, title `race.title`); it is pressed while a race is chosen, and a
`.today__race` line between the goal option and the chips says which: `race.home.best` "Race: your best over 10 km ·
21:40" (the time once it is worked out) or `race.home.ride` "Race: your ride of Wed 18 Nov · 10.42 km". The sheet, top
to bottom: `.sheet__lead` `race.lead`; a one-row radiogroup "No race" (`race.none`); `.list__title` "Your best over a
distance" (`race.best`) over a radiogroup of the distances 5 · 10 · 20 · 30 km (mi in imperial) that some earlier
non-demo ride reached — title `goal.distance` ("10 km"), sub `race.bestSub` "Best 21:40 · Wed 18 Nov" (the row is
disabled with `race.finding` "Finding your best…" until the streams of every ride that got that far are read; one that
no ride's streams reached after all is dropped); `.list__title` "An earlier ride" (`race.rides`) over a radiogroup of the
last 20 non-demo rides with a distance, newest first — title `race.rideTitle` "Wed 18 Nov, 18:12", sub `race.rideSub`
"10.42 km · 32:10". The current choice is checked (`i-check` in `.list-row__value`) and takes the focus; a tap saves
`goals.race` and closes the sheet (Esc, Back, the scrim or a drag close it without a change). Without any earlier
non-demo ride the two groups give way to the `.dq` line `race.empty`. 360 × 640 and 390 × 844: a bottom sheet whose
body scrolls; 844 × 390: the side sheet (§3.8); short windows: a bottom sheet.

#### 5.1.6 Sheets opened from home
**Bike not listed?** (`.sheet`, title "Bike not listed?"), numbered list:
1. "Wake the console: pedal or press M. It sleeps after 4 minutes."
2. "Close FitShow, Kinomap, Zwift or MyWhoosh, and disconnect Momentum on any other phone or computer — your bike talks to one device at a time."
3. "Move the phone closer to the bike."
4. "Won't connect or still missing? In Android Settings › Bluetooth, if the bike is listed under paired devices, tap the gear next to it and choose Forget (or Unpair) — Momentum doesn't need pairing. Then try again."
5. "Check that Chrome has the Nearby devices permission (Android Settings › Apps › Chrome › Permissions) and that Bluetooth is allowed for this site (Chrome › Settings › Site settings)."
Actions: primary "Show all devices" (`bike.connect({ acceptAll: true })`) · ghost "Open diagnostics".

**Heart-rate strap** (title "Heart-rate strap"):
- Not connected: "A chest strap is steadier than the hand grips. Wet the strap, put it on, then tap Connect strap."
  · primary "Connect strap" (HRS chooser) · hint "Strap not listed? Touch both electrodes to wake it."
- Connected: row "{strap name} · 72 bpm · Connected" (`i-heart` before the bpm) · ghost "Disconnect" ·
  `.btn--text` (danger-text) "Forget" (disconnects and clears `settings.hrm`; no confirm — nothing is lost).
- Footer note: "Hand grips: your bike reads heart rate only while you hold both grips."

**Scenic video** (1.5, `.sheet--video`, title `video.title`; opened by the Today card's "Video…" chip, and by the ride
menu's "Scenic video" during a ride, §5.2.9; rules §7.34), top to bottom:
- `.sheet__lead` `video.lead` — the words the rider agreed to.
- **YouTube link:** a `.field` labelled `video.link`: `<input type="url" inputmode="url">` (placeholder `video.linkPh`,
  `enterkeyhint="go"`, no autocomplete, spell check or capitals) and the hint `video.linkHint`. A link that is not one
  YouTube video shows the `.field__error` `video.err.notYoutube` or `video.err.noVideo` (`aria-invalid`), after a
  paste, on Enter, on leaving the field or on "Use this video" — never while typing; a valid link clears it.
- **Recent videos** (the `.list__title` `video.recent` over a `.list`, hidden while empty): the chosen video first,
  checked (`aria-pressed`, an `i-check` in `--c-ok`, a bold title), then the others, newest first, five at most. A row is
  the video's title (`video.untitled` "YouTube video {id}" until a ride has played it) and a `.btn--text`
  `video.remove` (named `video.removeAria`). A tap on a row picks that video and closes the sheet; Remove takes the row
  away at once and keeps the sheet open, focus on the first row (else the link field); removing the chosen video
  switches the video off.
- **Video speed:** a `.field` labelled `video.speed` with a `.num-stepper` (whole km/h 15–35, or whole mph 10–21; − / +
  repeat while held; each step saves) and the hint `video.speedHelp`.
- **Footer** (`.sheet__actions`, sticky): the primary `video.use` (`i-play-circle`; `aria-disabled` while the field is
  empty) and, while a video is chosen, the `.btn--ghost` `video.off`.
- Focus starts on the chosen video's row (else the first row, else the link field) and returns to the opener: a pick
  or No video closes the sheet first and saves after, so on Ride home focus lands on the rebuilt card's "Video…" chip
  (also after a Remove that rebuilt the card while the sheet was open); a live view rebuilt by the change (§7.34) puts
  it on its ⋯ chip. From Ride home a pick shows the toast `video.setToast`, No video `video.offToast`; during a ride the
  Video page shows the change instead. 360 × 640, 390 × 844 and the short windows: a bottom sheet whose body scrolls
  under the sticky footer; 844 × 390: the side sheet (§3.8).

---

### 5.2 Live ride (`#/ride`, `data-ride="riding" | "paused"`)

#### 5.2.1 Portrait template
`.ride` is a grid filling `100dvh`, side padding `16px + inset`:
```
grid-template-columns: 52px 1fr auto;  column-gap: 12px;
grid-template-rows: var(--rhead-h) auto 1fr var(--pager-h) calc(var(--rc-h) + env(safe-area-inset-bottom));
grid-template-areas: "goal time chips" "banner banner banner" "pages pages pages" "pager pager pager" "rc rc rc";
```
```
┌───────────────────────────────────────────────────── 390 ┐
│ (79%)  23:41                          [bike•] [♥•] [⋯]   │ ride header 62
│        6:19 left · 30 min                                 │
│ ⏸ Paused · pedal to carry on                    0:07     │ .ride__banner (short stops only)
├───────────────────────────── page 1 "Main" (.dash) ───────┤
│ ┌ ⚡ POWER  est.                          [Z3 TEMPO] ┐    │ .hero  min 220, ≈262
│ │                    172 W                           │    │ --fs-hero-p ≈132
│ │ ▬  ▬ ▕████▏ ▬  ▬  ▬  ▬    (7 zones, marker, bracket)│    │ .zbar
│ │ Comfortably hard                 avg 168 · 86% FTP │    │ .hero__foot
│ └────────────────────────────────────────────────────┘    │
│ ┌ ↻ CADENCE    ✓81–89 ┐ ┌ ◎ LEVEL          [+] ┐          │ .tiles2  min 116, ≈134
│ │ 84 rpm      avg 82  │ │ 8 /16  ↑turn to 9 [−] │          │ --fs-tile-big ≈64
│ └─────────────────────┘ └───────────────────────┘          │
│ ┌ ♥ BPM  Z3 ┐ ┌ ↝ KM    ┐ ┌ ⛁ KCAL est. ┐                 │ .tiles3  min 84, ≈94
│ │ 142       │ │ 11.2    │ │ 238          │                 │ --fs-tile-sm ≈38
│ └───────────┘ └─────────┘ └──────────────┘                 │
│ ┌ POWER · LAST 10 MIN  ▁▂▅▇▅▂▁▅▇▅  ┄ target band ┐          │ .trend  min 56, ≈92
│ └───────────────────────────────────────────────┘          │
│                         ━ • • •                            │ .pager 28
│ [ ⚑ LAP  ³ ]   [          ❚❚  Pause           ]            │ .rc 80
└────────────────────────────────────────────────────────────┘
```
- A workout ride (1.3) adds a row for the workout panel between the banner and the pages (`.ride--workout`, §5.2.10).
- `.dash` (page 1): `grid-template-rows: minmax(220px, 2.9fr) minmax(116px, 1.5fr) minmax(84px, 1.05fr)
  minmax(56px, 1fr)`, gap 10. Container query `(max-height: 560px)` hides `.trend` (the Graph page has it) and the
  rows become `minmax(220px, 3fr) minmax(116px, 1.6fr) minmax(84px, 1.1fr)` — a 640 px-tall phone still fits
  (220 + 116 + 84 + 2 × 10 = 440 px of the 470 px page: 640 − 62 header − 28 pager − 80 controls). Shorter windows
  (split screen, pop-up view) and a Main page under 440 px: §3.14.
- Header: `.rhead__goal` ring 52 with "79%" · `.rhead__clock` = **moving time** · `.rhead__sub` by goal type:

| Goal | Riding | Paused (`.is-paused`: warn colour + `i-pause` icon) | Goal reached |
|---|---|---|---|
| Time | "6:19 left · 30 min" | "Paused · 6:19 left" | "+2:14 · 30 min done" |
| Zone | "6:19 left · Tempo" | "Paused · 6:19 left" | "+2:14 · 30 min done" |
| Distance | "2.4 km to go · 10 km" | "Paused · 2.4 km to go" | "+0.4 km · 10 km done" |
| Calories | "62 kcal to go · 300 kcal" | "Paused · 62 kcal to go" | "+12 kcal · 300 kcal done" |
| Workout (1.3, §7.24) | "18:20 left · Pyramid" (ring = the workout's moving time ÷ its length) | "Paused · 18:20 left" | "+2:14 · Pyramid done" (the ride goes on as a free ride) |
| Free | "Free ride · 89 of 150 min this week" (ring = live weekly progress incl. this ride) | "Paused" | weekly goal met: "Free ride · 162 of 150 min this week" + `.ring--done` |

  With the demo bike every variant is prefixed "Demo · ".
- Chips: bike (dot ok / warn while reconnecting or stale / off; tap → connection sheet, or the demo bike sheet in
  demo), heart rate (dot ok when a fresh reading exists, warn while a strap reconnects, hollow when there is no fresh
  reading; tap → Heart-rate strap sheet), ⋯ (ride menu; replaced by the lock chip while locked). Accessible names:
  `chip.bike` / `chip.hr` / `chip.more` (§9.3).

#### 5.2.2 Landscape template (phone on the console)
```
grid-template-columns: 216px minmax(0, 1fr);  column-gap: 12px;  row-gap: 8px;
grid-template-rows: 44px minmax(0, 1fr) auto auto var(--pager-h);
grid-template-areas: "chips pages" "goal pages" "dist pages" "rc pages" "rc pager";
padding: 14px max(16px, env(safe-area-inset-right)) max(14px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
```
```
┌───────────────────────────────────────────────────────────────────────── 844 ┐
│ [bike•][♥•][⋯]    ┌ ⚡ POWER est.            [Z3 TEMPO] ┐ ┌ CADENCE ┐┌ LEVEL [+]┐│
│   ╭──────────╮     │                                    │ │ 84 rpm  ││ 8 /16    ││
│  │   23:41    │    │               172 W                │ │ ✓81–89  ││ ▲9 [−]   ││
│  │ 79% · 6:19 │    │ ▬ ▬ ▕███▏ ▬ ▬ ▬ ▬                  │ └─────────┘└──────────┘│
│   ╰──────────╯     │ ✓ On target · 14:52    86% FTP     │ ┌ HEART Z3┐┌ KCAL est.┐│
│     11.25 km       │ LAST 10 MIN ▁▂▅▇▅▂▁▅▇▅▂▁▅           │ │ 142     ││ 238      ││
│ [   ❚❚  Pause   ]  └────────────────────────────────────┘ │ 78% max ││ 239 kJ   ││
│ [ ⚑ Lap 3       ]                                         └─────────┘└──────────┘│
└────────────────────────────────────────────────────────────────────────────────────┘
```
- Left column: `.rhead__chips` (row) · `.rhead__goal` as `.ring--128` with `.rhead__time` centred inside it
  (`grid-area: goal` for both; the ring is `height: 100%; max-height: 128px; aspect-ratio: 1; justify-self: center`
  so it shrinks with its row on 360 px-tall phones; clock `--fs-clock-l` with the fit rule of §4.6 — rides over an
  hour get a smaller clock, never an overflow; `.rhead__sub` 12 px reads "{pct}% · {left} left" (free ride: "{pct}% ·
  week"; paused: "Paused") — JS rewrites it on orientation change; `.rhead__pct` hidden) · `.rhead__dist` (distance
  `--fs-clock-l` / 700 + unit 16 px; only visible in landscape) · `.rc` as a column: Pause 64 px, Lap 52 px, gap 8.
- `.ride__pages` fills the right area above the `.pager` row; `.ride__banner` overlays the top edge of the pages
  (`grid-area: pages; align-self: start`) and stops short of the level tile's column (its left edge minus the 10 px
  gap: `calc(100% - 152px)` for the right column, `calc(100% - 304px)` for the middle one; in a five-tile layout the
  bottom cells give `304px`, `202.67px`, `101.33px`), so − / + stay usable while stopped — wherever the level tile
  sits (any slot of a custom layout, either row); without a level tile it keeps its full width.
- `.dash` (page 1): `grid-template-columns: minmax(0, 1fr) 142px 142px; grid-template-rows: 1fr 1fr;
  grid-template-areas: "hero c1 c2" "hero c3 c4"`; `.tiles2`/`.tiles3` are `display: contents`. **A tile showing the
  distance or the ride time is hidden** (`data-cell="off"`) because the left column shows both; the other tiles take
  the cells in slot order (b1, b2, s1, s2, s3; the pure `landscapeCells()` of `ride-live.js`, set once at mount):
  the automatic layout gives b1 → c1, b2 → c2, s1 → c3, s3 → c4 with s2 (distance, §5.2.3) hidden. A custom layout
  (§5.2.3) may leave 3 tiles (`data-cells="3"`: the third spans the bottom row, `"hero c1 c2" "hero c3 c3"`) or 5
  (`data-cells="5"`: six 40.7 px sub-columns, `"hero c1 c1 c1 c2 c2 c2" "hero c3 c3 c4 c4 c5 c5"` — three 91 px
  tiles below, where (container `(max-width: 100px) and (min-height: 120px)`) labels may wrap and a unit gives way to
  the number). The landscape tiles use `--fs-tile-big` with the fit rule; the HR tile adds
  the foot "78% max", kcal adds "239 kJ"; the level tile of a medium slot is in compact mode (§4.6: no "/16", chip
  "▲ 9", stepper 48 × 56) in whichever cell it sits, one of a small slot uses the small-slot variant (§4.6).
- `.trend` sits inside the hero cell (`grid-area: hero; align-self: end; height: 66px; margin: 0 14px 12px`, no card
  background) and `.hero` gets `padding-bottom: 90px`. Below 360 px viewport height the trend is hidden and the hero
  padding returns to 14 px.
- Rotation never rebuilds the DOM or changes slot contents; only CSS changes (plus the sub-line text).

#### 5.2.3 Slot assignment (capability-driven, frozen at recording start)
Computed once by `slots.assignSlots({ sources, capabilities, primary, layout })` (CONTRACT_CHANGES §5.2) when the
recorder enters `riding` for the first time; stored with the recorder snapshot; never changed until the ride ends.
**Automatic** (`settings.display.layout` null — the default for new and existing riders):
- **Hero** = `settings.display.primary` if available (power, cadence, heart rate, speed, or — set by "Make this the
  big number", §7.8 — the ride time or the distance), else the first available of power → cadence → heart rate →
  speed. Power is available when the resolved power source is not `null`; cadence when the bike reports cadence;
  heart rate always (it may show `--`); speed when the resolved speed source is not `null` (the bike's speed, cadence
  × 0.258 (D2) or virtual speed); the ride time and the distance always.
- **Big tiles b1, b2** = the first two available of [cadence, level, speed, avgPower] that are not the hero.
  Level is always available (manual knob, or resistance on controllable bikes).
- **Small tiles s1, s2, s3** = [heart rate, distance, kcal]; when heart rate is the hero, s1 = speed (or avgPower
  when there is no speed). **s2 is distance** — under a distance hero s2 is speed instead (else avgPower, else the
  ride time).
- TEB6 result: hero **power (est.)** · b1 **cadence** · b2 **level** · s1 **heart rate** · s2 **distance** · s3
  **kcal**.

**Custom** (`display.layout` = `{ hero, b1, b2, s1, s2, s3 }`, chosen in Settings › Bike rides › Ride screen, §5.7.1;
ARCHITECTURE §10 D14):
- The tiles may hold heart rate, avg heart rate, distance, the ride time (the moving time the header clock shows),
  speed, avg speed, cadence, level, power, avg power and kcal; the hero heart rate, the ride time, distance, speed,
  cadence or power. A `null` slot is automatic.
- A chosen metric is used when this ride can show it — power and avg power need a power source, speed and avg speed a
  speed source, cadence the cadence capability, the others always; otherwise its slot falls back.
- Fallbacks never repeat a metric. An automatic hero is the primary metric, else power → cadence → heart rate →
  speed → ride time → distance, skipping metrics the tiles hold (were every one of them on a tile, the first chosen
  tile a hero may show moves up). Every other open slot then takes, in slot order: the metric the automatic
  arrangement around that hero puts there, if not shown yet; else the first automatic metric the rider's choices
  pushed out; else the first metric not shown yet (heart rate, distance, ride time, kcal, level, cadence, speed,
  power, avg heart rate, avg speed, avg power).
- Example (the owner's): hero **heart rate** · b1 **distance** · b2 **ride time** · s1 **speed** · s2 **cadence** ·
  s3 **kcal**. A layout without a level tile is fine: the knob stays adjustable from the paused sheet's knob row
  (§5.2.8) and the home card (§5.1.3).

- A source that vanishes mid-ride shows `--` in place (`.is-missing`); nothing reflows. Changing "Ride screen" or
  "Number size" during a ride applies to the next ride (Settings says so); units apply immediately.

#### 5.2.4 Main page contents

| Element | Content (TEB6) | Format |
|---|---|---|
| Hero label | "Power" + `.tag--est` (when the power source is the estimate) | |
| Hero number | 3-s power | integer W; `0` when stopped; `--` without a power source |
| Zone pill | "Z3 Tempo" (`data-zone` from the hysteresis-stable zone); hidden without FTP | |
| Zone bar | 7 power segments, marker at `--pos` = (zone index + position inside the zone) ÷ 7 (Z7 position capped at 2 × FTP); target bracket in zone rides; without FTP: hidden | |
| Hero foot left | free / goal ride: zone descriptor ("Comfortably hard"); target-zone ride: `.on-target` chip; no FTP: empty (`.hero--neutral`, no pill, no bar) | |
| Hero foot right | "avg **168** · **86%** FTP" (no FTP: "avg **168**") | |
| Cadence tile | rpm now; aux "avg 82"; zone rides: `.tgt-chip` with the cadence range for the current level | integer |
| Level tile | "8 /16"; zone rides: "target 9" (met) or "turn to 9" ▲/▼ | integer |
| HR tile (label "BPM") | bpm now; `.ztag` HR zone when max HR is known; missing → `--` + foot "Measuring…" (grips held, the console still counting up, §7.22) / "Hold the grips" (grips) / "No reading from the grips — try a strap" (grips, once 120 s of riding have passed without a single valid reading since the bike connected — some consoles never send grip heart rate) / "Reconnecting strap…" / "No heart rate" (no source) | integer |
| Distance tile (label "KM"/"MI") | ride distance | 1 decimal |
| Kcal tile (label "KCAL" + est. when from estimated power) | ride calories | integer |
| Trend | power, last 10 min, 5-s zone-coloured bars, FTP line, target band (§10.1) | |

Other heroes: heart rate (label "Heart rate", 5-segment HR bar, pill "Z3 Moderate", foot "avg **132** · **78%** max");
cadence (label "Cadence", `.zbar--neutral` 40–120 rpm, no pill, foot "avg **82**"); speed (label "Speed", no bar,
foot "avg **21.4**"); the ride time (label "Time", `data-metric="movingTime"`, neutral: no bar, no pill, empty foot;
the moving time formatted like the header clock, "23:41" / "1:02:15", no unit; accessible name "Moving time, 23:41");
distance (label "Distance", neutral like the ride time; 1 decimal + "km" / "mi" in the rider's units, like the
distance tile; `est.` with virtual speed).

Tiles of a custom layout (§5.2.3) — labels, units and formatting as on All numbers (§5.2.5), the accessible name uses
the `label.<key>` string: **ride time** (label "Time", `data-metric="movingTime"`, m:ss / h:mm:ss, no unit, never stale);
**avg speed** (label "Avg speed", 1 decimal + km/h / mph, `est.` with virtual speed); **avg heart rate** (label
"Avg BPM", `data-metric="avgHr"`, whole bpm, unit "bpm" on a medium tile only). Any metric works in any slot: a medium
tile shows what a big tile shows (unit, "avg 82" aux for cadence and speed, foot), a small tile what a small tile
shows; the `est.` tags, the missing heart-rate reason (tile and heart-rate hero), stale styling, the fit rule and the
accessible names follow the metric, not the slot. A short medium tile (portrait 360 × 640: 126 px) drops a heart-rate
or kcal foot ("78% max", "239 kJ"); its missing reason stays and, with number size L, takes the dashes' place as on a
small tile. A small tile too narrow for its label and a target chip (cadence in zone rides) shows the chip in the
label's place; otherwise it keeps its label icon. The level tile works in every slot (§4.6 small variant).

**Race chip** (1.4, §7.28): while the ride races its past self, the `.race` chip (§4.6) is the first item of the
hero's foot, in the zone descriptor's place — the zone pill still names the zone, and the foot's right side keeps
"avg 168 · 86% FTP". While the foot's left side holds something it must keep — the on-target chip of a target-zone
ride, or why a heart-rate hero has no reading — the chip sits in the hero's top row instead, in the zone pill's place;
a hero too short for its foot (§3.14) lifts it there too. It never adds a row or moves a tile: the Main page keeps its
layout in every orientation. Copy: `race.ahead` "0.12 km ahead" + "+0:14" · `race.behind` "0.09 km behind" + "−0:09" ·
`race.level` "Side by side" · `race.done` "You 18:20 · best 18:42" · the final gap + `race.stopped` "Your past self
stopped here". A hero narrower than 340 px (landscape 844 × 390, 360 px phones) drops the time gap and the "stopped
here" words (the race's end also comes as a cue toast, §7.28). At the race's end the chip takes the whole foot (the
hero's context gives way) in a hero of 340 px or more, where it keeps its words, and for a best-over-distance result
("You 18:20 · best 18:42") in any hero; a narrower hero keeps its context beside the final gap. Results at 390 × 844
(portrait foot, 324 px): "0.12 km ahead · +0:14" beside "avg 168 · 86% FTP"; 844 × 390 (a 280 px hero): "0.12 km
ahead" beside "86% FTP"; 412 × 430 and 455 × 412: in the top row (§3.14).

#### 5.2.5 Page 2 — All numbers (`.nums`, scrolls vertically)
Three `.nums__group` cards. Every value is long-pressable (explain). Values `--` when unavailable; power-derived
labels carry `.tag--est` when power is estimated. Each `.nstat` label is the `label.<metric key>` string of §9.3
(exact text), and its `data-metric` is that key.
1. **Right now** (meta: "{moving} · Lap {n}"): Power 3 s · Power 30 s · W/kg · % of FTP · Cadence · Speed · Heart
   rate · % of max HR · Knob level; then `.nstat--wide` rows: "Power zone — Zone 3 · Tempo — comfortably hard" and
   "Heart-rate zone — Zone 3 · Moderate — steady, short sentences".
2. **This ride** (meta: "Elapsed {elapsed} incl. pauses"): Moving time · Elapsed · Paused · Distance · Avg speed ·
   Max speed · Avg power · Max power · Weighted power (NP) · Intensity (IF) · Training load (TSS) · Variability (VI) ·
   Work (kJ) · Calories (`.nstat__foot` "from power" / "from heart rate" / "from bike") · Avg cadence · Max cadence ·
   Revolutions · Avg heart rate · Max heart rate · Avg level · Best 1 min · Best 5 min · Best 20 min (`--` with the
   `.nstat__foot` "after 1:00" / "after 5:00" / "after 20:00" until that window of moving time has elapsed) · On
   target (zone rides only); then a "Time in zones" block with two compact `.zone-bars` (Power, Heart rate; each hidden
   when unavailable).
3. **Laps** (meta: "Auto lap every 10 min" / "Tap Lap to split your ride"): `.laps-mini` rows "This lap" and
   "Last lap" × Time · km · W · rpm · bpm.
Landscape: `.nums__grid` uses `repeat(auto-fill, minmax(110px, 1fr))`.

#### 5.2.6 Page 3 — Graph (`.graph`)
- `.graph__bar`: `.seg` "Whole ride | Last 10 min" (default Whole ride) + `.chips` toggles "Heart rate", "Cadence",
  "Level" (all on by default; chips for unavailable metrics are not rendered).
- Lanes chart (§10.2): power lane always; HR, cadence, level lanes per toggle; lap shading; FTP line; target band.
- Below: card "Time in zones" with `.seg` "Power | Heart rate" and `.zone-bars` (§10.4).
- Empty (first 10 s): `.chart__empty` "The graph fills in as you ride."

#### 5.2.7 Page 4 — Laps
- `.lapcard` (current lap): head "Lap 3" + "started at 20:00"; `.lapcard__time` lap moving time (40 / 700); stats row:
  avg W (est.) · avg rpm · avg bpm · km; under each a `.delta` vs the previous lap ("▲ 6 W", "▼ 2 rpm"), neutral
  colours.
- `.table--laps`: # · Time · km · W · rpm · bpm (current lap first, `.is-current`).
- Footer note: "Auto lap: every 10 min · change in Settings › Bike rides" or "Tap Lap to split your ride." A workout ride (1.3)
  makes a lap of each step (§7.24) and says `wo.laps` "Laps follow the workout's steps." (All numbers' laps card
  too).
- No laps yet beyond lap 1: the card shows lap 1 (= whole ride) and the table is hidden.

#### 5.2.8 States
**Riding** — as above. Clock runs; values update ≤ 4 / s (`textContent` only when the formatted string changes).

**Short-stop banner** (auto-paused for less than 10 s, §7.3)
- `.ride.is-frozen`: `.ride__banner.banner--warn` "Paused · pedal to carry on" + pause timer; clock stopped; hero
  and tile numerals in text-2 (instant values keep showing the live reading — "0 W", "0 rpm" while stopped — and
  ride totals simply stop changing); zone pill shows "PAUSED" (`data-zone="none"`, text-2 on surface-3); `.rc__pause`
  reads "Resume" (play icon); Lap disabled; the level stepper and picker stay usable (and the touch lock is suspended,
  §7.10). Pedalling clears it (§7.4); otherwise at 10 s the auto-paused sheet slides up.

**Paused sheet** (`.sheet--pause`, not dismissible; dashboard behind gets `.is-dim`; the header stays visible but
is not interactive — the sheet head has its own ⋯). Order: head · safe line (signal
variants) · so-far grid · goal bar (goal rides) · knob level row · nudge / still-riding rows · actions · hint.

| Variant | Icon | Title | Line | Actions |
|---|---|---|---|---|
| Auto (`pauseReason` auto/disconnect, bike connected) | cadence (slow spin; static RM), warn | "Auto-paused" | "Start pedalling to resume" | primary "Resume" · hold "Hold to finish" |
| Manual | pause, warn | "Paused" | "Tap Resume when you're ready" | primary "Resume" · hold |
| Signal — reconnecting | bluetooth-off, warn | "Bike disconnected" | "Reconnecting… attempt {n} · next try in {s} s" | `.btn--xl` "Reconnect now" · hold |
| Signal — asleep (last pedalling ≥ 210 s before the drop) | moon, warn | "Bike asleep" | "Pedal or press M on the console — we'll reconnect on our own." | `.btn--xl` "Reconnect now" · hold |
| Signal — failing ≥ 60 s | bluetooth-off, danger (`.pause__ic--danger`: danger-soft tile, danger icon) | "Still can't reach the bike" | "Check that Bluetooth is on. Pedal or press M to wake the bike, then tap Reconnect." | primary "Reconnect now" · hold |
| Signal — Bluetooth off (the last reconnect error was `bt-off`, CONTRACT_CHANGES §2.1) | bluetooth-off, danger | "Bluetooth is off" | "Turn Bluetooth on — we'll reconnect on our own." | `.btn--xl` "Reconnect now" · hold |
| Signal — no device (after reload / crash recovery, no `BluetoothDevice` held) | bluetooth, warn | "Connect your bike to continue" | "Pedal or press M to wake it, then tap Connect bike." | primary "Connect bike" (chooser) · hold |

- Signal variants add `.pause__safe` "Your ride is safe — {moving} recorded." and hide Resume. The variant is chosen
  from `bike.state` first (not connected → signal; within the signal family: no device → Bluetooth off → failing ≥ 60 s
  → asleep → reconnecting, first match), then `pauseReason` (manual → Manual, else Auto). When `getDevices()` exists
  (a Chrome flag today) the app first tries a silent `reconnectKnown()` and shows the reconnecting variant; only if
  that fails does "Connect your bike to continue" appear.
- Auto variant while the bike is connected but silent for ≥ 10 s (console stopped notifying): the line reads "No data
  from the bike — pedal or press M to wake it." instead of "Start pedalling to resume".
- `.pause__timer`: time since `pausedAt` ("0:42"), caption "PAUSED".
- `.sofar` (3 × 2): Time (moving) · Distance · Calories / Avg power (est.; no power → Avg cadence) · Avg heart rate
  (none → Avg level) · third cell by goal: zone ride "On target", time/distance/kcal goal "To go", free ride "Avg
  cadence" (or "Avg speed" if cell 4 already shows cadence).
- `.goalbar`: "30 min · Tempo" left, "23:41 / 30:00" right, gradient fill `--p`.
- `.pause__level`: "Knob level" + compact stepper (manual knob) — riders often turn the knob while stopped.
- `.pause__nudge` (manual pause and pedalling ≥ 10 rpm for 3 s): "You're pedalling — tap Resume to record." Resume
  pulses twice (none under RM) and a soft beep plays once per pause.
- `.pause__still` (paused ≥ 10 min): "Still riding?" · `.btn.btn--sm` "Keep paused" (hides it for 10 min) ·
  `.btn.btn--sm` "Finish and save" (one tap — the only one-tap finish, allowed because the app asked and the 5-minute
  Resume ride undoes it; it saves, so it is not styled as destructive). At 60 min paused the ride finishes and saves
  itself (§7.5).
- `.pause__hint` (auto / manual, after 120 s paused, real bike): "Your bike sleeps after 4 minutes without pedalling —
  pedal or press M to wake it."
- Bike reconnects → toast "Bike reconnected"; the sheet switches to the Auto or Manual variant; Auto resumes on
  pedalling.
- Landscape: the sheet is a side sheet; the left column (time, distance) stays visible. At `max-height: 520px` the
  knob level row comes before the so-far grid. Short windows (§3.14): a bottom sheet with the knob level row first
  and Resume beside Hold to finish.

**Target-zone ride** (goal type `zone`)
- `.zbar__seg.is-target` bracket on the target zone; trend shows the target band.
- Hero foot left `.on-target`: `--in` "On target · 14:52" (cumulative) · `--above` "Ease off · 12 W over" · `--below`
  "Push · 9 W to go" (n = distance from the band edge using 3-s power). State hysteresis §7.12.
- Cadence `.tgt-chip`: the cadence range for the **current** level (`--met` with check when cadence is inside;
  ▲ when below, ▼ when above). Hidden when the range at the current level is not feasible (§7.12: outside 50–110 rpm
  or narrower than 3 rpm) — the level chip then says which way to turn.
- Level `.tgt-chip`: "target 9" with check (`--met`) when the current level equals the suggested level, else
  "turn to 9" with ▲ / ▼.
- Zone 1 (band 0 – < 55 % FTP) never shows "Push"; only "On target" and "Ease off".
- Header sub "6:19 left · Tempo"; ring = moving time ÷ duration.

**Goal reached** (any goal): ring becomes `.ring--done` (check replaces the %); sub "+2:14 · 30 min done" /
"+0.4 km · 10 km done" / "+12 kcal · 300 kcal done"; one cue (§8); the ride never stops by itself. Landscape keeps
the clock in the ring: a check badge sits on the ring's edge (`.ring--met`) and the sub reads "+2:14 · done"
(`rhead.landDone`); the ring's accessible name is "{pct}% · " + the portrait sub-line in both orientations.

**Weekly goal crossed during the ride** (goal not met at the start): cue toast "That's your weekly goal — 150
minutes!" and the free-ride ring turns `.ring--done`.

**Touch lock** (`data-lock="on"`, §7.10): `.rc` and the bike / HR chips render disabled (opacity .4 — inactive
controls); the numbers keep full contrast; the ⋯ chip becomes
`.chip-ic--lock`; taps anywhere on the ride (except the lock chip) are swallowed and show the toast "Locked — hold the
lock for 1 second" (max once per 3 s) with a 30 ms vibration; page swipes and vertical scrolling still work.
Auto-pause / resume keep working. The lock is suspended while the ride is paused and re-engages on resume.

**Stale and missing data**
- Bike silent > 3 s: bike values read 0 (contract), bike-chip dot warn. Silent ≥ 10 s while GATT is still connected:
  the `.ride__banner` switches to the no-data banner "No data from the bike — pedal or press M to wake it." (same
  slot, `i-warning`, the pause timer stays; auto-pause has already stopped the clock); after 10 s paused the sheet's
  Auto variant carries the same line. With auto-pause off the banner shows over a running clock.
- Heart rate silent > 5 s (grips: at once when the console says they were let go, §7.22): HR tile `.is-missing` with
  foot "Hold the grips" (grips; "Measuring…" — at once — while the console counts up after the hands take the grips,
  §7.22; "No reading from the grips — try a strap" after 120 s of riding without any reading) or "Reconnecting strap…" (strap lost; the bike's grip HR is used
  meanwhile if it sends one; toast "Heart-rate strap lost — reconnecting" once; never pauses the ride; "Heart-rate
  strap back" toast when it returns). Heart-rate values of 0 or outside 30–240 bpm count as "no reading" (the TEB6
  family sends 0 while the grips are not held).
- Page was hidden: on return, if a data gap ≥ 10 s exists, toast "No data for {gap} while the screen was off."

**Saving**: the completed hold shows "Saving…" with a spinner (normally < 300 ms) → §5.3.

#### 5.2.9 Ride sheets
- **⋯ Ride menu** (`.sheet--menu`, title "Ride"; opened from the ⋯ chip while riding and from `.pause__more` while
  paused), `.list-row`s: "Lock screen" (riding only) · "Change goal" (paused
  only) · "Heart-rate strap" · "Scenic video" (1.5, `video.title`: the video sheet of §5.1.6 — another video, its
  speed, or No video; §7.34) · "Sounds" (switch) · "Spoken updates" (switch) · "Full screen" (switch; the tap itself
  calls `requestFullscreen()`, and the choice is remembered in `display.fullscreen` — §7.11) · "Floating numbers
  (experimental)" (1.5, §7.33: its line `float.sub`; "Stop floating numbers", `float.stop`, while the window is up;
  disabled with `float.na` where the browser can't) · "Help & diagnostics" (→ `#/diagnostics`) · "Discard ride"
  (paused only, `--danger`). Row icons: `i-lock`, `i-target`, `i-heart`, `i-play-circle`, `i-volume`, `i-voice`,
  `i-fullscreen`, `i-external`, `i-diagnostics`, `i-trash`.
- **Connection sheet** (tap the bike chip, real bike): title = bike name; rows "Status — Connected / Reconnecting
  (attempt 3)", "Last data — 0.4 s ago", "Battery — 80 %" (when known), "Power — estimated from cadence × knob level"
  (or "from the bike"); actions "Reconnect now" (when not connected), `.btn--text` "Bike not listed?",
  `.btn--text` "Diagnostics".
- **Demo bike sheet** (tap the bike chip in demo): "Cadence" range slider 0–120 rpm (default 85) · switch "Hold the
  grips" · `.btn` "Stop pedalling" (Resume then lets the demo rider pedal again) · `.btn` "Drop the connection"
  (simulates an 8 s disconnect) · `.btn--text` "Leave demo" (only when no ride is active).
- **Heart-rate strap**: same sheet as on home.
- **Knob picker** (tap the level number anywhere): title "Knob level", sub "now 8", lead "Turn the knob on your bike,
  then tap the same number." `.knob` grid 1–N; one tap selects, closes, 10 ms vibration, toast "Level 9";
  `.knob__note` "Your bike doesn't measure power. Momentum estimates it from your cadence and this level — great for
  comparing your own rides." On controllable bikes: title "Resistance", the tap sends `setResistance`.
- **Explain sheet** (long-press any number, §7.8).

#### 5.2.10 Workout panel (1.3, guided workouts, §7.24)
A ride whose goal is a workout shows `.wo` (js/ui/workout-panel.js) in a row of its own in the ride frame: under the
ride header and the short-stop / no-data banner, above the pages — so it is there on every page (Main, All numbers,
Graph, Laps) and the step's countdown stays in view while swiping. `.ride--workout` (portrait): rows `var(--rhead-h)
auto auto minmax(0, 1fr) var(--pager-h) calc(var(--rc-h) + inset)`, areas "goal time chips" "banner banner banner" "wo
wo wo" "pages pages pages" "pager pager pager" "rc rc rc". The pages lose `--wo-h` + 8 px and the Main page adapts to
the height left as it does under a banner (§5.2.1 rows, §3.14): the ride controls never leave the screen (390 × 844:
hero 265 px, medium tiles 141, small tiles 97, the trend one swipe away on Graph).
- **Full panel** (`--wo-h` 142 px; windows 700 px tall or more):
```
┌───────────────────────────────────────────────── 358 ┐
│ WORK · 3 OF 15                                [♪]   │ .wo__step · .wo__beat (44 px .chip-ic)
│ Knob 12   [✓ 60–70 rpm]                      1:24   │ .wo__knob (34 px) · .wo__cad · .wo__time (34 px)
│ ▂▂▃▅▃▂▂▃▅█▅▃▂▂▂▃▅▃▂▂▁▁▁▁  (the steps, 14 px)          │ .wo__bar of .wo__seg
│ Next: Rest · knob 7 · 85–95 rpm                     │ .wo__next
└──────────────────────────────────────────────────────┘
```
- **Compact panel** (`--wo-h` 78 px; windows under 700 px tall — a 360 × 640 phone, split screen, the pop-up view —
  and the landscape cockpit): knob, cadence chip, countdown (24 px) and the beat switch (40 px, 48 px hit area) on a
  40 px row; the step and what's next on one 16 px line (the next step shortens with an ellipsis); an 8 px bar.
- **Narrow phones** (under 400 px wide, e.g. 360 × 800): column gaps 8 px (6 px in the compact panel) and a tighter
  cadence chip (gap 4, padding 0 8 0 6), so Tabata's "105–115 rpm" stays whole beside "Knob 11 / now 10" and "0:18".
  The knob and the countdown never shrink: should the row still be short of room (Number size L, a ten-minute
  countdown and a three-digit cadence range on a 360 px phone), only the chip's text ends in an ellipsis, so nothing
  ever covers the knob target.
- **Landscape cockpit:** the panel heads the right column (areas "chips wo" "goal pages" "dist pages" "rc pages" "rc
  pager"; the chips row grows to the panel's height and the ring shrinks to about 112 px); the trend leaves the hero
  (Graph has it); the two rows of tiles are about 115 px tall, so the medium level tile puts − / + side by side under its
  number (48 px tall, as in a short window) and an extra tile foot ("78% max", "239 kJ") gives way, while a missing
  heart rate's reason takes the dashes' place.
- **Content** (copy §9.15): the step `wo.step` "Work · 3 of 15"; the knob target "Knob 12" — the step's resolved level
  ("Any knob" when the step leaves it to you), with "now 11" (`knob.now`) under the word Knob, beside the number, after
  a manual −/+ (so the knob gets no wider; the rider's choice holds until the next step, §7.24); the cadence target as
  the zone ride's cadence chip (§5.2.8): "60–70 rpm" with `i-check` and `.tgt-chip--met` on target, `i-arrow-up` too
  slow, `i-arrow-down` too fast (the hysteresis of §7.24), no icon while paused, "Any cadence" without a target; the
  step's countdown on moving time (m:ss; "1:00:00" smaller); "Next: Rest · knob 7 · 85–95 rpm" (parts the next step
  lacks left out; "Last step" on the last); the profile bar — one segment per step, as wide as its time and as tall as
  its knob level (the workout's lowest level 35 %, its highest 100 %, a step without a level 60 %), steps done filled
  in `--c-brand`, the steps to come empty boxes with a `--c-outline` border, the current one ringed in `--c-text-1` and
  filling up in brand (3.14: filled against empty, so it reads with every accent — a lime fill against the grey of the
  steps to come was 1.2:1; the border ≥ 3:1, the ring ≥ 7:1, the fill ≥ 3:1 on surface-1 in both themes, §2.3); the
  pedalling-beat switch (§7.24).
- **Done:** a check in `--c-ok`, "Workout done" and "Keep pedalling or finish when you're ready.", the whole bar filled;
  the step, knob, cadence, countdown and beat switch go. The panel keeps its height, so nothing moves.
- **States:** a short stop freezes its numerals to text-2 like the dashboard; behind the paused sheet it is dimmed with
  the pages; while the screen is locked its beat switch renders disabled and taps are swallowed like the rest (§7.10).
- **Toasts and the interval alert** sit under the panel (§3.10): `--rhead-h` + `--wo-h` + 16 px (+ 56 px under the
  short-stop banner); landscape 14 px + `--wo-h` + 8 px.
- **Not twice:** the header keeps the goal — the ring in % of the workout, "18:20 left · Pyramid" (§5.2.1) — and the panel
  the step; the bar adds the workout's shape and where you are in it.
- **Accessibility:** `.wo` is a `role="group"` named `wo.sr.panel` ("Work · 3 of 15. Knob 12. Cadence 60 to 70 rpm, too
  slow. 1:24 left. Next: Rest · knob 7 · 85–95 rpm."), refreshed at most every 5 s like the tiles; its numerals are
  `aria-hidden`; a step start is announced in `#sr-live` with its spoken line, the end with "Workout done" (§7.24); the
  beat switch is a `<button aria-pressed>` named "Pedalling beat"; focus order: header chips → beat switch → pages.

#### 5.2.11 Video page (1.5 scenic video rides, §7.34, ARCHITECTURE §10 D30)
While the ride has a video (`scenic.videoId`, chosen on Ride home or in the ride menu) the live ride has a fifth swipe
page, **before Main**: `.ride__page.scenic` (`data-page="video"`, pager dot `video.page` "Video"), and the ride starts on
it. **Why a page of its own** rather than a strip on the Main page: in landscape — the phone on the console — the
cockpit's left column already shows the clock in the goal ring, the distance, Pause and Lap, so the video can take the
whole right area (476 × 268 px at 844 × 390, against the 280 px of the big number's cell); in portrait it takes the full
width with the ride's key numbers right under it; and the Main page — its six slots, the rider's custom layout, the
short-window rules of §3.14, the landscape cells — stays exactly as it is, one swipe away. Pause, Lap, Hold to finish
(on the paused sheet) and the ⋯ menu stay where they always are.
```
Portrait 390 × 844                                    Landscape 844 × 390 (cockpit)
┌ (0%) 0:09                 [bike•] [♥•] [⋯] ┐      ┌ [bike•][♥•]   [⋯] ┌──────────────────────────────┐ ┐
│ ┌─────────────────────────────────────────┐ │      │   ╭──────────╮     │                              │ │
│ │          YouTube · 358 × 202            │ │      │  │   0:08    │    │      YouTube · 476 × 268     │ │
│ └─────────────────────────────────────────┘ │      │  │ 0% · week │    │                              │ │
│ ▶ Playing at 1.25×                 [Sound]  │ bar  │   ╰──────────╯     └──────────────────────────────┘ │
│ ┌ POWER est. ──────┐ ┌ CADENCE ────────┐    │      │     0.04 km         ▶ Playing at 1.25×    [Sound] │
│ │ 294 W            │ │ 120 rpm  avg 75 │    │ tiles│ [   ❚❚ Pause   ]                                  │
│ ┌ BPM ─────────────┐ ┌ KM ─────────────┐    │ 2 × 2│ [ ⚑ Lap 1      ]          ━ • • • •            │
│ │ --  Hold the grips│ │ 0.0             │    │      └────────────────────────────────────────────────────┘
│              ━ • • • •                      │
│ [ ⚑ LAP ]   [        ❚❚  Pause         ]    │
└─────────────────────────────────────────────┘
```
- **Screen** (`.scenic__screen`): 16:9, as wide as the page unless the page is too short for that above the bar (then
  as tall as it allows, centred), and never under the 200 × 200 px viewport YouTube requires of an embedded player (202
  px with the border; a narrower video is letterboxed inside it). It holds the YouTube player (`.scenic__frame`, the
  API's iframe from youtube-nocookie.com) or — never both — a message (`.scenic__msg`: icon, title, body, buttons): the
  problems of §7.34, and at the end `video.ended` with `video.again` and `video.choose`; before the player exists, just
  the icon. Nothing is drawn over a playing video: while the Video page shows, the ride runs and no sheet is open,
  toasts and the interval alert (§3.10, §7.19) sit at the bottom, above the pager (over the tiles or the bar).
- **Bar** (`.scenic__bar`, 48 px, as wide as the screen): the status line (`.scenic__status`, 14 px text-2; `i-play-circle`
  while it plays, else `i-pause`; no icon or text during a problem, which the screen explains) and the Sound chip
  (`.chip.scenic__sound`: `i-volume` + `video.sound`, named `video.soundAria`, `aria-pressed` = the video's own sound on;
  off at every ride start).
- **Tiles** (`.scenic__hud`, the rest of the page's height): the first four metrics of the ride's Main-page slots in slot
  order (hero, b1, b2, s1, s2, s3; the knob level left out — its − / + stay on Main, the paused sheet and the home card;
  no repeats). TEB6 automatic: power, cadence, heart rate, distance. They are medium tiles (`.tile--big`) made and
  updated by the live view exactly like Main's — est. tags, the missing heart-rate reason, stale styling, the fit rule,
  long-press explanations, accessible names — in two rows of two; under 150 px of room one row of two, under 70 px none
  (Main has them all); a tile narrower than 140 px drops its "avg 82".
- **Windows** (container queries on the page; no layout media query): 390 × 844 → screen 358 × 202, tiles 174 × 197 ·
  360 × 640 → 328 × 202 (letterboxed), tiles 159 × 95 · 412 × 915 → 380 × 214, tiles 185 × 227 · 844 × 390 → 476 × 268, no
  tiles · 412 × 430 → 380 × 214, no tiles · 360 × 400 → 328 × 202 · 455 × 412 → 388 × 218 · 640 × 360 → 353 × 202 with
  the bar and four 118 × 78 tiles beside it · 600 × 412 → 329 × 202 beside four 109 × 104 tiles · desktop (the 520 px
  column) → 488 × 275, tiles 239 × 139. A page with room for the player but not for the bar under it (a split window
  under the short-stop banner, 202–259 px) shows the player alone; a page under 202 px (the 360 × 320 pop-up view) has
  no screen: the status line says `video.small`, the video waits, and one row of two tiles shows.
- **Touch:** the player is YouTube's own (an ad's Skip button works); a swipe that starts on it stays in the player, so
  the pages swipe from the bar, the tiles, the margins or the pager dots. While the screen is locked (§7.10) the player
  takes no touch either, and taps on the bar are swallowed as everywhere on the ride.
- The paused sheet dims the page like the others (`.is-dim`); the short-stop banner pushes it down (portrait) or lies
  over its top edge (landscape) as on every page.

### 5.3 Finish flow
1. **Finish lives only on the paused sheet** as "Hold to finish" (1200 ms) — plus the one-tap "Finish and save" of
   the "Still riding?" card after 10 min paused (§5.2.8). Completing the hold: 40 ms vibration, label "Saving…" with
   a spinner; the "Ride saved" sound (§8) plays when the save has succeeded, never before.
2. A plain tap / keyboard / TalkBack activation opens the dialog "Finish this ride?" — body "{moving} · {distance}
   will be saved. Tip: press and hold to finish straight away." — buttons `.btn` "Keep riding" (focus) and
   `.btn--primary` "Finish and save".
3. **Short ride** (moving time < 60 s **or** distance < 200 m): dialog "That was a short one ({moving}). Save it
   anyway?" — `.btn--danger` "Discard" and `.btn` "Save" (focus, the safe action). Discard → home + toast "Ride
   discarded" with Undo (10 s).
4. **Save**: `recorder.finish()` → compute achievements → `db.rides.put` + `db.streams.put` → `kv 'lastFinished'`
   (snapshot, kept 5 min) → clear `kv 'activeRide'` → route `#/ride/<id>?new=1`. After the first saved ride ever:
   `navigator.storage.persist()` and toast "Rides are stored on this phone. Back them up in Settings › Backup & data."
5. **Save error** (quota or IndexedDB failure): dialog "We couldn't save this ride" — "Your phone's storage is full.
   Free some space, then try again. The ride is safe until then." — `.btn` "Export as file" (TCX download) and
   `.btn--primary` "Try again". The recovery snapshot is kept until a save succeeds.
6. **Resume ride (5-minute escape hatch)**: while `now − finishedAt < 300 s`, the summary shows the sticky
   `.resume-link` "Ended too soon? **Resume ride** · 4:51" (countdown). Tap → `ctx.resumeLastRide()`: the saved ride
   and its streams are deleted, the recorder is restored **paused (manual)**, route `#/ride` (live), toast "Ride
   resumed — tap Resume when you're ready." Works for demo rides (the demo bike is restarted if needed) and after a
   reload (a real bike may need reconnecting: the signal variant handles it). Disappears silently after 5 min or once
   another ride starts.
7. **Discard during a ride** (⋯ › Discard ride, paused only): dialog "Discard this ride?" — "{moving} of riding will
   be deleted." — `.btn` "Keep ride" (focus) and `.btn--danger` "Discard". Then home + toast "Ride discarded" with
   "Undo" (10 s, restores the snapshot paused-manual and returns to live).
8. After finishing or discarding, **auto-start is locked out** until the rider stops pedalling for 10 s or taps
   Start ride (§7.2).

### 5.4 Post-ride summary (`#/ride/<id>?new=1`) and ride detail (`#/ride/<id>`)

#### 5.4.1 Celebration rule (summary only) — exactly one header, first match wins

| Priority | Condition (non-demo rides only) | Medal icon | Overline | Headline | Sub |
|---|---|---|---|---|---|
| 1 PR | any personal best (below) strictly greater than the previous best; needs ≥ 1 earlier non-demo ride that covered the same window | trophy | "NEW PERSONAL BEST" | "20-min power · 196 W" (+ `.tag--est`) | "+9 W on your best" |
| 2 Goal | the ride goal was reached (time / distance / kcal, or the zone ride's duration) | target | "GOAL COMPLETE" | "30 min · Tempo" / "30 minutes" / "10 km" / "300 kcal" | zone: "21:40 on target"; others: "+2:14 over" |
| 3 Weekly goal | this ride took the week from below to at/above the weekly goal | ring | "WEEKLY GOAL" | "150 of 150 minutes" | "Done with {n} days to spare" (n = days after today; 1 → "Done with 1 day to spare"; 0 → "Done on the last day of the week") |
| 3b Challenge (1.4, §7.29) | this ride took the active minutes (4.0.2) of the month it started in past one or more levels of the monthly challenge (the highest one shows) | clock | "DECEMBER CHALLENGE" (`cel.chal.over`) | "Silver reached" | "152 min so far · 48 min to gold" (after gold: "205 min so far · all three medals") |
| 4 Streak | a milestone reached today: 3, 7, 14, 21, 30, 50, 100 days, or 2, 4, 8, 12, 26, 52 goal weeks | flame | "STREAK" | "7 days in a row" / "4 weeks in a row" | "Best: 9 days" / "Best: 11 weeks" |
| 5 Plain | anything else, and every demo ride | none (`.celebrate--plain`) | — | the insight title ("Nice ride.", §9.7) | ride name + date |

- Personal bests compared, in header priority order: best 60-min, 20-min and 5-min power, longest ride (moving time),
  farthest ride, best 1-min and 5-s power — the header shows the first one that is a PR; all PRs appear in the
  achievements strip.
- PR / goal / weekly / streak headers get the medal (84 px gradient disc, on-brand icon, 8 px brand-soft halo) and
  static `.confetti` (≤ 16 small gradient / zone-coloured pieces kept clear of the text; the medal scales in once,
  320 ms; nothing moves under reduced motion). Plain headers get neither. The challenge header (1.4) gets the same
  medal (`i-clock`) and confetti; it is worked out from the history, not stored on the ride (§7.29).
- Demo rides: plain header "Demo ride." with the line "Demo rides aren't counted in your progress."
- **Badge (1.4, §7.30)**, between Streak and Plain: a non-demo ride with no PR, goal, weekly-goal or streak header
  that earned a badge (worked out from the history when the summary opens) gets the medal with `i-medal`, the
  overline "NEW BADGE" (`badge.cel.over`), the badge as headline ("50 rides"; with badges in several groups the first
  group in page order, with several in one group the biggest) and the sub "Next: 100 rides" (`badge.cel.next`) or "The
  last badge in this group" (`badge.cel.last`), with the confetti and the medal's scale-in of the other headers. The
  insight card then shows its title (§5.4.2 item 5: the header is no longer Plain).
- **2.0** (PLAN §3.10, §4.8): a ride's bests, its "first ride" insight ("Good start.") and its best-efforts ranks compare
  rides only — a workout before it changes none of them; its weekly-goal header and week line count what the week card
  counts (rides' moving time and workouts' work time). `#/ride/<id>` of any other kind of record — a strength workout,
  a newer app's kind — is the strength summary or detail (§5.17), with its own header table; until the record is read
  the top bar shows no title. "Apply to earlier rides" (§7.13) rewrites rides only.

#### 5.4.2 Summary order (portrait; landscape uses the same single column, max 640 px)
1. `.topbar`: ✕ (→ `#/ride`) · "Ride saved" with a 16 px `i-check` in `--c-ok` · share `.icon-btn` (`i-share`) →
   export sheet ("Share picture" — 1.4, the ride as a picture, §7.32 —, "Export TCX (Strava, Garmin)", "Export CSV",
   "Copy summary text"; files via Web Share when available, else download).
2. `.celebrate`: medal · overline · headline · `.celebrate__sub` = ride name + "Wed 25 Nov, 18:12" + rename
   `.icon-btn` (pencil → sheet with an `.input`, max 40 characters). Auto-finished rides add `.banner--info` "Saved
   after 60 minutes paused."
3. `.big3`: Time (moving) · Distance · Calories (labels `sum.big3.*`, units in the label: "TIME", "KM", "KCAL").
   Fallbacks: no distance → Avg power; no power either → Avg heart rate. Caption under it (13 px text-2, centred):
   "Elapsed 41:12 · paused 2:05" (omitted when nothing was paused).
   3b. **Workout card** (1.3, workout rides only, §7.24; also on the ride detail): `.wo-sum` titled "Workout" — the line
   "Pyramid · completed" (`i-check` in `--c-ok`) or "Pyramid · stopped at step 9 of 15" (`i-workout`; the step the ride
   ended in, from its moving time), the workout's profile bar (§5.2.10) with the steps ridden filled and the last one
   filled as far as it got, and "21:30 of 32:00". A completed workout is also the goal of the celebration: "GOAL
   COMPLETE · Pyramid · +2:14 over" (§5.4.1; `goalText()` names the workout). The ride is named after the workout,
   so History lists it as "Pyramid".
4. `.ach` strip (only when ≥ 1 achievement), one `.ach__card` per achievement, in celebration priority order:

| Type | Icon | `.ach__k` | `.ach__v` | `.ach__d` |
|---|---|---|---|---|
| PR (each) | `i-trophy` | record name ("20-min power", "Longest ride") | "196 W" + est. / "32:10" / "15.42 km" | "+9 W on your best" / "+2:05 on your best" / "+1.20 km on your best" |
| Goal | `i-target` | "Goal complete" | "30 min · Tempo" / "30 minutes" / "10 km" / "300 kcal" | zone: "21:40 in Zone 3"; others: "+2:14 over" |
| Weekly goal | `i-ring` | "This week" | "150 of 150 min" | "Weekly goal done" |
| Challenge (1.4, §7.29; 4.0.2: on every activity's page) | `i-clock` | "December challenge" | "Silver" (the highest level reached, `chal.level.*`) | "152 min so far" |
| Streak | `i-flame` | "Streak" | "7 days" / "4 weeks" | "Best: 9 days" / "Best: 11 weeks" |
| Badge (1.4, §7.30; one per group the ride earned in, after the stored achievements; also in the ride detail) | `i-medal` | "Badge earned" | "50 rides" (with several in one group, the biggest) | "Next: 100 rides" (none once a later ride has earned it) / "The last badge in this group" |
5. `.insight` card: title (§9.7; omitted when the header is Plain) + effort sentence + week line.
6. "How did it feel?" `.rpe`: five chips Easy · Moderate · Hard · Very hard · All out (RPE 2 / 4 / 6 / 8 / 10),
   one tap saves immediately (`rides.update`), tap again to clear; caption under: the selected word.
7. `.ftp-suggest` (when §7.13 conditions hold; example rider with FTP 175 W): "Your best 20 minutes today: 196 W.
   That suggests an FTP of 186 W (now 175 W)." · `.btn.btn--sm` "Use 186 W" · `.btn--text` "Not now" (the summary's
   one primary action is Done; on Progress the same card uses `.btn--primary.btn--sm`).
8. One-time nudge card (the setup skipped and weight/age never set): "Add your weight and age so calories and heart
   zones fit you." · `.btn.btn--sm` "Add" (→ Settings › Profile, `#/settings?section=profile`) · `.btn--text` "Later".
9. **Power** card (title "Power" + `.tag--est`): `.stats4` row 1 Avg · Weighted (NP) · Max · Intensity (IF); row 2
   Training load (TSS) · Variability (VI) · Work (kJ) · W/kg (avg). `.dq` line ("Power estimated from your cadence ×
   knob level · calibration 100 %"). Without power: card replaced by one line "This bike doesn't give us power, so
   these numbers aren't available."
10. **Ride chart** card (title "Power · heart rate · cadence"): lanes chart §10.3 with lap shading; toggles HR /
    Cadence / Level; touch-scrub readout.
11. **Zones** card: `.seg` "Power | Heart rate"; `.zone-bars` "Z3 Tempo — comfortably hard · 11:30 · 36 %"
    (largest-remainder percentages). Without FTP: "Set your FTP to see effort zones." + "Set FTP"; HR tab hidden
    without heart rate.
12. **Heart rate** card (only with ≥ 60 s of heart-rate data): Avg · Max · % of max (avg) · Efficiency (EF) · HR
    drift (Pw:HR, rides ≥ 20 min with ≥ 80 % HR coverage) · `.dq` "From the grips — 62 % of the ride had a reading" /
    "From your strap".
13. **Cadence, speed & level** card: Avg cadence · Max cadence · Revolutions · Avg speed · Max speed (+ est. when
    virtual) · Avg level · Max level; "Time per level" mini bars (one row per used level: "Level 8 · 14:20").
14. **Best efforts** table: 5 s · 1 min · 5 min · 20 min · 60 min (only windows the ride covered): W (est.) · W/kg ·
    rank chip (`.badge--pr` "PR", "2nd", "3rd" vs all earlier non-demo rides) · delta vs the all-time best.
15. **Laps** table (≥ 2 laps): # · Time · km · Avg W · NP · rpm · bpm · Δ W vs the previous lap (neutral).
16. **Power curve** card (+ est.): this ride vs all-time best (§10.6).
17. **Notes**: `.notes` textarea, saved on blur.
18. **About this data**: `.dq` lines for power, heart rate, speed, calories sources; profile snapshot "FTP 175 W ·
    78 kg · max HR 182 (from age)"; device "Toputure TEB6 · FTMS".
19. Footer actions: "Export TCX" · "Export CSV" · `.btn--danger` "Delete ride" (confirm "Delete this ride? You can
    undo for 10 seconds." → toast "Ride deleted" Undo).
- `.sticky-cta` (always visible): `.resume-link` (5-minute window only) + primary "Done" (→ `#/ride`).

- 1.4 (§7.28): a ride that raced its past self shows the `.race-result` card right after the `.big3` (item 3) — the
  headline `race.result.*` ("You beat your past self by 0:42") over what was raced (`race.result.best` / `.ride`);
  long-press explains it (§9.6 `race`). The ride detail shows it in the same place.

#### 5.4.3 Ride detail (`#/ride/<id>`)
Same sections 3–19 without the celebration, the FTP nudge, the one-time nudge and the sticky bar. Header: `.topbar`
back · ride name · ⋯ (Rename · Share picture (1.4, §7.32) · Export TCX · Export CSV · Recalculate with current
settings · Delete ride). Below the top bar: date and time span ("Wed 25 Nov · 18:12–18:47"), device, badges (PR, GOAL,
DEMO) and `.tag--est` when power was estimated. 1.4 (§7.28): the ⋯ menu adds "Race this ride" (`race.this`, `i-flag`)
before Delete ride, for a ride that can be a ghost (not a demo ride, with a distance): the next ride races it, toast
`race.set`. "Recalculate with current settings" re-estimates power (cadence × level, current calibration) and
re-computes zones / load with the current FTP, weight and max HR after a confirm ("This updates this ride's power,
zones and training load.").

### 5.5 History (`#/history`)
Portrait (`.page`; head "History" + ⋯ → "Back up everything" (2.0; 1.x "Back up all rides") · "Restore a backup"):
1. **Month card** (`.month`): title "November 2026" + `‹ ›` (`.icon-btn`s; › disabled on the current month) ·
   `.month__stats`, four `.stat` cells (non-demo): "17" RIDES · "11 h 15 min" TIME · "317" KM (MI) · "6480" KCAL
   (labels `hist.month.*`) · `.month__trend` `i-arrow-up` "18% vs October" (moving minutes; neutral text-2; down
   arrow when lower; hidden when the previous month has 0) · `.cal` grid Monday-first (6 rows ×
   7): ridden days `.has-ride`, demo-only days `.has-demo`, today `.is-today`. Tapping a ridden day scrolls the list to
   that day's ride and highlights it for 1 s (several rides that day → a sheet listing them).
2. **Week groups** (ISO weeks, newest first, `.wk` header sticky under the page head):
   - `.wk__title` "This week" / "Last week" (with `.wk__range` "23–29 Nov" after it) or, for older weeks, just the
     range "16–22 Nov"; `.badge--goal` "GOAL" when the weekly goal was met.
   - `.wk__totals` "3 rides · 1 h 38 min · 32.5 km".
   - `.wkbars`: 7 day bars, height = minutes that day ÷ max(60, the week's highest day); day letters M–S.
   - `.wk__goal`: 4 px bar, gradient fill = week minutes ÷ weekly goal (capped at 100 %).
3. **Ride rows** (`.ride-row`, ≥ 76 px, a `.card`): date block (`.ride-row__dow` "WED", `.ride-row__dom` "25") ·
   name + badges (PR, GOAL, DEMO) · meta "18:12 · 32:10 · 15.42 km" (on rows 340 px wide or less it wraps instead
   of cutting off the distance) · KPI right: "171 W" + `.tag--est` (no power: "142 bpm"; neither: "84 rpm") over
   "329 kcal" · bottom `.zmix` from `summary.powerZoneSecs` (else `hrZoneSecs`; neither → no strip).
   - Tap → `#/ride/<id>`. Long-press (500 ms) → sheet: Rename · Export TCX · Export CSV · Delete (confirm + Undo).
   - **No swipe-to-delete.** Months load progressively (infinite scroll by month).
- Demo rides are listed (badge "DEMO") but excluded from month stats, week totals and bars.
- Empty: `.empty` (icon `i-history`) "No rides or workouts yet" (2.0) / "They'll show up here and stay on this phone." ·
  primary "Start a ride" (→ `#/ride`) · ghost "Try a demo ride". Only demo rides: list + note "Demo rides are listed
  but don't count toward your progress."
- Landscape: rail + centred 640 px column.
- Backup: "Back up everything" (2.0) downloads `momentum-backup-YYYY-MM-DD.json`, toast "Backup saved to Downloads."
  "Restore a backup" → file picker → sheet "Restore {n} activities?" with `.seg` "Merge | Replace" (Replace shows the
  danger line "This deletes the rides and workouts on this phone first.") → toast "Restored: 12 added, 3 already here." Invalid
  file → toast "This file isn't a Momentum backup."

**2.0 — workouts beside the rides** (PLAN §4.8, §3.10; H10; copy §9.25). A history of rides only looks exactly as in
1.x. Once it holds another kind:
- **Chips** under the head, `.chips.hist-types`: All · Rides · Workouts (`aria-pressed`; the route keeps the choice as
  `#/history?type=rides|workouts`, so Back from a detail returns to it and a tap on the History tab returns to All). Only
  when the history holds both rides and records of another kind; "Workouts" lists every kind that is not a ride. Under
  a filter the list, the month card and the calendar show that kind; a week's goal bar and its GOAL badge still read
  the whole week.
- **Month card** by filter: All → ACTIVITIES (every counted record; a session once, 2.4) · TIME · KM · KCAL; Rides →
  RIDES · TIME · KM · KCAL (1.x); Workouts → WORKOUTS (counted workouts, ≥ 3 done sets, §7.38) · TIME · REPS · KCAL;
  a history without a ride yet (no chips) shows the Workouts cells. TIME and KCAL are every listed kind's active time
  and calories; the trend compares that active time. A squeezed value wraps at its space ("1 h / 23 min", long labels)
  rather than run into the next cell.
- 4.0.1 (D63): "Rides" is now **Machines** (the rides and the treadmill, rower and cross-trainer sessions; ACTIVITIES once it
  holds one of those; "Bike" while the bike is the only machine), and KM adds up every listed kind — a walk, a run, a
  treadmill too (a month of walks said "0.0") —, as the week headers and Monday's recap (§7.20) do. Those count what
  they add up: a week with a walk, a run or a machine session reads "4 activities · 1 h 42 min · 21.0 km", one of rides
  and strength workouts "2 rides · 1 workout · …" as before.
- **Calendar**: a ride day keeps its gradient disc (`.has-ride`); a day with a workout (or another kind) draws a 6 px
  square under the number (`.has-workout`; in text-1, on-brand inside a ride's disc, the number bold on its own); both →
  both; only demo records → the dashed ring. A day's label counts each kind ("Thu 19 Nov · 1 ride · 1 workout", "1
  activity"). Under the grid, in All only, the legend draws both marks beside their words: "Ride" (the disc) ·
  "Workout" (the square) — shape and word, never colour alone (`aria-hidden`: the day labels say it). Several records
  on a day → the sheet "On Fri 27 Nov" ("Rides on …" when all are rides) with a row per record.
- **Week header**: a week with another kind reads "4 rides · 2 workouts · 2 h 48 min · 49.9 km" (a zero count left
  out; no distance without a ride: "2 workouts · 24 min"); TIME is every kind's active time; the day bars and the goal
  bar are the weekly-goal minutes (rides' moving time, workouts' work time — the ring's).
- **Workout row** (`.ride-row--strength`): the date block · `i-dumbbell` + the name (§5.17) + PR / DEMO (the GOAL of a
  completed workout shows on its detail only, so names keep their room) · "07:00 · 7:50 · 5 exercises" · KPI "156 reps"
  (sets when none counts reps: "13 sets") over "113 kcal"; no zone strip; its accessible name begins "Strength
  workout, ". Another kind: `i-clock`, "Activity", "12:00 · 20:00", its kcal. Tap → `#/ride/<id>` (§5.17); long-press →
  Rename · Delete (TCX and CSV are for rides only: `isRideExport` of export.js); delete and Undo with the workout's words.
- **Restore** also brings the library (D33): Merge adds the file's own workouts, exercises and equipment, Replace takes
  the file's (`restoredLibrary` of db.js, written through the library store before the reload); a file without a library,
  or a library saved by a newer Momentum on either side, leaves the phone's exactly as stored, never written back.

### 5.6 Progress (`#/progress`)
Portrait, top to bottom (`.page`, head "Progress"; all cards ignore demo rides):
1. **FTP suggestion** (`.ftp-suggest`, only when §7.13 holds): "Your best 20 minutes (196 W, Thu 19 Nov) suggests an
   FTP of 186 W. Now: 175 W." (no FTP set: "You haven't set an FTP. Your rides suggest 186 W.") ·
   `.btn--primary.btn--sm` "Use 186 W" · `.btn--text` "Not now" (hides it until a different suggestion appears).
   Never applied automatically.
2. **Weekly goal** (`.goal`): `.ring--132` "98" over "of 150 min" · overline "WEEKLY GOAL · 65%" · big "52 min to go"
   · sub "4 days left · about 13 min a day" · `.btn--ghost.btn--sm` "Edit goal" (stepper sheet 30–1200 min, step 10)
   · `.daystrip`. Met: `.ring--done`, "Goal done — 162 of 150 min". 2.1 (D38, §9.25.1): while the strength-days goal
   shows, `prog.goal.strength.line` "Strength · 1 of 2 days" (met: `prog.goal.strength.done`) under the sub-line,
   before Edit goal; Enter or a long-press on it opens "How workouts count".
   - Right under it (1.4): the **monthly challenge** (`.chal`; rules and layout in §7.29) — "MONTHLY CHALLENGE" ·
     "December: 200 min" · "120 min so far · 5 days left" · the bar with its bronze / silver / gold marks · the legend
     Bronze 100 min · Silver 150 min · Gold 200 min · "Bronze reached · 30 min to silver" · the "Last 6 months" medals.
     It works from the first day (nothing done yet: the starter levels 200 / 400 / 600 min).
3. **Streaks** (`.streaks`, two cards): "4 days · Day streak · Best 9" and "6 weeks · Goal streak · Best 11"
   (`.streak__val` = number + `unit.days` / `unit.weeks`, singular for 1; 0 shows "0 days" and the label "Ride
   today to start one", 2.0: "Ride or work out today to start one" once a workout keeps the streak, §7.38).

   1.4 (§7.30): right after the streaks, the **Badges** card (`.badges-card`, title "Badges", the count on the right:
   "10 of 30 earned", `badge.count`) with one button row that opens the Badges page (§5.6.1): the latest badge on its
   medal — "25 hours" · "Latest badge · Tue 24 Nov" (`badge.card.latest`) — or, before the first badge, the next one
   closest to done on a dashed medal — "Next: 30-minute ride" (`badge.card.next`) · "25 of 30 min in one ride". It works
   from no ride at all ("0 of 30 earned" · "Next: 10 rides" · "0 of 10 rides").
4. **Fitness & form** (`.load`, title "Fitness & form" + `.tag--est` when any load came from estimated power): three
   values Fitness 23 (CTL) · Fatigue 30 (ATL) · Form −7 with `.form-word` (Fresh / Balanced / Building /
   Overreaching, §7.14); 90-day chart (§10.7); note: "**Fitness +2 this week.** Fitness is your training load averaged
   over six weeks, fatigue over one. Form is fitness minus fatigue — slightly negative means you're building." + the
   form advice line. Fewer than 28 days since the first ride: `.placeholder` "Building your baseline — {n} more
   days."
5. **Minutes per week** (`.card`, title "Minutes per week"): 12 weekly bars stacked by power zone with a dashed goal
   line (§10.8); `.chips` "12 weeks | 1 year".
6. **Power curve** (title "Power curve" + est.): all-time vs last 90 days (§10.6); tap a point → readout; tap the
   readout → that ride.
7. **Records** (`.records`, title "Records"; power-based rows carry `.tag--est` when estimated): `.chips` "All time |
   This year | 90 days"; rows: Best 5 s ·
   1 min · 5 min · 20 min · 60 min (W, W/kg, date) · Longest ride · Farthest ride · Most work (kJ) · Highest training
   load · Longest streak. `.badge--new` "NEW" on records set in the last 7 days; tap → ride.
8. **Totals** (`.table--totals`): columns This week · This month · This year · All time; rows Rides · Time ·
   Distance · Calories.
9. **FTP** card (`.ftp`): "FTP 175 W" · "Set by you · 12 Nov" or "Suggested by Momentum · 19 Nov" · "2.33 W/kg" ·
   `.btn--text` "Change" (FTP sheet).
- Fewer than 3 non-demo rides: cards 5–7 render as `.placeholder` with "Ride 3 times to see trends."; cards 2–3 work
  from the first ride; card 4 has its own 28-day rule.
- No power at all in any ride: power curve and power records show `.chart__empty` "Power records need power data."
- Landscape: rail + centred 640 px column.
- 1.4: the **year card** (`.year-card`, §7.31) — "2026 so far · 1240 km · 52 h" and "See your year" (→ `#/year`) —
  sits between the streaks (3) and Fitness & form (4), from the first non-demo ride on.

**2.0 — workouts in Progress** (PLAN §4.8, §3.10; H10; copy §9.25). A history of rides only looks as in 1.x. With
workouts:
- **Weekly goal** (2): the ring counts the weekly minutes (rides' moving time, workouts' work time, §7.38); its
  `.daystrip` draws a small square at the foot of a day with a counted workout (`.has-workout`, in the day's text
  colour), as Ride home's week card does (§5.1.4). **Streaks** (3): both cells' zero line reads "Ride or work out today
  to start one" once a workout keeps the streak.
- **Minutes per week** (5): a bar is the week's weekly-goal minutes — the ring's number for the current week — stacked
  bottom-up: rides' minutes without zone data, rides' minutes per power zone, then the workouts' work minutes as a
  hatched **Strength** segment (45° lines of `--c-strength`; a lighter fill of the same token on the 4 px columns of
  "1 year"). The legend (`.chart__legend`) shows, once a week of the chart holds a workout: "Rides" (a swatch of the
  zone colours) · "Strength" (the hatch). Its readout and aria text count activities then: "Week of 16 Nov · 63 min · 5
  activities · strength 12 min"; "Minutes per week for 12 weeks, all activities, this week 63, strength 12" (§10.8).
  The card opens with 3 records that count toward the weekly minutes, rides or workouts; before, its placeholder says
  "Ride or work out 3 times to see trends." once the history holds a workout.
- **Fitness & form** (4) includes the workouts' load (§7.14). The **power curve** and **Records** (6–7) — bike cards —
  keep the "Ride 3 times" gate, now counting non-demo rides only (1.x counted every non-demo record).
- **Totals** (8) gains the rows Workouts (counted workouts) after Rides and Reps after Distance, and under the table the
  `.dq` line "Time and calories include rides and workouts." — both only once the history holds a non-demo workout.
- **Strength** card, right after Totals (`js/ui/strength-cards.js`, in the slot Progress gives it; nothing, and no room,
  before the first non-demo workout): title "Strength" (`i-dumbbell`); the overline "This week" over three stats —
  WORKOUTS (counted) · SETS · REPS; then record rows: "Last workout" · its date · its name; the overline "Latest bests"
  and up to 3 rows of the newest exercise bests ("Push-up" · "Wed 25 Nov" · "13 reps", `.badge--new` within 7 days).
  Each row opens that workout (§5.17). The per-exercise cards (Strength per week, Strength records) come with 2.5.

#### 5.6.1 Badges (`#/badges`, 1.4; rules §7.30, ARCHITECTURE §10 D26)
A sub-page of Progress, opened from its Badges card. `.topbar`: back `.icon-btn` (`i-arrow-left`, "Back" — the
previous in-app entry, else `#/progress`) · "Badges" (`badge.title`, the page's `h1`) · an empty right cell that keeps
the title centred. The tab bar stays, with Progress current; while a ride is active the router sends `#/badges` to
`#/ride` (§3.2). The body, top to bottom:
1. `.badges-lead`: the count "10 of 30 earned" (`badge.count`) and the line `badge.lead` ("Milestones from your rides
   and workouts, and the next one to aim for. Demo rides don't count.").
2. One `.badges-group` card per group, in page order — Rides · Distance · Time · Streaks · Longest ride
   (`badge.group.*`) — headed by its title and its count ("2 of 7", `badge.group.count`):
   - the badges earned, smallest first, in a three-column grid of `.badges-tile` buttons: the sunset medal with the
     group's icon, the badge ("25 rides") and the date of the ride that earned it ("Fri 6 Nov"); a tap opens that ride
     (`#/ride/<id>`, whose Back returns here, to the same place on the page — within 10 minutes, as History does; the
     visit after that starts at the top again); its accessible name is "25 rides, earned Fri 6 Nov" (`badge.tile`);
   - then the next badge (`.badges-next`): the dashed medal, the overline "Next" (`badge.next`), the badge ("50 rides"),
     a goal bar (`--p` = progress, gradient on surface-3) and the progress line ("37 of 50 rides",
     `badge.progress.*`); or, with every badge of the group earned, the line "You've earned every badge in this
     group." (`badge.allDone`, a `.dq` with `i-check` in `--c-ok`).
- No ride yet, or only demo rides: "0 of 30 earned", and every group shows its first badge as the next one at 0 ("0 of
  10 rides").
- The page redraws when a ride is saved, deleted or updated (a restore, a recalculation) and when the units change.
- 360 × 640 and 390 × 844: three tiles a row (≥ 93 px wide at 360 px; names wrap at spaces, "100-day" / "streak");
  844 × 390: the centred 640 px column beside the rail; short windows (412 × 430, 360 × 400): the same page, scrolling
  (§3.14); wide screens: the centred column.

### 5.7 Settings (`#/settings`)
2.1 (the build plan §5, ARCHITECTURE §10 D39; the rules §7.40, copy §9.10 and §9.26, styles `css/hub.css`): a **hub**
of ten rows (nine until 3.7 added Appearance, §7.66), each opening its **page** at `#/settings?section=<key>`. Every row of 1.5 lives on exactly one page —
the two that moved to the Workouts tab are said on the Goals page — and the 1.x `section` and `open` values stay as
aliases (§7.40).

**The hub** (`#/settings`): `.page__head` "Settings", the update banner (§3.11) at the top of its body while an update
waits, then one `.list` of ten `.hub-row`s (72 px: the page's 24 px icon · its title 16/500 · a 13 px summary line,
which wraps · a chevron), one screen at 390 × 844 (with ten rows since 3.7, the last one's foot slips 5 px under
the tab bar). A row opens its page; Back from a page (its `.topbar` back, the
system Back, or a tap on the Settings tab) returns here, and the page's row takes the focus again, scrolled into sight
when it sits below the fold (412 × 430, landscape).
```
Settings                                                       .page__head (set.title)
[i  Update ready                                  Reload]      the §3.11 banner, only while an update waits
[i-cloud]      Account                                    >    sam@example.com
[i-user]       Profile                                    >    Sam · 78 kg · 45 years
[i-target]     Goals                                      >    150 min a week · 2 strength days
[i-bike]       Bike rides                                 >    FTP 150 W · provisional
[i-dumbbell]   Strength                                   >    Rest 1:00 · 3 bands · 4 dumbbells
[i-globe]      General                                    >    Metric · English
[i-palette]    Appearance                                 >    Dark · Sunset
[i-volume]     Sound, voice & alerts                      >    Sounds on · voice off
[i-bluetooth]  Bike & heart-rate strap                    >    Toputure TEB6 · Not connected
[i-download]   Backup & data                              >    Last backup: Thu 12 Nov
[i-help]       Help & about                               >    2.1.0 · Up to date
```
The summary lines (`set.sum.*`) are each page's most telling values; a backup that is due (the reminder's rule,
§7.20) turns Backup & data's into a warning line (`i-warning` in `--c-warn`, "Backup due · last one 12 Oct"), since
the reminder banner itself sits one level deeper, at the top of that page. The hub loads the records (for the
strength days and the backup due) and the reminder's "Later", and the warning waits for both, so a "Later" given this
week never flashes it; the pages load the records and the storage estimate only when they show them.

**A page** (`#/settings?section=<key>`): `.topbar` with the back `.icon-btn` and the page's title (`set.group.<key>`,
which wraps instead of being cut), then its rows as `.list`s; Sound's alert rows sit under the sub-heading "Interval
alerts", the strap under "Heart-rate strap" (`.list__title`). Value rows open a sheet with the control named below;
switches toggle in place; rows whose control is a `.seg` are `.list-row--stack` (title on top, segments full width
below); a value with no space in it (a 30-character name) wraps inside its row instead of running over the help
line, and Storage's Protect takes a line of its own under the value when a longer language leaves no room for the
title, the value and the action side by side. Every change saves immediately (`ctx.saveSettings`) — no Save buttons.
The Settings tab stays current.

| Group | Row | Control | Range / options | Default | Help text (`.list-row__sub` or sheet text) |
|---|---|---|---|---|---|
| Account | Sign in | the sign-in sheet (§7.67): Google, then a code by email once Supabase sends codes; signed in, the row's title is the email | — | signed out | "Your activities, workouts, health logs and settings on all your devices." Signed in: "Your activities, workouts, health logs and settings sync on every device where you sign in." |
| | Sync | static row, text action "Sync now"; only signed in | — | — | "Syncing…" · "Last synced at {when}" · "Offline: it syncs when you're back online." · "Couldn't sync. It tries again soon." |
| | Sign out | confirm "Sign out on this device?"; only signed in | — | — | "This device keeps its activities." |
| | Delete account | danger confirm "Delete your account?"; only signed in | — | — | "Deletes your account and everything kept in the cloud." |
| Profile | Name | text sheet | 0–30 chars | empty | "Used in the greeting. Optional." |
| | Weight | `.num-stepper` sheet, step 0.5 kg / 1 lb | 30–250 kg | 75 kg | "Used for watts per kg and calories." |
| | Height | `.num-stepper` sheet, step 1 cm / 1 in (2.1: the existing `profile.heightCm` gets a row) | 120–230 cm (48–90 in) | 175 cm | "Used for calories from heart rate." |
| | Age | `.num-stepper` sheet (stores birth year) | 10–100 | not set | "Used to estimate your max heart rate." |
| | Sex | `.seg` | Female · Male · Not set | Not set | "Used for calories, body fat and reference values." |
| | Max heart rate | `.choice` sheet: "From my age (≈ {n} bpm)" / "I know mine" + input | 120–230 bpm | from age | "Sets your heart-rate zones." |
| | Resting heart rate | number sheet | 30–100 bpm or not set | not set | "Only needed for heart-rate-reserve zones." |
| | Heart-rate zones | `.seg` | % of max · Heart-rate reserve (disabled until resting HR is set) | % of max | "Heart-rate reserve uses your resting heart rate too." |
| Goals | Set up my goals | opens the setup (§7.81) with what the app knows already (4.9, D72) | — | — | "All your goals in one go, with your own values filled in. Nothing changes before you save." |
| | Weekly goal | `.num-stepper` sheet, step 10 | 30–1200 min | 150 | "Minutes of rides, walks, runs and machines, plus the time you spend exercising in workouts (rests don't count)." (2.0, 4.0.2; no WHO attribution for mixed minutes, PLAN §4.13) |
| | Strength days a week | `.num-stepper` sheet, 0 reads Off (2.1, D38; `goals.strengthDays`); shown once a strength workout exists, whatever the goal, so Off stays reachable | 0–7 | 2 | "Days with at least 3 sets of strength exercises. WHO advises strength exercises on 2 or more days a week." Value `unit.days` or `common.off` |
| | Workout reminders | sheet "Workout reminders" (§5.7.2) | any of Mon–Sun · a time 00:00–23:59 | Off (no day) · 18:00 | "Your calendar reminds you on the days you choose." Value: `set.goals.reminders.value` (days and time, §7.21) or `set.goals.reminders.off` |
| Bike rides | FTP | sheet: `.choice` "I know my FTP" (+ input 50–600 W) / "Not sure — work it out for me"; shows the latest suggestion with "Use {w} W" | 50–600 W or not set | not set | "The power you could hold for about an hour. It sets your power zones and training load." After a change: toast "FTP updated" with action "Apply to earlier rides" (recalculate, §5.4.3) |
| | Start automatically when I pedal | sheet (3.14.1; a switch before): `.choice` "Ask first" / "Ask, and wait for my tap" / "Start without asking" / "Off", then − / + "Pedalling before the question" (or "Pedalling before it starts") and, for Ask first, "Time to answer before it starts" | 2–30 s; 3–30 s | Ask first, 4 s, 6 s | The row's line says what is set: "Asks after {after} s of pedalling, then starts by itself {wait} s later." The sheet's lead ends "Whatever you choose, the ride begins at your first pedalling second." (§7.70) |
| | Pause automatically when I stop | switch | | on | "The ride pauses 3 seconds after you stop pedalling and carries on when you pedal." |
| | Auto lap | list sheet | Off · Every 5 min · Every 10 min · Every 5 km · Every 10 km (5 / 10 mi) | Off | — |
| | Ride screen | sheet "Customise ride screen" (§5.7.1; 3.15: the screen's pages first, §7.72) | Automatic · Custom | Automatic | "Choose the numbers on the ride screen. Changes apply to your next ride." Value "Automatic" (`display.layout` null, no tile start, every page as it comes: `display.pages` the default) or "Custom". |
| | Floating numbers | sheet "Floating numbers" (3.15, §7.72; `display.float`) | Automatic · 1–6 of Time, Power, Cadence, Heart rate, Speed, Distance, Calories, Knob level, Avg power, Avg speed, Avg heart rate, in order | Automatic | "Which numbers float over a video, and how many" Value "Automatic" or "{n} numbers". |
| | Number size | `.seg` | S · M · L | M | "Size of the numbers on the ride screen." |
| | Lock the screen while riding | switch | | off | "Locks after 10 seconds without a touch while you ride. Hold the lock for 1 second to unlock." |
| | Pedalling beat | switch (2.1: the existing `feedback.beat`, the workout panel's beat, gets a row) | | off | "A tick for each pedal turn in bike workouts with a cadence target." |
| | Keep screen on | switch (2.1: the last row of Bike rides) | | on | on: "Keeps the screen awake while the bike is connected or a ride runs. Workouts always keep it on." off: "Without this, Android may stop Momentum when the screen turns off and your ride stops recording." (warn colour) |
| Strength | Rest between sets | time sheet: an m:ss `.num-stepper`, 15 s steps, typed "1:30" or seconds (2.1, `strength.restSetSec`; the typing rules below the table) | 0:00–5:00 | 1:00 | "For new exercises in Sets workouts: after each set and before the next exercise. Each workout can change it." Sheet hint "Tap the time to type it: {clock}, or {seconds} for seconds." |
| | Get ready | `.seg`: the Workout options sheet's row (§5.16.10; `strength.prepSec`) | Off · 5 s · 10 s · 15 s | 10 s | "A countdown before the first exercise." |
| | Switch sides | `.seg`: the Workout options sheet's row (3.4, §5.16.10, §7.63; `strength.switchSec`) | 5 s · 10 s · 15 s · 20 s | 5 s | "The pause between the left and the right side of an exercise done on each side." |
| | − and + buttons | a stepper sheet (Settings); in the Workout options sheet a − · value · + stepper row (3.6, §5.16.10, §7.65; `strength.adjustSec`) | 1–60 s | 15 s | "The seconds they take off or add, in a rest or a timed set." |
| | Move on by itself | switch, the sheet's row (`strength.autoNext`) | | on | "A timed set ends at 0:00 and the next one starts on its own. Off: you tap Done at 0:00, and Start after a rest." |
| | Rep sets | list sheet with the help as its lead (the sheet's radio pair; `strength.repSets`) | Wait for Done · End on their own | Wait for Done | "End on their own: a set ends after about the time your reps take. Fix the count during the rest." Value: the choice |
| | Weight steps | `.seg` (2.1, `strength.weightStep`, stored in kg; the editor's weight stepper) | 0.5 kg · 1 kg · 2.5 kg (imperial 1 lb · 2.5 lb · 5 lb) | 1 kg (2.5 lb) | "How much − and + change a weight." |
| | Moving pictures | `.seg`, the sheet's row (`display.figures`: the Exercise pictures of §7.39) | Moving · Still | Moving | "Still: the start and end positions side by side." |
| | My equipment | row → the My equipment sheet (§5.15, the library's equipment, D33) | | body weight only | Its sub-line is the equipment list, as the sheet's openers say it (§5.15) |
| General | Language | list sheet (2.2, §7.41) | Phone language (…) · English · Français · Deutsch | Phone language | "Momentum restarts in the language you pick." |
| | Units | `.seg` in row | Metric (kg, km) · Imperial (lb, mi) | from locale (imperial for en-US) | — |
| | Full screen | switch (in the code since 1.5, in this table from 2.1) | | off | "Hides Android's bars during rides and workouts." |
| | Activities | switches sheet (3.2, §7.61) | Bike · Outside · Strength · Stretch · Yoga · Pilates | all on | "What you do: the others leave Train and the lists" |
| | Notification numbers | order sheet (3.15, §7.72; `display.notify`) | 0–4 of Power, Heart rate, Cadence, Speed, Distance, Calories, in order | Power · Heart rate · Cadence · Distance | The app: "What the notification shows while you ride"; Chrome: "What an alert’s notification adds". Value "{n} numbers" or "None". |
| | Home-screen widget | switches sheet, the Android app 1.4.0 on only (3.15, §7.72; `display.widget`) | This week · Strength days · Streak · Up next · Last activity · Start ride, at least one | This week · Start ride | "What Momentum’s widget shows" Value "{n} parts". |
| | Health Connect | switch, the Android app only (ARCHITECTURE §11.7); on asks for Health Connect's permissions | | off | "Share with your other health apps: {what}." On: "Shared with Health Connect: {what}." ({what}: the parts, §7.76) |
| | Also share: {what} | row, the Android app 1.6.0 on only, while Health Connect is on and does not get everything (4.3, §7.76); opens Android's question | | — | "Health Connect asks you first, then gets what you log from now on." |
| Appearance | Theme | list sheet | Dark · Light · Match phone | Dark | "Light is easier to read in a bright room. Match phone follows your phone's dark theme setting." |
| | Accent colour | six swatches in the row, three a line (3.7, §7.66; `display.accent`) | Sunset · Ocean · Violet · Mint · Lime · Graphite | Sunset | "Buttons, rings, the selected tab and highlights." |
| | Zone colours | list sheet | Standard · Colour-blind friendly | Standard | "Colour-blind friendly keeps neighbouring zones easy to tell apart with red–green or blue–yellow colour blindness." |
| Sound, voice & alerts | Sounds | switch | | on | "Tones for rides and workouts." |
| | Vibration | switch | | on | "Confirms taps. A phone in a holder may not feel it." |
| | Spoken updates | switch | | off | "Uses your phone's voice." |
| | Speak every | `.seg` (shown when spoken updates are on; rides) | 1 km (1 mi) · 5 min · Lap | 5 min | — |
| | Play a test | button row | | | plays the "ride started" sound + "Momentum is ready." |
| | Time alert | under the sub-heading "Ride alerts" ("Interval alerts" before 2.11.0): sheet with a `.switch` row + `.num-stepper` labelled "Every" (min; dimmed while off) | 1–120 min, step 1 | off · 10 min | Value "Off" / "Every {n} min"; sheet text "Counts ride time, like the clock on the ride screen. Pauses don't count." (1.1, §7.19) |
| | Distance alert | sheet: a `.switch` row + `.num-stepper` labelled "Every" (km or mi; dimmed while off) | 0.5–100 km or 0.5–60 mi, step 0.5; stored in metres | off · 1 km (1 mi in imperial) | Value "Off" / "Every {n} km" in the rider's unit, rounded to 0.1 (5 km reads 3.1 mi after a switch to imperial); sheet text "Counts your ride's distance from the start." |
| | Heart-rate alert | sheet: a `.switch` row + `.num-stepper` labelled "Alert above" (bpm; dimmed while off) | 100–220 bpm, step 1 | off · 160 bpm | Value "Off" / "Above {n} bpm"; an alert once the heart rate stays above the limit for 5 s, again only after it came 5 bpm below (2.11.0, §7.52) |
| | Alert with | sheet: four `.switch` rows — On screen · Sound · Voice · Vibration | | on · on · off · on | Sub-line: the ways that are on, joined by · (none on: Off); sheet text "Just for these alerts: they play even when Sounds, Spoken updates or Vibration are off under Sound, voice & alerts." |
| | Try the alert | button row (`i-volume`) | | | Plays the alert as configured (§7.19); nothing switched on → toast "Nothing to play — turn on a choice under Alert with." |
| | Phone notification | switch; turning it on asks for the notification permission from that tap | | off | "Also notifies you when Momentum is behind another app, for example while you watch a video." Refused or dismissed: the switch stays off; blocked: "Notifications are blocked. Allow them in Android Settings › Apps › Momentum › Notifications, or for this site in Chrome › Settings › Site settings › Notifications." (warn colour); no Notifications API: "This browser can't show notifications." (disabled) |
| Bike & heart-rate strap | I use an exercise bike | switch (2.3.1) | | on | "Off: no bike pages. Everything else stays." |
| | {bike name} | status row → sheet: Reconnect · Forget this bike · Bike not listed? | | | "Connected" / "Not connected" / "No bike yet" |
| | Knob levels | `.num-stepper` sheet | 4–32 | 16 | "How many clicks your resistance knob has." |
| | Power | `.seg` | Auto · Estimate · Bike | Auto | "Your bike can't measure power. Estimate uses your cadence and knob level. Auto picks Estimate on bikes with a manual knob and the bike's own figure on bikes Momentum controls." With Bike chosen on a manual-knob bike: warn line "Your bike's own figure is simply twice your cadence and ignores the knob. Use Estimate unless you know better." |
| | Power calibration | `.num-stepper` sheet, step 5 % | 50–200 % | 100 % | "If the watts feel too high or low, nudge them here. Example: 90 rpm at level 8 → {w} W." (live example updates); sheet note "Changes make new rides harder to compare with old ones. Apply to earlier rides too?" + "Apply to earlier rides" |
| | Speed | `.seg` | Bike · Virtual | Bike | "Bike matches your console. Virtual is the speed you'd ride on a flat road at this power (shown as est.)." |
| | Calories from | `.seg` | Power · Heart rate · Bike | Power | "Heart rate needs steady readings (a strap is best) and your age." |
| | Demo bike | switch (disabled during a ride) | | off | "A simulated bike for trying Momentum without pedalling." |
| | Bike not listed? | row (`i-help`) → the help sheet (1.x: App › Help) | | | — |
| | Diagnostics | nav row → `#/diagnostics`, whose Back returns to this page | | | "Connection details, live data and a log for troubleshooting." |
| | {strap name} or "Add a strap" | under the sub-heading "Heart-rate strap": row (`i-heart`) → strap sheet | | | "Connected" / "Not connected"; without a strap "Shows your heart rate in rides and workouts." |
| Backup & data | Back up everything | button row (`i-download`) | | | the records by kind (2.1, `set.data.backup.counts`), then "Rides, workouts, health logs and settings. Last backup: never" / "Rides, workouts, health logs and settings. Last backup: 12 Nov" (2.0) |
| | Restore a backup | button row → file picker → Merge / Replace sheet | | | — |
| | Storage | status row | | | "2.4 MB · protected" (+ `i-check` in `--c-ok`) or "2.4 MB · not protected" + `.btn--text` "Protect" (`storage.persist()`) |
| | Recalculate all rides | button row → confirm | | | "Updates power, zones and training load of every ride with your current settings." |
| | Delete demo rides | `--danger` row (only when demo rides exist) | confirm | | — |
| | Delete all data | `--danger` row | confirm, then type DELETE | | "Deletes every ride, workout, health log and setting on this phone." |
| Help & about | Install Momentum | button row; "Installed" (+ `i-check`) static row when standalone; manual steps sheet when the prompt is unavailable | | | "Opens full screen and works offline." |
| | Version | static row | | | "1.0.0 · Up to date" / "1.0.0 · Update ready" (the "Update ready" `.banner--info` with "Reload" then sits at the top of the hub, §3.11; never offered during a ride) |
| | What's new | row (`i-sparkle`, 2.3.1) → sheet: every version, newest first (§9.31) | | | "Every version and what it brought" |
| | Share Momentum | row (`i-share`, 2.10.2) → sheet: the friend's language, Share or QR code (§9.44) | | | "Send the app to a friend, in their language" |
| | About & privacy | row → sheet | | | "No account needed. Your data stays on this phone unless you sync it or use the AI." (3.10: an account is optional) |

**Moved to the Workouts tab** (2.1): My workouts (1.3, §7.25) is Workouts › My workouts and Training plan (§7.26)
Workouts › Plans; `?open=workouts` opens `#/workouts?section=mine`. (The line at the bottom of the Goals page that said
so left with 4.0.)

**The Strength page** (2.1): Rest between sets is the rest a new exercise of a Sets block starts with in the editor
(§5.15, §7.36.1) — after each set, the last one included, so it is also the rest before the next exercise: an
exercise has one rest (§7.36), so the page has no "Rest between exercises" (the 2.0 setting `strength.restMoveSec`
stays, without a row, until a Sets block can hold a rest of its own before the next exercise); a circuit starts at
0:15 between exercises. Its sheet types a time as its hint says: "1:30", or a number of seconds ("90" is 1:30), on a
keyboard with ':'; a time off the 15 s grid takes the nearest step, a rest above 0:00 at least 0:15 (a typed "2" is
0:15, never no rest), and the field says "Rests go in steps of 0:15." (`set.strength.rest.step`). Weight steps is the
editor's weight stepper; Get ready, Switch sides (3.4), Move on by itself, Rep sets and Moving pictures are the Workout
options sheet's rows (§5.16.10: the same settings, titles and help lines, `wopt.*`; 3.4 `play.switch`), so a
change in one shows in the other; My equipment opens the sheet of §5.15.

**Backup reminder banner** (1.1, §7.20): while a backup is due, a `.banner.banner--info.backup-banner` (`i-download`)
sits at the top of Backup & data, above its rows: the reminder's title in bold and its line, then on a row of their
own `.btn--primary.btn--sm` "Back up now" (the Back up everything flow; the only primary on the page) and
`.btn--ghost.btn--sm` "Later" (the same 7 days as on Ride home, and the hub's warning line waits too). A backup takes
it away; never during a ride.

**Theme** (1.2, §7.23, ARCHITECTURE §10 D18; General): the row shows the choice as its value (`set.app.theme.dark` /
`.light` / `.system`) under the help text; its list sheet (title `set.app.theme`, one `role="radio"` row per choice,
the current one checked) saves the pick, paints it at once and closes. A list sheet rather than a `.seg`: "Match
phone" would wrap inside a third of a 360–412 px row. Rep sets is a list sheet for the same reason.

**Zone colours** (1.5, §7.35, ARCHITECTURE §10 D31): right under Theme. The row names the choice as its sub-line
(`set.app.zoneColors.standard` / `.cb`; as a value beside the title, "Colour-blind friendly" would leave the title a
column about 140 px wide on a 390 px phone) and, 6 px under it, shows a `.zmix` strip of Z1–Z7 drawn with the zone
tokens (decorative, `aria-hidden`), so it always shows the palette in use and changes the moment a pick closes the
sheet — the rest of Settings has no zone colour to show it. The help text leads its list sheet (`.sheet__lead`);
otherwise the sheet works like Theme's (title `set.app.zoneColors`, one `role="radio"` row per choice, the current one
checked; a pick saves, paints at once and closes). A list sheet rather than a `.seg`: "Colour-blind friendly" would
wrap inside half a 360 px row.

#### 5.7.1 Customise ride screen (`.sheet--layout`; ARCHITECTURE §10 D14)
Opened from Settings › Bike rides › Ride screen. One sheet, title `layout.title`, with two views:
- **Schematic** (opens first): `.sheet__lead` `layout.lead`; `.layout-map` (`role="group"`, named `set.riding.layout`)
  — a small picture of the Main page in portrait: the big number across the top, two medium tiles, three small tiles
  (a 6-column grid: spans 6 · 3 + 3 · 2 + 2 + 2; boxes ≥ 56 px tall, the hero 88 px, so every target is ≥ 48 px).
  Each box is a `<button>` showing the metric's tile icon and its `layout.metric.<key>` name (the hero also the
  overline `layout.slot.hero`), named `sr.layoutSlot` ("Big number: Heart rate"). It shows what the next ride would
  show on this bike: `assignSlots()` with the saved layout and the connected — or this session's last — bike's
  capabilities; before any bike has reported its capabilities this session every metric counts as available. Below:
  `set.applyNext` ("Changes apply to your next ride.") as a `.field__hint`. 3.15 (§7.72): the sheet opens on the
  screen's pages (Main page · All numbers · Graph · Laps); the schematic is Main page's view, with a Back to them, a
  box may show Nothing and a picker that averages also sets the mode the tile starts on. Footer: `.btn--ghost` `layout.reset`
  (refresh icon), disabled while the layout is automatic; it saves `display.layout = null` and puts focus on the big
  number.
- **Picker** (a tap on a box; the same sheet, the schematic and the footer hidden): a head row with a `.btn--text`
  "Back" (`common.back`, chevron-left) and an `h3` naming the slot (`layout.slot.<slot>`), then a `.list` radiogroup
  labelled by that heading with one `.list-row` `role="radio"` per metric the slot may hold, in the order of §5.2.3
  (hero: Heart rate · Time · Distance · Speed · Cadence · Power; tiles: Heart rate · Avg heart rate · Distance · Time ·
  Speed · Avg speed · Cadence · Knob level · Power · Avg power · Calories), each with its tile icon. The metric shown
  now is checked (check icon, bold); one this bike cannot show is `disabled` (icon and name dimmed, the reason in the
  sub-line stays readable: `layout.why.power` / `.speed` / `.cadence`); one shown in another slot says so in its
  sub-line: `layout.swap` ("Swaps with Small tile 2") when the two swap, `layout.from` when that slot cannot hold this
  slot's metric (a tile metric never moves into the big number) and turns automatic instead. Focus goes to the
  checked row.
- **Picking** saves at once (`display.layout` = the schematic's six metrics with the pick swapped in, the pure
  `swapLayout()` / `layoutAfterPick()`) and returns to the schematic with focus on that box; picking the checked row or
  "Back" returns without a change. The first pick turns an automatic screen into a custom one with exactly what was
  shown, so nothing else moves. Esc, Back, the scrim or a drag close the whole sheet.
- 360 × 640 and 390 × 844: a bottom sheet; the picker scrolls inside the sheet body. 844 × 390: the side sheet
  (§3.8) with a tighter schematic (gap 6, hero 64 px, medium 52 px, small 48 px), so the schematic, its note and the
  footer fit without scrolling. In small boxes the icon sits above the name, so no word breaks at 360 px. Short
  windows (§3.14) use the same tighter schematic in their bottom sheet.

#### 5.7.2 Workout reminders (`.sheet--remind`; §7.21, ARCHITECTURE §10 D17)
(2.4 names it Workout reminders; 2.9.0 adds the plans, §7.51.) Opened from Settings › Goals › Workout reminders: one sheet, title `set.goals.reminders`, prefilled with the saved choice
(`goals.reminders`; before the first one: no day, 18:00). Top to bottom:
- **Days:** the label `remind.days` (`.field__label`) names a `role="group"` `.remind__days` of seven `.chip`s
  (multi-select, `aria-pressed`), Monday first, with the short day names of `DATE_LOCALE` ("Mon" … "Sun"; each chip's
  accessible name is the full name, "Monday"). A five-column grid: the weekdays fill the first row, Sat and Sun the
  second (seven in one row in the wide 560 px sheet); each chip stretches to its cell (≥ 59 px wide at 360 px), and
  the 12 px row gap keeps the 48 px hit areas of the two rows apart.
- **Time:** a `.field` with the label `remind.time` and an `<input type="time" class="input">` (the phone's own time
  picker; its value is 24-hour 'HH:MM').
- **Note:** a `.dq` (`i-info`) with `remind.note`; once a choice has been saved, a second `.dq` (`i-calendar`) with
  `remind.change`.
- **Footer** (`.sheet__actions`, sticky): the primary `remind.google` (`i-calendar`) and the `.btn--ghost`
  `remind.ics` (`i-download`), both `disabled` until at least one day is chosen and the time is set.
- **Saving** is the one exception to "every change saves immediately": a chip or the time saves nothing on its own.
  Either button hands the event to a calendar in the same tap (§7.21), then saves `goals.reminders` (the row shows the
  choice) and closes the sheet; the .ics button also shows the toast `remind.saved`. Closing the sheet any other way
  (Esc, Back, the scrim, a drag) sends nothing and keeps the saved choice — except when every day has been cleared:
  then it saves no day (the saved time kept), so the row reads `set.goals.reminders.off` again; the event stays in
  the calendar until the rider deletes it there (`remind.change`).
- Focus starts on the Monday chip and returns to the row. 360 × 640, 390 × 844 and short windows such as 412 × 430: a
  bottom sheet whose body scrolls under the sticky footer when it doesn't fit; 844 × 390: the side sheet (§3.8).

### 5.8 Diagnostics (`#/diagnostics`)
`.topbar` back · "Diagnostics" · `.btn--text` "Copy report" (a `.txt` via Web Share or clipboard; no personal
data). Sections (`.card`s):
1. **Connection** (`.diag__kv`): state · name (when the device exposes none, the bike's saved name — real bike only,
   never the demo; also in the report and the log capture header) · protocol (FTMS / FitShow / CPS / CSC / demo) ·
   manufacturer / model / firmware · battery · notifications per second · last data age · reconnect attempts ·
   `getDevices()` available.
   Buttons: "Connect (show all devices)" · "Disconnect" · "Use the demo bike".
2. **What your bike shares** (`.diag__caps`): power, cadence, speed, distance, energy, heart rate, resistance,
   resistance control, power control — columns *declared* / *seen in data* / *used as* (e.g. "Power — firmware value
   ignored; estimated from cadence × level").
3. **Live values**: field · value · age (ms) · source (2AD2 / 180D / strap / user / model).
4. **Power check**: bike power vs estimate side by side, live ("Bike 13 W · Estimate 148 W at 80 rpm, level 8").
5. **Machine status**: last FTMS status event.
6. **Log** (`.diag__log`, 500 entries): `.chips` All · Received · Sent · Errors; pause / auto-scroll toggle;
   monospace hex grouped by byte; repeated notifications (same characteristic, bytes and decoded text) fold into one
   line ending "· ×244 over 61 s" that updates in place (the copied log and the report add ", last 18:13:05.373");
   any entry that is not a notification ends every run; "Copy log".
7. **Bluetooth services** (`.diag__tree`): collapsible services → characteristics with properties.
8. **Tools**: "Test sound" · "Test voice" · "Test vibration".
While a ride is active the top bar shows `.btn--primary.btn--sm` "Back to ride".

### 5.9 The first start (`.setup`; 4.9)
The app's first start asks for what the goals need and ends with a plan: §7.81 (before 4.9: three steps with units, weight,
age and the weekly goal). What stays true of it since 4.0.1 (D63, §7.73): it is about the whole day and asks nothing about
a bike — no demo ride, no "Connect bike", no FTP (Settings › Bike rides; unset, the provisional FTP applies). Nobody has to
answer: "Look around first" and the ✕ lead to Today, and `profileSkipped` then makes the first summary show the profile
nudge (§5.4.2 item 8) while the age is missing.

### 5.10 Install card and update toast
- **Install card** (`.install`) on Ride home, between the today card and the bike card, when all hold: ≥ 1 saved
  ride, not standalone, `beforeinstallprompt` captured, not dismissed in the last 30 days. Content: icon tile
  `i-install` · "Install Momentum" / "Full screen, works offline, one tap from your home screen." · `.btn.btn--sm`
  "Install" · ✕ (`.install__close`, stores the dismissal date). Accepted → toast "Momentum installed." Without the
  prompt, Settings › Help & about › Install Momentum shows the manual steps: "In Chrome's ⋮ menu, tap ‘Install app’
  (or ‘Add to Home screen’)."
- **Update**: when a new service worker is waiting and no ride is active → toast "A new version of Momentum is
  ready." with action "Reload" (10 s). If ignored, the Settings hub shows the update banner and Help & about › Version
  reads "2.1.0 · Update ready" (§5.7). During a ride the offer
  waits until the ride is saved. Reload = `postMessage('SKIP_WAITING')` → page reloads once. The new version
  downloads as `<file>?v=<version>` and is stored under the plain URL. Files that did not arrive whole are asked for
  again after 1, 4 and 10 s (4.3.2); one still missing then, and the version that is there stays until the next check.

### 5.11 Crash-recovery dialog (on launch with `kv 'activeRide'`)
Not dismissible (`.sheet--recovery`, or a dialog with three stacked buttons):
- Title "Pick up where you left off?" · body "Unfinished ride from {day}, {clock} — {moving} · {distance} · {kcal}."
- Primary "Resume ride" → recorder restored **paused (manual)**, live view with the signal variant "Connect your bike
  to continue" (the Connect tap opens the chooser). A **demo** ride (`source: 'sim'`) restarts the demo bike instead
  (no chooser, rider at 0 rpm) and lands on the Manual paused variant.
- `.btn` "Save ride" → finish from the snapshot → summary (no Resume link).
- `.btn--danger` "Discard" → confirm "Discard this ride? It can't be undone." → home.
- Snapshot older than 6 h: "Resume ride" is hidden and "Save ride" becomes primary.
- Short windows (§3.14): "Save ride" beside "Discard" under "Resume ride", all 56 px.
- Onboarding never shows while this dialog is pending; auto-start is suppressed until it is answered.

### 5.12 Empty states and errors (index)

| Where | Condition | What the user sees |
|---|---|---|
| History | 0 rides (2.0: and no workout) | `.empty` "No rides or workouts yet" + Start a ride / Try a demo ride |
| History | only demo rides | list + note "Demo rides are listed but don't count toward your progress." |
| Progress | < 3 non-demo rides | placeholders "Ride 3 times to see trends." |
| Progress | < 28 days of history | Fitness & form placeholder "Building your baseline — {n} more days." |
| Progress / Badges (1.4) | no non-demo ride | Badges card "0 of 30 earned" · "Next: 10 rides" · "0 of 10 rides"; the page shows each group's first badge as the next one at 0 (§5.6.1) |
| Progress / summary | no power data | "Power records need power data." / power card line §5.4.2 item 9 |
| Summary | no FTP at ride time | zones card "Set your FTP to see effort zones." |
| Summary | < 60 s of heart rate | heart-rate card hidden (no empty axes) |
| Live Graph | first 10 s | "The graph fills in as you ride." |
| Diagnostics | no bike | "No bike connected. Connect one to see live data." |
| Settings › Backup & data › Storage | API missing | "Storage details aren't available in this browser." |
| Any | wake lock refused | toast (once per ride) "Screen may turn off. Increase the screen timeout in Android settings." |
| Any | IndexedDB unavailable (private mode) | `.banner--danger` on home "Rides can't be saved in this browser mode. Open Momentum normally to keep your rides." |
| Export | Web Share unavailable | file downloads; toast "Saved to Downloads." |
| Import | wrong file | toast "This file isn't a Momentum backup." |
| Save | quota | dialog §5.3 item 5 |
| Connect | each error code | inline messages §5.1.3 |
| Connect | console asleep, so the bike is missing from the chooser and the rider cancels | "No bike selected. Not in the list? Pedal or press M to wake it, then try again." + "Bike not listed?" |
| Connect | FitShow / Zwift / Kinomap, or Momentum on another phone or computer, still holds the bike | not listed (help sheet item 2) or the `gatt` / `timeout` messages: the bike talks to one device at a time. Momentum itself lets go of a bike nobody uses (§7.18) |
| Connect | bike paired (bonded) in Android settings: not listed, or every app fails to connect | help sheet item 4 (the gear next to the bike in Android Bluetooth settings → "Forget" / "Unpair"; Momentum doesn't need pairing) |
| Live ride | console asleep during a long pause | signal variant "Bike asleep" + the 120-s hint on the auto / manual sheet (§5.2.8) |
| Live ride | Bluetooth switched off mid-ride | signal variant "Bluetooth is off" (§5.2.8) |
| Live ride | grips not held / console still counting up (§7.22) / grips never send heart rate | HR tile `--` + "Hold the grips" / "Measuring…" / "No reading from the grips — try a strap" |
| Any | a second Momentum window or tab | `.empty` "Momentum is open in another window" + "Use here" (§3.1) |
| Race sheet (1.4) | no earlier non-demo ride with a distance | the `.dq` line "Ride once, then race your past self here. Demo rides don't count." (§5.1.5) |
| Any | the app can't start (a file didn't download, two versions mixed, no start signal 10 s after load while visible, or the stylesheet failed twice) | "Momentum couldn't start" + "Reload" (unregisters this app's service worker and deletes its `momentum-shell-*` caches, never the rides; offline it only reloads) |

### 5.13 Workouts tab and workout page (`#/workouts`, `#/workout/<id>`; 2.0)
Written by H9 (the build plan §4.2, §4.5, §4.10; ARCHITECTURE §10 D39). Code: `js/ui/views/workouts.js` (the tab and
its sub-lists), `js/ui/views/workout.js` (the workout page), `js/ui/whats-new.js` (the first-visit chips and Ride
home's card), the pure `js/ui/workouts-model.js` (rows, chips, filters, doses, "last done", records); styles
`css/workouts.css`; copy §9.21 and §9.27.

**The tab** (`.page.wt`; `.page__head` "Workouts" and a ⋯ button named "More"):
```
Workouts                                                   [⋯]
┌ .card.wt-kit ─ What do you have at home? ────────────── [✕] ┐   first visit only (below)
│ Tap what you can use. Body-weight workouts need nothing.    │
│ [Mat] [Chair] [Bands] [Mini-band] [Dumbbells] [Kettlebell]  │   .chips--wrap, aria-pressed
│ [Door anchor] [Nothing]                          [✓ Done]   │
└──────────────────────────────────────────────────────────────┘
MY WORKOUTS                                       See all (7)      only with workouts of your own
│ [wo]  Sam's hills                                       (▶) │    2.0: your bike workouts, the
│       32 min · bike · knob 6–12                             │    first five in D21's order
[ ✎ My bike workouts ]                                             .btn--ghost → the D21 sheet
LIBRARY
│ [fig] 7-minute circuit                                  (▶) │    48 px still · name 16/600 ·
│       8 min · 12 exercises · chair, wall                    │    meta 13 px · 48 px play
│ [fig] Full body circuit · Core 10 · Band upper body …   (▶) │
│ [wo]  Bike workouts                                   11  › │    → ?section=library&kind=bike
EXERCISES
│ [fig][fig][fig]  20 exercises                             › │    three 40 px stills
│                  Body weight, bands                         │    → ?section=exercises
PLANS
│ [cal] Training plans                                      › │    → the D22 plan sheet over the tab
│       4 plans  (following one: Ride 45 min · week 2 of 6)   │
```
- **No primary** on the tab in 2.0 (2.4's Up next brings one); the play buttons are 48 px `.icon-btn--soft` named
  "Start {name}" (`wt.startAria`) or "Ride {name}" (`wt.rideAria`).
- **A strength row**: a tap opens its workout page (`#/workout/<id>`); play starts it at once —
  `ctx.train.start({ workout, from: '#/workouts' })` inside the tap, so the player's get-ready voice and tones may
  play; refused while another activity runs, which the toast `wt.busy` says. **A bike row**: a tap opens today's
  Workouts sheet (§5.1.5) at its steps, with Ride this workout; play makes it the next ride's goal and opens Ride home
  with the toast `wo.my.next` (as D21's Ride).
- **Thumbnails**: the first main exercise's still figure in its clearest pose (`stillFigure(id, { pose: 'clear' })`,
  §7.39) on `--c-stage`; a figure not drawn yet shows the dumbbell icon; a bike workout `i-workout`.
- **Meta** (`wt.meta.strength`): the estimate — `estimateMinutes(estimateSec())` with the rider's get-ready, "Under 1
  min" below a minute (`wt.under1`), "1 h 5 min" from an hour — then "12 exercises" (`workoutTotals()`), then up to
  two equipment words (`equip.short.*`): the kinds first, then the props a workout cannot do without (chair, wall,
  door anchor, bench, towel), the mat last — so "chair, wall" for the 7-minute circuit and "band, door anchor" for
  Band upper body (the workout page lists them all). Bike (`wt.meta.bike`): "32 min · bike · knob 6–12", the knob
  range against the usual level, one number when it never changes. A " · " line wraps at its separators: each part
  stays whole while it fits ("rest 1:00" never splits from its time).
- **Needs** (2.1, §5.15): a strength row's tag "needs dumbbells" (`equipSheet.needs`) wraps inside the row's text
  column, however long its list or its language; the intensity tag beside it stays on one line.
- **Sections**: My workouts hides while the rider has none (the D21 sheet stays reachable from the Bike side of the
  Library and, from 2.1, from [+] New › Bike workout, which opens it on its editor with a new bike workout, §5.15; in
  2.0 also from Settings › Goals › My workouts, a row that 2.1 moved here with Training plan's, §5.7). From 2.1 the
  sheet is titled My bike workouts (`wt.mine.bike`), as the button that opens it. "See all (n)" (`wt.seeAll`) shows
  past five. The Library lists the strength workouts themselves (four in 2.0, ten in 2.1) and the bike library as one
  row.
- **⋯ menu** (a sheet of list rows): Workout options (the player's options sheet, §5.16) · My equipment (in 2.0 the
  chips below in a sheet, the rider's answer pressed, its Done waiting for a chip as the card's — an empty answer
  would bring the card back; 2.1's My equipment sheet replaces it, §5.15) · Your own exercises (2.1, §5.15) · How
  workouts count (2.0: the weekly goal's explanation, §9.6; 2.1: the "How workouts count" sheet, §9.25.1).
- **What do you have at home?** (the first visit; `.card.wt-kit`): eight chips, Mat · Chair · Bands · Mini-band ·
  Dumbbells · Kettlebell · Door anchor · Nothing — the F1 equipment words, and the H9 block's "Bands" and "Nothing".
  Nothing clears the others and any other chip clears Nothing; Done (`.btn--sm`, waiting for a chip) writes the
  answer into My equipment — `kinds` (band, mini-band, dumbbells, kettlebell; Nothing = body weight only) and `props`
  (mat, chair, door anchor; other props kept) of kv `'library'`, through `ctx.library.update(fn)` — then the toast
  `wt.kit.saved` (it goes as soon as the ⋯ menu it names opens, whose My equipment row it would cover), and the card
  goes for good (on every phone the library reaches), the keyboard focus moving to the page's heading (Done stays
  focusable while it saves, `aria-disabled`, so the focus never drops to the page). A library saved by a newer
  Momentum (`wt.kit.readonly`) or one over 512 KB (`wt.kit.full`) refuses, nothing changes. ✕ ("Not now") hides it on
  this phone (`momentum.ui` `kitClosed`). In 2.0 the answer feeds the workout page's "Needs …" line; band colours and
  weights come with My equipment in 2.1.
- **What's new on Ride home** (§9.27, PLAN §4.10): one `.card.card--accent.whatsnew` in the slot after the recap,
  backup and plan cards — in 2.1 "New: your own workouts", a line, "Show me" (`.btn--sm`, it opens the Workouts tab;
  the bike card keeps Ride home's one primary) and ✕. Never during a ride or a workout; once per release
  (`momentum.ui` `whatsNew: { '2.1': … }`; 2.0's card was its own), closed by ✕ or by Show me. (2.0's card, which
  pointed only to this tab, also went with a visit of it; 2.1's tells of more — own workouts, My equipment, Settings'
  nine pages — so an update that lands on the Workouts tab still shows it on Ride home.)

**Sub-lists** (`.topbar` back · title; the Workouts tab stays current; Back without history → `#/workouts`):
- `?section=mine` — My workouts: every one of your own (2.0: the bike workouts, D21's order; 2.1: your strength
  workouts first, then "+ New workout" or the 50 cap's `sed.full`, §5.15), the lead `wt.mine.lead`, `wt.mine.empty`
  while there is no bike workout, and My bike workouts (the D21 sheet).
- `?section=library` (`&kind=strength | bike`) — a `.seg` Strength · Bike; Strength: equipment chips All · Body weight
  · Band (one at a time; only the kinds the library uses — Mini-band, Dumbbells and Kettlebell join with their
  workouts in 2.1; Only what I have, §5.15, below them)
  over the strength rows, each with its intensity tag (Easy / Steady / Hard); a chip's tap, or Only what I have,
  leaves the chip row where the rider scrolled it, so the chip he pressed stays in sight (2.1); Bike: the lead of the
  Workouts sheet, the 11 bike workouts and My bike workouts.
- `?section=exercises` — the catalogue (§5.14).
- `?section=plans` — the tab with the D22 plan sheet open over it; closing the sheet leaves `#/workouts`.
- `?ex=<id>` (with or without a section) — the exercise sheet over the page; closing it leaves the page's address
  without `ex`; an id the app does not know is dropped at once.

**The workout page** (`#/workout/<id>`, `.page.wp`; a library workout `st-…`, or from 2.1 one of your own):
```
[←]                                                          .topbar: back only
7-minute circuit                                             h1 26/800, wraps (never ellipsized)
About 8 min · 12 exercises · 13 sets                         17/700
[Hard] [Chair] [Wall] [Mat]                                  intensity (brand tint) + equipment tags
Twelve classic exercises, 30 seconds each, with short …      the note: 3 lines, then More / Less; line breaks kept
Last done today · 21:40                                      13 px text-2 (never done: omitted)
(i) Needs chair: not in My equipment yet. You can still start it.        .dq (below)
CIRCUIT · 1 ROUND                                            h2.overline per block
│ [fig] Jumping jack                                    (i) │  56 px still · name · dose
│       0:30                                                │
│ [fig] Side plank                                      (i) │
│       0:15 each side                                      │
(clock) 0:10 rest between exercises                          .dq: the rest the block's exercises share
┌ sticky ─────────────────────────────────────────────────┐
│ [ ▶ Start workout ]                                      │  the view's one primary
```
- **Head** (`wp.head`): "About {time}" (`wp.about`) from `estimateMinutes(estimateSec(workout, { defaults }))` with
  the rider's get-ready, or "Under 1 min"; "N exercises · N sets" from `workoutTotals()` — each side of an each-side
  set counts, as each is logged. The name, the note (a library workout's `sw.<id>.note`) and the tags follow.
- **Needs** (`wp.needs`): once the rider has said what he has (the chips above, or 2.1's My equipment), the kinds the
  workout needs and he does not list, and a chair or door anchor he did not tick, joined two by two
  (`wt.equip.two`); a mat is never "needed". An exercise that takes either kind (2.1: a goblet squat, dumbbells or a
  kettlebell) lacks one only while he has neither, and is named as the workout's words name it: Kettlebell 15 reads
  "Needs kettlebell" (the swings' kettlebell does the squats too), goblet squats alone "Needs dumbbells". It never
  blocks Start. The rows' "needs …" tag says the same.
- **Block overlines**: `wp.block.circuit` ("Circuit · 3 rounds · rest 1:00 between rounds", "Circuit · 1 round"),
  `wp.block.sets`, `wp.block.intervals` ("Intervals · 10 rounds · rest 0:40 between rounds": an interval exercise's
  rest is the round rest, which no row says; 2.1), `wp.block.superset`, and for a warm-up or cool-down
  `wp.block.warmup` / `wp.block.cooldown` ("Warm-up · about 3 min", the block's own estimate).
- **Rows**: the dose from `itemTarget()` — `wp.dose.reps` "12 reps", `wp.dose.time` "0:30", with "each side"; more
  than one set `wp.dose.setsReps` / `wp.dose.setsTime` "3 × 12 reps · Medium band · rest 1:00" (the rest after each
  set); a weight through `format.fmtLoad` ("2 × 8 kg", "17.6 lb"); a band by colour and level, "Red · Medium"
  (`wp.band`), or "Medium band" (`wp.bandLevel`) for a level with no band of the rider's listed yet. The dose sits
  under the name (it wraps at its separators, whatever the language). A circuit whose exercises share one rest says
  it once under the list (`wp.restBetween`); different rests show on each row. A row's tap opens the exercise sheet
  (§5.14) over the page.
- **Start workout**: `ctx.train.start({ workout, from: '#/workout/<id>' })` inside the tap; the player opens
  (`#/train`, §5.16). Refused while another activity runs: the toast `wt.busy` (the router normally pins the live
  activity's own route, so this is a safeguard). Once it has started, a second tap while the player opens (a double
  tap) does nothing — no `wt.busy` over the workout it just started; the tab's play buttons do the same.
- **Last done** (`wp.lastDone`): the newest non-demo strength record that ran this workout (`strength.workout.id`),
  "today" / "yesterday" / "Tue 24 Nov" (DATE_LOCALE) and the clock time; it follows saves and deletions.
- **Unknown id**: "This workout isn't on this phone." (`wp.missing`) and Open Workouts.
- **Landscape** (the rail, §3.5): the centred 640 px column, the sticky Start bar in it. **Short windows**: the same
  page, scrolling.

### 5.14 Exercise catalogue and exercise sheet (2.0)
Written by H9 (the build plan §4.3, §8.1). Code: `js/ui/views/workouts.js` (`?section=exercises`),
`js/ui/exercise-sheet.js`, the pure `js/ui/workouts-model.js`; figures from `js/ui/figure.js` (§7.39).

**The catalogue** (`#/workouts?section=exercises`):
```
[←]                         Exercises                        .topbar
[(search) Search exercises                         ]         input type=search, labelled by its placeholder
[Body weight] [Band]                                         equipment chips, any number (OR)
[Legs] [Glutes] [Core] [Chest] [Back] [Shoulders] [Arms] [Full body] [Cardio]   area chips (OR); rows AND
20 exercises                                                 13 px, aria-live polite
┌ .exc-tile ───────────┐ ┌ .exc-tile ───────────┐            columns of at least 156 px: 2 on a phone,
│   [still, 120 px]    │ │   [still, 120 px]    │            3 in the 640 px landscape column
│ Bodyweight squat     │ │ Push-up              │            15/600, wraps (hyphens)
│ Body weight · 3 × 12 │ │ Body weight · 3 × 10 │            12 px
│                      │ │ [Each side]          │            each-side exercises
└──────────────────────┘ └──────────────────────┘
```
- **Search**: case- and accent-blind in the UI language, every word in any order, spaces and dashes ignored ("PÚSH
  ÛP" and "pushup" find Knee push-up and Push-up), sorted by name with `Intl.Collator` — all through
  `exercises.searchExercises()`, the one matcher (2.1's picker uses it too). The chips filter first, the search
  runs on what is left. 4.6 (§7.78): the best first; a wrong letter, "legs" or "band" find too; rows while one types.
- **Chips**: only the kinds and areas some exercise has (2.0: Body weight · Band; no Stretch chip before 2.1's
  stretches), the areas in the order Legs · Glutes · Core · Chest · Back · Shoulders · Arms · Full body · Cardio ·
  Stretch. A tile (`.exc-tile`, a button) shows its exercise's still figure in the clearest pose — the grid never
  animates — the name, `exc.tile` "Body weight · 3 × 12" (the default sets × reps or seconds; an exercise that takes
  either kind names both, "Dumbbells or kettlebell · 3 × 10" with `exc.equipOr`, 2.1's goblet squat, as the picker's
  rows do) and "Each side".
- **No match**: "No exercise matches these filters." + Clear filters (the search and every chip).
- A tile opens the exercise sheet.

**The exercise sheet** (`.sheet--exercise`; `openExerciseSheet(ctx, id, { context })`; deep link
`#/workouts?ex=<id>`):
```
┌──────────────────────── handle ────────────────────────┐
│ ‹ Back to Plank                                          │  only after an easier / harder hop
│ ┌ .exs-stage ─────────────────────────────────── (❚❚)┐  │  280 px (240 under 700 px tall, 200 under
│ │                 the moving figure                   │  │  500); --c-stage; 48 px pause button
│ └─────────────────────────────────────────────────────┘  │
│ Push-up                                                  │  h2 22/800, wraps; focus starts here
│ [Body weight] [Mat] [Chest] [Arms]                       │  equipment, props, areas, Each side
│ USUAL                                                    │
│ 3 × 6–12 reps · rest 1:00                                │
│ HOW TO                                                   │
│ (1) Hands under the shoulders.                           │  the three tips, numbered
│ (2) Body in one line, glutes tight.                      │
│ (3) Chest close to the floor, elbows about 45 degrees.   │
│ EASIER AND HARDER                                        │
│ [fig] Easier · Knee push-up                            › │  opens it in this sheet
│ YOUR RECORDS                                             │  once done
│ Best set     15 reps · Tue 24 Nov                        │
│ Last time    12 · 12 · 10 reps · yesterday               │
│ (i) Start light. Stop if anything hurts.                 │  always
└──────────────────────────────────────────────────────────┘
```
- **Stage**: the figure in time with the exercise's tempo (one cycle per rep; timed cardio about 1 Hz), named
  "{name}: a figure shows the movement." (`fig.aria`); a hold stands still and has no pause button. The pause button
  (`exc.pause` / `exc.play`) stops and restarts it (WCAG 2.2.2). Moving pictures off (`display.figures` still) or
  the phone's reduced motion: start and end side by side, captioned (Hold for a hold), no pause button. Opened over
  the player, the sheet's figure moves and the player's waits (one moving figure at a time, §7.39). A figure not
  drawn yet: the dumbbell icon, still named.
- **Tags**: the equipment (both kinds for an exercise that takes either: Dumbbells · Kettlebell), the props, the body
  areas and Each side.
- **USUAL**: the default sets × the usual range of reps or seconds — one number when the ends are equal (dead bug "3 ×
  8 reps each side") — "each side" for each-side exercises, and the one default rest ("rest 0:45"; no rest ranges in
  2.0).
- **HOW TO**: the exercise's three tips (`ex.<id>.cue.1–3`, §9.20), numbered in 24 px circles; your own exercise's
  typed tips (2.1), and no HOW TO at all while it has none (they are optional).
- **EASIER AND HARDER**: a row per variant the catalogue holds (a later release's id waits until it ships): a 40 px
  still and "Easier · Knee push-up" (`exc.easier` / `exc.harder`). It opens that exercise in the same sheet, scrolled
  to the top with the focus on the new name, and "Back to {name}" (`exc.backTo`) returns.
- **YOUR RECORDS**, once the exercise was done: Best set (most reps in one set), Longest hold (the longest timed set of
  a hold, whose figure holds still; a moving exercise's — jumping jacks, cat-cow — is its Longest set,
  `exc.longestSet`), Heaviest (through `format.fmtLoad`, a pair "2 × 8 kg") and Last time (the done sets of the
  newest workout that has it, "12 · 12 · 10 reps" or "0:30 · 0:30" — F2's `lastSets()`, the player's "Last time"),
  each with its day — worked out from the stored workouts at each opening, nothing stored; never demo records or
  skipped sets, and a set that ended while away is never a record (D35), though Last time lists it as the player
  does. A set logged without a weight lifted none, whatever its target said.
- **Footer by context**: none in 2.0 — from a tile (`catalogue`), a workout-page row (`workout`), the player's ⋯
  (`player`) or the deep link it closes with Back, Esc, the scrim or a drag; 2.1 adds Add to workout (the picker) and
  Add to a workout… (the catalogue).
- Portrait: a bottom sheet (88 dvh at most); a landscape phone: the side sheet (§3.8).

### 5.15 Editor, your own exercises and My equipment (`#/edit/<id>`; 2.1)
Written by H5 (the build plan §4.2, §4.4, §4.6). Code: `js/ui/views/edit.js` (the page), `js/ui/strength-editor.js`
(the format chooser, a block's ⋯, the dose sheet, the picker, the steppers), `js/ui/equipment-sheet.js`,
`js/ui/my-exercise-sheet.js`, the pure model `js/core/strength-draft.js`; the Workouts tab and the workout page
(`js/ui/views/workouts.js`, `workout.js`, `js/ui/workouts-model.js`) carry the ways in. `#/edit/<id>` hides the tab bar
and has no current tab; Back without history goes to its workout page, a new workout's to `#/workouts` (§3.2). Rules
§7.36.1, copy §9.22; styles `css/editor.css`.

**Ways in.** The Workouts tab's [+] (`sed.new.title`) opens a sheet: Strength workout (`sed.new.strength`, "Exercises
with sets, reps or seconds.") → `#/edit/new?kind=strength`; Bike workout (`sed.new.bike`) → the D21 sheet (§7.25). "+ New
workout" (`sed.newWorkout`) under My workouts opens the same sheet. The workout page's ⋯ (top bar): for your own
workout Edit (`#/edit/<id>`) · Duplicate (`sed.duplicate`) · Delete (`wo.my.deleteOk`; asked first, then gone with
`wo.my.deleted` + Undo, 10 s, and the page goes back); for a library workout Copy to my workouts (`sed.copy`).
Duplicate and Copy open the editor on a copy named "Copy of {name}" (`wo.my.copyName`, made unique: "Copy of Core 10 2")
at `#/edit/new?kind=strength&from=<id>`; at 50 workouts they are off and the sheet says `sed.full`. The catalogue's
exercise sheet has Add to a workout… (`picker.addTo`): New strength workout (`sed.addTo.new`) or one of yours — the
editor opens with the exercise at the end of the last main block (`&add=<id>`; that counts as a change).

**"How should it run?"** (a new workout without `t`): the page's own heading `sed.howRun`, the line `sed.howRunLead`,
four `.choice` radio cards — Circuit · Sets · Intervals · Superset with their lines (`sed.format.*`) — and the sticky
primary Continue (`sed.continue`). Back leaves (nothing typed yet).

**The page** (`.page.sed`):
```
[←]                      New workout                         .topbar (Edit workout for one of yours)
Name  [ My push-pull                          ]              .field, required; "Up to 40 characters."
Note  [                                       ]              textarea, ≤ 200; "Optional."
[ + Add warm-up ]                                            until there is one
BLOCK 1 · SETS                                       [⋯]     h2.overline; ⋯ = the block's menu
(i) Tap an exercise for its sets, reps and rest.             a Sets block's line (no rows)
┌─────────────────────────────────────────────────────┐
│ [fig] Band row                              [↑] [↓]  │     .sed-ex: 56 px still · name · dose; the row opens
│       3 × 12 reps · Red · Medium · rest 1:00         │     the dose sheet; ↑ / ↓ 48 px (off at either end)
│ [fig] Push-up                               [↑] [↓]  │
│       3 × 10 reps · rest 1:00                        │
└─────────────────────────────────────────────────────┘
[ + Add exercise ]                                           the picker (off at 12 a block or 40 in all)
[ + Add block ]  [ + Add cool-down ]                         a block asks its format first (the chooser, a sheet)
┌ .sed-foot (sticky) ─────────────────────────────────┐
│ About 13 min · 3 exercises · 9 sets      [ ✓ Save ] │     aria-live polite; `sed.totalNone` while empty
└──────────────────────────────────────────────────────┘
```
- **Block rows** (compact steppers, − · value · +, a tap on the value types it): Circuit — Rounds (`sed.rounds`), Rest
  between exercises (`sed.restMoves`), Rest between rounds (`sed.restRounds`); Intervals — Rounds, Work (`sed.work`),
  Rest (`sed.rest`) and the line `sed.turns`; Superset — Rounds, Rest after each round (`sed.restAfterRound`); Sets —
  none: each exercise's sets and rest are its own (`sed.setsHint`). A warm-up or cool-down (`sed.warmup`,
  `sed.cooldown`) starts as a circuit of one round, 0:10 between its exercises. The overline of a main block is
  `sed.block` ("Block 2 · Circuit"). A typed value kept in range says so under the rows (`valid.high` / `valid.low`,
  as in the dose sheet); the next step or a value in range clears it. An intervals block of one exercise read back
  (a library "10 × (0:20 on, 0:40 off)") shows its rest between intervals, the round rest, as its Rest.
- **A block's ⋯** (`blockmenu.*`): Change format (the chooser again, its primary Done) · Duplicate block (main blocks,
  while there is room) · Move up · Move down (among the main blocks) · Delete block (never the only main block; toast
  `sed.blockRemoved` with Undo).
- **Moving**: ↑ / ↓ within the block (`sed.up` / `sed.down` name them); `#sr-live` says `sed.movedUp` / `sed.movedDown`;
  at either end the other arrow keeps the focus. No drag.
- **Rows** name the exercise and its dose as the workout page does (§5.13: `wp.dose.*`, a band "Red · Medium", a weight
  through `format.fmtLoad`); a Sets row says its rest even with one set. The row's button reads `sed.exAria`.

**The dose sheet** (`.sheet--sed-dose`, a base sheet, title = the exercise's name; every change applies at once and the
page behind follows): a 56 px still and How to (`sed.dose.howTo`: the exercise sheet above it); Measure Reps · Time
(`sed.dose.measure`; not in Intervals, whose exercises run on the block's Work and Rest: `sed.dose.byBlock`); Sets
1–10 in a Sets block, else "Set by the rounds: 3" (`sed.dose.setsByRounds`); Reps 1–100 (with `sed.dose.perSide` for
an each-side exercise) or Time 0:05–10:00; Each side (`sed.dose.eachSide`, a switch); Weight for a dumbbell or kettlebell
exercise — No weight, your weights as chips ("8 kg", "2 × 8 kg" with a pair), Another weight (a stepper in the
Weight step, Settings › Strength) and Two dumbbells (`sed.dose.pair`) — or Band (mini-band) — No band chosen, your bands
as chips with their colour dot ("Red · Medium"), a level alone ("Medium band") while none of your bands stands for it;
with none listed (or that kind switched off in My equipment) `sed.dose.noBands` / `sed.dose.noWeights`. A weight is one
weight until the rider switches Two dumbbells on, except for an exercise done with a dumbbell in each hand — both sides
at once and no kettlebell instead (the floor press, the Romanian deadlift, the standing press, the curl) — whose chips
read "2 × 8 kg" while My equipment says the dumbbells come in pairs; a goblet squat (a dumbbell or the kettlebell at the
chest), a one-arm row (one side at a time) and a kettlebell are one. Replace keeps the weight, as a pair only for such
an exercise. Rest after each set 0:00–10:00 in a Sets block; "Last time: 3 × 12 · 8 kg · Tue 24 Nov" (`sed.dose.last`)
when the exercise was done before (an each-side exercise counts each set once: "3 × 8 each side"); last, Replace (the
picker, titled `sed.replace`; `#sr-live` `sed.replaced`) · Duplicate · Remove (`sed.removed` with Undo, 10 s; the toast
goes when the editor closes). The sticky footer holds the primary Done alone (48 px in short windows and the landscape
side sheet), so the controls keep the room.

**The picker** (`.sheet--picker`, full height, a base sheet, `picker.title`): the catalogue's search (4.6: §7.78),
equipment and area chips (compact rows), Only what I have (`equipSheet.onlyMine`, the switch remembered on this phone in
`momentum.ui`), the count (when the switch hides every match, `equipSheet.noneFits` under it), then rows — 48 px still ·
name · "Body weight · 3 × 12" · Yours (`myex.tag`) for your own · a 48 px ⓘ (`picker.info`: the exercise sheet above,
whose primary Add to workout, `picker.add`, adds the exercise shown) — and last Your own exercise (`picker.own`: its
sheet above; saved, it is added). A tap adds the exercise with its default dose for the block's format (§7.36.1), closes
the picker, focuses the new row and `#sr-live` says `sed.added` ("Added Push-up.").

**Save** (the sticky Save): the checks of §7.36.1 in order — the name's line under the name (`sed.err.name`, the focus
moves there), an empty block's under its block (the focus moves to its Add exercise), the workout's own above the footer
(`sed.err.tooMany`, `sed.err.tooManySets`, `sed.err.tooLong`, `sed.full`; the page scrolls it into view and the focus
moves to Save); the rider's words are kept. From then on the lines follow every change: a block's line moves with its
block and goes once it has an exercise or is deleted, the workout's own line goes once it is fixed. Saved: a new
workout gets an id `sw-…` and goes first in My workouts, an edited one stays in its place; `#sr-live` says
`sed.saved`; the editor closes to its workout page — a new one, or one opened from Add to a workout…, takes the
editor's history entry (Back then returns where the rider came from), an edit opened from its page steps back to it. A
library saved by a newer Momentum refuses (`wt.kit.readonly`); a write the phone refuses says why (`wt.kit.full`,
`err.generic`) and the draft stays.

**Leaving** with unsaved changes asks `wo.my.leave.*` (Discard · Keep editing), from the top bar's Back, Android's Back
and the browser's Back: a back guard (js/ui/back-guard.js, its own history entry, as the player's) catches the system
Back, a sheet open first closes; the question is a sheet without a history entry (it may open from a Back, without a
tap). Without changes Back just leaves. A draft the app takes away (a ride that starts on its own pins `#/ride`) comes
back at the next visit of the same editor address, for 6 hours. An unsaved draft is also kept in the tab
(sessionStorage `momentum.editDraft`, per editor address, for 6 hours), so a reload — or Android discarding the page in
the background — brings it back as it was (the exercise an Add to a workout… put in is not added again); Save, Discard
and a draft changed back drop it. Add to a workout… on a draft kept for that workout (by the tab or the app) adds its
exercise to it.

**Your own exercises** (the Workouts tab's ⋯ and the catalogue's ⋯: Your own exercises, `myex.menu`): the list
(`.sheet--myex-list`, a base sheet: `myex.lead`, rows with a still, the name, "Body weight · 3 × 10", edit and delete;
New exercise, off at 50 with `myex.full`; `myex.empty` while there is none). The sheet (`.sheet--myex`, `myex.newTitle` /
`myex.editTitle`): Name (required, ≤ 40, `myex.err.name`) · Equipment (`myex.equipment`: chips Body weight · Band ·
Mini-band · Dumbbells · Kettlebell · Chair · Other) · Measure · Each side · Looks like (`myex.looksLike`: a grid of the
suggested figures — Squat · Hinge · Lunge · Push · Pull · Press · Plank · Carry · Jump · Stretch, `myex.pattern.*`, each
the figure that says the movement best while it is drawn (a row for Pull, a jumping jack for Jump), else the first
catalogue exercise of that movement whose figure is drawn; a movement without one yet is left out; More… shows every
catalogue figure by name) · Areas
(optional chips) · Tips (optional, 3 × ≤ 80); primary Save. It is read and saved through exercises.validateOwnExercise
(its pattern is the movement picked in Looks like — Jump is a jump, which counts toward a strength day, though a
jumping jack draws it — else the figure's exercise's); saving it also refreshes the copy your workouts carry, so a
renamed exercise reads the same everywhere. One used in a workout cannot be deleted: `myex.inUseTitle` /
`myex.inUse` ("Used in Upper body 20 and Legs 15. Remove it there first."); otherwise Delete asks first
(`myex.deleteConfirm`). 4.4: Film it is its first row (§7.77), and after Each side come its usual sets, reps or seconds, and
rest (the words of the dose sheet).

**My equipment** (`.sheet--equipment`, a base sheet: the Workouts tab's ⋯ — it replaces 2.0's chips sheet there — the
catalogue's ⋯ and Settings › Strength's row, whose value is `equipmentRowValue()`: "1 band · 4 dumbbells", "Bands · 4
dumbbells" for a kind switched on with nothing listed, "Body weight only"):
```
My equipment
Body-weight exercises need nothing. Tell us what else you have, and we'll …    .sheet__lead
│ Mat                                                    ( ) │   switch rows (props)
│ Chair or bench                                         ( ) │
│ Door anchor for bands                                  ( ) │
│ Bands                                                  (●) │   a switch per kind: the 2.0 chips' answer
│   (●) Red · Medium                          [edit] [delete] │   a drawn colour dot, never the colour alone
│   [ + Add a band ]                                          │   → the band sheet above
│ Mini-bands · Dumbbells · Kettlebells                    ( ) │   Dumbbells: chips 2 4 6 8 10 12 15 20 24 kg
```
- The switches are My equipment's kinds and props; a kind switched off keeps its list for later but counts nowhere —
  not in the row's value or the hub's Strength line, not for Only what I have, not in the dose sheet's chips and not in
  the loads a workout resolves (its hint, or a level alone, as with nothing listed); all kinds off is "body weight
  only" (still an answer: the first-visit card of §5.13 never comes back). Chair or bench is both props.
- **The band sheet** (`.sheet--eqs-band`): Colour (nine chips, each a dot and its name) · Strength (Extra light …
  Extra heavy) · Label (optional, ≤ 20; `equipSheet.labelHint`); Save. A band reads "Red · Medium · {label}"
  (`equipSheet.bandLabel`). Delete: `equipSheet.bandRemoved` with Undo. At 8 bands (6 mini-bands) the add button gives
  way to `equipSheet.bandsFull`.
- **Weights**: chips in the units shown (imperial 5 10 15 20 25 30 35 40 50 lb; kettlebells 4 6 8 12 16 20 24 32 kg,
  imperial 9 13 18 26 35 44 53 70 lb), each a toggle, the label through `format.fmtLoad`; Other… (`equipSheet.other`:
  a stepper in the Weight step, Add); I have them in pairs (`equipSheet.pairs`); at the cap `equipSheet.weightsFull`.
- Every change saves at once (`ctx.library.update`, validated); a library saved by a newer Momentum is shown, refused.

**Only what I have** (`equipSheet.onlyMine`, a switch row with `equipSheet.onlyMineSub`; in the Library's strength list,
the catalogue and the picker; on by default once My equipment says anything, then the rider's choice on this phone): an
exercise shows when its kind of equipment (or its alternative) is his, body weight always; a workout when every kind it
uses is his — for an exercise that takes either (a goblet squat: a dumbbell or a kettlebell), one of them, so
Kettlebell 15 needs only a kettlebell and its words say so. Props never hide anything — the rows' tag "needs dumbbells"
(`equipSheet.needs`, text, not colour; the strength rows of the tab, My workouts and the Library) and the workout page's
`wp.needs` say them. Nothing left: `equipSheet.noneFits`. Your own exercises sit in the catalogue's grid with Yours
(`myex.tag`).

**Windows**: 360 × 640 and 390 × 844 a scrolling page above the sticky footer; 844 × 390 the centred 640 px column, the
footer in it; short windows the same, the footer slimmer. Toasts sit above the footer. Sheets as §3.8.

### 5.16 Player (`#/train`; 2.0)
Everything the rider sees during a strength workout, built to be read and tapped from 2 m away with the phone propped up.
`js/ui/views/train.js` draws it; every word and number of a frame, and what each tap does, comes from the player's model
(`js/ui/strength-live.js` playerModel, its copy in the H8 block, §9.23); the engine and its timing are §7.37. The route
is pinned while a workout runs or is paused (app.js pinRoute) and the tab bar hides (§3.2); a finished or discarded
workout leaves it (the summary, or the Workouts tab). Styles: `css/player.css`, tokens only.

#### 5.16.1 Frame (portrait 390 × 844)
```
┌ header 56 ───────────────────────────────────────────┐ 40 px ring: planned work done · clock 28/800 (pauses
│ ( ◔ )  12:40                           [♥ 132] [⋯]   │ excluded) · "Exercise 3 of 8 · about 11 min left" 13 px
│        Exercise 3 of 8 · about 11 min left           │ (the second part dropped in a narrow column) · heart rate
├──────────────────────────────────────────────────────┤ with a strap · ⋯ (How to do this exercise · Workout options)
│ ▆▆▆▆▨▆▆▭░░░░░░░░░░░░░░░░░░░░░░░░░░░                  │ bar 8: one segment per work set — done (sunset), skipped
├──────────────────────────────────────────────────────┤ (hatched), current (outlined, filling), next (track)
│ ┌ stage ───────────────────────────────────────────┐ │ up to 400 px (≈ 47 %; 250–278 at 360 × 640), --c-stage,
│ │                 the moving figure                │ │ radius 24, the figure ≤ 86 % of it; a Done target in rep
│ └──────────────────────────────────────────────────┘ │ sets
│ SET 2 OF 3 · ROUND 1 OF 3                            │ overline 11 px (the round part dropped past 200 px)
│ Push-up                                              │ name 24/800, wraps, never ellipsized
│ Usual: 3 × 6–12 reps  (or "Last time: 12 reps · 8 kg") │ 13 px text-2
│                                                      │ free space (a tall phone) sits here
│ ┌ Done (primary) ──────────────────────────────────┐ │ 144 px (120 under 700 px tall): numeral 64/800 · unit
│ │  12 reps  [Left]                      ✓ Done     │ │ 17 · side pill · label 22/800
│ └──────────────────────────────────────────────────┘ │
│ [⏮ Back]      [   ❚❚  Pause   ]       [⏭ Skip]      │ controls 64: 1fr 2fr 1fr, labels under the side icons
└──────────────────────────────────────────────────────┘
```
One primary per screen: the Done block (gradient) in a rep set, the get-ready, a set waiting for Start and "Time · tap
Done"; a timed set's timer is not a button (Done early is), and a rest has none. Toasts never cover the Done block or
the controls: under the header in portrait, over the stage in landscape, over the header (clear of ⋯) in short windows.

#### 5.16.2 Get ready
The stage shows the first exercise in its start pose (still: PLAN §8.1, "rests and get-ready show the next exercise's
start pose"); overline "Get ready", the name, the first set's target and its "Usual" or "Last time" line. The Done block
holds the countdown ring (88 px, numerals 40) and "Start now" (a tap ends the get-ready). Under the card: "Keep this
screen on. If it goes off, the next exercise waits for you." for the rider's first three workouts and whenever the wake
lock was refused, "Start light. Stop if anything hurts." before his first workout, and two links — Workout options
(§5.16.10) and Spoken updates with its value (one tap turns the voice on or off). Get ready Off: the first set starts at
once (a timed one after its 3 s lead-in).

#### 5.16.3 A rep set
- **Wait for Done** (default): the figure loops one rep per tempo; an each-side exercise shows the side pill (Left,
  Right) and the figure works that side, its own (2.1: "Left" shows the figure working its left side, never a mirror
  image of the rider). Each figure is drawn working one side and is mirrored for the other (`DRAWN_SIDES` in
  `js/ui/strength-live.js`): drawn on its right — every side view, whose near limbs are the figure's right (the
  reverse lunge's front leg, the dead bug's and the bird dog's reaching leg, the stretches' and the row's working
  side), and the band lateral walk, which leads with its right leg — and so mirrored for Left; the side plank, held on
  its left forearm, mirrored for Right. **Done** — the 144 px block, or a tap anywhere on the stage (the same action,
  not a second button in the tab order, behind the same 600 ms debounce: a double tap that lands once on each logs one
  set) — logs the target reps and moves on: to the right side at once, else to the rest, else to the next exercise.
- **End on their own** (Workout options › Rep sets): the set starts like a timed set (a 3-2-1 when no countdown came
  before it); the block reads "Ends on its own · tap to end now" over the numeral, with a thin bar that fills until the
  set ends by itself (reps × tempo + 5 s per side); a tap on the block or the stage ends it now. The rest's "what you
  did" row fixes the count.
- An each-side exercise played as one set (the 7-minute circuit's lunge, Core 10's dead bug and bird dog) has its
  figure mirrored on every other loop.

#### 5.16.4 A timed set
- The block becomes the timer: "0:24" (64/800) over a 6 px bar that fills, and under it **Done early** (a 56 px button,
  not primary), which logs the seconds held. Holds keep the hold pose still; cardio loops at ≈ 1 Hz.
- **Lead-in:** when no countdown of 5 s or more came just before the set (after a rep set, a skipped rest, a Start or a
  Resume), the block counts "Starts in 3 · 2 · 1" first; a tap on it starts the set now.
- At 0:00 the set moves on (Move on by itself); with it off the block becomes the primary "Time · tap Done" over 0:00,
  and the next timed set after a rest waits for Start (§5.16.7).

#### 5.16.5 Switch sides
Between the two sides of a timed (or end-on-their-own) set: overline "Switch sides", the target with "Right", the
figure in its start pose for the right side (§5.16.3's rule: as drawn, the side plank mirrored), and the block
counting 5 → 1 with "Start now" (a tap starts the right side now; not primary).

#### 5.16.6 Rest
- The stage gives way (portrait) to the overline — "Rest", "Rest · next exercise", "Round 2 of 3 next", "Next:
  cool-down" — and the 200 px ring (180 under 700 px tall) with the time left (56/800: 28 % of the ring, in every
  layout); the ring empties as the rest runs. Where the room is short (a "what you did" row that wraps, a small window)
  the ring shrinks to the room left, never over the overline or that row.
  **−15 s / +15 s** sit beside it (56 px round buttons, 300 ms debounce): the rest stays within 0:00–10:00, and −15 s with
  15 s or less left ends it.
- **What you did:** the set just done, fixable — "Push-up · set 2 of 3", [−] 12 reps [+] (0–200; 0 marks it skipped), or
  the seconds ±5 for a timed set, and the weight or band chip, which opens a picker of the kind the exercise holds
  (`loadChoices` in `js/ui/strength-live.js`): your bands — your mini-bands for a mini-band exercise — then the five
  levels, a pick logged as the band's level and colour (records copy them, never the band's id); or your dumbbells —
  your kettlebells for a kettlebell exercise, and for one that takes either when its workout holds the kettlebell
  (Kettlebell 15's goblet squat) — and a stepper in the weight step. A changed load carries to the later sets of that
  exercise.
- **Next up:** a 72 px still of the next exercise in its start pose, "Next · set 3 of 3", its name and target ("12 reps
  · Light band").
- The right control reads **Skip rest**; `count` beeps at 3, 2, 1 before the next set.

#### 5.16.7 Waiting for Start: after an away, with Move on by itself off, after a restore
- **After an away** (the screen went off, another app, a stalled page — §7.37's away rule): nothing new starts while the
  rider is away. On his return the overline reads **"Welcome back"** over the set that waits: a timed set (or a rep set
  that ends on its own) shows the primary **Start** over its target ("0:30 ▶ Start"); a rep set that waits for Done has
  already started from the return (Done as usual). If a timed set ended while he was away, its "what you did" row is
  there to fix it. A toast (6 s) after 10 s or more away: "You were away for 1 minute 20 seconds. The rest ended;
  Bodyweight squat waits for you." or "… Your plank ended at 0:30: fix it below if you stopped early." The overline goes
  back to the set's own at the first tap.
- **Move on by itself off:** the same Start, with the set's own overline. **A restored workout** comes back paused
  (§5.11); after Resume a timed set waits for Start.

#### 5.16.8 Controls, the stage, the keyboard and Back
- **Back** (in a rest: the set just done; in a work set: the previous set; a timed set more than 3 s in: restart it;
  disabled on the first set) · **Pause** (white, 600 ms debounce; the figure freezes mid-rep and the paused sheet opens) ·
  **Skip** (a work set → skipped, its own rest dropped, the toast "Set skipped" with **Undo** for 6 s; a get-ready,
  rest or switch → ends now). Each label and accessible name is the model's ("Skip rest", "Restart this set" …).
- The whole stage is a Done target whenever the Done block's action is Done or Start (rep sets, "Time · tap Done", a
  set waiting for Start), never in a timed set (Done early is a deliberate tap).
- Desktop keys: Space Pause / Resume, Enter the Done block, → Skip, ← Back — also after a click, which leaves the
  focus on the control clicked; a control reached with Tab keeps its own Space and Enter, and an open sheet keeps the
  keys.
- **System Back** never leaves a live workout (the guard of §7.11 as `createBackGuard`, armed while the workout runs or
  is paused, released when it ends): while running, the sheet "Workout in progress — Pause first, then hold Finish to
  end it." (Keep going · Pause workout); while paused, the toast "Your workout is paused. Hold Finish to end it."; an
  open sheet closes first.

#### 5.16.9 The paused sheet, Finish and Discard
- **Paused sheet** (base, not dismissible; the player dims behind it): "Paused · 12:40" — "Full body circuit · exercise 5
  of 6"; TIME · SETS 4 OF 21 · REPS 39 · KCAL 7 est. (four columns, two in a narrow sheet; reps only for a workout with
  rep sets; kcal from the rider's weight); a line after the idle pause or a restore; **Resume** (primary); **Hold to
  finish** (1,200 ms); **Skip this exercise (3 sets left)** (with the same 6 s Undo); ⋯ How to do this exercise ·
  Workout options · Discard workout. After 10 minutes: the card "Still there? You've been paused for 10 minutes." with
  **Finish and save** (one tap). After 60 minutes the workout is saved on its own (§7.37). For the Pause debounce
  (600 ms) after it opens the sheet takes no press: the second tap of a double tap on Pause lands where it opens (its
  last row lies over the Pause control).
- **Finish** (a completed hold, Finish and save): no set done yet → "Nothing to save yet" (Keep going · Discard); under a
  minute of active time → "That was a short one (0:45). Save it anyway?" (Discard · Save); else it is saved. A plain tap
  on Hold to finish asks first ("Finish this workout? 12:40 · 7 sets will be saved.", or the question above). Saving and
  discarding go through the run (ctx.train): the summary opens, or the Workouts tab with "Workout discarded" and Undo.
- **Discard workout** asks "Discard this workout? 12:40 of training will be deleted." (Keep workout · Discard).

#### 5.16.10 Workout options sheet (`js/ui/workout-options-sheet.js`)
Opened from the get-ready's link, the player's ⋯ (and the paused sheet's), and the Workouts tab's ⋯ (§5.13). Five rows,
saved at once: **Get ready** (Off · 5 s · 10 s · 15 s) · **Move on by itself** (switch) · **Rep sets** (Wait for Done ·
End on their own, a radio pair) · **Spoken updates** (switch, the app's one voice setting) · **Moving pictures** (Moving ·
Still). Each row has its help line. During a workout a lead line says "Changes apply from the next set." and the engine
takes Get ready, Move on by itself and Rep sets from the next set (StrengthRecorder setOptions); Moving pictures turns
the stage still or moving at once. From 2.1 the same rows make Settings › Strength. 3.4 adds **Switch sides** after Get
ready; 3.6 **− and + buttons** after it (1–60 s, a − · value · + stepper: the seconds the rest's and a timed set's −
and + move, §7.65).

#### 5.16.11 The end
"Workout done" with the check in --c-ok fills the stage for 1.2 s (the done chord plays), then the workout is saved and
its summary opens (`#/ride/<id>?new=1`, §5.17). Back still works during those 1.2 s (to the last set).

#### 5.16.12 Layouts
The layout follows the player's own frame, not the device: split screen and pop-up views count.

| Window | Layout |
|---|---|
| Portrait (390 × 844; 360 × 640) | §5.16.1; Done 144 (120 under 700 px tall), rest ring 200 (180) |
| Landscape (≥ 700 × ≤ 520, wider than tall; 844 × 390) | two columns: the stage a ≈ 366 px square on the left (a rest shows the next exercise there, its next-up card over the stage's foot; the get-ready's lines and the "what you did" row of a set that ended while away go there too; the figure then stands above the card, whole); header 48, bar, the card, the 112 px Done block (a timed set: the timer and Done early side by side) and 56 px controls on the right; rest ring up to 150 with ±15 s beside it and a one-row fix row; under 400 px tall (a 360 px phone turned, or longer words at 390) the get-ready's links stay in ⋯ |
| Short windows (under 560 px tall: 412 × 430, 360 × 400, 455 × 412) | a 96 px still beside the name (a still: start pose), header 48, Done 104 (88 on the get-ready with its lines), ring up to 140, controls 56; the next-up card on one line; the get-ready's links stay in ⋯ |
| Pop-up view (under 360 px tall: 360 × 320) | no stage; Done 88, ring up to 112, the next-up card on one line beside the "Fix" chip, which shows the fix row in the ring's place |

Rotation or a resize never restarts a set or changes what is logged.

#### 5.16.13 The figure on the stage
Mounted with the exercise's tempo, so one loop is one rep (the engine's own timing): at each set start the figure goes
to phase 0 and plays; Pause freezes it mid-rep; get-ready, rests, a switch, a lead-in and a set waiting for Start show
the start pose, still; a timed set at 0:00 stays where it stopped. An each-side set's figure works the side its pill
names, the figure's own (2.1, §5.16.3: mirrored for Left, the side plank for Right); the rest's next-up still and the
switch follow the coming side. One moving figure at a time (a sheet's figure moves, the covered player's waits).
Moving pictures Still, or the phone's reduced motion: the start and end poses side by side (§7.39). An exercise
without a figure yet shows a quiet dumbbell icon on the stage.

#### 5.16.14 Accessibility
One hidden `h1` "Workout in progress". The work card is a group named "Set 2 of 3. Push-up. 12 reps. Last time 12 reps,
8 kilograms." and the rest ring "Rest, 40 seconds left. Next: push-up, 12 reps." (each refreshed at most every 5 s); the
Done block is named "Done, push-up, set 2 of 3" (the stage is the same action, not a second button); ±15 s "15 seconds
less" / "15 seconds more"; the fix buttons "One rep fewer" / "One rep more". #sr-live is the cues' (§7.37): set starts,
switch sides, rest starts, paused / resumed, workout done — never countdown seconds. Targets: Done ≥ 88 px tall in every
window, ±15 s 56 px, controls ≥ 56 × 72 px, links and chips 48 px hit areas. Rests can be paused, extended and skipped
and Move on by itself can be turned off (WCAG 2.2.1); rest and work never differ by colour alone (the overline, the
layout and the voice say which).

### 5.17 Strength summary and detail (2.0)
Written by H10 (the build plan §4.8), who also amended §5.4–5.6 and §7.14. Records of every non-ride kind open here from
`#/ride/<id>` (§3.2): `views/detail.js` reads the record and hands it, with its streams and the history, to
`views/strength-detail.js` (`renderStrengthSummary` / `renderStrengthDetail`); until the record is read the shell's top
bar has no title, so a workout never flashes "Ride saved". Styles `css/strength-log.css`; copy §9.25. The page draws
itself again when a restore or the repair pass (D32) rewrites the record.

**Summary** (`#/ride/<id>?new=1`, opened by the player's save — `persistStrength` replaces the `#/train` entry; the
summary is never marked `overRide`, the player's guard being `{ trainGuard }`):
1. `.topbar`: ✕ · "Workout saved" (16 px `i-check` in `--c-ok`) · share → sheet "Copy summary text" (2.3 adds the
   picture and the workout itself). ✕ and Done go back where the workout started (the entry under the summary: its
   workout page, the tab, Ride home), else to `#/workouts`.
2. `.celebrate` — exactly one header, first match; a demo record is always plain:

| Priority | Condition | Medal | Overline | Headline | Sub |
|---|---|---|---|---|---|
| 1 PR | an exercise best of this workout (PLAN §2-A #33: reps at the same or a heavier load, a hold, a weight, a band; strictly greater; never a set that ended while away) — the first in the order reps, hold, weight, band | trophy | "NEW PERSONAL BEST" | "Push-up · 15 reps" / "Plank · 1:20" / "Goblet squat · 16 kg × 10" / "Band row · Heavy band" | "+2 on your best" / "+0:10 on your best" / "+2 kg on your best" / "Up from Medium band" |
| 2 Goal | every planned set done (a skipped set, Hold to finish or an early save breaks it) | target | "WORKOUT COMPLETE" | the workout ("Full body circuit") | "All 21 sets" |
| 3 Weekly goal | this workout took the week to the weekly goal (its work time, R2) | ring | "WEEKLY GOAL" | "150 of 150 minutes" | "Done with 2 days to spare" |
| 3a Strength goal (2.1) | this workout took the week to the strength-days goal — once a week, on the workout that made it (§9.25.1, D38) | dumbbell | "STRENGTH GOAL" | "2 of 2 days" | "Done with 3 days to spare" |
| 4 Streak | a day-streak or goal-streak milestone (§7.14) | flame | "STREAK" | "7 days in a row" | "Best: 9 days" |
| 5 Plain | anything else; every demo record | none | — | the insight title ("Good work.", the first workout "Your first workout. Good start."; demo "Demo workout.") | name + date (demo: "Demo workouts aren't counted in your progress.") |

   Under it `.celebrate__sub`: the name and "Wed 25 Nov, 19:00" with the rename pencil.
3. `.big3`: TIME (active: work, get-ready, side switches and each rest up to its plan + 60 s) · REPS (SETS when no set
   counts reps — holds and timed sets) · KCAL with `.tag--est`; without calories the average heart rate, else
   EXERCISES — a tile never shows "--". Caption: "Volume 4200 kg · paused 1:05" (volume only with weights, through
   `fmtLoad`), "Volume 4200 kg", or "Elapsed 26:30 · paused 1:05"; none when nothing was paused and nothing weighed.
4. "How did it feel?" — the five chips of §5.4.2 item 6, placed here because a workout's training load comes from it:
   a rating stores the session-RPE load, 100 × active hours × (RPE ÷ 10)² (`loadSource` `rpe`); clearing it gives back
   the load estimated from the workout's intensity (RPE 3 / 5 / 7 for easy / steady / hard, `est`), never none. Nothing
   else of the stored summary changes (its heart rate and calories need the streams and the profile).
5. **Workout card** (`.wo-sum`, the ride's): "Full body circuit · completed" (`i-check`), "Core 10 · stopped at
   exercise 3 of 5" (the exercise of the last set logged, numbered as the player's header numbers them) or "Full body
   circuit · 2 sets skipped" (`i-dumbbell`); the bar, one segment per planned set (each side counts, as logged): done
   filled in brand, skipped hollow, not reached dim; "18 of 21 sets · 16:25" (done of planned · active time).
6. **Exercises** (`.ssum-ex`): one row per exercise, in the order first done — the name (+ `.badge--pr` "PR" for a best
   of this workout) · its sets "12 · 12 · 10 reps · 8 kg" (holds "0:30 · 0:30"; each side "8 / 8"; a skipped set "—";
   changing weights "up to 10 kg"; a pair "2 × 8 kg"; a band "Medium band", "Blue band" once its colour is known) ·
   "Last time: 10 · 10 · 10 reps" (the newest earlier workout with that exercise). Each row is a button (chevron) to the
   **set editor** (`.sheet--sets`), read-only on a demo record: the exercise as title, the lead "Fix what you did.
   Totals and bests follow.", one block per set in the order done ("Set 2", "Set 2 · Left") with 48 px steppers — reps
   (0–100) or seconds (steps of 5, shown m:ss), and the weight (0.5 kg or whole pounds, through `fmtLoad`; a pair
   reads "2 × 8 kg" as its row does, the stepper moving one dumbbell) or the band
   level (Extra light … Extra heavy). Done, or closing the sheet, saves once: each changed set's status follows (0 →
   skipped; a hold short of its target → partial), the summary is derived again with the rider's profile and the
   record's streams (the rating kept), the exercise bests are worked out again against the earlier workouts (the week
   and streak achievements stay), toast "Sets updated".
7. `.ach` strip (only with ≥ 1): one card per best ("Push-up" · "15 reps" · "+2 on your best"), the weekly goal ("This
   week" · "150 of 150 min" · "Weekly goal done"), 2.1 the strength goal whatever the header ("This week" · "2 of 2
   days" · "Strength goal done", §9.25.1), a streak ("Streak" · "7 days" · "Best: 9 days").
8. `.insight`: the title (hidden when the header is plain, which already shows it) and one sentence from the sets —
   the biggest gain in reps on one exercise against last time with as many sets ("6 more reps on push-ups than last
   time.", the exercise's spoken form), else a hold best ("Your longest plank yet."), else none.
9. **Heart rate** (with ≥ 60 s of strap readings): Avg · Max · % of max (avg) · `.dq` "From your strap".
10. Notes (saved on blur and when the page hides).
11. **About this data**: the calories as the summary computed them (`kcalSource`: "Calories from your heart-rate
    strap." / "Calories estimated from the workout's intensity and your weight (78 kg)." / without a weight "Add your
    weight in Settings to see calories."), "A rest counts up to 1 minute longer than planned.", "Your weekly minutes
    count the time you were exercising." (R2 = c, §7.38), the strap ("Polar H10 · HRS").
12. `.btn--danger` "Delete workout" (confirm "Delete this workout? You can undo for 10 seconds." → `#/workouts` from
    the summary, `#/history` from the detail, toast "Workout deleted" with Undo, which puts the record and its streams
    back and, while that page still shows, opens the workout again). `.sticky-cta`: primary Done. ("Resume workout"
    after Hold to finish comes later.)

**Detail** (`#/ride/<id>`): items 3–12 without the celebration and the sticky bar; under the top bar "Fri 27 Nov ·
07:00–07:08 · Strength" and the badges PR · GOAL (every set done) · DEMO. `.topbar` back · name · ⋯ (Rename · Do it
again · Copy summary text · Delete workout); the footer adds a ghost "Do it again" above Delete: the workout's page
(`#/workout/<id>`, a library or own workout), or — a workout no longer known — the player straight from the workout the
record kept. Rename ("Workout name", 40 characters): an empty or unchanged field keeps the automatic name.

**Names**: a workout record's name is its typed name, else its workout's (an own workout's, a library workout's), else
"Morning / Lunch / Afternoon / Evening / Night workout" by the local start hour (the ride names' hours).

**Another kind** (a newer Momentum's; 2.4's timed cardio until 2.4 draws it): named "Activity", head "… · Activity",
TIME · KCAL (est.), notes, About "Saved by a newer version of Momentum: its details show there.", rename ("Activity
name"), delete ("Delete activity", "Activity deleted"). Never rated, never rewritten.

Layout: one column (`.page`), the centred 640 px column in landscape as §5.4; the set editor is a bottom sheet in
portrait and the side sheet in landscape (§3.8). Every text through the H10 block; no number beside a literal unit.

---

## 6. Metric placement matrix

Columns: **Main** = live Main page (portrait; landscape differences noted) · **Nums** = All numbers page ·
**Graph** · **Laps** = Laps page / lap toast · **Summary** = summary and detail · **Hist** = history row ·
**Prog** = Progress. The *key* is the `data-metric` value and the explain-sheet key (§9.6).
**"est." rule:** a value is *estimated* when it is derived from estimated power (resolved power source =
`estimate`) or from virtual speed. Show `.tag--est` (a) on the hero label, (b) on each All-numbers label,
(c) once on any card / section title whose numbers all depend on it, (d) after standalone values (history KPI,
records rows, celebration headline). Toasts and the lap banner omit the tag; speech says "about". Exports carry the
raw numbers: the CSV column `power_source` says `estimate`, and a TCX with estimated power puts "Power estimated from
cadence × knob level by Momentum." in the activity `<Notes>` (TCX has no per-sample flag), so Strava / Garmin users
can see where the watts came from.

Formatting: integers have no thousands separator below 10 000; decimals use `Intl.NumberFormat` with the phone's
locale (`navigator.language`: decimal comma on a de-DE phone); date words follow the English UI with day-first
'en-GB' patterns (`DATE_LOCALE`: "Wed 25 Nov", "November 2026" — History, Detail, Progress, and the home greeting date
and week-strip letters) while the 12 / 24-hour clock follows the phone; times are `m:ss`
below 1 h and `h:mm:ss` above; `null` → `--` (text-3); a real zero → `0`.

| Metric (key) | Label | Unit · decimals | Main | Nums | Graph | Laps | Summary | Hist | Prog | est. | When unavailable |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Moving time (`movingTime`) | "Time" / "Moving time" | m:ss | header clock (landscape: in ring); hero or tile of a custom layout (slot key `time`, §5.2.3) | This ride | axis | lap time | big3, laps | meta | totals, Longest ride | no | always |
| Elapsed (`elapsed`) | "Elapsed" | m:ss | — | This ride + group meta | — | — | big3 caption "Elapsed 41:12 · paused 2:05" | — | — | no | always |
| Paused (`paused`) | "Paused" | m:ss | pause timer | This ride | gaps | — | big3 caption | — | — | no | 0:00 |
| Power 3 s (`power`) | "Power" | W · 0 | **hero** | Right now | power lane (1 s values) | — | chart | — | — | yes | no source → `--`; hero falls back (§5.2.3) |
| Power 30 s (`power30s`) | "Power 30 s" | W · 0 | — | Right now | — | — | — | — | — | yes | `--` |
| Avg power (`avgPower`) | "Avg power" | W · 0 (zeros included) | hero foot "avg 168" | This ride | — | avg W | Power card, laps, big3 fallback, sofar | KPI "171 W est." | — | yes | `--` |
| Max power (`maxPower`) | "Max power" | W · 0 | — | This ride | — | — | Power card | — | — | yes | `--` |
| W/kg (`wkg`) | "W/kg" | 1 live, 2 summary | — | Right now | — | — | Power card (avg), best efforts | — | records | yes | needs power |
| % of FTP (`pctFtp`) | "% of FTP" | % · 0 | hero foot "89% FTP" | Right now | — | — | — | — | — | yes | no FTP → hidden |
| Weighted power (`np`) | "Weighted · NP" | W · 0 | — | This ride | — | — | Power card, laps | — | — | yes | `--` for the first 30 s |
| Intensity (`if`) | "Intensity · IF" | 2 | — | This ride | — | — | Power card | — | — | yes | no FTP → `--` |
| Training load (`tss`) | "Training load · TSS" | 0 | — | This ride ("so far") | — | — | Power card, insight | — | fitness chart, Highest load | yes | no FTP → RPE load "from your effort rating" (§7.14); neither → `--` |
| Variability (`vi`) | "Variability · VI" | 2 | — | This ride | — | — | Power card | — | — | yes | `--` |
| Work (`kj`) | "Work" | kJ · 0 | landscape kcal foot | This ride | — | — | Power card | — | Most work | yes | `--` |
| Power zone (`powerZone`) | "Z3 Tempo" / full sentence | — | pill, bar, descriptor | Right now (wide) | bar colours | — | — | — | — | via hero | no FTP → hidden |
| Time in power zones (`timeInZones`) | "Time in zones" | m:ss + % (largest remainder) | — | This ride (mini) | below chart | — | Zones card | `.zmix` | Minutes per week (stack) | yes | no FTP → HR zones; neither → hidden |
| Best efforts (`bestEfforts`) | "Best 5 s · 1 min · 5 min · 20 min · 60 min" | W · 0 (+ W/kg 2) | live PR cue | This ride (1, 5, 20 min) | — | — | table, celebration | PR badge | Records | yes | `--` + "after 5:00" until the window elapsed |
| Power curve (`powerCurve`) | "Power curve" | W | — | — | — | — | card | — | card | yes | "Power records need power data." |
| FTP suggestion (`ftp`) | "FTP" | W · 0 | — | — | — | — | suggestion card | — | suggestion + FTP card | yes | hidden |
| Cadence (`cadence`) | "Cadence" | rpm · 0 | big tile b1 | Right now | cadence lane | avg rpm | chart lane | KPI fallback | — | no | no sensor → slot reassigned |
| Avg cadence (`avgCadence`) | "Avg cadence" | rpm · 0 (zeros excluded) | b1 aux "avg 82" | This ride | — | ✓ | Cadence card, laps | — | — | no | `--` |
| Max cadence (`maxCadence`) | "Max cadence" | rpm · 0 | — | This ride | — | — | Cadence card | — | — | no | `--` |
| Revolutions (`revolutions`) | "Revolutions" | 0 | — | This ride | — | — | Cadence card | — | — | no | `--` |
| Knob level (`level`) | "Level" ("Resistance" on controllable bikes) | /N · 0 | big tile b2 + stepper | Right now | level lane (step) | — | chart lane | — | — | no (entered) | always (last level) |
| Avg / max level (`avgLevel`, `maxLevel`) | "Avg level" / "Max level" | 1 / 0 | — | This ride (avg) | — | — | Cadence card | — | — | no | `--` |
| Time per level (`timePerLevel`) | "Time per level" | m:ss | — | — | — | — | Cadence card bars | — | — | no | hidden |
| Speed (`speed`) | "Speed" | km/h or mph · 1 | hero option | Right now | — | — | — | — | — | when virtual | `--` |
| Avg / max speed (`avgSpeed`, `maxSpeed`) | "Avg speed" / "Max speed" | 1 (avg over moving time) | hero foot (speed hero); avg: tile of a custom layout | This ride | — | — | Cadence card | — | — | when virtual | `--` |
| Distance (`distance`) | "Distance" (tile label "KM"/"MI") | km or mi · 1 in the small tile, 2 elsewhere | small tile s2 (landscape: under the ring, 2 dec); hero option (1 dec) | This ride | — | lap km | big3, laps | meta | totals, Farthest ride | when virtual | `--` |
| Heart rate (`heartRate`) | "Heart rate" (tile label "BPM") | bpm · 0 | small tile s1 (landscape big) | Right now | HR lane | avg bpm | chart lane | KPI fallback | — | no | `--` + "Hold the grips" / "Reconnecting strap…" / "No heart rate" |
| HR zone (`hrZone`) | "Z3" tag / full sentence | — | `.ztag` on HR tile | Right now (wide) | — | — | Zones card (HR tab) | `.zmix` fallback | — | no | no max HR (no age, not set) → hidden |
| % of max HR (`hrPctMax`) | "% of max" | % · 0 | landscape HR foot "78% max" | Right now | — | — | HR card (avg) | — | — | no | hidden |
| Avg / max HR (`avgHr`, `maxHr`) | "Avg heart rate" / "Max heart rate" | bpm · 0 | avg: tile of a custom layout (slot key `avgHeartRate`, label "Avg BPM") | This ride | — | ✓ | HR card, laps, sofar | — | — | no | `--` |
| Efficiency (`ef`) | "Efficiency · EF" | 2 | — | — | — | — | HR card | — | — | yes | needs NP and ≥ 80 % HR coverage |
| HR drift (`decoupling`) | "HR drift · Pw:HR" | % · 1 | — | — | — | — | HR card | — | — | yes | needs ≥ 20 min and ≥ 80 % HR coverage |
| Calories (`kcal`) | "Calories" (tile label "KCAL") | kcal · 0 | small tile s3 | This ride (+ source) | — | — | big3 | KPI sub | totals | when from estimated power | fallback chain §7.15; nothing → `--` |
| Goal progress (`goal`) | ring + "6:19 left" | % · 0 | header ring + sub | — | — | — | celebration, achievements | GOAL badge | — | no | free ride → weekly ring |
| On target (`onTarget`) | "On target" | m:ss | hero foot chip | This ride | target band | — | celebration sub, Zones note | — | — | yes | zone rides only |
| Week minutes (`weeklyGoal`) | "This week" | min · 0 | free-ride header ring | — | — | — | week line | week header | goal card | no | 0 |
| Streaks (`streak`) | "Day streak" / "Goal streak" | days / weeks | — | — | — | — | celebration | — | streak cards | no | 0 |
| Fitness / Fatigue / Form (`fitness`, `fatigue`, `form`) | "Fitness" · "Fatigue" · "Form" | 0 (form signed) | — | — | — | — | — | — | Fitness & form | yes (card tag) | placeholder < 28 days |
| Ramp (`fitness`) | "Fitness +2 this week" | signed 0 | — | — | — | — | — | — | Fitness note | yes | hidden < 28 days |
| Records (`records`) | row names §5.6 | per row | — | — | — | — | celebration | — | Records | power rows yes | rows without data hidden |
| Effort rating (`rpe`) | "How did it feel?" | Easy…All out | — | — | — | — | chips | — | feeds load | no | not set |
| Lap set (`lap`) | "Lap 3" | time, km, W, NP, rpm, bpm, Δ | Lap badge | Laps group | lap shading | ✓ | laps table | — | — | W yes | single lap → table hidden |

**Not shown in v1** (metrics.md items left for later): xPower, W′ balance, critical power, TRIMP variants and hrTSS,
VO₂max estimate, torque and pedal-force quadrants, power / cadence / HR histograms, ACSM and active-calorie variants,
monotony / strain, per-km splits, best heart-rate efforts (computed in `Summary.best.hr`, not displayed).

---

## 7. Interaction rules (exact numbers)

All thresholds below are constants in `js/ride/recorder.js` / `js/ride/cues.js` (CONTRACT_CHANGES §3, §5); tests
assert them. "Sample" = one recorder tick (1 Hz, wall-clock aligned, contract §6).

### 7.1 Sampling, staleness, "pedalling"
- A bike field not refreshed for **3 s** reads 0 (power, cadence, speed); heart rate not refreshed for **5 s** reads
  `null` (contract). A heart-rate value of 0 or outside 30–240 bpm is "no reading" (never shown, never averaged);
  when the bike sends both an FTMS heart-rate field and the 0x180D service, 0x180D wins while it is fresh.
- **Pedalling** = fresh cadence ≥ **10 rpm** (bikes without cadence: power ≥ 10 W). **Stopped** = cadence < **5 rpm**
  and, when the power source is `bike`, bike power ≤ 5 W (bikes without cadence: power ≤ 5 W and speed ≤ 1 km/h).
- The **first bike notification after every (re)connect is ignored** for auto-start (stale totals).
- UI refresh ≤ 4 × / s; a node's `textContent` is written only when its formatted string changed. Accessible
  labels refresh at most every 5 s.

### 7.2 Auto-start (setting `ride.autoStart`, default on)
- **Trigger:** recorder `idle`, bike connected (or demo), not suppressed, and **2 consecutive pedalling samples**
  → `recorder.start()` with the 2 samples back-filled (start time = the first pedalling sample).
- **Suppressed while:** the setup is open · the crash-recovery dialog is open · the post-ride summary
  (`#/ride/<id>?new=1`) is open · the **lock-out** is active.
- **Lock-out:** armed when a ride is finished, saved, discarded or auto-finished. Cleared by **10 consecutive
  seconds** without pedalling (cadence < 5 rpm or no bike data) **or** a tap on "Start ride". While armed and
  pedalling, home shows "Cooling down? This isn't recorded. Tap Start ride to begin a new ride."
- Auto-start from any other tab routes to `#/ride` (live) and plays the start cue.
- Auto-start off: home shows "Ready when you are" and only "Start ride" starts (no countdown).
- 3.14 (§7.70, D56): the app's recorder asks first instead. After 4 pedalling seconds comes a question; its first
  choice starts by itself 6 s later. Since 3.14.1 Settings sets both (`ride.autoStartSec`, `ride.autoStartWaitSec`)
  and can make it wait for a tap or start without asking (`ride.autoStartMode`). The 2-sample rule above stays the rule of a
  recorder that does not ask (`askFirst: false`, the tests).

### 7.3 Auto-pause and the short-stop banner (setting `ride.autoPause`, default on)
- **Trigger:** riding and **3 consecutive stopped samples** → `pause('auto')`. Those 3 samples are removed from the
  moving streams (they count as paused time); `pausedAt` = time of the first stopped sample.
- **0 – < 10 s paused** (measured from `pausedAt`): short-stop banner (§5.2.8). **≥ 10 s:** the auto-paused sheet
  slides up. So stops shorter than 10 s never cover the screen.
- **No visible rewind:** while 1–2 stopped samples are pending (an auto-pause may still remove them), the header clock
  and the "moving" values hold still (`LiveStats.movingSec` excludes the pending samples, CONTRACT_CHANGES §3.4), so
  the 3-sample rollback never makes the clock jump back. Auto-start and auto-resume back-fill make it jump forward by
  2 s, which reads naturally.
- Auto-pause off: stopped seconds are recorded as riding; manual Pause is the only pause.

### 7.4 Resuming
- **Auto-resume:** paused with reason `auto` or `disconnect`, the bike connected and **2 consecutive pedalling
  samples** → `resume()` (2 samples back-filled). Works from the banner and from the sheet.
- **Manual pause needs a manual resume** (tap Resume). If pedalling lasts **3 s** during a manual pause → nudge row,
  2 pulses on Resume, one soft beep (once per pause).
- Tapping "Resume" in the short-stop banner (the Pause button relabelled) resumes immediately.

### 7.5 Disconnects, sleep, long pauses
- Riding and the bike leaves `connected` → `pause('disconnect')` immediately; the signal sheet shows at once (no
  banner phase). Heart-rate strap loss never pauses.
- Reconnect backoff (BLE layer): 1, 2, 4, 8 s, then every 10 s. **Idle:** give up after 5 min → `disconnected`.
  **During an active ride:** keep retrying every 10 s until the ride ends (CONTRACT_CHANGES §2).
- **Asleep wording** when the drop happens ≥ **210 s** after the last pedalling sample (TEB6 console sleeps after
  4 min). **Escalation** after **60 s** of failed retries: "Still can't reach the bike" + primary "Reconnect now".
  **Bluetooth off:** when the latest reconnect attempt failed with `lastErrorCode = 'bt-off'` (the adapter error
  text; `getAvailability()` cannot tell "off" from "on"), the sheet shows the "Bluetooth is off" variant; retries
  continue, so switching Bluetooth on reconnects without a tap.
- **Long pause:** at **10 min** paused (any reason) show "Still riding?"; "Keep paused" hides it for 10 min. At **60 min**
  paused → auto-finish: rides with moving time ≥ 60 s and distance ≥ 200 m are saved (summary banner "Saved after 60
  minutes paused."), shorter ones are discarded with the toast "Short ride discarded after 60 minutes paused."
- No data for **10 s** while GATT reports connected → "No data from the bike" banner (the ride is already
  auto-paused by staleness).

### 7.6 Holds, taps, confirmations

| Control | Rule |
|---|---|
| Hold to finish | **1200 ms** linear; vibrate 10 ms at start, 40 ms at completion; early release rewinds in **150 ms** + hint for 2 s; plain click → confirm dialog; after a completed hold the next click and context menu within about **800 ms** are swallowed, so the release can't land on the control that replaced the button |
| Unlock (lock chip) | **1000 ms**; same fill / rewind / dialog fallback ("Unlock the screen?" Unlock / Keep locked) |
| Long-press (explain, history row actions) | **500 ms**; cancelled if the pointer moves > **10 px** (it is a swipe); 10 ms vibration when it fires; the next click and context menu within about **800 ms** are swallowed, so the release can't land on the control that replaced the pressed one |
| Pause | 600 ms debounce · Resume 600 ms · Lap **2 s** · Start ride 1 s · level − / + 150 ms, held → repeat 4 / s after 500 ms · all other buttons 300 ms |
| Destructive actions | never one tap: Finish = hold (the "Still riding?" card's one-tap "Finish and save" is the single exception — the app asked first and Resume ride undoes it); Discard / Delete = confirm + 10 s Undo; Delete all data = confirm + type DELETE |

### 7.7 Laps
- Lap 1 starts with the ride. **Manual:** Lap button (riding only; disabled while paused) closes the current lap.
- **Auto lap** (setting): every 5 or 10 min of moving time, or every 5 / 10 km (5 / 10 mi in imperial), closing on the
  sample that first reaches the boundary.
- Each lap: lap toast for **6 s** — "Lap 2 · 10:00 · 172 W (+6) · 85 rpm · 141 bpm" (delta vs the previous lap; parts
  without data omitted) — sound + optional voice; the Lap button badge shows the current lap number.

### 7.8 Swipe pages and long-press explanations
- Pages: native horizontal scroll-snap; dots tappable; no swipe while a sheet is open; locked screens still swipe.
- **Long-press any number** (tiles, hero, All-numbers stats, paused-sheet stats, summary and detail stats, Progress
  values) opens the Explain sheet for its `data-metric`. Keyboard: Enter on a focused metric. While the ride
  records, the sheet shows the live value (≤ 1 update / s) and no layout actions; when no ride is recording it offers
  "Make this the big number" for power, cadence, heart rate, speed, the ride time (`movingTime`) and the distance —
  unless it already is the big number (the pure `makeBigPatch()`): with a custom layout (§5.2.3) it swaps that metric
  into the hero slot (`swapLayout()`: the slot that showed it takes the old hero's metric); without one it sets
  `display.primary` (power, cadence, hr, speed, time, distance).

### 7.9 Knob level (stepper and picker)
- **Manual knob** (TEB6; `resistanceControl` is null): − / + change the level by 1 within 1…N (N = `bike.levels`,
  default 16); tapping the number opens the picker (one tap sets the level and closes it). Every change:
  `recorder.setLevel(L)` (applies from the current second), `settings.bike.level = L` (next ride starts there), 10 ms
  vibration; from the picker also the toast "Level {L}". Available on home (Ready), Main page, paused sheet.
- **Controllable bike** (`resistanceControl` present): label "Resistance"; changes call `bike.setResistance(L)`
  debounced **300 ms** (last value wins); `.is-pending` until the bike reports a resistance within one step of the
  target or **3 s** pass (then toast "The bike didn't change resistance." and the tile shows the reported value).
  Power source `auto` then resolves to the bike's power.

### 7.10 Touch lock
- **Lock:** ⋯ › "Lock screen" (riding only), or automatically when "Lock the screen while riding" is on: after
  **10 s** without a touch on the ride screen while riding (this covers the start, every resume and every unlock —
  so turning the level up mid-ride needs one 1-s unlock, then the lock returns by itself).
- **While locked:** clicks, long-presses and context menus on the live ride are swallowed in the capture phase,
  except on the lock chip; scrolling (page swipes, vertical scroll) still works; toast "Locked — hold the lock for 1
  second" at most every **3 s**, with a 30 ms vibration.
- **Unlock:** hold the lock chip **1000 ms**. Pausing (auto, manual, disconnect) suspends the lock; resuming re-locks
  if it was locked. Finishing clears it.

### 7.11 Back gesture, unload, wake lock, visibility, orientation
- **Back during an active ride:** while the live view is mounted a `CloseWatcher` catches Android's system Back
  before history (a new watcher is made in each `close` event; Esc is a close request too). A guard history state is
  also kept (desktop Back button, browsers without `CloseWatcher`), but it is pushed only after a tap or key press that
  followed the browser's last Back — at mount when the ride started from a tap, else at the rider's next tap — and
  never from `popstate`: Chrome marks the entry below an entry pushed without such an activation as skippable, and
  its Back then jumps over it and closes the installed app. A Back (close request, or a `popstate` that leaves the
  guard — that re-arms it for the next tap), while **riding**, opens the sheet "Ride in progress" (no history entry of
  its own) — "Pause first, then hold Finish to end it." — `.btn` "Keep riding" (focus) and `.btn` "Pause ride"; while
  **paused** (banner or sheet) it shows the toast "Your ride is paused. Hold Finish to end it." instead. With a
  dismissible sheet or dialog open, Back closes that overlay first.
- `beforeunload` warns whenever a ride is active.
- **Wake lock** (setting `display.keepAwake`, default on): held while a ride is active, or while the bike is
  connected and `#/ride` is shown; re-requested on every `visibilitychange` to visible; refused → toast once per ride
  (§5.12). Setting off → never requested. A phone left on the Ride screen with the bike connected therefore keeps
  the bike until the console sleeps (§7.18, known limits).
- **Hidden page:** flush a recorder snapshot on `visibilitychange` → hidden and on `freeze`; on return compute the gap
  (§5.2.8 toast when ≥ 10 s). Sounds and voice are muted while hidden. With no ride active Momentum lets go of the
  bike after 3 min hidden on a phone or tablet, 30 s on a computer, and at once on `freeze` (§7.18).
- **Orientation:** CSS only (§3.3); slots, page and scroll position are kept; charts redraw on `ResizeObserver`.
- **Full screen:** ⋯ switch; leaving full screen by the system gesture updates the switch and `display.fullscreen`.
  Browsers allow `requestFullscreen()` only inside a tap, so when `display.fullscreen` is on the app requests it at
  the next tap on the live ride (Start ride, Resume, Lap or anywhere) — never from an auto-start, and never from a tap
  on a control that opens the Bluetooth chooser (marked `data-chooser`; 1.5: also the ride menu's Floating numbers
  row, whose picture-in-picture needs the tap's activation too, §7.33).
- **One window:** §3.1 (Web Lock `momentum-main`).

### 7.12 Zones, target zones and the bike recipe
- **Live zone** (hero, pill, bar): from **3-s power** (HR hero: HR). The shown zone changes only after **2
  consecutive samples** in the new zone, or at once when the value is more than **2 % of FTP** (HR: 2 % of max HR)
  beyond the boundary. Colour changes are instant (no animation).
- **On-target time** counts moving samples with 3-s power inside **[low W, high W)** of the target band.
- **On-target state** (chip): starts `in` when the first sample is inside, else `below`/`above`; leaves `in` after
  **10 consecutive samples** outside the band widened by **3 % of FTP**; returns to `in` after **3 consecutive
  samples** inside the band.
- **Target bands = the zone bounds** (binding rule): Z1 0 – < 55 % FTP · Z2 55–75 % · Z3 75–90 % · Z4 90–105 % ·
  Z5 105–120 %. Zones 6–7 can't be targets (bursts, not something to hold for 20 minutes).
- **Recipe** (`metrics.powerRecipe`, CONTRACT_CHANGES §4): suggested level = the level whose estimated power at
  **80 rpm** is closest to the band middle (ties → the lower level); cadence range for a level = the cadences whose
  estimate equals the band edges, rounded inward (⌈low⌉ … ⌊high⌋) and clipped to **50–110 rpm** (a band edge of 0 W
  maps to 50 rpm); the range is **feasible** when it is at least 3 rpm wide (high − low ≥ 2), otherwise that level
  "can't reach" the zone. Examples (FTP 200, 16 levels, calibration 100 %): Z3 150–180 W → suggested level 9,
  "78–85 rpm at level 9", and at level 8 the range is 81–89 rpm · Z2 110–150 W → "74–87 rpm at level 6" (level 8:
  68–80) · Z1 0–110 W → "50–90 rpm at level 1" (level 8: 50–67).
- Recipes recompute when the level changes. FTP, calibration and the number of levels are frozen at ride start
  (stored on the ride), so the recipe can't shift under the rider for any other reason.

### 7.13 FTP suggestion (never applied automatically)
- eFTP = **0.95 × best 20-min power** over non-demo rides in the last **90 days** (`metrics.eftp`).
- Show the suggestion (summary item 7 for the ride that produced it; Progress card) when an eFTP exists and either no
  FTP is set, or |eFTP − FTP| ≥ **3 %** of FTP. "Use {w} W" sets `profile.ftp`, `ftpSource = 'suggested'`,
  `ftpSetAt = now` and offers "Apply to earlier rides". "Not now" stores the dismissed watts; the card returns only
  for a different value (±3 %).

### 7.14 Weekly goal, streaks, personal bests, load, form
- **Week** = ISO week, Monday 00:00 to Sunday 24:00 local; minutes = moving minutes of non-demo rides started that
  week (a ride belongs to its start date); 2.0: plus the work time of the week's workouts — rests never count (§7.38).
- **Day streak** (1.x "Ride streak"): consecutive days with ≥ **10 min** moving (non-demo; 2.0: rides' moving time
  and workouts' work time added up) or, from 2.0, a counted workout (§7.38); today has grace until midnight (a streak
  ending yesterday still counts). **Goal streak:** consecutive ISO weeks meeting the weekly goal; the current week
  counts once met.
- **Personal bests:** strictly greater than the previous best; ties keep the earlier record; demo rides never count;
  summary PRs need ≥ 1 earlier non-demo ride covering the window; **live** PR cues need ≥ 3 earlier non-demo rides.
  2.0: ride bests compare rides only. A workout's **exercise bests** (PLAN §2-A #33) — the most reps in a set at the
  same or a heavier weight or band, the longest hold, the heaviest weight for ≥ 1 rep, the strongest band at its
  target — follow the same rules against the earlier non-demo workouts, never from a set that ended while away; they are
  worked out at save and again when the set editor fixes a set (§5.17).
- **Training load** per ride: power TSS with the ride's FTP snapshot; no FTP → **RPE load** = 100 × (moving s ÷ 3600)
  × (RPE ÷ 10)², flagged "from your effort rating"; neither → 0 (excluded from the chart's "est." tag). 2.0: a
  **workout's load** is the session-RPE load of its rating, 100 × (active s ÷ 3600) × (RPE ÷ 10)², and without a
  rating the same with RPE 3 / 5 / 7 by the workout's intensity (easy / steady / hard) — estimated, so Fitness & form
  then carries "est."; clearing a rating gives back that estimate, never 0 (§5.17).
- **Fitness / fatigue:** EWMA of daily load, τ = 42 / 7 days, k = 1 − e^(−1/τ); **form** = yesterday's fitness −
  yesterday's fatigue. Labels: form > +5 **Fresh** ("Good day for a hard ride.") · −10 ≤ form ≤ +5 **Balanced** ("Steady
  training — keep mixing easy and harder rides.") · −30 ≤ form < −10 **Building** ("Fitness is growing. Keep easy days
  easy.") · form < −30 **Overreaching** ("Fatigue is high. Take a rest day."). Ramp = fitness today − fitness 7 days ago ("Fitness +2 this
  week").

### 7.15 Power, speed and calorie sources (resolved at ride start, stored in `ride.sources`)
- **Power** (`bike.powerSource`): `estimate` → P = max(0, B(c) × k(L) × calibration) with B(c) = 0.01243107769 c² +
  1.145964912 c − 23.50977444, k(L) = 0.6 × 3^((L−1)/(N−1)); `bike` → the bike's power field; `auto` → `bike` when
  the bike has resistance control **and** sends power, otherwise `estimate` (needs cadence), otherwise `bike` if it
  sends power, otherwise none.
- **Speed** (`bike.speedSource`): `bike` (default; the console's cadence-derived speed and distance) or `power`
  (virtual speed from power, tagged est.). Bike selected but no speed field → virtual (est.).
- **Calories** (`bike.calorieSource`): `power` (default; kcal = kJ ÷ (4.184 × 0.24) ≈ kJ) → falls back to `hr` →
  `bike`; `hr` (Keytel; needs age, uses weight and sex — unknown sex averages the two equations) → per second without
  a valid HR the power formula is used, falls back to `power` → `bike` when there is no HR source; `bike` (the bike's
  energy counter) → falls back to `power` → `hr`. The used source is shown ("from power", "from heart rate", "from
  bike").

### 7.16 Demo mode
- Entry: the Bike page's "Demo ride", unsupported card, Settings › Bike & heart-rate strap › Demo
  bike, Diagnostics.
  Starting the demo connects the simulated TEB6 (`SimulatedBike` profile `teb6`: cadence, cadence-derived speed,
  meaningless firmware power, intermittent grip heart rate, no resistance field, no control); from "Demo ride" the
  simulated rider starts pedalling at 85 rpm after 2 s, so auto-start shows the real flow.
- Everything works as with a real bike; the header sub-line starts "Demo ·"; the bike chip opens the demo sheet.
- Demo rides are saved with `source: 'sim'` and badge "DEMO", and are **excluded** from weekly minutes, streaks,
  records, PRs, eFTP, fitness / fatigue, totals and celebrations. Settings › Backup & data › "Delete demo rides"
  removes them.
- Leaving the demo (sheet or Settings, never during a ride) disconnects the simulator.

### 7.17 Crash safety and the resume window
- Recorder snapshot to `kv 'activeRide'` every **10 s** while a ride is active, plus on pause, lap, level change,
  `visibilitychange` → hidden and `freeze`.
- `kv 'lastFinished'` keeps the pre-finish snapshot for **300 s**; cleared when it expires, when another ride starts,
  or when the ride is deleted.

### 7.18 Letting go of the bike (D13: Momentum holds the bike only while it's in use)
A Bluetooth bike — and a strap — talks to **one** phone, computer or app at a time. A Momentum tab left open on a
computer, or the app left in the background on a phone, would silently block every other device ("The bike didn't
answer"). So, **only while no ride is running**, Momentum lets go of the **real** bike and the strap (connected or
reconnecting) when nobody uses them:
- **In the background:** the page hidden with no ride active for **3 min on a phone or tablet** — its screen often
  goes dark before the first pedal stroke, and within those 3 min pedalling still auto-starts a ride as before — or
  **30 s on a computer**; at once on `freeze` (a frozen page records nothing anyway). The time counts from the moment
  the page was hidden, or from the end of a ride that ended while it was hidden. Momentum checks it on every bike or
  strap notification, connection change, tick, `resume` and visibility change, not only with a timer (Chrome can
  starve a hidden page's timers). Shown again → each device it let go of is reconnected **once**, without a tap or
  the chooser (the held device, else the saved one), and auto-start works again as soon as the bike is back. No line
  on the card: the reconnect starts as soon as the page is visible.
- **Unused on a computer** (never a phone or tablet: UA client hints neither mobile nor platform Android — Chrome's
  desktop-site mode keeps that platform —, a user agent naming no phone or tablet, and not a touch screen without a
  fine pointer): visible, no ride, and no tap, click, key, wheel or pedalling for **3 min**, counted again from each
  of them and from the page being shown → the same release; the Not connected card says so (§5.1.3,
  `bike.releasedIdle`). A modifier key alone (Alt, AltGraph, Control, Meta, OS, Shift) is not use, so starting
  Alt+Tab never takes the bike back; pedalling is a reading from the real bike with cadence or power above 0 (the
  demo rider doesn't count). The next tap, click or key press anywhere on the page reconnects once, after that tap
  has done its own work (a tap on Reconnect, Choose another bike or Demo ride does just that); a page hidden by then
  (Ctrl+T) takes nothing back until the next use. One timeout, re-armed from the last activity — no polling.
- **Never:** during a ride (riding or paused; a ride starting cancels the timers, and a device let go of is
  reconnected at once), the demo bike (a real strap during a demo follows these rules), and nothing while a chooser
  is open or a connection is being made on either device (Momentum looks again when it ends in the background, or
  3 min later on a computer).
- **Quiet both ways** (nobody is looking, and nobody saw the bike go): no toast, sound, voice or announcement when
  Momentum lets go, nor when it reconnects afterwards ("Bike reconnected" is not played). It is an ordinary
  disconnect: the device object stays held (`hub.canReconnect`), so Reconnect needs no chooser; the diagnostics log
  says "Let go of the bike: Momentum in the background" / "Let go of the bike: unused for 3 minutes".
- **Honest card:** after a release the bike card never shows "Bike asleep … we'll reconnect on our own". While the
  reconnect runs it shows the usual connecting steps ("Reconnecting to ‘Toputure TEB6’…"); otherwise the Not
  connected card with Reconnect (plus the `bike.releasedIdle` line after an idle release). A reconnect that fails
  shows its inline error with Try again (announced once, like any connect error) — no new retry loop.
- What Momentum let go of is forgotten when the rider connects, reconnects, disconnects or forgets the device, starts
  or leaves the demo (bike), or a ride starts.
- **Known limits** (no rule of their own): a phone left on the Ride screen with the bike connected keeps holding it
  while the wake lock keeps its screen on (§7.11; phones have no idle rule). The console's own sleep (~4 min without
  pedalling) ends it: the link drops, the wake lock goes (it is held only while the bike is connected), the screen
  goes dark, and the 3-min phone grace then lets go and stops the reconnect loop. A hidden page that gets neither
  timers nor notifications lets go at the latest at that drop. On a computer, a Momentum tab hidden for more than
  30 s before the first pedal stroke records nothing until it is shown again (it reconnects at once).
- The connect errors and the help sheet say the bike talks to one device at a time and that Momentum doesn't need
  the bike paired in Android settings (a pairing there commonly breaks connections from every app; Forget or Unpair
  is behind the gear next to the bike).

### 7.19 Interval alerts (1.1, ARCHITECTURE §10 D15)
The rider asked to be told, on screen and / or by sound, each time a time or distance interval of the ride is
reached. Settings › Sound, voice & alerts (§5.7, under Interval alerts) sets it up; Auto lap (§7.7) stays as it is
and may be on as well.
- **Settings** (`settings.alerts`): time alert on / off + every 1–120 min (whole minutes, default 10); distance alert
  on / off + every 0.5–100 km or 0.5–60 mi (step 0.5, default 1 km or 1 mi), stored in metres (`null` until chosen =
  1 unit), so switching units keeps the distance and shows it in the new unit rounded to 0.1 ("Every 5 km" reads
  "Every 3.1 mi"; the sheet's stepper shows such a distance as it is even outside the new unit's range — 500 m is
  0.3 mi, and + goes on to 0.5 mi); the four ways — On screen (on), Sound (on), Voice (off), Vibration (on); Phone
  notification (off).
  Both alerts may be on at once. They are read at every sample, so a change applies at once (today Settings is out
  of reach during a ride, §3.2).
- **When** (the pure `alertCrossing()` and `AlertTracker` of `js/ride/alerts.js`, fed every recorder sample): the time
  alert each time the ride's **moving time** — the header clock — reaches a multiple of its interval, the distance
  alert each time the **ride distance** reaches a multiple of its interval, on the first sample at or after the
  boundary (like auto lap). Multiples count from the ride start; after an interval change the next multiple of the
  new interval is the next alert (13:00 with a new "every 5 min" → 15:00; nothing passed is alerted). Never while
  paused (neither number moves); the sample that resumes past a boundary alerts — also a boundary reached by the
  second a Pause tap processed just before pausing. Several boundaries passed in one update (after a gap) → one
  alert, for the latest. Each boundary alerts once. Demo rides alert too. A ride restored after a reload starts from
  its next sample (nothing is replayed).
- **Both due within 3 s** (of moving time) → **one combined alert**: when one boundary comes due and the other's next
  boundary is at most 3 s ahead (time: exactly; distance: at the current speed), the alert names both and that other
  boundary is not alerted again; when the other one comes due within 3 s after an alert all the same — 3 s of moving
  time and of ride time, so not after a pause or a stop — it joins that alert: the banner (or the notification)
  turns into the combined headline, with no second sound, voice or vibration.
- **On screen** (`.alert-banner`, §4.7): one `<button>`, the first child of `#toast-root`, so it overlays the page and
  the ride layout never moves; a toast stacks under it, never over it. Live ride: where toasts go — 8 px under the
  ride header (under the short-stop banner while one shows), landscape at the top of the pages area right of the left
  column, stopping short of the level tile's column like the short-stop banner (§5.2.2), so − / + stay usable.
  Anywhere else (Diagnostics during a ride, Try the alert in Settings) the root moves to the top of the screen
  (safe area + 8 px) while it holds the banner. Width min(560 px, 100 %), min 64 px tall, radius 20, surface-2 with
  the accent wash of `.card--accent` and a 1.5 px brand border at 55 %, `--e-2`: a 44 px `--g-brand` icon tile
  (`i-clock` for a time or combined alert, `i-route` for a distance alert; on-brand icon), the headline (28 px / 800,
  text-1, `--fs-display`; it wraps rather than clips) and the sub-line (15 px, text-2). It stays **6 s**; a tap
  closes it (accessible name = its text, description `sr.alertClose`); keyboard focus on it holds the timer; a new
  alert replaces the one shown. With a new alert, `.alert-flash`: one pulse of the screen edge in `--c-brand` (a 4 px
  inset ring plus a soft inner glow, in and out once over 700 ms — never more than one flash a second); none under
  reduced motion. It fits a 390 × 844 phone, 844 × 390 landscape and a 412 × 430 split-screen window; it is drawn on
  the toast layer, so it also shows above an open sheet.
- **Copy** (§9.5): headline `alert.time` "20 minutes" (`.one`: "1 minute"; 90 min reads "90 minutes"),
  `alert.distance` "5 km" (in the rider's unit, one decimal at most: "0.5 km", "1.5 mi"), combined `alert.both`
  "20 minutes · 5 km". Sub-line = the other numbers now: after a time alert `alert.subTime` "6.4 km · 132 bpm",
  after a distance alert `alert.subDistance` "15:12 · 132 bpm", after a combined alert `alert.subHr` "132 bpm"; parts
  without data are left out (no heart rate: "6.4 km"; nothing left: no sub-line).
- **Screen readers:** `#sr-live` (polite) announces the voice text below, 0.5 s after the banner appears (so a cue of
  the same second is read too). It comes with the banner: On screen off → no announcement; a boundary that joins the
  shown alert is not announced again.
- **Sound** — the `alert` sound (§8), not the lap sound; when the audio has to wake up first it may start up to 1.5 s
  late rather than be dropped (a cue's sound is dropped after 400 ms). **Voice** — the voice texts of §9.5 in the §9.5
  formats, high priority (never cut off; it cuts off a periodic update): "20 minutes. 6.4 kilometres. Heart rate
  132." · "5 kilometres. 15 minutes. Heart rate 132." · "20 minutes. 5 kilometres. Heart rate 132.". **Vibration** —
  180-90-180 ms, the one vibration that does not confirm a touch (the rider chose it; a phone in a holder may damp it,
  so it is never the only signal unless the rider turned the others off).
- **The alert's own choices:** On screen, Sound, Voice and Vibration apply even when the Sounds, Spoken updates or
  Vibration switches of Sound, voice & alerts are off — the rider asked for these alerts (the Alert with sheet says
  so).
- **Hidden page** (another app in front, a video, the screen off): no sound, voice, vibration or banner in the page
  (as §7.11). With Phone notification on and the permission granted: a notification through the service-worker
  registration (`showNotification`) — title `app.name` ("Momentum"), text `alert.notify` ("20 minutes · 6.4 km · 132
  bpm"), tag `momentum-alert` with renotify (a joining boundary replaces it quietly and never brings back one the
  rider swiped away), the 192 px app icon. A tap on it focuses the open Momentum window, else opens Momentum (`sw.js`
  `notificationclick`); back on the page, alert notifications close. Chrome can starve a hidden page's timers for
  minutes (ARCHITECTURE D13), so while the page is hidden during a ride every bike notification also processes the
  ride's due seconds (they are not timer tasks): the alert comes on time while the bike's data flow; a page Chrome
  has frozen alerts when it runs again — late, never early. Without a service worker (localhost without `?sw=1`)
  there is no notification.
- **The Android app off screen** (3.15, app 1.4.0): a ride keeps the app's page shown (ARCHITECTURE §11.5), so with
  the screen off or another app in front the alert still plays as on screen (sound, voice, vibration as set), and
  with Phone notification on it also posts the notification, with the "Now …" line. It is silent when the page plays
  a sound, the voice or the app's own vibration (§8), so nothing sounds or buzzes twice; a vibration Android may drop
  (the page's own, which counts as touch feedback) does not count, and the notification buzzes then. Back in
  Momentum, it closes. Before 1.4.0 the app never showed it during a ride.
- **Phone notification switch:** turning it on asks for the notification permission inside that tap. Refused or
  dismissed → the switch goes back off; blocked → it stays off and the row's sub-line, in the warn colour, says how
  to allow it (`set.alerts.notify.blocked`); a browser without the Notifications API → the row is disabled with
  `set.alerts.notify.na`. The row follows the permission when it changes in Android settings.
- **Try the alert** (button row): plays the alert as configured with the headline the intervals give — "10 minutes",
  "1 km", or "10 minutes · 1 km" when both are on; with neither on, the time alert's interval — and no sub-line
  (there are no ride numbers): the banner at the top of the screen with its flash, the sound, voice and vibration
  that are on, and the phone notification when it is on and allowed (even on the visible page). Nothing switched on →
  toast `set.alerts.try.none`. Its tap also unlocks audio and speech (§8).

### 7.20 Weekly recap and backup reminder
1.1 (ARCHITECTURE §10 D16). The rules are pure functions of `js/ui/home-cards.js`; Ride home shows both as cards (under
the greeting, or after the bike card while it is connected, §5.1.1), Settings › Backup & data shows the reminder as a
banner at its top, and the hub's Backup & data line as a warning (2.1, §5.7). Neither shows during a ride.

**Last week** (`.recap`):
- **When:** all through an ISO week (Monday 00:00 to Sunday 24:00, local time) whose previous week — last week — has
  at least one non-demo ride, until the rider closes it. ✕ stores the recapped week's Monday in `kv 'recapClosed'`
  ('2026-11-16'), so it stays closed for that week only: next Monday's recap shows again.
- **Numbers:** the week maths of §7.14, as Progress and History count them — ISO weeks in local time (DST-safe),
  non-demo rides **started** that week (a ride started Sunday 23:59 belongs to that week, one started Monday 00:00 to
  the next), whole moving minutes (rounded down like the ring), the current weekly goal.
- **Lines:** the overline `recap.title` with the week in `DATE_LOCALE` ("Last week · 16–22 Nov"; across months "30 Nov
  – 6 Dec") · the goal line: met → `recap.goalMet` "Weekly goal met · 160 of 150 min" with `i-check` in `--c-ok`, else
  `recap.goal` "110 of 150 min" with `i-ring` · History's week totals `hist.week.totals` ("3 rides · 2 h 40 min · 32.5
  km", distance in the rider's units, 1 decimal below 100 and whole above), followed by " · avg 142 bpm"
  (`recap.totals`): the average heart rate weighted by moving time over the rides that have one (average heart rate
  and moving time above 0), left out when none has · the coach line, last week's minutes against the week before's:
  - first — no non-demo ride started before last week: "Your first week with Momentum. Good start."
  - about the same — within 5 min, or within 10 % of the week before when that is more: "About the same as the week
    before. Steady does it."
  - more / less — "25 min more than the week before. Keep it rolling." / "20 min less than the week before. Rest
    counts too." (the gap as "1 h 35 min" past an hour; a week without rides before last week counts as 0 min; never
    guilt, §0.1, and never the week card's "New week, fresh ring.", which can show right under it on a Monday).

**Backup reminder** (`.backup-nudge` on Ride home, under the recap when both show; the Settings › Backup & data
banner):
- **Due:** never backed up and at least 3 non-demo rides saved — or the last backup at least 30 days old (calendar
  days, local time) with at least one non-demo ride started after it. The last backup is `data.lastBackupAt`, the
  date every backup (Settings › Backup & data › Back up everything, History › Back up everything) saves; a restore
  onto a phone without one brings the backup's.
- **Words:** never backed up: "Back up your activities" / "They're only stored on this phone. Save a copy in case it's
  lost or reset." · an old backup: "Time for a backup" / "Your last backup was 34 days ago, and you've trained 9 times
  since." (one ride or workout: "… you've trained once since."; 2.0: rides and workouts count alike, §7.38).
- **Buttons:** "Back up now" runs Settings' own backup, `backupAllRides()` — the `momentum-backup-YYYY-MM-DD.json`
  download, `data.lastBackupAt` = now, the toast "Backup saved to Downloads." — busy (spinner, no repeat taps) while
  the file is built, the error toast if it fails. On Ride home it is a `.btn.btn--sm` (the bike card holds the view's
  one primary, §4.2), on the Settings banner `.btn--primary.btn--sm`. "Later" (`.btn--ghost.btn--sm`) hides the
  reminder in both places for 7 days: `kv 'backupLaterAt'` = the time of the tap.
- **Ends:** a successful backup (the card, the banner, Settings or History) takes it away at once; it comes back only
  when the rule holds again.

**Both:** each card is a `<section>` labelled by its `h2`; the recap's ✕ is a 48 px `.icon-btn` named "Close last
week's recap"; `.btn--sm` targets are 48 px. When a card goes away under the finger or the keyboard (✕, Later, a
backup), focus moves on to the next card (the reminder, else the week card; on Settings › Backup & data the "Back up
everything" row).
Nothing is announced (the backup's toast is a status as always), nothing moves.

### 7.21 Workout reminders (ARCHITECTURE §10 D17; Settings › Goals, §5.7.2)
A web app can't reliably wake itself up to notify (a closed web app runs no code, and Momentum has no server to push
from), so Momentum never reminds by itself: it hands **one weekly event** to the rider's calendar, which reminds while
Momentum is closed. The pure `js/core/calendar.js` builds both forms from the same event.
- **Choice** (`goals.reminders`, CONTRACT_CHANGES §1.2): `days` = BYDAY codes MO TU WE TH FR SA SU, Monday first,
  each once; `time` = 'HH:MM', 00:00–23:59. Default: no day (Off), 18:00.
- **First start:** the first chosen weekday at the time that is still **ahead of now**, in local time: today counts
  until its time has come, at the latest it is the same weekday next week. On Thursday 26 Nov 2026 at 19:00 with
  Mon, Wed, Fri at 18:00 → Friday 27 Nov 18:00; Thursday at 20:00 → today 20:00; Thursday at 18:00 → Thursday 3 Dec.
- **The event:** title `remind.event.title`; 30 minutes long (it may end after midnight); repeats every week on the
  chosen days with no end (`RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR`, days Monday first); **floating local time**, with no
  time zone anywhere, so the calendar uses its own and 18:00 stays 18:00 after a move or a clock change; details
  `remind.event.details` with the app's own address (the folder of the page, without query, hash or credentials).
- **Google Calendar** (`remind.google`): a new tab (`noopener`, opened inside the tap) at
  `https://calendar.google.com/calendar/render?action=TEMPLATE` with `text`, `dates` (start/end as
  YYYYMMDDTHHMMSS/YYYYMMDDTHHMMSS), `recur` (RRULE:…) and `details`; every value percent-encoded, no `ctz`. Google
  gives the event the calendar's default notification (the link has no alarm field).
- **Other calendars** (`remind.ics`): downloads `remind.file` (`text/calendar`, UTF-8): a VCALENDAR (VERSION 2.0,
  PRODID, CALSCALE, METHOD:PUBLISH) with one VEVENT (UID = a random UUID + "@momentum", new for every file; DTSTAMP =
  now in UTC; floating DTSTART and DTEND; RRULE; SUMMARY; DESCRIPTION; URL) holding a VALARM (ACTION:DISPLAY,
  TRIGGER:PT0S = at the start, DESCRIPTION `remind.event.alarm`). CRLF line endings; lines folded at 75 octets of
  UTF-8 (every continuation starts with one space, a character is never split); TEXT values escape backslash,
  semicolon, comma and line breaks (RFC 5545 §3.3.11).
- **The row** (`set.goals.reminders.value`): the days by their `DATE_LOCALE` short names, Monday first (three or more
  in a row as a range, "Mon–Fri"; all seven `set.goals.reminders.daily`), and the time in the phone's clock format
  ("18:00", or "6:00 PM" on a 12-hour phone); no day → `set.goals.reminders.off`.
- **Momentum can't see or change the calendar:** every button press adds a new event, so the sheet shows
  `remind.change` once a choice is saved; to stop the reminders the rider deletes the event in the calendar, and
  clearing every day in the sheet sets the row back to Off (§5.7.2). Backups carry the choice like every setting.
- **Privacy:** the link and the file carry only the title, the times, the rule, the alarm text and the app's own
  address: no name, email, time zone or ride data.

### 7.22 Grip heart rate: the console's count-up (1.2, ARCHITECTURE §10 D19)
Seen on every grip contact in real rides: the TEB6 console starts at a default of **72 bpm** (the first
1 Hz sample may read 75) and counts up in steps of exactly **3 bpm**, about one step every 2 s, until it meets the
pulse — 10 to 42 s later, even 50 minutes into a ride at 200 W. A contact too short to measure stays at 72. None of
that is the rider's pulse; over an hour's ride it can be a third of all grip readings, lowering the average by
about 10 bpm.
- **Measuring** (the pure `GripHrFilter` of `js/ride/grip-hr.js`, fed every grip reading in the recorder): a contact
  that starts at 78 bpm or less is *measuring* while each change is +3 (+6 between two 1 Hz samples; any number of
  steps after more than 3 s without a reading, e.g. a lost link); it counts from the first other change (that value
  included), or from a value held 4 s — the console's 72 only once it has moved off it, so a contact stuck at 72 never
  counts, however long. A contact starting above 78 counts at once. A new contact begins after the console's "no
  contact", after a gap that breaks the count-up, or when a counted value falls at once by more than two steps to
  78 or less (a quick re-grip).
- **2.10.6** (the rider still saw in-between values; in real rides the console also starts from other values than
  72, steps by 2 as well as 3, goes down, and sometimes swings back and forth before it climbs): *every* contact is measuring from its
  first value while each change is a step of 2 or 3 bpm either way (up to 6 between two samples); it counts from the
  first change of 1 bpm (the console never steps by 1), a jump up, a value held 4 s once it moved, or a first value
  held 8 s (never 72). A fall of more than two steps at once, at any level, is a re-grip. Saved grip rides are cleaned
  once more with these rules (mark 2), in the background as before; a 1-bpm-change start can cost a real pulse a few
  seconds at the start of a contact.
- **While measuring:** the HR tile shows `--` with the foot `tile.hrMeasuring` "Measuring…" (text-2, as "Hold the
  grips"); nothing is recorded for those seconds (no value, like released grips), so averages, zones, best efforts,
  alerts and spoken updates leave the count-up out. A strap is never filtered.
- **Letting go:** the first 0x2A37 "no contact" (0 bpm) after a value ends the grip value at once (it no longer
  stays on screen and in the ride for 5 s); the tile goes back to "Hold the grips".
- **Saved rides:** once, in the background after the update (and after every restore), each saved grip ride loses
  its count-up seconds the same way and its heart-rate figures — average, max, coverage, zones, best efforts,
  efficiency, decoupling, per lap too — are worked out again with the profile it was saved with; everything else
  stays as saved, and an edit made meanwhile is kept. Rides recorded since 1.2 never need it; a ride interrupted
  under 1.1 and saved from crash recovery is cleaned by the next run.
- **Demo bike:** its teb6 grips behave the same (start at 72, +3 every 2 s until the modelled pulse, then follow it;
  letting go sends 0), so "Measuring…" shows in the demo too.

### 7.23 Theme (1.2, ARCHITECTURE §10 D18; Settings › General › Theme, §5.7)
- **Setting:** `settings.display.theme` = `'dark'` (default: existing riders see no change) · `'light'` · `'system'`
  (shown as "Match phone"). `mergeSettings` turns anything else into `'dark'`; backups carry it like every setting. It
  replaces 1.1's top-level `theme`, which could only be `'dark'` (dropped on load).
- **Resolution:** `<html data-theme>` always holds the painted theme, `dark` or `light`, from the pure
  `resolveTheme(setting, prefersLight)` (`js/core/settings.js`): `'light'` → light, `'system'` → light when
  `matchMedia('(prefers-color-scheme: light)')` matches (Android's Dark theme off), anything else → dark. With
  Match phone, `js/app.js` follows the query's `change` event live: the phone switching at sunset switches Momentum, even
  mid-ride. The CSS keys only off `data-theme` (§2.1.1), never off the media query.
- **No flash at start:** the settings load from IndexedDB after the first paint, so `js/app.js` keeps a mirror of the
  setting in `localStorage` `momentum.theme` (the plain string; written when the settings load and whenever the theme
  changes). The inline `<script id="theme-boot">` at the top of `index.html`'s `<head>` — before the watchdog, the
  stylesheet and the entry module — reads it and sets `data-theme`, the status-bar colour and the color-scheme before
  the first frame. No mirror, an unknown value or a blocked storage paint dark (so an IndexedDB that loads a light
  setting switches a moment later, once). "Delete all data" removes the mirror with everything else.
- **Status bar and native controls:** `<meta name="theme-color">` = the painted theme's `--c-bg` (`#0A0C10` dark,
  `#F2F4F7` light; `THEME_COLOR` in `js/core/settings.js`), so Android draws dark icons on the light bar. The
  `<meta name="color-scheme">` and the `color-scheme` property of each token block follow the theme, so the time input
  of the reminders sheet, scrollbars and other native controls match.
- **The manifest stays dark:** `background_color` and `theme_color` in `manifest.webmanifest` are static and only paint
  the splash screen of an installed launch (icon centred on `#0A0C10`, §11.2); the page then sets its own theme-color.
- **Charts** read their colours from the tokens at every draw; a change of `data-theme` redraws every live chart, so
  a theme change never leaves a chart in the old colours.
- **Switching** (Settings, or the phone with Match phone) applies at once everywhere — the live ride included — with no
  animation of its own; nothing reloads, no ride state changes.

### 7.24 Guided workouts (1.3, ARCHITECTURE §10 D20)
The rider asked for ready-made rides in steps — "Pyramid", "Hill repeats", "Tabata" — where each step shows a target
cadence and knob level, a countdown and what's next, with voice cues and an optional pedalling beat. The shared model is
`js/core/workouts.js` (D20); the live engine `js/ride/workout-run.js` runs inside the recorder; the cues are
`js/ride/workout-cues.js`, the sounds and the beat `js/ui/workout-audio.js`, the panel `js/ui/workout-panel.js` (§5.2.10),
choosing and the summary card `js/ui/workout-picker.js` (§5.1.5, §5.4.2).

**The library** (`LIBRARY`; names and notes §9.15). Knob levels are offsets from your usual level (`settings.bike.level`,
8 in the examples), so one workout suits every rider; times are m:ss, cadence ranges rpm; "n ×" repeats the steps after
it.

| Workout | Intensity | Steps (time · knob · rpm) |
|---|---|---|
| Recovery ride | Easy | warm-up 3:00 · −3 · 70–80 — 9:00 · −2 · 75–85 — cool-down 3:00 · −3 · 70–80 (15 min) |
| Easy spin | Easy | warm-up 3:00 · −2 · 75–85 — 14:00 · −1 · 80–90 — cool-down 3:00 · −3 · 70–80 (20 min) |
| Steady 30 | Steady | warm-up 5:00 · −2 · 75–85 — 20:00 · ±0 · 85–95 — cool-down 5:00 · −2 · 75–85 (30 min) |
| Endurance 45 | Steady | warm-up 5:00 · −2 · 75–85 — 35:00 · ±0 · 80–90 — cool-down 5:00 · −2 · 75–85 (45 min) |
| Cadence builder | Steady | warm-up 5:00 · −1 · 80–90 — 5 × (2:00 · −1 · 85–95, 1:00 · −1 · 100–110) — cool-down 5:00 · −2 · 75–85 (25 min) |
| Pyramid | Hard | warm-up 5:00 · −1 · 80–90 — work 1, 2, 3, 4, 3, 2, 1 min at +1, +2, +3, +4, +3, +2, +1 (85–95, 85–95, 80–90, 75–85, 80–90, 85–95, 90–100) with rests of 1:00 (2:00 after the 4) · −1 · 80–90 between — cool-down 4:00 · −2 · 75–85 (32 min, 15 steps) |
| Hill repeats | Hard | warm-up 6:00 · −1 · 80–90 — 6 × (work 2:00 · +4 · 60–70, rest 2:00 · −1 · 85–95) — cool-down 4:00 · −2 · 75–85 (34 min) |
| Tabata | Hard | warm-up 6:00 · −1 · 80–95 — 8 × (work 0:20 · +3 · 105–115, rest 0:10 · −2 · 70–80) — rest 4:00 · −2 · 75–85 — 8 × (the same) — cool-down 4:00 · −2 · 70–80 (22 min, 35 steps) |
| Sweet spot 2 × 10 | Hard | warm-up 8:00 · −1 · 80–90 — work 10:00 · +2 · 85–95 — rest 4:00 · −1 · 85–90 — work 10:00 · +2 · 85–95 — cool-down 3:00 · −2 · 75–85 (35 min) |
| Over-unders | Hard | warm-up 6:00 · −1 · 80–90 — 3 × (2:00 · +1, 1:00 · +3, 2:00 · +1, 1:00 · +3, all 85–95; rest 2:00 · −1 · 80–90) — cool-down 4:00 · −2 · 75–85 (34 min) |
| Short sprints | Hard | warm-up 8:00 · −1 · 80–90 — 8 × (work 0:15 · +2 · 110–120, rest 1:45 · −1 · 80–90) — cool-down 5:00 · −2 · 75–85 (29 min) |

- **Choosing:** Today's ride "Workout…" → the Workouts sheet (§5.1.5) → "Ride this workout" saves `goals.ride` =
  `workoutGoal(w)` — the workout as written, offsets and all — through `ctx.setGoal()`. A workout chosen anywhere else
  (My bike workouts, §7.25; a training plan, the coach pick) may save `goals.ride` straight to settings: while no
  ride is active the recorder's next goal follows any goal saved there (`idleGoalFollows()`, js/app.js), so the next
  ride takes it either way.
- **The start:** when the ride starts (by pedalling or Start ride) the recorder resolves the workout against the usual
  level and the knob's scale (`resolveWorkout()`: every level clamped to 1…levels; a level just set on the bike card
  counts — Start ride saves it first) and keeps the resolved workout on the ride goal, so the snapshot, the saved ride
  and its summary hold the levels ridden. The first step starts at once.
- **Time:** the workout runs on the ride's moving time, the header clock (D6: seconds with cadence ≥ 1 rpm). Stopped,
  auto-paused, manually paused and disconnected seconds don't count, so the step and its countdown wait. A step starts on
  the second the previous one's time is complete (`stepAt()`); its countdown is m:ss, never 0:00 (the next step starts).
- **A step starts:** the app's knob level — the one the power estimate uses — becomes the step's level, as if the rider
  had turned the knob and set it on the − / + (a step without a level leaves it); the recorder emits 'workout-step'
  { index, count, step, next, level, at }; the demo bike follows; a crash-safety snapshot is written (D8); the rider is
  told (cues below) and the panel shows the step. A manual − / + or a pick in the knob picker wins: the engine leaves it,
  the panel adds "now 11", and the next step sets its own level again.
- **The usual level stays:** knob changes during a workout ride — the steps' and the rider's — never move
  `settings.bike.level`, which workouts are built around and where the knob level starts when the app opens. After the
  ride the app's level stays where the last step (or the rider) left it, as the knob itself does; a − / + on the bike
  card, or in a free ride, saves the usual level as before.
- **Laps:** a step of 60 s or more gets a lap of its own, closed when it starts; shorter steps in a row share one lap
  when they add up to 60 s or more (Tabata: warm-up · block · rest · block · cool-down), else they join the lap of the step
  after them (a 15-second sprint and its 1:45 rest), at the very end the one before — so the laps table reads as the
  workout (`workoutLapStarts()`). A workout's laps carry `workout: true`: they count (the Lap button's badge, the number
  and the delta of a later manual lap) but play no lap toast, sound or voice — the step's cue says it. Auto lap waits
  during a workout ride; the Lap button still works.
- **The end:** when the workout's moving time is complete, 'workout-done' fires, the ring completes (the goal is reached,
  §5.2.8), the panel says "Workout done" and the ride goes on as a free ride: the rider can keep pedalling or finish.
  After a minute more of moving time the rest of the ride becomes a lap of its own, from where the workout ended; a ride
  finished before that keeps those seconds in the cool-down's lap (no 0:05 lap).
- **Restored rides** (crash recovery, Resume ride, Undo) continue in the step their moving time says, with the knob level
  their snapshot holds (a manual choice included): no step starts again and nothing is replayed; one restored past the
  end knows where it ended.
- **Another goal mid-ride:** the paused ride's "Change goal" (§5.1.5) can replace the workout (its laps stay). A workout
  given to a paused ride (the goal sheet offers none) follows the moving time so far, its current step starting then.
- **The cadence chip** (§5.2.10; `CADENCE_RULES`): the first recorded second of a step decides on target, too slow or too
  fast; on target is left after 3 s more than 2 rpm outside the range and regained after 2 s inside it; too slow and too
  fast swap after 3 s beyond the margin on the other side. No state while paused.
- **Cues** (§8; `WorkoutCues`): a step start plays the step-change sound (Sounds), a short vibration of 40-60-40 ms
  (Vibration: the knob has to move, so this is the second vibration that doesn't confirm a touch, after the interval
  alert of §7.19) and, with Spoken updates on, its line `wo.say.step` "Work, 2 minutes. Knob 12. 60 to 70 RPM." —
  high priority: it cuts off a periodic update, never a lap or goal message. The first step, at the ride start, only
  speaks (the ride's start sound plays). In the last 3 s of every step one short beep sounds at 3, 2 and 1 s left
  (Sounds). The end plays the done sound, "Workout done." (Spoken updates), the cue toast `wo.cue.done` and 80-60-80 ms.
  Each step start is announced in `#sr-live` with its line, the end with "Workout done". A workout goal has no halfway,
  final-stretch or goal-complete cue (its steps say more). Nothing plays while the page is hidden (§7.11), and a step,
  a countdown second or the end processed more than 2.5 s late (a page catching up after Chrome froze it) cues nothing.
- **The pedalling beat** (optional; `settings.feedback.beat`, default off, remembered; the switch on the panel, and
  from 2.1 the row Settings › Bike rides › Pedalling beat): a
  metronome tick — one per pedal revolution, at the middle of the step's cadence range (60–70 rpm → 65 a minute) — a
  short 1320 Hz blip on the workout's own Web Audio context, queued ahead on the audio clock by a 25 ms look-ahead timer
  (120 ms ahead), so it keeps time while the page is busy; at a new step the tempo changes one new interval after the
  last tick, without a stutter. It plays only while riding, on the visible page, in a running workout and a step with a
  cadence target: paused, a step without a target (it returns with the next one), the end and a hidden page stop it.
  It is its own switch, so it plays with Sounds off too; before the page's first tap Chrome starts no sound at all.
- **Afterwards:** the summary and the ride detail show the workout card (§5.4.2 item 3b); the ride keeps its workout
  goal (the resolved steps) and is named after it, so History lists "Pyramid". Demo workout rides count nowhere (§7.16).

### 7.25 Your own workouts (1.3, ARCHITECTURE §10 D21; Workouts › My workouts › My bike workouts, §5.13)
The rider builds rides in steps and keeps them ("build and save your own steps"). Rules: the pure
`js/core/workout-draft.js` on the shared workout model (`js/core/workouts.js`, D20); the sheets:
`js/ui/workout-editor.js`; copy: §9.16.

- **Where they live:** `settings.training.custom`, at most **30** workouts, in the rider's order; each a Workout with
  source `'custom'` and an id `'my-…'` (`newWorkoutId(now, the ids taken)`). Every step holds an absolute knob level
  (1…`settings.bike.levels`) or none — "your choice" — never an offset, and a cadence range or none. Backups carry them
  like every setting. A stored level survives a change of Knob levels; the editor and a ride use at most the knob's
  top level.
- **Entry** (2.1): My bike workouts (`wt.mine.bike`) under Workouts › My workouts and on the Bike side of the
  Library, and [+] New › Bike workout (§5.13, §5.15), open the sheet `.sheet--workouts` (title `set.goals.workouts`),
  a base sheet (as the paused sheet, §3.8) so that the step and repeat sheets open above it. In 1.3–2.0 the row
  Settings › Goals › My workouts opened it (value `set.goals.workouts.none` "None yet", or `set.goals.workouts.value`
  "3 workouts"), as did `#/settings?open=workouts`, which now opens `#/workouts?section=mine` (§7.40).
- **List view** (`.wo-list`): no workout yet → the lead `wo.my.lead`. Otherwise a `.list` of `.wo-item` rows
  (`.list-row--stack`): the name (bold), `wo.my.meta` ("32 min · 15 steps": minutes rounded, the clock under a minute),
  then on one row `.btn.btn--sm` `wo.my.ride` (`i-play`), `.btn.btn--ghost.btn--sm` `common.edit` (`i-edit`) and, at
  the right, the `.icon-btn`s Duplicate (`i-copy`) and Delete (`i-trash`); each is named with the workout
  (`wo.my.rideAria` "Ride Sam's hills", `wo.my.editAria`, `wo.my.duplicateAria`, `wo.my.deleteAria`). Footer: the
  primary `wo.my.new` (`i-plus`) and `.btn--ghost` `wo.my.fromLibrary` (`i-copy`). With 30 workouts both and every
  Duplicate are disabled and a `.dq` above them says `wo.my.full`.
  - **Ride** makes the workout the next ride's goal — `workoutGoal(w)` through `ctx.setGoal`, i.e. the recorder's next
    goal and `settings.goals.ride` — closes the sheet, goes to Ride home and shows the toast `wo.my.next` ("Sam's hills
    is your next ride."). The Today's ride card shows it (§7.24) and the next ride takes it.
  - **Edit** opens the editor on the workout.
  - **Duplicate** saves a copy right after it at once: a new id and the name `wo.my.copyName` ("Copy of Sam's hills";
    " 2", " 3" … added when that name is taken; at most 40 characters), its steps exactly as stored. Focus goes to the
    copy's Edit.
  - **Delete** asks (`wo.my.deleteConfirm` "Delete {name}? You can undo for 10 seconds.", danger `wo.my.deleteOk`),
    removes it and shows the toast `wo.my.deleted` with Undo (10 s), which puts it back in its place — unless the
    list is full again, then the toast `wo.my.full` says so. A ride goal already set to it stays: the goal holds its
    own copy.
- **Library view** (`.wo-lib`, from Start from a library workout): a head row (`.btn--text` `common.back`, an `h3`
  `wo.my.fromLibrary`), the lead `wo.my.lib.lead` with the usual knob level, then the 11 library workouts (§9.15) as
  `.list-row`s — name, note, minutes. A tap opens the editor on a new workout copied from it (`libraryCopy()`): named
  `wo.my.copyName` ("Copy of Pyramid", made unique like a duplicate), its note and intensity kept, and every offset
  worked out against the usual level (`settings.bike.level`) and kept on the knob (`resolveWorkout`), so the copy holds
  absolute levels. Nothing is kept until Save.
- **Editor view** (`.wo-ed`): a head row (`common.back`, an `h3` `wo.my.new` or `wo.my.edit`); the `.field`s Name
  (`wo.my.name`; required, `maxlength` 40, hint `wo.my.nameHint`) and Note (`wo.my.note`; optional, a 72 px textarea,
  `maxlength` 200); then the section `wo.my.steps` (an `h4.overline`): `wo.my.noSteps` while there is none, else the
  `.list.wo-steps` of `.wo-step` rows. A row is the step as one button (`.wo-step__main`: its number in a 28 px
  surface-2 circle, the type `wo.my.kind.*`, the line "2:00 · level 9 · 80–90 rpm" — `wo.my.line.levelFree` /
  `wo.my.line.cadenceFree` for a target left free; named `wo.my.sr.step` "Step 3, Work, 2:00, level 9, 80 to 90 rpm")
  that opens the step sheet, then two 48 px `.icon-btn`s `wo.my.up` / `wo.my.down` (`i-arrow-up` / `i-arrow-down`;
  `aria-disabled` at the ends). Under the list, side by side, the `.btn--ghost`s `wo.my.addStep` (`i-plus`) and
  `wo.my.repeat` (`i-refresh`; disabled without a step). Footer (sticky): `.wo-save` — the live total `wo.my.total`
  ("Total 32:00 · 15 steps", updated with every change, `aria-live` polite) beside the primary `common.save`
  (`i-check`).
  - **Add step** appends work · 2:00 · the usual knob level · 80–90 rpm (`newStep()`) and focuses it (disabled at 60
    steps).
  - **Move up / move down** swap the step with its neighbour. Focus stays on the moved step's arrow (on the other
    arrow once it reaches an end) and `#sr-live` says `wo.my.sr.moved` ("Step 3 is now step 2."). No drag needed.
- **Step sheet** (`.sheet--wostep`, title `wo.my.step.title` "Step 3"; every change applies to the draft at once and
  the row and the total behind follow):
  - Type `wo.my.step.kind`: a `.seg` Warm-up · Work · Rest · Cool-down (`.wo-kind`: 2 × 2, one row of four where the
    sheet is at least 380 px wide).
  - Duration `wo.my.step.duration`: a `.num-stepper` showing m:ss; − / + go in steps of **10 s below 2:00, 30 s below
    10:00 and 1 min from there** (`durationStep()`), within **0:10 … 1:00:00**; a value off that grid (a library 0:15)
    moves to the next grid point in that direction. Typing: "2:30", "1:00:00" or a number of minutes ("2", "1.5"); a
    value outside the range is kept in it with `valid.high` / `valid.low`.
  - Knob level: the switch row `wo.my.step.level` (sub `wo.my.step.levelOn` / `wo.my.step.levelFree`) over a
    `.num-stepper` 1…`settings.bike.levels` ("9 /16"), dimmed while off. Off is "your choice" (no level); on again
    brings back the last level (the usual level for a new one).
  - Cadence: the switch row `wo.my.step.cadence` (sub `wo.my.step.cadenceOn` / `wo.my.step.cadenceFree`) over the
    steppers `wo.my.step.low` and `wo.my.step.high` (rpm, 30–160, steps of 5; the other end follows so low ≤ high),
    dimmed while off.
  - Then `wo.my.step.duplicate` (`.btn--ghost`: a copy right after it) and `wo.my.step.delete`
    (`.btn--ghost.btn--danger`), both closing the sheet (a value still being typed applies to this step first); a
    delete shows the toast `wo.my.step.deleted` with Undo (10 s), which puts the step back in its place. The toast stays
    usable over the step and repeat sheets and the leave question: Undo first closes a step or repeat sheet opened
    since (its changes stay), because the steps it points at by number would move, and a step put back behind the
    leave question shows when Keep editing brings the sheet back. Footer: the primary `common.done`. Back, Esc, the
    scrim or a drag close the step sheet only; focus returns to the step's row.
- **Repeat sheet** (`.sheet--worepeat`, title `wo.my.repeat`): the lead `wo.my.repeat.lead`; the steppers
  `wo.my.repeat.from` and `wo.my.repeat.to` (step numbers; the other follows so from ≤ to; at first the last two
  steps), the run under them (`wo.my.repeat.run` "2 steps, 3:00 each time"), `wo.my.repeat.times` (**2–20**, the first
  time included), the result `wo.my.repeat.result` ("The workout will have 21 steps and last 47:00.") and the primary
  `wo.my.repeat.ok`. The copies go right after the run (`repeatSteps()`: A, B, C with B–C × 3 → A, B, C, B, C, B, C)
  as plain steps, each edited on its own. A result over **60 steps** or **4 hours** shows `wo.my.err.tooMany` /
  `wo.my.err.tooLong` instead and disables Repeat. Done: focus on the first copy and `#sr-live` says
  `wo.my.repeat.done` ("Added 4 steps."; the new rows say it on screen — a toast would sit over Save).
- **Save** (`saveErrors()`, then `toWorkout()` = `validateWorkout()` with the rider's knob): a name is required
  (`wo.my.err.name` under the field, which takes focus), at least one step (`wo.my.err.steps` under the steps, focus
  on Add step), at most 60 steps and 4 hours, and a new workout needs a free place (`wo.my.full`). A new workout gets
  an id from `newWorkoutId()` and goes to the end of the list; an edit keeps its id, its place and its intensity (new
  workouts are `'steady'`, library copies keep theirs). Then the list, with focus on the workout's Edit, and
  `#sr-live` says `wo.my.saved` (the list shows it; a toast would sit over the footer's buttons). When the next ride's
  goal is this workout, it takes the new version.
- **Leaving with unsaved changes asks first.** Unsaved = the draft differs from where its editing started (`isDirty()`:
  the name and note as stored, every step's type, time, level and cadence); a blank new workout or a fresh library copy
  is not changed until the rider changes it. The editor's Back and, on the sheet, Back, Esc, the scrim or a drag open
  the dialog `wo.my.leave.title` / `wo.my.leave.body` with `wo.my.leave.keep` (focused) and the danger
  `wo.my.leave.discard`; Keep editing brings the sheet back as it was (view, draft, scroll position, focus). When the
  app closes the sheet itself — a ride starting (auto-start opens the live ride), the Workouts view going — the draft
  is kept in memory and the next My workouts opens on it; a question of the sheet still open closes too, as Cancel
  (the leave question keeps the draft, the delete question `wo.my.deleteConfirm` keeps the workout), so nothing of
  My workouts stays over the live ride.
- **Windows:** 390 × 844 and 360 × 640 a bottom sheet whose body scrolls under the sticky footer; 844 × 390 the side
  sheet (§3.8); short windows (412 × 430, §3.14) the bottom sheet, scrolling. Under 610 px tall (short windows and the
  landscape side sheet) the list's two footer buttons sit side by side, 56 px tall with 15 px labels (the library one
  on two lines), so the list keeps its room. Nothing here depends on the units.
- **Accessibility:** every target ≥ 48 px (`.btn--sm` 40 px with its 48 px hit area); fields have real labels, their
  hints and errors tied with `aria-describedby` (and `aria-invalid`); switches are `role="switch"`; each stepper is a
  group named by its label; each view's heading takes focus when it opens (the name field for a new workout). Toasts
  appear only where they carry Undo (a workout or step deleted) or after the sheet has closed (Ride); `#sr-live`
  says what was saved, added (`wo.my.repeat.done`) or moved (`wo.my.sr.moved`).

### 7.26 Training plans (1.3, ARCHITECTURE §10 D22; Workouts › Plans, §5.13; Ride home, §5.1.1)
The rider asked for "a 4–8 week plan, such as 'ride 45 minutes non-stop', that schedules workouts for you". The rules
are the pure `js/core/plans.js`; the row value, the Ride home card and the sheet are `js/ui/training-plan.js`. The code
calls a plan's rides sessions; the copy always says *ride* (§0.1): "ride 1 of 3", "Skip this ride".

**The plans** (`PLANS`, in this order; names, short names and lines `plan.<id>.name|short|desc`, §9.17). Every plan
has 3 rides a week, ridden in order. A ride is a library workout (§7.24, §9.15) under the plan's own workout id, or
a steady or easy ride built with `steadyWorkout()`: **steady** — the usual knob level, 80–90 rpm ("Steady 25 min");
**easy** — one knob level lighter, 75–85 rpm ("Easy 15 min"); from 20 minutes on, a 5-minute warm-up and cool-down two
levels lighter frame it (notes `plan.wo.steadyNote` / `plan.wo.easyNote`).

| Plan | Weeks | Week by week: ride 1 · ride 2 · ride 3 (minutes) |
|---|---|---|
| Get started (`get-started`) | 4 | Easy 15 · Easy 15 · Steady 15 — Easy 20 · Steady 15 · Easy 20 — Steady 20 · Easy 20 · Steady 25 — Steady 25 · Easy 20 · Steady 30 |
| Ride 45 minutes non-stop (`ride-45`) | 6 | Steady 20 · Easy 15 · Steady 20 — Steady 25 · Easy 15 · Steady 25 — Steady 30 · Easy 20 · Steady 30 — Steady 35 · Easy 20 · Steady 35 — Steady 40 · Easy 20 · Steady 40 — Steady 40 · Easy 20 · Steady 45 |
| Build stamina to an hour (`stamina-60`) | 8 | Easy 20 · Cadence builder · Steady 30 — Easy 20 · Cadence builder · Steady 35 — Easy 25 · Pyramid · Steady 40 — Easy 20 · Cadence builder · Steady 35 (an easier week) — Easy 25 · Sweet spot 2 × 10 · Steady 45 — Easy 25 · Hill repeats · Steady 50 — Easy 30 · Over-unders · Steady 55 — Easy 25 · Cadence builder · Steady 60 |
| Get faster (`get-faster`) | 6 | Sweet spot 2 × 10 · Steady 30 · Short sprints — Pyramid · Steady 30 · Over-unders — Hill repeats · Steady 35 · Tabata — Sweet spot 2 × 10 · Easy 25 · Short sprints (an easier week) — Pyramid · Steady 35 · Over-unders — Hill repeats · Steady 40 · Tabata |

**The plan you follow** (`settings.training.plan`, `validatePlanState`, CONTRACT_CHANGES §1.1): the plan's id; its
first day, stored as noon of that local day (`newPlanState`); the riding days (BYDAY codes, Monday first — the sheet
asks for exactly as many as the plan's rides a week, Mon · Wed · Fri to begin with); the rides done and skipped as
session keys (`'w2s1'` = week 2, ride 1). A new plan replaces the one before (`patchSettings` replaces it whole), "Stop
the plan" sets it to `null`, and backups carry it like every setting.

**The calendar** (`plannedDays`, `planStatus`; local calendar days held at noon, so a clock change never moves a ride):
- The k-th ride falls on the k-th riding day from the first day on, that day included: started on Thursday 26
  November with Mon · Wed · Fri, ride 1 is on Friday 27, ride 2 on Monday 30, ride 3 on Wednesday 2 December. With as
  many riding days as rides a week, plan week w is the 7 days from the first day + 7 × (w − 1).
- Rides go in order: the **next ride** is the first one neither done nor skipped.
- **Today's ride** is the next ride when its planned day is today or earlier. A missed ride **carries over**: it stays
  today's ride, day after day, until it is ridden or skipped. Riding on another day counts just the same — early, on a
  rest day, or late.
- **One plan ride a day:** after a plan ride today (a saved ride of today completed a ride of this plan), the next ride
  is due tomorrow at the earliest, so a plan that fell behind is never crammed into one day.
- **Due days** (the card and the plan page): the next ride's day is its planned day, or today (tomorrow after a plan
  ride today) when it carried over; each later ride falls on the first riding day after the ride before it, or on its
  planned day when that comes later. A plan that fell behind moves on from today instead of piling up.
- The plan is **finished** when every ride is done or skipped. There is no end date.

**Done** (`rideSession`, `planAfterRide`; `js/app.js` on `'ride-saved'`):
- A ride's goal says which ride of the plan it rode: "Ride this" makes that ride's workout the next ride's goal
  (`workoutGoal`, §7.24), with the workout id `plan-<plan id>-w<week>s<ride>` and source `'plan'`; the ride is named
  after it ("Steady 25 min").
- A saved ride completes that ride when it is not a demo ride (`source: 'sim'`, §7.16) and its moving time is at least
  90 % of the workout's (`PLAN_RULES.donePct`): the session key joins `done` (and leaves `skipped`). Other goals — a
  free ride, a library or your own workout, another plan's ride — never count, and a ride done once stays done.
- When the next ride's goal is still the workout of the ride just done, it moves on to the plan's next ride (a free
  ride once the plan is finished): a finished ride is never ridden again by accident, and the next plan ride needs no
  tap — just pedal (§0.2).
- A toast says how far the plan is: `plan.toast.done` ("Plan ride 4 of 18 done.") or, for the last one,
  `plan.toast.finished`.
- "Resume ride" (§7.17) takes the saved ride back: its ride of the plan is not done until the ride is saved again
  (`planAfterResume`; a demo ride never counted), and when the save had moved the next ride's goal on, that goal goes
  back to this ride (`afterResume`; into `goals.ride` only — the resumed ride keeps its own goal). So a resumed ride
  that is then discarded leaves the plan and the next ride's goal as before the save, and saving it again moves the
  goal on once more. Deleting a ride later changes nothing.

**Ride this, Skip, Stop:**
- **"Ride this"** (the card and the plan page) makes the ride's workout the next ride's goal through `ctx.setGoal` —
  the recorder's next-ride goal and `goals.ride`, as the Today's ride card shows (§5.1.5) — with the toast
  `plan.toast.set`; from the plan page the sheet closes and Ride home opens. Starting a plan never changes the next
  ride's goal: "Ride this" does, and from then on the plan keeps it.
- **"Skip"** (card) / **"Skip this ride"** (plan page) skips the ride; when it was the next ride's goal the goal moves on
  as after a done ride. The toast `plan.toast.skipped` has Undo (10 s), which puts the plan back unless it changed
  since, and the next ride's goal only while it is still the one the skip moved it to: a goal chosen since (a chip,
  Ride this) stays (`afterUndoSkip`).
- **"Stop the plan"** (plan page, confirm `plan.stopTitle` / `plan.stopBody`, the danger action never focused first):
  no plan any more, and a plan ride waiting as the next ride's goal becomes a free ride. The ✕ of a finished plan's
  card does the same without asking: nothing is left to lose.

**"Today's plan" on Ride home** (`.plan-card`, a `<section>` labelled by its `h2`; while a plan is on, never during a
ride; after the recap and the backup reminder, moving with them, §5.1.1):
```
┌ .plan-card ── TODAY'S PLAN ──────────────── See plan ┐  h2.overline plan.card.title + .btn--text plan.card.see
│ Week 2 · ride 1 of 3 · Steady 25 min                  │  .plan-card__line (plan.card.session)
│ Keep pedalling for 25 minutes at a pace you could     │  .plan-card__note: the workout's note
│ talk at.                                              │
│ [Ride this]  [Skip]                                   │  .btn.btn--sm · .btn--ghost.btn--sm
└───────────────────────────────────────────────────────┘
```
- **A ride due today:** as drawn. Once the next ride's goal is that ride, "Ride this" gives way to `.plan-card__set`
  (`i-check` in `--c-ok` + `plan.card.set`). Both buttons are secondary: the bike card holds the view's one primary
  (§4.2).
- **Nothing due today:** `plan.card.next`, "Next: Thursday · Steady 25 min" (the day: "tomorrow", the weekday within
  the week, else "Mon 7 Dec", in `DATE_LOCALE`), after `.plan-card__done` (`i-check` + `plan.card.doneToday`) when a
  plan ride was done today.
- **A finished plan:** head `set.goals.plan` with `.plan-card__close` (✕, named `plan.end.close`), then
  `plan.end.allTitle` (every ride done) or `plan.end.title`, the line `plan.end.line`, and the `.btn.btn--sm`
  `plan.end.another`, which opens the sheet on the plans.
- "See plan" opens the plan sheet. The card is rebuilt only when what it shows changes (Ride home's 30-s clock carries it
  into a new day); a rebuild keeps the keyboard focus (on the card itself when its button went away), and a card that
  goes away hands the focus on like the recap (§7.20).

**The plan sheet** (`.sheet--plan`, title `set.goals.plan`; from Workouts › Plans — Settings › Goals › Training plan in
1.3–2.0 — and from the card).
One sheet whose body changes view; each view's `h3.plan__title` (tabindex −1) takes the focus when the view changes,
and also when a settings change takes away the control that had it (the last ride skipped turns the plan page into the
finished plan): the focus never drops out of the sheet (`redrawFocus`).
- **The plans** (no plan; a finished one after "Choose another plan"): `.plan__lead` `plan.lead`, then a `.list` of the
  four plans: `.list-row` buttons with the name, `plan.facts` ("6 weeks · 3 rides a week"), the plan's line and a
  chevron.
- **One plan** (a tap on a row): `.plan__head` — Back (`.btn--text`, chevron-left, `common.back`: the plans again, focus
  on that plan's row) and the name — then `plan.facts`, the plan's line, every week (`.plan-week`: overline
  `plan.weekN`, then its rides' names joined by " · "), and the start: a `.field` `plan.start.when` holding an
  `<input type="date" class="input">` (the phone's own date picker; today up to 60 days ahead; a day in the past starts
  today); a `.field` `plan.start.days` naming a `role="group"` `.plan-days` of seven `.chip`s (multi-select,
  `aria-pressed`, short day names of `DATE_LOCALE` with the full names as accessible names, the reminders sheet's grid,
  §5.7.2), described by the hint `plan.start.daysHint` ("Choose 3 days."); and, while the fields make a start, a `.dq`
  (`i-calendar`) `plan.start.first` ("First ride: Friday 27 November."). Footer: the primary `plan.start.go`, disabled
  until exactly as many days as the plan's rides a week are chosen and the day is valid; it saves the plan and shows
  the plan page.
- **The plan page** (a plan on): the plan's name and `plan.page.progress` ("Week 2 of 6 · 4 of 18 rides done"); the
  `.plan-next` block — `plan.today` (brand-text) or `plan.nextDay` ("Next: Thursday"), the workout's name (17 / 800),
  `plan.ride` with the workout's minutes, knob levels against the usual level and cadence range (`plan.targets`: "Week 2
  · ride 1 of 3 · 25 min · knob 6–8 · 70–90 rpm"), its note, and `plan.card.set` once it is the next ride's goal
  (`plan.card.doneToday` first after a plan ride today); every week (`.plan-week`: the overline, then an `<ol>` of
  `.plan-sess` rows — an 18 px marker drawn like the bike card's connecting steps: done a `--c-ok` check, skipped a
  `--c-text-3` dash, today the brand ring and dot, else an outline ring; the ride's name; on the right `plan.status.*`
  or its due day, "Thu 3 Dec"; the words carry the state); the `.dq` (`i-info`) `plan.note`; the `.btn--text.btn--danger`
  `plan.stop`. Footer, two equal buttons: the primary `plan.rideThis` and the `.btn` `plan.skipThis`. The page follows
  every settings change (Skip, its Undo) and keeps the focus where it was.
- **A finished plan:** its name, a `.plan-next` with `i-check` + `plan.end.allTitle` / `plan.end.title` and
  `plan.end.line`, every week; footer: the primary `plan.end.another` (the plans).
- The sheet opens on the plan page's heading (never on "Stop the plan", the first button in its body) or on the first
  plan. 360 × 640 and 390 × 844: a bottom sheet whose body scrolls under the sticky footer; 844 × 390: the side sheet
  (§3.8); short windows such as 412 × 430 (§3.14): the bottom sheet, scrolling the same way.

**Workouts › Plans** (§5.13; in 1.3–2.0 the row Settings › Goals › Training plan): the Training plans row's sub-line
is `wt.count.plans` ("4 plans") while no plan is on, else `planRowValue()`: `set.goals.plan.value` — the plan's short
name and the week of its next ride, "Ride 45 min · week 2 of 6" — or `set.goals.plan.done` once every ride is done or
skipped (`set.goals.plan.off` without a plan, which the tab never shows).

**Not in 1.3:** plans of your own, other numbers of rides a week, moving a single ride to another day, and reminders
per plan ride (Ride reminders, §7.21, already remind on the days you choose).

### 7.27 Coach pick (1.3, ARCHITECTURE §10 D23; Ride home, §5.1.1)
What the rider asked for: the home screen suggests today's ride — easy, steady or hard — from the recent rides and what
is left of the weekly goal. The pure `coachPick({ rides, settings, now, t })` of `js/ride/coach.js` picks one workout of
the library (§9.15) — or a steady ride of the minutes the week needs — and a reason (a `coach.why.*` key with its
params); `js/ui/coach-card.js` shows it as a card (§4.10, copy §9.18). Non-demo rides only; days are local calendar
days and weeks ISO weeks in local time (DST-safe), as History and Progress count them (§7.14).
- **A hard ride:** the rider's own rating decides when there is one — Hard, Very hard or All out (RPE 6 or more) is
  hard, Easy or Moderate is not, whatever the numbers say (a knob set differently from what the app believes skews the
  estimate). Unrated: a hard workout ridden for at least half its length, an intensity (NP ÷ FTP) of 0.85 or more as
  the summary shows it (two decimals), a training load of 100 or more (the whole number shown), 5 min or more in power
  zones 5–7, or 20 min or more in zones 4–7. A day is hard when one of its rides is; its training load is the sum of
  its rides'.
- **Form** is the number Progress shows (yesterday's fitness − yesterday's fatigue, as a whole number), used only once
  Progress has its baseline — the first non-demo ride is 28 days old or more. Before that the coach goes by the last
  two days.
- **The rules, first match wins** (constants `COACH_RULES`, tests/coach.test.mjs):

| # | When | Pick | Reason |
|---|---|---|---|
| 1 | no non-demo ride yet | easy · Easy spin | `first` |
| 2 | a hard ride yesterday, or form below −20 | easy · Recovery ride after two hard days in a row, after a hard day with a training load of 150 or more (its summary said "Expect to feel it tomorrow") or with form below −30; else Easy spin | `hardDays`, `hardYesterday`, `tired` (in that order) |
| 3 | fewer than 3 non-demo rides | steady · Steady 30 | `new` |
| 4 | the last ride 7 or more calendar days ago | steady · Steady 30 | `back` |
| 5 | the weekly goal not met, at most 3 days left (today included: Friday to Sunday) and more than 30, at most 60, minutes a day needed (the week card's "about {n} min a day", §5.1.4) | steady · a ride of those minutes rounded up to 5 (35–60): Endurance 45 for 45, else a steady ride of its own, "Steady {n}" | `week` (minutes left, days left) |
| 6 | fresh: form above +5; or no hard ride yesterday or the day before, with form −10 or above once it counts | hard · the next hard workout after the last one ridden: Pyramid → Hill repeats → Tabata → Sweet spot 2 × 10 → Over-unders → Short sprints → Pyramid; none ridden yet: Pyramid | `fresh`, `rested` |
| 7 | otherwise | steady · the ride of rule 5 when the week needs more than 30 (at most 60) minutes a day; else Steady 30 and Cadence builder in turn (the one not ridden last) | `week`, `steady` |

- **Why these numbers:** in steady training form hovers around 0, so "form above about −5" alone would make most days
  hard; a hard day therefore needs two easier days behind it (rest days count), or the form Progress itself calls
  Fresh (above +5, "Good day for a hard ride."). Form "well below zero" is below −20, deep in Progress's Building;
  below −30 (Overreaching, "Take a rest day.") the coach offers its gentlest ride. A hard workout is 22–35 minutes, so
  the week asks for a longer steady ride only when it needs more than 30 minutes a day.
- **Never guilt** (§0.1): the week is named only while it can still be met with at most an hour a day — further behind,
  the day is picked as usual — and a day that should be easy stays easy, however much of the week is left. The rotation
  follows the library workouts the rider rode (any length; your own workouts and demo rides never move it), so the
  last hard one never comes twice in a row.
- **The steady ride of its own** (rule 5): `steadyWorkout` of the workout model — 5 min warm-up, the steady part, 5 min
  cool-down — named `coach.wo.steady` ("Steady 50") with the note `coach.wo.steadyNote`; an app-made workout like the
  library's (source 'library', id `coach-steady-<n>`, not one of the 11).
- **The card** (`.coach`): the overline "Coach pick"; the pick `coach.pick` — "Easy today · Recovery ride · 15 min"
  (`coach.level.*`, the workout's name, its minutes); the reason in one line; "Ride this" (`.btn.btn--sm`: the bike
  card keeps the view's one primary, §4.2) and "Not today" (`.btn--ghost.btn--sm`).
- **Ride this:** the workout becomes the next ride's goal, as every 1.3 start does (`goals.ride` = the workout goal,
  ARCHITECTURE §10 D20) — through `ctx.setGoal()`, so the recorder takes it too — and the toast `coach.set` ("Up next:
  Recovery ride."). The card goes: Today's ride now shows the workout. A chip or the goal sheet picking another goal
  brings the card back.
- **Not today:** hides the card for the rest of the local day: `kv 'coachHiddenDay'` = today as 'YYYY-MM-DD' (per
  device, not a setting, so a backup never carries it, like §7.20's dismissals). Tomorrow brings a new pick.
- **When it shows:** never during a ride; not while a training plan is on (`settings.training.plan` set: the plan's
  card takes this place, §7.26); not on the very first start — no bike connected yet (`settings.bike.lastName` unset)
  and no non-demo ride — so "Find my bike" keeps its place above the fold (from the first connection on, "Start easy"
  shows, after the bike card while it is connected); not after Not today, that day; not once today has 10 min or more
  of non-demo riding (the streak rule: today's ride is done); not while the pick already is the next ride's goal. The
  pick is worked out again whenever Ride home renders its cards — rides loaded, a ride saved, deleted or resumed,
  settings changed, and every 30 s (a new day) — and nothing shows before both the rides and the kv memory are in, so
  a pick never flashes for an empty history (when the rides cannot be read, no pick shows either).
- **Placement** (§5.1.1, ARCHITECTURE §10 D16): after last week's recap and the backup reminder, else right under the
  greeting; while the bike is connecting, connected or asleep it moves with them after the bike card, so the knob-level
  row and Start ride stay on screen. Landscape: the left column. A move keeps the keyboard focus; when the card goes
  under the finger or the keyboard (Ride this, Not today), focus moves on to the next card, else the week card.
- **Accessibility:** a `<section>` labelled by its `h2` ("Coach pick"); "Ride this" is described by the pick line
  (`aria-describedby`), so TalkBack reads "Ride this, Easy today · Recovery ride · 15 min"; both buttons have 48 px
  targets; nothing is announced (the toast is a status, as always); nothing moves on its own.

### 7.28 Race your past self (1.4, ARCHITECTURE §10 D24)
The rider asked to "pick an earlier ride, or your best ride of the same length, and see live whether you're ahead or
behind". The rules are the pure `js/ride/ghost.js`; `js/ui/race.js` loads the ghost, shows the race and stores the
result.
- **Choosing** (Ride home, §5.1.5): the "Race…" chip at the end of Today's ride's chip row opens the sheet "Race your
  past self": "No race"; **Your best over a distance** — 5 · 10 · 20 · 30 km (mi for imperial riders), only those some
  earlier non-demo ride reached (by its summary distance); the ghost is your fastest earlier ride to that distance:
  the moving time at which its distance stream first reached it (interpolated within the second; a tie keeps the
  earlier ride); **An earlier ride** — the last 20 non-demo rides with a distance (date, distance, moving time), newest
  first. From a ride's detail page (History), ⋯ › "Race this ride" chooses that ride. Demo rides are never offered as
  ghosts, nor rides without a distance; a demo ride may race a real ghost.
- **The choice** is the setting `goals.race` = `{ rideId, distanceM }` or null (CONTRACT_CHANGES §1.1–1.2; `distanceM`
  null for an earlier ride), independent of `goals.ride`: a race combines with any goal, target zones included. It
  applies to the next ride and is cleared once that ride is saved or discarded — a crash-recovery Discard included; a
  ride taken back by Undo or "Resume ride" keeps its race (none if it had none) and neither repeats the end toast nor
  a lead line, and a race chosen meanwhile stays for the next ride (after a reload the 5-minute "Resume ride"
  continues without its race, and a race chosen since still waits for the next ride). A race whose ghost ride was
  deleted means no race, quietly: no line on Ride home, no chip, "No race" checked in the sheet.
- **Best times** come from the rides' streams, read one at a time the first time they are needed (longest ride first,
  so the longest distances settle first) and kept per device in `kv 'raceSplits'` with each ride's summary distance and
  moving time as a fingerprint: a recalculation that changes a ride's distance makes its entry stale. Backups never
  carry it; "Delete all data" removes it.
- **Live** (§5.2.4): when the ride starts, the ghost's streams load from IndexedDB (`ctx.db.streams.get`). The two rides
  are compared at **equal moving time** — the moving seconds of `metrics.summarize()` (cadence ≥ 1 rpm, D6), so pauses
  and stops count for neither side:
  - the **distance gap** = your distance − the ghost's after as many moving seconds: "0.12 km ahead" / "0.09 km
    behind", in the app's distance format (km or mi, 2 decimals, §6); "Side by side" while it reads 0.00 (never
    "Level", the knob's word);
  - the **time gap** = the moving time the ghost needed to reach your distance − yours: "+0:14" / "−0:09" (true minus);
    past everything the ghost rode, the ghost's time to its own end − yours to that point; none before either side has
    a distance, and none beside "Side by side";
  - **best over a distance**: the ghost rides to the line and waits there (what it rode after the line does not count);
    when you reach the distance the chip shows the result, "You 18:20 · best 18:42" (both times to the line, to the
    nearest second), and stops comparing;
  - **an earlier ride that ends before you**: the chip keeps the final gap — the gap at the ghost's last moving second —
    beside "Your past self stopped here", and it no longer changes;
  - **the end** comes once as a cue toast (6 s, `i-flag`): `race.toastStopped` "Your past self stopped here · 0.07 km
    ahead" or the result "You 18:20 · best 18:42" — a narrow hero's chip (landscape, 360 px) has no room for the words.
- **Voice** (§8, §9.5): with Spoken updates on, one short line when you take or lose the lead — "You're ahead of your
  past self." / "Your past self is ahead." The lead changes hands only 10 m past level (so a level race never flips it
  every second); the first line comes once a side leads, never in the first minute of moving time; at most one line a
  minute; none after the race has an end. `#sr-live` announces the same lines (voice on or off) and, once, the end (the
  toast's words).
- **Result** (§5.4.2): stored on the ride record as `race: { rideId, distanceM, gapM, gapSec, complete }` (CONTRACT_CHANGES
  §6.1): the gaps at the end of the ride, to 0.1 m and 0.1 s; `complete` when the race had an end (the ghost stopped
  first, or you reached the line). The summary and the ride detail show it in the `.race-result` card under the
  headline trio — a complete race: "You beat your past self by 0:42" (the time gap; the distance when there is none) /
  "0.12 km behind your past self" (a best-over-distance race says the time: "0:23 behind your past self") / "Level with
  your past self"; a ride that ended first: "0.25 km ahead of your past self" / "0.25 km behind your past self" — a lead,
  not a win. Under it, what was raced: "Your best over 10 km · you 18:20 · best 18:42" (the times when you reached the
  line) / "Your ride of Wed 18 Nov · 10.42 km · 32:10" (while that ride is still here). A demo ride keeps its result like
  any ride; a race never counts toward weekly minutes, streaks, records, totals, badges or challenges.
- **Explanations:** a long-press on the chip or the card opens the explanation of `race` (§9.6); the chip's live value
  is its words with the time gap small.

### 7.29 Monthly challenge (1.4, ARCHITECTURE §10 D25)
The rider asked for a goal per month, "for example 'December: 200 km', with bronze, silver and gold levels". Until 4.0.1
it counted the kilometres of bike rides. Since 4.0.2 it counts the **active minutes of every activity** (the rider, on
13 Dec 2026: the bike is not the focus any more; asked whether the challenge should count everything, "Yes"): minutes,
because strength, yoga and stretching have no kilometres. The pure `js/core/challenge.js` works it out from the history
alone: nothing is stored, there is no setting, and the same records always give the same challenge. `js/ui/challenge.js`
writes the Progress card and the words on an activity's page.
- **Month and minutes:** calendar months in local time, from the 1st at 00:00 to the 1st of the next month at 00:00,
  built from dates (a 23- or 25-hour DST day changes nothing). An activity counts in the month it **started** in (as
  weeks do, §7.14), with the time the weekly goal counts (`activity.goalSec`, §7.38): a ride, a walk, a run or a machine
  session its moving time, a workout (strength, stretching, yoga, Pilates) its work time, never the rests. **Demos never
  count:** not for the minutes, not for the targets, not as the first activity.
- **Gold** = the average minutes of the **three months before** this one × 1.25, rounded **up** to 10 while it is at
  most 100, to 25 up to 500 and to 50 above (187.5 → 200, 101 → 125, 501 → 550), and never below 60, an hour a month.
  Only **whole months with Momentum** count in that average: the month of the rider's **first activity** holds just part
  of a month (counting it made gold far too easy), and the months before it none. With a first activity in October,
  October and November use the starter levels, December averages November alone, January (November + December) ÷ 2 and
  February all three. After that first month, a month without activity counts as 0. Each month adds the **whole minutes**
  the card shows for it: 160, 160 and 160 always give 200, whatever the seconds.
- **Silver** = 75 % and **bronze** = 50 % of gold, each rounded to the nearest 5, halves up: gold 200 → 150 and 100,
  gold 125 → 95 and 65, gold 60 → 45 and 30.
- **Starter challenge:** no whole month to average (the first two months: the first activity's and the next), or no
  activity in those months → bronze, silver, gold = **200 / 400 / 600 min**: about 50, 100 and 150 minutes a week, the
  last one the weekly goal's own start value.
- **Reached:** a level is reached when the month's minutes are at least its target; a target met exactly counts. The
  card shows whole minutes **rounded down** ("99 min so far", never "100" before bronze at 100) and what is left to the
  next level from that number, so the two always add up ("120 min so far · 30 min to silver").
- **For everyone:** the card and Create's row are there whatever Settings › Activities has on (until 4.0.1 only with the
  bike, or after a first ride).
- **Progress card** (`.chal`, §4.10, right under the weekly goal, §5.6), top to bottom:
  - the heading `chal.title` "Monthly challenge";
  - the goal line `chal.goal` "December: 200 min" (the month's name in `DATE_LOCALE`, the gold target) over `chal.sub`
    "120 min so far · 5 days left" — the days left count today, and the last day reads "120 min so far · Last day"
    (`.one`). The two lines are one long-press / Enter target (≥ 48 px) with the explanation `explain.challenge.*`
    (§9.6), like every number on Progress;
  - a 10 px bar: surface-3 track, `--g-brand` fill = the minutes ÷ gold (full from gold on), and three 4 × 22 px
    marks at bronze ÷ gold, silver ÷ gold and the bar's end, each in its medal colour with a 2 px surface-1 halo (as
    the zone bar's marker), so they read on the track and on the fill;
  - a 3-column legend: a 16 px medal, the level's name and its target ("Bronze" / "100 min") — reached medals filled,
    the others an outline in their colour, so the state never rests on colour alone;
  - the next-level line `chal.next.*`: "45 min to bronze" · "Bronze reached · 30 min to silver" · "Silver reached · 48
    min to gold" · "Gold reached — all three medals";
  - over a hairline, the overline "Last 6 months" and one cell per month, oldest first, the newest on the right: the
    short month name ("Jun"), then a 24 px filled medal with its word, or "—" for no medal. Each past month is worked
    out exactly as its own card was (its targets from the three months before it). Only months from the month of the
    first activity on are drawn, right-aligned in sixths of the row; with none, the row is left out, so a new rider
    never sees a line of dashes for months before Momentum.
- **Medal colours** (marks, never text): bronze `--pz5`, silver `--pz1`, gold `--pz4` — the zone fills whose hues read
  as the three metals in both themes, ≥ 3.48:1 against the card (§2.2, §2.3.1). A medal always sits beside its word.
- **After an activity** (§5.4.1, §5.4.2): a ride that takes its month's minutes past one or more levels gets the header
  "DECEMBER CHALLENGE" (`cel.chal.over`) · "Silver reached" (`cel.chal.title`, the highest level it crossed) with the
  medal (`i-clock`) and the static confetti, and the line `cel.chal.sub.*` "152 min so far · 48 min to gold" (after
  gold: "205 min so far · all three medals"). Priority: PR › goal › weekly goal › **challenge** › streak › plain; when a
  higher header wins, the challenge still shows in the achievement strip, after the weekly goal: `ach.chal` "December
  challenge" · "Silver" · "152 min so far" (`ach.chal.delta`). The detail of the ride shows the same card. 4.0.2: so do
  the pages of a workout (in its strip, after the week's goals; the workouts challenge of §7.50 keeps its own card), of a
  walk or a run and of a machine session (a strip of this one card: at the top of the page right after the activity,
  under the numbers when the page is opened later). Demos keep "Demo ride.".
  A level comes from the activities of the month that **started before** this one (never from later ones), so the
  summary and every later look at it agree; deleting or restoring activities can move a medal to another one.
- **Accessibility:** the card is a `<section>` labelled by its heading; the bar is `role="img"` named `sr.chalBar`
  ("120 of 200 minutes this month"); each legend cell reads `sr.chalLevel` / `sr.chalLevelReached` ("Bronze, 100
  minutes, reached"), each month `sr.chalMonth` ("June 2026: Gold, 213 of 200 minutes"; without one "No medal"). Nothing
  is announced (`#sr-live` stays for ride events, §12) and nothing moves, so there is no motion to reduce.

### 7.30 Badges (1.4, ARCHITECTURE §10 D26; Progress card §5.6, page §5.6.1, summary §5.4.1–5.4.2)
Milestones the rider has earned, and the next one to aim for ("10, 50 or 100 rides, 100, 500 or 1,000 km, hours
ridden, and streaks"). The pure `js/ride/badges.js` works them out from the ride history each time Progress, the
Badges page or a summary renders; **nothing is stored** (no setting, no kv record, nothing on the ride), so a deleted,
restored, merged or recalculated ride, or a change of units, moves the badges with it. `js/ui/badges.js` writes the
words.
- **Groups and badges** — 30, in page order:

| Group (`badge.group.*`) | Icon (§11.1) | Badges | Counted from |
|---|---|---|---|
| Rides | `i-bike` | 10 · 25 · 50 · 100 · 250 · 500 · 1000 rides | every non-demo ride, one each |
| Distance | `i-route` | 100 · 250 · 500 · 1000 · 2500 · 5000 · 10,000 km — mi for imperial riders, the same numbers | the rides' distance, added up |
| Time | `i-clock` | 10 · 25 · 50 · 100 · 250 · 500 hours | the rides' moving time, added up |
| Streaks | `i-flame` | 3- · 7- · 14- · 30- · 60- · 100-day streak | days in a row by the day-streak rule of §7.14 (2.0: a workout's day too, §7.38) |
| Longest ride | `i-stopwatch` | 30-minute · 1-hour · 90-minute · 2-hour ride | the longest single ride's moving time |

- **Earned by the ride that crossed it.** The history is read oldest ride first (non-demo rides by start time); the
  ride that takes a running total to or past a badge earns it, and the badge carries that ride's date. The 10th ride
  earns "10 rides"; the ride that takes the distance past 100 km earns "100 km"; a streak badge goes to the ride that
  brings its day to 10 minutes of moving time (the rides of a day add up, a ride belongs to the day it started) when
  that day makes the run of consecutive days that long; the first ride of 30 minutes or more earns "30-minute ride".
  One ride can earn several badges, several in one group too (a first ride of 2 h 10 earns all four longest-ride
  badges, each with that ride's date).
- **Demo rides never count** — not as rides, distance, time, streak days or longest ride — and a demo ride's summary
  never shows a badge.
- **Imperial riders** count the same numbers in miles ("100 mi" is 160.9 km). Changing units reads the history again
  in the new unit, so a distance badge can come or go with the change (120 km has earned "100 km"; the same 74.6 mi
  have not yet earned "100 mi").
- **The next badge** of a group is its smallest badge not earned, with the rider's progress: rides; distance in km or
  mi; hours of moving time (one decimal below 10: "6.3 of 10 hours"); the **current** day streak (§7.14: a streak
  ending yesterday still counts — the run the rider can extend today, not a past best); the longest ride so far in
  minutes. Values are rounded down, so a line never shows a badge's number before it is earned ("99 of 100 km"); the
  bar's `--p` is progress ÷ badge. A group with every badge earned shows `badge.allDone` instead.
- **The latest badge** (the Progress card) is the badge of the most recent ride that earned one; among one ride's
  badges, the first group in page order, then that group's biggest. Before the first badge the card shows the next
  badge closest to done (progress ÷ badge; a tie goes to the first group in page order).
- **Numbers and dates:** whole numbers without a thousands separator below 10 000 and with the English one from
  10 000 ("8432 of 10,000 km", §6); dates in `DATE_LOCALE` day-first words, the year only for another year ("Tue 25 Nov
  2025").
- **Celebration** (§5.4.1, §5.4.2 item 4): a ride's badges are those it crossed in the history as the summary or the
  ride detail finds it. Each group the ride earned in adds one achievement card after the stored achievements —
  "Badge earned" (`badge.ach`) · the badge (the biggest when it crossed several) · "Next: 100 rides" or "The last badge
  in this group" — in the summary and in the ride detail; an older ride's card leaves the "Next" line out once a later
  ride has earned that badge (it would no longer be next). When the summary's header would be Plain, the first of them
  takes the header (Badge, between Streak and Plain). No sound, vibration or announcement of its own: the "Ride saved"
  sound already plays (§8), and the summary's heading is its `h1`, which the route change brings into focus (§3.6).
- **Accessibility:** the Progress card is a `section` with its `h2` and one button (≥ 56 px) named by its text; the
  page has one `h1` (the top bar), a section per group labelled by its `h2`, and the earned badges as a list of
  buttons (the whole ≥ 48 px tile) named "50 rides, earned Wed 18 Nov" (`badge.tile`) that open the ride that earned
  them; medals and bars are `aria-hidden` (the words carry the badge and the progress). Focus order: back, then the
  earned badges group by group. Colour is never alone: an earned medal and a next one differ in fill and outline and
  the next one is labelled "Next". Contrast, both themes (§2.3, §2.3.1): the medal's icon `--c-on-brand` on the sunset
  ≥ 5.60:1 dark and ≥ 4.64:1 light; the next medal's icon text-2 on surface-2 (7.49 / 6.97:1) in a `--c-outline` ring
  (≥ 3.58:1 on surface-2, ≥ 3.89 / 4.25:1 on the card); dates and counts text-2 on surface-1 or -2 (≥ 6.97:1); the
  bar the goal bar's gradient on surface-3 (≥ 3.18:1); the done check `--c-ok` on surface-1 (9.15 / 5.75:1).
- **Motion:** the tiles' press scale (120 ms) is all that moves, 1 ms under reduced motion (§3.13); a summary's Badge
  medal scales in like every celebration medal (static under reduced motion).
- **Speed:** one pass over the history, sorted once (n log n), when the card, the page or a summary renders.

### 7.31 Year in review (1.4, ARCHITECTURE §10 D27; a Progress card and the `#/year` page)
The rider's year in one place: total distance and moving time, the best month, the longest ride and the longest ride
streak. The numbers are pure functions of `js/ride/year-review.js`; `js/ui/views/year.js` builds the Progress card and
the page, `js/ui/year-chart.js` draws the month chart. Nothing is stored: it is all worked out from the saved rides.

**What counts**
- **The year** is a calendar year in local time, from 1 January 00:00 up to 1 January 00:00 of the next year (local
  midnights, DST-safe). A ride belongs to the year, the month and the day it **started** in: one started on
  31 December at 23:59 counts in full to the old year, one started on 1 January at 00:00 to the new one. Demo rides
  never count (§7.16); they only add the note `year.demo` to the page of a year that has some.
- **Totals:** rides, distance, moving time and calories — the very sums of Progress › Totals "This year" (§5.6 item 8).
- **Months:** the twelve months, January first, each with its rides, distance and moving time. **Best month** = the
  most distance, compared to the 10 m (as Farthest ride is); equal distance → the more moving time (whole seconds);
  still equal → the earlier month. Only months with a ride compete, so a year with rides always has one.
- **Longest ride** = the most moving time (whole seconds); a tie keeps the earlier ride (Records' Longest ride, §5.6
  item 7). Shown with its date and distance; the row opens that ride.
- **Longest streak** (1.x "Longest ride streak") = the longest run of consecutive days of the day streak (§7.14;
  2.0, §7.38: at least 10 minutes of riding and of workouts' work time, the records of one day added up, or a counted
  workout), counting only days inside the year: a streak over New Year is 29–31 Dec in the old year and 1–3 Jan in
  the new one. A tie keeps the earlier run; no such day → no row.
- **Title:** `year.title.sofar` "2026 so far" while the year runs (up to 31 December 24:00), `year.title.review` "2026
  in review" from 1 January on.
- **The card's year** (`cardYear()`): during January, last year (in review) when it has a ride; otherwise the newest
  year with rides — this year once it has one, else the latest earlier one. No non-demo ride at all → no card. So on
  1 January the card becomes "2026 in review" and stays so for the month; from 1 February it shows "2027 so far" (still
  "2026 in review" until the first ride of 2027).
- **Numbers:** distance as History's week totals show it (1 decimal below 100, whole from 100, km or mi as set);
  integers of 10 000 and more grouped with a narrow no-break space, none below (§6 Formatting): "1240 km",
  "48 210 kcal"; screen readers get the plain number. `.tag--est` (§6): on the distance when any of the year's rides
  has virtual distance, on the calories when any ride's calories came from estimated power (every TEB6 ride).

**Progress card** (`.card.year-card`, between the streaks and Fitness & form, §5.6): a 42 px `i-calendar` tile
(brand-soft + brand), the title as an `h2.overline` (the `<section>` is labelled by it), the big line `year.card.line`
"1240 km · 52 h" (time in whole hours rounded down, "45 min" under an hour; est. after the distance as above), the
ride count (`unit.rides`) and the `.btn.btn--sm` `year.card.go` "See your year" with `i-chevron-right` → `#/year` on
the card's year.

**The page** (`#/year`; a drill-down of Progress, so the Progress tab stays current, §3.2): `.topbar` with the back
`.icon-btn` (`common.back`: the previous entry, else Progress), the title as `h1.topbar__title`, an empty right cell.
`.page__body`, top to bottom:
1. **Year chips** (`.chips`, `role="group"` named `year.chips`): one `.chip` per year with non-demo rides, newest
   first, the shown year `aria-pressed="true"`; none when there is only one year. A tap shows that year in place —
   the title and the cards change, the chips and the focus stay. The page remembers the year for the session (not
   stored), so Back from a ride opened here returns to the same year; the card's tap sets it to the card's year.
2. **Totals** (`.card`, title `prog.totals`): `.year__totals`, a two-column `.grid` of `.stat` cells — Distance ·
   Time / Rides · Calories (`prog.totals.distance`, `.time`, `.rides`, `.kcal`): "1240 km" · "52 h 14 min" / "87" ·
   "48 210 kcal". Each cell is a `role="group"` named like a tile (`sr.tile`: "Calories, 48210 kcal, estimated").
3. **Highlights** (`.card.records`, title `year.high`): `.record-row`s — Best month (`year.best`): the month's name
   ("October"), sub `hist.week.totals` "14 rides · 9 h 5 min · 212 km"; Longest ride (`prog.rec.longestRide`, a
   button → `#/ride/<id>`): "1:12:05", sub `year.ride.sub` "Sat 14 Mar · 31.2 km" (the date alone without distance);
   Longest streak (`prog.rec.longestStreak`): `unit.days` "12 days", sub the dates "3–14 Mar" ("28 Feb – 3 Mar"
   across months, "14 Mar" for one day). Dates in DATE_LOCALE, never with the year (the page is about that year).
4. **Distance per month** (`.card`, title `year.chart.title` + `.tag--est` when the distance is): the month chart
   below, in `<figure class="chart" data-chart="months">`.
5. `.dq` (`i-info`) `year.demo` when that year has demo rides.
- **No non-demo ride at all** (the page opened by its address, or every ride deleted): `.empty` (`i-calendar`) with
  `hist.empty.title` "No rides or workouts yet" / `year.empty` "Your year fills in as you train.", the demo note when demo rides
  exist, and the primary `hist.empty.start` "Go to Train" (→ `#/workouts`; 4.0.1, "Start a ride" before).
- A ride saved, deleted or recalculated reloads the page; a change of units redraws it. While a ride is active the
  router pins `#/ride` (§3.2), as for every page but Diagnostics. The numbers have no long-press explanation (they
  are totals, like the Totals table).

**Month chart** (`js/ui/year-chart.js`, 160 px; the §10 shared rules hold): twelve columns, ≤ 18 px wide with 4 px
rounded tops, in `--c-volume`; the best month in `--c-brand` (a brand moment, like a PR dot on the power curve, §10.6)
with its distance above it (11 px text-2, the number only); the running month of the current year outlined 1.5 px in
text-1 (a partial month, like the current week of §10.8), a 1.5 px line at the base while it has no distance; months
not begun yet have no column; a month with a little distance shows at least a 2 px stub. y: the rider's distance unit
from 0, the unit word (11 px text-3) over the labels, the smallest nice step (1 · 2 · 2.5 · 5 × 10ⁿ) giving at most
5 gridlines over the highest month + 10 % (212 km → 50 … 250), labels 11 px text-3 on the left; x: narrow month
letters (11 px text-3, DATE_LOCALE). Tap or drag → a hairline and the readout `year.chart.readout` "October · 212 km
· 14 rides" (never on a month not begun). `role="img"` with `year.chart.aria` "Distance per month in 2026, best month
October with 212 km". A year without any distance → `.chart__empty` `year.chart.empty`. Colours come from the tokens at
every draw and a theme change redraws it (charts.js's shell, §7.23), so both themes hold: `--c-volume` and
`--c-brand` are ≥ 3:1 on surface-1 in both (§2.3, §2.3.1).

**Layouts and access:** portrait, the landscape phone (the centred 640 px column, §3.3) and short windows (§3.14:
412 × 430, 360 × 400 — the page scrolls above the 56 px tab bar) use the same single column; the chips scroll sideways
when there are many years. Targets ≥ 48 px (the back button, chips, `.btn--sm`, the 56 px record rows); nothing moves
on its own and nothing is announced (no event happens); the chart's numbers are also text (totals, highlights).

### 7.32 Ride picture (1.4, ARCHITECTURE §10 D28)
Riders send a ride to friends by WhatsApp or another app. "Share picture" makes one **1080 × 1350 PNG** of a saved
ride (4 : 5 portrait, a shape chat apps show whole) and hands it to the phone's share sheet.
- **Where:** the first row of the summary's share sheet (§5.4.2 item 1) and the row after Rename in the ride detail's ⋯
  menu (§5.4.3): `picture.share` with `i-image`. Demo rides too, marked as such (below). The row closes its sheet; the
  picture is made and handed over well within the tap's user activation, which Web Share needs (`js/ui/views/detail.js`
  loads `js/ui/ride-picture.js` on that tap). One picture at a time: a tap while one is on its way does nothing.
- **Share or download:** when `navigator.canShare({ files })` accepts the PNG (Chrome on Android, and desktop Chrome
  where the system has a share menu), `navigator.share({ files: [new File([png], name, { type: 'image/png' })],
  title })` with the ride name as the title. The rider closing the share sheet (`AbortError`) is not an error: nothing
  more happens. Without file sharing, or when sharing fails another way (the tap's activation ran out, a target
  failed), the picture downloads as `picture.file` ("momentum-ride-2026-11-25.png", the ride's local start date) with
  the info toast `picture.saved` (4 s). A picture that can't be made shows `err.generic` (error toast and sound, as
  every failed export).
- **What it shows**, top to bottom:
  1. the date as an overline in brand-text, always with the year (a picture travels): `picture.when`, uppercased,
     "WED 25 NOV 2026 · 18:12" (`DATE_LOCALE` day words, the phone's clock);
  2. the ride name as named or auto-named (§9.7), text-1 800: one line from 96 down to 72 px, else two lines from 72
     down to 56 px (words kept whole), the second cut with "…" if it still doesn't fit;
  3. a 68 px pill: the summary's celebration (§5.4.1) on the sunset gradient, its medal icon and words in on-brand —
     `picture.highlight` "New personal best · 20-min power · 196 W est." / "Goal complete · 30 min · Tempo" / "Weekly
     goal · 150 of 150 minutes" / "Streak · 7 days in a row" — or on a demo ride `picture.demo` "Demo ride" in text-2 on
     surface-3 (a simulated ride is never passed off as a real one); nothing for a plain header;
  4. the numbers card (surface-1, radius 40, hairline border): moving time and distance big, in one shared size (136
     down to 72 px, the largest at which both fit their halves), then under a hairline average power, average heart
     rate and calories (80 down to 44 px). Each value has its unit beside it in text-2 and its label under it,
     uppercased (`label.movingTime`, `label.distance`, `label.avgPower`, `label.avgHr`, `label.kcal`), with the est.
     tag after the label wherever the summary tags the value (estimated power, virtual speed, calories from estimated
     power, §6). Values are written as the summary writes them and distances follow Settings › General › Units (km or
     mi). A number the ride doesn't have is left out — distance or power at 0 or missing, heart rate unless the summary
     shows its Heart rate card (≥ 60 s of readings, §5.4.2 item 12) — and the rest close up: three share a row in
     thirds, one or two sit in the halves of the row above;
  5. the chart card: with ≥ 60 s of power, the **power line** — the ride's power over its moving time as 120 columns
     (the mean of each slice, coasting zeros included; one per second on a ride under 2 minutes) in the power-zone
     colours of the FTP the ride was recorded with (text-2 at 60 % without one), titled "POWER" (`chart.lanes.power`);
     otherwise the **zone bar** — time in power zones, else heart-rate zones, as one 56 px bar of zone segments (zones
     under 1 % left out), titled "TIME IN ZONES" with "POWER" or "HEART RATE" on the right (`label.timeInZones`,
     `graph.zonesPower`, `graph.zonesHr`). Under either, the legend of the zones holding ≥ 10 % of the ride, the three
     largest, in zone order, each a swatch and `picture.zone` "Z3 Tempo · 41 %" (largest-remainder percentages, as the
     Zones card), so the colours always have names. Without power and zone data there is no chart card;
  6. the footer on the bottom margin: the app icon (§11.2) at 72 px, the wordmark `app.name` "Momentum" in text-1 800
     and, on the right, `app.tagline` "Keep the wheel turning." in text-2.
- **Layout:** 72 px margins. The header stacks down from the top margin, the footer sits on the bottom margin, and the
  two cards are centred between them, at least 48 px clear of each and 32 px apart. The power line takes the height
  left, at most 440 px; when less than 96 px of plot would remain (a two-line name over a highlight, with a second row
  of numbers and a two-row legend), the ride's zone bar stands in for it. Even the tallest header and numbers leave
  room for the zone bar, so a ride with power or zone data always has its chart; the numbers are never squeezed.
  Text is set in the app's `--font` with the app's letter spacing (overlines .1em, labels .08em, numerals −.03em). What
  goes on the picture, the numbers as shown, the text fitting and every position are the pure
  `js/ui/ride-picture-layout.js` (`tests/ride-picture.test.mjs`); `js/ui/ride-picture.js` only draws them.
- **3.7.1: the look the app shows.** The rider asked that a shared picture follow the light theme and the accent
  colour (§7.66). `pictureColors({ theme, accent })` builds the palette at share time from `<html data-theme>` and
  `data-accent`: the light tokens of §2.1.1 in the light theme (its washes at 12 % and 8 %, the columns without zones
  at 70 % of text-2, which keeps 3:1 on white), with the accent's two stops, its words and the words on its gradient.
  Every one of the twelve looks passes the checks below (the test computes them); the table prints the dark Sunset.
- **3.7.2: and its zone colours.** With Zone colours on Colour-blind friendly (§7.35), the power columns, the zone bar
  and their legend take the colour-blind fills of the theme shown (`zones`, from `<html data-zones>`); no text sits on
  a fill there, and every fill keeps 3:1 on the card. Twenty-four looks now, all through the same checks.
- **One look: the dark theme (1.4–3.7.0).** The picture always uses the dark tokens of §2.1, whatever theme the app shows: it is
  made for other people, Momentum can't know the theme of the chat it lands in, a near-black card with the sunset
  reads well on light and dark chat backgrounds alike and matches the app icon and splash, and the same ride always
  gives the same picture. Brand accents: the sunset pill, the logo's ring, the brand-text date and two faint sunset
  washes (brand-b at 16 % in the top-right corner, brand-a at 10 % in the bottom-left one; decorative). Contrast,
  computed by the test from those tokens (the washes at their strongest; text ≥ 4.5:1, chart marks ≥ 3:1):

| Pair (picture) | Foreground | Background | Ratio |
|---|---|---|---|
| text-1 on bg / surface-1 / top-right wash / bottom-left wash | #F3F5F9 | #0A0C10 / #14171E / #311125 / #231916 | 17.93 / 16.43 / 15.55 / 15.74 |
| text-2 on bg / surface-1 / top-right wash / bottom-left wash | #A8AFBD | #0A0C10 / #14171E / #311125 / #231916 | 8.88 / 8.14 / 7.70 / 7.80 |
| brand-text (the date) on bg / top-right wash | #FF7DB2 | #0A0C10 / #311125 | 8.23 / 7.13 |
| on-brand on the highlight sunset — stop A / midpoint / stop B | #1A0711 | #FF8A4C / #FF5C70 / #FF2E93 | 8.31 / 6.48 / 5.60 |
| text-2 on surface-3 (the demo mark) | #A8AFBD | #262B37 | 6.43 |
| est on est-soft over surface-1 (the est. tag) | #FFC56B | #30291E | 9.20 |
| power zone fills Z1 … Z7 vs surface-1 (heart-rate zones use the same fills) | #8A94A6 / #3D8BFF / #2FD37A / #FFD23F / #FF8A2A / #FF4A4A / #B15CFF | #14171E | 5.86 / 5.41 / 9.15 / 12.42 / 7.62 / 5.41 / 4.99 |
| neutral columns (text-2 at 60 % over surface-1, no FTP) vs surface-1 | #6D727D | #14171E | 3.72 |

- **Privacy:** the picture shows the ride's name, date, numbers and chart and the app's name — never the rider's own
  name (Settings › Profile), weight, age, FTP or bike. It is made on the phone and leaves it only through the share
  sheet or the download the rider chose; nothing is stored.
- **Accessibility:** both rows are ordinary 56 px `.list-row` buttons named by their words (48 px targets, focus
  returns to the opener as the sheet closes); the share sheet shows the picture before anything is sent; the download's
  toast is a status, like every export's. No `#sr-live` announcement (exports never announce).

### 7.33 Floating numbers (experimental)
1.5, ARCHITECTURE §10 D29. The rider asked for the ride's numbers in a small window floating over a full-screen video
(YouTube, Netflix) — the split screen of §3.14 without the split. It is labelled **experimental**: Chrome on Android
only partly supports what it needs, and Android may pause Momentum while another app fills the screen, so it is tried
on the rider's phone first (Appendix B). The ride never depends on it.
- **How:** video picture-in-picture, the one kind Chrome on Android has (it has no Document Picture-in-Picture).
  Momentum draws the numbers on a 480 × 270 canvas (the pure `js/ui/floating.js`), streams it with
  `canvas.captureStream()` (no frame rate: one video frame per drawing) into a muted, inline `<video>` in the hidden
  `.float-src` holder (§4.10), waits at most 2 s for its first frame and calls `video.requestPictureInPicture()`
  (`js/ui/floating-pip.js`). The browser allows that only inside a tap (Chrome: within 5 s of it), so the window opens
  only from the rider's tap — never by itself, never at a ride's start. One path everywhere: desktop Chrome and Edge
  get the same video window, not a Document Picture-in-Picture page.
- **Where:** the ride menu (⋯ while riding, the paused sheet's ⋯; §5.2.9), after Full screen: the row
  "Floating numbers (experimental)" (`float.menu`, icon `i-external`) with the line `float.sub` "Your numbers in a
  small window over a video". While the window is up — or opening — it reads "Stop floating numbers" (`float.stop`,
  no line). Where the browser can't (no `document.pictureInPictureEnabled`, no `HTMLVideoElement#requestPictureInPicture`
  or no `HTMLCanvasElement#captureStream`) the row is disabled (`.list-row--na`: icon and title dimmed, the reason
  readable) with the line `float.na` "This browser can't show a floating window." A tap closes the menu first (as
  Lock screen does), then opens or closes the window ("Stop floating numbers" while it is still opening calls the
  start off). The row is marked `data-chooser`, so the ride screen's full screen at the next tap (§7.11) leaves its
  tap alone: `requestFullscreen()` would use up the tap's activation, and the window would then be refused.
- **The window:** 16:9, in the app's dark style in both themes — like the toast it keeps the dark tokens (§2.1, read
  from the stylesheet's `:root` block, so no colour is written in code; with Zone colours "Colour-blind friendly", the
  zone fills of the dark `html[data-zones="cb"]` block, §7.35), because it floats over a video, which is
  dark more often than not; the §2.3 pairs hold (text-1 / text-2 / text-3 on surface-1 16.43 / 8.14 / 5.99, est on
  est-soft 9.16, warn on surface-1 9.81, #0A0C10 on the zone fills ≥ 5.45). On `--c-bg`, with 8 px margins and gaps:
  - a top row (56 % of the height) of two big cells: the **moving time** (54 % of the width; the header clock's
    format, "23:41", "1:02:05"), then the ride screen's big number (§5.2.3) when it is power, cadence, heart rate or
    distance, else **power** — with the hero's words and its unit ("172 W", "142 bpm", "11.2 km");
  - a bottom row of three equal small cells: the other three of power · cadence · heart rate · distance, in that
    order, with the small tiles' words and no unit ("Power", "Cadence", "BPM", "KM" / "MI").
  - TEB6 automatic screen: Time · Power over Cadence · BPM · KM. A heart-rate big number (the owner's custom screen):
    Time · Heart rate over Power · Cadence · KM.
  - Cells on surface-1, radius 18 / 16; labels uppercase, 17 / 15 px 700, text-2, with the `est.` tag (power from the
    estimate, distance from virtual speed — never dropped) and the zone tag "Z3" while riding (power and heart-rate
    zones, on the zone fill, right-aligned; none on "--", as on the heart-rate tile; when a label row is too narrow
    its words shrink, down to 11 px, and only then the zone tag gives way); numbers 700 in text-1, one size per row —
    the largest at which the row's numbers fit (at most 120 / 88 px), so it changes only when a number gets longer or
    shorter — text-2 while paused, text-3 for "--" and for power and cadence once the bike has been silent for more
    than 3 s (the live tiles' rule, §5.2.8); units 30 % of the number, 600, text-2. The live screen's formats: 3-s
    power, whole rpm and bpm, the distance with one decimal in the rider's units — a units change shows at the next
    drawing.
  - Paused (short stop or sheet): the clock's label reads "Paused" (`hero.paused`) in warn after a pause mark, the
    numbers freeze in text-2 and the zone tags go.
- **Updates:** drawn again on every recorder sample (once a second while riding), at once on pause and resume, on
  every bike or strap notification, on a settings change and on a 1 s timer — a changed number at most 4 times a
  second, the window at least once a second while any of them comes. Not on timers alone: Chrome starves a hidden
  page's timers (§7.18, D13) but not its notifications, and during a ride each notification also processes the ride's
  due seconds (§7.19, D15), so the numbers move on for as long as Chrome runs Momentum at all.
- **Stops** — quietly, no toast: the menu's Stop; the end of the ride (finished, saved, discarded or auto-finished);
  the window's own close, back-to-tab or expand control (`leavepictureinpicture`); Momentum moving to another window
  (§3.1); the page reloading or closing. A pause from the window's own controls is undone (at most once per 2 s), so
  the numbers never freeze by accident. Nothing is stored — no setting, no ride data: the window opens only from a
  tap, so there is nothing to remember, and the next ride starts without it.
- **Feedback** (§8): opening shows the toast `float.on` "Floating numbers on. Switch to your video — they stay on
  top."; a refusal (no tap left, the browser said no, no first frame within 2 s) shows the error toast `float.failed`
  "The floating window didn't open. Try again — your ride is safe." and leaves nothing behind.
- **Accessibility:** the row is a 56 px `.list-row` button named by its title and line (a disabled row keeps its
  reason in its name); the holder is `aria-hidden`; the toasts are statuses, so screen readers hear them; the window
  is a picture of the numbers (a video), so TalkBack users keep the live screen and its labels. Nothing animates.
- **Known:** desktop Chrome and Edge offer all of this — an always-on-top window the rider can move and resize, with
  the browser's own close and back-to-tab buttons. In the 1.5 test runs (headless Chrome 157, desktop engine) the tap
  opened a real picture-in-picture window (284 × 160); the video carried the canvas's frames (about 2 a second while
  riding); the numbers moved on with the module's own timer starved (samples alone) and with Momentum's tab hidden
  behind another one (the window's video too: a new frame each second while hidden); closing the window
  (`exitPictureInPicture`) and finishing the ride stopped it. A start without a tap is refused (checked with a
  stand-in for `requestPictureInPicture()` that refuses like Chrome without user activation), and so is a tap whose
  activation something else used up first: with Full screen remembered on and the page not in full screen, the ride
  screen's full-screen request did, until the row was marked `data-chooser` (Where).
- **Not known — to try on the phone (Appendix B):** whether Chrome on Android offers the picture-in-picture API to a
  page at all (`document.pictureInPictureEnabled`; if not, the row stays disabled with its reason), in a tab and in
  the installed app; whether the small window stays on top while YouTube or Netflix plays full screen; whether Android
  keeps Momentum running meanwhile — if it pauses or freezes the page, the window keeps its last frame, and a frozen
  page records nothing (§7.11: the gap becomes paused time once it runs again); whether the bike's notifications still
  arrive in the background (they move the numbers on when the timers are starved); and how big the window is (Android
  chooses, by default about a quarter of the screen's short side; a pinch makes it bigger). A possible later route if
  the API is missing on the phone: Android's own picture-in-picture for a full-screen video (play it full screen,
  press Home) — not built.

### 7.35 Zone colours (1.5, ARCHITECTURE §10 D31; Settings › General › Zone colours, §5.7)
The light theme came with "an optional colour-blind palette for the zones". Zones never rely on colour alone (number,
name and position, §12), but the charts and the zone-mix strips speak in colour, and so does a glance at the hero.
- **Setting:** `settings.display.zoneColors` = `'standard'` (default: nobody sees a change) · `'cb'` (shown as
  "Colour-blind friendly"). `mergeSettings` turns anything else into `'standard'`; backups carry it like every setting.
- **Painting:** `js/app.js` keeps `<html data-zones="standard|cb">` in step with the setting: when the settings load
  (before the first view; the shell shows no zone colour before that, so there is no mirror and no inline script) and
  whenever they change. The CSS keys only off `data-zones="cb"`, under either theme. A switch applies at once
  everywhere, the live ride included, with no animation of its own; nothing reloads, no ride state changes.
- **What follows it:** every zone colour — the hero's glow, border, zone pill and zone bar, the `.ztag` on a heart-rate
  tile, the zone goal's tile on Ride home and the goal sheet's swatches, Time in zones, the History zone-mix strips,
  the summary's confetti and every chart (live trend and lanes, the ride chart, minutes per week): charts read the
  tokens at every draw, and `js/ui/charts.js` redraws every live chart when `data-zones` changes, as it does for
  `data-theme` (§7.23). Anything new that draws zone colours reads the tokens and never copies their values; another
  document that shows them (a picture-in-picture window, for example) copies `data-theme` and `data-zones` from the main
  `<html>`.
- **The palette:** the Okabe–Ito colours (Okabe & Ito, "Color Universal Design"), chosen to stay apart for colour-blind
  readers, in the order of the standard zones — grey · blue · bluish green · yellow · orange · crimson (Okabe–Ito's
  vermilion, moved towards red) · violet (its reddish purple, moved towards blue) — so the zones keep their familiar
  look and their order from cool to hot; heart-rate zones keep the standard mapping (HR Z4 = power Z5's fill, HR Z5 =
  power Z6's). What changes is lightness. Protanopia and deuteranopia see green, yellow, orange and red as one
  yellow-brown, and tritanopia sees blue like green and orange like red, so wherever one of them would merge two
  neighbours, the two also differ in lightness: in the dark theme yellow (L* 89) → orange (67) → crimson (51) step down
  and blue (55) → bluish green (75) step up; in the light theme blue and orange go deep (L* 40) between neighbours at
  57–58.
- **The light theme's two white-text fills:** #0A0C10 text needs a fill of luminance ≥ .19 and 3:1 against the page
  allows ≤ .27, so with dark text alone every light fill sits at one lightness (L* 51–59) — and at one lightness no hue
  keeps yellow, orange and red apart for deuteranopia (the standard light palette's Z4 and Z5 are 1.9 ΔE00 apart for
  it). So Z2 (deep blue) and Z5 (burnt orange), and with them HR Z2 and HR Z4, take deep fills with white text. In this
  palette text and icons on a fill take the zone's own `--pz*-on` / `--hz*-on` (#0A0C10, or #FFFFFF on those two), and
  the `.zone-pill__n` inner pill is a 1.5 px outline in the text colour instead of the white lift, which would drop
  white text below 4.5:1. The dark palette keeps #0A0C10 on every fill.
- **No zone** (minutes without zone data) sits under the lowest zone with minutes in the minutes-per-week columns and
  comes last in a zone-mix strip, right after the last zone with time — any power or heart-rate zone (a heart-rate
  strip can end "HR Z5 · no zone" when the hands left the grips) — so it is kept apart from every zone: unchanged in
  the dark theme, #4B505C in the light one, well below the Z1 grey (the standard light palette's no zone and Z1 are
  near twins). That is also why the dark crimson leans towards vermilion: with more blue in it, protanopia saw it as
  the same dark grey as no zone.
- **The check** (`tests/zones.test.mjs`; the tables below are recomputed on every run and must match digit for
  digit): every pair that can sit side by side — Z1 / Z2 … Z6 / Z7, HR Z3 / Z4 (power Z3 / Z5; the other heart-rate
  neighbours are power neighbours) and each zone next to no zone (Z1 … Z7 / no zone; the heart-rate fills are power
  fills) — is at least **15 ΔE00** (CIEDE2000) apart in normal vision and as simulated for protanopia, deuteranopia
  and tritanopia at full severity, with two models applied in linear sRGB: Machado, Oliveira & Fernandes 2009 for all
  three, and Viénot, Brettel & Mollon 1999 (protan, deutan) / Brettel, Viénot & Mollon 1997 (tritan) as a
  cross-check; real zone-mix strips (`zmixModel`) are checked segment by segment too. In normal vision any two zones
  are ≥ 15 apart. For comparison, the Okabe–Ito set's own closest pairs are 10.9–12.2 apart (with Machado 2009), and
  the standard palettes fall to 9.0 (dark) and 1.8 (light). Every rule of §2.3 holds in both themes: text on fills
  ≥ 4.5:1, fills ≥ 3:1 against the cards and the page, text-1, text-2 and the est. tag ≥ 4.5:1 on the hero glow.
- **What it can't do:** a dichromat sees two dimensions of colour, not three, so some zones that never touch still
  look alike to one of them — the Z1 grey and the Z7 violet for tritanopia, and in the dark theme the Z2 blue and the
  Z7 violet for protanopia. That is why every zone also carries its number and name and keeps its place in the zone
  bar, the columns and the strips (§12).

Pasted verbatim as section 1c of `css/app.css`, right after the light theme (§2.1.1):
```css
/* Colour-blind zone colours (1.5, UX §7.35, ARCHITECTURE §10 D31). <html data-zones> holds Settings › App › Zone
   colours: js/app.js sets "standard" or "cb" when the settings load or change, and the charts redraw. "cb" swaps every
   power and heart-rate zone token, in both themes, for the Okabe–Ito hues in the standard zone order, with a lightness
   step wherever protanopia, deuteranopia or tritanopia would merge two neighbours (tests/zones.test.mjs simulates all
   three and holds every fill to the §2.3 contrast rules). Heart-rate zones reuse the power fills as in the standard
   palette (HR Z4 = power Z5, Z5 = power Z6). "No zone" sits under Z1 in the minutes-per-week columns and comes right
   after the last zone with time in a zone-mix strip, so it stays apart from every zone. Text and icons on a fill take
   that zone's --pz*-on: #0A0C10, or white on the light theme's two deep fills (Z2 and Z5), so the "Z3" inner pill
   becomes an outline in the text colour. */
html[data-zones="cb"] {
  /* ── Power zones: Okabe–Ito hues; yellow → orange → crimson step down in lightness ── */
  --pz1: #8F9399; --pz1-rgb: 143 147 153; --pz1-on: #0A0C10; /* Z1 Recovery  · grey                       */
  --pz2: #3F87D5; --pz2-rgb: 63 135 213;  --pz2-on: #0A0C10; /* Z2 Endurance · blue                       */
  --pz3: #33CFA8; --pz3-rgb: 51 207 168;  --pz3-on: #0A0C10; /* Z3 Tempo     · bluish green               */
  --pz4: #FCE115; --pz4-rgb: 252 225 21;  --pz4-on: #0A0C10; /* Z4 Threshold · yellow                     */
  --pz5: #E1903F; --pz5-rgb: 225 144 63;  --pz5-on: #0A0C10; /* Z5 VO2 max   · orange                     */
  --pz6: #D6465A; --pz6-rgb: 214 70 90;   --pz6-on: #0A0C10; /* Z6 Anaerobic · crimson                    */
  --pz7: #A88AF3; --pz7-rgb: 168 138 243; --pz7-on: #0A0C10; /* Z7 Sprint    · violet                     */

  /* ── Heart-rate zones: the power fills, as in the standard palette ─── */
  --hz1: #8F9399; --hz1-rgb: 143 147 153; --hz1-on: #0A0C10; /* Z1 Very light = power Z1                  */
  --hz2: #3F87D5; --hz2-rgb: 63 135 213;  --hz2-on: #0A0C10; /* Z2 Light      = power Z2                  */
  --hz3: #33CFA8; --hz3-rgb: 51 207 168;  --hz3-on: #0A0C10; /* Z3 Moderate   = power Z3                  */
  --hz4: #E1903F; --hz4-rgb: 225 144 63;  --hz4-on: #0A0C10; /* Z4 Hard       = power Z5                  */
  --hz5: #D6465A; --hz5-rgb: 214 70 90;   --hz5-on: #0A0C10; /* Z5 Maximum    = power Z6                  */
  --c-no-zone: #5F6678;                  /* minutes without zone data: as in the standard dark palette   */
}
html[data-theme="light"][data-zones="cb"] {
  /* ── Power zones: #0A0C10 text, but white on two deep fills (black would pin all seven to one lightness) ── */
  --pz1: #848A93; --pz1-rgb: 132 138 147; --pz1-on: #0A0C10; /* Z1 Recovery  · grey                       */
  --pz2: #2D5AB1; --pz2-rgb: 45 90 177;   --pz2-on: #FFFFFF; /* Z2 Endurance · deep blue, white text      */
  --pz3: #009C7E; --pz3-rgb: 0 156 126;   --pz3-on: #0A0C10; /* Z3 Tempo     · bluish green               */
  --pz4: #B48400; --pz4-rgb: 180 132 0;   --pz4-on: #0A0C10; /* Z4 Threshold · ochre                      */
  --pz5: #9C4503; --pz5-rgb: 156 69 3;    --pz5-on: #FFFFFF; /* Z5 VO2 max   · burnt orange, white text   */
  --pz6: #ED4E66; --pz6-rgb: 237 78 102;  --pz6-on: #0A0C10; /* Z6 Anaerobic · crimson                    */
  --pz7: #9C6CF0; --pz7-rgb: 156 108 240; --pz7-on: #0A0C10; /* Z7 Sprint    · violet                     */

  /* ── Heart-rate zones ─────────────────────────────────────────────────── */
  --hz1: #848A93; --hz1-rgb: 132 138 147; --hz1-on: #0A0C10; /* Z1 Very light = power Z1                  */
  --hz2: #2D5AB1; --hz2-rgb: 45 90 177;   --hz2-on: #FFFFFF; /* Z2 Light      = power Z2                  */
  --hz3: #009C7E; --hz3-rgb: 0 156 126;   --hz3-on: #0A0C10; /* Z3 Moderate   = power Z3                  */
  --hz4: #9C4503; --hz4-rgb: 156 69 3;    --hz4-on: #FFFFFF; /* Z4 Hard       = power Z5                  */
  --hz5: #ED4E66; --hz5-rgb: 237 78 102;  --hz5-on: #0A0C10; /* Z5 Maximum    = power Z6                  */
  --c-no-zone: #4B505C;                  /* well below the Z1 grey it sits under (≥3:1)                  */
}
/* Text and icons on a zone fill (.zone-pill, .ztag, the zone goal's icon tile) take that zone's own colour. */
html[data-zones="cb"] [data-zone="p1"] { --zone-on: var(--pz1-on); }
html[data-zones="cb"] [data-zone="p2"] { --zone-on: var(--pz2-on); }
html[data-zones="cb"] [data-zone="p3"] { --zone-on: var(--pz3-on); }
html[data-zones="cb"] [data-zone="p4"] { --zone-on: var(--pz4-on); }
html[data-zones="cb"] [data-zone="p5"] { --zone-on: var(--pz5-on); }
html[data-zones="cb"] [data-zone="p6"] { --zone-on: var(--pz6-on); }
html[data-zones="cb"] [data-zone="p7"] { --zone-on: var(--pz7-on); }
html[data-zones="cb"] [data-zone="h1"] { --zone-on: var(--hz1-on); }
html[data-zones="cb"] [data-zone="h2"] { --zone-on: var(--hz2-on); }
html[data-zones="cb"] [data-zone="h3"] { --zone-on: var(--hz3-on); }
html[data-zones="cb"] [data-zone="h4"] { --zone-on: var(--hz4-on); }
html[data-zones="cb"] [data-zone="h5"] { --zone-on: var(--hz5-on); }
/* The "Z3" inner pill: an outline in the text colour instead of the white lift, which fails under white text. */
html[data-zones="cb"] .zone-pill__n { background: none; box-shadow: inset 0 0 0 1.5px currentColor; }
/* Settings › App › Zone colours: Z1–Z7 in the palette in use, under the row's text (§5.7). */
.list-row__main > .zmix { margin-top: 6px; }
```

The two palettes (fill · text on it · CIELAB lightness; `tests/zones.test.mjs` reads them from `css/app.css`):

| Zone | Dark theme | Light theme |
|---|---|---|
| Z1 Recovery · HR Z1 | #8F9399 · #0A0C10 · L* 61 | #848A93 · #0A0C10 · L* 57 |
| Z2 Endurance · HR Z2 | #3F87D5 · #0A0C10 · L* 55 | #2D5AB1 · #FFFFFF · L* 40 |
| Z3 Tempo · HR Z3 | #33CFA8 · #0A0C10 · L* 75 | #009C7E · #0A0C10 · L* 57 |
| Z4 Threshold | #FCE115 · #0A0C10 · L* 89 | #B48400 · #0A0C10 · L* 58 |
| Z5 VO2 max · HR Z4 | #E1903F · #0A0C10 · L* 67 | #9C4503 · #FFFFFF · L* 40 |
| Z6 Anaerobic · HR Z5 | #D6465A · #0A0C10 · L* 51 | #ED4E66 · #0A0C10 · L* 57 |
| Z7 Sprint | #A88AF3 · #0A0C10 · L* 64 | #9C6CF0 · #0A0C10 · L* 56 |
| No zone | #5F6678 · L* 43 | #4B505C · L* 34 |

How far apart the neighbours, and no zone next to each zone, stay (ΔE00, CIEDE2000) in normal vision and as each
dichromacy sees them at full severity — Machado 2009, then the Viénot 1999 / Brettel 1997 cross-check; every value
≥ 15:

| Pair | normal | protan (Machado) | deutan (Machado) | tritan (Machado) | protan (Viénot) | deutan (Viénot) | tritan (Brettel) |
|---|---|---|---|---|---|---|---|
| Dark · Z1 / Z2 | 19.9 | 19.5 | 21.6 | 19.3 | 20.6 | 22.1 | 19.0 |
| Dark · Z2 / Z3 | 40.1 | 39.2 | 33.2 | 17.5 | 43.8 | 35.0 | 16.2 |
| Dark · Z3 / Z4 | 36.7 | 22.9 | 29.2 | 41.6 | 22.6 | 29.7 | 46.1 |
| Dark · Z4 / Z5 | 27.9 | 20.0 | 16.1 | 20.3 | 20.8 | 16.3 | 18.4 |
| Dark · Z5 / Z6 | 32.3 | 26.3 | 15.5 | 15.5 | 27.6 | 15.8 | 15.5 |
| Dark · Z6 / Z7 | 34.1 | 38.3 | 45.1 | 35.3 | 38.9 | 50.7 | 31.5 |
| Dark · HR Z3 / Z4 | 46.4 | 19.2 | 22.0 | 60.3 | 18.3 | 22.7 | 54.5 |
| Dark · Z1 / no zone | 18.3 | 17.9 | 18.5 | 17.7 | 18.2 | 18.6 | 17.6 |
| Dark · Z2 / no zone | 20.5 | 20.6 | 18.6 | 21.2 | 20.5 | 19.6 | 19.8 |
| Dark · Z3 / no zone | 40.1 | 36.5 | 30.3 | 34.8 | 38.9 | 31.1 | 32.5 |
| Dark · Z4 / no zone | 55.1 | 53.7 | 55.7 | 43.7 | 56.3 | 58.1 | 43.5 |
| Dark · Z5 / no zone | 40.5 | 39.3 | 43.7 | 37.0 | 40.9 | 46.2 | 35.7 |
| Dark · Z6 / no zone | 31.7 | 16.3 | 30.4 | 33.4 | 16.3 | 33.4 | 32.1 |
| Dark · Z7 / no zone | 25.2 | 25.9 | 25.6 | 23.9 | 25.6 | 26.3 | 20.3 |
| Light · Z1 / Z2 | 24.4 | 24.3 | 27.2 | 21.0 | 26.1 | 27.4 | 22.7 |
| Light · Z2 / Z3 | 41.9 | 39.2 | 32.7 | 19.7 | 44.3 | 34.2 | 17.2 |
| Light · Z3 / Z4 | 37.9 | 19.1 | 24.5 | 49.1 | 19.0 | 24.8 | 47.1 |
| Light · Z4 / Z5 | 25.5 | 20.1 | 17.1 | 19.2 | 20.9 | 17.2 | 19.2 |
| Light · Z5 / Z6 | 28.8 | 20.5 | 19.5 | 17.1 | 20.8 | 19.4 | 17.5 |
| Light · Z6 / Z7 | 32.5 | 35.6 | 48.1 | 32.1 | 36.2 | 54.3 | 28.0 |
| Light · HR Z3 / Z4 | 52.2 | 28.4 | 24.9 | 60.7 | 28.7 | 25.1 | 55.0 |
| Light · Z1 / no zone | 22.4 | 22.4 | 22.3 | 22.2 | 22.4 | 22.3 | 22.2 |
| Light · Z2 / no zone | 17.6 | 19.0 | 18.6 | 16.1 | 19.6 | 19.6 | 15.6 |
| Light · Z3 / no zone | 34.4 | 30.1 | 22.5 | 30.4 | 32.1 | 23.1 | 27.4 |
| Light · Z4 / no zone | 40.9 | 39.2 | 42.9 | 35.0 | 41.1 | 44.5 | 33.9 |
| Light · Z5 / no zone | 31.6 | 29.9 | 33.0 | 27.8 | 31.2 | 34.8 | 27.1 |
| Light · Z6 / no zone | 37.1 | 18.4 | 37.0 | 35.7 | 17.3 | 38.8 | 36.7 |
| Light · Z7 / no zone | 28.5 | 29.6 | 29.0 | 27.0 | 28.7 | 30.3 | 21.1 |

Contrast of the colour-blind palette (WCAG 2.x, computed as in §2.3.1; text ≥ 4.5:1, graphics ≥ 3:1):

| Pair (colour-blind palette) | Foreground | Background | Ratio |
|---|---|---|---|
| Dark: text on the fills Z1 … Z7 (each zone's `--pz*-on`) | #0A0C10 | #8F9399 / #3F87D5 / #33CFA8 / #FCE115 / #E1903F / #D6465A / #A88AF3 | 6.34 / 5.25 / 9.91 / 14.84 / 7.70 / 4.55 / 7.08 |
| Dark: text-1 on the hero glow (zone at `--hero-glow` over s-1), Z1 … Z7 | #F3F5F9 | #2F3239 / #1D3046 / #1B3F3C / #47431C / #413225 / #3F212B / #35304D | 11.76 / 12.31 / 10.55 / 9.22 / 11.27 / 13.14 / 11.44 |
| Dark: text-2 on the hero glow, Z1 … Z7 | #A8AFBD | #2F3239 / #1D3046 / #1B3F3C / #47431C / #413225 / #3F212B / #35304D | 5.83 / 6.10 / 5.23 / 4.57 / 5.58 / 6.51 / 5.67 |
| Dark: est tag on the hero glow (est on est-soft over the glow), Z1 … Z7 | #FFC56B | #484136 / #383F41 / #364D39 / #5D501C / #584124 / #56322A / #4D3F48 | 6.45 / 6.88 / 5.91 / 5.12 / 6.12 / 7.13 / 6.34 |
| Dark: fills Z1 … Z7 vs s-1 (also what the zone-bar marker's s-1 halo meets) | #8F9399 / #3F87D5 / #33CFA8 / #FCE115 / #E1903F / #D6465A / #A88AF3 | #14171E | 5.81 / 4.81 / 9.08 / 13.59 / 7.06 / 4.17 / 6.49 |
| Dark: fills Z1 … Z7 vs bg | #8F9399 / #3F87D5 / #33CFA8 / #FCE115 / #E1903F / #D6465A / #A88AF3 | #0A0C10 | 6.34 / 5.25 / 9.91 / 14.84 / 7.70 / 4.55 / 7.08 |
| Dark: no zone vs s-1 / bg | #5F6678 | #14171E / #0A0C10 | 3.12 / 3.41 |
| Light: text on the fills Z1 … Z7 (each zone's `--pz*-on`) | #0A0C10 / #FFFFFF / #0A0C10 / #0A0C10 / #FFFFFF / #0A0C10 / #0A0C10 | #848A93 / #2D5AB1 / #009C7E / #B48400 / #9C4503 / #ED4E66 / #9C6CF0 | 5.63 / 6.54 / 5.64 / 5.82 / 6.43 / 5.48 / 5.42 |
| Light: text-1 on the hero glow (zone at `--hero-glow` over s-1), Z1 … Z7 | #11141B | #E4E5E7 / #D1DBEE / #C7E9E3 / #EFE4C7 / #E9D6C8 / #FBD8DD / #E9DFFC | 14.62 / 13.23 / 14.21 / 14.56 / 13.09 / 14.01 / 14.41 |
| Light: text-2 on the hero glow, Z1 … Z7 | #4A5160 | #E4E5E7 / #D1DBEE / #C7E9E3 / #EFE4C7 / #E9D6C8 / #FBD8DD / #E9DFFC | 6.32 / 5.72 / 6.14 / 6.29 / 5.66 / 6.06 / 6.23 |
| Light: est tag on the hero glow (est on est-soft over the glow), Z1 … Z7 | #7A4700 | #E9DBC3 / #D9D3C9 / #D1DFC0 / #F2DBA9 / #EDCFAA / #FCD1BB / #EDD7D4 | 5.64 / 5.17 / 5.51 / 5.67 / 5.17 / 5.49 / 5.60 |
| Light: fills Z1 … Z7 vs s-1 (also what the zone-bar marker's s-1 halo meets) | #848A93 / #2D5AB1 / #009C7E / #B48400 / #9C4503 / #ED4E66 / #9C6CF0 | #FFFFFF | 3.48 / 6.54 / 3.47 / 3.36 / 6.43 / 3.57 / 3.61 |
| Light: fills Z1 … Z7 vs bg | #848A93 / #2D5AB1 / #009C7E / #B48400 / #9C4503 / #ED4E66 / #9C6CF0 | #F2F4F7 | 3.16 / 5.94 / 3.15 / 3.05 / 5.84 / 3.24 / 3.28 |
| Light: no zone vs s-1 / bg | #4B505C | #FFFFFF / #F2F4F7 | 8.07 / 7.33 |

Notes: the inner number pill's text sits on the fill itself (its outline is decorative), so the "text on the fills"
rows cover it. The zone-bar marker keeps its 2 px surface-1 halo, so it stands out on deep and bright fills alike; in
the light theme the text-1 marker also meets every dark-text fill at ≥ 3:1 on its own. **Decorative (exempt)** as in
§2.3: the unlit zone-bar segments (28 % tints of these fills), card hairlines, chart grid lines.

3.7.2: shared pictures (§7.32) take these fills too while Colour-blind friendly is on — their power columns, zone bar
and legend, in the theme the app shows.

### 7.34 Scenic video rides (1.5, ARCHITECTURE §10 D30; Ride home §5.1.5–5.1.6, live §5.2.9, 5.2.11)
The rider asked for "a YouTube cycling video that speeds up and slows down with your pedalling" — knowing it "needs
internet, and YouTube may show ads". Any YouTube video can be used: the rider pastes its link.
- **Settings** (`settings.scenic`, CONTRACT_CHANGES §1.1–1.2): `scenic.videoId` — the video of the next ride, null for
  none; `scenic.recent` — the last five videos used, `{ id, title }`, newest first (a title is learned from the player
  the first time a ride plays the video, only once the player's data names that video — right after another video is
  cued it still describes the previous one); `scenic.refKmh` — the video speed, 15–35 km/h, default 25. Backups carry
  them like every setting; nothing else is kept (no position, no thumbnail).
- **The link** (the pure `parseVideoLink()` of `js/ride/scenic.js`): youtube.com, www., m. and music.youtube.com
  `watch?v=`, `youtu.be/`, `shorts/`, `embed/`, `live/` and `v/` links and youtube-nocookie.com `embed/` links, with or
  without https://, other parameters ignored (`t=`, `si=`, `list=`, `feature=`); in a longer shared text, the first
  YouTube address, without the brackets, quotes or full stop around it ("(youtu.be/…)." works). The id is 11 characters
  of A–Z, a–z, 0–9, - and _. Not a YouTube address → `video.err.notYoutube`; a YouTube address that is not one video (a
  channel, a playlist — `embed/videoseries` too —, a search, a broken id) → `video.err.noVideo`.
- **Choosing:** the video sheet (§5.1.6), from the Today card's "Video…" chip or the ride menu's "Scenic video". The
  video picked — a pasted link or a recent row — becomes `scenic.videoId` and moves to the top of the recent list (a
  sixth video drops the oldest); "No video" sets it to null; Remove deletes a recent row (the chosen one: no video). On
  Ride home this is for the next ride; during a ride it applies at once: another video loads in the Video page (from its
  start), No video takes the page away (the live view is rebuilt without it; the ride is untouched and Main shows), and
  a video chosen in a ride without one adds the page and shows it.
- **The rate follows the ride speed** — LiveStats `speed`, the speed tile's (on the TEB6 the console's, cadence ×
  0.258 km/h, D2): rate = speed (the mean of this stretch of pedalling over the last 3 s) ÷ the video speed, snapped to
  the nearest rate the player offers (`getAvailablePlaybackRates()`, typically 0.25 · 0.5 · 0.75 · 1 · 1.25 · 1.5 ·
  1.75 · 2; beyond the ends the end holds; an exact midpoint takes the lower), changed **at most every 2 s**, and kept
  unless the new rate is nearer by more than **0.03** — a speed hovering at a midpoint never flaps. 23 km/h on a 25 km/h
  video → 1×, 31 km/h → 1.25×, 13 km/h → 0.5×. A bike without speed plays at 1×; a video with one rate (a live stream)
  says `video.single`. The rate is sent again, at the same pace, when the player reports another one (after an ad).
- **The video speed** (`scenic.refKmh`) is the speed at which the video plays at 1× — "how fast the ride in the video
  goes" (filmed rides are mostly 20–30 km/h). Whole km/h 15–35, default 25 (97 rpm on the TEB6); in imperial whole mph
  10–21, stored in km/h to the metre per hour (25 km/h shows 16 mph). A change applies at once, mid-ride too.
- **Play or pause** (`shouldPlay()`): the video plays while you pedal (§7.1: cadence ≥ 10 rpm, or power ≥ 10 W on a
  bike without cadence; it stops under 5 rpm / at 5 W and in between nothing changes) and the ride is riding — or
  auto-paused (the short-stop banner or the sheet), which pedalling ends anyway, so it starts at once rather than 2 s
  later. It pauses at once when you stop pedalling (not 3 s later with the auto-pause), when the ride is paused by a tap
  (Resume first: the scenery never runs ahead of the ride), when the bike drops (no cadence), when the page is hidden,
  when the window has no room for the player (`video.small`), and when the ride ends. A play or pause the player did not
  follow is sent again after 2 s.
- **Sound:** off at every ride start (the iframe starts muted); the Sound chip turns the video's own sound on for this
  ride. Voice cues and alerts stay easy to hear: while `speechSynthesis` speaks, the video's volume is 30 %, otherwise
  100 %. The app's sounds play over it as before.
- **A rebuilt live view** (the Diagnostics round trip, a video added or removed) keeps the video where it was and the
  Sound choice; a reload starts the video again from its start.
- **Status line** (`statusOf()`): `video.small` (no room for the player) · `video.loading` (until the player is ready)
  · `video.ended` · `video.paused` (paused by a tap) · `video.pedal` (not pedalling) · `video.playing` (1×) /
  `video.playingRate` ("Playing at 1.25×") / `video.single`. Never `aria-live`.
- **Problems** — the screen shows the message, the ride goes on, and `#sr-live` says `video.srError` once per problem:
  offline when the video should load (`navigator.onLine` false, or the script fails offline) → `video.offline.title` /
  `.body`, no button: the page loads the video by itself on the `online` event · the API script fails or YouTube does
  not answer within **15 s**, or the player itself is not ready **30 s** after the API came (the network failed in
  between; offline then → the offline message) → `video.failed.*` + `common.tryAgain` (a player that gets ready later
  still clears the message and plays) · errors 101 and 150 (the owner allows no embedding; YouTube also answers 150
  for some missing videos, so the words name both) → `video.blocked.*` + `video.choose` · 2 and
  100 (no such video, private or removed) → `video.missing.*` +
  `video.choose` · 5, 153 and any other (the player itself) → `video.broken.*` + `common.tryAgain` + `video.choose`.
  The video's end → `video.ended` + `video.again` (from its start) + `video.choose`.
- **Privacy** (D30): `https://www.youtube.com/iframe_api` is loaded only when a live ride has a video — never on Ride
  home, in the sheet or in a ride without one — and the player is served from `https://www.youtube-nocookie.com`
  (privacy-enhanced mode). YouTube gets what any embedded player sends — the video id, the page's origin as the referrer
  and the player's own requests — and nothing else: no name, no ride data, no title look-ups, no thumbnails. The service
  worker never caches YouTube (other origins pass through it). The app shell works offline; the video needs internet.
- **YouTube's embed rules:** a player viewport of at least 200 × 200 px (§5.2.11), nothing drawn over it while it plays,
  and its own controls for ads (Skip). Its keyboard is off (`disablekb`): the pedals drive it.
- **Demo rides** play videos too (they count toward nothing anyway, §7.16).
- **Not in 1.5:** keeping a video's position from one ride to the next, a video per goal, searching YouTube inside
  Momentum.

### 7.36 Strength workout rules and limits (2.0, ARCHITECTURE §10 D34)
The rules behind every strength workout — the ready-made ones of 2.0, your own from 2.1, shared ones from 2.3 — as
`js/core/strength.js`, `js/core/library.js`, `js/train/strength-summary.js` and `js/train/strength-records.js` apply
them (CONTRACT_CHANGES §5.11–5.12). The editor's own checks and messages are added in 2.1.
- **A workout** is an optional warm-up, 1–4 main blocks and an optional cool-down, in that order; ≤ 12 exercises a
  block and ≤ 40 in all; at most 300 sets once played (each side counts) and about 3 hours. A block runs its
  exercises for 1–20 rounds, with 0:00–10:00 between rounds. An exercise in a block has reps (1–100) or a time
  (0:05–10:00), 1–10 sets, a rest after each set (0:00–10:00), "each side" or not, and a load: body weight, a weight
  (per dumbbell; "2 × 8 kg" for a pair) or a band.
- **Formats** — Circuit (every exercise once, round after round), Sets (all sets of one exercise, then the next),
  Intervals (work and rest by the clock: the exercises take turns; with one exercise the rest between intervals is
  the rest between rounds), Superset (two exercises back to back, then a rest) — only preset the editor. One rule
  plays them all:
  1. **Get ready** first (Workout options: Off · 5 · 10 · 15 s, default 10; Off = none).
  2. Then, block by block, round by round, exercise by exercise, set by set: the set, then **its rest** — between two
     sets of an exercise its rest after each set; before the next exercise the same rest; after a round's last
     exercise the **rest between rounds** instead (never both); after a block's last set **0:15** when another block
     follows (the cool-down too: "Next: cool-down"), nothing at the very end. A rest of 0:00 is no rest: the next set
     starts at once.
  3. **Each side**: left, then right, each logged as its own set. A timed set switches sides with a 5 s "Switch
     sides"; a rep set goes to the right side at once (with Rep sets "End on their own", a 5 s switch too).
  4. **A rep set** waits for Done; with "End on their own" it lasts reps × the exercise's tempo (3 s a rep when
     unknown) + 5 s per side and logs the target reps. **A timed set** counts down its time.
  5. **The 3-2-1:** a timed set (or a rep set that ends on its own) right after a rest or a get-ready of 5 s or more
     starts at 0 — that countdown's last 3 s are its 3-2-1; anywhere else (after a rep set, after a side switch, with
     get-ready Off, after a rest under 5 s) it gets a 3 s "Starts in" first.
- **Loads:** a ready-made workout's weight is a suggestion: the rider's nearest dumbbell (or kettlebell) when My
  equipment lists any, the lighter one on a tie, else the suggestion itself; an exercise that takes either (2.1: the
  goblet squat) tries first the kind the workout's other exercises use, so Kettlebell 15's squat takes a kettlebell
  and Dumbbell full body's a dumbbell. His own and shared workouts keep the
  weights they say. A band is a strength level, never kilograms: 1 Extra light · 2 Light · 3 Medium · 4 Heavy · 5 Extra
  heavy, with a colour (yellow, red, green, blue, black, purple, orange, grey, pink; "Red · Medium", never the colour
  alone); a workout names the rider's band (or a level, for ready-made and shared ones), which becomes his band of
  that level, else his nearest (the lighter on a tie), else the level alone ("Medium band") when he lists no band yet.
  A workout keeps the loads it was done with; history keeps the level and colour, not the rider's band list.
- **"Last time"** shows the same exercise's sets from the newest earlier workout that had it (never a demo): the set
  at the same place (per side), else the last one done.
- **The estimate** ("About 8 min") = get-ready + the work (reps × tempo, or the time, for each side) + every rest as
  played + 5 s per timed side switch, in whole minutes rounded to the nearest ("under 1 min" below 60 s); it does not
  change with Rep sets. UX §5.2's example: a circuit of 3 rounds of band row 12 reps (3 s a rep), push-up 10 reps,
  plank 0:30, 0:15 between exercises, 1:00 between rounds, get-ready 0:10 → 10 + 3 × (36 + 30 + 30) + 3 × 2 × 15 +
  2 × 60 = 508 s → "About 8 min". "6 exercises · 18 sets" counts different exercises and sets as played (a set done
  each side counts twice, as it is logged).
- **Too much** (a shared workout, an old file, the editor's input before 2.1's checks): numbers are kept in range; an
  exercise without its reps or time is left out; beyond one warm-up, four main blocks and one cool-down, the rest is
  left out; past 40 exercises, 300 sets or 3 hours, the block that crosses the line keeps the rounds (then the
  exercises, then the sets) that fit and later blocks are left out. An exercise this version does not know (added by a
  newer Momentum) keeps its place.
- **What a workout records** (always from its sets): **work time** — the time spent on sets done (a set skipped counts
  nothing; a rep set left open until "Still there?" counts 2:00); **active time** — work, get-ready and side switches,
  plus each rest **up to 1 minute longer than planned** (the plan with the rider's −15 s / +15 s; time waiting for him
  to start counts as rest); pauses never count. **Sets and reps** — sets done (a timed set ended early with Done is
  done, with the seconds held); **volume** — reps × weight, a pair of dumbbells twice, only with weights. **Calories**
  (always "est.") — with a chest strap worn for at least half the workout (60 readings or more) and the age and weight
  set: from heart rate (Keytel, as rides; an unknown sex averages the two formulas); else MET × weight × active hours,
  the MET of the exercises done weighted by their time. **Load** — rated: 100 × active hours × (rating ÷ 10)²; until
  then estimated from the workout's intensity (easy 3, steady 5, hard 7). The weekly minutes take the work time only
  (the rider's answer to R2, §7.38); a counted workout and a strength day are defined in §7.38.
- **Personal bests** (per exercise, PR keys `ex:<id>:reps|hold|kg|band`): **reps** — most in one set, beating every
  earlier set done with the same or a lighter weight and band (15 light reps never beat 10 heavy ones); **hold** — the
  longest timed set; **kg** — the heaviest weight for at least 1 rep; **band** — the strongest band of a set that met
  its target. A best must beat an earlier value strictly (a tie keeps the earlier; the first time an exercise is done
  sets none) and only from sets done — never a set that ended while the phone was away (§7.37), never a demo, never
  a ride. Celebrated in this order: reps, hold, kg, band, then the exercises in workout order.
- **My equipment** (`kv 'library'`, D33): what the rider has (body weight only, bands, mini-bands, dumbbells,
  kettlebells; a mat, a chair or bench, a door anchor …); up to 8 bands and 6 mini-bands, each with a level, a colour
  and an optional label (≤ 24 characters); up to 12 dumbbell weights (0.5–50 kg, in pairs or not) and 8 kettlebells
  (2–48 kg), stored to the hundredth of a kilogram so pounds stay exact. A library saved by a newer Momentum is shown
  but never rewritten.

#### 7.36.1 The editor's limits and checks (2.1)
Written by H5 (the build plan §4.6): what the editor (§5.15) allows and how it says so, as `js/core/strength-draft.js`
applies it — the workout it saves is always one the rules above accept as it is (nothing clamped or left out).
- **Format presets** (a new block; Change format re-presets it): Circuit — 3 rounds, 0:15 between exercises, 1:00
  between rounds, each exercise one set; Sets — one round, each exercise its usual sets (most 3) and the rest of
  Settings › Strength's "Rest between sets" (1:00) after each set, the last one included (it leads to the next
  exercise); Intervals — 8 rounds, Work 0:20 and Rest 0:10, every exercise timed by the block (the Rest is also the rest
  between rounds, so one exercise reads "20 s on, 10 s off"); Superset — 3 rounds, 1:00 after each round, the exercises
  back to back. A warm-up or cool-down starts as a circuit of one round with 0:10 between its exercises. Change format
  keeps the exercises: outside Sets each has one set, back in Sets its usual sets, after Intervals its own measure
  again.
- **A new exercise** takes its usual dose for the block (its measure, reps or time and each side; the block's rest),
  no load (the rider picks his band or weight in the dose sheet: one weight, a pair by default only for an exercise
  done with a dumbbell in each hand, §5.15). **Copy to my workouts** takes the loads the library page showed the rider
  (strength.resolveLoads against My equipment): his nearest weight and band, the hint itself while he lists none of
  its kind (or has that kind switched off); a copy is his own workout, which plays its loads as they are.
- **Ranges and steps**: rounds 1–20; sets 1–10 (Sets blocks; elsewhere 1); reps 1–100; a timed set 0:05–10:00 and every
  rest 0:00–10:00 on one grid — 5 s steps below 1:00, 15 s to 5:00, 30 s above (typed: "1:30" or seconds); a weight
  0.5–200 kg in the Weight step (0.5 · 1 · 2.5 kg, imperial 1 · 2.5 · 5 lb on the pound grid, kept to 0.01 kg). A typed
  value outside its range is kept in range with `valid.high` / `valid.low`. Name ≤ 40 characters, note ≤ 200.
- **Limits**: a warm-up, 1–4 main blocks (the last one cannot be deleted), a cool-down; 12 exercises a block and 40 in
  all — Add exercise, Duplicate and Duplicate block are off at a limit.
- **Undo** (10 s, the toast's button): a removed exercise goes back to its place in its block (wherever the block moved
  meanwhile, as the block's format plays it now); a deleted block to its place among the main blocks (a warm-up first, a
  cool-down last). It cannot go back to a block that is gone or full, or into a full workout; the toast goes when the
  editor closes (saved, discarded or taken away), so its Undo never acts on a draft that is gone. A deleted workout (the
  workout page) goes back to its place in My workouts unless the list is full.
- **The estimate** in the footer is §7.36's sum with the rider's get-ready — the same number as the workout page and the
  player's "about … left" — but never cut short: a draft past 3 hours says how long it is.
- **Save checks**, in focus order: a name (`sed.err.name`); at least one exercise (`sed.err.none`); no empty block
  (`sed.err.emptyBlock`, `sed.err.emptyWarmup`, `sed.err.emptyCooldown`); ≤ 40 exercises (`sed.err.tooMany`); ≤ 300 sets as
  played, each side counted (`sed.err.tooManySets`); about 3 hours at most (`sed.err.tooLong`, with the estimate); for a
  new workout, room in the list (`sed.full`). A new workout's id is `sw-` + base-36 time, unique; an own exercise used in
  the workout is copied into it as it is at Save.
- **Caps**: 50 strength workouts of your own (Copy to my workouts, Duplicate, New and Add to a workout… say `sed.full`)
  and 50 own exercises (`myex.full`); kv `'library'` stays ≤ 512 KB (a refusal: `wt.kit.full`).
- **Leaving** asks only when the draft differs from where its editing started — the name and note as Save stores them,
  the blocks' numbers and every exercise's dose; changing something back is no change. While it differs, the tab keeps
  a copy (6 hours; strength-draft.reviveDraft reads it back), so a reload does not lose it.

### 7.37 Player timing, the away rule and recovery (2.0, ARCHITECTURE §10 D35, D36)
A strength workout is played by the engine `js/train/strength-run.js` (CONTRACT_CHANGES §5.13) and voiced by
`js/train/strength-cues.js`; the player (§5.16) draws what they say and js/app.js ticks them. Every number below is
`STRENGTH_RULES` or `STRENGTH_CUE_RULES`, and tests assert them (`tests/strength-run.test.mjs`, `tests/strength-cues.test.mjs`,
the rig `tests/strength-rig.mjs`).

- **The clock.** The workout clock counts wall-clock seconds while the workout runs, never while it is paused. The
  engine processes one whole second at a time, each exactly once, whatever ticks it gets (the D5 cursor): a page whose
  timer was slowed down or stopped catches up exactly. What happens at the end of a second happens at its end, so a tap
  takes effect on the second it falls in.
- **The queue.** A get-ready (setting Get ready: Off · 5 · 10 · 15 s, default 10), then for every set a work step and
  its rest, as the workout's blocks expand (§7.36); between the two sides of a per-side set a 5 s switch. The queue is
  frozen when the workout starts, with two live options: Move on by itself and Rep sets (Workout options, §5.16) apply from
  the next set on, and Get ready while it counts.
- **Get-ready, rests and switches** count down and move on by themselves. One that lasts 5 s or more ends in a 3-2-1
  (`count` beeps at 3, 2 and 1 s left); after it a timed set starts at once.
- **A timed set** counts down its seconds and, at 0:00, moves on (Move on by itself, default on) — or, with it off, stays
  at 0:00 as "Time · tap Done" until Done. When no countdown of 5 s or more came just before it (after a rep set, a short
  rest, a skipped rest, a Start or a Resume), its own 3-2-1 lead-in comes first, inside the set; the lead-in is not work
  time. Done early logs the seconds held (a "partial" set; at 0 s it is skipped). With Move on by itself off, a timed set
  that would start by itself after a rest waits for Start instead (turning the option back on starts it); after the
  get-ready or a side switch it starts by itself, as with the option on.
- **A rep set, Wait for Done** (`strength.repSets` 'tap', the default) opens at once and counts up; Done logs the
  target reps (the "what you did" row fixes the count) and its seconds. Per side: Done on the left goes to the right at
  once ("Switch sides." is said), no switch countdown.
- **A rep set, End on their own** (`strength.repSets` 'auto') starts like a timed set (a 3-2-1 when no countdown came
  before it) and ends by itself after reps × the exercise's tempo (down + up + hold; 3 s a rep when it has none) + 5 s,
  per side, logging the target reps; a tap on Done ends it there. Per side the two sides have the 5 s switch between them.
- **Skip** on a work set logs it skipped and drops its own rest (a set's or an exercise's rest; a rest between rounds or
  blocks still comes); for 6 s Undo takes the rider back to that set as it was (a timed set with its time left, after a
  3-2-1); any other tap ends the Undo. Skip on a get-ready, rest or switch ends it now (the get-ready's "Start now").
  **Skip this exercise** (the paused sheet) skips every remaining set of the exercise in its block, every round, each with
  its own rest; the sheet says how many sets that is ("2 sets left", a per-side set counting once); it has the same Undo.
  The "what you did" row stays on the set the rider was on (the set just done, during its rest), never on a later set
  skipped ahead of time.
- **Back** in a rest or a switch goes to the set just done (its entry is removed until Done logs it again, and its rest
  comes again); in a work set, to the previous set; in a timed set more than 3 s in (or one waiting at 0:00) it restarts
  that set, after a 3-2-1. On the first set it does nothing.
- **±15 s** change the current rest; its time left stays within 0:00–10:00, and −15 s with 15 s or less left ends the
  rest. The change counts as part of the rest's plan.
- **Pause** freezes the clock, the step and its countdown (manual only). **Resume** goes on where it was; a timed set (or
  a rep set that ends on its own) gets a 3-2-1 first and keeps the time it had. After 10 minutes paused the player asks
  "Still there?"; after 60 minutes the workout is saved on its own, as it was when the pause began (the pause itself is
  not part of it).
- **The rep idle rule.** A rep set (Wait for Done) left open 300 s without a tap pauses the workout (the voice: "Still
  there? Paused.") and counts 120 s of work for that set, so a forgotten phone adds at most those 2 minutes to the
  week; the set stays open. 300 s waiting for Start does the same, so a forgotten workout still ends by the 60-minute
  rule.
- **Time that counts.** Work time = the seconds of done and partial sets, and those a set still open at the end
  counted (what the weekly minutes count, the rider's R2); active time = work, get-ready, lead-ins, switches and each
  rest up to its plan (with the rider's ±15 s) + 60 s — waiting for Start counts as rest; pauses never count. A skipped
  set adds no work time; the seconds spent in it before Skip stay active time, as a rest left by Back stays rest. The
  saved workout keeps the clock's totals (the record's `strength.totals`), so its summary shows exactly the times the
  player showed.
- **The away rule.** While the page is hidden (another app, the power button, the screen timing out; js/app.js reports
  it from its visibility, freeze, resume and pagehide handlers) or stalled (a second processed more than 2.5 s after it
  ended), **no work step ever starts by itself**: it waits. Get-ready, rests and switches run on, each rest still
  counting at most its plan + 60 s, and a timed set already running ends at its planned end, logged with its planned
  seconds and marked away — it never sets a personal best. A rep set already open stays open (the idle rule applies). A
  lead-in that ends while away leaves its set waiting too. On the return the pending seconds are first processed as
  hidden, then: a waiting rep set (Wait for Done) starts at once, its time counted from the return; a waiting timed set,
  or a rep set that ends on its own, waits for Start (with a 3-2-1). Because no decision depends on when a tick
  arrives, the result is the same with Chrome's slowed-down timer (about one tick a second, less after five minutes), a
  heart-rate strap's notifications ticking the page (about one a second) or a frozen page that gets no tick at all.
- **The waiting screen.** After an away the player shows what comes next and, when a set ended while away, that set's
  "what you did" row, so the rider can fix it or mark it skipped; once per away the engine reports how long the rider was
  gone, the rests that ended and the sets that ended meanwhile (the player's toast after 10 s or more away).
- **What you did.** On a rest or the waiting screen the row edits the set logged last: reps 0–200 (0 = skipped), the
  seconds of a timed set (less than its target = partial), the weight or band — a changed weight or band carries to the
  later sets of that exercise in this workout.
- **The end.** After the last step the workout is complete: the clock stops, "Workout done" plays and the player saves
  it. A workout with no done set has nothing to save ("Nothing to save yet": Discard · Keep going); an open set is not
  logged, but the work seconds it counted stay work time. When the end comes during a pause (Skip this exercise on the
  last one), the pause up to it is part of the workout and the time after it is not; Back or an Undo from the end takes
  the workout back to that set, and the time it stood complete counts as paused — so the workout clock and the paused
  time always add up to the time from Start to the end.
- **Recovery.** The engine's snapshot (kv 'activeStrength', every 5 s and on every set, step, pause, hide, freeze and
  pagehide) restores **paused**: a rest keeps its time left, a timed set (or a rep set that ends on its own) comes back
  waiting for Start with its full time (nobody knows whether the rider held through the gap), an open rep set comes back
  open. The time the app was gone is part of that pause: Resume counts it as paused time, Save ends the workout where the
  snapshot was. The 10- and 60-minute pause marks start again from the restore.
- **Heart rate** (a strap): readings of 30–240 bpm, one a second on the workout clock, also while the page is hidden; a
  reading counts for 5 s; the player shows its zone from the rider's profile.
- **Cues** (sounds, vibration, voice; the lines in §9.24). Nothing plays while the page is hidden, and a cue whose
  moment passed more than 2.5 s ago plays nothing (a page catching up never talks over the present). Reps are never
  counted aloud.

| When | Sound | Vibration | Voice (§9.24) |
|---|---|---|---|
| The get-ready begins | — | — | `sp.say.ready` "Get ready. First: band row, 12 reps." |
| 3 · 2 · 1 (the end of a get-ready, rest or switch of 5 s or more; a lead-in) | `count` | — | — |
| A rep set starts (Wait for Done) | `step` | 40-60-40 ms | first set `sp.say.repsFirst` "Push-ups, 12 reps.", later ones `sp.say.reps` "Set 2 of 3. Push-ups, 12." |
| A timed set, or a rep set that ends on its own, starts | `go` | 40-60-40 ms | `sp.say.time` "Plank, 30 seconds. Go." (a rep set: its rep line) |
| A set goes on after a pause or an Undo | `go` | — | — |
| A new round · the last of several sets | — | — | the start line begins "Round 2 of 3." · "Last set." |
| Halfway · 10 s left (timed sets of 30 s or more) | — | — | `sp.say.half` · `sp.say.ten` |
| Switch sides (the switch, or a rep set's right side) | `step` | 40-60-40 ms | `sp.say.switch` |
| A rest starts | `rest` | — | `sp.say.rest` "Rest, 45 seconds. Next: squats, 12." |
| The workout is done | `done` | 80-60-80 ms | `sp.say.done` "Workout done. 24 minutes." |
| Paused · resumed by a tap | `pause` · `resume` | 10 ms | `sp.say.paused` · `sp.say.resumed` |
| The idle pause | `pause` | — | `sp.say.idle` |

  A line said when a get-ready or a rest begins has the time until its 3-2-1, less 0.5 s, to be said (`fitSec`: the
  rest's or get-ready's length − 3.5 s; one under 5 s has no 3-2-1, so its length − 0.5 s); the player says the longest
  of its three forms (`sp.say.rest`, `.short`, `.min`) that fits at 15 characters a second. A +15 s in a rest's last
  seconds gives the longer rest its own 3-2-1. Spoken names are `ex.<id>.voice` when the dictionary has one (the form
  people say, "push-ups"), else the exercise's name; your own exercises are spoken as typed. The start, switch, rest,
  paused, resumed, idle and done lines are also what `#sr-live` announces; the countdown never is.

### 7.38 Counting across activities (2.0, ARCHITECTURE §10 D32, D38)
The rules are code in `js/core/activity.js` (CONTRACT_CHANGES §5.10), applied inside the pure aggregators that every
view already calls (CONTRACT_CHANGES §4.4): views hand over every record, and a history of rides alone gives exactly
the 1.x numbers. The rider's answer to R2 (27 Nov 2026) is option (c): the weekly minutes count riding plus the time
spent exercising in workouts, never the rests. This amends §7.14 (week, streaks), §7.29 (the challenge), §7.30
(badges) and §7.31 (the year).
- **Two words, defined once.** A **counted workout** is a non-demo strength workout with at least 3 done sets (a set
  ended early with Done counts), any exercise, stretches included: what "Workouts" counts and what keeps a day streak.
  A **strength day** is a day with at least 3 done sets of strength exercises (not stretches or cardio): only the
  strength-days goal (2.1) and Up next (2.4) use it.
- **Weekly minutes** — the week card and its ring, the live ride's ring, Progress's goal card, History's week bars and
  goal bar, the Monday recap, the live "week" cue and the weekly-goal celebration: a ride's moving time plus a workout's
  work time (its work steps only: never get-ready, side switches, rests or pauses); timed cardio (2.4) its moving time.
  A day of the day strip is done at 10 minutes of that time or with a counted workout, and a counted workout marks its
  day (a drawn mark, 2.0 data: `weekProgress().days[].workout`).
- **The monthly challenge** (4.0.2, §7.29) counts the same time, month by month; its first month is the first activity's.
- **Day streak** (1.x "Ride streak"): days in a row with at least 10 minutes of weekly-goal time, the day's rides and
  workouts added up, or with a counted workout; today has grace until midnight, as before. A 9-minute workout of two
  sets alone keeps no day; with a 1-minute ride it does. The **goal streak** counts weeks whose weekly minutes reach the
  goal. The **longest streak** (Records, Your year) and the **streak badges** use the same days, so a workout can earn
  a streak badge (the badge opens that workout).
- **Training load, Fitness & form**: every kind. A workout's load is its session-RPE load once rated ("How did it
  feel?"), else an estimate from the workout's intensity — the Fitness card then shows "est.". The 28-day baseline
  counts any activity.
- **Time and calories** (History's month card and week header, Progress › Totals, Your year, the Monday recap): every
  kind — a workout's active time (each rest counted up to its plan + 1 minute) and its calories (always "est.").
- **Rides only**: ride counts, distance (4.0.1: every kind's in the month card, the week headers and the Monday recap), speed, power and the power curve, FTP and eFTP, the Records card and ride
  personal bests, live bests and every "Ride 3 times" gate, the zone colours of Minutes per week, race your past self
  (until 4.0.1 also the monthly challenge, then in km), the rides, distance, time and longest-ride
  badges, the ride picture, TCX and CSV, Recalculate, Apply to earlier rides and the grip clean-up, the bike plans and
  Ride home's last-ride line. The year needs a ride to have a review; its best month and longest ride are rides'.
- **The coach** (§7.27): its bike rules — first ride, a new rider (fewer than 3 rides), welcome back, a hard ride
  yesterday, done for today, no bike yet, the rotations — look at rides only (2.4 adds a workout rated Hard or more to
  "hard yesterday"); form and its baseline count every kind, and the week's catch-up the weekly minutes above.
- **Workouts, sets, reps and volume**: strength workouts (not cardio); Workouts counts counted workouts.
- **History and the backup reminder**: every kind; a session (2.4) is one activity in the month card; the reminder
  counts workouts like rides (3 records, or one since the last backup). The Monday recap shows a week of workouts only
  too; with H10 its totals read as History's week header: "3 rides · 2 workouts · 3 h 10 min · 32.5 km · avg 142 bpm",
  "1 workout · 30 min · avg 118 bpm"; with any other kind in the week "4 activities · …" (4.0.1).
- **Demo records** never count anywhere. **A newer app's kind** counts only in time, calories, load and the activity
  count, and is never dropped from a backup (CONTRACT_CHANGES §6.1).
- **The copy follows** (§9.2, §9.9, §9.6): "Day streak", "Longest streak"; the zero lines stay "Ride today to start a
  streak" / "Ride today to start one" for a rider without workouts and become "Ride or work out today to start a
  streak" / "… to start one" once a workout keeps the streak (`streak().withWorkouts`); the weekly goal's explanation
  says what counts and cites WHO only for what WHO says.
- **Had R2 been answered otherwise** (kept in code for tests): (a) a workout's whole active time counts in the weekly
  minutes; (b) rides only — no workout in the weekly minutes or the day streak.

### 7.39 Exercise pictures (2.0, ARCHITECTURE §10 D37)
Every exercise has its own figure, drawn in code in the app's colours: thick rounded limbs in `--c-fig`, the far-side
limbs lighter (`--c-fig-far`), the working muscles and the equipment in the brand gradient, the mat, door post,
chair, bench and wall in a quiet `--c-outline` tint, a ground line in `--c-line-strong`, on the stage colour
(`--c-stage`). **No text and no arrows** in a picture (the tips are words beside it); one drawing serves the dark,
light and colour-blind themes (no zone colour). Most exercises are drawn from the side; jumping jack, side plank and
band pull-apart from the front; world's greatest stretch, Russian twist and bicycle crunch (2.1–2.2) turn the torso.

| Place | Size | Picture |
|---|---|---|
| Player stage (§5.16) | up to 400 px; ≈ 342 px square in landscape; a 96 px still in short windows | moving in time with the reps |
| Exercise sheet (§5.14) | 280 px (240 px under 700 px tall) | moving, with a pause button |
| Catalogue tile (§5.14) | 120 px | still, the clearest pose (the grid never moves) |
| Rows: workout page, Workouts tab, the next-up card | 48–72 px | still (the next-up card: the next exercise's start pose) |
| The picture to share (2.3) | ≈ 360 px | still |

- **Motion.** One cycle per rep at the exercise's tempo (squat: 2 s down, 1 s up; the tempo's hold is spent at the
  end pose), started with each set and frozen by Pause, so the figure moves with the rider and the beeps. A hold
  (plank, wall sit, side plank) shows its pose still; cardio (jumping jack, high knees) loops at about 1 Hz. Rests and
  get-ready show the next exercise's start pose, not moving. An each-side exercise's figure works the side its pill
  names (2.1: a side view, whose near limbs are the figure's right, is mirrored for Left; a front view for Right). At
  most 30 drawings a second; **one moving figure at a time** (a sheet over the player moves, the player's
  figure waits); nothing moves while the page is hidden or the figure is scrolled off-screen.
- **Still pictures.** With Exercise pictures = Still (`display.figures`) or the phone's reduced-motion setting, a
  stage shows the start and end poses side by side (each ≈ 48 % wide, a drawn chevron between), captioned
  `fig.start` "Start" and `fig.end` "End" (12 px, `--c-text-2`); a hold shows its one pose captioned `fig.hold`
  "Hold". A change of the phone's setting is followed at once. The player's rhythm then comes from the timer, the
  beeps and the voice.
- **Pausing (WCAG 2.2.2).** Anything that moves for more than 5 s can be paused: the sheet's pause button, the
  player's Pause, the Still setting.
- **Accessibility.** A figure that is the picture itself (the player's stage, the exercise sheet) is an image named
  `fig.aria` "{name}: a figure shows the movement."; a thumbnail beside its exercise's name is hidden from assistive
  technology. Nothing is only in a picture: the tips, the dose and the side are text.
- **Authoring** (developers): `dev/figure-lab.html` (not in the app) shows every figure on a stage with a scrub bar,
  its tempo and mirror, still mode and its checks live; a contact sheet in either theme or both side by side; and
  the pose guides for the Gemini pilot (1024 × 1024 grey mannequins, PNG download). Each figure passes the checks of
  ARCHITECTURE §10 D37: constant bones, planted contacts, floor contact, joint ranges, a seamless loop, no NaN, at
  most 2,048 characters of path data a frame (the knockout copies aside), and its own form checks (squat depth, a
  straight push-up, the bridge's hips 8 units up in one line, the swing a hinge, a band never slack).

### 7.40 Settings hub (2.1, ARCHITECTURE §10 D39)
The build plan §5 as built (`js/ui/views/settings.js`, layout §5.7, copy §9.26, styles `css/hub.css`):

- **Nine pages, in this order** — personal (Profile, Goals) → activities (Bike rides, Strength) → app-wide (General;
  Sound, voice & alerts) → devices and data (Bike & heart-rate strap; Backup & data) → about — each at
  `#/settings?section=<key>`: `profile` (`i-user`) · `goals` (`i-target`) · `ride` (`i-bike`) · `strength`
  (`i-dumbbell`) · `general` (`i-globe`) · `sound` (`i-volume`) · `devices` (`i-bluetooth`) · `data` (`i-download`) ·
  `about` (`i-help`). A page's title is `set.group.<key>` (Goals, Sound, voice & alerts and Backup & data keep their
  1.x keys), its hub summary one of `set.sum.*`. Without the bike (2.3) the Bike rides row and page go and the devices
  page reads "Heart-rate strap & bike".
- **Inside a page:** the rows changed most first, then calibration, a test right after what it tests, a conditional
  row right under its switch, destructive rows last. **A row lives on the page of the activity it is about**: Keep
  screen on and Pedalling beat on Bike rides, Moving pictures (the Exercise pictures of §7.39) on Strength; General
  holds only what applies to everything.
- **79 rows, at most 11 a page:** Account 4 · Profile 8 · Goals 4 · Bike rides 10 · Strength 9 · General 8 · Appearance 3 · Sound, voice & alerts
  11 · Bike & heart-rate strap 11 · Backup & data 6 · Help & about 5 — the 52 rows of 1.5, less My workouts and
  Training plan (the Workouts tab, §5.13), plus Height, Strength days a week, Pedalling beat and the seven rows of
  Strength (3.4 adds its eighth, Switch sides; 3.6 its ninth, − and + buttons). 3.7 adds a tenth page, Appearance:
  Theme and Zone colours from General, and the new Accent colour (§7.66). 3.10 adds an eleventh, first, Account: Sign
  in, Sync, Sign out and Delete account (§7.67). 3.15 adds Bike rides › Floating numbers and General › Notification
  numbers and Home-screen widget (§7.72). 4.3 adds General › Also share (§7.76), 4.9 Goals › Set up my goals, first on its page
  (§7.81). General's last three rows, Home-screen
  widget, Health Connect and Also share, show in the Android app only (ARCHITECTURE §11.7). Strength has one rest row, Rest between sets: an exercise has one rest, after each set and before the next
  exercise (§7.36), so a Rest between exercises (`strength.restMoveSec`) would change nothing and has no row (the
  2.1 integration; the setting stays). Every settings path and every row's string key of 1.5 is unchanged (some texts
  are new, §9.10), except Full screen's title, now its own `set.general.fullscreen` with a help line (1.5 borrowed
  the ride menu's `menu.fullscreen`); the four 1.x group titles without a page (You, Riding, Bike, App) are gone.
  Three rows are conditional: Strength days a week (once a strength workout exists), Speak every (while Spoken
  updates is on) and Delete demo rides (while there are demo rides).
- **Where the 52 rows of 1.5 went** (1.x group › row → 2.1 page › place):

| 1.5 | 2.1 | | 1.5 | 2.1 |
|---|---|---|---|---|
| You › Name | Profile › 1 | | Alerts › Try the alert | Sound, voice & alerts › 10 |
| You › Units | General › 1 | | Alerts › Phone notification | Sound, voice & alerts › 11 |
| You › Weight | Profile › 2 | | Sound & voice › Sounds | Sound, voice & alerts › 1 |
| You › Age | Profile › 4 | | Sound & voice › Vibration | Sound, voice & alerts › 2 |
| You › Sex | Profile › 5 | | Sound & voice › Spoken updates | Sound, voice & alerts › 3 |
| You › Max heart rate | Profile › 6 | | Sound & voice › Speak every | Sound, voice & alerts › 4 |
| You › Resting heart rate | Profile › 7 | | Sound & voice › Play a test | Sound, voice & alerts › 5 |
| You › Heart-rate zones | Profile › 8 | | Bike › {bike name} | Bike & heart-rate strap › 1 |
| You › FTP | Bike rides › 1 | | Bike › Knob levels | Bike & heart-rate strap › 2 |
| Goals › Weekly goal | Goals › 1 | | Bike › Power | Bike & heart-rate strap › 3 |
| Goals › Workout reminders | Goals › 3 | | Bike › Power calibration | Bike & heart-rate strap › 4 |
| Goals › My workouts | Workouts › My workouts | | Bike › Speed | Bike & heart-rate strap › 5 |
| Goals › Training plan | Workouts › Plans | | Bike › Calories from | Bike & heart-rate strap › 6 |
| Riding › Start automatically when I pedal | Bike rides › 2 | | Bike › Demo bike | Bike & heart-rate strap › 7 |
| Riding › Pause automatically when I stop | Bike rides › 3 | | Bike › Diagnostics | Bike & heart-rate strap › 9 |
| Riding › Auto lap | Bike rides › 4 | | Heart-rate strap › {strap} | Bike & heart-rate strap › 10 |
| Riding › Ride screen | Bike rides › 5 | | Your data › Back up everything | Backup & data › 1 |
| Riding › Number size | Bike rides › 6 | | Your data › Restore a backup | Backup & data › 2 |
| Riding › Full screen | General › 4 | | Your data › Storage | Backup & data › 3 |
| Riding › Keep screen on | Bike rides › 9 | | Your data › Recalculate all rides | Backup & data › 4 |
| Riding › Lock the screen while riding | Bike rides › 7 | | Your data › Delete demo rides | Backup & data › 5 |
| Alerts › Time alert | Sound, voice & alerts › 6 | | Your data › Delete all data | Backup & data › 6 |
| Alerts › Distance alert | Sound, voice & alerts › 7 | | App › Theme | General › 2 |
| Alerts › Alert with | Sound, voice & alerts › 9 | | App › Zone colours | General › 3 |
| App › Install Momentum | Help & about › 1 | | App › Version | Help & about › 2 |
| App › Help: bike not listed? | Bike & heart-rate strap › 8 | | App › About & privacy | Help & about › 3 |

  New in 2.1: Profile › 3 Height, Goals › 2 Strength days a week, Bike rides › 8 Pedalling beat, Strength › 1–7.
- **Deep links, kept forever** (`settingsRoute()`): a page's own key; the 1.x sections `you` → Profile, `riding` →
  Bike rides, `alerts` → Sound, voice & alerts, `bike` and `strap` → Bike & heart-rate strap, `app` → General (`goals`,
  `sound`, `data` are page keys already); `?open=ftp` → Bike rides with the FTP sheet, `?open=weight` and `?open=age`
  → Profile with that sheet, `?open=weekly` → Goals with the weekly goal sheet (over the `section` page when both are
  given); `?open=workouts` → `#/workouts?section=mine` (the entry is replaced); any other value → the hub. The URL
  stays as it came (no second navigation), so Back and a tap on the tab work as on any page. In the code today: the
  goal sheet's and the summary's "Set FTP" open `?open=ftp`, the summary's profile nudge `?section=profile` (2.0:
  `?section=you`, still an alias), and `#/diagnostics` goes back to `?section=devices`.
- **Back and focus:** a page's Back (its `.topbar` back or the system Back) goes to the previous entry, else to the
  hub (`parentHash()`); a tap on the Settings tab from a page goes to the hub (`tabTap()`). On the way back the hub
  hands the focus to the row of the page just left, scrolled into sight (`block: 'nearest'`) when it sits below the
  fold, so a keyboard or screen-reader user carries on from there.
- **What each view loads:** the hub reads the records (the Goals summary's strength days, the backup due) and the
  reminder's "Later" (the warning line waits for both: `hubSummaries({ dueReady })`, so it never flashes during a
  "Later"); Goals the records (the Strength days row); Backup & data the records, the storage estimate and
  the reminder; Bike rides the records only when the FTP sheet opens. Every page follows `settings`, the library, the
  bike, the strap and the recorder as they change. The update banner shows on the hub only, the backup reminder on
  Backup & data only.
- **The two 2.1 hooks the hub asks** (injected, so its tests never depend on their answers): H7's
  `strengthGoalShown()` — the Goals summary shows the strength days when it says the goal shows; the Strength days row
  shows when it says so for a goal of 1, i.e. once a strength workout exists, so a goal set to Off can be turned on
  again — and H5's `equipmentRowValue()` and `openEquipmentSheet()` for My equipment and the Strength summary.

---

### 7.41 Languages (2.2, ARCHITECTURE §10 D41)
Momentum speaks English, French (*tu*) and German (*du*). English (`js/i18n/en.js`) is the master copy;
`js/i18n/fr.js` and `js/i18n/de.js` hold every key with the same placeholders, held to it by `tests/i18n.test.mjs`.

- **Choice:** Settings › General › Language, the first row: Phone language (…) · English · Français · Deutsch
  (`settings.language`: 'auto' | 'en' | 'fr' | 'de'; 'auto' = the phone's first language when French or German, else
  English). Picking another language restarts the app in it, once the choice is saved (4.0.1: the restart could overtake
  the save, and the next start had forgotten the language); during a ride or a workout the row only says to finish
  first. The choice is mirrored in localStorage `momentum.lang`, so `<html lang>` and every string are right from the
  first paint.
- **Loading:** `js/ui/strings.js` imports the dictionary before the router starts; a missing key, or a dictionary that
  fails to load, shows English. Plurals use `Intl.PluralRules` (French: 0 and 1 are singular).
- **Formats:** decimal comma and a no-break space before % in French and German ("25,4 km/h", "73 %"); dates and
  clocks in the UI language; units stay (km, W, bpm, kg). Ride names, spoken durations and distances follow the language.
- **Voice:** spoken cues use a voice of the UI language (local voices first). When the phone has voices but none in
  that language, the Language row says how to add one.
- **Typography:** French puts U+202F before ; ! ? and inside « », U+00A0 before : and %; German uses „…“. The
  glossary: FR sortie, séance, exercice, série, rép., repos, « Passer le repos »; DE Fahrt, Workout, Übung, Satz, Wdh.,
  Pause, „Weiter“ to skip a rest.

### 7.46 My plans and Up next (2.4.0, 2.4.1)
2.4.0 shipped a fixed My week (one item per weekday). 2.4.1 replaces it with **My plans**: as many plans as the rider
wants (up to 20, kv 'library'.plans, CONTRACT_CHANGES §1.8), each with its own entries and repeat rules. A non-empty
2.4.0 week becomes a plan named "My week" once, and the week is cleared.

- **Where:** Workouts › PLANS lists your plans first (name and "Next: Thursday · Legs and glutes", "Off", "Nothing in
  it yet"), then "+ New plan", then the ready-made Training plans. ⋯ › New plan too. New plan makes "My plan" (made
  unique) and opens its page.
- **Plan page** (`#/myplan/<id>`, back to Workouts): Name (typed in place: Rename) · "Use this plan" (off = paused: Up
  next leaves it out) · WHAT AND WHEN (each entry: what, and its rule in words) · "+ Add to plan" (up to 30 entries) ·
  COMING UP (the next eight planned days, up to a year ahead). ⋯: Share · QR code · Duplicate ("… (copy)") · Delete
  (with Undo).
- **Entry sheet**, like a calendar's custom recurrence: What (a strength workout, built-in then yours; a ride of 15, 20,
  30, 45, 60 or 90 min; a bike workout, library then yours; no rides and no bike workouts without the bike) · Starts on
  (a date) · Repeat: Does not repeat · Daily · Weekly · Monthly · Yearly · Repeat every N (1–99) days / weeks / months /
  years · Repeat on (weekly: weekday chips, at least one) · In the month (monthly: "On day 5" or "On the first Friday",
  from the start day; a month without that day is skipped) · Ends: Never · On a date (Last day) · After a number of
  times (1–999). Save, Cancel, Remove (an existing entry).
- **Up next card:** at the top of the Workouts tab (its Start is the page's primary), and on Ride home between the
  week card and Today's ride (a secondary Start: the bike card keeps the primary). It reads every plan that is on:
  today's first item not done yet ("Today: Core 10", "+1 more today", Start and Open plan); else the next planned day
  ("Thursday: Legs", "Tomorrow: …", "Thu 17 Dec: …"; "Today's done. Nice work." when today's items are done); else,
  with nothing planned, from Thursday on and no strength day yet this week, "Fancy Core 10 this week?" with Start and
  New plan; else, on the Workouts tab only, "Make a plan" with New plan. Never guilt: no "missed", no count.
- **Start:** a strength workout starts at once (as its play button); a ride or a bike workout becomes the next ride's
  goal, and from the Workouts tab the app goes to Ride. During another activity it says "Another activity is running".
- **Done:** a matching activity saved today, local time: the same strength workout with 3 or more done sets; rides
  adding up to 90 % of a ride goal; a ride with that bike workout as its goal and 90 % of its time. A missed day moves
  nothing; a workout deleted later shows "Workout not found" in the plan and drops out of Up next; ride and bike
  entries show "Needs the bike" and drop out without the bike.
- **Sharing** (share kind `m`): the plan's name and entries travel with their rules; built-in workouts by id, your own
  strength and bike workouts inline. The friend sees "Add this plan?" with each entry and its rule; Add to my plans
  adds the plan (switched on) and the sender's own workouts as new workouts of theirs.
- Pure rules: `js/core/my-plans.js`; the card and shared words: `js/ui/up-next.js`; the page and entry sheet:
  `js/ui/views/my-plan.js`; sharing: `js/core/share-model.js`, `js/ui/share.js`.

### 7.47 Sessions (2.4.2)
A **session** ("combo" in code) is bike and strength in one go: "Ride 30 min, then Core 10". The lean 2.4.2 builds
on My plans' pieces; the PLAN's transition screen, session strip, timed cardio and sharing come later.

- **Where:** Workouts › SESSIONS (before PLANS) lists your sessions (name and "About 34 min · 2 parts", or "Needs the
  bike", "Workout not found") and "+ New session"; ⋯ › New session too. New session makes "My session" (made unique,
  up to 20, kv 'library'.combos, CONTRACT_CHANGES §1.9) and opens its page.
- **Session page** (`#/combo/<id>`, back to Workouts): Name (typed in place) · "About 34 min · 2 parts" · PARTS, each
  row numbered with its kind and line ("Bike · 30 min", "Strength · About 10 min · 6 exercises") and three small
  buttons: move up, move down, remove · "+ Add part" (up to 8; a sheet with the What picker of §7.46: strength
  workouts, rides of 15–90 min, bike workouts; without the bike, strength workouts only) · Start session (sticky
  primary). ⋯: Duplicate ("… (copy)") · Delete session (with Undo).
- **Cannot start** (Start disabled, one line why): fewer than 2 parts ("For one, start the workout itself."); a
  workout no longer there; a bike part while `activities.bike` is false ("Needs the bike": the rider turns the bike
  on in Settings to start it); over 4 hours estimated; another session running.
- **Running:** Start runs the parts in order. A bike part becomes the next ride's goal (`ctx.setGoal`) and the app
  goes to Ride, where the session card (first on Ride home) says "SESSION · {name} — Part 1 of 2 — Ride 30 min — The
  goal is set. Start pedalling: recording starts on its own. — Then: Core 10" with Skip this part and End session;
  the ride runs and finishes as any ride (Hold to finish). A strength part starts the player. Each part is saved as
  its own record, with every side effect of a ride or a workout once (plans, records, achievements, race), and with
  `combo: { id, index, count, name }`. A bike part has no 5-minute Resume window.
- **Between parts:** the rider lands on the part's summary, where the session card reads "Part 1 of 2 done — Next:
  Core 10" with Start (a bike part next: Go to the bike), Skip this part and End session. The same card shows on Ride
  home and at the top of the Workouts tab until the next part starts. Skip: toast "Part skipped." End session asks
  "End the session? The parts you finished are saved. The rest is skipped."
- **Session done:** after the last part (saved or skipped), the card says "Session done — {name} — 2 of 2 parts done —
  42:10 · 310 kcal" (the saved parts' time and kcal), once.
- **Goal:** the goal a bike part set is given back when the part ends (the goal from before the session), unless
  another goal was saved meanwhile — a plan's next goal after a plan day — which then stays (newest wins).
- **After a reload or a crash:** kv 'activeCombo' keeps the cursor; the card comes back with "Your session stopped at
  part 1 of 2." and Continue / End session. A ride or workout recovered by crash recovery is still that part.
- **History:** a session's parts are one entry: a card "SESSION · {name} — 18:12 · 42:10 · 2 parts" holding each
  part's own row (each opens its own detail). `activityCount` counts the session once.
- **In My plans (2.4.3):** an entry's What can be a session (the picker's "Sessions" group; not inside a session
  itself). Up next's Start starts it; it is done when one run of it has every part saved that day (`combo.sid`). A
  session with a bike part drops out without the bike; a deleted one shows "Session not found".
- **Sharing (2.4.4):** ⋯ › Share or QR code sends the session (share kind `s`): its name and parts, built-in workouts by
  id, your own strength and bike workouts inline. The friend sees "Add this session?" with each part ("1 · Ride 30 min
  · Bike") and Add to my sessions, which adds the session and your own workouts as theirs; without the bike, the sheet
  says the session needs it. A shared plan brings its sessions along as new sessions of the friend's. A session with
  fewer than 2 parts left is not shared ("A session needs at least 2 parts to share.").
- **Add part by kind (2.16.0):** the sheet asks the kind first, as chips — Strength · Stretch · Yoga · Pilates · Bike
  · Outside (no Bike without the bike; the kind chosen stays for the next Add part of the page) — then: for the four
  workout kinds, Workout (that kind's workouts, built-in then yours: a workout's kind is the kind most of its
  exercises have, `exercises.styleOfWorkout`; none yet: "None of this kind yet. Make one with + at the top of
  Workouts, then add it here."); for Bike, "Ride or bike workout" (Rides 5–90 min, Ride 30 min picked, then bike
  workouts); for Outside, "Walk, run or ride" (Walk / Run / Ride outside, the last sport of #/outdoor picked) and How
  long (10–120 min, 30 picked). Each row says its kind: "Yoga · About 15 min · 8 exercises", "Outside · 30 min", with
  a stretching figure for stretch, yoga and Pilates and the sport's icon outside. The plan pickers (§7.46) group the
  strength workouts the same way: Strength workouts · Stretching · Yoga · Pilates.
- **Outside as a part (2.16.0):** `{ type: 'outdoor', sport, sec }` ("Run outside 30 min"; a session's own part, not
  a My plans What; 5 min–4 h by 5 min). Its card says "Tap Start when you are outside and the GPS is ready." with Go
  outside (also the Start between parts), which opens #/outdoor with the part's sport picked and the session card on
  top (Skip this part, End session). The rider taps Start; the live screen shows "Session part 2 of 4 · 30 min
  planned", and once the moving time reaches it, "30 min done · finish when you like" (said and buzzed once; the run
  goes on). The outdoor record saved after it is the part (`combo` tag, any of the three sports), and its summary
  shows the session card. An outdoor part never needs the bike, asks for the ride's stretches at the end, and is
  shared as `{ t: 'o', id: sport, s }` (older apps refuse such a link).
- **Tap a part: its editor (2.17.0, 2.18.0):** the part (number, icon, name, line) is a button that opens the editor
  the Workouts tab has for it (the rider: "the same window as when I edit the workout from the workouts page", for
  every kind of part): your strength, stretch, yoga or Pilates workout in the strength editor (`#/edit/<id>`; Save or
  Back steps back to the session); a library workout in the editor on a copy (`#/edit/new?kind=strength&from=<id>&
  combo=<session>&part=<index>`: Save puts the copy in the part when the part still is that workout, toast "Part 2 now
  uses Copy of 7-minute circuit.", and steps back); a ride ("Ride 60 min") in the bike workout editor on a new workout
  of yours, "Ride · {session}", its time as work steps of at most an hour at the usual level and no cadence target
  (`workout-draft.rideDraft`), and a library bike workout on a copy — Save puts the new workout in the part ("Part 1
  now uses …") and closes the sheet, Back closes it with nothing changed; your own bike workout in that editor as it
  is; a walk, run or ride outside in a small sheet (Walk / Run / Ride outside, the time with − / + by 5 min, Save). A
  workout no longer there opens Replace. The row's other control is a ⋯ (40 px): Edit · Move up · Move down · Replace
  with something else (the Add part chips and fields filled in from the part, title "Replace part 2", Save) · Remove
  this part (toast "Part removed." with Undo). Under the list: "Tap a part to edit it. ⋯ moves, replaces or removes
  it." A "·" in a name never starts a line.
- Not yet (follow-ups): session pictures, timed cardio without the bike, mixed plans (PLAN H4), workout reminders, an
  outdoor entry of its own in My plans.
- Pure rules: `js/core/combo.js` (with `js/train/run-cursor.js`); the runner and card: `js/ui/combo-run.js`; the page:
  `js/ui/views/combo.js`.

### 7.48 Progress per exercise (2.5.0, 2.5.1)
PLAN §1.6 item 23, lean: Next time, the pace and Strength records (2.5.0); Strength per week and an exercise's history
(2.5.1).

- **Next time** (the strength summary, after Exercises): one row per exercise, in the order done — its name, the dose
  to try next ("3 × 13", "3 × 0:45") and why ("up from 12", "same again"). An exercise goes up when every one of its
  sets was done (not partial, skipped or ended away) and reached its target: one more rep a set, a hold 5 s longer
  (up to 100 reps, 10 min); a stretch never goes up. The lead line says which rule applied. On one of your own
  workouts, **Use next time** raises the workout in your library (each item of those exercises), then reads "Saved for
  next time"; a built-in workout keeps its dose (the row is a hint). Not on a demo workout.
- **Pace** (the player's header): on a workout done before (the newest earlier counted workout of the same id), once a
  set is logged the line under the clock reads "Exercise 3 of 8 · 0:12 ahead" / "0:05 behind" / "level with last
  time" (within 3 s) in place of "about 11 min left": the clock second the set ended, against the same step last time.
  **2.9.1, the "beat last time" clock:** only against a run of the same shape (the same blocks, formats, rounds, an
  AMRAP's time, the same exercises with as many sets and sides; reps, times, loads and rests may differ, so "Use next
  time" keeps it; an edited workout or a plan's extra round starts afresh), and a step is compared only with the same
  exercise and side. Never the first time, and left out where racing means nothing: a workout of timed sets only
  (the 7-minute circuit, Core 10, timed intervals: they run to the same clock every time), repSets "auto", and an EMOM
  (its minutes fix the clock; the line keeps "Minute 3 of 10"). Sets, Circuit, Superset, Intervals of rep sets and
  ladders race; an AMRAP adds it after its round: "Round 3 · 4:12 left · 0:12 ahead" (ahead or behind only, never in
  the narrow layout). Quiet: no sound, no voice.
- **Strength records** (Progress, under the Strength card): each exercise done in a counted workout — its bests from
  the saved sets (most reps in a set, longest hold, heaviest weight with its reps, strongest band; done sets only, never
  ended away or demo; a tie keeps the earlier), joined ("18 reps · 12 kg × 8"), the day of the newest, NEW within 7
  days — newest first, at most 30; a row opens that workout.
- **Strength per week** (2.5.1, Progress, between the Strength card and Strength records): the last 8 weeks as bars,
  this week highlighted, each labelled with its Monday's date; chips Sets · Reps · Volume (Volume only when a weight was
  lifted: kg × reps, a pair of dumbbells counting twice); "This week: 24 sets" under the bars. Done sets of counted
  workouts, never ended away. No card without a set in those weeks.
- **History** (2.5.1, an exercise's sheet, under Your records): the last 5 workouts with the exercise, newest first —
  the day and the sets' values ("12 · 12 · 10 reps", "0:40 · 0:40"), with the heaviest weight when there was one.
  Shown from the second workout on (one is "Last time").
- Pure rules: `js/train/strength-progress.js`.

### 7.49 New formats (2.6.0)
PLAN §1.6 item 24. Two block formats join Circuit, Sets, Intervals and Superset in "How should it run?" and Change
format, and a Sets exercise can be a ladder.

- **EMOM** (every minute on the minute): Rounds (1–20) of its exercises, one set of one exercise at the start of each
  minute, then rest for what is left of that minute ("Rest · next minute"; at least 1 s when a set takes longer). The
  row's hint: "10 minutes: one exercise a minute, then rest until the next minute starts." The player's line under
  the clock: "Minute 3 of 10". Exercises have no rest of their own; the estimate is its minutes.
- **AMRAP** (as many rounds as possible): Time (1–60 min, default 10). The exercises go round, one set each, no rests,
  until the time is up (the active clock: pauses do not count); then the workout goes on with what follows the block.
  A timed set under way when the time is up is kept as far as it went (partial), an open rep set is not. The player's
  line: "Round 3 · 4:12 left". The score is the rounds done (the sets saved). The estimate is its time.
- **Ladder** (Sets blocks, rep exercises): the dose sheet's Ladder field takes reps set by set ("10-8-6-4", 2–10
  values); its number is the sets; empty, or a change of Sets or Reps, goes back to the same reps every set. The row
  reads "10-8-6-4 reps · rest 1:00"; the player shows each set's own reps. An older app plays a ladder as its first
  reps every set.
- Workout page lines: "EMOM · 10 minutes", "AMRAP · 10 min".
- **AMRAP score** (2.6.1, the workout's summary and detail, under the big numbers): "5 rounds + 1" — the rounds
  finished and the exercises done of the next one (sets done in full; a set cut by the time does not count; both sides
  once) — with "5:00 · Plank, Dead bug" and, when the same workout was done before, "Up from 4 rounds + 2 last time",
  "The same as last time" or "Last time: 6 rounds". One per AMRAP block. The rounds count themselves (every set is
  logged), so there is no "+1 round" button.

### 7.50 Strength rewards (2.7.0)
PLAN §1.6 item 21, ARCHITECTURE §10 D25–D27. Workouts earn badges and a monthly challenge of their own; every number
counts **counted workouts** only (≥ 3 done sets, never demo: PLAN §3.10) and never a set ended away.

- **Four strength badge groups** (`js/ride/badges.js`), after the five ride groups on the Badges page: **Workouts** 1,
  10, 25, 50, 100, 250, 500 ("10 workouts"); **Reps** 1000, 2500, 5000, 10,000, 25,000, 50,000, 100,000 (reps of done
  rep sets, "1000 reps"); **Weight lifted** 1, 5, 10, 25, 50, 100 t (kg × reps, a pair of dumbbells twice; US tons of
  2000 lb for imperial riders, the same numbers: "5 t lifted" / "5 tons lifted"); **Longest hold** 1, 2, 3, 5 min (the
  longest single timed set of a strength exercise — stretch and cardio holds never: "2-minute hold"). Progress lines:
  "7 of 10 workouts", "1234 of 2500 reps" (badgeNumber), "3.4 of 5 t lifted", "1:23 of 2:00 in one hold".
- **Shown only once they can be earned:** Workouts and Reps once a non-demo strength workout exists, or always without
  a bike (Settings › I use an exercise bike off); Weight lifted once a weighted rep set counts; Longest hold once a
  timed strength set counts. The count ("12 of 54 earned") adds the shown groups' badges only, so a rider who never
  works out still reads "… of 30".
- Each badge is earned by the workout that crossed it, dated, and opens it. The Progress Badges card's latest badge may
  be a strength one.
- **Monthly workouts** (`js/core/challenge.js`, D25 maths) on Progress right after the monthly challenge, the same card:
  "December: 12 workouts", "5 so far · 28 days left", bronze / silver / gold marks ("6 workouts"), "3 more to bronze",
  "Bronze reached · 2 more to silver", the last 6 months. Gold = the average count of the three whole months before ×
  1.25, rounded up, never below 4; silver 75 %, bronze 50 % of gold, rounded (4 → 2 / 3 / 4). The month of the first
  counted workout and the months before it are left out; with no whole month, or no workouts in them: 4 / 8 / 12.
  Shown once a non-demo strength workout exists (until 4.0.1 also without a bike, when the other challenge was the
  bike's); its long-press explains it (`workoutChallenge`, §9.6).
- **A workout's summary and detail**, in the achievements strip after its own cards: the workouts challenge's level it
  reached ("December challenge" · "Silver" · "8 workouts so far") and each badge it earned ("Badge earned" · "10
  workouts" · "Next: 25 workouts"; a streak badge a workout earned shows here too).
- **The year page** (#/year): a **Strength** card after Totals when the year has a counted workout — Workouts, Reps,
  Weight lifted ("850 kg" under a tonne, then "12.3 t"; "1102 lb" / "5.5 tons" for imperial riders, a dash for none)
  and Longest hold ("2:15"). A year still needs a ride to have a page.

### 7.51 Workout reminders and ready-made plans (2.9.0)
PLAN feature 19 (the rest of 2.4 H3) and feature 20 (2.4 H4, decision row 10), lean: both build on My plans (§7.46).

- **Workout reminders** (Settings › Goals, the row 1.x called Ride reminders): the sheet keeps the weekly reminder
  (days, time, Google Calendar or an .ics file; the event is now "Time for Momentum") and adds **From your plans**:
  each plan that is on and has entries ("My week · 3 entries"; 2.4.0's My week is such a plan). A row opens that
  plan's **Add to calendar** sheet, which a plan's ⋯ menu opens too.
- **Add to calendar:** Time (the weekly reminder's, else 18:00) · each entry that has a day from today on, with its
  rule in words and a Google button (one event a link: Google takes one event at a time) · **All in one file (.ics)**
  (every entry an event, for any calendar app; the toast says where the file went). Each entry becomes one repeating
  event with its own rule (`js/core/calendar.js` `ruleRrule`: DAILY, WEEKLY with BYDAY and WKST=MO, MONTHLY on the
  date or "1FR", YEARLY, INTERVAL, UNTIL or COUNT), starting on its first day from today (a rule that ends after N
  times keeps the times still to come), at the chosen time, as long as its workout (rounded up to 5 min, 15 min to
  4 h). Title "Core 10 · Momentum", the alarm at the start. Changing the plan later does not change the calendar.
- **Ready-made plans** (`js/core/ready-plans.js`): **Stronger legs for cycling** — 6 weeks, 4 days a week, rides and
  strength days alternating: Steady 30 and Cadence builder (weeks 1–3), Endurance 45 and Hill repeats (4–6); Legs and
  glutes (1–2), Band lower body (3–4), Dumbbell full body (5–6); Core 10 on the second strength day. **Strength
  basics** — 4 weeks, 3 days a week, no bike: Full body circuit · Core 10 · Legs and glutes, one more round in weeks
  3–4. They follow the four ride plans in the Training plans sheet (without the bike only Strength basics), each with
  its weeks, Starts, Training days (exactly as many as it has days a week) and "First day: …"; Share and QR code
  send it by id (kind `p`; an older app says it needs a newer Momentum). A strength day whose workout needs
  equipment My equipment lacks takes Legs and glutes.
- **Start this plan** makes it a plan of yours named after it: one weekly entry per day of the week and stretch of
  weeks, ending after that many weeks; the first picked day from the start gets the plan's first day. Up next, the
  plan page, sharing (kind `m`; an entry's extra round travels as `mo`, an older app drops it) and the calendar then
  work as on any plan of yours; a missed day moves nothing, and it runs beside a ride plan. "One more round" (an
  entry's `more`, 1–3) adds rounds to each main block, or a set to each exercise of a Sets block (a ladder and AMRAP
  stay), and reads "Full body circuit · one more round".
- The ride plan page has **All plans** (back to the list); a ride plan cannot start while another one runs ("You
  follow {name}. Stop it first …").
- **2.9.2, sharing by file** (PLAN §7.3–7.4): a workout's, a plan's or a session's ⋯ has **Save as file**: a .txt
  in Downloads (`momentum-workout-legs-15.txt`: the kind and the name in plain letters) holding the message and the
  link. The paste box (Workouts ⋯ › Paste a link: "…, or choose the file.") has **Choose a file** (.txt): a file over
  256 KiB is refused before it is read ("This file is too big …"); a backup says "This is a backup. Restore it in
  Settings › Backup & data."; otherwise the first link in it opens the same preview as the link ("Found 2 links:
  showing the first."), and Add never replaces anything. The wrong door the other way: a shared file picked in
  Restore says "This is a shared workout, not a backup." with Show it.
- **2.9.2, a shared workout's own exercises** join Your own exercises when it is added (alone, or inside a plan or a
  session): one the rider already has — the same name (without case or accents), counted the same way, the same
  sides and kind of equipment — is not added again, the workout uses his (never overwritten); any other is added
  first, its name made unique ("Wall angel 2"). With 50 own exercises the rest stay inside the workout only. The
  toast: "Added to your workouts, with 2 exercises in Your own exercises."

### 7.52 Heart-rate zone ride, heart-rate alert, heart-rate trend (2.11.0, ARCHITECTURE §10 D42)
The rider asked for the heart-rate features once the grips' heart rate was trustworthy (2.10.6, §7.22).
- **Zone ride by heart rate.** Today's ride › Zone… (the goal sheet's Zone tab) has **Power · Heart rate** above the
  zones. Heart rate lists the five heart-rate zones of the profile with their bpm ("Zone 2 · Light — easy, you can
  chat", "112–130 bpm") and the hint "Hold the grips or wear a heart-rate strap: only the seconds with a heart rate
  count."; without an age or a max HR it says "Heart-rate zones need your age or your max heart rate." with **Set your
  age**. A bike without power offers Heart rate only. The Today card reads "30 min · HR zone 2 Light", "Easy, you can
  chat · 112–130 bpm"; the ride is named "Light heart-rate ride". On the automatic ride screen heart rate is the big
  number for such a ride (the rider's own layout stays as it is); the on-target chip sits under the heart-rate hero
  (or the power hero, whichever is shown): "Heart on target · 12:40", "Push · 6 bpm to go", "Ease off · 4 bpm over",
  "Waiting for heart rate" while the grips are free or the console measures. Seconds in the zone count only
  while moving and with a heart rate; leaving the zone takes 2 % of max HR beyond its edge for 10 seconds, as a power
  zone takes 3 % of FTP. The drift toast says "Push — aim for 112–130 bpm" ("aim for at least 162 bpm" in zone 5,
  "aim for under 112 bpm" in zone 1), spoken as for power.
- **Heart-rate alert.** Settings › Sound, voice & alerts, under Ride alerts (was Interval alerts): **Heart-rate alert**
  — a switch and "Alert above" 100–220 bpm (160). Once the heart rate stays above the limit for 5 seconds while
  riding: the banner "Heart rate 165" · "Above your 160 bpm", spoken "Heart rate 165. Ease off.", with the sound,
  vibration and phone notification of Alert with. Again only after it came 5 bpm below the limit.
- **Progress › Heart rate.** Shown once a ride of the last 8 weeks has a heart rate: the last 4 weeks' average ("118
  bpm · Average, last 4 weeks"), a bar per week for 8 weeks (this week in full colour, each bar's bpm above it), then
  "Effort per heartbeat: +4 % vs the 4 weeks before" and "Your heart works less for the same effort: you are getting
  fitter." (−: "Your heart works harder for the same effort. Tiredness, heat or a break can do that."; within ±2 %:
  "About the same as the 4 weeks before."), or, with fewer than 2 rides in either 4 weeks, "Ride with your heart rate
  at least twice in each of the last two 4-week spans to see your fitness change." Only the seconds with a heart rate
  count, in rides with at least 2 minutes of them, so grip rides work; the effort is the power in those seconds over
  that heart rate (estimated power: the est. tag).

### 7.53 Outdoor walks, runs and rides (2.13.0, ARCHITECTURE §10 D43)
The rider asked for outdoor workouts "like Strava" after the tracking study of 4 Dec 2026. A web page cannot record
with the screen off (Chrome freezes it about a minute after it is hidden), so the screen stays on and the copy says so.
- **Where.** Workouts › **Outside** › "Walk, run or ride outside" opens `#/outdoor` (no tab bar there). The start page:
  "Walk, run or ride outside. Momentum follows you by GPS: distance, pace, splits and your route.", **Walk · Run ·
  Ride** (the last pick is remembered on the phone), the GPS line ("Looking for GPS…", "GPS ready · ±6 m", "GPS weak ·
  ±48 m. Open sky helps.", or what to do when location is blocked or off, with **Try again**), the heart-rate line (the
  strap or a watch that broadcasts heart rate: "Connect strap or watch"; optional), the note "Keep the screen on. If it
  turns off or you switch apps, Momentum stops after about a minute and draws a straight line across the gap." and
  **Start**. Start works before the GPS is ready: time counts once you move.
- **Live screen.** Chips: the sport, Moving · Stopped · Paused, GPS · GPS weak · No GPS. Distance is the hero, moving
  time under it; tiles: Pace and Avg pace (Speed and Avg speed on a ride), Heart rate, Steps with steps a minute (Climb
  on a ride), Current split (its time and distance). **Pause / Resume**, **Finish** (hold, as a ride's), **Pocket
  screen**: black, distance, time and average pace in large type, touches do nothing, "Hold to unlock" (1 s). Moving
  time counts a second when the last 10 s covered the sport's stop speed (walk 0.3, run 0.6, ride 1.0 m/s) or, walking
  or running, the steps reach 60 a minute; there is no separate auto-pause. Each finished km (mile in imperial) is
  spoken with Voice on — "1 kilometre in 7 minutes." — with a short buzz. Coming back after the screen was off: "Welcome
  back. Waiting for GPS to join the gap…" until the next fix; the gap counts as moving when that fix shows you moved.
- **Finish.** Under a minute or under 100 m: "Too short to save · Less than a minute or less than 100 m." with
  **Discard** · **Keep going**. Otherwise the record is saved and the summary opens (`#/ride/<id>?new=1`, "Saved",
  **Done** → Workouts).
- **The activity page** (`#/ride/<id>`, from History too): the sport icon, date and start time; the route drawn as a
  line on a plain ground with a start and an end dot (a map since 2.13.5, §7.54; "No GPS
  track was recorded." without one); Distance, Moving time, Avg pace (Avg speed and Max speed on a ride), Total time,
  Climb, Heart rate avg / max, Steps with their average a minute, Calories; **Splits** (km or mi, time, pace, heart
  rate; the fastest whole split highlighted, "Highlighted: your fastest."); "The screen was off for 3:10 in all: the
  line is straight there." when it was; **Files**: "For Strava, Garmin Connect or any app that takes GPX or TCX.",
  "Hide the first and last 200 m (where you live)" (on), **Save GPX** · **Save TCX** (to Downloads), **Put it on
  Strava** (a sheet: save the GPX, open strava.com/upload in Chrome, choose the file; "Strava takes GPX, TCX and FIT
  files."). The ⋯ menu: Rename, Save GPX, Save TCX, Put it on Strava, Delete activity (with Undo).
- **Names and counting.** "Morning walk", "Evening run", "Lunch ride outside" (typed names win). History lists them
  with their sport icon, "07:30 · 42:10 · 3.42 km" and the distance; the Workouts filter holds them. Their moving time
  counts toward the weekly minutes, streak days and time totals, like timed cardio; their kilometres never join the
  bike's (rides only). Calories come from the heart rate when it covers at least half the moving time, else from the
  distance (walk 0.75, run 1.0 kcal per kg per km; cycling by speed).
- **Not medical advice; privacy.** Your route leaves the phone only in a file you save. The map pictures (2.13.5,
  §7.54) come from OpenStreetMap, which sees the area shown; "Line only" asks it for nothing. The route is in the
  backup file like every record. Share links never carry a route.

### 7.54 The route map (2.13.5, ARCHITECTURE §10 D44)
The rider asked for "a maps visualization of the parcours, live and post run". OpenStreetMap's standard tiles under
the route line, drawn by Momentum itself (no map library).
- **Live.** The live screen gets **Numbers · Map** under its chips (the choice is kept for the next run). Map: one line
  "2.41 km  18:05  7:30 /km" (speed on a ride), then the map, which takes the free height. It follows you at street
  zoom (16; 15 on a ride): your route so far in the brand colour from a green start dot, where you are as a blue dot
  with the GPS accuracy as a pale circle. Drag to look around: following stops and **Back to where you are** appears
  at the bottom left. Pinch, the mouse wheel or **+ / −** zoom. "Looking for GPS…" until the first fix. Pause, Finish
  and Pocket screen stay under the map.
- **After.** The activity page's route card is the map, fitted to the whole route, with a green start and a white end
  dot. A tap (or the open button) opens it big in a sheet titled with the activity's name: drag, pinch, wheel, + and
  −; Back or a swipe down on the title closes it. The note: "Tap the map to open it big. The map pictures come from
  OpenStreetMap, which sees the area you look at; the map button shows the line only."
- **Map pictures · Line only.** The map button (on every map) switches the pictures off and on for every map, kept on
  the phone. Off, the line sits on the plain ground, as before 2.13.5, and nothing is asked of OpenStreetMap. Without
  the internet: "No map pictures without the internet. Your line is still drawn."
- **Look.** "© OpenStreetMap" (linked to its copyright page) at the bottom right while pictures show. In the dark
  theme the pictures are inverted and turned back to their hues, so the map is dark too; the light theme shows them as
  they are. Buttons are 44 px, on the right.

### 7.55 Averages on tap (2.14.0)

- During a ride a tap on a number that can be averaged — the power, heart-rate, cadence or speed hero or tile, and
  the Avg power / Avg heart rate / Avg speed tiles — shows the next of: **now** (3-s power, the heart rate, cadence,
  speed) · **Avg 30 s** (the last 30 recorded seconds; missing heart rates skipped) · **Lap** (this lap's average) ·
  **Last lap** · **Ride avg** (the whole ride), then now again. Time, distance, calories and the knob level don't
  change. An averaged power or heart rate has no zone pill. Each tile keeps its choice (momentum.ui `tileModes`, per
  slot and metric), across rides.
- **3.14: the label is the mode's name.** The rider found "Avg speed" with a small "Now" tag hard to read and asked
  for plain names. A tile's label now names exactly what it shows, one name per metric and mode: Speed · Avg speed
  30 s · Lap avg speed · Last lap avg speed · Avg speed (and Power…, BPM…, Cadence… alike; FR « Vitesse · Vitesse moy.
  30 s · Vitesse moy. du tour · Vitesse moy. tour préc. · Vitesse moy. », DE „Tempo · Ø Tempo 30 s · Ø Tempo Runde ·
  Ø Tempo letzte Rd. · Ø Tempo“). In its own mode a tile keeps the label it always had; in another the label turns
  `--c-brand-text` and may take two lines (a small tile drops its icon for it). The hero alike (its own mode keeps
  "Heart rate"…). **A tap shows the new name big over the tile** for 1.4 s (`.tile__flash`: surface-1, a 2 px brand
  ring, 18–34 px bold by the tile's width, fading out over its last 0.35 s; without the fade under reduced motion),
  one at a time, and says it to a screen reader (`announce`); the accessible label is the name too.
- A long press still explains the number. `js/ride/tile-modes.js` (pure: `modeNameKey`), strings `tile.mm.*`.

### 7.56 The lap page (2.14.0; auto laps from the ride start, 2.13.6)

- Opens with a **long press on the Lap button** or **All laps** under the lap card on the Laps page during the ride,
  and with **All laps** (or a long press on the table) on a ride's Laps card afterwards. One card per lap, newest
  first (the current one marked "Now", live: the numbers follow every second): time, distance, average power,
  cadence, heart rate and speed, and **what started it** — Start (lap 1), Your tap, Auto lap · distance, Auto lap ·
  time, Alert, Workout step, or Not recorded (a ride from before 2.13.6).
- **Change** what started a lap (not lap 1): a tap on it, then a choice; only the label changes.
- **Delete lap** (not lap 1), after a question: it joins the lap before it and the laps after it move up one number.
  Afterwards the saved ride changes (its lap summary is worked out again from the streams with the ride's own
  profile); it needs the ride's streams.
- The auto lap's marks count from the ride start (5, 10, 15 km or 5, 10, 15 min, 2.13.6, also on a workout ride), so
  a tap, a deletion or a changed trigger never moves the laps still to come. During the ride **Race each lap**
  (§2.10.0) is the chip at the top of the page.
- `js/ui/lap-page.js`, `js/ride/lap-edit.js`, RideRecorder `mergeLap()` / `setLapTrigger()`; strings `lapPage.*`.

### 7.57 The laps of one ride (2.14.1)

- Settings › Bike rides › Auto lap stays the rule of every ride. A ride may have its own: **before it**, the Laps line
  in Today's ride on Ride home ("Lap every 5 km", with a "this ride" tag when it is the ride's own); **during it**, the
  line at the top of the lap page (hold Lap) with Change. Both open one sheet: Off · Distance · Time, a stepper (half
  km or mi, 0.5–100; whole minutes, 1–120), the first marks ("Laps start at 2.5, 5, 7.5 km … of the ride"), Done, and
  "Use my setting" when the ride's rule differs.
- Before the ride the rule is settings.ride.lapNext (null, or { km, min }; picking the setting's own rule stores
  null). The recorder freezes it in the ride's config when the ride starts and the app clears it then, so the next
  ride starts from the setting again. During the ride RideRecorder.setAutoLap() changes the ride's config (kept by
  the snapshot); the marks still count from the ride start, so the next lap comes at the next multiple of the new
  value. `js/core/lap-rule.js` (pure), `js/ui/lap-rule-sheet.js`; strings `lapRule.*`.
- **2.14.2 a workout's own laps.** A saved bike workout may keep a rule (Workout.lap { km, min }, kept by
  validateWorkout, the editor draft and a shared link as `lp`): the editor's Laps row under the note ("your setting"
  tag while it has none; the same sheet, titled "Laps of this workout"). The order for a ride: its own rule (Ride home
  or the lap page) › its workout's › the setting. With a workout goal Ride home's line shows the workout's rule with a
  "workout" tag, and the sheet's fallback button reads "Use the workout's laps".

### 7.58 The race as a picture; re-split the laps (2.15.0)

- **The picture.** On the Laps page, the lap race (Race each lap: the last or the fastest lap) is drawn under its
  words, and a ride race (against a past ride) gets its own "Your race" card at the top of the page. Three pictures,
  settings.ride.raceView (default the track), chosen in ⋯ › Race each lap ("Show the race as: Track · Bars · Gap") or
  by a tap on the picture (the next one, kept):
  - **Track**: an athletics track (two straights, two bends), run counter-clockwise from the start line at the left
    end of the home straight; one lap = the raced lap's distance (a ride race: the race distance, else the past
    ride's). Your dot (brand colour, with your part of the lap drawn) and the raced lap's dot (info colour) at the
    same moving time in the lap; in the middle the gap ("120 m ahead", "Level") and your share of the lap.
  - **Bars**: you and the raced lap (or "Past ride"), each with its distance, and the gap.
  - **Gap**: the gap over the lap's moving time (+ ahead, − behind), the scale at least ± 10 m.
  The maths is js/ride/race-view.js (pure); js/ui/race-figure.js draws it; strings `raceFig.*`.
- **Re-split the laps.** During the ride, the lap page (hold Lap) has "Re-split the laps so far" under the laps line
  while the ride has an auto lap: after a question, every lap from the ride start becomes a lap of the ride's rule now
  (RideRecorder.resplitLaps(); taps, alert and step laps are replaced; the lap in progress is what follows the last
  mark): 10 km ridden with 5 km laps, then 2 km chosen, gives five 2 km laps. After the ride, the lap page's
  "Re-split this ride's laps…" opens the laps sheet (Distance or Time only), then asks, then saves
  (lap-edit.js resplitSavedLaps: each lap's summary worked out again with the ride's own profile).

### 7.59 Train, the Bike page and Progress as one page (3.0, ARCHITECTURE §10 D46)

The rider's relayout of 8 Dec 2026: Momentum is no longer a bike app with workouts beside it, so the workouts are the
start page and the bike is one kind of workout among six.

- **Tabs.** Train (`#/workouts`, the start page: a bare or unknown address opens it) · Progress (`#/progress`) ·
  Settings, the same three with or without the bike (§3.5). `#/history` redirects to `#/progress` with its query.
- **Train** (`views/workouts.js` root), top to bottom: the date and the greeting with [+] Create and ⋯; the running
  session's card; the app-wide cards that were Ride home's (`js/ui/hub-cards.js`: what's new, last week's recap and
  the backup reminder of §7.20, the install card of §5.10); Today (Up next, §7.46); the week card (ring, "0 of 200
  min", strength days, the streak, the day strip; a tap opens Progress); **Plans and challenges** — your plans, the
  training plans, this month's challenges (4.0.2: minutes, for everyone; workouts, once there is one) as rows with a bar
  (each opens `#/stats?only=challenges`),
  your challenges with friends, then New plan · New challenge; **Sessions**, each row with its ▶ Start (a session that
  cannot start opens its page, which says why); **Workouts** — Cardio: Bike (its line: connected / connecting / not;
  `#/ride`; hidden without the bike) · Outside (`#/outdoor`); Body: Strength · Stretch · Yoga · Pilates (each "N
  workouts", yours and the ready-made ones) — and "All 88 exercises" (`?section=exercises`, the 2.x catalogue).
- **A kind's page** (`#/workouts?section=strength|stretch|yoga|pilates`): the four kinds as chips (each switches the
  page, replacing the address), Workouts | Exercises · n (`&tab=exercises`), then on Workouts: "What do you have at
  home?" (Strength only, while due), Yours (your workouts of that kind: `exercises.styleOfWorkout`) with New workout,
  Ready-made with Only what I have; on Exercises: the catalogue's search and chips with that kind only. Top bar:
  Back · the kind · ⋯ (My equipment, your own exercises) · + (a new workout).
- **Bike workouts** (`?section=bike`): yours (▶ makes one the next ride, as 1.3), New bike workout, My bike
  workouts, then the 11 ready-made ones.
- **[+] Create**: Plan · Challenge · Session · Workout (strength, stretching, yoga or Pilates: the editor) · Bike
  workout (with the bike) · Exercise (your own). ⋯ keeps Workout options, My equipment, your own exercises, How
  workouts count, Paste a link.
- **The Bike page** (`#/ride` without a ride; Ride home until 2.18): top bar Back · Bike (a demo bike's badge), the
  running session's card, the week card (until 4.0.1, §7.73), the training plan's card and the coach pick (placed as
  before), Today's ride, a "Bike workouts" row ("1 yours · 11 ready-made" → `?section=bike`) and the bike card at the bottom. The
  bike still connects by itself at launch, whatever page is open.
- **Progress** (`views/history.js` on `#/progress`): title Progress, ⋯ backup and restore as before; the chips
  All · Bike (4.0.1: Machines, with the treadmill, rower and cross-trainer sessions) · Outside · Workouts (the kinds the
  history holds, once it holds two; `?type=rides|outdoor|workouts`);
  the top of the 2.x Progress page (the FTP suggestion, the weekly goal, the streaks: `progress.js`
  `mountProgressCards`); **More stats**, links to `#/stats?only=records` (Records and totals), `fitness` (Fitness and
  form: load, minutes per week, power curve, FTP), `heart` (Heart rate), `strength`, `challenges`, `#/badges` and
  `#/year` (Records with a counted record; Fitness and Heart rate with a ride; Strength with a strength workout); then
  the month card and the weeks as §5.5. A stats page has a top bar (Back · its name) and "Nothing to show here yet."
  when none of its cards has anything; `#/stats` alone shows every card of the 2.x page.
- **What's new 3.0**: the card on Train, "New: Train is your start page" with Got it (it only closes the card).

### 7.60 Outdoor workouts and Outside records (3.1, ARCHITECTURE §10 D47)

The rider's wish: outdoor workouts made like bike workouts.

- **The workout.** A sport (walk, run, ride) and 1–60 steps. A step has an effort (recover · easy · steady · fast ·
  sprint, worded by sport: on a run "Walk · Easy run · Steady run · Fast run · Sprint", on a walk "Slow walk … Power
  walk", on a ride "Spin easy … Hard ride"), a time (10 s – 3 h) or a distance (50 m – 50 km), and at most one target:
  a heart-rate zone 1–5, or a pace (walk, run; 2:30–20:00 a km, shown per mile in miles) or a speed (ride, km/h or
  mph). Yours: kv 'library'.outdoor, at most 30 (`js/core/outdoor-workouts.js` validates). Seven ready-made ones:
  Walk–run starter (8 × 1 min run / 2 min walk), Brisk walk intervals, Easy run 30 (zone 2), Run 6 × 1 min, Tempo run
  20 (zone 3), Kilometre repeats (4 × 1 km, distance steps), Ride 3 × 5 min.
- **Choosing one.** The Outside page has a Workout row under the sports ("Just go", or the workout and "34 min · 18
  steps"); a tap opens "Choose a workout": Just go, yours (a pencil edits), New outdoor workout, the ready-made ones (a
  pencil edits a copy). A workout picks its sport; picking another sport drops it. `#/outdoor?w=<id>` (a plan's Start)
  and a session's outdoor part with a workout pick it too.
- **The editor** (a sheet): name, sport (Walk · Run · Ride), the total, then each step as a card — how hard (a
  select), its length (a number, then min or km/mi), its target (No target · Zone 1–5 · Pace or Speed, then m:ss or a
  number) and ↑ ↓ remove; Add step (a copy of the last), Repeat the last two (one more round of intervals); Save
  (a name is needed), Delete (asks).
- **During the run.** The workout clock is every second not paused (standing still counts, a frozen page's seconds
  too): a time step ends when its time has passed, a distance step when its distance is covered (what goes past is
  the next step's). The live screen shows a step panel above the numbers: "Step 3 of 18", the effort, the time or
  distance left, the target with a word in colour and text — On target, Speed up, Ease off (a pace or speed over the
  last 30 s; a zone from the strap's heart rate) — and "Next: Walk · 2 min" (or "Last step"). Each new step is said
  ("Fast run, 1 minute, zone 4"; Voice on), chimed (the lap sound) and buzzed; after 20 s off target, never in a step's
  first 30 s, one word per step ("A bit faster." / "Ease off a little."). After the last step: "Workout done", said
  once; the run goes on until Finish.
- **After.** The record keeps `outdoor.workout` { id, name, steps, log } and is named after the workout; its page has a
  "Workout · <name>" card: "All 18 steps done" or "12 of 18 steps done", then each step (planned words, time,
  distance, pace or speed; the one cut short by Finish in grey).
- **Sessions and plans.** A session's outdoor part may follow a workout (Add part › Outside › Workout: its sport, its
  time rounded up to 5 min). A plan's entry may be an outdoor workout (the "Outside" group of the picker; Up next's
  Start opens the Outside page with it; done when a walk, run or ride outside followed it that day).
- **Outside records** (`#/stats?only=outdoor`, a link on Progress once there is an outdoor record): per sport, the
  longest, the longest time, the best pace (activities of 1 km or more; a ride: the best average speed), the fastest
  kilometre (a mile in miles) and on foot the fastest 5 km (five whole km splits in a row). Demo records never count.
- **Sharing (3.1.1).** The editor of one of yours has Share this workout (a link, kind 'o': a ready-made one by id,
  yours as name, sport and steps; never an id). The link opens "Add this outdoor workout?" — its name, sport, length and
  steps — and Add to my outdoor workouts (a new workout, a unique name, never replacing one; at 30, not added), then
  the Outside page with it. A shared plan or session carries its outdoor workouts in a pool `y` (ready-made by id,
  yours inline) and adds them to the friend's with it.

### 7.61 Planned days, Do it again, ready-made sessions, Activities, the families' colours (3.2, ARCHITECTURE §10 D48)

The five extras the rider took after 3.0's proposal (E2, E6, E7, E8, E12).

- **Planned days (E2).** The week strips (Train's and Today's week card, Progress's goal card) draw a day your
  plans hold something on (`up-next.js` `plannedWeek()`: My plans' items that still stand, paused plans left out) with
  a dashed outline until it is done; today keeps its own ring.
- **Do it again (E7).** On Train after the week card, the last three different things you did (`js/ui/do-again.js`
  `recentPicks()`: newest first, demo never; a strength, stretch, yoga or Pilates workout still there, a session of
  yours (a part's `sid`), a bike workout or a ride, an outdoor workout or a walk, run or ride outside), each a row with
  its icon, "Last: <day>" and ▶: the player, the session, the Bike page with the workout as the next ride, the Outside
  page with the workout or the sport picked. Nothing to show: no section.
- **Ready-made sessions (E6).** Train › Sessions › "Ready-made sessions" (`js/core/ready-sessions.js`, names
  `rs.<id>.name`): Warm-up, ride 45, full stretch · Ride 30, core, stretch · Walk 20 and core · Easy run and yoga (the
  Easy run 30 outdoor workout) · Full body and stretch; those with a bike part hidden without the bike. A sheet: ▶
  starts one at once; + copies it into your sessions and opens its page.
- **Activities (E8).** Settings › General › Activities ("All", "None" or the ones on): Machines (4.0.1, §7.73: the bike
  and the other machines, one switch for both), Outside, Strength, Stretch, Yoga, Pilates, each a switch
  (`settings.activities.<kind>`, true unless off; Bike & heart-rate strap has one for the bike alone). Off: the kind's tile leaves Train (a family with none left loses its heading), its chip a kind's
  page, its chip Add part, and Do it again; Create keeps Workout while one body kind is on. History keeps everything.
  The welcome screen's first point names every kind (4.0.1: "Workouts at home, walks and runs outside, fitness machines").
- **The families' colours (E12).** Cardio (the bike, outside) in the brand's colour, as rides always were; body
  (strength, stretch, yoga, Pilates) in blue (`--fam-cardio`, `--fam-body`, `[data-fam]`): Train's tiles, Do it again,
  a session's parts, History's rows (a ride's bike icon; a workout's kind icon: dumbbell, stretch, yoga, Pilates; an
  outdoor activity's sport) and calendar (a walk, run or ride outside is a disc like a ride; a workout's square is
  blue; the legend reads "Ride or outside" and "Workout").

### 7.62 Your own training plans (3.3, ARCHITECTURE §10 D49)

The rider asked to edit the training plans (Train › Plans › Training plans, §7.26). Ready-made things stay as they are
and you make them yours, as with bike workouts (§7.25) and the ready-made mixed plans (§7.51, which already become a
plan of yours and are left alone here).

- **Where.** The plan sheet lists your training plans first (their name, "4 weeks · 3 rides a week" — `tp.weeks` and
  `tp.perWeek`, so one week or one ride reads right — and "Your own plan." or "Your version of Get started."), then
  the four built-in plans and the ready-made mixed plans, then "+ New training plan" (`tp.new`); none of it without
  the bike. A plan's page (§7.26) gains "Edit this plan" (`tp.edit`) under its weeks; yours also "Delete this plan"
  (asked first: "Delete “{name}”?", "Your rides stay in History."; one you follow stops) and no ⋯ (a link can't carry
  a plan of yours yet). The plan you follow has "Edit this plan" above "Stop the plan", and its finished page under
  its weeks.
- **Edit.** A built-in plan opens as a new copy named "Get started (my version)" (made unique among yours), with the
  note "Your own copy of Get started: the ready-made plan stays as it is."; yours opens as it is. The editor is the
  sheet's view: Back (changes asked about first: "Discard your changes?" · Discard / Keep editing), the title "Edit
  plan" or "New training plan", the name (required: "Give your plan a name."), "6 weeks · 18 rides", then each week —
  its overline "Week 2" with a ⋯ (Duplicate week · Move week up · Move week down · Delete week; a plan keeps one week,
  and has 12 at most) and its rides as numbered rows with ↑ ↓ (the bike workout editor's step rows; a bike workout
  says "Bike workout · 35 min" under its name), then "+ Add ride" (a copy of the week's last ride; 7 rides at most,
  one a day) — and "+ Add week" (a copy of the last week). Save keeps it ("“{name}” saved") and opens its page (the
  plan page when you follow it). Closing the sheet with changes asks the same question; when the app closes it (a
  ride starting) the draft comes back at the next visit. New training plan starts with one week of Easy 20 · Steady
  20 · Easy 20, named "My training plan".
- **A ride.** Tapping a ride opens its sheet ("Week 2 · ride 1"): Ride — Easy · Steady · Workout; for Easy and Steady
  the minutes (− / +, 5 to 120 in fives; over an hour the steady part comes in equal parts of an hour at most, the
  longest step a workout keeps); for Workout a list of your bike workouts, then the library's; "Delete ride" (a week
  keeps one ride: "A week keeps at least one ride: delete the week instead."); Cancel · Done.
- **Following it.** Your plans start as the built-in ones do (first day; as many riding days as the most rides a week
  has), and every rule of §7.26 holds. Plan week w is the 7 days from the first day + 7 (w − 1): its k-th ride falls on
  its k-th riding day, so a week with fewer rides leaves its last riding days free (the built-in plans, whose weeks all
  match the riding days, are unchanged). One of your bike workouts that was deleted rides steady for its minutes.
  Editing the plan you follow keeps its first day and riding days; a ride done or skipped keeps its mark where the ride
  goes (moved, or in a moved week), a ride taken out takes its mark away, new rides have none; the next ride's goal, if
  it is one of the plan's rides, follows it (a free ride if it was taken out). Editing a built-in plan you follow
  makes a copy that takes its place the same way ("Your own copy of Get started takes its place, with the rides
  you've done or skipped.").
- **Sharing (3.3.1).** Links to the built-in plans work as before. A plan of yours has the same ⋯ (Share · QR code):
  its link (kind 'p' without `lib`) carries its name and weeks, each ride as ['e', min] easy, ['s', min] steady,
  ['l', id] a library workout or ['x', i] one of your bike workouts (inline once each in `x`, as a shared bike workout;
  one deleted since travels as a steady ride); never an id. The link opens "Try this plan?" — its name, "4 weeks · 3
  rides a week", every week's rides, "Their own workouts in it are added to yours too." when it has some — and "Add to
  my training plans" (`tp.share.add`; a new plan, a unique name, never replacing one; at 20, or with no room for its
  bike workouts, not added), then its page, where it starts ("“{name}” is in your training plans."). Its finished
  page has "Share what you did" too, and the page of the plan you follow its ⋯ as well (so the plan you ride can be
  shared). 3.3.0 and older apps answer such a link "needs a newer Momentum".

### 7.63 Workouts and sessions: sides, rests, the next exercise, sharing a session (3.4, ARCHITECTURE §10 D50)

The rider's latest circuit and stretches asked for four things: to see that an exercise works two sides and which one
is on, to set the time to change sides, to keep a longer rest without tapping +15 s at every rest, and to see the next
exercise move during a rest, large on a tap. And to share a finished session, as a session to add or as what was done.

- **Which side** (the player's card, §5.16): an each-side exercise says its side under its name, large — a
  `.sp-sidetag` pill "Left side" / "Right side" (`play.side.left`, `play.side.right`) on a set done one side at a time
  (the get-ready and the switch name the side that comes), "Alternate sides" (`play.side.alt`, dashed) on an each-side
  exercise played as one set (the 7-minute circuit's reverse lunge, whose figure alternates). The target line then
  drops its "· Left" / "· Right"; the card's accessible name keeps it. Whether an exercise runs left then right or
  alternates in one set is the editor's Each side switch (§5.15).
- **Switch sides** (Workout options §5.16.10, and Settings › Strength's third row): the pause between the two sides of
  an each-side exercise, `strength.switchSec` 5 · 10 · 15 · 20 s (5 s, the time it always had; `play.switch`,
  `play.switch.help`). During a workout it applies from the next switch; a switch under way takes it at once. The
  pause is the same "Switch sides" countdown screen.
- **Keep a changed rest**: after −15 s or +15 s, under the ring, `.sp-keep`: "Rest 0:25 instead of 0:10 from now on?"
  with **Yes** (`play.keep.ask`, `play.keep.yes`; landscape and the short windows put it in the Fix chip's row). Yes:
  every later rest planned as long as this one was takes its new length — rests of another length stay — and this
  rest's own step too, so a further change asks again; a toast says "Every 0:10 rest is now 0:25."
  (`play.keep.done`). No answer changes nothing: the question goes with the rest. It shows only while a later rest of
  that length is still to come (never in an EMOM's minute). A resumed workout keeps it (the steps travel in the
  snapshot).
- **The next exercise, moving**: the rest's next-up card's 72 px picture moves (one cycle per rep at its tempo; a still
  under Moving pictures: Still or reduced motion). It is a button named "Show {name} larger" (`play.nextZoom`): a
  sheet shows the exercise large and moving (340 px at most), its target under it and "How to do this exercise"; the
  sheet closes itself when the rest ends.
- **Sharing a session** (§7.47, §7.55): a finished session's group in Progress has a Share button at its head's end
  (`i-share`, "Share {name}", `combo.shareAria`), and "Session done" has **Share**. Both open a menu: Share what you
  did — one picture: the session's name, "Done · Tue 8 Dec", "1:22:10 · 3 parts · 807 kcal" and a row per part (its
  name; "1:01:24 · 23.67 km · 169 W", "11:51 · 12 exercises", "42:10 · 3.42 km"), with a link to add the session that
  also carries what was done — and Share this session (`combo.shareThis`, the session's own link of §7.47), both while
  the session is still in your sessions; else the picture alone. A friend's page (§7.55) shows each part with "Done:
  1:01:24 · 23.67 km" under it. The link carries the totals and each part's place, kind, time and distance only: no
  weight, heart rate, place or id of yours. An older Momentum opens it as the session to add.

### 7.64 Train and Create: starting and making (3.5, ARCHITECTURE §10 D51)

The rider asked for a leaner start page — what matters at a glance, no words it does not need — and missed the line
between doing a plan, a session or a workout and making one. 3.5 splits them into two tabs: **Train · Create ·
Progress · Settings** (§3.5).

- **Train** (`#/workouts`) holds what you start; on a usual day it fits one screen:
  - its head is the date (3.0's greeting, its + and its ⋯ went: those are Create's);
  - one notice at a time, a slim line (`.notice`): the backup reminder when it is due (Back up now, Later), else
    what's new ("New: a Create tab for everything you make", `tr.news`: its words open Create, its ✕ closes it, both
    remember it), else Install (Install, ✕). Last week's recap moved to the top of Progress;
  - the week card in numbers: the ring, "2 / 200 min" (`tr.weekGoal`), the strength days ("0/2", a dumbbell) and the
    streak (a flame and its days); no sentence — its accessible name says it whole; a tap opens Progress;
  - Today (§7.46's Up next): on a day with something planned its name, its line and one big **Start**, the page's only
    gradient button; a later day's item is a quiet line ("Tomorrow", its name and line, ›) that opens its plan; no
    "Make a plan" (Create's);
  - **Start** (`tr.start`): a tile a kind you do (Settings › General › Activities), one word under its icon in its
    family's colours — Bike (the Bike page), Outside (`#/outdoor`), Strength, Stretch, Yoga, Pilates (that kind's page,
    to start from). A name never breaks inside a word (3.4's "Renforceme / nt"): it hyphenates;
  - **Your sessions** (`tr.sessions`): a ▶ chip each, a tap starts it;
  - **Do it again** (§7.61): its three as ▶ chips (no "Last: …" line), not on a day with something planned.
- **Create** (`#/create`) holds what you make or change, in the rider's order:
  - its head: the title, **+ New** (`cr.new`: a plan, a challenge, a session, a workout, a bike workout, an outdoor
    workout — `cr.newOutdoor`, 3.1's editor, until now only from the Outside page — an exercise of your own) and ⋯
    (Train's until 3.4: Workout options, My equipment, Your own exercises, How we count, Paste a link);
  - Plans and challenges (3.0's section: your plans, Training plans, this month's challenges, challenges with friends,
    New plan, New challenge); Sessions (a row to each session's page, New session, Ready-made sessions); Workouts (a
    tile a kind you do, to Create's page of that kind); Exercises (Your own exercises with their count, every exercise).
- **A kind's page follows its tab.** From Train (`#/workouts?section=<kind>`): ▶ on every row, yours only once there
  are some, no + and no New workout. From Create (`#/create?section=<kind>`): your workouts open in the editor, + and
  New workout, the ready-made ones as models ("Ready-made, to copy", `cr.models`): a row opens its page (Create stays
  current: `?from=create`), its + (`cr.copyAria`) opens a copy in the editor. The bike's: ▶ only on Train; on Create
  your rows open the bike editor. `#/create?section=outdoor` lists the outdoor workouts: yours (the editor), New
  outdoor workout, the ready-made ones (Edit a copy).
- **The current tab:** a plan of yours, a session and a challenge's page are Create's; a workout's page is Train's,
  Create's when opened from Create.
- **Fixes:** a workout's page no longer shows "false" above Start (since 2.10.1); the get-ready's "Keep this screen on"
  line shows for the first three workouts only while the screen lock holds — when it is refused, its toast (§5.12)
  says it, once.
- **3.5.1 (K1, G1).** The rider took two more proposals:
  - **The Strength page** (both tabs): 2.0's "What do you have at home?" card is one line, "My equipment" with what it
    holds (Settings › Strength's value: "Body weight only", "3 bands · 4 dumbbells"; before an answer "Say what you
    have", `kit.unset`) and a chevron — its sheet on a tap. "Only what I have" is a pill beside the ready-made list's
    title (`aria-pressed`; its lead line read out through `aria-describedby`); the Library and the catalogue keep its row.
  - **Progress:** the goal card's top line ends with a pencil, "Edit goal" (its name); the two streak cards are one line
    of it, a flame and "Streaks: 0 days · 0 weeks" (`pg.streaks`, a long-press explains the streak) — the cards
    themselves, with your bests, moved to Records and totals (`#/stats?only=records`). "More stats" is a grid of icons
    with one word each (`pg.*`: Records, Fitness, Heart, Strength, Outside, Challenges, Badges, Year; each button
    named in full). This week's day bars left the history list (the goal card shows the week; past weeks keep theirs),
    so the calendar comes up into the first screen.
- **3.5.2 (P2, X1).** A timed set counting down says its target and its last time on one line under the countdown
  ("0:30 · last time 0:30", `pl.last`); the card under the exercise's name no longer repeats them (the get-ready, a
  rep set and a set at 0:00 keep their lines). Create › + New › Exercise opens the exercise editor at once (the list of
  your own exercises is Create › Exercises' first row).

### 7.65 − and + on a timed set (3.6, ARCHITECTURE §10 D52)

The rider, holding a plank: why can't I change the time while I'm doing it? A rep set already had its count to fix
before Done (2.10.6); a timed set had only Done early. 3.6 gives the countdown the rest's two buttons, and lets the
rider choose how many seconds they move.

- **A timed set counting down** shows **−15 s** and **+15 s** on each side of its time (`.sp-timer__adj`, 52 px
  circles, named "15 seconds less" and "15 seconds more"). + adds the seconds (up to an hour left); − takes them off,
  and with that much or less left it ends the set as Done early does (the seconds held are logged). The bar and the
  time left follow. Not during the lead-in, and not in an EMOM, whose minute holds the set and its rest.
- **For the next sets?** After a change, when later timed sets of the same exercise are planned as long as this one
  was: "0:45 instead of 0:30 for the next sets?" [Yes] (`pl.workKeep.ask`, the look of §7.63's rest question) under
  the countdown, and again in the rest after the set (the hands are busy during a plank), unless that rest has its own
  question. Yes gives those sets the new length for this workout ("The next sets now last 0:45.", a toast); the saved
  workout keeps its times, and a set already done keeps what it was planned. In landscape and short windows, while the
  question shows, the target's line under the bar steps aside and its words are smaller (844 × 390 fits).
- **− and + buttons** (`strength.adjustSec`, 1–60 s, 15 by default) sets the seconds both the rest's and the timed
  set's buttons move: a row of the Workout options sheet (a − · value · + stepper, saved at each step) and of
  Settings › Strength (§5.7, a stepper sheet). The buttons say it: "−10 s", "+10 s", "10 seconds less".
- **3.6.1.** The resume sheets (a ride's and a workout's) and Bike's "Last ride {day}" write today and yesterday in
  lowercase in every language (`inlineDay` also knows `day.today` and `day.yesterday`), and French and German give the
  day and time in parentheses, « Séance inachevée (aujourd’hui, 11:20) — … », „Unfertiges Workout (heute, 11:20) — …“,
  where they said « du Aujourd’hui » and „vom Heute“. English keeps "from today, 11:20".

### 7.66 Appearance: the accent colour (3.7, ARCHITECTURE §10 D53)

The rider asked for an app customisation section, "specifically to change the accent colour, and more if you see the
need". Settings gets a tenth page, **Appearance** (`set.group.appearance`, `i-palette`), after General, with three rows:

- **Theme**, moved from General, unchanged (Dark · Light · Match phone, §7.23).
- **Accent colour** (`display.accent`, new): six choices, three a line (`.swatches`), each a 40 px disc of its gradient in
  the theme shown over its name: **Sunset** (the default: the app's colours until now), **Ocean**, **Violet**, **Mint**,
  **Lime**, **Graphite**. A tap saves it and recolours the app at once: primary buttons, rings and goal bars, the
  selected tab, selected and on-target states, switches, the focus ring, coloured words, the exercise figures and the
  charts' best marks. The chosen one is ringed in the accent it set, with a check on its disc; each is a button named
  by its name (`aria-pressed`, as a `.seg`'s), the row's title naming the group.
- **Zone colours**, moved from General, unchanged (§7.35).

What keeps its colours: the status colours (ok, warning, danger, info), the zone colours, the streak flame, the app's
icon and splash (3.7.0 kept the share pictures on their dark Sunset too; 3.7.1 has them follow the theme and the
accent, §7.32). General keeps
Language, Units, Full screen and Activities, and its hub line names the units and the language ("Metric · English",
`set.sum.general`); Appearance's names the theme and the accent ("Dark · Sunset", `set.appearance.sum`). The two
activity families keep apart (3.2: cardio in the accent, the body family in the info blue): with Ocean, as blue as
the info colour, the body family takes Violet's.

The accent is painted before the first frame, as the theme: index.html's theme script reads the mirror
`momentum.accent` (`ACCENT_KEY`; missing, unknown or unreadable → none, Sunset) and sets `<html data-accent>`; js/app.js
keeps the attribute and the mirror in step with the setting, charts.js redraws when it changes, and Delete all removes
the mirror. Section 1d of css/app.css swaps the brand tokens of §2.1 and §2.1.1 per accent and per theme; every accent
is held to §2.3 — words on both stops of the gradient ≥ 4.5:1, the solid accent ≥ 3:1 on bg, s-1, s-2 and on its own
soft fill, its coloured words ≥ 4.5:1, both stops ≥ 3:1 on the s-3 ring track, and an on switch's thumb ≥ 3:1 on its
track (a dark thumb on the light tracks of Ocean, Mint, Lime and Graphite in the dark theme).

```css
/* Accent colours (3.7, UX §7.66, ARCHITECTURE §10 D53). <html data-accent> (Settings › Appearance › Accent colour;
   index.html's theme script sets it before the first paint from js/app.js's mirror 'momentum.accent') swaps the brand
   tokens of 1 and 1b: the gradient's two stops, the solid accent and its triplet, the accent's text, its soft fill,
   the wash, the glow, and the words on the gradient. Sunset, the default, is those blocks themselves (no rule of its
   own). Every accent is held to §2.3: words on both stops ≥ 4.5:1, the solid accent ≥ 3:1 on bg / s-1 / s-2 and on its
   own soft fill, its text ≥ 4.5:1 on bg / s-1 / s-2, both stops ≥ 3:1 on the s-3 ring track. */
:root[data-accent="ocean"] {
  --c-brand-a: #38D3F2; --c-brand-b: #4C7DFF; --c-brand: #5B8DFF; --c-brand-rgb: 91 141 255; --c-brand-text: #94B6FF;
  --c-brand-soft: rgb(91 141 255 / .14); --c-on-brand: #04122B;
  --g-accent: linear-gradient(135deg, rgb(56 211 242 / .09), rgb(76 125 255 / .11));
  --e-brand: 0 10px 28px rgb(76 125 255 / .32);
}
:root[data-accent="violet"] {
  --c-brand-a: #D684FF; --c-brand-b: #8061FF; --c-brand: #9D72FF; --c-brand-rgb: 157 114 255; --c-brand-text: #C7A9FF;
  --c-brand-soft: rgb(157 114 255 / .14); --c-on-brand: #170730;
  --g-accent: linear-gradient(135deg, rgb(214 132 255 / .09), rgb(128 97 255 / .11));
  --e-brand: 0 10px 28px rgb(128 97 255 / .32);
}
:root[data-accent="mint"] {
  --c-brand-a: #7DF2C6; --c-brand-b: #20BCD4; --c-brand: #2FD4B8; --c-brand-rgb: 47 212 184; --c-brand-text: #80E8D3;
  --c-brand-soft: rgb(47 212 184 / .14); --c-on-brand: #03201B;
  --g-accent: linear-gradient(135deg, rgb(125 242 198 / .09), rgb(32 188 212 / .11));
  --e-brand: 0 10px 28px rgb(32 188 212 / .32);
}
:root[data-accent="lime"] {
  --c-brand-a: #E6F65A; --c-brand-b: #7FDB3D; --c-brand: #9BE24A; --c-brand-rgb: 155 226 74; --c-brand-text: #C4F08C;
  --c-brand-soft: rgb(155 226 74 / .14); --c-on-brand: #132004;
  --g-accent: linear-gradient(135deg, rgb(230 246 90 / .09), rgb(127 219 61 / .11));
  --e-brand: 0 10px 28px rgb(127 219 61 / .32);
}
:root[data-accent="graphite"] {
  --c-brand-a: #F3F5F9; --c-brand-b: #A8AFBD; --c-brand: #D5DAE3; --c-brand-rgb: 213 218 227; --c-brand-text: #E3E7EE;
  --c-brand-soft: rgb(213 218 227 / .14); --c-on-brand: #0A0C10;
  --g-accent: linear-gradient(135deg, rgb(243 245 249 / .09), rgb(168 175 189 / .11));
  --e-brand: 0 10px 28px rgb(168 175 189 / .32);
}
:root[data-theme="light"][data-accent="ocean"] {
  --c-brand-a: #087A9A; --c-brand-b: #2F5BE8; --c-brand: #2F5BE8; --c-brand-rgb: 47 91 232; --c-brand-text: #1F45C2;
  --c-brand-soft: rgb(47 91 232 / .10); --c-on-brand: #FFFFFF;
  --g-accent: linear-gradient(135deg, rgb(8 122 154 / .08), rgb(47 91 232 / .09));
  --e-brand: 0 8px 24px rgb(47 91 232 / .28);
}
:root[data-theme="light"][data-accent="violet"] {
  --c-brand-a: #A146D6; --c-brand-b: #6B3FE0; --c-brand: #6B3FE0; --c-brand-rgb: 107 63 224; --c-brand-text: #5729C2;
  --c-brand-soft: rgb(107 63 224 / .10); --c-on-brand: #FFFFFF;
  --g-accent: linear-gradient(135deg, rgb(161 70 214 / .08), rgb(107 63 224 / .09));
  --e-brand: 0 8px 24px rgb(107 63 224 / .28);
}
:root[data-theme="light"][data-accent="mint"] {
  --c-brand-a: #0C8064; --c-brand-b: #0B7896; --c-brand: #0B8268; --c-brand-rgb: 11 130 104; --c-brand-text: #076956;
  --c-brand-soft: rgb(11 130 104 / .10); --c-on-brand: #FFFFFF;
  --g-accent: linear-gradient(135deg, rgb(12 128 100 / .08), rgb(11 120 150 / .09));
  --e-brand: 0 8px 24px rgb(11 120 150 / .28);
}
:root[data-theme="light"][data-accent="lime"] {
  --c-brand-a: #527A0A; --c-brand-b: #2F7F1C; --c-brand: #3F7A10; --c-brand-rgb: 63 122 16; --c-brand-text: #356A0D;
  --c-brand-soft: rgb(63 122 16 / .10); --c-on-brand: #FFFFFF;
  --g-accent: linear-gradient(135deg, rgb(82 122 10 / .08), rgb(47 127 28 / .09));
  --e-brand: 0 8px 24px rgb(47 127 28 / .28);
}
:root[data-theme="light"][data-accent="graphite"] {
  --c-brand-a: #4A5263; --c-brand-b: #11141B; --c-brand: #2B303B; --c-brand-rgb: 43 48 59; --c-brand-text: #2B303B;
  --c-brand-soft: rgb(43 48 59 / .10); --c-on-brand: #FFFFFF;
  --g-accent: linear-gradient(135deg, rgb(74 82 99 / .08), rgb(17 20 27 / .09));
  --e-brand: 0 8px 24px rgb(17 20 27 / .28);
}
/* The toast stays dark in the light theme (1b): its action takes the accent's dark text. */
:root[data-theme="light"][data-accent="ocean"] .toast { --c-brand: #5B8DFF; --c-brand-text: #94B6FF;
  --c-brand-soft: rgb(91 141 255 / .14); }
:root[data-theme="light"][data-accent="violet"] .toast { --c-brand: #9D72FF; --c-brand-text: #C7A9FF;
  --c-brand-soft: rgb(157 114 255 / .14); }
:root[data-theme="light"][data-accent="mint"] .toast { --c-brand: #2FD4B8; --c-brand-text: #80E8D3;
  --c-brand-soft: rgb(47 212 184 / .14); }
:root[data-theme="light"][data-accent="lime"] .toast { --c-brand: #9BE24A; --c-brand-text: #C4F08C;
  --c-brand-soft: rgb(155 226 74 / .14); }
:root[data-theme="light"][data-accent="graphite"] .toast { --c-brand: #D5DAE3; --c-brand-text: #E3E7EE;
  --c-brand-soft: rgb(213 218 227 / .14); }
/* Ring arcs: index.html's #g-ring gradient takes the accent's stops in both themes (1b does it for the light Sunset). */
#g-ring > stop:first-child { stop-color: var(--c-brand-a); }
#g-ring > stop:last-child { stop-color: var(--c-brand-b); }
/* An on switch in the dark theme: a dark thumb on the light tracks of Ocean, Mint, Lime, Graphite
   (the light thumb would be under 3:1 there). */
:root[data-accent="ocean"]:not([data-theme="light"]) .switch[aria-checked="true"] .switch__thumb,
:root[data-accent="mint"]:not([data-theme="light"]) .switch[aria-checked="true"] .switch__thumb,
:root[data-accent="lime"]:not([data-theme="light"]) .switch[aria-checked="true"] .switch__thumb,
:root[data-accent="graphite"]:not([data-theme="light"]) .switch[aria-checked="true"] .switch__thumb {
  background: var(--c-bg); }
/* Ocean is as blue as the body family's colour (info): with Ocean the body family takes Violet's, so the two families
   of Train, Create and Progress (cardio in the accent, body apart) stay apart. */
html[data-accent="ocean"] { --fam-body: #C7A9FF; --fam-body-bg: rgb(157 114 255 / .14); }
html[data-theme="light"][data-accent="ocean"] { --fam-body: #5729C2; --fam-body-bg: rgb(107 63 224 / .10); }
/* Settings › Appearance › Accent colour: six choices, three a line — each a 40 px disc of its gradient in the theme
   shown, over its name; the chosen one is ringed in the accent it set, with a check on its disc. */
.swatches { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.swatch { display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0; min-height: var(--tap-min);
  padding: 10px 4px 8px; border-radius: var(--r-3); background: var(--c-surface-2); border: 1.5px solid transparent;
  color: var(--c-text-2); font-size: 13px; font-weight: var(--fw-medium); line-height: 1.25; text-align: center;
  overflow-wrap: anywhere; hyphens: auto; }
.swatch[aria-pressed="true"] { border-color: var(--c-brand); background: var(--c-brand-soft); color: var(--c-text-1);
  font-weight: var(--fw-bold); }
.swatch__dot { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%;
  background: linear-gradient(135deg, var(--sw-a), var(--sw-b)); color: var(--sw-on); }
.swatch__dot .ic { width: 20px; height: 20px; stroke-width: 2.6; visibility: hidden; }
.swatch[aria-pressed="true"] .swatch__dot .ic { visibility: visible; }
.swatch[data-accent="sunset"] { --sw-a: #FF8A4C; --sw-b: #FF2E93; --sw-on: #1A0711; }
.swatch[data-accent="ocean"] { --sw-a: #38D3F2; --sw-b: #4C7DFF; --sw-on: #04122B; }
.swatch[data-accent="violet"] { --sw-a: #D684FF; --sw-b: #8061FF; --sw-on: #170730; }
.swatch[data-accent="mint"] { --sw-a: #7DF2C6; --sw-b: #20BCD4; --sw-on: #03201B; }
.swatch[data-accent="lime"] { --sw-a: #E6F65A; --sw-b: #7FDB3D; --sw-on: #132004; }
.swatch[data-accent="graphite"] { --sw-a: #F3F5F9; --sw-b: #A8AFBD; --sw-on: #0A0C10; }
:root[data-theme="light"] .swatch[data-accent="sunset"] { --sw-a: #D85424; --sw-b: #F0207F; --sw-on: #1A0711; }
:root[data-theme="light"] .swatch[data-accent="ocean"] { --sw-a: #087A9A; --sw-b: #2F5BE8; --sw-on: #FFFFFF; }
:root[data-theme="light"] .swatch[data-accent="violet"] { --sw-a: #A146D6; --sw-b: #6B3FE0; --sw-on: #FFFFFF; }
:root[data-theme="light"] .swatch[data-accent="mint"] { --sw-a: #0C8064; --sw-b: #0B7896; --sw-on: #FFFFFF; }
:root[data-theme="light"] .swatch[data-accent="lime"] { --sw-a: #527A0A; --sw-b: #2F7F1C; --sw-on: #FFFFFF; }
:root[data-theme="light"] .swatch[data-accent="graphite"] { --sw-a: #4A5263; --sw-b: #11141B; --sw-on: #FFFFFF; }
```

### 7.67 Account: sign in, sync, sign out, delete (3.10, ARCHITECTURE §12)

Settings gets an eleventh page, first in the hub: **Account** (`set.group.account`, `i-cloud`). Its hub line is the
signed-in email (a warning while sync keeps failing) or "Not signed in".

- **Signed out**, one row: **Sign in**, "Your activities, workouts, health logs and settings on all your devices." A tap opens the
  sign-in sheet.
- **Signed in**, four rows: the **email** ("Your activities, workouts, health logs and settings sync on every device where you sign
  in."); **Sync**, its state ("Syncing…", "Last synced at 14:05" or "Last synced Mon 7 Dec", "Not synced yet",
  "Offline: it syncs when you're back online.", "Couldn't sync. It tries again soon.", "The cloud isn't answering. It
  tries again soon.", or, signed in with another account than the one this device synced with, "This device holds
  another account's activities, so it doesn't sync with this one. Sign out, then sign in with that account."), and
  after it, when items from the account wait for room here, " · 2 items from your account couldn't be added here: a
  list is full, or Momentum needs an update." (ARCHITECTURE §12.3, held rows) with a text action **Sync now**; **Sign out** ("This device keeps its activities.") behind a
  confirm, "Sign out on this device?"; **Delete account** (danger) behind a danger confirm, "Delete your account?":
  "Your account and everything kept in it (activities, workouts, settings) are deleted from the cloud for good. Each
  device keeps its own copy." Toasts: "Signed out", "Account deleted".

**The sign-in sheet**, "Sign in to sync": the lead ("Your activities, workouts, health logs and settings stay the same on every
device where you sign in. What is on this device is added to your account."), then Google: in Chrome Google's own
"Continue with Google" button (Google draws it: a pill, dark or light with the theme, in the app's language; "Loading
Google sign-in…" until it is there, "Google sign-in didn't load. Check your connection, then open this again." if it
does not), in the Android app our own button with the same words, which opens Android's sign-in sheet (an app from
before 1.2.0 has no such sheet: "To sign in with Google, update the Momentum app."). Below, once codes are on
(ARCHITECTURE §12.2), "or" and a code by email in two steps: **Email** and "Email me a code"; then "We sent a code to
{email}. It can take a minute.", **Code from the email** (six digits sign in by themselves), **Sign in**, "Send a new
code" (again after 30 s) and "Use another email". One error line under them says what went wrong (no connection, too
many tries, a wrong code, no Google account on the phone, the cloud not answering); closing Google's sheet says
nothing. At the bottom, with a shield: "Kept in the EU (Supabase, Frankfurt). Delete your account any time in Settings ›
Account." Signing in closes the sheet with a toast, "Signed in as {email}", and the first sync starts at once: the
account's copy wins for what both have, what only this device has is added (ARCHITECTURE §12.3).

### 7.68 Weight control (D54, ARCHITECTURE §10 D54)

The rider asked for weight control "on both versions, with a real date of birth, height, BMI calculation, weight
tracking and graphs with targets and all about weight control". Progress gets a tile, **Weight** (`wgt.short`, `i-weight`,
always there: a weigh-in needs no ride), that opens **#/weight**, a sub-page of Progress (back button, the Progress tab
current). Weights are kept in kg and waists in cm; every number shows in the rider's units (kg or lb, cm or in, a
height in feet and inches) with the decimal sign of the language.

- **Where you are**: the latest weigh-in, the 7-day average (from two weigh-ins in a week), the pace (kg or lb a week,
  the least-squares line through the last 4 weeks, from a week of weigh-ins and while the last one is under 3 weeks
  old) and BMI, as `.stats4` cells; the day and time of the latest weigh-in; **Add a weigh-in**. Before the first one:
  a lead (`wgt.empty.lead`) and **Add your first weigh-in**.
- **Over time**: Weight · BMI (BMI needs a height) and 30 days · 90 days · 1 year · All (kept while the app runs); the
  graph (§10) draws each weigh-in as a small dot, the 7-day trend (the mean of the weigh-ins of the 7 days up to each
  one, over the whole log) as the accent line, the goal as a dashed line with its value, and the healthy band (BMI
  18.5–24.9 for the height, adults only) in soft green; BMI adds faint lines at 18.5, 25 and 30. Tap or drag: the
  day, the weigh-in and the trend.
- **Goal**: none yet → `wgt.goal.none` and **Set a goal**. Set → the goal weight and how (by a date, or a pace), a bar
  from where it started (the latest weigh-in when it was set, kept while the goal weight stays the same) with the
  share done and what is left, the line of what it asks (`wgt.goal.lineLose` / `lineGain`; the date passed →
  `wgt.goal.late`; there → `wgt.goal.there`), the day the current pace gets there (`wgt.goal.proj`; heading away →
  `wgt.goal.projAway`), and, when the pace asked is faster than about 1 % of the weight a week, a gentle
  `wgt.goal.tooFast` with that safe pace. The goal sheet: the goal weight, By a date (a date from tomorrow) or At a pace
  (0.25 · 0.5 · 0.75 · 1 kg, or 0.5 · 1 · 1.5 · 2 lb a week), the same live line and note, under 18 `wgt.goal.young`;
  Save, Remove the goal.
- **BMI**: the value and its WHO category (from the value rounded to 0.1: under 18.5, 18.5–24.9, 25–29.9, 30–34.9,
  35–39.9, 40 and over), a bar from 15 to 40 with a marker, the healthy weight range for the height, and what BMI can't
  tell (`wgt.bmi.note`; 4.7: once there is a body-fat estimate, what the two say together, `msr.case.*`). Under 18 no category
  (`wgt.bmi.young`): BMI is read on growth charts. No height → **Add your height** (#/settings?open=height). From the latest
  weigh-in, else the profile weight.
- **Measurements** (4.7; until 4.6 a card for the waist): one row to #/measures (§7.79) with the latest waist and the body fat
  (`msr.row.both`), the waist alone, or **Measure your waist**.
- **Energy**: the resting rate (Mifflin–St Jeor; no sex set: the average of the two), with everyday life (Mostly
  sitting × 1.2 · Some walking × 1.375 · On your feet × 1.55, `profile.lifestyle`), the workouts Momentum counted in
  the last 7 days (their own estimates, demo rides left out) spread over the days, and the total a day; with a goal,
  what its pace means a day (7 700 kcal per kg). Needs the date of birth, the height and a weight
  (`wgt.energy.need` → Settings › Profile). 4.0: under 18 only `wgt.energy.young`, no numbers (ARCHITECTURE §10 D60).
- **Log**: every entry, newest first — the weight and/or the waist, the day and time, the change from the weigh-in
  before; the first 10, then **Show all {n}**. A tap opens the entry in the weigh-in sheet.
- **Weigh-in reminder**: the ride reminders' sheet (§7.21) with its own key, title, lead, event and file
  (`goals.weighIn`, 07:30 by default, no plans). 4.2: in the Android app a switch of its own (§7.75).

The **weigh-in sheet**: a day (today at most), a time, the weight (one decimal) and an optional waist; Save adds or
changes it (`wgt.toast.added` / `saved`); an entry being changed has Delete, with Undo in its toast. The latest
weigh-in is the profile weight: calories and W/kg follow the log. A typo past the hard range ("784" kg) is set to the
range's end as the field loses focus; the Save tap that does it only shows it (`valid.high` / `valid.low` under the
field), the next Save keeps it; the goal sheet's weight the same (`rangeGuard()`, 3.13).

**Settings › Profile**: **Weight** opens the weigh-in sheet; **Height** shows feet and inches in imperial ("5 ft 10 in",
typed as 5'10, 5 10 or 70); **Age** becomes **Date of birth** (`set.you.born`): a date field (ages 10–100), its age in
the row's note ("51 years old"). Age is worked out from the date wherever it is used (the max heart rate, the zones,
calories, BMI's adult categories); a profile with only the year (2.x, the first start until 4.8) keeps the year rule and is never given
a made-up day (`wgt.born.yearOnly` says so in the sheet). The **Backup** holds the log; **Restore** merges it by entry
or replaces it, as the rides.

### 7.69 Machines: treadmill, rower, cross-trainer (3.13, ARCHITECTURE §10 D55)

After the bike, the rider wanted machines: a treadmill first, then a rower. **#/machine** is their page
(`views/machine.js`); since 4.0.1 the bike is one of them (§7.73: one tile on Train, a row of machines at the top of both
pages). One machine and one session at a time; the tab bar leaves during a session.

**Start page.** The row of machines (§7.73; until 4.0 three type buttons), the type kept per phone in
`momentum.machineType`. The machine's card: its line — "Not connected. Switch the machine on, then tap Connect.",
"Choose your treadmill in the list…", "Connecting…", "Connected: {name}", or what went wrong in words (Bluetooth off, no
answer, another app holds it, or "{name} doesn't send treadmill data Momentum can read." with what it seems to be: "It
looks like a rower: pick Rower above.", "…an exercise bike: pick Bike above."); once connected, what the
machine says now ("8.0 km/h · 1.5 %", "24 strokes/min · 150 W", "Belt not moving"); **Try the demo** (a demo machine of
the type: no Bluetooth, but it speaks real FTMS bytes, so the whole path is the real one) or **Disconnect**; the
heart-rate strap's row (without a strap, the machine's own heart rate counts). A treadmill adds the **Belt control**
card. The main button reads Connect, Connecting… or Start. A session also starts by itself when the machine starts
moving while the page is open; leaving the page without a session lets the machine go (D13).

**Belt control** (a treadmill): the switch "Control the belt from Momentum", off until the rider switches it on, per
phone (`momentum.machine.belt`). Switching it on asks first: "Let Momentum control the belt?" — stand on the side
rails when the belt starts, keep the safety key clipped on, Stop belt stops it at once. On: **Top speed** − value +
(3–20 km/h by 0.5, 10 at first; mph in imperial) — Momentum never asks the belt for more — and the safety-key line. A
treadmill without FTMS control says so ("This treadmill doesn't take speed commands from apps. Use its own buttons.").
Off, Momentum only reads.

**Live screen** (app.js pins the router here while the session is live): the type, the state chip (Moving · Stopped ·
Paused), the distance big (a rower's in metres) over the moving time. With belt control on, the **belt panel** comes
right under them: Speed − value + (0.5 km/h a tap, never above the top speed: "Top speed reached: 10.0 km/h."), Incline
− value + (0.5 % a tap, when the treadmill takes it), **Start belt** while the belt stands, and **Stop belt** — 72 px
high, as wide as the screen, filled red, one tap (no hold), sent ahead of anything queued, with a buzz; the machine's
own word when it stops ("Belt stopped.", "Safety key pulled: the belt stopped."). Then the tiles of the type: a
treadmill's speed, pace, incline, heart rate, climb, calories and current split; a rower's pace /500 m, stroke rate,
power, heart rate, average pace, strokes and current 500 m; a cross-trainer's step rate, power, speed, heart rate,
resistance, calories and split. **Pause** (with belt control on it pauses, else stops, the belt; Resume never starts it
again) and **Finish** (hold; under a minute, or under 100 m when the machine counts metres, it offers to discard, as outside, and a moving belt is stopped
first). A machine that drops: "Machine not connected. Your time is kept." with Connect; the link also comes back by
itself. Each kilometre or mile is spoken (Voice on) with a buzz; a rower's 500 m buzzes only. The screen stays on
(wake lock); in the Android app the live notification carries the session (§11.5).

**The saved session** (#/ride/<id>, kind `machine`, `views/machine-detail.js`): the type, the day and time, a line
when it was the demo ("Demo session: it doesn't count in your totals."); the numbers of its type — distance, moving
time, then average speed, average pace, max speed, incline avg / max and climb (treadmill), pace /500 m, stroke rate and
strokes (rower) or step rate (cross-trainer), and for all power avg / max, heart rate avg / max, calories, total time;
the splits with the fastest marked (500 m on a rower); the machine's name and "Belt control on · top speed 10.0 km/h";
⋯ Rename and Delete (with Undo). Progress lists it under All and Machines (4.0.1) with its icon and its name ("Morning
treadmill", "Evening row", a typed name wins), the calendar draws it as cardio, and its moving time counts toward the
weekly goal as an outdoor activity's does; a demo session never counts.

### 7.70 Pedalling asks what to start (3.14, ARCHITECTURE §10 D56)

After Thursday's ride the rider found auto-start too quick ("it restarts as soon as I move the pedal") and it started
a plain ride when a bike + circuit + stretching session was planned. With **Start automatically when I pedal** on
(§5.7), on Ride home, the bike connected and no ride running:

The timings below are the defaults of **Ask first**; since 3.14.1 Settings sets them and the other ways (the last bullet).

- **4 s of pedalling asks.** A bottom sheet (no history entry; first focus on the first choice) titled "Start
  recording?" with "Starts by itself in {n} s if you keep pedalling." counting down (role status; "Starting…" at the
  end). Nothing is recorded yet, nothing is lost: the ride, once it starts, begins at the first pedalling second.
- **The choices** — big buttons (72 px, the name 19 px, a line under it), no typing: first and primary, what Momentum
  thinks the rider means — the running session's next part when it is the bike ("Ride 60 min · Part 1 of 3 ·
  Evening"), else today's first plan item when it can start now (a session whose first part is the bike, a bike
  workout, a ride length; "Planned for today"), else **Ride** with the Bike page's goal. Its button fills from the
  left over the 6 s left (`--as-ms`; none under reduced motion). Then **Just a ride** (unless the first is it) and up
  to two other sessions that start with the bike (the one beginning with the Bike page's workout first, then the most
  recent). Then **Not now** (ghost).
- **10 s of pedalling starts the first choice by itself**; a tap starts the one tapped at once. Starting a session
  starts it the way Sessions' Start does (§7.47), its bike part tagged from the first second.
- **Stopping drops the question:** 3 s without pedalling closes it, nothing recorded; so do the bike going, Auto-start
  switched off, and a ride started otherwise (Start ride starts at once and closes it).
- **Not now** (also the scrim, Back, Escape): no recording until the pedals have been still for 10 s, as after a
  ride's end; the Ready card says "Not recording — You chose Not now. Tap Start ride when you want to record."
  (`ready.notNowTitle` / `ready.notNowLine`); Start ride still works.
- The ride screen comes when the ride starts, as before. In the Android app with the screen off nobody answers, so the
  first choice starts after 10 s; the ride then records with the screen off as any ride (§11.5).
- **Settings › Bike rides › Start automatically when I pedal** (3.14.1, §5.7; a switch until then) opens a sheet. Its lead:
  "With the bike connected and nothing recording. Whatever you choose, the ride begins at your first pedalling
  second." Four `.choice` rows, saved at once (`ride.autoStart`, `ride.autoStartMode`):
  - **Ask first** (the default): all of the above.
  - **Ask, and wait for my tap** ('tap'): the same sheet, with no countdown and no fill — "Tap what to record. Nothing
    records until you do." (`auto.subTap`). Nothing starts by itself, so with the screen off nothing records. Stopping
    still drops the question.
  - **Start without asking** ('start'): no sheet; the first choice starts at once.
  - **Off** (`ride.autoStart` false): "Ready when you are"; only Start ride starts.

  Under them, − / + steppers saved as they change:
  - **Pedalling before the question** ("Pedalling before it starts" for Start without asking): 2–30 s, default 4
    (`ride.autoStartSec`).
  - **Time to answer before it starts** (Ask first only): 3–30 s, default 6 (`ride.autoStartWaitSec`).

  The row's line says what is set, e.g. "Asks after 4 s of pedalling, then starts by itself 6 s later."
  (`set.riding.autoStart.line.*`). The Ready card's line follows the choice (`ready.line` / `ready.lineTap` /
  `ready.lineStart`). A question keeps the timing it was asked with. The fields sync with the rest of `ride` (D56).

### 7.71 Add to a session (3.14, ARCHITECTURE §10 D57)

The rider rode a bike workout on its own, then did a circuit and stretches as a session, and wanted the three together.
A finished activity's menus offer it: Progress's row menu (long press, or right click; a session's part rows too) and
the ⋯ of its page (a ride, a workout, an outdoor activity, a machine session).

- **Add to a session…** (an activity on its own) opens the sheet "Add to a session" (sub: the activity's name and
  "21:00 · 1:00:00"): **Sessions within 6 hours** — each a row with `i-workout`, its name and "22:05 · 15:00 · 2
  parts", nearest first, a tap adds the activity and closes the sheet — then **New session with…** ("Pick the
  activities that go with this one."): this activity ticked (`i-check`, "· this one"), then each activity on its own
  within 6 hours with its icon, name, time and length and a switch; the **Session name** (the first chosen activity's
  name until typed in, 40 characters); **Make the session** in the footer, off until another activity is on (at most
  8 parts). Nothing near: "Nothing else within 6 hours of this activity."
- **Take out of the session** (a part of a session) takes it out at once.
- Either way a toast says so — "Added to {name}", "Session made: {name}", "Taken out of {name}" — with **Undo**.
  The parts are numbered by start time; a session left with one part is a plain activity again; the session running
  now is never offered and its parts have neither row. Progress shows the result exactly as a session recorded in one
  go (one card, the parts in order, counted once); a planned session done stays done. It works offline and syncs.

### 7.72 Your screens your way: the ride screen's pages, floating numbers, notifications, the widget (3.15, ARCHITECTURE §10 D58)

The rider asked to choose what the ride screen's pages, the app's widget, the notifications and the floating numbers
show. Every choice is a setting (`display.*`, `goals.remindText`) that syncs with the account like the others; none
changes a ride in progress (they apply when the screen is next drawn).

- **Ride screen** (Settings › Bike rides › Ride screen, the sheet of §5.7.1) opens on its pages: Main page
  ("Automatic" · "Custom"), All numbers, Graph, Laps ("Shown" · "Hidden"), lead `scr.lead`. A ride shows the pages
  that are on, in this order, after the Video page of a ride with a video; with one page the dots go, and the swipe
  hint shows only when All numbers comes next. Each view has a Back to the list; **Reset to automatic** resets the
  view it is on (on the list: everything).
  - **Main page** is the schematic. A tile (never the big number) may show **Nothing** (`scr.tile.none`, sub "The
    tile goes and the others take its room"; `display.layout` holds `'none'`): it takes no place — the other tiles
    of its row share it, a row without any goes, and in landscape the cells close up. An empty tile (nothing left
    for this bike to show) keeps its place, as before. A tile that shows power, heart rate, cadence or speed, or
    their averages, gets **Each ride starts on** above the list: its five modes (2.14.0) as the tile names them;
    `display.tileStart` keeps the ones away from the tile's own. A tap on a tile still changes its mode, for the
    ride (2.14.0 kept it for the next rides too).
  - **All numbers**: Show this page; **Right now** and **This ride** — order lists: a shown number has ↑ and ↓
    ("Move {name} up / down", 48 px each) and its switch; hidden ones follow, dimmed, in their usual order; a group
    with none on goes. **Laps**: the last laps under the numbers, on or off.
  - **Graph**: Show this page; Time shown (Whole ride · Last 10 min: where the graph starts each ride); Under the
    graph (Heart rate · Cadence · Level switches, as the graph names its lines); Time in zones (Automatic · Power ·
    Heart rate · Off).
  - **Laps**: Show this page; This lap's numbers (an order list of Avg power · Avg cadence · Avg heart rate ·
    Distance); Every lap: Lap table, "A row for each lap".
- **Floating numbers** (Settings › Bike rides; `display.float`): **Automatic** (on: time, the ride screen's big
  number, cadence, heart rate and distance, as before) and, off, an order list of Time · Power · Cadence · Heart
  rate · Speed · Distance · Calories · Knob level · Avg power · Avg speed · Avg heart rate, 1 to 6 on ("{n} of up
  to 6"). The window draws one or two numbers big across, three to five as two big over the rest, six as three over
  three. The page draws it, so Chrome (a video's picture-in-picture) and the app (Android's) show the same.
- **Notification numbers** (Settings › General; `display.notify`): an order list of Power · Heart rate · Cadence ·
  Speed · Distance · Calories, up to 4 (default Power · Heart rate · Cadence · Distance, the 3.9 line), above it an
  example made of the chosen numbers ("For example: 180 W · 142 bpm · 85 rpm · 12.40 km"); footer **Reset to
  default**, off at the default. In the app the live notification says the time, then these numbers in this order,
  each when the activity has it (cadence on a ride, power on a ride or on a machine that measures it). An alert's
  notification — Chrome's and the app's (1.4.0: while Momentum is off screen, §7.19) — adds a second line,
  `alert.notifyNow`: "Now 180 W · 142 bpm". None: the time alone, and no second line.
- **Workout reminders** (§5.7.2) gain **Reminder text** (`remind.words`; 60 characters, placeholder "Time to move"):
  the calendar event's title and alarm, and the phone's own reminder. Empty: as before. Typed and closed without
  sending, the words are kept for next time.
- **Home-screen widget** (Settings › General, the Android app 1.4.0 on; `display.widget`): a switch a part, top to
  bottom — This week (minutes against the goal), Strength days ("Strength · 1 of 2 days", once there are strength
  workouts and the goal is on), Streak ("5-day streak"), Up next ("Up next · Thu 17 Dec · Leg day", your plans as
  Train's Up next), Last activity ("Last · Tue 15 Dec · Leg day"), Start ride; one stays on. The widget shows the
  week and Start, then as many lines as its height fits; a line whose time is over goes (the streak after the day it
  would break, Up next after its day, strength days after their week) until the app draws it again — dates in full,
  so they stay true. Android offers the widget's setup when it is placed and on a long press: it opens this sheet.

### 7.73 The first start, and the bike as one of the Machines (4.0.1, ARCHITECTURE §10 D63)

The rider, on 4.0: the app began with a bike, its scope is bigger now, so "Try a demo ride" has no place at the first
start, and Bike and Machines should be one category.

- **The first start** (§5.9; since 4.9 the setup, §7.81) is about the whole day: what the app holds, units, weight, age, the weekly
  goal, then Today. Nothing about a bike is asked; a bike, a treadmill or a strap is connected where it is used. Progress without a
  record says "Go to Train" and no longer offers a demo ride either. The demos stay on the machines' own pages.
- **One category, Machines** (`js/ui/machine-tabs.js`). Train's START has one **Machines** tile, the first, where it had
  Bike and Machines; Today's All features likewise. It opens the machine shown last on this phone
  (`localStorage` `momentum.machine`; its icon is on the tile), the bike at first. The bike's page (`#/ride`) and the
  other machines' (`#/machine`) share their title, "Machines", and under it a row: **Bike · Treadmill · Rower ·
  Cross-trainer** (the sub-tabs of Nutrition and Body). A tap switches at once; the new page takes the old one's place
  in the history, so Back leaves Machines however often the rider switched. The machine shown is marked
  (`aria-current="page"`); tapping it again goes to the top. The tab bar stays, Train marked, and leaves during a
  session as on a ride. While a session waits for its bike part the row is not shown: there is nothing to switch to.
- **The Bike page has no week card any more** (§5.1.4), so the bike card starts higher.
- **Settings › General › Activities** has one switch, Machines, for `activities.bike` and `activities.machines`.
  Settings › Bike & heart-rate strap › "I use an exercise bike" still switches the bike alone: the row then holds the
  three others. Whoever had switched only Machines off before keeps the bike alone: the tile, the title and Progress's
  chip say "Bike", and there is no row. Create keeps its Bike tile (bike workouts are the bike's).
- **Progress** has one chip for them, Machines: the rides and the machine sessions, which were under Workouts. The
  address keeps `?type=rides`. The month card, the week headers and Monday's recap add up the kilometres of everything
  listed (`rideTotals().distanceAll`), not the rides' alone, and the line counts what it adds up: "4 activities".

### 7.74 The app reminds you itself, reads barcodes and takes photos (4.1, app 1.5.0, ARCHITECTURE §10 D64)

4.0 left three things to the app's next version. Everything here needs the Android app 1.5.0; an older app works as it did.

- **Reminders on this phone.** In the app the Reminders sheets of Water and Vitamins begin with a switch, **Remind me on
  this phone** (`remind.here`). Fasting's settings have two under Reminders: **When a fast reaches its goal** and **When the
  next fast starts**. The lead says what it does (`*.remind.lead.app`).
  - On, the phone reminds with Momentum closed, and the calendar's buttons go: one way at a time. The row on the page says
    "On this phone" (Vitamins, Fasting) or the times (Water). Other times, another list or a longer fast need no Save: the
    reminder moves with them.
  - Vitamins with nothing in the list: the switch waits, off.
  - Android asks once whether Momentum may notify, at the first tap on a switch, never by itself. Refused, the switch stays
    on and `remind.here.blocked` says where to allow it.
  - While Android does not let the app ring to the minute: `trk.remind.late`, with **Send them on time**, which opens
    Android's page for it. Allowed, both go.
- **The notification** pops up with one line: "Time for a glass of water", "Time for your vitamins", "You can eat again
  (16:8)", "The fast starts (16:8)". Never the name of what you take: a lock screen is read by others. A tap opens Water,
  Vitamins, the sheet that ends the fast or the one that starts it, and a ride that is recording goes on. Once it has come,
  each kind has its own switch in Android's settings: Water · Vitamins · When a fast reaches its goal · When the next fast
  starts. A new one takes the place of the last of its kind.
- **Every reminder speaks the app's language**, the workouts' one too: after a change of language the app, starting again in
  it, sends them anew.
- **Quiet when there is nothing to do**: water until tomorrow once the day's goal is reached (a workout afterwards raises the
  goal, so it can ring again); a time of the vitamins when nothing is open at it; the next start while a fast still runs.
- **Chrome** cannot remind with Momentum closed: its sheets keep the calendar, and `trk.remind.calendar` says what the app
  can do. The app offers the calendar too, while the switch is off.
- **Scan a barcode** (Food's barcode button). In the app the sheet opens Google's scanner at once, over everything. A
  barcode read there goes on as a typed one does. Back, and the sheet is there with **Scan the barcode** to try again and
  the number's field. While the phone still fetches the scanner (once): `food.scan.loading`; when it does not work:
  `food.scan.noCamera`. Small print under it, in the app only: `food.scan.google`.
- **A photo for the AI**: in the app the two buttons of Chrome on a phone, one that opens the camera and a small one for
  the photos that are there already. Back from the camera without a photo keeps the one before.
- Settings › Delete all data stops this phone's reminders as well.

### 7.75 The app reminds of the weigh-in and the height (4.2, ARCHITECTURE §10 D65)

In the Android app from 1.5.0 the two reminders that still went to a calendar get §7.74's switch, **Remind me on this phone**.

- **Weigh-in reminder** (the Weight page): the days, the time, then the switch; it waits, off, until a day is chosen. The
  lead is `wgt.remind.lead.app`. On, the calendar's buttons and notes go, and other days or another time count at once. The
  last day taken away, the reminder goes when the sheet closes. The row says "This phone reminds you on the days you choose."
  and the days with the time, or "Off". It stays quiet for the rest of a day with a weigh-in.
- **Remind me every 3 months** (the Height page): the first day, the time, then the switch, with `height.remind.lead.app`. On,
  the row says when the next one comes: "On this phone: Fri 12 Mar 2027, 09:00"; the sheet opened again shows that day. When
  everyone who is growing was measured in the month before, that time is passed over.
- **The notification**: "Time to weigh in" opens the Weight page, "Time to measure the height again" the Height page. No name.
  In Android's settings they are called Weight and Height.
- **Chrome**, and the app before 1.5.0: the sheets as they were, with `trk.remind.calendar` in place of the general note. The
  app offers the calendar too, while the switch is off.

### 7.76 Water, food and height in Health Connect (4.3, ARCHITECTURE §10 D66)

In the Android app only: Settings › General › Health Connect.

- **The switch names what it shares**, in this order: rides and workouts, weight, height, water, food (`health.part.*`). Off,
  "Share with your other health apps: …" with everything this app can send (before 1.6.0 without water and food). On,
  "Shared with Health Connect: …" with what Android allows now.
- **Also share: water, food** is a row under it with a plus, for what is still missing while the switch is on: after the
  update to app 1.6.0, or when a part was not allowed at first. A tap opens Android's question. Everything allowed: the row goes.
- **Not allowed**: the sub-line turns to the warning colour, "Not allowed yet. If no screen opened, search for Health Connect in
  Android’s settings and allow it for Momentum there." (after two refusals Android opens no screen any more), on this row or,
  when nothing was allowed, on the switch. Allowed there meanwhile, the rows are right when Momentum is back in front.
- **The Height page** says under its privacy note that your own heights also go to Health Connect and nobody else's do, while
  that is so and your own are shown.
- **A height from another app** comes in without a word, like a weigh-in from a scale, and stands in the list: when Momentum
  knows none, or a newer one while the rider grows. Deleted here, it does not come back.
- **Chrome** shows nothing of this.

### 7.77 Film it (4.4, ARCHITECTURE §10 D67)

A new exercise from a video of the rider doing it. It starts in the sheet of your own exercise (§5.15): Create › New ›
Exercise, the picker's Your own exercise, or the list Your own exercises.

- **Film it** is the form's first row, with a camera. Without it the form works as before.
- **The filming sheet** opens over the form (§3.8), so Back returns to it with everything that was typed. It says what the app
  does, five tips (alone and whole in the picture; the phone stands still at about hip height, 2 to 4 metres away; side on; 4
  to 6 reps, or a pose held for 10 seconds; light) and what happens to the video: looked at on this device only, not kept,
  sent nowhere.
  Where the camera opens it adds that the video may stay in the phone's gallery, and with an AI key what the AI would get.
  On a device that has not got it yet it says that the first video also loads the part that follows the body: 25 MB, once.
- **Film now** opens the phone's camera (Chrome on a phone, the Android app from 1.7.0 on), **Choose a video** the videos that
  are there already. A computer and an older app have the second one only.
- **While it is read** the video runs in the sheet without sound, the body that was found drawn over it in the accent colour,
  with a bar, the step in words and Stop. Stop goes back to the help. The first time, the bar fills for the 25 MB before
  that; what has come when the rider stops it, or the connection ends, is kept for the next try.
- **When it gives no exercise** the sheet says why and what to do next (`film.no.*`: nobody seen, two people, too dark, too
  short, feet or head out of the picture, too far away, no clear rep, a movement the figure cannot do, a video that does not
  open, no connection for the first load, a device that cannot follow a body), and that Looks like still works by hand. The
  tips and both buttons stay below it.
- **When it does**, the form is back with the moving figure on top (pause on it), how many reps were found and how long each
  takes, or that it is a pose one holds, and which exercise it looks like. Under that: the figure copies what the camera saw,
  and the app cannot tell whether a movement is done well or is safe. **Film again** and **Remove the figure** (Looks like is
  back then). In an exercise that was saved already a new film changes the figure, its pace and each side; what was filled in
  before stays, and the line says that instead of what it looks like (4.5.1).
- **Name** then starts as that exercise's with a number ("Push-up 2"; the app has the plain one), or as the movement ("Squat")
  when it is not the same. A tap on it marks it, so typing takes its place; a name the rider typed stays.
- **The form then** has Movement (chips) in place of Looks like, and **Pace**: There, Hold, Back, in halves of a second, tenths
  below one; the figure follows at once. Equipment says that the app cannot see what one holds. Areas change the parts in
  colour. What the rider had chosen or typed stays as it was; nothing is stored before Save.
- **Every exercise of one's own** now also has its usual sets, reps or seconds, and rest (until 4.3 always 3 × 10 and 60 s).
- **The figure copies what the eye sees** (4.5): straight arms stay straight, also while they point at the phone and look short,
  and where the arms cross the one that goes over in the video goes over in the figure. When they take turns, the figure
  does one rep with the right arm over and the next one with the left arm over.
- **Name and tips from AI**, a button under the figure, only with a key, for adults, and when nobody else was seen in the
  video (docs/health/coach.md). 4.5: the rider chooses what goes. Its sheet asks **Which pictures should be sent?** and shows
  up to nine pictures of one rep in their order (of a hold up to three), in rows of three (a body that lies: of two), the face
  under a grey disc. The ones that show the movement best, up to three, of a hold one, have a tick and a coloured frame; a tap
  adds a picture or leaves it out, and the line below counts them. With none chosen it says so and Send waits. **Your
  instructions (optional)** is a field for up to 300 characters, with an example. Then the lines that go along, word for word,
  what does not go, and the cost. **Send to Claude** sends it; while it is on its way nothing can be changed, and Stop calls
  it off. Pictures and words stay for another try as long as the form is open. The answer fills in the page, all but what the
  rider changed on it themself, the line on top says so, and the film's own measures stay. In an exercise that was saved
  already it takes the place of the saved name, movement, equipment, areas, sets and tips; the sheet says so before
  anything is sent, and only Save stores it (4.5.1; until then it changed nothing there).
- **From then on** the exercise moves in the player and stands still in lists and pictures like one of the catalogue's, also in
  workouts, links, backups and past sessions. Filmed again, it changes everywhere at once. With figures set to still, or
  reduced motion, it stands still in the form too.

### 7.78 Search (4.6, ARCHITECTURE §10 D69)

One search for everything the app has: its pages, its exercises and the rider's own, every setting, and the workouts,
sessions, plans and challenges.

- **The magnifier** (`i-search`, `find.title`) is in the head of every page, left of the gear, or first of the buttons
  of a page with a way back. On a computer "/" and Ctrl+K do the same. Not there: while something runs, in the player,
  in a workout that is not saved yet, on the page right after an activity, on the welcome pages.
- **The sheet** is as high on a phone as a sheet gets (88 %, or all the room above the keyboard) and keeps that height
  while one types; on a computer it is as wide as every sheet (560 px). On top a back arrow and the field, which has the
  keyboard at once; they stay while the rest scrolls. Back, Escape and the arrow return to the page as it was.
- **Before a letter is typed**: one line on what can be found, three words to try (an exercise, a page, a setting), then
  Last opened (up to five, with Clear). With a mouse the keys stand below.
- **Results** come with each letter, in groups under small headings: Pages · Exercises · Settings · Workouts and plans,
  the one with the best result first. The first group shows five, the others three, then "Show all (n)". A row is 60 px:
  icon or still figure, name, where it lives ("Settings › General") or what it trains. What the rider made comes first
  among its like: "arm" finds their "Arm circles" before all that trains the arms. A screen reader hears the number once
  the typing rests.
- **A tap** opens the thing itself: the page, the sheet (the ready-made sessions, the race, the scenic video, a tracker's
  goal), or the setting in the middle of its page, marked for 2.6 seconds and with the focus. An exercise opens over the
  results: Back returns to them, "Add to a workout…" works from there.
- **A ride that starts by itself has the screen**, as does every other page that is opened meanwhile (a tapped reminder):
  the search closes, and with it what was opened from it.
- **Forgiving**: accents, capitals, parts of words, their order, plurals, small words, words written together, one wrong
  letter, the words of the other two languages, and a number nothing knows ("plank 60 seconds" finds the plank).
- **Switched off** (Settings › General › Activities): the page is still found, its line says "Off. Switch it on in
  Activities." and the tap leads there. A setting that waits for another one says which. Nothing found: one sentence,
  and a tip.
- **Keyboard**: Enter opens the first result (on a phone it closes the keyboard), the arrow keys walk through the
  results and back to the field, "/" and Ctrl+K return to it.
- **Settings** has the same field under its title (`find.settings`). What is typed finds the settings of every page,
  each with the page it is on, in the place of the pages; "Search all of Momentum" takes the words along. Back from a
  setting brings the words and the results back.
- **Exercises**: the field (`exc.search`) stands under the head of Train, Create, each kind's page and the catalogue,
  and on top of the picker. While something is typed the page makes room for rows: figure, name, "Band · 3 × 12", Yours.
  Chips that are set stay and count, the others and Only what I have wait until the field is empty; every kind is looked
  through, the page's own first. Below the rows: "Search all of Momentum".
- **The heads on a phone**: + New in the head of Create is the plus alone (its name stays for screen readers). Under 380 px
  the buttons of a head stand side by side and a title keeps its share of the width (6.8 % of it, in Create 5.8 %), so that
  "Aujourd’hui", "Einstellungen" and "Erstellen" stay whole down to 285 px. Diagnostics' Copy report stands in two lines.

### 7.79 Body measurements and body fat (4.7, ARCHITECTURE §10 D70)

The rider wanted to measure chest, waist and arm, for a truer fat level and BMI. The Body tab gets a page between Weight and
Height: **Measurements** (`#/measures`, `i-tape`). The equation, the limits and their sources: docs/health/measures.md. From top
to bottom:

- **Body fat** (`msr.fat.title`), the big card: "about **24 %**" and the day it was measured; its word as on the BMI card (Low,
  Healthy range, Raised, High); the bar with the limits for the rider's sex; "Fat about 18 kg, everything else about 60 kg."
  (whole numbers that add up to the weight); "Give or take 3 points."; and, from two estimates at least 14 days apart within
  90 days, "Since 3 Nov: fat −1.9 kg, everything else +0.3 kg." With Low, one plain line about a doctor. When the weight is
  an old one or the profile's, a line says which; then, and while both estimates share one weigh-in, there is no "Since".
  **Where this comes from** opens the numbers that went in, the study, what "give or take" means, and that chest, arm and
  thigh do not move the number.
  - No waist yet: one sentence and **Measure your waist**.
  - Something else is missing: "For the estimate, Momentum still needs:" and a row for each thing, which leads there: the sex
    (Settings › Profile), the date of birth, the height, a weigh-in (their sheets).
  - Numbers that do not fit together: a sentence with the three to check.
  - Under 18: `msr.fat.young` and the date-of-birth button (`of18`), no number. The waist's card then has the button to measure.
- **BMI and body fat**: one of four sentences (`msr.case.*`), with both numbers: a high BMI where muscle may be the reason, a
  healthy BMI that cannot see raised body fat, both healthy, both above. They state what is so and ask for nothing. No card where
  none of them fits.
- **Waist**: the card of §7.68 as it was: the value, the risk's word, the ratio to the height, how to measure.
- **Your measurements**: the graph, then a row for body fat and for every place ever measured, with its latest value and what
  changed in 90 days, or the day when there is nothing to compare. A tap on a row shows it in the graph, which comes back into
  sight; the row is marked. 90 days · 1 year · All; until one is picked, the shortest with two values. Body fat has the healthy
  range in soft green. Before anything was measured twice there is no graph and the rows are no buttons.
- **Log**: every measuring, newest first, ten and then **Show all {n}**: the day and time, then each value. A tap changes it. A
  waist typed with a weigh-in says so and opens the weigh-in.
- A note on how to measure (`msr.note`).

**The sheet "Measure"** (+ at the top, on Today's tile, or `#/measures?add=1`): Waist, Chest and Upper arm, and every place of the
last time; the others under **More places**. One value is enough (`msr.nothing`). The last value stands pale in each field. At
the top, for the field in use: its name and where the tape goes, beside a small person drawn like the exercise figures with the
tape in this page's colour. This stays in sight while the fields scroll (on a low screen it scrolls along) and is always as high
as the longest of the seven, so nothing moves under the finger. Enter goes to the next field. The day and time as everywhere,
Undo instead of a question. Centimetres or inches with one decimal, and a typo past the limits is set to the limit and shown
first. On this page a value never leaves its unit at the end of a line.

**Elsewhere**: the Weight page has one row to it and the sentence on its BMI card (§7.68). Today has a tile after Weight, from the
first measuring on: "≈ 24 %", else the latest waist. What I send to the coach has the waist and the body fat in the weight's
part. Chrome and the Android app are the same.

### 7.81 The setup: goals, week and reminders in one go (4.9, ARCHITECTURE §10 D72)

The rider asked that a new user is asked for everything their goals need, and that "after the first screens, all the goals and
settings" are ready. What each answer is for, the rules and their sources: docs/health/setup.md. Words: §9.73.

**The frame** (`.setup`, over everything, `--z-onb`). At the top a back arrow, the progress bar and ✕; in the middle one question
with its title and a short lead; at the bottom one button. At most 600 px wide and centred; on a low, wide screen the button
stands beside the question.

- The button says **Skip** until there is an answer and **Next** from then on. Choosing "female" or "male" goes on by itself. A
  question with values filled in (the goal weight, the day) has Next at once. An own choice can be taken back with a second tap.
- Something typed wrong keeps the screen and shows its line at the field: the date, the height, the weight.
- The bar counts the questions of this person ("Step 4 of 13" for a screen reader); the first screen is not counted.
- **Back**, by the arrow, the phone or the browser, goes one question back with the answer still there. A sheet on top closes first.
- Enter goes to the next empty field, else on. Each screen gives the focus to its title.
- Choices are rows. The activities stand two a row from 400 px on, with the tick in the corner, so that no name is cut when it is
  chosen. Where a row has no room beside its words (large text), "Main goal" goes under them; the seven days then take two lines.
- The answers are kept after every tap. Closing the app in the middle: the next start shows the same question.
- ✕ at the first start opens **Stop here?**: **Make my plan now** (straight to the last screen with what is known) and **Go on
  later** (Today, with a card to go on). In the app already in use ✕ just closes.

**The first screen.** The app's icon, "Welcome to Momentum", what it is in one line, three points (about 3 minutes, what is ready
afterwards, no account). **Start** · **I already use Momentum** · **Look around first**. The second opens a sheet with **Sign in**
(not where accounts are off) and **Open a backup file**; then "Getting your data" and Today, and nothing is asked. An account
without a setup of its own goes on with the questions. After 15 seconds one may start here already.

**The questions**, in this order, those without a place in somebody's plan left out:

1. **When were you born?** Day, month and year with the number pad. Under it the age; under 18 a friendly line: moving,
   drinking, sleeping and growing, no diets.
2. **Are you female or male?** Why it is asked, and that it can be left out.
3. **How tall are you, and how much do you weigh?** Metric · Imperial, then both fields.
4. **What do you want?** Lose weight, build muscle, stay in shape, start again, more endurance, just move more, more flexible, gain
   weight, each with a short second line. The first one tapped is marked "Main goal", the others "Also". Losing and gaining exclude
   each other. Under 18 without those two.
5. **Anything to take care of?** Heart or blood pressure, pregnant or breastfeeding, diabetes medicine, an eating disorder, a recent
   operation, pain, or none. Where it hurts comes as soon as "pain" is on. With one of the first five a box says what changes and to
   ask a doctor first. A line says what is kept (only that the plan is gentle) and that nobody gets it.
6. **Your goal weight.** − and + in half kilos or pounds inside the healthy range, a few safe paces, and the day they lead to: "You
   reach 78 kg around 8 Feb 2027." **No goal weight** goes on without. At the end of the healthy range there is no goal, and a line
   says why.
7. **Your training so far.** How often lately; how well strength training is known; after a break, how long it was.
8. **When do you want to train?** Seven days and the minutes; **Choose for me** fills in days; "3 days a week, 90 minutes in all."
9. **What do you like?** Strength, walking, running, cycling outdoors, exercise bike, stretching, yoga, Pilates; then what there is
   at home, the same equipment as in My equipment. Running is missing, with a line, where the plan has none.
10. **Your day.** How much one moves on a normal day; work or school with its hours, or shifts; bedtime and getting up, with the length of
    the night against what is advised for the age.
11. **Eating.** The way of eating (vegan: a line about vitamin B12); fasting No · 12 · 14 · 16 hours. With a plan chosen, the
    safety notes of the Fasting page. Not offered to who should ask a doctor first.
12. **Vitamins and blood results.** What is in the list already, then common ones as chips and the part of the day. Blood results:
    **Add a result** opens the sheet below.

**Your plan.** Under a line or two that matter (ask your doctor; no age given, with a button), one card each, with a symbol, its
value large, one line why, a switch and **Change**:

- **Weekly goal**: the minutes and the strength days this week counts.
- **Your training week**: "3 workouts, about 85 min in all" and the days with workout and minutes; a tap shows its exercises. Change makes each day a
  choice, and leads to days and likes. Adults with an AI key: **Ask the AI for a week**; without one a quiet line.
- **Goal weight**: "78 kg by 8 Feb 2027".
- **Calories and protein**: "1,900 kcal a day", protein, carbs and fat, and what was taken off. Off: the day is only added up.
- **Water**: "2.3 L a day". Off: no tile on Today.
- **Fasting** · **Vitamins** · **Blood results**.
- **Reminders**: training, vitamins, weigh-in, water, each with its time and its own switch. What is off already stays off.

A switch that is off leaves its card pale and its lines readable. **Change** opens − and + in the card ("Take the app's number"
comes back to the worked-out one) or leads to the question, whose button then says **Back to my plan**. The button under the page
is **Start with this plan**, at a later time **Save**. Then Today, with a short message; only where something is left to do a sheet "Your
plan is ready.": the reminders for the phone's calendar as one file, Momentum on the home screen, or that Android has notifications
off.

**Set up my goals** (Settings › Goals, first row; the search; a card on Today, once, with ✕). The same questions with the rider's
values in them. On "Your plan" each card then says **now → new** or "Stays as it is"; an own weekly goal, own plans and a goal
weight are kept until their switch is on. **Straight to my plan** for who did it before. What somebody takes care of starts empty,
and a line says so.

**Under 18** (D60): questions 6, 11 and 12 are left out, body weight and bands only, no AI, no card about weight, calories, fasting or
vitamins, words of their own in the leads.

**Blood results** (Vitamins page, under the list; `#/supplements?open=labs`). A row for each result, newest first, six and then **Show
all**: "Vitamin D: 30 ng/mL", the day, and in plain words "Inside", "Below" or "Above your laboratory's range (20–50)", without a colour
of its own. A tap changes it. With a value outside: "Talk with a doctor about values outside the range." The sheet asks which value
(vitamin D, vitamin B12, ferritin, folate, or one with a name typed in), the number and its unit, the range on the report and the
day. Without a range it says "No range given" and nothing more. Ferritin adds that iron is only for who a doctor advised it. Nothing of
this under 18; without an age the place asks for the date of birth.

**Elsewhere.** The goal sheet of Food has a third choice, **No goal**. A goal weight that was dropped in the setup is dropped on the
Weight page too. Chrome and the Android app are the same; only the reminders differ (§11.6).

## 8. Feedback events

Sounds: Web Audio sine tones, gain 0.15, 10 ms attack, 120 ms release unless stated, following the media volume.
Haptics: `navigator.vibrate` — only to confirm a touch (a phone in a holder damps vibration; never the only signal),
plus the interval alert's own vibration, which the rider chooses (§7.19). 3.15: Android counts a page's vibration as
touch feedback, so a phone with that off drops all of it (the rider's Pixel did, alerts and workout cues included). In
the Android app (1.4.0) the buzzes of cues, alerts and events are therefore the app's own, which follow the phone's
notification vibration instead; a tap's buzz (a tapped Connect's, a manual Pause's or Resume's included) stays the
page's and follows touch feedback (`tapBuzz`), as in Chrome.
Voice: `speechSynthesis` in the page language, rate 1.0, **off by default**; queued utterances older than 5 s are
dropped; a new utterance never interrupts a lap or goal message. All three are unlocked inside the first Connect /
Start ride / Demo / Get started tap (resume the `AudioContext`, speak an empty utterance). Nothing plays while the
page is hidden. 1.5: a scenic video's own sound (off unless the rider turns it on) drops to 30 % while the voice
speaks (§7.34).

| Event | Sound (default on) | Haptic (default on) | Voice (default off) | Visual | Rate limit |
|---|---|---|---|---|---|
| Bike connected | 523 → 784 Hz | 10 ms (when from a tap) | "Bike connected." | toast | — |
| Ride started (auto or tap) | 660 → 880 Hz, 120 ms each | — | "Ride started." | live view | once per ride |
| Auto-paused (only when the sheet appears, i.e. 10 s after `pausedAt`; short stops are silent) | 880 → 660 Hz | — | "Paused." | banner → sheet | — |
| Manual pause | 660 Hz | 10 ms | "Paused." | sheet | — |
| Resumed (after a manual pause or a pause that reached the sheet; resuming from the short-stop banner is silent) | 660 → 880 Hz | — (10 ms when tapped) | "Resumed." | — | — |
| Pedalling while manually paused | soft 440 Hz, 80 ms | — | — | nudge row | once per pause |
| Lap | 880 Hz | 20-40-20 ms when tapped | "Lap 3. 10 minutes. About 172 watts." | lap toast 6 s | Lap debounce 2 s |
| Halfway (goal) | 2 × 990 Hz | — | "Halfway. 15 minutes to go." | cue toast | once per ride |
| Final stretch (5 min / 1 km or 1 mi / 10 % kcal left; when this point comes at or before halfway — time goals ≤ 10 min, distance goals ≤ 2 km or 2 mi — the Halfway cue is dropped and only this one plays) | 2 × 990 Hz | — | "5 minutes left. Finish strong." | cue toast | once per ride |
| Goal complete | C-E-G chord, 400 ms | — | "Goal complete. 30 minutes done." | ring ✓ + cue toast | once per ride |
| Weekly goal reached | C-E-G chord | — | "That's your weekly goal. 150 minutes." | cue toast | once per week |
| Target zone: drifted above / below (state change after 10 s) | 2 × 520 Hz, 80 ms | — | "Ease off a little." / "Push a little." | chip | ≥ 60 s between drift cues |
| Live personal best (1, 5, 20, 60 min) | 1320 + 1760 Hz chime | — | "New 5-minute best. About 231 watts." | cue toast | 1 / min, once per window per ride |
| Bike disconnected | 3 × 330 Hz | — | "Bike disconnected. Reconnecting." | sheet | — |
| Bike reconnected (not when Momentum takes back a bike it let go of, §7.18: that is silent) | 990 Hz | — | "Bike reconnected." | toast | — |
| Heart-rate strap lost / back | 440 Hz / — | — | "Heart-rate strap lost." / — | toast | once per minute |
| Locked screen touched | — | 30 ms | — | toast | toast once / 3 s |
| Hold to finish: start · complete | — · — | 10 ms · 40 ms | — | fill → "Saving…" | — |
| Ride saved (after the save succeeded; also for the "Still riding?" finish and the 60-min auto-finish) | 523 → 659 → 784 Hz | — | "Ride saved. 32 minutes." | summary | — |
| Plan ride done (1.3, §7.26: the saved ride completed the training plan's ride; the plan's last ride) | — | — | — | toast `plan.toast.done` / `plan.toast.finished` | once per ride |
| Periodic update (every 1 km / 5 min / lap) | — | — | "20 minutes. 10.4 kilometres. About 172 watts. Heart rate 141." | — | per setting |
| Interval alert (1.1, §7.19: every n min of ride time / every n km or mi; its own switches, also when Sounds, Spoken updates or Vibration are off) | `alert`: 1175 → 1568 → 1175 → 1568 Hz, 50–70 ms each, gain 0.12 | 180-90-180 ms | "20 minutes. 6.4 kilometres. Heart rate 132." (Voice switch, default off) | `.alert-banner` 6 s + edge flash; while hidden: the phone notification (if on) | each boundary once; time and distance within 3 s → one alert |
| Workout step starts (1.3, §7.24; the first, at the ride start, only speaks) | `step` (js/ui/workout-audio.js): 660 → 990 Hz, 90 + 150 ms | 40-60-40 ms | "Work, 2 minutes. Knob 12. 60 to 70 RPM." (high priority) | the workout panel; `#sr-live` | every step, once |
| Workout countdown (the last 3 s of a step) | `count`: 880 Hz, 60 ms, at 3, 2 and 1 s left | — | — | the panel's countdown | once per second |
| Workout done | `done`: 523 → 659 → 784 → 1047 Hz | 80-60-80 ms | "Workout done." | cue toast `wo.cue.done`; the panel; `#sr-live` | once per ride |
| Pedalling beat (1.3, its own switch, default off) | `beat`: a 1320 Hz triangle tick of about 40 ms, one per pedal revolution at the middle of the step's cadence range | — | — | the panel's switch | while riding a step with a cadence target |
| Floating numbers opened (1.5, §7.33; closing them is silent) | — | — | — | toast `float.on`; the floating window | — |
| Floating window didn't open (1.5, §7.33) | — | — | — | error toast `float.failed` | — |
| Level changed (stepper / picker) | — | 10 ms | — | value | — |
| Long-press explain opened | — | 10 ms | — | sheet | — |
| Error toast / failed action | 220 Hz, 200 ms | — | — | toast | once / 10 s |
| Race: you take / lose the lead (1.4, §7.28) | — | — | "You're ahead of your past self." / "Your past self is ahead." (Spoken updates) | the race chip; `#sr-live` | the first once a side leads; not in the first minute; ≥ 60 s apart; none after the race's end |
| Race: the end — the ghost stopped first, or you reached the line (1.4, §7.28) | — | — | — | cue toast "Your past self stopped here · 0.07 km ahead" / "You 18:20 · best 18:42"; `#sr-live` | once per ride |
| Scenic video problem (1.5, §7.34: offline, YouTube not loading, a video that can't play) | — | — | — | the Video page's message; `#sr-live` `video.srError` | once per problem |

Rules: coach cues (halfway, final stretch, drift, live PR, weekly goal) are not fired in the first **60 s** of a ride
and are at least **60 s** apart from each other (lap, goal-complete and connection events are exempt). Any one event
type plays at most once per **30 s** except Lap, the hold and interval alerts (§7.19: they follow the rider's
interval). A halfway, final-stretch or weekly-goal cue that is blocked by the spacing waits until it is allowed (at
most 60 s, then it is dropped); a blocked drift or live-PR cue is dropped at once (it would be stale). Zone-change announcements do not exist in v1. Voice numbers use "about" for
estimated values and the user's units ("miles", "kilometres"). The workout's cues (1.3, §7.24) follow its steps: they
are not coach cues, have no spacing or quiet minute, and play nothing when processed more than 2.5 s late; their tones
come from the workout's own audio context (js/ui/workout-audio.js) and follow Sounds, their voice Spoken updates, their
vibration Vibration.

---

## 9. Copy deck

All strings live in `js/ui/strings.js` as `{ key: 'text' }` (English, sentence case; CSS uppercases labels).
Placeholders are `{name}`; numbers inside strings are pre-formatted by `js/core/format.js`. Units follow the
setting (km ↔ mi, km/h ↔ mph, kg ↔ lb): a string written with "km" uses "mi" in imperial (format.js supplies the
unit word). A `·` is a middle dot with spaces; `—` an em dash with spaces; `–` an en dash for ranges without spaces
("150–179 W").
- **Plurals:** a string whose count placeholder is `{n}` may have a `.one` variant (listed as "`.one`: …"); `t(key,
  params)` uses `key + '.one'` when `params.n === 1` and that key exists. Every count in the app goes through `{n}`.
- **No icon glyphs in strings** (no ♥ ✓ ⏸ ▲ ↑): views add `i-…` icons beside the text. Typographic characters
  (· — – › → ≈ ≥) are fine.

### 9.1 App, navigation, generic

| Key | Text |
|---|---|
| `app.name` / `app.tagline` | Momentum / Keep the wheel turning. |
| `app.promise` | Workouts with live guidance · Food, water, fasting, vitamins, weight and height · Free, and it works offline. |
| `tab.ride` / `tab.workouts` / `tab.history` / `tab.progress` / `tab.settings` | Ride / Workouts / History / Progress / Settings |
| `common.done` / `common.cancel` / `common.close` / `common.back` / `common.save` / `common.undo` | Done / Cancel / Close / Back / Save / Undo |
| `common.gotIt` / `common.later` / `common.notNow` / `common.tryAgain` / `common.change` / `common.edit` | Got it / Later / Not now / Try again / Change / Edit |
| `common.on` / `common.off` / `common.notSet` / `common.dash` | On / Off / Not set / -- |
| `common.est` | est. |
| `unit.w` `unit.wkg` `unit.rpm` `unit.bpm` `unit.km` `unit.mi` `unit.kmh` `unit.mph` `unit.kcal` `unit.kj` `unit.kg` `unit.lb` `unit.min` | W · W/kg · rpm · bpm · km · mi · km/h · mph · kcal · kJ · kg · lb · min |
| `unit.days` (`.one`) / `unit.weeks` (`.one`) / `unit.rides` (`.one`) | {n} days (1 day) / {n} weeks (1 week) / {n} rides (1 ride) |

### 9.2 Ride home

| Key | Text |
|---|---|
| `home.greet.morning` / `.afternoon` / `.evening` / `.night` | Good morning / Good afternoon / Good evening / Hello |
| `home.greet.withName` | {greeting}, {name} |
| `week.title` | This week |
| `week.toGo` | {n} min to go |
| `week.perDay` (`.one`) | {n} days left · about {perDay} min a day (`.one`: Last day of the week) |
| `week.done` | Goal done — {value} of {goal} min |
| `week.doneSub` (`.one`) | {n} days left this week (`.one`: Last day of the week) |
| `week.ringCentre` | of {goal} min |
| `week.compact` | {value} of {goal} min this week |
| `streak.days` | {n}-day streak |
| `streak.makeIt` | Ride or work out today to make it {n} |
| `streak.tomorrow` | Back tomorrow to make it {n} |
| `streak.start` | Ride today to start a streak |
| `streak.startBoth` | Ride or work out today to start a streak |
| `streak.fresh` | New week, fresh ring. |
| `recap.title` / `recap.close` | Last week · {range} / Close last week's recap |
| `recap.goalMet` / `recap.goal` | Weekly goal met · {value} of {goal} min / {value} of {goal} min |
| `recap.totals` | {totals} · avg {bpm} bpm |
| `recap.coach.more` / `.less` | {time} more than the week before. Keep it rolling. / {time} less than the week before. Rest counts too. |
| `recap.coach.same` / `.first` | About the same as the week before. Steady does it. / Your first week with Momentum. Good start. |
| `today.title` / `today.change` | Today's ride / Change |
| `goal.free` / `goal.freeSub` | Free ride / Ride as long as you like — the ring shows your week. |
| `goal.time` / `goal.timeSub` | {n} minutes / Pauses don't count. |
| `goal.distance` / `goal.distanceSub` | {n} km / About {m} min at 80 rpm |
| `goal.distanceSubPlain` / `goal.distanceSubVirtual` | Counted from your bike's distance / Counted from your virtual speed (est.) |
| `goal.kcal` / `goal.kcalSub` | {n} kcal / Counted from your estimated power |
| `goal.zone` / `goal.zoneSub` | {n} min · Zone {z} {name} / {descriptor} · {low}–{high} W · {recipe} |
| `goal.chip.free` / `.zone` / `.custom` | Free ride / Zone… / Custom… |
| `goalSheet.title` / `.titlePaused` | Ride goal / Change goal |
| `goalSheet.tab.free` / `.time` / `.distance` / `.kcal` / `.zone` | Free / Time / Distance / Calories / Zone |
| `goalSheet.freeText` | Ride as long as you like. The ring shows your weekly goal. |
| `goalSheet.howLong` | How long? |
| `goalSheet.noFtp` | Target zones need your FTP — the power you could hold for about an hour. |
| `goalSheet.noFtpHint` | Not sure? Ride with 20 solid minutes and we'll suggest one. |
| `goalSheet.setFtp` | Set FTP |
| `goalSheet.noPower` | This bike doesn't give us power, so target zones aren't available. |
| `goalSheet.use` | Use this goal |
| `recipe` | {low}–{high} rpm at level {level} |
| `bike.yourBike` / `bike.notYet` | Your bike / Not connected yet |
| `bike.lastRide` / `bike.noRides` | Last ride {day} / No rides yet |
| `pill.notConnected` / `.connecting` / `.connected` / `.asleep` / `.reconnecting` | Not connected / Connecting… / Connected / Asleep / Reconnecting |
| `bike.find` / `bike.connect` / `bike.reconnect` / `bike.chooseOther` | Find my bike / Connect bike / Reconnect / Choose another bike |
| `bike.chooseHint` | In the list, choose ‘{name}’. |
| `bike.hrStrap` / `bike.hrStrapOn` / `bike.demo` / `bike.disconnect` | HR strap / {bpm} · Strap (after an `i-heart` icon) / Demo ride / Disconnect |
| `bike.tip` | Tip: pedal a few strokes to wake the console first. |
| `bike.notListed` | Bike not listed? |
| `bike.releasedIdle` | Momentum let go of the bike after {min} minutes without use, so another phone or computer can connect. |
| `connect.step.choose` / `.chooseFirst` | Choose ‘{name}’ in the list / Choose your bike in the list |
| `connect.step.connecting` / `.reading` / `.reconnecting` | Connecting… / Reading what your bike can share / Reconnecting to ‘{name}’… |
| `connect.ok` | Connected — start pedalling |
| `err.cancelled` | No bike selected. Not in the list? Pedal or press M to wake it, then try again. |
| `err.permission` | Chrome can't use Bluetooth. Allow Nearby devices in Android Settings › Apps › Chrome › Permissions, and Bluetooth for this site in Chrome › Settings › Site settings. |
| `err.permissionLegacy` (code `permission-location`) | Chrome needs Location permission, with Location turned on. |
| `err.permissionFix` | How to fix |
| `err.btOff` | Bluetooth is off. Turn it on, then tap Connect bike. |
| `err.gatt` | Couldn't connect. Wake the bike (pedal or press M) and make sure no other phone, computer or app is connected to it — it talks to one at a time. Check that Bluetooth is on, then try again. |
| `err.timeout` | The bike didn't answer. It talks to one device at a time: disconnect it on any other phone, computer or app. Check that Bluetooth is on, wake the bike, then try again. |
| `err.noService` | This device doesn't share ride data Momentum understands. Is it the right bike? |
| `err.diagnostics` | Diagnostics |
| `ready.title` / `ready.line` | Ready — start pedalling / Momentum asks what to record, then starts on its own. (3.14) |
| `ready.manualTitle` / `ready.manualLine` | Ready when you are / Tap Start ride to begin. |
| `ready.cooldownTitle` / `ready.cooldownLine` | Cooling down? / This isn't recorded. Tap Start ride to begin a new ride. |
| `ready.noDataTitle` / `ready.noDataLine` | Connected, but no ride data yet / Pedal a few strokes. |
| `ready.noData30` | Still no data. If you're pedalling, open Diagnostics. |
| `ready.start` | Start ride |
| `level.row` / `level.rowSub` / `level.rowControl` | Knob level / Match the knob on your bike / Starting resistance |
| `level.coach` | Set this to your knob position — it makes the power estimate right. |
| `asleep.title` / `asleep.line` | Bike asleep / Pedal or press M on the console — we'll reconnect on our own. |
| `lost.title` / `lost.line` | Connection lost / Reconnecting… attempt {n}. |
| `asleep.next` / `asleep.reconnectNow` | Next try in {s} s / Reconnect now |
| `unsup.title` / `unsup.body` | Bluetooth bikes need Chrome on Android / This browser can't talk to your bike. Open Momentum in Chrome on your Android phone. Your rides and settings stay here either way. |
| `unsup.ios` | iPhone browsers don't support Web Bluetooth. |
| `unsup.httpsTitle` / `unsup.httpsBody` | This page needs a secure address / Bluetooth only works on https:// pages. Open the https address of Momentum. |
| `unsup.noAdapterTitle` / `unsup.noAdapterBody` | No Bluetooth on this computer / Turn Bluetooth on, or use Chrome on an Android phone. |
| `unsup.openChrome` / `unsup.copy` / `unsup.copied` / `unsup.demo` | Open in Chrome / Copy link / Link copied / Try the demo ride |
| `help.title` | Bike not listed? |
| `help.1` | Wake the console: pedal or press M. It sleeps after 4 minutes. |
| `help.2` | Close FitShow, Kinomap, Zwift or MyWhoosh, and disconnect Momentum on any other phone or computer — your bike talks to one device at a time. |
| `help.3` | Move the phone closer to the bike. |
| `help.4` | Won't connect or still missing? In Android Settings › Bluetooth, if the bike is listed under paired devices, tap the gear next to it and choose Forget (or Unpair) — Momentum doesn't need pairing. Then try again. |
| `help.5` | Check that Chrome has the Nearby devices permission (Android Settings › Apps › Chrome › Permissions) and that Bluetooth is allowed for this site (Chrome › Settings › Site settings). |
| `help.showAll` / `help.diag` | Show all devices / Open diagnostics |
| `strap.title` | Heart-rate strap |
| `strap.body` | A chest strap is steadier than the hand grips. Wet the strap, put it on, then tap Connect strap. |
| `strap.connect` / `strap.hint` | Connect strap / Strap not listed? Touch both electrodes to wake it. |
| `strap.connected` | {name} · {bpm} bpm · Connected (an `i-heart` icon precedes the bpm) |
| `strap.disconnect` / `strap.forget` | Disconnect / Forget |
| `strap.grips` | Hand grips: your bike reads heart rate only while you hold both grips. |

### 9.3 Live ride

| Key | Text |
|---|---|
| `rhead.left` / `rhead.toGoKm` / `rhead.toGoKcal` | {time} left / {value} km to go / {value} kcal to go |
| `rhead.withGoal` | {left} · {goal} ("6:19 left · 30 min", "2.4 km to go · 10 km", "6:19 left · Tempo") |
| `rhead.free` | Free ride · {value} of {goal} min this week |
| `rhead.demoPrefix` | Demo · |
| `rhead.paused` / `rhead.pausedFree` | Paused · {left} / Paused (the view adds the `i-pause` icon) |
| `rhead.over` | +{amount} · {goal} done |
| `rhead.landSub` / `rhead.landWeek` | {pct}% · {left} / {pct}% · week |
| `chip.bike` / `chip.hr` / `chip.more` / `chip.lock` (a11y names) | Bike: {status} / Heart rate: {status} / Ride menu / Screen locked — hold to unlock |
| `banner.short` | Paused · pedal to carry on |
| `banner.noData` | No data from the bike — pedal or press M to wake it. |
| `rc.lap` / `rc.pause` / `rc.resume` | Lap / Pause / Resume |
| `hero.power` / `hero.hr` / `hero.cadence` / `hero.speed` / `hero.time` / `hero.distance` | Power / Heart rate / Cadence / Speed / Time / Distance |
| `hero.ctxPower` / `hero.ctxPowerNoFtp` | avg {avg} · {pct}% FTP / avg {avg} |
| `hero.ctxHr` / `hero.ctxOther` | avg {avg} · {pct}% max / avg {avg} |
| `hero.paused` | Paused |
| `tile.cadence` / `tile.level` / `tile.resistance` / `tile.bpm` / `tile.km` / `tile.mi` / `tile.kcal` / `tile.speed` / `tile.avgPower` | Cadence / Level / Resistance / BPM / KM / MI / KCAL / Speed / Avg power |
| `tile.time` / `tile.avgSpeed` / `tile.avgBpm` | Time / Avg speed / Avg BPM |
| `tile.avg` | avg {n} |
| `tile.hrMeasuring` / `tile.hrGrips` / `tile.hrGripsNone` / `tile.hrStrap` / `tile.hrNone` | Measuring… / Hold the grips / No reading from the grips — try a strap / Reconnecting strap… / No heart rate |
| `tile.hrMax` / `tile.kj` | {n}% max / {n} kJ |
| `zone.full` | Zone {n} · {name} — {descriptor} |
| `zone.short` | Z{n} {name} |
| `zone.watts` / `zone.wattsTop` / `zone.wattsBottom` | {low}–{high} W / ≥ {low} W / < {limit} W (Z1; limit = ⌈0.55 × FTP⌉) |
| `zone.bpm` / `zone.bpmTop` / `zone.bpmBottom` | {low}–{high} bpm / ≥ {low} bpm / < {limit} bpm |
| `target.in` / `target.above` / `target.below` | On target · {time} / Ease off · {n} W over / Push · {n} W to go |
| `target.level` / `target.turn` | target {n} / turn to {n} |
| `page.main` / `page.numbers` / `page.graph` / `page.laps` | Main / All numbers / Graph / Laps |
| `swipeHint` | Swipe for all numbers → |
| `nums.now` / `nums.ride` / `nums.laps` | Right now / This ride / Laps |
| `nums.nowMeta` / `nums.rideMeta` | {time} · Lap {n} / Elapsed {time} incl. pauses |
| `nums.lapsAuto` / `nums.lapsManual` | Auto lap every {every} / Tap Lap to split your ride |
| `nums.after` | after {time} |
| `nums.zonePower` / `nums.zoneHr` | Power zone / Heart-rate zone |
| `nums.thisLap` / `nums.lastLap` | This lap / Last lap |
| `nums.kcalFrom.power` / `.hr` / `.bike` | from power / from heart rate / from bike |
| `label.<key>` (All numbers `.nstat` labels; the key is the §6 `data-metric`) | `power` Power 3 s · `power30s` Power 30 s · `wkg` W/kg · `pctFtp` % of FTP · `cadence` Cadence · `speed` Speed · `heartRate` Heart rate · `hrPctMax` % of max HR · `level` Knob level (controllable bike: Resistance) · `movingTime` Moving time · `elapsed` Elapsed · `paused` Paused · `distance` Distance · `avgSpeed` Avg speed · `maxSpeed` Max speed · `avgPower` Avg power · `maxPower` Max power · `np` Weighted · NP · `if` Intensity · IF · `tss` Training load · TSS · `vi` Variability · VI · `kj` Work · `kcal` Calories · `avgCadence` Avg cadence · `maxCadence` Max cadence · `revolutions` Revolutions · `avgHr` Avg heart rate · `maxHr` Max heart rate · `avgLevel` Avg level · `best60` Best 1 min · `best300` Best 5 min · `best1200` Best 20 min · `onTarget` On target · `timeInZones` Time in zones |
| `nums.zoneLine` | {label} — Zone {n} · {name} — {descriptor} |
| `graph.whole` / `graph.last10` / `graph.lane.hr` / `.cadence` / `.level` / `graph.empty` | Whole ride / Last 10 min / Heart rate / Cadence / Level / The graph fills in as you ride. |
| `graph.zones` / `graph.zonesPower` / `graph.zonesHr` | Time in zones / Power / Heart rate |
| `laps.card` / `laps.started` / `laps.autoNote` / `laps.manualNote` | Lap {n} / started at {time} / Auto lap: every {every} · change in Settings › Bike rides / Tap Lap to split your ride. |
| `laps.col` | # · Time · km · W · rpm · bpm |
| `lock.toast` | Locked — hold the lock for 1 second |
| `lock.dialogTitle` / `lock.unlock` / `lock.keep` | Unlock the screen? / Unlock / Keep locked |
| `menu.title` / `menu.lock` / `menu.goal` / `menu.strap` / `menu.sounds` / `menu.voice` / `menu.fullscreen` / `menu.diag` / `menu.discard` | Ride / Lock screen / Change goal / Heart-rate strap / Sounds / Spoken updates / Full screen / Help & diagnostics / Discard ride |
| `float.menu` | Floating numbers (experimental) |
| `float.sub` / `float.stop` / `float.na` | Your numbers in a small window over a video / Stop floating numbers / This browser can't show a floating window. |
| `float.on` / `float.failed` | Floating numbers on. Switch to your video — they stay on top. / The floating window didn't open. Try again — your ride is safe. |
| `conn.status` / `conn.connected` / `conn.reconnecting` | Status / Connected / Reconnecting (attempt {n}) |
| `conn.lastData` / `conn.lastDataValue` / `conn.battery` / `conn.batteryValue` | Last data / {s} s ago / Battery / {n} % |
| `conn.power` / `conn.powerEst` / `conn.powerBike` | Power / estimated from cadence × knob level / from the bike |
| `demo.title` / `demo.cadence` / `demo.grips` / `demo.stop` / `demo.drop` / `demo.leave` | Demo bike / Cadence / Hold the grips / Stop pedalling / Drop the connection / Leave demo |
| `knob.title` / `knob.titleControl` / `knob.now` / `knob.lead` | Knob level / Resistance / now {n} / Turn the knob on your bike, then tap the same number. |
| `knob.note` | Your bike doesn't measure power. Momentum estimates it from your cadence and this level — great for comparing your own rides. |
| `knob.set` / `knob.noChange` | Level {n} / The bike didn't change resistance. |
| `back.title` / `back.body` / `back.keep` / `back.pause` | Ride in progress / Pause first, then hold Finish to end it. / Keep riding / Pause ride |
| `back.pausedToast` | Your ride is paused. Hold Finish to end it. |
| `explain.makeBig` | Make this the big number |
| `explain.how` | How it's worked out |

#### 9.3.1 Race your past self (1.4, §7.28)
Ride home (chip, line, sheet), the live chip, the summary / detail result and the detail menu. Distances are
pre-formatted in the rider's unit ("0.12 km", "10 mi"); times are m:ss ("21:40"); `{day}` is "Wed 18 Nov" (DATE_LOCALE).

| Key | Text |
|---|---|
| `race.chip` | Race… |
| `race.home.best` / `race.home.ride` | Race: your best over {distance} · {time} / Race: your ride of {day} · {distance} |
| `race.title` / `race.lead` | Race your past self / Pick an earlier ride, or your best over a distance, and see live whether you're ahead or behind. |
| `race.none` / `race.best` / `race.rides` | No race / Your best over a distance / An earlier ride |
| `race.bestSub` / `race.finding` | Best {time} · {day} / Finding your best… |
| `race.rideTitle` / `race.rideSub` | {day}, {clock} / {distance} · {time} |
| `race.empty` | Ride once, then race your past self here. Demo rides don't count. |
| `race.ahead` / `race.behind` / `race.level` | {distance} ahead / {distance} behind / Side by side |
| `race.stopped` / `race.done` | Your past self stopped here / You {you} · best {best} |
| `race.toastStopped` | Your past self stopped here · {gap} |
| `race.result.won` / `.lost` / `.ahead` / `.level` | You beat your past self by {gap} / {gap} behind your past self / {gap} ahead of your past self / Level with your past self |
| `race.result.best` / `race.result.ride` | Your best over {distance} · you {you} · best {best} / Your ride of {day} · {distance} · {time} |
| `race.this` / `race.set` | Race this ride / Your next ride races this one. |
| `sr.race` | Race: {text} |

### 9.4 Paused, finish, resume, discard

| Key | Text |
|---|---|
| `pause.auto.title` / `.line` | Auto-paused / Start pedalling to resume |
| `pause.manual.title` / `.line` | Paused / Tap Resume when you're ready |
| `pause.lost.title` / `.line` | Bike disconnected / Reconnecting… attempt {n} · next try in {s} s |
| `pause.asleep.title` / `.line` | Bike asleep / Pedal or press M on the console — we'll reconnect on our own. |
| `pause.failing.title` / `.line` | Still can't reach the bike / Check that Bluetooth is on. Pedal or press M to wake the bike, then tap Reconnect. |
| `pause.noDevice.title` / `.line` | Connect your bike to continue / Pedal or press M to wake it, then tap Connect bike. |
| `pause.btOff.title` / `.line` | Bluetooth is off / Turn Bluetooth on — we'll reconnect on our own. |
| `pause.auto.noData` | No data from the bike — pedal or press M to wake it. (same text as `banner.noData`) |
| `pause.safe` | Your ride is safe — {time} recorded. |
| `pause.timerCaption` | Paused |
| `pause.sofar.time` / `.distance` / `.kcal` / `.avgPower` / `.avgCadence` / `.avgHr` / `.avgLevel` / `.onTarget` / `.toGo` / `.avgSpeed` | Time / Distance / Calories / Avg power / Avg cadence / Avg HR / Avg level / On target / To go / Avg speed |
| `pause.goalbar` | {goal} · {value} / {target} |
| `pause.level` | Knob level |
| `pause.nudge` | You're pedalling — tap Resume to record. |
| `pause.still` / `pause.keep` / `pause.finishSave` | Still riding? / Keep paused / Finish and save |
| `pause.hint` | Your bike sleeps after 4 minutes without pedalling — pedal or press M to wake it. |
| `pause.resume` / `pause.reconnect` / `pause.connect` | Resume / Reconnect now / Connect bike |
| `hold.label` / `hold.holding` / `hold.early` / `hold.saving` / `hold.reduced` | Hold to finish / Keep holding to finish… / Hold a little longer to finish / Saving… / Hold · {pct} % |
| `finish.title` / `finish.body` | Finish this ride? / {time} · {distance} will be saved. Tip: press and hold to finish straight away. |
| `finish.keep` / `finish.save` | Keep riding / Finish and save |
| `short.title` / `short.discard` / `short.save` | That was a short one ({time}). Save it anyway? / Discard / Save |
| `saveErr.title` / `saveErr.body` / `saveErr.export` / `saveErr.retry` | We couldn't save this ride / Your phone's storage is full. Free some space, then try again. The ride is safe until then. / Export as file / Try again |
| `resume.link` | Ended too soon? **Resume ride** · {countdown} |
| `resume.toast` | Ride resumed — tap Resume when you're ready. |
| `discard.title` / `discard.body` / `discard.keep` / `discard.ok` / `discard.toast` | Discard this ride? / {time} of riding will be deleted. / Keep ride / Discard / Ride discarded |
| `autoFinish.banner` / `autoFinish.short` | Saved after 60 minutes paused. / Short ride discarded after 60 minutes paused. |
| `persist.toast` | Rides are stored on this phone. Back them up in Settings › Backup & data. |

### 9.5 Cues and toasts

| Key | Toast text | Voice text |
|---|---|---|
| `cue.start` | Ride started | Ride started. |
| `cue.pause` / `cue.resume` | — | Paused. / Resumed. |
| `cue.lap` | Lap {n} · {time} · {watts} W ({delta}) · {rpm} rpm · {bpm} bpm | Lap {n}. {minutes}. About {watts} watts. |
| `cue.half` | Halfway — {left} to go | Halfway. {left} to go. |
| `cue.lastTime` / `cue.lastKm` / `cue.lastKcal` | 5 minutes left. Finish strong. / {n} km to go. / {n} kcal to go. | same without "Finish strong." for km / kcal |
| `cue.goal` | Goal complete! Keep going or stop when you're ready. | Goal complete. {goal} done. |
| `cue.week` | That's your weekly goal — {goal} minutes! | That's your weekly goal. {goal} minutes. |
| `cue.above` / `cue.below` | Ease off — aim for {low}–{high} W | Ease off a little. / Push a little. |
| `cue.pr` | New {window} best — {watts} W est. | New {window} best. About {watts} watts. |
| `cue.bikeLost` / `cue.bikeBack` | — (sheet) / Bike reconnected | Bike disconnected. Reconnecting. / Bike reconnected. |
| `cue.strapLost` / `cue.strapBack` | Heart-rate strap lost — reconnecting / Heart-rate strap back | Heart-rate strap lost. / — |
| `cue.periodic` | — | {minutes}. {distance}. About {watts} watts. Heart rate {bpm}. |
| `cue.saved` | — | Ride saved. {minutes}. |
| `toast.gap` | No data for {gap} while the screen was off. | — |
| `toast.wake` | Screen may turn off. Increase the screen timeout in Android settings. | — |
| `toast.level` | Level {n} | — |
| `toast.connected` | Connected — start pedalling | Bike connected. |
| `alert.time` (`.one`) | {n} minutes (`.one`: 1 minute) — interval alert headline, §7.19 | {minutes}. {distance}. Heart rate {bpm}. |
| `alert.distance` | {n} km (the boundary, one decimal at most) | {distance}. {minutes}. Heart rate {bpm}. |
| `alert.both` | {time} · {distance} ("20 minutes · 5 km") | {minutes}. {distance}. Heart rate {bpm}. |
| `alert.subTime` / `alert.subDistance` / `alert.subHr` | {distance} · {bpm} bpm / {time} · {bpm} bpm / {bpm} bpm (the banner's sub-line) | — |
| `alert.notify` | {headline} · {sub} (the phone notification's text; its title is `app.name`) | — |
| `race.cue.ahead` / `race.cue.behind` | — (the race chip shows it; 1.4, §7.28) | You're ahead of your past self. / Your past self is ahead. |

Voice formats: minutes as "20 minutes" / "1 hour 5 minutes" ("1 minute" for one); distance "10.4 kilometres" /
"6.5 miles" ("1 kilometre", "1 mile"); windows "1-minute", "5-minute", "20-minute", "60-minute". Parts without data
are left out of `cue.lap`, `cue.periodic` and the `alert.*` texts (no "Heart rate --"). An alert's voice says the
boundary first ("20 minutes", "5 kilometres"), then the other number now ("6.4 kilometres", "15 minutes", minutes
rounded down).

### 9.6 Metric explanations (long-press sheet)
Each entry: **title · jargon** (sheet head), **what it means** (`.explain__text`), **how it's worked out**
(`.explain__how`). `{est}` sentences are added only when the value is estimated; `{teb6}` lines only on manual-knob
bikes. Keys stored as `explain.<key>.title` / `.text` / `.how`. Aliases (no own row): `best60`, `best300`,
`best1200` → `bestEfforts`; `timePerLevel` → `level`; `lap` → `movingTime`. With heart-rate-reserve zones (the
ride's, or the profile's effective zone method, is `hrr`) `hrZone` uses `explain.hrZone.howHrr`: "Based on your
heart-rate reserve: max {maxHr} bpm ({from}) minus resting {restHr} bpm. Each zone starts at your resting heart rate
plus a share of that reserve: Z2 60 % · Z3 70 % · Z4 80 % · Z5 90 %."

| Key | Title · jargon | What it means | How it's worked out |
|---|---|---|---|
| `power` | Power · watts | How hard you're pushing the pedals right now, averaged over 3 seconds. More watts means more work. | {est} Your bike can't measure power. Momentum estimates it from your cadence and the knob level you set, using a model for this kind of bike, then applies your calibration ({cal} %). Great for comparing your own rides — not comparable with a power meter. (bike source: "Reported by your bike.") |
| `power30s` | Power, 30-second average | Your power smoothed over the last 30 seconds — steadier than the big number. | Average of the last 30 seconds of power. |
| `avgPower` | Average power | Your average power since the start. Moments of coasting count as zero. | Total work divided by recorded time, so short stops count as 0 W. |
| `maxPower` | Max power | Your highest one-second power in this ride. | Highest single reading. |
| `np` | Weighted power · NP | Surges cost more than steady riding. This is the steady power that would have felt the same as your ride. | 30-second rolling power, raised to the 4th power, averaged, then the 4th root. Needs 30 seconds of riding. |
| `if` | Intensity · IF | How hard the ride was compared with your FTP. 0.75 is an endurance ride, 0.85 tempo, 1.00 an all-out hour. | Weighted power ÷ FTP ({ftp} W). |
| `tss` | Training load · TSS | How much training this ride gave you, from its length and intensity. One all-out hour is 100. | 100 × hours × intensity². Without an FTP we use your "How did it feel?" answer instead. |
| `vi` | Variability · VI | How even your effort was. 1.00 is perfectly steady; above 1.10 means lots of surges. | Weighted power ÷ average power. |
| `kj` | Work · kJ | The energy your legs put into the pedals. On a bike, kilojoules of work are close to the calories you burn. | Sum of power × time, in kilojoules. |
| `wkg` | Watts per kg | Power divided by your weight — fair when comparing riders or yourself at a different weight. | Power ÷ your weight ({weight}). |
| `pctFtp` | % of FTP | Today's effort as a share of the power you could hold for about an hour. | Power ÷ FTP ({ftp} W). |
| `ftp` | FTP · functional threshold power | The highest power you could hold for about an hour. It sets your power zones and training load. | Set by you, or suggested as 95 % of your best 20 minutes. We never change it without asking. |
| `powerZone` | Power zone | Seven effort bands from Recovery to Sprint, based on your FTP. Right now: Zone {n} · {name} — {descriptor}. | Uses your 3-second power. Z1 under 55 % of FTP · Z2 55–75 % · Z3 75–90 % · Z4 90–105 % · Z5 105–120 % · Z6 120–150 % · Z7 above 150 %. |
| `timeInZones` | Time in zones | How long you spent in each effort band during this ride. | Every second of riding counts in the zone of that second's power (or heart rate). |
| `bestEfforts` | Best efforts | Your highest average power over 5 seconds, 1, 5, 20 and 60 minutes. A PR beats every earlier ride. | The best stretch of each length anywhere in the ride. |
| `powerCurve` | Power curve | Your best average power for every duration, from a few seconds to the whole ride. Higher is stronger. | The best effort of each length, drawn on a time scale that stretches short efforts. |
| `cadence` | Cadence · rpm | Pedal turns per minute. 80–95 rpm suits most riders. | {teb6} Measured by your bike's pedal sensor — the one number your bike truly measures. |
| `avgCadence` | Average cadence | Your average pedalling speed, not counting stops. | Average of every second with cadence above zero. |
| `maxCadence` | Max cadence | Your fastest pedalling in this ride. | Highest single reading. |
| `revolutions` | Revolutions | How many times the pedals went round. | Cadence added up over time. |
| `level` | Knob level | The resistance you set with the knob on your bike: 1 is lightest, {n} is hardest. Your bike can't report it, so tell Momentum when you turn the knob — it's used to estimate your power. (controllable bike: "The resistance Momentum sets on your bike.") | Tap − or +, or tap the number to pick a level. |
| `speed` | Speed | Exercise bikes don't move. This is the speed your bike's console shows, worked out from your cadence. (virtual: "The speed you'd ride on a flat road at this power, for your weight.") | {est} for virtual: road physics with your weight and a typical road position. |
| `avgSpeed` / `maxSpeed` | Average / max speed | Your average speed while pedalling (pauses don't count) and your fastest moment. | Distance ÷ moving time; highest single reading. |
| `avgLevel` / `maxLevel` | Average / max knob level | The knob level you rode at on average (weighted by time) and the highest one you used. | From the levels you set during the ride. |
| `distance` | Distance | How far you'd have gone at that speed. | Speed added up over moving time. |
| `heartRate` | Heart rate · bpm | Beats per minute, from the hand grips (only while you hold them) or a chest strap. | Hold both grips with relaxed hands for a reading. A strap is steadier and works hands-free. |
| `hrZone` | Heart-rate zone | Five bands from Very light to Maximum. Right now: Zone {n} · {name} — {descriptor}. | Based on your max heart rate ({maxHr} bpm, {from}): Z1 under 60 % · Z2 60–70 % · Z3 70–80 % · Z4 80–90 % · Z5 above 90 %. |
| `hrPctMax` | % of max heart rate | Your heart rate as a share of your maximum. | Heart rate ÷ max heart rate ({maxHr} bpm). |
| `avgHr` / `maxHr` | Average / max heart rate | Your average and highest heart rate, not counting moments without a reading. | — |
| `ef` | Efficiency · EF | Weighted power ÷ average heart rate. It rises as your aerobic fitness improves — compare similar rides. | Needs a steady heart-rate reading for most of the ride. |
| `decoupling` | Heart-rate drift · Pw:HR | How much your heart rate crept up compared with your power in the second half. Under 5 % means solid endurance. | Compares power ÷ heart rate in the two halves of the ride. Needs 20 minutes with heart rate. |
| `kcal` | Calories · kcal | The energy your body used. Every calorie number is an estimate. | From power (default): work in kJ ≈ calories, assuming your body is about 24 % efficient. From heart rate: the Keytel formula with your age, weight and sex. From the bike: your console's own figure. |
| `movingTime` | Moving time | Time you were pedalling. Pauses don't count. | — |
| `elapsed` | Elapsed time | Time since the ride started, pauses included. | — |
| `paused` | Paused time | Time the ride was paused. | Time the ride was paused, automatically or by you: elapsed time minus recorded time. |
| `onTarget` | On target | Time your power was inside {zoneShort} ({low}–{high} W). Recipe for your bike: {recipe}. | Counts every second with 3-second power inside the band. |
| `goal` | Ride goal | Your goal for this ride: {goal}. The ring fills as you go; the ride never stops on its own. | — |
| `weeklyGoal` | Weekly goal | Minutes of rides, walks, runs and machines this week, plus the time you spent exercising in workouts (rests don't count), Monday to Sunday. WHO advises 150–300 minutes of moderate aerobic activity a week, such as riding or brisk walking, and strength exercises on 2 or more days. | Demo rides don't count. |
| `streak` | Streaks | Day streak: days in a row with at least 10 minutes toward your weekly goal, or a workout of 3 sets or more. Goal streak: weeks in a row you reached your weekly goal. | Today still counts until midnight. |
| `fitness` | Fitness · CTL | Your training load averaged over the last six weeks. It rises slowly as you train regularly. | Exponential average of daily training load over 42 days. |
| `fatigue` | Fatigue · ATL | Your training load averaged over the last week. It jumps after hard days and drops with rest. | Exponential average over 7 days. |
| `form` | Form · TSB | Fitness minus fatigue, as of yesterday. Positive means fresh; slightly negative means you're building; very negative means time to rest. | Yesterday's fitness − yesterday's fatigue. |
| `records` | Records | Your best numbers ever (or this year, or the last 90 days). Demo rides don't count. | {est} Estimated-power records only compare with your own rides on this bike. |
| `rpe` | How did it feel? | Your own rating of the effort, from Easy to All out. | Used for training load when there's no FTP. |
| `race` | Race your past self | How far ahead of or behind an earlier ride you are at the same riding time. Pauses don't count, for either ride. | Both rides are compared second by second of moving time: the distance your past self had covered by then, and the time it needed to reach your distance. Racing your best over a distance, the race ends at the line. |
| `challenge` | Monthly challenge | Active minutes to collect each calendar month, with bronze, silver and gold. Every activity counts, as in your weekly goal. Gold asks a quarter more than your average month before it; silver is three quarters of gold and bronze half. | Gold is your average time over the three months before × 1.25, rounded up to the next 10 (below 100), 25 (up to 500) or 50 and never below 60; silver and bronze are rounded to 5. Rests in workouts don't count. Only whole months with Momentum count — not the month of your first activity — and never demos. With no whole month yet, or no activity in those months: 200, 400 and 600 minutes. |
| `workoutChallenge` | Monthly workouts | A number of workouts to do each calendar month, with bronze, silver and gold. Gold asks a quarter more than your average month before it; silver is three quarters of gold and bronze half. | Gold is your average number of workouts over the three months before × 1.25, rounded up and never below 4; silver and bronze are rounded. A workout counts with at least 3 sets done, never a demo. Only whole months count — not the month of your first workout. With no whole month yet, or no workouts in those months: 4, 8 and 12 workouts. |

### 9.7 Summary, celebrations, insights

| Key | Text |
|---|---|
| `sum.saved` / `sum.share` | Ride saved / Share |
| `sum.export.tcx` / `.csv` / `.copy` / `.copied` | Export TCX (Strava, Garmin) / Export CSV / Copy summary text / Summary copied |
| `picture.share` / `picture.saved` / `picture.file` | Share picture / Picture saved to Downloads. / momentum-ride-{date}.png |
| `picture.when` / `picture.highlight` / `picture.demo` / `picture.zone` | {day} · {time} / {over} · {title} {est} / Demo ride / {zone} · {pct} % |
| `cel.pr.over` / `cel.pr.title` / `cel.pr.sub` | New personal best / {record} · {value} / +{delta} on your best |
| `cel.goal.over` / `cel.goal.sub` / `cel.goal.subZone` | Goal complete / +{amount} over / {time} on target |
| `cel.week.over` / `cel.week.title` / `cel.week.sub` (`.one`) / `cel.week.subLast` | Weekly goal / {value} of {goal} minutes / Done with {n} days to spare (`.one`: Done with 1 day to spare) / Done on the last day of the week (n = 0) |
| `cel.streak.over` / `cel.streak.days` / `cel.streak.weeks` / `cel.streak.sub` | Streak / {n} days in a row / {n} weeks in a row / Best: {best} ("9 days" / "11 weeks") |
| `cel.demo.title` / `cel.demo.line` | Demo ride. / Demo rides aren't counted in your progress. |
| `cel.chal.over` / `cel.chal.title` | {month} challenge / {level} reached |
| `cel.chal.sub.silver` / `cel.chal.sub.gold` / `cel.chal.sub.done` | {value} min so far · {left} min to silver / {value} min so far · {left} min to gold / {value} min so far · all three medals |
| `ach.chal` / `ach.chal.delta` | {month} challenge / {value} min so far |
| record names | 5-s power · 1-min power · 5-min power · 20-min power · 60-min power · Longest ride · Farthest ride |
| `ach.goal` / `ach.week` / `ach.streak` | Goal complete / This week / Streak |
| `ach.delta.best` / `ach.delta.zone` / `ach.delta.over` | +{delta} on your best / {time} in Zone {z} / +{amount} over |
| `ach.week.value` / `ach.week.delta` | {value} of {goal} min / Weekly goal done |
| `sum.big3.time` / `sum.big3.kcal` / `sum.big3.avgPower` / `sum.big3.avgHr` | Time / kcal / Avg W / Avg bpm (the distance label is the unit word, "km" / "mi") |
| `bests.title` / `bests.col` | Best efforts / Time · W · W/kg · Rank · vs best |
| `bests.window.5` / `.60` / `.300` / `.1200` / `.3600` | 5 s / 1 min / 5 min / 20 min / 60 min |
| `bests.rank.1` / `.2` / `.3` / `bests.vsBest` | PR / 2nd / 3rd / {signed} W |
| `sum.laps.col` | # · Time · km · Avg W · NP · rpm · bpm · Δ W |
| `rename.title` / `rename.placeholder` | Ride name / Evening ride |
| `rideName.morning` / `.lunch` / `.afternoon` / `.evening` / `.night` / `.zone` | Morning ride / Lunch ride / Afternoon ride / Evening ride / Night ride / {zoneName} ride — chosen by start hour: 05:00–10:59 morning, 11:00–13:59 lunch, 14:00–16:59 afternoon, 17:00–21:59 evening, else night; zone goals use the zone name ("Tempo ride") |
| `rpe.title` / `rpe.2` / `.4` / `.6` / `.8` / `.10` | How did it feel? / Easy / Moderate / Hard / Very hard / All out |
| `ftp.suggest.ride` | Your best 20 minutes today: {best} W. That suggests an FTP of {ftp} W (now {current} W). |
| `ftp.suggest.progress` | Your best 20 minutes ({best} W, {date}) suggests an FTP of {ftp} W. Now: {current} W. |
| `ftp.suggest.none` | You haven't set an FTP. Your rides suggest {ftp} W. |
| `ftp.use` / `ftp.applied` / `ftp.applyEarlier` | Use {ftp} W / FTP updated / Apply to earlier rides |
| `nudge.profile` / `nudge.add` | Add your weight and age so calories and heart zones fit you. / Add |
| card titles | Power · Power · heart rate · cadence · Zones · Heart rate · Cadence, speed & level · Best efforts · Laps · Power curve · Notes · About this data |
| `sum.noPower` | This bike doesn't give us power, so these numbers aren't available. |
| `sum.noFtp` / `sum.setFtp` | Set your FTP to see effort zones. / Set FTP |
| `sum.loadRpe` | from your effort rating |
| `sum.elapsedCaption` | Elapsed {elapsed} · paused {paused} |
| `dq.powerEst` / `dq.powerBike` | Power estimated from your cadence × knob level · calibration {cal} % / Power from the bike |
| `dq.hrGrips` / `dq.hrStrap` | From the grips — {pct} % of the ride had a reading / From your strap |
| `dq.speedBike` / `dq.speedVirtual` | Speed and distance from your bike (worked out from cadence) / Speed and distance estimated from power |
| `dq.kcal` | Calories {from} |
| `dq.profile` | FTP {ftp} W · {weight} · max HR {maxHr} ({from}) |
| `dq.device` | {name} · {protocol} |
| `sum.timePerLevel` | Level {n} · {time} |
| `sum.delete` / `sum.deleteConfirm` / `sum.deleted` | Delete ride / Delete this ride? You can undo for 10 seconds. / Ride deleted |
| `detail.recalc` / `detail.recalcConfirm` | Recalculate with current settings / This updates this ride's power, zones and training load. |
| `notes.placeholder` | How was it? Anything to remember? |

**Insight** (`metrics.insights`, shown in the `.insight` card; the title also feeds the Plain celebration):
- **Title** (first match): demo → "Demo ride." · first non-demo ride → "Good start." · any personal best, or training
  load ≥ 100 → "Strong ride." · training load < 25 or moving time < 15 min → "Easy does it." · else "Nice ride."
  (Load unknown — no FTP and no rating yet — skips the load tests; the insight is not recomputed after the rating.)
  A ride that averaged Tempo or harder (intensity ≥ 0.76 as shown) is never "Easy does it.": a short hard ride gets
  "Nice ride.", and its recovery hint below uses the 25–149 sentence instead of the easy-spin one.
- **Effort sentence:**
  - With power zones: take zones holding ≥ 10 % of the ride, by time. One zone ≥ 70 % → "Mostly **{A}**." Otherwise
    → "Mostly **{A}** and **{B}**." Then add, first match: best 5-min ≥ 105 % FTP → ", with one strong 5-minute push";
    best 1-min ≥ 120 % FTP → ", with a hard 1-minute burst". Then the recovery hint by training load: < 25 → "An easy
    spin — good for recovery." · 25–149 → "You should feel fresh again by tomorrow." · 150–300 → "Expect to feel it
    tomorrow; fine the day after." · > 300 → "Take a few easy days."
    Example: "Mostly **Endurance** and **Tempo**, with one strong 5-minute push. You should feel fresh again by
    tomorrow."
  - Power but no FTP: "{duration} at {avg} W on average. Set your FTP to see which effort zones you rode in."
  - No power: "{duration} at {avgCadence} rpm on average."
- **Week line:** goal met → "Weekly goal done: {week} of {goal} min." · else "This week: {week} of {goal} min —
  {remaining} to go." · demo → "Demo rides don't count toward your week."
- **Insight keys** (`strings.insightText` composes them; `{a}`, `{b}` are zone names in `<b>`):

| Key | Text |
|---|---|
| `ins.title.<code>` for the codes of `metrics.insights`: `demo` / `good-start` / `strong` / `easy` / `nice` | Demo ride. / Good start. / Strong ride. / Easy does it. / Nice ride. |
| `ins.mostly1` / `ins.mostly2` | Mostly {a}{push}. / Mostly {a} and {b}{push}. |
| `ins.push.5min` / `ins.push.1min` | , with one strong 5-minute push / , with a hard 1-minute burst |
| `ins.rec.easy` / `.fresh` / `.tomorrow` / `.rest` | An easy spin — good for recovery. / You should feel fresh again by tomorrow. / Expect to feel it tomorrow; fine the day after. / Take a few easy days. |
| `ins.noFtp` / `ins.noPower` | {duration} at {avg} W on average. Set your FTP to see which effort zones you rode in. / {duration} at {avgCadence} rpm on average. |
| `ins.week.met` / `ins.week.left` / `ins.week.demo` | Weekly goal done: {week} of {goal} min. / This week: {week} of {goal} min — {remaining} to go. / Demo rides don't count toward your week. |

### 9.8 History

| Key | Text |
|---|---|
| `hist.title` / `hist.backup` / `hist.restore` | History / Back up everything / Restore a backup |
| `hist.month.rides` / `.time` / `.kcal` | Rides / Time / kcal (the distance cell's label is the unit word "km" / "mi") |
| `hist.month.trend` | {pct}% vs {month} (the view adds `i-arrow-up` / `i-arrow-down`) |
| `hist.week.this` / `hist.week.last` | This week / Last week |
| `hist.week.totals` (`.one`) | {n} rides · {time} · {distance} (`.one`: 1 ride · {time} · {distance}) |
| `hist.goal` / `hist.demo` / `hist.pr` | Goal / Demo / PR |
| `hist.row.meta` | {clock} · {time} · {distance} |
| `hist.row.sheet.rename` / `.tcx` / `.csv` / `.delete` | Rename / Export TCX / Export CSV / Delete |
| `hist.dayRides` | Rides on {day} |
| `hist.empty.title` / `hist.empty.body` / `hist.empty.start` | No rides or workouts yet / They'll show up here and stay on this phone. / Go to Train |
| `hist.demoOnly` | Demo rides are listed but don't count toward your progress. |
| `backup.saved` / `backup.file` | Backup saved to Downloads. / momentum-backup-{date}.json |
| `restore.title` (`.one`) / `restore.merge` / `restore.replace` / `restore.replaceWarn` / `restore.go` | Restore {n} activities? (`.one`: Restore 1 activity?) / Merge / Replace / This deletes the rides and workouts on this phone first. / Restore |
| `restore.done` / `restore.bad` | Restored: {added} added, {skipped} already here. / This file isn't a Momentum backup. |

### 9.9 Progress

| Key | Text |
|---|---|
| `prog.title` | Progress |
| `prog.goal.over` / `prog.goal.big` / `prog.goal.sub` / `prog.goal.edit` | Weekly goal · {pct}% / {value} min to go / same text as `week.perDay` (with its `.one`) / Edit goal |
| `prog.streak.ride` / `prog.streak.goal` / `prog.streak.best` / `prog.streak.zero` | Day streak / Goal streak / Best {value} / Ride today to start one |
| `prog.streak.zeroBoth` | Ride or work out today to start one |
| `prog.load.title` / `prog.fitness` / `prog.fatigue` / `prog.form` | Fitness & form / Fitness / Fatigue / Form |
| `prog.form.fresh` / `.balanced` / `.building` / `.over` | Fresh / Balanced / Building / Overreaching |
| `prog.advice.fresh` / `.balanced` / `.building` / `.over` | Good day for a hard ride. / Steady training — keep mixing easy and harder rides. / Fitness is growing. Keep easy days easy. / Fatigue is high. Take a rest day. |
| `prog.ramp` | Fitness {signed} this week. |
| `prog.loadNote` | Fitness is your training load averaged over six weeks, fatigue over one. Form is fitness minus fatigue — slightly negative means you're building. |
| `prog.baseline` (`.one`) | Building your baseline — {n} more days. (`.one`: Building your baseline — 1 more day.) |
| `prog.minutes.title` / `prog.range.12w` / `prog.range.1y` / `prog.goalLine` | Minutes per week / 12 weeks / 1 year / Goal |
| `prog.curve.title` / `prog.curve.all` / `prog.curve.90` / `prog.curve.ride` | Power curve / All time / Last 90 days / This ride |
| `prog.rec.title` / `prog.rec.all` / `prog.rec.year` / `prog.rec.90` / `prog.rec.new` | Records / All time / This year / 90 days / New |
| record rows | Best 5 s · Best 1 min · Best 5 min · Best 20 min · Best 60 min · Longest ride · Farthest ride · Most work · Highest training load · Longest streak |
| `prog.totals` / columns / rows | Totals / This week · This month · This year · All time / Rides · Time · Distance · Calories |
| `prog.ftp.title` / `prog.ftp.user` / `prog.ftp.suggested` / `prog.ftp.none` | FTP / Set by you · {date} / Suggested by Momentum · {date} / Not set — we'll suggest one after a ride with 20 solid minutes. |
| `prog.empty` / `prog.noPower` | Ride 3 times to see trends. / Power records need power data. |
| `chal.title` / `chal.goal` | Monthly challenge / {month}: {gold} min |
| `chal.sub` (`.one`) | {value} min so far · {n} days left (`.one`: {value} min so far · Last day) |
| `chal.level.bronze` / `.silver` / `.gold` / `.none` | Bronze / Silver / Gold / No medal |
| `chal.min` / `chal.none` / `chal.history` | {n} min / — / Last 6 months |
| `chal.next.bronze` / `.silver` / `.gold` / `.done` | {left} min to bronze / Bronze reached · {left} min to silver / Silver reached · {left} min to gold / Gold reached — all three medals |

#### 9.9.1 Badges (1.4, §5.6, §5.6.1, §7.30)
`badge.distance` and `badge.progress.distance` read "mi" for imperial riders (the same numbers). Numbers are whole
("10,000" from 10 000, §6); `{date}` is a `DATE_LOCALE` day ("Wed 18 Nov"); `{badge}` is a badge name such as
"100 rides".

| Key | Text |
|---|---|
| `badge.title` / `badge.lead` | Badges / Milestones from your rides and workouts, and the next one to aim for. Demo rides don't count. |
| `badge.count` / `badge.next` | {earned} of {total} earned / Next |
| `badge.group.rides` / `.distance` / `.time` / `.streak` / `.longest` | Rides / Distance / Time / Streaks / Longest ride |
| `badge.group.count` / `badge.allDone` | {earned} of {total} / You've earned every badge in this group. |
| `badge.rides` / `badge.distance` / `badge.time` / `badge.streak` | {n} rides / {n} km / {n} hours / {n}-day streak |
| `badge.longest` / `.longestHours` | {n}-minute ride / {n}-hour ride |
| `badge.progress.rides` / `.distance` / `.time` / `.streak` / `.longest` | {value} of {goal} rides / {value} of {goal} km / {value} of {goal} hours / {value} of {goal} days in a row / {value} of {goal} min in one ride |
| `badge.tile` | {badge}, earned {date} |
| `badge.card.latest` / `badge.card.next` | Latest badge · {date} / Next: {badge} |
| `badge.cel.over` / `badge.cel.next` / `badge.cel.last` | New badge / Next: {badge} / The last badge in this group |
| `badge.ach` | Badge earned |

1.4 Year in review (§7.31) — the Progress card and the `#/year` page (they also use `prog.totals` and its rows,
`prog.rec.longestRide`, `prog.rec.longestStreak`, `hist.week.totals`, `unit.rides`, `unit.days`, `hist.empty.title`,
`hist.empty.start` and `common.back`):

| Key | Text |
|---|---|
| `year.title.sofar` / `year.title.review` | {year} so far / {year} in review |
| `year.card.line` / `year.card.go` | {distance} · {time} / See your year |
| `year.chips` / `year.high` / `year.best` | Year / Highlights / Best month |
| `year.ride.sub` | {date} · {distance} |
| `year.chart.title` / `year.chart.readout` | Distance per month / {month} · {distance} · {rides} |
| `year.chart.aria` | Distance per month in {year}, best month {month} with {distance} |
| `year.chart.empty` | No distance recorded in {year}. |
| `year.empty` / `year.demo` | Your year fills in as you train. / Demo rides don't count toward your year. |

### 9.10 Settings
Row titles, option labels and help texts are the strings of the §5.7 table; store them as `set.<group>.<row>`,
`set.<group>.<row>.help` and `set.<group>.<row>.<option>` (2.1: the keys keep their 1.x group, e.g. FTP stays
`set.you.ftp` on Bike rides; the hub's titles, summaries and new rows are §9.26). Additional strings:

| Key | Text |
|---|---|
| `set.title` | Settings |
| `set.group.goals` / `.sound` / `.data` | Goals / Sound, voice & alerts / Backup & data |
| `set.group.alerts` / `.strap` | Ride alerts / Heart-rate strap |
| `set.units.metric` / `set.units.imperial` | Metric · kg, km / Imperial · lb, mi |
| `set.maxhr.age` / `set.maxhr.known` | From my age (≈ {n} bpm) / I know mine |
| `set.ftp.know` / `set.ftp.auto` / `set.ftp.autoSub` | I know my FTP / Not sure — work it out for me / We'll suggest one after a ride with 20 solid minutes. |
| `set.goals.reminders.off` / `.daily` / `.value` | Off / Every day / {days} · {time} |
| `remind.days` / `remind.time` | Days / Time |
| `remind.google` / `remind.ics` | Add to Google Calendar / Other calendar (.ics file) |
| `remind.note` | Your calendar sends the reminders. Momentum can't remind you by itself while it's closed. |
| `remind.change` | Changing the days or time adds a new event: delete the old one in your calendar. |
| `remind.saved` / `remind.file` | Saved to Downloads. Open the file to add the reminders to your calendar. / momentum-reminders.ics |
| `remind.event.title` / `.details` / `.alarm` | Time for Momentum / Open Momentum: {url} / Time to move |
| `set.autolap.off` / `.5min` / `.10min` / `.5km` / `.10km` | Off / Every 5 min / Every 10 min / Every 5 km / Every 10 km |
| `set.applyNext` | Changes apply to your next ride. |
| `set.riding.layout.auto` / `set.riding.layout.custom` | Automatic / Custom |
| `layout.title` / `layout.lead` | Customise ride screen / Tap a box to choose what it shows. |
| `layout.slot.hero` / `.b1` / `.b2` / `.s1` / `.s2` / `.s3` | Big number / Medium tile 1 / Medium tile 2 / Small tile 1 / Small tile 2 / Small tile 3 |
| `layout.metric.heartRate` / `.avgHeartRate` / `.distance` / `.time` / `.speed` / `.avgSpeed` / `.cadence` / `.level` / `.power` / `.avgPower` / `.kcal` | Heart rate / Avg heart rate / Distance / Time / Speed / Avg speed / Cadence / Knob level / Power / Avg power / Calories |
| `layout.swap` / `layout.from` | Swaps with {slot} / Moves here from {slot} |
| `layout.why.power` / `.speed` / `.cadence` | Needs cadence or power from your bike / Needs speed or cadence from your bike / Needs cadence from your bike |
| `layout.reset` | Reset to automatic |
| `set.wake.offWarn` | Without this, Android may stop Momentum when the screen turns off and your ride stops recording. |
| `set.alerts.time.every` / `set.alerts.distance.every` | Every {n} min / Every {n} km |
| `set.alerts.every` | Every |
| `set.alerts.with.screen` / `.sound` / `.voice` / `.vibrate` | On screen / Sound / Voice / Vibration |
| `set.alerts.notify.blocked` | Notifications are blocked. Allow them in Android Settings › Apps › Momentum › Notifications, or for this site in Chrome › Settings › Site settings › Notifications. |
| `set.alerts.notify.na` | This browser can't show notifications. |
| `set.alerts.try.none` | Nothing to play — turn on a choice under Alert with. |
| `set.test` / `set.testVoice` | Play a test / Momentum is ready. |
| `set.bike.forget` / `set.bike.forgetConfirm` | Forget this bike / Forget {name}? You'll pick it from the list next time. |
| `set.power.bikeWarn` | Your bike's own figure is simply twice your cadence and ignores the knob. Use Estimate unless you know better. |
| `set.cal.example` | Example: 90 rpm at level 8 → {w} W. |
| `set.cal.note` | Changes make new rides harder to compare with old ones. Apply to earlier rides too? |
| `set.storage.ok` / `set.storage.no` / `set.storage.protect` / `set.storage.na` | {size} · protected (+ `i-check`) / {size} · not protected / Protect / Storage details aren't available in this browser. |
| `set.backup.last` / `set.backup.never` | Last backup: {date} / Last backup: never |
| `set.recalc` / `set.recalcConfirm` / `set.recalcDone` (`.one`) | Recalculate all rides / This updates power, zones and training load of every ride with your current settings. / Updated {n} rides. (`.one`: Updated 1 ride.) |
| `set.demoDelete` / `set.demoDeleteConfirm` (`.one`) | Delete demo rides / Delete {n} demo rides? (`.one`: Delete 1 demo ride?) |
| `set.deleteAll` / `set.deleteAll1` / `set.deleteAll2` / `set.deleteAllType` | Delete all data / Delete every ride, workout, health log and setting on this phone? / Type DELETE to confirm. / DELETE |
| `set.install` / `set.installed` / `set.installManual` | Install Momentum / Installed (+ `i-check`) / In Chrome's ⋮ menu, tap ‘Install app’ (or ‘Add to Home screen’). |
| `set.lock.help` | Locks after 10 seconds without a touch while you ride. Hold the lock for 1 second to unlock. |
| `set.version` / `set.upToDate` / `set.updateReady` / `set.reload` | Version / {v} · Up to date / Update ready / Reload |
| `set.about` / `set.privacy` | About & privacy / No account needed. Your data stays on this phone unless you sync it or use the AI. |
| `set.app.theme` / `set.app.theme.help` | Theme / Light is easier to read in a bright room. Match phone follows your phone's dark theme setting. |
| `set.app.theme.dark` / `.light` / `.system` | Dark / Light / Match phone |
| `set.app.zoneColors` / `set.app.zoneColors.help` | Zone colours / Colour-blind friendly keeps neighbouring zones easy to tell apart with red–green or blue–yellow colour blindness. |
| `set.app.zoneColors.standard` / `.cb` | Standard / Colour-blind friendly |
| `valid.high` / `valid.low` | That looks high — check it? / That looks low — check it? |

### 9.11 The first start

Its own words are §9.73's (4.9); these five keys stay from the first start of 1.0.

| Key | Text |
|---|---|
| `onb.skip` | Skip |
| `onb.2.ftpKnowSub` | Enter it in watts |
| `onb.3.install` / `onb.3.installBtn` | Install Momentum — opens full screen, works offline. / Install |

### 9.12 Install, update, recovery, data, errors

| Key | Text |
|---|---|
| `install.title` / `install.body` / `install.btn` / `install.done` | Install Momentum / Full screen, works offline, one tap from your home screen. / Install / Momentum installed. |
| `update.toast` / `update.reload` | A new version of Momentum is ready. / Reload |
| `recover.title` / `recover.body` | Pick up where you left off? / Unfinished ride from {day}, {clock} — {time} · {distance} · {kcal} kcal. |
| `recover.resume` / `recover.save` / `recover.discard` / `recover.discardConfirm` | Resume ride / Save ride / Discard / Discard this ride? It can't be undone. |
| `err.idb` | Rides can't be saved in this browser mode. Open Momentum normally to keep your rides. |
| `window.title` / `window.body` / `window.use` | Momentum is open in another window / Use that window, or move Momentum here. / Use here |
| `err.generic` | Something went wrong. Try again — your rides and workouts are safe. |
| `export.saved` | Saved to Downloads. |
| `backup.nudge.title` / `backup.nudge.body` | Back up your activities / They're only stored on this phone. Save a copy in case it's lost or reset. |
| `backup.nudge.oldTitle` / `backup.nudge.go` | Time for a backup / Back up now |
| `backup.nudge.oldBody` (`.one`) | Your last backup was {days} days ago, and you've trained {n} times since. (`.one`: Your last backup was {days} days ago, and you've trained once since.) |
| `diag.title` / `diag.copy` / `diag.copied` / `diag.back` / `diag.noBike` | Diagnostics / Copy report / Report copied / Back to ride / No bike connected. Connect one to see live data. |
| `diag.sections` | Connection · What your bike shares · Live values · Power check · Machine status · Log · Bluetooth services · Tools |
| `diag.caps.declared` / `.seen` / `.used` | Declared / Seen in data / Used as |
| `diag.powerCheck` | Bike {bike} W · Estimate {est} W at {rpm} rpm, level {level} |
| `diag.log.all` / `.rx` / `.tx` / `.err` / `diag.log.copy` | All / Received / Sent / Errors / Copy log |
| `diag.test.sound` / `.voice` / `.vibrate` | Test sound / Test voice / Test vibration |
| `diag.connectAll` / `diag.useDemo` | Connect (show all devices) / Use the demo bike |

### 9.13 Screen-reader strings (`#sr-live` announcements and hidden labels)

| Key | Text |
|---|---|
| `sr.rideH1` | Ride in progress |
| `sr.started` / `sr.paused` / `sr.autoPaused` / `sr.resumed` | Ride started / Ride paused / Ride paused automatically / Ride resumed |
| `sr.lap` | Lap {n} started. Last lap {time}, {watts} watts. |
| `sr.bikeLost` / `sr.bikeBack` | Bike disconnected. Your ride is safe. / Bike reconnected |
| `sr.goal` / `sr.pr` / `sr.saved` | Goal complete / New personal best: {record}, {value} / Ride saved |
| `sr.locked` / `sr.unlocked` | Screen locked. Hold the lock button for 1 second to unlock. / Screen unlocked |
| `sr.tile` | {label}, {value} {unit}{, estimated}{, zone {n}, {zoneName}}{, target {low} to {high}} |
| `sr.holdHint` | Press and hold, or activate to confirm. |
| `sr.layoutSlot` | {slot}: {metric} |
| `sr.alertClose` | Closes the alert |
| `sr.chalBar` / `sr.chalMonth` | {value} of {gold} minutes this month / {month}: {level}, {value} of {gold} minutes |
| `sr.chalLevel` / `sr.chalLevelReached` | {level}, {target} minutes / {level}, {target} minutes, reached |

### 9.14 Charts (readouts and accessible summaries)

| Key | Text |
|---|---|
| `chart.trend` / `chart.lanes.power` / `.hr` / `.cadence` / `.level` | Power · last 10 min / Power / Heart rate / Cadence / Level |
| `chart.readout.ride` | {time} · {watts} W · Z{z} · {bpm} bpm · {rpm} rpm · level {level} (parts without data left out) |
| `chart.readout.curve` / `chart.readout.volume` / `chart.readout.fitness` | {window} · {watts} W · {date} / Week of {date} · {minutes} min · {rides} / {date} · Fitness {ctl} · Fatigue {atl} · Form {tsb} |
| `chart.aria.ride` | Power over {duration}, average {avg} watts, mostly zone {z} |
| `chart.aria.curve` / `chart.aria.fitness` / `chart.aria.volume` | Power curve, best 5 minutes {w5} watts, best 20 minutes {w20} watts / Fitness {ctl}, fatigue {atl}, form {tsb} / Minutes per week for {weeks} weeks, this week {minutes} |
| `chart.ftp` / `chart.goal` / `chart.empty.power` | FTP / Goal {goal} / Power records need power data. |
| `zmix.aria` | Mostly zone {a} and zone {b} (one zone: Mostly zone {a}) |

### 9.15 Workouts (1.3, §7.24)

The library (`js/core/workouts.js` LIBRARY, in list order; the steps and targets are in §7.24):

| Key | Text |
|---|---|
| `wo.recovery-15.name` / `wo.recovery-15.note` | Recovery ride / Very light pedalling for a day after hard riding. 15 minutes. |
| `wo.easy-20.name` / `wo.easy-20.note` | Easy spin / Gentle, steady pedalling to loosen the legs. 20 minutes. |
| `wo.steady-30.name` / `wo.steady-30.note` | Steady 30 / Half an hour at a pace you could keep talking at. |
| `wo.endurance-45.name` / `wo.endurance-45.note` | Endurance 45 / Steady, comfortable and long: builds stamina. 45 minutes. |
| `wo.cadence-builder.name` / `wo.cadence-builder.note` | Cadence builder / Short spells of quick pedalling with the knob kept easy. 25 minutes. |
| `wo.pyramid.name` / `wo.pyramid.note` | Pyramid / Hard efforts from 1 up to 4 minutes and back down, with short rests. 32 minutes. |
| `wo.hill-repeats.name` / `wo.hill-repeats.note` | Hill repeats / Six 2-minute climbs: a heavy knob at a slow cadence. 34 minutes. |
| `wo.tabata.name` / `wo.tabata.note` | Tabata / Two blocks of eight: 20 seconds flat out, 10 seconds easy. 22 minutes. |
| `wo.sweet-spot.name` / `wo.sweet-spot.note` | Sweet spot 2 × 10 / Two 10-minute efforts: hard, but not all out. 35 minutes. |
| `wo.over-unders.name` / `wo.over-unders.note` | Over-unders / Swing between just under and just over a hard pace. 34 minutes. |
| `wo.sprints.name` / `wo.sprints.note` | Short sprints / Eight 15-second all-out bursts with long, easy rests. 29 minutes. |

Guided workouts (the live panel §5.2.10, its cues §7.24 / §8, the Workouts sheet and Today's ride §5.1.5, the summary
card §5.4.2):

| Key | Text |
|---|---|
| `wo.kind.warmup` / `.work` / `.rest` / `.cooldown` | Warm-up / Work / Rest / Cool-down |
| `wo.intensity.easy` / `.steady` / `.hard` | Easy / Steady / Hard |
| `wo.step` | {kind} · {n} of {count} |
| `wo.knob` / `wo.knobAny` | Knob {n} / Any knob |
| `wo.cadence` / `wo.cadenceAny` | {low}–{high} rpm / Any cadence |
| `wo.next` / `wo.last` | Next: {kind}[ · knob {level}][ · {low}–{high} rpm] / Last step |
| `wo.done` / `wo.doneLine` | Workout done / Keep pedalling or finish when you're ready. |
| `wo.beat` | Pedalling beat |
| `wo.laps` | Laps follow the workout's steps. |
| `wo.lapsAuto` | Each step starts a lap · auto lap every {every} (2.13.6: the auto lap also runs on a workout ride) |
| `wo.say.step` | {kind}, {time}.[ Knob {level}.][ {low} to {high} RPM.] |
| `wo.say.done` / `wo.cue.done` | Workout done. / Workout done — keep pedalling or finish when you're ready. |
| `wo.sr.panel` | {step}. {knob}.[ Cadence {low} to {high} rpm[, {state}].] {left} left.[ {next}.] |
| `wo.sr.in` / `.below` / `.above` / `wo.sr.done` | on target / too slow / too fast / Workout done |
| `wo.chip` | Workout… |
| `wo.today` / `wo.todaySub` | {name} · {n} min / {intensity}[ · knob {knob}][ · {cadence} rpm] |
| `wo.meta` | {n} min · {intensity}[ · knob {knob}][ · {cadence} rpm] |
| `wo.sheet.title` / `.lead` | Workouts / Rides in steps: each tells you where to set the knob and how fast to pedal, with a countdown. |
| `wo.sheet.library` / `.mine` / `.mineEmpty` / `.openSettings` | Library / My workouts / Make your own in Workouts. / Open Workouts |
| `wo.sheet.chosen` / `.back` / `.ride` | Next ride / All workouts / Ride this workout |
| `wo.sheet.steps` (`.one`) | {n} steps (`.one`: 1 step) |
| `wo.sheet.detailMeta` / `.base` / `.repeat` | {n} min · {intensity} · {steps} / Knob levels around your usual level, {n}. / {n} × |
| `wo.cell.knob` / `.knobAny` / `.cadenceAny` | knob {n} / any knob / any cadence |
| `wo.sum.title` / `.completed` / `.stopped` / `.time` | Workout / {name} · completed / {name} · stopped at step {n} of {count} / {done} of {total} |

Voice: `wo.say.step` says the step's length in words — "2 minutes", "20 seconds", "1 minute 45 seconds"
(`sayStepTime()`, format.js words) — and leaves out the knob or the cadence when the step has none ("Rest, 10
seconds. Knob 6."); `wo.sr.panel` is the panel's accessible name (refreshed every 5 s, §12), the step line is also
its `#sr-live` announcement.

### 9.16 Your own workouts (1.3, §7.25)

My bike workouts (Workouts › My workouts, §5.13; in 1.3–2.0 the row Settings › Goals › My workouts, whose value keys
stay with `workoutsValueText()`): the sheet, the list, the library, the editor, the step and repeat sheets, and their
toasts and screen-reader names (`js/ui/workout-editor.js`).

| Key | Text |
|---|---|
| `set.goals.workouts` | My workouts |
| `set.goals.workouts.none` / `set.goals.workouts.value` (`.one`) | None yet / {n} workouts (`.one`: 1 workout) |
| `wo.my.lead` | Put a ride together in steps — warm-up, efforts, rests, cool-down — and ride it whenever you like. |
| `wo.my.meta` (`.one`) | {time} · {n} steps (`.one`: {time} · 1 step) |
| `wo.my.ride` / `wo.my.rideAria` | Ride / Ride {name} |
| `wo.my.editAria` / `wo.my.duplicateAria` / `wo.my.deleteAria` | Edit {name} / Duplicate {name} / Delete {name} |
| `wo.my.new` / `wo.my.fromLibrary` | New workout / Start from a library workout |
| `wo.my.full` | You have {n} workouts, the most Momentum keeps. Delete one to make room. |
| `wo.my.deleteConfirm` / `wo.my.deleteOk` / `wo.my.deleted` | Delete {name}? You can undo for 10 seconds. / Delete workout / Workout deleted |
| `wo.my.saved` / `wo.my.next` / `wo.my.copyName` | Workout saved / {name} is your next ride. / Copy of {name} |
| `wo.my.lib.lead` | You get a copy to change as you like. Its knob levels are set around your usual level, {level}. |
| `wo.my.edit` / `wo.my.name` / `wo.my.nameHint` | Edit workout / Name / Up to {n} characters. |
| `wo.my.note` | Note (optional) |
| `wo.my.steps` / `wo.my.noSteps` | Steps / No steps yet. Add the first one. |
| `wo.my.total` (`.one`) | Total {time} · {n} steps (`.one`: Total {time} · 1 step) |
| `wo.my.addStep` / `wo.my.repeat` | Add step / Repeat steps |
| `wo.my.err.name` / `wo.my.err.steps` | Give your workout a name. / Add at least one step. |
| `wo.my.err.tooMany` / `wo.my.err.tooLong` | A workout holds up to {n} steps. / A workout lasts up to {n} hours. |
| `wo.my.leave.title` / `wo.my.leave.body` | Discard your changes? / Your changes to this workout aren't saved yet. |
| `wo.my.leave.discard` / `wo.my.leave.keep` | Discard / Keep editing |
| `wo.my.kind.warmup` / `.work` / `.rest` / `.cooldown` | Warm-up / Work / Rest / Cool-down |
| `wo.my.step.title` / `wo.my.step.kind` / `wo.my.step.duration` | Step {n} / Type / Duration |
| `wo.my.step.level` / `wo.my.step.levelOn` / `wo.my.step.levelFree` | Set a knob level / The level to turn the knob to. / Your choice: turn the knob as you like. |
| `wo.my.step.cadence` / `wo.my.step.cadenceOn` / `wo.my.step.cadenceFree` | Set a cadence range / The range to pedal in. / Your choice: pedal as you like. |
| `wo.my.step.low` / `wo.my.step.high` | Lowest cadence / Highest cadence |
| `wo.my.step.duplicate` / `wo.my.step.delete` / `wo.my.step.deleted` | Duplicate step / Delete step / Step deleted |
| `wo.my.line.level` / `wo.my.line.levelFree` | level {level} / level: your choice |
| `wo.my.line.cadence` / `wo.my.line.cadenceFree` | {low}–{high} rpm / cadence: your choice |
| `wo.my.up` / `wo.my.down` | Move step {n} up / Move step {n} down |
| `wo.my.repeat.lead` | Ride a run of steps in a row several times — work and rest, for example. |
| `wo.my.repeat.from` / `wo.my.repeat.to` / `wo.my.repeat.times` | From step / To step / How many times |
| `wo.my.repeat.run` (`.one`) | {n} steps, {time} each time (`.one`: 1 step, {time} each time) |
| `wo.my.repeat.result` / `wo.my.repeat.ok` | The workout will have {n} steps and last {time}. / Repeat |
| `wo.my.repeat.done` (`.one`) | Added {n} steps. (`.one`: Added 1 step.) |
| `wo.my.sr.step` / `wo.my.sr.cadence` / `wo.my.sr.moved` | Step {n}, {kind}, {time}, {level}, {cadence} / {low} to {high} rpm / Step {from} is now step {to}. |

### 9.17 Training plans (1.3, §7.26)

The Workouts tab's Plans row (§5.13; in 1.3–2.0 the row Settings › Goals › Training plan), the plans
(`js/core/plans.js` PLANS, in list order), their steady and easy rides, the plan sheet, the "Today's plan" card of
Ride home and the toasts:

| Key | Text |
|---|---|
| `set.goals.plan` | Training plan |
| `set.goals.plan.off` / `.value` / `.done` | Off / {name} · week {week} of {weeks} / {name} · done |
| `plan.get-started.name` / `.short` / `.desc` | Get started / Get started / Short, easy rides of 15 to 30 minutes to make riding a habit. |
| `plan.ride-45.name` / `.short` / `.desc` | Ride 45 minutes non-stop / Ride 45 min / Steady rides that grow from 20 to 45 minutes, with one easy ride a week. |
| `plan.stamina-60.name` / `.short` / `.desc` | Build stamina to an hour / Stamina to 1 h / Steady rides that grow to an hour, with one interval workout a week. |
| `plan.get-faster.name` / `.short` / `.desc` | Get faster / Get faster / Two hard interval workouts a week, with a steady ride between them. |
| `plan.wo.steady` / `.easy` | Steady {n} min / Easy {n} min |
| `plan.wo.steadyNote` / `.easyNote` | Keep pedalling for {n} minutes at a pace you could talk at. / An easy {n} minutes, with the knob a little lighter than usual. |
| `plan.lead` | A plan lays out your rides, or rides and workouts, for 4 to 8 weeks, on the days you choose. |
| `plan.facts` (`.one`) | {weeks} weeks · {n} rides a week (`.one`: {weeks} weeks · 1 ride a week) |
| `plan.weekN` | Week {n} |
| `plan.start.when` / `.days` | Starts / Riding days |
| `plan.start.daysHint` (`.one`) | Choose {n} days. (`.one`: Choose 1 day.) |
| `plan.start.first` / `.go` | First ride: {date}. / Start this plan |
| `plan.page.progress` | Week {week} of {weeks} · {done} of {total} rides done |
| `plan.today` / `plan.nextDay` | Today / Next: {day} |
| `plan.ride` | Week {week} · ride {n} of {count} |
| `plan.targets` | {min} min[ · knob {level}][ · {rpm} rpm] (parts without a target left out) |
| `plan.status.done` / `.skipped` / `.today` | Done / Skipped / Today |
| `plan.day.today` / `.tomorrow` | today / tomorrow |
| `plan.rideThis` / `plan.skipThis` / `plan.stop` | Ride this / Skip this ride / Stop the plan |
| `plan.stopTitle` / `plan.stopBody` | Stop the plan? / Your rides stay in History. You can start a plan again any time. |
| `plan.note` | A ride counts once you've ridden 90 % of it. Demo rides don't count. |
| `plan.card.title` / `.see` | Today's plan / See plan |
| `plan.card.session` | Week {week} · ride {n} of {count} · {name} |
| `plan.card.next` | Next: {day} · {name} |
| `plan.card.doneToday` / `.set` / `.skip` | Done for today. / Set as today's ride / Skip |
| `plan.end.title` / `.allTitle` | Plan complete / Plan complete — every ride done! |
| `plan.end.line` | You rode {done} of {total} rides of {name}. |
| `plan.end.another` / `.close` | Choose another plan / Close the finished plan |
| `plan.toast.set` / `.skipped` | Today's ride: {name} / Skipped: {name} |
| `plan.toast.done` / `.finished` | Plan ride {n} of {total} done. / Training plan complete! |

2.9.0, the ready-made mixed plans (`js/core/ready-plans.js`, §7.51): they follow the ride plans in the list (only
Strength basics without the bike), and "Start this plan" makes them a plan of yours.

| Key | Text |
|---|---|
| `plan.legs-cycling.name` / `plan.legs-cycling.short` | Stronger legs for cycling / Stronger legs |
| `plan.legs-cycling.desc` | Two rides and two strength days a week: steady rides that grow longer and harder, legs and glutes, then bands and dumbbells, and core. |
| `plan.strength-basics.name` / `plan.strength-basics.short` | Strength basics / Strength basics |
| `plan.strength-basics.desc` | Three short workouts a week, no bike needed: full body, core, and legs and glutes, with one more round from week 3. |
| `plan.ready.moreWeeks` | {weeks} · one more round |
| `plan.ready.leadNoBike` | A ready-made plan lays out your workouts for a few weeks, on the days you choose. |
| `plan.ready.facts` / `plan.ready.weeksN` | {weeks} weeks · {n} days a week / Weeks {from}–{to} |
| `plan.ready.days` / `plan.ready.first` | Training days / First day: {date}. |
| `plan.ready.busy` | You follow {name}. Stop it first to start another ride plan. |
| `plan.ready.needsBike` / `plan.ready.added` | This plan has rides, so it needs the bike. / “{name}” is in your plans. |
| `plan.ready.note` | It becomes one of your plans: Up next shows each day's workout, and you can change it, share it or put it in your calendar. A missed day moves nothing. |

### 9.18 Coach pick (1.3, §7.27)

The card on Ride home (`js/ui/coach-card.js`) and the reasons `js/ride/coach.js` gives, one per rule of §7.27:

| Key | Text |
|---|---|
| `coach.title` / `coach.pick` | Coach pick / {level} · {name} · {min} min |
| `coach.level.easy` / `.steady` / `.hard` | Easy today / Steady today / Hard today |
| `coach.ride` / `coach.notToday` / `coach.set` | Ride this / Not today / Up next: {name}. |
| `coach.why.first` / `.new` / `.back` | Start easy and find a pace you like. / A steady half hour builds the habit. / Welcome back: ease in with a steady ride. |
| `coach.why.hardYesterday` / `.hardDays` / `.tired` | You rode hard yesterday. / Two hard days in a row: keep it light today. / Fatigue is high: keep today easy. |
| `coach.why.week` (`.one`) | {min} minutes left this week — {n} days to go. (`.one`: {min} minutes left this week — today's the last day.) |
| `coach.why.fresh` / `.rested` / `.steady` | You're fresh: time for some effort. / After two easier days, time for some effort. / A steady ride keeps the wheel turning. |
| `coach.wo.steady` / `coach.wo.steadyNote` | Steady {n} / Steady, comfortable pedalling to catch up on your week. {n} minutes. |

### 9.19 Scenic video rides (1.5, §5.1.5–5.1.6, §5.2.9, 5.2.11, §7.34)

| Key | Text |
|---|---|
| `video.chip` | Video… |
| `video.title` | Scenic video |
| `video.lead` | A YouTube cycling video that speeds up and slows down with your pedalling. Needs internet, and YouTube may show ads. |
| `video.link` | YouTube link |
| `video.linkPh` | https://youtu.be/… |
| `video.linkHint` | In YouTube, tap Share, then Copy link, and paste it here. |
| `video.use` | Use this video |
| `video.err.notYoutube` | That isn't a YouTube link. |
| `video.err.noVideo` | That link doesn't open one video. Copy the link of the video itself. |
| `video.recent` | Recent videos |
| `video.untitled` | YouTube video {id} |
| `video.remove` | Remove |
| `video.removeAria` | Remove {title} |
| `video.off` | No video |
| `video.speed` | Video speed |
| `video.speedHelp` | How fast the ride in the video goes. Pedal this fast and it plays at normal speed; faster speeds it up. |
| `video.setToast` | The video plays on your next ride. |
| `video.offToast` | Your next ride has no video. |
| `video.page` | Video |
| `video.sound` | Sound |
| `video.soundAria` | Video sound |
| `video.loading` | Loading the video… |
| `video.pedal` | Pedal to play the video. |
| `video.paused` | The video waits while your ride is paused. |
| `video.playing` | Playing at normal speed |
| `video.playingRate` | Playing at {rate}× |
| `video.single` | This video plays at one speed only. |
| `video.hand.label` | Speed |
| `video.hand.auto` | Follows you |
| `video.hand.autoChip` | Auto |
| `video.hand.normal` | Normal |
| `video.hand.pct` | {pct} % |
| `video.hand.slower` | Video slower |
| `video.hand.faster` | Video faster |
| `video.hand.playing` | Playing at {rate}×, set by you |
| `video.ended` | The video has ended. |
| `video.small` | Make the window taller to see the video. |
| `video.again` | Play again |
| `video.choose` | Choose another video |
| `video.offline.title` | No internet connection |
| `video.offline.body` | The video needs internet. Your ride goes on without it, and the video loads once you're online again. |
| `video.failed.title` | YouTube didn't load |
| `video.failed.body` | Your ride goes on without the video. Check your internet connection, then try again. |
| `video.blocked.title` | This video can't play here |
| `video.blocked.body` | Its owner may allow it only on YouTube, or it may be private or removed. Your ride goes on — choose another video. |
| `video.missing.title` | This video isn't available |
| `video.missing.body` | It may be private or removed. Your ride goes on — choose another video. |
| `video.broken.title` | The video stopped |
| `video.broken.body` | The YouTube player ran into a problem. Your ride goes on — try again, or choose another video. |
| `video.srError` | The video can't play. Your ride goes on. |

### 9.20 Exercises and library names (2.0)
*Pre-numbered by the 2.0 scaffold; written by F1 — the F1 block of `js/i18n/en.js`: exercise names, tips and voice
forms, the library workouts' names and notes, the equipment, band and area words. Every key here is word for word
what `js/i18n/en.js` holds (`tests/strings.test.mjs`); the blocks' namespaces are listed at their head
(`tests/i18n-keys.test.mjs`).*

The 20 exercises of 2.0 (ids as the build plan's §8.4; `js/core/exercises.js`) each have a name, three tips — one sentence of at
most 70 characters with a full stop, the exercise sheet's How to (§5.14) — and a spoken form, `.voice`: the plural
people say ("Next: push-ups, 12."), used by the player's voice lines (§9.24). The four library workouts
(`js/core/strength-library.js`) have a name (at most 40 characters) and a note (at most 200); their minutes are the
estimate's, never written in the copy: 7-minute circuit about 8 min, Full body circuit about 16 min, Core 10 about
10 min, Band upper body about 23 min. Equipment words come twice: `equip.<kind>` on chips and tags ("Body weight",
"Door anchor") and `equip.short.<kind>` inside a line ("23 min · 6 exercises · band, door anchor"). A band reads
"Red · Medium" — its colour and its level, never the colour alone and never kilograms. `exc.area.mobility` is the
Stretch chip. `tests/exercises.test.mjs` checks this table against `en.js` both ways.

**Exercises**

| Key | Text |
|---|---|
| `ex.bodyweight-squat.name` | Bodyweight squat |
| `ex.bodyweight-squat.cue.1` | Feet shoulder-width apart, toes slightly out. |
| `ex.bodyweight-squat.cue.2` | Hips back and down, chest up. |
| `ex.bodyweight-squat.cue.3` | Knees follow the toes, whole foot on the floor. |
| `ex.bodyweight-squat.voice` | squats |
| `ex.reverse-lunge.name` | Reverse lunge |
| `ex.reverse-lunge.cue.1` | Step back and lower the back knee towards the floor. |
| `ex.reverse-lunge.cue.2` | Keep the front knee over the middle of the foot. |
| `ex.reverse-lunge.cue.3` | Push up through the front heel. |
| `ex.reverse-lunge.voice` | reverse lunges |
| `ex.glute-bridge.name` | Glute bridge |
| `ex.glute-bridge.cue.1` | Feet flat, heels close to the hips. |
| `ex.glute-bridge.cue.2` | Squeeze your glutes to lift the hips. |
| `ex.glute-bridge.cue.3` | Ribs down, no arch in the lower back. |
| `ex.glute-bridge.voice` | glute bridges |
| `ex.wall-sit.name` | Wall sit |
| `ex.wall-sit.cue.1` | Back flat against the wall. |
| `ex.wall-sit.cue.2` | Knees at about 90 degrees, above the ankles. |
| `ex.wall-sit.cue.3` | Breathe steadily. |
| `ex.wall-sit.voice` | wall sit |
| `ex.push-up.name` | Push-up |
| `ex.push-up.cue.1` | Hands under the shoulders. |
| `ex.push-up.cue.2` | Body in one line, glutes tight. |
| `ex.push-up.cue.3` | Chest close to the floor, elbows about 45 degrees. |
| `ex.push-up.voice` | push-ups |
| `ex.knee-push-up.name` | Knee push-up |
| `ex.knee-push-up.cue.1` | Knees down, hips in line with the shoulders. |
| `ex.knee-push-up.cue.2` | Lower the chest between the hands. |
| `ex.knee-push-up.cue.3` | Push the floor away. |
| `ex.knee-push-up.voice` | knee push-ups |
| `ex.bench-dip.name` | Chair dip |
| `ex.bench-dip.cue.1` | Hands on a stable chair edge, fingers forward. |
| `ex.bench-dip.cue.2` | Lower until the elbows are at about 90 degrees. |
| `ex.bench-dip.cue.3` | Shoulders down, back close to the chair. |
| `ex.bench-dip.voice` | chair dips |
| `ex.plank.name` | Plank |
| `ex.plank.cue.1` | Elbows under the shoulders. |
| `ex.plank.cue.2` | Straight line from head to heels. |
| `ex.plank.cue.3` | Squeeze the glutes and keep breathing. |
| `ex.plank.voice` | plank |
| `ex.side-plank.name` | Side plank |
| `ex.side-plank.cue.1` | Elbow under the shoulder. |
| `ex.side-plank.cue.2` | Hips lifted, body in one line. |
| `ex.side-plank.cue.3` | Feet stacked or staggered. |
| `ex.side-plank.voice` | side plank |
| `ex.dead-bug.name` | Dead bug |
| `ex.dead-bug.cue.1` | Press the lower back into the floor. |
| `ex.dead-bug.cue.2` | Slowly extend the opposite arm and leg. |
| `ex.dead-bug.cue.3` | Breathe out as you reach. |
| `ex.dead-bug.voice` | dead bugs |
| `ex.bird-dog.name` | Bird dog |
| `ex.bird-dog.cue.1` | Hands under the shoulders, knees under the hips. |
| `ex.bird-dog.cue.2` | Reach the opposite arm and leg long. |
| `ex.bird-dog.cue.3` | Keep the hips level. |
| `ex.bird-dog.voice` | bird dogs |
| `ex.crunch.name` | Crunch |
| `ex.crunch.cue.1` | Knees bent, fingertips by the ears. |
| `ex.crunch.cue.2` | Curl the shoulders off the floor. |
| `ex.crunch.cue.3` | Breathe out on the way up, lower slowly. |
| `ex.crunch.voice` | crunches |
| `ex.mountain-climber.name` | Mountain climber |
| `ex.mountain-climber.cue.1` | High plank, hands under the shoulders. |
| `ex.mountain-climber.cue.2` | Drive the knees to the chest, alternating. |
| `ex.mountain-climber.cue.3` | Hips low and steady. |
| `ex.mountain-climber.voice` | mountain climbers |
| `ex.jumping-jack.name` | Jumping jack |
| `ex.jumping-jack.cue.1` | Jump the feet wide and the arms overhead. |
| `ex.jumping-jack.cue.2` | Land softly on the balls of the feet. |
| `ex.jumping-jack.cue.3` | Keep a steady rhythm. |
| `ex.jumping-jack.voice` | jumping jacks |
| `ex.high-knees.name` | High knees |
| `ex.high-knees.cue.1` | Run on the spot. |
| `ex.high-knees.cue.2` | Knees up to hip height. |
| `ex.high-knees.cue.3` | Pump the arms and stay tall. |
| `ex.high-knees.voice` | high knees |
| `ex.band-pull-apart.name` | Band pull-apart |
| `ex.band-pull-apart.cue.1` | Arms straight at shoulder height. |
| `ex.band-pull-apart.cue.2` | Pull the band to your chest by squeezing the shoulder blades. |
| `ex.band-pull-apart.cue.3` | Control the return. |
| `ex.band-pull-apart.voice` | band pull-aparts |
| `ex.banded-row.name` | Band row |
| `ex.banded-row.cue.1` | Anchor the band at chest height and step back. |
| `ex.banded-row.cue.2` | Pull the elbows back, chest tall. |
| `ex.banded-row.cue.3` | Squeeze the shoulder blades together. |
| `ex.banded-row.voice` | band rows |
| `ex.band-chest-press.name` | Band chest press |
| `ex.band-chest-press.cue.1` | Anchor the band behind you at chest height. |
| `ex.band-chest-press.cue.2` | Press the hands forward until the arms are straight. |
| `ex.band-chest-press.cue.3` | Staggered stance, core tight. |
| `ex.band-chest-press.voice` | band chest presses |
| `ex.band-overhead-press.name` | Band overhead press |
| `ex.band-overhead-press.cue.1` | Stand on the band, hands at the shoulders. |
| `ex.band-overhead-press.cue.2` | Press straight up. |
| `ex.band-overhead-press.cue.3` | Ribs down, don't arch your back. |
| `ex.band-overhead-press.voice` | band overhead presses |
| `ex.band-bicep-curl.name` | Band biceps curl |
| `ex.band-bicep-curl.cue.1` | Stand on the band, elbows by your sides. |
| `ex.band-bicep-curl.cue.2` | Curl up with the palms facing forward. |
| `ex.band-bicep-curl.cue.3` | Lower slowly. |
| `ex.band-bicep-curl.voice` | band curls |

**Library workouts** (keys `sw.<id>.name` and `sw.<id>.note`; one row per workout id)

| Workout | Name | Note |
|---|---|---|
| st-7min | 7-minute circuit | Twelve classic exercises, 30 seconds each, with short rests in between. You need a chair and a wall. |
| st-full-body | Full body circuit | Three rounds of six exercises for legs, arms and core. A mat helps. |
| st-core-10 | Core 10 | Two rounds for your core: holds, slow reaches and mountain climbers, on a mat. |
| st-band-upper | Band upper body | Band pulls and presses for back, chest, shoulders and arms, then a plank. The row and the chest press need a door anchor. |

**Equipment**

| Key | Text |
|---|---|
| `equip.none` | Body weight |
| `equip.band` | Band |
| `equip.miniband` | Mini-band |
| `equip.dumbbell` | Dumbbells |
| `equip.kettlebell` | Kettlebell |
| `equip.mat` | Mat |
| `equip.chair` | Chair |
| `equip.wall` | Wall |
| `equip.door` | Door anchor |
| `equip.bench` | Bench |
| `equip.towel` | Other equipment |
| `equip.short.none` | body weight |
| `equip.short.band` | band |
| `equip.short.miniband` | mini-band |
| `equip.short.dumbbell` | dumbbells |
| `equip.short.kettlebell` | kettlebell |
| `equip.short.mat` | mat |
| `equip.short.chair` | chair |
| `equip.short.wall` | wall |
| `equip.short.door` | door anchor |
| `equip.short.bench` | bench |
| `equip.short.towel` | other equipment |

**Bands**

| Key | Text |
|---|---|
| `band.color.yellow` | Yellow |
| `band.color.red` | Red |
| `band.color.green` | Green |
| `band.color.blue` | Blue |
| `band.color.black` | Black |
| `band.color.purple` | Purple |
| `band.color.orange` | Orange |
| `band.color.grey` | Grey |
| `band.color.pink` | Pink |
| `band.level.1` | Extra light |
| `band.level.2` | Light |
| `band.level.3` | Medium |
| `band.level.4` | Heavy |
| `band.level.5` | Extra heavy |

**Body areas**

| Key | Text |
|---|---|
| `exc.area.legs` | Legs |
| `exc.area.glutes` | Glutes |
| `exc.area.chest` | Chest |
| `exc.area.back` | Back |
| `exc.area.shoulders` | Shoulders |
| `exc.area.arms` | Arms |
| `exc.area.core` | Core |
| `exc.area.full` | Full body |
| `exc.area.cardio` | Cardio |
| `exc.area.mobility` | Stretch |
| `exc.area.neck` | Neck |
| `exc.area.hips` | Hips |
| `exc.area.knees` | Knees |
| `exc.area.ankles` | Ankles |

#### 9.20.1 Exercise pictures (2.0)
The F4 block of `js/i18n/en.js` (`fig.*`, §7.39): the name of a figure that is the picture itself (the player's stage,
the exercise sheet), and the captions of still pictures (start and end side by side; a hold shows one pose).
Thumbnails beside their exercise's name have no name of their own.

| Key | Text |
|---|---|
| `fig.aria` | {name}: a figure shows the movement. |
| `fig.start` / `fig.end` / `fig.hold` | Start / End / Hold |

#### 9.20.2 Exercises and library names of 2.1 (2.1)
*Pre-numbered by the 2.1 scaffold; written by F1 — the 2.1 F1 block of `js/i18n/en.js`: the names, tips and voice
forms of the 16 exercises of 2.1 and the names and notes of its 6 workouts, written as §9.20 writes 2.0's (the frozen
ids: `tests/exercises-2-1.mjs`).*

The 16 exercises of 2.1 — stretches, mini-band, dumbbells and the kettlebell — follow §9.20's rules: a name, three tips
of at most 70 characters, each one sentence with a full stop, and a spoken form, `.voice`, the plural people say
("Next: goblet squats, 10."). A static stretch is a hold and is spoken in the singular ("hip flexor stretch"), like the
plank. A proper name keeps its capital ("Romanian deadlifts"). The six library workouts of 2.1 have a name (at most 40
characters) and a note (at most 200). Their minutes are the estimate's and never appear in the copy: Legs and glutes
about 19 min, Band lower body about 22 min, Dumbbell full body about 30 min, Kettlebell 15 about 14 min, Warm-up before
riding about 4 min, Stretch after riding about 6 min. The equipment, band and area words are §9.20's. (2.12 adds
Full stretch after a ride about 13 min, §9.47; 2.13.2 Yoga flow about 15 min, §9.50; 2.13.3 Pilates core about 15 min, §9.51.)
`tests/exercises.test.mjs` checks this table against the 2.1 F1 block of `en.js` in both directions.

**Exercises**

| Key | Text |
|---|---|
| `ex.calf-raise.name` | Calf raise |
| `ex.calf-raise.cue.1` | Rise high onto the balls of the feet. |
| `ex.calf-raise.cue.2` | Pause for a moment at the top. |
| `ex.calf-raise.cue.3` | Lower the heels slowly. |
| `ex.calf-raise.voice` | calf raises |
| `ex.burpee.name` | Burpee |
| `ex.burpee.cue.1` | Squat, hands down, then jump the feet back. |
| `ex.burpee.cue.2` | Chest to the floor, or hold a plank. |
| `ex.burpee.cue.3` | Jump the feet in, then jump up. |
| `ex.burpee.voice` | burpees |
| `ex.cat-cow-stretch.name` | Cat-cow |
| `ex.cat-cow-stretch.cue.1` | On all fours, hands under the shoulders, knees under the hips. |
| `ex.cat-cow-stretch.cue.2` | Round the back up, then let the belly drop and look up. |
| `ex.cat-cow-stretch.cue.3` | Move slowly with your breath. |
| `ex.cat-cow-stretch.voice` | cat-cows |
| `ex.worlds-greatest-stretch.name` | World's greatest stretch |
| `ex.worlds-greatest-stretch.cue.1` | Long lunge, both hands inside the front foot. |
| `ex.worlds-greatest-stretch.cue.2` | Rotate towards the front leg and reach up to the ceiling. |
| `ex.worlds-greatest-stretch.cue.3` | Put the back knee down if you need to. |
| `ex.worlds-greatest-stretch.voice` | world's greatest stretches |
| `ex.kneeling-hip-flexor-stretch.name` | Kneeling hip flexor stretch |
| `ex.kneeling-hip-flexor-stretch.cue.1` | Half-kneel with a cushion under the back knee. |
| `ex.kneeling-hip-flexor-stretch.cue.2` | Tuck the pelvis and squeeze the back glute. |
| `ex.kneeling-hip-flexor-stretch.cue.3` | Shift forward gently until you feel the stretch. |
| `ex.kneeling-hip-flexor-stretch.voice` | hip flexor stretch |
| `ex.hamstring-stretch.name` | Hamstring stretch |
| `ex.hamstring-stretch.cue.1` | Lie on your back, a towel or band around one foot. |
| `ex.hamstring-stretch.cue.2` | Raise that leg with the knee almost straight. |
| `ex.hamstring-stretch.cue.3` | Pull gently, never into pain. |
| `ex.hamstring-stretch.voice` | hamstring stretch |
| `ex.banded-squat.name` | Band squat |
| `ex.banded-squat.cue.1` | Stand on the band, hands at the shoulders. |
| `ex.banded-squat.cue.2` | Sit the hips back and down, chest up. |
| `ex.banded-squat.cue.3` | Push the knees out over the toes. |
| `ex.banded-squat.voice` | band squats |
| `ex.banded-glute-bridge.name` | Mini-band glute bridge |
| `ex.banded-glute-bridge.cue.1` | Mini-band just above the knees, feet flat. |
| `ex.banded-glute-bridge.cue.2` | Press the knees out against the band. |
| `ex.banded-glute-bridge.cue.3` | Lift the hips and squeeze for two seconds. |
| `ex.banded-glute-bridge.voice` | mini-band glute bridges |
| `ex.banded-lateral-walk.name` | Band lateral walk |
| `ex.banded-lateral-walk.cue.1` | Mini-band above the knees or around the ankles. |
| `ex.banded-lateral-walk.cue.2` | Stay in a half squat, toes pointing forward. |
| `ex.banded-lateral-walk.cue.3` | Take small steps and keep the band tight. |
| `ex.banded-lateral-walk.voice` | band lateral walks |
| `ex.goblet-squat.name` | Goblet squat |
| `ex.goblet-squat.cue.1` | Hold the weight at your chest, elbows down. |
| `ex.goblet-squat.cue.2` | Sit down between your heels. |
| `ex.goblet-squat.cue.3` | Chest up, knees out. |
| `ex.goblet-squat.voice` | goblet squats |
| `ex.dumbbell-romanian-deadlift.name` | Dumbbell Romanian deadlift |
| `ex.dumbbell-romanian-deadlift.cue.1` | Soft knees, hinge at the hips. |
| `ex.dumbbell-romanian-deadlift.cue.2` | Let the dumbbells slide down the front of the thighs. |
| `ex.dumbbell-romanian-deadlift.cue.3` | Keep the back flat and squeeze the glutes to stand tall. |
| `ex.dumbbell-romanian-deadlift.voice` | Romanian deadlifts |
| `ex.one-arm-dumbbell-row.name` | One-arm dumbbell row |
| `ex.one-arm-dumbbell-row.cue.1` | Hand and knee on a chair, back flat. |
| `ex.one-arm-dumbbell-row.cue.2` | Pull the dumbbell up towards your hip. |
| `ex.one-arm-dumbbell-row.cue.3` | Don't twist the torso. |
| `ex.one-arm-dumbbell-row.voice` | one-arm rows |
| `ex.dumbbell-floor-press.name` | Dumbbell floor press |
| `ex.dumbbell-floor-press.cue.1` | Lie on your back, knees bent, feet flat. |
| `ex.dumbbell-floor-press.cue.2` | Lower until the upper arms touch the floor. |
| `ex.dumbbell-floor-press.cue.3` | Press up, wrists over the elbows. |
| `ex.dumbbell-floor-press.voice` | floor presses |
| `ex.standing-dumbbell-press.name` | Standing dumbbell shoulder press |
| `ex.standing-dumbbell-press.cue.1` | Stand tall, dumbbells at the shoulders. |
| `ex.standing-dumbbell-press.cue.2` | Press overhead until the arms are by the ears. |
| `ex.standing-dumbbell-press.cue.3` | Squeeze the glutes and keep the ribs down. |
| `ex.standing-dumbbell-press.voice` | shoulder presses |
| `ex.bicep-curl.name` | Dumbbell biceps curl |
| `ex.bicep-curl.cue.1` | Elbows pinned to your sides. |
| `ex.bicep-curl.cue.2` | Curl up with the palms facing up. |
| `ex.bicep-curl.cue.3` | No swinging, lower slowly. |
| `ex.bicep-curl.voice` | dumbbell curls |
| `ex.kettlebell-swing.name` | Kettlebell swing |
| `ex.kettlebell-swing.cue.1` | Hinge at the hips and swing the bell back between your legs. |
| `ex.kettlebell-swing.cue.2` | Snap the hips forward so the bell floats to chest height. |
| `ex.kettlebell-swing.cue.3` | Arms relaxed, glutes tight at the top. |
| `ex.kettlebell-swing.voice` | kettlebell swings |

**Library workouts** (keys `sw.<id>.name` and `sw.<id>.note`; one row per workout id)

| Workout | Name | Note |
|---|---|---|
| st-legs | Legs and glutes | Squats, lunges, bridges, a wall sit and calf raises for strong legs on the bike. You need a wall. |
| st-band-lower | Band lower body | Squats, bridges and side steps with a band and a mini-band, then lunges and calf raises. |
| st-dumbbell | Dumbbell full body | Squats, rows, presses, deadlifts and curls with your dumbbells. The row needs a chair. |
| st-kettlebell | Kettlebell 15 | Ten rounds of swings, 20 seconds on and 40 seconds off, then goblet squats with the same kettlebell. |
| st-warmup | Warm-up before riding | Get your legs, hips and back moving before you get on the bike. A mat helps. |
| st-stretch | Stretch after riding | Gentle stretches for your back, hips and hamstrings after your ride, then slow glute bridges. A mat helps. |

### 9.21 Workouts tab (2.0)
The H9 block of `js/i18n/en.js`: the Workouts tab and its sub-lists, "What do you have at home?", the catalogue, the
exercise sheet's chrome and the workout page (§5.13, §5.14). Counts and times are typed values nested in the lines
(`js/ui/workouts-model.js`), so no sentence holds two counts: {time} is `wt.min` / `wt.hours` / `wt.hoursMin` or
`wt.under1`; {exercises}, {sets}, {reps}, {rounds} are the `wt.count.*` lines; {equipment} is one equipment word
(`equip.short.*`, §9.20) or two joined by `wt.equip.two` — a tile's (`exc.tile`) the exercise's `equip.*` word, or
for one that takes either kind that word and an `equip.short.*` one joined by `exc.equipOr` ("Dumbbells or
kettlebell"); {load} is `format.fmtLoad` ("2 × 8 kg", never a literal unit) or a band (`wp.band`, `wp.bandLevel`
with the `band.color.*` and `band.level.*` words); {rest} is a clock time; {side} only switches "each side" on. The
chips reuse F1's equipment words, except the plural "Bands" and "Nothing".

| Key | Text |
|---|---|
| `wt.menu` | More |
| `wt.menu.options` | Workout options |
| `wt.menu.equipment` | My equipment |
| `wt.menu.counting` | How workouts count |
| `wt.mine` | My workouts |
| `wt.mine.lead` | The bike workouts you made, in steps of knob level and cadence. |
| `wt.mine.empty` | You haven't made a bike workout yet. |
| `wt.mine.bike` | My bike workouts |
| `wt.seeAll` | See all ({n}) |
| `wt.library` | Library |
| `wt.lib.bike` | Bike workouts |
| `wt.seg.strength` | Strength |
| `wt.seg.bike` | Bike |
| `wt.filter.all` | All |
| `wt.exercises` | Exercises |
| `wt.plans` | Plans |
| `wt.plans.title` | Training plans |
| `wt.startAria` | Start {name} |
| `wt.rideAria` | Ride {name} |
| `wt.busy` | Another activity is running. Finish it first. |
| `wt.meta.strength` | {time} · {exercises}[ · {equipment}] |
| `wt.meta.bike` | {time} · bike[ · knob {knob}] |
| `wt.equip.two` | {a}, {b} |
| `wt.min` | {n} min |
| `wt.min.one` | 1 min |
| `wt.hours` | {n} h |
| `wt.hours.one` | 1 h |
| `wt.hoursMin` | {hours} {min} |
| `wt.under1` | Under 1 min |
| `wt.count.exercises` | {n} exercises |
| `wt.count.exercises.one` | 1 exercise |
| `wt.count.sets` | {n} sets |
| `wt.count.sets.one` | 1 set |
| `wt.count.reps` | {n} reps |
| `wt.count.reps.one` | 1 rep |
| `wt.count.rounds` | {n} rounds |
| `wt.count.rounds.one` | 1 round |
| `wt.count.plans` | {n} plans |
| `wt.count.plans.one` | 1 plan |
| `wt.kinds.none` | Body weight |
| `wt.kinds.band` | bands |
| `wt.kinds.miniband` | mini-bands |
| `wt.kinds.dumbbell` | dumbbells |
| `wt.kinds.kettlebell` | kettlebells |
| `wt.kit.title` | What do you have at home? |
| `wt.kit.lead` | Tap what you can use. Body-weight workouts need nothing. |
| `wt.kit.bands` | Bands |
| `wt.kit.nothing` | Nothing |
| `wt.kit.saved` | Saved. You can change it in My equipment, in the Workouts menu. |
| `wt.kit.readonly` | Your library was saved by a newer Momentum, so it can't be changed here. |
| `wt.kit.full` | Your library is too big to save this. |
| `exc.search` | Search exercises |
| `exc.filter.equip` | Equipment |
| `exc.filter.area` | Body area |
| `exc.none` | No exercise matches these filters. |
| `exc.clear` | Clear filters |
| `exc.tile` | {equipment} · {dose} |
| `exc.equipOr` | {a} or {b} |
| `exc.dose.reps` | {sets} × {reps} |
| `exc.dose.time` | {sets} × {time} |
| `exc.eachSide` | Each side |
| `exc.usual` | Usual |
| `exc.usual.reps` | {sets} × {reps}[{side} each side][ · rest {rest}] |
| `exc.usual.time` | {sets} × {time}[{side} each side][ · rest {rest}] |
| `exc.howTo` | How to |
| `exc.variants` | Easier and harder |
| `exc.easier` | Easier · {name} |
| `exc.harder` | Harder · {name} |
| `exc.backTo` | Back to {name} |
| `exc.pause` | Pause the animation |
| `exc.play` | Play the animation |
| `exc.records` | Your records |
| `exc.best` | Best set |
| `exc.longest` | Longest hold |
| `exc.longestSet` | Longest set |
| `exc.heaviest` | Heaviest |
| `exc.last` | Last time |
| `exc.rec.line` | {value} · {day} |
| `exc.rec.repsList` | {list} reps |
| `exc.safety` | Start light. Stop if anything hurts. |
| `wp.head` | {time} · {exercises} · {sets} |
| `wp.about` | About {time} |
| `wp.lastDone` | Last done {day} · {clock} |
| `wp.day.today` | today |
| `wp.day.yesterday` | yesterday |
| `wp.needs` | Needs {equipment}: not in My equipment yet. You can still start it. |
| `wp.more` | More |
| `wp.less` | Less |
| `wp.block.circuit` | Circuit · {rounds}[ · rest {rest} between rounds] |
| `wp.block.sets` | Sets |
| `wp.block.intervals` | Intervals · {rounds}[ · rest {rest} between rounds] |
| `wp.block.superset` | Superset · {rounds}[ · rest {rest} after each round] |
| `wp.block.warmup` | Warm-up · about {time} |
| `wp.block.cooldown` | Cool-down · about {time} |
| `wp.restBetween` | {time} rest between exercises |
| `wp.dose.reps` | {reps}[{side} each side][ · {load}][ · rest {rest}] |
| `wp.dose.time` | {time}[{side} each side][ · {load}][ · rest {rest}] |
| `wp.dose.setsReps` | {sets} × {reps}[{side} each side][ · {load}][ · rest {rest}] |
| `wp.dose.setsTime` | {sets} × {time}[{side} each side][ · {load}][ · rest {rest}] |
| `wp.band` | {colour} · {level} |
| `wp.bandLevel` | {level} band |
| `wp.start` | Start workout |
| `wp.missing` | This workout isn't on this phone. |
| `wp.toWorkouts` | Open Workouts |

### 9.22 Editor and equipment (2.1)
The 2.1 H5 block of `js/i18n/en.js` (§5.15, §7.36.1): the editor (`sed.*`), the picker (`picker.*`), a block's menu
(`blockmenu.*`), your own exercises (`myex.*`) and the My equipment sheet (`equipSheet.*`). The equipment, colour and
strength names stay F1's (§9.20); the footer's estimate is `wp.head` with the `wt.*` values of §9.21; the leave question
reuses `wo.my.leave.*` and a copy's name `wo.my.copyName` (§9.15). {block} is a main block's number; {format} a
`sed.format.*` name; {dose} a row's dose (`wp.dose.*`); {time} an estimate (`wt.min` …); {load} `format.fmtLoad` or a
band; {names}, {a}, {b} names joined two by two; {n} a count (with its `.one` twin).

| Key | Text |
|---|---|
| `sed.titleNew` | New workout |
| `sed.titleEdit` | Edit workout |
| `sed.howRun` | How should it run? |
| `sed.howRunLead` | You can change it later, block by block. |
| `sed.continue` | Continue |
| `sed.format.circuit` | Circuit |
| `sed.format.circuitSub` | Every exercise once, round after round, with short rests. |
| `sed.format.sets` | Sets |
| `sed.format.setsSub` | All sets of one exercise, then the next. |
| `sed.format.intervals` | Intervals |
| `sed.format.intervalsSub` | Work and rest by the clock. Tabata is 20 s on, 10 s off, 8 times. |
| `sed.format.superset` | Superset |
| `sed.format.supersetSub` | Two exercises back to back, then a rest. |
| `sed.name` | Name |
| `sed.nameHint` | Up to 40 characters. |
| `sed.note` | Note |
| `sed.noteHint` | Optional. |
| `sed.addWarmup` | Add warm-up |
| `sed.addBlock` | Add block |
| `sed.addCooldown` | Add cool-down |
| `sed.addExercise` | Add exercise |
| `sed.block` | Block {block} · {format} |
| `sed.warmup` | Warm-up |
| `sed.cooldown` | Cool-down |
| `sed.blockMenu` | Options for {block} |
| `sed.rounds` | Rounds |
| `sed.restMoves` | Rest between exercises |
| `sed.restRounds` | Rest between rounds |
| `sed.restAfterRound` | Rest after each round |
| `sed.work` | Work |
| `sed.rest` | Rest |
| `sed.turns` | The exercises take turns, one per interval. |
| `sed.setsHint` | Tap an exercise for its sets, reps and rest. |
| `sed.exAria` | {name}, {dose} |
| `sed.up` | Move {name} up |
| `sed.down` | Move {name} down |
| `sed.movedUp` | {name} moved up. |
| `sed.movedDown` | {name} moved down. |
| `sed.blockUp` | {block} moved up. |
| `sed.blockDown` | {block} moved down. |
| `sed.added` | Added {name}. |
| `sed.replaced` | Now {name}. |
| `sed.removed` | {name} removed |
| `sed.blockRemoved` | Block deleted |
| `sed.totalNone` | No exercises yet |
| `sed.saved` | Workout saved |
| `sed.err.name` | Give your workout a name. |
| `sed.err.none` | Add at least one exercise. |
| `sed.err.emptyBlock` | Block {block} has no exercises. Add one, or delete the block. |
| `sed.err.emptyWarmup` | The warm-up has no exercises. Add one, or delete it. |
| `sed.err.emptyCooldown` | The cool-down has no exercises. Add one, or delete it. |
| `sed.err.tooMany` | A workout holds up to 40 exercises. |
| `sed.err.tooManySets` | A workout holds up to 300 sets, each side counted. |
| `sed.err.tooLong` | A workout lasts up to 3 hours. This one takes about {time}. |
| `sed.full` | You have 50 strength workouts, the most Momentum keeps. Delete one to make room. |
| `sed.newWorkout` | New workout |
| `sed.new.title` | New |
| `sed.new.strength` | Strength workout |
| `sed.new.strengthSub` | Exercises with sets, reps or seconds. |
| `sed.new.bike` | Bike workout |
| `sed.new.bikeSub` | A ride in steps: knob level and cadence. |
| `sed.copy` | Copy to my workouts |
| `sed.duplicate` | Duplicate |
| `sed.replace` | Replace |
| `sed.remove` | Remove |
| `sed.addTo.new` | New strength workout |
| `sed.dose.title` | Exercise |
| `sed.dose.howTo` | How to |
| `sed.dose.measure` | Measure |
| `sed.dose.reps` | Reps |
| `sed.dose.time` | Time |
| `sed.dose.sets` | Sets |
| `sed.dose.setsByRounds` | Set by the rounds: {rounds} |
| `sed.dose.byBlock` | The block's Work and Rest time this exercise. |
| `sed.dose.perSide` | per side |
| `sed.dose.eachSide` | Each side |
| `sed.dose.eachSideSub` | Left, then right, each its own set. |
| `sed.dose.weight` | Weight |
| `sed.dose.noWeight` | No weight |
| `sed.dose.noWeights` | Add your weights in My equipment to pick them here. |
| `sed.dose.otherWeight` | Another weight |
| `sed.dose.pair` | Two dumbbells |
| `sed.dose.pairSub` | One in each hand. |
| `sed.dose.band` | Band |
| `sed.dose.miniband` | Mini-band |
| `sed.dose.noBand` | No band chosen |
| `sed.dose.noBands` | Add your bands in My equipment to pick one here. |
| `sed.dose.noMinibands` | Add your mini-bands in My equipment to pick one here. |
| `sed.dose.restAfter` | Rest after each set |
| `sed.dose.last` | Last time: {sets}[ · {load}] · {day} |
| `picker.title` | Add exercise |
| `picker.own` | Your own exercise |
| `picker.ownSub` | Make one, with its name and the picture it looks like. |
| `picker.info` | How to do {name} |
| `picker.add` | Add to workout |
| `picker.addTo` | Add to a workout… |
| `blockmenu.format` | Change format |
| `blockmenu.duplicate` | Duplicate block |
| `blockmenu.up` | Move up |
| `blockmenu.down` | Move down |
| `blockmenu.delete` | Delete block |
| `myex.menu` | Your own exercises |
| `myex.listTitle` | Your own exercises |
| `myex.lead` | Exercises you make yourself, to use in your workouts. They stay on this phone. |
| `myex.empty` | You haven't made an exercise yet. |
| `myex.new` | New exercise |
| `myex.newTitle` | Your own exercise |
| `myex.editTitle` | Edit exercise |
| `myex.name` | Name |
| `myex.nameHint` | Up to 40 characters. |
| `myex.err.name` | Give your exercise a name. |
| `myex.equipment` | Equipment |
| `myex.equip.other` | Other |
| `myex.looksLike` | Looks like |
| `myex.looksLikeHint` | The picture the player shows for it. |
| `myex.more` | More… |
| `myex.less` | Fewer |
| `myex.pattern.squat` | Squat |
| `myex.pattern.hinge` | Hinge |
| `myex.pattern.lunge` | Lunge |
| `myex.pattern.push` | Push |
| `myex.pattern.pull` | Pull |
| `myex.pattern.press` | Press |
| `myex.pattern.plank` | Plank |
| `myex.pattern.carry` | Carry |
| `myex.pattern.jump` | Jump |
| `myex.pattern.stretch` | Stretch |
| `myex.areas` | Areas (optional) |
| `myex.tips` | Tips (optional) |
| `myex.tipN` | Tip {number} |
| `myex.full` | You have 50 exercises of your own, the most Momentum keeps. |
| `myex.tag` | Yours |
| `myex.editAria` | Edit {name} |
| `myex.deleteAria` | Delete {name} |
| `myex.deleteConfirm` | Delete {name}? |
| `myex.deleteOk` | Delete exercise |
| `myex.inUseTitle` | {name} is in use |
| `myex.inUse` | Used in {names}. Remove it there first. |
| `myex.list.two` | {a} and {b} |
| `myex.list.more` | {a}, {b} |
| `equipSheet.title` | My equipment |
| `equipSheet.lead` | Body-weight exercises need nothing. Tell us what else you have, and we'll show the exercises and weights that fit. |
| `equipSheet.chair` | Chair or bench |
| `equipSheet.door` | Door anchor for bands |
| `equipSheet.bands` | Bands |
| `equipSheet.minibands` | Mini-bands |
| `equipSheet.dumbbells` | Dumbbells |
| `equipSheet.kettlebells` | Kettlebells |
| `equipSheet.addBand` | Add a band |
| `equipSheet.addMiniband` | Add a mini-band |
| `equipSheet.editBandTitle` | Edit band |
| `equipSheet.editMiniband` | Edit mini-band |
| `equipSheet.editBand` | Edit {band} |
| `equipSheet.deleteBand` | Delete {band} |
| `equipSheet.bandRemoved` | Band removed |
| `equipSheet.bandLabel` | {band} · {label} |
| `equipSheet.colour` | Colour |
| `equipSheet.strength` | Strength |
| `equipSheet.label` | Label (optional) |
| `equipSheet.labelHint` | Up to 20 characters, such as what is printed on it. |
| `equipSheet.bandsFull` | You have 8 bands, the most Momentum keeps. |
| `equipSheet.minibandsFull` | You have 6 mini-bands, the most Momentum keeps. |
| `equipSheet.weightsFull` | That is the most weights Momentum keeps. Tap one to take it off. |
| `equipSheet.pairs` | I have them in pairs |
| `equipSheet.other` | Other… |
| `equipSheet.otherTitle` | Another weight |
| `equipSheet.otherAdd` | Add |
| `equipSheet.onlyMine` | Only what I have |
| `equipSheet.onlyMineSub` | Hides what needs bands or weights that aren't in My equipment. |
| `equipSheet.noneFits` | Nothing here fits your equipment yet. Turn off Only what I have to see everything. |
| `equipSheet.needs` | needs {equipment} |
| `equipSheet.sum.bands` | {n} bands |
| `equipSheet.sum.bands.one` | 1 band |
| `equipSheet.sum.minibands` | {n} mini-bands |
| `equipSheet.sum.minibands.one` | 1 mini-band |
| `equipSheet.sum.dumbbells` | {n} dumbbells |
| `equipSheet.sum.dumbbells.one` | 1 dumbbell |
| `equipSheet.sum.kettlebells` | {n} kettlebells |
| `equipSheet.sum.kettlebells.one` | 1 kettlebell |
| `equipSheet.sum.two` | {a} · {b} |
| `equipSheet.sum.none` | Body weight only |

### 9.23 Player screen and workout options (2.0)
The H8 block of `js/i18n/en.js`: what the player shows (§5.16, §7.37) — `js/ui/strength-live.js` turns the engine's
stats into these lines (`playerModel`), and `js/ui/views/train.js` draws them — and the Workout options sheet. CSS
uppercases the overlines ("SET 2 OF 3 · ROUND 1 OF 3"; the round part is dropped when the line would pass 200 px, a
single set of a single round reads "Warm-up", "Cool-down" or "Exercise 3 of 12"). {name} is an exercise's name
(`ex.<id>.name`, your own exercise as typed); after "Your" in `sp.gap.set` it is the spoken form (`ex.<id>.voice`:
"Your plank ended at 0:30"). {time} is a clock ("0:30", "12:40") — in `sp.left` whole minutes ("11 min"), in the
accessible names `sp.sr.clock` and `sp.sr.rest` a length in words ("45 seconds") —, {low} and {high} are clocks, {gap}
a length in words ("1 minute 30 seconds"); loads reach {value} and {what} through `format.fmtLoad` ("8 kg",
"2 × 8 kg"), never a unit in a template; a band reads `sp.band` "Red · Medium" or, with no band of the rider's listed
yet, `sp.bandLevel` "Medium band". Lines are joined with " · " (the target "12 reps · 8 kg · Left", the next-up line).
After an away of 10 s or more the toast is `sp.gap.set` when a set ended meanwhile, `sp.gap.rest` when a rest did,
else `sp.gap.wait` (also when what ran out was the get-ready or a side switch); it shows once, on the screen the rider
came back to — never on a step that began by itself after it. The `sp.sr.*` lines are accessible names, never shown:
the work card's (refreshed at most every 5 s; the rest's moves in 5 s steps), the Done button's, the controls'.
#sr-live is never the view's: it gets the voice lines of §9.24 for set starts, switch sides, rests, paused / resumed,
the idle pause and done (js/ui/strength-audio.js), never a countdown. The player reuses `hold.label` (Hold to finish),
`short.title` / `short.discard` / `short.save` (under 60 s of active time), `run.discard.toast` and `run.wake`
(§9.23.1), `common.undo`, `common.on` / `common.off` and `fig.aria` (the stage's figure).

| Key | Text |
|---|---|
| `sp.ready` / `sp.switch` / `sp.welcomeBack` / `sp.doneTitle` | Get ready / Switch sides / Welcome back / Workout done |
| `sp.set` / `sp.round` / `sp.setRound` | Set {n} of {count} / Round {n} of {count} / Set {n} of {count} · Round {r} of {rounds} |
| `sp.exercise` / `sp.warmup` / `sp.cooldown` | Exercise {n} of {count} / Warm-up / Cool-down |
| `sp.rest` / `sp.restNext` / `sp.restRound` / `sp.restBlock` / `sp.restCooldown` | Rest / Rest · next exercise / Round {n} of {count} next / Rest · next block / Next: cool-down |
| `sp.left` / `sp.sub` | about {time} left / {exercise} · {left} |
| `sp.reps` / `sp.reps.one` / `sp.eachSide` / `sp.side.left` / `sp.side.right` | {n} reps / {n} rep / {amount} each side / Left / Right |
| `sp.band` / `sp.bandLevel` | {colour} · {level} / {level} band |
| `sp.last` / `sp.usual` | Last time: {value} / Usual: {dose} |
| `sp.dose.reps` / `sp.dose.reps.one` / `sp.dose.repsRange` / `sp.dose.time` / `sp.dose.timeRange` | {sets} × {n} reps / {sets} × {n} rep / {sets} × {low}–{high} reps / {sets} × {time} / {sets} × {low}–{high} |
| `sp.next` / `sp.nextUp` / `sp.nextUpPlain` | Next: {what} / Next · set {n} of {count} / Next |
| `sp.done` / `sp.doneEarly` / `sp.startsIn` / `sp.timeUp` / `sp.start` / `sp.startNow` | Done / Done early / Starts in / Time · tap Done / Start / Start now |
| `sp.autoEnds` | Ends on its own · tap to end now |
| `sp.ctl.back` / `sp.ctl.pause` / `sp.ctl.resume` / `sp.ctl.skip` / `sp.ctl.skipRest` | Back / Pause / Resume / Skip / Skip rest |
| `sp.minus15` / `sp.plus15` / `sp.minus15Aria` / `sp.plus15Aria` | −15 s / +15 s / 15 seconds less / 15 seconds more |
| `sp.did` / `sp.didSkipped` / `sp.fix` | {name} · set {n} of {count} / Skipped / Fix |
| `sp.skipped` / `sp.skippedSets` / `sp.skippedSets.one` | Set skipped / {n} sets skipped / {n} set skipped |
| `sp.keepOn` | Keep this screen on. If it goes off, the next exercise waits for you. |
| `sp.safety` | Start light. Stop if anything hurts. |
| `sp.gap.rest` | You were away for {gap}. The rest ended; {name} waits for you. |
| `sp.gap.wait` | You were away for {gap}. {name} waits for you. |
| `sp.gap.set` | You were away for {gap}. Your {name} ended at {time}: fix it below if you stopped early. |
| `sp.paused` / `sp.pausedSub` | Paused · {time} / {name} · exercise {n} of {count} |
| `sp.pausedIdle` / `sp.pausedRestored` | Paused after 5 minutes without a tap. / Your workout is back where you left off. |
| `sp.so.time` / `sp.so.sets` / `sp.so.reps` / `sp.so.kcal` / `sp.setsOf` | Time / Sets / Reps / kcal / {done} of {total} |
| `sp.skipExercise` / `sp.skipExercise.one` | Skip this exercise ({n} sets left) / Skip this exercise ({n} set left) |
| `sp.menu.howTo` / `sp.menu.discard` | How to do this exercise / Discard workout |
| `sp.still` / `sp.stillSave` | Still there? You've been paused for 10 minutes. / Finish and save |
| `sp.finishTitle` / `sp.finishBody` / `sp.finishBody.one` / `sp.finishOk` / `sp.keepGoing` | Finish this workout? / {time} · {n} sets will be saved. / {time} · {n} set will be saved. / Finish and save / Keep going |
| `sp.nothingTitle` / `sp.nothingBody` | Nothing to save yet / No set is done yet. Discard this workout, or keep going. |
| `sp.discard.title` / `sp.discard.body` / `sp.discard.keep` / `sp.discard.ok` | Discard this workout? / {time} of training will be deleted. / Keep workout / Discard |
| `sp.backTitle` / `sp.backBody` / `sp.backPause` / `sp.pausedToast` | Workout in progress / Pause first, then hold Finish to end it. / Pause workout / Your workout is paused. Hold Finish to end it. |
| `sp.sr.h1` / `sp.sr.card` | Workout in progress / [{set}. ]{name}.[ {target}.][ Last time {last}.] |
| `sp.sr.done` / `sp.sr.start` / `sp.sr.endNow` / `sp.sr.doneEarly` / `sp.sr.startNow` | Done, {name}[, set {n} of {count}] / Start, {name}[, set {n} of {count}] / End this set now, {name}[, set {n} of {count}] / Done early, {name}[, set {n} of {count}] / Start now, {name} |
| `sp.sr.rest` | Rest, {time} left.[ Next: {name}[, {target}].] |
| `sp.sr.back` / `sp.sr.backRest` / `sp.sr.restart` / `sp.sr.skipSet` / `sp.sr.skipRest` | Back to the previous set / Back to the set you just did / Restart this set / Skip this set / Skip the rest |
| `sp.sr.fewer` / `sp.sr.more` / `sp.sr.lessSec` / `sp.sr.moreSec` | One rep fewer / One rep more / 5 seconds less / 5 seconds more |
| `sp.sr.hr` / `sp.sr.clock` / `sp.sr.progress` / `sp.sr.menu` | Heart rate, {bpm} bpm[, zone {zone}] / Workout time, {time} / {pct} % of the planned work done / More options |

**Workout options** (the sheet of §5.16: the get-ready screen's link, the player's ⋯, the Workouts tab's ⋯; the same
rows in Settings › Strength from 2.1). Get ready is `strength.prepSec` (Off · 5 s · 10 s · 15 s), Move on by itself
`strength.autoNext`, Rep sets `strength.repSets` (Wait for Done · End on their own), Spoken updates `feedback.voice`,
Moving pictures `display.figures` (Moving · Still); a change applies from the next set.

| Key | Text |
|---|---|
| `wopt.title` / `wopt.applies` | Workout options / Changes apply from the next set. |
| `wopt.prep` / `wopt.prep.help` / `wopt.prep.off` / `wopt.prep.sec` | Get ready / A countdown before the first exercise. / Off / {sec} s |
| `wopt.autoNext` / `wopt.autoNext.help` | Move on by itself / A timed set ends at 0:00 and the next one starts on its own. Off: you tap Done at 0:00, and Start after a rest. |
| `wopt.repSets` / `wopt.repSets.tap` / `wopt.repSets.auto` | Rep sets / Wait for Done / End on their own |
| `wopt.repSets.help` | End on their own: a set ends after about the time your reps take. Fix the count during the rest. |
| `wopt.voice` / `wopt.voice.help` | Spoken updates / A voice names each exercise, the rests and what comes next. Reps are never counted aloud. |
| `wopt.figures` / `wopt.figures.animated` / `wopt.figures.still` / `wopt.figures.help` | Moving pictures / Moving / Still / Still: the start and end positions side by side. |

#### 9.23.1 Recovery and live notices (2.0)
Written by H5 — the H5 block of `js/i18n/en.js`: what `js/app.js` and `js/ui/train-controller.js` say about a
workout around the player (crash recovery, saving, discarding, the screen, the update that waits). The recovery sheet
keeps the ride's title `recover.title` ("Pick up where you left off?") and `recover.discard`; the save error keeps
`saveErr.retry` with `common.notNow`; the discard toast's button is `common.undo`. `{name}` is the workout's name (an
own workout's typed name, a library workout's `sw.<id>.name`, else `run.workout`); "exercise {n} of {count}" numbers
the exercises as the player's header does — the items of a round, so a circuit of 3 rounds of 6 has 6 and an
exercise that comes twice in a round counts twice; `{time}` is the workout clock so far. The wake
toast shows once per workout, only when the screen wake lock was refused (a workout always asks for it, whatever Keep
screen on says). A Resume workout that cannot put the workout back says `run.recover.failed` (it says what happened, where `err.generic`
only says to try again).

| Key | Text |
|---|---|
| `run.workout` | Workout |
| `run.recover.body` | Unfinished workout from {day}, {clock} — {name} · exercise {n} of {count} · {time}. |
| `run.recover.resume` | Resume workout |
| `run.recover.save` | Save workout |
| `run.recover.discardConfirm` | Discard this workout? It can't be undone. |
| `run.recover.nothing` | That workout had no finished set, so there was nothing to save. |
| `run.discard.toast` | Workout discarded |
| `run.autoFinish.nothing` | Workout discarded after 60 minutes paused: no set was done. |
| `run.wake` | The screen may turn off. If it does, the next exercise waits for you. |
| `run.snapshot.quota` | Your phone's storage is full, so this workout isn't protected if the app closes. Free some space. |
| `run.snapshot.failed` | This workout can't be stored on the phone right now, so it isn't protected if the app closes. |
| `run.saveErr.title` | We couldn't save this workout |
| `run.saveErr.body` | Your phone's storage is full. Free some space, then try again. The workout is safe until then. |
| `run.saveErr.bodyUnsafe` | It isn't saved on this phone yet. Keep Momentum open, free some space, then try again. |
| `run.persist.toast` | Workouts are stored on this phone. Back them up in Settings › Backup & data. |
| `run.update.later` | The new version is offered again after your workout. |
| `run.recover.failed` | This workout couldn't be resumed. Your saved rides and workouts are safe. |

### 9.24 Player voice (2.0)
The F3 block of `js/i18n/en.js`: what the player says (§7.37), from `js/train/strength-cues.js`, rendered by
`strings.speech()` — spoken, never shown. Each line has its key and, where a rest or the get-ready can leave too little
time, a shorter and a minimal form.

| Key | Voice text |
|---|---|
| `sp.say.ready` / `sp.say.ready.short` / `sp.say.ready.min` | Get ready. First: {name}, {target}. / Get ready. First: {name}. / Get ready. |
| `sp.say.repsFirst` / `sp.say.repsFirst.short` / `sp.say.repsFirst.min` | [{lead} ]{name}, {reps}. / {name}, {reps}. / {name}. |
| `sp.say.reps` / `sp.say.reps.short` / `sp.say.reps.min` | [{lead} ]Set {set} of {sets}. {name}, {reps}. / {name}, {reps}. / {name}. |
| `sp.say.time` / `sp.say.time.short` / `sp.say.time.min` | [{lead} ]{name}, {time}. Go. / {name}. Go. / Go. |
| `sp.say.count.reps` / `sp.say.count.reps.one` | {n} reps / 1 rep |
| `sp.say.round` / `sp.say.last` | Round {round} of {rounds}. / Last set. |
| `sp.say.half` / `sp.say.ten` / `sp.say.switch` | Halfway. / 10 seconds. / Switch sides. |
| `sp.say.rest` / `sp.say.rest.short` / `sp.say.rest.min` | Rest, {time}. Next: {name}, {target}. / Rest. Next: {name}. / Next: {name}. |
| `sp.say.restOnly` | Rest, {time}. |
| `sp.say.done` / `sp.say.done.short` | Workout done. {time}. / Workout done. |
| `sp.say.paused` / `sp.say.resumed` / `sp.say.idle` | Paused. / Resumed. / Still there? Paused. |
| `sp.say.duration` | {minutes} {seconds} |

Params (typed, PLAN §1.0): {name} the spoken exercise name — `ex.<id>.voice` when it exists, else `ex.<id>.name`, your
own exercise as typed; {lead} an optional `sp.say.round` or `sp.say.last` before a start line; {time} a spoken length (a
`{ sec }` value said by format.sayDuration — "45 seconds", "2 minutes" — or, for minutes and seconds, `sp.say.duration`:
"1 minute 30 seconds"); {reps} in `sp.say.repsFirst` and {target} in `sp.say.ready` a count of reps (`sp.say.count.reps`,
"12 reps" / "1 rep") or a length; {reps} in `sp.say.reps` and {target} in `sp.say.rest` the bare number ("Next: squats,
12.") or a length ("Next: plank, 30 seconds."); {set} of {sets}, {round} of {rounds} plain numbers; {minutes} and
{seconds} spoken lengths. `sp.say.repsFirst` starts an exercise's first set (and, led by "Last set.", the last of
several); `sp.say.reps` a set between; `sp.say.restOnly` a rest with no set after it. Lengths in English: "Rest, 45
seconds. Next: squats, 12." is 36 characters, about 2.4 s at 15 characters a second.

### 9.25 Summary, History, Progress (2.0)
Written by H10 — the H10 block of `js/i18n/en.js`: the strength summary and detail (§5.17), the new History and Progress
lines (§5.5, §5.6), the chart's legend words (§10.8). (H4's new streak lines go beside their 1.x siblings in §9.2 and
§9.9; the two History texts PLAN §4.13 changes — "Back up everything", "No rides or workouts yet" — stay in §9.8.)
Loads arrive formatted (`{load}`, `{weight}`, `{volume}`: `format.fmtLoad`, kg or lb, "2 × 8 kg" for a pair), never as a
number beside a literal unit; `{name}` in a sentence about an exercise is its spoken form (`ex.<id>.voice`: "push-ups");
`{values}` are a set list ("12 · 12 · 10", each side "8 / 8", a skipped set "—"); `{span}` is the detail's time span
("Tue 24 Nov · 21:40–22:04"); `{band}` is a band as words ("Heavy band", or "Blue band" once its colour is known).
The summary also reuses the ride summary's lines where the words are the same: `cel.pr.over`, `cel.pr.title`,
`cel.pr.sub`, `cel.week.*`, `cel.streak.*`, `ach.week*`, `ach.streak`, `rpe.*`, `sum.big3.time` / `.kcal` / `.avgHr`,
`sum.elapsedCaption`, `sum.card.hr` / `.notes` / `.about`, `sum.share`, `sum.export.copy` / `.copied`, `dq.hrStrap`,
`wo.sum.title` ("Workout").

| Key | Text |
|---|---|
| `str.autoName.morning` | Morning workout |
| `str.autoName.lunch` | Lunch workout |
| `str.autoName.afternoon` | Afternoon workout |
| `str.autoName.evening` | Evening workout |
| `str.autoName.night` | Night workout |
| `str.kind.strength` | Strength |
| `str.kind.other` | Activity |
| `str.exercise` | Exercise |
| `str.newer` | Saved by a newer version of Momentum: its details show there. |
| `ssum.title` | Workout saved |
| `ssum.titleOther` | Activity saved |
| `ssum.head` | {span} · {kind} |
| `ssum.big3.reps` | Reps |
| `ssum.big3.sets` | Sets |
| `ssum.big3.exercises` | Exercises |
| `ssum.caption.volume` | Volume {volume} |
| `ssum.caption.volumePaused` | Volume {volume} · paused {paused} |
| `ssum.complete` | Workout complete |
| `ssum.completeSub` (`.one`) | All {n} sets (`.one`: Its only set) |
| `ssum.plain` | Good work. |
| `ssum.first` | Your first workout. Good start. |
| `ssum.demo.title` | Demo workout. |
| `ssum.demo.line` | Demo workouts aren't counted in your progress. |
| `ssum.val.reps` (`.one`) | {n} reps (`.one`: 1 rep) |
| `ssum.val.sets` (`.one`) | {n} sets (`.one`: 1 set) |
| `ssum.val.weight` | {weight} × {reps} |
| `ssum.band.level` | {level} band |
| `ssum.band.colour` | {colour} band |
| `ssum.pr.delta.band` | Up from {band} |
| `ssum.completed` | {name} · completed |
| `ssum.stopped` | {name} · stopped at exercise {at} of {count} |
| `ssum.skipped` (`.one`) | {name} · {n} sets skipped (`.one`: {name} · 1 set skipped) |
| `ssum.ofSets` (`.one`) | {done} of {n} sets (`.one`: {done} of 1 set) |
| `ssum.setsTime` | {sets} · {time} |
| `ssum.ex.title` | Exercises |
| `ssum.ex.reps` | {values} reps |
| `ssum.ex.rep` | {values} rep |
| `ssum.ex.side` | {left} / {right} |
| `ssum.ex.skipped` | — |
| `ssum.ex.withLoad` | {sets} · {load} |
| `ssum.ex.upTo` | up to {load} |
| `ssum.ex.last` | Last time: {sets} |
| `ssum.insight.more` (`.one`) | {n} more reps on {name} than last time. (`.one`: 1 more rep on {name} than last time.) |
| `ssum.insight.longest` | Your longest {name} yet. |
| `ssum.kcal.met` | Calories estimated from the workout's intensity and your weight ({weight}). |
| `ssum.kcal.hr` | Calories from your heart-rate strap. |
| `ssum.kcal.none` | Add your weight in Settings to see calories. |
| `ssum.time` | A rest counts up to 1 minute longer than planned. |
| `ssum.week` | Your weekly minutes count the time you were exercising. |
| `ssum.copyRow` | {name}: {sets} |
| `ssum.rename` | Workout name |
| `ssum.renameOther` | Activity name |
| `ssum.again` | Do it again |
| `ssum.againBusy` | That workout can't start right now. |
| `ssum.delete` | Delete workout |
| `ssum.deleteConfirm` | Delete this workout? You can undo for 10 seconds. |
| `ssum.deleted` | Workout deleted |
| `ssum.deleteOther` | Delete activity |
| `ssum.deleteOtherConfirm` | Delete this activity? You can undo for 10 seconds. |
| `ssum.deletedOther` | Activity deleted |
| `ssum.sets.lead` | Fix what you did. Totals and bests follow. |
| `ssum.sets.set` | Set {at} |
| `ssum.sets.setSide` | Set {at} · {side} |
| `ssum.sets.side.L` | Left |
| `ssum.sets.side.R` | Right |
| `ssum.sets.reps` | Reps |
| `ssum.sets.sec` | Time |
| `ssum.sets.kg` | Weight |
| `ssum.sets.band` | Band |
| `ssum.sets.saved` | Sets updated |
| `hist.type.aria` | Show |
| `hist.type.all` | All |
| `hist.type.workouts` | Workouts |
| `hist.type.outdoor` | Outside |
| `hist.month.activities` | Activities |
| `hist.month.workouts` | Workouts |
| `hist.month.reps` | Reps |
| `hist.legend.ride` | Ride or outside |
| `hist.legend.workout` | Workout |
| `hist.week.totalsMixed` | [{rides} · ][{workouts} · ]{time}[ · {distance}] |
| `hist.count.workouts` (`.one`) | {n} workouts (`.one`: 1 workout) |
| `hist.count.activities` (`.one`) | {n} activities (`.one`: 1 activity) |
| `hist.row.kind.strength` | Strength workout |
| `hist.row.kind.other` | Activity |
| `hist.row.strength` (`.one`) | {clock} · {time} · {n} exercises (`.one`: {clock} · {time} · 1 exercise) |
| `hist.row.other` | {clock} · {time} |
| `hist.dayAll` | On {day} |
| `prog.emptyBoth` | Ride or work out 3 times to see trends. |
| `prog.totals.workouts` | Workouts |
| `prog.totals.reps` | Reps |
| `prog.totals.note` | Time and calories include rides and workouts. |
| `prog.strength.title` | Strength |
| `prog.strength.week` | This week |
| `prog.strength.workouts` | Workouts |
| `prog.strength.sets` | Sets |
| `prog.strength.reps` | Reps |
| `prog.strength.last` | Last workout |
| `prog.strength.bests` | Latest bests |
| `chart.legend.rides` | Rides |
| `chart.legend.strength` | Strength |
| `chart.readout.volumeMixed` | Week of {date} · {minutes} min · {activities}[ · strength {strength} min] |
| `chart.aria.volumeMixed` | Minutes per week for {weeks} weeks, all activities, this week {minutes}[, strength {strength}] |

`hist.week.totalsMixed` takes `{rides}` and `{workouts}` already counted (`unit.rides`, `hist.count.workouts`) and leaves
out a zero; with another kind in the week (4.0.1) `hist.count.activities` stands for both (`strings.totalsParts()`); the
Monday recap (§7.20) reads the same line. `hist.row.kind.*` begin a row's accessible name (a visually
hidden "Strength workout, "). `chart.readout.volumeMixed` and `chart.aria.volumeMixed` replace `chart.readout.volume` /
`chart.aria.volume` once the chart's weeks hold another kind than rides (a rides-only chart reads as in 1.x).

#### 9.25.1 Strength days (2.1)
Written by H7 — the 2.1 H7 block of `js/i18n/en.js`: the week card's strength line (`week.strength.*`), the Progress
goal card's (`prog.goal.strength.*`), the summary's STRENGTH GOAL header (`cel.strength.*`) and the "How workouts count"
sheet (`explain.counting.*`: title, text, how); the rule is `js/train/strength-week.js` (ARCHITECTURE §10 D38). The
strength-days goal (`goals.strengthDays`, 0–7, default 2, 0 = Off; its Settings › Goals row is §9.26's) counts the week's
**strength days**, Monday to Sunday in local time as the weekly minutes: days with at least 3 done sets of strength
exercises, the day's workouts added up (a timed set ended early with Done counts; stretches, cardio and demo workouts
never do, so a stretch routine is no strength day). Nothing shows while the goal is Off or before a strength workout is
saved on this phone (a demo one does not count): a rider who never does strength sees nothing new. `{days}` is the
week's strength days and `{n}` the goal, both through `format.fmtInt`; the `.one` twin is the goal's ("0 of 1 day").
The lines say what is done, never what is missing.
- **Ride home's week card** (§5.1.4): `week.strength.line` under the week's own lines — after "5 days left · …", before
  the streak line; in the compact card under its one line — as a `.week__sub` (13 px, text-2); met `week.strength.done`.
- **Progress's goal card** (§5.6, item 2): `prog.goal.strength.line` / `.done`, the same words, under its sub-line and
  before Edit goal.
- A long-press on either line (on Progress also Enter, the line being focusable) opens **How workouts count**, the §9.6
  sheet, with the week's value: "1" and `week.strength.unit` ("of 2 strength days"). The Workouts tab's ⋯ row
  (`wt.menu.counting`, §9.21) opens the same sheet without a value.
- **The summary** (§5.17), on the workout that took the week to the goal — the week had one strength day fewer without
  it, counted as it stood when that workout started, so it comes once a week and says the same when opened again: the
  header after the weekly goal's and before a streak (priority 3a), medal `i-dumbbell`, `cel.strength.over` ·
  `cel.strength.title` "2 of 2 days" · the weekly goal's days to spare (`cel.week.sub` "Done with 3 days to spare", on
  a Sunday `cel.week.subLast`); and, whatever the header (a new best or "Workout complete" come first), a card in the
  `.ach` strip: `ach.week` "This week" · `cel.strength.title` · `cel.strength.done`. Nothing is stored: both come from
  the history when the page draws, so the set editor's changes count.

| Key | Text |
|---|---|
| `week.strength.line` (`.one`) | Strength · {days} of {n} days (`.one`: Strength · {days} of 1 day) |
| `week.strength.done` (`.one`) | Strength · {days} of {n} days · done (`.one`: Strength · {days} of 1 day · done) |
| `week.strength.unit` (`.one`) | of {n} strength days (`.one`: of 1 strength day) |
| `prog.goal.strength.line` (`.one`) | Strength · {days} of {n} days (`.one`: Strength · {days} of 1 day) |
| `prog.goal.strength.done` (`.one`) | Strength · {days} of {n} days · done (`.one`: Strength · {days} of 1 day · done) |
| `cel.strength.over` | Strength goal |
| `cel.strength.title` (`.one`) | {days} of {n} days (`.one`: {days} of 1 day) |
| `cel.strength.done` | Strength goal done |
| `explain.counting.title` | How workouts count |
| `explain.counting.text` | Your weekly minutes add up your rides, walks, runs and machines, and the time you spend exercising in workouts; rests don't count. A workout with at least 3 sets keeps your day streak. A day with at least 3 sets of strength exercises is a strength day — stretches and cardio don't count. WHO advises strength exercises on 2 or more days a week. |
| `explain.counting.how` | A strength day adds up the sets of all that day's workouts, and a timed set you end early counts. Weeks run Monday to Sunday. The monthly challenge counts the same minutes. Workouts add no distance or power, and demo workouts don't count. |

### 9.26 Settings hub (2.1)
The 2.1 H6 block of `js/i18n/en.js`: the hub's page titles (`set.group.*`) and summary lines (`set.sum.*`, counts as
nested typed values: `set.sum.age`, `set.sum.strengthDays`), the Strength page (`set.strength.*`; its Get ready, Move
on by itself, Rep sets and Moving pictures rows are the Workout options sheet's `wopt.*`, §9.23), the new rows of the
other pages and the "moved to Workouts" note (`set.*`). Texts that 2.1 changes in existing keys (the build plan §4.13)
keep their place, in §9.10 and beside their siblings: `set.group.sound` / `.data` / `.alerts`, `set.app.help`,
`set.riding.keepAwake.help`, `set.privacy`, `set.app.about.help`, `set.alerts.with.help` (§9.10, §5.7),
`laps.autoNote` (§9.3), `persist.toast` (§9.4) and `run.persist.toast` (§9.23.1).

| Key | Text |
|---|---|
| `set.group.profile` / `.ride` / `.strength` / `.general` / `.devices` / `.about` | Profile / Bike rides / Strength / General / Bike & heart-rate strap / Help & about |
| `set.sum.profile` / `set.sum.age` / `set.sum.age.one` | [{name} · ]{weight}[ · {age}] / {n} years / 1 year |
| `set.sum.goals` / `set.sum.strengthDays` / `set.sum.strengthDays.one` | {minutes} min a week[ · {days}] / {n} strength days / 1 strength day |
| `set.sum.ride` / `set.sum.strength` | FTP {ftp} / Rest {set}[ · {equipment}] |
| `set.sum.general` / `set.sum.metric` / `set.sum.imperial` | {units} · {language} / Metric / Imperial |
| `set.sum.sound` / `set.sum.soundsOn` / `set.sum.soundsOff` / `set.sum.voiceOn` / `set.sum.voiceOff` | {sounds} · {voice} / Sounds on / Sounds off / voice on / voice off |
| `set.sum.devices` / `set.sum.backupDue` | [{bike} · ]{state} / Backup due[ · last one {date}] |
| `set.you.height` / `set.you.height.help` / `.cm` / `.in` | Height / Used for calories from heart rate. / cm / in |
| `set.goals.strengthDays` / `set.goals.strengthDays.help` | Strength days a week / Days with at least 3 sets of strength exercises. WHO advises strength exercises on 2 or more days a week. |
| `set.riding.beat` / `set.riding.beat.help` | Pedalling beat / A tick for each pedal turn in bike workouts with a cadence target. |
| `set.general.fullscreen` / `set.general.fullscreen.help` | Full screen / Hides Android's bars during rides and workouts. |
| `set.sound.sounds.help` / `set.strap.help` | Tones for rides and workouts. / Shows your heart rate in rides and workouts. |
| `set.strength.restSet` / `set.strength.restSet.help` | Rest between sets / For new exercises in Sets workouts: after each set and before the next exercise. Each workout can change it. |
| `set.strength.rest.typed` / `set.strength.rest.step` | Tap the time to type it: {clock}, or {seconds} for seconds. / Rests go in steps of {step}. |
| `set.strength.weightStep` / `set.strength.weightStep.help` / `set.strength.equipment` | Weight steps / How much − and + change a weight. / My equipment |
| `set.data.backup.counts` / `set.data.workouts` / `set.data.workouts.one` | {rides} · {workouts} / {n} workouts / 1 workout |

The values the summaries are made of: Profile the name (when set), the weight (`weightText()`) and the age; Goals the
weekly minutes and, while the strength-days goal shows (H7's `strengthGoalShown()`), its days; Bike rides the FTP
row's value; Strength the rest between sets (m:ss) and the My equipment line; General the units and the theme;
Sound the two switches; Bike & heart-rate strap the bike's name (when there is one) and its state, as its row says
them; Backup & data `set.backup.last` / `set.backup.never`, or `set.sum.backupDue` while a backup is due; Help &
about the Version row's value. The rest sheet's hint (`set.strength.rest.typed`) says how a typed time is read,
{clock} 1:30 and {seconds} 90; `set.strength.rest.step` is its field's line when a typed time moved onto the 15 s
grid, {step} 0:15.

### 9.27 What's new (2.0)
The H9 block's one-time card on Ride home (§5.13, PLAN §4.10; `js/ui/whats-new.js`): once per release, never during
a ride or a workout; its ✕ is named "Close" (`common.close`). 2.1 replaces 2.0's card ("New: workouts with your body
weight and bands" · Open Workouts) with its own; "Show me" opens the Workouts tab.

| Key | Text |
|---|---|
| `new.v21.title` | New: your own workouts |
| `new.v21.body` | Build workouts and exercises of your own, list your equipment — and find Settings in nine pages. |
| `new.v21.open` | Show me |

---

### 9.28 Languages (2.2)
Keys `set.lang.*` (the Language row, its sheet, the busy toast and the no-voice hint) and `day.today` /
`day.yesterday` (format.fmtDayLabel); `rideName.ride` and `say.second` … `say.mile` sit with their 1.x siblings. The
language names (English · Français · Deutsch) are the same in every dictionary.

### 9.29 Sharing (2.3)
Keys `share.*`: the Share row of a workout page's ⋯ (Android share sheet, else the link copied, else a sheet to copy it
by hand), the add sheet a link opens ("Add this workout?" · name · About … min · exercises · Add to my workouts), its
refusals (too long · damaged · needs a newer Momentum · no link) and the Paste a link box of Workouts ⋯.

### 9.30 Challenges with friends (2.3.2)
Keys `fch.*`: Workouts › CHALLENGES (one row per challenge: name, "1–7 Dec · 3 days left", then New challenge), the New
challenge sheet (Name · What counts: reps of one exercise, active minutes or workouts · Exercise · How it works: Goal or
Race · Target · Starts · Length 7 / 14 / 30 days; "Just for me" or "Create and share"), a challenge's page
(#/challenge/<id>: your progress from this phone's own history with the 50 / 75 / 100 % medal marks, STANDINGS "as of
Wed 2 Dec", Send my result, Share challenge, ⋯ Leave challenge), the send sheet (an optional nickname ≤ 24 typed there,
never taken from the profile) and the sheets a link opens: "Join this challenge?" and "Update the standings?" with their
refusals (not joined · your own result · an older one · 20 friends · damaged). Rules: js/core/friend-challenge.js.

### 9.31 Workouts only and the release log (2.3.1)
Keys `nobike.*` and `set.nobike.*`: the last welcome screen's "I don't have an exercise bike" and the switch "I use an exercise bike" on
Settings › Bike & heart-rate strap (off: no Ride tab, Workouts opens first, no bike connection at launch). Keys `rel.*`:
Settings › Help & about › What's new, every version newest first ("{v} · {date}", then its lines `rel.r<version>.<n>`,
js/ui/release-log.js RELEASES; the row is `set.rel.row`).

### 9.32 Pictures, QR codes and links to the app (2.3.3)
Keys `spic.*`: a workout's picture (⋯ › Share picture: WORKOUT, the name, "About 20 min · 6 exercises", the exercises
with their doses, "+ n more") and a challenge's standings picture (⋯ › Share standings picture: rank, name, value, "as
of Wed 2 Dec · Gold"), 1080 × 1350 in the ride picture's one look, nothing from the profile. Keys `qr.*`: the QR sheet
("Scan to open", dark on white) from a workout's ⋯ and the send sheet of a challenge or a result. Keys `handoff.*`: a
link opened in a window that doesn't hold Momentum ("Sent to Momentum — switch to the app.", no "Use here").

### 9.33 Sharing bike workouts and plans (2.3.4)
Keys `bshare.*`: a bike workout's ⋯ in the Workouts sheet (Share · QR code) and its add sheet ("Add this bike
workout?" · name · minutes · the steps in the reader's knob levels · Add to my bike workouts, a new one each time, never
replacing one; the 30-workout cap). Keys `pshare.*`: a plan's ⋯ in the plan sheet and its add sheet ("Try this plan?" ·
name · weeks and rides a week · See the plan; a plan you follow is never stopped by a link). Keys `linkup.*`: a link
made by a newer Momentum is kept in the tab and opens after the update ("Update and open" when one is waiting).

### 9.34 Check for updates (2.3.5)
Keys `upd.*`: the version row of Settings › Help & about gets a button. Check for updates (Checking… while it asks for
a newer sw.js) → "You have the latest version (2.3.5)." · "You're offline…" · "Couldn't check…" (4.3.2: also when a newer
version did not arrive complete; the value is the number alone then, without "Up to date"); a newer version that
waits or arrives turns it into Update now (2.3.6), the update message's way (the new version takes over, the page
reloads). During a ride or a workout the button is off and says "Finish the ride or workout first."

### 9.35 My plans and Up next (2.4.0, 2.4.1)
Keys `myplan.*`: the plan rows ("Next: {day} · {name}", Off, "Nothing in it yet"), New plan, the plan page (Name, "Use
this plan", What and when, Coming up, Add to plan, the empty lines), the ⋯ menu (QR code, Duplicate, "{name} (copy)",
Delete plan, "Plan deleted."), the entry sheet (What, Starts on, Repeat, the five frequencies, Repeat every with its
unit, Repeat on, In the month, Ends and its three choices, Last day, How many times) and the rules in words ("Every 2
weeks on Mon, Thu · from Thu 3 Dec 2026 · until …", "first … fifth"). Keys `upnext.*`: the card (Up next · "Today:
{name}" · "+{n} more today" · "{day}: {name}" · Tomorrow · "Today's done. Nice work." · "Fancy {name} this week?" ·
"Make a plan" · Start · "{name} is your next ride."). Keys `mshare.*`: sharing a plan and its add sheet. FR *tu*
(« Mes plans », « À suivre »), DE *du* („Meine Pläne“, „Als Nächstes“). Rules: §7.46.

### 9.36 Sessions (2.4.2)
Keys `combo.*`: the SESSIONS section and its empty lines, New session, "My session", the rows ("{time} · {n} parts",
"About {n} min", "About {h} h {m} min", Needs the bike, Workout not found), the session page (Name, Parts, Add part,
What, Add, move / remove labels, Start session, the four reasons it cannot start), the ⋯ menu (Duplicate, Delete
session, "Session deleted."), the session card (Session, "Part {n} of {count}", "Part {n} of {count} done", "Next:
{name}", "Then: {name}", Start, Go to the bike, Continue, the pedalling line, "Your session stopped at part {n} of
{count}.", Skip this part, "Part skipped.", End session and its question) and "Session done" with "{n} of {count}
parts done"; History's "{clock} · {time} · {n} parts"; 2.4.3 "Session not found" (a plan entry); 2.4.4 `combo.share.*` (the share text, "Add this session?", Add to my
sessions, the part kinds, the refusals); 2.16.0 Add part by kind (`combo.f.kind`, `combo.k.*`, `combo.f.*`,
"None of this kind yet…"), the outdoor part (`combo.out.*`: "Run outside {n} min", the live line and the spoken one,
Go outside, `combo.kind.*` lines) and the plan pickers' `myplan.group.stretch|yoga|pilates`; 2.17.0/2.18.0 the part's editor, its
⋯ and Replace (`combo.part.*`, `combo.tapHint`). FR *tu*: « Enchaînement » (séance = workout, sortie = ride);
DE *du*: „Kombi-Training“ (Workout, Fahrt; the bike is „Bike“). Rules: §7.47.

### 9.37 Progress per exercise (2.5.0)
Keys `sprog.*`: the summary's Next time card (Next time, the two lead lines, "{sets} × {n}", "{sets} × {time}", "up from
{was}", "same again", Use next time, "Saved for next time", "{name} goes up next time."), the player's pace ("{time}
ahead", "{time} behind", "level with last time") and Progress's Strength records; 2.5.1 History (the exercise sheet) and Strength per week (its chips, "This week:
{value}", "Week of {date}: {value}"). FR *tu* (« La prochaine fois »,
« d’avance », « de retard »), DE *du* („Nächstes Mal“, „voraus“, „zurück“). Rules: §7.48.

### 9.38 New formats (2.6.0)
Keys `fmt.*`: the two formats' names (`fmt.name.*`, `fmt.sub.*`) and lines in the chooser, EMOM's hint
("{n} minutes: …"), AMRAP's Time and hint, the Ladder field and hint, the workout page lines, "{list} reps[…]", "Rest ·
next minute", "Minute {n} of {count}", "Round {round} · {time} left"; 2.6.1 the AMRAP score (`fmt.score.*`). FR *tu* (« Échelle », « Chaque minute pile »),
DE *du* („Leiter“, „Jede Minute auf die Minute“). Rules: §7.49.

### 9.39 Strength rewards (2.7.0)
Keys `srew.*`: the strength badge groups (`srew.group.*`), their badge names (`srew.badge.*`, "{n} t lifted" and
"{n} tons lifted") and progress lines (`srew.progress.*`), the workouts challenge (`srew.chal.*`, `srew.sr.*`), the
summary's "{n} workouts so far" and the year's Strength card (`srew.year.*`, "{n} t", "{n} tons"); the explanation
`explain.workoutChallenge.*` (§9.6). FR *tu* (« Séances du mois », « Poids soulevé », « Tenue de {n} minutes »), DE *du*
(„Workouts im Monat“, „Gehobenes Gewicht“, „{n} Minuten gehalten“). Rules: §7.50.

### 9.41 Workout reminders and ready-made plans (2.9.0)
Keys `rplan.*` (the Workout reminders sheet's lead, "Every week", "From your plans", "{n} entries", the line
without a plan), `pcal.*` (a plan's Add to calendar sheet: its title, lead, "All in one file (.ics)", Google, the
empty line, the change note, the toast, the file name, each event's title "{name} · Momentum" and alarm "Time for
{name}"), `plan.ready.more` ("{name} · one more round") and the `plan.*` keys of the two ready-made plans (§9.17). 2.9.2: `share.file.*` (Save as file, "Saved to Downloads: {file}", Choose a file, "Added to your workouts, with {n}
exercises in Your own exercises.", the file's refusals: too big, unreadable, a backup, no link; and Restore's "This
is a shared workout, not a backup."). FR *tu*
(« Rappels de séance », « Ajouter à l’agenda »), DE *du* („Workout-Erinnerungen“, „In den Kalender“). Rules: §7.51.

### 9.42 Alert laps, race a lap, video speed by hand (2.10.0)
Keys `set.alerts.lap.*` (the Time alert and Distance alert sheets' switch "Also start a new lap", off by default, its
line "Each alert then starts a new lap, as if you tapped Lap." and the row's "· new lap"), `lapRace.*` (the ride
menu's "Race each lap" and its sheet: Off · The last lap · The fastest lap; the Laps page's chip "Race a lap" /
"Racing the last lap" / "Racing the fastest lap", "The race starts with the next lap." and the live words "0.12 km
ahead of lap 2" · "+0:14", "… behind lap 2", "Side by side with lap 2", "Lap 2 ended here"; the hero's chip says it
short: "Lap 2 +0.12 km", "Lap 2 level"), `explain.lapRace.*` (the
chip's long-press) and `video.hand.*` (§9.19: the Video page's "Speed − Follows you + Auto" row). Rules: an alert
that starts a lap closes it on the alert's own boundary (k × its interval from the ride start, as the alert itself),
never a second lap within 3 s; a lap races only a finished lap of ≥ 30 s moving with a distance, the fastest being
the best average speed; the hero's chip shows the race against a past ride first, else the lap race; a video speed
set by hand (half to double, the player's own steps) plays whatever the ride speed, still only while you pedal, until
Auto, for this ride only. FR *tu* (« Course à chaque tour »), DE *du* („Rennen gegen eine Runde“).

### 9.43 Change times or reps before starting, Change format › Ladder (2.10.1)
Keys `wp.adj.*`: the workout page's chip "Change times or reps" (then "Done"), each timed or rep exercise's − value +
("0:45", "0:20 each side", "12 reps"; a ladder has none: only the editor changes it), the bar above Start "2 changes
for this workout · Reset · Keep" ("Keep as my workout" on a built-in one), "Kept in this workout." and "Saved as
“{name}” in your workouts." (the page then shows that copy). Rules: the changes are for this run only — Start plays
them, the head's estimate follows, leaving the page forgets them; times step on the editor's grid (5 s below 1:00, 15 s
to 5:00, 30 s above; 0:05–10:00, an EMOM's within its minute), reps by one (1–100). `sed.format.ladder.*`: Change
format (in a block's ⋯, as a button on each main block, and in the workout page's ⋯, which opens the editor on it — a
built-in workout's copy) also offers Ladder: the block becomes Sets and each rep exercise goes down set by set from its
reps (10-8-6-4 from 10, 5-4-3-2 from 5); a timed exercise keeps its sets. FR *tu* (« Changer les temps ou les rép. »),
DE *du* („Zeiten oder Wdh. ändern“).

### 9.44 Share Momentum in a language, share what you did (2.10.2)
Keys `hello.*`: Settings › Help & about's row "Share Momentum" (its line "Send the app to a friend, in their
language"), its sheet (the friend's language: English · Français · Deutsch, this phone's first; Share and QR code),
the invitation sent with the link — `hello.msg.en`, `.fr`, `.de`, the same three texts in every dictionary, so it goes
out in the friend's language — and the question on a phone that already chose another language: "Switch Momentum to
Français?", "This link was shared in Français. Momentum stays as it is unless you switch.", "Switch to Français",
"Keep as it is". Rules: the link is the app's address with `#/hi?l=fr`; on a phone whose Language is still "Phone
language" (never chosen) it sets the language before the welcome; on one that chose another it only asks, once the
app is ready (never during a ride or a workout); the same language does nothing. Keys `done.*`: "Share what you did"
in a finished workout's Share (summary) and ⋯ (History) and under a finished plan; its sheet ("A picture of this
result with a link to add it. No weight, and no heart rate unless you add it.", the line, the switch "Add my average
heart rate" when the workout has one); the picture "DONE · Thu 3 Dec", the name, "24 min · 5 exercises · 120 reps",
one row per exercise ("12 · 12 · 10 reps", never a load) or per week of a plan ("3 of 3 rides"); the messages ("I
just did {name} in Momentum. Have a look.", a session's, a plan's). The link holds the same workout — a part of a
session still in your sessions, the session; a plan, the plan — never with a weight (kg taken out of the envelope).
2.10.4: it also holds what was done (`x`: the day, moving time, distance, average power, calories, exercises, reps,
sets and each exercise's sets as numbers, a plan's rides per week; the heart rate only when ticked), and on the
friend's phone it opens read only first. 2.10.5 (the rider: "just visualize"): a page over the app, like a workout
page — ← and Back close it; the top bar says "Shared with you" — with "Done · Thu 3 Dec", the name, the line ("1:33 ·
1 exercise · 20 reps") and "What your friend did. Nothing is added to your app.", then what it is: a workout's facts,
note and blocks with each exercise's picture and dose (a tap opens its how-to) and under it "Done: 10 · 10 · — reps";
a bike workout's steps; a session's parts; a plan's facts and description. No add button on the page: its ⋯ holds
"Add this workout to mine" ("Add this session to mine", "See this plan"), which opens the usual add sheet. An older
Momentum ignores `x` and shows the add sheet. Nothing else of the rider: no name, no weight, no history beyond this result. 2.10.3: a ride that
followed a workout (kept on the ride's goal) or was a part of a session still in your sessions has it too, in its
summary's Share and History's ⋯: the ride picture (§7.32; its average heart rate only when ticked) and a link to add
that workout — as you keep it, a built-in by id — or the session. A free ride keeps Share picture alone. FR *tu*, DE
*du*.

### 9.45 Change what you did, before Done and after a set (2.10.6)
The rider: "after or before an exercise is finished, I want to change the number of repetitions or how long I actually
did". Key `sp.now.reps` ("Reps you did"): on a rep set waiting for Done, the "what you did" row stands for the set on
the screen — − 12 + (one rep each, 0–200; 0 reads "Skipped"), no load chip — and the Done block shows the same number;
Done (the block, the stage, Enter) logs it (`completeSet({ reps })`). The number belongs to that set only: the next set
starts from its own target. After a set the row (fixLast: reps, seconds ±5, the load chip) now stays from the moment
the set is logged until the next set is on the screen: a rest, switch sides, the next get-ready, a set waiting for
Start — before, only in a rest (not the 3-second "Starts in": too short to use). A set followed at once by the next
one is fixed in the summary. The pop-up view keeps it behind its
Fix chip. Key `ssum.hint.edit` ("Tap an exercise to change its reps, time or weight."): under the summary's Exercises
title, which rows open the set editor (§5.17); not on a demo workout. FR *tu*, DE *du*.

### 9.46 Heart-rate zone ride, heart-rate alert, heart-rate trend (2.11.0)
Keys `goalSheet.by.*` (Zones by · Power · Heart rate), `goalSheet.hr.*` (no max HR, Set your age, the grips hint),
`goal.hr.*` ("{n} min · HR zone {z} {name}", "{descriptor} · {bpm}", "{n} min · HR {name}", "HR {name}"),
`rideName.hr.zone` ("{zoneName} heart-rate ride"), `target.hr.*` ("Heart on target · {time}", "Ease off · {n} bpm over", "Push · {n} bpm to go",
"Waiting for heart rate"), `cue.hr.*` (the drift toasts in bpm), `set.alerts.hr.*` (Heart-rate alert, "Above {n} bpm",
the sheet's text, "Alert above", its hint), `alert.hr.*` ("Heart rate {bpm}", "Above your {limit} bpm", spoken "Heart
rate {bpm}. Ease off.") and `prog.hr.*` (the Progress card: title, "Average, last 4 weeks", "Week of {day}: {bpm} bpm",
"This week", "Effort per heartbeat: {signed} % vs the 4 weeks before", better · worse · same · not yet, how it counts).
The words are §7.52's. FR *tu* (« Sortie cardio Léger », « Lève le pied · 4 bpm de trop »), DE *du* („Pulsfahrt
Leicht“, „Nachlassen · 4 bpm drüber“).

### 9.47 Stretches by body part, the kind chips (2.12.0)
The 14 stretches of 2.12.0 (the rider's football, knee, back and ankle focus), in the 2.12 S1 block of `js/i18n/en.js`:
for the knees and thighs (standing quad, seated hamstring, IT band, side lunge, figure-four), the calves and ankles
(wall calf, bent-knee calf, knee-to-wall, kneeling shin), the back (knees-to-chest, lying spinal twist, upper back), the
neck and the chest. Each is a hold (2 × 0:30, each side for a one-sided one), with a name, three tips (one sentence, at
most 70 characters) and a spoken form in the singular, as the 2.1 stretches. Workouts › Exercises and the picker show a
**Kind** row above the equipment chips — Strength · Stretch (· Yoga · Pilates once they exist) — and the area row loses
its Stretch chip and gains Neck, Hips, Knees and Ankles (§9.20). `sw.st-stretch-ride.*` is Full stretch after a ride
(about 13 min). FR *tu*, DE *du*; the kinds « Renforcement · Étirements », „Kraft · Dehnen“. 2.13.4: each
stretch's figure moves from where you begin into the pose and holds it — once per set in the player, looping (in,
hold, out) on the exercise's page; still mode shows Start and End.
`tests/exercises-2-12.test.mjs` checks this table against the block, in order, word for word.

| Key | English |
|---|---|
| `exc.style.label` | Kind |
| `exc.style.strength` | Strength |
| `exc.style.stretch` | Stretch |
| `exc.style.yoga` | Yoga |
| `exc.style.pilates` | Pilates |
| `ex.standing-quad-stretch.name` | Standing quad stretch |
| `ex.standing-quad-stretch.cue.1` | Stand tall, a hand on a wall if you need balance. |
| `ex.standing-quad-stretch.cue.2` | Pull your heel to your glutes, knees side by side. |
| `ex.standing-quad-stretch.cue.3` | Tuck your pelvis to feel the front of the thigh. |
| `ex.standing-quad-stretch.voice` | quad stretch |
| `ex.seated-hamstring-stretch.name` | Seated hamstring stretch |
| `ex.seated-hamstring-stretch.cue.1` | Sit with one leg long, the other foot against its thigh. |
| `ex.seated-hamstring-stretch.cue.2` | Fold forward from the hips, back long. |
| `ex.seated-hamstring-stretch.cue.3` | Reach toward your shin; ease off if it pulls behind the knee. |
| `ex.seated-hamstring-stretch.voice` | seated hamstring stretch |
| `ex.it-band-stretch.name` | IT band stretch |
| `ex.it-band-stretch.cue.1` | Cross one leg behind the other. |
| `ex.it-band-stretch.cue.2` | Push that hip out to the side. |
| `ex.it-band-stretch.cue.3` | Lean the other way, the arm reaching over your head. |
| `ex.it-band-stretch.voice` | outer thigh stretch |
| `ex.side-lunge-stretch.name` | Side lunge stretch |
| `ex.side-lunge-stretch.cue.1` | Stand with your feet wide, toes forward. |
| `ex.side-lunge-stretch.cue.2` | Bend one knee and sit into that hip. |
| `ex.side-lunge-stretch.cue.3` | Keep the other leg straight to stretch the inner thigh. |
| `ex.side-lunge-stretch.voice` | side lunge stretch |
| `ex.figure-four-stretch.name` | Figure-four stretch |
| `ex.figure-four-stretch.cue.1` | Lie on your back, knees bent, feet flat. |
| `ex.figure-four-stretch.cue.2` | Cross one ankle over the other knee. |
| `ex.figure-four-stretch.cue.3` | Let that knee open out; lift the foot to feel more. |
| `ex.figure-four-stretch.voice` | figure-four stretch |
| `ex.wall-calf-stretch.name` | Wall calf stretch |
| `ex.wall-calf-stretch.cue.1` | Hands on a wall, one foot well behind the other. |
| `ex.wall-calf-stretch.cue.2` | Back leg straight, heel down, toes forward. |
| `ex.wall-calf-stretch.cue.3` | Bend the front knee and lean in until the calf pulls. |
| `ex.wall-calf-stretch.voice` | calf stretch |
| `ex.bent-knee-calf-stretch.name` | Bent-knee calf stretch |
| `ex.bent-knee-calf-stretch.cue.1` | Hands on a wall, one foot a step behind the other. |
| `ex.bent-knee-calf-stretch.cue.2` | Bend both knees, the back heel staying down. |
| `ex.bent-knee-calf-stretch.cue.3` | Feel it low in the calf, just above the heel. |
| `ex.bent-knee-calf-stretch.voice` | bent-knee calf stretch |
| `ex.knee-to-wall-stretch.name` | Knee-to-wall ankle stretch |
| `ex.knee-to-wall-stretch.cue.1` | Half-kneel facing a wall, the front foot a hand away. |
| `ex.knee-to-wall-stretch.cue.2` | Push the front knee forward to touch the wall. |
| `ex.knee-to-wall-stretch.cue.3` | Keep that heel down; move the foot back as it gets easy. |
| `ex.knee-to-wall-stretch.voice` | knee to wall stretch |
| `ex.kneeling-shin-stretch.name` | Kneeling shin stretch |
| `ex.kneeling-shin-stretch.cue.1` | Kneel with the tops of your feet flat on the mat. |
| `ex.kneeling-shin-stretch.cue.2` | Sit back on your heels, hands on your thighs. |
| `ex.kneeling-shin-stretch.cue.3` | Lean back a little to feel the front of the ankles. |
| `ex.kneeling-shin-stretch.voice` | shin stretch |
| `ex.knees-to-chest.name` | Knees-to-chest stretch |
| `ex.knees-to-chest.cue.1` | Lie on your back and hug both knees. |
| `ex.knees-to-chest.cue.2` | Draw them to your chest, shoulders relaxed. |
| `ex.knees-to-chest.cue.3` | Breathe out slowly and let your lower back soften. |
| `ex.knees-to-chest.voice` | knees to chest |
| `ex.lying-spinal-twist.name` | Lying spinal twist |
| `ex.lying-spinal-twist.cue.1` | Lie on your back, knees bent, arms out wide. |
| `ex.lying-spinal-twist.cue.2` | Let both knees drop to one side. |
| `ex.lying-spinal-twist.cue.3` | Keep both shoulders on the mat. |
| `ex.lying-spinal-twist.voice` | spinal twist |
| `ex.upper-back-stretch.name` | Upper-back stretch |
| `ex.upper-back-stretch.cue.1` | Stand tall, arms straight in front, hands together. |
| `ex.upper-back-stretch.cue.2` | Round your upper back and push your hands away. |
| `ex.upper-back-stretch.cue.3` | Drop your head between your arms. |
| `ex.upper-back-stretch.voice` | upper back stretch |
| `ex.neck-side-stretch.name` | Neck side stretch |
| `ex.neck-side-stretch.cue.1` | Sit or stand tall, shoulders down. |
| `ex.neck-side-stretch.cue.2` | Tilt your ear toward your shoulder. |
| `ex.neck-side-stretch.cue.3` | Rest that hand on your head, without pulling. |
| `ex.neck-side-stretch.voice` | neck stretch |
| `ex.wall-chest-stretch.name` | Wall chest stretch |
| `ex.wall-chest-stretch.cue.1` | Stand side-on to a wall, the palm on it at shoulder height. |
| `ex.wall-chest-stretch.cue.2` | Keep the arm straight behind you. |
| `ex.wall-chest-stretch.cue.3` | Turn your chest away until the front of the shoulder stretches. |
| `ex.wall-chest-stretch.voice` | chest stretch |
| `sw.st-stretch-ride.name` | Full stretch after a ride |
| `sw.st-stretch-ride.note` | Long holds for the legs, hips and back after your ride, then the chest and neck. A wall and a mat help. |

### 9.48 Outdoor walks, runs and rides (2.13.0)
Keys `out.*` in the 2.13 O1 block: the start page (title, lead, the sports, the GPS lines with {m} metres, Try again,
the heart-rate line with {name}, the screen note, Start, the busy toast), the live screen (tiles, chips, Pause, Resume,
Finish and its question, Pocket screen, "Hold to unlock", the gap line, the spoken start, split "{distance} in
{pace}." and "Saved."), the short-activity dialog, the activity page (Saved, the route lines, the numbers, Splits,
the gap line with {time}, Files, Hide the first and last 200 m, Save GPX, Save TCX, Put it on Strava and its three
steps, "{name} saved in Downloads", Rename, Delete activity and its question and toast), History's kind and row
("{clock} · {time} · {distance}"), the Workouts row (Outside), and the automatic names `out.name.<sport>.<slot>`
(morning, lunch, afternoon, evening, night, any). The words are §7.53's. FR *tu* (« Marche du matin », « Écran
poche », « Masquer les 200 premiers et derniers mètres »), DE *du* („Morgenlauf“, „Taschenmodus“, „Zum Entsperren
halten“).

### 9.49 Stretch afterwards: the workout, the session, the ride (2.13.1)
Every strength exercise names the stretches recommended after it (`exercises.stretchesAfter`: 2–3 by id, your own by
its body areas; a ride: the quads, hip flexors, hamstrings, calves, glutes, lower back and neck). The exercise sheet
lists them under **Stretch afterwards** (a row each, opening its sheet). The workout editor shows a **Stretch
afterwards** card under the blocks: a chip per suggested stretch (at most 8, legs first, none already in the workout)
adds it to the cool-down at the end (made when there is none), **Add all** adds them all, and the card goes once
nothing is left. A session's page shows **Stretch at the end** (not when a part is mostly stretches already, nor with 8
parts): its button saves the gathered stretches as one workout of yours, "Stretch · {name}", and adds it as the last
part. A ride's summary after 20 minutes or more of riding (not a session's part) shows **Stretch your legs** with
Stretch now, which opens Full stretch after a ride. FR *tu* (« S’étirer après », « Tout ajouter »), DE *du* („Danach
dehnen“, „Jetzt dehnen“).

| Key | English |
|---|---|
| `after.title` | Stretch afterwards |
| `after.sub` | Suggested for the exercises in this workout. They go in a cool-down at the end. |
| `after.add` | Add {name} |
| `after.addAll` | Add all |
| `after.added` | Added {n} stretches to the cool-down. |
| `after.added.one` | Added {n} stretch to the cool-down. |
| `after.sheet` | Stretch afterwards |
| `after.session.title` | Stretch at the end |
| `after.session.sub` | {n} stretches for the parts of this session, saved as one workout of yours and added last. |
| `after.session.sub.one` | {n} stretch for the parts of this session, saved as one workout of yours and added last. |
| `after.session.add` | Add stretches at the end |
| `after.session.name` | Stretch · {name} |
| `after.session.added` | Added {name} at the end. |
| `after.session.full` | My workouts is full: delete one to add the stretches. |
| `after.ride.title` | Stretch your legs |
| `after.ride.text` | Long holds for the legs, hips and back: {name}. |
| `after.ride.go` | Stretch now |

### 9.50 Yoga poses, Yoga flow (2.13.2)
The 8 yoga poses of 2.13.2 in the 2.13 Y1 block of `js/i18n/en.js`: downward dog, child's pose, cobra, chair pose,
warrior II, triangle pose and tree pose (each side) and seated forward fold — each a hold with a name, three tips and a
spoken form in the singular ("warrior two": a spoken form has no numerals). They are the Kind row's **Yoga** chip and
stretches for the counting policy (no strength day); a yoga pose recommends no stretch afterwards. `sw.st-yoga-flow.*`
is the Yoga flow (about 15 min). FR *tu* (« Chien tête en bas », « Posture de l’enfant »), DE *du* („Herabschauender
Hund“, „Kindhaltung“). `tests/yoga-2-13.test.mjs` checks this table against the block, in order, word for word.

| Key | English |
|---|---|
| `ex.downward-dog.name` | Downward dog |
| `ex.downward-dog.cue.1` | Hands and feet on the mat, lift your hips high. |
| `ex.downward-dog.cue.2` | Press the floor away, arms in line with your back. |
| `ex.downward-dog.cue.3` | Legs long, heels reaching for the floor. |
| `ex.downward-dog.voice` | downward dog |
| `ex.childs-pose.name` | Child's pose |
| `ex.childs-pose.cue.1` | Kneel and sit back on your heels. |
| `ex.childs-pose.cue.2` | Fold forward, forehead to the mat. |
| `ex.childs-pose.cue.3` | Arms long in front, breathe into your back. |
| `ex.childs-pose.voice` | child's pose |
| `ex.cobra.name` | Cobra |
| `ex.cobra.cue.1` | Lie face down, hands under your shoulders. |
| `ex.cobra.cue.2` | Press up to lift your chest, hips on the mat. |
| `ex.cobra.cue.3` | Elbows soft, shoulders away from your ears. |
| `ex.cobra.voice` | cobra |
| `ex.chair-pose.name` | Chair pose |
| `ex.chair-pose.cue.1` | Feet together, sit back as if onto a chair. |
| `ex.chair-pose.cue.2` | Arms up beside your ears. |
| `ex.chair-pose.cue.3` | Weight in your heels, chest lifted. |
| `ex.chair-pose.voice` | chair pose |
| `ex.warrior-two.name` | Warrior II |
| `ex.warrior-two.cue.1` | Feet wide, front toes forward, back foot turned in. |
| `ex.warrior-two.cue.2` | Bend the front knee over the ankle. |
| `ex.warrior-two.cue.3` | Arms out at shoulder height, look past the front hand. |
| `ex.warrior-two.voice` | warrior two |
| `ex.triangle-pose.name` | Triangle pose |
| `ex.triangle-pose.cue.1` | Feet wide, both legs straight. |
| `ex.triangle-pose.cue.2` | Reach forward, then tip down over the front leg. |
| `ex.triangle-pose.cue.3` | Lower hand to the shin, top arm straight up. |
| `ex.triangle-pose.voice` | triangle pose |
| `ex.tree-pose.name` | Tree pose |
| `ex.tree-pose.cue.1` | Stand on one leg, eyes on a fixed point. |
| `ex.tree-pose.cue.2` | Place the other foot on your inner thigh or calf, not the knee. |
| `ex.tree-pose.cue.3` | Hands together, at your chest or overhead. |
| `ex.tree-pose.voice` | tree pose |
| `ex.seated-forward-fold.name` | Seated forward fold |
| `ex.seated-forward-fold.cue.1` | Sit tall, both legs long in front. |
| `ex.seated-forward-fold.cue.2` | Fold forward from the hips. |
| `ex.seated-forward-fold.cue.3` | Hands to your shins or feet, knees soft if you need. |
| `ex.seated-forward-fold.voice` | seated forward fold |
| `sw.st-yoga-flow.name` | Yoga flow |
| `sw.st-yoga-flow.note` | Cat-cow, then eight yoga poses held long: child’s pose, downward dog, cobra, chair, warrior II, triangle, tree and a forward fold. A mat helps. |

### 9.51 Pilates moves, Pilates core (2.13.3)
The 8 Pilates moves of 2.13.3 in the 2.13 P1 block of `js/i18n/en.js`: the hundred and swimming (timed, the figure
pumping or fluttering), roll-up, single-leg stretch (each side), double-leg stretch and side-lying leg lift (each side)
as slow reps, the teaser and spine stretch forward as holds. They are the Kind row's **Pilates** chip; core work for the
counting policy (the spine stretch a stretch), and each recommends its stretches afterwards. Spoken forms are plural
for reps and loops ("roll-ups", "hundred pumps", "swimming kicks"), singular for the holds. `sw.st-pilates-core.*` is
Pilates core (two rounds, about 15 min). FR *tu* (« Étirement d’une jambe », « Nage »), DE *du* (the Pilates names
kept: „Single Leg Stretch“, „Swimming“). `tests/pilates-2-13.test.mjs` checks this table against the block.

| Key | English |
|---|---|
| `ex.the-hundred.name` | The hundred |
| `ex.the-hundred.cue.1` | Lie on your back, head and shoulders curled up. |
| `ex.the-hundred.cue.2` | Legs long at about 45 degrees, or knees bent. |
| `ex.the-hundred.cue.3` | Pump the straight arms in small beats, breathing in and out. |
| `ex.the-hundred.voice` | hundred pumps |
| `ex.roll-up.name` | Roll-up |
| `ex.roll-up.cue.1` | Lie long, arms overhead. |
| `ex.roll-up.cue.2` | Roll up one bone at a time to reach past your toes. |
| `ex.roll-up.cue.3` | Roll back down slowly, belly drawn in. |
| `ex.roll-up.voice` | roll-ups |
| `ex.single-leg-stretch.name` | Single-leg stretch |
| `ex.single-leg-stretch.cue.1` | Curl up, head and shoulders off the mat. |
| `ex.single-leg-stretch.cue.2` | Hug one knee in while the other leg reaches long. |
| `ex.single-leg-stretch.cue.3` | Switch legs with control, lower back down. |
| `ex.single-leg-stretch.voice` | single-leg stretches |
| `ex.double-leg-stretch.name` | Double-leg stretch |
| `ex.double-leg-stretch.cue.1` | Curl up and hug both knees in. |
| `ex.double-leg-stretch.cue.2` | Reach your arms back and your legs long at the same time. |
| `ex.double-leg-stretch.cue.3` | Circle the arms round and hug the knees again. |
| `ex.double-leg-stretch.voice` | double-leg stretches |
| `ex.teaser.name` | Teaser |
| `ex.teaser.cue.1` | Sit on your sit bones, knees bent, and lean back. |
| `ex.teaser.cue.2` | Lift your legs long into a V, arms beside them. |
| `ex.teaser.cue.3` | Keep your chest open and hold steady. |
| `ex.teaser.voice` | teaser |
| `ex.swimming.name` | Swimming |
| `ex.swimming.cue.1` | Lie face down, arms and legs long. |
| `ex.swimming.cue.2` | Lift your chest, arms and legs off the mat. |
| `ex.swimming.cue.3` | Flutter opposite arm and leg in small, quick beats. |
| `ex.swimming.voice` | swimming kicks |
| `ex.side-lying-leg-lift.name` | Side-lying leg lift |
| `ex.side-lying-leg-lift.cue.1` | Lie on your side, head on your lower arm. |
| `ex.side-lying-leg-lift.cue.2` | Hips stacked, lift the top leg a little above the hip. |
| `ex.side-lying-leg-lift.cue.3` | Lower it slowly, without rolling back. |
| `ex.side-lying-leg-lift.voice` | side leg lifts |
| `ex.spine-stretch-forward.name` | Spine stretch forward |
| `ex.spine-stretch-forward.cue.1` | Sit tall, legs long and a little wider than your hips. |
| `ex.spine-stretch-forward.cue.2` | Arms forward at shoulder height. |
| `ex.spine-stretch-forward.cue.3` | Round forward from the head down, then stack back up. |
| `ex.spine-stretch-forward.voice` | spine stretch forward |
| `sw.st-pilates-core.name` | Pilates core |
| `sw.st-pilates-core.note` | Two rounds of the mat moves: the hundred, roll-up, single- and double-leg stretch, swimming, side-lying leg lift, teaser and spine stretch. A mat helps. |

### 9.52 Route map (2.13.5)
Keys `map.*` in the 2.13 M1 block, and `out.routeNote` (O1) reworded. The words are §7.54's. FR *tu* (« Chiffres ·
Carte », « Revenir à ta position », « Fond de carte »), DE *du* („Zahlen · Karte“, „Zurück zu deiner Position“,
„Kartenbild“).

| Key | English |
|---|---|
| `map.view.label` | Show |
| `map.view.numbers` | Numbers |
| `map.view.map` | Map |
| `map.zoomIn` | Zoom in |
| `map.zoomOut` | Zoom out |
| `map.tiles` | Map pictures |
| `map.open` | Open the map |
| `map.locate` | Back to where you are |
| `map.offline` | No map pictures without the internet. Your line is still drawn. |

### 9.53 Train, the Bike page, Progress (3.0)
Keys `tab.train`, `train.*`, `bikep.*` and `stats.*` (the 3.0 group at the end of `js/i18n/en.js`); `hist.type.outdoor`
is §9.25's (the rides' chip: `mach.title` or `bikep.title` since 4.0.1, §7.73). The words are §7.59's. FR *tu* (« Entraînement », « Plans et défis »,
« Les tiennes », « Toutes prêtes »), DE *du* („Training“, „Pläne und Challenges“, „Deine“, „Fertige“).

| Key | English |
|---|---|
| `tab.train` | Train |
| `train.create` | Create |
| `train.week` | This week |
| `train.plans` | Plans and challenges |
| `train.workouts` | Workouts |
| `train.cardio` | Cardio |
| `train.body` | Body |
| `train.kind.bike` | Bike |
| `train.kind.outdoor` | Outside |
| `train.kind.outdoorSub` | Walk · run · ride |
| `train.kind.machines` | Machines |
| `train.kind.strength` | Strength |
| `train.kind.stretch` | Stretch |
| `train.kind.yoga` | Yoga |
| `train.kind.pilates` | Pilates |
| `train.kind.count` | {n} workouts |
| `train.kind.count.one` | 1 workout |
| `train.bike.connected` | Connected · ready |
| `train.bike.demo` | Demo bike |
| `train.bike.connecting` | Connecting… |
| `train.bike.idle` | Connect and ride |
| `train.allExercises` | All {n} exercises |
| `train.allExercisesSub` | Every move, by kind, equipment and body part |
| `train.startSession` | Start {name} |
| `train.newBike` | New bike workout |
| `train.yours` | Yours |
| `train.yoursEmpty` | None of yours yet. Make one, or open a ready-made one and edit a copy. |
| `train.ready` | Ready-made |
| `train.kindsAria` | Kind of workout |
| `train.tab.workouts` | Workouts |
| `train.tab.exercises` | Exercises · {n} |
| `train.create.plan` | Plan |
| `train.create.planSub` | What you do on which days, once or repeating |
| `train.create.challenge` | Challenge |
| `train.create.challengeSub` | With a friend, or a goal for yourself |
| `train.create.session` | Session |
| `train.create.sessionSub` | Several workouts, rides or walks in one go |
| `train.create.workout` | Workout |
| `train.create.workoutSub` | Strength, stretching, yoga or Pilates |
| `train.create.exercise` | Exercise |
| `train.create.exerciseSub` | A move of your own, for your workouts |
| `train.news.title` | New: Train is your start page |
| `train.news.body` | Plans, challenges, sessions and every kind of workout are here. Your bike is under Bike, and History is part of Progress now. |
| `train.news.open` | Got it |
| `bikep.title` | Bike |
| `bikep.workoutsSub` | {own} yours · {ready} ready-made |
| `stats.more` | More stats |
| `stats.records` | Records and totals |
| `stats.fitness` | Fitness and form |
| `stats.heart` | Heart rate |
| `stats.strength` | Strength |
| `stats.challenges` | Challenges |
| `stats.badges` | Badges |
| `stats.year` | Your year |
| `stats.title.records` | Records and totals |
| `stats.title.fitness` | Fitness and form |
| `stats.title.heart` | Heart rate |
| `stats.title.strength` | Strength |
| `stats.title.challenges` | Challenges |
| `stats.title.all` | All stats |
| `stats.empty` | Nothing to show here yet. |
| `stats.outdoor` | Outside records |
| `stats.title.outdoor` | Outside records |

### 9.54 Outdoor workouts, Outside records (3.1)
Keys `ow.*` (the 3.1 group at the end of `js/i18n/en.js`). The words are §7.60's. FR *tu* (« Partir librement »,
« Choisir une séance », « Accélère », « Ralentis »), DE *du* („Einfach los“, „Workout wählen“, „Schneller“,
„Langsamer“).

| Key | English |
|---|---|
| `ow.min` | {n} min |
| `ow.m` | {n} m |
| `ow.km` | {n} km |
| `ow.mi` | {n} mi |
| `ow.kmh` | {n} km/h |
| `ow.mph` | {n} mph |
| `ow.zone` | Zone {n} |
| `ow.meta` | {length} · {n} steps |
| `ow.meta.one` | {length} · 1 step |
| `ow.group` | Outside |
| `ow.row.label` | Workout |
| `ow.free` | Just go |
| `ow.freeSub` | No steps: walk, run or ride as you like |
| `ow.pick.title` | Choose a workout |
| `ow.noneYet` | None of yours yet. Make one, or edit a copy of a ready-made one. |
| `ow.full` | You have 30 outdoor workouts, the most there is room for. Delete one to make another. |
| `ow.new` | New outdoor workout |
| `ow.editAria` | Edit {name} |
| `ow.copyAria` | Edit a copy of {name} |
| `ow.copyName` | {name} (copy) |
| `ow.saved` | {name} saved |
| `ow.deleted` | Workout deleted |
| `ow.f.titleNew` | New outdoor workout |
| `ow.f.titleEdit` | Edit outdoor workout |
| `ow.f.name` | Name |
| `ow.f.namePh` | Walk–run Tuesday |
| `ow.f.needName` | Give it a name first. |
| `ow.f.step` | Step {n} |
| `ow.f.up` | Move step {n} up |
| `ow.f.down` | Move step {n} down |
| `ow.f.remove` | Remove step {n} |
| `ow.f.effort` | Step {n}: how hard |
| `ow.f.lengthKind` | Step {n}: time or distance |
| `ow.f.minutes` | Step {n}: minutes |
| `ow.f.distance` | Step {n}: distance |
| `ow.f.min` | min |
| `ow.f.km` | km |
| `ow.f.mi` | mi |
| `ow.f.target` | Step {n}: target |
| `ow.f.noTarget` | No target |
| `ow.f.pace` | Pace |
| `ow.f.speed` | Speed |
| `ow.f.paceAria` | Pace, minutes:seconds per {unit} |
| `ow.f.speedAria` | Speed in {unit} |
| `ow.f.add` | Add step |
| `ow.f.repeat` | Repeat the last two |
| `ow.f.note` | A heart-rate zone needs a strap or a watch. A pace or a speed is checked over the last 30 seconds. |
| `ow.f.share` | Share this workout |
| `oshare.text` | An outdoor workout for you in Momentum: {name} |
| `oshare.title` | Add this outdoor workout? |
| `oshare.lead` | A friend shared this outdoor workout with you. |
| `oshare.add` | Add to my outdoor workouts |
| `oshare.added` | Added to your outdoor workouts. |
| `ow.f.delete` | Delete |
| `ow.f.deleteAsk` | Delete {name}? |
| `ow.f.part` | Workout |
| `ow.live.step` | Step {n} of {count} |
| `ow.live.next` | Next: {what} · {length} |
| `ow.live.last` | Last step |
| `ow.live.ok` | On target |
| `ow.live.below` | Speed up |
| `ow.live.above` | Ease off |
| `ow.live.done` | Workout done |
| `ow.live.doneSub` | Keep going, or finish when you like. |
| `ow.say.start` | {name}. Let’s go. |
| `ow.say.step` | {what}, {length}. |
| `ow.say.stepTarget` | {what}, {length}, {target}. |
| `ow.say.zone` | zone {n} |
| `ow.say.pace` | pace {pace} |
| `ow.say.speed` | {speed} |
| `ow.say.done` | Workout done. Keep going, or finish when you like. |
| `ow.say.below` | A bit faster. |
| `ow.say.above` | Ease off a little. |
| `ow.d.title` | Workout · {name} |
| `ow.d.all` | All {count} steps done |
| `ow.d.some` | {n} of {count} steps done |
| `ow.d.step` | Step |
| `ow.rec.count` | {n} times |
| `ow.rec.count.one` | once |
| `ow.rec.longest` | Longest |
| `ow.rec.longestTime` | Longest time |
| `ow.rec.bestPace` | Best pace |
| `ow.rec.bestSpeed` | Best average speed |
| `ow.rec.fastestKm` | Fastest kilometre |
| `ow.rec.fastestMi` | Fastest mile |
| `ow.rec.fastest5k` | Fastest 5 km |
| `ow.effort.walk.recover` | Slow walk |
| `ow.effort.walk.easy` | Easy walk |
| `ow.effort.walk.steady` | Brisk walk |
| `ow.effort.walk.fast` | Power walk |
| `ow.effort.walk.sprint` | Fastest walk |
| `ow.effort.run.recover` | Walk |
| `ow.effort.run.easy` | Easy run |
| `ow.effort.run.steady` | Steady run |
| `ow.effort.run.fast` | Fast run |
| `ow.effort.run.sprint` | Sprint |
| `ow.effort.ride.recover` | Spin easy |
| `ow.effort.ride.easy` | Easy ride |
| `ow.effort.ride.steady` | Steady ride |
| `ow.effort.ride.fast` | Hard ride |
| `ow.effort.ride.sprint` | Sprint |
| `ow.ow-walk-run.name` | Walk–run starter |
| `ow.ow-brisk-walk.name` | Brisk walk intervals |
| `ow.ow-easy-run.name` | Easy run 30 |
| `ow.ow-run-intervals.name` | Run 6 × 1 min |
| `ow.ow-tempo.name` | Tempo run 20 |
| `ow.ow-km-repeats.name` | Kilometre repeats |
| `ow.ow-ride-intervals.name` | Ride 3 × 5 min |

### 9.55 Do it again, ready-made sessions, Activities (3.2)
Keys `again.*`, `rs.*` and `act.*` (the 3.2 group at the end of `js/i18n/en.js`); `hist.legend.ride` (§9.25)
changed. The words are §7.61's. FR *tu* (« À refaire », « Enchaînements tout prêts », « Activités »),
DE *du* („Nochmal“, „Fertige Kombi-Trainings“, „Aktivitäten“).

| Key | English |
|---|---|
| `again.title` | Do it again |
| `again.aria` | Start {name} again |
| `again.last` | Last: {day} |
| `again.ride` | Ride |
| `rs.row` | Ready-made sessions |
| `rs.rowSub` | {n} to start at once or make yours |
| `rs.title` | Ready-made sessions |
| `rs.copyAria` | Add {name} to my sessions |
| `rs.copied` | {name} added to your sessions |
| `rs.rs-ride-stretch.name` | Warm-up, ride 45, full stretch |
| `rs.rs-ride-core.name` | Ride 30, core, stretch |
| `rs.rs-walk-core.name` | Walk 20 and core |
| `rs.rs-run-yoga.name` | Easy run and yoga |
| `rs.rs-strength-stretch.name` | Full body and stretch |
| `set.activities` | Activities |
| `set.activities.help` | What you do: the others leave Train and the lists |
| `act.lead` | Switch off what you don’t do. Its tile and its workouts leave Train and the pickers; your history keeps everything. |
| `act.bike` | Bike |
| `act.outdoor` | Outside |
| `act.machines` | Machines |
| `act.strength` | Strength |
| `act.stretch` | Stretch |
| `act.yoga` | Yoga |
| `act.pilates` | Pilates |
| `act.all` | All |
| `act.none` | None |

### 9.56 Your own training plans (3.3)
Keys `tp.*` (the 3.3 group at the end of `js/i18n/en.js`; 3.3.1 adds `tp.share.*` in its own group after it). The
words are §7.62's. FR *tu* (« Modifier ce plan »,
« Nouveau plan d’entraînement », « Facile » · « Régulier » · « Séance »), DE *du* („Plan bearbeiten“, „Neuer
Trainingsplan“, „Locker“ · „Gleichmäßig“ · „Workout“).

| Key | English |
|---|---|
| `tp.edit` | Edit this plan |
| `tp.new` | New training plan |
| `tp.newName` | My training plan |
| `tp.copyName` | {name} (my version) |
| `tp.untitled` | Untitled plan |
| `tp.desc` | Your own plan. |
| `tp.descFrom` | Your version of {name}. |
| `tp.weeks` | {n} weeks |
| `tp.weeks.one` | 1 week |
| `tp.perWeek` | {n} rides a week |
| `tp.perWeek.one` | 1 ride a week |
| `tp.rides` | {n} rides |
| `tp.rides.one` | 1 ride |
| `tp.editTitle` | Edit plan |
| `tp.copyNote` | Your own copy of {name}: the ready-made plan stays as it is. |
| `tp.copyNoteFollow` | Your own copy of {name} takes its place, with the rides you’ve done or skipped. |
| `tp.followNote` | You follow this plan: the rides you’ve done or skipped keep their marks. |
| `tp.name` | Name |
| `tp.nameErr` | Give your plan a name. |
| `tp.weekMenu` | More for week {n} |
| `tp.weekDup` | Duplicate week |
| `tp.weekUp` | Move week up |
| `tp.weekDown` | Move week down |
| `tp.weekDelete` | Delete week |
| `tp.addWeek` | Add week |
| `tp.addRide` | Add ride |
| `tp.rideAria` | Ride {n}: {name} |
| `tp.rideUp` | Move ride {n} up |
| `tp.rideDown` | Move ride {n} down |
| `tp.sr.moved` | Ride {from} is now ride {to}. |
| `tp.workoutLine` | Bike workout · {n} min |
| `tp.rideTitle` | Week {week} · ride {n} |
| `tp.kind` | Ride |
| `tp.kind.easy` | Easy |
| `tp.kind.steady` | Steady |
| `tp.kind.workout` | Workout |
| `tp.minutes` | Minutes |
| `tp.min` | min |
| `tp.workout` | Bike workout |
| `tp.yours` | Your bike workouts |
| `tp.library` | Library |
| `tp.deleteRide` | Delete ride |
| `tp.lastRide` | A week keeps at least one ride: delete the week instead. |
| `tp.saved` | “{name}” saved |
| `tp.full` | You have {n} training plans of your own, the most Momentum keeps. Delete one first. |
| `tp.delete` | Delete this plan |
| `tp.deleteTitle` | Delete “{name}”? |
| `tp.deleteBody` | Your rides stay in History. |
| `tp.deleteOk` | Delete |
| `tp.deleted` | “{name}” deleted |
| `tp.leaveTitle` | Discard your changes? |
| `tp.leaveBody` | Your changes to this plan aren’t saved yet. |
| `tp.leave` | Discard |
| `tp.keep` | Keep editing |
| `tp.share.add` | Add to my training plans |
| `tp.share.added` | “{name}” is in your training plans. |

### 9.57 Workouts and sessions (3.4)
Keys `play.*` and `combo.shareAria`, `combo.shareThis` (the 3.4 group at the end of `js/i18n/en.js`). The words are
§7.63's. FR *tu* (« Côté gauche », « Côtés en alternance », « Changement de côté », « Partager cet enchaînement »),
DE *du* („Linke Seite“, „Seiten im Wechsel“, „Seitenwechsel“, „Dieses Kombi-Training teilen“).

| Key | English |
|---|---|
| `play.side.left` | Left side |
| `play.side.right` | Right side |
| `play.side.alt` | Alternate sides |
| `play.keep.ask` | Rest {time} instead of {was} from now on? |
| `play.keep.yes` | Yes |
| `play.keep.done` | Every {was} rest is now {time}. |
| `play.nextZoom` | Show {name} larger |
| `play.switch` | Switch sides |
| `play.switch.help` | The pause between the left and the right side of an exercise done on each side. |
| `combo.shareAria` | Share {name} |
| `combo.shareThis` | Share this session |

### 9.58 Train and Create (3.5)
Keys `tab.create`, `tr.*` and `cr.*` (the 3.5 group at the end of `js/i18n/en.js`); 3.5.1 `kit.unset` and `pg.*`; 3.5.2 `pl.last`. The words are §7.64's. FR *tu*
(« Créer », « Démarrer », « Tes enchaînements », « Modèles à copier »), DE *du* („Erstellen“, „Loslegen“, „Deine
Kombi-Trainings“, „Vorlagen zum Kopieren“).

| Key | English |
|---|---|
| `tab.create` | Create |
| `tr.start` | Start |
| `tr.sessions` | Your sessions |
| `tr.weekGoal` | / {goal} min |
| `tr.news` | New: a Create tab for everything you make |
| `cr.new` | New |
| `cr.models` | Ready-made, to copy |
| `cr.copyAria` | Copy {name} into your workouts |
| `cr.newOutdoor` | Outdoor workout |
| `cr.newOutdoorSub` | A walk, run or ride outside, in steps |
| `kit.unset` | Say what you have |
| `pg.streaks` | Streaks: {days} · {weeks} |
| `pg.records` | Records |
| `pg.fitness` | Fitness |
| `pg.heart` | Heart |
| `pg.strength` | Strength |
| `pg.outdoor` | Outside |
| `pg.challenges` | Challenges |
| `pg.badges` | Badges |
| `pg.year` | Year |
| `pl.last` | last time {value} |

### 9.59 − and + on a timed set (3.6)
Keys `pl.*` and `play.adjust*` (the 3.6 group at the end of `js/i18n/en.js`). The words are §7.65's; `{n}` is the
setting's seconds (the `.one` forms at 1: "1 second less"). FR *tu* (« Boutons − et + », « 0:45 au lieu de 0:30 pour
les séries suivantes ? »), DE *du* („Tasten − und +“, „0:45 statt 0:30 für die nächsten Sätze?“).

| Key | English |
|---|---|
| `pl.minus` | −{n} s |
| `pl.plus` | +{n} s |
| `pl.minusAria` | {n} seconds less |
| `pl.minusAria.one` | 1 second less |
| `pl.plusAria` | {n} seconds more |
| `pl.plusAria.one` | 1 second more |
| `pl.workKeep.ask` | {time} instead of {was} for the next sets? |
| `pl.workKeep.done` | The next sets now last {time}. |
| `play.adjust` | − and + buttons |
| `play.adjust.help` | The seconds they take off or add, in a rest or a timed set. |

### 9.60 Appearance (3.7)
Keys `set.group.appearance`, `set.accent*` and `set.appearance.sum` (the 3.7 group at the end of `js/i18n/en.js`);
`set.sum.general` now names the language (§9.26). The words are §7.66's. FR *tu* (« Apparence », « Couleur
d’accent », « Soleil couchant »), DE *du* („Darstellung“, „Akzentfarbe“, „Abendrot“).

| Key | English |
|---|---|
| `set.group.appearance` | Appearance |
| `set.appearance.sum` | {theme} · {accent} |
| `set.accent` | Accent colour |
| `set.accent.help` | Buttons, rings, the selected tab and highlights. |
| `set.accent.sunset` | Sunset |
| `set.accent.ocean` | Ocean |
| `set.accent.violet` | Violet |
| `set.accent.mint` | Mint |
| `set.accent.lime` | Lime |
| `set.accent.graphite` | Graphite |

### 9.61 Account (3.10)
Keys `set.group.account` and `acc.*` (the 3.10 group at the end of `js/i18n/en.js`); the words are §7.67's. FR *tu*
(« Compte », « Se connecter », « Supprimer le compte »), DE *du* („Konto“, „Anmelden“, „Konto löschen“).

| Key | English |
|---|---|
| `set.group.account` | Account |
| `acc.sum.off` | Not signed in |
| `acc.you` | You |
| `acc.row.signIn` | Sign in |
| `acc.row.signIn.help` | Your activities, workouts, health logs and settings on all your devices. |
| `acc.row.signedIn` | Your activities, workouts, health logs and settings sync on every device where you sign in. |
| `acc.sync` | Sync |
| `acc.sync.now` | Sync now |
| `acc.sync.busy` | Syncing… |
| `acc.sync.never` | Not synced yet |
| `acc.sync.atTime` | Last synced at {when} |
| `acc.sync.atDay` | Last synced {when} |
| `acc.sync.held` | {n} items from your account couldn't be added here: a list is full, or Momentum needs an update. |
| `acc.sync.held.one` | 1 item from your account couldn't be added here: a list is full, or Momentum needs an update. |
| `acc.sync.offline` | Offline: it syncs when you're back online. |
| `acc.sync.error` | Couldn't sync. It tries again soon. |
| `acc.sync.otherAccount` | This device holds another account's activities, so it doesn't sync with this one. Sign out, then sign in with that account. |
| `acc.sync.asleep` | The cloud isn't answering. It tries again soon. |
| `acc.signOut` | Sign out |
| `acc.signOut.help` | This device keeps its activities. |
| `acc.signOut.title` | Sign out on this device? |
| `acc.signOut.body` | Your activities stay on this device and in your account. They stop syncing here until you sign in again. |
| `acc.signedOut` | Signed out |
| `acc.delete` | Delete account |
| `acc.delete.help` | Deletes your account and everything kept in the cloud. |
| `acc.delete.title` | Delete your account? |
| `acc.delete.body` | Your account and everything kept in it (activities, workouts, health logs, settings) are deleted from the cloud for good. Each device keeps its own copy. |
| `acc.deleted` | Account deleted |
| `acc.welcome` | Signed in as {email} |
| `acc.sheet.title` | Sign in to sync |
| `acc.sheet.lead` | Your activities, workouts, health logs and settings stay the same on every device where you sign in. What is on this device is added to your account. |
| `acc.google` | Continue with Google |
| `acc.google.loading` | Loading Google sign-in… |
| `acc.google.failed` | Google sign-in didn't load. Check your connection, then open this again. |
| `acc.google.update` | To sign in with Google, update the Momentum app. |
| `acc.or` | or |
| `acc.email` | Email |
| `acc.email.send` | Email me a code |
| `acc.code` | Code from the email |
| `acc.code.sent` | We sent a code to {email}. It can take a minute. |
| `acc.code.go` | Sign in |
| `acc.code.again` | Send a new code |
| `acc.code.other` | Use another email |
| `acc.where` | Kept in the EU (Supabase, Frankfurt). Delete your account any time in Settings › Account. |
| `acc.err.offline` | No connection. Try again when you're online. |
| `acc.err.rate` | Too many tries. Wait a few minutes, then try again. |
| `acc.err.code` | That code didn't work. Check it, or send a new one. |
| `acc.err.email` | Check the email address. |
| `acc.err.noGoogle` | There's no Google account on this phone. Add one in Android's settings, then try again. |
| `acc.err.failed` | Sign-in didn't work. Try again. |
| `acc.err.unavailable` | The cloud isn't answering right now. Try again later. |
| `acc.err.config` | Accounts aren't set up in this copy of Momentum. |

### 9.62 Weight control (D54)
Keys `wgt.*` and `set.you.born*` (the D54 group at the end of `js/i18n/en.js`). The words are §7.68's. FR *tu*
(« Poids », « Pesée », « IMC », « Tour de taille »), DE *du* („Gewicht“, „Wiegen“, „BMI“, „Taillenumfang“).

| Key | English |
|---|---|
| `wgt.link` | Your weight |
| `wgt.short` | Weight |
| `set.you.born` | Date of birth |
| `set.you.born.help` | For your exact age: heart-rate zones and calories. |
| `wgt.title` | Weight |
| `wgt.add` | Add a weigh-in |
| `wgt.addFirst` | Add your first weigh-in |
| `wgt.when` | {day}, {time} |
| `wgt.now.title` | Where you are |
| `wgt.empty.lead` | Weigh yourself a few times a week, at the same time of day: Momentum draws your trend, works out your BMI and shows the way to a goal. |
| `wgt.now.latest` | Latest |
| `wgt.now.avg` | 7-day average |
| `wgt.now.pace` | Pace |
| `wgt.unit.perWeek` | {unit}/wk |
| `wgt.bmi.short` | BMI |
| `wgt.now.paceWait` | Your pace shows after a week of weigh-ins. |
| `wgt.graph.title` | Over time |
| `wgt.graph.what` | Show |
| `wgt.graph.range` | Period |
| `wgt.range.30d` | 30 days |
| `wgt.range.90d` | 90 days |
| `wgt.range.1y` | 1 year |
| `wgt.range.all` | All |
| `wgt.chart.weight` | Weight |
| `wgt.chart.bmi` | BMI |
| `wgt.chart.weighIns` | Weigh-ins |
| `wgt.chart.trend` | 7-day trend |
| `wgt.chart.goal` | Goal |
| `wgt.chart.healthy` | Healthy range |
| `wgt.chart.empty` | No weigh-in in this period. |
| `wgt.chart.goalAt` | Goal {v} |
| `wgt.chart.read` | {date} · {v} · trend {avg} |
| `wgt.chart.readBmi` | {date} · BMI {v} |
| `wgt.chart.aria` | {what}: {n} weigh-ins, the trend from {from} to {to} |
| `wgt.chart.aria.one` | {what}: 1 weigh-in, {to} |
| `wgt.goal.title` | Goal |
| `wgt.goal.none` | Set a goal weight, by a date or at a pace: Momentum shows how far you are and when you get there. |
| `wgt.goal.set` | Set a goal |
| `wgt.goal.edit` | Change the goal |
| `wgt.goal.byOn` | by {date} |
| `wgt.goal.from` | From {from} |
| `wgt.goal.left` | {pct} · {left} to go |
| `wgt.goal.reached` | Reached |
| `wgt.goal.projWait` | After a week of weigh-ins, Momentum says when your trend gets there. |
| `wgt.goal.proj` | At your current pace ({pace}): {date}. |
| `wgt.goal.projThere` | Your trend is there. |
| `wgt.goal.projAway` | Your trend isn't heading there yet. |
| `wgt.goal.noWeigh` | Add a weigh-in to follow your goal. |
| `wgt.goal.weight` | Goal weight ({unit}) |
| `wgt.goal.how` | How |
| `wgt.goal.byDate` | By a date |
| `wgt.goal.byPace` | At a pace |
| `wgt.goal.date` | Date |
| `wgt.goal.pace` | Pace |
| `wgt.goal.lead` | You weigh {now} now. |
| `wgt.goal.lineLose` | {left} to lose: {pace}, until {date}. |
| `wgt.goal.lineGain` | {left} to gain: {pace}, until {date}. |
| `wgt.goal.there` | You're at your goal. Keep it steady. |
| `wgt.goal.late` | This date has passed: choose a new one. |
| `wgt.goal.tooFast` | That's faster than about 1 % of your weight a week ({safe}). A gentler pace is easier to keep, and kinder to your muscles. |
| `wgt.goal.young` | Under 18, talk to a doctor or a parent before aiming at a weight: you're still growing. |
| `wgt.goal.saved` | Goal saved. |
| `wgt.goal.removed` | Goal removed. |
| `wgt.goal.remove` | Remove the goal |
| `wgt.perWeek` | {value} a week |
| `wgt.bmi.title` | BMI |
| `wgt.bmi.noHeight` | Add your height to see your BMI and the healthy weight range for it. |
| `wgt.bmi.addHeight` | Add your height |
| `wgt.bmi.cat.under` | Underweight |
| `wgt.bmi.cat.healthy` | Healthy weight |
| `wgt.bmi.cat.over` | Overweight |
| `wgt.bmi.cat.obese1` | Obesity, class 1 |
| `wgt.bmi.cat.obese2` | Obesity, class 2 |
| `wgt.bmi.cat.obese3` | Obesity, class 3 |
| `wgt.bmi.range` | Healthy weight for {height}: {range}. |
| `wgt.bmi.young` | Under 18, BMI is read on growth charts for your age and sex, so Momentum gives no category. |
| `wgt.bmi.note` | BMI can't tell muscle from fat, nor where the fat sits: muscular people can read as overweight. Your waist says more about health. |
| `wgt.energy.title` | Energy |
| `wgt.energy.need` | Add your date of birth, your height and a weight to see your daily energy estimate. |
| `wgt.energy.young` | Under 18, Momentum gives no daily estimate: the formula is made for adults, and a body that grows needs more. |
| `wgt.energy.profile` | Open your profile |
| `wgt.energy.rest` | Resting (BMR) |
| `wgt.energy.everyday` | With everyday life |
| `wgt.energy.workouts` | Your workouts, a day |
| `wgt.energy.week` | {kcal} in the last 7 days ({n} workouts) |
| `wgt.energy.week.one` | {kcal} in the last 7 days (1 workout) |
| `wgt.energy.total` | Total |
| `wgt.energy.perDay` | ≈ {kcal} a day |
| `wgt.energy.life` | Everyday life |
| `wgt.life.sit` | Mostly sitting |
| `wgt.life.mixed` | Some walking |
| `wgt.life.feet` | On your feet |
| `wgt.energy.lose` | Your goal's pace, {pace}, means about {kcal} a day less than this. |
| `wgt.energy.gain` | Your goal's pace, {pace}, means about {kcal} a day more than this. |
| `wgt.energy.sex` | Set your sex in your profile for a closer estimate. |
| `wgt.energy.note` | Estimates: the resting rate by Mifflin–St Jeor, your workouts as Momentum counted them. Real needs vary by 10 % or more. |
| `wgt.waist.title` | Waist |
| `wgt.waist.add` | Measure your waist |
| `wgt.waist.lead` | Your waist tells more than BMI about health. Measure it now and then. |
| `wgt.waist.how` | Measure halfway between your lowest rib and the top of your hip bone, after breathing out. |
| `wgt.waist.ratio` | Waist-to-height ratio: {v}. Under 0.5 is the aim. |
| `wgt.waist.noHeight` | Add your height to see the waist-to-height ratio. |
| `wgt.waist.band.ok` | No raised risk |
| `wgt.waist.band.raised` | Raised risk |
| `wgt.waist.band.high` | High risk |
| `wgt.log.title` | Log |
| `wgt.log.count` | {n} entries |
| `wgt.log.count.one` | 1 entry |
| `wgt.log.waist` | Waist {v} |
| `wgt.log.all` | Show all {n} |
| `wgt.remind.title` | Weigh-in reminder |
| `wgt.remind.help` | Your calendar reminds you to weigh in. |
| `wgt.remind.lead` | Same days, same time, same scale: that is how weigh-ins compare best. Pick the days and the time. |
| `wgt.remind.event` | Weigh-in · Momentum |
| `wgt.remind.alarm` | Time to weigh in |
| `wgt.remind.file` | momentum-weigh-in.ics |
| `wgt.sheet.add` | Add a weigh-in |
| `wgt.sheet.edit` | Change the weigh-in |
| `wgt.sheet.day` | Day |
| `wgt.sheet.time` | Time |
| `wgt.sheet.weight` | Weight ({unit}) |
| `wgt.sheet.waist` | Waist ({unit}) |
| `wgt.sheet.optional` | Optional |
| `wgt.sheet.note` | Weigh yourself in the morning, after the toilet and before eating: the same conditions each time keep the trend true. |
| `wgt.sheet.noDate` | Choose a day and a time. |
| `wgt.sheet.nothing` | Enter a weight or a waist. |
| `wgt.sheet.delete` | Delete |
| `wgt.toast.added` | Weigh-in added. |
| `wgt.toast.saved` | Weigh-in saved. |
| `wgt.toast.deleted` | Weigh-in deleted. |
| `wgt.readonly` | This weight log comes from a newer Momentum: update the app to change it. |
| `wgt.born.lead` | Your exact age keeps your heart-rate zones and calories right, birthday after birthday. |
| `wgt.born.age` | {n} years old |
| `wgt.born.yearOnly` | Only the year is on file ({year}): add the day for an exact age. |
| `wgt.unit.cm` | cm |
| `wgt.unit.in` | in |
| `wgt.ftIn` | {ft} ft {in} in |

### 9.63 Machines (3.13)
Keys `mach.*` (the 3.13 group of `js/i18n/en.js`, after the 2.13 O1 block), with `train.kind.machines` (§9.53)
and `act.machines` (§9.55); the live notification names a machine session by its type (`mach.type.*`). The words are
§7.69's; the outdoor keys the page shares (`out.k.*`, `out.chip.*`, `out.short.*`, Finish, Pause, Resume, the strap
row) keep §9.48's words. FR *tu* (« Tapis », « Rameur », « Elliptique », « Commande du tapis »), DE *du* („Laufband“,
„Rudergerät“, „Crosstrainer“, „Bandsteuerung“).

| Key | English |
|---|---|
| `mach.title` | Machines |
| `mach.type.treadmill` | Treadmill |
| `mach.type.rower` | Rower |
| `mach.type.crosstrainer` | Cross-trainer |
| `mach.connect` | Connect |
| `mach.demo` | Try the demo |
| `mach.disconnect` | Disconnect |
| `mach.line.none` | Not connected. Switch the machine on, then tap Connect. |
| `mach.line.choose.treadmill` | Choose your treadmill in the list… |
| `mach.line.choose.rower` | Choose your rower in the list… |
| `mach.line.choose.crosstrainer` | Choose your cross-trainer in the list… |
| `mach.line.connecting` | Connecting… |
| `mach.line.connected` | Connected: {name} |
| `mach.line.demo` | Demo machine: {name} |
| `mach.read.wait` | Waiting for its numbers… |
| `mach.read.beltStill` | Belt not moving |
| `mach.read.still` | Not moving |
| `mach.read.strokes` | {n} strokes/min |
| `mach.read.steps` | {n} steps/min |
| `mach.hr.none` | Heart rate from the machine, or connect a strap (optional) |
| `mach.note` | The session starts by itself when the machine starts moving, or tap Start. Keep this page open: the screen stays on. |
| `mach.err.device` | This device |
| `mach.err.not.treadmill` | {name} doesn't send treadmill data Momentum can read. |
| `mach.err.not.rower` | {name} doesn't send rowing data Momentum can read. |
| `mach.err.not.crosstrainer` | {name} doesn't send cross-trainer data Momentum can read. |
| `mach.err.found.treadmill` | It looks like a treadmill: pick Treadmill above. |
| `mach.err.found.rower` | It looks like a rower: pick Rower above. |
| `mach.err.found.crosstrainer` | It looks like a cross-trainer: pick Cross-trainer above. |
| `mach.err.found.bike` | It looks like an exercise bike: pick Bike above. |
| `mach.err.btOff` | Bluetooth is off. Turn it on, then tap Connect. |
| `mach.err.gatt` | Couldn't connect. Wake the machine (press a button on it) and make sure no other phone, watch or app is connected to it: it talks to one at a time. Then try again. |
| `mach.err.timeout` | The machine didn't answer. Wake it, disconnect it from any other phone, watch or app, then try again. |
| `mach.err.unsupported` | Bluetooth isn't available here. Use Chrome on Android or the Momentum app. You can still try the demo. |
| `mach.belt.title` | Belt control |
| `mach.belt.switch` | Control the belt from Momentum |
| `mach.belt.offSub` | Off: you set the speed and incline on the treadmill. |
| `mach.belt.onSub` | On: Momentum can start and stop the belt and change its speed and incline. |
| `mach.belt.top` | Top speed |
| `mach.belt.topDown` | Lower the top speed |
| `mach.belt.topUp` | Raise the top speed |
| `mach.belt.topNote` | Momentum never asks the belt to go faster than this. |
| `mach.belt.none` | This treadmill doesn't take speed commands from apps. Use its own buttons. |
| `mach.belt.safety` | Clip the safety key to your clothes: its cord stops the belt if you fall behind. |
| `mach.belt.askTitle` | Let Momentum control the belt? |
| `mach.belt.askBody` | Momentum will be able to start the belt and change its speed and incline. Stand on the side rails when the belt starts, and keep the safety key clipped on. Stop belt, on the live screen, stops it at once. |
| `mach.belt.askOk` | Switch on |
| `mach.belt.start` | Start belt |
| `mach.belt.stop` | Stop belt |
| `mach.belt.slower` | Slower |
| `mach.belt.faster` | Faster |
| `mach.belt.lower` | Less incline |
| `mach.belt.higher` | More incline |
| `mach.belt.atTop` | Top speed reached: {speed}. |
| `mach.belt.refused` | The treadmill didn't take it. Use its own buttons. |
| `mach.belt.stopFailed` | Couldn't reach the treadmill. Press Stop on it or pull the safety key. |
| `mach.belt.stopped` | Belt stopped. |
| `mach.belt.safetyKey` | Safety key pulled: the belt stopped. |
| `mach.k.incline` | Incline |
| `mach.k.pace500` | Pace |
| `mach.k.avgPace500` | Avg pace |
| `mach.k.strokeRate` | Stroke rate |
| `mach.k.strokes` | Strokes |
| `mach.k.stepRate` | Step rate |
| `mach.k.power` | Power |
| `mach.k.resistance` | Resistance |
| `mach.k.inclineAvgMax` | Incline avg / max |
| `mach.k.powerAvgMax` | Power avg / max |
| `mach.u.per500` | /500 m |
| `mach.u.perMin` | /min |
| `mach.live.lost` | Machine not connected. Your time is kept. |
| `mach.kind.treadmill` | Treadmill |
| `mach.kind.rower` | Rowing machine |
| `mach.kind.crosstrainer` | Cross-trainer |
| `mach.d.demo` | Demo session: it doesn't count in your totals. |
| `mach.d.device` | Machine: {name} |
| `mach.d.belt` | Belt control on · top speed {speed} |
| `mach.d.deleteConfirm` | Delete this session? |
| `mach.name.treadmill.morning` | Morning treadmill |
| `mach.name.treadmill.lunch` | Lunch treadmill |
| `mach.name.treadmill.afternoon` | Afternoon treadmill |
| `mach.name.treadmill.evening` | Evening treadmill |
| `mach.name.treadmill.night` | Night treadmill |
| `mach.name.treadmill.any` | Treadmill |
| `mach.name.rower.morning` | Morning row |
| `mach.name.rower.lunch` | Lunch row |
| `mach.name.rower.afternoon` | Afternoon row |
| `mach.name.rower.evening` | Evening row |
| `mach.name.rower.night` | Night row |
| `mach.name.rower.any` | Row |
| `mach.name.crosstrainer.morning` | Morning cross-trainer |
| `mach.name.crosstrainer.lunch` | Lunch cross-trainer |
| `mach.name.crosstrainer.afternoon` | Afternoon cross-trainer |
| `mach.name.crosstrainer.evening` | Evening cross-trainer |
| `mach.name.crosstrainer.night` | Night cross-trainer |
| `mach.name.crosstrainer.any` | Cross-trainer |

### 9.64 3.14: what pedalling starts, sessions after the fact, tile names
Keys `auto.*` and `ready.notNow*` (§7.70), `join.*` (§7.71), `tile.mm.<power|hr|cadence|speed>.<mode>` (§7.55, which
replace the 2.14 tags `tile.mode.*`), `rel.r3140.*`; `ready.line` and `set.riding.autoStart.help` change. 3.14.1: the
auto-start settings `set.riding.autoStart.*` (§5.7, §7.70; the help changes again, as the sheet's lead), `ready.lineTap`
/ `ready.lineStart`, `auto.subTap` and `rel.r3141.1`. FR *tu*
(« Démarrer l’enregistrement ? », « Pas maintenant », « Ajouter à un enchaînement »), DE *du* („Aufzeichnung
starten?“, „Jetzt nicht“, „Zu einem Kombi-Training hinzufügen“).

| Key | English |
|---|---|
| `auto.title` | Start recording? |
| `auto.sub` | Starts by itself in {n} s if you keep pedalling. |
| `auto.subNow` | Starting… |
| `auto.subTap` | Tap what to record. Nothing records until you do. |
| `auto.ride` / `auto.justRide` | Ride / Just a ride |
| `auto.today` | Planned for today |
| `auto.notNow` | Not now |
| `ready.notNowTitle` / `ready.notNowLine` | Not recording / You chose Not now. Tap Start ride when you want to record. |
| `ready.line` | Momentum asks what to record, then starts on its own. |
| `ready.lineTap` / `ready.lineStart` | Momentum asks what to record and waits for your tap. / Recording starts on its own. |
| `set.riding.autoStart.help` | With the bike connected and nothing recording. Whatever you choose, the ride begins at your first pedalling second. |
| `set.riding.autoStart.ask` / `.tap` / `.start` / `.off` | Ask first / Ask, and wait for my tap / Start without asking / Off |
| `set.riding.autoStart.ask.sub` | Big buttons: today's session, a ride… If you keep pedalling, the first one starts by itself. |
| `set.riding.autoStart.tap.sub` | Nothing records until you tap. With the screen off, nothing starts. |
| `set.riding.autoStart.start.sub` | What the question would offer first: today's session if it begins on the bike, else a ride. |
| `set.riding.autoStart.off.sub` | Tap Start ride to record. |
| `set.riding.autoStart.after` / `.afterStart` / `.wait` | Pedalling before the question / Pedalling before it starts / Time to answer before it starts |
| `set.riding.autoStart.line.ask` / `.tap` / `.start` / `.off` | Asks after {after} s of pedalling, then starts by itself {wait} s later. / Asks after {after} s of pedalling and waits for your tap. / Starts after {after} s of pedalling, without asking. / Off: tap Start ride to record. |
| `join.add` / `join.out` | Add to a session… / Take out of the session |
| `join.title` | Add to a session |
| `join.sessions` | Sessions within {h} hours |
| `join.new` / `join.newHint` | New session with… / Pick the activities that go with this one. |
| `join.this` | this one |
| `join.name` / `join.make` | Session name / Make the session |
| `join.none` | Nothing else within {h} hours of this activity. |
| `join.added` / `join.made` / `join.taken` | Added to {name} / Session made: {name} / Taken out of {name} |
| `tile.mm.speed.now` / `.avg30` / `.lap` / `.lastLap` / `.ride` | Speed / Avg speed 30 s / Lap avg speed / Last lap avg speed / Avg speed |
| `tile.mm.power.now` / `.avg30` / `.lap` / `.lastLap` / `.ride` | Power / Avg power 30 s / Lap avg power / Last lap avg power / Avg power |
| `tile.mm.hr.now` / `.avg30` / `.lap` / `.lastLap` / `.ride` | BPM / Avg BPM 30 s / Lap avg BPM / Last lap avg BPM / Avg BPM |
| `tile.mm.cadence.now` / `.avg30` / `.lap` / `.lastLap` / `.ride` | Cadence / Avg cadence 30 s / Lap avg cadence / Last lap avg cadence / Avg cadence |
| `rel.r3140.1` | Pedalling now asks what to record first: the session or workout planned for today, a ride, or another session that starts on the bike — big buttons, nothing to type. Keep pedalling and it starts by itself after 10 seconds, or tap Not now. |
| `rel.r3140.2` | Add to a session: from a finished activity’s ⋯ menu or its row in Progress, add it to a session done within 6 hours, or make a new session with the activities done around it. Take out of the session undoes it. Both sync. |
| `rel.r3140.3` | On the ride screen a tile’s label says just what it shows — Speed, Avg speed 30 s, Lap avg speed… — and a tap shows it big for a moment. The workout bar’s steps to come are empty boxes that fill up as you ride. |
| `rel.r3141.1` | Settings › Bike rides › Start automatically when I pedal: ask first, ask and wait for your tap, or start without asking — and after how many seconds of pedalling. Whatever you choose, the ride begins at your first pedalling second. |

### 9.65 3.15: your screens your way
Keys `scr.*` (§7.72: the ride screen's pages, the floating numbers, the notification numbers, the widget's parts),
`widget.next` / `widget.last` (the widget's lines), `remind.words` (the reminder's own words, §5.7.2),
`alert.notifyNow` (an alert notification's second line) and `rel.r3150.*`. FR *tu* (« Afficher cette page »,
« Chiffres flottants »), DE *du* („Diese Seite zeigen“, „Schwebende Werte“).

| Key | English |
|---|---|
| `scr.lead` | Choose what each page of the ride screen shows, or hide a page. Swipe between them while you ride. |
| `scr.page.main` | Main page |
| `scr.showPage` | Show this page |
| `scr.shown` | Shown |
| `scr.hidden` | Hidden |
| `scr.moveUp` | Move {name} up |
| `scr.moveDown` | Move {name} down |
| `scr.tile.none` | Nothing |
| `scr.tile.noneSub` | The tile goes and the others take its room |
| `scr.tile.starts` | Each ride starts on |
| `scr.lapsMini` | Your last laps, under the numbers |
| `scr.graph.window` | Time shown |
| `scr.graph.lanes` | Under the graph |
| `scr.graph.zones.auto` | Automatic |
| `scr.graph.zones.off` | Off |
| `scr.laps.card` | This lap’s numbers |
| `scr.laps.tableHead` | Every lap |
| `scr.laps.table` | Lap table |
| `scr.laps.tableSub` | A row for each lap |
| `scr.numbers` | {n} numbers |
| `scr.numbers.one` | 1 number |
| `scr.parts` | {n} parts |
| `scr.parts.one` | 1 part |
| `scr.reset` | Reset to default |
| `scr.float.title` | Floating numbers |
| `scr.float.row` | Which numbers float over a video, and how many |
| `scr.float.lead` | The small window that floats over a video or another app shows these numbers, the first ones bigger. |
| `scr.float.auto` | Automatic |
| `scr.float.autoSub` | Time, your main number, cadence, heart rate and distance |
| `scr.float.which` | Your numbers |
| `scr.float.count` | {n} of up to {max} |
| `scr.notify.title` | Notification numbers |
| `scr.notify.row` | What an alert’s notification adds |
| `scr.notify.rowApp` | What the notification shows while you ride |
| `scr.notify.leadApp` | With the screen off, the notification shows your time and these numbers, in this order. An alert’s notification ends with them too. |
| `scr.notify.lead` | When an alert comes while Momentum is in the background, its notification ends with these numbers, in this order. |
| `scr.notify.example` | For example: {values} |
| `scr.notify.max` | Up to {max} numbers. |
| `scr.notify.none` | None |
| `scr.widget.title` | Home-screen widget |
| `scr.widget.row` | What Momentum’s widget shows |
| `scr.widget.lead` | Choose what the widget on your home screen shows, top to bottom. |
| `scr.widget.fit` | A small widget shows what fits: make it taller to see more. To come back here, touch and hold the widget. |
| `scr.widget.week` | This week |
| `scr.widget.week.sub` | Your minutes against your weekly goal |
| `scr.widget.strength` | Strength days |
| `scr.widget.strength.sub` | Once you do strength workouts and their goal is on |
| `scr.widget.streak` | Streak |
| `scr.widget.streak.sub` | The days in a row you moved |
| `scr.widget.next` | Up next |
| `scr.widget.next.sub` | The next workout your plans hold |
| `scr.widget.last` | Last activity |
| `scr.widget.last.sub` | What you did last, and when |
| `scr.widget.start` | Start ride |
| `scr.widget.start.sub` | A button that opens the ride screen |
| `widget.next` | Up next · {day} · {name} |
| `widget.last` | Last · {day} · {name} |
| `remind.words` | Reminder text |
| `alert.notifyNow` | Now {values} |
| `rel.r3150.1` | Settings › Bike rides › Ride screen: choose what each page shows, hide a page or a tile, put the numbers in your order, and pick the mode each tile starts a ride on (a tap still changes it, for that ride). |
| `rel.r3150.2` | Choose the floating numbers and how many (Settings › Bike rides › Floating numbers) and the numbers your notifications say (Settings › General › Notification numbers). Workout reminders can say your own words. |
| `rel.r3150.3` | In the Android app (1.4.0): choose what the home-screen widget shows — this week, strength days, your streak, up next, your last activity, Start ride. Touch and hold the widget to change it. A ride’s alerts now also reach the phone notification while the app is off screen, and they vibrate, like workout cues, even with the phone’s touch feedback off. |

### 9.66 4.1: the app's own reminders, barcodes, photos
Keys `trk.remind.*` (any tracker's reminders), `*.remind.lead.app` (the lead of each sheet in the app), `fast.remind.end` /
`.start`, `food.scan.*` and `rel.r410.*` (§7.74). `supp.remind.sub` changes (it was "Through your calendar"). Gone:
`water.remind.note` and `fast.remind.app`, which promised the app's next version. FR *tu*, DE *du*.

| Key | English | French | German |
|---|---|---|---|
| `trk.remind.here` | On this phone | Sur ce téléphone | Auf diesem Handy |
| `trk.remind.late` | Android may send them a few minutes late, or up to an hour late while the phone lies unused. | Android peut les envoyer avec quelques minutes de retard, ou jusqu’à une heure quand le téléphone reste posé. | Android schickt sie manchmal ein paar Minuten später, oder bis zu einer Stunde später, wenn das Handy unbenutzt daliegt. |
| `trk.remind.exact` | Send them on time | Les envoyer à l’heure | Pünktlich schicken |
| `trk.remind.calendar` | Your calendar sends these reminders. The Android app can send them itself, from version 1.5.0 on. | C’est ton agenda qui envoie ces rappels. L’appli Android peut les envoyer elle-même, à partir de la version 1.5.0. | Dein Kalender schickt diese Erinnerungen. Die Android-App kann sie ab Version 1.5.0 selbst schicken. |
| `water.remind.lead.app` | This phone reminds you to drink, even with Momentum closed. Once you reach the day’s goal, it stays quiet until tomorrow. | Ce téléphone te rappelle de boire, même quand Momentum est fermé. Une fois l’objectif du jour atteint, il ne sonne plus jusqu’au lendemain. | Dieses Handy erinnert dich ans Trinken, auch wenn Momentum geschlossen ist. Hast du das Tagesziel erreicht, bleibt es bis morgen still. |
| `supp.remind.sub` | At the times of your list | Aux heures de ta liste | Zu den Uhrzeiten deiner Liste |
| `supp.remind.lead.app` | This phone reminds you at the times of your list, even with Momentum closed. What you have already taken or skipped does not ring, and no name is shown. | Ce téléphone te prévient aux heures de ta liste, même quand Momentum est fermé. Ce que tu as déjà pris ou passé ne sonne pas, et aucun nom n’est affiché. | Dieses Handy erinnert dich zu den Uhrzeiten deiner Liste, auch wenn Momentum geschlossen ist. Was du schon genommen oder ausgelassen hast, klingelt nicht, und kein Name wird angezeigt. |
| `fast.remind.lead.app` | This phone can remind you, even with Momentum closed. | Ce téléphone peut te prévenir, même quand Momentum est fermé. | Dieses Handy kann dich erinnern, auch wenn Momentum geschlossen ist. |
| `fast.remind.end` | When a fast reaches its goal | Quand un jeûne atteint son objectif | Wenn ein Fasten sein Ziel erreicht |
| `fast.remind.start` | When the next fast starts | Quand le prochain jeûne commence | Wenn das nächste Fasten beginnt |
| `food.scan.open` | Scan the barcode | Scanner le code-barres | Strichcode scannen |
| `food.scan.loading` | Your phone is still fetching the scanner. Type the number for now, or try again in a minute. | Ton téléphone est encore en train de récupérer le scanner. Tape le numéro pour l’instant, ou réessaie dans une minute. | Dein Handy lädt den Scanner noch. Tipp die Nummer erst einmal ein, oder versuch es in einer Minute noch einmal. |
| `food.scan.google` | Google’s scanner reads the barcode on your phone. Google gets neither the picture nor the number, only technical data about the scanner’s use. | Le scanner de Google lit le code-barres sur ton téléphone. Google ne reçoit ni l’image ni le numéro, seulement des données techniques sur l’utilisation du scanner. | Der Scanner von Google liest den Strichcode auf deinem Handy. Google bekommt weder das Bild noch die Nummer, nur technische Daten zur Nutzung des Scanners. |
| `rel.r410.1` | In the Android app (1.5.0): Momentum reminds you itself, even when it’s closed — to drink, to take your vitamins, when a fast reaches its goal and when the next one starts. Switch it on under Reminders on each of these pages. | Dans l’appli Android (1.5.0) : Momentum te prévient tout seul, même quand il est fermé — pour boire, pour tes vitamines, quand un jeûne atteint son objectif et quand le prochain commence. À activer sous Rappels, sur chacune de ces pages. | In der Android-App (1.5.0): Momentum erinnert dich selbst, auch wenn es geschlossen ist — ans Trinken, an deine Vitamine, wenn ein Fasten sein Ziel erreicht und wenn das nächste beginnt. Schalte es auf jeder dieser Seiten unter Erinnerungen ein. |
| `rel.r410.2` | Also in the app: scan a food’s barcode, and take the photo of a meal or a label for the AI. | Dans l’appli aussi : scanne le code-barres d’un aliment, et prends la photo d’un repas ou d’une étiquette pour l’IA. | Auch in der App: Scanne den Strichcode eines Lebensmittels, und nimm das Foto einer Mahlzeit oder eines Etiketts für die KI auf. |

### 9.67 4.2: the weigh-in and the height from the app itself
The words of §7.75; the switch and its notes are 4.1's (`remind.here`, `trk.remind.*`). FR *tu*, DE *du*.

| Key | English | French | German |
|---|---|---|---|
| `wgt.remind.lead.app` | Same days, same time, same scale: that is how weigh-ins compare best. This phone reminds you, even with Momentum closed. Once you have weighed in, it stays quiet for that day. | Mêmes jours, même heure, même balance : c’est ainsi que les pesées se comparent le mieux. Ce téléphone te prévient, même quand Momentum est fermé. Une fois la pesée faite, il ne sonne plus ce jour-là. | Gleiche Tage, gleiche Uhrzeit, gleiche Waage: So lassen sich die Werte am besten vergleichen. Dieses Handy erinnert dich, auch wenn Momentum geschlossen ist. Hast du dich gewogen, bleibt es an dem Tag still. |
| `height.remind.lead.app` | Every 3 months is enough to see someone grow. This phone reminds you from the first day on, even with Momentum closed. When everyone was measured in the month before, it waits for the next time. | Tous les 3 mois, c’est assez pour voir quelqu’un grandir. Ce téléphone te prévient à partir du premier jour, même quand Momentum est fermé. Si tout le monde a été mesuré dans le mois d’avant, il attend la fois suivante. | Alle 3 Monate reicht, um jemanden wachsen zu sehen. Dieses Handy erinnert dich ab dem ersten Tag, auch wenn Momentum geschlossen ist. Wurden alle im Monat davor gemessen, wartet es bis zum nächsten Mal. |
| `height.remind.next` | On this phone: {when} | Sur ce téléphone : {when} | Auf diesem Handy: {when} |
| `height.remind.alarm` | Time to measure the height again | C’est le moment de mesurer la taille | Zeit, die Größe wieder zu messen |
| `rel.r420.1` | In the Android app (1.5.0): Momentum also reminds you itself to weigh in (Weight › Weigh-in reminder) and, every 3 months, to measure who is growing (Height › Remind me every 3 months). | Dans l’appli Android (1.5.0) : Momentum te rappelle aussi lui-même de te peser (Poids › Rappel de pesée) et, tous les 3 mois, de mesurer qui grandit (Taille › Me le rappeler tous les 3 mois). | In der Android-App (1.5.0): Momentum erinnert dich auch selbst ans Wiegen (Gewicht › Wiege-Erinnerung) und alle 3 Monate daran, zu messen, wer noch wächst (Größe › Alle 3 Monate erinnern). |

### 9.68 4.3: water, food and height in Health Connect
The words of §7.76. FR *tu*, DE *du*. The privacy text Android shows (`health_rationale`) is in
`android/app/src/main/res/values*/strings.xml`.

| Key | English | French | German |
|---|---|---|---|
| `health.on` | Shared with Health Connect: {what}. | Partagé avec Santé Connect : {what}. | Mit Health Connect geteilt: {what}. |
| `health.off` | Share with your other health apps: {what}. | À partager avec tes autres applis santé : {what}. | Mit deinen anderen Gesundheits-Apps teilen: {what}. |
| `health.part.sessions` | rides and workouts | sorties et séances | Fahrten und Workouts |
| `health.part.weight` | weight | poids | Gewicht |
| `health.part.height` | height | taille | Größe |
| `health.part.water` | water | eau | Wasser |
| `health.part.food` | food | repas | Essen |
| `health.more` | Also share: {what} | Partager aussi : {what} | Auch teilen: {what} |
| `health.more.sub` | Health Connect asks you first, then gets what you log from now on. | Santé Connect te demande d’abord, puis reçoit ce que tu notes à partir de maintenant. | Health Connect fragt dich zuerst und bekommt dann, was du ab jetzt einträgst. |
| `health.blocked` | Not allowed yet. If no screen opened, search for Health Connect in Android’s settings and allow it for Momentum there. | Pas encore autorisé. Si aucun écran ne s’est ouvert, cherche Santé Connect dans les réglages d’Android et autorise Momentum là-bas. | Noch nicht erlaubt. Wenn sich nichts geöffnet hat, such in den Android-Einstellungen nach Health Connect und erlaube es dort für Momentum. |
| `height.note.health` | Your own heights also go to Health Connect (Settings › General), for the apps you allow there. Nobody else’s do. | Tes propres tailles vont aussi dans Santé Connect (Réglages › Général), pour les applis que tu y autorises. Jamais celles des autres. | Deine eigenen Größen gehen auch an Health Connect (Optionen › Allgemein), für die Apps, denen du es dort erlaubst. Die von anderen nie. |
| `rel.r430.1` | In the Android app (1.6.0): Health Connect can also get what you drink and eat, and your own height goes both ways. If it is on already, tap “Also share” in Settings › General. | Dans l’appli Android (1.6.0) : Santé Connect peut aussi recevoir ce que tu bois et manges, et ta propre taille va dans les deux sens. S’il est déjà activé, touche « Partager aussi » dans Réglages › Général. | In der Android-App (1.6.0): Health Connect kann auch bekommen, was du trinkst und isst, und deine eigene Größe geht in beide Richtungen. Ist es schon an, tippe in Optionen › Allgemein auf „Auch teilen“. |
| `rel.r431.1` | Safer updates: when a new version doesn’t arrive complete, Momentum keeps the one you have and tries again later. | Des mises à jour plus sûres : quand une nouvelle version n’arrive pas complète, Momentum garde la tienne et réessaie plus tard. | Sicherere Updates: Kommt eine neue Version nicht vollständig an, behält Momentum deine und versucht es später noch einmal. |
| `rel.r432.1` | Updates on a weak connection: Momentum fetches a lost file again right away, instead of starting over later. | Mises à jour avec une connexion faible : Momentum redemande tout de suite un fichier perdu, au lieu de tout recommencer plus tard. | Updates bei schwacher Verbindung: Momentum holt eine verlorene Datei sofort noch einmal, statt später von vorn zu beginnen. |
| `rel.r432.2` | “Check for updates” no longer says you have the latest version when a newer one didn’t arrive complete. | « Rechercher une mise à jour » ne dit plus que tu as la dernière version quand une plus récente n’est pas arrivée complète. | „Nach Updates suchen“ sagt nicht mehr, dass du die neueste Version hast, wenn eine neuere nicht vollständig angekommen ist. |

### 9.69 4.4: film it
The words of §7.77 as they are now (4.5 changed those for the AI's pictures, 4.5.1 those for an exercise that is saved
already), the lines of What's new of 4.4 to 4.5.1, and the coach's line on what is sent, which names the pictures of a filmed exercise. FR *tu*, DE *du*. French and German leave out the
feet of the distance tips. `tests/film-ui.test.mjs` checks this table against the code.

| Key | English | French | German |
|---|---|---|---|
| `rel.r440.1` | Film it: do a move of your own in front of your phone. The app makes a moving figure of it and fills in the exercise, for you to check and save. Under Train › Create › New › Exercise. | Filmer l’exercice : fais un mouvement à toi devant ton téléphone. L’appli en crée une figure animée et remplit l’exercice, à toi de vérifier et d’enregistrer. Dans Sport › Créer › Nouveau › Exercice. | Übung filmen: Mach eine eigene Bewegung vor deinem Handy. Die App macht daraus eine bewegte Figur und füllt die Übung aus, du prüfst und speicherst sie. Unter Training › Erstellen › Neu › Übung. |
| `rel.r440.2` | The video stays on your phone, and the app does not keep it. With your own AI key, the AI can add a name and tips from one picture with your face covered. | La vidéo reste sur ton téléphone, et l’appli ne la garde pas. Avec ta propre clé IA, l’IA peut ajouter un nom et des conseils à partir d’une image où ton visage est couvert. | Das Video bleibt auf deinem Handy, und die App behält es nicht. Mit deinem eigenen KI-Schlüssel kann die KI aus einem Bild mit verdecktem Gesicht einen Namen und Tipps ergänzen. |
| `rel.r440.3` | In the Android app the camera opens from version 1.7.0 on. Before that, choose a video you already have. | Dans l’appli Android, la caméra s’ouvre à partir de la version 1.7.0. Avant, choisis une vidéo que tu as déjà. | In der Android-App öffnet sich die Kamera ab Version 1.7.0. Vorher kannst du ein Video auswählen, das du schon hast. |
| `rel.r450.1` | Film it: you choose which pictures of your movement go to your AI, and you can add instructions, such as what you hold. | Filmer l’exercice : tu choisis quelles images de ton mouvement vont à ton IA, et tu peux ajouter des consignes, par exemple ce que tu tiens. | Übung filmen: Du wählst aus, welche Bilder deiner Bewegung an deine KI gehen, und kannst Hinweise dazuschreiben, zum Beispiel, was du hältst. |
| `rel.r450.2` | The figure copies you better: straight arms stay straight, crossing arms switch which one goes on top when you do, and quick moves keep their pace. | La figure t’imite mieux : les bras tendus restent tendus, le bras qui passe au-dessus change quand tu en changes, et les mouvements rapides gardent leur rythme. | Die Figur macht es dir besser nach: Gestreckte Arme bleiben gestreckt, bei gekreuzten Armen wechselt der obere, wenn du wechselst, und schnelle Bewegungen behalten ihr Tempo. |
| `rel.r450.3` | Fixed: on some phones the AI got a picture from the start of the video, before the movement. | Corrigé : sur certains téléphones, l’IA recevait une image du début de la vidéo, avant le mouvement. | Behoben: Auf manchen Handys bekam die KI ein Bild vom Anfang des Videos, vor der Bewegung. |
| `rel.r451.1` | Fixed: film a saved exercise again and ask your AI, and its new name and tips take the place of the old ones. Until now its answer changed nothing there. | Corrigé : quand tu filmes de nouveau un exercice enregistré et que tu demandes à ton IA, le nouveau nom et les nouveaux conseils remplacent les anciens. Jusqu’ici, sa réponse n’y changeait rien. | Behoben: Filme eine gespeicherte Übung neu und frage deine KI, dann ersetzen der neue Name und die neuen Tipps die alten. Bisher änderte ihre Antwort dort nichts. |
| `film.it` | Film it | Filmer l’exercice | Übung filmen |
| `film.itSub` | Do it in front of your phone: the app makes the moving figure and fills in this page. | Fais-le devant ton téléphone : l’appli crée la figure animée et remplit cette page. | Mach sie vor deinem Handy: Die App erstellt die bewegte Figur und füllt diese Seite aus. |
| `film.lead` | The app follows your body in a short video and makes its own figure move the same way. | L’appli suit ton corps dans une courte vidéo et fait bouger sa propre figure de la même façon. | Die App folgt deinem Körper in einem kurzen Video und bewegt ihre eigene Figur genauso. |
| `film.tip.alone` | Be alone in the picture, from head to feet, all the time. | Personne d’autre dans l’image, et toi visible de la tête aux pieds, tout le temps. | Sei allein im Bild, von Kopf bis Fuß, die ganze Zeit. |
| `film.tip.phone` | Stand the phone up at about hip height, 2 to 4 metres (7 to 13 feet) away. It must not move. | Cale le téléphone debout, à peu près à hauteur de hanches, à une distance de 2 à 4 mètres. Il ne doit pas bouger. | Stell das Handy aufrecht etwa auf Hüfthöhe, 2 bis 4 Meter entfernt. Es darf sich nicht bewegen. |
| `film.tip.side` | Stand sideways to it. Face it only for a movement to the side, like a jumping jack. | Mets-toi de profil. Fais-lui face seulement pour un mouvement sur le côté, comme un jumping jack. | Stell dich seitlich zum Handy. Schau nur bei einer Bewegung zur Seite hinein, wie beim Hampelmann. |
| `film.tip.reps` | Do 4 to 6 reps at your usual pace. For a pose, hold still for 10 seconds. | Fais 4 à 6 répétitions à ton rythme habituel. Pour une posture, reste immobile 10 secondes. | Mach 4 bis 6 Wiederholungen in deinem üblichen Tempo. Für eine Haltung: 10 Sekunden still halten. |
| `film.tip.light` | Good light helps, and clothes that show how your arms and legs move. | Une bonne lumière aide, et des vêtements qui laissent voir tes bras et tes jambes bouger. | Gutes Licht hilft, und Kleidung, bei der man sieht, wie sich Arme und Beine bewegen. |
| `film.private` | The app looks at the video on this device only. It does not keep it and sends it nowhere. | L’appli regarde la vidéo sur cet appareil seulement. Elle ne la garde pas et ne l’envoie nulle part. | Die App schaut sich das Video nur auf diesem Gerät an. Sie behält es nicht und sendet es nirgendwohin. |
| `film.gallery` | A video you take here may stay in your phone’s gallery. | Une vidéo prise ici peut rester dans la galerie de ton téléphone. | Ein Video, das du hier aufnimmst, kann in der Galerie deines Handys bleiben. |
| `film.private.ai` | Ask the AI for a name afterwards, and it gets the pictures you choose, with your face covered, never the video. | Si tu demandes ensuite un nom à l’IA, elle reçoit les images que tu choisis, avec ton visage couvert, jamais la vidéo. | Fragst du danach die KI nach einem Namen, bekommt sie die Bilder, die du auswählst, mit verdecktem Gesicht, nie das Video. |
| `film.first` | The first time, the app also loads the part that follows your body: {size} MB, only once. Best on Wi-Fi. | La première fois, l’appli télécharge aussi ce qui suit ton corps : {size} Mo, une seule fois. De préférence en Wi-Fi. | Beim ersten Mal lädt die App auch den Teil, der deinem Körper folgt: {size} MB, nur dieses eine Mal. Am besten im WLAN. |
| `film.take` | Film now | Filmer maintenant | Jetzt filmen |
| `film.pick` | Choose a video | Choisir une vidéo | Video auswählen |
| `film.busy.open` | Opening the video… | Ouverture de la vidéo… | Das Video wird geöffnet… |
| `film.busy.load` | Getting the part that follows your body, {size} MB, only this once… | Téléchargement de ce qui suit ton corps, {size} Mo, une seule fois… | Der Teil, der deinem Körper folgt, wird geladen: {size} MB, nur dieses eine Mal… |
| `film.busy.read` | Following your body… | L’appli suit ton corps… | Die App folgt deinem Körper… |
| `film.busy.make` | Making the figure… | Création de la figure… | Die Figur entsteht… |
| `film.stop` | Stop | Arrêter | Stopp |
| `film.no.nobody` | Nobody was found in this video. Stand where the phone sees all of you, in good light. | Personne n’a été trouvé dans cette vidéo. Mets-toi là où le téléphone te voit en entier, avec une bonne lumière. | In diesem Video wurde niemand gefunden. Stell dich so hin, dass das Handy dich ganz sieht, bei gutem Licht. |
| `film.no.two` | There is more than one person in this video. Film yourself alone, away from mirrors. | Il y a plus d’une personne dans cette vidéo. Filme-toi sans personne autour, loin des miroirs. | In diesem Video ist mehr als eine Person. Film dich allein, ohne Spiegel in der Nähe. |
| `film.no.dark` | The video is too dark to follow you. Turn on more light, or film by day. | La vidéo est trop sombre pour te suivre. Allume plus de lumière, ou filme en plein jour. | Das Video ist zu dunkel, um dir zu folgen. Mach mehr Licht oder film bei Tag. |
| `film.no.short` | The video is too short. Do at least 4 reps, or hold the pose for 10 seconds. | La vidéo est trop courte. Fais au moins 4 répétitions, ou tiens la posture 10 secondes. | Das Video ist zu kurz. Mach mindestens 4 Wiederholungen oder bleib 10 Sekunden in der Haltung. |
| `film.no.feet` | Your feet are out of the picture. Put the phone farther away, or tilt it down a little. | Tes pieds sortent de l’image. Éloigne le téléphone, ou incline-le un peu vers le bas. | Deine Füße sind nicht im Bild. Stell das Handy weiter weg oder neige es etwas nach unten. |
| `film.no.head` | Your head is out of the picture. Put the phone farther away, or tilt it up a little. | Ta tête sort de l’image. Éloigne le téléphone, ou incline-le un peu vers le haut. | Dein Kopf ist nicht im Bild. Stell das Handy weiter weg oder neige es etwas nach oben. |
| `film.no.far` | You are too small in the picture. Put the phone 2 to 4 metres (7 to 13 feet) away. | On te voit de trop loin. Mets le téléphone à une distance de 2 à 4 mètres. | Du bist im Bild zu klein. Stell das Handy 2 bis 4 Meter von dir entfernt auf. |
| `film.no.norep` | No clear rep was found. Do 4 reps, each like the one before, on the same spot. For a pose, hold still for 10 seconds. | Aucune répétition claire n’a été trouvée. Fais 4 répétitions, toutes pareilles, au même endroit. Pour une posture, reste immobile 10 secondes. | Es wurde keine klare Wiederholung gefunden. Mach 4 gleiche Wiederholungen auf derselben Stelle. Für eine Haltung: 10 Sekunden still halten. |
| `film.no.figure` | The app followed you but cannot draw this movement. Film it once more, exactly from the side. | L’appli voit ton mouvement, mais ne sait pas le dessiner. Filme-le encore une fois, bien de profil. | Die App sieht deine Bewegung, kann sie aber nicht zeichnen. Film sie noch einmal, genau von der Seite. |
| `film.no.open` | This video cannot be opened here. Film it again, or choose another one. | Cette vidéo ne s’ouvre pas ici. Filme de nouveau, ou choisis-en une autre. | Dieses Video lässt sich hier nicht öffnen. Film noch einmal oder wähle ein anderes. |
| `film.no.load` | The part that follows your body could not be loaded. Check your internet connection and try again. | Ce qui suit ton corps n’a pas pu être téléchargé. Vérifie ta connexion internet et réessaie. | Der Teil, der deinem Körper folgt, konnte nicht geladen werden. Prüfe deine Internetverbindung und versuch es noch einmal. |
| `film.no.device` | The app cannot follow a body on this device. Try it with another phone or computer. | L’appli ne peut pas suivre un corps sur cet appareil. Essaie avec un autre téléphone ou un ordinateur. | Auf diesem Gerät kann die App keinem Körper folgen. Versuch es mit einem anderen Handy oder Computer. |
| `film.no.hand` | Or go back and choose a picture yourself under “Looks like”. | Ou reviens en arrière et choisis toi-même une image sous « Ressemble à ». | Oder geh zurück und wähle unter „Ähnelt“ selbst ein Bild. |
| `film.found.reps` | {n} reps found, about {sec} s each. | {n} répétitions trouvées, environ {sec} s chacune. | {n} Wiederholungen gefunden, je etwa {sec} s. |
| `film.found.hold` | Found: a pose you hold. | Trouvé : une posture que l’on tient. | Gefunden: eine Haltung, die gehalten wird. |
| `film.found.close` | Looks like: {name}. This page starts from it. Check it and change what you like. | Ressemble à : {name}. Cette page part de là. Vérifie-la et change ce que tu veux. | Ähnelt: {name}. Diese Seite geht davon aus. Prüfe sie und ändere, was du möchtest. |
| `film.found.far` | Nearest in the app: {name}, but not the same. Check the movement and the areas below. | Le plus proche dans l’appli : {name}, mais pas pareil. Vérifie le mouvement et les zones plus bas. | Am ähnlichsten in der App: {name}, aber nicht gleich. Prüfe unten die Bewegung und die Bereiche. |
| `film.found.saved` | The figure is new. What was filled in before is still there: check whether it still fits. | La figure est nouvelle. Ce qui était déjà rempli est toujours là : vérifie si ça convient encore. | Die Figur ist neu. Was schon ausgefüllt war, steht noch da: Prüfe, ob es noch passt. |
| `film.copies` | The figure copies what the camera saw and guesses the curve of your back. The app cannot tell whether a movement is done well or is safe. | La figure copie ce que la caméra a vu et devine la courbe de ton dos. L’appli ne peut pas dire si un mouvement est bien fait ou sans danger. | Die Figur macht nach, was die Kamera gesehen hat, und schätzt die Krümmung deines Rückens. Ob eine Bewegung gut ausgeführt oder ungefährlich ist, kann die App nicht sagen. |
| `film.hands` | The app cannot see what you hold: choose it here. | L’appli ne voit pas ce que tu tiens : choisis-le ici. | Die App sieht nicht, was du hältst: Wähle es hier. |
| `film.again` | Film again | Filmer de nouveau | Neu filmen |
| `film.remove` | Remove the figure | Retirer la figure | Figur entfernen |
| `film.movement` | Movement | Mouvement | Bewegung |
| `film.pattern.core` | Core | Abdos | Rumpf |
| `film.pattern.cardio` | Cardio | Cardio | Cardio |
| `film.pace` | Pace | Rythme | Tempo |
| `film.paceHint` | One rep, as you did it. | Une répétition, comme tu l’as faite. | Eine Wiederholung, so wie du sie gemacht hast. |
| `film.pace.out` | There | Aller | Hin |
| `film.pace.hold` | Hold | Tenir | Halten |
| `film.pace.back` | Back | Retour | Zurück |
| `film.pace.sec` | {sec} s | {sec} s | {sec} s |
| `film.ai.title` | Name and tips from AI | Nom et conseils par l’IA | Name und Tipps von der KI |
| `film.ai.lead` | {who} looks at the pictures you choose and suggests a name, movement, equipment, areas, sets and tips. You check them all afterwards. | {who} regarde les images que tu choisis et propose un nom, le mouvement, le matériel, les zones, les séries et des conseils. Ensuite, tu vérifies tout. | {who} schaut sich die Bilder an, die du auswählst, und schlägt Name, Bewegung, Ausrüstung, Bereiche, Sätze und Tipps vor. Danach prüfst du alles. |
| `film.ai.leadSaved` | {who} looks at the pictures you choose and suggests a new name, movement, equipment, areas, sets and tips in place of the saved ones. You check them all before you save. | {who} regarde les images que tu choisis et propose un nom, le mouvement, le matériel, les zones, les séries et des conseils à la place de ceux qui sont enregistrés. Tu vérifies tout avant d’enregistrer. | {who} schaut sich die Bilder an, die du auswählst, und schlägt Name, Bewegung, Ausrüstung, Bereiche, Sätze und Tipps vor, anstelle der gespeicherten. Du prüfst alles, bevor du speicherst. |
| `film.ai.pics` | Which pictures should be sent? | Quelles images envoyer ? | Welche Bilder sollen gesendet werden? |
| `film.ai.pic` | Picture {i} of {n} | Image {i} sur {n} | Bild {i} von {n} |
| `film.ai.count` | Chosen: {k} of {n}. Tap a picture to add it or leave it out. | Images choisies : {k} sur {n}. Touche une image pour l’ajouter ou l’enlever. | Ausgewählt: {k} von {n}. Tippe ein Bild an, um es dazuzunehmen oder wegzulassen. |
| `film.ai.need` | Choose at least one picture. | Choisis au moins une image. | Wähle mindestens ein Bild aus. |
| `film.ai.note` | Your instructions (optional) | Tes consignes (facultatif) | Deine Hinweise (optional) |
| `film.ai.example` | For example: I hold a light band. Tips for my shoulders, please. | Par exemple : je tiens un élastique léger. Donne des conseils pour mes épaules. | Zum Beispiel: Ich halte ein leichtes Band. Bitte Tipps für meine Schultern. |
| `film.ai.also` | Also sent, measured in your video: | Envoyé aussi, mesuré dans ta vidéo : | Geht auch mit, in deinem Video gemessen: |
| `film.ai.line.reps` | One rep takes {sec} s | Une répétition dure {sec} s | Eine Wiederholung dauert {sec} s |
| `film.ai.line.held` | One rep takes {sec} s, {hold} s of it held still | Une répétition dure {sec} s, dont {hold} s sans bouger | Eine Wiederholung dauert {sec} s, davon {hold} s gehalten |
| `film.ai.line.hold` | A pose that is held | Une posture que l’on tient | Eine Haltung, die gehalten wird |
| `film.ai.line.count` | Counted in reps | Compté en répétitions | Gezählt in Wiederholungen |
| `film.ai.line.sec` | Counted in seconds | Compté en secondes | Gezählt in Sekunden |
| `film.ai.line.side` | One side works at a time | Un seul côté travaille à la fois | Es arbeitet immer nur eine Seite |
| `film.ai.line.turns` | The arms cross in front of the body, and the one on top changes with every rep | Les bras se croisent devant le corps, et celui du dessus change à chaque répétition | Die Arme kreuzen sich vor dem Körper, und der obere wechselt mit jeder Wiederholung |
| `film.ai.line.near` | Nearest exercises in the app: {a}, {b}, {c} | Exercices les plus proches dans l’appli : {a}, {b}, {c} | Ähnlichste Übungen in der App: {a}, {b}, {c} |
| `film.ai.only` | Only the pictures you chose, your instructions and these lines are sent: not the video, not your name, not your log. | Seules les images choisies, tes consignes et ces lignes sont envoyées : ni la vidéo, ni ton nom, ni ton journal. | Gesendet werden nur die ausgewählten Bilder, deine Hinweise und diese Zeilen: nicht das Video, nicht dein Name, nicht dein Tagebuch. |
| `film.ai.face` | Look first that your face is covered and nobody else is in the pictures you send. | Vérifie d’abord que ton visage est couvert et que personne d’autre n’est sur les images envoyées. | Schau zuerst, ob auf den gesendeten Bildern dein Gesicht verdeckt und sonst niemand zu sehen ist. |
| `film.ai.cost` | Cost: {cents}, paid by you to the service. | Coût : {cents}, que tu paies au service. | Kosten: {cents}, du zahlst direkt an den Dienst. |
| `film.ai.send` | Send to {who} | Envoyer à {who} | An {who} senden |
| `film.ai.busy` | {who} is looking at it… | {who} regarde tes images… | {who} schaut sich deine Bilder an… |
| `film.ai.none` | The AI could not tell which exercise this is. Fill in the page yourself. | L’IA n’a pas pu dire quel exercice c’est. Remplis la page toi-même. | Die KI konnte nicht sagen, welche Übung das ist. Füll die Seite selbst aus. |
| `film.ai.done` | {who} filled in this page, except what you changed here yourself. AI can be wrong: check it and change what you like. | {who} a rempli cette page, sauf ce que tu y as changé toi-même. L’IA peut se tromper : vérifie et change ce que tu veux. | {who} hat diese Seite ausgefüllt, außer was du hier selbst geändert hast. KI kann sich irren: Prüfe es und ändere, was du möchtest. |
| `ai.know.sent` | Sent only when you tap: your question with a short summary of your log, the photo you chose, made smaller and without its place, or the pictures you chose of an exercise you filmed, your face covered. | Envoyé seulement quand tu appuies : ta question avec un court résumé de ton journal, la photo choisie, réduite et sans son lieu, ou les images que tu as choisies d’un exercice filmé, ton visage couvert. | Gesendet wird nur, wenn du tippst: deine Frage mit einer kurzen Übersicht aus deinem Tagebuch, das gewählte Foto, verkleinert und ohne Ort, oder die Bilder, die du von einer gefilmten Übung ausgewählt hast, dein Gesicht verdeckt. |

### 9.70 4.6: search
The words of §7.78 and the lines of What's new. FR *tu*, DE *du*. The words that only find something and are never shown
(synonyms in three languages) are in `js/core/search-words.js`. `tests/app-release-4-6-0.test.mjs` checks this table
against the code.

| Key | English | French | German |
|---|---|---|---|
| `rel.r460.1` | Search: the magnifier at the top of every page finds pages, exercises and settings, and takes you straight there. | Recherche : la loupe en haut de chaque page trouve les pages, les exercices et les réglages, et t’y emmène tout de suite. | Suche: Die Lupe oben auf jeder Seite findet Seiten, Übungen und Einstellungen und bringt dich direkt hin. |
| `rel.r460.2` | It knows the words people use and forgives a wrong letter: “dark mode” finds Theme, “gobelt” finds the goblet squat. | Elle connaît les mots de tous les jours et pardonne une faute de frappe : « mode sombre » trouve Thème, « rapels » trouve les rappels. | Sie kennt die Wörter, die man so benutzt, und verzeiht einen Tippfehler: „Dunkelmodus“ findet Design, „Kniebeugge“ findet die Kniebeugen. |
| `rel.r460.3` | Settings and the exercise pages have a search field at the top. | Les réglages et les pages d’exercices ont un champ de recherche en haut. | Einstellungen und Übungsseiten haben oben ein Suchfeld. |
| `find.title` | Search Momentum | Chercher dans Momentum | Momentum durchsuchen |
| `find.field` | Search | Chercher | Suchen |
| `find.empty` | Clear the search | Effacer la recherche | Suche löschen |
| `find.lead` | Pages, exercises and settings: a word or two is enough. | Pages, exercices et réglages : un mot ou deux suffisent. | Seiten, Übungen und Einstellungen: Ein, zwei Wörter reichen. |
| `find.try` | Try | Essaie | Zum Beispiel |
| `find.try.1` | legs | jambes | Beine |
| `find.try.2` | water | eau | Wasser |
| `find.try.3` | dark mode | mode sombre | Dunkelmodus |
| `find.keys` | Keys: / or Ctrl+K | Touches : / ou Ctrl+K | Tasten: / oder Strg+K |
| `find.last` | Last opened | Derniers ouverts | Zuletzt geöffnet |
| `find.forget` | Clear | Effacer | Löschen |
| `find.group.place` | Pages | Pages | Seiten |
| `find.group.exercise` | Exercises | Exercices | Übungen |
| `find.group.setting` | Settings | Réglages | Einstellungen |
| `find.group.workout` | Workouts and plans | Séances et plans | Workouts und Pläne |
| `find.all` | Show all ({n}) | Tout afficher ({n}) | Alle zeigen ({n}) |
| `find.count` | {n} results | {n} résultats | {n} Treffer |
| `find.count.one` | {n} result | {n} résultat | {n} Treffer |
| `find.none` | Nothing found for “{query}”. | Rien trouvé pour « {query} ». | Nichts gefunden für „{query}“. |
| `find.none.tip` | Try another word, or a shorter one. | Essaie un autre mot, ou un plus court. | Versuch ein anderes oder kürzeres Wort. |
| `find.off` | Off. Switch it on in {name}. | Désactivé. À activer dans {name}. | Aus. Einschalten unter {name}. |
| `find.needs` | Switch on “{name}” first. | Active d’abord « {name} ». | Schalte zuerst „{name}“ ein. |
| `find.settings` | Search settings | Chercher un réglage | Einstellungen suchen |
| `find.everywhere` | Search all of Momentum | Chercher dans tout Momentum | In ganz Momentum suchen |

### 9.71 4.7: body measurements and body fat
The words of §7.79: the page and the sheet, the coach's line, What's new. FR *tu*, DE *du*. The page's name is
`today.feat.measures` (Measurements · Mensurations · Körpermaße, with a soft hyphen for the narrow tiles); the waist's card keeps its
words of §9.62. `tests/measures-4-7.test.mjs` checks this table against the code.

| Key | English | French | German |
|---|---|---|---|
| `msr.add` | Measure | Ajouter des mesures | Maße eintragen |
| `msr.edit` | Change the measurements | Modifier les mesures | Maße ändern |
| `msr.about` | about {v} | environ {v} | etwa {v} |
| `msr.points` | {n} points | {n} points | {n} Punkte |
| `msr.points.one` | {n} point | {n} point | {n} Punkt |
| `msr.place.waist` | Waist | Tour de taille | Taille |
| `msr.place.chest` | Chest | Poitrine | Brust |
| `msr.place.arm` | Upper arm | Bras | Oberarm |
| `msr.place.hips` | Hips | Hanches | Hüfte |
| `msr.place.thigh` | Thigh | Cuisse | Oberschenkel |
| `msr.place.calf` | Calf | Mollet | Wade |
| `msr.place.neck` | Neck | Cou | Hals |
| `msr.how.chest` | At nipple height, arms hanging down, after breathing out. | À hauteur des mamelons, les bras le long du corps, après avoir expiré. | Auf Höhe der Brustwarzen, die Arme hängen, nach dem Ausatmen. |
| `msr.how.arm` | The middle of the upper arm, hanging loose. Always the same side. | Au milieu du haut du bras, relâché. Toujours le même côté. | In der Mitte des Oberarms, der Arm hängt locker. Immer dieselbe Seite. |
| `msr.how.hips` | Where they are widest. | Là où elles sont le plus larges. | An der breitesten Stelle. |
| `msr.how.thigh` | Halfway between groin and knee. Always the same leg. | À mi-chemin entre l’aine et le genou. Toujours la même jambe. | In der Mitte zwischen Leiste und Knie. Immer dasselbe Bein. |
| `msr.how.calf` | Where it is widest. Always the same leg. | Là où il est le plus large. Toujours la même jambe. | An der dicksten Stelle. Immer dasselbe Bein. |
| `msr.how.neck` | Just below the Adam's apple. | Juste sous la pomme d’Adam. | Direkt unter dem Adamsapfel. |
| `msr.more` | More places | Autres endroits | Weitere Stellen |
| `msr.nothing` | Enter at least one measurement. | Saisis au moins une mesure. | Gib mindestens ein Maß ein. |
| `msr.toast.added` | Measurements added. | Mesures ajoutées. | Maße eingetragen. |
| `msr.toast.saved` | Measurements saved. | Mesures enregistrées. | Maße gespeichert. |
| `msr.toast.deleted` | Measurements deleted. | Mesures supprimées. | Maße gelöscht. |
| `msr.fat.title` | Body fat | Masse grasse | Körperfett |
| `msr.fat.low` | Low | Basse | Niedrig |
| `msr.fat.ok` | Healthy range | Zone saine | Gesunder Bereich |
| `msr.fat.raised` | Raised | Un peu élevée | Erhöht |
| `msr.fat.high` | High | Élevée | Hoch |
| `msr.fat.kg` | Fat about {fat}, everything else about {rest}. | Graisse : environ {fat}, tout le reste : environ {rest}. | Fett etwa {fat}, alles andere etwa {rest}. |
| `msr.fat.give` | Give or take {points}. | À {points} près. | Plus oder minus {points}. |
| `msr.fat.change` | Since {date}: fat {fat}, everything else {rest}. | Depuis le {date} : graisse {fat}, tout le reste {rest}. | Seit dem {date}: Fett {fat}, alles andere {rest}. |
| `msr.fat.doctor` | If you lost weight without wanting to, talk to a doctor. | Si tu as perdu du poids sans le vouloir, parles-en à un médecin. | Wenn du ungewollt abgenommen hast, hol dir ärztlichen Rat. |
| `msr.fat.oldWeight` | Worked out with your weight from {date}: {kg}. A new weigh-in makes it closer. | Calculé avec ton poids du {date} : {kg}. Une nouvelle pesée rendra le chiffre plus juste. | Gerechnet mit deinem Gewicht vom {date}: {kg}. Neu wiegen macht die Zahl genauer. |
| `msr.fat.profileWeight` | Worked out with the weight in your profile: {kg}. A weigh-in makes it closer. | Calculé avec le poids de ton profil : {kg}. Une pesée rendra le chiffre plus juste. | Gerechnet mit dem Gewicht aus deinem Profil: {kg}. Einmal wiegen macht die Zahl genauer. |
| `msr.fat.empty` | Measure your waist once, and Momentum estimates how much of your weight is fat. | Mesure ton tour de taille une fois, et Momentum estime la part de graisse dans ton poids. | Miss einmal deine Taille, und Momentum schätzt, wie viel von deinem Gewicht Fett ist. |
| `msr.fat.need` | For the estimate, Momentum still needs: | Pour l’estimation, il manque encore : | Für die Schätzung fehlt noch: |
| `msr.fat.need.sex` | Set your sex | Indiquer ton sexe | Geschlecht angeben |
| `msr.fat.odd` | Waist {waist}, weight {kg} and height {height} do not fit together. Check which one is wrong. | Tour de taille {waist}, poids {kg} et taille {height} ne vont pas ensemble. Vérifie lequel est faux. | Taille {waist}, Gewicht {kg} und Größe {height} passen nicht zusammen. Sieh nach, welche Angabe falsch ist. |
| `msr.fat.young` | Under 18, Momentum shows no body fat: the formula is made for adults, and your body is still growing. | Avant 18 ans, Momentum n’affiche pas de masse grasse : la formule est faite pour les adultes, et ton corps grandit encore. | Unter 18 zeigt Momentum kein Körperfett: Die Formel ist für Erwachsene gemacht, und dein Körper wächst noch. |
| `msr.why.title` | Where this comes from | D’où vient ce chiffre | Woher die Zahl kommt |
| `msr.why.how` | A formula works it out from your waist ({waist}), weight ({kg}), height ({height}) and age ({age}). It comes from a study with whole-body scans of {people} adults (Lee and others, 2017). | Une formule le calcule à partir de ton tour de taille ({waist}), de ton poids ({kg}), de ta taille ({height}) et de ton âge ({age}). Elle vient d’une étude où {people} adultes ont passé un examen du corps entier aux rayons X (Lee et autres, 2017). | Eine Formel berechnet sie aus Taille ({waist}), Gewicht ({kg}), Größe ({height}) und Alter ({age}). Sie stammt aus einer Studie mit Ganzkörper-Scans von {people} Erwachsenen (Lee und andere, 2017). |
| `msr.why.close` | For about 2 out of 3 people, a scan is within {points} of this number. | Pour environ 2 personnes sur 3, cet examen donne un chiffre à moins de {points} de celui-ci. | Bei etwa 2 von 3 Menschen liegt ein Scan höchstens {points} neben dieser Zahl. |
| `msr.why.male` | Your waist counts most. Chest, arm and thigh do not move the number: they show where you change. | C’est ton tour de taille qui compte le plus. Poitrine, bras et cuisse ne changent pas ce chiffre : ils montrent où ton corps change. | Deine Taille zählt am meisten. Brust, Arm und Oberschenkel ändern die Zahl nicht: Sie zeigen, wo du dich veränderst. |
| `msr.why.female` | In the formula for women, weight counts most and the waist only a little. Chest, arm and thigh do not move the number: they show where you change. | Dans la formule pour les femmes, c’est le poids qui compte le plus, et le tour de taille seulement un peu. Poitrine, bras et cuisse ne changent pas ce chiffre : ils montrent où ton corps change. | In der Formel für Frauen zählt das Gewicht am meisten und die Taille nur wenig. Brust, Arm und Oberschenkel ändern die Zahl nicht: Sie zeigen, wo du dich veränderst. |
| `msr.case.title` | BMI and body fat | IMC et masse grasse | BMI und Körperfett |
| `msr.case.muscle` | Your BMI ({bmi}) is above the healthy range, your body fat (about {pct}) is not: muscle weighs too, and BMI cannot tell it from fat. | Ton IMC ({bmi}) est au-dessus de la zone saine, ta masse grasse (environ {pct}) ne l’est pas : les muscles pèsent aussi, et l’IMC ne les distingue pas de la graisse. | Dein BMI ({bmi}) liegt über dem gesunden Bereich, dein Körperfett (etwa {pct}) nicht: Auch Muskeln wiegen, und der BMI kann sie nicht von Fett unterscheiden. |
| `msr.case.hidden` | Your BMI ({bmi}) is in the healthy range, but your body fat (about {pct}) is above it. BMI cannot see that: it only knows your weight and height. | Ton IMC ({bmi}) est dans la zone saine, mais ta masse grasse (environ {pct}) est au-dessus. L’IMC ne peut pas le voir : il ne connaît que ton poids et ta taille. | Dein BMI ({bmi}) liegt im gesunden Bereich, dein Körperfett (etwa {pct}) aber darüber. Das sieht der BMI nicht: Er kennt nur Gewicht und Größe. |
| `msr.case.ok` | Your BMI ({bmi}) and your body fat (about {pct}) are both in the healthy range. | Ton IMC ({bmi}) et ta masse grasse (environ {pct}) sont tous les deux dans la zone saine. | Dein BMI ({bmi}) und dein Körperfett (etwa {pct}) liegen beide im gesunden Bereich. |
| `msr.case.raised` | Your BMI ({bmi}) and your body fat (about {pct}) are both above the healthy range. The tape shows what changes, even while the scale stands still. | Ton IMC ({bmi}) et ta masse grasse (environ {pct}) sont tous les deux au-dessus de la zone saine. Le mètre ruban montre ce qui change, même quand la balance ne bouge pas. | Dein BMI ({bmi}) und dein Körperfett (etwa {pct}) liegen beide über dem gesunden Bereich. Das Maßband zeigt, was sich verändert, auch wenn die Waage stillsteht. |
| `msr.list.title` | Your measurements | Tes mensurations | Deine Messungen |
| `msr.list.fat` | Fat {change} since {date} | Graisse {change} depuis le {date} | Fett {change} seit dem {date} |
| `msr.graph.hint` | Tap a line below to see it here. | Touche une ligne ci-dessous pour la voir ici. | Tippe unten auf eine Zeile, um sie hier zu sehen. |
| `msr.graph.empty` | Nothing measured in this time. | Rien de mesuré sur cette période. | In diesem Zeitraum nichts gemessen. |
| `msr.graph.aria` | {what}: {n} values, from {from} to {to} | {what} : {n} valeurs, de {from} à {to} | {what}: {n} Werte, von {from} auf {to} |
| `msr.graph.aria.one` | {what}: {n} value, {to} | {what} : {n} valeur, {to} | {what}: {n} Wert, {to} |
| `msr.log.weighIn` | typed with a weigh-in | noté avec une pesée | beim Wiegen eingetragen |
| `msr.note` | Measure at the same time of day, with the tape flat and snug but not tight. Every 2 to 4 weeks is enough. | Mesure-toi à la même heure de la journée, le mètre ruban bien à plat, ajusté mais pas serré. Toutes les 2 à 4 semaines, c’est assez. | Miss zur gleichen Tageszeit, das Maßband flach und eng, aber nicht fest. Alle 2 bis 4 Wochen genügt. |
| `msr.row.both` | Waist {waist} · body fat about {pct} | Tour de taille {waist} · masse grasse environ {pct} | Taille {waist} · Körperfett etwa {pct} |
| `ai.sum.waist` | waist {v} | tour de taille {v} | Taille {v} |
| `ai.sum.measured` | measured {n} days ago | mesuré il y a {n} jours | gemessen vor {n} Tagen |
| `ai.sum.measured.one` | measured yesterday | mesuré il y a {n} jour | gemessen gestern |
| `ai.sum.bodyFat` | body fat about {pct} | masse grasse environ {pct} | Körperfett etwa {pct} |
| `ai.sum.inDays` | {d} in {n} days | {d} en {n} jours | {d} in {n} Tagen |
| `ai.sum.inDays.one` | {d} in {n} day | {d} en {n} jour | {d} in {n} Tag |
| `rel.r470.1` | New in Body: Measurements. Measure your waist, chest, upper arm and more, and see what changes. | Nouveau sous Corps : Mensurations. Mesure ton tour de taille, ta poitrine, ton bras et plus encore, et vois ce qui change. | Neu unter Körper: Körpermaße. Miss Taille, Brust, Oberarm und mehr und sieh, was sich verändert. |
| `rel.r470.2` | From your waist, weight, height and age, Momentum estimates your body fat, and says how far off the number may be. | À partir de ton tour de taille, de ton poids, de ta taille et de ton âge, Momentum estime ta masse grasse et dit à combien de points près. | Aus Taille, Gewicht, Größe und Alter schätzt Momentum dein Körperfett und sagt dazu, wie weit die Zahl danebenliegen kann. |
| `rel.r470.3` | Your BMI card now says what BMI alone cannot, for example when a high BMI may come from muscle. | La carte de l’IMC dit maintenant ce que l’IMC seul ne voit pas, par exemple quand un IMC élevé peut venir des muscles. | Beim BMI steht jetzt, was der BMI allein nicht sagen kann, zum Beispiel wenn ein hoher BMI von Muskeln kommen kann. |

### 9.73 4.9: the setup
The words of §7.81: the questions, "Your plan", the workouts it makes, the question to the AI, blood results, No goal in the food
goal's sheet, What's new. FR *tu*, DE *du*. Names that were there already are used again: `onb.skip`, `onb.stepOf`,
`onb.3.install`, `wgt.life.*`, `fast.safe.*`, `supp.sug.*`, the equipment's and the food page's. `{n}` in a workout's name is its
minutes. `tests/setup-4-9.test.mjs` checks these tables against the code.

**The frame: the first screen, bringing data back, leaving early, the buttons**

| Key | English | French | German |
|---|---|---|---|
| `setup.progress` | Progress | Progression | Fortschritt |
| `setup.next` | Next | Suivant | Weiter |
| `setup.back.plan` | Back to my plan | Retour à mon plan | Zurück zu meinem Plan |
| `setup.hello.title` | Welcome to Momentum | Bienvenue dans Momentum | Willkommen bei Momentum |
| `setup.hello.lead` | Move, eat, drink, rest: your whole day in one app. | Bouger, manger, boire, te reposer : toute ta journée dans une seule app. | Bewegen, essen, trinken, ausruhen: dein ganzer Tag in einer App. |
| `setup.hello.point.time` | A few questions, about 3 minutes. Skip any you like. | Quelques questions, environ 3 minutes. Tu peux toutes les passer. | Ein paar Fragen, etwa 3 Minuten. Du kannst jede überspringen. |
| `setup.hello.point.ready` | Then your goals, your reminders and your first training week are ready. | Ensuite, tes objectifs, tes rappels et ta première semaine d’entraînement sont prêts. | Danach sind deine Ziele, deine Erinnerungen und deine erste Trainingswoche fertig. |
| `setup.hello.point.here` | No account needed. Your answers stay on this device. | Pas besoin de compte. Tes réponses restent sur cet appareil. | Kein Konto nötig. Deine Antworten bleiben auf diesem Gerät. |
| `setup.hello.start` | Start | Commencer | Los geht’s |
| `setup.hello.have` | I already use Momentum | J’utilise déjà Momentum | Ich nutze Momentum schon |
| `setup.hello.later` | Look around first | D’abord jeter un œil | Erst mal umsehen |
| `setup.hello.goOn` | Go on where I stopped | Reprendre où j’en étais | Da weitermachen, wo ich war |
| `setup.hello.afresh` | Start again | Recommencer | Von vorn anfangen |
| `setup.hello.toPlan` | Straight to my plan | Aller directement à mon plan | Direkt zu meinem Plan |
| `setup.again` | Set up my goals | Définir mes objectifs | Meine Ziele einrichten |
| `setup.again.help` | All your goals in one go, with your own values filled in. Nothing changes before you save. | Tous tes objectifs d’un coup, avec tes valeurs déjà remplies. Rien ne change avant que tu enregistres. | Alle Ziele in einem Durchgang, deine Werte sind schon eingetragen. Nichts ändert sich, bevor du speicherst. |
| `setup.again.lead` | Your values are filled in already. Nothing changes before you save on the last page. | Tes valeurs sont déjà remplies. Rien ne change avant que tu enregistres à la dernière page. | Deine Werte sind schon eingetragen. Nichts ändert sich, bevor du auf der letzten Seite speicherst. |
| `setup.have.title` | Bring your data here | Récupérer tes données | Deine Daten holen |
| `setup.have.lead` | Then Momentum asks you nothing twice. | Comme ça, Momentum ne te demande rien deux fois. | Dann fragt dich Momentum nichts doppelt. |
| `setup.have.signIn` | Sign in | Me connecter | Anmelden |
| `setup.have.signIn.sub` | With the account of your other device. Your data comes by itself. | Avec le compte de ton autre appareil. Tes données arrivent toutes seules. | Mit dem Konto deines anderen Geräts. Deine Daten kommen von allein. |
| `setup.have.file` | Open a backup file | Ouvrir un fichier de sauvegarde | Eine Sicherungsdatei öffnen |
| `setup.have.file.sub` | On the other device: Settings, “Back up everything”. | Sur l’autre appareil : Réglages, « Tout sauvegarder ». | Auf dem anderen Gerät: Einstellungen, „Alles sichern“. |
| `setup.have.getting` | Getting your data | Tes données arrivent | Deine Daten kommen |
| `setup.have.busy` | One moment… | Un instant… | Einen Moment … |
| `setup.have.slow` | This takes longer than usual. You can start here already: when your data arrives, Momentum uses it. | C’est plus long que d’habitude. Tu peux déjà commencer ici : quand tes données arrivent, Momentum les prend. | Das dauert länger als sonst. Du kannst hier schon anfangen: Sobald deine Daten da sind, nimmt Momentum sie. |
| `setup.have.here` | Start here | Commencer ici | Hier anfangen |
| `setup.have.empty` | This account holds no goals yet. So you set them up here. | Ce compte n’a pas encore d’objectifs. Tu les définis donc ici. | In diesem Konto sind noch keine Ziele. Darum richtest du sie hier ein. |
| `setup.have.done` | Your data is here. | Tes données sont là. | Deine Daten sind da. |
| `setup.leave.title` | Stop here? | T’arrêter ici ? | Hier aufhören? |
| `setup.leave.plan` | Make my plan now | Faire mon plan maintenant | Meinen Plan jetzt machen |
| `setup.leave.plan.sub` | From what you said so far. | Avec ce que tu as dit jusqu’ici. | Mit dem, was du bisher gesagt hast. |
| `setup.leave.later` | Go on later | Continuer plus tard | Später weitermachen |
| `setup.leave.later.sub` | Your answers wait on this device. Today shows you the way back. | Tes réponses t’attendent sur cet appareil. La page d’accueil te montre le chemin. | Deine Antworten warten auf diesem Gerät. Die Seite Heute zeigt dir den Weg zurück. |
| `setup.ready` | Your plan is ready. | Ton plan est prêt. | Dein Plan ist fertig. |
| `setup.saved` | Your goals are saved. | Tes objectifs sont enregistrés. | Deine Ziele sind gespeichert. |
| `setup.done.calendar` | Add the reminders | Ajouter les rappels | Erinnerungen hinzufügen |
| `setup.done.calendar.why` | In the browser, your reminders come from your calendar. Open the file once to add them. | Dans le navigateur, tes rappels viennent de ton agenda. Ouvre le fichier une fois pour les ajouter. | Im Browser kommen deine Erinnerungen aus deinem Kalender. Öffne die Datei einmal, um sie hinzuzufügen. |
| `setup.card.new` | New: set up all your goals in about 3 minutes. | Nouveau : définis tous tes objectifs en 3 minutes environ. | Neu: Richte alle deine Ziele in etwa 3 Minuten ein. |
| `setup.card.open` | Your goals are not finished yet. | Tes objectifs ne sont pas encore finis. | Deine Ziele sind noch nicht fertig. |
| `setup.card.goOn` | Go on | Continuer | Weitermachen |

**Who you are**

| Key | English | French | German |
|---|---|---|---|
| `setup.born.title` | When were you born? | Quelle est ta date de naissance ? | Wann bist du geboren? |
| `setup.born.lead` | Your age decides what is healthy for you: training, sleep, energy. | Ton âge décide de ce qui est bon pour toi : entraînement, sommeil, énergie. | Dein Alter entscheidet, was für dich gesund ist: Training, Schlaf, Energie. |
| `setup.born.day` | Day | Jour | Tag |
| `setup.born.month` | Month | Mois | Monat |
| `setup.born.year` | Year | Année | Jahr |
| `setup.born.day.ph` | DD | JJ | TT |
| `setup.born.month.ph` | MM | MM | MM |
| `setup.born.year.ph` | YYYY | AAAA | JJJJ |
| `setup.born.bad` | This is not a date yet. Check day, month and year. | Ce n’est pas encore une date. Vérifie le jour, le mois et l’année. | Das ist noch kein Datum. Prüfe Tag, Monat und Jahr. |
| `setup.born.min` | Momentum is made for people from 10 years on. | Momentum est fait pour les personnes à partir de 10 ans. | Momentum ist für Menschen ab 10 Jahren gemacht. |
| `setup.born.young` | Good to have you here. Until you are 18, your plan is about moving, drinking, sleeping and growing. It sets no goal for weight or calories. | C’est bien que tu sois là. Jusqu’à tes 18 ans, ton plan parle de bouger, boire, dormir et grandir. Il ne fixe aucun objectif de poids ni de calories. | Schön, dass du da bist. Bis du 18 bist, geht es in deinem Plan ums Bewegen, Trinken, Schlafen und Wachsen. Er setzt kein Ziel für Gewicht oder Kalorien. |
| `setup.sex.title` | Are you female or male? | Quel est ton sexe ? | Bist du weiblich oder männlich? |
| `setup.sex.lead` | Bodies use energy differently. The formulas know only these two. You can leave it out. | Les corps ne dépensent pas tous la même énergie. Les formules ne connaissent que ces deux cas. Tu peux passer. | Körper verbrauchen unterschiedlich viel Energie. Die Formeln kennen nur diese beiden. Du kannst es weglassen. |
| `setup.size.title` | How tall are you, and how much do you weigh? | Quelle est ta taille, et combien pèses-tu ? | Wie groß bist du, und wie viel wiegst du? |
| `setup.size.lead` | For your energy, your water and a healthy weight. | Pour ton énergie, ton eau et un poids sain. | Für deine Energie, dein Wasser und ein gesundes Gewicht. |
| `setup.size.lead.young` | Your height starts your growth chart. The weight only tells how much a workout uses. You can leave it out. | Ta taille commence ta courbe de croissance. Le poids sert seulement à savoir ce que dépense une séance. Tu peux le laisser vide. | Mit deiner Größe beginnt deine Wachstumskurve. Das Gewicht sagt nur, wie viel ein Workout verbraucht. Du kannst es weglassen. |

**What you want**

| Key | English | French | German |
|---|---|---|---|
| `setup.goals.title` | What do you want? | Qu’est-ce que tu veux ? | Was möchtest du? |
| `setup.goals.lead` | Tap the most important thing first. Then add others if you like. | Touche d’abord le plus important. Ajoute ensuite le reste si tu veux. | Tippe zuerst das Wichtigste an. Dann noch mehr, wenn du magst. |
| `setup.goals.main` | Main goal | Objectif principal | Hauptziel |
| `setup.goals.also` | Also | Aussi | Auch |
| `setup.goal.lose` | Lose weight | Perdre du poids | Abnehmen |
| `setup.goal.lose.sub` | Slowly, so that it lasts | Doucement, pour que ça dure | Langsam, damit es hält |
| `setup.goal.muscle` | Build muscle | Prendre du muscle | Muskeln aufbauen |
| `setup.goal.muscle.sub` | Get stronger, step by step | Plus de force, pas à pas | Schritt für Schritt stärker |
| `setup.goal.shape` | Stay in shape | Rester en forme | Fit bleiben |
| `setup.goal.shape.sub` | A bit of everything | Un peu de tout | Von allem etwas |
| `setup.goal.restart` | Start again | Reprendre | Wieder anfangen |
| `setup.goal.restart.sub` | After a break or an illness | Après une pause ou une maladie | Nach einer Pause oder Krankheit |
| `setup.goal.endurance` | More endurance | Plus d’endurance | Mehr Ausdauer |
| `setup.goal.endurance.sub` | Walk, run or ride for longer | Marcher, courir ou rouler plus longtemps | Länger gehen, laufen oder fahren |
| `setup.goal.move` | Just move more | Bouger plus | Mich mehr bewegen |
| `setup.goal.move.sub` | Small steps, every week | De petits pas, chaque semaine | Kleine Schritte, jede Woche |
| `setup.goal.flex` | More flexible | Plus de souplesse | Beweglicher werden |
| `setup.goal.flex.sub` | Stretching, yoga, Pilates | Étirements, yoga, Pilates | Dehnen, Yoga, Pilates |
| `setup.goal.gain` | Gain weight | Prendre du poids | Zunehmen |
| `setup.goal.gain.sub` | Together with strength training | Avec du renfo | Zusammen mit Krafttraining |

**What to take care of**

| Key | English | French | German |
|---|---|---|---|
| `setup.care.title` | Anything to take care of? | Faut-il faire attention à quelque chose ? | Müssen wir auf etwas achten? |
| `setup.care.lead` | Then your plan gets gentler. You can skip this. | Alors ton plan devient plus doux. Tu peux passer. | Dann wird dein Plan sanfter. Du kannst das überspringen. |
| `setup.care.again` | Last time, your plan became gentle. Momentum did not keep the reason. Skip this, and it stays gentle. | La dernière fois, ton plan est devenu doux. Momentum n’a pas gardé la raison. Si tu passes, il reste doux. | Letztes Mal wurde dein Plan sanft. Den Grund hat Momentum nicht behalten. Überspringst du das, bleibt er sanft. |
| `setup.care.heart` | Heart or blood pressure | Cœur ou tension | Herz oder Blutdruck |
| `setup.care.pregnant` | Pregnant or breastfeeding | Grossesse ou allaitement | Schwanger oder stillend |
| `setup.care.diabetes` | Medicine for diabetes | Médicaments contre le diabète | Medikamente gegen Diabetes |
| `setup.care.eating` | An eating disorder, now or before | Un trouble alimentaire, maintenant ou avant | Eine Essstörung, jetzt oder früher |
| `setup.care.operation` | A recent operation | Une opération récente | Eine Operation vor Kurzem |
| `setup.care.pain` | Pain when I move | Des douleurs quand je bouge | Schmerzen beim Bewegen |
| `setup.care.none` | None of these | Rien de tout ça | Nichts davon |
| `setup.care.where` | Where does it hurt? | Où as-tu mal ? | Wo tut es weh? |
| `setup.care.where.hint` | Your plan leaves out moves that strain these parts. If the pain stays, see a doctor. | Ton plan laisse de côté les mouvements durs pour ces zones. Si la douleur reste, parles-en à un médecin. | Dein Plan lässt Übungen weg, die diese Stellen belasten. Bleibt der Schmerz, hol dir ärztlichen Rat. |
| `setup.area.knees` | Knees | Genoux | Knie |
| `setup.area.back` | Back | Dos | Rücken |
| `setup.area.shoulders` | Shoulders | Épaules | Schultern |
| `setup.area.neck` | Neck | Cou | Nacken |
| `setup.area.wrists` | Wrists | Poignets | Handgelenke |
| `setup.area.hips` | Hips | Hanches | Hüfte |
| `setup.area.ankles` | Ankles | Chevilles | Knöchel |
| `setup.care.doctor` | Talk to a doctor before you start. Your plan begins gently, with no goal weight and no fasting. | Parles-en à un médecin avant de commencer. Ton plan commence en douceur, sans poids visé ni jeûne. | Hol dir ärztlichen Rat, bevor du anfängst. Dein Plan beginnt sanft, ohne Zielgewicht und ohne Fasten. |
| `setup.care.doctor.young` | Talk to your parents and a doctor before you start. Your plan begins gently. | Parles-en à tes parents et à un médecin avant de commencer. Ton plan commence en douceur. | Sprich mit deinen Eltern und hol dir ärztlichen Rat, bevor du anfängst. Dein Plan beginnt sanft. |
| `setup.care.keep` | Momentum does not keep these answers: they stay on this device until your plan is saved. After that it only knows that your plan is gentle. No AI ever sees them. | Momentum ne garde pas ces réponses : elles restent sur cet appareil jusqu’à ce que ton plan soit enregistré. Après, il sait seulement que ton plan est doux. Aucune IA ne les voit. | Momentum behält diese Antworten nicht: Sie bleiben auf diesem Gerät, bis dein Plan gespeichert ist. Danach weiß es nur, dass dein Plan sanft ist. Keine KI bekommt sie zu sehen. |
| `setup.care.keep.young` | Momentum does not keep these answers: they stay on this device until your plan is saved. After that it only knows that your plan is gentle. | Momentum ne garde pas ces réponses : elles restent sur cet appareil jusqu’à ce que ton plan soit enregistré. Après, il sait seulement que ton plan est doux. | Momentum behält diese Antworten nicht: Sie bleiben auf diesem Gerät, bis dein Plan gespeichert ist. Danach weiß es nur, dass dein Plan sanft ist. |

**A goal weight**

| Key | English | French | German |
|---|---|---|---|
| `setup.weight.title` | Your goal weight | Ton poids visé | Dein Zielgewicht |
| `setup.weight.lead.lose` | About 5% less is a good first goal. You can set a new one later. | Environ 5 % de moins, c’est un bon premier objectif. Tu pourras en fixer un autre plus tard. | Etwa 5 % weniger ist ein gutes erstes Ziel. Später kannst du ein neues setzen. |
| `setup.weight.lead.gain` | Slowly, and together with strength training. | Doucement, et avec du renfo. | Langsam, und zusammen mit Krafttraining. |
| `setup.weight.goal` | From {value} to | De {value} à | Von {value} auf |
| `setup.weight.healthy` | Healthy for your height: {from} to {to}. | Sain pour ta taille : de {from} à {to}. | Gesund für deine Größe: {from} bis {to}. |
| `setup.weight.pace` | How fast? | À quel rythme ? | Wie schnell? |
| `setup.weight.reach` | You reach {kg} around {date}. | Tu arrives à {kg} vers le {date}. | {kg} erreichst du etwa am {date}. |
| `setup.weight.none` | No goal weight | Pas de poids visé | Kein Zielgewicht |
| `setup.weight.low` | Your weight is at the lower end of what is healthy for your height. So Momentum sets no goal to lose weight. If you think you should lose more, talk to a doctor. | Ton poids est en bas de ce qui est sain pour ta taille. Momentum ne fixe donc pas d’objectif de perte. Si tu penses devoir perdre plus, parles-en à un médecin. | Dein Gewicht liegt am unteren Rand dessen, was für deine Größe gesund ist. Darum setzt Momentum kein Ziel zum Abnehmen. Wenn du meinst, dass es weniger sein sollte, hol dir ärztlichen Rat. |
| `setup.weight.high` | Your weight is at the upper end of what is healthy for your height. So Momentum sets no goal to gain weight. Your plan builds muscle instead. | Ton poids est en haut de ce qui est sain pour ta taille. Momentum ne fixe donc pas d’objectif de prise de poids. Ton plan développe plutôt tes muscles. | Dein Gewicht liegt am oberen Rand dessen, was für deine Größe gesund ist. Darum setzt Momentum kein Ziel zum Zunehmen. Dein Plan baut stattdessen Muskeln auf. |

**Your training**

| Key | English | French | German |
|---|---|---|---|
| `setup.sofar.title` | Your training so far | Ton sport jusqu’ici | Dein Training bisher |
| `setup.sofar.lead` | So that your plan fits you from the first day. | Pour que ton plan te convienne dès le premier jour. | Damit dein Plan vom ersten Tag an passt. |
| `setup.sofar.lead.back` | Good that you are starting again. The first two weeks are easy on purpose. | C’est bien de reprendre. Les deux premières semaines sont faciles exprès. | Schön, dass du wieder anfängst. Die ersten zwei Wochen sind absichtlich leicht. |
| `setup.sofar.often` | How often did you train in the last four weeks? | Combien de fois as-tu fait du sport ces quatre dernières semaines ? | Wie oft hast du in den letzten vier Wochen trainiert? |
| `setup.often.none` | Not at all | Pas du tout | Gar nicht |
| `setup.often.some` | 1–2 days a week | 1–2 jours par semaine | 1–2 Tage pro Woche |
| `setup.often.regular` | 3–4 days a week | 3–4 jours par semaine | 3–4 Tage pro Woche |
| `setup.often.daily` | 5 days or more | 5 jours ou plus | 5 Tage oder mehr |
| `setup.sofar.known` | How well do you know strength training? | Connais-tu bien le renfo ? | Wie gut kennst du Krafttraining? |
| `setup.known.new` | It is new to me | C’est nouveau pour moi | Es ist neu für mich |
| `setup.known.some` | I know the basics | Je connais les bases | Ich kenne die Grundlagen |
| `setup.known.well` | Very well | Très bien | Sehr gut |
| `setup.sofar.break` | How long was your break? | Combien de temps a duré ta pause ? | Wie lange war deine Pause? |
| `setup.break.weeks` | A few weeks | Quelques semaines | Ein paar Wochen |
| `setup.break.months` | Some months | Quelques mois | Einige Monate |
| `setup.break.year` | A year or more | Un an ou plus | Ein Jahr oder länger |
| `setup.days.title` | When do you want to train? | Tes jours d’entraînement | Wann möchtest du trainieren? |
| `setup.days.lead` | Choose days that fit your week. Two or three are a good start. | Choisis les jours qui vont dans ta semaine. Deux ou trois, c’est un bon début. | Wähl Tage, die in deine Woche passen. Zwei oder drei sind ein guter Anfang. |
| `setup.days.which` | Which days? | Quels jours ? | An welchen Tagen? |
| `setup.days.choose` | Choose for me | Choisir pour moi | Für mich auswählen |
| `setup.days.long` | How long each time? | Combien de temps à chaque fois ? | Wie lange jedes Mal? |
| `setup.days.sum` | {n} days a week, {min} minutes in all. | {n} jours par semaine, {min} minutes en tout. | {n} Tage pro Woche, zusammen {min} Minuten. |
| `setup.days.sum.one` | 1 day a week, {min} minutes. | {n} jour par semaine, {min} minutes. | 1 Tag pro Woche, {min} Minuten. |
| `setup.likes.title` | What do you like? | Qu’est-ce que tu aimes ? | Was machst du gern? |
| `setup.likes.lead` | Your week is made from this. Choose as many as you like. | Ta semaine est faite avec ça. Choisis-en autant que tu veux. | Daraus entsteht deine Woche. Wähl so viel, wie du magst. |
| `setup.likes.noRun` | Running is not in your plan yet. Walking is the gentler start. | La course n’est pas encore dans ton plan. Marcher, c’est un début plus doux. | Laufen ist noch nicht in deinem Plan. Gehen ist der sanftere Anfang. |
| `setup.likes.gear.hint` | Many workouts need nothing at all. | Beaucoup de séances se font sans rien. | Viele Workouts brauchen gar nichts. |
| `setup.kind.walk` | Walking | Marche | Gehen |
| `setup.kind.run` | Running | Course à pied | Laufen |
| `setup.kind.ride` | Cycling outside | Vélo dehors | Radfahren draußen |
| `setup.kind.bike` | Exercise bike | Vélo d’appartement | Heimtrainer |
| `setup.kind.strength` | Strength | Renfo | Kraft |
| `setup.kind.stretch` | Stretching | Étirements | Dehnen |
| `setup.kind.yoga` | Yoga | Yoga | Yoga |
| `setup.kind.pilates` | Pilates | Pilates | Pilates |
| `setup.kind.rest` | Rest day | Jour de repos | Ruhetag |
| `setup.gear.band` | Resistance band | Élastique | Widerstandsband |
| `setup.gear.chair` | Chair or bench | Chaise ou banc | Stuhl oder Bank |

**Your day, eating, vitamins**

| Key | English | French | German |
|---|---|---|---|
| `setup.day.title` | Your day | Ta journée | Dein Tag |
| `setup.day.lead` | For your energy, and for reminders at the right time. | Pour ton énergie, et pour des rappels au bon moment. | Für deine Energie und für Erinnerungen zur richtigen Zeit. |
| `setup.day.life` | How much do you move on a normal day? | Combien bouges-tu un jour normal ? | Wie viel bewegst du dich an einem normalen Tag? |
| `setup.day.work` | Work or school | Travail ou école | Arbeit oder Schule |
| `setup.work.fixed` | Fixed hours | Horaires fixes | Feste Zeiten |
| `setup.work.shift` | Shifts | Horaires décalés | Schichten |
| `setup.work.none` | Neither | Ni l’un ni l’autre | Weder noch |
| `setup.from` | From | De | Von |
| `setup.to` | To | À | Bis |
| `setup.day.sleep` | Sleep | Sommeil | Schlaf |
| `setup.day.bed` | To bed | Coucher | Ins Bett |
| `setup.day.wake` | Getting up | Lever | Aufstehen |
| `setup.day.night` | {time} of sleep. | {time} de sommeil. | {time} Schlaf. |
| `setup.day.advised` | At your age, {n} hours or more are advised. | À ton âge, {n} heures ou plus sont conseillées. | In deinem Alter sind {n} Stunden oder mehr empfohlen. |
| `setup.day.advisedRange` | At your age, {n} hours are advised. | À ton âge, {n} heures sont conseillées. | In deinem Alter sind {n} Stunden empfohlen. |
| `setup.eat.title` | Eating | Manger | Essen |
| `setup.eat.lead` | Two short questions. | Deux petites questions. | Zwei kurze Fragen. |
| `setup.eat.diet` | What do you eat? | Qu’est-ce que tu manges ? | Was isst du? |
| `setup.diet.all` | Everything | De tout | Alles |
| `setup.diet.fish` | Fish, no meat | Poisson, pas de viande | Fisch, kein Fleisch |
| `setup.diet.veggie` | Vegetarian | Végétarien | Vegetarisch |
| `setup.diet.vegan` | Vegan | Végan | Vegan |
| `setup.eat.vegan` | Without animal products, you may need vitamin B12 as a supplement. Ask a doctor or a pharmacist. | Sans produits animaux, tu peux avoir besoin de vitamine B12 en complément. Demande à un médecin ou en pharmacie. | Ohne tierische Produkte brauchst du vielleicht Vitamin B12 als Präparat. Frag ärztlich oder in der Apotheke nach. |
| `setup.eat.fast` | Do you want to fast? | Veux-tu jeûner ? | Möchtest du fasten? |
| `setup.eat.fast.hint` | Fasting is a longer break from eating each day. You do not have to. | Jeûner, c’est faire chaque jour une pause plus longue sans manger. Ce n’est pas obligatoire. | Fasten ist jeden Tag eine längere Pause vom Essen. Du musst nicht. |
| `setup.fast.no` | No | Non | Nein |
| `setup.fast.12-12` | 12 hours | 12 heures | 12 Stunden |
| `setup.fast.12-12.sub` | Mostly the night | Surtout la nuit | Vor allem die Nacht |
| `setup.fast.14-10` | 14 hours | 14 heures | 14 Stunden |
| `setup.fast.14-10.sub` | A later breakfast or an earlier dinner | Un petit déjeuner plus tard ou un dîner plus tôt | Später frühstücken oder früher zu Abend essen |
| `setup.fast.16-8` | 16 hours | 16 heures | 16 Stunden |
| `setup.fast.16-8.sub` | Usually two meals and a snack | Souvent deux repas et une collation | Meist zwei Mahlzeiten und ein Snack |
| `setup.eat.noFast` | Fasting is not part of your plan. Ask a doctor first. | Le jeûne ne fait pas partie de ton plan. Demande d’abord à un médecin. | Fasten gehört nicht zu deinem Plan. Hol dir zuerst ärztlichen Rat. |
| `setup.vit.title` | Vitamins and blood results | Vitamines et analyses de sang | Vitamine und Blutwerte |
| `setup.vit.lead` | What do you take already? Then Momentum can remind you. | Qu’est-ce que tu prends déjà ? Momentum peut te le rappeler. | Was nimmst du schon? Dann kann Momentum dich daran erinnern. |
| `setup.vit.have` | On your list already: {list}. | Déjà dans ta liste : {list}. | Schon auf deiner Liste: {list}. |
| `setup.vit.when` | When do you take them? | Quand les prends-tu ? | Wann nimmst du sie? |
| `setup.vit.labs` | Do you have a report from a laboratory? You can type in its values. You do not have to. | Tu as un compte rendu de laboratoire ? Tu peux saisir ses valeurs. Ce n’est pas obligatoire. | Hast du einen Befund vom Labor? Du kannst die Werte eintippen. Du musst nicht. |

**“Your plan”**

| Key | English | French | German |
|---|---|---|---|
| `setup.plan.title` | Your plan | Ton plan | Dein Plan |
| `setup.plan.lead` | One tap sets all of this. Change or switch off what you like. | Un seul geste met tout en place. Modifie ou désactive ce que tu veux. | Ein Tipp richtet alles ein. Ändere oder schalte aus, was du möchtest. |
| `setup.plan.lead.young` | For moving, drinking, sleeping and growing. One tap sets all of this. | Pour bouger, boire, dormir et grandir. Un seul geste met tout en place. | Zum Bewegen, Trinken, Schlafen und Wachsen. Ein Tipp richtet alles ein. |
| `setup.plan.lead.again` | This would change. Switch off what should stay as it is. | Voici ce qui changerait. Désactive ce qui doit rester pareil. | Das würde sich ändern. Schalte aus, was so bleiben soll. |
| `setup.plan.now` | Now: {value} | Maintenant : {value} | Jetzt: {value} |
| `setup.plan.same` | Stays as it is | Ne change pas | Bleibt, wie es ist |
| `setup.plan.tell` | Fill in | Compléter | Eintragen |
| `setup.plan.worked` | Take the app's number | Prendre le chiffre de l’app | Zahl der App nehmen |
| `setup.plan.kept` | Your plan stays gentle, as last time. | Ton plan reste doux, comme la dernière fois. | Dein Plan bleibt sanft, wie letztes Mal. |
| `setup.plan.noAge` | You gave no date of birth. So Momentum counts you as an adult. | Tu n’as pas donné ta date de naissance. Momentum te compte donc comme adulte. | Du hast kein Geburtsdatum angegeben. Darum rechnet Momentum mit Werten für Erwachsene. |
| `setup.plan.born` | Add my date of birth | Ajouter ma date de naissance | Mein Geburtsdatum angeben |
| `setup.plan.start` | Start with this plan | Commencer avec ce plan | Mit diesem Plan starten |
| `setup.plan.perDay` | {n} a day | {n} par jour | {n} am Tag |
| `setup.row.goal` | Weekly goal | Objectif de la semaine | Wochenziel |
| `setup.row.week` | Your training week | Ta semaine d’entraînement | Deine Trainingswoche |
| `setup.row.weight` | Goal weight | Poids visé | Zielgewicht |
| `setup.row.food` | Calories and protein | Calories et protéines | Kalorien und Eiweiß |
| `setup.row.water` | Water | Eau | Wasser |
| `setup.row.fasting` | Fasting | Jeûne | Fasten |
| `setup.row.vitamins` | Vitamins | Vitamines | Vitamine |
| `setup.row.labs` | Blood results | Analyses de sang | Blutwerte |
| `setup.row.remind` | Reminders | Rappels | Erinnerungen |
| `setup.row.goal.why.sum` | This is what your week adds up to. | C’est le total de ta semaine. | So viel ergibt deine Woche. |
| `setup.row.goal.why.rests` | This is your week without the rests between sets. | C’est ta semaine sans les pauses entre les séries. | Das ist deine Woche ohne die Pausen zwischen den Sätzen. |
| `setup.row.goal.why.part` | Health experts (WHO) advise 150 minutes, and every minute counts. | Les experts de la santé (OMS) conseillent 150 minutes, et chaque minute compte. | Fachleute (WHO) empfehlen 150 Minuten, und jede Minute zählt. |
| `setup.row.goal.why.enough` | It reaches the 150 minutes that health experts (WHO) advise. | Les 150 minutes conseillées par les experts de la santé (OMS) y sont. | Das erreicht die 150 Minuten, die Fachleute (WHO) empfehlen. |
| `setup.row.goal.why.gentle` | A doctor can tell you when to do more. | Un médecin peut te dire quand en faire plus. | Wann mehr geht, kann dir eine Ärztin oder ein Arzt sagen. |
| `setup.row.goal.why.who` | Health experts (WHO) advise adults 150 minutes a week. Less counts too. | Les experts de la santé (OMS) conseillent aux adultes 150 minutes par semaine. Moins, ça compte aussi. | Fachleute (WHO) empfehlen Erwachsenen 150 Minuten pro Woche. Auch weniger zählt. |
| `setup.row.goal.why.young` | At your age, 60 minutes of moving a day are advised. School, sport and play count too. This goal is for your workouts here. | À ton âge, 60 minutes d’activité par jour sont conseillées. L’école, le sport et les jeux comptent aussi. Cet objectif est pour tes séances ici. | In deinem Alter sind 60 Minuten Bewegung am Tag empfohlen. Schule, Sport und Spielen zählen mit. Dieses Ziel gilt für deine Workouts hier. |
| `setup.row.week.sum` | {n} workouts, about {min} min in all | {n} séances, environ {min} min en tout | {n} Workouts, zusammen etwa {min} min |
| `setup.row.week.sum.one` | 1 workout, about {min} min | {n} séance, environ {min} min | 1 Workout, etwa {min} min |
| `setup.row.week.now` | {list}. The new week pauses it and deletes nothing. | {list}. La nouvelle semaine le met en pause et ne supprime rien. | {list}. Die neue Woche pausiert das und löscht nichts. |
| `setup.row.week.easy` | The first two weeks are easy on purpose. Then every strength workout gets one round more. | Les deux premières semaines sont faciles exprès. Ensuite, chaque séance de renfo a un tour de plus. | Die ersten zwei Wochen sind absichtlich leicht. Danach hat jedes Kraft-Workout eine Runde mehr. |
| `setup.row.week.why` | Made from your goals, your days and what you like. | Faite avec tes objectifs, tes jours et ce que tu aimes. | Aus deinen Zielen, deinen Tagen und dem, was du gern machst. |
| `setup.row.week.full` | There is no room for this week: your list of own plans or workouts is full. Delete some you no longer use. | Il n’y a pas de place pour cette semaine : ta liste de plans ou de séances est pleine. Supprime ce que tu n’utilises plus. | Für diese Woche ist kein Platz: Deine Liste eigener Pläne oder Workouts ist voll. Lösch, was du nicht mehr brauchst. |
| `setup.row.week.rest` | Every day is a rest day now. | Tous les jours sont maintenant des jours de repos. | Jetzt ist jeder Tag ein Ruhetag. |
| `setup.row.week.none` | You have not chosen any days yet. | Tu n’as pas encore choisi de jours. | Du hast noch keine Tage gewählt. |
| `setup.row.week.days` | Other days | Autres jours | Andere Tage |
| `setup.row.week.likes` | Other activities | Autres activités | Andere Aktivitäten |
| `setup.row.week.later` | You can change this workout later, under Create. | Tu pourras modifier cette séance plus tard, dans Créer. | Du kannst dieses Workout später unter Erstellen ändern. |
| `setup.row.weight.value` | {kg} by {date} | {kg} d’ici le {date} | {kg} bis {date} |
| `setup.row.weight.why` | {pace}: a safe pace, and a healthy weight for your height. | {pace} : un rythme sûr, et un poids sain pour ta taille. | {pace}: ein sicheres Tempo und ein gesundes Gewicht für deine Größe. |
| `setup.row.weight.drop` | Remove the goal weight | Retirer le poids visé | Zielgewicht entfernen |
| `setup.row.weight.why.open` | You can set one any time. | Tu peux en fixer un quand tu veux. | Du kannst jederzeit eins setzen. |
| `setup.row.weight.why.doctor` | Ask a doctor first. Until then, your plan has no goal weight. | Demande d’abord à un médecin. D’ici là, ton plan n’a pas de poids visé. | Hol dir zuerst ärztlichen Rat. Bis dahin hat dein Plan kein Zielgewicht. |
| `setup.row.weight.why.height` | Momentum needs your height to know what is healthy for you. | Momentum a besoin de ta taille pour savoir ce qui est sain pour toi. | Momentum braucht deine Größe, um zu wissen, was für dich gesund ist. |
| `setup.row.weight.why.weight` | Momentum needs your weight for this. | Pour ça, Momentum a besoin de ton poids. | Dafür braucht Momentum dein Gewicht. |
| `setup.row.food.off` | No calorie goal | Pas d’objectif de calories | Kein Kalorienziel |
| `setup.row.food.missing` | Not worked out yet | Pas encore calculé | Noch nicht berechnet |
| `setup.row.food.own` | Calories a day | Calories par jour | Kalorien am Tag |
| `setup.row.food.why.life` | From your age, height, weight and everyday life. | D’après ton âge, ta taille, ton poids et ton quotidien. | Aus Alter, Größe, Gewicht und Alltag. |
| `setup.row.food.why.lose` | From your age, height, weight and everyday life, minus {kcal} for your goal weight. | D’après ton âge, ta taille, ton poids et ton quotidien, moins {kcal} pour ton poids visé. | Aus Alter, Größe, Gewicht und Alltag, minus {kcal} für dein Zielgewicht. |
| `setup.row.food.why.gain` | From your age, height, weight and everyday life, plus {kcal} for your goal weight. | D’après ton âge, ta taille, ton poids et ton quotidien, plus {kcal} pour ton poids visé. | Aus Alter, Größe, Gewicht und Alltag, plus {kcal} für dein Zielgewicht. |
| `setup.row.food.why.floor` | It never goes below {kcal}. | Ça ne descend jamais sous {kcal}. | Es geht nie unter {kcal}. |
| `setup.row.food.why.own` | Your own number. | Ton propre chiffre. | Deine eigene Zahl. |
| `setup.row.food.why.eating` | Momentum shows no calorie goal and keeps food and weight off your Today page. A doctor or a therapist can help you best. | Momentum ne montre pas d’objectif de calories et garde repas et poids hors de ta page d’accueil. Un médecin ou un thérapeute est là pour t’aider. | Momentum zeigt kein Kalorienziel und lässt Essen und Gewicht auf der Seite Heute weg. Ärztlich oder therapeutisch bekommst du die beste Hilfe. |
| `setup.row.food.why.pregnant` | No calorie goal while you are pregnant or breastfeeding. A doctor or a midwife knows what you need. | Pas d’objectif de calories pendant la grossesse ou l’allaitement. Un médecin ou une sage-femme sait ce qu’il te faut. | Kein Kalorienziel in der Schwangerschaft und Stillzeit. Ärztlich oder von einer Hebamme erfährst du, was du brauchst. |
| `setup.row.food.need.both` | Momentum needs your height and your date of birth for this. | Pour ça, Momentum a besoin de ta taille et de ta date de naissance. | Dafür braucht Momentum deine Größe und dein Geburtsdatum. |
| `setup.row.food.need.born` | Momentum needs your date of birth for this. | Pour ça, Momentum a besoin de ta date de naissance. | Dafür braucht Momentum dein Geburtsdatum. |
| `setup.row.food.need.height` | Momentum needs your height for this. | Pour ça, Momentum a besoin de ta taille. | Dafür braucht Momentum deine Größe. |
| `setup.row.guess` | You gave no weight, so this counts with {kg}. | Tu n’as pas donné ton poids : le calcul prend {kg}. | Du hast kein Gewicht angegeben, darum zählen hier {kg}. |
| `setup.row.water.own` | Water a day | Eau par jour | Wasser am Tag |
| `setup.row.water.why` | From your weight. On training days it is more. | D’après ton poids. Les jours d’entraînement, c’est plus. | Nach deinem Gewicht. An Trainingstagen ist es mehr. |
| `setup.row.water.why.age` | For your age. On training days it is more. | Selon ton âge. Les jours d’entraînement, c’est plus. | Nach deinem Alter. An Trainingstagen ist es mehr. |
| `setup.row.water.why.own` | Your own goal. | Ton propre objectif. | Dein eigenes Ziel. |
| `setup.row.water.why.heart` | Ask a doctor how much you should drink. | Demande à un médecin combien tu dois boire. | Frag ärztlich nach, wie viel du trinken sollst. |
| `setup.row.fasting.none` | No fasting | Pas de jeûne | Kein Fasten |
| `setup.row.fasting.why` | Your last meal is about three hours before bed. Stop if you feel unwell. | Ton dernier repas est environ trois heures avant le coucher. Arrête si tu ne te sens pas bien. | Deine letzte Mahlzeit ist etwa drei Stunden vor dem Schlafen. Hör auf, wenn es dir nicht gut geht. |
| `setup.row.fasting.why.doctor` | Ask a doctor first. Until then, it stays off. | Demande d’abord à un médecin. D’ici là, ça reste désactivé. | Hol dir zuerst ärztlichen Rat. Bis dahin bleibt es aus. |
| `setup.row.fasting.why.no` | It leaves your Today page. You still find it under All features. | Il quitte ta page d’accueil. Tu le retrouves dans Toutes les fonctions. | Es verschwindet von der Seite Heute. Du findest es weiter unter Alle Funktionen. |
| `setup.row.vitamins.why` | For your list on the Vitamins page. Add the dose from the pack there. | Pour ta liste, sur la page Vitamines. Ajoute là-bas la dose indiquée sur la boîte. | Für deine Liste auf der Seite Vitamine. Trag dort die Dosis von der Packung ein. |
| `setup.remind.train` | Training | Entraînement | Training |
| `setup.remind.vitamins` | Vitamins | Vitamines | Vitamine |
| `setup.remind.weigh` | Weigh-in | Pesée | Wiegen |
| `setup.remind.water` | Water | Eau | Wasser |
| `setup.row.remind.phone` | Your phone asks once if Momentum may remind you. | Ton téléphone te demande une fois si Momentum peut t’envoyer des rappels. | Dein Handy fragt einmal, ob Momentum dich erinnern darf. |
| `setup.row.remind.chrome` | In the browser, reminders come from your calendar. You get one file for it at the end. | Dans le navigateur, les rappels viennent de ton agenda. À la fin, tu reçois un fichier pour lui. | Im Browser kommen Erinnerungen aus deinem Kalender. Dafür bekommst du am Ende eine Datei. |

**The plan and the workouts it makes ({n}: minutes)**

| Key | English | French | German |
|---|---|---|---|
| `setup.wo.plan` | My week | Ma semaine | Meine Woche |
| `setup.wo.fullA` | Whole body A | Corps entier A | Ganzer Körper A |
| `setup.wo.fullB` | Whole body B | Corps entier B | Ganzer Körper B |
| `setup.wo.walk` | Walk, {n} min | Marche, {n} min | Gehen, {n} min |
| `setup.wo.easyWalk` | Easy walk, {n} min | Marche tranquille, {n} min | Ruhig gehen, {n} min |
| `setup.wo.briskWalk` | Brisk walk, {n} min | Marche rapide, {n} min | Zügig gehen, {n} min |
| `setup.wo.walkRun` | Walk and run, {n} min | Marche et course, {n} min | Gehen und laufen, {n} min |
| `setup.wo.easyRun` | Easy run, {n} min | Course tranquille, {n} min | Locker laufen, {n} min |
| `setup.wo.fastRun` | Run with fast parts, {n} min | Course avec accélérations, {n} min | Laufen mit schnellen Teilen, {n} min |
| `setup.wo.easyRide` | Easy ride, {n} min | Vélo tranquille, {n} min | Locker Rad fahren, {n} min |
| `setup.wo.fastRide` | Ride with fast parts, {n} min | Vélo avec accélérations, {n} min | Rad fahren mit schnellen Teilen, {n} min |
| `setup.wo.bikeRide` | Exercise bike, {n} min | Vélo d’appartement, {n} min | Heimtrainer, {n} min |
| `setup.wo.stretch` | Stretching, {n} min | Étirements, {n} min | Dehnen, {n} min |
| `setup.wo.yoga` | Yoga, {n} min | Yoga, {n} min | Yoga, {n} min |
| `setup.wo.pilates` | Pilates, {n} min | Pilates, {n} min | Pilates, {n} min |

**A week from the AI**

| Key | English | French | German |
|---|---|---|---|
| `setup.ai.ask` | Ask the AI for a week | Demander une semaine à l’IA | Die KI um eine Woche bitten |
| `setup.ai.noKey` | An AI can make this week too, with a key of your own. You can add one later: AI coach › Coach settings. | Une IA peut aussi faire cette semaine, avec ta propre clé. Tu peux en ajouter une plus tard : Coach IA › Réglages du coach. | Auch eine KI kann diese Woche machen, mit einem eigenen Schlüssel. Den kannst du später eintragen: KI-Coach › Coach-Einstellungen. |
| `setup.ai.taken` | The AI made this week, with exercises from the app. | L’IA a fait cette semaine, avec des exercices de l’app. | Die KI hat diese Woche gemacht, mit Übungen aus der App. |
| `setup.ai.drop` | Back to the app's week | Revenir à la semaine de l’app | Zurück zur Woche der App |
| `setup.ai.title` | A week from the AI | Une semaine de l’IA | Eine Woche von der KI |
| `setup.ai.lead` | This goes to {who}, and nothing else about you: | Voici ce qui part chez {who}, et rien d’autre sur toi : | Das geht an {who}, und sonst nichts über dich: |
| `setup.ai.list` | With it goes a list of {n} exercises from the app that fit you. | S’y ajoute une liste de {n} exercices de l’app qui te conviennent. | Dazu kommt eine Liste mit {n} Übungen der App, die zu dir passen. |
| `setup.ai.never` | Never sent: what you take care of, your weight, your blood results. | Jamais envoyés : tes réponses sur ta santé, ton poids, tes analyses de sang. | Nie gesendet: worauf du achten musst, dein Gewicht, deine Blutwerte. |
| `setup.ai.cost` | Costs {cents}, paid with your own key. | Coûte {cents}, payés avec ta propre clé. | Kostet {cents}, bezahlt mit deinem eigenen Schlüssel. |
| `setup.ai.send` | Ask now | Demander maintenant | Jetzt fragen |
| `setup.ai.busy` | The AI is making your week… | L’IA prépare ta semaine… | Die KI macht deine Woche … |
| `setup.ai.take` | Take this week | Prendre cette semaine | Diese Woche nehmen |
| `setup.ai.leave` | Keep the app's week | Garder la semaine de l’app | Woche der App behalten |
| `ai.err.unreadable.week` | The answer held no week that fits you. Try again. | La réponse ne contenait pas de semaine qui te convient. Réessaie. | In der Antwort war keine Woche, die zu dir passt. Versuch es noch einmal. |

**Blood results**

| Key | English | French | German |
|---|---|---|---|
| `labs.title` | Blood results | Analyses de sang | Blutwerte |
| `labs.lead` | Keep the values from your laboratory here, each with the range from your report. | Garde ici les valeurs de ton laboratoire, chacune avec la plage de ton compte rendu. | Hier stehen die Werte aus deinem Labor, jeder mit dem Bereich von deinem Befund. |
| `labs.add` | Add a result | Ajouter un résultat | Wert hinzufügen |
| `labs.edit.title` | Blood result | Résultat d’analyse | Blutwert |
| `labs.age` | Blood results are for adults. For them, Momentum needs your date of birth. | Les analyses de sang sont pour les adultes. Pour elles, Momentum a besoin de ta date de naissance. | Blutwerte sind für Erwachsene gedacht. Dafür braucht Momentum dein Geburtsdatum. |
| `labs.doctor` | Talk with a doctor about values outside the range. | Parle à un médecin des valeurs hors de la plage. | Besprich Werte außerhalb des Bereichs mit einer Ärztin oder einem Arzt. |
| `labs.where` | Your results are kept with your other health data: on this device, in your backup, and in your account if you sign in. They are never in shared links or pictures, and no AI gets them. | Tes résultats sont gardés avec tes autres données de santé : sur cet appareil, dans ta sauvegarde, et dans ton compte si tu te connectes. Ils ne sont jamais dans un lien ou une image que tu partages, et aucune IA ne les reçoit. | Deine Werte liegen bei deinen anderen Gesundheitsdaten: auf diesem Gerät, in deiner Sicherung und in deinem Konto, wenn du dich anmeldest. In geteilten Links oder Bildern sind sie nie, und keine KI bekommt sie. |
| `labs.test` | Which value? | Quelle valeur ? | Welcher Wert? |
| `labs.test.ferritin` | Ferritin (iron stores) | Ferritine (réserves de fer) | Ferritin (Eisenspeicher) |
| `labs.test.folate` | Folate | Folates | Folat |
| `labs.test.own` | Another value | Une autre valeur | Ein anderer Wert |
| `labs.name` | Name on the report | Nom sur le compte rendu | Name auf dem Befund |
| `labs.value` | Value | Valeur | Wert |
| `labs.unit` | Unit | Unité | Einheit |
| `labs.range` | Range on the report | Plage sur le compte rendu | Bereich auf dem Befund |
| `labs.note` | Copy the range from your own report: every laboratory has its own. | Recopie la plage de ton compte rendu : chaque laboratoire a la sienne. | Nimm den Bereich von deinem Befund: Jedes Labor hat seinen eigenen. |
| `labs.day` | Day of the blood test | Jour de la prise de sang | Tag der Blutabnahme |
| `labs.iron` | Take iron only if a doctor advised it: too much of it can harm you. | Prends du fer seulement si un médecin te l’a conseillé : trop de fer peut te nuire. | Nimm Eisen nur auf ärztlichen Rat: Zu viel davon kann dir schaden. |
| `labs.from` | from {n} | à partir de {n} | ab {n} |
| `labs.upTo` | up to {n} | jusqu’à {n} | bis {n} |
| `labs.state.below` | Below your laboratory's range ({range}) | Sous la plage de ton laboratoire ({range}) | Unter dem Bereich deines Labors ({range}) |
| `labs.state.inside` | Inside your laboratory's range ({range}) | Dans la plage de ton laboratoire ({range}) | Im Bereich deines Labors ({range}) |
| `labs.state.above` | Above your laboratory's range ({range}) | Au-dessus de la plage de ton laboratoire ({range}) | Über dem Bereich deines Labors ({range}) |
| `labs.state.none` | No range given | Pas de plage indiquée | Kein Bereich angegeben |
| `labs.need.name` | Type in the name of the value. | Saisis le nom de la valeur. | Gib den Namen des Werts ein. |
| `labs.need.value` | Type in the number from your report. | Saisis le nombre de ton compte rendu. | Gib die Zahl von deinem Befund ein. |
| `labs.need.range` | The range starts with the smaller number. | La plage commence par le plus petit nombre. | Der Bereich beginnt mit der kleineren Zahl. |
| `labs.toast.added` | Result added. | Résultat ajouté. | Wert hinzugefügt. |
| `labs.toast.saved` | Result saved. | Résultat enregistré. | Wert gespeichert. |
| `labs.toast.deleted` | Result deleted. | Résultat supprimé. | Wert gelöscht. |

**Food without a goal (js/ui/food-goal-sheet.js, js/ui/views/food.js)**

| Key | English | French | German |
|---|---|---|---|
| `food.goal.off` | No goal | Sans objectif | Kein Ziel |
| `food.goal.off.tap` | Tap to set one | Touche pour en fixer un | Tippe, um eins zu setzen |
| `food.goal.off.text` | Momentum just adds up what you eat, without a goal. | Momentum additionne juste ce que tu manges, sans objectif. | Momentum zählt einfach zusammen, was du isst, ohne Ziel. |

**The release**

| Key | English | French | German |
|---|---|---|---|
| `rel.r490.1` | New start: a few questions, and your goals, your reminders and your first training week are ready. “Set up my goals” under Settings › Goals does the same for you. | Nouveau départ : quelques questions, et tes objectifs, tes rappels et ta première semaine de sport sont prêts. « Définir mes objectifs » sous Réglages › Objectifs fait pareil pour toi. | Neuer Start: ein paar Fragen, und deine Ziele, deine Erinnerungen und deine erste Trainingswoche stehen bereit. „Meine Ziele einrichten“ unter Einstellungen › Ziele macht das auch für dich. |
| `rel.r490.2` | Your plan shows everything on one page, says why, and lets you change or switch off each part before you save. | Ton plan montre tout sur une page, dit pourquoi, et te laisse changer ou désactiver chaque partie avant d’enregistrer. | Dein Plan zeigt alles auf einer Seite, sagt warum, und du kannst jeden Teil ändern oder ausschalten, bevor du speicherst. |
| `rel.r490.3` | New under Vitamins: blood results. Type in your values, and Momentum says whether they are inside your laboratory's range. | Nouveau sous Vitamines : analyses de sang. Saisis tes valeurs, et Momentum te dit si elles sont dans la plage de ton laboratoire. | Neu unter Vitamine: Blutwerte. Trag deine Werte ein, und Momentum sagt dir, ob sie im Bereich deines Labors liegen. |

### 9.40 More exercises (2.8)
The 22 exercises of 2.8 (PLAN §8.4 #37–#58; 2.8.0 brought the first 12, 2.8.1 the last 10), in the 2.8 H1 block of
`js/i18n/en.js`, follow §9.20's rules: a name (PLAN §8.4's), three tips of at most 70 characters, each one sentence with
a full stop, and a spoken form, `.voice`, the plural people say ("Next: jump squats, 8."); a proper name or a letter keeps
its capital ("Russian twists", "Y raises"). French and German hold the same keys in their own 2.8 H1 blocks, FR *tu*
(« Décolle les bras »), DE *du* („Heb die Arme an“). `tests/exercises.test.mjs` checks this table against the block, both
ways and in order.

| Key | Text |
|---|---|
| `ex.superman.name` | Superman |
| `ex.superman.cue.1` | Lie face down, arms long in front of you. |
| `ex.superman.cue.2` | Lift your arms, chest and legs a little off the floor. |
| `ex.superman.cue.3` | Hold two seconds, eyes on the floor, then lower. |
| `ex.superman.voice` | supermans |
| `ex.prone-y-raise.name` | Prone Y raise |
| `ex.prone-y-raise.cue.1` | Lie face down, arms overhead in a Y, thumbs up. |
| `ex.prone-y-raise.cue.2` | Lift your arms, shoulder blades down and back. |
| `ex.prone-y-raise.cue.3` | Forehead down, neck long, lower slowly. |
| `ex.prone-y-raise.voice` | Y raises |
| `ex.lateral-lunge.name` | Lateral lunge |
| `ex.lateral-lunge.cue.1` | Stand with your feet wide, toes forward. |
| `ex.lateral-lunge.cue.2` | Sit back into one hip, the other leg straight. |
| `ex.lateral-lunge.cue.3` | Push through that heel back to the middle. |
| `ex.lateral-lunge.voice` | lateral lunges |
| `ex.single-leg-glute-bridge.name` | Single-leg glute bridge |
| `ex.single-leg-glute-bridge.cue.1` | One foot flat near your glutes, the other leg straight. |
| `ex.single-leg-glute-bridge.cue.2` | Push through the heel and lift your hips level. |
| `ex.single-leg-glute-bridge.cue.3` | Squeeze at the top, then lower slowly. |
| `ex.single-leg-glute-bridge.voice` | single-leg bridges |
| `ex.jump-squat.name` | Jump squat |
| `ex.jump-squat.cue.1` | Squat down, chest up, arms back. |
| `ex.jump-squat.cue.2` | Jump up fast, arms swinging overhead. |
| `ex.jump-squat.cue.3` | Land softly on the balls of your feet and sink back. |
| `ex.jump-squat.voice` | jump squats |
| `ex.incline-push-up.name` | Incline push-up |
| `ex.incline-push-up.cue.1` | Hands on a bench or sturdy table, a bit wider than shoulders. |
| `ex.incline-push-up.cue.2` | Body in one line from heels to head. |
| `ex.incline-push-up.cue.3` | Lower your chest to the edge, then push away. |
| `ex.incline-push-up.voice` | incline push-ups |
| `ex.pike-push-up.name` | Pike push-up |
| `ex.pike-push-up.cue.1` | Hips high, your body an upside-down V. |
| `ex.pike-push-up.cue.2` | Bend the elbows and lower your head toward the floor. |
| `ex.pike-push-up.cue.3` | Push back up until your arms are straight. |
| `ex.pike-push-up.voice` | pike push-ups |
| `ex.bicycle-crunch.name` | Bicycle crunch |
| `ex.bicycle-crunch.cue.1` | Shoulders off the floor, hands lightly behind your head. |
| `ex.bicycle-crunch.cue.2` | Bring one knee in as the other leg reaches long. |
| `ex.bicycle-crunch.cue.3` | Turn the opposite elbow toward that knee. |
| `ex.bicycle-crunch.voice` | bicycle crunches |
| `ex.russian-twist.name` | Russian twist |
| `ex.russian-twist.cue.1` | Sit tall and lean back, heels down, knees bent. |
| `ex.russian-twist.cue.2` | Hands together, turn your chest to one side. |
| `ex.russian-twist.cue.3` | Move with control, hips still. |
| `ex.russian-twist.voice` | Russian twists |
| `ex.lying-leg-raise.name` | Lying leg raise |
| `ex.lying-leg-raise.cue.1` | Lie on your back, hands flat by your hips. |
| `ex.lying-leg-raise.cue.2` | Raise straight legs until they point at the ceiling. |
| `ex.lying-leg-raise.cue.3` | Lower slowly, low back pressed to the floor. |
| `ex.lying-leg-raise.voice` | leg raises |
| `ex.banded-face-pull.name` | Band face pull |
| `ex.banded-face-pull.cue.1` | Band tied at face height, arms long in front. |
| `ex.banded-face-pull.cue.2` | Pull your hands to your ears, elbows high and wide. |
| `ex.banded-face-pull.cue.3` | Squeeze the shoulder blades, return slowly. |
| `ex.banded-face-pull.voice` | face pulls |
| `ex.band-triceps-extension.name` | Band triceps extension |
| `ex.band-triceps-extension.cue.1` | Band tied high on a door, elbows at your sides. |
| `ex.band-triceps-extension.cue.2` | Push your hands down until the arms are straight. |
| `ex.band-triceps-extension.cue.3` | Only the forearms move, back up slowly. |
| `ex.band-triceps-extension.voice` | triceps extensions |
| `ex.donkey-kick.name` | Donkey kick |
| `ex.donkey-kick.cue.1` | On all fours, hands under shoulders, knees under hips. |
| `ex.donkey-kick.cue.2` | Keep the knee bent and push the sole toward the ceiling. |
| `ex.donkey-kick.cue.3` | Lift until the thigh is level, back flat. |
| `ex.donkey-kick.voice` | donkey kicks |
| `ex.banded-lat-pulldown.name` | Band lat pulldown |
| `ex.banded-lat-pulldown.cue.1` | Band tied high, arms up in a V. |
| `ex.banded-lat-pulldown.cue.2` | Pull your elbows down to your sides. |
| `ex.banded-lat-pulldown.cue.3` | Chest up, return slowly. |
| `ex.banded-lat-pulldown.voice` | lat pulldowns |
| `ex.banded-pallof-press.name` | Pallof press |
| `ex.banded-pallof-press.cue.1` | Band tied at chest height to your side, stand side-on. |
| `ex.banded-pallof-press.cue.2` | Press your hands straight out from your chest. |
| `ex.banded-pallof-press.cue.3` | Hold, don't let the band turn you, then bring them back. |
| `ex.banded-pallof-press.voice` | Pallof presses |
| `ex.split-squat.name` | Dumbbell split squat |
| `ex.split-squat.cue.1` | A dumbbell in each hand, one foot forward, one back. |
| `ex.split-squat.cue.2` | Lower the back knee toward the floor. |
| `ex.split-squat.cue.3` | Push up through the front heel, feet stay put. |
| `ex.split-squat.voice` | split squats |
| `ex.single-leg-romanian-deadlift.name` | Single-leg Romanian deadlift |
| `ex.single-leg-romanian-deadlift.cue.1` | Stand on one leg, knee soft, a weight in one hand. |
| `ex.single-leg-romanian-deadlift.cue.2` | Hinge forward as the other leg rises behind you. |
| `ex.single-leg-romanian-deadlift.cue.3` | Back flat, hips level, then stand tall. |
| `ex.single-leg-romanian-deadlift.voice` | single-leg deadlifts |
| `ex.lateral-raise.name` | Lateral raise |
| `ex.lateral-raise.cue.1` | A dumbbell in each hand at your sides. |
| `ex.lateral-raise.cue.2` | Raise your arms out to shoulder height, elbows soft. |
| `ex.lateral-raise.cue.3` | Lower slowly, no swinging. |
| `ex.lateral-raise.voice` | lateral raises |
| `ex.dumbbell-overhead-tricep-extension.name` | Overhead triceps extension |
| `ex.dumbbell-overhead-tricep-extension.cue.1` | Hold one dumbbell overhead with both hands. |
| `ex.dumbbell-overhead-tricep-extension.cue.2` | Lower it behind your head, elbows pointing up. |
| `ex.dumbbell-overhead-tricep-extension.cue.3` | Straighten your arms, upper arms still. |
| `ex.dumbbell-overhead-tricep-extension.voice` | overhead extensions |
| `ex.farmer-carry.name` | Farmer's carry |
| `ex.farmer-carry.cue.1` | A heavy weight in each hand, arms long. |
| `ex.farmer-carry.cue.2` | Walk tall with short, steady steps. |
| `ex.farmer-carry.cue.3` | Shoulders down and back, core tight. |
| `ex.farmer-carry.voice` | farmer's carries |
| `ex.kettlebell-deadlift.name` | Kettlebell deadlift |
| `ex.kettlebell-deadlift.cue.1` | Kettlebell between your feet, hips back, back flat. |
| `ex.kettlebell-deadlift.cue.2` | Grip the handle and stand up tall. |
| `ex.kettlebell-deadlift.cue.3` | Lower it back to the floor with control. |
| `ex.kettlebell-deadlift.voice` | kettlebell deadlifts |
| `ex.dumbbell-thruster.name` | Dumbbell thruster |
| `ex.dumbbell-thruster.cue.1` | Dumbbells at your shoulders, squat down. |
| `ex.dumbbell-thruster.cue.2` | Drive up and press them overhead in one move. |
| `ex.dumbbell-thruster.cue.3` | Lower to the shoulders as you sink into the next squat. |
| `ex.dumbbell-thruster.voice` | thrusters |

## 10. Charts

Shared rules (`js/ui/charts.js`):
- `<canvas>` inside `.chart`; size from `ResizeObserver`, backing store × `devicePixelRatio`; draw in
  `requestAnimationFrame`; colours read from CSS custom properties once per draw (never hard-coded).
- No animation anywhere in charts (rings are SVG, §10.11). In the live ride, drawing never exceeds 1 frame per second.
- Gridlines 1 px solid `--c-grid`; axis labels 11 px text-3, tabular; at most one y-axis per lane (no dual axes); a
  second measure gets its own lane on the same time axis. Text is never drawn in a series colour.
- Pauses are not drawn (the x-axis is moving time); pause positions get a 4 px text-3 tick at the top edge, left out
  where it would touch the top lane's label or value (next to "POWER" it reads as an apostrophe).
  Missing samples are gaps (no interpolation across `null`).
- A legend (`.chart__legend`) whenever two or more series share a panel. `role="img"` + an `aria-label` summary on
  every `.chart` (e.g. "Power over 32 minutes, average 168 watts, mostly zone 3").
- Touch scrub (summary, detail, Progress only): a vertical 1 px text-1 hairline snaps to the nearest bin; the
  `.chart__readout` card lists every visible lane's value at that point; it hides 2 s after release.

### 10.1 Live trend (Main page, `data-chart="trend"`)
- **Data:** power, last 600 s of moving time, grouped into 120 bins of 5 s (mean). Landscape: same.
- **Marks:** one bar per bin, 1 px gap, rounded 1 px top, colour = zone of the bin mean at 85 % opacity
  (no FTP → `--c-text-2` at 60 %). FTP: 1 px dashed line `--c-text-2` at 60 % with "FTP" (10 px text-3) at the right
  end. Zone rides: target band = `rgb(255 255 255 / .08)` fill with 1 px dashed white-50 % edges.
- **Scale:** y from 0 to max(1.5 × FTP, window peak) (no FTP: max(300 W, peak)); grows instantly, shrinks by at most
  10 % per minute. No axis labels.
- **Update:** when a bin completes, shift the bitmap left one bin (`drawImage`) and paint the newest bar only.
  Frozen while paused. Fewer than 5 s of data: empty canvas, label only. Not interactive.

### 10.2 Live lanes (Graph page, `data-chart="lanes"`, 220 px)
- **Window:** "Whole ride" (default) or "Last 10 min". Lanes top to bottom: **Power** 96 px (zone-coloured columns;
  bin size = ⌈samples ÷ (width ÷ 3)⌉ so each column is ≥ 2 px; FTP dashed line; target band) · **Heart rate** 48 px
  (2 px `--c-hr` line; y = [min − 5, max + 5] rounded to 10 bpm) · **Cadence** 48 px (2 px `--c-cadence`; y 40–120
  rpm, extended if exceeded) · **Level** 28 px (step line `--c-level`, y 1…N). Each lane: label top-left (10 / 700
  uppercase text-2) and its current value top-right (12 / 700 text-1).
- **Laps:** alternate laps get a `--c-lap-shade` band across all lanes; lap numbers (10 px text-3) at the top.
- **Update:** Last 10 min → shift every second; Whole ride → full redraw every 5 s. Toggled-off lanes collapse.
- Empty (< 10 s): `.chart__empty` "The graph fills in as you ride."

### 10.3 Ride chart (summary and detail, `data-chart="ride"`, 200 px)
- Same lanes as 10.2 over the whole ride (Power 104, HR 48, Cadence 48; Level 32 when toggled on), 10-s bins (or the
  ≥ 2 px rule). Defaults: HR and Cadence on; Level on for manual-knob rides.
- y labels on the power lane every 100 W (11 px text-3, left); x labels every 5 / 10 / 15 / 30 min (whichever gives
  4–7 labels).
- Lap shading + numbers (a lap number or pause tick never touches the POWER lane label); tapping a Best-efforts row highlights
  that window across lanes (white 12 % fill, 2 px white bracket above the power lane) and scrolls the chart into view.
- Scrub readout: "31:14 · 229 W · Z4 · 161 bpm · 92 rpm · level 9".
- No power: the Power lane is replaced by the Cadence lane at 104 px.

### 10.4 Time in zones (`.zone-bars`, HTML)
- Rows for all 7 power zones (or 5 HR zones) in zone order, so positions never move. Fill width = the zone's share of
  the ride; text "Z3 Tempo" + descriptor (second line), time m:ss, percentage (largest-remainder rounding, total 100).
  Zones with 0 s show "0:00 · 0 %" in text-3 and an empty track.
- Power zones count every moving second (zeros fall in Z1); HR zones count seconds with a valid HR only.

### 10.5 Zone-mix strip (`.zmix`, HTML)
6 px, flex segments by seconds per zone from `summary.powerZoneSecs` (fallback `hrZoneSecs`), 1.5 px gaps, rounded
ends; segments under 1 % of the ride are dropped. `aria-label` "Mostly zone 2 and zone 3".

### 10.6 Power curve (`data-chart="curve"`, 160 px)
- **x:** log scale from 1 s to max(ride length, or 2 h on Progress); ticks 5 s · 30 s · 1 min · 5 min · 20 min · 1 h
  (· 2 h). **y:** watts from 0 to 1.1 × max, ticks every 100 W.
- **Summary / detail:** this ride (2 px text-1 line + 8 % text-1 wash) and all-time best (2 px `--c-curve-90` line,
  dashed 4 / 3, excluding this ride). PR points (a brand moment): 8 px `--c-brand` dots with a 2 px surface ring where
  this ride beats the all-time best. (Data lines never use the sunset gradient — it is reserved for primary actions,
  rings and brand moments.)
- **Progress:** all-time (2 px text-1 line + 8 % wash) and last 90 days (2 px `--c-curve-90`, dashed 4 / 3). Legend
  with both (the legend swatch shows the dash).
- Data: `summary.curve` (≤ 30 log-spaced points per ride, CONTRACT_CHANGES §4) so no streams are loaded. Tap → readout
  "5 min · 231 W · 19 Nov"; tapping the readout opens that ride.
- Empty: "Power records need power data."

### 10.7 Fitness and form (`data-chart="fitness"`, 140 px)
- Last 90 days. Panel 1 (100 px): fitness 2.5 px `--c-ctl` line with a 10 % wash; fatigue 1.6 px `--c-atl` line;
  end dots (6 px, 2 px surface ring) with end labels "23" / "30" (11 px text-2). Panel 2 (40 px): form as daily
  columns around a zero line (`--c-axis`): positive `--c-form-pos`, negative `--c-form-neg`.
- x labels: month names at month starts (11 px text-3). Today = last point.
- Scrub readout: "12 Nov · Fitness 21 · Fatigue 34 · Form −9". Placeholder rule in §5.6.

### 10.8 Minutes per week (`data-chart="volume"`, 120 px)
- 12 columns (or 52 for "1 year"), ≤ 16 px wide (52: 4 px), 4 px rounded tops, stacked bottom-up by minutes per
  power zone (Z1 at the bottom); minutes without zone data at the bottom in `--c-no-zone`.
- Goal line: 1 px dashed `--c-text-2` at 70 % at the weekly goal, label "Goal 150" (11 px text-3) at the right.
- Current week: 1.5 px text-1 outline (partial week). x labels every 4 weeks ("7 Sep"); y ticks 60 / 120 / 180 min
  (or every 60 up to the max).
- Tap a column → readout "Week of 16 Nov · 162 min · 4 rides".
- 2.0 (H10, §5.6): a column is the week's weekly-goal minutes (rides' moving time and workouts' work time, the ring's
  number); the workouts' minutes stack on top of the zones as a hatched segment — 2 px lines at 45° in `--c-strength`,
  a 55 % fill of it on 4 px columns — inside the same rounded top. With a workout in the chart's weeks: the legend
  "Rides" · "Strength" (zone swatch, hatch swatch), the readout "Week of 16 Nov · 63 min · 5 activities · strength
  12 min" and the aria text "Minutes per week for 12 weeks, all activities, this week 63, strength 12". This chart's
  readout may take two lines (a phone in portrait: 390 px holds about 50 characters), broken only between its " · "
  parts, never cut by an ellipsis (`charts.volumeReadout`, css/strength-log.css).

### 10.9 History week bars (`.wkbars`, HTML) and 10.10 Month calendar (`.cal`, HTML)
Pure CSS (§4.8); no canvas. Bar height via `--h`; calendar states via classes.

### 10.11 Rings (SVG, `.ring`)
Track `--c-surface-3`; value stroke = brand gradient (`#g-ring`), round caps, start at 12 o'clock, clockwise.
First paint sweeps from 0 in `--t-ring` with `--ease-out`; later updates jump (live rings update at most 1 / s).
Done → full ring + centred check (`.ring--done`).

### 10.12 Time per level (summary, HTML)
Rows "Level 8 · 14:20" with a neutral bar (`--c-level`) whose width = share of moving time; levels with 0 s omitted.

---

## 11. Icons and app icon

### 11.1 Icon set (inline SVG sprite in `index.html`)
24 × 24 viewBox, 2 px stroke, round caps and joins, `fill="none"`, `stroke="currentColor"` (`.ic--fill` icons use
fill). Symbols are named `i-<name>`; the sprite also holds `<linearGradient id="g-ring">` (stops `#FF8A4C`,
`#FF2E93`).

| Name | Drawing | Used in |
|---|---|---|
| `i-bike` | exercise bike side view (saddle, frame, flywheel) | Ride tab, bike chip, bike card, Settings bike row |
| `i-history` | calendar page with two lines | History tab, History empty state |
| `i-progress` | rising line with arrow up-right | Progress tab |
| `i-settings` | three horizontal sliders | Settings tab |
| `i-bluetooth` / `i-bluetooth-off` | Bluetooth rune / the rune struck through | Connect buttons, signal sheet, unsupported card |
| `i-heart` | heart outline | HR tile, HR chip, strap rows, bike-card live line, "HR strap" ghost |
| `i-cadence` | circular arrow around a crank dot | cadence tile, auto-paused icon |
| `i-power` | lightning bolt | power hero, FTP |
| `i-level` | knob: circle with an indicator tick | level tile, knob rows |
| `i-route` | wavy path with end dots | distance, distance goal |
| `i-speed` | gauge with needle | speed |
| `i-treadmill` / `i-rower` / `i-elliptical` | a runner on a belt / a rail, a seat, a flywheel and a handle / an elliptical pedal path, its post and handles | Machines: the type buttons, the Train tile, the live screen (3.13) |
| `i-flame` | flame | calories tile, calorie goal, streaks |
| `i-clock` | clock face | time goal, moving time, monthly-challenge medal (4.0.2) |
| `i-infinity` | infinity loop | free ride |
| `i-target` | concentric circles | zone goals, goal-complete medal, "Change goal" |
| `i-ring` | 3/4 progress ring | weekly-goal medal |
| `i-trophy` | cup | PR medal, records |
| `i-flag` | flag on a pole | Lap button, laps |
| `i-pause` / `i-play` / `i-stop` (`.ic--fill`) | two bars / triangle / rounded square | ride controls, Start ride, Hold to finish, Demo ride, short-stop banner, paused header sub-line |
| `i-play-circle` | triangle in a circle | demo bike chip; scenic video (1.5): ride-menu row, Video page, "Use this video" |
| `i-check` / `i-close` / `i-more` | check / X / three horizontal dots | chips, "Ride saved", "Installed", storage "protected", top bars, install card ✕, ride menu chip |
| `i-plus` / `i-minus` | + / − | steppers |
| `i-chevron-right` / `i-chevron-left` / `i-chevron-down` | chevrons | list rows, month navigation, `<details>` |
| `i-arrow-left` | arrow left | back buttons |
| `i-arrow-up` / `i-arrow-down` | small arrows | target chips (▲ / ▼), deltas, month trend |
| `i-lock` / `i-unlock` | padlock closed / open | touch lock chip, menu row |
| `i-moon` | crescent | bike asleep |
| `i-shield` | shield with check | "Your ride is safe", privacy |
| `i-info` / `i-warning` / `i-help` | i in circle / triangle with ! / ? in circle | data-quality lines, info banner / errors, no-data and storage banners / help rows |
| `i-sparkle` | four-point star | insight card |
| `i-install` | phone with a down arrow | install card and row |
| `i-refresh` | circular arrow | reconnect, update, recalculate |
| `i-download` / `i-upload` / `i-share` / `i-copy` / `i-external` | tray-arrow down / up / share box / two sheets / box with arrow | backup, restore, export, copy link / report, open in Chrome, the ride menu's Floating numbers (1.5) |
| `i-image` | picture frame with a sun and a hill line | "Share picture" rows (1.4, §7.32) |
| `i-edit` / `i-trash` | pencil / bin | rename, delete, discard |
| `i-volume` / `i-voice` / `i-vibrate` | speaker / speech bubble / phone with motion marks | sounds, spoken updates, vibration rows; the Video page's Sound chip (1.5) |
| `i-fullscreen` | four corner brackets | full-screen row |
| `i-diagnostics` | pulse line in a box | diagnostics rows |
| `i-weight` | bathroom scale | weight rows |
| `i-tape` (4.7) | a tape measure: the roll and its end, pulled out | Measurements: the sub-tab, Today's tile, the log (§7.79) |
| `i-calendar` | month grid | History month card header |
| `i-workout` (1.3) | a stepped profile over a baseline | Today's ride workout option, the summary's workout card (§7.24) |
| `i-beat` (1.3) | metronome: a tall trapezoid with a swinging arm | the workout panel's pedalling-beat switch (§5.2.10) |
| `i-medal` (1.4) | a medal on its ribbon (ring with a smaller ring inside, two straps up to a bar) | summary Badge header medal, "Badge earned" achievement cards (§7.30) |
| `i-stopwatch` (1.4) | stopwatch (dial with one hand, crown button, side tick) | Longest-ride badges (§7.30); the other badge groups reuse `i-bike`, `i-route`, `i-clock`, `i-flame` |
| `i-dumbbell` (2.0) | a dumbbell: two plates and the bar, end caps | Workouts tab, strength rows, the equipment chips |
| `i-kettlebell` / `i-band` (2.0) | a kettlebell (bell and handle) / a resistance band between two handles | equipment tags and chips, the catalogue's filters |
| `i-stretch` (2.0) | a figure with its arms out to the side | stretch routines (warm-up, stretch after riding) |
| `i-skip-forward` / `i-skip-back` (2.0) | a play triangle against a bar / the same mirrored | the player's Skip and Back |
| `i-search` (2.0) | a magnifier | the exercise catalogue's search field; 4.6 every search field, and the button of the search (§7.78) |
| `i-user` (2.1) | a head and shoulders | the Settings hub's Profile row (§5.7) |
| `i-globe` (2.1) | a globe: a circle with its equator and two meridians | the Settings hub's General row (§5.7; 2.2 its Language row) |

Settings rows have no leading icons except the hub's nine rows (2.1: each its page's icon, §5.7) and navigation rows
(Diagnostics, Help, About, Install).

### 11.2 App icon concept ("ring + go", from the Momentum direction)
- Near-black rounded square `#0A0C10`; a thick **80 % progress ring** in the sunset gradient (`#FF8A4C` at the
  start of the arc → `#FF2E93` at its end, as in the PNGs; in the SVG the stops run `#FF2E93` → `#FF8A4C`, and the
  ring's rotate(-90) puts them bottom-left → top-right) on a `#262B37` track, starting at 12 o'clock; a bold
  `#F3F5F9` **forward chevron** in the centre (momentum, play, keep going). Reads at 48 px and in one colour.
- Files: `assets/icons/icon.svg`, `icon-192.png`, `icon-512.png` (purpose `any`, rounded square),
  `icon-maskable-512.png` (full-bleed `#0A0C10`, same artwork — the ring's outer radius is 172 / 512 = 34 % of the
  canvas, inside the 40 % maskable safe radius). Monochrome (Android themed icon / notification badge): ring + chevron
  in one colour, no track. `theme_color` and `background_color` `#0A0C10`; splash = icon centred on `#0A0C10` (in both
  themes: the manifest is static; the page then sets its own theme-color, §7.23).
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#FF2E93"/><stop offset="1" stop-color="#FF8A4C"/></linearGradient></defs>
  <rect width="512" height="512" rx="112" fill="#0A0C10"/>
  <circle cx="256" cy="256" r="150" fill="none" stroke="#262B37" stroke-width="44"/>
  <circle cx="256" cy="256" r="150" fill="none" stroke="url(#g)" stroke-width="44" stroke-linecap="round"
          stroke-dasharray="754 943" transform="rotate(-90 256 256)"/>
  <path d="M228 184 L300 256 L228 328" fill="none" stroke="#F3F5F9" stroke-width="44"
        stroke-linecap="round" stroke-linejoin="round"/>
</svg>
```
(The maskable PNG drops `rx`; the 192 / 512 PNGs are rendered from this SVG.)

---

## 12. Accessibility

- **Contrast:** every text pair ≥ 4.5:1 and every meaningful non-text mark ≥ 3:1 (§2.3, computed; the light theme in
  §2.3.1; the colour-blind zone colours, 1.5, in §7.35, where neighbouring zones also stay apart for protanopia,
  deuteranopia and tritanopia). Dark text on the gradient (5.60:1 worst point; 4.64:1 on the light theme's deeper sunset) — white on the
  gradient is never used.
- **Never colour alone:** zones always carry a number and name ("Z3 Tempo") and a marker position; status uses icon
  + dot + words; "est." is a word; deltas carry ▲ / ▼; PR / GOAL / DEMO are text badges; the selected state adds a
  ring and weight, not only a fill.
- **Targets:** every interactive element ≥ 48 × 48 px hit area (level steppers 48 × 48, landscape 48 × 56; the level
  number button ≥ 48 × 48); ride controls ≥ 72 px tall (landscape Pause 64 px, Lap 52 px × 216 px; short windows
  56 px, §3.14); ≥ 12 px between ride controls (landscape Pause–Lap gap 8 px, both full-width 216 px bars); knob
  buttons 60 px (52 px in the landscape side sheet). **Documented exceptions** (both ≥ 24 × 24 px, WCAG 2.5.8, and
  both have an alternative): pager dots 48 × 28 (48 × 24 in a short window; swipe, ← / →) and calendar days
  ≥ 44 × 44 on 360 px phones (the ride rows below). The level number of a level tile with − / + side by side (a
  small slot, or a short Main page, §3.14) is as tall as its row: − / + beside it do the same job (WCAG 2.5.8's
  equivalent-control exception), and the paused sheet and the home card open the same picker.
- **TalkBack:**
  - Landmarks: `<main id="view">`, `<nav aria-label="Main">`; one `<h1>` per page (the live ride's h1 is visually
    hidden: "Ride in progress").
  - Live metrics: each tile / hero is `role="group"` with an `aria-label` such as "Power, 172 watts, estimated, zone
    3, Tempo" or "Cadence, 84 rpm, target 81 to 89", refreshed at most every 5 s; the numerals themselves are
    `aria-hidden="true"` (values are never `aria-live`).
  - `#sr-live` (polite) announces only events: ride started, paused, resumed, lap {n}, bike disconnected, bike
    reconnected, goal complete, new personal best, ride saved, screen locked / unlocked, interval alerts (§7.19), a
    workout's step starts and its end (1.3, §7.24; the workout panel is a group with a 5-s label, §5.2.10).
    1.3 My workouts (§7.25) adds a workout saved, steps added by Repeat and a step moved; 1.4 the race's lead changes
    and its end (§7.28); 1.5 a scenic video that can't play (§7.34).
  - Hold-to-finish and unlock have dialog fallbacks (activation without a hold); the hold buttons have
    `aria-describedby` hints ("Press and hold, or activate to confirm").
  - Sheets and dialogs: `role="dialog"`, `aria-modal="true"`, labelled by their title; focus is trapped and returned.
  - Controls: switches `role="switch"` + `aria-checked`; segmented and chips `aria-pressed`; pager dots and tabs
    `aria-current`; steppers "Level up" / "Level down" with the value in the group label; knob buttons "Level 9"
    with `aria-pressed`; zone pill `aria-label` "Zone 3, Tempo, comfortably hard".
  - Charts: `role="img"` with a summary label; the data also exists as text (zone bars, best-efforts table, laps
    table, records list).
- **Keyboard (desktop):** logical tab order; visible focus (2 px `--c-brand` outline, 2 px offset); Esc closes
  dismissible overlays; in the live ride (when focus is on the page itself, not on a control or field) Space = Pause /
  Resume, L = Lap, ← / → = previous / next page; Enter on a focused metric opens its explanation; Enter on a hold
  button opens its dialog.
- **Gestures:** every gesture has a tap alternative — pages: dots; finish / unlock: dialog; history row
  long-press: the detail ⋯ menu; explanations: keyboard or TalkBack long-press (double-tap and hold).
- **Motion:** §3.13; nothing flashes more than 3 times per second; no auto-playing animation is longer than 1 s.
- **Text size:** the whole page zooms, text and layout together: in Chrome by Chrome's zoom (⋮ › Zoom, Settings ›
  Accessibility), in the Android app (1.3.1) by Android's font size, from 100 % up to where the page keeps
  320 × 360 CSS px (140 % on a phone 448 dp wide; ARCHITECTURE §11.1). Pages work down to 320 × 360 without loss (text
  wraps, rows grow, no essential text truncated; one-line ellipsis only on ride names and the ride sub-line). Ride
  numerals are container-sized, so they stay in their boxes at any zoom, and follow the in-app "Number size"
  (S / M / L).
- **Timing:** nothing important lives only in a toast; Undo toasts last 10 s and every deletion asks first.
- **Language:** `<html lang="en">`; numbers and dates via `Intl`; speech uses a voice matching `lang`.
- **Forms:** labels are real `<label>`s; hints and errors are tied with `aria-describedby`; errors use icon + text.
- **Scenic video (1.5, §5.2.11, §7.34):** the Video page's targets are ≥ 48 px (the Sound chip's hit area, the
  message's `.btn--sm`, the sheet's 56 px rows and its Remove buttons); its pager dot is named "Video"; the Sound chip
  is a toggle (`aria-pressed`, named "Video sound", which contains its visible word); the status line is plain text,
  never `aria-live`, and a problem is announced once in `#sr-live`; the tiles keep the live view's accessible names and
  explanations; the YouTube iframe keeps the player's own title, and its keyboard is off (the pedals drive it). Reduced
  motion changes nothing on the page: it never animates, and the video plays only while the rider pedals, by choice.

---

## Appendix A — Merge decisions (beyond the binding decisions)
1. **One capability-driven layout** (Momentum) instead of Threshold's page editor; customisation limited to the six
   slots of the Main page (Settings › Riding › Ride screen, 1.0.1, ARCHITECTURE §10 D14) and "Number size". Landscape
   shows the ride time and the distance in the left column, so a tile showing either is hidden there (the automatic
   layout keeps `s2 = distance` for that) and the other tiles take the cells next to the hero without reflowing.
2. **Tab bar hidden for the whole active ride, paused included**; the router pins `#/ride` during a ride (only
   Diagnostics is reachable, with "Back to ride").
3. **No separate "Ready" ride mode** (Momentum had one): home *is* the ready screen (binding route rule), with the
   knob-level row, live readings and Start ride on the bike card.
4. **Short-stop timing:** auto-pause after 3 stopped samples, banner until 10 s paused, then the sheet (Steady's
   10 s, Threshold's sample rules). The pause sheet gained a knob-level row (riders turn the knob while stopped).
5. **Touch lock** lives in the ⋯ menu (header width allows only three chips) plus an opt-in auto-lock (after 10 s
   without a touch while riding); the lock is suspended while paused so the sheet is always usable.
6. **Reconnect never gives up during an active ride** (contract §5 window applies only when idle); "asleep" wording
   after 210 s without pedalling; escalation at 60 s.
7. **Celebration ranking** adds Longest / Farthest ride to PRs (meaningful on an estimated-power bike); PRs need an
   earlier comparable ride (no "PR" on ride one); live PR cues need 3 earlier rides.
8. **Training load fallback** = RPE load (100 × h × (RPE/10)²) instead of hrTSS — grip heart rate is too patchy on
   the TEB6; hrTSS is future.
9. **"est." placement rule** (hero label, All-numbers labels, card titles, standalone values; never in toasts) keeps
   honesty without tagging every number.
10. **Recalculate rides** (per ride and all rides) so calibration or FTP changes keep history comparable.
11. **Selection language unified:** brand-soft fill + brand ring + text-1 for chips, segments, knob buttons, choices.
12. **Text-3 lightened to #8E95A8** and dedicated `--c-brand-text` / `--c-danger-text` tokens so every text pair passes
    4.5:1 on every surface; hero glow capped at 22 % alpha.
13. **History weekly bars show minutes** (neutral colour), the weekly goal bar uses the gradient, zone colours stay in
    the per-ride zone-mix strip.
14. **Demo = simulated TEB6** by default (manual knob, estimated power), so the demo teaches the real experience; a
    "smart" simulator profile remains for tests of the resistance-control path.
15. **Target bands = zone bounds** (binding decision 5, restored after review): Zone 1 is 0 – < 55 % FTP, so the
    recipe is "50–90 rpm at level 1" at FTP 200 and a recovery ride never says "Push"; zones 6–7 are not offered as
    targets. Recipes clip cadence to 50–110 rpm and need a band ≥ 3 rpm wide.
16. **Desktop and tablets** reuse the portrait layouts in a centred column; the landscape cockpit is for phones only.
17. **One live window** (Web Lock): a second Momentum window shows "Momentum is open in another window" instead of
    recording the same ride twice.
18. **Plurals and icons in copy:** counts go through `{n}` with `.one` variants; strings never contain icon glyphs.
19. **Review fixes (contrast and targets):** `.zone-pill__n` became a light inner pill (the dark one failed for
    Z2 / Z6 / Z7), "PAUSED" uses text-2 on surface-3, `--c-no-zone` lightened to #5F6678, inactive pager dots use
    `--c-outline`, tile aux / foot text moved from text-3 to text-2, level steppers grew to 48 × 48 (landscape
    48 × 56), the pager row grew to 28 px.

## Appendix B — To verify on the real TEB6 (affects copy and defaults, not structure)
- Which 2AD2 fields arrive (power, heart rate, energy, resistance); whether grip heart rate arrives on 2AD2 or 0x180D.
  **Answered** (BRIEF §1.9): all four arrive, each record split over two notifications (resistance always 0, power
  exactly 2 × cadence); grip heart rate arrives on 0x180D at about 4 Hz and is copied into 2AD2.
- Exact speed ratio (assumed ≈ 0.258 km/h per rpm) — used only for the distance-goal time hint.
- Whether the BLE link drops when the console sleeps (4 min) or the console keeps notifying zeros. §7.18 relies on
  it: a phone left on the Ride screen holds the bike until that drop.
- §7.18 on the phone: with no ride, screen off for 2 min then pedalling still auto-starts; after 3 min hidden (or
  when Chrome freezes the page) Momentum lets go, and a laptop can then connect; turning the screen on again
  reconnects silently. On a laptop: a covered or minimised Chrome window counts as hidden (30 s).
- Whether removing the Android pairing (gear → Forget / Unpair) lets Momentum and Kinomap connect again.
  **Answered** (BRIEF §1.9): yes — with the pairing every app failed to connect; neither app needs it.
- Whether the advertised name is exactly "Toputure TEB6" (chooser hint) and whether a second "Sport0x-…" identity
  appears.
- Whether the power model (k from 0.60 to 1.80 over 16 levels) feels right; default calibration stays 100 %.
- Haptic strength in the user's holder; Chrome behaviour with the screen off (wake lock is mandatory).
- Whether the FTMS heart-rate field is 0 while the grips are released (handled as "no reading") and whether the TEB6
  ever sends grip heart rate at all (if not, the HR tile says "No reading from the grips — try a strap").
  **Answered** (BRIEF §1.9): the field is 0 while the grips are released (the same `00 00` as 0x180D), and grip
  heart rate does arrive.
- If the TEB6 sends **no speed field**, the "Bike" speed source falls back to virtual speed (est.), which won't match
  the console; a cadence × 0.258 km/h fallback would — decide after the capture.
- Whether the console sends notifications while the pedals are still (the Ready card's 15 s / 30 s "no data" copy
  assumes it may not).
- Whether switching the console to imperial (hold M for 6 s) changes the BLE speed values (FTMS should stay km/h;
  Momentum converts units itself). **Answered** (BRIEF §1.9): only the FitShow frames change (speed in mph, distance
  in 0.01 mile); FTMS stays metric.
- The error text Chrome gives when a reconnect fails with Bluetooth switched off (drives the "Bluetooth is off"
  variant; if it can't be told apart, that variant never shows and the normal reconnecting variants apply).
- 1.5 floating numbers (§7.33), on the phone, in a Chrome tab and in the installed app: is the ride menu's "Floating
  numbers (experimental)" row enabled (else it says "This browser can't show a floating window.")? Does a tap open the
  small window, and does it stay on top while YouTube plays full screen? Does its clock keep ticking for 5 minutes or
  more meanwhile, and does the ride's moving time afterwards match? Does closing the small window (✕) turn the row back
  to "Floating numbers (experimental)", and does finishing the ride close it?
