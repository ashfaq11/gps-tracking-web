#!/usr/bin/env node
/**
 * Push demo devices and location history into a running API.
 *
 *   npm run seed                       # 10 devices on real Indian highways
 *   npm run seed -- --devices 4 --hours 2 --interval 30
 *   npm run seed -- --live 10          # then keep driving, one fix / 10s
 *
 * Every position goes through POST /api/v1/ingest/location, the same
 * endpoint a phone client would use, so the rows are indistinguishable from
 * real ones and every read endpoint the dashboard calls has something to
 * return. The API rejects that endpoint with 503 until INGEST_API_KEY is set
 * on the server; set the matching value in this repo's .env.
 *
 * Tracks follow real roads. Each device is assigned an Indian highway
 * corridor and the route geometry is fetched from OSRM's public demo server
 * (free, no key), then walked at a plausible speed. Positions therefore sit
 * on the carriageway and the heading follows the curve of the road, which
 * synthetic drift never does -- a trail that cuts across fields is obviously
 * fake the moment anyone zooms in. If OSRM cannot be reached the seeder falls
 * back to straight-line movement rather than failing.
 *
 * One thing this cannot fake: `received_at` is stamped by the server at
 * insert (api/repository.py), so a backfilled run arrives all at once no
 * matter what `fixed_at` says. Every device therefore reads as Live and the
 * fixes-over-time chart shows a single tall bucket. The trail, the per-fix
 * timestamps and the telemetry are all real; a spread-out ingestion history
 * needs rows written straight to Postgres. Use `--live` to watch the
 * dashboard update for real instead.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function readEnv() {
  const path = resolve(root, '.env');
  const values = {};
  if (existsSync(path)) {
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      values[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    }
  }
  return { ...values, ...Object.fromEntries(Object.entries(process.env).filter(([, v]) => v)) };
}

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = Number(process.argv[index + 1]);
  return Number.isFinite(value) ? value : fallback;
}

const env = readEnv();
const base = (env.API_BASE_URL || env.API_PROXY_TARGET || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const apiKey = env.INGEST_API_KEY || '';
const deviceCount = Math.max(1, arg('devices', 10));
const hours = Math.max(0.25, arg('hours', 6));
const intervalSec = Math.max(5, arg('interval', 60));
/** Seconds between live pushes; 0 (the default) seeds once and exits. */
const liveSec = Math.max(0, arg('live', 0));
const OSRM = env.OSRM_URL || 'https://router.project-osrm.org';

if (!apiKey) {
  console.error(
    'INGEST_API_KEY is empty.\n' +
      'Set it in .env here AND start the API with the same value, e.g.\n' +
      '  INGEST_API_KEY=dev-secret API_BACKEND=memory python -m api',
  );
  process.exit(1);
}

/**
 * Real Indian road corridors, one per device. Each is a genuine intercity
 * route, so the trail on the map follows a highway someone could drive.
 */
const CORRIDORS = [
  { name: 'Bengaluru → Mysuru (NH275)', from: [12.9716, 77.5946], to: [12.2958, 76.6394] },
  { name: 'Mumbai → Pune (Expressway)', from: [19.076, 72.8777], to: [18.5204, 73.8567] },
  { name: 'Delhi → Jaipur (NH48)', from: [28.6139, 77.209], to: [26.9124, 75.7873] },
  { name: 'Chennai → Puducherry (ECR)', from: [13.0827, 80.2707], to: [11.9416, 79.8083] },
  { name: 'Hyderabad → Vijayawada (NH65)', from: [17.385, 78.4867], to: [16.5062, 80.648] },
  { name: 'Ahmedabad → Vadodara (NE1)', from: [23.0225, 72.5714], to: [22.3072, 73.1812] },
  { name: 'Kolkata → Durgapur (NH19)', from: [22.5726, 88.3639], to: [23.5204, 87.3119] },
  { name: 'Pune → Nashik (NH60)', from: [18.5204, 73.8567], to: [19.9975, 73.7898] },
  { name: 'Jaipur → Ajmer (NH48)', from: [26.9124, 75.7873], to: [26.4499, 74.6399] },
  { name: 'Kochi → Thrissur (NH544)', from: [9.9312, 76.2673], to: [10.5276, 76.2144] },
];

/**
 * A device's behaviour, so the telemetry is not all identical: most drive,
 * one is parked at its depot, one has a poor sky view.
 */
function profileFor(index, total) {
  if (index === total - 1) return { kind: 'parked', label: 'parked' };
  if (index === total - 2) return { kind: 'weak', label: 'driving, weak GPS' };
  return { kind: 'driving', label: 'driving' };
}

