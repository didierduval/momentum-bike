# The AI coach

Questions about your own log, a weekly review, a workout from a wish, reading meals and labels from a photo, and (4.4) a name
and tips for an exercise you filmed. It works with the rider's own key for Claude or Gemini. Without a key nothing is ever
sent, and everything else in Momentum works.

Official pages below were read on 12 and 13 December 2026. Prices and terms change: check them before relying on them.

## The plain answer

**Can the app use "the one from my Google account"?** Not directly. Being signed in to Google, or paying for Gemini, gives
the app nothing. With a Google account you can make a Gemini API key in Google AI Studio, and Momentum takes that key. But
Google's terms ask for the paid tier when an app is made available to people in the EEA, Switzerland or the UK, so it
needs a project with billing. They also forbid apps that are directed at, or likely to be used by, people under 18
([terms](https://aistudio.google.com/docs/terms)). Momentum has a height tracker for teenagers, so that is a real risk.

**Can it use "the current Claude API"?** Yes, with an API key from [platform.claude.com](https://platform.claude.com/settings/keys).
A Claude or Claude Code login cannot be used: Anthropic does not allow other apps to run on a subscription's login
([Claude Code: legal](https://code.claude.com/docs/en/legal-and-compliance)), and API use is billed apart from the plan
([help page](https://support.claude.com/en/articles/9876003-i-have-a-paid-claude-subscription-pro-max-team-or-enterprise-plans-why-is-claude-api-usage-billed-separately-from-my-paid-claude-plan)).

**But a plan may pay for the key.** Claude Max includes $100 of API credits a month, Ultra $200, Team $20–100 per seat.
They are claimed once on claude.ai (Settings › Billing › API credits) by linking a Console organization; no card is needed.
They end with each billing cycle; when they are used up, requests stop and nothing is charged. A plan must be 7 days old.
Pro and Free have none ([API credits](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers)).
Without such a plan, the smallest purchase is $5 ([pricing](https://platform.claude.com/docs/en/about-claude/pricing)).

**What does it cost?** Our estimates in US cents, not measured: no real answer has been paid for yet.

| | A meal photo | A question | A review | A workout | A filmed exercise |
| --- | --- | --- | --- | --- | --- |
| Claude Opus 5.5 (our default) | 2.8 | 2.2 | 2.9 | 7.2 | 2.8 |
| Claude Sonnet 5.5 | 1.4 | 1.1 | 1.5 | 3.6 | 1.4 |
| Claude Haiku 5.5 | under 0.1 | under 0.1 | under 0.1 | 0.2 | under 0.1 |
| Gemini 4 Hydrogen | 1.0 | 0.8 | 1.1 | 2.7 | 1.1 |

Three photos and one question a day for a month are about $3.10 with Opus 5.5 and under $0.10 with Haiku 5.5.

**Recommendation: Claude, with an API key.** It is allowed for this use, it does not train on what is sent without
permission, and a Max plan's credits would cover it many times over. Start with Opus 5.5; if the cost matters, try Haiku
5.5 on a few meals and compare. Gemini stays in the app as a choice for an adult with a billed project.

## How to reach it

| What | Taps |
| --- | --- |
| The coach | Today › the Coach tile, or Today › All features › AI coach |
| Set it up | the Coach tile without a key opens the settings; `#/coach?open=settings` |
| Ask | a ready question, or type and send; Stop ends it |
| What is sent | AI coach › What I send (a switch per part) |
| Weekly review | AI coach › Weekly review; on Mondays a card offers it |
| A workout from a wish | AI coach › Make a workout › Make it › Save to my workouts |
| A name and tips for a filmed exercise | Create › New › Exercise › Film it, then Name and tips from AI › Send to Claude |
| A training week (4.9) | Set up my goals › Your plan › Ask the AI for a week › Ask now |

**First time:** choose Claude, get a key at platform.claude.com, paste it, *Save and test*. Set a spending limit in the
Console too.

## For the other trackers

`ctx.ai` is made in `js/app.js`. `ready()` says whether to show an AI button; `meal({ text, image, signal })` and
`label({ kind: 'food' | 'supplement', image, signal })` return what README §6 describes; `errorText(err)` gives the words.
Errors carry a `code`: off, key, quota, network, busy, refused, unreadable, aborted. An answer is a suggestion: the page
shows it, the rider changes it and saves it.

Also there, for the coach's own pages: `info()`, `saveKey`, `removeKey`, `setAdult`, `test`, `chat`, `review`, `workout`,
`memory`, `remember`; and for the form of your own exercise (4.4) `exercise({ image, lines, timed, signal })`.

**Files.** `js/core/ai-*.js` the rules (no browser); `js/ai/` the door (`index.js`), one client for both services
(`client.js`, `http.js`, `claude.js`, `gemini.js`), the instructions (`prompts.js`), the photo (`image.js`);
`js/ui/ai-*.js` the sheets; `js/ui/views/coach.js` the page; `dev/ai-mock.js` the stand-in.

**Trying it without a key:** on localhost, open the app with `?ai=mock`. `&aierr=` followed by `key`, `quota`, `busy`,
`refused`, `length`, `network` or `junk` shows a failure. It is refused on any other address and is not in the released
app's file list.

## Decisions

1. **The rider's own key, from the device straight to the service.** Why: no server of ours, no cost for us, no health
   data through our hands. Other way: our own server with one key; it needs accounts, billing and a privacy contract.
   Both services accept calls from a page. Google advises against keys in an app used by others; here each rider only
   ever holds their own.
2. **The key lives in the kv record `ai` of this device and nowhere else.** Not in settings, the cloud, a backup, a log, an
   error or an address; only the last four characters are shown. Tests check each of these. It is not encrypted: whoever
   can use the unlocked device can use it, and the settings say so. Removing it has no Undo, so that "removed" is true.
3. **Claude first, Opus 5.5 by default.** Effort is always set, so that cost stays predictable: low for a question and a label,
   medium for a meal, the review and a workout. Claude's own stand-in for wrongly declined harmless questions is switched on
   (`fallbacks: "default"`, a beta, Opus and Sonnet only); if the service drops that beta, the question is asked again without it
   ([refusals](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback)).
4. **Adults only.** Under 18 (by the date of birth) the tile is gone and the page says why in one line. With no date of
   birth the rider switches on "I am 18 or older"; a date of birth always counts more. Why: Google's terms require it, and
   eating and weight advice from a machine is no thing for a teenager.
5. **The summary is made of numbers.** Age in years, sex, height, goals, and per tracker the sums and averages. The weight's part
   also has the waist and the body-fat estimate (4.7), each with its change and the days it took, under the same switch. Never the
   name, the date of birth, places, routes, or the names of foods, supplements and workouts. "What I send" shows the very
   lines that go out, made by the same function. Up to four earlier questions with their answers go along, and that page
   says so. What the rider types goes as typed. Yoga, stretching and Pilates go by their own name, not as strength.
   An activity added by hand (4.19.0) goes by its sport and says so: "Football 45 min (added by hand)", never "Cardio".
6. **Photos** are drawn anew at 1,200 px at most as JPEG, which leaves out the place and the camera's notes. If that
   fails, the photo is not sent.
7. **An answer is data.** It must fit its schema and possible limits (no food above about 950 kcal per 100 g), else the
   rider is told that nothing usable came back. Text in photos, logs and wishes is marked as data in the instructions. No
   answer can save, change or delete anything; it is shown as plain text.
8. **No medical advice.** The instructions send questions about illness, medicine, pregnancy or eating disorders to a
   doctor, and "AI can be wrong. It is not medical advice." stands under the field at all times.
9. **A monthly limit of $5 by default** (2, 5, 10, 20 or none), from our estimate, per device. A question that was stopped,
   timed out or lost its connection halfway counts as a typical one, because the service was already writing. The firm
   limit is the one set at the service.
10. **The chat and the last reviews stay on this device** (kv `aiCoach`), not in the cloud or a backup. One tap clears the
    chat, with Undo. A question that failed goes back into the field.
11. **The review covers the seven complete days before today,** so that a half day does not count as a bad one. It is
    offered on Mondays and only ever made after a tap. With nothing logged in those seven days, nothing is sent: a workout
    of the week before, an old weigh-in or an old waist is not enough for a review.
12. **The workout maker picks from the app's own exercises only.** The list is cut before the AI sees it: jumps go when
    the wish says so in English, French or German or the switch is on, and equipment the rider does not have when that
    switch is on. The answer passes the app's own check for workouts; an unknown exercise is dropped, and if more than
    half are unknown the whole answer is refused. The app then adds or takes rounds to come close to the asked minutes,
    with at most six sets of an exercise. Weights and bands are never chosen by the AI. The minutes are read from the wish
    in numbers or words ("ten easy minutes", "1h30", "une demi-heure", "anderthalb Stunden"); of several, the longest counts,
    5 to 120. With none named, the AI chooses. An answer that is no workout says so in its own words.
13. **One retry** after 429 or a server error, with a pause; a wait above 8 seconds is told to the rider instead. Once words
    of the answer are on the screen there is no retry, so nothing is paid twice behind the rider's back.
14. **An exercise the rider filmed (4.4) goes as a few pictures and a few lines.** The video never goes. The rider chooses the
    pictures (4.5) among up to nine of one rep, each with a grey disc over the face; they go side by side as one. They may
    add instructions of up to 300 characters, which count more than what the pictures seem to show and go in a tag of their
    own: they change none of the rules. The lines are what the film measured (how long a rep takes, reps or seconds, one
    side or both, arms that cross in turn, the nearest exercises of the app). The sheet shows exactly all of that before
    anything is sent and asks the rider to look whether the face is covered: the disc lies where the app found the head, and
    that can be wrong. Only one face is covered, so when somebody else was seen in the video there are no pictures, and the
    button is not there. Somebody more than about twice as far away as the rider goes unseen, so the sheet asks to look for
    that too. The rules forbid any word about the person and any judgement of how well or how safely they move. The
    answer is a name, the kind of movement, equipment, areas, a usual dose and three tips, only in values the form has
    (`js/core/ai-exercise.js`). It fills in the page, never what the rider changed on it or what the film measured; in an
    exercise that was saved already it takes the place of the saved words (4.5.1), and the sheet says so first. Other way:
    the whole video; more to look at, but a face, a home and a voice would go out for a name. ARCHITECTURE §10 D67.
15. **A training week for the setup (4.9) knows less than the coach does.** It goes with the goals, the age in tens, the training so
    far, the days, what they like and what is at home, and with the exercises that fit. What the rider takes care of, the weight and
    blood results are left out, and no switch adds them: the app's own rules have already taken out what does not fit, and the
    instructions say not to ask why something is missing. The sheet shows the lines word for word. The answer chooses a kind for
    each day and writes at most two strength workouts; it is checked like a workout from a wish, and again whenever an answer in
    the setup changes. What it gets wrong is taken from the app's own week. `setup.md`, `js/core/ai-week.js`.

## Where the facts come from

| Fact | Source |
| --- | --- |
| Claude prices per million tokens: Opus 5.5 $4 in, $20 out; Sonnet 5.5 $2, $10; Haiku 5.5 $0.10, $0.50 | [pricing](https://platform.claude.com/docs/en/about-claude/pricing) |
| Gemini prices: 4 Hydrogen $1.50, $7.50; 3.5 Flash-Lite $0.30, $2.50; 4 Carbon $4, $20 | [pricing](https://aistudio.google.com/docs/pricing) |
| A photo costs one token per 28 × 28 px: 1,419 for 1,200 × 900 | [vision](https://platform.claude.com/docs/en/build-with-claude/vision) |
| Anthropic deletes API content within 30 days; flagged content up to 2 years | [retention](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data) |
| Kept content is never used for training without permission | [API and data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention) |
| Gemini: paid tier in the EEA, Switzerland and the UK; 18 or older; outside them free content improves Google's products | [terms](https://aistudio.google.com/docs/terms) |
| Which schemas Claude accepts | [structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) |
| Gemini's error codes | [errors](https://aistudio.google.com/docs/api-errors) |

The tokens of a typical request (`TYPICAL` in `js/core/ai-models.js`) are our own guess, apart from the photo.

## Not checked yet

- **No real answer from either service.** There is no key. Requests and answers follow the official pages and are tested
  against stand-ins. First thing to do with a key: one test, one meal photo, one question, and compare the cost.
- How good the estimates, the advice and the workouts are, above all in French and German.
- A real answer for a filmed exercise: whether the name fits and the tips are good, above all for moves without a name.
- The Android app (it takes photos from 1.5.0 on) and a real camera photo. On a Pixel in Chrome the coach, the workout maker and
  the meal estimate work with the stand-in.

## Ideas for later

| Idea | Effort | Value |
| --- | --- | --- |
| Measure real tokens and correct the estimates | small | high |
| Plan and "My week" in the summary, so that advice fits what is planned | small | high |
| A wish with a reason: "make today's workout easier" on an existing workout | medium | high |
| Recipe from a photo or a link: portions and values into My foods | medium | high |
| "What can I still eat today?" from the goals and My foods | medium | medium |
| Talk instead of typing (the phone's keyboard can already do it) | small | medium |
| A monthly look back with two charts | medium | medium |
| Two supplements with the same ingredient: a hint to ask a pharmacist | medium | medium, with care |
| Signing in with a Claude Platform account instead of pasting a key ([help page](https://support.claude.com/en/articles/18467148-use-your-claude-platform-account-in-a-third-party-app)): whether a small app like this may use it is open | unknown | high |
| Form check from a video | large | doubtful: costly, and wrong advice can hurt |
