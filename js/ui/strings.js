// All English copy of Momentum (UX_SPEC §9, lead decision D10) plus the helpers that render it: t() with
// {placeholders}, `.one` plurals, [optional parts] and **bold** marks, zone wording, insight sentences, explain
// sheets and spoken text. Pure (no DOM), runs in Node. Template syntax: `{name}` placeholder; `[ … ]` optional
// part, dropped when a placeholder inside has no value (null, '', '--', false; `true` keeps it and prints '');
// `**…**` bold (t() strips it, tParts() reports it). params.units === 'imperial' turns literal km → mi,
// km/h → mph, kg → lb (format.js supplies unit words for values). Voice variants live under `<key>.voice`.

import {
  DASH, isNum, fmtDuration, fmtInt, fmtMinutes, fmtSigned, distance, sayDuration, sayDistance,
} from '../core/format.js';

/** Every UI string, keyed as in UX_SPEC §9 (sentence case; CSS uppercases labels). */
export const STRINGS = Object.freeze({
  // §9.1 App, navigation, generic
  'app.name': 'Momentum',
  'app.tagline': 'Keep the wheel turning.',
  'app.promise': 'Live stats for your bike · Goals that keep you going · Your rides stay on this phone.',
  'tab.ride': 'Ride',
  'tab.history': 'History',
  'tab.progress': 'Progress',
  'tab.settings': 'Settings',
  'common.done': 'Done',
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.back': 'Back',
  'common.save': 'Save',
  'common.undo': 'Undo',
  'common.gotIt': 'Got it',
  'common.later': 'Later',
  'common.notNow': 'Not now',
  'common.tryAgain': 'Try again',
  'common.change': 'Change',
  'common.edit': 'Edit',
  'common.on': 'On',
  'common.off': 'Off',
  'common.notSet': 'Not set',
  'common.dash': '--',
  'common.est': 'est.',
  'unit.w': 'W',
  'unit.wkg': 'W/kg',
  'unit.rpm': 'rpm',
  'unit.bpm': 'bpm',
  'unit.km': 'km',
  'unit.mi': 'mi',
  'unit.kmh': 'km/h',
  'unit.mph': 'mph',
  'unit.kcal': 'kcal',
  'unit.kj': 'kJ',
  'unit.kg': 'kg',
  'unit.lb': 'lb',
  'unit.min': 'min',
  'unit.days': '{n} days',
  'unit.days.one': '1 day',
  'unit.weeks': '{n} weeks',
  'unit.weeks.one': '1 week',
  'unit.rides': '{n} rides',
  'unit.rides.one': '1 ride',

  // §9.2 Ride home
  'home.greet.morning': 'Good morning',
  'home.greet.afternoon': 'Good afternoon',
  'home.greet.evening': 'Good evening',
  'home.greet.night': 'Hello',
  'home.greet.withName': '{greeting}, {name}',
  'week.title': 'This week',
  'week.toGo': '{n} min to go',
  'week.perDay': '{n} days left · about {perDay} min a day',
  'week.perDay.one': 'Last day of the week',
  'week.done': 'Goal done — {value} of {goal} min',
  'week.doneSub': '{n} days left this week',
  'week.doneSub.one': 'Last day of the week',
  'week.ringCentre': 'of {goal} min',
  'week.compact': '{value} of {goal} min this week',
  'streak.days': '{n}-day streak',
  'streak.makeIt': 'Ride today to make it {n}',
  'streak.tomorrow': 'Back tomorrow to make it {n}',
  'streak.start': 'Ride today to start a streak',
  'streak.fresh': 'New week, fresh ring.',
  // 1.1: last week's recap and the backup reminder (UX §7.20; copy deck §9.2 recap.*, §9.12 backup.nudge.*)
  'recap.title': 'Last week · {range}',
  'recap.close': "Close last week's recap",
  'recap.goalMet': 'Weekly goal met · {value} of {goal} min',
  'recap.goal': '{value} of {goal} min',
  'recap.totals': '{totals}[ · avg {bpm} bpm]',   // {totals} = hist.week.totals
  'recap.coach.more': '{time} more than the week before. Keep it rolling.',
  'recap.coach.less': '{time} less than the week before. Rest counts too.',
  'recap.coach.same': 'About the same as the week before. Steady does it.',
  'recap.coach.first': 'Your first week with Momentum. Good start.',
  'backup.nudge.title': 'Back up your rides',
  'backup.nudge.body': "They're only stored on this phone. Save a copy in case it's lost or reset.",
  'backup.nudge.oldTitle': 'Time for a backup',
  'backup.nudge.oldBody': "Your last backup was {days} days ago, and you've ridden {n} times since.",
  'backup.nudge.oldBody.one': "Your last backup was {days} days ago, and you've ridden once since.",
  'backup.nudge.go': 'Back up now',
  'today.title': "Today's ride",
  'today.change': 'Change',
  'goal.free': 'Free ride',
  'goal.freeSub': 'Ride as long as you like — the ring shows your week.',
  'goal.time': '{n} minutes',
  'goal.time.one': '1 minute',
  'goal.timeSub': "Pauses don't count.",
  'goal.distance': '{n} km',
  'goal.distanceSub': 'About {m} min at 80 rpm',
  'goal.distanceSubPlain': "Counted from your bike's distance",
  'goal.distanceSubVirtual': 'Counted from your virtual speed (est.)',
  'goal.kcal': '{n} kcal',
  'goal.kcalSub': 'Counted from your estimated power',
  'goal.kcalSubHr': 'Counted from your heart rate',
  'goal.kcalSubBike': "Counted from your bike's calories",
  'goal.zone': '{n} min · Zone {z} {name}',
  'goal.zoneSub': '{descriptor} · {low}–{high} W · {recipe}',
  'goal.zoneSubRange': '{descriptor} · {watts}[ · {recipe}]',   // any zone; {watts} = zoneRange() ("< 110 W" for Z1)
  'goal.chip.free': 'Free ride',
  'goal.chip.zone': 'Zone…',
  'goal.chip.custom': 'Custom…',
  'goal.chip.time': '{n} min',
  'goal.chip.distance': '{n} km',
  'goal.chip.kcal': '{n} kcal',
  'goal.short.time': '{n} min',                  // header / goal bar forms ("30 min", "30 min · Tempo")
  'goal.short.zone': '{n} min · {name}',
  'goalSheet.title': 'Ride goal',
  'goalSheet.titlePaused': 'Change goal',
  'goalSheet.tab.free': 'Free',
  'goalSheet.tab.time': 'Time',
  'goalSheet.tab.distance': 'Distance',
  'goalSheet.tab.kcal': 'Calories',
  'goalSheet.tab.zone': 'Zone',
  'goalSheet.freeText': 'Ride as long as you like. The ring shows your weekly goal.',
  'goalSheet.howLong': 'How long?',
  'goalSheet.noFtp': 'Target zones need your FTP — the power you could hold for about an hour.',
  'goalSheet.noFtpHint': "Not sure? Ride with 20 solid minutes and we'll suggest one.",
  'goalSheet.setFtp': 'Set FTP',
  'goalSheet.noPower': "This bike doesn't give us power, so target zones aren't available.",
  'goalSheet.use': 'Use this goal',
  'goalSheet.zoneSub': '{watts}[ · {recipe}]',   // zone choice card sub (UX §5.1.5)
  'recipe': '{low}–{high} rpm at level {level}',
  'bike.yourBike': 'Your bike',
  'bike.notYet': 'Not connected yet',
  'bike.lastRide': 'Last ride {day}',
  'bike.noRides': 'No rides yet',
  'pill.notConnected': 'Not connected',
  'pill.connecting': 'Connecting…',
  'pill.connected': 'Connected',
  'pill.asleep': 'Asleep',
  'pill.reconnecting': 'Reconnecting',
  'bike.find': 'Find my bike',
  'bike.connect': 'Connect bike',
  'bike.reconnect': 'Reconnect',
  'bike.chooseOther': 'Choose another bike',
  'bike.chooseHint': 'In the list, choose ‘{name}’.',
  'bike.hrStrap': 'HR strap',
  'bike.hrStrapOn': '{bpm} · Strap',
  'bike.demo': 'Demo ride',
  'bike.disconnect': 'Disconnect',
  'bike.tip': 'Tip: pedal a few strokes to wake the console first.',
  'bike.notListed': 'Bike not listed?',
  'bike.releasedIdle': 'Momentum let go of the bike after {min} minutes without use, so another phone or computer can connect.',
  'connect.step.choose': 'Choose ‘{name}’ in the list',
  'connect.step.chooseFirst': 'Choose your bike in the list',
  'connect.step.connecting': 'Connecting…',
  'connect.step.reading': 'Reading what your bike can share',
  'connect.step.reconnecting': 'Reconnecting to ‘{name}’…',
  'connect.ok': 'Connected — start pedalling',
  'err.cancelled': 'No bike selected. Not in the list? Pedal or press M to wake it, then try again.',
  'err.permission': "Chrome can't use Bluetooth. Allow Nearby devices in Android Settings › Apps › Chrome › Permissions, and Bluetooth for this site in Chrome › Settings › Site settings.",
  'err.permissionLegacy': 'Chrome needs Location permission, with Location turned on.',
  'err.permissionFix': 'How to fix',
  'err.btOff': 'Bluetooth is off. Turn it on, then tap Connect bike.',
  'err.gatt': "Couldn't connect. Wake the bike (pedal or press M) and make sure no other phone, computer or app is connected to it — it talks to one at a time. Check that Bluetooth is on, then try again.",
  'err.timeout': "The bike didn't answer. It talks to one device at a time: disconnect it on any other phone, computer or app. Check that Bluetooth is on, wake the bike, then try again.",
  'err.noService': "This device doesn't share ride data Momentum understands. Is it the right bike?",
  'err.diagnostics': 'Diagnostics',
  'ready.title': 'Ready — start pedalling',
  'ready.line': 'Recording starts on its own.',
  'ready.manualTitle': 'Ready when you are',
  'ready.manualLine': 'Tap Start ride to begin.',
  'ready.cooldownTitle': 'Cooling down?',
  'ready.cooldownLine': "This isn't recorded. Tap Start ride to begin a new ride.",
  'ready.noDataTitle': 'Connected, but no ride data yet',
  'ready.noDataLine': 'Pedal a few strokes.',
  'ready.noData30': "Still no data. If you're pedalling, open Diagnostics.",
  'ready.start': 'Start ride',
  'level.row': 'Knob level',
  'level.rowSub': 'Match the knob on your bike',
  'level.rowControl': 'Starting resistance',
  'level.coach': 'Set this to your knob position — it makes the power estimate right.',
  'asleep.title': 'Bike asleep',
  'asleep.line': "Pedal or press M on the console — we'll reconnect on our own.",
  'lost.title': 'Connection lost',
  'lost.line': 'Reconnecting… attempt {n}.',
  'asleep.next': 'Next try in {s} s',
  'asleep.reconnectNow': 'Reconnect now',
  'unsup.title': 'Bluetooth bikes need Chrome on Android',
  'unsup.body': "This browser can't talk to your bike. Open Momentum in Chrome on your Android phone. Your rides and settings stay here either way.",
  'unsup.ios': "iPhone browsers don't support Web Bluetooth.",
  'unsup.httpsTitle': 'This page needs a secure address',
  'unsup.httpsBody': 'Bluetooth only works on https:// pages. Open the https address of Momentum.',
  'unsup.noAdapterTitle': 'No Bluetooth on this computer',
  'unsup.noAdapterBody': 'Turn Bluetooth on, or use Chrome on an Android phone.',
  'unsup.openChrome': 'Open in Chrome',
  'unsup.copy': 'Copy link',
  'unsup.copied': 'Link copied',
  'unsup.demo': 'Try the demo ride',
  'help.title': 'Bike not listed?',
  'help.1': 'Wake the console: pedal or press M. It sleeps after 4 minutes.',
  'help.2': 'Close FitShow, Kinomap, Zwift or MyWhoosh, and disconnect Momentum on any other phone or computer — your bike talks to one device at a time.',
  'help.3': 'Move the phone closer to the bike.',
  'help.4': "Won't connect or still missing? In Android Settings › Bluetooth, if the bike is listed under paired devices, tap the gear next to it and choose Forget (or Unpair) — Momentum doesn't need pairing. Then try again.",
  'help.5': 'Check that Chrome has the Nearby devices permission (Android Settings › Apps › Chrome › Permissions) and that Bluetooth is allowed for this site (Chrome › Settings › Site settings).',
  'help.showAll': 'Show all devices',
  'help.diag': 'Open diagnostics',
  'strap.title': 'Heart-rate strap',
  'strap.body': 'A chest strap is steadier than the hand grips. Wet the strap, put it on, then tap Connect strap.',
  'strap.connect': 'Connect strap',
  'strap.hint': 'Strap not listed? Touch both electrodes to wake it.',
  'strap.connected': '{name} · {bpm} bpm · Connected',
  'strap.disconnect': 'Disconnect',
  'strap.forget': 'Forget',
  'strap.grips': 'Hand grips: your bike reads heart rate only while you hold both grips.',
  // Why the last strap connect failed (strap sheet; permission errors use err.permission / err.permissionLegacy)
  'strap.err.gatt': "Couldn't connect to the strap. Wear it with the electrodes wet, check that Bluetooth is on and that no watch or other app is using it, then try again.",
  'strap.err.timeout': "The strap didn't answer. Wear it with the electrodes wet, check that Bluetooth is on and that no watch or other app is using it, then try again.",
  'strap.err.btOff': 'Bluetooth is off. Turn it on, then tap Connect strap.',
  'strap.err.noService': "That device isn't a heart-rate strap. Tap Connect strap and choose your strap.",

  // §9.3 Live ride
  'rhead.left': '{time} left',
  'rhead.toGoKm': '{value} km to go',
  'rhead.toGoKcal': '{value} kcal to go',
  'rhead.withGoal': '{left} · {goal}',
  'rhead.free': 'Free ride · {value} of {goal} min this week',
  'rhead.demoPrefix': 'Demo ·',
  'rhead.withDemo': 'Demo · {sub}',
  'rhead.paused': 'Paused · {left}',
  'rhead.pausedFree': 'Paused',
  'rhead.over': '+{amount} · {goal} done',
  'rhead.landSub': '{pct}% · {left}',
  'rhead.landWeek': '{pct}% · week',
  'rhead.landDone': '+{amount} · done',
  'chip.bike': 'Bike: {status}',
  'chip.hr': 'Heart rate: {status}',
  'chip.more': 'Ride menu',
  'chip.lock': 'Screen locked — hold to unlock',
  'banner.short': 'Paused · pedal to carry on',
  'banner.noData': 'No data from the bike — pedal or press M to wake it.',
  'rc.lap': 'Lap',
  'rc.pause': 'Pause',
  'rc.resume': 'Resume',
  'hero.power': 'Power',
  'hero.hr': 'Heart rate',
  'hero.cadence': 'Cadence',
  'hero.speed': 'Speed',
  'hero.time': 'Time',
  'hero.distance': 'Distance',
  'hero.ctxPower': 'avg {avg} · {pct}% FTP',
  'hero.ctxPowerNoFtp': 'avg {avg}',
  'hero.ctxHr': 'avg {avg} · {pct}% max',
  'hero.ctxOther': 'avg {avg}',
  'hero.paused': 'Paused',
  'tile.cadence': 'Cadence',
  'tile.level': 'Level',
  'tile.resistance': 'Resistance',
  'tile.bpm': 'BPM',
  'tile.km': 'KM',
  'tile.mi': 'MI',
  'tile.kcal': 'KCAL',
  'tile.speed': 'Speed',
  'tile.avgPower': 'Avg power',
  'tile.time': 'Time',
  'tile.avgSpeed': 'Avg speed',
  'tile.avgBpm': 'Avg BPM',
  'tile.avg': 'avg {n}',
  'tile.hrMeasuring': 'Measuring…',
  'tile.hrGrips': 'Hold the grips',
  'tile.hrGripsNone': 'No reading from the grips — try a strap',
  'tile.hrStrap': 'Reconnecting strap…',
  'tile.hrNone': 'No heart rate',
  'tile.hrMax': '{n}% max',
  'tile.kj': '{n} kJ',
  'zone.full': 'Zone {n} · {name} — {descriptor}',
  'zone.short': 'Z{n} {name}',
  'zone.watts': '{low}–{high} W',
  'zone.wattsTop': '≥ {low} W',
  'zone.wattsBottom': '< {limit} W',
  'zone.bpm': '{low}–{high} bpm',
  'zone.bpmTop': '≥ {low} bpm',
  'zone.bpmBottom': '< {limit} bpm',
  // Zone names and plain labels (UX §2.2; same words as metrics POWER_ZONES / HR_ZONES)
  'zone.power.1.name': 'Recovery',
  'zone.power.1.desc': 'very easy',
  'zone.power.2.name': 'Endurance',
  'zone.power.2.desc': 'all-day pace',
  'zone.power.3.name': 'Tempo',
  'zone.power.3.desc': 'comfortably hard',
  'zone.power.4.name': 'Threshold',
  'zone.power.4.desc': 'hard, steady breathing',
  'zone.power.5.name': 'VO2 max',
  'zone.power.5.desc': 'very hard, minutes only',
  'zone.power.6.name': 'Anaerobic',
  'zone.power.6.desc': 'brief, hard bursts',
  'zone.power.7.name': 'Sprint',
  'zone.power.7.desc': 'all-out, seconds only',
  'zone.hr.1.name': 'Very light',
  'zone.hr.1.desc': 'easy, relaxed',
  'zone.hr.2.name': 'Light',
  'zone.hr.2.desc': 'easy, you can chat',
  'zone.hr.3.name': 'Moderate',
  'zone.hr.3.desc': 'steady, short sentences',
  'zone.hr.4.name': 'Hard',
  'zone.hr.4.desc': 'hard, only a few words',
  'zone.hr.5.name': 'Maximum',
  'zone.hr.5.desc': 'all-out',
  'target.in': 'On target · {time}',
  'target.above': 'Ease off · {n} W over',
  'target.below': 'Push · {n} W to go',
  'target.level': 'target {n}',
  'target.turn': 'turn to {n}',
  'page.main': 'Main',
  'page.numbers': 'All numbers',
  'page.graph': 'Graph',
  'page.laps': 'Laps',
  'swipeHint': 'Swipe for all numbers →',
  'nums.now': 'Right now',
  'nums.ride': 'This ride',
  'nums.laps': 'Laps',
  'nums.nowMeta': '{time} · Lap {n}',
  'nums.rideMeta': 'Elapsed {time} incl. pauses',
  'nums.lapsAuto': 'Auto lap every {every}',
  'nums.lapsManual': 'Tap Lap to split your ride',
  'nums.after': 'after {time}',
  'nums.zonePower': 'Power zone',
  'nums.zoneHr': 'Heart-rate zone',
  'nums.thisLap': 'This lap',
  'nums.lastLap': 'Last lap',
  'nums.kcalFrom.power': 'from power',
  'nums.kcalFrom.hr': 'from heart rate',
  'nums.kcalFrom.bike': 'from bike',
  // label.<metric key>: All-numbers labels; the key is the §6 data-metric
  'label.power': 'Power 3 s',
  'label.power30s': 'Power 30 s',
  'label.wkg': 'W/kg',
  'label.pctFtp': '% of FTP',
  'label.cadence': 'Cadence',
  'label.speed': 'Speed',
  'label.heartRate': 'Heart rate',
  'label.hrPctMax': '% of max HR',
  'label.level': 'Knob level',
  'label.levelControl': 'Resistance',
  'label.movingTime': 'Moving time',
  'label.elapsed': 'Elapsed',
  'label.paused': 'Paused',
  'label.distance': 'Distance',
  'label.avgSpeed': 'Avg speed',
  'label.maxSpeed': 'Max speed',
  'label.avgPower': 'Avg power',
  'label.maxPower': 'Max power',
  'label.np': 'Weighted · NP',
  'label.if': 'Intensity · IF',
  'label.tss': 'Training load · TSS',
  'label.vi': 'Variability · VI',
  'label.kj': 'Work',
  'label.kcal': 'Calories',
  'label.avgCadence': 'Avg cadence',
  'label.maxCadence': 'Max cadence',
  'label.revolutions': 'Revolutions',
  'label.avgHr': 'Avg heart rate',
  'label.maxHr': 'Max heart rate',
  'label.avgLevel': 'Avg level',
  'label.maxLevel': 'Max level',
  'label.ef': 'Efficiency · EF',
  'label.decoupling': 'Heart-rate drift · Pw:HR',
  'label.best60': 'Best 1 min',
  'label.best300': 'Best 5 min',
  'label.best1200': 'Best 20 min',
  'label.onTarget': 'On target',
  'label.timeInZones': 'Time in zones',
  'nums.zoneLine': '{label} — Zone {n} · {name} — {descriptor}',
  'graph.whole': 'Whole ride',
  'graph.last10': 'Last 10 min',
  'graph.lane.hr': 'Heart rate',
  'graph.lane.cadence': 'Cadence',
  'graph.lane.level': 'Level',
  'graph.empty': 'The graph fills in as you ride.',
  'graph.zones': 'Time in zones',
  'graph.zonesPower': 'Power',
  'graph.zonesHr': 'Heart rate',
  'laps.card': 'Lap {n}',
  'laps.started': 'started at {time}',
  'laps.autoNote': 'Auto lap: every {every} · change in Settings',
  'laps.manualNote': 'Tap Lap to split your ride.',
  'laps.col': '# · Time · km · W · rpm · bpm',
  'lock.toast': 'Locked — hold the lock for 1 second',
  'lock.dialogTitle': 'Unlock the screen?',
  'lock.unlock': 'Unlock',
  'lock.keep': 'Keep locked',
  'menu.title': 'Ride',
  'menu.lock': 'Lock screen',
  'menu.goal': 'Change goal',
  'menu.strap': 'Heart-rate strap',
  'menu.sounds': 'Sounds',
  'menu.voice': 'Spoken updates',
  'menu.fullscreen': 'Full screen',
  // 1.5 Floating numbers (experimental; UX §5.2.9, §7.33, ARCHITECTURE §10 D29): the ride menu's row and its two
  // toasts (§9.3); the window itself reuses the hero, tile and unit words
  'float.menu': 'Floating numbers (experimental)',
  'float.sub': 'Your numbers in a small window over a video',
  'float.stop': 'Stop floating numbers',
  'float.na': "This browser can't show a floating window.",
  'float.on': 'Floating numbers on. Switch to your video — they stay on top.',
  'float.failed': "The floating window didn't open. Try again — your ride is safe.",
  'menu.diag': 'Help & diagnostics',
  'menu.discard': 'Discard ride',
  'conn.status': 'Status',
  'conn.connected': 'Connected',
  'conn.reconnecting': 'Reconnecting (attempt {n})',
  'conn.lastData': 'Last data',
  'conn.lastDataValue': '{s} s ago',
  'conn.battery': 'Battery',
  'conn.batteryValue': '{n} %',
  'conn.power': 'Power',
  'conn.powerEst': 'estimated from cadence × knob level',
  'conn.powerBike': 'from the bike',
  'demo.title': 'Demo bike',
  'demo.cadence': 'Cadence',
  'demo.grips': 'Hold the grips',
  'demo.stop': 'Stop pedalling',
  'demo.drop': 'Drop the connection',
  'demo.leave': 'Leave demo',
  'knob.title': 'Knob level',
  'knob.titleControl': 'Resistance',
  'knob.now': 'now {n}',
  'knob.lead': 'Turn the knob on your bike, then tap the same number.',
  'knob.note': "Your bike doesn't measure power. Momentum estimates it from your cadence and this level — great for comparing your own rides.",
  'knob.set': 'Level {n}',
  'knob.noChange': "The bike didn't change resistance.",
  'back.title': 'Ride in progress',
  'back.body': 'Pause first, then hold Finish to end it.',
  'back.keep': 'Keep riding',
  'back.pause': 'Pause ride',
  'back.pausedToast': 'Your ride is paused. Hold Finish to end it.',
  'explain.makeBig': 'Make this the big number',
  'explain.how': "How it's worked out",

  // §9.4 Paused, finish, resume, discard
  'pause.auto.title': 'Auto-paused',
  'pause.auto.line': 'Start pedalling to resume',
  'pause.manual.title': 'Paused',
  'pause.manual.line': "Tap Resume when you're ready",
  'pause.lost.title': 'Bike disconnected',
  'pause.lost.line': 'Reconnecting… attempt {n} · next try in {s} s',
  'pause.asleep.title': 'Bike asleep',
  'pause.asleep.line': "Pedal or press M on the console — we'll reconnect on our own.",
  'pause.failing.title': "Still can't reach the bike",
  'pause.failing.line': 'Check that Bluetooth is on. Pedal or press M to wake the bike, then tap Reconnect.',
  'pause.noDevice.title': 'Connect your bike to continue',
  'pause.noDevice.line': 'Pedal or press M to wake it, then tap Connect bike.',
  'pause.btOff.title': 'Bluetooth is off',
  'pause.btOff.line': "Turn Bluetooth on — we'll reconnect on our own.",
  'pause.auto.noData': 'No data from the bike — pedal or press M to wake it.',
  'pause.safe': 'Your ride is safe — {time} recorded.',
  'pause.timerCaption': 'Paused',
  'pause.sofar.time': 'Time',
  'pause.sofar.distance': 'Distance',
  'pause.sofar.kcal': 'Calories',
  'pause.sofar.avgPower': 'Avg power',
  'pause.sofar.avgCadence': 'Avg cadence',
  'pause.sofar.avgHr': 'Avg HR',
  'pause.sofar.avgLevel': 'Avg level',
  'pause.sofar.onTarget': 'On target',
  'pause.sofar.toGo': 'To go',
  'pause.sofar.avgSpeed': 'Avg speed',
  'pause.goalbar': '{goal} · {value} / {target}',
  'pause.level': 'Knob level',
  'pause.nudge': "You're pedalling — tap Resume to record.",
  'pause.still': 'Still riding?',
  'pause.keep': 'Keep paused',
  'pause.finishSave': 'Finish and save',
  'pause.hint': 'Your bike sleeps after 4 minutes without pedalling — pedal or press M to wake it.',
  'pause.resume': 'Resume',
  'pause.reconnect': 'Reconnect now',
  'pause.connect': 'Connect bike',
  'hold.label': 'Hold to finish',
  'hold.holding': 'Keep holding to finish…',
  'hold.early': 'Hold a little longer to finish',
  'hold.saving': 'Saving…',
  'hold.reduced': 'Hold · {pct} %',
  'finish.title': 'Finish this ride?',
  'finish.body': '{time} · {distance} will be saved. Tip: press and hold to finish straight away.',
  'finish.keep': 'Keep riding',
  'finish.save': 'Finish and save',
  'short.title': 'That was a short one ({time}). Save it anyway?',
  'short.discard': 'Discard',
  'short.save': 'Save',
  'saveErr.title': "We couldn't save this ride",
  'saveErr.body': "Your phone's storage is full. Free some space, then try again. The ride is safe until then.",
  'saveErr.export': 'Export as file',
  'saveErr.retry': 'Try again',
  'saveErr.bodyUnsafe': "It isn't saved on this phone yet. Export it as a file now so you don't lose it, then free some space and try again.",
  'snapshot.quota': "Your phone's storage is full, so this ride isn't protected if the app closes. Free some space.",
  'snapshot.failed': "This ride can't be stored on the phone right now, so it isn't protected if the app closes.",
  'resume.link': 'Ended too soon? **Resume ride** · {countdown}',
  'resume.toast': "Ride resumed — tap Resume when you're ready.",
  'discard.title': 'Discard this ride?',
  'discard.body': '{time} of riding will be deleted.',
  'discard.keep': 'Keep ride',
  'discard.ok': 'Discard',
  'discard.toast': 'Ride discarded',
  'autoFinish.banner': 'Saved after 60 minutes paused.',
  'autoFinish.short': 'Short ride discarded after 60 minutes paused.',
  'persist.toast': 'Rides are stored on this phone. Back them up in Settings.',
  'persist.denied': 'Chrome decides this. Install Momentum, then tap Protect again. Until then, back up your rides.',
  'persist.deniedInstalled': "Chrome decides this and hasn't allowed it yet. Back up your rides now and then.",

  // §9.5 Cues and toasts — toast text under the key ('' = no toast), voice text under `<key>.voice`
  'cue.start': 'Ride started',
  'cue.start.voice': 'Ride started.',
  'cue.pause': '',
  'cue.pause.voice': 'Paused.',
  'cue.resume': '',
  'cue.resume.voice': 'Resumed.',
  'cue.lap': 'Lap {n}[ · {time}][ · {watts} W[ ({delta})]][ · {rpm} rpm][ · {bpm} bpm]',
  'cue.lap.voice': 'Lap {n}.[ {minutes}.][ About {watts} watts.]',
  'cue.half': 'Halfway — {left} to go',
  'cue.half.voice': 'Halfway. {left} to go.',
  'cue.lastTime': '5 minutes left. Finish strong.',
  'cue.lastTime.voice': '5 minutes left. Finish strong.',
  'cue.lastKm': '{n} km to go.',
  'cue.lastKm.voice': '{distance} to go.',          // spoken unit word: "1 kilometre to go." / "1 mile to go."
  'cue.lastKcal': '{n} kcal to go.',
  'cue.lastKcal.voice': '{n} kcal to go.',
  'cue.goal': "Goal complete! Keep going or stop when you're ready.",
  'cue.goal.voice': 'Goal complete. {goal} done.',
  'cue.week': "That's your weekly goal — {goal} minutes!",
  'cue.week.voice': "That's your weekly goal. {goal} minutes.",
  'cue.above': 'Ease off — aim for {low}–{high} W',
  'cue.above.voice': 'Ease off a little.',
  'cue.below': 'Push — aim for {low}–{high} W',
  'cue.below.voice': 'Push a little.',
  'cue.pr': 'New {window} best — {watts} W[ est.{est}]',
  'cue.pr.voice': 'New {window} best. About {watts} watts.',
  'cue.window.5': '5-s',
  'cue.window.5.voice': '5-second',
  'cue.window.60': '1-min',
  'cue.window.60.voice': '1-minute',
  'cue.window.300': '5-min',
  'cue.window.300.voice': '5-minute',
  'cue.window.1200': '20-min',
  'cue.window.1200.voice': '20-minute',
  'cue.window.3600': '60-min',
  'cue.window.3600.voice': '60-minute',
  'cue.bikeLost': '',
  'cue.bikeLost.voice': 'Bike disconnected. Reconnecting.',
  'cue.bikeBack': 'Bike reconnected',
  'cue.bikeBack.voice': 'Bike reconnected.',
  'cue.strapLost': 'Heart-rate strap lost — reconnecting',
  'cue.strapLost.voice': 'Heart-rate strap lost.',
  'cue.strapBack': 'Heart-rate strap back',
  'cue.periodic': '',
  'cue.periodic.voice': '[{minutes}.][ {distance}.][ About {watts} watts.][ Heart rate {bpm}.]',
  'cue.saved': '',
  'cue.saved.voice': 'Ride saved.[ {minutes}.]',
  'toast.gap': 'No data for {gap} while the screen was off.',
  'toast.wake': 'Screen may turn off. Increase the screen timeout in Android settings.',
  'toast.level': 'Level {n}',
  'toast.connected': 'Connected — start pedalling',
  'toast.connected.voice': 'Bike connected.',

  // §9.6 Metric explanations — explain.<key>.title / .text / .how (variants: see explain())
  'explain.power.title': 'Power · watts',
  'explain.power.text': "How hard you're pushing the pedals right now, averaged over 3 seconds. More watts means more work.",
  'explain.power.how': "Your bike can't measure power. Momentum estimates it from your cadence and the knob level you set, using a model for this kind of bike, then applies your calibration ({cal} %). Great for comparing your own rides — not comparable with a power meter.",
  'explain.power.howBike': 'Reported by your bike.',
  'explain.power30s.title': 'Power, 30-second average',
  'explain.power30s.text': 'Your power smoothed over the last 30 seconds — steadier than the big number.',
  'explain.power30s.how': 'Average of the last 30 seconds of power.',
  'explain.avgPower.title': 'Average power',
  'explain.avgPower.text': 'Your average power since the start. Moments of coasting count as zero.',
  'explain.avgPower.how': 'Total work divided by recorded time, so short stops count as 0 W.',
  'explain.maxPower.title': 'Max power',
  'explain.maxPower.text': 'Your highest one-second power in this ride.',
  'explain.maxPower.how': 'Highest single reading.',
  'explain.np.title': 'Weighted power · NP',
  'explain.np.text': 'Surges cost more than steady riding. This is the steady power that would have felt the same as your ride.',
  'explain.np.how': '30-second rolling power, raised to the 4th power, averaged, then the 4th root. Needs 30 seconds of riding.',
  'explain.if.title': 'Intensity · IF',
  'explain.if.text': 'How hard the ride was compared with your FTP. 0.75 is an endurance ride, 0.85 tempo, 1.00 an all-out hour.',
  'explain.if.how': 'Weighted power ÷ FTP ({ftp} W).',
  'explain.tss.title': 'Training load · TSS',
  'explain.tss.text': 'How much training this ride gave you, from its length and intensity. One all-out hour is 100.',
  'explain.tss.how': '100 × hours × intensity². Without an FTP we use your "How did it feel?" answer instead.',
  'explain.vi.title': 'Variability · VI',
  'explain.vi.text': 'How even your effort was. 1.00 is perfectly steady; above 1.10 means lots of surges.',
  'explain.vi.how': 'Weighted power ÷ average power.',
  'explain.kj.title': 'Work · kJ',
  'explain.kj.text': 'The energy your legs put into the pedals. On a bike, kilojoules of work are close to the calories you burn.',
  'explain.kj.how': 'Sum of power × time, in kilojoules.',
  'explain.wkg.title': 'Watts per kg',
  'explain.wkg.text': 'Power divided by your weight — fair when comparing riders or yourself at a different weight.',
  'explain.wkg.how': 'Power ÷ your weight ({weight}).',
  'explain.pctFtp.title': '% of FTP',
  'explain.pctFtp.text': "Today's effort as a share of the power you could hold for about an hour.",
  'explain.pctFtp.how': 'Power ÷ FTP ({ftp} W).',
  'explain.ftp.title': 'FTP · functional threshold power',
  'explain.ftp.text': 'The highest power you could hold for about an hour. It sets your power zones and training load.',
  'explain.ftp.how': 'Set by you, or suggested as 95 % of your best 20 minutes. We never change it without asking.',
  'explain.ftp.howProvisional': 'Until you set one, Momentum uses a starting guess of 2 W/kg × your weight.',
  'explain.powerZone.title': 'Power zone',
  'explain.powerZone.text': 'Seven effort bands from Recovery to Sprint, based on your FTP.[ Right now: Zone {n} · {name} — {descriptor}.]',
  'explain.powerZone.how': 'Uses your 3-second power. Z1 under 55 % of FTP · Z2 55–75 % · Z3 75–90 % · Z4 90–105 % · Z5 105–120 % · Z6 120–150 % · Z7 above 150 %.',
  'explain.timeInZones.title': 'Time in zones',
  'explain.timeInZones.text': 'How long you spent in each effort band during this ride.',
  'explain.timeInZones.how': "Every second of riding counts in the zone of that second's power (or heart rate).",
  'explain.bestEfforts.title': 'Best efforts',
  'explain.bestEfforts.text': 'Your highest average power over 5 seconds, 1, 5, 20 and 60 minutes. A PR beats every earlier ride.',
  'explain.bestEfforts.how': 'The best stretch of each length anywhere in the ride.',
  'explain.powerCurve.title': 'Power curve',
  'explain.powerCurve.text': 'Your best average power for every duration, from a few seconds to the whole ride. Higher is stronger.',
  'explain.powerCurve.how': 'The best effort of each length, drawn on a time scale that stretches short efforts.',
  'explain.cadence.title': 'Cadence · rpm',
  'explain.cadence.text': 'Pedal turns per minute. 80–95 rpm suits most riders.',
  'explain.cadence.how': "Measured by your bike's pedal sensor — the one number your bike truly measures.",
  'explain.avgCadence.title': 'Average cadence',
  'explain.avgCadence.text': 'Your average pedalling speed, not counting stops.',
  'explain.avgCadence.how': 'Average of every second with cadence above zero.',
  'explain.maxCadence.title': 'Max cadence',
  'explain.maxCadence.text': 'Your fastest pedalling in this ride.',
  'explain.maxCadence.how': 'Highest single reading.',
  'explain.revolutions.title': 'Revolutions',
  'explain.revolutions.text': 'How many times the pedals went round.',
  'explain.revolutions.how': 'Cadence added up over time.',
  'explain.level.title': 'Knob level',
  'explain.level.titleControl': 'Resistance',
  'explain.level.text': "The resistance you set with the knob on your bike: 1 is lightest, {n} is hardest. Your bike can't report it, so tell Momentum when you turn the knob — it's used to estimate your power.",
  'explain.level.textControl': 'The resistance Momentum sets on your bike.',
  'explain.level.how': 'Tap − or +, or tap the number to pick a level.',
  'explain.speed.title': 'Speed',
  'explain.speed.text': "Exercise bikes don't move. This is the speed your bike's console shows, worked out from your cadence.",
  'explain.speed.textVirtual': "The speed you'd ride on a flat road at this power, for your weight.",
  'explain.speed.how': 'Road physics with your weight and a typical road position.',
  'explain.avgSpeed.title': 'Average / max speed',
  'explain.avgSpeed.text': "Your average speed while pedalling (pauses don't count) and your fastest moment.",
  'explain.avgSpeed.how': 'Distance ÷ moving time; highest single reading.',
  'explain.maxSpeed.title': 'Average / max speed',
  'explain.maxSpeed.text': "Your average speed while pedalling (pauses don't count) and your fastest moment.",
  'explain.maxSpeed.how': 'Distance ÷ moving time; highest single reading.',
  'explain.avgLevel.title': 'Average / max knob level',
  'explain.avgLevel.text': 'The knob level you rode at on average (weighted by time) and the highest one you used.',
  'explain.avgLevel.how': 'From the levels you set during the ride.',
  'explain.maxLevel.title': 'Average / max knob level',
  'explain.maxLevel.text': 'The knob level you rode at on average (weighted by time) and the highest one you used.',
  'explain.maxLevel.how': 'From the levels you set during the ride.',
  'explain.distance.title': 'Distance',
  'explain.distance.text': "How far you'd have gone at that speed.",
  'explain.distance.how': 'Speed added up over moving time.',
  'explain.heartRate.title': 'Heart rate · bpm',
  'explain.heartRate.text': 'Beats per minute, from the hand grips (only while you hold them) or a chest strap.',
  'explain.heartRate.how': 'Hold both grips with relaxed hands for a reading. A strap is steadier and works hands-free.',
  'explain.hrZone.title': 'Heart-rate zone',
  'explain.hrZone.text': 'Five bands from Very light to Maximum.[ Right now: Zone {n} · {name} — {descriptor}.]',
  'explain.hrZone.how': 'Based on your max heart rate ({maxHr} bpm, {from}): Z1 under 60 % · Z2 60–70 % · Z3 70–80 % · Z4 80–90 % · Z5 above 90 %.',
  'explain.hrZone.howHrr': 'Based on your heart-rate reserve: max {maxHr} bpm ({from}) minus resting {restHr} bpm. Each zone starts at your resting heart rate plus a share of that reserve: Z2 60 % · Z3 70 % · Z4 80 % · Z5 90 %.',
  'explain.hrPctMax.title': '% of max heart rate',
  'explain.hrPctMax.text': 'Your heart rate as a share of your maximum.',
  'explain.hrPctMax.how': 'Heart rate ÷ max heart rate ({maxHr} bpm).',
  'explain.avgHr.title': 'Average / max heart rate',
  'explain.avgHr.text': 'Your average and highest heart rate, not counting moments without a reading.',
  'explain.avgHr.how': '',
  'explain.maxHr.title': 'Average / max heart rate',
  'explain.maxHr.text': 'Your average and highest heart rate, not counting moments without a reading.',
  'explain.maxHr.how': '',
  'explain.ef.title': 'Efficiency · EF',
  'explain.ef.text': 'Weighted power ÷ average heart rate. It rises as your aerobic fitness improves — compare similar rides.',
  'explain.ef.how': 'Needs a steady heart-rate reading for most of the ride.',
  'explain.decoupling.title': 'Heart-rate drift · Pw:HR',
  'explain.decoupling.text': 'How much your heart rate crept up compared with your power in the second half. Under 5 % means solid endurance.',
  'explain.decoupling.how': 'Compares power ÷ heart rate in the two halves of the ride. Needs 20 minutes with heart rate.',
  'explain.kcal.title': 'Calories · kcal',
  'explain.kcal.text': 'The energy your body used. Every calorie number is an estimate.',
  // 22 %, not the UX draft's 24 %: lead decision D6 sets gross efficiency 0.22.
  'explain.kcal.how': "From power (default): work in kJ ≈ calories, assuming your body is about 22 % efficient. From heart rate: the Keytel formula with your age, weight and sex. From the bike: your console's own figure.",
  'explain.movingTime.title': 'Moving time',
  'explain.movingTime.text': "Time you were pedalling. Pauses don't count.",
  'explain.movingTime.how': '',
  'explain.elapsed.title': 'Elapsed time',
  'explain.elapsed.text': 'Time since the ride started, pauses included.',
  'explain.elapsed.how': '',
  'explain.paused.title': 'Paused time',
  'explain.paused.text': 'Time the ride was paused.',
  'explain.paused.how': 'Time the ride was paused, automatically or by you: elapsed time minus recorded time.',
  'explain.onTarget.title': 'On target',
  'explain.onTarget.text': 'Time your power was inside {zoneShort} ({low}–{high} W).[ Recipe for your bike: {recipe}.]',
  'explain.onTarget.how': 'Counts every second with 3-second power inside the band.',
  'explain.goal.title': 'Ride goal',
  'explain.goal.text': 'Your goal for this ride: {goal}. The ring fills as you go; the ride never stops on its own.',
  'explain.goal.how': '',
  'explain.weeklyGoal.title': 'Weekly goal',
  'explain.weeklyGoal.text': 'Minutes of riding this week, Monday to Sunday. 150 minutes is the WHO recommendation for moderate activity.',
  'explain.weeklyGoal.how': "Demo rides don't count.",
  'explain.streak.title': 'Streaks',
  'explain.streak.text': 'Ride streak: days in a row with at least 10 minutes of riding. Goal streak: weeks in a row you reached your weekly goal.',
  'explain.streak.how': 'Today still counts until midnight.',
  'explain.fitness.title': 'Fitness · CTL',
  'explain.fitness.text': 'Your training load averaged over the last six weeks. It rises slowly as you train regularly.',
  'explain.fitness.how': 'Exponential average of daily training load over 42 days.',
  'explain.fatigue.title': 'Fatigue · ATL',
  'explain.fatigue.text': 'Your training load averaged over the last week. It jumps after hard days and drops with rest.',
  'explain.fatigue.how': 'Exponential average over 7 days.',
  'explain.form.title': 'Form · TSB',
  'explain.form.text': "Fitness minus fatigue, as of yesterday. Positive means fresh; slightly negative means you're building; very negative means time to rest.",
  'explain.form.how': "Yesterday's fitness − yesterday's fatigue.",
  'explain.records.title': 'Records',
  'explain.records.text': "Your best numbers ever (or this year, or the last 90 days). Demo rides don't count.",
  'explain.records.how': 'Estimated-power records only compare with your own rides on this bike.',
  'explain.rpe.title': 'How did it feel?',
  'explain.rpe.text': 'Your own rating of the effort, from Easy to All out.',
  'explain.rpe.how': "Used for training load when there's no FTP.",

  // §9.7 Summary, celebrations, insights
  'sum.saved': 'Ride saved',
  'sum.share': 'Share',
  'sum.export.tcx': 'Export TCX (Strava, Garmin)',
  'sum.export.csv': 'Export CSV',
  'sum.export.copy': 'Copy summary text',
  'sum.export.copied': 'Summary copied',
  // 1.4 Ride picture (UX §7.32, ARCHITECTURE §10 D28): the row of the share sheet and the ⋯ menu, the download, and
  // the lines drawn on the picture (its numbers reuse label.*, unit.* and common.est; its footer app.name, app.tagline)
  'picture.share': 'Share picture',
  'picture.saved': 'Picture saved to Downloads.',
  'picture.file': 'momentum-ride-{date}.png',
  'picture.when': '{day} · {time}',
  'picture.highlight': '{over} · {title}[ {est}]',
  'picture.demo': 'Demo ride',
  'picture.zone': '{zone} · {pct} %',
  'cel.pr.over': 'New personal best',
  'cel.pr.title': '{record} · {value}',
  'cel.pr.sub': '+{delta} on your best',
  'cel.goal.over': 'Goal complete',
  'cel.goal.sub': '+{amount} over',
  'cel.goal.subZone': '{time} on target',
  'cel.week.over': 'Weekly goal',
  'cel.week.title': '{value} of {goal} minutes',
  'cel.week.sub': 'Done with {n} days to spare',
  'cel.week.sub.one': 'Done with 1 day to spare',
  'cel.week.subLast': 'Done on the last day of the week',
  'cel.streak.over': 'Streak',
  'cel.streak.days': '{n} days in a row',
  'cel.streak.weeks': '{n} weeks in a row',
  'cel.streak.sub': 'Best: {best}',
  'cel.demo.title': 'Demo ride.',
  'cel.demo.line': "Demo rides aren't counted in your progress.",
  // record names, keyed like metrics PR_KEYS / achievement keys
  'record.power5': '5-s power',
  'record.power60': '1-min power',
  'record.power300': '5-min power',
  'record.power1200': '20-min power',
  'record.power3600': '60-min power',
  'record.longestRide': 'Longest ride',
  'record.farthestRide': 'Farthest ride',
  'ach.goal': 'Goal complete',
  'ach.week': 'This week',
  'ach.streak': 'Streak',
  'ach.delta.best': '+{delta} on your best',
  'ach.delta.zone': '{time} in Zone {z}',
  'ach.delta.over': '+{amount} over',
  'ach.week.value': '{value} of {goal} min',
  'ach.week.delta': 'Weekly goal done',
  'sum.big3.time': 'Time',
  'sum.big3.kcal': 'kcal',
  'sum.big3.avgPower': 'Avg W',
  'sum.big3.avgHr': 'Avg bpm',
  'bests.title': 'Best efforts',
  'bests.col': 'Time · W · W/kg · Rank · vs best',
  'bests.window.5': '5 s',
  'bests.window.60': '1 min',
  'bests.window.300': '5 min',
  'bests.window.1200': '20 min',
  'bests.window.3600': '60 min',
  'bests.rank.1': 'PR',
  'bests.rank.2': '2nd',
  'bests.rank.3': '3rd',
  'bests.vsBest': '{signed} W',
  'sum.laps.col': '# · Time · km · Avg W · NP · rpm · bpm · Δ W',
  'rename.title': 'Ride name',
  'rename.placeholder': 'Evening ride',
  'rideName.morning': 'Morning ride',
  'rideName.lunch': 'Lunch ride',
  'rideName.afternoon': 'Afternoon ride',
  'rideName.evening': 'Evening ride',
  'rideName.night': 'Night ride',
  'rideName.zone': '{zoneName} ride',
  'rpe.title': 'How did it feel?',
  'rpe.2': 'Easy',
  'rpe.4': 'Moderate',
  'rpe.6': 'Hard',
  'rpe.8': 'Very hard',
  'rpe.10': 'All out',
  'ftp.suggest.ride': 'Your best 20 minutes today: {best} W. That suggests an FTP of {ftp} W (now {current} W).',
  'ftp.suggest.progress': 'Your best 20 minutes ({best} W, {date}) suggests an FTP of {ftp} W. Now: {current} W.',
  'ftp.suggest.none': "You haven't set an FTP. Your rides suggest {ftp} W.",
  'ftp.suggest.provisional': "Your FTP is a starting guess — here's one from your riding.",   // D1
  'ftp.provisional': 'provisional',                                                            // D1 tag
  'ftp.use': 'Use {ftp} W',
  'ftp.applied': 'FTP updated',
  'ftp.applyEarlier': 'Apply to earlier rides',
  'nudge.profile': 'Add your weight and age so calories and heart zones fit you.',
  'nudge.add': 'Add',
  // summary / detail card titles (UX §5.4.2)
  'sum.card.power': 'Power',
  'sum.card.chart': 'Power · heart rate · cadence',
  'sum.card.zones': 'Zones',
  'sum.card.hr': 'Heart rate',
  'sum.card.cadence': 'Cadence, speed & level',
  'sum.card.bests': 'Best efforts',
  'sum.card.laps': 'Laps',
  'sum.card.curve': 'Power curve',
  'sum.card.notes': 'Notes',
  'sum.card.about': 'About this data',
  'sum.noPower': "This bike doesn't give us power, so these numbers aren't available.",
  'sum.noFtp': 'Set your FTP to see effort zones.',
  'sum.setFtp': 'Set FTP',
  'sum.loadRpe': 'from your effort rating',
  'sum.elapsedCaption': 'Elapsed {elapsed} · paused {paused}',
  'dq.powerEst': 'Power estimated from your cadence × knob level · calibration {cal} %',
  'dq.powerBike': 'Power from the bike',
  'dq.hrGrips': 'From the grips — {pct} % of the ride had a reading',
  'dq.hrStrap': 'From your strap',
  'dq.speedBike': 'Speed and distance from your bike (worked out from cadence)',
  'dq.speedCadence': 'Speed and distance worked out from your cadence, like your console',   // D2 'cadence'
  'dq.speedVirtual': 'Speed and distance estimated from power',
  'dq.kcal': 'Calories {from}',
  'dq.profile': 'FTP {ftp} W · {weight} · max HR {maxHr} ({from})',
  'dq.from.age': 'from age',
  'dq.from.user': 'set by you',
  'dq.device': '{name} · {protocol}',
  'sum.timePerLevel': 'Level {n} · {time}',
  'sum.delete': 'Delete ride',
  'sum.deleteConfirm': 'Delete this ride? You can undo for 10 seconds.',
  'sum.deleted': 'Ride deleted',
  'detail.recalc': 'Recalculate with current settings',
  'detail.recalcOk': 'Recalculate',                // the confirm button (the title says the rest)
  'detail.recalcConfirm': "This updates this ride's power, zones and training load.",
  'notes.placeholder': 'How was it? Anything to remember?',
  // insight card (metrics.insights codes; insightText() composes them)
  'ins.title.demo': 'Demo ride.',
  'ins.title.good-start': 'Good start.',
  'ins.title.strong': 'Strong ride.',
  'ins.title.easy': 'Easy does it.',
  'ins.title.nice': 'Nice ride.',
  'ins.mostly1': 'Mostly **{a}**[{push}].',
  'ins.mostly2': 'Mostly **{a}** and **{b}**[{push}].',
  'ins.push.5min': ', with one strong 5-minute push',
  'ins.push.1min': ', with a hard 1-minute burst',
  'ins.rec.easy': 'An easy spin — good for recovery.',
  'ins.rec.fresh': 'You should feel fresh again by tomorrow.',
  'ins.rec.tomorrow': 'Expect to feel it tomorrow; fine the day after.',
  'ins.rec.rest': 'Take a few easy days.',
  'ins.noFtp': '{duration} at {avg} W on average. Set your FTP to see which effort zones you rode in.',
  'ins.noPower': '{duration} at {avgCadence} rpm on average.',
  'ins.week.met': 'Weekly goal done: {week} of {goal} min.',
  'ins.week.left': 'This week: {week} of {goal} min — {remaining} to go.',
  'ins.week.demo': "Demo rides don't count toward your week.",

  // §9.8 History
  'hist.title': 'History',
  'hist.backup': 'Back up all rides',
  'hist.restore': 'Restore a backup',
  'hist.month.rides': 'Rides',
  'hist.month.time': 'Time',
  'hist.month.kcal': 'kcal',
  'hist.month.trend': '{pct}% vs {month}',
  'hist.week.this': 'This week',
  'hist.week.last': 'Last week',
  'hist.week.totals': '{n} rides · {time} · {distance}',
  'hist.week.totals.one': '1 ride · {time} · {distance}',
  'hist.goal': 'Goal',
  'hist.demo': 'Demo',
  'hist.pr': 'PR',
  'hist.row.meta': '{clock} · {time} · {distance}',
  'hist.row.sheet.rename': 'Rename',
  'hist.row.sheet.tcx': 'Export TCX',
  'hist.row.sheet.csv': 'Export CSV',
  'hist.row.sheet.delete': 'Delete',
  'hist.dayRides': 'Rides on {day}',
  'hist.empty.title': 'No rides yet',
  'hist.empty.body': 'Your rides will show up here. They stay on this phone.',
  'hist.empty.start': 'Start a ride',
  'hist.empty.demo': 'Try a demo ride',
  'hist.demoOnly': "Demo rides are listed but don't count toward your progress.",
  'backup.saved': 'Backup saved to Downloads.',
  'backup.file': 'momentum-backup-{date}.json',
  'restore.title': 'Restore {n} rides?',
  'restore.title.one': 'Restore 1 ride?',
  'restore.merge': 'Merge',
  'restore.replace': 'Replace',
  'restore.replaceWarn': 'This deletes the rides on this phone first.',
  'restore.go': 'Restore',
  'restore.done': 'Restored: {added} added, {skipped} already here.',
  'restore.doneSettings': 'Restored: {added} added, {skipped} already here. Your profile and settings are back too.',
  'restore.doneKept': "Restored: {added} added, {skipped} already here. This phone's profile and settings were kept.",
  'restore.bad': "This file isn't a Momentum backup.",
  'backup.ready.title': 'Your backup is ready',
  'backup.ready.body': 'Share it to Drive or another app, or save it to Downloads.',
  'backup.ready.share': 'Share',
  'backup.ready.download': 'Save to Downloads',
  'hist.menu': 'Back up or restore',
  'hist.month.prev': 'Previous month, {month}',
  'hist.month.next': 'Next month, {month}',
  'hist.week.goalAria': '{value} of {goal} min',

  // §9.9 Progress
  'prog.title': 'Progress',
  'prog.goal.over': 'Weekly goal · {pct}%',
  'prog.goal.big': '{value} min to go',
  'prog.goal.sub': '{n} days left · about {perDay} min a day',
  'prog.goal.sub.one': 'Last day of the week',
  'prog.goal.edit': 'Edit goal',
  'prog.streak.ride': 'Ride streak',
  'prog.streak.goal': 'Goal streak',
  'prog.streak.best': 'Best {value}',
  'prog.streak.zero': 'Ride today to start one',
  'prog.load.title': 'Fitness & form',
  'prog.fitness': 'Fitness',
  'prog.fatigue': 'Fatigue',
  'prog.form': 'Form',
  'prog.form.fresh': 'Fresh',
  'prog.form.balanced': 'Balanced',
  'prog.form.building': 'Building',
  'prog.form.over': 'Overreaching',
  'prog.form.overreaching': 'Overreaching',   // = metrics.formLabel() code
  'prog.advice.fresh': 'Good day for a hard ride.',
  'prog.advice.balanced': 'Steady training — keep mixing easy and harder rides.',
  'prog.advice.building': 'Fitness is growing. Keep easy days easy.',
  'prog.advice.over': 'Fatigue is high. Take a rest day.',
  'prog.advice.overreaching': 'Fatigue is high. Take a rest day.',
  'prog.ramp': 'Fitness {signed} this week.',
  'prog.loadNote': "Fitness is your training load averaged over six weeks, fatigue over one. Form is fitness minus fatigue — slightly negative means you're building.",
  'prog.baseline': 'Building your baseline — {n} more days.',
  'prog.baseline.one': 'Building your baseline — 1 more day.',
  'prog.minutes.title': 'Minutes per week',
  'prog.range.12w': '12 weeks',
  'prog.range.1y': '1 year',
  'prog.goalLine': 'Goal',
  'prog.curve.title': 'Power curve',
  'prog.curve.all': 'All time',
  'prog.curve.90': 'Last 90 days',
  'prog.curve.ride': 'This ride',
  'prog.rec.title': 'Records',
  'prog.rec.all': 'All time',
  'prog.rec.year': 'This year',
  'prog.rec.90': '90 days',
  'prog.rec.new': 'New',
  // record rows, keyed like metrics.records() fields
  'prog.rec.power5': 'Best 5 s',
  'prog.rec.power60': 'Best 1 min',
  'prog.rec.power300': 'Best 5 min',
  'prog.rec.power1200': 'Best 20 min',
  'prog.rec.power3600': 'Best 60 min',
  'prog.rec.longestRide': 'Longest ride',
  'prog.rec.farthestRide': 'Farthest ride',
  'prog.rec.mostKj': 'Most work',
  'prog.rec.highestLoad': 'Highest training load',
  'prog.rec.longestStreak': 'Longest ride streak',
  'prog.totals': 'Totals',
  'prog.totals.week': 'This week',
  'prog.totals.month': 'This month',
  'prog.totals.year': 'This year',
  'prog.totals.all': 'All time',
  'prog.totals.rides': 'Rides',
  'prog.totals.time': 'Time',
  'prog.totals.distance': 'Distance',
  'prog.totals.kcal': 'Calories',
  'prog.ftp.title': 'FTP',
  'prog.ftp.user': 'Set by you · {date}',
  'prog.ftp.suggested': 'Suggested by Momentum · {date}',
  'prog.ftp.none': "Not set — we'll suggest one after a ride with 20 solid minutes.",
  'prog.ftp.provisional': "A starting guess from your weight — we'll suggest one after a ride with 20 solid minutes.",   // D1
  'prog.empty': 'Ride 3 times to see trends.',
  'prog.noPower': 'Power records need power data.',

  // 1.4 Monthly challenge (UX §7.29, ARCHITECTURE §10 D25): the Progress card (§9.9), the summary's header and
  // achievement card (§9.7), the explanation (§9.6) and the screen-reader labels (§9.13). "km" turns into "mi" for
  // imperial riders (t() swaps the literal unit); the explanation spells its units out, so it reads right in both.
  'chal.title': 'Monthly challenge',
  'chal.goal': '{month}: {gold} km',
  'chal.sub': '{value} km so far · {n} days left',
  'chal.sub.one': '{value} km so far · Last day',
  'chal.level.bronze': 'Bronze',
  'chal.level.silver': 'Silver',
  'chal.level.gold': 'Gold',
  'chal.level.none': 'No medal',
  'chal.km': '{n} km',
  'chal.next.bronze': '{left} km to bronze',
  'chal.next.silver': 'Bronze reached · {left} km to silver',
  'chal.next.gold': 'Silver reached · {left} km to gold',
  'chal.next.done': 'Gold reached — all three medals',
  'chal.history': 'Last 6 months',
  'chal.none': '—',
  'cel.chal.over': '{month} challenge',
  'cel.chal.title': '{level} reached',
  'cel.chal.sub.silver': '{value} km so far · {left} km to silver',
  'cel.chal.sub.gold': '{value} km so far · {left} km to gold',
  'cel.chal.sub.done': '{value} km so far · all three medals',
  'ach.chal': '{month} challenge',
  'ach.chal.delta': '{value} km so far',
  'explain.challenge.title': 'Monthly challenge',
  'explain.challenge.text': 'A distance to ride each calendar month, with bronze, silver and gold. Gold asks a quarter more than your average month before it; silver is three quarters of gold and bronze half.',
  'explain.challenge.how': 'Gold is your average distance over the three months before × 1.25, rounded up to the next 10 (below 100), 25 (up to 500) or 50; silver and bronze are rounded to 5. Only whole months with Momentum count — not the month of your first ride — and never demo rides. With no whole month yet, or no distance in those months: 50, 100 and 150 kilometres (30, 60 and 90 miles).',
  'sr.chalBar': '{value} of {gold} km this month',
  'sr.chalLevel': '{level}, {target} km',
  'sr.chalLevelReached': '{level}, {target} km, reached',
  'sr.chalMonth': '{month}: {level}, {value} of {gold} km',
  // 1.4 Year in review (UX §7.31, ARCHITECTURE §10 D27): the Progress card and the #/year page (copy deck §9.9); the
  // page also uses prog.totals.*, prog.rec.longestRide / .longestStreak, hist.week.totals, unit.rides, unit.days,
  // hist.empty.title / .start and common.back
  'year.title.sofar': '{year} so far',
  'year.title.review': '{year} in review',
  'year.card.line': '{distance} · {time}',
  'year.card.go': 'See your year',
  'year.chips': 'Year',
  'year.high': 'Highlights',
  'year.best': 'Best month',
  'year.ride.sub': '{date} · {distance}',
  'year.chart.title': 'Distance per month',
  'year.chart.readout': '{month} · {distance} · {rides}',
  'year.chart.aria': 'Distance per month in {year}, best month {month} with {distance}',
  'year.chart.empty': 'No distance recorded in {year}.',
  'year.empty': 'Your year fills in as you ride.',
  'year.demo': "Demo rides don't count toward your year.",

  // §9.10 Settings — §5.7 rows as set.<group>.<row>, .help, .<option>, then the additional strings
  'set.title': 'Settings',
  'set.group.you': 'You',
  'set.group.goals': 'Goals',
  'set.group.riding': 'Riding',
  'set.group.sound': 'Sound & voice',
  'set.group.bike': 'Bike',
  'set.group.strap': 'Heart-rate strap',
  'set.group.data': 'Your data',
  'set.group.app': 'App',
  'set.you.name': 'Name',
  'set.you.name.help': 'Used in the greeting. Optional.',
  'set.you.units': 'Units',
  'set.you.units.metric': 'Metric · kg, km',
  'set.you.units.imperial': 'Imperial · lb, mi',
  'set.you.weight': 'Weight',
  'set.you.weight.help': 'Used for watts per kg and calories.',
  'set.you.age': 'Age',
  'set.you.age.help': 'Used to estimate your max heart rate.',
  'set.you.sex': 'Sex',
  'set.you.sex.female': 'Female',
  'set.you.sex.male': 'Male',
  'set.you.sex.none': 'Not set',
  'set.you.sex.help': 'Only used for heart-rate calories.',
  'set.you.maxHr': 'Max heart rate',
  'set.you.maxHr.age': 'From my age (≈ {n} bpm)',
  'set.you.maxHr.known': 'I know mine',
  'set.you.maxHr.help': 'Sets your heart-rate zones.',
  'set.you.restHr': 'Resting heart rate',
  'set.you.restHr.help': 'Only needed for heart-rate-reserve zones.',
  'set.you.hrZones': 'Heart-rate zones',
  'set.you.hrZones.max': '% of max',
  'set.you.hrZones.hrr': 'Heart-rate reserve',
  'set.you.hrZones.help': 'Heart-rate reserve uses your resting heart rate too.',
  'set.you.ftp': 'FTP',
  'set.you.ftp.know': 'I know my FTP',
  'set.you.ftp.auto': 'Not sure — work it out for me',
  'set.you.ftp.help': 'The power you could hold for about an hour. It sets your power zones and training load.',
  'set.goals.weekly': 'Weekly goal',
  'set.goals.weekly.help': '150 minutes a week is the WHO recommendation for moderate activity.',
  // Settings › Goals › Ride reminders and its sheet (UX §5.7, §5.7.2, §7.21, ARCHITECTURE §10 D17); the event texts
  // go into the rider's calendar
  'set.goals.reminders': 'Ride reminders',
  'set.goals.reminders.help': 'Your calendar reminds you on the days you choose.',
  'set.goals.reminders.off': 'Off',
  'set.goals.reminders.daily': 'Every day',
  'set.goals.reminders.value': '{days} · {time}',
  'remind.days': 'Days',
  'remind.time': 'Time',
  'remind.google': 'Add to Google Calendar',
  'remind.ics': 'Other calendar (.ics file)',
  'remind.note': "Your calendar sends the reminders. Momentum can't remind you by itself while it's closed.",
  'remind.change': 'Changing the days or time adds a new event: delete the old one in your calendar.',
  'remind.saved': 'Saved to Downloads. Open the file to add the reminders to your calendar.',
  'remind.file': 'momentum-ride-reminders.ics',
  'remind.event.title': 'Ride with Momentum',
  'remind.event.details': 'Open Momentum: {url}',
  'remind.event.alarm': 'Time to ride',
  'set.riding.autoStart': 'Start automatically when I pedal',
  'set.riding.autoStart.help': 'Recording starts after 2 seconds of pedalling.',
  'set.riding.autoPause': 'Pause automatically when I stop',
  'set.riding.autoPause.help': 'The ride pauses 3 seconds after you stop pedalling and carries on when you pedal.',
  'set.riding.autoLap': 'Auto lap',
  'set.riding.autoLap.off': 'Off',
  'set.riding.autoLap.5min': 'Every 5 min',
  'set.riding.autoLap.10min': 'Every 10 min',
  'set.riding.autoLap.5km': 'Every 5 km',
  'set.riding.autoLap.10km': 'Every 10 km',
  'set.riding.layout': 'Ride screen',
  'set.riding.layout.help': 'Choose the numbers on the ride screen. Changes apply to your next ride.',
  'set.riding.numberSize': 'Number size',
  'set.riding.numberSize.s': 'S',
  'set.riding.numberSize.m': 'M',
  'set.riding.numberSize.l': 'L',
  'set.riding.numberSize.help': 'Size of the numbers on the ride screen.',
  'set.riding.keepAwake': 'Keep screen on',
  'set.riding.keepAwake.help': 'Keeps the screen awake while the bike is connected or a ride is running.',
  'set.riding.keepAwake.helpOff': 'Without this, Android may stop Momentum when the screen turns off and your ride stops recording.',
  'set.riding.autoLock': 'Lock the screen while riding',
  'set.riding.autoLock.help': 'Locks after 10 seconds without a touch while you ride. Hold the lock for 1 second to unlock.',
  'set.sound.sounds': 'Sounds',
  'set.sound.haptics': 'Vibration',
  'set.sound.haptics.help': 'Confirms taps. A phone in a holder may not feel it.',
  'set.sound.voice': 'Spoken updates',
  'set.sound.voice.help': "Uses your phone's voice.",
  'set.sound.voiceEvery': 'Speak every',
  'set.sound.voiceEvery.km': '1 km',
  'set.sound.voiceEvery.5min': '5 min',
  'set.sound.voiceEvery.lap': 'Lap',
  'set.sound.test': 'Play a test',
  'set.bike.device': '{name}',
  'set.bike.device.connected': 'Connected',
  'set.bike.device.notConnected': 'Not connected',
  'set.bike.device.none': 'No bike yet',
  'set.bike.levels': 'Knob levels',
  'set.bike.levels.help': 'How many clicks your resistance knob has.',
  'set.bike.power': 'Power',
  'set.bike.power.auto': 'Auto',
  'set.bike.power.estimate': 'Estimate',
  'set.bike.power.bike': 'Bike',
  'set.bike.power.help': "Your bike can't measure power. Estimate uses your cadence and knob level. Auto picks Estimate on bikes with a manual knob and the bike's own figure on bikes Momentum controls.",
  'set.bike.power.warn': "Your bike's own figure is simply twice your cadence and ignores the knob. Use Estimate unless you know better.",
  'set.bike.calibration': 'Power calibration',
  'set.bike.calibration.help': 'If the watts feel too high or low, nudge them here. Example: 90 rpm at level 8 → {w} W.',
  'set.bike.calibration.note': 'Changes make new rides harder to compare with old ones. Apply to earlier rides too?',
  'set.bike.calibration.apply': 'Apply to earlier rides',
  'set.bike.speed': 'Speed',
  'set.bike.speed.bike': 'Bike',
  'set.bike.speed.power': 'Virtual',
  'set.bike.speed.help': "Bike matches your console. Virtual is the speed you'd ride on a flat road at this power (shown as est.).",
  'set.bike.kcal': 'Calories from',
  'set.bike.kcal.power': 'Power',
  'set.bike.kcal.hr': 'Heart rate',
  'set.bike.kcal.bike': 'Bike',
  'set.bike.kcal.help': 'Heart rate needs steady readings (a strap is best) and your age.',
  'set.bike.demo': 'Demo bike',
  'set.bike.demo.help': 'A simulated bike for trying Momentum without pedalling.',
  'set.bike.diagnostics': 'Diagnostics',
  'set.bike.diagnostics.help': 'Connection details, live data and a log for troubleshooting.',
  'set.strap.device': '{name}',
  'set.strap.device.add': 'Add a strap',
  'set.strap.device.connected': 'Connected',
  'set.strap.device.notConnected': 'Not connected',
  'set.data.backup': 'Back up all rides',
  'set.data.backup.never': 'Last backup: never',
  'set.data.backup.last': 'Last backup: {date}',
  'set.data.restore': 'Restore a backup',
  'set.data.storage': 'Storage',
  'set.data.recalc': 'Recalculate all rides',
  'set.data.recalc.help': 'Updates power, zones and training load of every ride with your current settings.',
  'set.data.demoDelete': 'Delete demo rides',
  'set.data.deleteAll': 'Delete all data',
  'set.data.deleteAll.help': 'Deletes every ride and setting on this phone.',
  'set.app.install': 'Install Momentum',
  'set.app.install.help': 'Opens full screen and works offline.',
  'set.app.install.installed': 'Installed',
  'set.app.version': 'Version',
  'set.app.version.upToDate': '{v} · Up to date',
  'set.app.version.updateReady': '{v} · Update ready',
  'set.app.help': 'Help: bike not listed?',
  'set.app.about': 'About & privacy',
  'set.app.about.help': 'No account. Your rides never leave this phone.',
  'set.units.metric': 'Metric · kg, km',
  'set.units.imperial': 'Imperial · lb, mi',
  'set.maxhr.age': 'From my age (≈ {n} bpm)',
  'set.maxhr.known': 'I know mine',
  'set.ftp.know': 'I know my FTP',
  'set.ftp.auto': 'Not sure — work it out for me',
  'set.ftp.autoSub': "We'll suggest one after a ride with 20 solid minutes.",
  'set.autolap.off': 'Off',
  'set.autolap.5min': 'Every 5 min',
  'set.autolap.10min': 'Every 10 min',
  'set.autolap.5km': 'Every 5 km',
  'set.autolap.10km': 'Every 10 km',
  'set.applyNext': 'Changes apply to your next ride.',
  // Settings › Riding › Ride screen: the "Customise ride screen" sheet (UX §5.7.1, ARCHITECTURE §10 D14)
  'set.riding.layout.auto': 'Automatic',
  'set.riding.layout.custom': 'Custom',
  'layout.title': 'Customise ride screen',
  'layout.lead': 'Tap a box to choose what it shows.',
  'layout.slot.hero': 'Big number',
  'layout.slot.b1': 'Medium tile 1',
  'layout.slot.b2': 'Medium tile 2',
  'layout.slot.s1': 'Small tile 1',
  'layout.slot.s2': 'Small tile 2',
  'layout.slot.s3': 'Small tile 3',
  'layout.metric.heartRate': 'Heart rate',
  'layout.metric.avgHeartRate': 'Avg heart rate',
  'layout.metric.distance': 'Distance',
  'layout.metric.time': 'Time',
  'layout.metric.speed': 'Speed',
  'layout.metric.avgSpeed': 'Avg speed',
  'layout.metric.cadence': 'Cadence',
  'layout.metric.level': 'Knob level',
  'layout.metric.power': 'Power',
  'layout.metric.avgPower': 'Avg power',
  'layout.metric.kcal': 'Calories',
  'layout.swap': 'Swaps with {slot}',
  'layout.from': 'Moves here from {slot}',
  'layout.why.power': 'Needs cadence or power from your bike',
  'layout.why.speed': 'Needs speed or cadence from your bike',
  'layout.why.cadence': 'Needs cadence from your bike',
  'layout.reset': 'Reset to automatic',
  'set.wake.offWarn': 'Without this, Android may stop Momentum when the screen turns off and your ride stops recording.',
  'set.test': 'Play a test',
  'set.testVoice': 'Momentum is ready.',
  'set.bike.forget': 'Forget this bike',
  'set.bike.forgetConfirm': "Forget {name}? You'll pick it from the list next time.",
  'set.power.bikeWarn': "Your bike's own figure is simply twice your cadence and ignores the knob. Use Estimate unless you know better.",
  'set.cal.example': 'Example: 90 rpm at level 8 → {w} W.',
  'set.cal.note': 'Changes make new rides harder to compare with old ones. Apply to earlier rides too?',
  'set.storage.ok': '{size} · protected',
  'set.storage.no': '{size} · not protected',
  'set.storage.protect': 'Protect',
  'set.storage.na': "Storage details aren't available in this browser.",
  'set.backup.last': 'Last backup: {date}',
  'set.backup.never': 'Last backup: never',
  'set.recalc': 'Recalculate all rides',
  'set.recalcConfirm': 'This updates power, zones and training load of every ride with your current settings.',
  'set.recalcDone': 'Updated {n} rides.',
  'set.recalcDone.one': 'Updated 1 ride.',
  'set.demoDelete': 'Delete demo rides',
  'set.demoDeleteConfirm': 'Delete {n} demo rides?',
  'set.demoDeleteConfirm.one': 'Delete 1 demo ride?',
  'set.deleteAll': 'Delete all data',
  'set.deleteAll1': 'Delete every ride and setting on this phone?',
  'set.deleteAll2': 'Type DELETE to confirm.',
  'set.deleteAllType': 'DELETE',
  'set.install': 'Install Momentum',
  'set.installed': 'Installed',
  'set.installManual': "In Chrome's ⋮ menu, tap ‘Install app’ (or ‘Add to Home screen’).",
  'set.lock.help': 'Locks after 10 seconds without a touch while you ride. Hold the lock for 1 second to unlock.',
  'set.version': 'Version',
  'set.upToDate': '{v} · Up to date',
  'set.updateReady': 'Update ready',
  'set.reload': 'Reload',
  'set.about': 'About & privacy',
  'set.privacy': 'No account. Your rides never leave this phone.',
  'valid.high': 'That looks high — check it?',
  'valid.low': 'That looks low — check it?',

  // 1.1 Interval alerts (UX §7.19, ARCHITECTURE §10 D15): banner, voice and phone-notification texts (§9.5), the
  // banner's screen-reader hint (§9.13) and Settings › Alerts (§9.10)
  'alert.time': '{n} minutes',
  'alert.time.one': '1 minute',
  'alert.time.voice': '[{minutes}.][ {distance}.][ Heart rate {bpm}.]',
  'alert.distance': '{n} km',
  'alert.distance.voice': '{distance}.[ {minutes}.][ Heart rate {bpm}.]',
  'alert.both': '{time} · {distance}',
  'alert.both.voice': '{minutes}. {distance}.[ Heart rate {bpm}.]',
  'alert.subTime': '{distance}[ · {bpm} bpm]',
  'alert.subDistance': '{time}[ · {bpm} bpm]',
  'alert.subHr': '{bpm} bpm',
  'alert.notify': '{headline}[ · {sub}]',
  'sr.alertClose': 'Closes the alert',
  'set.group.alerts': 'Alerts',
  'set.alerts.time': 'Time alert',
  'set.alerts.time.every': 'Every {n} min',
  'set.alerts.time.help': "Counts ride time, like the clock on the ride screen. Pauses don't count.",
  'set.alerts.distance': 'Distance alert',
  'set.alerts.distance.every': 'Every {n} km',
  'set.alerts.distance.help': "Counts your ride's distance from the start.",
  'set.alerts.every': 'Every',
  'set.alerts.with': 'Alert with',
  'set.alerts.with.help': 'Just for these alerts: they play even when Sounds, Spoken updates or Vibration are off under Sound & voice.',
  'set.alerts.with.screen': 'On screen',
  'set.alerts.with.sound': 'Sound',
  'set.alerts.with.voice': 'Voice',
  'set.alerts.with.vibrate': 'Vibration',
  'set.alerts.notify': 'Phone notification',
  'set.alerts.notify.help': 'Also notifies you when Momentum is behind another app, for example while you watch a video.',
  'set.alerts.notify.blocked': 'Notifications are blocked. Allow them in Android Settings › Apps › Momentum › Notifications, or for this site in Chrome › Settings › Site settings › Notifications.',
  'set.alerts.notify.na': "This browser can't show notifications.",
  'set.alerts.try': 'Try the alert',
  'set.alerts.try.none': 'Nothing to play — turn on a choice under Alert with.',

  // 1.2 Light theme (UX §5.7, §7.23, ARCHITECTURE §10 D18): Settings › App › Theme (§9.10)
  'set.app.theme': 'Theme',
  'set.app.theme.dark': 'Dark',
  'set.app.theme.light': 'Light',
  'set.app.theme.system': 'Match phone',
  'set.app.theme.help': "Light is easier to read in a bright room. Match phone follows your phone's dark theme setting.",

  // 1.4 Race your past self (UX §7.28, ARCHITECTURE §10 D24): Ride home chip, status line and sheet, the live chip,
  // the summary / detail result and the detail menu (§9.3.1), the lead lines (§9.5), the explanation (§9.6)
  'race.chip': 'Race…',
  'race.home.best': 'Race: your best over {distance}[ · {time}]',
  'race.home.ride': 'Race: your ride of {day} · {distance}',
  'race.title': 'Race your past self',
  'race.lead': "Pick an earlier ride, or your best over a distance, and see live whether you're ahead or behind.",
  'race.none': 'No race',
  'race.best': 'Your best over a distance',
  'race.bestSub': 'Best {time} · {day}',
  'race.finding': 'Finding your best…',
  'race.rides': 'An earlier ride',
  'race.rideTitle': '{day}, {clock}',
  'race.rideSub': '{distance} · {time}',
  'race.empty': "Ride once, then race your past self here. Demo rides don't count.",
  'race.ahead': '{distance} ahead',
  'race.behind': '{distance} behind',
  'race.level': 'Side by side',
  'race.stopped': 'Your past self stopped here',
  'race.done': 'You {you} · best {best}',
  'race.toastStopped': 'Your past self stopped here · {gap}',
  'race.result.won': 'You beat your past self by {gap}',
  'race.result.lost': '{gap} behind your past self',
  'race.result.ahead': '{gap} ahead of your past self',
  'race.result.level': 'Level with your past self',
  'race.result.best': 'Your best over {distance}[ · you {you} · best {best}]',
  'race.result.ride': 'Your ride of {day} · {distance} · {time}',
  'race.this': 'Race this ride',
  'race.set': 'Your next ride races this one.',
  'race.cue.ahead': '',
  'race.cue.ahead.voice': "You're ahead of your past self.",
  'race.cue.behind': '',
  'race.cue.behind.voice': 'Your past self is ahead.',
  'sr.race': 'Race: {text}',
  'explain.race.title': 'Race your past self',
  'explain.race.text': "How far ahead of or behind an earlier ride you are at the same riding time. Pauses don't count, for either ride.",
  'explain.race.how': 'Both rides are compared second by second of moving time: the distance your past self had covered by then, and the time it needed to reach your distance. Racing your best over a distance, the race ends at the line.',
  // 1.4 Badges (UX §5.6.1, §7.30, ARCHITECTURE §10 D26): the Progress card, the Badges page, the summary's badge header
  // and achievement cards (copy deck §9.9.1)
  'badge.title': 'Badges',
  'badge.lead': "Milestones from your rides, and the next one to aim for. Demo rides don't count.",
  'badge.count': '{earned} of {total} earned',
  'badge.group.rides': 'Rides',
  'badge.group.distance': 'Distance',
  'badge.group.time': 'Time',
  'badge.group.streak': 'Streaks',
  'badge.group.longest': 'Longest ride',
  'badge.group.count': '{earned} of {total}',
  'badge.rides': '{n} rides',
  'badge.distance': '{n} km',
  'badge.time': '{n} hours',
  'badge.streak': '{n}-day streak',
  'badge.longest': '{n}-minute ride',
  'badge.longestHours': '{n}-hour ride',
  'badge.progress.rides': '{value} of {goal} rides',
  'badge.progress.distance': '{value} of {goal} km',
  'badge.progress.time': '{value} of {goal} hours',
  'badge.progress.streak': '{value} of {goal} days in a row',
  'badge.progress.longest': '{value} of {goal} min in one ride',
  'badge.next': 'Next',
  'badge.allDone': "You've earned every badge in this group.",
  'badge.tile': '{badge}, earned {date}',
  'badge.card.latest': 'Latest badge · {date}',
  'badge.card.next': 'Next: {badge}',
  'badge.cel.over': 'New badge',
  'badge.cel.next': 'Next: {badge}',
  'badge.cel.last': 'The last badge in this group',
  'badge.ach': 'Badge earned',
  // 1.5 Zone colours (UX §5.7, §7.35, ARCHITECTURE §10 D31): Settings › App › Zone colours (§9.10)
  'set.app.zoneColors': 'Zone colours',
  'set.app.zoneColors.standard': 'Standard',
  'set.app.zoneColors.cb': 'Colour-blind friendly',
  'set.app.zoneColors.help': 'Colour-blind friendly keeps neighbouring zones easy to tell apart with red–green or blue–yellow colour blindness.',
  // 1.5 Scenic video rides (UX §5.1.5, §5.2.11, §7.34, ARCHITECTURE §10 D30; copy deck §9.19): the Today card's chip,
  // the video sheet, the live Video page, its status line and its messages
  'video.chip': 'Video…',
  'video.title': 'Scenic video',
  'video.lead': 'A YouTube cycling video that speeds up and slows down with your pedalling. Needs internet, and YouTube may show ads.',
  'video.link': 'YouTube link',
  'video.linkPh': 'https://youtu.be/…',
  'video.linkHint': 'In YouTube, tap Share, then Copy link, and paste it here.',
  'video.use': 'Use this video',
  'video.err.notYoutube': "That isn't a YouTube link.",
  'video.err.noVideo': "That link doesn't open one video. Copy the link of the video itself.",
  'video.recent': 'Recent videos',
  'video.untitled': 'YouTube video {id}',
  'video.remove': 'Remove',
  'video.removeAria': 'Remove {title}',
  'video.off': 'No video',
  'video.speed': 'Video speed',
  'video.speedHelp': 'How fast the ride in the video goes. Pedal this fast and it plays at normal speed; faster speeds it up.',
  'video.setToast': 'The video plays on your next ride.',
  'video.offToast': 'Your next ride has no video.',
  'video.page': 'Video',
  'video.sound': 'Sound',
  'video.soundAria': 'Video sound',
  'video.loading': 'Loading the video…',
  'video.pedal': 'Pedal to play the video.',
  'video.paused': 'The video waits while your ride is paused.',
  'video.playing': 'Playing at normal speed',
  'video.playingRate': 'Playing at {rate}×',
  'video.single': 'This video plays at one speed only.',
  'video.ended': 'The video has ended.',
  'video.small': 'Make the window taller to see the video.',
  'video.again': 'Play again',
  'video.choose': 'Choose another video',
  'video.offline.title': 'No internet connection',
  'video.offline.body': "The video needs internet. Your ride goes on without it, and the video loads once you're online again.",
  'video.failed.title': "YouTube didn't load",
  'video.failed.body': 'Your ride goes on without the video. Check your internet connection, then try again.',
  'video.blocked.title': "This video can't play here",
  'video.blocked.body': 'Its owner may allow it only on YouTube, or it may be private or removed. Your ride goes on — choose another video.',
  'video.missing.title': "This video isn't available",
  'video.missing.body': 'It may be private or removed. Your ride goes on — choose another video.',
  'video.broken.title': 'The video stopped',
  'video.broken.body': 'The YouTube player ran into a problem. Your ride goes on — try again, or choose another video.',
  'video.srError': "The video can't play. Your ride goes on.",

  // §9.11 Onboarding
  'onb.skip': 'Skip',
  'onb.1.point1': 'Connects to your bike over Bluetooth',
  'onb.1.point2': 'Goals and streaks that keep you going',
  'onb.1.point3': 'Your rides stay on this phone — no account',
  'onb.1.start': 'Get started',
  'onb.1.demo': 'Try a demo ride',
  'onb.2.title': 'A little about you',
  'onb.2.lead': 'So calories, zones and power fit you. Change it any time in Settings.',
  'onb.2.units': 'Units',
  'onb.2.weight': 'Weight',
  'onb.2.age': 'Age (optional)',
  'onb.2.agePh': 'e.g. 45',
  'onb.2.maxhrEst': 'Estimated max heart rate: {n} bpm ·',
  'onb.2.maxhrKnow': 'I know mine',
  'onb.2.maxhr': 'Max heart rate',
  'onb.2.ftp': 'FTP — the power you could hold for about an hour',
  'onb.2.ftpKnow': 'I know my FTP',
  'onb.2.ftpKnowSub': 'Enter it in watts',
  'onb.2.ftpAuto': 'Not sure — work it out for me',
  'onb.2.ftpAutoSub': "We'll suggest one after a ride with 20 solid minutes.",
  'onb.2.continue': 'Continue',
  'onb.3.title': 'Your weekly goal',
  'onb.3.lead': 'How many minutes a week?',
  'onb.3.who': '150 minutes a week is the WHO recommendation for moderate activity.',
  'onb.3.custom': 'Custom',
  'onb.3.install': 'Install Momentum — opens full screen, works offline.',
  'onb.3.installBtn': 'Install',
  'onb.3.connect': 'Connect bike',
  'onb.3.later': 'Later',
  'onb.3.unsupported': 'Open Momentum in Chrome on Android to connect your bike.',

  // §9.12 Install, update, recovery, data, errors
  'install.title': 'Install Momentum',
  'install.body': 'Full screen, works offline, one tap from your home screen.',
  'install.btn': 'Install',
  'install.done': 'Momentum installed.',
  'update.toast': 'A new version of Momentum is ready.',
  'update.reload': 'Reload',
  'recover.title': 'Pick up where you left off?',
  'recover.body': 'Unfinished ride from {day}, {clock} — {time} · {distance} · {kcal} kcal.',
  'recover.resume': 'Resume ride',
  'recover.save': 'Save ride',
  'recover.discard': 'Discard',
  'recover.discardConfirm': "Discard this ride? It can't be undone.",
  'err.idb': "Rides can't be saved in this browser mode. Open Momentum normally to keep your rides.",
  'window.title': 'Momentum is open in another window',
  'window.body': 'Use that window, or move Momentum here.',
  'window.use': 'Use here',
  'err.generic': 'Something went wrong. Try again — your rides are safe.',
  'export.saved': 'Saved to Downloads.',
  'export.tcxNote': 'Power estimated from cadence × knob level by Momentum.',   // CONTRACT_CHANGES §6.3
  'diag.title': 'Diagnostics',
  'diag.copy': 'Copy report',
  'diag.copied': 'Report copied',
  'diag.back': 'Back to ride',
  'diag.noBike': 'No bike connected. Connect one to see live data.',
  'diag.sections': 'Connection · What your bike shares · Live values · Power check · Machine status · Log · Bluetooth services · Tools',
  'diag.section.connection': 'Connection',
  'diag.section.caps': 'What your bike shares',
  'diag.section.live': 'Live values',
  'diag.section.powerCheck': 'Power check',
  'diag.section.status': 'Machine status',
  'diag.section.log': 'Log',
  'diag.section.services': 'Bluetooth services',
  'diag.section.tools': 'Tools',
  'diag.caps.declared': 'Declared',
  'diag.caps.seen': 'Seen in data',
  'diag.caps.used': 'Used as',
  'diag.powerCheck': 'Bike {bike} W · Estimate {est} W at {rpm} rpm, level {level}',
  'diag.log.all': 'All',
  'diag.log.rx': 'Received',
  'diag.log.tx': 'Sent',
  'diag.log.err': 'Errors',
  'diag.log.copy': 'Copy log',
  'diag.test.sound': 'Test sound',
  'diag.test.voice': 'Test voice',
  'diag.test.vibrate': 'Test vibration',
  'diag.connectAll': 'Connect (show all devices)',
  'diag.useDemo': 'Use the demo bike',
  // Diagnostics, Settings and Onboarding copy that used to live in the views' PENDING_STRINGS tables (D10)
  'diag.kv.state': 'State',
  'diag.kv.name': 'Name',
  'diag.kv.protocol': 'Protocol',
  'diag.kv.manufacturer': 'Manufacturer',
  'diag.kv.model': 'Model',
  'diag.kv.firmware': 'Firmware',
  'diag.kv.battery': 'Battery',
  'diag.kv.rate': 'Notifications',
  'diag.kv.rateValue': '{n} / s',
  'diag.kv.lastData': 'Last data',
  'diag.kv.attempt': 'Reconnect attempt',
  'diag.kv.retries': 'Retries seen',
  'diag.kv.errorCode': 'Last error code',
  'diag.kv.error': 'Last error',
  'diag.kv.getDevices': 'getDevices()',
  'diag.kv.strap': 'Heart-rate strap',
  'diag.yes': 'yes',
  'diag.no': 'no',
  'diag.proto.sim': 'demo',
  'diag.cap.energy': 'Energy',
  'diag.cap.resistanceControl': 'Resistance control',
  'diag.cap.powerControl': 'Power control',
  'diag.used.estimate': 'estimate',
  'diag.used.bike': 'bike',
  'diag.used.cadence': 'from cadence',
  'diag.used.virtual': 'virtual',
  'diag.used.grips': 'grips',
  'diag.used.strap': 'strap',
  'diag.used.speed': 'from speed',
  'diag.used.none': 'not used',
  'diag.live.field': 'Field',
  'diag.live.value': 'Value',
  'diag.live.age': 'Age',
  'diag.live.source': 'Source',
  'diag.live.powerBike': 'Power (bike)',
  'diag.live.powerEst': 'Power (estimate)',
  'diag.live.hrBike': 'Heart rate (bike)',
  'diag.live.hrStrap': 'Heart rate (strap)',
  'diag.live.elapsed': 'Console time',
  'diag.src.model': 'model',
  'diag.src.user': 'user',
  'diag.src.strap': 'strap',
  'diag.status.none': 'No status received yet.',
  'diag.status.ago': '{name} · {code} · {s} s ago',
  'diag.section.quality': 'Data quality',
  'diag.section.app': 'App',
  'diag.dq.ok': 'Data looks healthy.',
  'diag.dq.rate': 'Only {n} notifications per second — about 1 per second is normal.',
  'diag.dq.noData': 'No data for {s} s while connected — pedal or press M to wake the console.',
  'diag.dq.powerIgnored': "The bike's own power figure is ignored; power is estimated from cadence × knob level.",
  'diag.dq.hrNone': 'No heart rate yet — hold both grips, or connect a strap.',
  'diag.dq.speedRatio': 'Speed is cadence × {r} km/h (TEB console ratio 0.258).',
  'diag.dq.reset': 'A console counter restarted (normal after a reconnect).',
  'diag.demo.model': 'Rider model',
  'diag.demo.rpm': '{n} rpm',
  'diag.log.pause': 'Pause',
  'diag.log.follow': 'Auto-scroll',
  'diag.log.share': 'Share log',
  'diag.log.download': 'Download log',
  'diag.log.copied': 'Log copied',
  'diag.log.empty': 'Nothing logged yet.',
  'diag.log.paused': '{n} new entries while paused',
  'diag.log.paused.one': '1 new entry while paused',
  'diag.app.version': 'Version',
  'diag.app.browser': 'Browser',
  'diag.app.mode': 'Display',
  'diag.app.standalone': 'installed app',
  'diag.app.tab': 'browser tab',
  'diag.app.sw': 'Service worker',
  'diag.app.bluetooth': 'Web Bluetooth',
  'diag.app.secure': 'Secure context',
  'diag.app.storage': 'Storage',
  'diag.app.persisted': 'protected',
  'diag.report.title': 'Momentum diagnostics report',
  'diag.report.generated': 'Generated',
  'diag.report.settings': 'Settings',
  'diag.report.sources': 'Sources',
  'stepper.less': 'Less',
  'stepper.more': 'More',
  'onb.stepOf': 'Step {n} of {total}',

  // §9.13 Screen-reader strings (+ §12 control names)
  'sr.rideH1': 'Ride in progress',
  'sr.started': 'Ride started',
  'sr.paused': 'Ride paused',
  'sr.autoPaused': 'Ride paused automatically',
  'sr.resumed': 'Ride resumed',
  'sr.lap': 'Lap {n} started.[ Last lap {time}[, {watts} watts].]',
  'sr.bikeLost': 'Bike disconnected. Your ride is safe.',
  'sr.bikeBack': 'Bike reconnected',
  'sr.goal': 'Goal complete',
  'sr.pr': 'New personal best: {record}, {value}',
  'sr.saved': 'Ride saved',
  'sr.locked': 'Screen locked. Hold the lock button for 1 second to unlock.',
  'sr.unlocked': 'Screen unlocked',
  'sr.tile': '{label}, {value}[ {unit}][, estimated{est}][, zone {n}, {zoneName}][, target {low} to {high}][. {reason}]',
  'sr.holdHint': 'Press and hold, or activate to confirm.',
  'sr.nav': 'Main',
  'sr.levelUp': 'Level up',
  'sr.levelDown': 'Level down',
  'sr.zonePill': 'Zone {n}, {name}, {descriptor}',
  'sr.layoutSlot': '{slot}: {metric}',

  // §9.14 Charts (readouts and accessible summaries)
  'chart.trend': 'Power · last 10 min',
  'chart.lanes.power': 'Power',
  'chart.lanes.hr': 'Heart rate',
  'chart.lanes.cadence': 'Cadence',
  'chart.lanes.level': 'Level',
  'chart.readout.ride': '{time}[ · {watts} W][ · Z{z}][ · {bpm} bpm][ · {rpm} rpm][ · level {level}]',
  'chart.readout.curve': '{window} · {watts} W · {date}',
  'chart.readout.volume': 'Week of {date} · {minutes} min · {rides}',
  'chart.readout.fitness': '{date} · Fitness {ctl} · Fatigue {atl} · Form {tsb}',
  'chart.aria.ride': 'Power over {duration}, average {avg} watts, mostly zone {z}',
  'chart.aria.curve': 'Power curve, best 5 minutes {w5} watts, best 20 minutes {w20} watts',
  'chart.aria.fitness': 'Fitness {ctl}, fatigue {atl}, form {tsb}',
  'chart.aria.volume': 'Minutes per week for {weeks} weeks, this week {minutes}',
  'chart.ftp': 'FTP',
  'chart.goal': 'Goal {goal}',
  'chart.empty.power': 'Power records need power data.',
  'zmix.aria': 'Mostly zone {a} and zone {b}',
  'zmix.aria1': 'Mostly zone {a}',

  // Spoken calories for { kcal } values (durations and distances come from format.sayDuration / sayDistance)
  'say.kcal': '{n} kcal',

  // 1.3 the workout library (UX §7.24, §9.15; js/core/workouts.js LIBRARY): wo.<id>.name / wo.<id>.note
  'wo.recovery-15.name': 'Recovery ride',
  'wo.recovery-15.note': 'Very light pedalling for a day after hard riding. 15 minutes.',
  'wo.easy-20.name': 'Easy spin',
  'wo.easy-20.note': 'Gentle, steady pedalling to loosen the legs. 20 minutes.',
  'wo.steady-30.name': 'Steady 30',
  'wo.steady-30.note': 'Half an hour at a pace you could keep talking at.',
  'wo.endurance-45.name': 'Endurance 45',
  'wo.endurance-45.note': 'Steady, comfortable and long: builds stamina. 45 minutes.',
  'wo.cadence-builder.name': 'Cadence builder',
  'wo.cadence-builder.note': 'Short spells of quick pedalling with the knob kept easy. 25 minutes.',
  'wo.pyramid.name': 'Pyramid',
  'wo.pyramid.note': 'Hard efforts from 1 up to 4 minutes and back down, with short rests. 32 minutes.',
  'wo.hill-repeats.name': 'Hill repeats',
  'wo.hill-repeats.note': 'Six 2-minute climbs: a heavy knob at a slow cadence. 34 minutes.',
  'wo.tabata.name': 'Tabata',
  'wo.tabata.note': 'Two blocks of eight: 20 seconds flat out, 10 seconds easy. 22 minutes.',
  'wo.sweet-spot.name': 'Sweet spot 2 × 10',
  'wo.sweet-spot.note': 'Two 10-minute efforts: hard, but not all out. 35 minutes.',
  'wo.over-unders.name': 'Over-unders',
  'wo.over-unders.note': 'Swing between just under and just over a hard pace. 34 minutes.',
  'wo.sprints.name': 'Short sprints',
  'wo.sprints.note': 'Eight 15-second all-out bursts with long, easy rests. 29 minutes.',

  // 1.3 guided workouts (UX §7.24, §9.15): the live panel, its cues, the Workouts sheet, Today's ride, the summary
  'wo.kind.warmup': 'Warm-up',
  'wo.kind.work': 'Work',
  'wo.kind.rest': 'Rest',
  'wo.kind.cooldown': 'Cool-down',
  'wo.intensity.easy': 'Easy',
  'wo.intensity.steady': 'Steady',
  'wo.intensity.hard': 'Hard',
  'wo.step': '{kind} · {n} of {count}',
  'wo.knob': 'Knob {n}',
  'wo.knobAny': 'Any knob',
  'wo.cadence': '{low}–{high} rpm',
  'wo.cadenceAny': 'Any cadence',
  'wo.next': 'Next: {kind}[ · knob {level}][ · {low}–{high} rpm]',
  'wo.last': 'Last step',
  'wo.done': 'Workout done',
  'wo.doneLine': "Keep pedalling or finish when you're ready.",
  'wo.beat': 'Pedalling beat',
  'wo.laps': "Laps follow the workout's steps.",
  'wo.say.step': '{kind}, {time}.[ Knob {level}.][ {low} to {high} RPM.]',
  'wo.say.done': 'Workout done.',
  'wo.cue.done': "Workout done — keep pedalling or finish when you're ready.",
  'wo.sr.panel': '{step}. {knob}.[ Cadence {low} to {high} rpm[, {state}].] {left} left.[ {next}.]',
  'wo.sr.in': 'on target',
  'wo.sr.below': 'too slow',
  'wo.sr.above': 'too fast',
  'wo.sr.done': 'Workout done',
  'wo.chip': 'Workout…',
  'wo.today': '{name} · {n} min',
  'wo.todaySub': '{intensity}[ · knob {knob}][ · {cadence} rpm]',
  'wo.meta': '{n} min · {intensity}[ · knob {knob}][ · {cadence} rpm]',
  'wo.sheet.title': 'Workouts',
  'wo.sheet.lead': 'Rides in steps: each tells you where to set the knob and how fast to pedal, with a countdown.',
  'wo.sheet.library': 'Library',
  'wo.sheet.mine': 'My workouts',
  'wo.sheet.mineEmpty': 'Make your own in Settings › Goals › My workouts.',
  'wo.sheet.openSettings': 'Open Settings',
  'wo.sheet.chosen': 'Next ride',
  'wo.sheet.back': 'All workouts',
  'wo.sheet.steps': '{n} steps',
  'wo.sheet.steps.one': '1 step',
  'wo.sheet.detailMeta': '{n} min · {intensity} · {steps}',
  'wo.sheet.base': 'Knob levels around your usual level, {n}.',
  'wo.sheet.repeat': '{n} ×',
  'wo.sheet.ride': 'Ride this workout',
  'wo.cell.knob': 'knob {n}',
  'wo.cell.knobAny': 'any knob',
  'wo.cell.cadenceAny': 'any cadence',
  'wo.sum.title': 'Workout',
  'wo.sum.completed': '{name} · completed',
  'wo.sum.stopped': '{name} · stopped at step {n} of {count}',
  'wo.sum.time': '{done} of {total}',
  // 1.3 your own workouts (Settings › Goals › My workouts, UX §7.25, §9.16; js/ui/workout-editor.js)
  'set.goals.workouts': 'My workouts',
  'set.goals.workouts.help': 'Build rides in steps and save them to ride again.',
  'set.goals.workouts.none': 'None yet',
  'set.goals.workouts.value': '{n} workouts',
  'set.goals.workouts.value.one': '1 workout',
  'wo.my.lead': 'Put a ride together in steps — warm-up, efforts, rests, cool-down — and ride it whenever you like.',
  'wo.my.meta': '{time} · {n} steps',
  'wo.my.meta.one': '{time} · 1 step',
  'wo.my.ride': 'Ride',
  'wo.my.rideAria': 'Ride {name}',
  'wo.my.editAria': 'Edit {name}',
  'wo.my.duplicateAria': 'Duplicate {name}',
  'wo.my.deleteAria': 'Delete {name}',
  'wo.my.new': 'New workout',
  'wo.my.fromLibrary': 'Start from a library workout',
  'wo.my.full': 'You have {n} workouts, the most Momentum keeps. Delete one to make room.',
  'wo.my.deleteConfirm': 'Delete {name}? You can undo for 10 seconds.',
  'wo.my.deleteOk': 'Delete workout',
  'wo.my.deleted': 'Workout deleted',
  'wo.my.saved': 'Workout saved',
  'wo.my.next': '{name} is your next ride.',
  'wo.my.copyName': 'Copy of {name}',
  'wo.my.lib.lead': 'You get a copy to change as you like. Its knob levels are set around your usual level, {level}.',
  'wo.my.edit': 'Edit workout',
  'wo.my.name': 'Name',
  'wo.my.nameHint': 'Up to {n} characters.',
  'wo.my.note': 'Note (optional)',
  'wo.my.steps': 'Steps',
  'wo.my.total': 'Total {time} · {n} steps',
  'wo.my.total.one': 'Total {time} · 1 step',
  'wo.my.noSteps': 'No steps yet. Add the first one.',
  'wo.my.addStep': 'Add step',
  'wo.my.repeat': 'Repeat steps',
  'wo.my.err.name': 'Give your workout a name.',
  'wo.my.err.steps': 'Add at least one step.',
  'wo.my.err.tooMany': 'A workout holds up to {n} steps.',
  'wo.my.err.tooLong': 'A workout lasts up to {n} hours.',
  'wo.my.leave.title': 'Discard your changes?',
  'wo.my.leave.body': "Your changes to this workout aren't saved yet.",
  'wo.my.leave.discard': 'Discard',
  'wo.my.leave.keep': 'Keep editing',
  'wo.my.kind.warmup': 'Warm-up',
  'wo.my.kind.work': 'Work',
  'wo.my.kind.rest': 'Rest',
  'wo.my.kind.cooldown': 'Cool-down',
  'wo.my.step.title': 'Step {n}',
  'wo.my.step.kind': 'Type',
  'wo.my.step.duration': 'Duration',
  'wo.my.step.level': 'Set a knob level',
  'wo.my.step.levelOn': 'The level to turn the knob to.',
  'wo.my.step.levelFree': 'Your choice: turn the knob as you like.',
  'wo.my.step.cadence': 'Set a cadence range',
  'wo.my.step.cadenceOn': 'The range to pedal in.',
  'wo.my.step.cadenceFree': 'Your choice: pedal as you like.',
  'wo.my.step.low': 'Lowest cadence',
  'wo.my.step.high': 'Highest cadence',
  'wo.my.step.duplicate': 'Duplicate step',
  'wo.my.step.delete': 'Delete step',
  'wo.my.step.deleted': 'Step deleted',
  'wo.my.line.level': 'level {level}',
  'wo.my.line.levelFree': 'level: your choice',
  'wo.my.line.cadence': '{low}–{high} rpm',
  'wo.my.line.cadenceFree': 'cadence: your choice',
  'wo.my.up': 'Move step {n} up',
  'wo.my.down': 'Move step {n} down',
  'wo.my.repeat.lead': 'Ride a run of steps in a row several times — work and rest, for example.',
  'wo.my.repeat.from': 'From step',
  'wo.my.repeat.to': 'To step',
  'wo.my.repeat.run': '{n} steps, {time} each time',
  'wo.my.repeat.run.one': '1 step, {time} each time',
  'wo.my.repeat.times': 'How many times',
  'wo.my.repeat.result': 'The workout will have {n} steps and last {time}.',
  'wo.my.repeat.ok': 'Repeat',
  'wo.my.repeat.done': 'Added {n} steps.',
  'wo.my.repeat.done.one': 'Added 1 step.',
  'wo.my.sr.step': 'Step {n}, {kind}, {time}, {level}, {cadence}',
  'wo.my.sr.cadence': '{low} to {high} rpm',
  'wo.my.sr.moved': 'Step {from} is now step {to}.',
  // 1.3 training plans (UX §5.7, §7.26, §9.17; js/core/plans.js, js/ui/training-plan.js): Settings › Goals ›
  // Training plan, the plans (plan.<id>.name / .short / .desc), their steady and easy rides, the plan sheet, the
  // "Today's plan" card of Ride home and the toasts
  'set.goals.plan': 'Training plan',
  'set.goals.plan.help': 'Rides picked for you on the days you choose, for 4 to 8 weeks.',
  'set.goals.plan.off': 'Off',
  'set.goals.plan.value': '{name} · week {week} of {weeks}',
  'set.goals.plan.done': '{name} · done',
  'plan.get-started.name': 'Get started',
  'plan.get-started.short': 'Get started',
  'plan.get-started.desc': 'Short, easy rides of 15 to 30 minutes to make riding a habit.',
  'plan.ride-45.name': 'Ride 45 minutes non-stop',
  'plan.ride-45.short': 'Ride 45 min',
  'plan.ride-45.desc': 'Steady rides that grow from 20 to 45 minutes, with one easy ride a week.',
  'plan.stamina-60.name': 'Build stamina to an hour',
  'plan.stamina-60.short': 'Stamina to 1 h',
  'plan.stamina-60.desc': 'Steady rides that grow to an hour, with one interval workout a week.',
  'plan.get-faster.name': 'Get faster',
  'plan.get-faster.short': 'Get faster',
  'plan.get-faster.desc': 'Two hard interval workouts a week, with a steady ride between them.',
  'plan.wo.steady': 'Steady {n} min',
  'plan.wo.easy': 'Easy {n} min',
  'plan.wo.steadyNote': 'Keep pedalling for {n} minutes at a pace you could talk at.',
  'plan.wo.easyNote': 'An easy {n} minutes, with the knob a little lighter than usual.',
  'plan.lead': 'A plan picks your rides for 4 to 8 weeks, on the days you choose.',
  'plan.facts': '{weeks} weeks · {n} rides a week',
  'plan.facts.one': '{weeks} weeks · 1 ride a week',
  'plan.weekN': 'Week {n}',
  'plan.start.when': 'Starts',
  'plan.start.days': 'Riding days',
  'plan.start.daysHint': 'Choose {n} days.',
  'plan.start.daysHint.one': 'Choose 1 day.',
  'plan.start.first': 'First ride: {date}.',
  'plan.start.go': 'Start this plan',
  'plan.page.progress': 'Week {week} of {weeks} · {done} of {total} rides done',
  'plan.today': 'Today',
  'plan.nextDay': 'Next: {day}',
  'plan.ride': 'Week {week} · ride {n} of {count}',
  'plan.targets': '{min} min[ · knob {level}][ · {rpm} rpm]',
  'plan.status.done': 'Done',
  'plan.status.skipped': 'Skipped',
  'plan.status.today': 'Today',
  'plan.day.today': 'today',
  'plan.day.tomorrow': 'tomorrow',
  'plan.rideThis': 'Ride this',
  'plan.skipThis': 'Skip this ride',
  'plan.stop': 'Stop the plan',
  'plan.stopTitle': 'Stop the plan?',
  'plan.stopBody': 'Your rides stay in History. You can start a plan again any time.',
  'plan.note': "A ride counts once you've ridden 90 % of it. Demo rides don't count.",
  'plan.card.title': "Today's plan",
  'plan.card.see': 'See plan',
  'plan.card.session': 'Week {week} · ride {n} of {count} · {name}',
  'plan.card.next': 'Next: {day} · {name}',
  'plan.card.doneToday': 'Done for today.',
  'plan.card.set': "Set as today's ride",
  'plan.card.skip': 'Skip',
  'plan.end.title': 'Plan complete',
  'plan.end.allTitle': 'Plan complete — every ride done!',
  'plan.end.line': 'You rode {done} of {total} rides of {name}.',
  'plan.end.another': 'Choose another plan',
  'plan.end.close': 'Close the finished plan',
  'plan.toast.set': "Today's ride: {name}",
  'plan.toast.skipped': 'Skipped: {name}',
  'plan.toast.done': 'Plan ride {n} of {total} done.',
  'plan.toast.finished': 'Training plan complete!',
  // 1.3 coach pick (UX §7.27, §9.18; js/ride/coach.js picks, js/ui/coach-card.js shows the card on Ride home)
  'coach.title': 'Coach pick',
  'coach.pick': '{level} · {name} · {min} min',
  'coach.level.easy': 'Easy today',
  'coach.level.steady': 'Steady today',
  'coach.level.hard': 'Hard today',
  'coach.ride': 'Ride this',
  'coach.notToday': 'Not today',
  'coach.set': 'Up next: {name}.',
  'coach.why.first': 'Start easy and find a pace you like.',
  'coach.why.new': 'A steady half hour builds the habit.',
  'coach.why.back': 'Welcome back: ease in with a steady ride.',
  'coach.why.hardYesterday': 'You rode hard yesterday.',
  'coach.why.hardDays': 'Two hard days in a row: keep it light today.',
  'coach.why.tired': 'Fatigue is high: keep today easy.',
  'coach.why.week': '{min} minutes left this week — {n} days to go.',
  'coach.why.week.one': "{min} minutes left this week — today's the last day.",
  'coach.why.fresh': "You're fresh: time for some effort.",
  'coach.why.rested': 'After two easier days, time for some effort.',
  'coach.why.steady': 'A steady ride keeps the wheel turning.',
  'coach.wo.steady': 'Steady {n}',
  'coach.wo.steadyNote': 'Steady, comfortable pedalling to catch up on your week. {n} minutes.',
});

