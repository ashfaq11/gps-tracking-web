#!/usr/bin/env bash
# Emulator smoke test for the native app (android-native-e2e.yml): installs the
# minified release build made with -Pe2e=true, signs in to tools/mock_api.py,
# and walks every main screen -- the vehicle page (history) included -- failing
# on the first crash, Java or native, with its stack trace. Screenshots, UI
# dumps and logcat land in $OUT for the workflow to upload.
set -uo pipefail

OUT="${OUT:-e2e-out}"
APK="${APK:-android-native/app/build/outputs/apk/release/app-release.apk}"
PKG=com.gpstracking.nativeapp
FIND="python3 android-native/tools/ui_find.py"
mkdir -p "$OUT"
step=0

dump() {
  for _ in 1 2 3; do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb pull /sdcard/ui.xml "$1" >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}

# The emulator's own apps (System UI, the launcher) can stall on a slow CI
# machine and put up "<app> isn't responding": close that app -- ours runs on
# top regardless. The same dialog naming this app is a real ANR and fails.
settle() {
  for _ in 1 2 3 4 5 6; do
    dump "$OUT/settle.xml" || return 0
    local texts; texts=$($FIND "$OUT/settle.xml" --texts 2>/dev/null)
    case "$texts" in
      *"GPS Tracking isn't responding"*|*"GPS Tracking keeps stopping"*|*"GPS Tracking has stopped"*)
        echo "::error::Android reports the app as stuck or crashed: $texts"; diagnose; exit 1 ;;
      *"isn't responding"*)
        echo "    (closing a stuck system app: $(echo "$texts" | cut -c1-80))"
        local xy; xy=$($FIND "$OUT/settle.xml" "Close app") || xy=$($FIND "$OUT/settle.xml" "Wait")
        [ -n "$xy" ] && adb shell input tap $xy
        sleep 4 ;;
      *) return 0 ;;
    esac
  done
}

snap() {
  settle
  adb exec-out screencap -p > "$OUT/$1.png" 2>/dev/null
  dump "$OUT/$1.xml"
}

# What is on screen, from a dump, for the job log.
show() { echo "    screen: $($FIND "$OUT/$1.xml" --texts 2>/dev/null | cut -c1-600)"; }

diagnose() {
  echo "---- mock API requests (last 40) ----"; tail -40 mock_api.log 2>/dev/null
  echo "---- app log (last 80) ----"
  adb logcat -d | grep -iE "gpstracking|AndroidRuntime|FATAL|maplibre|System.err" | tail -80
  adb logcat -d > "$OUT/logcat.txt"
}

crash_check() {
  if adb logcat -d -b crash | grep -q .; then
    echo "::error::The app crashed during: $1"
    adb logcat -d -b crash | tee "$OUT/crash.txt"
    snap "crash" || true
    diagnose
    exit 1
  fi
  # Main thread blocked too long: Android's "isn't responding", which ends
  # with the app closed -- on a phone it looks just like a crash.
  if adb logcat -d -b events | grep -q "am_anr.*$PKG"; then
    echo "::error::The app stopped responding (ANR) during: $1"
    adb logcat -d -b events | grep "am_anr" | tail -5
    snap "anr" || true
    diagnose
    exit 1
  fi
  if ! adb shell pidof "$PKG" >/dev/null; then
    echo "::error::The app is no longer running after: $1"
    snap "gone" || true
    diagnose
    exit 1
  fi
}

# tap <label> <what this step is> [seconds to wait after]
tap() {
  step=$((step + 1))
  local name; name=$(printf '%02d-%s' "$step" "${2// /-}")
  snap "$name" || { echo "::error::could not read the screen before: $2"; diagnose; exit 1; }
  show "$name"
  local xy; xy=$($FIND "$OUT/$name.xml" "$1") || { echo "::error::'$1' is not on screen for: $2"; diagnose; exit 1; }
  echo "==> $2 (tap '$1' at $xy)"
  adb shell input tap $xy
  sleep "${3:-4}"
  crash_check "$2"
}

# expect <label> <what this step shows> [tries]: fails unless <label> comes
# on screen within ~30s (a day's positions can take a while to load), or
# within <tries> looks about 5s apart.
expect() {
  local name; name="check-${2// /-}"
  for _ in $(seq "${3:-6}"); do
    snap "$name" || { echo "::error::could not read the screen for: $2"; diagnose; exit 1; }
    $FIND "$OUT/$name.xml" "$1" >/dev/null && { echo "    ok: $2"; return 0; }
    sleep 5
  done
  show "$name"; echo "::error::'$1' is not on screen: $2"; diagnose; exit 1
}

# What tapping one of the app's notifications does: the same intent its
# PendingIntent carries, delivered to the running app.
notification_tap() {
  echo "==> tap a notification: $1"
  adb shell am start -n "$PKG/.MainActivity" -f 0x30000000 "${@:2}" >/dev/null
  sleep 6
  crash_check "notification tap: $1"
}

# scroll_to <label>: swipe the page up until <label> is on screen (at most 5 times).
scroll_to() {
  for _ in 1 2 3 4 5; do
    snap scroll || return 1
    $FIND "$OUT/scroll.xml" "$1" >/dev/null && return 0
    adb shell input swipe 384 1000 384 450 400
    sleep 2
  done
  echo "::error::'$1' never came on screen while scrolling"; diagnose; exit 1
}