const R_EARTH = 6371000;
const toRad = (deg) => (deg * Math.PI) / 180;
const toDeg = (rad) => (rad * 180) / Math.PI;

function metresBetween([lat1, lon1], [lat2, lon2]) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b, which is the heading a vehicle would report. */
function bearingBetween([lat1, lon1], [lat2, lon2]) {
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Point at `fraction` between two coordinates. Linear is fine over ~100 m. */
function lerp([lat1, lon1], [lat2, lon2], fraction) {
  return [lat1 + (lat2 - lat1) * fraction, lon1 + (lon2 - lon1) * fraction];
}

/** Fetch a driving route as [lat, lon] pairs. Null when OSRM is unavailable. */
async function fetchRoute(corridor) {
  const [fromLat, fromLon] = corridor.from;
  const [toLat, toLon] = corridor.to;
  const url =
    `${OSRM}/route/v1/driving/${fromLon},${fromLat};${toLon},${toLat}` +
    '?overview=full&geometries=geojson';
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
    if (!response.ok) return null;
    const body = await response.json();
    const coordinates = body?.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
    // GeoJSON is [lon, lat]; everything else here is [lat, lon].
    return coordinates.map(([lon, lat]) => [lat, lon]);
  } catch {
    return null;
  }
}

/**
 * Pre-measure a route so a position can be found by distance travelled.
 *
 * `cum[i]` is the distance from the start to vertex i, so locating a vehicle
 * is a search over that array rather than a walk from the beginning.
 */
function measure(route) {
  const cum = [0];
  for (let i = 1; i < route.length; i++) {
    cum.push(cum[i - 1] + metresBetween(route[i - 1], route[i]));
  }
  return { cum, length: cum[cum.length - 1] };
}

/**
 * Where a vehicle is after travelling `distance` metres along a route.
 *
 * A route is finite and a shift is not, so at the far end the vehicle turns
 * around and drives back -- a triangle wave over the route length. It used
 * to wrap to the start instead, which teleported the vehicle across the
 * country and drew a straight line through the trail that no road follows.
 * Turning around keeps every segment on tarmac, and a return leg is what a
 * delivery run actually looks like.
 */
function positionAt(route, measured, distance) {
  const { cum, length } = measured;
  if (length <= 0) {
    return { lat: route[0][0], lon: route[0][1], course: 0 };
  }

  const cycle = distance % (2 * length);
  const forward = cycle <= length;
  const along = forward ? cycle : 2 * length - cycle;

  // Last vertex at or before `along`.
  let low = 0;
  let high = cum.length - 1;
  while (low < high - 1) {
    const mid = (low + high) >> 1;
    if (cum[mid] <= along) low = mid;
    else high = mid;
  }

  const legLength = cum[low + 1] - cum[low];
  const fraction = legLength > 0 ? (along - cum[low]) / legLength : 0;
  const [lat, lon] = lerp(route[low], route[low + 1], fraction);

  // Driving the return leg means facing the other way.
  const course = forward
    ? bearingBetween(route[low], route[low + 1])
    : bearingBetween(route[low + 1], route[low]);

  return { lat, lon, course: Math.round(course) % 360 };
}

/**
 * Walk a route, emitting a position every `intervalSec` of simulated time.
 *
 * Distance covered per step comes from the speed, so the sampling follows
 * the road's own geometry rather than its vertex spacing -- OSRM emits
 * vertices densely on bends and sparsely on straights, and sampling those
 * directly would make a vehicle appear to crawl through corners and teleport
 * down highways.
 */
function walk(route, { steps, intervalSec, speedAt }) {
  const measured = measure(route);
  const positions = [];
  let travelled = 0;

  for (let i = 0; i < steps; i++) {
    const speed = speedAt(i);
    travelled += (speed * 1000 / 3600) * intervalSec;
    const at = positionAt(route, measured, travelled);
    positions.push({ lat: at.lat, lon: at.lon, speed, course: at.course });
  }
  return { positions, travelled, measured };
}

/** Straight-line fallback, used only when OSRM cannot be reached. */
function straightRoute(corridor) {
  const points = [];
  for (let i = 0; i <= 200; i++) {
    points.push(lerp(corridor.from, corridor.to, i / 200));
  }
  return points;
}

async function post(body) {
  const response = await fetch(`${base}/api/v1/ingest/location`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`${response.status} ${response.statusText} - ${text.slice(0, 200)}`);
  }
}

