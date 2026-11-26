# Toputure TEB6 bike PWA: implementation brief

- **Date:** 2026-11-25. Updated 2026-11-26 with the owner's findings on the real bike (§1.9).
- **Basis:** this brief combines nine research reports (§7.1). Where they disagree, this brief wins. The three verification reports (`*.verify.md`) were applied as corrections. **No input file was missing.**
- **What it covers:** a plain HTML/CSS/JS Progressive Web App for Chrome on Android. It reads live data from a Toputure TEB6 exercise bike over Web Bluetooth, shows live stats and stores rides in IndexedDB. It has no framework, no build step, no backend and no accounts.
- **Confidence tags:**
  - **H** (high): normative spec text, source code or a primary document, read directly.
  - **M** (medium): one secondary source, or an inference from several consistent observations.
  - **L** (low): weak or indirect evidence, or a design assumption.
  - **unknown:** not established; it has to be measured on the real bike (§6.3).
- **Source keys:** short keys in square brackets resolve in §7.

---

## 0. Key decisions

| # | Decision | Conf. |
|---|---|---|
| D1 | Build a **static, framework-free HTML/CSS/JS PWA**: ES modules, no build step, no backend. It **must be served over HTTPS**, or from `http://localhost` during development. Opening the `.html` file from phone storage does not work (§3.11). | H |
| D2 | **The main data source is FTMS (0x1826) Indoor Bike Data (0x2AD2) notifications.** The app only subscribes. On sibling modules, data flows without any command: certain for the TEB1, likely for the TEB5 (log timing). The FitShow UART (0xFFF0/FFF1) is the second source. Heart Rate (0x180D) is used if present. | H that FTMS is present; M that no command is needed; which fields it sends is unknown |
| D3 | **The app never controls resistance.** The TEB6 has a manual magnetic knob with 16 clicks, and the console neither senses nor reports the level. The app has no resistance, ERG or simulation controls. It writes to the bike only in two no-data fallbacks: one FTMS "Request Control + Start" sequence, and read-only FitShow polls. | H |
| D4 | **Only cadence and hand-grip HR are measured.** The bike has a single cadence pickup. Speed, distance and kcal come from the console and are derived from cadence. Any power value sent over BLE is a firmware estimate, and sibling models' estimates are unrealistic. The app computes and shows **its own estimated power from cadence and the knob level the user enters**, labelled "est." | H for the sensors; L for the power model |
| D5 | **The parser is defensive:**<br>• fields are little-endian;<br>• the resistance field is 2 bytes, or 1 byte only when the packet is exactly one byte short (length = expected − 1);<br>• extra trailing bytes are ignored;<br>• a record split over several notifications is merged field by field;<br>• HR 0 means no grip contact;<br>• energy fields holding a "not available" value are ignored. | H |
| D6 | **Device chooser:**<br>• filters: `services:[0x1826]`, or a `namePrefix` of `'Toputure'`, `'TOPUTURE'` or `'Sport0'`;<br>• a fixed `optionalServices` list;<br>• a "Show all devices" fallback.<br>`requestDevice()` must be the first call in the tap handler. | H |
| D7 | **The user picks the bike once per app launch.** `getDevices()` stays behind a flag until about Chrome 169 (May 2027). While the page stays open, the app reconnects with `device.gatt.connect()`, with no chooser and with increasing delays between attempts. | H |
| D8 | **Every GATT operation goes through one serial queue.** After any reconnect, fetch every service and characteristic again and re-subscribe. | H |
| D9 | **Keep the screen on with Screen Wake Lock.** A hidden page is frozen after about 1 minute, even with an open BLE connection. | H |
| D10 | **Storage:**<br>• IndexedDB holds 1 s data in typed-array chunks, flushed every 5 s;<br>• `navigator.storage.persist()` protects it from eviction;<br>• backups export as JSON;<br>• single rides export as TCX or CSV. | H for the APIs; L for the design |
| D11 | Metrics follow GoldenCheetah's conventions. NP, IF, TSS and zones need an FTP and carry a "≈" badge, because the power is estimated. | H for the formulas |
| D12 | **UX:**<br>• 3 taps from a cold start;<br>• auto-start at cadence ≥ 10 rpm for 2 s, auto-pause below 5 rpm for 3 s;<br>• the main number (hero) is estimated power, with a knob-level stepper;<br>• Finish needs a press-and-hold;<br>• dark colours suited to OLED screens. | M (design recommendation) |

**Suggested build order:**

1. **M0, diagnostics build first.** It connects, lists services, logs raw hex and exports the log. Run it on the real bike (§6.3), then fix the parser settings.
2. **M1:** live ride screen, timeline, auto-start and auto-pause.
3. **M2:** IndexedDB, history, crash recovery.
4. **M3:** ride summary metrics, Progress tab, export.
5. **M4:** PWA polish: install, service-worker updates, sound and voice cues, settings.

---

## 1. Bike identification and protocol strategy

### 1.1 The bike

| Item | Value | Conf. | Src |
|---|---|---|---|
| Model / listing | Toputure **TEB6**. Amazon.de ASIN B0H41KKH2X. UK listing B0H3SZCVQ9 (part number CYC2035); FR listing B0H41DJG9C. First available 2026-08-22. | H | [az-de] [az-uk] [az-es] |
| Maker (Declaration of Conformity) | WiMiUS Technologies Co., Ltd, Shenzhen. DoC dated 2026-04-29. German manual, "Ver. 1.0". | H | [man6] |
| Frame | 5-in-1 folding X-bike: two upright positions and one recumbent. Backrest, arm and leg bands, maximum user weight 150 kg. Belt drive according to the UK spec table [M]. | H | [man6] [az-uk] |
| Resistance | **16 magnetic levels, set with a rotary knob with click stops** (the UK listing says "0-16"). Not motorised. The console neither shows nor senses the level. | H | [man6] p.4, [az-uk], IT review, [tp-faq] |
| Console | Runs on batteries. The type is not stated; the TEB2 and TEB4 siblings use 2 × AAA.<br>**Shows:** TIME, SPEED, DIST, CAL, ODO and PULSE (40–240 bpm), but **no cadence, watts or level**.<br>**One "M" key:** a short press wakes the console; holding 3 s resets the data; holding 6 s switches between metric and imperial.<br>**Sleep:** it wakes on a speed signal and **sleeps after 4 minutes** with no key press and no speed signal. | H | [man6] p.16 |
| Sensors | One "SENSOR" lead: a single reed or Hall pickup that counts pedal turns. One "PULSE" lead: the hand-grip contacts. | H | [man6] p.12 |
| Flywheel | The sources conflict: the UK bullets say 8 kg, the UK title says 3 kg. | L | [az-uk] |
| Apps named in the manual | **FitShow:** the bike appears as `Toputure TEB6`; choose type "Indoor Bike".<br>**Kinomap:** brand "FitShow" or "FTMS", model `Toputure TEB6`.<br>**Zwift:** pick `Toputure TEB6` as the "Power Source".<br>The FR listing says "Z-Sport" where the others say Zwift. | H | [man6] p.17-18, [az-fr] |
| Connection condition | The manual's troubleshooting says an app can connect only while the LCD is on. | H | [man6] p.18 |
| Owner reports (2026) | FitShow connects at once (DE, 2026-11-03).<br>Kadenz works (UK, 2026-10-18).<br>MyWhoosh works (2026-10-27).<br>Kinomap and Zwift work (ES, 2026-09-01).<br>FitShow shows RPM (FR, 2026-10-13).<br>No owner reports an app changing the resistance. | H | reviews in [product] §4 |
| Bluetooth address | `F2:…`, a random static address (from the user). It does not tell module types apart, and Web Bluetooth never shows addresses anyway. | H | user; [CR] |
| Open-source mentions of "TEB6" | None. A GitHub code and issue search on 2026-11-25 found nothing. | M | [osv] |

### 1.2 Which protocols the bike speaks

| Service or identity | Verdict for the TEB6 | Conf. | Evidence |
|---|---|---|---|
| FTMS 0x1826, Indoor Bike Data 0x2AD2 (notify) | **Present. Main data source.** | H | • Kinomap offers an "FTMS" brand option.<br>• Zwift pairs to the bike as a Power Source.<br>• Owners use generic FTMS apps (Kadenz, MyWhoosh).<br>• Every Toputure sibling has FTMS.<br>• QZ sends names starting "TOPUTURE TEB" to its generic FTMS driver [qz-src L2525]. |
| Which 0x2AD2 fields are sent | **Unknown.**<br>• **Expected:** cadence, and speed derived from cadence.<br>• **Maybe:** power (a firmware estimate), HR, energy, distance, elapsed time.<br>• **Resistance:** junk or absent. | M | siblings, §1.3 |
| FTMS 0x2ACC, 0x2AD6, 0x2AD3, 0x2ADA, 0x2ACE | Maybe present. | L | The TEB5's Toputure module has all of them; the TEB1's Sport01 module has none. |
| FTMS Control Point 0x2AD9 | May be present, but **useless for control**, because the knob is manual. | H that it is useless; L that it exists | Sport01 has no control point. Sport02 has write-without-response only. The TEB5's Toputure module has write + indicate. |
| FitShow UART 0xFFF0: FFF1 (notify), FFF2 (write without response) | **Very likely present. Second data source.** | M | FitShow is the bike's own app, Kinomap lists a "FitShow" brand, and both the TEB1 and TEB5 modules have FFF0. |
| Heart Rate 0x180D | Unknown. Used if present. | L–M | On the TEB5's Toputure module, grip HR arrived on 0x2A37. VéloQuest saw the FTMS HR field at 0 while the console showed 88–95 bpm. |
| Device Information 0x180A, Battery 0x180F | Likely present. | M | present on the TEB1 module |
| Cycling Speed and Cadence 0x1816, Cycling Power 0x1818 | Unknown; not expected. | L | 0x1816 appears only on the Sport02 module. |
| iConsole/ISSC, Yesoul, ANT+, Classic Bluetooth serial | Not used. | H | No evidence of any of them. |
| Advertised name | Most likely exactly **`Toputure TEB6`**, with a space. | M–H | The manual's app device lists use it. Siblings advertise `Toputure-TEB4`, `Toputure TEB5` and `Toputure TBE5`. |
| A second identity named `Sport0x-XXXX` | Possible. | L | The TEB5 has a `Sport02-XXXX` twin module, and the FR listing names the "Z-Sport" app. |
| Module family | Most likely the FitShow-type "Toputure TEBx" module, with FTMS, FFF0 and possibly 0x180D. If it is instead a Z-Sport module, it will behave like the TEB1: a minimal FTMS plus FFF0, sending data only. | M | The TEB6 manual follows the FitShow template. |

### 1.3 Evidence from the closest siblings

