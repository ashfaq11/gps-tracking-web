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

snap() {
  adb exec-out screencap -p > "$OUT/$1.png" 2>/dev/null
  for _ in 1 2 3; do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb pull /sdcard/ui.xml "$OUT/$1.xml" >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}

crash_check() {
  if adb logcat -d -b crash | grep -q .; then
    echo "::error::The app crashed during: $1"
    adb logcat -d -b crash | tee "$OUT/crash.txt"
    adb logcat -d > "$OUT/logcat.txt"
    snap "crash" || true
    exit 1
  fi
  if ! adb shell pidof "$PKG" >/dev/null; then
    echo "::error::The app is no longer running after: $1"
    adb logcat -d > "$OUT/logcat.txt"
    snap "gone" || true
    exit 1
  fi
}

# tap <label> <what this step is> [seconds to wait after]
tap() {
  step=$((step + 1))
  local name; name=$(printf '%02d-%s' "$step" "${2// /-}")
  snap "$name" || { echo "::error::could not read the screen before: $2"; exit 1; }
  local xy; xy=$($FIND "$OUT/$name.xml" "$1") || { echo "::error::'$1' is not on screen for: $2"; adb logcat -d > "$OUT/logcat.txt"; exit 1; }
  echo "==> $2 (tap '$1' at $xy)"
  adb shell input tap $xy
  sleep "${3:-4}"
  crash_check "$2"
}

back() {
  echo "==> back"
  adb shell input keyevent KEYCODE_BACK
  sleep 3
  crash_check "back from $1"
}

adb install -r -g "$APK" || exit 1
adb logcat -c; adb logcat -b crash -c
adb shell am start -W -n "$PKG/.MainActivity"
sleep 8
crash_check "launch"

# Sign in: the two text fields in order, then the button.
snap 00-login || exit 1
xy=$($FIND "$OUT/00-login.xml" --class android.widget.EditText --index 0) || { echo "::error::no username field"; exit 1; }
adb shell input tap $xy; sleep 1; adb shell input text admin
xy=$($FIND "$OUT/00-login.xml" --class android.widget.EditText --index 1) || { echo "::error::no password field"; exit 1; }
adb shell input tap $xy; sleep 1; adb shell input text secret
adb shell input keyevent KEYCODE_BACK   # hide the keyboard
sleep 1
tap "Sign in" "sign in" 8

tap "Vehicles" "vehicles tab" 5
tap "Truck 1" "open the vehicle page (history)" 15
tap "Top speed" "jump to the top speed" 5
snap "vehicle-after-top-speed" || true
back "vehicle page"

tap "Live map" "live map tab" 10
tap "Reports" "reports tab" 6
tap "Driving" "driving report" 6
tap "More" "more tab" 4
tap "Notifications" "notifications screen" 4
back "notifications"
tap "Settings" "settings screen" 4
back "settings"

snap 99-end || true
adb logcat -d > "$OUT/logcat.txt"
echo "Smoke test passed: no crash on any screen."