/** lastErrorCode (CONTRACT_CHANGES §2.1) → inline error key of the bike card (UX §5.1.3). */
export const ERROR_KEYS = Object.freeze({
  cancelled: 'err.cancelled',
  permission: 'err.permission',
  'permission-location': 'err.permissionLegacy',
  'bt-off': 'err.btOff',
  gatt: 'err.gatt',
  timeout: 'err.timeout',
  'no-service': 'err.noService',
});

// ---- template engine ------------------------------------------------------------------------------------

const BOLD = Symbol('bold');
const TOKEN_RE = /\*\*|\[|\]|\{([A-Za-z0-9_]+)\}/g;
const ABSENT = Object.freeze({ text: DASH, present: false });
const FLAG = Object.freeze({ text: '', present: true });
const NO_UNIT_SWAP = /^(unit\.|set\.units\.|set\.you\.units\.)/;
const templates = new Map();

/** Parse a template into nodes: literal strings, { ph }, { opt: nodes } and BOLD marks (cached). */
function parseTemplate(tpl) {
  let nodes = templates.get(tpl);
  if (nodes) return nodes;
  nodes = [];
  const stack = [nodes];
  let last = 0;
  for (const m of tpl.matchAll(TOKEN_RE)) {
    const top = stack[stack.length - 1];
    if (m.index > last) top.push(tpl.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[0] === '**') top.push(BOLD);
    else if (m[0] === '[') stack.push(pushOpt(top));
    else if (m[0] === ']') { if (stack.length > 1) stack.pop(); else top.push(']'); }
    else top.push({ ph: m[1] });
  }
  if (last < tpl.length) stack[stack.length - 1].push(tpl.slice(last));
  templates.set(tpl, nodes);
  return nodes;
}

