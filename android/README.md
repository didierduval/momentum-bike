# Momentum for Android

The web app in an Android app, with what a web page cannot do there: Bluetooth (the bike and the strap reconnect by
themselves), saving and sharing files, speech, the alert notification, and (1.1.0, web 3.9.0) a ride or workout that
keeps recording with the screen off, its notification showing the time and your numbers with Pause and End; (1.2.0,
web 3.10.0) Google sign-in for the account through Android's own sign-in sheet, full screen on the ride page, and Start
ride when you hold the app icon; (1.3.0, web 3.12.0) Health Connect, floating numbers, a home-screen widget and workout
reminders with the app closed (§11.7); (1.3.1) Android's font size zooms the whole page, text and layout together,
like Chrome's zoom, and a change applies at once (§11.1); (1.4.0, web 3.15.0) the home-screen widget shows the parts
you choose, as many as its size fits at your font size, and a touch and hold opens its settings (§11.7); a ride's
alerts also reach the notification while Momentum is off screen (§11.5); cues, alerts and events vibrate as the app's
own buzz, also with the phone's touch feedback off (§11.6); (1.5.0, web 4.1.0) reminders to drink, for vitamins and for
fasting with the app closed, Google's barcode scanner and the camera for a photo, both without a camera permission
(§11.3, §11.7); (1.6.0, web 4.3.0) what you drink and eat goes to Health Connect too, once you allow it (§11.7); (1.7.0,
web 4.4.0) the camera for a film of an exercise of your own, also without a camera permission (§11.3); (1.8.0, web 4.16.0)
three more widgets, the shortcuts you choose, and reminders with buttons, Later and quiet hours (§11.7, docs/reminders.md);
(1.8.1, web 4.17.1) what you have done in the app does not ring again, a tap on the Up next widget opens what is planned, and
the widgets keep up with a running fast and a new day (§11.7). How it works:
docs/ARCHITECTURE.md §11 and §12.

## Build

JDK 17 and the Android SDK (`local.properties`: `sdk.dir=…`). In this folder:

```
gradlew assembleRelease     # app/build/outputs/apk/release/app-release.apk
gradlew assembleDebug       # app/build/outputs/apk/debug/app-debug.apk (opens the PC's dev server, http://localhost:5173/?sw=1, from its icon too)
gradlew testDebugUnitTest   # when a reminder rings next, what the widgets show, and what a drink and a food become in Health Connect, without a phone
```

Every build is signed with the key in `~/.momentum-android/` (`momentum-release.jks` and `signing.properties`). Keep a
copy of that folder somewhere safe: an update signed with another key cannot be installed over the app, and
uninstalling the app deletes its rides.

## Install

- Over USB (USB debugging on): `adb install -r app/build/outputs/apk/release/app-release.apk`.
- Without a computer: copy the APK to the phone, open it, allow installing from that app once.

## Move your rides into the app

The app does not share storage with Momentum in Chrome. In Chrome: Settings › Backup & data › Back up everything. In
the app: Settings › Backup & data › Restore a backup, and pick that file (in Downloads).

## Momentum links open the app (verified links)

Android opens `https://didierduval.github.io/momentum-bike/…` links in the app without asking once it finds
`https://didierduval.github.io/.well-known/assetlinks.json` naming the app and its signing key. The file is ready:
`android/well-known/assetlinks.json` (the SHA-256 of the key in `~/.momentum-android`, read from a built APK with
`apksigner verify --print-certs`, no password needed). It needs a repository named `didierduval.github.io` (the user
site) holding `.well-known/assetlinks.json` and an empty `.nojekyll` (GitHub Pages leaves out dot folders without it),
published with Pages. Not made yet: only with the rider's OK. Check it with
`adb shell pm verify-app-links --re-verify io.github.didierduval.momentum`, then `adb shell pm get-app-links
io.github.didierduval.momentum` (verified).

## Try a change before publishing it (debug build)

```
npm run serve                                  # in the repository root: http://localhost:5173
adb reverse tcp:5173 tcp:5173
adb shell "am start -n io.github.didierduval.momentum/.MainActivity --es url 'http://localhost:5173/?sw=1'"
```

`?sw=1` turns the offline cache on for the dev server (it is off on localhost). Without it, every page the app has
not opened yet comes over the cable, and once the phone is unplugged those pages show "Something went wrong".

The page can be inspected from Chrome on the computer: `chrome://inspect`.
