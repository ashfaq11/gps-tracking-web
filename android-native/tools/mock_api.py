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


def build_day(now):
    """180 fixes, one every 30 s, ending now: parked, drive, halt, drive, parked."""
    speeds = [0] * 10 + list(range(5, 61, 5)) + [60] * 30 + [70, 75, 78, 72, 65] + [55] * 20
    speeds += [30, 10] + [0] * 25 + [20, 40] + [50] * 40
    speeds += [40, 20] + [0] * (180 - len(speeds) - 2) + [0, 0]
    speeds = speeds[:180]
    lat, lng = 12.9716, 77.5946
    fixes = []
    start = now - timedelta(seconds=30 * (len(speeds) - 1))
    for i, speed in enumerate(speeds):
        metres = speed / 3.6 * 30
        lat += metres * math.cos(math.radians(45)) / 111_320
        lng += metres * math.sin(math.radians(45)) / (111_320 * math.cos(math.radians(lat)))
        at = iso(start + timedelta(seconds=30 * i))
        fixes.append({
            "id": 1000 + i, "device_id": DEVICE, "latitude": round(lat, 6), "longitude": round(lng, 6),
            "speed_kmh": speed, "course_deg": 45, "gps_fixed": True, "satellites": 9,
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
            "events": [{"kind": "overspeed", "at": FIXES[60]["received_at"], "minutes": 2.5, "max_speed_kmh": 78}],
        }],
    }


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
        if path == "/api/v1/stats/report":
            return self.send(200, trip_report(q.get("since", ""), q.get("until", "")))
        if path == "/api/v1/stats/driving":
            return self.send(200, driving_report(q.get("since", ""), q.get("until", ""), int(q.get("speed_limit_kmh", "80"))))
        self.send(404, {"detail": "Not Found"})


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    print(f"mock API on :{port}, {len(FIXES)} fixes for {DEVICE}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
