# Reminders and notifications

Every reminder and notification Momentum has, on Android and in Chrome: what makes it ring, what it says, and where it
is set. Code: `js/ui/phone-reminders.js` (what each one says and when), `js/ui/all-reminders.js` (Settings › General ›
Reminders), `js/ui/reminder-actions.js` (the buttons the page does), `android/.../Reminders.kt` and `RemindTimes.kt` (the
app's alarms, ARCHITECTURE §11.7). Tests: tests/reminders-more.test.mjs, tests/app-release-4-1-0.test.mjs,
android/app/src/test/.../RemindTimesTest.kt.

## Android and Chrome

The Android app posts its reminders itself, with Momentum closed: the page tells it each one by name
(`remind.put`), and it sets Android alarms. **Chrome cannot**: a web page has no way to schedule a notification while it
is closed (Notification Triggers never shipped, Periodic Background Sync is rare and not on time, and Web Push needs a
server that sends them, which Momentum does not have). So in Chrome the reminders that follow a fixed plan go to a
calendar (Google Calendar link or an .ics file), and the calendar rings. What follows the logs as they change (a
forgotten fast, the week's minutes, water already drunk) cannot go to a calendar, so Chrome has none of it.
Buttons in a reminder, Later and quiet hours are the app's (feature `remindActions`); the fast's timer too (`fastTimer`).

## The list

| Name | Android | Chrome | When it rings | Its words (English) | Where it is set |
| --- | --- | --- | --- | --- | --- |
| (the workouts') | app 1.3.0+ | calendar | chosen days, one time | "Time for Momentum" / the rider's own words | Settings › Goals › Workout reminders |
| `water` | app 1.5.0+ | calendar | from–to, every N minutes; quiet once the day's goal is reached | "Time for a glass of water" · **Add 250 ml** | Water › Reminders |
| `supplements` | app 1.5.0+ | calendar | each supplement's times, days, last day; quiet when taken (4.17.1: also last night's, so quiet hours do not bring it in the morning) | "Time for your vitamins" · **Taken** | each supplement |
| `fast-start` | app 1.5.0+ | calendar | when the eating window closes, on the plan's days; quiet while a fast runs | "The fast starts (16:8)" | Fasting › settings › Reminders |
| `fast-soon` (new) | app 1.5.0+ | — | 30 minutes before that (the evening before when that crosses midnight) | "Last meal: the fast starts at 20:00" | the same |
| `fast-end` | app 1.5.0+ | calendar | once at the running fast's goal; **new:** without a running fast, when the eating window opens on the plan's days (not again on a day whose fast has ended) | "You can eat again (16:8)" · **End the fast** | the same |
| `fast-forgot` (new) | app 1.5.0+ | — | once, 36 hours after a fast started, if it still runs (the page's own "forgotten") | "Is your fast still running?" | the same |
| `fast-timer` (new) | app with `fastTimer` | — | while a fast runs: a quiet notification that counts from its start | "Fasting · 16:8", "Goal at 12:00" · **End the fast** | the same |
| `weigh-in` | app 1.5.0+ | calendar | the weight page's days and time; quiet after today's weigh-in | "Time to weigh in" | Weight |
| `height` | app 1.5.0+ | calendar | every 3 months | "Time to measure the height again" | Height |
| `week` (new) | app 1.5.0+ | — | Sunday 18:00: the week's minutes against the goal | "Your week", "90 of 150 min so far. 60 min to go today." | the same |
| Ride alerts | channel "Alerts" | a notification from the open page | time, distance, heart-rate alerts | the alert | Settings › Sound & alerts |
| Live ride or workout | ongoing, Pause/Resume/End | — (the page keeps the screen on) | while something is live | the activity's numbers | Settings › General › Notifications |
| Backup | a banner in Settings | the same | a backup is due | "Back up now" | — |

New names work with app 1.5.0 and later, as the app keeps any name the page gives it; the buttons, Later, quiet hours and
the timer need the app that says `remindActions` and `fastTimer` in its hello. An older app shows the reminders without
them, and Settings › General › Reminders says that an update brings them.

## One place: Settings › General › Reminders

One sheet (`#/settings?open=reminders`, search "reminders", "quiet hours", "snooze") lists every reminder with what it
does now, and opens each tracker's own settings, where the times are (water's from–to, each supplement, the fasting plan,
the weight page, the workout days). It holds the one that belongs to no tracker (week) and, in the app, **quiet
hours** (from–to; a reminder that falls in them comes when they end, once) and **Later** (off, 10, 30 or 60 minutes:
the button that brings a reminder back; not for what is done meanwhile, below). In Chrome it says what the calendar does and that the app does more.

## Buttons in a reminder (app `remindActions`)

The page gives a reminder up to two buttons (`actions`). One with `hash` opens Momentum at that page, as a tap does
(**End the fast** opens the end sheet, where its time can be changed and Undo is at hand). One with `id` is done in the
background: the app keeps the tap (`{ seq, name, id, at, due, value }`), takes the notification away and tells the page
(event `remind.action`) if it is there; otherwise the page does it at its next start. The page does each one **through
the logs' own stores** (`ctx.health.water.put`, `ctx.health.doses.update`), so sync, Today, the widget and the reminders
follow as after a tap in the page, then tells the app which are done (`remind.done { seqs }`). A tap waits while its log is
not read yet. `water.add` adds the glass at the moment of the tap; `supp.done` marks the doses of the time the reminder
stood for (`due`: its time before quiet hours moved it), so a late tap still marks the right ones, and one taken meanwhile
is left alone.

Bridge: `remind.actions` → `{ items }`; `remind.done { seqs }` → `{ left }`; `remind.prefs { quiet: { from, to } | null,
later, laterLabel }` → the list, which now also has `prefs`; the event `remind.action`. The Later button's word comes from
the page, in its language.

## Done in the app meanwhile (app 1.8.1)

A dose ticked on Today, the day's last glass, a weigh-in, a fast started or ended in Momentum: the notification that asked for
it goes, and a **Later** of it does not come back. The page sends nothing new for that: it sends the reminder again anyway,
with its time quiet until tomorrow, and the app compares (`RemindTimes.settled`). What it last asked for is what counts: the
12:30 dose taken takes the 12:30 notification away, also when the morning's was missed; a glass that does not reach the goal
leaves it. A fast past its goal is not done until it ends. The 3-month height keeps its notification until somebody is
measured (the page sends the moment gone by as a time of that one day). The workouts' reminder has nothing the app could
compare: it stays until it is tapped or wiped away.

## Times

All on the phone's clock (`RemindTimes.kt`, pure java.time, tested on a computer):

- **Midnight**: the fast's heads-up at 23:45 for a fast that starts at 00:15 rings the evening before; quiet hours from
  22:00 to 07:00 go over midnight.
- **The minute quiet hours end**: a dose at 07:00 and one of the night moved to 07:00 are one ring; Taken marks this
  morning's (app 1.8.1).
- **Clock changes**: a time the clocks skip moves on (02:30 on the spring night rings at 03:30); quiet hours that end in
  the skipped hour end right after the jump.
- **Time zone**: a new zone or a new time sets every alarm again (`TIME_SET`, `TIMEZONE_CHANGED`); the reminders keep
  their clock times in the new zone. The one-off moments (a fast's goal, its 36 hours) are moments, not clock times.
- **Late**: Android may hold an alarm back (exact alarms off, the phone lying still); a reminder still rings up to an hour
  late, and what was missed longer ago, with the phone off, is not posted late. A Later that a restart missed still comes
  if it is less than an hour late.

## Not built, and why

- **The evening a streak could end** (`streak`, 4.16 only): it spoke of days in a row, which a rest day broke. Since 4.17.0
  the flame counts weeks with the goal reached and the Sunday reminder says the same. A phone that had it on loses it at the
  next start (`RETIRED` in phone-reminders.js).

- **Meals to log**: the food log has meals but no times for them; a fixed "lunch" reminder would also ring on fasting
  days and when the meal is logged already. Later, with times the rider chooses.
- **A workout planned today**: the plans already go to the calendar day by day (Settings › Goals); a phone reminder per
  planned day needs the plan's days in the app. Later.
- **Measurements due**: the tape measurements have no rhythm of their own yet.
- **An old backup**: the banner in Settings stays; a notification for it would nag.
- **A friend's request or cheer**: needs a push server to reach a closed app. Momentum has none, and that is on purpose.