// --- build the tracks ------------------------------------------------------

const stepCount = Math.floor((hours * 3600) / intervalSec);
const now = Date.now();

console.log(`Routing ${deviceCount} devices on Indian highways via OSRM…`);

const tracks = [];
let routed = 0;
for (let index = 0; index < deviceCount; index++) {
  const corridor = CORRIDORS[index % CORRIDORS.length];
  const profile = profileFor(index, deviceCount);
  // IMEIs are 15 digits; keep them plausible so they look like hardware.
  const deviceId = `86812030337${String(2000 + index * 37).slice(-4)}`;

  const road = await fetchRoute(corridor);
  if (road) routed++;
  const route = road ?? straightRoute(corridor);

  // Cruise around 60 km/h with traffic slowing it, and the odd full stop.
  const speedAt = (i) =>
    profile.kind === 'parked'
      ? 0
      : Math.max(0, Math.round(58 + 22 * Math.sin(i / 9) + (Math.random() * 8 - 4)));

  const { positions, travelled, measured } = walk(route, {
    steps: stepCount + 1,
    intervalSec,
    speedAt,
  });

  tracks.push({
    deviceId,
    corridor,
    profile,
    route,
    measured,
    travelled,
    onRoad: Boolean(road),
    points: positions.map((position, i) => ({
      device_id: deviceId,
      latitude: Number(position.lat.toFixed(6)),
      longitude: Number(position.lon.toFixed(6)),
      speed_kmh: position.speed,
      course_deg: position.course,
      gps_fixed: profile.kind === 'weak' ? Math.random() > 0.25 : true,
      satellites:
        profile.kind === 'weak'
          ? 3 + Math.floor(Math.random() * 3)
          : 7 + Math.floor(Math.random() * 5),
      fixed_at: new Date(now - (stepCount - i) * intervalSec * 1000).toISOString(),
    })),
  });
}

if (routed < deviceCount) {
  console.warn(
    `  ${deviceCount - routed} device(s) fell back to straight lines: OSRM was unreachable.`,
  );
}

const total = tracks.reduce((sum, track) => sum + track.points.length, 0);
console.log(`Seeding ${deviceCount} devices, ${total} positions -> ${base}\n`);

let sent = 0;
let failed = 0;
for (const track of tracks) {
  for (const point of track.points) {
    try {
      await post(point);
      sent++;
    } catch (error) {
      failed++;
      if (failed <= 3) console.error(`  ${track.deviceId}: ${error.message}`);
      if (failed > 20) {
        console.error('Too many failures, stopping.');
        process.exit(1);
      }
    }
  }
  console.log(
    `  ${track.deviceId}  ${String(track.points.length).padStart(4)} fixes  ` +
      `${track.corridor.name}${track.onRoad ? '' : ' (straight line)'}  (${track.profile.label})`,
  );
}

console.log(`\nDone: ${sent} accepted, ${failed} failed.`);
if (!sent) process.exit(1);

if (!liveSec) {
  console.log('Open the dashboard and sign in to see them.');
  console.log('Tip: re-run with --live 10 to keep the fleet driving.');
  process.exit(0);
}

// Live mode: keep each device driving down its route from where it stopped.
// This is the only way to get a believable ingestion history, because
// received_at is the moment the API accepts the row.
console.log(`\nLive: one fix per device every ${liveSec}s. Ctrl-C to stop.`);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

for (let round = 1; ; round++) {
  await sleep(liveSec * 1000);
  for (const track of tracks) {
    const speedAt = () =>
      track.profile.kind === 'parked'
        ? 0
        : Math.max(0, Math.round(58 + 22 * Math.sin(round / 9) + (Math.random() * 8 - 4)));

    // Resume from exactly where the backfill left off.
    const speed = speedAt();
    track.travelled += (speed * 1000 / 3600) * liveSec;
    const at = positionAt(track.route, track.measured, track.travelled);
    try {
      await post({
        device_id: track.deviceId,
        latitude: Number(at.lat.toFixed(6)),
        longitude: Number(at.lon.toFixed(6)),
        speed_kmh: speed,
        course_deg: at.course,
        gps_fixed: track.profile.kind === 'weak' ? Math.random() > 0.25 : true,
        satellites: 7 + Math.floor(Math.random() * 5),
        fixed_at: new Date().toISOString(),
      });
    } catch (error) {
      console.error(`  ${track.deviceId}: ${error.message}`);
    }
  }
  process.stdout.write(`\r  round ${round}: ${tracks.length} fixes pushed   `);
}
