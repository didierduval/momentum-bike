// Bluetooth UUID constants (services, characteristics), the optionalServices list and the
// chooser name prefixes for the bike, plus nameOf() for the diagnostics GATT tree.
// Pure. Every UUID is a canonical lower-case 128-bit string: Chrome rejects upper-case strings and
// hex strings such as '0x1826' (research webbt.verify row 6); Bluefy on iOS rejects plain numbers.

const SIG_SUFFIX = '-0000-1000-8000-00805f9b34fb';
const SIG_RE = /^([0-9a-f]{8})-0000-1000-8000-00805f9b34fb$/;
const UUID128_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Expand a 16-bit (or 32-bit) Bluetooth SIG alias into the canonical lower-case 128-bit UUID.
 * @param {number} n e.g. 0x1826
 * @returns {string} e.g. '00001826-0000-1000-8000-00805f9b34fb'
 */
export function uuid16(n) {
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) throw new TypeError(`invalid UUID alias ${n}`);
  return n.toString(16).padStart(8, '0') + SIG_SUFFIX;
}

/** Services the app may use. FITSHOW = 0xFFF0, the vendor UART of FitShow-type modules. */
export const SVC = Object.freeze({
  FTMS: uuid16(0x1826),
  CPS: uuid16(0x1818),
  CSC: uuid16(0x1816),
  HRS: uuid16(0x180d),
  BATTERY: uuid16(0x180f),
  DIS: uuid16(0x180a),
  FITSHOW: uuid16(0xfff0),
  RSC: uuid16(0x1814), // stage 5: Running Speed and Cadence (a footpod)
});

/** Characteristics the app may use (all verified against the SIG assigned numbers). */
export const CHR = Object.freeze({
  INDOOR_BIKE_DATA: uuid16(0x2ad2),
  CROSS_TRAINER_DATA: uuid16(0x2ace),
  FTMS_FEATURE: uuid16(0x2acc),
  TRAINING_STATUS: uuid16(0x2ad3),
  SUPPORTED_SPEED: uuid16(0x2ad4),
  SUPPORTED_INCLINATION: uuid16(0x2ad5),
  SUPPORTED_RESISTANCE: uuid16(0x2ad6),
  SUPPORTED_HR: uuid16(0x2ad7),
  SUPPORTED_POWER: uuid16(0x2ad8),
  FTMS_CONTROL_POINT: uuid16(0x2ad9),
  FTMS_STATUS: uuid16(0x2ada),
  CP_MEASUREMENT: uuid16(0x2a63),
  CP_FEATURE: uuid16(0x2a65),
  CSC_MEASUREMENT: uuid16(0x2a5b),
  CSC_FEATURE: uuid16(0x2a5c),
  HR_MEASUREMENT: uuid16(0x2a37),
  BODY_SENSOR_LOCATION: uuid16(0x2a38),
  BATTERY_LEVEL: uuid16(0x2a19),
  MANUFACTURER: uuid16(0x2a29),
  MODEL: uuid16(0x2a24),
  FIRMWARE: uuid16(0x2a26),
  HARDWARE: uuid16(0x2a27),
  SOFTWARE: uuid16(0x2a28),
  FITSHOW_NOTIFY: uuid16(0xfff1),
  FITSHOW_WRITE: uuid16(0xfff2),
  TREADMILL_DATA: uuid16(0x2acd), // stage 5 machines
  ROWER_DATA: uuid16(0x2ad1),
  RSC_MEASUREMENT: uuid16(0x2a53),
});

const NORDIC_UART = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';

/**
 * Every service the app may touch: requestDevice() only grants filters[].services plus
 * optionalServices, and the "show all devices" path needs them all here. The last three are
 * diagnostics-only, so the GATT tree can show the other FitShow/vendor UART pairs (FFE0, AE00 on the
 * TEB5 module; Nordic UART is a common guess). None is on the Web Bluetooth GATT blocklist (only HID
 * 0x1812, TI OAD f000ffc0-…, Nordic legacy DFU, 0x00060000, 0xFFF9, 0xFFFD, 0xFDE2 are), and the
 * blocklisted Serial Number characteristic 0x2A25 is never read.
 */
export const OPTIONAL_SERVICES = Object.freeze([
  SVC.FTMS, SVC.CPS, SVC.CSC, SVC.HRS, SVC.BATTERY, SVC.DIS, SVC.FITSHOW, SVC.RSC,
  uuid16(0xffe0), uuid16(0xae00), NORDIC_UART,
]);

/**
 * Case-sensitive `namePrefix` chooser filters (Chrome compares with StartsWith(..., SENSITIVE)
 * against the device's own name, not an Android alias). 'Toputure' covers "Toputure TEB6" (the name
 * in the TEB6 manual) and "Toputure-TEB4"; 'TOPUTURE' covers the upper-case "TOPUTURE-…" seen by QZ;
 * 'TEB' a bare model code (Toputure TP1 treadmills advertise just "TP1"); 'Sport0' the second,
 * cadence-only "Sport01-xxxx"/"Sport02-xxxx" module identity of TEB1/TEB5 siblings.
 */