function pushOpt(list) {
  const opt = [];
  list.push({ opt });
  return opt;
}

/**
 * Render nodes into `out` segments. Inside an optional part a placeholder without a value makes the whole
 * part disappear (returns false); outside, it prints its fallback text ('--' for null / undefined / NaN).
 */
function renderInto(nodes, ctx, out, optional) {
  for (const node of nodes) {
    if (typeof node === 'string') out.push({ text: ctx.literal(node) });
    else if (node === BOLD) out.push(BOLD);
    else if (node.opt) {
      const part = [];
      if (renderInto(node.opt, ctx, part, true)) out.push(...part);
    } else {
      const v = ctx.value(node.ph);
      if (optional && !v.present) return false;
      out.push({ text: v.text, param: node.ph });
    }
  }
  return true;
}

/** Segments → [{ text, bold, param? }] with BOLD marks applied and plain neighbours merged. */
function toParts(segments) {
  const parts = [];
  let bold = false;
  for (const s of segments) {
    if (s === BOLD) { bold = !bold; continue; }
    if (!s.text) continue;
    const prev = parts[parts.length - 1];
    if (prev && !prev.param && !s.param && prev.bold === bold) prev.text += s.text;
    else parts.push(s.param ? { text: s.text, bold, param: s.param } : { text: s.text, bold });
  }
  return parts;
}

