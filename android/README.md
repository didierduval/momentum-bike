# Momentum for Android

The web app in an Android app, with what a web page cannot do there: Bluetooth (the bike and the strap reconnect by
themselves), saving and sharing files, speech, the alert notification, and (1.1.0, web 3.9.0) a ride or workout that
keeps recording with the screen off, its notification showing the time and your numbers with Pause and End; then
Health Connect, floating numbers, a home-screen widget and workout reminders with the app closed (§11.7). How it
works: docs/ARCHITECTURE.md §11.

## Build

JDK 17 and the Android SDK (`local.properties`: `sdk.dir=…`). In this folder:

```
gradlew assembleRelease     # app/build/outputs/apk/release/app-release.apk
gradlew assembleDebug       # app/build/outputs/apk/debug/app-debug.apk (opens the PC's dev server, http://localhost:5173/?sw=1, from its icon too)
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

## Try a change before publishing it (debug build)

```
npm run serve                                  # in the repository root: http://localhost:5173
adb reverse tcp:5173 tcp:5173
adb shell "am start -n io.github.didierduval.momentum/.MainActivity --es url 'http://localhost:5173/?sw=1'"
```

`?sw=1` turns the offline cache on for the dev server (it is off on localhost). Without it, every page the app has
not opened yet comes over the cable, and once the phone is unplugged those pages show "Something went wrong".

The page can be inspected from Chrome on the computer: `chrome://inspect`.
