# Google's MediaPipe Pose Landmarker

The only code in Momentum that others wrote (docs/ARCHITECTURE.md §1, §10 D67). "Film it" uses it to find 33 points of a
body in each picture of a video (js/film/tracker.js). It runs on the device. It is loaded with the first video somebody
chooses, 25 MB, once, and never with the app.

| File | What | Where from |
|---|---|---|
| `vision_bundle.mjs` | the program, **changed** (below) | npm `@mediapipe/tasks-vision` 1.4.0 |
| `vision_wasm_module_internal.js` | its loader | the same, folder `wasm/` |
| `vision_wasm_module_internal.wasm` | its engine | the same, folder `wasm/` |
| `pose_landmarker_full.task` | the model, "full" | huggingface.co/litert-community/MediaPipe-PoseLandmarker-Full |
| `LICENSE`, `NOTICE` | Apache License 2.0, and the licences of what is built into the engine | the npm package |

Taken on 13 December 2026. The sizes and checksums of the first four are in js/film/tracker.js, which uses no file that
does not match them; those of the originals are in tools/make-tracker.mjs.

## What was changed

The original reports to Google while it runs: once a minute, at the start and at the end, how often and how fast it was
used, on which kind of system. No picture and no body point is in it, and it cannot be switched off. Momentum sends nothing
without a tap, so tools/make-tracker.mjs takes it out of `vision_bundle.mjs`: the class that sends is gone, the queue before
it drops what it is given, and no outside address and no timer are left in the file. The other files are as they came. The
first lines of the file say that it was changed, as its licence asks.

`NOTICE` begins with Google's note about those reports. It is about the original, not about this copy.

tests/film-tracker.test.mjs checks all this in every test run. Seen in the browser on 13 December 2026, on a page that stops
and writes down every request to another address: the original reached for `odml.pa.googleapis.com/v1/log` after a minute;
this copy not once in 80 seconds and 1,487 pictures, nor when it was closed, nor while sixteen videos were read.

## Another version

Download the two originals (tools/make-tracker.mjs says from where), read what is new in them about sending, then run that
tool and take the sizes and checksums it prints into js/film/tracker.js. It stops when a place it changes is not there
exactly once.
