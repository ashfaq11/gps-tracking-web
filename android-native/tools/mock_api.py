#!/usr/bin/env python3
"""
A stand-in for the FastAPI service, for the emulator smoke test
(.github/workflows/android-native-e2e.yml): just enough of /api/v1 for the
app to sign in and show one vehicle with a realistic day -- a drive, a
12-minute halt, a top speed -- so every screen has real data to draw.

    python3 android-native/tools/mock_api.py 8765

Standard library only. Any sign-in works. Unknown paths answer 404 the way
the real API does, which the app already handles.
"""

import json
import math
import sys
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

DEVICE = "862000000000001"
USER = {"id": 1, "username": "admin", "full_name": "Smoke Test", "role": "admin", "devices": []}


def iso(t):
    return t.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def parse(s, default):
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return default


IST = timezone(timedelta(hours=5, minutes=30))
STEP_S = 10  # a busy tracker: one fix every 10 s


def speed_at(t):
    """A day of 90-minute cycles: 30 min parked, 40 min driving, a 12-minute halt, 8 min driving."""
    s, cycle = t % 5400, t // 5400
    if s < 1800 or 4200 <= s < 4920:
        return 0
    length, d = (2400, s - 1800) if s < 4200 else (480, s - 4920)
    # Ramps up and down at 3 km/h a minute, cruising at 75 -- nothing a car could not do.
    speed = min(75, d // 20, (length - d) // 20)
    if cycle == 3 and length == 2400 and 1150 <= d < 1250:
        speed = 78  # the day's top speed
    return speed


def build_day(now):
    """
    Every 10 s from yesterday's IST midnight: a whole day (halts every 90
    minutes) and today so far -- the load a real day puts on the app. The
    cycles are anchored an hour before now, so the last half hour is always
    driving and today always has a route and a top speed, whatever the hour
    (just after midnight "today" is only minutes long).
    """
    start = (now.astimezone(IST) - timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    count = int((now - start).total_seconds() // STEP_S) + 1
    # Seconds from the anchor, an hour before now; earlier fixes wrap into
    # earlier cycles (16 of them a day, the third with the top speed).
    first = -((count - 1) * STEP_S - 3600)
    speeds = [speed_at((first + i * STEP_S) % (5400 * 16)) for i in range(count)]
    lat, lng = 12.9716, 77.5946
    fixes = []
    start = now - timedelta(seconds=STEP_S * (len(speeds) - 1))
    for i, speed in enumerate(speeds):
        metres = speed / 3.6 * STEP_S
        heading = 45 + 90 * ((i // 360) % 4)  # turn every hour, so the route is not one straight line
        lat += metres * math.cos(math.radians(heading)) / 111_320
        lng += metres * math.sin(math.radians(heading)) / (111_320 * math.cos(math.radians(lat)))
        at = iso(start + timedelta(seconds=STEP_S * i))
        fixes.append({
            "id": 1000 + i, "device_id": DEVICE, "latitude": round(lat, 6), "longitude": round(lng, 6),
            "speed_kmh": speed, "course_deg": heading, "gps_fixed": True, "satellites": 9,
            "fixed_at": at, "received_at": at,
        })
    return fixes


NOW = datetime.now(timezone.utc).replace(microsecond=0)
FIXES = build_day(NOW)


def trip_device():
    return {
        "device_id": DEVICE, "distance_km": 41.6, "max_speed_kmh": 78, "running_minutes": 64.0,
        "halt_count": 1, "halt_minutes": 12.5, "longest_halt_minutes": 12.5,
        "short_stop_minutes": 1.0, "no_data_minutes": 0.0, "fix_count": len(FIXES),
    }


def trip_report(since, until):
    d = trip_device()
    totals = {k: d[k] for k in ("distance_km", "max_speed_kmh", "running_minutes", "halt_count",
                                "halt_minutes", "short_stop_minutes", "no_data_minutes")}
    return {"since": since, "until": until, "totals": {"devices": 1, **totals}, "devices": [d]}


def driving_report(since, until, limit):
    return {
        "since": since, "until": until, "speed_limit_kmh": limit,
        "devices": [{
            "device_id": DEVICE, "score": 86, "distance_km": 41.6, "driving_minutes": 64.0,
            "max_speed_kmh": 78, "overspeed_minutes": 2.5 if limit < 78 else 0.0, "night_minutes": 0.0,
            "sudden_stops": 1, "sudden_starts": 0, "idle_minutes": 3.0,
            "events": [{"kind": "overspeed", "at": FIXES[len(FIXES) // 2]["received_at"], "minutes": 2.5, "max_speed_kmh": 78}],
        }],
    }


def geofence():
    """One circle round the start of the day's route, for the geofence report."""
    start = FIXES[0]
    return {
        "id": 7, "name": "Depot", "kind": "circle", "vertices": None,
        "center": {"lat": start["latitude"], "lng": start["longitude"]}, "radius_m": 300.0,
        "device_ids": [DEVICE], "alert_on_exit": True, "alert_on_enter": True, "owner_username": "admin",
    }


# The truck leaving the depot again: happens the first time a client polls
# for newer crossings (after_id, as the app's geofence alerts do), and is
# part of the history from then on, as it would be on the real server.
LATER = []


def geofence_events(after_id=None, limit=100):
    """A vehicle leaving the depot and coming back, newest first."""
    out, back = FIXES[len(FIXES) // 3], FIXES[2 * len(FIXES) // 3]
    if after_id is not None and not LATER:
        latest = FIXES[-1]
        LATER.append({"id": 3, "geofence_id": 7, "geofence_name": "Depot", "device_id": DEVICE, "kind": "exit",
                      "latitude": latest["latitude"], "longitude": latest["longitude"],
                      "occurred_at": iso(datetime.now(timezone.utc)), "alerted": True})
    rows = LATER + [
        {"id": 2, "geofence_id": 7, "geofence_name": "Depot", "device_id": DEVICE, "kind": "enter",
         "latitude": back["latitude"], "longitude": back["longitude"], "occurred_at": back["received_at"], "alerted": True},
        {"id": 1, "geofence_id": 7, "geofence_name": "Depot", "device_id": DEVICE, "kind": "exit",
         "latitude": out["latitude"], "longitude": out["longitude"], "occurred_at": out["received_at"], "alerted": True},
    ]
    return [r for r in rows if after_id is None or r["id"] > after_id][:limit]


def geofence_report(since, until):
    vehicle = {"device_id": DEVICE, "entries": 1, "exits": 1, "time_inside_minutes": 95.0,
               "time_outside_minutes": 240.0, "last_event_at": geofence_events()[0]["occurred_at"]}
    return {
        "since": since, "until": until, "truncated": False,
        "totals": {"geofences": 1, "entries": 1, "exits": 1, "alerts": 2, "vehicles": 1,
                   "window_minutes": 335.0, "time_inside_minutes": 95.0, "time_outside_minutes": 240.0},
        "geofences": [{"geofence_id": 7, "name": "Depot", "entries": 1, "exits": 1, "alerts": 2,
                       "time_inside_minutes": 95.0, "time_outside_minutes": 240.0,
                       "last_event_at": vehicle["last_event_at"], "vehicles": [vehicle]}],
    }


# The alerts history (GET /alerts): a few from earlier, and -- the first time a
# client polls for newer ones (after_id, as the app's alert feed does) -- the
# truck leaving the depot, which the feed's second look turns into a banner.
ALERT_KIND_DEFAULTS = {"latitude": None, "longitude": None, "speed_kmh": None, "from_kmh": None,
                       "limit_kmh": None, "geofence_id": None, "geofence_name": None}
SEEN = {"id": 0}
LIMITS = {}
EARLIER = [
    {"id": 1, "device_id": DEVICE, "kind": "stopped", "occurred_at": iso(NOW - timedelta(minutes=50)), "speed_kmh": 0},
    {"id": 2, "device_id": DEVICE, "kind": "overspeed", "occurred_at": iso(NOW - timedelta(minutes=40)),
     "speed_kmh": 95, "limit_kmh": 80},
    {"id": 3, "device_id": DEVICE, "kind": "ignition_on", "occurred_at": iso(NOW - timedelta(minutes=30))},
    {"id": 4, "device_id": DEVICE, "kind": "harsh_braking", "occurred_at": iso(NOW - timedelta(minutes=20)),
     "from_kmh": 96, "speed_kmh": 20},
]
LATER_ALERTS = []


def alerts_page(q, kinds):
    after = int(q["after_id"]) if "after_id" in q else None
    if after is not None and not LATER_ALERTS:
        LATER_ALERTS.append({"id": 5, "device_id": DEVICE, "kind": "geofence_exit", "occurred_at": iso(datetime.now(timezone.utc)),
                             "geofence_id": 7, "geofence_name": "Depot"})
    since, until = parse(q.get("since", ""), datetime.min.replace(tzinfo=timezone.utc)), parse(q.get("until", ""), datetime.max.replace(tzinfo=timezone.utc))
    rows = [{**ALERT_KIND_DEFAULTS, **r} for r in reversed(EARLIER + LATER_ALERTS)
            if (after is None or r["id"] > after) and (not kinds or r["kind"] in kinds)
            and since <= parse(r["occurred_at"], NOW) <= until]
    page, size = int(q.get("page", "1")), int(q.get("size", "50"))
    return {"page": page, "size": size, "total": len(rows), "pages": max(1, -(-len(rows) // size)),
            "entries": rows[(page - 1) * size: page * size]}


def alerts_unread():
    ids = [r["id"] for r in EARLIER + LATER_ALERTS]
    return {"unread": sum(1 for i in ids if i > SEEN["id"]), "seen_id": SEEN["id"]}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.command, self.path))

    def send(self, status, body=None):
        data = b"" if body is None else json.dumps(body).encode()
        self.send_response(status)
        if body is not None:
            self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        path = urlparse(self.path).path
        length = int(self.headers.get("Content-Length") or 0)
        self.rfile.read(length)
        if path == "/api/v1/auth/login":
            return self.send(200, {"token": "smoke", "expires_at": iso(NOW + timedelta(days=1)), "user": USER})
        if path == "/api/v1/auth/logout":
            return self.send(204)
        self.send(404, {"detail": "Not Found"})

    def do_PUT(self):
        path = urlparse(self.path).path
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length) or b"{}")
        if path == "/api/v1/alerts/seen":
            SEEN["id"] = max(SEEN["id"], int(body.get("seen_id", 0)))
            return self.send(200, alerts_unread())
        if path.startswith("/api/v1/alerts/speed-limits/"):
            device = path.rsplit("/", 1)[-1]
            LIMITS[device] = int(body["limit_kmh"])
            return self.send(200, {"device_id": device, "limit_kmh": LIMITS[device]})
        self.send(404, {"detail": "Not Found"})

    def do_GET(self):
        url = urlparse(self.path)
        path, q = url.path, {k: v[-1] for k, v in parse_qs(url.query).items()}
        latest = FIXES[-1]
        if path == "/api/v1/health":
            return self.send(200, {"status": "ok"})
        if path == "/api/v1/auth/me":
            return self.send(200, USER)
        if path == "/api/v1/devices":
            return self.send(200, [{
                "device_id": DEVICE, "name": "Truck 1", "icon": "truck", "last_seen": latest["received_at"],
                "fix_count": len(FIXES), "ignition": False, "subscription_status": "active",
            }])
        if path == "/api/v1/devices/latest":
            return self.send(200, {DEVICE: latest})
        if path == f"/api/v1/devices/{DEVICE}/locations":
            since = parse(q.get("since", ""), datetime.min.replace(tzinfo=timezone.utc))
            until = parse(q.get("until", ""), datetime.max.replace(tzinfo=timezone.utc))
            limit = int(q.get("limit", "1000"))
            rows = [f for f in reversed(FIXES) if since <= parse(f["received_at"], NOW) <= until]
            return self.send(200, rows[:limit])
        if path == "/api/v1/geofences":
            return self.send(200, [geofence()])
        if path == "/api/v1/geofences/report":
            return self.send(200, geofence_report(q.get("since", ""), q.get("until", "")))
        if path == "/api/v1/geofences/events":
            after = int(q["after_id"]) if "after_id" in q else None
            return self.send(200, geofence_events(after, int(q.get("limit", "100"))))
        if path == "/api/v1/alerts":
            kinds = parse_qs(url.query).get("kind", [])
            return self.send(200, alerts_page(q, kinds))
        if path == "/api/v1/alerts/unread":
            return self.send(200, alerts_unread())
        if path == "/api/v1/alerts/speed-limits":
            return self.send(200, [{"device_id": d, "limit_kmh": v} for d, v in LIMITS.items()])
        if path == "/api/v1/stats/report":
            return self.send(200, trip_report(q.get("since", ""), q.get("until", "")))
        if path == "/api/v1/stats/driving":
            return self.send(200, driving_report(q.get("since", ""), q.get("until", ""), int(q.get("speed_limit_kmh", "80"))))
        self.send(404, {"detail": "Not Found"})


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    print(f"mock API on :{port}, {len(FIXES)} fixes for {DEVICE}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