/** Imperial words for the literal metric units of a template ("{n} km" → "{n} mi"). */
function swapUnits(text) {
  return text.replace(/\bkm\/h\b/g, 'mph').replace(/\bkm\b/g, 'mi').replace(/\bkg\b/g, 'lb');
}

function literalFor(key, units) {
  return units === 'imperial' && !NO_UNIT_SWAP.test(key) ? swapUnits : (s) => s;
}

/** Key with its `.one` variant when params.n is 1 and that variant exists (UX §9 plural rule). */
function pluralKey(key, params) {
  const n = params?.n;
  return (n === 1 || n === '1') && typeof STRINGS[`${key}.one`] === 'string' ? `${key}.one` : key;
}

function numText(n) {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

const present = (text) => (text && text !== DASH ? { text, present: true } : ABSENT);

/** Display text of one param. Typed values: { sec }, { m }, { kcal }, { signed }, { key, params }. */
function displayValue(v, params) {
  if (v === true) return FLAG;
  if (v === false) return { text: '', present: false };
  if (typeof v === 'number') return isNum(v) ? { text: numText(v), present: true } : ABSENT;
  if (typeof v === 'string') return { text: v, present: v !== '' && v !== DASH };
  if (v && typeof v === 'object') return displayTyped(v, params);
  return ABSENT;
}

function displayTyped(v, params) {
  const units = params.units;
  if (typeof v.key === 'string') return present(t(v.key, { units, ...v.params }));
  if ('sec' in v) return isNum(v.sec) && v.sec >= 0 ? present(fmtDuration(v.sec)) : ABSENT;
  if ('m' in v) {
    if (!isNum(v.m) || v.m < 0) return ABSENT;
    const d = distance(v.m, units, { decimals: 1 });
    return present(`${d.value} ${d.unit}`);
  }
  if ('kcal' in v) return isNum(v.kcal) ? present(`${fmtInt(v.kcal)} ${STRINGS['unit.kcal']}`) : ABSENT;
  if ('signed' in v) return isNum(v.signed) ? present(fmtSigned(v.signed)) : ABSENT;
  return ABSENT;
}

/** Spoken text of one param: whole numbers, durations and distances in words (format.say*). */
function speechValue(v, params) {
  if (v === true) return FLAG;
  if (typeof v === 'number') return isNum(v) ? { text: fmtInt(v), present: true } : ABSENT;
  if (typeof v === 'string') return { text: v, present: v !== '' && v !== DASH };
  if (!v || typeof v !== 'object') return ABSENT;
  const { units, estimated } = params;
  if (typeof v.key === 'string') return present(speech(v.key, { units, estimated, ...v.params }));
  if ('sec' in v) return present(sayDuration(v.sec));
  if ('m' in v) return present(sayDistance(v.m, units));
  if ('kcal' in v) return isNum(v.kcal) ? present(t('say.kcal', { n: Math.round(v.kcal) })) : ABSENT;
  if ('signed' in v) return isNum(v.signed) ? present(fmtSigned(v.signed)) : ABSENT;
  return ABSENT;
}

function renderParts(key, tpl, params) {
  const segments = [];
  const ctx = { literal: literalFor(key, params.units), value: (name) => displayValue(params[name], params) };
  renderInto(parseTemplate(tpl), ctx, segments, false);
  return toParts(segments);
}

// ---- public API ------------------------------------------------------------------------------------------

/**
 * Text for a key: {placeholder} substitution, `.one` plural when params.n === 1, optional parts, imperial
 * units when params.units === 'imperial'. A missing key returns the key itself; a missing value prints '--'.
 * Values may be pre-formatted strings, numbers or typed: { sec } (clock "10:00"), { m } (distance + unit),
 * { kcal }, { signed } ("+6" / "−2"), { key, params } (another string).
 * @param {string} key
 * @param {Record<string, any>} [params]
 * @returns {string}
 */
export function t(key, params = {}) {
  const p = params ?? {};
  const k = pluralKey(key, p);
  const tpl = STRINGS[k];
  if (typeof tpl !== 'string') return key;
  return renderParts(k, tpl, p).map((s) => s.text).join('');
}

/**
 * Like t() but returns segments, so views can bold the `**…**` parts and chosen values without innerHTML.
 * @param {string} key
 * @param {Record<string, any>} [params]
 * @returns {{ text: string, bold: boolean, param?: string }[]}
 */
export function tParts(key, params = {}) {
  const p = params ?? {};
  const k = pluralKey(key, p);
  const tpl = STRINGS[k];
  return typeof tpl === 'string' ? renderParts(k, tpl, p) : [{ text: key, bold: false }];
}

/**
 * A " · "-separated list string split into items (table headers such as laps.col, diag.sections).
 * @param {string} key
 * @param {Record<string, any>} [params]
 * @returns {string[]}
 */
export function tList(key, params = {}) {
  return t(key, params).split(' · ');
}

/**
 * Spoken text for a key: its `<key>.voice` variant when present, else the key's own text. Durations
 * ({ sec }) and distances ({ m }) become words via format.sayDuration / sayDistance in params.units;
 * numbers are said whole; parts without a value are left out; params.estimated === false drops "about".
 * Unknown key → ''.
 * @param {string} key
 * @param {Record<string, any>} [params]
 * @returns {string}
 */
export function speech(key, params = {}) {
  const p = params ?? {};
  const base = typeof STRINGS[`${key}.voice`] === 'string' ? `${key}.voice` : key;
  const k = pluralKey(base, p);
  let tpl = STRINGS[k];
  if (typeof tpl !== 'string') return '';
  if (p.estimated === false) tpl = tpl.replace(/\b[Aa]bout (?=\{)/g, '');
  const segments = [];
  const ctx = { literal: literalFor(k, p.units), value: (name) => spokenOrEmpty(p[name], p) };
  renderInto(parseTemplate(tpl), ctx, segments, false);
  return toParts(segments).map((s) => s.text).join('').replace(/\s+/g, ' ').trim();
}

function spokenOrEmpty(v, params) {
  const r = speechValue(v, params);
  return r.present || r.text !== DASH ? r : { text: '', present: false };
}

// ---- zones --------------------------------------------------------------------------------------------------

const ZONE_COUNT = { power: 7, hr: 5 };

function zoneBase(z, kind) {
  const k = kind === 'hr' ? 'hr' : 'power';
  return Number.isInteger(z) && z >= 1 && z <= ZONE_COUNT[k] ? `zone.${k}.${z}` : null;
}

/**
 * Zone name: zoneName(3) → "Tempo", zoneName(3, 'hr') → "Moderate"; '' for an unknown zone.
 * @param {number|null} z
 * @param {'power'|'hr'} [kind]
 */
export function zoneName(z, kind = 'power') {
  const base = zoneBase(z, kind);
  return base ? STRINGS[`${base}.name`] : '';
}

/**
 * Plain-language zone label: "Comfortably hard" (sentence case, UX §2.2) or { sentence: false } →
 * "comfortably hard" (inside a line). '' for an unknown zone.
 * @param {number|null} z
 * @param {'power'|'hr'} [kind]
 * @param {{ sentence?: boolean }} [opts]
 */
export function zoneDescriptor(z, kind = 'power', { sentence = true } = {}) {
  const base = zoneBase(z, kind);
  if (!base) return '';
  const d = STRINGS[`${base}.desc`];
  return sentence ? d.charAt(0).toUpperCase() + d.slice(1) : d;
}

/**
 * Full zone line: "Zone 3 · Tempo — comfortably hard"; '' for an unknown zone.
 * @param {number|null} z
 * @param {'power'|'hr'} [kind]
 */
export function zoneFull(z, kind = 'power') {
  if (!zoneBase(z, kind)) return '';
  return t('zone.full', { n: z, name: zoneName(z, kind), descriptor: zoneDescriptor(z, kind, { sentence: false }) });
}

/**
 * Short zone tag: "Z3 Tempo" (pill, tag, bars); '' for an unknown zone.
 * @param {number|null} z
 * @param {'power'|'hr'} [kind]
 */
export function zoneShort(z, kind = 'power') {
  return zoneBase(z, kind) ? t('zone.short', { n: z, name: zoneName(z, kind) }) : '';
}

const ceilSafe = (x) => Math.ceil(x - 1e-9);   // 1.05 × 200 = 210.00000000000003 must stay 210

/**
 * Zone bounds for display (UX §2.2): low = ⌈min⌉, high = ⌈max⌉ − 1 → "150–179 W"; bottom zone "< 110 W",
 * top zone "≥ 300 W"; bpm for kind 'hr'. Takes a metrics.powerZones() / hrZones() entry ({ min, max }, max
 * exclusive, Infinity for the top zone) or a targetBand() ({ lowW, highW }). '' when the bounds are unknown.
 * @param {{ min?: number, max?: number, lowW?: number, highW?: number }|null} zone
 * @param {'power'|'hr'} [kind]
 */
export function zoneRange(zone, kind = 'power') {
  const lo = zone?.min ?? zone?.lowW;
  const hi = zone?.max ?? zone?.highW;
  const unit = kind === 'hr' ? 'bpm' : 'watts';
  if (!isNum(lo) || !(isNum(hi) || hi === Infinity) || hi <= lo) return '';
  if (lo <= 0) return isNum(hi) ? t(`zone.${unit}Bottom`, { limit: ceilSafe(hi) }) : '';
  if (!isNum(hi)) return t(`zone.${unit}Top`, { low: ceilSafe(lo) });
  return t(`zone.${unit}`, { low: ceilSafe(lo), high: ceilSafe(hi) - 1 });
}

// ---- goals, explanations, insights -----------------------------------------------------------------------

/**
 * A ride goal in words. style 'title' (today card, celebration, explain): "30 minutes", "10 km", "300 kcal",
 * "30 min · Tempo"; style 'header' (ride header, goal bar): "30 min", "10 km", "300 kcal", "Tempo".
 * Free or missing goal → "Free ride".
 * @param {{ type: string, value: number|null, zone?: number|null }|null} goal RideGoal
 * @param {{ units?: 'metric'|'imperial', style?: 'title'|'header' }} [opts]
 */
export function goalText(goal, { units = 'metric', style = 'title' } = {}) {
  const v = goal?.value;
  if (!goal || goal.type === 'free' || !isNum(v) || v <= 0) return t('goal.free');
  const minutes = Math.round(v / 60);
  const header = style === 'header';
  switch (goal.type) {
    case 'time': return t(header ? 'goal.short.time' : 'goal.time', { n: minutes });
    case 'distance': {
      const n = Number((v / (units === 'imperial' ? 1609.344 : 1000)).toFixed(1));
      return t('goal.distance', { n, units });
    }
    case 'kcal': return t('goal.kcal', { n: Math.round(v) });
    case 'zone': return header ? zoneName(goal.zone) : t('goal.short.zone', { n: minutes, name: zoneName(goal.zone) });
    // 1.3 guided workouts (UX §7.24): the workout's name ("18:20 left · Pyramid", "GOAL COMPLETE · Pyramid")
    case 'workout': return typeof goal.workout?.name === 'string' && goal.workout.name.trim() ? goal.workout.name.trim()
      : t('goal.free');
    default: return t('goal.free');
  }
}

/** Explain-sheet aliases without an own row (UX §9.6). */
export const EXPLAIN_ALIASES = Object.freeze({
  best60: 'bestEfforts', best300: 'bestEfforts', best1200: 'bestEfforts', timePerLevel: 'level', lap: 'movingTime',
});

/**
 * Long-press explanation of a metric (UX §9.6) with its variants applied: estimated vs bike power, the
 * manual-knob ({teb6}) line, controllable-bike level wording, virtual speed, provisional FTP (D1), heart-rate-reserve
 * zones (`hrr`: the ride's or the profile's effective zone method is 'hrr'; {restHr} in params).
 * Unknown metric → empty strings.
 * @param {string} metric data-metric key
 * @param {{ estimated?: boolean, manualKnob?: boolean, control?: boolean, virtual?: boolean,
 *   provisional?: boolean, hrr?: boolean, params?: Record<string, any> }} [opts] params fill {cal}, {ftp}, {n}, {goal} …
 * @returns {{ key: string, title: string, text: string, how: string }}
 */
export function explain(metric, opts = {}) {
  const key = EXPLAIN_ALIASES[metric] ?? metric;
  const base = `explain.${key}`;
  if (typeof STRINGS[`${base}.title`] !== 'string') return { key, title: '', text: '', how: '' };
  const { estimated = false, manualKnob = true, control = false, virtual = false, provisional = false, hrr = false } = opts;
  const p = opts.params ?? {};
  const pick = (variant, cond) => (cond && typeof STRINGS[`${base}.${variant}`] === 'string' ? variant : null);
  const controlLevel = control && key === 'level';
  const title = pick('titleControl', controlLevel) ?? 'title';
  const text = pick('textControl', controlLevel) ?? pick('textVirtual', virtual && key === 'speed') ?? 'text';
  let how = t(`${base}.${pick('howHrr', hrr && key === 'hrZone') ?? 'how'}`, p);
  if (key === 'power' && !estimated) how = t(`${base}.howBike`, p);
  const noHow = (key === 'records' && !estimated) || (key === 'cadence' && !manualKnob)
    || (key === 'speed' && !virtual);
  if (noHow) how = '';
  if (key === 'ftp' && provisional) how = `${how} ${t(`${base}.howProvisional`, p)}`;
  return { key, title: t(`${base}.${title}`, p), text: t(`${base}.${text}`, p), how };
}

/**
 * Sentences of the summary insight card (UX §9.7) from metrics.insights() codes.
 * @param {{ title?: string, zones?: number[]|null, push?: string|null, recovery?: string|null,
 *   fallback?: string|null, week?: { minutes: number, goal: number, met: boolean, remaining: number }|null
 *   }|null} insights
 * @param {{ movingSec?: number|null, avgPower?: number|null, avgCadence?: number|null }} [summary]
 * @param {object} [settings] accepted for the contract signature; no setting changes these sentences
 * @returns {{ title: string, sentence: string, sentenceParts: { text: string, bold: boolean }[], weekLine: string }}
 *   sentenceParts marks the zone names that UX §9.7 shows in bold
 */
export function insightText(insights, summary = {}, settings = {}) {
  if (!insights) return { title: '', sentence: '', sentenceParts: [], weekLine: '' };
  const parts = effortParts(insights, summary ?? {});
  return {
    title: codeText('ins.title', insights.title) ?? '',
    sentence: parts.map((s) => s.text).join(''),
    sentenceParts: mergeBold(parts),
    weekLine: weekLine(insights),
  };
}

/** Text of `<prefix>.<code>`, or null for a missing / unknown code. */
function codeText(prefix, code) {
  const key = `${prefix}.${code}`;
  return code && typeof STRINGS[key] === 'string' ? t(key) : null;
}

/** [{ text, bold }] with neighbours of the same weight joined. */
function mergeBold(parts) {
  const out = [];
  for (const { text, bold } of parts) {
    const prev = out[out.length - 1];
    if (prev && prev.bold === bold) prev.text += text;
    else out.push({ text, bold });
  }
  return out;
}

function effortParts(ins, summary) {
  if (ins.fallback === 'no-power') {
    return tParts('ins.noPower', { duration: fmtMinutes(summary.movingSec), avgCadence: fmtInt(summary.avgCadence) });
  }
  if (ins.fallback === 'no-ftp') {
    return tParts('ins.noFtp', { duration: fmtMinutes(summary.movingSec), avg: fmtInt(summary.avgPower) });
  }
  const zones = Array.isArray(ins.zones) ? ins.zones.filter((z) => zoneBase(z, 'power')) : [];
  const push = codeText('ins.push', ins.push);
  let parts = [];
  if (zones.length === 1) parts = tParts('ins.mostly1', { a: zoneName(zones[0]), push });
  else if (zones.length >= 2) parts = tParts('ins.mostly2', { a: zoneName(zones[0]), b: zoneName(zones[1]), push });
  const rec = codeText('ins.rec', ins.recovery);
  if (!rec) return parts;
  return parts.length ? [...parts, { text: ` ${rec}`, bold: false }] : [{ text: rec, bold: false }];
}

function weekLine(ins) {
  if (ins.title === 'demo') return t('ins.week.demo');
  const w = ins.week;
  if (!w || !isNum(w.minutes) || !isNum(w.goal)) return '';
  const params = { week: fmtInt(w.minutes), goal: fmtInt(w.goal) };
  if (w.met) return t('ins.week.met', params);
  return t('ins.week.left', { ...params, remaining: fmtMinutes(Math.max(0, num0(w.remaining)) * 60) });
}

const num0 = (v) => (isNum(v) ? v : 0);