export const BIKE_NAME_PREFIXES = Object.freeze(['Toputure', 'TOPUTURE', 'TEB', 'Sport0']);

const NAMES = new Map([
  [0x1800, 'Generic Access'], [0x1801, 'Generic Attribute'], [0x180a, 'Device Information'],
  [0x180d, 'Heart Rate'], [0x180f, 'Battery'], [0x1816, 'Cycling Speed and Cadence'],
  [0x1818, 'Cycling Power'], [0x181c, 'User Data'], [0x1826, 'Fitness Machine'],
  [0x1814, 'Running Speed and Cadence'], [0x2a53, 'RSC Measurement'], [0x2a54, 'RSC Feature'],
  [0x2a00, 'Device Name'], [0x2a01, 'Appearance'], [0x2a04, 'Preferred Connection Parameters'],
  [0x2a05, 'Service Changed'], [0x2a19, 'Battery Level'], [0x2a23, 'System ID'],
  [0x2a24, 'Model Number'], [0x2a25, 'Serial Number (blocklisted)'], [0x2a26, 'Firmware Revision'],
  [0x2a27, 'Hardware Revision'], [0x2a28, 'Software Revision'], [0x2a29, 'Manufacturer Name'],
  [0x2a2a, 'Regulatory Certification Data'], [0x2a37, 'Heart Rate Measurement'],
  [0x2a38, 'Body Sensor Location'], [0x2a39, 'Heart Rate Control Point'], [0x2a50, 'PnP ID'],
  [0x2a55, 'SC Control Point'], [0x2a5b, 'CSC Measurement'], [0x2a5c, 'CSC Feature'],
  [0x2a5d, 'Sensor Location'], [0x2a63, 'Cycling Power Measurement'], [0x2a64, 'Cycling Power Vector'],
  [0x2a65, 'Cycling Power Feature'], [0x2a66, 'Cycling Power Control Point'],
  [0x2acc, 'Fitness Machine Feature'], [0x2acd, 'Treadmill Data'], [0x2ace, 'Cross Trainer Data'],
  [0x2acf, 'Step Climber Data'], [0x2ad0, 'Stair Climber Data'], [0x2ad1, 'Rower Data'],
  [0x2ad2, 'Indoor Bike Data'], [0x2ad3, 'Training Status'], [0x2ad4, 'Supported Speed Range'],
  [0x2ad5, 'Supported Inclination Range'], [0x2ad6, 'Supported Resistance Level Range'],
  [0x2ad7, 'Supported Heart Rate Range'], [0x2ad8, 'Supported Power Range'],
  [0x2ad9, 'Fitness Machine Control Point'], [0x2ada, 'Fitness Machine Status'],
  [0x2901, 'User Description'], [0x2902, 'Client Characteristic Configuration'],
  [0x2904, 'Presentation Format'],
  [0xfff0, 'FitShow UART'], [0xfff1, 'FitShow Notify'], [0xfff2, 'FitShow Write'],
  [0xffe0, 'Vendor UART FFE0'], [0xffe1, 'Vendor UART FFE1'], [0xffe4, 'Vendor UART FFE4'],
  [0xae00, 'Vendor UART AE00'], [0xae01, 'Vendor UART AE01'], [0xae02, 'Vendor UART AE02'],
].map(([n, name]) => [uuid16(n), name]));
NAMES.set(NORDIC_UART, 'Nordic UART');
NAMES.set('f000ffc0-0451-4000-b000-000000000000', 'TI OAD (blocklisted)');
NAMES.set('5833ff01-9b8b-5191-6142-22a4536ef123', 'Phyplus OTA');

/**
 * Canonical lower-case 128-bit form of a UUID given as a number, a 128-bit string in any case, or a
 * short hex string ('2AD2', '0x2ad2'). Returns null when the input is not a UUID.
 * @param {number|string} uuid
 * @returns {string|null}
 */
export function canonicalUuid(uuid) {
  if (typeof uuid === 'number') return Number.isInteger(uuid) && uuid >= 0 && uuid <= 0xffffffff ? uuid16(uuid) : null;
  if (typeof uuid !== 'string') return null;
  const s = uuid.trim().toLowerCase();
  if (UUID128_RE.test(s)) return s;
  const short = /^(?:0x)?([0-9a-f]{1,8})$/.exec(s);
  return short ? uuid16(parseInt(short[1], 16)) : null;
}

/**
 * Human name of a service/characteristic/descriptor UUID for diagnostics; unknown SIG-based UUIDs
 * come back as their short hex ('0x2A99'), unknown vendor UUIDs as the lower-case 128-bit string.
 * @param {number|string} uuid
 * @returns {string}
 */
export function nameOf(uuid) {
  const key = canonicalUuid(uuid);
  if (!key) return typeof uuid === 'string' && uuid ? uuid : 'unknown';
  const known = NAMES.get(key);
  if (known) return known;
  const sig = SIG_RE.exec(key);
  if (!sig) return key;
  const hex = sig[1].startsWith('0000') ? sig[1].slice(4) : sig[1];
  return '0x' + hex.toUpperCase();
}