back() {
  echo "==> back"
  adb shell input keyevent KEYCODE_BACK
  sleep 3
  crash_check "back from $1"
}

# Let a cold-booted emulator finish starting its own apps, then switch off
# its home screen: nothing here needs it, and on a slow CI machine it is the
# usual source of "isn't responding" dialogs over our app.
sleep 20
for launcher in com.google.android.apps.nexuslauncher com.android.launcher3; do
  adb shell pm disable-user --user 0 "$launcher" >/dev/null 2>&1 || true
done
settle
adb install -r -g "$APK" || exit 1
# -g grants the notification permission; this exempts the app from battery
# saving too, so first start does not stop on Android's exemption prompt.
adb shell dumpsys deviceidle whitelist +"$PKG" >/dev/null 2>&1 || true
adb logcat -c; adb logcat -b crash -c; adb logcat -b events -c
adb shell am start -W -n "$PKG/.MainActivity"
sleep 8
crash_check "launch"

# Sign in: the two text fields in order, then the button.
snap 00-login || { diagnose; exit 1; }
show 00-login
# Nothing filled in: the form says which fields it needs.
tap "Sign in" "sign in with nothing filled in" 3
expect "Required" "empty fields are marked Required"
# The eye at the end of the password field: what is typed shows.
tap "Show password" "show the password while typing it" 2
# One field at a time, re-reading the screen in between: the keyboard
# opening resizes the layout and moves everything below it.
for field in "0 admin" "1 secret"; do
  set -- $field
  snap "00-login-$1" || { diagnose; exit 1; }
  xy=$($FIND "$OUT/00-login-$1.xml" --class android.widget.EditText --index "$1") || { echo "::error::no text field $1"; diagnose; exit 1; }
  adb shell input tap $xy; sleep 2; adb shell input text "$2"; sleep 1
  adb shell input keyevent KEYCODE_BACK   # hide the keyboard
  sleep 2
done
expect "Hide password" "the eye now hides the password again"
tap "Sign in" "sign in" 8

# Geofence alerts: to a client polling for crossings newer than the newest it
# has seen, the mock reports the truck leaving the depot -- which the app's
# second look, 15-75 s after signing in, turns into an alert. Waited for
# here, before the walk through the screens, so the banner that comes with
# it cannot land on a button mid-way.
tap "Notifications" "the bell (geofence alert)" 4
expect "Truck 1 left Depot" "a geofence crossing raises an alert" 20
back "notifications (geofence alert)"

tap "Vehicles" "vehicles tab" 5
tap "Truck 1" "open the vehicle page (history)" 15
tap "Play" "play the replay" 8
tap "Top speed" "jump to the top speed" 5
tap "Focus on vehicle" "focus on the replay vehicle" 4
snap "vehicle-after-top-speed" || true
back "vehicle page"

tap "Live map" "live map tab" 10
tap "Focus on vehicle" "focus on the vehicle on the live map" 4
tap "Reports" "reports tab" 6
tap "Driving behaviour" "driving report" 6
tap "60" "speed limit 60 (the mock reports an overspeed under 78)" 6
scroll_to "Show on map"
tap "Show on map" "an overspeed on the map" 10
expect "Close" "the overspeed map opens"
tap "Close" "close the overspeed map" 4
tap "Halts" "halts report" 10
# Yesterday is a whole day of the mock's cycles; today can be minutes long.
tap "Yesterday" "yesterday's halts" 10
expect "Share halt" "the halts report lists the day's halts"
tap "Share halt" "share a halt" 4
back "share sheet"
tap "Show on map" "a halt on the map" 8
expect "Close" "the halt map opens"
tap "Close" "close the halt map" 4
tap "Geofences" "geofence report" 8
# The crossings list sits below the totals and the geofence's figures.
scroll_to "Entered"
scroll_to "Show on map"
tap "Show on map" "a geofence crossing on the map" 8
expect "Close" "the crossing map opens"
tap "Close" "close the crossing map" 4
tap "More" "more tab" 4
tap "Notifications" "notifications screen" 4
expect "Alert settings" "the bell opens Notifications"
expect "notification(s)" "the notifications history lists the alerts"
back "notifications"
tap "Devices" "devices screen" 4
back "devices"
# Geofence alerts by date: the period chips, then one crossing on the map.
tap "Geofences" "geofences screen" 6
tap "7 days" "geofence alerts over 7 days" 6
scroll_to "Entered"
scroll_to "Show on map"
tap "Show on map" "a geofence alert on the map" 8
expect "Close" "the alert's map opens"
tap "Close" "close the alert's map" 4
back "geofences"
# A new user saved empty: each field says what it needs.
tap "Users" "users screen" 5
tap "+ New user" "the new-user form" 3
# The form is taller than the screen; its password field (Required once
# saved empty) sits a few rows above Save.
scroll_to "Save"
tap "Save" "save an empty user" 3
expect "Required" "an empty user form marks what is required"
back "users"

notification_tap "vehicle alert" --es deviceId 862000000000001   # mock_api.DEVICE, "Truck 1"
expect "Top speed" "an alert notification opens its vehicle"
back "vehicle from notification"
notification_tap "test alert" --ez openAlerts true
expect "Alert settings" "the test alert opens Notifications"
back "notifications from notification"

snap 99-end || true
show 99-end
adb logcat -d > "$OUT/logcat.txt"
echo "Smoke test passed: no crash on any screen."