**TEB1: manual knob, 10 levels** (QZ issue #3814 debug log, 2025-10-29). Relevance: the closest mechanical match, also a manual knob. **[H]**
- **Identity:** advertises as `Sport01-8151`, with 0x1826 in its advertising.
- **Services:**
  - **0x1826:** 2AD2 (read/notify) and 2AD1 (write without response). No 2ACC, 2AD6 or 2AD9.
  - **0xFFF0:** FFF1 (read/notify) and FFF2 (write without response).
  - **Others:** 0x180A, 0x180F, and the TI OAD update service (blocked for web pages).
- **Data quirks:**
  - 2AD2 packets have flags 0x0264 and are 13 bytes long, ending in **2 zero bytes that no flag announces**.
  - **Speed is exactly 0.258 km/h per rpm.**
  - **Power depends on cadence only**, in 5 W steps (about 1.25 W per rpm).
  - **Resistance is stuck at 358.**
  - HR is always 0.

**TEB5 "Toputure TEB5/TBE5" module: 32 electric levels** (QZ logs from issues #4591, #4741 and #4828, PR #5354; VéloQuest). Relevance: probably the same module family as the TEB6. **[H for the logs]**
- **Identity:** advertises only 0x1826.
- **Services:**
  - **0x1826:** 2ACC (read), 2AD4–2AD8 (read), 2AD9 (write + indicate), 2ACE (notify), 2AD2 (notify), 2AD3 (read/notify), 2ADA (notify).
  - **0x180D:** 2A37 (notify).
  - **Also:** 0x180A; 0xFFF0 with FFF1 (notify) and FFF2 (write without response); 0xFFE0; and 0xAE00, 0xAE30 and 0xAE3A.
- **Data quirks:**
  - **Each record is split over two 2AD2 notifications:** a 19-byte packet with flags 0x0B54, then a 4-byte packet with flags 0x0021 that holds only the resistance.
  - The same data is repeated on 2ACE.
  - Each packet type repeats about twice a second.
  - Power is about cadence ÷ 5 W, whatever the level, and speed is about 0.257 km/h per rpm.
  - Resistance is a whole level number on both 2AD2 and 2ACE.
  - FitShow 0x42 and 0x43 frames arrive on FFF1.
  - **Data starts as soon as notifications are enabled and keeps coming at 0 rpm** (note 1).

**TEB5 "Sport02-XXXX" twin module.** Relevance: the TEB6 may have a similar twin. **[L]**
- **Identity:** advertises FFF0 and 0x1826.
- **Services:** 2AD9 is write-without-response only; there is no 2ACC; 0x180D and 0x1816 are present.
- **Data quirks:**
  - 2AD2 packets are 12 bytes where 11 are expected.
  - Power is about 4 × cadence W.
  - Control commands have no effect.

**Note 1.** This is my own reading of the cached QZ log L6 (TBE5, 2026-10-19), rated [M]:
- The first 2ACE and 2AD2 notifications arrived about 30 ms after the CCCD writes. QZ's Request Control write completed about 0.5 s later.
- Zero-valued 2AD2 records were still arriving one minute later. 19-byte packets came about every 500 ms.
- FitShow 0x42 and 0x43 frames appeared on FFF1 only **after** the FTMS Start had been forwarded to the console as FitShow `44 02`. Whether FitShow data needs that start is unknown.

### 1.4 What is measured, what is derived, and what the app does

| Quantity | Where it comes from on the TEB6 | App policy |
|---|---|---|
| Cadence | **Measured** by the pickup [H]. Very likely sent in 2AD2: an FR owner sees RPM in FitShow, and the TEB1 sends it [M]. | The main signal for auto-start and auto-pause, the power model and pedal-revolution counts. |
| Speed | Derived from cadence with a fixed ratio [H]. Siblings use 0.257–0.258 km/h per rpm; the TEB6 ratio is unknown. | Show the bike's speed, which matches the console. An option offers a "virtual" speed computed from power (§4.10). |
| Distance | The integral of the derived speed [H]. | The app integrates the selected speed itself. The bike's distance counter is only used as a cross-check. |
| Calories | The console's own estimate [H]. | Shown as "bike estimate". The app also computes its own (§4.4). |
| Heart rate | Hand grips, only while held, 40–240 bpm [H]. How it travels over BLE is unknown: 2A37, and/or 2AD2 or FitShow [L]. | A value of 0 means "no contact" and is stored as null. Averages skip nulls. |
| Power | **Not measured.** Any BLE value is a firmware estimate and may be unrealistic [H/M]. | By default, the app's own estimate (§2.11), labelled. The bike's value is shown in diagnostics and can be chosen in settings. |
| Resistance level | **Not sensed** [M–H]. | The user enters the knob level, 1–16. A value from the bike is used only when it is in range and changes (§2.10). |
| Elapsed time | Console timer | The app uses only its own clock. |

### 1.5 How the app gets its data, in priority order

After `connect()`:

1. **Inventory and subscribe.** List the services (§1.6.2). Subscribe to every data characteristic present: 2AD2, 2ACE, 2AD3, 2ADA, 2A37, FFF1 (or FFE4 or AE02), 2A5B, 2A63 and 2A19. **Send no writes.**
2. **If data arrives, that is all.** On FTMS this is expected. It is certain [H] for Sport01, which has no control point at all, and likely [M] for the TEB5's Toputure module, given the log timing in note 1.
3. **No notification at all 8 s after subscribing:** show "Pedal a few strokes or press M to wake the bike". The console sleeps, and BLE needs it awake.
4. **Still nothing at 15 s, and FFF2 exists:** start **read-only FitShow polling**.
   - Alternate `02 42 42 03` and `02 43 01 42 03`, one frame every 200 ms, with never more than 250 ms between frames.
   - Keep polling until data appears or 60 s pass.
   - Stop as soon as FTMS data arrives.
5. **Still nothing 5 s later, and 2AD9 exists:** send one **FTMS start sequence**.
   1. Enable indications on 2AD9.
   2. Write `00` (Request Control) and wait up to 5 s for `80 00 xx`.
   3. Write `07` (Start/Resume) and wait up to 5 s for `80 07 xx`. The reply `80 07 04` ("already started") is fine.

   Use write-with-response if `properties.write` is set; use write-without-response only if that is all the characteristic offers. Never send any other opcode.
6. **Still nothing:** show "Connected, but the bike isn't sending ride data", with a button to export diagnostics.

If FTMS data flows but FFF1 is silent, do nothing: there is no need to poll FitShow. When several sources carry the same field, the rules in §2.10 pick one.

### 1.6 Recognising the bike and its module

**1.6.1 In the chooser.** On stable Chrome the page cannot read advertising data at run time, because `watchAdvertisements` and `requestLEScan` are behind flags. So the chooser filters are the only check that happens before connecting:
- `{services:[0x1826]}` catches every module seen so far, because all of them advertise 0x1826.
- The name prefixes catch a module that does not advertise 0x1826.

The exact options are in §3.2.

**1.6.2 After connecting.**
1. Call `server.getPrimaryServices()`. It returns only the services the page is allowed to use. For each service, call `getCharacteristics()` and record each UUID and its properties in the diagnostics log.
2. Read these, best effort: each read goes through the queue, and errors are ignored.
   - 2ACC, 2AD6 and 2AD3;
   - the Device Information strings 2A29, 2A24, 2A26, 2A27, 2A28, 2A23 and 2A50. **Never request 2A25**, which is blocked;
   - 2A19 (battery).
3. Classify the device:

| What the app sees | Classification | What it does |
|---|---|---|
| Name starts with `Toputure` or `TOPUTURE` | Toputure FitShow-type module (expected) | normal path |
| Name starts with `Sport0` | Z-Sport module, built around cadence. The TEB5's twin reported power of 4 × cadence. | Normal path, plus an info banner: "This may be the bike's secondary Bluetooth module. If values look wrong, reconnect and choose 'Toputure TEB6'." |
| Another name, with 0x1826 | generic FTMS bike | Normal path; Bike settings note "Unrecognised bike". |
| 0x1826 with 2AD2 | FTMS data path | Subscribe to 2AD2, and to 2ACE if present. |
| 0x1826 with 2ACE but no 2AD2 | cross-trainer data path | Subscribe to 2ACE; its step rate is the cadence. |
| 0xFFF0 with FFF1 | FitShow data path | Subscribe to FFF1 (no writes). |
| 2AD9 with write + indicate | full FTMS module, like the TEB5's | Ignore it, except for step 5 in §1.5. |
| 2AD9 write-without-response only, or no 2AD9 | minimal FTMS module (Z-Sport-like) | No control. |
| 0x180D with 2A37 | the bike's own HR service | Subscribe. |
| None of 0x1826, 0xFFF0, 0x1816 or 0x1818 | unsupported | Show "This device doesn't look like a supported bike", with diagnostics. |

4. Save the classification and the checks below in a **bike profile keyed by `device.name` plus the Device Information strings**. Do not key it by `device.id`, which is random for each browser session [H, specs.verify A14].

**1.6.3 Plausibility checks.** These run after at least 60 seconds of pedalling. Results are stored in the bike profile and shown in diagnostics.

| Check | Rule | Used for |
|---|---|---|
| Speed derived from cadence | For seconds with cadence C > 20 rpm, compute r = speed ÷ cadence. If r varies by less than 1 % (coefficient of variation), speed is derived. Store the median r; siblings give 0.257–0.258. | `speed_source = bike_cadence_derived` |
| Cadence scale wrong | The median r is about 0.129 or 0.516, i.e. half or double the sibling ratio. | A warning in diagnostics only, plus a hidden "cadence multiplier" setting. |
| Junk resistance | Any value outside [rMin, rMax], e.g. 358. The range comes from 2AD6, or is 1–16 by default. | Ignore the bike's level. |
| Kind of bike power | Take the median of power ÷ cadence for C > 40 rpm. Below 0.5 W/rpm (the TEB5 gives about 0.2) or above 3.5 W/rpm (Sport02, about 4) → "implausible". Otherwise → "unverified estimate". | Either way, the default power source stays "app estimate". |
| HR sources | Count non-zero HR values per source. | Choose the HR source. Hide the HR tile if no source ever exists. |

### 1.7 Resistance control: none [H]

- **Never send:** FTMS 0x04 (target resistance), 0x05 (target power) or 0x11 (simulation), or any FitShow `44 xx` frame. Never send FTMS 0x01 (Reset) either: it would zero the console's counters.
- **Hide** all ERG, simulation and resistance controls.
- **Diagnostics** show the 2ACC target bits, 2AD6 and the 2AD9 properties, read-only.
- The standard command encodings are kept in §2.5 for reference only.

### 1.8 Open questions

Where they are answered: §6.2 lists the unknowns; §6.3 has the capture checklist. §1.9 answers several of them from
the real bike.
- The exact advertised name(s), and whether a `Sport0x` twin exists.
- Which services and characteristics exist, and which 2AD2 fields are sent.
- Whether the record is split over notifications, and the packet length (MTU).
- The speed/cadence ratio, power behaviour, whether a resistance field is sent, and the HR path.
- Whether FFF1 streams without an FTMS start.
- Whether BLE survives console sleep.
- Whether imperial mode changes the scale of BLE speed.
- Whether the Android bond helps or hurts.

### 1.9 Real TEB6 (owner's reports, 2026-11-26)

The owner tried Momentum 1.0.0 with their own TEB6, from a phone and a laptop, and sent the diagnostics report and
their observations. Where these differ from the expectations above, **these findings win**. All are **H** (seen on
the real bike).

| Item | What the real bike does |
|---|---|
| Bluetooth module | FitShow **FS-BLE-V3X**, firmware **LowCode.2A18** (Device Information). |
| Protocol | Momentum connects via **FTMS** (0x1826), its first choice (§1.5). |
| Indoor Bike Data 0x2AD2 | About **2 Hz**, as **two alternating packets**, i.e. each record is split over two notifications: the first has **More Data** set and carries **only the resistance level**; the second carries instantaneous **speed, cadence, total distance, power, expended energy, heart rate and elapsed time**. |
| Resistance | The FTMS resistance field is **always 0**: the console does not sense the knob (§1.1). |
| Power | The bike's power is **exactly 2 × cadence** (W per rpm), whatever the knob is set to: a firmware number that ignores the knob. Momentum keeps its own estimate from cadence and the knob level (D4, §2.11). |
| Heart rate (grips) | Arrives on **0x180D / 2A37 at about 4 Hz**; `00 00` (0 bpm) means no contact. The same value is **duplicated in the FTMS heart-rate field** of 2AD2. |
| FitShow UART 0xFFF1 | Frames **0x42** (status) and **0x43** (sport data) **also stream** next to FTMS, with no poll. With the console set to **miles** (hold M for 6 s), their **speed is in mph** and their **distance (bit 15 set) in 0.01 mile**, while **FTMS stays metric and correct**. So the imperial switch changes the FitShow scale only: FTMS needs no unit handling, but the FitShow fallback (§2.9) cannot take a speed or distance at face value. |
| Stop | When the rider stops, the console sends Fitness Machine Status (2ADA) **stoppedOrPausedByUser** and Training Status (2AD3) **manualMode**. |
| Android pairing | The phone connected **only after the bike was un-paired in Android's Bluetooth settings** (the gear next to *Toputure TEB6* → Forget / Unpair). With the pairing, connections from every app failed, Kinomap's too. **Momentum and Kinomap do not need the pairing**; the app's help says so (UX §5.1.6 help item 4). |
| One connection at a time | The bike accepts one connection at a time. A Momentum tab left open on a computer (or Momentum in the background on a phone, or another app) silently blocks every other device, and the phone then only says "The bike didn't answer". Momentum 1.0.1 lets go of a bike nobody uses (ARCHITECTURE §10 D13). |

**What this answers** (§1.8, §6.2): the services that matter (FTMS with 2AD2, 2ADA and 2AD3; Heart Rate 0x180D;
the FitShow UART; Device Information); which 2AD2 fields are sent, and that the record is split (More Data); the
power behaviour (2 × cadence) and that a resistance field is sent (always 0); the HR path (0x180D at 4 Hz, copied
into FTMS); that FFF1 streams on its own; that imperial mode changes the FitShow scale but not FTMS; and that the
Android bond hurts. **Still open** (UX Appendix B): whether data keeps flowing at 0 rpm and for how long, whether BLE
survives the console's 4-minute sleep, and the speed/cadence ratio on this console. From 1.0.1 the diagnostics log
folds repeated notifications ("×244 over 61 s"), so a report covers several minutes of this stream instead of about
one.

---

## 2. Parser and command specifications

### 2.0 Conventions [H]
- **Byte order:** every multi-byte field is little-endian. Read with `getUint16(o, true)` and `getInt16(o, true)`. A uint24 is `getUint16(o, true) | (getUint8(o + 2) << 16)`.
- **One notification at a time:**
  - Parse every notification on its own.
  - Never assume one notification holds one whole record.
  - Never require any particular field to be present.
- **Bounds:**
  - Check bounds before reading each field.
  - If a flagged field does not fit, stop and mark the packet truncated. Do not read later fields from a shifted position.
  - Ignore bytes beyond the expected length: the TEB1 adds 2, the Sport02 adds 1.
- **"Not available" values:**
  - FTMS total energy and energy per hour use 0xFFFF; energy per minute uses 0xFF.
  - The TEB5 also sends energy per hour as 0x00FF.
  - The app never uses the per-hour or per-minute energy fields.
- **Heart rate:** a value of 0 means no grip contact; store it as null.
- **Raw bytes:**
  - Read `event.target.value` synchronously inside the event handler.
  - Copy raw bytes for the log with `new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength).slice()`.
  - The merge step ignores any value that is not a finite number.

### 2.1 UUIDs

To turn a 16-bit alias `xxxx` into a full 128-bit UUID string, use `0000xxxx-0000-1000-8000-00805f9b34fb`, in **lowercase only**.

| Service | Characteristic | Expected properties | Use |
|---|---|---|---|
| Fitness Machine (FTMS) 0x1826 | 0x2ACC Fitness Machine Feature | read | hints |
| | **0x2AD2 Indoor Bike Data** | notify | **main data** |
| | 0x2ACE Cross Trainer Data | notify | fallback data (the TEB5 repeats its data here) |
| | 0x2AD3 Training Status | read/notify | diagnostics |
| | 0x2AD6 Supported Resistance Level Range | read | level range |
| | 0x2AD4, 0x2AD5, 0x2AD7, 0x2AD8 (other supported ranges) | read | diagnostics |
| | 0x2AD9 Control Point | write + indicate (per spec) | the no-data start sequence only |
| | 0x2ADA Machine Status | notify | diagnostics |
| Heart Rate 0x180D | 0x2A37 Heart Rate Measurement | notify | HR |
| Device Information 0x180A | 0x2A29 manufacturer, 0x2A24 model, 0x2A26 firmware, 0x2A27 hardware, 0x2A28 software, 0x2A23 system ID, 0x2A50 PnP ID | read | Bike-profile key and diagnostics. **0x2A25 (serial number) is blocked: never request it.** |
| Battery 0x180F | 0x2A19 Battery Level | read (notify optional) | Bike card; the console runs on batteries. |
| Cycling Speed and Cadence 0x1816 | 0x2A5B measurement, 0x2A5C feature | notify, read | cadence fallback (crank data) |
| Cycling Power 0x1818 | 0x2A63 measurement, 0x2A65 feature | notify, read | power and cadence fallback |
| FitShow UART 0xFFF0 | 0xFFF1 (module → app), 0xFFF2 (app → module) | notify; write without response | second data source; read-only polls |
| FitShow-style alternative 0xFFE0 | 0xFFE4 notify, 0xFFE1 write | notify; write without response | Same protocol; QZ accepts all three pairs. |
| FitShow-style alternative 0xAE00 | 0xAE02 notify, 0xAE01 write | notify; write without response | Same protocol. |

### 2.2 FTMS Indoor Bike Data 0x2AD2 (notify) [H]

The packet starts with 2 bytes of flags. Fields follow **in this bit order**, and only when their flag is set.

| Bit | Mask | Meaning | Field | Type | Decode |
|---|---|---|---|---|---|
| 0 | 0x0001 | **More Data. This bit is inverted: 0 means Instantaneous Speed is present.** 1 means speed is absent and more of this record follows. | Instantaneous Speed | uint16 | km/h = raw / 100 |
| 1 | 0x0002 | Average Speed present | Average Speed | uint16 | raw / 100 |
| 2 | 0x0004 | Instantaneous Cadence present. The v1.0 table printed this bit wrongly; treat 1 as present. | Instantaneous Cadence | uint16 | rpm = raw / 2 |
| 3 | 0x0008 | Average Cadence present | Average Cadence | uint16 | raw / 2 |
| 4 | 0x0010 | Total Distance present | Total Distance | uint24 | m |
| 5 | 0x0020 | Resistance Level present | Resistance Level | **sint16 (2 bytes, what devices send) or uint8 (1 byte, current spec)** | the raw level; **never scale it for Toputure** |
| 6 | 0x0040 | Instantaneous Power present | Instantaneous Power | sint16 | W |
| 7 | 0x0080 | Average Power present | Average Power | sint16 | W |
| 8 | 0x0100 | Expended Energy present | Total Energy; Energy per Hour; Energy per Minute | uint16; uint16; uint8 | kcal; "not available" = 0xFFFF / 0xFFFF / 0xFF |
| 9 | 0x0200 | Heart Rate present | Heart Rate | uint8 | bpm; 0 = no contact |
| 10 | 0x0400 | Metabolic Equivalent present | MET | uint8 | raw / 10 |
| 11 | 0x0800 | Elapsed Time present | Elapsed Time | uint16 | s |
| 12 | 0x1000 | Remaining Time present | Remaining Time | uint16 | s |
| 13–15 | | Reserved: ignore | | | |

**Resistance field width** (corrected per [osv] #3 and [spv] A2):
- Let L2 be the expected packet length when resistance takes 2 bytes.
- If the resistance flag (0x20) is set and `byteLength === L2 − 1`, read resistance as uint8. Otherwise read sint16.
- Why the 2-byte default: the 2017 SIG XML, GoldenCheetah, pyftms, flutter_ftms, pycycling and every real Toputure frame use 2 bytes. The current GATT Specification Supplement (2026-09-09) says uint8.
- A full record is at most 30 bytes, or 29 with 1-byte resistance.

**Records split over several notifications** (corrected per [osv] #7 and [wbv] #12):
- **When a record is split:** when it is longer than the payload: 20 bytes at the default packet size (ATT MTU 23). Chrome asks for an MTU of 517, but the bike may stay at 23.
- **The split rule:** every part except the last has More Data = 1. Only the last part (More Data = 0) carries Instantaneous Speed. Any other field can be in any part. Elapsed time is **not** required in every part. If the link drops mid-record, the bike discards the partial record.
- **What the app does:** merge fields into the live state as they arrive, without waiting for More Data = 0. If a device always sets More Data = 1, use Average Speed or the speed derived from cadence.

**Rate:** the spec says "typically once per second". The TEB5 sends about 2 per second of each packet type.

**Test vectors.**

| # | Hex | Expected decode | Source |
|---|---|---|---|
| T1 | `44 00 B8 0B B4 00 96 00` | flags 0x0044; 30.00 km/h; 90.0 rpm; 150 W | built from the spec [specs] |
| T2 | `64 03 B8 0B B4 00 08 00 96 00 10 00 FF FF FF 8C` | flags 0x0364; 30.00 km/h; 90.0 rpm; resistance 8 (2 bytes); 150 W; total energy 16 kcal; per-hour and per-minute not available; HR 140 | built from the spec |
| T3 | `64 03 B8 0B B4 00 08 96 00 10 00 FF FF FF 8C` | Same as T2, but 15 bytes = L2 − 1, so resistance is uint8 = 8. | built from the spec |
| T4 | `C5 00 B4 00 96 00 C8 00` | flags 0x00C5 (More Data set); no speed; 90.0 rpm; 150 W; average 200 W | built from the spec |
| T5 | `64 02 0C 06 78 00 66 01 4B 00 00 00 00` | **Real TEB1 frame (`Sport01-8151`).** flags 0x0264; 15.48 km/h; 60.0 rpm; resistance 358 (junk); 75 W; HR 0 → null. The 2 extra bytes are ignored. With 1-byte resistance, power would read 19 201 W. | QZ #3814 log [H] |
| T6 | `54 0B 98 03 48 00 F2 3F 00 07 00 37 01 FF FF FF 00 97 0A` | **Real TEB5 frame.** flags 0x0B54; 9.20 km/h; 36.0 rpm; 16 370 m; 7 W; 311 kcal; per-hour and per-minute not available; HR 0 → null; elapsed 2711 s | QZ log 2026-07-11 [H] |
| T7 | `21 00 14 00` | **Real TEB5 frame.** flags 0x0021 (More Data set, resistance only); resistance 20, read as 2 bytes because the length equals L2 | QZ log [H] |
| T8 | `54 0B 00 00 00 00 00 00 00 00 00 00 00 FF FF FF 00 00 00` | **Real TEB5 frame at rest.** All values 0; HR null; elapsed 0 | QZ log L6 [H] |

### 2.3 FTMS Cross Trainer Data 0x2ACE (notify): fallback, and a copy of the TEB5's data [H]

The flags take **3 bytes** (24 bits): `getUint16(0, true) | getUint8(2) << 16`.

| Bit | Fields, in order | Type | Unit |
|---|---|---|---|
| 0 (0 = present) | Instantaneous Speed | uint16 | 0.01 km/h |
| 1 | Average Speed | uint16 | 0.01 km/h |
| 2 | Total Distance | uint24 | m |
| 3 | Steps per Minute; Average Step Rate | uint16 × 2 | steps/min (0xFFFF = not available). **The step rate is the cadence in rpm on Toputure** [M] |
| 4 | Stride Count | uint16 | skip |
| 5 | Positive Elevation Gain; Negative Elevation Gain | uint16 × 2 | skip |
| 6 | Inclination; Ramp Angle | sint16 × 2 | skip |
| 7 | Resistance Level | sint16, or uint8 by the same length rule as §2.2 | The 2017 XML scales it by **0.1**, but **Toputure sends whole levels: do not scale.** Prefer the level from 2AD2 ([osv] #4, [spv] B4). |
| 8 | Instantaneous Power | sint16 | W |
| 9 | Average Power | sint16 | W |
| 10 | Total Energy; Energy per Hour; Energy per Minute | uint16, uint16, uint8 | kcal (not available = 0xFFFF / 0xFFFF / 0xFF) |
| 11 | Heart Rate | uint8 | bpm |
| 12 | MET | uint8 | 0.1 |
| 13 | Elapsed Time | uint16 | s |
| 14 | Remaining Time | uint16 | s |
| 15 | Movement Direction (a flag, no field) | | |
| 16–23 | Reserved | | |

| # | Hex | Decode |
|---|---|---|
| T9 | `0C 29 00 98 03 F2 3F 00 24 00 24 00 07 00 00 97 0A` | flags 0x00290C. 9.20 km/h; 16 370 m; step rate 36 (= 36 rpm); average step rate 36; 7 W; HR 0 → null; elapsed 2711 s |
| T10 | `81 04 00 14 00 37 01 FF 00 FF` | flags 0x000481 (More Data set, resistance, energy). Resistance 20, read as 2 bytes; a spec-following parser would show 2.0. Total energy 311 kcal. Energy per hour is 0x00FF, a quirk to ignore. Energy per minute not available. |

### 2.4 Feature, resistance range, training status and machine status [H]

**0x2ACC Fitness Machine Feature** (read, 8 bytes):
- **Layout:** a uint32 of machine features at offset 0, then a uint32 of target-setting features at offset 4.
- **Machine-feature bits used:** 1 cadence, 2 total distance, 7 resistance level, 9 expended energy, 10 heart rate, 12 elapsed time, 14 power measurement.
- **Target-setting bits:** 2 resistance target, 3 power target, 13 indoor-bike simulation.
- **Treat these as hints only:** budget bikes claim more than they do.

**0x2AD6 Supported Resistance Level Range** (read). Choose the layout from `byteLength`:
- **6 bytes** (the older form, which devices actually send): sint16 minimum, sint16 maximum, uint16 increment, each in units of 0.1. Example: `0A 00 A0 00 0A 00` = levels 1.0–16.0 in steps of 1.0 (constructed). VéloQuest decodes the TEB5's value as 1–32 in steps of 1.
- **3 bytes** (the current spec): uint8 minimum, maximum and increment. The spec's scaling note contradicts itself, so treat the values as whole levels.
- **Any other length:** log it and ignore it.

Use the range for the level stepper and for plausibility checks, clamped to 1–32. With no 2AD6, use 1–16.

**0x2AD3 Training Status** (read/notify):
- **Layout:** a uint8 of flags (bit 0: a status string is present; bit 1: an extended string), a uint8 status, then an optional UTF-8 string.
- **Status values:** 0x01 Idle, 0x0D Manual Mode (Quick Start), 0x0E Pre-Workout, 0x0F Post-Workout. The full table is in [specs] §2.7.
- **Example:** the TEB5 sends `01 0D`.
- **Use:** diagnostics only.

**0x2ADA Machine Status** (notify): an opcode byte, then a parameter.

| Opcode | Meaning | Parameter |
|---|---|---|
| 0x01 | Reset | none |
| 0x02 | Stopped or paused by the user | uint8: 01 stop, 02 pause |
| 0x04 | Started or resumed by the user | none |
| 0x07 | Target resistance changed | uint8 × 0.1 in FTMS v1.0, sint16 × 0.1 in v1.0.1. Decide by total length: 2 bytes or 3 ([osv] #5). |
| 0x08 | Target power changed | sint16, W |
| 0x12 | Simulation parameters changed | the same 6 bytes as Control Point opcode 0x11 |
| 0xFF | **Control permission lost** | none |

Use these messages for diagnostics only. If 0xFF arrives after the start sequence, do nothing unless the data stops.

### 2.5 FTMS Control Point 0x2AD9: used only for the no-data start sequence [H]

- **Format:** write an opcode followed by its parameters. The bike answers with an indication: `80 <opcode> <result> [parameters]`.
- **Result codes:** 01 success, 02 opcode not supported, 03 invalid parameter, 04 operation failed, 05 control not permitted.
- **Rejected writes:** some errors reject the write promise itself, with no indication:
  - 0xFD: indications are not enabled.
  - 0xFE: a procedure is already in progress.
- **Rules:**
  1. **Turn on indications first,** with `startNotifications()`; Chrome then writes 0x0002 to the descriptor.
  2. Use **write-with-response**, as the spec requires.
  3. Send **one command at a time.**
  4. Request Control (`00`) must succeed before any other opcode, Start included.
  5. **Control lasts until** a disconnect, a Reset (`01`) or Machine Status 0xFF.
  6. **Timeout:** the protocol spec times out 30 s after the **write**. Budget bikes may never answer, so give up quietly after 5 s.
  7. **Encryption:** the control point needs an encrypted link. On a bike that is not bonded, this can make Android show a pairing dialog. The user's bike is bonded.
- **What the app sends:** only `00`, then `07`.
- **Reference only, not used on the TEB6:**
  - `04` Set Target Resistance: the spec form is uint8 in units of 0.1, so level 7 is `04 46` and the highest value is 25.5. Real bikes also accept sint16 in tenths (`04 46 00`) or the raw level as uint8 (`04 07`).
  - `05` target power: sint16, W.
  - `08 01` stop, `08 02` pause.
  - `11` simulation: sint16 wind (0.001 m/s), sint16 grade (0.01 %), uint8 rolling resistance (0.0001), uint8 wind resistance (0.01).

### 2.6 Heart Rate Measurement 0x2A37 [H]

The first byte holds flags:

| Bit(s) | Meaning |
|---|---|
| 0 | Format of the HR value: 0 = uint8, 1 = uint16 |
| 1–2 | Sensor contact: `10` = supported but no contact (store null); `11` = contact; `00` or `01` = not supported (accept any non-zero value) |
| 3 | An energy field is present: uint16, kJ |
| 4 | RR intervals are present: n × uint16, in units of 1/1024 s |

Test vectors:
- `06 48` → 72 bpm, contact.
- `16 48 40 03` → 72 bpm, contact, RR interval 812.5 ms.
- `00 43` → 67 bpm (TEB5 grips; contact detection not supported).
- `00 00` → null.

### 2.7 Cycling Speed and Cadence 0x2A5B and Cycling Power 0x2A63: optional [H]

**0x2A5B (CSC):**
- **Flags:** one byte. Bit 0: wheel data present; bit 1: crank data present.
- **Wheel data:** uint32 revolutions, then a uint16 event time in 1/1024 s.
- **Crank data:** uint16 revolutions, then a uint16 event time in 1/1024 s.

**0x2A63 (Cycling Power):**
- **Fixed part:** 2 bytes of flags, then instantaneous power as sint16 W at offset 2.
- **Optional fields, in order:**
  - bit 0: pedal balance (uint8);
  - bit 2: accumulated torque (uint16);
  - bit 4: wheel data (uint32 revolutions + uint16 time in **1/2048 s**);
  - bit 5: crank data (uint16 revolutions + uint16 time in 1/1024 s);
  - bit 6: extreme forces (2 × sint16);
  - bit 7: extreme torques (2 × sint16);
  - bit 8: extreme angles (3 bytes);
  - bits 9 and 10: top and bottom dead-spot angles (uint16 each);
  - bit 11: accumulated energy (uint16, kJ).

**Cadence from crank data:**
- Compute `dRev = (rev − pRev) & 0xFFFF`, `dT = (t − pT) & 0xFFFF` and `rpm = dRev × 61440 / dT`.
- If dT = 0 there is no new crank event: keep the last value and start a staleness timer. Report 0 rpm once the gap exceeds clamp(2.5 × the last revolution period, 2 s, 6 s).
- Restart the calculation on the first sample, after a gap of 64 s or more, and after a reconnect.
- Discard values above 250 rpm.

Test vectors:
- CSC `03 00 10 00 00 00 04 10 00 00 08` → wheel 4096 revolutions at 1.000 s; crank 16 revolutions at 2.000 s.
- Cycling Power `20 00 C8 00 D2 04 00 80` → 200 W; crank 1234 revolutions at 32.000 s.

### 2.8 Device Information and Battery

- **Device Information** strings are UTF-8; strip any trailing NUL. Budget modules often report the Bluetooth module rather than the bike.
- **Battery** (0x2A19) is a uint8 from 0 to 100. Show it on the Bike card. Hide it when it reads 0 [M].

### 2.9 FitShow UART protocol

**2.9.1 Transport** [H from the spec; M for the TEB6].
- **Characteristics:** service 0xFFF0; FFF1 sends from the module to the app (notify), FFF2 receives from the app (write without response). Alternative pairs: FFE0 (FFE4 / FFE1) and AE00 (AE02 / AE01).
- **Writes:** each write must be under 20 bytes.
- **Polling timing:** at most **250 ms between frames**; send the next frame as soon as a valid reply arrives. The official app polls status 3 times a second.
- **Disconnects:** the module "can" send STOP to the console when the app's link drops, so the console's counters may reset after a disconnect.

**2.9.2 Frame format** [H]:
- **Layout:** `02 | CMD | [SUB] | DATA… | FCS | 03`.
- **Checksum:** FCS is the XOR of every byte between STX and FCS (CMD, SUB and DATA).
- **Data sizes:** multi-byte data is little-endian. "W" means 2 bytes and "L" means 4 bytes.
- **Validation:** `b[0] = 0x02`, `b[n−1] = 0x03`, and XOR(`b[1..n−3]`) = `b[n−2]`.
- **Splitting frames:** byte 0x03 can occur inside data (for example the speed bytes `98 03`), so **never split frames on 0x03**. Treat each notification as one frame; all 921 TEB5 frames in the logs were.
- **Unknown commands:** a well-formed but unknown command is echoed back.
- **Spec typo:** the PDF prints FCS 0x40 for `41 02`; the correct value is **0x43**.

**2.9.3 What the app may send (read-only polls only).**

| Purpose | Bytes |
|---|---|
| Status poll | `02 42 42 03` |
| Ride-data poll | `02 43 01 42 03` |
| Device parameters | `02 41 02 43 03` |

**Never send these state-changing frames:**
- `44 01` Ready (resets the console's data), `44 02` Start, `44 03` Pause, `44 04` Stop;
- `44 05` set level and incline, `44 06` step the level;
- `44 0A` user data, `44 0B` mode, `44 0C` feature enable;
- `41 04` set the clock, `50 00` model query.

**2.9.4 Replies.**

**0x42 status frame** (15 bytes while running or paused):

| Byte | Field | Type | Unit |
|---|---|---|---|
| 0, 1 | `02`, `42` | | |
| 2 | status | uint8 | 0 idle; 1 starting (followed by a countdown byte); **2 running; 3 paused** (data fields follow); 20 sleep; 21 fault (followed by a code). The spec does not say whether 20/21 are decimal or hex, so treat any status other than 2 or 3 as "no data". |
| 3–4 | speed | uint16 | 0.01 km/h |
| 5 | resistance level | uint8 | level |
| 6–7 | cadence | uint16 | **whole rpm** (not 0.5 rpm) |
| 8 | heart rate | uint8 | bpm (0 = none) |
| 9–10 | power | uint16 | **0.1 W** |
| 11 | incline | uint8 | not used |
| 12 | segment | uint8 | not used |
| 13 | FCS | | |
| 14 | `03` | | |

Parse the data fields only when the length is 15 and the status is 2 or 3.

**0x43 01 ride-data frame** (13 bytes):

| Bytes | Field | Type | Unit |
|---|---|---|---|
| 3–4 | time | uint16 | s |
| 5–6 | distance | uint16 | If bit 15 is set: (value & 0x7FFF) × 10 m. Otherwise metres. A device may set bit 15 from the start. |
| 7–8 | energy | uint16 | The spec gives no unit. The TEB5 uses 0.1 kcal [M]. |
| 9–10 | count | uint16 | sensor (pedal) revolutions |
| 11, 12 | FCS, `03` | | |

**0x41 02 parameters frame** (9 bytes):
- byte 3: maximum resistance level;
- byte 4: maximum incline;
- byte 5: configuration (bit 0 imperial, bit 1 pause supported, bits 4–7 negative incline range);
- byte 6: number of program segments.

**Acknowledgements seen** (ignore them): `02 44 02 46 03` (start), `02 44 05 41 03` (set level), and `02 44 44 03` (meaning unknown).

| # | Frame | Decode |
|---|---|---|
| F1 | `02 42 02 98 03 14 24 00 00 48 00 00 00 A3 03` | running; 9.20 km/h; level 20; 36 rpm; no HR; 7.2 W; checksum 0xA3 correct |
| F2 | `02 43 01 97 0A 65 86 2B 0C DF 0E CA 03` | 2711 s; 0x8665 → 1637 × 10 = 16 370 m; energy 3115 (311.5 kcal in 0.1 kcal units); 3807 revolutions; checksum 0xCA correct |
| F3 | `02 43 01 00 00 00 80 00 00 00 00 C2 03` | at rest: 0 s; 0x8000 → 0 m (bit 15 set from the start); 0; 0 |
| F4 | `02 41 02 20 00 02 00 61 03` | maximum level 32; maximum incline 0; configuration 0x02 (pause supported); 0 segments |
| F5 | `02 42 02 00 00 10 00 00 00 00 00 00 00 50 03` | running; 0 km/h; level 16; 0 rpm; 0 W |

**2.9.5 Other UART protocols.** By QZ's map of first bytes on FFF1, frames starting `F0 …` are iConsole. The Sport02 sends 20-byte frames that start and end with `AA`; byte 3 seems to be cadence [L]. **Log these only; do not parse them.**

### 2.10 Merging sources and handling quirks

**Live state.** For each field, keep the latest value from each source with a `Date.now()` timestamp. At every 1-second tick, use the **highest-priority source whose value is fresh**: at most 3 s old, or 5 s for HR. A lower-priority source is used only when every higher one is stale.

| Field | Sources, highest priority first | Valid range |
|---|---|---|
| cadence (rpm) | 2AD2 instantaneous cadence → 2ACE step rate → FitShow 0x42 cadence → crank data from 2A5B or 2A63 → 2AD2 average cadence | 0–200 (0 is valid) |
| speed (km/h) | 2AD2 instantaneous speed → 2AD2 average speed → 2ACE → FitShow 0x42 → cadence × the learned ratio | 0–80 |
| bike power (W) | 2AD2 → 2ACE → FitShow 0x42 (÷ 10) → 2A63 | Negative becomes 0; above 2000 is invalid. Used for diagnostics, or when the user picks it. |
| HR (bpm) | external strap 2A37 → bike 2A37 → 2AD2 HR → FitShow 0x42 HR → 2ACE HR | 30–230. A value of 0, or "no contact", is null. |
| level | **The user's input, which sticks.** A bike value replaces it only when that value **changes** and is in range. Bike sources in order: 2AD2 → FitShow byte 5 → 2ACE. | inside [rMin, rMax] |
| bike distance (m) | 2AD2 → 2ACE → FitShow 0x43 | counter rules (§4.1) |
| bike energy (kcal) | 2AD2 total energy → 2ACE → FitShow 0x43 (÷ 10, unit [M]) | counter rules; "not available" values skipped |
| pedal revolutions | FitShow 0x43 count → crank revolutions from 2A5B or 2A63 → the integral of cadence | uint16 deltas |
| bike elapsed time | 2AD2 or 2ACE → FitShow 0x43 time | diagnostics only |

**Quirks and how to handle them.**
- **A record split over two notifications** (TEB5).
  - *Detection:* packets with More Data = 1.
  - *Handling:* merge field by field.
- **2AD2 and 2ACE carry the same data.** QZ issue #4829 reported TEB5 2ACE power packets appearing after about 40 minutes, but the 2026-10-19 log (L6) has them from the first second. Either way, power oscillates if both are used.
  - *Detection:* both characteristics notify.
  - *Handling:* 2AD2 wins each field; 2ACE is used only when the 2AD2 value is stale.
- **Extra trailing bytes** (TEB1 +2, Sport02 +1).
  - *Detection:* the packet is longer than expected.
  - *Handling:* ignore the extra bytes.
- **Junk resistance** (the TEB1's 358), or whole levels where the spec says tenths (the TEB5's 2ACE).
  - *Detection:* out of range, or constant.
  - *Handling:* apply §1.6.3, and **never divide by 10**. open-sx600 divides by 10 by default, which would be wrong here.
- **FTMS HR is 0 while the grips are held** (TEB5).
  - *Detection:* the 2AD2 HR is 0 while 2A37 is non-zero.
  - *Handling:* the priority list already prefers 2A37.
- **Unrealistic bike power:** about cadence ÷ 5 on the TEB5, about 4 × cadence on the Sport02, cadence-only steps on the TEB1.
  - *Detection:* §1.6.3.
  - *Handling:* the default power source is the app's estimate.
- **Speed derived from cadence** (all modules).
  - *Detection:* the ratio test in §1.6.3.
  - *Handling:* label it; the virtual speed is an option.
- **Console counters reset** after a disconnect (the FitShow STOP), after sleep, or when M is held 3 s.
  - *Detection:* a counter goes down and is not near its wrap point.
  - *Handling:* take a new baseline. The app's own totals are authoritative.
- **The console sleeps after 4 minutes idle.**
  - *Detection:* notifications stop, or the link drops.
  - *Handling:* pause the ride, keep trying to reconnect, and show "pedal or press M".
- **The first packet after connecting may carry stale totals.**
  - *Detection:* the first packet on each characteristic.
  - *Handling:* use it only as the baseline for counters.
- **Energy per hour sent as 0x00FF** (TEB5).
  - *Handling:* the app never uses the per-hour or per-minute energy fields.
- **Imperial mode on the console** (M held 6 s).
  - *Detection:* unknown whether BLE speed changes.
  - *Handling:* FTMS is always km/h by spec; check on the device.
- **Data at 0 rpm:** the TEB5 keeps sending; the TEB6 is unknown.
  - *Handling:* stale data means "stopped", not "disconnected", unless `gattserverdisconnected` fires.

### 2.11 The app's power estimate for the TEB6 [L]

This adapts QZ's user-tuned model for the TEB5. Accuracy is unverified; the person who reported it said it overestimates at high levels.

```
B(c)  = 0.01243107769·c² + 1.145964912·c − 23.50977444      (W; c = cadence in rpm)
P_est = gain × max(0, B(c)) × k16[level]
k16   = [0.60, 0.68, 0.76, 0.84, 0.92, 1.00, 1.10, 1.20, 1.32, 1.46, 1.62, 1.79, 1.97, 2.12, 2.24, 2.35]   (levels 1..16)
```

- **Where k16 comes from:** it is entries 1, 3, 5, …, 31 of QZ's 32-step TEB5 table, from `ftmsbike.cpp`; the factors were the reporter's guess in QZ issue #4591. No table exists for 16 levels.
- **Gain:** the user setting "Power correction", 50–200 %, default 100 %.
- **When the maximum level is not 16** (for example if 2AD6 reports a different range): use the index round(1 + (level − 1) · 15 / (maxLevel − 1)).
- **Low cadence:** B(c) ≤ 0 below about 17.3 rpm, so P_est = 0 there. If cadence is null, P_est is null.
- **Bookkeeping:** store `powerModel = {id: 'qz-teb5-k32odd-v1', gain, maxLevel}` with every ride. Raw cadence and level are stored too, so power can be recomputed later on request.
- **Test vectors:**

  | Cadence | Level | P_est |
  |---|---|---|
  | 60 rpm | 7 | 99.0 W (B(60) = 90.0 W) |
  | 80 rpm | 1 | 88.6 W (B(80) = 147.7 W) |
  | 60 rpm | 16 | 211.5 W |
  | 17 rpm | any | 0 W |

- **Alternative:** in Bike settings the user can switch the power source to "Bike" (the value the bike reports) or to "None".

### 2.12 Reference code

This is original code, free to reuse. It needs no bundler.

```js
// --- bounded little-endian reader: once a field doesn't fit, all later reads return undefined
export function reader(dv, start) {
  let o = start, bad = false;
  const take = k => { if (bad || o + k > dv.byteLength) { bad = true; return -1; } const p = o; o += k; return p; };
  return {
    u8()  { const p = take(1); return p < 0 ? undefined : dv.getUint8(p); },
    u16() { const p = take(2); return p < 0 ? undefined : dv.getUint16(p, true); },
    s16() { const p = take(2); return p < 0 ? undefined : dv.getInt16(p, true); },
    u24() { const p = take(3); return p < 0 ? undefined : dv.getUint16(p, true) | (dv.getUint8(p + 2) << 16); },
    skip(k) { take(k); },
    get truncated() { return bad; },
  };
}
const div = (v, d) => (v === undefined ? undefined : v / d);

// --- Indoor Bike Data 0x2AD2
const IBD = [[0x2,2],[0x4,2],[0x8,2],[0x10,3],[0x20,0],[0x40,2],[0x80,2],[0x100,5],[0x200,1],[0x400,1],[0x800,2],[0x1000,2]];
const ibdLen = (f, rb) => IBD.reduce((n, [m, s]) => n + (f & m ? (m === 0x20 ? rb : s) : 0), 2 + (f & 1 ? 0 : 2));
export function parseIBD(dv) {
  if (dv.byteLength < 2) return null;
  const f = dv.getUint16(0, true);
  const rb = (f & 0x20) && dv.byteLength === ibdLen(f, 2) - 1 ? 1 : 2;      // resistance width by length
  const rd = reader(dv, 2), r = { flags: f, more: !!(f & 1), resBytes: rb };
  if (!(f & 1))   r.speedKmh   = div(rd.u16(), 100);                         // bit 0 inverted
  if (f & 0x2)    r.avgSpeedKmh = div(rd.u16(), 100);
  if (f & 0x4)    r.cadenceRpm = div(rd.u16(), 2);
  if (f & 0x8)    r.avgCadenceRpm = div(rd.u16(), 2);
  if (f & 0x10)   r.distanceM  = rd.u24();
  if (f & 0x20)   r.resistanceRaw = rb === 2 ? rd.s16() : rd.u8();           // never scale for Toputure
  if (f & 0x40)   r.powerW     = rd.s16();
  if (f & 0x80)   r.avgPowerW  = rd.s16();
  if (f & 0x100) { const t = rd.u16(); rd.skip(3); r.totalKcal = t === 0xFFFF ? null : t; }
  if (f & 0x200) { const h = rd.u8(); r.heartRate = h ? h : null; }          // 0 = no grip contact
  if (f & 0x400)  r.met        = div(rd.u8(), 10);
  if (f & 0x800)  r.elapsedS   = rd.u16();
  if (f & 0x1000) r.remainingS = rd.u16();
  r.truncated = rd.truncated;
  r.extraBytes = Math.max(0, dv.byteLength - ibdLen(f, rb));                  // TEB1 sends 2 extra
  return r;
}

// --- Cross Trainer Data 0x2ACE (fallback); same reader, 24-bit flags
const CTD = [[0x2,2],[0x4,3],[0x8,4],[0x10,2],[0x20,4],[0x40,4],[0x80,0],[0x100,2],[0x200,2],[0x400,5],[0x800,1],[0x1000,1],[0x2000,2],[0x4000,2]];
const ctdLen = (f, rb) => CTD.reduce((n, [m, s]) => n + (f & m ? (m === 0x80 ? rb : s) : 0), 3 + (f & 1 ? 0 : 2));
export function parseCTD(dv) {
  if (dv.byteLength < 3) return null;
  const f = dv.getUint16(0, true) | (dv.getUint8(2) << 16);
  const rb = (f & 0x80) && dv.byteLength === ctdLen(f, 2) - 1 ? 1 : 2;
  const rd = reader(dv, 3), r = { flags: f, more: !!(f & 1) };
  if (!(f & 1))   r.speedKmh = div(rd.u16(), 100);
  if (f & 0x2)    rd.skip(2);
  if (f & 0x4)    r.distanceM = rd.u24();
  if (f & 0x8)  { const s = rd.u16(); rd.skip(2); r.cadenceRpm = s === 0xFFFF ? null : s; } // step rate = rpm on Toputure
  if (f & 0x10)   rd.skip(2);
  if (f & 0x20)   rd.skip(4);
  if (f & 0x40)   rd.skip(4);
  if (f & 0x80)   r.resistanceRaw = rb === 2 ? rd.s16() : rd.u8();   // whole levels on Toputure: do not ×0.1
  if (f & 0x100)  r.powerW = rd.s16();
  if (f & 0x200)  rd.skip(2);
  if (f & 0x400){ const t = rd.u16(); rd.skip(3); r.totalKcal = t === 0xFFFF ? null : t; }
  if (f & 0x800){ const h = rd.u8(); r.heartRate = h ? h : null; }
  if (f & 0x1000) rd.skip(1);
  if (f & 0x2000) r.elapsedS = rd.u16();
  r.truncated = rd.truncated;
  return r;
}

// --- FitShow
export const fsFrame = bytes => new Uint8Array([0x02, ...bytes, bytes.reduce((a, b) => a ^ b, 0), 0x03]);
export const FS_POLL_STATUS = fsFrame([0x42]);        // 02 42 42 03
export const FS_POLL_DATA   = fsFrame([0x43, 0x01]);  // 02 43 01 42 03
export const FS_GET_PARAMS  = fsFrame([0x41, 0x02]);  // 02 41 02 43 03
export function parseFitShow(dv) {
  const b = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength), n = b.length;
  if (n < 4 || b[0] !== 0x02 || b[n - 1] !== 0x03) return { kind: 'foreign' };          // e.g. Sport02 'AA…AA'
  let x = 0; for (let i = 1; i < n - 2; i++) x ^= b[i];
  if (x !== b[n - 2]) return { kind: 'badchecksum' };
  const w = i => b[i] | (b[i + 1] << 8);
  if (b[1] === 0x42) return (n === 15 && (b[2] === 2 || b[2] === 3))
    ? { kind: 'status', status: b[2], speedKmh: w(3) / 100, level: b[5], cadenceRpm: w(6),
        heartRate: b[8] || null, powerW: w(9) / 10 }
    : { kind: 'status', status: b[2] };
  if (b[1] === 0x43 && b[2] === 0x01 && n === 13) { const d = w(5);
    return { kind: 'data', timeS: w(3), distanceM: d & 0x8000 ? (d & 0x7fff) * 10 : d,
             energyRaw: w(7) /* 0.1 kcal on TEB5 [M] */, revs: w(9) }; }
  if (b[1] === 0x41 && b[2] === 0x02 && n === 9)
    return { kind: 'params', maxLevel: b[3], maxIncline: b[4], config: b[5], segments: b[6] };
  return { kind: 'other', cmd: b[1] };
}

// --- estimated power (§2.11)
const K16 = [0.60,0.68,0.76,0.84,0.92,1.00,1.10,1.20,1.32,1.46,1.62,1.79,1.97,2.12,2.24,2.35];
export function estPower(rpm, level, gain = 1, maxLevel = 16) {
  if (!Number.isFinite(rpm) || !Number.isFinite(level)) return null;
  const idx = maxLevel === 16 ? Math.round(level) : Math.round(1 + (level - 1) * 15 / (maxLevel - 1));
  const k = K16[Math.min(16, Math.max(1, idx)) - 1];
  return Math.max(0, 0.01243107769 * rpm * rpm + 1.145964912 * rpm - 23.50977444) * k * gain;
}
```

---

## 3. Web Bluetooth and PWA patterns

### 3.1 What the platform offers (November 2026)

- **Chrome versions:**
  - Chrome 158 is the stable release on Android (2026-11-17). Chrome 159.0.8154.33 shipped to Android on 2026-11-24.
  - Current Chrome needs Android 10 or later (since Chrome 139). [H]
- **Available in stable Chrome:**
  - `requestDevice` with `services`, `name`, `namePrefix` or `manufacturerData` filters;
  - `acceptAllDevices`, `optionalServices` and `exclusionFilters` (Chrome 114);
  - explicit `writeValueWithResponse` and `writeValueWithoutResponse` (Chrome 85);
  - notifications, indications and the `gattserverdisconnected` event. [H]
- **Not available:**
  - `serviceData` filters: a filter containing only `serviceData` throws a TypeError; next to other keys it is ignored.
  - `getDevices()` and `forget()`: behind a flag. Chromestatus 4797798639730688 (updated 2026-09-14) targets Chrome 169, about 2027-05-11.
  - `watchAdvertisements()`: "No longer pursuing". `requestLEScan()` is behind a flag.
  - Web Bluetooth in workers or service workers, in Android WebView, and in Chrome on iOS. [H]
- **Secure context required:** `https://`, `http://localhost`, `127.0.0.1` or `*.localhost`. [H]

### 3.2 Choosing the bike: `requestDevice` options

```js
export const OPTIONAL_SERVICES = [
  0x1826, // fitness_machine (FTMS)
  0xfff0, // FitShow UART (FFF1 notify / FFF2 write)
  0xffe0, // FitShow-style alt UART (FFE4 / FFE1)
  0xae00, // FitShow-style alt UART (AE02 / AE01)
  0x180d, // heart_rate
  0x180a, // device_information  (never request 0x2A25 serial: blocklisted)
  0x180f, // battery_service
  0x1816, // cycling_speed_and_cadence
  0x1818, // cycling_power
];
export const BIKE_FILTERS = [
  { services: [0x1826] },          // every Toputure module seen so far advertises FTMS
  { namePrefix: 'Toputure' },      // "Toputure TEB6", "Toputure-TEB4"  (case-sensitive!)
  { namePrefix: 'TOPUTURE' },      // casing hedge
  { namePrefix: 'Sport0' },        // Z-Sport identities "Sport01-xxxx", "Sport02-xxxx"
];
connectBtn.addEventListener('click', () => {
  const p = navigator.bluetooth.requestDevice(showAll
    ? { acceptAllDevices: true, optionalServices: OPTIONAL_SERVICES }
    : { filters: BIKE_FILTERS, optionalServices: OPTIONAL_SERVICES });
  unlockCues();            // same tap: create/resume AudioContext + speak '' (activation is not consumed)
  p.then(onBikePicked, onPickError);
});
```

The same services as lowercase 128-bit strings: `00001826-…`, `0000fff0-…`, `0000ffe0-…`, `0000ae00-…`, `0000180d-…`, `0000180a-…`, `0000180f-…`, `00001816-…`, `00001818-…`. Each ends in `-0000-1000-8000-00805f9b34fb`. Numbers work in Chrome; strings are more portable.

**Rules** [H unless marked]:
- **User gesture:** `requestDevice()` needs a user gesture that is less than 5 s old. Call it **first** in the click handler, before any `await`. It does not use up the gesture, so audio and speech can be unlocked in the same handler.
- **Filter logic:** the filters combine with OR; the criteria inside one filter combine with AND.
- **Name matching:**
  - `namePrefix` is **case-sensitive** and must match from the first character. The old sample `'TEB'` can never match "Toputure TEB6".
  - Chrome matches the device's **own name** (Android `getName()`), never a label the user typed in Android settings.
- **Avoid an exact `name` filter.** Android's own scan checks it against the name the bike *advertises*, so it fails if the bike advertises a shortened name or none.
- **Accessible services:** only services in `filters[].services` or `optionalServices` can ever be used. With `acceptAllDevices`, every service must be in `optionalServices`.
- **UUID formats:** UUIDs are numbers, lowercase 128-bit strings, or standard names such as `'fitness_machine'`. Hex strings such as `'0x1826'` or `'2AD2'`, and uppercase strings, throw a TypeError.
- **Blocked IDs:** never use 0x2A25 (serial number) or the TI OAD service `f000ffc0-0451-4000-b000-000000000000`. A blocked UUID inside a filter throws SecurityError.
- **The bike must be advertising to appear in the chooser.**
  - A bonded bike that is not advertising is **not** listed (crbug 387371131).
  - The bike stops advertising while another app is connected, and while the console sleeps.
- **Android permissions:**
  - Android 12 and later: Chrome needs the "Nearby devices" permission; Location services do not need to be on.
  - Android 10–11: Chrome needs the Location permission **and** Location switched on.
  - The permissions belong to the Chrome app, including when it runs as an installed app.
- **Chooser behaviour:** it scans for 60 s. `navigator.bluetooth.getAvailability()` reports whether an adapter exists, not whether Bluetooth is switched on.

**Error handling.** Only the chooser's errors may be told apart by their message text. **Never branch on GATT error text.**

| `err.name` | Message contains | Meaning | UI |
|---|---|---|---|
| NotFoundError | "cancelled" | The user closed the chooser. | No dialog; a small hint, "No bike selected". |
| NotFoundError | "permission" | Nearby devices (Android 12+) or Location (Android 10–11) was permanently denied. | Settings path: Android Settings → Apps → Chrome → Permissions. |
| NotFoundError | anything else | No adapter, or an unsupported browser. | "Unsupported" card. |
| SecurityError | "gesture" | `requestDevice` was called more than 5 s after the tap. | Programming bug. |
| SecurityError | "optionalServices" / "blocklisted" | The service is not listed, or is blocked. | Programming bug. |
| TypeError | | Bad UUID format or a bad combination of options. | Programming bug. |
| NetworkError | "Connection attempt failed" | **Every** Android connection failure looks like this; the cause is hidden (crbug 578191). | Retry with the same increasing delays for all failures. |
| NetworkError | "no longer in range" | A device that is not bonded and has not been seen for 180 s. | Needs `requestDevice()` again, which needs a tap. |
| NetworkError | "GATT Server is disconnected" | The link is down. | Reconnect, then fetch everything again. |
| NetworkError or NotSupportedError | "already in progress" or "failed for unknown reason" | Two GATT operations overlapped, or the link is dying. | Fix the queue, or reconnect. |
| AbortError | "cancelled" | Our own `disconnect()` cancelled a pending connection attempt. | Expected. |
| InvalidStateError | "no longer exists" | A characteristic object from before a reconnect. | Fetch it again. |

### 3.3 Connecting and reconnecting [H for platform behaviour; L for the timing constants]

**Connection states:** `idle → choosing → connecting → setting-up → live ⇄ stale`. On a drop: `live → reconnecting → setting-up → live`. After about 60 s of failures: `reconnecting → failed`; a banner appears, and retries continue.

```
connect():
  if (inFlight) return inFlight            // a 2nd gatt.connect() is queued by Chrome and settles with the 1st
  inFlight = withTimeout(device.gatt.connect(), 20_000)
  on failure/timeout: device.gatt.disconnect()   // cancels a pending attempt -> AbortError; fires NO event
                      scheduleRetry()
  on success: queue = new GattQueue(); await setup(server)  // §3.5, each op <= 10 s
              setup error -> intentional = true; device.gatt.disconnect(); scheduleRetry()
              state = 'live'; attempt = 0
on 'gattserverdisconnected':
  if (intentional) { intentional = false; return }
  state = 'reconnecting'; ride -> Paused(signal); cue('disconnected'); scheduleRetry()
scheduleRetry(): delay = [1, 2, 4, 8, 15][min(attempt++, 4)] s, then every 15 s;
                 retry at once on visibilitychange -> visible and on a [Reconnect] tap
after about 60 s of failures: "Can't reach the bike" banner [Reconnect now] [Finish ride]; keep retrying
on "no longer in range": stop silent retries; show [Find bike], which calls requestDevice() from the tap
```

- **Why the delays stop growing at 15 s** (UX research suggested up to 30 s):
  - The console wakes when the rider pedals, and an Android connection attempt itself waits up to about 20 s.
  - With a 15 s cap, an attempt is running about half the time, so data returns within about 15 s of waking the bike. [L]
- **Watchdog.** If no notification arrives for 30 s while connected, do a health check: read 0x2A19 or 0x2AD3 through the queue. If the read fails, disconnect and reconnect.
  - Do not reconnect only because data is quiet. The TEB5 keeps sending at 0 rpm; the TEB6 is unknown.
- **Keep the `BluetoothDevice` object for the life of the page.**
  - Do not disconnect after a ride; the next ride then starts with no taps.
  - Keep an "intentional" flag so the app can ignore the `gattserverdisconnected` that its own `disconnect()` causes.
- **Bonding:**
  - The bike is bonded in Android settings. Chrome keeps bonded devices in its cache beyond the 180 s limit, so silent reconnects work even after long pauses.
  - If connecting or authentication keeps failing, or the bike never appears, go to Android Settings → Bluetooth → the bike → **Forget**, then try again.
  - After forgetting, a bike that has not been seen for 180 s needs the chooser again.
  - Toputure's FAQ and QZ's docs both advise against pairing the bike in Android settings at all [M].

### 3.4 The GATT operation queue [H]

Android allows **one GATT operation at a time per connection**, and Chrome does not queue operations across characteristics.
- A second operation on the **same** characteristic fails with NetworkError "GATT operation already in progress".
- An overlapping operation on a **different** characteristic fails with NotSupportedError "GATT operation failed for unknown reason".
- `startNotifications()` writes a descriptor, so it counts as an operation too.

```js
export const withTimeout = (p, ms, what = 'op') => { let t; return Promise.race([p, new Promise((_, rej) =>
  t = setTimeout(() => rej(new Error(`${what} timed out`)), ms))]).finally(() => clearTimeout(t)); };
export class GattQueue {
  #tail = Promise.resolve();
  run(op, ms = 10_000) { const p = this.#tail.then(() => withTimeout(op(), ms)); this.#tail = p.catch(() => {}); return p; }
}
```

**Everything goes through the queue:** `getPrimaryService(s)`, `getCharacteristic(s)`, `readValue`, `write*`, `startNotifications` and `stopNotifications`. Never call `Promise.all` on GATT operations. After a timeout the operation may still be pending inside Chrome, so recover by disconnecting and reconnecting. Create a new queue for each connection.

### 3.5 Setup after connecting

Run these steps through the queue, in this order:
1. `getPrimaryServices()`, then `getCharacteristics()` on each relevant service. Build a map from UUID to characteristic and properties.
2. Reads, best effort: 2ACC, 2AD6 and 2AD3; the Device Information strings (never 0x2A25); 2A19.
3. For each characteristic below, **add the event listener first**, then `startNotifications()`, one at a time:
   - 2AD2, 2ACE;
   - 2A37;
   - FFF1 (or FFE4 or AE02);
   - 2A5B, 2A63;
   - 2AD3 and 2ADA (if they notify);
   - 2A19 (if it notifies).

   Chrome writes 0x0001 (notify) when the characteristic supports notify, otherwise 0x0002 (indicate). It fails unless there is exactly one CCCD. Never write CCCDs directly; that is blocked.
4. **Do not touch 2AD9:** no `startNotifications()` and no writes, unless the start sequence in §1.5 runs.
5. Start the no-data timer (§1.5).

### 3.6 Handling notifications [H]

- **Read `event.target.value` synchronously** at the top of the handler. Each notification replaces it with a new DataView.
- In the handler:
  1. Stamp the value with `Date.now()`.
  2. Push a copy of the raw bytes into the diagnostics ring buffer (cap it at about 5 000 entries).
  3. Parse it and merge it into the live state.
- No `await` in the handler.
- A successful `readValue()` also fires `characteristicvaluechanged`, so the handlers must accept read results too.
- **After a reconnect every old object is dead** (InvalidStateError). Fetch services and characteristics again, add the listeners again and subscribe again.

### 3.7 Keeping a ride alive

- **Screen Wake Lock:**
  - Request it when the ride screen opens and re-request it on `visibilitychange` → visible.
  - Listen for `release`; it is released automatically whenever the page is hidden.
  - Wrap the request in try/catch and show: "Screen may turn off. Increase the screen timeout in Android settings." Do not blame battery saver: Chrome's wake-lock code has no such check [wbv].

  ```js
  let wl = null, wantAwake = false;
  export async function keepAwake(on) { wantAwake = on;
    try { if (on && !wl && document.visibilityState === 'visible') { wl = await navigator.wakeLock.request('screen');
            wl.addEventListener('release', () => { wl = null; }); }
          if (!on && wl) { await wl.release(); wl = null; } }
    catch { showToast(t('wakelock.failed')); } }
  document.addEventListener('visibilitychange', () => { if (wantAwake && document.visibilityState === 'visible') keepAwake(true); });
  ```

- **When the page is hidden:**
  - Timers run at most once a second.
  - **After about 1 minute hidden, the page is frozen** (`kStopInBackground`, 1-minute delay). No JavaScript runs: no notification handlers, no timers, no IndexedDB writes.
  - The only exception is a page that played audible sound in the last 30 s. Do not rely on that.
  - An open GATT connection does **not** prevent freezing, and workers freeze too. [H]
- **Clocks:**
  - Stamp samples with `Date.now()`. `performance.now()` stops while the phone is suspended.
  - Compute ticks from timestamps, never from counting timer callbacks. Detect gaps as described in §4.1.
- **Lifecycle events:**
  - On `visibilitychange` → hidden and on `freeze`: flush buffers to IndexedDB.
  - On `resume` and when the page becomes visible again: check `device.gatt.connected`, re-acquire the wake lock, and mark the gap.
- **Guards while recording:**
  - Add a `beforeunload` guard.
  - On opening the ride screen, push a history entry; on `popstate`, show the "Ride in progress" sheet instead of leaving.
  - Set `overscroll-behavior: none`: pull-to-refresh would reload the page and drop the BLE link.
- **Updates:** never reload for a service-worker update during a ride.
- **System notification:** while connected, Chrome shows an ongoing "connected to a Bluetooth device" notification [M].

### 3.8 Installing the app

**Checklist** [H, from Chromium `installable_evaluator.cc`]:
- **Served from** HTTPS or localhost, and not in incognito.
- **Manifest link:** `<link rel="manifest" href="manifest.webmanifest">`.
- **Manifest contents:**
  - a `name` or `short_name`;
  - a valid `start_url`;
  - `display` set to `standalone`;
  - at least one square icon with purpose "any", **144 px or larger**, in PNG, SVG or WebP format;
  - `prefer_related_applications` must not be `true`.
- **Service worker:** no longer required since about Chrome 129. Ship one anyway for offline use (§3.9).
- **Icons:** provide 192 and 512 px icons with purpose "any", plus a **separate** 512 px maskable icon. Do not combine "any maskable" in one entry.
- **`id`:** set it once, before the first install, and never change it. It resolves against the **site's origin**, not the folder, so `"toputure-bike"` becomes `https://<host>/toputure-bike`.
- **Orientation:** leave out `orientation`, so the phone's rotation lock is respected.
- **Page head:**
  - `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`
  - `<meta name="theme-color" content="#000000">`
  - `<link rel="icon" href="icons/icon-192.png">`
- **Install button:**
  - Catch `beforeinstallprompt` and show a custom button after the first saved ride. Hide it in standalone mode.
  - If the event never fires, show text instead: "Chrome menu ⋮ → Add to Home screen → Install".
- **The installed app (WebAPK):**
  - Google's server builds it, which needs network access and Play services [M].
  - Chrome re-checks the manifest every 24 h.
  - **IndexedDB is shared between the browser tab and the installed app**, because they have the same origin [H].

```json
{
  "id": "toputure-bike",
  "name": "TEB6 Ride",
  "short_name": "Ride",
  "description": "Live stats and ride log for a Toputure TEB6 exercise bike",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "background_color": "#000000",
  "theme_color": "#000000",
  "icons": [
    { "src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ],
  "shortcuts": [{ "name": "Start ride", "short_name": "Ride", "url": "./?go=ride" }]
}
```

The app name is a placeholder. `start_url`, `scope`, icon paths and shortcut URLs resolve relative to the manifest's location.

### 3.9 Service worker and updates [H for the APIs]

- **Precache the app shell** with `new Request(url, {cache: 'reload'})`, because GitHub Pages sends `max-age=600`. The shell is `./`, `index.html`, `styles.css`, **every JS module**, the manifest and the icons.
- **Cache names:** use `toputure-bike-shell-<version>` and delete only your own old caches, because the origin may be shared with other sites.
- **Fetch handler:** handle same-origin GET requests only. Navigations get the cached `index.html`; everything else is served cache-first.
- **Update flow:**
  1. When the page becomes visible and no ride is recording, call `reg.update()`.
  2. When a new worker is waiting, show a banner: "New version, tap to update".
  3. On tap, send it `postMessage('SKIP_WAITING')`.
  4. On `controllerchange`, reload once, but not on the very first install.
- **Never** call `skipWaiting` on its own and never reload during a ride: a reload drops the BLE link and needs the chooser again.

### 3.10 Storage [H for the APIs; L for the schema]

**Database** `toputure-bike`, version 1:

| Store | Key | Contents |
|---|---|---|
| `rides` | `id`; index `byStart` on `startedAt` | Summary totals, laps, best efforts, time in zones, a snapshot of the rider profile (§4), data sources and quality flags (§4.13), the bike-profile key, the power model, the effort rating and a note. |
| `chunks` | `[rideId, seq]` | `t0Tick`, then 1 s channel arrays:<br>• `cad` Uint16Array (rpm × 2; 0xFFFF = null)<br>• `spd` Uint16Array (km/h × 100; 0xFFFF = null)<br>• `pwrBike`, `pwrEst` Int16Array (−32768 = null)<br>• `hr` Uint8Array (0 = null)<br>• `lvl` Uint8Array (0 = unknown)<br>• `st` Uint8Array status bits: paused, moving, gap, interpolated, spike. |
| `bikes` | `key` = name\|manufacturer\|model\|firmware | Service inventory, plausibility results, calibration (power gain, maximum level, chosen sources), last knob level. |
| `kv` | string | Settings, rider profile, the active-ride pointer, the last bike's name, the personal-record cache. |

- **Writes:**
  - Buffer ticks in memory. Flush a chunk every **5 s**, and also when the page is hidden or frozen, on pause, and on finish.
  - Use `{durability: 'relaxed'}` for chunks and `'strict'` for the final ride record and for migrations.
  - On `onversionchange`, close the database. Handle `onblocked`. Catch `QuotaExceededError`.
- **Crash recovery:** `kv.activeRide` holds `{id, startedAt, lastSeq}`. On launch, if it exists, show: "Unfinished ride from 18:02 (42:10, 14.2 km). [Resume] [Save] [Discard]". This replaces `document.wasDiscarded`, which Android does not support.
- **Persistence:**
  - Call `navigator.storage.persist()` after install (`appinstalled`) and after the first saved ride.
  - Show the results of `persisted()` and `estimate()` in Settings → Data.
  - Chrome never asks the user; it grants silently by its own rules, and installed apps qualify [M]. An origin may use up to 60 % of the disk.
  - Clearing Chrome's data still wipes the rides. Whether uninstalling the app deletes them is unknown. So encourage regular backups.
- **Export and import:**
  - **Full backup:** JSON `{app:'toputure-bike', schema:1, exportedAt, rides, chunks (typed arrays as plain arrays), bikes, kv}`.
    - Save it with `<a download>` as `.json`.
    - **Web Share accepts it only as `.txt` (`text/plain`)**: Chrome refuses `.json`, `.gpx`, `.tcx` and `.fit` files.
    - Sharing must start within 5 s of a tap, so build the file before the tap.
  - **Per ride:** TCX by download; CSV by download or share.
  - **TCX layout** [M; check against the Garmin schema]:
    - `Activity Sport="Biking"`, with one `Lap` per app lap.
    - One `Trackpoint` per second, holding `Time`, `DistanceMeters`, `HeartRateBpm`, `Cadence`, and the TPX extension fields `Speed` (m/s) and `Watts` (estimated).
  - **Import:**
    1. Use `<input type="file" accept=".json,.txt,application/json,text/plain">`.
    2. Parse the file and check its `app` and `schema` fields.
    3. Insert or update every record by `id` in one transaction.

### 3.11 Hosting and development

| Option | Account needed | Origin | Notes | Verdict |
|---|---|---|---|---|
| **GitHub Pages** | free GitHub account | **Shared:** every project site under `<user>.github.io` shares one IndexedDB, Cache Storage, persistence grant and "clear site data". | Public repository on the Free plan. HTTPS. `Cache-Control: max-age=600`. Site up to 1 GB, about 100 GB a month (soft limit). Add an empty `.nojekyll` file. Use **relative URLs only**: `./sw.js`, never `/sw.js`. | **Recommended** (simplest) |
| Cloudflare Pages | Cloudflare | Its own: `<project>.pages.dev` | 500 builds a month, 20 000 files, 25 MiB per file | Best isolation |
| Netlify | Netlify | Its own: `<site>.netlify.app` | Credit-based free plan: 300 credits; a deploy costs 15, bandwidth 20 per GB | Fine |
| Netlify Drop / Cloudflare Drop | none at first | temporary | Expires after about 1 h unless claimed | Testing only |
| A server on the phone (e.g. `python -m http.server 8080` in Termux) | none | `http://localhost:8080`, which counts as secure | Always use the same port: the port is part of the origin, and so of the storage. Whether it can be installed as an app is unknown. | Fallback |
| `file://` or `content://` | | | `content://` (what file managers use) is not a secure context, so there is no Web Bluetooth; no service worker; no install. | **Does not work** |

There is no permanent HTTPS host that needs no account [M]. Whatever the host, use unique database and cache names.

**Development loop:**
1. Serve the folder on the PC (any static server; port 8080 here).
2. Turn on USB debugging and run `adb reverse tcp:8080 tcp:8080` (or use DevTools port forwarding).
3. Open `http://localhost:8080` in Chrome on the phone. It counts as a secure context, so no certificate is needed.

Useful tools:
- `chrome://inspect` on the PC for remote DevTools.
- `about://webapks` on the phone for install status.
- `chrome://bluetooth-internals` may also work on Android [M].
- The optional flag `#enable-web-bluetooth-new-permissions-backend` turns on `getDevices()` today. Keep that code path behind feature detection.

### 3.12 File layout (no build step)

```
index.html  styles.css  manifest.webmanifest  sw.js  .nojekyll  icons/
js/app.js            boot, router (3 tabs + ride modal), settings, i18n (EN/DE)
js/ble/link.js       requestDevice, connect/reconnect, GattQueue, setup, no-data kick, diagnostics log
js/ble/ftms.js       0x2AD2/0x2ACE/0x2ACC/0x2AD6/0x2AD3/0x2ADA parsers, control-point helper
js/ble/fitshow.js    frame build/parse/validate, read-only poller
js/ble/std.js        0x2A37, 0x2A5B, 0x2A63, DIS, battery
js/ble/live.js       multi-source live state and priorities (§2.10)
js/ble/sim.js        demo bike producing synthetic notifications
js/ride/timeline.js  1 s tick engine, gaps, auto-start/pause, laps
js/ride/metrics.js   live accumulators (§4)
js/ride/power.js     estimated power (§2.11)
js/store/db.js       IndexedDB;  js/store/export.js  backup, TCX, CSV
js/ui/*.js           home, ride, summary, history, progress, settings, diagnostics, chart, cues, wakelock
tests.html           in-browser unit tests: §2 parser vectors, §4.14 metric vectors
```

Load with `<script type="module" src="js/app.js">`, and precache every module in the service worker. Use no third-party scripts: Chrome's proposed "selective permissions" intervention would block ad-tagged scripts from using Bluetooth. The system font Roboto needs no download.

---

## 4. Metrics catalogue

Source: [metrics], checked against GoldenCheetah source code. The application policies are marked [L].

### 4.1 Timeline model

- **Ride start (t0):** the timestamp of the first of the 2 pedalling ticks that triggered auto-start, or of the Start tap.
- **Ticks:** tick k covers [t0 + 1000·k, t0 + 1000·(k + 1)) ms. A scheduler runs every 250 ms and processes every tick whose end has passed `Date.now()`. It catches up after throttling.
- **Sample and hold:** for each tick and channel, take the latest value (timestamp ≤ the tick's end) from the highest-priority fresh source. "Fresh" means at most **3 s** old for cadence, speed and power, and **5 s** for HR. Otherwise the value is null.
  - Keep a raw buffer of the last 120 s, so that ticks processed late still use the values that arrived in their own window.
- **Tick status:** running or paused (manual, auto or signal), plus "moving" and "gap" marks.
  - A = the set of running ticks, and T_act = |A| seconds.
- **Gaps while running** (no fresh data):
  - **Up to 90 s:** the live value is null. After the ride, fill power, cadence, speed and HR by linear interpolation. This matches GoldenCheetah's Fix Gaps defaults (tolerance 1 s, stop 90 s). [H]
  - **Over 90 s** (for example when the page froze with the screen off): **turn the gap into paused time** [L, app policy; GoldenCheetah fills it with zeros instead].
  - If the bike's counters (distance, energy, revolutions) run continuously across the gap, their deltas may be added to the totals, marked "recovered" [L].
- **Pauses:** paused ticks count only toward elapsed time. The NP rolling window continues across a pause, joining the active stretches.
- **Bike counters** (distance, energy, FitShow time and count):
  - Compute Δ = current − previous.
  - If Δ < 0 and the previous value was near the counter's maximum (2^16 or 2^24), the counter wrapped: add 2^n.
  - If Δ < 0 otherwise, the counter was reset: use Δ = 0 and take a new baseline.
  - Reject implausible jumps, such as more than 30 m of distance in 1 s. Count deltas only in A.
- **Validity gates** (failing values become null):
  - power below 0 becomes 0; above 2000 W is null;
  - cadence above 200 rpm; speed above 80 km/h; HR below 30 or above 230 bpm.
  - Optionally reject spikes, such as HR jumping more than 30 bpm in a second.
- **Day:** the local calendar date of t0 in the device's time zone, as YYYY-MM-DD. Never use epoch ÷ 86400.

### 4.2 Time

| Metric | Formula |
|---|---|
| Elapsed time | T_el = t_end − t0 (wall clock, pauses included) |
| Active (timer) time | T_act = \|A\| s |
| Moving time | T_mov = number of ticks in A with cadence ≥ 1 rpm (or, with a real power meter, power ≥ 1 W). The estimated power depends only on cadence, so cadence alone decides on the TEB6. |
| Paused / stopped | T_el − T_act / T_act − T_mov |

Display times as `m:ss` below one hour and `h:mm:ss` above, rounded down to whole seconds.

### 4.3 Averages and maximums [H]

- **Average power (AP):** Σ P ÷ the number of ticks in A with power not null. **Zeros count.**
- **Average cadence:** Σ C ÷ the number of ticks in A with C > 0. **Zeros are excluded.**
- **Average HR:** Σ HR ÷ the number of ticks in A with HR > 0.
- **Average speed:** total distance ÷ T_mov (× 3.6 for km/h).
- **Maximums:** the highest valid value for power, cadence, HR and speed; also the best 5 s power.
- **W/kg** = P ÷ rider weight. **%FTP** = 100 · P ÷ FTP.
- **Torque** = 60 · P ÷ (2π · C) N·m, only when C > 0.
- **Displayed power** is a 3 s rolling mean over active ticks; 0, 1, 5 and 10 s are options. Smoothing affects only the number shown, never the stored or charted data.
- **Note for comparisons:** Garmin excludes zeros from average power by default, so its numbers will differ.

### 4.4 Work and energy

- **Work:** W_kJ = Σ over A of max(0, P) · 1 s ÷ 1000. [H]
- **Calories from work:** kcal = W_kJ ÷ (4.184 · GE), where GE is gross efficiency.
  - Default GE is **0.22**, adjustable from 0.18 to 0.25.
  - At GE = 0.24, kcal ≈ kJ.
  - Measured GE is often 18–22 %, which gives 1.09–1.27 kcal per kJ. [H]
- **Keytel 2005** (HR based). The result EE is in kJ/min and includes resting energy. Validity:
  - HR roughly 90–150 bpm, where heart rate and energy use rise together;
  - a study sample aged 19–45 and weighing 47–116 kg. [H]

  ```
  Male:   EE = −55.0969 + 0.6309·HR + 0.1988·W + 0.2017·A
  Female: EE = −20.4022 + 0.4472·HR − 0.1263·W + 0.0740·A
  with VO2max (mL·kg⁻¹·min⁻¹):
  Male:   EE = −95.7735 + 0.6344·HR + 0.3942·W + 0.4044·VO2max + 0.2713·A
  Female: EE = −59.3954 + 0.4498·HR + 0.1032·W + 0.3802·VO2max + 0.2735·A
  ```

  For each tick: if HR < 90, add RMR ÷ 1440 ÷ 60 kcal; otherwise add max(0, EE) ÷ 4.184 ÷ 60 kcal.
- **ACSM leg-cycling equation:** VO2 = 10.8 · P ÷ body mass + 7 mL·kg⁻¹·min⁻¹, and kcal/min = VO2 · body mass ÷ 1000 · 5. Valid from 50 to 200 W; includes resting energy. [M/H]
- **Resting metabolism (Mifflin–St Jeor):** RMR = 10·W + 6.25·H − 5·A + s kcal/day, where s = +5 for men and −161 for women.
  - Active kcal = total kcal − RMR ÷ 1440 · T_act ÷ 60. [H]
- **Bike kcal:** Σ Δ(bike total energy). Label it "bike estimate", and never use it in training-load metrics.
- **Calorie source setting:** Auto, Power, HR or Bike. **Auto** chooses in this order:
  1. measured power, via GE;
  2. otherwise HR via Keytel, if at least 80 % of moving ticks have HR;
  3. otherwise bike kcal, if the bike sends it;
  4. otherwise estimated power, via GE.

  Always label the source. On the TEB6, Auto will usually land on bike kcal or estimated power.

### 4.5 Power-based metrics [H]

**Normalized Power (NP):**
- **Formula:** r_j = the mean of P over ticks j−29 … j, for j ≥ 29 (active ticks; nulls left after gap repair count as 0). Then NP = (the mean of r_j⁴)^(1/4).
- **Too-short data:** NP is **null with fewer than 30 active ticks**. Play it down below 10 minutes.
- **Live calculation:** keep a 30-value ring buffer. Recompute the 30-value sum exactly each tick (30 additions, so no rounding drift). Once the buffer is full, add (sum ÷ 30)⁴ to Q and increase n by 1. NP = (Q ÷ n)^0.25.
- **xPower (optional):** x_k = x_(k−1) · 25/26 + P_k ÷ 26, then xPower = (the mean of x⁴)^(1/4).

**Derived ratios:**
- **IF** = NP ÷ FTP.
- **TSS** = 100 · (t_s ÷ 3600) · IF², where t_s is the active seconds. Use the FTP saved with the ride. With no FTP, TSS is null. Do not cap TSS at 100 per hour.
- **VI** = NP ÷ AP. **EF** = NP ÷ average HR.
- **Pw:HR (aerobic decoupling)** = (EF₁ − EF₂) ÷ EF₁ × 100, over two halves of equal duration (optionally dropping a warm-up first).
  - It is null if either half lacks HR or NP.
  - Below 5 % is good. It means little for efforts under about 20 minutes.
- **Trademarks:** "Normalized Power", "Intensity Factor" and "Training Stress Score" are TrainingPeaks trademarks. That is harmless in a private app. If the app is ever published, use neutral labels such as "Weighted power", "Intensity" and "Training load".

### 4.6 Heart-rate training load

- **Banister TRIMP, per tick:**
  - x = (HR − resting HR) ÷ (max HR − resting HR), clamped to [0, 1].
  - Add (1/60) · x · a · e^(b·x).
  - Men: a = 0.64, b = 1.92 [H]. Women: a = 0.86, b = 1.67 [M]. Sources disagree on the women's constants, so these were chosen and are kept fixed.
- **hrTSS (also called HRSS):**
  - hrTSS = 100 · session TRIMP ÷ TRIMP_1h.
  - TRIMP_1h = 60 · x_LT · a · e^(b·x_LT), and x_LT = (LTHR − resting HR) ÷ (max HR − resting HR).
  - It needs LTHR, the threshold HR. TrainingPeaks' own hrTSS table is unpublished. [H for the formula]
- **Edwards TRIMP (optional):** minutes in the %HRmax bands 50–60, 60–70, 70–80, 80–90 and 90–100, weighted 1 to 5.
- **Grip HR is intermittent,** so HR load covers only part of the ride. Show the HR coverage as a percentage.

### 4.7 Zones and time in zone

**Power zones** (Coggan, 7 zones, the default). Lower bounds as % of FTP: **0, 55, 75, 90, 105, 120, 150**. A value belongs to the zone whose lower bound it reaches (lower-inclusive). Compare raw watts with bound × FTP; do not round percentages first. [H]
- **Zwift-style 6-zone option:** lower bounds 0, 60, 76, 90, 105 and 119 %. This reproduces Zwift's published ranges (<60, 60–75, 76–89, 90–104, 105–118, >118).

**HR zones:**
- **Default:** % of max HR, with bands from 50/60/70/80/90 % (Garmin).
- **Options:** Karvonen (resting HR + k · (max HR − resting HR), with k from 0.5 to 0.9), or % of LTHR with lower bounds 0, 68, 83, 94 and 105 %. [H]

**Max HR:** the user's own value; otherwise the highest seen (after 3 or more rides, labelled as such); otherwise **208 − 0.7 · age** (Tanaka), labelled "estimate".

**Time in zone:**
- For each active tick, find the zone of its value.
  - **Power:** use the raw 1 s value; zeros fall in Z1.
  - **HR:** use only ticks with a valid HR.
- Round the percentages with the largest-remainder method so they total 100.
- The live zone indicator uses 3 s power with hysteresis (§5.4).

### 4.8 Power curve, best efforts, estimated FTP and VO2max

- **Power curve (mean-maximal power):** MMP(d) = the highest mean power over any run of d consecutive active seconds.
  - With prefix sums S, MMP(d) = max over i of (S_(i+d) − S_i) ÷ d, which takes O(N) per duration.
  - **Durations:** 1, 2, 3, 5, 10, 15, 20 and 30 s; 1, 2, 3, 5, 8, 10, 15, 20, 30, 45, 60, 90 and 120 min.
- **Best efforts:** 5 s, 1 min, 5 min, 20 min and 60 min; null when the ride is shorter.
- **Estimated FTP:** **0.95 · MMP(20 min)**. Offer it as a suggestion only; it assumes a maximal effort. Never apply it automatically. [H]
- **VO2max estimate:** **16.6 + 8.87 · MMP(5 min) ÷ weight in kg** (Sitko 2022).
  - An external validation found it underestimates by about 6.6 mL·kg⁻¹·min⁻¹ (Borszcz 2024). [H]
  - Show it only for efforts that look maximal (MMP(5 min) ≥ 1.05 · FTP, or a test the user has marked), prefixed "≈".
  - **Hidden by default while power is estimated.**

### 4.9 Training load over time (fitness, fatigue, form)

- **Daily load:** D_d = the sum of TSS (or hrTSS) of the rides on local day d, and 0 on days without rides.
- **Fitness:** CTL_d = CTL_(d−1) + (D_d − CTL_(d−1)) · (1 − e^(−1/42)).
- **Fatigue:** ATL uses the same formula with 7 days instead of 42.
  - The constants are k42 = 0.023528 and k7 = 0.133122 (GoldenCheetah's exact form) [H].
- **Form:** TSB_d = CTL_(d−1) − ATL_(d−1) (TrainingPeaks' definition). Ramp rate = CTL_d − CTL_(d−7).
- **Display:** under Advanced only, after at least 4 weeks of data.

### 4.10 Speed and distance

- **Default speed:**
  - The bike's speed, which is derived from cadence and matches the console.
  - If the bike sends no speed, use cadence × r, where r is the ratio learned in §1.6.3. It defaults to 0.258 km/h per rpm, the siblings' ratio [M].
- **Virtual speed** (an option):
  - It solves a·v³ + b·v − η·P = 0, where a = ½·ρ·CdA, b = m·g·Crr and m = rider + 9 kg bike.
  - Cardano's formula gives the single real root: p = b/a, q = η·P/a, Δ = √((q/2)² + (p/3)³), v = ∛(q/2 + Δ) + ∛(q/2 − Δ) in m/s. If P ≤ 0, v = 0.
  - **Defaults:** rolling resistance Crr 0.004; drag area CdA 0.32 m²; air density ρ 1.204 kg/m³; drivetrain efficiency η 0.975; g = 9.80665.
  - Show it smoothed by a 3 s moving average.
  - **Test:** m 84, Crr 0.004, CdA 0.32, ρ 1.225, η 0.975, 200 W → 33.9 km/h.
- **Distance:** Σ over A of v · 1 s, using the selected speed. The bike's own distance counter appears only in diagnostics.

### 4.11 Values derived from cadence

- **Pedal revolutions:**
  - When available: the delta of the FitShow count, or of the CSC crank revolutions, both exact.
  - Otherwise: Σ over A of C ÷ 60.
- **Torque**, **average effective pedal force** = P · 60 ÷ (C · 2π · L), and **pedal speed** = C · 2π · L ÷ 60.
  - L is the crank length; the TEB6's is unknown, so default to 0.170 m.
  - These are optional.

### 4.12 Totals, streaks and personal records [L]

- **Totals** per ISO week (Monday to Sunday), per month, per year, and over the last 7, 28 and 365 days:
  - rides, T_act, T_mov, distance, kJ, kcal (from one source), TSS and revolutions;
  - average power weighted by time: Σ kJ · 1000 ÷ Σ T_act.
- **Streaks:**
  - A day counts if it has at least one ride with T_mov ≥ 10 min.
  - The current streak ends today or yesterday.
  - A weekly streak counts weeks that met a goal, such as 3 or more rides or 150 minutes or more.
  - Compare calendar dates, not 86 400-second steps.
- **Personal records:**
  - best power for each duration, in W and in W/kg using the weight saved with that ride;
  - the longest ride, the most kJ, and the highest NP among rides of 20 minutes or more.
  - A new record must be strictly greater; on a tie the earlier ride keeps it.
  - Scopes: all time, this year, and the last 90 days.
  - **TEB6 power is modelled,** so records compare like with like only under the same power-model version and calibration. Store both with each ride. Recompute only when the user asks.

### 4.13 Data-quality flags and display precision

- **Flags stored with each ride:**
  - `power_source`: `app_model:<id>`, `bike_estimated` or `power_meter`;
  - `speed_source`;
  - `hr_source`: `bike_grips`, `strap` or `none`, plus the HR coverage %;
  - `kcal_source`;
  - the % of missing data per channel and the number of filled gaps;
  - `ftp_is_default` and `hrmax_is_estimated`.
- **The "≈" badge** goes on NP, IF, TSS, kJ, the power curve and personal records whenever power is not measured.
- **Precision:**

  | Value | Shown as |
  |---|---|
  | power, NP, power curve | whole watts |
  | W/kg | 1 decimal live, 2 decimals in summaries |
  | cadence, HR | whole numbers |
  | speed | 1 decimal |
  | distance | 2 decimals in km |
  | kJ, kcal | whole numbers |
  | IF, VI, EF | 2 decimals |
  | TSS | whole number |
  | Pw:HR | 1 decimal % |
  | zone percentages | whole numbers that total 100 |

- **Number formatting:** use `Intl.NumberFormat`, which gives a decimal comma in de-DE.

### 4.14 Test vectors for unit tests

1. **Mixed steady blocks.** 600 s at 100 W, then 600 s at 300 W, then 600 s at 200 W, with FTP 250:
   - AP 200.00; NP **239.08** by the canonical method (238.1 the GoldenCheetah way); xPower 236.7;
   - VI 1.195; IF 0.956; TSS **45.73**; work 360.0 kJ.
2. **One steady hour.** 3600 s at 200 W, FTP 250 → NP 200.00, IF 0.800, TSS **64.00**, 720 kJ.
3. **Intervals.** 20 × (30 s at 400 W + 30 s at 100 W) → AP 250.0, NP **287.5**.
4. **Too short.** NP of fewer than 30 samples → null.
5. **Zero handling.** Average cadence of [0, 90, 90, 0, 80] = 86.67. Average power of [0, 200, 200, 0, 100] = 100.0.
6. **Keytel, HR 140, age 40, without VO2max:**
   - male, 80 kg → 57.20 kJ/min = 13.67 kcal/min;
   - female, 65 kg → 36.96 kJ/min = 8.83 kcal/min.
7. **ACSM,** 200 W and 80 kg → VO2 34.00; 13.60 kcal/min.
8. **Calories from work:** GE 0.22 and 720 kJ → 782 kcal.
9. **Banister TRIMP,** 60 min at x = 0.70:
   - men 103.1; women 116.3 (with 0.86) or 86.5 (with 0.64);
   - TRIMP_1h for resting HR 50, max HR 190, LTHR 170 (male) = 170.7.
10. **Edwards:** 20 min in Z2 + 30 min in Z3 + 10 min in Z4 = 170.
11. **Pw:HR:** 200 W at 140 bpm, then 195 W at 146 bpm → 6.51 %.
12. **Training load:** 100 TSS every day from zero → CTL on day 42 = 63.2 (63.7 if 1/τ weights are used instead).
13. **Virtual speed,** settings as in the §4.10 test, at 200 W → 33.9 km/h.
14. **Sitko VO2max,** 300 W at 75 kg → 52.1.
15. **Mifflin–St Jeor:**
    - male, 80 kg, 180 cm, 40 y → 1730 kcal/day;
    - female, 65 kg, 168 cm, 40 y → 1339 kcal/day.
16. **Estimated power** (§2.11):
    - (60 rpm, level 7) → 99.0 W; (80, 1) → 88.6 W; (60, 16) → 211.5 W; (17, any level) → 0.
17. **Parsers:** test vectors T1–T10 (§2.2, §2.3), F1–F5 (§2.9), and the HR, CSC and Cycling Power vectors in §2.6–2.7.

---

## 5. Screen specifications

Source: [ux]. Items not marked otherwise are design recommendations.

### 5.1 Structure

- **Navigation:** a bottom bar with **3 tabs** (Ride, which is home; History; Progress) and a **Settings** gear. The ride screen is a **full-screen modal without tabs**. After Finish, the Summary opens and then returns home.
- **App states:** `NoBike → Connecting → Ready → Recording ⇄ Paused(auto | manual | signal) → Finishing → Summary → Ready`.
- **The connection layer runs separately**, with states Live, Stale, Reconnecting and Failed. A disconnect never ends a ride: a recording ride becomes Paused(signal).

### 5.2 First run and taps to start

| Scenario | Steps | Taps |
|---|---|---|
| First run ever | Welcome → [Connect bike] → (Android may ask once for Nearby devices access) → chooser: tap the bike, then **Pair** → the Ready screen → pedal, and recording starts automatically | **3**, plus a one-time permission |
| Cold start later | Home → [Connect & ride] → chooser: bike, then Pair → pedal | **3** |
| Warm start (page alive, bike connected) | Pedal anywhere: Home opens the ride screen and starts recording after 2 s at ≥ 10 rpm | **0** |
| Warm start, bike dropped | Automatic retries; or [Reconnect], which calls `gatt.connect()` with no chooser | **0–1** |
| Future, once `getDevices()` ships | Reconnect silently at launch | **0** |

- **Welcome screen:** three lines ("Connects to your bike over Bluetooth", "Your rides stay on this phone", "Works offline"). The primary button is [Connect bike]; the secondary is "Try a demo ride".
- **First Ready screen:** a one-time hint: "Start pedalling. Recording begins automatically. Set your knob level with − / +."
- **After the first ride**, the summary shows a card: "Add weight and FTP to unlock W/kg, zones and training load".
  - **Weight.**
  - **FTP:** "I know it", "Estimate from my rides" (0.95 × best 20 min, never applied silently) or "Later".
  - **Max HR:** "I know it" or "Use the highest seen".
  - **Units:** preset from the locale.
- **Also after the first saved ride:** offer the install button and call `persist()`, with the message "Rides are stored on this phone. Export a backup in Settings."

### 5.3 Home (Ride tab)

1. **Bike card:**
   - the device name and a status pill (icon plus text; never colour alone);
   - the bike's battery %, if it reports one;
   - one primary button: *Connect & ride*, *Start ride* or *Reconnecting…*;
   - a "Bike not listed?" link.
2. **This week:** time, kJ and number of rides, with a goal bar and the streak.
3. **Last ride** card, which opens its summary.
4. **Reminder cards** (dismissible): set up profile and FTP, install the app, export a backup.
5. **Auto-open:** while connected and idle, 2 s of pedalling at ≥ 10 rpm opens the ride screen and starts recording.

### 5.4 Ride screen

**Presets.** The app picks one at run time from the data sources; the user can change it in Settings.
- **"Knob bike"** is the default on the TEB6, where power is estimated:
  - **Main number (hero):** estimated power, as a 3 s average, labelled "POWER est.".
  - **Second row:** cadence and HR.
  - **Level row:** a stepper.
  - **Third row:** speed, kJ and bike kcal.
- **"Cadence & Level"** (Peloton-style):
  - **Hero:** cadence.
  - **Second row:** estimated power and HR.
  - **Optional:** target ranges for cadence and level, highlighted while the rider is inside them.
- **"Power"** is only for a measured power source. **"Minimal"** shows the hero, the time and 2 numbers.

**Portrait** (412 × 880 CSS px; must also work at 360 × 740), Knob bike, Medium density:

```
┌──────────────────────────────────────┐
│ ● Bike · Lap 2              🔒   ⋯   │ status strip 40px (pill = icon + text)
├──────────────────────────────────────┤
│ 0:42:17                    11.62 km  │ time strip: moving time ≥48px, distance ≥32px
├──────────────────────────────────────┤
│▌POWER est. · 3s              [Z2]    │ hero tile, 8–12px zone bar on the left edge
│▌            1 0 4  W                 │ numerals ≥120px
│▌ [Z1|Z2▼|Z3|Z4|Z5|Z6|Z7]             │ segmented zone bar (only with FTP)
│▌ avg 97 · 1.4 W/kg                   │ sub-line 20–24px
├──────────────────┬───────────────────┤
│ CADENCE rpm      │ HEART bpm         │ secondary ≥64px ("–" = no grip contact)
│   61             │   –               │
├───────────┬──────┴─────┬─────────────┤
│ SPEED km/h│ ENERGY kJ  │ kcal (bike) │ tertiary ≥40px
│  15.7     │  262       │  301        │
├───────────┴────────────┴─────────────┤
│ ▂▃▅▇▆▅▃▅▆▇█▆▅▃  last 5 min, power     │ chart 48–72px (hidden first when short)
├──────────────────────────────────────┤
│  [ − ]        LEVEL  7        [ + ]  │ level row: buttons ≥76dp; lockable
├──────────────────────────────────────┤
│  [ ⚑ Lap ]   [   ❚❚  Pause   ]  [⋯]  │ controls ≥76dp, gaps ≥16dp
└──────────────────────────────────────┘
```

When the screen is under 780 px tall, hide the chart first, then drop the third row (Low density).

**Landscape** (915 × 412):
- **Main area:** the hero takes about 296 × 276 px, with a power figure about 140 px tall.
- **Tiles beside it:** cadence, HR, ride time, and the level stepper ([−] 7 [+] in a tile about 247 × 135 px).
- **Below:** a 10-minute chart.
- **Right rail** (88–96 px wide): Pause, Lap, ⋯.
- Respect `env(safe-area-inset-*)`.

**Which tiles appear:**
- **Show a tile only when its source exists.** The HR tile appears when 2A37 exists, the HR flag has been seen, or FitShow frames are present.
- **Freeze the layout once recording starts.** If a source disappears mid-ride, show "–" without moving anything.
- **"0"** means the bike reported zero; **"–"** means no data.
- **Each slot has a character capacity:**
  - A 3-across tile on a 360–412 px phone fits 4 characters or fewer, at 40 px or more.
  - h:mm:ss times and distances go only into wide slots.
  - The layout engine fills slots from the user's priority list, matching each value to a slot that is wide enough.
- **Density levels:**
  - **Low:** hero + time + 2.
  - **Medium (default):** hero + time + 2 + 3.
  - **High:** hero + time + 2 + 6.

**Text:**
- **Sizes:**
  - hero ≥ 120 px (140–170 in landscape);
  - secondary 64–72 px, tertiary 40–48 px;
  - **nothing read mid-ride below 32 px**.

  A 120 px numeral is about 13.5 mm tall, which is 58–78 minutes of arc at 60–80 cm.
- **Labels:** 15–16 px, uppercase, weight 600, letter-spacing 0.06 em.
- **Numerals:**
  - `font-variant-numeric: tabular-nums lining-nums`;
  - weight 600 for the hero and 500 for other numbers, never thin;
  - units at 0.32 em.
- **Font:** name `Roboto` explicitly in the font stack.
- **Fitting:** each tile is a size container with `font-size: calc(min(60cqh, 48cqi) * var(--num-scale))`. When a value's length changes (999 → 1000 W, 59:59 → 1:00:00), recompute `min(h × 0.62, w ÷ (len × 0.6))`.
- **Number size setting:** Small, Medium or Large.

**Colour tokens** (contrast measured on #000):

| Token | Value | Use |
|---|---|---|
| `--bg` | `#000` | ride screen |
| `--surface-1` / `-2` / `-3` | `#121212` / `#1E1E1E` / `#2A2A2A` | app background, cards, pressed states |
| `--text-1` | `#F2F2F2` | primary text and numbers (18.8:1) |
| `--text-2` | `#ABABAB` | labels and units (9.1:1) |
| `--text-3` | `#8A8A8A` | stale values (6.1:1) |
| `--accent` | `#64D2FF` | interactive elements and the "connected" state (12.2:1), not green |
| `--outline` | `#6E6E73` | component borders |
| `--warn` / `--error` | `#FFD60A` / `#FF453A` | always with an icon and words |
| `--pz1`…`--pz7` (power zones) | `#8E8E93` grey, `#409CFF` blue, `#30D158` green, `#FFD60A` yellow, `#FF9F0A` orange, `#FF453A` red, `#BF5AF2` purple | each at least 5.9:1 on black |
| HR zones Z1–Z5 | grey, blue, green, orange, red (same hex values) | |
| `--on-zone` | `#000` | text on any zone fill (white measures only 1.4–3.7:1 there) |

The theme follows `prefers-color-scheme`; dark is the default inside the app, with an optional light theme for bright rooms.

**Zones on screen:**
- **Default:** the numerals stay `#F2F2F2`. The zone shows through a coloured left edge, a "Z4 THRESHOLD" chip (zone colour with black text) and a segmented bar with a marker.
- **"Colour whole tile" option:** black numerals on the zone colour.
- **Hysteresis:**
  - Use 3 s power.
  - Change the zone only after 2 consecutive samples in the new zone, or when power is more than 2 % of FTP past the boundary.
  - Use no animation, or a fade of 120 ms or less.
- **Never use colour alone:** in a deuteranopia simulation, Z3–Z6 blur together.
- **With no FTP:** no zones; power is shown in neutral colours.

**Chart:**
- **Drawing:** a canvas scaled by `devicePixelRatio`.
- **Window:** the last **300 s** in portrait and **600 s** in landscape.
- **Bars:** one bar per second, in that second's zone colour at 85 % opacity, with a dashed FTP line and lap ticks.
- **Y-axis:** max(1.5 × FTP, the peak in the window). It grows at once and shrinks by at most 10 % per minute.
- **Redraw:** once a second, by shifting the existing image left and painting the new bar, with no animation.

**Controls:**
- **Pause/Resume:** a tap, with 600 ms debounce. At least 76 dp tall and at least 40 % of the width in portrait.
- **Lap:** a tap, with 2 s debounce. It shows a banner for 6 s, e.g. "Lap 2 · 5:00 · 98 W avg (+6 W) · 62 rpm".
- **⋯ More** opens a sheet with: Lock controls; Density; Fullscreen; Edit layout (paused only); Discard (paused only).
- **Finish** is only on the paused sheet:
  - **Press and hold for 1.2 s.** The fill sweeps linearly and rewinds over 150 ms if released early. Haptic pulses of 10 ms at the start and 40 ms at completion.
  - A plain tap, a keyboard press or a TalkBack double-tap opens "Finish ride? [Finish] [Keep riding]" instead.
- **Lock:**
  - The 🔒 icon is held for 1 s to unlock.
  - While locked, every control (the level stepper included) is dimmed and disabled, and auto-pause still works.
  - Offer the lock once, during the first ride.
- **Level stepper:**
  - [−] and [+] buttons of at least 76 dp, clamped to [1, maxLevel].
  - Each change is stored for that second. The last level used is remembered (the first-ever default is 4 [L]).
- **Layout:** gaps between ride controls of at least 16 dp (24 preferred). Data tiles cannot be tapped while recording.
- **Platform CSS:**
  - `touch-action: manipulation; user-select: none; -webkit-touch-callout: none; overscroll-behavior: none`;
  - block `contextmenu`; use `100dvh` and the safe-area insets;
  - `contain: layout paint` on tiles;
  - write `textContent` only when the formatted string changes, batched in one `requestAnimationFrame`.

### 5.5 Ride states and automatic start and pause

All thresholds are starting points to tune on the device. Decisions use the 1 s ticks, not timers. Cadence is the main signal, because estimated power is a function of cadence.

| State | Entered when | Screen | Left when |
|---|---|---|---|
| Ready | Bike connected and the ride screen open | Large hint "Start pedalling to begin", plus a **Start** button. Values are live but not recorded. The first notification is used only as a counter baseline. | **2 ticks with cadence ≥ 10 rpm** (those 2 ticks are kept in the ride), or a Start tap → Recording |
| Recording | Start | the live layout | Auto-pause → Paused(auto); Pause tap → Paused(manual); GATT disconnect → Paused(signal) |
| Paused(auto) | **3 ticks with cadence < 5 rpm** (and measured power ≤ 5 W, if there is any). The detection ticks count as paused. | A banner, not a sheet: "Paused · pedal to resume". Moving time stops. | **2 ticks with cadence ≥ 10 rpm** → Recording |
| Paused(manual) | Pause tap | A sheet with a large **Resume**, **Hold to finish**, and ⋯ Discard. Values frozen. | **Resume tap only** (as in Strava, a manual pause needs a manual resume) |
| Paused(signal) | `gattserverdisconnected` | Amber banner "Bike disconnected · reconnecting (2)…"; values show "–". | Data returns and pedalling is detected → Recording. After 60 s, the banner offers [Reconnect now] and [Finish]. |
| Finishing | The hold completes | Save the ride (strict durability), then open the Summary | |

- **Long pauses:**
  - After **10 minutes** paused: "Still riding? [Keep paused] [Finish]". Mention: "The bike sleeps after 4 min; pedal or press M to wake it."
  - After **60 minutes:** finish and save automatically, as Peloton does.
- **Very short rides** (moving time under 60 s, or distance under 0.2 km): ask "Discard this short ride?" with Discard pre-selected.
- **Data goes stale while the link is up:** cadence becomes null, which counts as stopped. So it becomes an auto-pause, not a disconnect.
- **The page returns to view after being hidden:**
  1. Re-acquire the wake lock.
  2. Check the link.
  3. Mark the gap (§4.1).
  4. Show a toast: "No data for 0:42 while the app was in the background".

### 5.6 Connection screens and messages (English; add a German dictionary)

| State | UI | Message |
|---|---|---|
| Unsupported | Full-page card | "Your browser can't connect to Bluetooth bikes. Open this app in Chrome on Android." [Copy link] |
| No bike yet | Home bike card | "Turn on the bike: press M or pedal once to wake it." **[Connect bike]** |
| Connecting | Spinner pill, up to 20 s | "Connecting to {name}…" [Cancel] |
| Connected, no data yet | Accent pill | "Connected. Pedal a few strokes." |
| Live | Pill "● Bike" | none |
| Stale (> 3 s with no data) | Values dim; after 5 s they show "–" | none |
| Reconnecting | Amber pill plus a banner | "Bike disconnected · reconnecting ({n})…" [Finish ride] |
| Reconnected | 3 s toast, plus an optional sound or voice cue | "Bike reconnected" |
| Failed (about 60 s) | Persistent red banner | "Can't reach the bike. Pedal or press M to wake it, then tap Reconnect." **[Reconnect now]** [Finish ride] [Help] |
| No ride data (§1.5 step 6) | Card | "Connected, but the bike isn't sending ride data the app understands." [Export diagnostics] |
| Secondary module chosen | Info banner | The text in §1.6.2 |

**"Bike not listed?" help sheet:**
1. Wake the console (press M or pedal); the display must be on.
2. Close FitShow, Kinomap, Zwift, MyWhoosh and any other app that may be connected, because the bike accepts only one connection.
3. Move the phone closer.
4. Turn Bluetooth off and on.
5. If the bike still doesn't appear: Android Settings → Bluetooth → the bike → Forget, then try again.
6. A "Show all devices" link opens the chooser with `acceptAllDevices`.

**Wording rules:** no jargon ("GATT", "characteristic") in the UI; at most 120 characters per message; one verb per button. When the user cancels the chooser, show no error.

### 5.7 Ride summary (also opened from History)

1. **Header:** an automatic title ("Tuesday evening ride"), the date and time, and a "PR ×n" chip if there are records.
2. **Headline grid:**
   - moving time, distance, average power (≈);
   - kJ (≈ kcal), average and maximum cadence, average and maximum HR (with grip coverage %);
   - with an FTP also NP≈, IF≈ and TSS≈;
   - elapsed and moving time both appear here.
3. **Power chart for the whole ride:** zone-coloured bars, with HR and cadence lines that can be switched on. Laps and the best 5- and 20-minute windows are marked.
4. **Time in zones:** horizontal bars for power and for HR, each labelled like "Z3 Tempo · mm:ss · %".
5. **Best efforts:** 5 s, 1, 5, 20 and 60 min, each with a PR, "2nd" or "3rd" chip (all time and last 90 days), and the "est." badge.
6. **Laps table:** time, average W, average cadence, average HR, and the change from the previous lap.
7. **"How did it feel?":** five chips: Easy, Moderate, Hard, Very hard, All out. Plus an optional note.
8. **Actions:**
   - **Done**;
   - Export (TCX or CSV);
   - ⋯ Discard (confirmation plus a 10 s Undo; soft-deleted and kept 7 days);
   - **Resume ride**, available for 5 minutes while the bike is connected.

**Empty states:**
- With no HR, hide the HR charts entirely; don't show empty axes.
- With no FTP, show the link "Set FTP to see zones".

### 5.8 History

- **List:**
  - Grouped by week, newest first. Each week header shows "This week · 2 h 10 min · 1 840 kJ · 3 rides".
  - Each row shows the date, ride time, average W, kJ, a 40 px zone-coloured sparkline and a PR chip.
- **Calendar view:**
  - A month grid with one filled circle per ride; the circle's area grows with the minutes ridden (square-root scale).
  - Plus a count of weeks in the streak.
- **Delete** only from a ride's ⋯ menu, with Undo. There is no swipe-to-delete, because sweaty fingers swipe by accident.
- **Empty state:** "Your rides will appear here." [Start a ride]

### 5.9 Progress

1. **This week against the goal** (time or kJ), with the week streak.
2. **The last 12 weeks** as bars stacked by time in each power zone (or by minutes when there is no FTP). Ranges: 4 weeks, 12 weeks, 1 year, all.
3. **Personal records:** the best 5 s, 1, 5, 20 and 60 min power, each with its date; the longest ride, most kJ and best 20-minute W/kg. Tapping a record opens its ride.
4. **Power curve:** logarithmic x-axis from 1 s to 2 h. Lines for all time (accent), the last 90 days (white at 60 %) and the selected ride (dashed).
5. **FTP history:** a step line that marks manual and estimated changes.
6. **Fitness, fatigue and form** (optional, under Advanced): shown only after 4 weeks of data.

**Empty state** (fewer than 3 rides): "Ride 3 times to see trends", with greyed placeholders for the tables.

### 5.10 Settings

**Main settings** (always visible):
- **Profile and zones:** weight, FTP ("Estimate from rides"), max HR, units.
- **Ride screen:** layout preset, metric priority list, density, number size, show chart, colour whole tile by zone.
- **Recording:** auto-start (on), auto-pause (on), auto-lap (off, every 5/10 min, or every 5/10 km), keep screen on (on), lock controls during the ride (off).
- **Cues:** sounds (on), voice (off), vibration (on).
- **Bike:** the device name; Reconnect; Forget (stop using it); "Bike not listed?"; **number of knob levels (16)**; **power source** (App estimate, Bike or None); **power correction %**; **speed source** (Bike or Virtual); calorie source (Auto, Power, HR or Bike).
- **Data:** export all, import, default ride export format, storage status (persisted? MB used), **Delete all data** (confirmed twice).
- **App:** install, language (English or German), theme, and About & privacy ("data never leaves this phone").

**Advanced** (a collapsed section):
- **Zones:** zone model (Coggan 7, Zwift-style 6 or custom); HR method (% max HR, % HR reserve or LTHR) and resting HR; a colour-blind-friendly palette.
- **Smoothing and averages:** chart window; power smoothing (0, 1, **3**, 5 or 10 s); average power includes zeros (on); average cadence includes zeros (off).
- **Thresholds and energy:** auto-pause thresholds; GE (0.18–0.25); training-load charts.

**Debug** (`?debug=1`, or tap the version number 7 times):
- **Bluetooth:** the diagnostics screen (§5.11), simulated demo bike, FitShow polling switch, cadence multiplier.
- **Storage:** IndexedDB inspector.
- **Platform:** a flag showing whether `getDevices()` is supported.

### 5.11 Diagnostics screen and demo mode

**Diagnostics** is the most important tool for settling the open TEB6 questions (§6.3). It shows:
- **Device:** the device name, the service and characteristic list with properties, and the Device Information strings.
- **FTMS values:** the 2ACC bits and the 2AD6 bytes.
- **Live traffic:**
  - a **raw-hex feed for each UUID**, with packets per second;
  - the parsed fields and which source won each one;
  - the results of the plausibility checks (§1.6.3);
  - the result of the start sequence or polling, if either ran.
- **Export:** "Export log" saves it as a `.txt` file through Web Share, or by download.

**Demo mode:**
- A simulated bike sends synthetic 2AD2 packets: cadence wanders between 0 and 100 rpm, speed = 0.258 × cadence, and the TEB1-style 2 extra bytes are included.
- It is used for testing the interface without the bike and for `tests.html`.

### 5.12 Sound, voice, vibration and accessibility

- **Unlocking:** Chrome blocks Web Audio, `speechSynthesis` and `navigator.vibrate` until the user taps. **Unlock all three in the Connect tap**: create and resume the AudioContext, and speak an empty utterance.
- **Cues** (each can be switched off; the same type plays at most once every 30 s):

  | Event | Sound | Voice |
  |---|---|---|
  | Start | rising tones 660 → 880 Hz | "Ride started" |
  | Pause / resume | falling / rising tone | "Paused" / "Resumed" |
  | Lap | one 880 Hz tone | "Lap 3, 5 minutes, 98 watts" |
  | Disconnect / reconnect | three 330 Hz beeps / a chime | spoken |
  | Periodic summary | none | off, or every 5 or 10 minutes |
  | New personal record | a chime after the ride | none |

  Zone-change announcements are off by default. Vibration only confirms direct touches (10 ms on tap, 40 ms on hold completion).
- **Screen reader (TalkBack):**
  - Each tile has `role="group"` and an `aria-label` such as "Power, 104 watts, zone 2", updated no more than every 5 s.
  - The values themselves use `aria-live="off"`. A separate polite live region announces only events: auto-pause, lap, disconnect, record.
- **Motion:** with `prefers-reduced-motion`, no number tweening, no pulsing and no sliding sheets, and the hold ring becomes a percentage. Nothing flashes more than 3 times a second.
- **Languages:** all strings live in an English/German dictionary. Use `Intl.NumberFormat` and `Intl.DateTimeFormat`, and give speech the page language.

---

## 6. Risks and unknowns

### 6.1 Risks

| Risk | Impact | How likely | Mitigation | How to check |
|---|---|---|---|---|
| The TEB6 sends different fields or services than expected (for example no 0x2AD2) | No live data | L–M | Several data sources (§1.5); the chooser fallbacks; the diagnostics screen; a parser that copes with odd packets | Build M0 and capture (§6.3) |
| The bike's name doesn't match any prefix and it doesn't advertise 0x1826 | Not in the chooser | L | "Show all devices" (`acceptAllDevices`) | nRF Connect scan |
| No 0x2AD2 data without an FTMS start command | Blank screen | L (TEB1 needs none; TEB5 data started at once) | The no-data sequence (§1.5 steps 4–5) | Capture |
| Estimated power is badly off | Misleading watts, kJ, zones, TSS and records | M | "est." and "≈" labels, a power-correction setting, a stored model id, raw data kept so it can be recomputed | Compare with feel and the bike's kcal; the user can calibrate |
| Grip HR is rare | Few HR metrics | H | HR coverage %; an optional external HR strap later (a second `requestDevice` filtered on 0x180D) | Use |
| The console sleeps after 4 minutes and drops BLE | Breaks in the data | H | Pause and reconnect; the "pedal or press M" hint | Capture step 7 |
| The screen turns off (wake lock refused, or the user locks the phone) | The page freezes after about 1 minute and data is lost | M | Wake lock re-acquired on visibility; gaps turned into pauses; possible recovery from bike counters | Test with the screen off |
| Another app (FitShow, Zwift) holds the bike's only connection | Not in the chooser | M | Help sheet | |
| A stale Android bond | Connection or authentication fails | L–M | "Forget" instructions | |
| A Sport0x twin module gets chosen | Odd power or values | L | Banner; prefer the "Toputure" name | Chooser listing |
| The bike sends 20-byte packets (MTU 23) | Records split | H | Merge field by field | Capture |
| `getDevices()` slips past Chrome 169 | 3 taps at every launch | M | Feature detection; the user may turn on the flag | chromestatus |
| Chrome clears data, or uninstall deletes it | Rides lost | L–M | `persist()`; backup reminders; export | |
| GitHub Pages' shared origin and 10-minute cache | Storage clashes; stale files | M | Unique names; `cache:'reload'`; or Cloudflare Pages | |
| NP, IF and TSS trademarks | Legal, only if the app is published | L | Neutral labels if published | |

### 6.2 Unknowns

**About the TEB6** (see §1.8; §1.9 has the answers from the real bike):
- the exact advertised name(s), and whether a second module exists;
- the services and characteristics, and which 2AD2 fields are sent;
- whether 2ACE is present;
- the speed/cadence ratio;
- whether the bike sends power, and what kind;
- whether a resistance field is sent;
- the HR path;
- whether FFF1 streams on its own;
- the FitShow energy unit;
- whether BLE survives console sleep;
- whether data keeps flowing at 0 rpm;
- whether imperial mode changes the BLE speed;
- the battery type;
- whether the bond matters.

**About the platform:**
- whether queued notifications arrive in a burst after a freeze;
- whether uninstalling the app keeps IndexedDB;
- whether the chooser always needs two taps (select, then Pair) on this phone;
- how audio cues interact with the user's music app;
- whether `<a download>` works from the installed app;
- whether vibration can be felt in the phone mount;
- how the `system-ui` font maps on this phone's skin.

**About the specs:**
- the content of FTMP v1.0.1 and of erratum 23224, which could not be read;
- why the current GATT Specification Supplement uses uint8 resistance with an inconsistent scaling note.

### 6.3 Capture checklist on the real phone

**A. nRF Connect, about 10 minutes:**
1. Wake the console with M or by pedalling. Close FitShow, Kinomap, Zwift and MyWhoosh.
2. **Scan:**
   - note every name near the bike, `Toputure TEB6` and any `Sport0x-…`;
   - note whether 0x1826 and/or 0xFFF0 are in the advertising data.
3. **Connect:**
   - save the full service and characteristic list with properties;
   - read 2ACC, 2AD6 and Device Information, and note the MTU.
4. **Subscribe to 2AD2** and log hex:
   - pedal at about 50, 70 and 90 rpm, at knob levels 2 and 8;
   - hold the grips part of the time;
   - stop pedalling for 30 s.

   Then subscribe to 2ACE, 2A37 and FFF1 if they exist, and note what arrives.
5. Check whether FFF1 streams on its own. If not, send `02 42 42 03` on FFF2 and see whether it answers. Send **no** `44 xx` frames.
6. Check whether data keeps flowing at 0 rpm.
7. **Sleep test:** stop for more than 4 minutes. Does the link drop, or does it go silent? Does the bike advertise again when pedalled?
8. Hold M for 6 s (imperial). Does the BLE speed change scale? Switch back.
9. Try connecting while bonded, then after "Forget".

**B. The app's diagnostics build (M0) on the same phone:**
1. Do the chooser filters show the bike?
2. Export the diagnostics log for a 10-minute ride.
3. Record the plausibility results (§1.6.3) and finalise the parser settings.

**C. Platform tests:**
1. With the screen off for more than 1 minute while connected: is the link still up on return, and how big is the data gap?
2. Is the wake lock ever refused?
3. Ride for 2 hours: check memory use and chunk writes, then force-close mid-ride and check the recovery prompt.
4. Test with sweat on the screen: Finish needs a hold, and Lock works.
5. Check legibility at 60–80 cm, and after a hard 5-minute effort.

---

## 7. Sources

### 7.1 Research files (all in `…/scratchpad/research/`)

- **[product]** `product.md`: TEB6 product, manual and listings.
- **[opensource]** `opensource.md`: QZ, VéloQuest, open-sx600 and FitShow. Corrected by **[osv]** `opensource.verify.md`.
- **[specs]** `specs.md`: FTMS, CPS, CSC, HRS, DIS, BAS and the blocklist. Corrected by **[spv]** `specs.verify.md`.
- **[webbt]** `webbt.md`: Web Bluetooth and PWA on Chrome for Android. Corrected by **[wbv]** `webbt.verify.md`.
- **[metrics]** `metrics.md`.
- **[ux]** `ux.md`.
- **Cached raw sources** are in `raw/`, including the QZ logs L1–L7 (L6 = TBE5, 2026-10-19) and Chromium sources.

### 7.2 Key external sources (accessed 2026-11-25 unless dated)

**Product**
- [az-de] Amazon.de listing: https://www.amazon.de/dp/B0H41KKH2X
- [az-uk] https://www.amazon.co.uk/dp/B0H41KKH2X
- [az-fr] https://www.amazon.fr/dp/B0H41KKH2X
- [az-es] https://www.amazon.es/dp/B0H41KKH2X
- [man6] TEB6 manual (Ver. 1.0, DoC 2026-04-29): https://m.media-amazon.com/images/I/A1SOI+n9JvL.pdf
- [tp-faq] Toputure FAQ: https://toputure.com/pages/toputure-faqs

**Prior art**
- [qz-src] QZ (qdomyos-zwift) at commit 4512345 (2026-11-25): https://github.com/cagnulein/qdomyos-zwift. Includes `src/devices/bluetooth.cpp` L2524–2526 and L2562, `ftmsbike.cpp`, `fitplusbike.cpp` and `fitshowtreadmill.cpp`.
- QZ issues and PRs:
  - #3814 (TEB1, 2025-10-29): https://github.com/cagnulein/qdomyos-zwift/issues/3814
  - #4591 (2026-04-29): https://github.com/cagnulein/qdomyos-zwift/issues/4591
  - #4741, #4828/#4829, #4795, #5203
  - #5354/#5355 (closed unmerged 2026-11-07): https://github.com/cagnulein/qdomyos-zwift/pull/5354
- VéloQuest / Programme-velo (October 2026, no licence; described, not reused): https://github.com/AstrowareConception/Programme-velo
- open-sx600 (GPL-3.0, 2026-11-23): https://github.com/jonathan249/open-sx600

**Specifications**
- FitShow bike protocol v1.0 (2016): https://fitshow.com/download/%E8%BF%90%E5%8A%A8%E7%A7%80%E8%BD%A6%E8%A1%A8%E8%93%9D%E7%89%99%E9%80%9A%E8%AE%AF%E5%8D%8F%E8%AE%AE.pdf
- Third-party copy of the FitShow protocol: https://github.com/limdongkyu/fitshow-device-protocol
- Bluetooth SIG FTMS v1.0 (2017-02-14): https://www.bluetooth.org/docman/handlers/downloaddoc.ashx?doc_id=423422
- FTMS v1.0.1 (adopted 2024-10-01), mirror: https://www.fitmonster.club/SDK/FTMS_v101.pdf
- GATT Specification Supplement (2026-09-09): https://btprodspecificationrefs.blob.core.windows.net/gatt-specification-supplement/GATT_Specification_Supplement.pdf
- SIG GSS YAML: https://bitbucket.org/bluetooth-SIG/public
- Legacy 2017 GATT XML mirror: https://github.com/oesmith/gatt-xml
- Web Bluetooth GATT blocklist: https://github.com/WebBluetoothCG/registries/blob/master/gatt_blocklist.txt

**Chromium and Chrome**
- [CR] Chromium source, `main` plus the stable tags 158.0.8127.93 and 159.0.8154.33: https://chromium.googlesource.com/chromium/src/+/main/
  - `bluetooth_device_chooser_controller.cc`, `bluetooth_allowed_devices.cc`, `web_bluetooth_service_impl.cc`
  - `ChromeBluetoothDevice.java`, `bluetooth_remote_gatt_characteristic_android.cc`
  - `page_scheduler_impl.cc`, `installable_evaluator.cc`
- chromestatus, `getDevices()` (updated 2026-09-14): https://chromestatus.com/feature/4797798639730688
- chromestatus, faster freezing of background pages on Android: https://chromestatus.com/feature/5386725031149568
- Chrome release dates: https://chromiumdash.appspot.com/fetch_milestone_schedule

**Web platform**
- MDN `requestDevice` (2025-06-23): https://developer.mozilla.org/en-US/docs/Web/API/Bluetooth/requestDevice
- web.dev WebAPKs: https://web.dev/articles/webapks
- web.dev install criteria: https://web.dev/articles/install-criteria
- web.dev persistent storage: https://web.dev/articles/persistent-storage
- GitHub Pages limits: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- Cloudflare Pages limits (2026-11-19): https://developers.cloudflare.com/pages/platform/limits/

**Metrics**
- GoldenCheetah source (2026-11): https://github.com/GoldenCheetah/GoldenCheetah
- TrainingPeaks, NP/IF/TSS (updated 2026-05-11): https://www.trainingpeaks.com/learn/articles/normalized-power-intensity-factor-training-stress/
- TrainingPeaks, power training levels (updated 2026-07-18): https://www.trainingpeaks.com/learn/articles/power-training-levels/
- Keytel 2005 (J Sports Sci 23:289-297), checked in the author's thesis: https://open.uct.ac.za/bitstreams/747719f4-2e40-4142-85da-716b5dd763bc/download
- Sitko 2022 (IJSPP 17:9-15, doi:10.1123/ijspp.2020-0923)
- Borszcz 2024 (IJSPP, PubMed 38569579)

**UX**
- Zwift HUD article (updated 2026-10-21): https://support.zwift.com/en_us/using-the-heads-up-display-when-cycling-rJepA4beS
- Peloton pause button (updated 2025-06-09): https://www.onepeloton.com/blog/pause-button
- Android for Cars design principles (2026-03-02): https://docs.partner.android.com/drivingux/foundations/design-principles
- Bayne et al. 2020, Frontiers in Psychology: https://www.frontiersin.org/articles/10.3389/fpsyg.2020.608426
- WCAG 2.2: https://www.w3.org/WAI/WCAG22/Understanding/
