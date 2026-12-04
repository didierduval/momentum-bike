// Outdoor files (2.13.0, D43; pure, no DOM): GPX 1.1 and Garmin TCX for one outdoor activity, from its stored
// streams, and their file names. Strava, Garmin Connect and most apps take either. `hideEnds` (on by default in the
// view) leaves out the first and last 200 m, so a file that leaves the phone does not show where you live. Samples
// without a position are left out of GPX; TCX keeps their time, distance and heart rate.

import { GEO_RULES, sportOf, trimRange } from './geo.js';

export const GPX_MIME = 'application/gpx+xml';
export const TCX_MIME = 'application/vnd.garmin.tcx+xml';

const TCX_SPORT = Object.freeze({ walk: 'Other', run: 'Running', ride: 'Biking' });
const GPX_TYPE = Object.freeze({ walk: 'walking', run: 'running', ride: 'cycling' });
const XML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const esc = (s) => String(s ?? '').replace(XML_INVALID, '').replace(/[&<>"']/g, (c) => XML_ENTITIES[c]);
const iso = (ms) => new Date(ms).toISOString();
const at = (col, i) => (Array.isArray(col) && isNum(col[i]) ? col[i] : null);
const pad2 = (n) => String(n).padStart(2, '0');

/** An outdoor record with a start time and its kind. @param {unknown} r */
export function isOutdoorExport(r) {
  return !!r && typeof r === 'object' && r.kind === 'outdoor' && isNum(r.startedAt);
}

/** The sample indexes a file keeps: all, or without the first and last 200 m. */
function range(streams, hideEnds) {
  const n = Array.isArray(streams?.t) ? streams.t.length : 0;
  if (!n) return null;
  if (!hideEnds) return { from: 0, to: n - 1 };
  return trimRange(streams.distance, GEO_RULES.trimM);
}

/**
 * GPX 1.1 with heart rate and cadence in Garmin's TrackPointExtension. Null when nothing is left to write.
 * @param {object} record @param {object} streams
 * @param {{ name?: string, hideEnds?: boolean }} [opts]
 * @returns {string|null}
 */
export function toGPX(record, streams, { name = '', hideEnds = true } = {}) {
  if (!isOutdoorExport(record)) throw new TypeError('toGPX: outdoor records only');
  const r = range(streams, hideEnds);
  if (!r) return null;
  const sport = sportOf(record.outdoor?.sport);
  const pts = [];
  for (let i = r.from; i <= r.to; i++) {
    const lat = at(streams.lat, i);
    const lon = at(streams.lon, i);
    const t = at(streams.t, i);
    if (lat === null || lon === null || t === null) continue;
    const alt = at(streams.alt, i);
    const hr = at(streams.hr, i);
    const cad = at(streams.cadence, i);
    const ext = hr !== null || cad !== null
      ? `<extensions><gpxtpx:TrackPointExtension>${hr !== null ? `<gpxtpx:hr>${Math.round(hr)}</gpxtpx:hr>` : ''}${
        cad !== null ? `<gpxtpx:cad>${Math.round(cad / 2)}</gpxtpx:cad>` : ''}</gpxtpx:TrackPointExtension></extensions>`
      : '';
    pts.push(`<trkpt lat="${lat}" lon="${lon}">${alt !== null ? `<ele>${alt}</ele>` : ''}<time>${
      iso(record.startedAt + t * 1000)}</time>${ext}</trkpt>`);
  }
  if (!pts.length) return null;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Momentum" xmlns="http://www.topografix.com/GPX/1/1"'
      + ' xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">',
    `<metadata><time>${iso(record.startedAt)}</time></metadata>`,
    `<trk><name>${esc(name)}</name><type>${GPX_TYPE[sport]}</type><trkseg>`,
    ...pts,
    '</trkseg></trk>',
    '</gpx>',
    '',
  ].join('\n');
}

/**
 * Garmin TCX: one lap, a track point per sample, positions where known. Null when nothing is left to write.
 * @param {object} record @param {object} streams
 * @param {{ name?: string, hideEnds?: boolean }} [opts]
 * @returns {string|null}
 */
export function toOutdoorTCX(record, streams, { name = '', hideEnds = true } = {}) {
  if (!isOutdoorExport(record)) throw new TypeError('toOutdoorTCX: outdoor records only');
  const r = range(streams, hideEnds);
  if (!r) return null;
  const sport = sportOf(record.outdoor?.sport);
  const d0 = hideEnds ? at(streams.distance, r.from) ?? 0 : 0;
  const t0 = at(streams.t, r.from) ?? 0;
  const pts = [];
  let hrSum = 0;
  let hrN = 0;
  let hrMax = 0;
  let lastD = 0;
  for (let i = r.from; i <= r.to; i++) {
    const t = at(streams.t, i);
    if (t === null) continue;
    const lat = at(streams.lat, i);
    const lon = at(streams.lon, i);
    const alt = at(streams.alt, i);
    const dist = at(streams.distance, i);
    const hr = at(streams.hr, i);
    if (hr !== null) {
      hrSum += hr;
      hrN += 1;
      hrMax = Math.max(hrMax, hr);
    }
    if (dist !== null) lastD = dist - d0;
    pts.push(`<Trackpoint><Time>${iso(record.startedAt + t * 1000)}</Time>${
      lat !== null && lon !== null ? `<Position><LatitudeDegrees>${lat}</LatitudeDegrees><LongitudeDegrees>${lon}</LongitudeDegrees></Position>` : ''}${
      alt !== null ? `<AltitudeMeters>${alt}</AltitudeMeters>` : ''}${
      dist !== null ? `<DistanceMeters>${Number((dist - d0).toFixed(1))}</DistanceMeters>` : ''}${
      hr !== null ? `<HeartRateBpm><Value>${Math.round(hr)}</Value></HeartRateBpm>` : ''}</Trackpoint>`);
  }
  if (!pts.length) return null;
  const secs = Math.max(0, (at(streams.t, r.to) ?? t0) - t0);
  const kcal = isNum(record.summary?.kcal) ? Math.round(record.summary.kcal) : 0;
  const start = iso(record.startedAt + t0 * 1000);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"'
      + ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    `<Activities><Activity Sport="${TCX_SPORT[sport]}"><Id>${start}</Id>`,
    `<Lap StartTime="${start}"><TotalTimeSeconds>${secs}</TotalTimeSeconds><DistanceMeters>${
      Number(lastD.toFixed(1))}</DistanceMeters><Calories>${kcal}</Calories>${
      hrN ? `<AverageHeartRateBpm><Value>${Math.round(hrSum / hrN)}</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>${
        Math.round(hrMax)}</Value></MaximumHeartRateBpm>` : ''}<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>`,
    ...pts,
    '</Track></Lap>',
    `<Notes>${esc(name)}</Notes>`,
    '<Creator xsi:type="Device_t"><Name>Momentum</Name></Creator>',
    '</Activity></Activities>',
    '</TrainingCenterDatabase>',
    '',
  ].join('\n');
}

/**
 * The file name: momentum-2026-12-04-0730-walk.gpx (local time).
 * @param {object} record @param {'gpx'|'tcx'} ext
 */
export function outdoorFileName(record, ext) {
  const d = new Date(isNum(record?.startedAt) ? record.startedAt : 0);
  const day = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
  return `momentum-${day}-${sportOf(record?.outdoor?.sport)}.${ext === 'tcx' ? 'tcx' : 'gpx'}`;
}
