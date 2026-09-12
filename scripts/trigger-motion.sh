#!/usr/bin/env bash
# Fire a stopped -> moving transition for one device against the local
# Postgres container, so sql/schema.sql's notify_vehicle_motion trigger
# fires and (if api/push.py's listener is running with VAPID keys set)
# a real push goes out.
#
# Usage: scripts/trigger-motion.sh <device_id> [speed_kmh]
set -euo pipefail

DEVICE_ID="${1:?usage: trigger-motion.sh <device_id> [speed_kmh]}"
SPEED="${2:-45}"

docker exec postgres-local psql -U postgres -d trackit -v ON_ERROR_STOP=1 -c "
INSERT INTO device_locations (device_id, latitude, longitude, speed_kmh, course_deg, gps_fixed, received_at)
VALUES ('${DEVICE_ID}', 12.9716, 77.5946, 0, 90, true, now() - interval '15 seconds');
"
sleep 1
docker exec postgres-local psql -U postgres -d trackit -v ON_ERROR_STOP=1 -c "
INSERT INTO device_locations (device_id, latitude, longitude, speed_kmh, course_deg, gps_fixed, received_at)
VALUES ('${DEVICE_ID}', 12.9720, 77.5950, ${SPEED}, 90, true, now());
"
echo "Fired stop -> start (${SPEED} km/h) for ${DEVICE_ID}."
